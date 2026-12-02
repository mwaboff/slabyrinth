/**
 * A hull's ends follow the storeys above them (the owner's report on two decked ships: "the lowest storey at the back
 * sticks out as a square box beyond and below the storeys above it; wouldn't it follow the design of the layers above
 * it?"). Measured on the built pieces, over every form, both hull builders, every front and back and every storey
 * count, in half-tile slices from the keel to the main deck:
 *   - side view: at each end, a lower slice never reaches further out along the body than the slice above it;
 *   - top view: near each end, a lower slice is never wider than the slice above it;
 *   - the tuck: a square end draws in toward the keel by the body's own tuck (`endTuck`), so the upper stern overhangs.
 */
import { describe, expect, it } from "vitest";
import { PROUD } from "../../../src/arrange/fused";
import { placedBox } from "../../../src/arrange/piece";
import type { ComposedObject, ObjectBody, ObjectEnd } from "../../../src/contracts/plan";
import {
  buildObject,
  composed,
  composedParamsOf,
  createKit,
  endTuck,
  kitEndShift,
} from "../../../src/objects";
import { bodyFrame, sideAt, type BodyFrame } from "../../../src/objects/body";
import { closedOutline, halfWidthAt } from "../../../src/objects/outline";
import { bodySpecOf } from "../../../src/objects/composed";
import type { ObjectKit } from "../../../src/objects/kit";
import type { Part } from "../../../src/objects/recipe";
import { MEASURED_HULL_SKIN } from "../../../src/objects/shipKitGeometry";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";

const cat = loadPalettes();
const KITS = {
  planked: createKit(createPlanRoles(cat, 7), "wood_town"),
  kit: createKit(createPlanRoles(cat, 7), "generic"),
};
const ENDS: ObjectEnd[] = ["square", "round", "pointed"];
/** Slack for a piece's box against its neighbours (a plank turned on a 15° facet reaches past its outline a little). */
const TOL = 0.2;
/** How far in from an end (tiles) the top view is read. */
const END_ZONE = 2;

interface Slice {
  readonly y: number;
  readonly aft: number;
  readonly fore: number;
  readonly aftWidth: number;
  readonly foreWidth: number;
}

/** The hull's slices, keel to main deck, in the body's frame (x along, z across). */
export function endProfile(o: ComposedObject, kit: ObjectKit): { d: BodyFrame; slices: Slice[] } {
  const params = composedParamsOf(o, "s");
  const d = bodyFrame(bodySpecOf(params), kit);
  const built = buildObject(composed, params, kit);
  const boxes = built.parts
    .filter((p) => p.slot === "mass" || ["stem and stern", "stem", "sternpost"].includes(p.name))
    .flatMap((p) =>
      p.pieces.map((q) => {
        const b = placedBox(q);
        // the built frame: the stations on +z, the left side on -x (the posts closing the ends not counted across)
        const post = ["stem", "sternpost"].includes(p.name);
        const z = Math.max(Math.abs(b.min.x), Math.abs(b.max.x));
        return { x0: b.min.z, x1: b.max.z, z: post ? 0 : z, y0: b.min.y, y1: b.max.y };
      }),
    );
  const slices: Slice[] = [];
  const half = d.plan.length / 2;
  // (up through the raised decks' sides: the upper stern)
  const top = Math.max(d.deck, d.aft?.y ?? 0, d.fore?.y ?? 0) - 0.25;
  // (half-tile slices; a low open boat's few courses in quarters of its side)
  const step = Math.min(0.5, (top + 0.25 + d.draft) / 4);
  for (let y = -d.draft + step / 2; y < top + 0.25 - step / 2 + 1e-9; y += step) {
    const at = boxes.filter((b) => b.y0 < y && b.y1 > y);
    if (at.length === 0) continue;
    const aft = Math.min(...at.map((b) => b.x0));
    const fore = Math.max(...at.map((b) => b.x1));
    // across: the kit's tiles by their boxes (square to the frame); a planked hull by the outline its courses are laid
    // on at that height (hullClosed.test.ts holds the courses to it; a plank's box on a 15° facet reaches past it)
    const outline = closedOutline(sideAt(d, y));
    const width = (lo: number, hi: number): number => {
      const near = at.filter((b) => b.x1 > lo && b.x0 < hi && b.z > 0);
      if (near.length === 0) return 0;
      if (d.hull) return Math.max(...near.map((b) => b.z));
      let w = 0;
      for (let k = 0; k <= 16; k++) w = Math.max(w, halfWidthAt(outline, lo + ((hi - lo) * k) / 16));
      return w;
    };
    slices.push({
      y,
      aft,
      fore,
      aftWidth: width(-half, -half + END_ZONE),
      foreWidth: width(half - END_ZONE, half),
    });
  }
  return { d, slices };
}

