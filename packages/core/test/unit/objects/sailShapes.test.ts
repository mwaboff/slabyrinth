/**
 * Sails by their rig's shape (the owner's report: the after sail, rigged fore-and-aft, came out a full-height flat wall
 * several tiles wide of a lattice-looking piece, taller than the square sails beside it). Over generated ships of both
 * hull builders, every rig, set: a sail is sail cloth only; a sail along the body lies within its spars' span and its
 * mast's stage; its area is in a sane ratio to the square sails on the same ship; a fused sail's pieces each show and
 * never share a plane where they overlap; and plain box-shaped parts (square sails, a raft, a house on deck) gain no
 * fused overlap at all.
 */
import { describe, expect, it } from "vitest";
import { PROUD } from "../../../src/arrange/fused";
import { placedBox, type Placed } from "../../../src/arrange/piece";
import type { ComposedObject, ObjectBody, ObjectPart, ObjectRig } from "../../../src/contracts/plan";
import {
  buildObject,
  composed,
  composedLayout,
  composedParamsOf,
  createKit,
  ALONG_RIGS,
} from "../../../src/objects";
import type { Part } from "../../../src/objects/recipe";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";

const cat = loadPalettes();
const KITS = {
  planked: createKit(createPlanRoles(cat, 7), "wood_town"),
  kit: createKit(createPlanRoles(cat, 7), "generic"),
};
const SHIPS: Array<{ name: string; kit: keyof typeof KITS; body: ObjectBody }> = [
  {
    name: "kit three-decker",
    kit: "kit",
    body: {
      length: 30,
      form: "deep",
      raised: ["back"],
      storeys: [{ use: "hold" }, { use: "gun_deck" }, { use: "berth" }],
    },
  },
  {
    name: "planked brig",
    kit: "planked",
    body: {
      length: 28,
      form: "deep",
      beam: 8,
      back: "round",
      raised: ["back", "front"],
      storeys: [{ use: "hold" }, { use: "gun_deck" }],
    },
  },
  {
    name: "planked cutter",
    kit: "planked",
    body: { length: 16, form: "deep", beam: 5, back: "pointed", raised: ["back"] },
  },
  { name: "flat barge", kit: "planked", body: { length: 20, form: "flat", beam: 6 } },
];
const ALONG: ObjectRig[] = ["fore_and_aft", "panel"];

/** Square fore and main masts, the mizzen of the rig asked (the aftermost mast, as the owner's ships had it). */
function ship(body: ObjectBody, mizzen: ObjectRig): ComposedObject {
  const mast = (id: string, along: number, rig: ObjectRig): ObjectPart => ({
    id,
    make: "mast",
    at: { along },
    opts: { rig, sails: "set" },
  });
  return {
    id: "o",
    at: [0, 0],
    heading: 0,
    body,
    parts: [
      { id: "hull", make: "shell" },
      mast("fore", 0.75, "square"),
      mast("main", 0.5, "square"),
      mast("mizzen", 0.25, mizzen),
    ],
  };
}

const build = (o: ComposedObject, k: keyof typeof KITS) =>
  buildObject(composed, composedParamsOf(o, "s"), KITS[k]);
const boxes = (ps: readonly Placed[]) => ps.map((q) => placedBox(q));

/** The area (tiles²) a set of pieces covers seen along an axis: "z" (built frame: across, the side view) or "x". */
function faceArea(ps: readonly Placed[], seen: "side" | "end"): number {
  const cells = new Set<string>();
  const s = 0.25;
  for (const b of boxes(ps)) {
    const [a0, a1] = seen === "side" ? [b.min.z, b.max.z] : [b.min.x, b.max.x];
    for (let u = Math.floor(a0 / s); u < Math.ceil(a1 / s); u++)
      for (let v = Math.floor(b.min.y / s); v < Math.ceil(b.max.y / s); v++) cells.add(`${u},${v}`);
  }
  return cells.size * s * s;
}

