/**
 * Generator 8 (`tilesOnGrid`): a stage that owns its arithmetic stores its tiles on the game's grid by construction;
 * the grid net behind every stage (compile/realize/tileGrid.ts) is a safety net, not the way tiles get there. Read over
 * every stored plan at the newest generator from its golden's detail file (one `grid net stage <stage>: <n>` line per stage
 * whose tiles the net moved: test/golden/goldenRecord.ts; the golden test keeps that file equal to the builds), so a
 * later stage cannot quietly go off the grid again: a stage not listed in NET_STAGES (test/sweep/seeds.ts, which the
 * sweep holds every build at every seed to) must show no such line.
 */
import { describe, expect, it } from "vitest";
import { readDetail } from "../../golden/newest/runs";
import { NET_STAGES, offGrid } from "../../sweep/seeds";

const STAGE_LINE = / grid net stage (.+): (\d+)$/;

describe("a stage that owns its arithmetic stores its tiles on the game's grid (generator 8 on)", () => {
  const detail = readDetail();

  it("reads the net's moves by stage from the golden", () => {
    // (the caves' rock moved by the hundred before the mass planner laid it on the grid itself)
    expect([...detail.values()].flat().some((l) => / grid net /.test(l))).toBe(true);
  });

  // (a run at an older generator has no net: no line)
  it.each([...detail.keys()])("%s: the net moves tiles only of the stages listed", (name) => {
    const off = (detail.get(name) ?? [])
      .map((l) => STAGE_LINE.exec(l))
      .filter((m): m is RegExpExecArray => m !== null)
      .filter((m) => !Object.hasOwn(NET_STAGES, m[1] ?? ""))
      .map((m) => `${m[1] ?? ""}: ${m[2] ?? ""} tiles`);
    expect(off, `${name}: these stages lay tiles off the game's grid (the net moved them)`).toEqual([]);
  });

  it("the sweep fails a build whose pinned stage the net moved, at any seed", () => {
    expect(offGrid(new Map([["rock walls", 3]])).map((d) => d.code)).toEqual(["net_moved_stage"]);
    expect(offGrid(new Map([["arrangements", 3]]))).toEqual([]);
  });
});
