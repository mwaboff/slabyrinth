/**
 * A composed object placed by the plan word (generator 7) is built and reported in the plan's own words:
 * - every heading, form and a spread of lengths moored beside a quay builds with no validation error and no build error
 *   (the site's ladders keep clear of every doorway it makes);
 * - every issue shown to the model names only ids and paths its plan has (an issue about a deck, a room aboard, a
 *   ladder or a level the site made is the object's);
 * - a decked body with no gangway is one warning on the object saying what to change;
 * - placement is checked on the whole footprint: off the map, over another object, over a room: one error each;
 * - every floating body sits on the board's one water plane;
 * - a level filter keeps the whole object of the level asked for;
 * - every part is built or reported (validation refuses it, or the build says object_part_unbuilt and why).
 */
import { describe, expect, it } from "vitest";
import { realize } from "../../../src/compile";
import { verifyBuild } from "../../../src/compile/verify/verify";
import {
  OBJECT_BAYS,
  OBJECT_FITTINGS,
  OBJECT_FORMS,
  type ComposedObject,
  type MapPlan,
  type ObjectForm,
  type ObjectPart,
  type PlanIssue,
} from "../../../src/contracts/plan";
import { isObjectBody } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { validatePlan } from "../../../src/plan";
import { listElements } from "../../../src/plan/elements";
import { planRules, resolvePlan } from "../../../src/resolve";
import { loadPlan } from "../../fixtures";

const cat = loadPalettes();
const rules = planRules(cat);
const SIZE = 64;

/** A board with a timber quay along the side the object's left faces (looking forward), the object beside it. */
function moored(o: Omit<ComposedObject, "at">, side: "left" | "right" = "left"): MapPlan {
  // the quay is on the object's left: heading 0 (bow north) → west, 90 → north, 180 → east, 270 → south
  const quaySide = { 0: "W", 90: "N", 180: "E", 270: "S" }[o.heading];
  const q = 6;
  const rect =
    quaySide === "W"
      ? { x: 0, y: 0, w: q, h: SIZE }
      : quaySide === "E"
        ? { x: SIZE - q, y: 0, w: q, h: SIZE }
        : quaySide === "N"
          ? { x: 0, y: 0, w: SIZE, h: q }
          : { x: 0, y: SIZE - q, w: SIZE, h: q };
  const off = q + 6;
  const at: [number, number] =
    quaySide === "W"
      ? [off, 32]
      : quaySide === "E"
        ? [SIZE - off, 32]
        : quaySide === "N"
          ? [32, off]
          : [32, SIZE - off];
  const bounds = { x: 0, y: 0, w: SIZE, h: SIZE };
  return {
    schema: "slabyrinth/plan@1",
    generator: 7,
    id: "objects-placement",
    title: "moored",
    kind: "town",
    seed: 77,
    theme: "wood_town",
    entryLevel: "dock",
    levels: [
      {
        id: "bed",
        name: "Bed",
        elevation: -5.5,
        bounds,
        base: { type: "ground", material: "mud" },
        areas: [],
        openings: [],
        walls: [],
        features: [],
        terrain: [],
        labels: [],
      },
      {
        id: "dock",
        name: "Dock",
        elevation: 0,
        bounds,
        base: { type: "void" },
        areas: [
          {
            id: "quay",
            kind: "courtyard",
            name: "Quay",
            shape: { type: "rect", ...rect },
            floor: "bridge_wood",
            walls: "none",
          },
        ],
        openings: [],
        walls: [],
        features: [],
        terrain: [],
        labels: [],
        objects: [{ ...o, at, boardFrom: side }],
      },
    ],
    links: [],
  };
}

const PARTS: Record<ObjectForm, ObjectPart[]> = {
  open: [
    { id: "hull", make: "shell" },
    { id: "seats", make: "fitting", opts: { fitting: "thwarts" } },
    { id: "oars", make: "fitting", opts: { fitting: "oars" } },
  ],
  flat: [
    { id: "hull", make: "shell" },
    { id: "lamps", make: "fitting", opts: { fitting: "lantern" } },
  ],
  deep: [
    { id: "hull", make: "shell" },
    { id: "main", make: "mast", at: { along: 0.45 }, size: { height: 16 } },
    { id: "coils", make: "fitting", at: { on: "main", where: "foot" }, opts: { fitting: "coils" } },
    { id: "sprit", make: "spar" },
    { id: "helm", make: "fitting", opts: { fitting: "helm" } },
    { id: "lamps", make: "fitting", opts: { fitting: "lantern" } },
  ],
  raft: [
    { id: "deck", make: "shell" },
    { id: "load", make: "fitting", at: { along: 0.5 }, opts: { hint: "barrel" } },
  ],
};

/** Every id an issue may name: the plan's elements, its objects and their parts ("ship.main"). */
function planIds(plan: MapPlan): Set<string> {
  const out = new Set(listElements(plan).map((e) => e.id));
  for (const lv of plan.levels)
    for (const o of lv.objects ?? []) for (const p of o.parts) out.add(`${o.id}.${p.id}`);
  return out;
}

