/**
 * What the model wrote and an object's ground refused is said (generator 7): a terrain op left alone on an object's
 * ground (wholly or partly), a dress or scatter op whose pieces fell on it, a feature of the plan's own in a hull; each
 * issue names the op or feature, the object and how much, with a fix in plan terms, and never the false "no open floor"
 * reason. What the generator made by itself (rock bands, a room's things, cover) is left out silently.
 */
import { describe, expect, it } from "vitest";
import type { MapPlan, TerrainOp } from "../../../src/contracts/plan";
import { loadPalettes } from "../../../src/palette";
import { resolvePlan } from "../../../src/resolve";
import { loadPlan } from "../../fixtures";
import { OBJECT_SETTINGS } from "../../fixtures/objectSettings";
import { objectRefusalHint, REFUSAL_LEVERS, refusalSeverity } from "../../../src/resolve/level/terrain";

const cat = loadPalettes();

/** The gull wharf (the ship "kestrel" at 21,13, 26 long, bow east) with the plan's own ops and features added. */
function wharf(terrain: TerrainOp[], features: MapPlan["levels"][number]["features"] = []): MapPlan {
  const p = loadPlan("gull-wharf-natural-v1");
  const lv = p.levels[0] as MapPlan["levels"][number];
  lv.terrain = terrain;
  lv.features = [...lv.features, ...features];
  return p;
}

const about = (p: MapPlan, id: string): string[] =>
  resolvePlan(p, cat)
    .issues.filter((i) => i.elementId === id)
    .map((i) => `${i.severity} ${i.code}: ${i.message} | ${i.hint ?? ""}`);

