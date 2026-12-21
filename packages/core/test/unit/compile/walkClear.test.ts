/**
 * No stage of the newest generator (8 and later) leaves a tile in a cell the plan keeps clear for walking (a way beside a passage, stairs, links,
 * ramps; a room's lanes and door aprons: resolve/recipes/keepClear.ts) that generator 7 leaves clear, both as the game
 * draws them (test/sweep/walkClear.ts). The joint closer once filled a moored hull's entry port, a hole its storey run
 * is left with on purpose, with the kit's own one-cell piece: a run's hole where a way crosses is the thing's opening,
 * never a joint (arrange/joints.ts KeptClear, objects/body.ts bodyWays).
 */
import { describe, expect, it } from "vitest";
import { GENERATOR_VERSION } from "../../../src/contracts/plan";
import { GENERATOR_TEST_PLANS, STORED_PLANS, loadPlan, type StoredPlan } from "../../fixtures";
import { newlyTaken, walkClearTaken } from "../../sweep/walkClear";

/**
 * Cells a build at the newest generator takes that generator 7 leaves clear, by plan, each with why it is not this guard's to
 * fail (a different stage's own unit, reported).
 */
const KNOWN: Partial<Record<StoredPlan, readonly string[]>> = {
  // the cave rock's toe, laid on the grid by its own arithmetic (compile/realize/rockWalls.ts, generator 8
  // `tilesOnGrid`) at the grid point below where generator 7's fraction lay: the game's snap of 7 takes the lane cell
  // on the other side (a trade of one lane cell for another, not the closer's); its own unit
  "example-a": ["l2 20,19 lane"],
  // generator 8 `storeyLevels`: the lane from c4's door to the foot of the ladder up its storeys runs along the wall
  // band (anchors/zones.ts), past a door jamb's filler (generator 8's jambPosts, so no tile of 7) that reaches into the
  // cell further than a wall hug; the jamb is the door's, not in the way. The way up's own search is unit 4's
  "gable-ends-street-v1": ["g 41,7 lane"],
};

describe("walk-clear cells at the newest generator (against 7 as the game draws it)", () => {
  it("a moored hull's entry port stays open: no tile in the way the gangway comes aboard by", () => {
    const plan = loadPlan("round-ends-mooring-v1");
    const now = walkClearTaken(plan, GENERATOR_VERSION);
    // (the port is the hull's side beside the entry door the site opens: a way cell of the jetty level)
    expect([...now.keys()].filter((k) => k.startsWith("jetty ") && k.endsWith(" way"))).toEqual(
      [...walkClearTaken(plan, 7).keys()].filter((k) => k.startsWith("jetty ") && k.endsWith(" way")),
    );
    expect([...newlyTaken(plan)]).toEqual([]);
  });

  it("every stored plan: no tile takes a walk-clear cell that generator 7 leaves clear", () => {
    const found: string[] = [];
    for (const name of [...STORED_PLANS, ...GENERATOR_TEST_PLANS]) {
      const known = new Set(KNOWN[name] ?? []);
      for (const [cell, piece] of newlyTaken(loadPlan(name)))
        if (!known.has(cell)) found.push(`${name}: ${cell} (${piece})`);
    }
    expect(found).toEqual([]);
  }, 120_000);
});