describe("sails are sail cloth, shaped by their rig", () => {
  for (const { name, kit, body } of SHIPS)
    for (const rig of [...ALONG, "square" as const])
      it(`${name}, mizzen ${rig}: sail cloth only`, () => {
        const built = build(ship(body, rig), kit);
        const bad = built.parts
          .filter((p) => p.slot === "sails")
          .flatMap((p) => p.pieces.map((q) => `${p.name}: ${q.piece.role} ${q.piece.variant.name}`))
          .filter((s) => !/: ship\.sail_|: (ship\.rope|feature\.overhead)/.test(s));
        expect(bad.slice(0, 3)).toEqual([]);
      });

  for (const { name, kit, body } of SHIPS)
    for (const rig of ALONG)
      it(`${name}, mizzen ${rig}: within its spars and its mast's stage, in proportion to the square sails`, () => {
        const o = ship(body, rig);
        const built = build(o, kit);
        const mizzen = composedLayout(composedParamsOf(o, "s"), KITS[kit]).masts[2];
        if (!mizzen) throw new Error("no mizzen");
        // (before generator 7's `sailShapes` the sail along the body was "sails", as square ones are)
        const sail =
          built.parts.find((p) => p.name === "mast 3 sail") ??
          built.parts.find((p) => p.name === "mast 3 sails");
        const spars = built.parts.find((p) => p.name === "mast 3 boom");
        if (!sail || !spars) {
          // built short, and said
          expect(built.unbuilt.some((u) => u.part === "mizzen") || built.made.has("mizzen")).toBe(true);
          return;
        }
        const sb = boxes(sail.pieces);
        const pb = boxes(spars.pieces);
        const along = (bs: typeof sb) => [
          Math.min(...bs.map((b) => b.min.z)),
          Math.max(...bs.map((b) => b.max.z)),
        ];
        const [s0, s1] = along(sb);
        const [p0, p1] = along(pb);
        expect(s0).toBeGreaterThanOrEqual((p0 ?? 0) - 0.15);
        expect(s1).toBeLessThanOrEqual((p1 ?? 0) + 0.15);
        const lowY = Math.min(...pb.map((b) => b.min.y));
        const highY = Math.max(...pb.map((b) => b.max.y));
        expect(Math.min(...sb.map((b) => b.min.y))).toBeGreaterThanOrEqual(lowY - 0.05);
        expect(Math.max(...sb.map((b) => b.max.y))).toBeLessThanOrEqual(highY + 0.3);
        // under its mast's head (a gaff sail's head at its lower stage unless its proportion raised it)
        const footY = Math.min(
          ...boxes(built.parts.find((p) => p.name === "mast 3")?.pieces ?? []).map((b) => b.min.y),
        );
        expect(Math.max(...sb.map((b) => b.max.y)) - footY).toBeLessThanOrEqual(mizzen.height);
        expect(proportionFaults(sail, rig)).toEqual([]);
        // its area beside the main mast's square sail plan (each yard's length over the drop to the yard under it, the
        // lowest to standing headroom over its deck): never a wall over it, never a scrap
        const main = composedLayout(composedParamsOf(o, "s"), KITS[kit]).masts[1];
        if (!main) throw new Error("no main mast");
        const plan = main.yards.reduce(
          (s, yd, k) => s + yd.length * (yd.y - (k === 0 ? 2.2 : (main.yards[k - 1]?.y ?? 0))),
          0,
        );
        const ratio = faceArea(sail.pieces, "side") / plan;
        expect(ratio).toBeGreaterThan(0.1);
        expect(ratio).toBeLessThan(0.8);
      });
});

describe("a raised foot keeps its sail's proportion (a house under the boom, a short mast)", () => {
  const cases: Array<{ name: string; kit: keyof typeof KITS; body: ObjectBody; height?: number }> = [
    { name: "kit 18, no raised deck", kit: "kit", body: { length: 18, form: "deep", beam: 8, raised: [] } },
    {
      name: "kit 18, short mast",
      kit: "kit",
      body: { length: 18, form: "deep", beam: 8, raised: [] },
      height: 9,
    },
    {
      name: "planked cutter",
      kit: "planked",
      body: { length: 16, form: "deep", beam: 5, back: "pointed", raised: ["back"] },
    },
    { name: "flat barge", kit: "planked", body: { length: 20, form: "flat", beam: 6, raised: [] } },
  ];
  for (const c of cases)
    for (const rig of ALONG)
      it(`${c.name}, ${rig}`, () => {
        const o: ComposedObject = {
          id: "o",
          at: [0, 0],
          heading: 0,
          body: c.body,
          parts: [
            { id: "hull", make: "shell" },
            {
              id: "main",
              make: "mast",
              at: { along: 0.72 },
              ...(c.height !== undefined ? { size: { height: c.height } } : {}),
              opts: { rig, sails: "set" },
            },
            { id: "deckhouse", make: "house", at: { along: 0.5 }, size: { length: 3, width: 3 } },
          ],
        };
        const built = build(o, c.kit);
        const sail = built.parts.find((p) => p.name === "mast 1 sail");
        if (sail) expect(proportionFaults(sail, rig)).toEqual([]);
        // furled or left out, it is said
        else expect(built.unbuilt.some((u) => u.part === "main")).toBe(true);
      });
});