/** Does a JSON pointer name something in the plan? */
function pointsInto(plan: MapPlan, path: string): boolean {
  let cur: unknown = plan;
  for (const k of path.split("/").slice(1)) {
    if (cur === null || typeof cur !== "object" || !(k in (cur as Record<string, unknown>))) return false;
    cur = (cur as Record<string, unknown>)[k];
  }
  return true;
}

/** Issues that name what the plan does not have: an id, a level, a path, or a site id ("x~y") in the words. */
function foreign(plan: MapPlan, issues: readonly PlanIssue[]): string[] {
  const ids = planIds(plan);
  return issues
    .filter(
      (i) =>
        (i.elementId !== undefined && !ids.has(i.elementId)) ||
        (i.levelId !== undefined && !plan.levels.some((l) => l.id === i.levelId)) ||
        (i.path !== undefined && !pointsInto(plan, i.path)) ||
        /[a-z]~[a-z]/.test(`${i.message} ${i.hint ?? ""}`),
    )
    .map((i) => `${i.code} ${i.elementId ?? ""} ${i.path ?? ""}: ${i.message}`);
}

const errorsOf = (plan: MapPlan): string[] => {
  const issues = validatePlan(plan, rules).issues;
  const resolved = resolvePlan(plan, cat);
  const verify = verifyBuild(resolved, realize(resolved, cat), cat, { plan });
  return [
    ...issues.filter((i) => i.severity === "error").map((i) => `${i.code} ${i.message}`),
    ...verify.diagnostics.filter((d) => d.severity === "error").map((d) => `${d.code} ${d.message}`),
    ...foreign(plan, issues),
  ];
};

