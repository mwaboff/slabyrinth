/**
 * No field of the object word is accepted and then ignored (review of PR 11, item 2). For every field and every value
 * the schema allows on a body, and on the part that takes it, on every form: the build with each value differs from
 * the builds with the others (one value may be the default, the build with the field left out), or validation names
 * the field. The cases come from the schema, so a new field or value is covered the day it is added (a new part
 * field without a host part here fails the test).
 */
import { describe, expect, it } from "vitest";
import { placedBox } from "../../../src/arrange/piece";
import type { ComposedObject, ObjectBody, ObjectForm, ObjectPart } from "../../../src/contracts/plan";
import { OBJECT_FORMS } from "../../../src/contracts/plan";
import { buildObject, composed, composedParamsOf, createKit } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { createPlanRoles } from "../../../src/palette/planRoles";
import { objectProblems } from "../../../src/plan/composedObjects";
import { ObjectBodySchema, ObjectPartSchema } from "../../../src/plan/schema";

const kit = createKit(createPlanRoles(loadPalettes(), 7), "wood_town");

interface Def {
  readonly type: string;
  readonly innerType?: Schema;
  readonly element?: Schema;
  readonly shape?: Record<string, Schema>;
  readonly entries?: Record<string, string>;
  readonly checks?: ReadonlyArray<{ _zod: { def: { check: string; value: number } } }>;
}
interface Schema {
  readonly def: Def;
}
/** The schema under its optional wrapper. */
const bare = (s: Schema): Schema =>
  s.def.type === "optional" || s.def.type === "exact_optional" ? bare(s.def.innerType as Schema) : s;

/** Sample values the schema allows: each enum value, two numbers, two words, arrays of the element's values. */
function values(s0: Schema): unknown[] {
  const s = bare(s0);
  const d = s.def;
  if (d.type === "enum") return Object.values(d.entries ?? {});
  if (d.type === "number") {
    const lo = d.checks?.find((c) => c._zod.def.check === "greater_than")?._zod.def.value ?? 0;
    const hi = d.checks?.find((c) => c._zod.def.check === "less_than")?._zod.def.value ?? lo + 4;
    return [lo + 0.3 * (hi - lo), lo + 0.7 * (hi - lo)].map((v) => Math.round(v * 4) / 4);
  }
  if (d.type === "string") return ["barrel", "crate"];
  if (d.type === "array") {
    const el = bare(d.element as Schema);
    if (el.def.type === "enum") return [[], ...values(el).map((v) => [v]), values(el)];
    if (el.def.type === "object")
      // (storeys: one of each use over a hold)
      return values((el.def.shape ?? {}).use as Schema).map((u) => [{ use: "hold" }, { use: u }]);
  }
  return [];
}

const hash = (b: ReturnType<typeof buildObject>): string =>
  JSON.stringify([
    b.parts.map((p) => [
      p.name,
      p.pieces.map(
        (q) =>
          `${q.piece.variant.name ?? ""}@${q.x.toFixed(2)},${q.y.toFixed(2)},${q.z.toFixed(2)},${String(q.yaw)}`,
      ),
    ]),
    b.spaces.map((s) => s.id),
  ]);

/** The part each opts field is tried on, and where it goes. */
const HOSTS: Readonly<Record<string, ObjectPart>> = {
  sails: { id: "x", make: "mast", at: { along: 0.5 }, size: { height: 10 } },
  rig: { id: "x", make: "mast", at: { along: 0.5 }, size: { height: 10 }, opts: { sails: "set" } },
  broken: { id: "x", make: "mast", at: { along: 0.5 }, size: { height: 10 } },
  bay: { id: "x", make: "bay_row" },
  fitting: { id: "x", make: "fitting" },
  // (forward of a flat body's open waist, aft of the tapering bow)
  hint: { id: "x", make: "fitting", at: { along: 0.7 } },
  facing: { id: "x", make: "fitting", at: { along: 0.7, across: 0.3 }, opts: { hint: "cart" } },
  side: { id: "x", make: "row", opts: { hint: "barrel" } },
  place: { id: "x", make: "row", opts: { hint: "barrel" } },
  walls: { id: "x", make: "house", at: { along: 0.62 }, size: { length: 1.5, width: 1.5, height: 2 } },
  roof: { id: "x", make: "house", at: { along: 0.62 }, size: { length: 1.5, width: 1.5, height: 2 } },
  // (both ends over one deck: a flat body's waist and its raised end differ more than a level line hides)
  sag: {
    id: "x",
    make: "line",
    from: { along: 0.65, across: 0.5, height: 1 },
    to: { along: 0.9, across: 0.5, height: 1 },
  },
};