/**
 * A sail along the body outside its rig's proportion (ALONG_RIGS `aspect`: its height over its foot's length, the
 * least and the most), in words: a strip of cloth along a raised foot is never a sail.
 */
function proportionFaults(sail: Part, rig: ObjectRig): string[] {
  const row = ALONG_RIGS[rig];
  if (!row) return [];
  const bs = boxes(sail.pieces);
  const low = Math.min(...bs.map((b) => b.min.y));
  const tall = Math.max(...bs.map((b) => b.max.y)) - low;
  const bottom = bs.filter((b) => b.min.y < low + 0.05);
  const foot = Math.max(...bottom.map((b) => b.max.z)) - Math.min(...bottom.map((b) => b.min.z));
  const [least, most] = row.aspect;
  // (the sail as laid is held to its row: within a piece's few hundredths of the bounds)
  return tall < least * foot - 0.05 || tall > most * foot + 0.05
    ? [`${sail.name}: ${tall.toFixed(1)} tall on a ${foot.toFixed(1)} foot, outside ${least} to ${most}`]
    : [];
}

/** Each fused part's pieces: the share of each face no other piece in its plane's front covers, and coplanar overlaps. */
function fusedFaults(p: Part): string[] {
  const out: string[] = [];
  const bs = boxes(p.pieces);
  // every row one unbroken run from luff to leech (no hole in the sail)
  const rows = new Map<string, typeof bs>();
  for (const b of bs) rows.set(b.min.y.toFixed(2), [...(rows.get(b.min.y.toFixed(2)) ?? []), b]);
  for (const [y, row] of rows) {
    const sorted = [...row].sort((a, b) => a.min.z - b.min.z);
    let reach = sorted[0]?.max.z ?? 0;
    for (const b of sorted.slice(1)) {
      if (b.min.z > reach + 0.02)
        out.push(`a hole in the row at y ${y}: ${reach.toFixed(2)} to ${b.min.z.toFixed(2)}`);
      reach = Math.max(reach, b.max.z);
    }
  }
  // a sail along the body: its face in the built frame's (z, y) plane, its normal x
  bs.forEach((a, i) => {
    let covered = 0;
    const area = (a.max.z - a.min.z) * (a.max.y - a.min.y);
    const s = 0.1;
    let n = 0;
    for (let z = a.min.z + s / 2; z < a.max.z; z += s)
      for (let y = a.min.y + s / 2; y < a.max.y; y += s) {
        n++;
        if (bs.some((b, j) => j !== i && z > b.min.z && z < b.max.z && y > b.min.y && y < b.max.y)) covered++;
      }
    // (a tenth of its face clear of every other piece, whichever plane is in front: never enclosed; a row's tail under
    // the overlapping top row shows the least)
    if (n > 0 && 1 - covered / n < 0.1)
      out.push(`piece ${i} shows ${(1 - covered / n).toFixed(2)} of ${area.toFixed(1)}`);
    bs.forEach((b, j) => {
      if (j <= i) return;
      const oz = Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z);
      const oy = Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y);
      const pi = p.pieces[i];
      const pj = p.pieces[j];
      if (oz > 0.05 && oy > 0.05 && pi && pj && Math.abs(pi.x - pj.x) < PROUD - 1e-6)
        out.push(`pieces ${i} and ${j} overlap on one plane`);
    });
  });
  return out;
}

describe("overlap only where the shape needs it", () => {
  for (const { name, kit, body } of SHIPS)
    for (const rig of ALONG)
      it(`${name}, mizzen ${rig}: every fused piece shows, no shared plane`, () => {
        const built = build(ship(body, rig), kit);
        // (the sails here; a fused hull's tiles are endProfile.test.ts's)
        for (const p of built.parts.filter((q) => q.fused && q.slot === "sails"))
          expect(fusedFaults(p).slice(0, 3), p.name).toEqual([]);
      });

  it("square sails, a raft and a house on deck gain no fused overlap", () => {
    for (const { body, kit } of SHIPS) {
      const built = build(ship(body, "square"), kit);
      expect(built.parts.filter((p) => p.fused && p.slot !== "mass").map((p) => p.name)).toEqual([]);
    }
    const raft: ComposedObject = {
      id: "r",
      at: [0, 0],
      heading: 0,
      body: { length: 8, form: "raft" },
      parts: [
        { id: "hull", make: "shell" },
        {
          id: "hut",
          make: "house",
          at: { along: 0.5 },
          size: { length: 2, width: 2 },
          opts: { walls: "open" },
        },
      ],
    };
    expect(
      build(raft, "planked")
        .parts.filter((p) => p.fused)
        .map((p) => p.name),
    ).toEqual([]);
  });
});