describe("composed objects placed by the plan word", () => {
  const cases: Array<[ObjectForm, number]> = [
    ["deep", 20],
    ["deep", 27],
    ["flat", 15],
    ["open", 6],
  ];
  for (const heading of [0, 90, 180, 270] as const)
    for (const [form, length] of cases)
      it(`a ${form} body ${length} long heading ${heading} builds with no error, in the plan's words`, () => {
        const plan = moored({ id: "ship", heading, body: { length, form }, parts: PARTS[form] });
        expect(errorsOf(plan)).toEqual([]);
      });

  it("reports a decked body with no gangway as one warning on the object, saying what to change", () => {
    const plan = moored(
      { id: "ship", heading: 90, body: { length: 22, form: "deep" }, parts: PARTS.deep },
      "right",
    );
    const issues = validatePlan(plan, rules).issues;
    expect(foreign(plan, issues)).toEqual([]);
    const cut = issues.filter((i) => i.code === "unreachable");
    expect(cut.map((i) => [i.elementId, i.path])).toEqual([["ship", "/levels/1/objects/0"]]);
    // (the true cause: ground lies on the other side)
    expect(cut[0]?.message).toMatch(
      /boardFrom "right" faces open water; dry ground lies \d+ cells off its left side/,
    );
    expect(cut[0]?.hint).toMatch(/write boardFrom "left"/);
  });

  it("checks placement on the whole footprint: off the map, over another object, over a room", () => {
    const off = moored({ id: "ship", heading: 90, body: { length: 30, form: "deep" }, parts: PARTS.deep });
    const dock = off.levels[1] as MapPlan["levels"][number];
    (dock.objects as ComposedObject[])[0] = {
      ...(dock.objects as ComposedObject[])[0],
      at: [4, 30],
    } as ComposedObject;
    const e1 = validatePlan(off, rules).issues.filter((i) => i.severity === "error");
    expect(e1.map((i) => [i.code, i.elementId])).toEqual([["object_invalid", "ship"]]);
    expect(e1[0]?.message).toMatch(
      /sticks out of level "dock": its hull reaches \d+ cells past the west edge/,
    );
    expect(e1[0]?.hint).toMatch(/move it to at: \[/);

    const two = moored({ id: "ship", heading: 90, body: { length: 22, form: "deep" }, parts: PARTS.deep });
    const d2 = two.levels[1] as MapPlan["levels"][number];
    d2.objects = [
      ...(d2.objects ?? []),
      { id: "barge", at: [34, 14], heading: 90, body: { length: 16, form: "flat" }, parts: PARTS.flat },
    ];
    const e2 = validatePlan(two, rules).issues.filter((i) => i.severity === "error");
    expect(e2.map((i) => [i.code, i.elementId])).toEqual([["object_invalid", "barge"]]);
    expect(e2[0]?.message).toMatch(/overlaps object "ship"/);

    const room = moored({ id: "ship", heading: 90, body: { length: 22, form: "deep" }, parts: PARTS.deep });
    const d3 = room.levels[1] as MapPlan["levels"][number];
    d3.areas.push({
      id: "shed",
      kind: "room",
      name: "Shed",
      shape: { type: "rect", x: 30, y: 10, w: 4, h: 4 },
      floor: "wood_plank",
    });
    const e3 = validatePlan(room, rules).issues.filter(
      (i) => i.severity === "error" && i.elementId === "ship",
    );
    expect(e3.map((i) => i.code)).toEqual(["object_invalid"]);
    expect(e3[0]?.message).toMatch(/stands over "shed"/);
  });

  it("floats every body on the board's one water plane", () => {
    const plan = moored({ id: "ship", heading: 90, body: { length: 22, form: "deep" }, parts: PARTS.deep });
    const d = plan.levels[1] as MapPlan["levels"][number];
    d.objects = [
      ...(d.objects ?? []),
      { id: "dinghy", at: [50, 16], heading: 90, body: { length: 6, form: "open" }, parts: PARTS.open },
    ];
    const r = resolvePlan(plan, cat);
    const bases = new Map(
      r.levels.flatMap((l) =>
        (l.arrangements ?? []).filter(isObjectBody).map((a) => [a.id.split(/[#@]/)[0], a.base] as const),
      ),
    );
    expect(bases.get("dinghy")).toBe(bases.get("ship"));
  });

  it("keeps the whole object of a level asked for alone", () => {
    const plan = loadPlan("tern-cove-landing-v1");
    const all = resolvePlan(plan, cat);
    const one = resolvePlan(plan, cat, { levels: ["landing"] });
    const bodies = (r: typeof all): number =>
      r.levels
        .flatMap((l) => (l.arrangements ?? []).filter(isObjectBody))
        .reduce((n, a) => n + a.pieces.length, 0);
    expect(bodies(one)).toBeGreaterThan(0);
    // every level of the landing's objects (the decks below and above; the lighter's hold half a tile under the ship's,
    // its waterline on the ship's plane, its raised deck lifted back to the ship's), not the bed's
    expect(one.levels.map((l) => l.id)).toEqual([
      "landing~below2",
      "landing~below",
      "landing",
      "landing~above",
    ]);
    expect(bodies(one)).toBeLessThanOrEqual(bodies(all));
  });

  it("builds or reports every fitting and bay row on every form", () => {
    const seen: string[] = [];
    for (const form of OBJECT_FORMS) {
      const extra: ObjectPart[] = [
        ...OBJECT_FITTINGS.filter((f) => f !== "coils").map((f): ObjectPart => ({
          id: `f_${f}`,
          make: "fitting",
          opts: { fitting: f },
        })),
        ...OBJECT_BAYS.map((b): ObjectPart => ({ id: `b_${b}`, make: "bay_row", opts: { bay: b } })),
        { id: "m", make: "mast", at: { along: 0.5 }, size: { height: 10 } },
        { id: "c", make: "fitting", at: { on: "m", where: "foot" }, opts: { fitting: "coils" } },
        { id: "s", make: "spar" },
        { id: "w", make: "band" },
      ];
      const parts: ObjectPart[] = [{ id: "hull", make: "shell" }, ...extra];
      const plan = moored({
        id: "ship",
        heading: 90,
        body: { length: form === "open" ? 6 : 22, form },
        parts,
      });
      const v = validatePlan(plan, rules);
      const refused = new Set(
        v.issues
          .filter((i) => i.code === "object_invalid")
          .map((i) => parts[Number(/parts\/(\d+)/.exec(i.path ?? "")?.[1])]?.id),
      );
      // build what validation keeps and look for each part's pieces or its unbuilt warning
      const kept = parts.filter((p) => !refused.has(p.id));
      const ok = moored({
        id: "ship",
        heading: 90,
        body: { length: form === "open" ? 6 : 22, form },
        parts: kept,
      });
      const r = resolvePlan(ok, cat);
      const unbuilt = new Set(
        r.issues
          .filter((i) => i.code === "object_part_unbuilt")
          .map((i) => /part "([^"]+)"/.exec(i.message)?.[1]),
      );
      for (const p of parts)
        seen.push(
          `${form} ${p.id} ${refused.has(p.id) ? "refused" : unbuilt.has(p.id) ? "reported" : "built"}`,
        );
    }
    // every part is one of the three, and the refusals are the form rules
    expect(seen.filter((s) => s.endsWith("refused")).sort()).toEqual(
      [
        "open f_lantern refused",
        "open f_capstan refused",
        "open f_boat refused",
        "open b_guns refused",
        "open b_stores refused",
        "flat f_boat refused",
        "flat f_thwarts refused",
        "flat f_oars refused",
        "deep f_thwarts refused",
        "deep f_oars refused",
        // a raft is a platform: none of the fittings where they belong on a hull (its things go by hint)
        "raft f_lantern refused",
        "raft f_capstan refused",
        "raft f_boat refused",
        "raft f_thwarts refused",
        "raft f_oars refused",
        "raft b_guns refused",
        "raft b_stores refused",
      ].sort(),
    );
    expect(seen.length).toBe(OBJECT_FORMS.length * (1 + OBJECT_FITTINGS.length - 1 + OBJECT_BAYS.length + 4));
  });
});