describe("what the model wrote and an object refused is said, with the object and how much", () => {
  it("a paint wholly on the ship: every cell named as the ship's, not 'no open floor'", () => {
    const said = about(
      wharf([
        {
          id: "ford",
          op: "paint",
          layer: "over",
          material: "water_shallow",
          shape: { type: "rect", x: 16, y: 13, w: 8, h: 4 },
        },
      ]),
      "ford",
    );
    expect(said).toEqual([
      expect.stringMatching(
        /^warning no_effect: terrain op "ford" \(paint\): 32 of the 32 cells .*object "kestrel".*left alone, so it changed nothing \| .*"kestrel"/,
      ),
    ]);
    expect(said.join()).not.toMatch(/open floor|rock or void|add an area/);
  });

  it("a paint partly on the ship: the part refused is counted, the rest painted", () => {
    const said = about(
      wharf([
        {
          id: "shoal",
          op: "paint",
          layer: "over",
          material: "water_shallow",
          shape: { type: "rect", x: 2, y: 13, w: 12, h: 4 },
        },
      ]),
      "shoal",
    );
    expect(said).toEqual([
      expect.stringMatching(
        /^(warning|info) no_effect: terrain op "shoal" \(paint\): \d+ of the 48 cells .*object "kestrel".*left alone \|.*shape/,
      ),
    ]);
    // (loud only when the ship took half or more of it)
    const n = Number(/: (\d+) of the 48/.exec(said[0] ?? "")?.[1]);
    expect(said[0]?.startsWith(refusalSeverity(n, 48))).toBe(true);
    expect(said.join()).not.toMatch(/changed nothing/);
  });

  it("a level-wide op that could not help overlapping the ship, and kept most of its effect, is a note: checks clean", () => {
    const p = wharf([{ id: "bumps", op: "uneven", amount: 1 }]);
    const said = about(p, "bumps");
    expect(said).toEqual([
      expect.stringMatching(
        /^info no_effect: terrain op "bumps" \(uneven\): \d+ of the \d+ cells .*\| .*exclude/,
      ),
    ]);
    expect(said.join()).not.toMatch(/shape/);
    expect(
      resolvePlan(p, cat).issues.filter((i) => i.elementId === "bumps" && i.severity !== "info"),
    ).toEqual([]);
  });

  it("a dress of the water the ship floats in is a note, and never sends it to 'the areas beside it'", () => {
    // (the forest river's barge, its river dressed by name as a model writes it)
    const river = (OBJECT_SETTINGS[0] as readonly [string, () => MapPlan])[1]();
    const lv = river.levels[0] as MapPlan["levels"][number];
    lv.terrain = [{ id: "wet", op: "dress", area: "water", preset: "overgrown", density: 0.9 }];
    // (the kit's barge, 8 wide: wide enough that the dress always meets it; unstated, a 14-long barge is a narrow
    // planked hull, objects/body.ts `hullProportions`)
    const heron = lv.objects?.find((o) => o.id === "heron");
    if (heron) heron.body = { ...heron.body, beam: 8 };
    const said = about(river, "wet");
    expect(said.filter((s) => /fell on object/.test(s))).toEqual([
      expect.stringMatching(/^info no_effect: dress "wet": .*fell on object "heron".* \| .*move the object/),
    ]);
    expect(said.join()).not.toMatch(/beside it/);
  });

  it("every kind of op is offered only levers it has", () => {
    // the fields of each op kind a hint may name (typed: a field the kind lacks does not compile)
    const FIELDS: { readonly [K in TerrainOp["op"]]: ReadonlyArray<keyof Extract<TerrainOp, { op: K }>> } = {
      paint: ["shape"],
      height: ["shape"],
      noise: ["shape"],
      path: ["points", "connect"],
      scatter: ["shape", "exclude"],
      dress: [],
      chasm: ["points"],
      platform: ["shape"],
      stairs: ["from", "to"],
      uneven: ["shape", "exclude"],
      outcrop: ["shape"],
      floor_opening: ["shape"],
    };
    const shape = { type: "rect" as const, x: 0, y: 0, w: 2, h: 2 };
    const examples: TerrainOp[] = [
      { id: "a", op: "paint", shape, material: "mud" },
      { id: "b", op: "height", shape, delta: 1 },
      { id: "c", op: "noise", shape, material: "mud", coverage: 0.5 },
      {
        id: "d",
        op: "path",
        points: [
          [0, 0],
          [3, 3],
        ],
        width: 1,
        material: "dirt",
      },
      { id: "e", op: "path", connect: ["x", "y"], width: 1, material: "dirt" },
      { id: "f", op: "scatter", feature: "rock", density: 0.5 },
      { id: "g", op: "scatter", feature: "rock", density: 0.5, shape },
      { id: "h", op: "dress", preset: "camp" },
      { id: "i", op: "dress", area: "x", preset: "camp" },
      {
        id: "j",
        op: "chasm",
        points: [
          [0, 0],
          [3, 3],
        ],
        width: 2,
      },
      { id: "k", op: "platform", shape },
      { id: "l", op: "stairs", from: [0, 0], to: [0, 3] },
      { id: "m", op: "uneven" },
      { id: "n", op: "uneven", shape },
      { id: "o", op: "outcrop", shape },
      { id: "p", op: "floor_opening", shape },
    ];
    for (const op of examples) {
      const levers = (REFUSAL_LEVERS[op.op] as (o: TerrainOp) => readonly string[])(op);
      const allowed = FIELDS[op.op] as readonly string[];
      expect(
        levers.filter((f) => !allowed.includes(f)),
        op.id,
      ).toEqual([]);
      // a shape is a lever only where the op has one; a dress never names areas beside
      if ((op as { shape?: unknown }).shape === undefined) expect(levers, op.id).not.toContain("shape");
      const hint = objectRefusalHint(op, '"ship"');
      for (const f of levers) expect(hint, op.id).toMatch(new RegExp(`\\b${f}\\b`));
      expect(hint, op.id).not.toMatch(/beside it/);
    }
  });

  it("a scatter aimed over the ship: its pieces on it are counted and left out", () => {
    const said = about(
      wharf([
        {
          id: "weed",
          op: "scatter",
          feature: "reeds",
          density: 0.9,
          avoid: [],
          shape: { type: "rect", x: 10, y: 9, w: 24, h: 10 },
        },
      ]),
      "weed",
    );
    expect(said).toEqual([
      expect.stringMatching(
        /^warning no_effect: scatter "weed": \d+ of its \d+ pieces fell on object "kestrel".*left out.* \| .*exclude/,
      ),
    ]);
  });

  it("a feature of the plan's own on the deck: named with the ship", () => {
    const said = about(wharf([], [{ id: "deck_crate", type: "crate", at: [20, 13] }]), "deck_crate");
    expect(said).toEqual([
      expect.stringMatching(/^warning feature_blocked: feature "deck_crate" stands inside object "kestrel"/),
    ]);
  });

  it("what the generator made by itself is left out silently", () => {
    const r = resolvePlan(wharf([]), cat);
    expect(r.issues.filter((i) => /fell on object|were left out|left alone/.test(i.message))).toEqual([]);
  });
});