/**
 * The part fields beyond opts, each with the part it is tried on and two or more values a maker may take; every field
 * of the part schema must be here (a new one without a row fails), and each value changes the build or is refused.
 */
const PART_FIELDS: Readonly<Record<string, { host: ObjectPart; values: unknown[] }>> = {
  at: {
    host: { id: "x", make: "fitting", opts: { hint: "barrel" } },
    values: [{ along: 0.65 }, { along: 0.75, across: 0.5 }, { along: 0.7, deck: "main" }],
  },
  size: {
    host: { id: "x", make: "house", at: { along: 0.62 }, opts: { walls: "open" } },
    values: [
      { length: 1.5, width: 1.5, height: 2 },
      { length: 1, width: 1.5, height: 2 },
      { length: 1.5, width: 1, height: 3 },
    ],
  },
  repeat: {
    host: { id: "x", make: "row", opts: { hint: "barrel" } },
    values: [{ count: 1 }, { count: 2, pitch: 1.5 }, { pitch: 1.2 }],
  },
  from: {
    host: { id: "x", make: "line", to: { along: 0.8, across: 0.5, height: 1 } },
    values: [
      { along: 0.2, across: 0.5, height: 1 },
      { along: 0.3, across: -0.5, height: 2 },
    ],
  },
  to: {
    host: { id: "x", make: "line", from: { along: 0.2, across: 0.5, height: 1 } },
    values: [
      { along: 0.8, across: 0.5, height: 1 },
      { along: 0.7, across: 1, height: 0.5 },
    ],
  },
};

/** A body of each form long enough for its raised decks and a house (stated beam: off the kit's grid hull too). */
const bodyOf = (form: ObjectForm): ObjectBody => ({
  length: form === "open" ? 8 : 22,
  form,
  beam: form === "open" ? 2.6 : 6,
});

/** The outcome of one object: refused (naming the field), or its build. */
function outcome(o: ComposedObject, field: string): string {
  const problems = objectProblems(o).filter((p) => p.path.includes(field) || p.message.includes(field));
  if (problems.length > 0) return "refused";
  const b = buildObject(composed, composedParamsOf(o, "s"), kit);
  // (what the build says of a part, built short or otherwise, is the build's answer too)
  return JSON.stringify([hash(b), b.unbuilt, [...b.made], composedParamsOf(o, "s").storeys ?? []]);
}

const obj = (body: ObjectBody, parts: ObjectPart[] = []): ComposedObject => ({
  id: "o",
  at: [0, 0],
  heading: 0,
  body,
  parts: [{ id: "hull", make: "shell" }, ...parts],
});

describe("a planked gun deck has its ports and guns", () => {
  it("a 22-long planked two-decker: ports cut in its side and a gun in each, where a berth deck has none", () => {
    const two = (use: "gun_deck" | "berth"): ReturnType<typeof buildObject> =>
      buildObject(
        composed,
        composedParamsOf(
          obj({ length: 22, form: "deep", beam: 6, storeys: [{ use: "hold" }, { use }] }),
          "s",
        ),
        kit,
      );
    const guns = two("gun_deck").parts.find((p) => p.name === "gun deck guns")?.pieces ?? [];
    expect(guns.length).toBeGreaterThanOrEqual(8);
    expect(guns.filter((q) => q.x < 0).length).toBe(guns.length / 2);
    expect(two("berth").parts.some((p) => p.name === "gun deck guns")).toBe(false);
    // each gun's port is open: no plank of the side across its muzzle's height at its station, on its side
    const shut = (b: ReturnType<typeof buildObject>, g: (typeof guns)[number]): boolean =>
      (b.parts.find((p) => p.name === "hull")?.pieces ?? []).some((q) => {
        const x = placedBox(q);
        return (
          Math.sign(x.min.x + x.max.x) === Math.sign(g.x) &&
          x.min.z < g.z + 0.3 &&
          x.max.z > g.z - 0.3 &&
          x.min.y < g.y + 1.1 &&
          x.max.y > g.y + 0.8
        );
      });
    const gunDeck = two("gun_deck");
    expect(guns.filter((g) => shut(gunDeck, g))).toEqual([]);
    // (the same stations on a berth deck are planked shut)
    expect(guns.filter((g) => shut(two("berth"), g)).length).toBe(guns.length);
  });
});

