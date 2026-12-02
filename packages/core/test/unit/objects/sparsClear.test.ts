/**
 * Spars and sails over decks and things on them (the owner's report: a spar with its furled sail lay across the raised
 * after deck at deck level beside the wheel, as if fallen, and a long bare spar stuck out aft from the aftermost
 * masthead; the review's: a set square sail hung into a house's roof under its mast, a boom and its sail passed
 * through a tall pole). Over generated bodies (both hull builders, raised backs and fronts or none, 1 to 3 storeys), a
 * house and a pole right under a mast and between masts, a short single-stage mast, every rig, set and furled: every
 * piece a mast hangs (yard, boom, gaff, batten, set or furled sail) keeps standing headroom over what stands under it.
 * Measured from the build itself, not the rule's own reading: the walking surfaces the body declares (decksOf, its
 * polygons) and the boxes of every piece the object's other parts built. No gaff stands aloft without its sail; and a
 * thing too tall to clear is stopped short of or the rig left out, and said.
 */
import { describe, expect, it } from "vitest";
import { placedBox, type Placed } from "../../../src/arrange/piece";
import type {
  ComposedObject,
  MapPlan,
  ObjectBody,
  ObjectPart,
  ObjectRig,
  ObjectSails,
} from "../../../src/contracts/plan";
import { buildObject, composed, composedParamsOf, createKit, HEADROOM } from "../../../src/objects";
import { bodyFrame, decksOf, deckInset } from "../../../src/objects/body";
import { bodySpecOf } from "../../../src/objects/composed";
import { closedOutline, halfWidthAt } from "../../../src/objects/outline";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { validatePlan } from "../../../src/plan";
import { planRules } from "../../../src/resolve";
import { WATER_LAYOUTS, waterScene } from "../../fixtures/waterLayouts";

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
  { name: "kit, no raised deck", kit: "kit", body: { length: 20, form: "deep", beam: 8, raised: [] } },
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
  {
    name: "planked flat, no raised deck",
    kit: "planked",
    body: { length: 18, form: "flat", beam: 6, raised: [] },
  },
];

/**
 * Three masts of one rig; a walled house right under the after mast, a pole beside the main mast under its yard, a
 * pole between the main and after masts under a boom; `short`: one single-stage mast of 6.
 */
function obj(body: ObjectBody, rig: ObjectRig, sails: ObjectSails, short = false): ComposedObject {
  const mast = (id: string, along: number, height?: number): ObjectPart => ({
    id,
    make: "mast",
    at: { along },
    ...(height !== undefined ? { size: { height } } : {}),
    opts: { rig, sails },
  });
  const parts: ObjectPart[] = short
    ? [mast("main", 0.55, 6)]
    : [
        mast("fore", 0.75),
        mast("main", 0.5),
        mast("mizzen", 0.3),
        { id: "deckhouse", make: "house", at: { along: 0.3 }, size: { length: 3, width: 3 } },
        { id: "flag", make: "pole", at: { along: 0.5, across: 1.5 }, size: { height: 3 } },
        { id: "staff", make: "pole", at: { along: 0.42 }, size: { height: 3 } },
      ];
  return { id: "o", at: [0, 0], heading: 0, body, parts: [{ id: "hull", make: "shell" }, ...parts] };
}

const RIGGED = /^mast \d+ (yards|boom|sails?|furled sails)$/;

/** The rigging pieces within headroom of what the build has under them, in words (empty when all clear). */
function tooLow(o: ComposedObject, kitName: keyof typeof KITS): string[] {
  const kit = KITS[kitName];
  const params = composedParamsOf(o, "s");
  const d = bodyFrame(bodySpecOf(params), kit);
  const { surfaces } = decksOf(d, deckInset(d, kit));
  const built = buildObject(composed, params, kit);
  // (the built frame: the stations on +z, the left side on -x; the decks' polygons in the body's frame, x along)
  const solids = built.parts
    .filter(
      (p) => !RIGGED.test(p.name) && !/^mast \d+( top)?$|^pennant$|shrouds$/.test(p.name) && p.body !== true,
    )
    .flatMap((p) => p.pieces.map((q) => ({ part: p.name, b: placedBox(q) })));
  const out: string[] = [];
  for (const p of built.parts) {
    if (!RIGGED.test(p.name)) continue;
    for (const q of p.pieces) {
      const b = placedBox(q);
      let under = -Infinity;
      let what = "";
      // a deck under any point of its plan box
      for (const s of surfaces) {
        const outline = closedOutline(s.polygon.filter((_, i) => i < s.polygon.length));
        for (let k = 0; k <= 8; k++) {
          const along = b.min.z + ((b.max.z - b.min.z) * k) / 8;
          const w = halfWidthAt(outline, along);
          if (w > 0 && Math.min(Math.abs(b.min.x), Math.abs(b.max.x)) <= w && s.y > under) {
            under = s.y;
            what = `deck ${s.id}`;
          }
        }
      }
      for (const s of solids)
        if (
          s.b.min.y < b.min.y &&
          s.b.max.x > b.min.x &&
          s.b.min.x < b.max.x &&
          s.b.max.z > b.min.z &&
          s.b.min.z < b.max.z &&
          s.b.max.y > under
        ) {
          under = s.b.max.y;
          what = s.part;
        }
      if (b.min.y < under + HEADROOM - 0.05)
        out.push(`${p.name} (${q.piece.variant.name ?? "?"}) ${(b.min.y - under).toFixed(2)} over ${what}`);
    }
  }
  return out;
}

