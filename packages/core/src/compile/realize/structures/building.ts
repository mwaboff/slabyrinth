/**
 * Realize, one building: volume by volume, storey by storey (upper floors, the seam a set-in storey leaves on the one
 * below, walls with their openings and posts), then the lips between volumes, each volume's stacked roof, and what the
 * building carries (chimneys, porches, lights, a shopfront, details, dressing, roof furniture).
 *
 * Ground-floor openings belong to the synthetic area's footprint and are built by the volume whose face they are on; a
 * face another volume covers over most of the storey's height gets no wall (no wall between joined volumes), and a
 * building earlier in the level's list that stands against this one builds the shared wall.
 *
 * Geometry (verified in game, forest shack test 2026-11-20): walls in the outer half of the ring cells; storey =
 * footing course + wall course; attic deck on the wall top, the 45° roof on the deck; courses one cell in and one tile
 * up; gable ends filled up to the underside of each course; chimney breast in the wall line rising past the ridge.
 * Placements carry a paste layer: "storey:<n>" for storey n (generator 8: n counted across the building's stacked
 * volumes, resolve/structureFaces.ts storeyLayer), "roof" for the deck, roof, gable fill and attachment roofs (absent =
 * site).
 *
 * Hand-offs (returned by their step, passed to the readers below): the storey faces each opening takes (openings.ts),
 * the windows the courses built (read by the window lights), the volumes' flat tops (read by the roof furniture).
 */
import type { ResolvedStructure, ResolvedVolume } from "../../../contracts/resolved";
import { floorRole } from "../../../palette/roles";
import { designDoorFamily } from "../../../resolve/building/parts";
import {
  chimneyWalls,
  foreignCells,
  mainVolumeId,
  ownedByStorey,
  storeyFill,
  storeyFloorsLaid,
  storeyRoomFloors,
  storeyLayer,
  storeyWallFaces,
  structureNeighbours,
  volumeTag,
  volumesOf,
} from "../../../resolve/structureFaces";
import type { RealizeLevel } from "../level";
import {
  layChimneys,
  layDoorLights,
  layEntranceStrips,
  layPorches,
  layShopfront,
  layWindowLights,
} from "./attachments";
import { buildingCtx, type StructureCtx } from "./context";
import { layCourses, type LitWindow, type WallSpan } from "./courses";
import { layDetails } from "./details";
import { layDebris, layGrowth, layRuinFragments, layWallTopRubble } from "./dressing";
import { GROUND_FACES, openingsByStorey, storeyFaces, type StoreyOpening } from "./openings";
import { faceKey, layTiles, ringOf8, setOf } from "./pieces";
import { layRoofFurniture } from "./rooftop";
import { layRoof, roofUndersides, roofValleys, type FlatTop } from "./roofs";
import { layLips, laySeam } from "./seams";

/** The building as its steps share it: its volumes, the main one, the faces its chimneys and openings take. */
interface BuildingShape {
  vols: ResolvedVolume[];
  mainId: string;
  /** Element id prefix of a volume's pieces (the main volume's is the building's id). */
  tagOf: (volume: string) => string;
  /** Wall faces ("x,y,face") a chimney breast stands in: no wall there. */
  chimneyWall: ReadonlySet<string>;
  /** Cells of every other building of the level: no parapet, detail or balcony stands against them. */
  foreign: ReadonlySet<string>;
  ruined: boolean;
  /** The floors its storey levels and the plan's levels over it lay (generator 8: resolve/structureFaces.ts). */
  owned: ReadonlyMap<string, readonly number[]>;
}

/** The building's steps, in the order their placements are emitted. */
export function layBuilding(lv: RealizeLevel, st: ResolvedStructure): void {
  const b = buildingCtx(lv, st);
  const shape = shapeOf(b);
  const { windows, solid } = layStoreys(b, shape);
  if (!shape.ruined) layLips(b, shape.vols);
  const roofs = layRoofs(b, shape, solid);
  if (!shape.ruined) layChimneys(b, roofs.mainTop);
  layPorches(b);
  layDoorLights(b);
  layWindowLights(b, windows);
  layEntranceStrips(b);
  layShopfront(b);
  layDebris(b);
  layDetails(b, shape.vols, shape.foreign);
  if (st.ruin) layRuinFragments(b);
  layWallTopRubble(b);
  layGrowth(b);
  layRoofFurniture(b, clearUnderVolumes(roofs.flatTops, shape.vols));
}

function shapeOf(b: StructureCtx): BuildingShape {
  const { st, lv } = b;
  const vols = volumesOf(st);
  const mainId = mainVolumeId(vols);
  return {
    vols,
    mainId,
    tagOf: (vid) => volumeTag(st, mainId, vid),
    chimneyWall: chimneyWalls(st),
    foreign: foreignCells(lv.L, st),
    ruined: st.condition === "ruined",
    owned: lv.ctx.profile.storeyLevels
      ? storeyFloorsLaid(lv.ctx.resolved.levels, lv.L.id, st)
      : storeyRoomFloors(lv.ctx.resolved.levels, lv.L.id, st.id),
  };
}

/**
 * Every storey of every volume: its floor (upper storeys; the ground floor is the area's own), the seam a set-in storey
 * leaves on the one below, and its walls. A weathered or ruined building's wall columns stop at their surviving tops,
 * and its fallen floor cells stay open. Returns the windows built.
 */
