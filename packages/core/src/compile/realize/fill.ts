/**
 * Realize, fill passes: what stands under a raised floor (fill courses, cliff blocks, outcrop columns) and the piers
 * under bridge decks. `stackFill` is also used by the link pass (fill under stair flights).
 * Reads: the level's cells and bridges; the ground under decks (floors.ts), the rock band's back and bare cells
 * (cliffBand.ts), `outcropCells`, `outsideGround`. Writes: fill and ledge placements.
 */
import type { PlacementRole } from "../../contracts/compiler";
import type { Material, ThemeId } from "../../contracts/plan";
import { CELL_FLAG } from "../../contracts/resolved";
import { ONE_CELL, ONE_CELL_PLAIN, WHOLE_CELL_BLOCK } from "../../palette/filters";
import {
  PIER_DEFAULT_ROLE,
  pierRole,
  BED_DEFAULT_ROLE,
  CLIFF_DEFAULT_ROLE,
  CLIFF_NATURAL_ROLE,
  CLIFF_ROCK_BLOCK_ROLE,
  FILL_ROLE,
  bedRole,
  cliffRole,
  fillRole,
  floorRole,
} from "../../palette/roles";
import { areaObject } from "../../objects/siteIds";
import { BARE_ROCK, isCliffGround, isWater } from "../../resolve/materials";
import { carriedFloor, floorFoot } from "../../resolve/levelGrid";
import { BAND, type RockBand } from "./cliffBand";
import type { GroundUnderDecks } from "./floors";
import { EPS, type RealizeLevel } from "./level";

// fill under raised cells; drops of a tile or more get a cliff face (ledge role / natural rock) instead
export function layRaisedFill(lv: RealizeLevel, band: RockBand, groundUnder: GroundUnderDecks): void {
  const { L, V, elev, outcropCells, outsideGround } = lv;
  const { profile } = lv.ctx;
  /** Theme and material pairs already noted as having no cliff piece (one diagnostic each). */
  const noted = new Set<string>();
  /** Height of the ground a neighbour presents to a raised cell (open cells, floorless ones included, and the ground under decks). */
  const groundOf = (x: number, y: number): number => {
    const i = V.index(x, y);
    if (i < 0) return outsideGround;
    const g = groundUnder.get(i);
    if (g !== undefined) return g;
    const n = V.cell(x, y);
    return n.open ? n.height : 0;
  };
  for (let ly = 0; ly < V.h; ly++) {
    for (let lx = 0; lx < V.w; lx++) {
      const x = L.bounds.x + lx;
      const y = L.bounds.y + ly;
      const i = V.index(x, y);
      const c = V.cell(x, y);
      if (!c.floor || (c.flags & CELL_FLAG.BRIDGE) !== 0) continue; // decks have open air beneath
      // a composed object's deck or room aboard stands on its hull, never on fill (its hold is under it); generator 8,
      // a building's storey room on its walls (resolve/levelGrid.ts carriedFloor)
      if (c.area > 0 && carriedFloor(L.id, L.areaIds[c.area - 1], L.areas[c.area - 1]?.building)) continue;
      const minN = Math.min(groundOf(x, y - 1), groundOf(x + 1, y), groundOf(x, y + 1), groundOf(x - 1, y));
      // where the solid under this floor starts: one rule with the level above's reading of its underside
      // (resolve/levelGrid.ts floorFoot)
      const outcrop = outcropCells.has(i);
      const foot = floorFoot(
        { height: c.height, lowestBeside: minN, material: c.material, outcrop },
        profile.flushRaisedFloors,
      );
      if (outcrop) {
        // a rock column from the ground around it up to its top (no floor tile): reads as rock, not a tiled box
        const from = elev + foot;
        if (!cliffFace(lv, noted, c.theme, c.material, x, y, from, elev + c.height + 0.5, true))
          stackFill(lv, c.theme, c.material, x, y, from, elev + c.height + 0.5);
        continue;
      }
      // nothing under a floor no higher than the ground beside it; generator 4: a floor raised no more than its own slab
      // (half a tile) over every neighbour abuts the neighbour's slab, so nothing shows under it and no fill course is
      // needed (a room raised a quarter tile over its corridor costs no extra pieces); the board edge and open air beside
      // it keep their fill
      if (foot >= c.height - EPS) continue;
      // behind a rock band: no face blocks and no hidden fill (the band covers the drop); the board's own edge keeps
      // its solid side
      if (band.bare.has(i)) {
        // one rock family for every such patch (the band's backing), never the mixed per-cell picks
        const bandKey = `${L.id}:ledge:band`;
        if (cliffFace(lv, noted, c.theme, c.material, x, y, elev + minN, elev + c.height, false, bandKey))
          continue;
      } else if (
        band.back.has(i) &&
        c.height - minN >= BAND.minRiseQ / 4 - EPS &&
        lx > 0 &&
        ly > 0 &&
        lx < V.w - 1 &&
        ly < V.h - 1
      ) {
        continue;
      }
      if (
        c.height - minN >= 1 - EPS &&
        cliffFace(lv, noted, c.theme, c.material, x, y, elev + minN, elev + c.height)
      )
        continue;
      stackFill(lv, c.theme, c.material, x, y, elev + minN, elev + c.height);
    }
  }
}

/**
 * Stacks cliff blocks (cliff.<material>, cliff.default, or natural rock for natural ground) under a raised cell.
 * False when the palette has none (then `noted` remembers the theme and material, so the note is given once).
 */
