/**
 * The walk of things that stand beside each other, cell by cell (generator 9, switch `assemblyWays`;
 * arrange/walkCells.ts): a ring made of copies is one thing, and what it costs to read goes with its pieces, not with
 * the open ground inside it. (What the walk says of single and neighbouring placements: resolve/assemblyWays.test.ts.)
 */
import { describe, expect, it } from "vitest";
import type { MapPlan } from "../../../src/contracts/plan";
import { expandAssembly, libraryOf } from "../../../src/arrange";
import { poseOf } from "../../../src/arrange/jointsShape";
import { cellWalks, type Standing } from "../../../src/arrange/walkCells";

const ID = "00000000-0000-4000-8000-000000000001";
/** A wall 4 long of blocks, about its middle. */
const SECTION = expandAssembly(
  "a",
  libraryOf({
    generator: 9,
    levels: [],
    assemblies: [
      {
        id: "a",
        name: "a",
        pieces: { block: ID },
        parts: [0, 1, 2, 3].map((i) => ({ piece: "block", at: [i - 1.5, 0, 0] })),
      },
    ],
    pieces: {
      [ID]: {
        id: ID,
        name: "block",
        kind: "prop",
        size: { x: 1, y: 2.5, z: 0.5 },
        originAt: "center",
        boundsCenter: { x: 0, y: 1.25, z: 0 },
      },
    },
  } as unknown as MapPlan),
).pieces.map(poseOf);

/** `n` sections on each side of a square, end to end, its north-west corner at the plan's origin. */
function ring(n: number): Standing[] {
  const section = (x: number, z: number, turned: boolean): Standing => ({
    pieces: SECTION.map((p) => ({
      name: "block",
      pose: turned ? { ...p, x, z: z + p.x, yaw: 90 } : { ...p, x: x + p.x, z },
    })),
    ways: [],
  });
  const side = 4 * n;
  return Array.from({ length: n }, (_, i) => 4 * i + 2).flatMap((v) => [
    section(v, 0, false),
    section(v, -side, false),
    section(0, -v, true),
    section(side, -v, true),
  ]);
}

describe("things measured together", () => {
  it("a ring of copies shuts its inside in: every side across it is closed or its cells are blocked", () => {
    const walks = cellWalks(ring(3), () => 0);
    const blocked = new Set(walks.flatMap((w) => w.blocked.map(String)));
    const shut = new Set(walks.flatMap((w) => w.walls.map(({ at, side }) => `${String(at)}${side}`)));
    const reached = new Set(["6,6"]);
    for (const cell of reached) {
      const [x = 0, y = 0] = cell.split(",").map(Number);
      if (Math.min(x, y) < -2 || Math.max(x, y) > 14) continue;
      for (const [to, side] of [
        [`${x + 1},${y}`, `${cell}E`],
        [`${x - 1},${y}`, `${x - 1},${y}E`],
        [`${x},${y + 1}`, `${cell}S`],
        [`${x},${y - 1}`, `${x},${y - 1}S`],
      ] as const)
        if (!blocked.has(to) && !shut.has(side)) reached.add(to);
    }
    expect(reached.has("6,6") && reached.has("2,2")).toBe(true);
    expect(reached.has("-2,-2"), "somebody gets out").toBe(false);
  });

  it("the work goes with the pieces, not with the ground they enclose", () => {
    /** How often the ground is asked for: once or more for each point that is read. */
    const asked = (n: number): number => {
      let count = 0;
      cellWalks(ring(n), () => {
        count++;
        return 0;
      });
      return count;
    };
    // (four times the ground each time, and twice the pieces)
    const [small, middle, big] = [asked(10), asked(20), asked(40)];
    expect(middle / small).toBeLessThan(2.2);
    expect(big / middle).toBeLessThan(2.2);
  });
});