/** What breaks the rule, slice over slice (empty when the ends follow the storeys above). */
function faults(slices: readonly Slice[]): string[] {
  const out: string[] = [];
  for (let i = 0; i + 1 < slices.length; i++) {
    const lo = slices[i] as Slice;
    const hi = slices[i + 1] as Slice;
    const at = `y ${lo.y.toFixed(2)}`;
    // (an end is compared where both slices stand at it: over the waist only rails and raised decks' sides go on up)
    if (hi.aftWidth > 0) {
      if (lo.aft < hi.aft - TOL)
        out.push(`${at}: aft end ${lo.aft.toFixed(2)} past ${hi.aft.toFixed(2)} above`);
      if (lo.aftWidth > hi.aftWidth + TOL)
        out.push(`${at}: wider aft ${lo.aftWidth.toFixed(2)} than ${hi.aftWidth.toFixed(2)} above`);
    }
    if (hi.foreWidth > 0) {
      if (lo.fore > hi.fore + TOL)
        out.push(`${at}: fore end ${lo.fore.toFixed(2)} past ${hi.fore.toFixed(2)} above`);
      if (lo.foreWidth > hi.foreWidth + TOL)
        out.push(`${at}: wider forward ${lo.foreWidth.toFixed(2)} than ${hi.foreWidth.toFixed(2)} above`);
    }
  }
  return out;
}

const obj = (body: ObjectBody): ComposedObject => ({
  id: "o",
  at: [0, 0],
  heading: 0,
  body,
  parts: [{ id: "hull", make: "shell" }],
});

/** Bodies over both builders: the kit's grid (generic, unstated beam, a length on its grid) and planked (a stated beam). */
function bodies(): Array<{ name: string; builder: keyof typeof KITS; body: ObjectBody }> {
  const out: Array<{ name: string; builder: keyof typeof KITS; body: ObjectBody }> = [];
  const storeyCounts: ObjectBody["storeys"][] = [
    undefined,
    [{ use: "hold" }, { use: "gun_deck" }],
    [{ use: "hold" }, { use: "berth" }, { use: "gun_deck" }],
  ];
  for (const front of ENDS)
    for (const back of ENDS) {
      for (const storeys of storeyCounts) {
        const s = storeys ? { storeys } : {};
        out.push({
          name: `kit ${front}/${back} ${storeys?.length ?? 1}`,
          builder: "kit",
          body: { length: 30, form: "deep", front, back, ...s },
        });
        out.push({
          name: `planked deep ${front}/${back} ${storeys?.length ?? 1}`,
          builder: "planked",
          body: { length: 26, form: "deep", beam: 7, front, back, ...s },
        });
      }
      out.push({
        name: `planked flat ${front}/${back}`,
        builder: "planked",
        body: { length: 18, form: "flat", beam: 6, front, back },
      });
      out.push({
        name: `planked open ${front}/${back}`,
        builder: "planked",
        body: { length: 7, form: "open", beam: 2.6, front, back },
      });
    }
  return out;
}