function layStoreys(
  b: StructureCtx,
  shape: BuildingShape,
): { windows: LitWindow[]; solid: Map<string, Map<string, WallSpan>> } {
  const { st, lv } = b;
  const { vols, mainId, tagOf, chimneyWall, ruined } = shape;
  const opsBy = openingsByStorey(st, lv.L.openings, vols, mainId, tagOf);
  const nb = structureNeighbours(lv.L, st, vols);
  const caps = st.ruin
    ? new Map(st.ruin.columns.map((c) => [faceKey(c.at[0], c.at[1], c.side), c.top]))
    : undefined;
  const holesOf = new Map(
    (st.ruin?.holes ?? []).map((h) => [storeyFaces(h.volume, h.storey), setOf(h.cells)]),
  );
  const arches = st.ruin?.arches
    ? new Set(st.ruin.arches.map((q) => faceKey(q.at[0], q.at[1], q.side)))
    : undefined;
  const doorUse = designDoorFamily(st);
  const windows: LitWindow[] = [];
  // ("x,y,floorTop" of upper-storey cells whose floor is not laid)
  const bare = new Set<string>();
  const solid = new Map<string, Map<string, WallSpan>>();
  for (const v of vols) {
    const tag = tagOf(v.id);
    // the top storey's whole walls, which the gable fill stands on and may reach down onto (roofs.ts)
    const topSolid = new Map<string, WallSpan>();
    solid.set(v.id, topSolid);
    v.storeys.forEach((sp, s) => {
      const ground = s === 0 && v.on === null;
      const own = setOf(sp.cells);
      const ops = opsBy.get(ground ? GROUND_FACES : storeyFaces(v.id, s)) ?? new Map<string, StoreyOpening>();
      // generator 8 (`buildingStoreyTags`): the building's storey, counted across its stacked volumes
      const layer = storeyLayer(vols, v.id, s, lv.ctx.profile.buildingStoreyTags);
      const fallen = holesOf.get(storeyFaces(v.id, s));
      // generator 8 (`storeyLevels`): a storey level lays the floor of the storeys it gives rooms, and a plan level at a
      // storey's floor the floor of its own rooms there
      const laid = new Set(
        [...own].filter((k) => !fallen?.has(k) && !ownedByStorey(shape.owned, k, sp.floorTop)),
      );
      if (!ground)
        layTiles(b, [floorRole(sp.floor)], laid, sp.floorTop - 0.5, "floor", {
          id: `${tag}~floor${s}`,
          layer,
        });
      // generator 8 (`upperRooms`): a storey whose floor the theme has no piece of has no floor: nothing stands on it
      if (!ground && lv.ctx.profile.upperRooms && b.lookup([floorRole(sp.floor)], undefined, true) === null)
        for (const k of laid) bare.add(`${k},${String(sp.floorTop)}`);
      const prev = v.storeys[s - 1];
      if (prev && sp.seam && !ruined) laySeam(b, prev, sp, `${tag}~seam${s}`);
      if (sp.walls === null) return;
      const faces = storeyWallFaces(st, nb, v, sp);
      layCourses(b, {
        s,
        faces,
        own,
        ops,
        floorTop: sp.floorTop,
        top: sp.wallTop,
        footing: ground ? sp.footing : null,
        walls: sp.walls,
        ground,
        layer,
        chimneyWall,
        tag,
        windows,
        openTop: ruined,
        ...(caps ? { caps } : {}),
        ...(arches ? { arches } : {}),
        ...(doorUse !== undefined ? { doorUse } : {}),
        // generator 5: posts at the corners of the building's outline only, the walk storeyWallFaces reads
        ...(lv.ctx.profile.postsAtBuildingCorners ? { filled: storeyFill(st, nb, v, sp) } : {}),
        ...(s === v.storeys.length - 1 ? { solid: topSolid } : {}),
      });
    });
  }
  // (a lit window's light stands on its storey's floor: none where that floor is not laid)
  return {
    windows: windows.filter((w) => !bare.has(`${String(w.x)},${String(w.y)},${String(w.floorTop)}`)),
    solid,
  };
}

/** Each volume's roof, the valleys merged first (generator 3); the main volume's top and the flat tops. */
function layRoofs(
  b: StructureCtx,
  shape: BuildingShape,
  solid: ReadonlyMap<string, ReadonlyMap<string, WallSpan>>,
): { mainTop: number; flatTops: FlatTop[] } {
  const { st } = b;
  const { vols, mainId, tagOf, chimneyWall, foreign } = shape;
  let mainTop = vols[0]?.storeys[vols[0].storeys.length - 1]?.wallTop ?? 0;
  const flatTops: FlatTop[] = [];
  // generator 3: roofs that meet are merged into valleys (the higher surface owns each cell)
  const merge = st.valleys ? roofValleys(st, vols) : undefined;
  // generator 7 (`closedRoofEnds`): the roof each cell ends up under, so a wall end is closed up to it
  const cover = st.valleys && b.lv.ctx.profile.closedRoofEnds ? roofUndersides(st, vols) : undefined;
  for (const v of vols) {
    const top = v.storeys[v.storeys.length - 1];
    if (!top) continue;
    const res = layRoof(b, v, top, chimneyWall, tagOf(v.id), foreign, merge, solid.get(v.id), cover);
    if (v.id === mainId) mainTop = res.top;
    if (res.flat) flatTops.push(res.flat);
  }
  return { mainTop, flatTops };
}

/** A volume standing on a flat top (a tower on its podium) takes its cells and wall ring off that roof. */
function clearUnderVolumes(tops: FlatTop[], vols: readonly ResolvedVolume[]): FlatTop[] {
  for (const t of tops)
    for (const v of vols)
      for (const sp of v.storeys)
        if (sp.floorTop > t.y - 0.6 && sp.floorTop < t.y + 0.6) {
          const own = setOf(sp.cells);
          for (const k of [...own, ...ringOf8(own)]) t.cells.delete(k);
        }
  return tops;
}
