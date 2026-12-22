/**
 * The walk-clear guard, from generator 8 on: no stage of the newest generator leaves a tile in a cell the plan keeps clear for walking that
 * the same plan at generator 7, as the game draws it, leaves clear. "Kept clear for walking" is the shared keep-clear
 * rule's own answer (resolve/recipes/keepClear.ts `refuse`): `way` (the cells beside a passage opening, stairs, links,
 * ramps) and `lane` (a room's clear lanes and door aprons, what its furnisher kept clear; a piece hugging a wall there
 * is allowed). A composed object's ground is not refused as such (its own pieces stand there by design); its ways are,
 * as the plan's own openings and links say them. Tiles only (what the net and the stages lay on the game's grid), each
 * where the game draws it (util/tileGrid.ts: a generator-7 tile is snapped first; a generator-8 tile is stored there),
 * read cell by cell over its box.
 *
 * Honestly, what it cannot see: props (a stage's furniture is the room furnisher's to keep off lanes, and is not on the
 * grid), the open floor's free centre (verify_cell_obstructed and the sweep's gate count that), and a tile that takes
 * a kept cell at both generators (it compares with 7, it does not judge 7), and a way only a thing declares in its own
 * frame (objects/recipe.ts Draft.ways) that the plan has no opening or link for (backlog: read those too).
 */
import { placedName, realize } from "../../src/compile";
import { placementBox, WorldFrame } from "../../src/compile/geometry";
import { GENERATOR_VERSION, type GeneratorVersion, type MapPlan } from "../../src/contracts/plan";
import { storeyLevelOf } from "../../src/objects/siteIds";
import { bundledPalettes } from "../../src/palette";
import { loadOrientation } from "../../src/palette/load";
import { LevelAnchors } from "../../src/resolve/anchors";
import { resolvePlan } from "../../src/resolve/index";
import { KeepClear } from "../../src/resolve/recipes/keepClear";
import { snapTilePoint, tileTurn } from "../../src/util/tileGrid";
import { withoutStatedStoreys } from "../fixtures";

/** Overlaps thinner than this are touching (keepClear.ts TOUCH). */
const TOUCH = 0.02;

/**
 * The walk-clear cells a build's tiles take, where the game draws them: "<level> <x>,<y> <way|lane>" to the first tile
 * found there ("<name> @<element> [x,y,z]").
 */
export function walkClearTaken(
  plan: MapPlan,
  generator: GeneratorVersion,
  tiles?: { readonly all: Set<string>; readonly at: Map<string, string[]>; readonly roomWalls?: Set<string> },
): Map<string, string> {
  const pal = bundledPalettes();
  const p: MapPlan = { ...plan, generator };
  const resolved = resolvePlan(p, pal);
  const set = realize(resolved, pal);
  const { orientation } = loadOrientation();
  const hg = resolved.levels.reduce((m, l) => Math.max(m, l.bounds.y + l.bounds.h), 0);
  const frame = new WorldFrame(orientation, hg);
  const out = new Map<string, string>();
  for (const lv of set.levels) {
    const L = resolved.levels.find((l) => l.id === lv.levelId);
    if (!L) continue;
    const clear = new KeepClear(
      L,
      set.facts.of(L).grid,
      new LevelAnchors(L, { defaultTheme: set.facts.roles.defaultTheme }).of("zone"),
      () => null,
    );
    for (const q of lv.placements) {
      const info = set.placed.get(q);
      if (info?.geom.originAt !== "minCorner") continue;
      const [x, y, z] = snapTilePoint(q.x, q.y, q.z);
      // (the tile itself, where the game draws it: the same tile at both generators is no generator-8 stage's)
      const tile = `${placedName(set, q)} [${String(x)},${String(y)},${String(z)}] ${String(tileTurn(q.rot))}`;
      tiles?.all.add(tile);
      // (generator 8, `upperRooms`: a wall, post or door a building's storey level lays is its rooms' own)
      if (
        storeyLevelOf(lv.levelId) !== null &&
        (q.role === "wall" || q.role === "wall_post" || q.role === "opening")
      )
        tiles?.roomWalls?.add(tile);
      const b = placementBox(info.geom, x, y, z, tileTurn(q.rot) * orientation.rotSense);
      const a = frame.point(b.min.x, b.min.z);
      const c = frame.point(b.max.x, b.max.z);
      const [y0, y1] = [Math.min(a.z, c.z), Math.max(a.z, c.z)];
      for (let cy = Math.floor(y0 + TOUCH); cy < y1 - TOUCH; cy++)
        for (let cx = Math.floor(b.min.x + TOUCH); cx < b.max.x - TOUCH; cx++) {
          const why = clear.refuse({
            x0: Math.max(b.min.x, cx),
            x1: Math.min(b.max.x, cx + 1),
            y0: Math.max(y0, cy),
            y1: Math.min(y1, cy + 1),
            z0: b.min.y,
            z1: b.max.y,
          });
          if (why !== "way" && why !== "lane") continue;
          const k = `${lv.levelId} ${String(cx)},${String(cy)} ${why}`;
          tiles?.at.set(k, [...(tiles.at.get(k) ?? []), tile]);
          if (!out.has(k))
            out.set(
              k,
              `${placedName(set, q)} @${q.source.elementId ?? ""} [${String(x)},${String(y)},${String(z)}]`,
            );
        }
    }
  }
  return out;
}

/**
 * The walk-clear cells `plan` at the newest generator takes that it leaves clear at generator 7 (both as the game draws them),
 * by a tile generator 7 does not lay: a cell generator 8 keeps clear anew (the foot of a ladder it lays up a building's
 * storeys) that a tile standing just where it stood at 7 reaches into (the wall the ladder leans on) is no stage's new
 * tile in the way. A building's storey level (generator 8, `upperRooms`) has nothing at 7 to compare its rooms with:
 * their own walls, posts and doors stand where a ground storey's rooms stand theirs at every generator since 5, so they
 * are compared as those are (taken at both); every other tile there counts.
 */
export function newlyTaken(stated: MapPlan): Map<string, string> {
  // (the same buildings at both generators: generator 8 builds a stated storey count that 7 leaves to a drawn design)
  const plan = withoutStatedStoreys(stated);
  const at7 = { all: new Set<string>(), at: new Map<string, string[]>() };
  const before = walkClearTaken(plan, 7, at7);
  const atNew = { all: new Set<string>(), at: new Map<string, string[]>(), roomWalls: new Set<string>() };
  const after = walkClearTaken(plan, GENERATOR_VERSION, atNew);
  return new Map(
    [...after].filter(
      ([k]) =>
        !before.has(k) && (atNew.at.get(k) ?? []).some((t) => !at7.all.has(t) && !atNew.roomWalls.has(t)),
    ),
  );
}