describe("every piece a mast hangs keeps headroom over what the build has under it", () => {
  for (const { name, kit, body } of BODIES)
    for (const rig of RIGS)
      for (const sails of SAILS)
        it(`${name}: ${rig}, ${sails}`, () => {
          expect(tooLow(obj(body, rig, sails), kit).slice(0, 4)).toEqual([]);
          expect(tooLow(obj(body, rig, sails, true), kit).slice(0, 4)).toEqual([]);
        });
});

describe("the review's cases", () => {
  it("a set square sail over a walled house under its mast hangs clear of the roof", () => {
    const o: ComposedObject = {
      id: "o",
      at: [0, 0],
      heading: 0,
      body: { length: 20, form: "deep", beam: 8 },
      parts: [
        { id: "hull", make: "shell" },
        { id: "main", make: "mast", at: { along: 0.62 }, opts: { sails: "set" } },
        { id: "cabin", make: "house", at: { along: 0.62 }, size: { length: 3, width: 3 } },
      ],
    };
    expect(tooLow(o, "kit")).toEqual([]);
    // ...and no yard of a set sail is left bare by its lift: a sail hangs under every yard
    const built = buildObject(composed, composedParamsOf(o, "s"), KITS.kit);
    const yards = new Set(
      (built.parts.find((p) => p.name === "mast 1 yards")?.pieces ?? []).map((q) => q.y.toFixed(1)),
    );
    const heads = (built.parts.find((p) => p.name === "mast 1 sails")?.pieces ?? []).map(
      (q) => placedBox(q).max.y,
    );
    for (const y of yards)
      expect(
        heads.some((h) => Math.abs(h - Number(y)) < 0.4),
        `yard at ${y}`,
      ).toBe(true);
  });

  it("a boom and its sail never pass through a pole taller than they can clear: stopped short, and said", () => {
    const o: ComposedObject = {
      id: "o",
      at: [0, 0],
      heading: 0,
      body: { length: 18, form: "deep", beam: 8, raised: [] },
      parts: [
        { id: "hull", make: "shell" },
        { id: "main", make: "mast", at: { along: 0.72 }, opts: { rig: "fore_and_aft", sails: "set" } },
        { id: "flag", make: "pole", at: { along: 0.55 }, size: { height: 10 } },
      ],
    };
    const built = buildObject(composed, composedParamsOf(o, "s"), KITS.kit);
    const pole = built.parts.find((p) => p.name === "flag")?.pieces.map(placedBox) ?? [];
    const rig = built.parts.filter((p) => /^mast 1 (boom|sail)$/.test(p.name)).flatMap((p) => p.pieces);
    const through = rig.filter((q: Placed) => {
      const b = placedBox(q);
      return pole.some(
        (c) =>
          c.max.z > b.min.z &&
          c.min.z < b.max.z &&
          c.max.x > b.min.x &&
          c.min.x < b.max.x &&
          c.max.y > b.min.y,
      );
    });
    expect(through).toEqual([]);
    expect(built.unbuilt.find((u) => u.part === "main")?.why ?? "").toMatch(/"flag"/);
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

describe("on both water layouts, rigged and tucked bodies build with no error", () => {
  const rules = planRules(cat);
  for (const layout of WATER_LAYOUTS)
    for (const rig of RIGS)
      it(`${layout}, ${rig}`, () => {
        const ship: ComposedObject = {
          ...obj(
            { length: 26, form: "deep", raised: ["back"], storeys: [{ use: "hold" }, { use: "berth" }] },
            rig,
            "set",
          ),
          id: "ship",
          at: [30, 14],
          heading: 90,
          boardFrom: "left",
        };
        const plan: MapPlan = waterScene(layout, [ship]);
        expect(
          validatePlan(plan, rules)
            .issues.filter((i) => i.severity === "error")
            .map((i) => `${i.code} ${i.message}`),
        ).toEqual([]);
      });
});
