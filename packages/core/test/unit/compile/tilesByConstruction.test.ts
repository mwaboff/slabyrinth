/**
 * Generator 8 (`tilesOnGrid`): a stage that owns its arithmetic stores its tiles on the game's grid by construction;
 * the grid net behind every stage (compile/realize/tileGrid.ts) is a safety net, not the way tiles get there. Read over
 * every stored plan at generator 8 from the open golden's detail file (one `grid net stage <stage>: <n>` line per stage
 * whose tiles the net moved: test/golden/goldenRecord.ts; the golden test keeps that file equal to the builds), so a
 * later stage cannot quietly go off the grid again: a stage not listed in NET_STAGES must show no such line.
 */
import { describe, expect, it } from "vitest";
import { readDetail } from "../../golden/generator8/runs";

/**
 * The realize stages (compile/realize.ts names them) whose tiles the net may still move, each with why: what in the
 * stage's own arithmetic still puts a tile off the grid. Every other stage must lay its tiles on the grid itself.
 */
const NET_STAGES: Readonly<Record<string, string>> = {
  arrangements:
    "detail recipes compose trims in the anchor's frame from the wall's surface (a band's or a plinth's proud and show, a post's thickness: a course of tiles now steps at its module, so one move puts it on the grid), and makers lay hulls and decks by their own module; neither yet lays an instance's tiles on the game's grid",
  features:
    "a placed feature's piece is centred on its cells by its collider, so a tile of an odd half width (a 0.5-wide beam, a filler) stands a quarter off the grid",
  structures:
    "a building's attachment (a chimney or a stall part) is laid by its collider's centre, as features are",
};

const STAGE_LINE = / grid net stage (.+): (\d+)$/;

describe("a stage that owns its arithmetic stores its tiles on the game's grid (generator 8)", () => {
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
});