describe("a hull's ends follow the storeys above them", () => {
  for (const { name, builder, body } of bodies())
    it(name, () => {
      const { d, slices } = endProfile(obj(body), KITS[builder]);
      expect(faults(slices).slice(0, 4)).toEqual([]);
      // the tuck: a square end draws in toward the keel by the body's own tuck (none on an open boat: no storeys to follow)
      const low = slices[0];
      const aftTop = [...slices].reverse().find((s) => s.aftWidth > 0);
      const foreTop = [...slices].reverse().find((s) => s.foreWidth > 0);
      if (!low || !aftTop || !foreTop) throw new Error("no hull");
      // (the kit's square end block slides in whole where something stands over it; a planked hull tucks every end)
      const want = (aft: boolean): number => (d.hull ? kitEndShift(d, aft) : endTuck(d).along);
      if (d.stern === "transom" && want(true) > 0)
        expect(low.aft - aftTop.aft, "stern tuck").toBeGreaterThanOrEqual(0.4 * want(true));
      if (d.front === "transom" && want(false) > 0)
        expect(foreTop.fore - low.fore, "bow tuck").toBeGreaterThanOrEqual(0.4 * want(false));
      // every square end of a hull with something over it tucks (none before generator 7's `hullEndsTuck`)
      if (d.stern === "transom" && (d.storeys.length > 1 || d.aft)) {
        expect(want(true)).toBeGreaterThan(0);
        // ...and the water meets the hull where it stands, in under the overhang (the site's water cut reads it)
        const along = (ps: readonly (readonly [number, number])[]): number =>
          Math.min(...ps.map((p) => p[1]));
        const built = buildObject(composed, composedParamsOf(obj(body), "s"), KITS[builder]);
        expect(along(built.waterline ?? built.footprint) - along(built.footprint)).toBeGreaterThan(0.05);
      }
    });
});

/**
 * A fused hull's overlapping tiles never share a plane (coplanar faces flicker in the game): where two pieces of a
 * fused part overlap, their tops, and their outboard faces where both reach the side, stand at least PROUD apart, each
 * read from its mesh's own reach past its box (objects/shipKitGeometry.ts MEASURED_HULL_SKIN; an unmeasured tile
 * reaches 0, so it must be measured to pass).
 */
function coplanar(parts: readonly Part[], halfBeam: number): string[] {
  const out: string[] = [];
  for (const p of parts.filter((q) => q.fused)) {
    const ps = p.pieces.map((q) => ({
      q,
      b: placedBox(q),
      s: MEASURED_HULL_SKIN[q.piece.variant.name ?? ""],
    }));
    ps.forEach((a, i) => {
      for (const c of ps.slice(i + 1)) {
        // overlapping in plan (the built frame: along +z, across x)
        const along = Math.min(a.b.max.z, c.b.max.z) - Math.max(a.b.min.z, c.b.min.z);
        const across = Math.min(a.b.max.x, c.b.max.x) - Math.max(a.b.min.x, c.b.min.x);
        if (along <= 0.05 || across <= 0.05) continue;
        const name = `${a.q.piece.variant.name ?? "?"} / ${c.q.piece.variant.name ?? "?"}`;
        const ta = a.b.max.y + (a.s?.top ?? 0);
        const tc = c.b.max.y + (c.s?.top ?? 0);
        if (Math.abs(ta - tc) < PROUD - 1e-6)
          out.push(`${p.name}: tops of ${name} ${Math.abs(ta - tc).toFixed(3)} apart`);
        const reach = (x: typeof a): number => Math.max(-x.b.min.x, x.b.max.x);
        const side = (x: typeof a): boolean => reach(x) > halfBeam - 0.3;
        const sameSide = Math.sign(a.b.max.x + a.b.min.x) === Math.sign(c.b.max.x + c.b.min.x);
        if (side(a) && side(c) && sameSide) {
          const ra = reach(a) + (a.s?.out ?? 0);
          const rc = reach(c) + (c.s?.out ?? 0);
          if (Math.abs(ra - rc) < PROUD - 1e-6)
            out.push(`${p.name}: outboard faces of ${name} ${Math.abs(ra - rc).toFixed(3)} apart`);
        }
      }
    });
  }
  return out;
}

describe("a fused hull's overlapping tiles never share a plane", () => {
  for (const { name, builder, body } of bodies().filter((b) => b.builder === "kit"))
    it(name, () => {
      const kit = KITS[builder];
      const params = composedParamsOf(obj(body), "s");
      const d = bodyFrame(bodySpecOf(params), kit);
      const built = buildObject(composed, params, kit);
      // a slid end is part of the fused hull, so the shared fused tests see it
      if (kitEndShift(d, true) > 0 || kitEndShift(d, false) > 0)
        expect(built.parts.find((p) => p.name === "hull")?.fused).toBe(true);
      expect(coplanar(built.parts, d.plan.halfBeam).slice(0, 4)).toEqual([]);
    });
});