function cliffFace(
  lv: RealizeLevel,
  noted: Set<string>,
  theme: ThemeId,
  material: Material | null,
  x: number,
  y: number,
  from: number,
  to: number,
  force = false,
  pickKey?: string,
): boolean {
  const { L, blockTurn, emit } = lv;
  const { profile, frame, lookup, pick, addDiag } = lv.ctx;
  // whole-cell blocks only: 1×1 footprint and about a tile wide both ways
  const one = WHOLE_CELL_BLOCK;
  // generator 3: natural ground shows rock where its face is bare, never earth-coloured fill (cliff.rock_block)
  const rockFirst = profile.rockGroundFaces && material !== null && isCliffGround(material);
  let res = lookup(
    L.id,
    theme,
    material
      ? [...(rockFirst ? [CLIFF_ROCK_BLOCK_ROLE] : []), cliffRole(material), CLIFF_DEFAULT_ROLE]
      : [CLIFF_DEFAULT_ROLE],
    one,
    true,
  );
  if (!res && material !== null && (force || isCliffGround(material)))
    res = lookup(L.id, theme, [CLIFF_NATURAL_ROLE], one, true);
  if (!res) {
    if (material !== null && isCliffGround(material) && !noted.has(`${theme}|${material}`)) {
      noted.add(`${theme}|${material}`);
      addDiag({
        severity: "info",
        code: "asset_substituted",
        message: `No cliff piece for ${material} in theme "${theme}" (${cliffRole(material)}, ${CLIFF_DEFAULT_ROLE}, ${CLIFF_NATURAL_ROLE}); its drops are built with fill courses`,
        levelId: L.id,
        role: cliffRole(material),
      });
    }
    return false;
  }
  const v = pick(res.variants, pickKey ?? `${L.id}:ledge:${x}:${y}`);
  if (!v) return false;
  const u = v.unitHeight;
  // outcrops (force) are rock all the way: a part block sinks into the ground rather than becoming fill
  const n = force ? Math.max(1, Math.ceil((to - from) / u - EPS)) : Math.floor((to - from) / u + EPS);
  const m = frame.rectMin(x, y, 1, 1);
  for (let k = 0; k < n; k++)
    emit(v, "ledge", m.x, to - (k + 1) * u, m.z, v.rot + blockTurn(v, `${x}:${y}:${k}`), {
      cell: [x, y],
      elementId: "ledge",
    });
  // the rest (less than one block) in fill courses, so nothing reaches below the lower floor
  const rest = to - n * u - from;
  if (rest > EPS) stackFill(lv, theme, material, x, y, from, from + rest);
  return true;
}

// stone piers under bridge decks: courses of the deck's fill from the ground beneath up to the deck
export function layPiers(lv: RealizeLevel): void {
  const { L, V, elev, emit } = lv;
  const { frame, lookup, pick } = lv.ctx;
  for (const b of L.bridges ?? []) {
    for (const [px, py] of b.piers ?? []) {
      const j = b.cells.findIndex((c) => c[0] === px && c[1] === py);
      if (j < 0) continue;
      const c = V.cell(px, py);
      const ground = (b.under[j] ?? b.deck) / 4;
      if (c.height - ground < 0.5 - EPS) continue;
      // pier.<material> / pier.default when the palette has a column piece, else courses of the deck's fill
      const roles = c.material ? [pierRole(c.material), PIER_DEFAULT_ROLE] : [PIER_DEFAULT_ROLE];
      const pr = lookup(L.id, c.theme, roles, ONE_CELL, true);
      const pv = pr ? pick(pr.variants, `${L.id}:pier:${px}:${py}`) : undefined;
      if (pv) {
        const m = frame.rectMin(px, py, 1, 1);
        // whole pieces from the deck down, the remainder in fill: nothing reaches below the ground beneath
        const n = Math.floor((c.height - ground) / pv.unitHeight + EPS);
        for (let s = 0; s < n; s++)
          emit(pv, "fill", m.x, elev + c.height - (s + 1) * pv.unitHeight, m.z, pv.rot, {
            cell: [px, py],
            elementId: "pier",
          });
        const rest = c.height - ground - n * pv.unitHeight;
        if (rest > EPS)
          stackFill(lv, c.theme, c.material, px, py, elev + ground, elev + ground + rest, "fill", "pier");
      } else stackFill(lv, c.theme, c.material, px, py, elev + ground, elev + c.height, "fill", "pier");
    }
  }
}

/** Stacks fill courses (the cell's own fill or floor tile, else fill.default) from `from` up to `to`. */
export function stackFill(
  lv: RealizeLevel,
  theme: ThemeId,
  material: Material | null,
  x: number,
  y: number,
  from: number,
  to: number,
  role: PlacementRole = "fill",
  elementId = "fill",
): void {
  const { L, emit } = lv;
  const { profile, frame, lookup, pick } = lv.ctx;
  const levelId = L.id;
  // water cells sit on their bed; other cells fill with their own floor tile before the generic fill
  const roles = !material
    ? [FILL_ROLE]
    : isWater(material)
      ? [bedRole(material), BED_DEFAULT_ROLE, FILL_ROLE]
      : [
          ...(profile.rockGroundFaces && isCliffGround(material) ? [fillRole(BARE_ROCK)] : []),
          fillRole(material),
          floorRole(material),
          FILL_ROLE,
        ];
  // stacked courses use the default family (untagged 1×1 variants), not a patch family's tile
  const res = lookup(levelId, theme, roles, ONE_CELL_PLAIN);
  if (!res) return;
  const v = pick(res.variants, `${levelId}:fill:${x}:${y}`);
  if (!v) return;
  const u = v.unitHeight;
  const n = Math.ceil((to - from) / u - EPS);
  const m = frame.rectMin(x, y, 1, 1);
  for (let k = 0; k < n; k++) emit(v, role, m.x, to - (k + 1) * u, m.z, v.rot, { cell: [x, y], elementId });
}