describe("every field of the object word changes the build, or validation names it", () => {
  const opts = bare(ObjectPartSchema.shape.opts as unknown as Schema).def.shape ?? {};
  it("every part option has a part to try it on", () => {
    expect(Object.keys(opts).filter((k) => HOSTS[k] === undefined)).toEqual([]);
  });

  it("every part field has a row in PART_FIELDS", () => {
    const fields = Object.keys(ObjectPartSchema.shape).filter((k) => !["id", "make", "opts"].includes(k));
    expect(fields.filter((k) => PART_FIELDS[k] === undefined)).toEqual([]);
  });

  for (const form of OBJECT_FORMS)
    it(`part fields (at, size, repeat, from, to) on a ${form} body`, () => {
      const silent: string[] = [];
      for (const [field, { host, values: vs }] of Object.entries(PART_FIELDS)) {
        const outs = vs.map((v) => outcome(obj(bodyOf(form), [{ ...host, [field]: v }]), field));
        const refused = outs.filter((o) => o === "refused").length;
        if (outs.every((o) => o === "refused")) continue;
        if (new Set(outs).size + Math.max(0, refused - 1) < vs.length)
          silent.push(`${field} (${vs.length} values, ${new Set(outs).size} builds)`);
      }
      expect(silent).toEqual([]);
    });

  // (the body fields on the ship kit's hull too: a decked body on its grid, 8 wide)
  it("body fields on the kit's hull", () => {
    const silent: string[] = [];
    const kitBody: ObjectBody = { length: 20, form: "deep", beam: 8 };
    for (const [field, s] of Object.entries(ObjectBodySchema.shape as unknown as Record<string, Schema>)) {
      if (["form", "length", "beam"].includes(field)) continue;
      const vs = values(s);
      const outs = vs.map((v) => outcome(obj({ ...kitBody, [field]: v }), field));
      const refused = outs.filter((o) => o === "refused").length;
      if (new Set(outs).size + Math.max(0, refused - 1) < vs.length)
        silent.push(`${field} (${vs.length} values, ${new Set(outs).size} builds)`);
    }
    expect(silent).toEqual([]);
  });

  for (const form of OBJECT_FORMS) {
    it(`body fields on a ${form} body`, () => {
      const silent: string[] = [];
      for (const [field, s] of Object.entries(ObjectBodySchema.shape as unknown as Record<string, Schema>)) {
        if (field === "form" || field === "length") continue;
        const vs = values(s);
        const seen = new Set(vs.map((v) => outcome(obj({ ...bodyOf(form), [field]: v }), field)));
        // (refusals count as named; every value either differs or is refused, one may be the default)
        const refused = vs.filter(
          (v) => outcome(obj({ ...bodyOf(form), [field]: v }), field) === "refused",
        ).length;
        if (seen.size + Math.max(0, refused - 1) < vs.length)
          silent.push(`${field} (${vs.length} values, ${seen.size} builds)`);
      }
      expect(silent).toEqual([]);
    });

    it(`part options on a ${form} body`, () => {
      const silent: string[] = [];
      for (const [field, s] of Object.entries(opts)) {
        const host = HOSTS[field] as ObjectPart;
        const vs = values(s);
        const outs = vs.map((v) =>
          outcome(obj(bodyOf(form), [{ ...host, opts: { ...host.opts, [field]: v } }]), field),
        );
        // (a host part its form refuses outright says nothing about this field)
        if (objectProblems(obj(bodyOf(form), [host])).length > 0 && outs.every((o) => o === "refused"))
          continue;
        const refused = outs.filter((o) => o === "refused").length;
        if (new Set(outs).size + Math.max(0, refused - 1) < vs.length)
          silent.push(`${field} (${vs.length} values, ${new Set(outs).size} builds)`);
      }
      expect(silent).toEqual([]);
    });
  }
});
