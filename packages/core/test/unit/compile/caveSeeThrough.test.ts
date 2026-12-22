/**
 * Generator 8 (`tilesOnGrid`): the cave rock laid on the grid leaves no see-through slit in its wall, measured on the
 * pieces' drawn shapes as the game draws them (compile/realize/rockSight.ts: level lines of sight from the open floor
 * into the rock through the shared measured silhouettes, a corner's empty quadrant left empty), never on their boxes.
 * Every stored cave at its own seed: no face crossed at the newest generator but the listed ones, and generator 7 as the
 * game draws it is read the same way (it has some: the reading looks where a slit would be).
 */
import { describe, expect, it } from "vitest";
import { realize } from "../../../src/compile";
import { placementBox, WorldFrame } from "../../../src/compile/geometry";
import { seeThroughFaces, type SightPiece } from "../../../src/compile/realize/rockSight";
import { GENERATOR_VERSION, type GeneratorVersion } from "../../../src/contracts/plan";
import { bundledPalettes } from "../../../src/palette";
import { loadOrientation } from "../../../src/palette/load";
import { resolvePlan } from "../../../src/resolve";
import { snapTilePoint, tileTurn } from "../../../src/util/tileGrid";
import { loadPlan, type StoredPlan } from "../../fixtures";

const pal = bundledPalettes();
const CAVES: StoredPlan[] = [
  "cave",
  "smugglers-grotto-v3",
  "heartroot-rift-v7",
  "sea-grotto",
  "dressed-cave",
  "dressed-cave-v2",
  "example-a",
];

/** The face cells a line of sight crosses in `name` built at `generator`, its tiles where the game draws them. */
function crossed(name: StoredPlan, generator: GeneratorVersion): string[] {
  const resolved = resolvePlan(loadPlan(name, { generator }), pal);
  const set = realize(resolved, pal);
  const o = loadOrientation().orientation;
  const frame = new WorldFrame(
    o,
    resolved.levels.reduce((m, l) => Math.max(m, l.bounds.y + l.bounds.h), 0),
  );
  const out: string[] = [];
  for (const L of resolved.levels) {
    const pieces: SightPiece[] = [];
    for (const p of set.levels.find((l) => l.levelId === L.id)?.placements ?? []) {
      const info = set.placed.get(p);
      if (!info || (p.role !== "wall" && p.role !== "fill" && p.role !== "wall_post")) continue;
      const tile = info.geom.originAt === "minCorner";
      const [x, y, z] = tile ? snapTilePoint(p.x, p.y, p.z) : [p.x, p.y, p.z];
      const turn = tile ? tileTurn(p.rot) * o.rotSense : (set.turns.get(p) ?? 0);
      pieces.push({ asset: p.asset, geom: info.geom, box: placementBox(info.geom, x, y, z, turn), turn });
    }
    for (const [k, lines] of seeThroughFaces(L, frame, pieces))
      out.push(`${L.id} ${k} ${lines.map((l) => l.label).join(" ")}`);
  }
  return out;
}

describe("cave rock on the grid leaves no see-through slit (the newest generator)", () => {
  // the faces generators 8 and 9 still leave crossed, each a line by a cell's edge between two pieces whose drawn shapes stop
  // short of their boxes near their tops (two columns' rounded corners, or a column's and a mass piece's): what the
  // faces' columns cannot close; their joints need the closer's overlap (arrange/joints.ts rule 2b), not a column
  const KNOWN: Partial<Record<StoredPlan, readonly string[]>> = {
    "smugglers-grotto-v3": ["l1 8,13", "l1 4,16"],
    "heartroot-rift-v7": ["l1 17,0", "l1 18,0"],
    "dressed-cave-v2": ["l1 42,35", "l1 23,37"],
  };

  it.each(CAVES)(
    "%s: no face crossed but those listed, and fewer than generator 7 as the game draws it",
    (name) => {
      const now = crossed(name, GENERATOR_VERSION);
      expect(now.map((s) => s.split(" ").slice(0, 2).join(" "))).toEqual(KNOWN[name] ?? []);
      if (now.length > 0) expect(now.length).toBeLessThan(crossed(name, 7).length);
    },
  );

  it("the reading finds the slits generator 7's rock shows where the game draws it", () => {
    expect(CAVES.flatMap((name) => crossed(name, 7)).length).toBeGreaterThan(0);
  });
});
