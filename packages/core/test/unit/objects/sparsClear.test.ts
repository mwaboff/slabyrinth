/**
 * Spars and sails over decks and houses (the owner's report: a spar with its furled sail lay across the raised after
 * deck at deck level beside the wheel, as if fallen, and a long bare spar stuck out aft from the aftermost masthead).
 * Over generated bodies (both hull builders, raised backs and fronts, 1 to 3 storeys, a house on deck) and every rig,
 * set and furled: every yard, boom, gaff, batten and sail keeps standing headroom over the deck or house actually under
 * it (`HEADROOM`, read where each piece stands, never at the mast's foot), and no gaff stands aloft without its sail.
 */
import { describe, expect, it } from "vitest";
import { placedBox, type Placed } from "../../../src/arrange/piece";
import type {
  ComposedObject,
  ObjectBody,
  ObjectPart,
  ObjectRig,
  ObjectSails,
} from "../../../src/contracts/plan";
import { buildObject, composed, composedParamsOf, createKit, HEADROOM, topUnder } from "../../../src/objects";
import { bodyFrame, decksOf, deckInset } from "../../../src/objects/body";
import { bodySpecOf } from "../../../src/objects/composed";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";

const cat = loadPalettes();
const KITS = {
  planked: createKit(createPlanRoles(cat, 7), "wood_town"),
  kit: createKit(createPlanRoles(cat, 7), "generic"),
};
const RIGS: ObjectRig[] = ["square", "fore_and_aft", "panel"];
const SAILS: ObjectSails[] = ["set", "furled"];

const BODIES: Array<{ name: string; kit: keyof typeof KITS; body: ObjectBody }> = [
  {
    name: "kit, raised back, 3 storeys",
    kit: "kit",
    body: {
      length: 30,
      form: "deep",
      raised: ["back"],
      storeys: [{ use: "hold" }, { use: "gun_deck" }, { use: "berth" }],
    },
  },
  { name: "kit, raised back", kit: "kit", body: { length: 26, form: "deep", raised: ["back"] } },
  {
    name: "planked, raised both, 2 storeys",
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
    name: "planked, raised back, pointed",
    kit: "planked",
    body: { length: 16, form: "deep", beam: 5, back: "pointed", raised: ["back"] },
  },
  { name: "planked flat", kit: "planked", body: { length: 18, form: "flat", beam: 6 } },
];

/** Three masts of one rig (the aftmost close to a raised deck's break), a house aft on the main deck. */
function obj(body: ObjectBody, rig: ObjectRig, sails: ObjectSails): ComposedObject {
  const mast = (id: string, along: number): ObjectPart => ({
    id,
    make: "mast",
    at: { along },
    opts: { rig, sails },
  });
  return {
    id: "o",
    at: [0, 0],
    heading: 0,
    body,
    parts: [
      { id: "hull", make: "shell" },
      mast("fore", 0.75),
      mast("main", 0.5),
      mast("mizzen", 0.3),
      {
        id: "deckhouse",
        make: "house",
        at: { along: 0.4 },
        size: { length: 2, width: 2 },
        opts: { walls: "open", roof: "roof" },
      },
    ],
  };
}

const RIGGED = /^mast \d+ (yards|boom|sails?|furled sails)$/;

/** The rigging pieces within headroom of what stands under them, in words (empty when all clear). */
function tooLow(o: ComposedObject, kitName: keyof typeof KITS): string[] {
  const kit = KITS[kitName];
  const params = composedParamsOf(o, "s");
  const d = bodyFrame(bodySpecOf(params), kit);
  const { surfaces } = decksOf(d, deckInset(d, kit));
  const built = buildObject(composed, params, kit);
  const out: string[] = [];
  for (const p of built.parts) {
    if (!RIGGED.test(p.name)) continue;
    for (const q of p.pieces) {
      const b = placedBox(q);
      // the built frame: the stations on +z, the left side on -x
      const under = topUnder(d, o.parts, surfaces, b.min.z, b.max.z, -b.max.x, -b.min.x);
      if (b.min.y < under + HEADROOM - 0.05)
        out.push(
          `${p.name} (${q.piece.variant.name}) at ${b.min.y.toFixed(2)}, ${(b.min.y - under).toFixed(2)} over what is under it`,
        );
    }
  }
  return out;
}

describe("spars and sails keep headroom over every deck and house under them", () => {
  for (const { name, kit, body } of BODIES)
    for (const rig of RIGS)
      for (const sails of SAILS)
        it(`${name}: ${rig}, ${sails}`, () => {
          expect(tooLow(obj(body, rig, sails), kit).slice(0, 4)).toEqual([]);
        });
});

describe("a gaff carries its sail or is not built", () => {
  for (const { name, kit, body } of BODIES)
    for (const sails of ["furled", "none"] as const)
      it(`${name}: fore-and-aft, ${sails}`, () => {
        const params = composedParamsOf(obj(body, "fore_and_aft", sails), "s");
        const built = buildObject(composed, params, KITS[kit]);
        for (const p of built.parts.filter((q) => / boom$/.test(q.name))) {
          const ys = p.pieces.map((q: Placed) => q.y);
          // one spar, the boom: nothing aloft over it
          expect(Math.max(...ys) - Math.min(...ys), p.name).toBeLessThan(0.5);
          expect(sails).not.toBe("none");
        }
      });
});
