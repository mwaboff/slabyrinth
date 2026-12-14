/**
 * The assembly checks' pair readings follow the build's regularity, not its piece count (compile/verify/assemblies.ts
 * touches, palette/pieceShape.ts measuredPairWithin): a ring's pieces stand at one relative pose to their neighbours
 * however the ring is turned, their places kept to the slab's hundredths, so a column of rings is read about once per
 * pose a ring has with its neighbours and the ring under it, not once per piece. Counted, not timed.
 */
import { describe, expect, it } from "vitest";
import type { AssemblyPart } from "../../../src/contracts/plan";
import { expandAssembly, libraryOf } from "../../../src/arrange";
import { realize, verifyBuild } from "../../../src/compile";
import { bundledPalettes } from "../../../src/palette";
import { forgetPairReadings, PAIR_READINGS } from "../../../src/palette/pieceShape";
import { resolvePlan } from "../../../src/resolve";
import { familyPlan } from "../arrange/shapeFamily";

const palettes = bundledPalettes();

/** The readings verify makes for one design alone, from an empty store; and its rings. */
function readings(
  part: AssemblyPart,
  keys: ["stone"] | ["railing"],
): { made: number; rings: number; pieces: number } {
  const plan = familyPlan({ name: "column", part, keys }, palettes);
  const laid = expandAssembly("a0", libraryOf(plan)).pieces;
  const rings = new Set(laid.map((p) => p.shell?.course)).size;
  forgetPairReadings();
  const r = resolvePlan(plan, palettes);
  const set = realize(r, palettes);
  const before = PAIR_READINGS.made;
  verifyBuild(r, set, palettes, { plan });
  return { made: PAIR_READINGS.made - before, rings, pieces: laid.length };
}

describe("pair readings of a revolve", () => {
  it("follow its rings: at most eight per ring, however many pieces each ring has", () => {
    for (const [part, keys] of [
      [
        { op: "revolve", id: "c", piece: "stone", centre: [0, 0], shape: "cylinder", radius: 4, height: 5 },
        ["stone"],
      ],
      [
        { op: "revolve", id: "c", piece: "stone", centre: [0, 0], shape: "cylinder", radius: 3, height: 3 },
        ["stone"],
      ],
      [
        { op: "revolve", id: "c", piece: "railing", centre: [0, 0], shape: "cylinder", radius: 3, height: 3 },
        ["railing"],
      ],
    ] as Array<[AssemblyPart, ["stone"] | ["railing"]]>) {
      const { made, rings, pieces } = readings(part, keys);
      expect(made, JSON.stringify({ made, rings, pieces })).toBeLessThanOrEqual(8 * rings);
    }
  }, 120_000);
});
