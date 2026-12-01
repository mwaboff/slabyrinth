/**
 * The composed-objects refactor is honest (slice 1): the vessel, built through the vessel preset and the makers
 * (objects/composed.ts, objects/makers/), lays exactly the pieces the vessel recipe laid before the makers existed,
 * part for part and piece for piece, across lengths, kits, rooms aboard, sails, condition and budget; and the harbour
 * fixture's sites (brig and barge) expand into the same plan elements and place the same pieces on the same levels.
 * The snapshot was written from the build before the refactor; a change to it is a change of what a vessel builds.
 * One change was made on purpose with the makers: a vessel with rooms aboard built without a site's lanes ("rooms"
 * cases) no longer holds a waist station for a hatch it never builds (with rooms the hatch is the ladder, a lane the
 * site passes in `clear`), so one more gun pair or stores station stands there; the harbour, built with its lanes, is
 * unchanged. Its "resolved levels" line moved once with the level around it, not the vessels: the basin's ground cover
 * no longer lies under the hulls or their bows' overhang (an object's ground belongs to the object,
 * resolve/level/grid.ts `objectAt`).
 */
import { describe, expect, it } from "vitest";
import type { Placed } from "../../../src/arrange/piece";
import { buildObject, isObjectBody, vessel, type BuiltObject, type VesselParams } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { resolveWithObjects } from "../../../src/resolve/objectSite";
import { canonicalJson } from "../../../src/util/canonical";
import { h64hex } from "../../../src/util/hash";
import { harbourPlan, harbourSpecs } from "../../fixtures/harbour";
import { proofKit, withoutShipKit } from "./proof";

const cat = loadPalettes();
const kits = { plain: proofKit(withoutShipKit(cat)), ship: proofKit(cat) };

const r4 = (n: number): string => (Math.round(n * 1e4) / 1e4).toFixed(4);
const pieceLine = (q: Placed): string =>
  `${q.piece.variant.uuid} ${r4(q.x)} ${r4(q.y)} ${r4(q.z)} ${q.yaw}${q.tier !== undefined ? ` t${q.tier}` : ""}`;

/** One build as lines: its outcome, then each part with its piece count and the hash of its pieces in order. */
function lines(name: string, o: BuiltObject): string[] {
  return [
    `## ${name}: lod ${o.lod}, ${o.count} pieces, budget ${o.budget}, over ${o.over}, cut [${o.cut.join(", ")}]`,
    `   footprint ${h64hex(canonicalJson(o.footprint))} surfaces ${h64hex(canonicalJson(o.surfaces))} spaces ${h64hex(canonicalJson(o.spaces))}`,
    ...o.parts.map(
      (p) =>
        `   ${p.name} | ${p.slot} ${p.rung} ${p.kind} ${p.hold} | ${p.pieces.length} | ${h64hex(p.pieces.map(pieceLine).join("\n"))}`,
    ),
  ];
}

const CASES: Array<[string, keyof typeof kits, Omit<VesselParams, "seed">]> = [];
for (const k of ["plain", "ship"] as const)
  for (const size of [6, 9, 14, 16, 22, 30, 40])
    for (const interior of [false, true])
      CASES.push([`${k} ${size}${interior ? " rooms" : ""}`, k, { size, interior }]);
CASES.push(
  ["plain 30 derelict", "plain", { size: 30, condition: "derelict" }],
  ["plain 30 worn", "plain", { size: 30, condition: "worn" }],
  ["plain 14 round", "plain", { size: 14, stern: "round" }],
  ["plain 14 pointed", "plain", { size: 14, stern: "pointed" }],
  ["plain 30 set", "plain", { size: 30, sails: "set" }],
  ["ship 30 set", "ship", { size: 30, sails: "set" }],
  ["ship 30 furled rooms", "ship", { size: 30, sails: "furled", interior: true }],
  ["plain 30 budget 50", "plain", { size: 30, budget: 50 }],
  ["plain 8 mast", "plain", { size: 8, masts: 1 }],
  ["plain 40 no raised", "plain", { size: 40, raisedDecks: false }],
  ["ship 30 clear gangway", "ship", { size: 30, interior: true, clear: [2, -6], gangway: { x: 2, side: 1 } }],
  [
    "ship 16 barge clear",
    "ship",
    { size: 16, kind: "barge", interior: true, clear: [4], gangway: { x: 4, side: 1 } },
  ],
);

describe("the vessel through the makers builds what the vessel recipe built", () => {
  it("piece for piece across lengths, kits, rooms, sails, condition and budget", async () => {
    const out = CASES.flatMap(([name, k, p]) =>
      lines(name, buildObject(vessel, { ...p, seed: `eq-${name}` }, kits[k])),
    );
    await expect(out.join("\n") + "\n").toMatchFileSnapshot("__snapshots__/makersEqual.vessels.txt");
  });

  it("the harbour's sites expand and place the same", async () => {
    const h = resolveWithObjects(harbourPlan(), harbourSpecs(cat), cat);
    const out: string[] = [];
    for (const lv of h.plan.levels)
      out.push(
        `## plan level ${lv.id} @${lv.elevation}: areas ${h64hex(canonicalJson(lv.areas))} openings ${h64hex(canonicalJson(lv.openings))} features ${h64hex(canonicalJson(lv.features))}`,
      );
    out.push(`## links ${h64hex(canonicalJson(h.plan.links))}`);
    for (const s of h.sites)
      out.push(
        `## site ${s.spec.id}: anchor ${canonicalJson(s.anchor)} hull ${s.hullLevel} rooms ${s.rooms.map((r) => `${r.name}@${r.level}:${r.cells.length}`).join(", ")} decks ${s.decks.map((d) => `${d.name}@${d.level}:${d.cells.length}`).join(", ")} gangway ${canonicalJson(s.gangway)} blocked ${h64hex(canonicalJson(s.blocked))}`,
      );
    for (const lv of h.resolved.levels)
      for (const a of lv.arrangements ?? [])
        if (isObjectBody(a))
          out.push(
            `## instance ${lv.id} ${a.id}: base ${r4(a.base)} turn ${a.turn} cells ${a.cells.length} | ${a.pieces.length} | ${h64hex(canonicalJson(a.pieces))}`,
          );
    // everything else the resolve made (rooms, furniture, floors), the object recipe's own tag left out
    const levels = h.resolved.levels.map((lv) => ({
      ...lv,
      arrangements: (lv.arrangements ?? []).map((a) => (isObjectBody(a) ? { ...a, recipe: "object" } : a)),
    }));
    out.push(`## resolved levels ${h64hex(canonicalJson(levels))}`);
    await expect(out.join("\n") + "\n").toMatchFileSnapshot("__snapshots__/makersEqual.harbour.txt");
  });
});
