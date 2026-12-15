/**
 * The `shell` maker: the body itself (objects/body.ts frame). On the ship kit's grid: the kit's hull tiles, its rails,
 * the raised deck's kit walls and stern gallery. Otherwise a hull side of a few bands, not many sticks: a heavy lower
 * band (the `timber` stand-in when the body is wide enough that its wall should be thick: about 6 % of the beam), plank
 * courses above it to the deck line, on a deep body a level railing along the sheer as the bulwark, and one continuous
 * cap rail on top; courses run facet by facet and end at the facet joints, a plug post at every joint where the side
 * turns (technique C6); stem and stern posts and a keel. Then the decks' tiles (one texture), the breaks' bulkheads and
 * steps up to the raised decks.
 */
import { run } from "../../arrange/along";
import { mirror } from "../../arrange/copies";
import { vary } from "../../arrange/modifiers";
import { polyline } from "../../arrange/path";
import {
  lengthwise,
  placedBox,
  type ArrangePiece,
  type Arrangement,
  type Placed,
  type XZ,
} from "../../arrange/piece";
import type { ObjectStoreyUse } from "../../contracts/plan";
import { yawFacing } from "../facing";
import { transform } from "../../arrange/transform";
import { generatorProfile } from "../../plan/generator";
import { pushAll } from "../../util/lists";
import { hashUnitMixed } from "../../util/hash";
import {
  DECK_FLOOR,
  KIT_RAIL,
  SHIP_KIT_FRAME,
  courseRun,
  coursesOf,
  deckOutline,
  galleryOf,
  inGangway,
  kitEndShift,
  shellTop,
  sideAt,
  stemAt,
  sternAt,
  tileRun,
  type BodyFrame,
  type KitHull,
} from "../body";
import { floorOver, wholeCellKeys } from "../deck";
import { kitOr, type ObjectKit } from "../kit";
import { clipX, closedOutline, halfWidthAt, intervals } from "../outline";
import { at, part, type Part, type Space, type Surface } from "../recipe";
import type { MakerContext } from "./context";

/** The shell's parts: the hull, its supports, the decks. */
export function makeShell(ctx: MakerContext): Part[] {
  const { frame: d, kit } = ctx;
  return [
    ...hullParts(d, kit, ctx.lod),
    ...supportParts(d, kit),
    ...deckParts(d, kit, ctx.surfaces, ctx.spaces),
  ];
}

/**
 * The kit's grid hull (SHIP_KIT_FRAME): the bow's halves, side sections (2 long, centreline to gunwale) both sides
 * end to end, the stern's halves, all at the keel (5 under the deck's floor); the bulwark's rail tiles along the
 * deck's edge, the curved bow bulwark, the stern rail; a raised deck's sides of the kit's walls (portholes, the cabin's
 * windows), its stern a gallery of the kit's stern walls, its own rails on top.
 */
function kitHullParts(d: BodyFrame, kit: ObjectKit, h: KitHull): Part[] {
  const F = SHIP_KIT_FRAME;
  const half = d.plan.length / 2;
  const hb = d.plan.halfBeam;
  // the bottom's tiles under the deck on their rim
  const y = d.rim - DECK_FLOOR - h.height;
  const hull: Placed[] = [];
  // the bow and stern blocks carry the stem and the sternpost (the recipe's supports)
  const ends: Placed[] = [];
  // (generator 7, `hullEndsTuck`: a square end's block slides in under the storeys over it, which overhang it; its
  // inner end buried in the last side section, one fused hull)
  const xb = half - h.end / 2 - kitEndShift(d, false);
  const xs = -half + h.end / 2 + kitEndShift(d, true);
  // each end is the kit's curved bow or its square transom, at either end (turned half round at the other): a round or
  // pointed back is the bow turned aft, a square front the transom turned forward (rule: identity cues at the ends)
  const bowStern = d.stern !== "transom";
  const bowCurved = d.front !== "transom";
  // a widened hull: the halves set apart by the flat strips (objects/body.ts kitBeams)
  const widened = hb > h.half + 1e-9;
  // the halves on their sides: "L" on the side `leftSide` says
  const zl = F.leftSide * (hb - h.half / 2);
  if (bowCurved) ends.push(at(h.bowL, xb, y, zl, F.halfYaw), at(h.bowR, xb, y, -zl, F.halfYaw));
  else ends.push(at(h.sternL, xb, y, -zl, F.halfYaw + 180), at(h.sternR, xb, y, zl, F.halfYaw + 180));
  if (bowStern) ends.push(at(h.bowL, xs, y, -zl, F.halfYaw + 180), at(h.bowR, xs, y, zl, F.halfYaw + 180));
  else ends.push(at(h.sternL, xs, y, zl, F.halfYaw), at(h.sternR, xs, y, -zl, F.halfYaw));
  if (widened) {
    if (bowCurved && h.bowFill) ends.push(at(h.bowFill, xb, y, 0, F.halfYaw));
    else if (!bowCurved && h.rudder) ends.push(at(h.rudder, xb, y, 0, F.rudderYaw + 180));
    if (bowStern && h.bowFill) ends.push(at(h.bowFill, xs, y, 0, F.halfYaw + 180));
    else if (!bowStern && h.rudder) ends.push(at(h.rudder, xs, y, 0, F.rudderYaw));
  }
  for (let x = -half + h.end; x < half - h.end - 0.01; x += h.section) {
    const cx = x + h.section / 2;
    hull.push(
      at(h.side, cx, y, hb - h.sideWidth / 2, F.sidePortYaw),
      at(h.side, cx, y, -hb + h.sideWidth / 2, F.sidePortYaw + 180),
    );
    // the flat strip along the keel between the halves (they meet only at the keel: above it is the hold)
    if (widened && h.strip) hull.push(at(h.strip, cx, y, 0));
  }
  const storeys = wallStoreys(d, kit, h);
  // the bulwark: rail tiles in the outer half cell of each side, the curved bow halves, a rail across the stern; a
  // raised deck carries them on its own deck
  const rails = kit.standIn("shipRail")?.pieces ?? [];
  const railStern = kit.standIn("shipRailStern")?.pieces.filter((p) => p.variant.variant === undefined) ?? [];
  const bowRail = kit.piece("shipRailBow");
  // (the rails and the raised decks' sides stand on the highest wall storey: in by its tumblehome)
  const plumb = generatorProfile(kit.generator).hullEndsTuck && d.front === "transom";
  const zr = hb - KIT_RAIL / 2 - (plumb ? 0 : TUMBLE_STEP * Math.max(0, d.storeys.length - 2));
  const rail: Placed[] = [];
  // generator 6 (`railedDeckEdges`): a rail is open only where a way crosses it: the run on the gangway's side is laid
  // up to its cell and on from it (short pieces close the rest), not laid whole and cut by whole pieces after
  const railed = generatorProfile(kit.generator).railedDeckEdges;
  // (over wall storeys the gangway comes aboard through the rim storey's side: the main deck's rail stays whole)
  const g = railed && d.storeys.length <= 1 ? d.gangway : null;
  const run = (a: number, b: number, yy: number, side: 1 | -1, yaw: number): Placed[] =>
    g && g.side === side && g.x > a && g.x < b
      ? [
          ...tileRun(rails, a, g.x - 0.5, yy, side * zr, yaw),
          ...tileRun(rails, g.x + 0.5, b, yy, side * zr, yaw),
        ]
      : tileRun(rails, a, b, yy, side * zr, yaw);
  const sides = (a: number, b: number, yy: number): void => {
    pushAll(rail, run(a, b, yy, 1, F.facePortYaw), run(a, b, yy, -1, F.facePortYaw + 180));
  };
  // (a curved end carries its own walls and rails round its block: the straight sides stop at it; a square one runs on)
  const bowStart = bowCurved ? half - h.end : half;
  const sternStart = bowStern ? -half + h.end : -half;
  const aftX = d.aft?.x ?? sternStart;
  // (measured: the fences stand on the hull's rim, 5 up, under the deck's floor top)
  const rim = d.deck - DECK_FLOOR;
  const foreX = d.fore?.x ?? bowStart;
  sides(aftX, foreX, rim);
  // a rail across the hull at station `x` (its outer face toward the stern, `toward` -1, or the bow, +1), from -from
  // to `from` (or between `lo` and `from`)
  const crossRail = (x: number, yy: number, from: number, toward: 1 | -1, lo = -from): void => {
    // generator 6 (`railedDeckEdges`): the side's short pieces close what the cross pieces leave at the end
    const pool = railStern.length > 0 ? (railed ? [...railStern, ...rails] : railStern) : rails;
    for (let z = lo; z < from - 0.01;) {
      const p = [...pool]
        .sort((a, b) => b.measures.length - a.measures.length)
        .find((q) => z + q.measures.length <= from + 0.01);
      if (!p) break;
      // (the port face's turn a quarter back: the face toward the stern; a quarter on: toward the bow)
      rail.push(at(p, x, yy, z + p.measures.length / 2, F.facePortYaw + 90 * toward));
      z += p.measures.length;
    }
  };
  // the curved bulwark round a bow (and round a bow-shaped stern, turned aft), its halves set apart by the strip's
  // width on a widened hull and a short rail across the strip's end
  const gap = hb - h.half;
  const bowEnd = (x: number, yy: number, aft: boolean): void => {
    if (!bowRail) return;
    const t = aft ? 180 : 0;
    const s = aft ? -1 : 1;
    rail.push(
      at(bowRail, x, yy, s * (hb - h.half / 2), F.bowFenceYaw + t),
      at(bowRail, x, yy, -s * (hb - h.half / 2), F.bowFenceYaw + F.bowRailStarboardTurn + t),
    );
    if (gap > 0.01) crossRail(aft ? -half + KIT_RAIL / 2 : half - KIT_RAIL / 2, yy, gap, aft ? -1 : 1);
  };
  // the rail round an end at a deck's top `yy`: the curved bulwark round a curved end (on the rim under the main deck's
  // floor), a rail across a square one
  const endRail = (aft: boolean, yy: number): void => {
    if (aft ? bowStern : bowCurved) bowEnd(aft ? xs : xb, yy - (yy === d.deck ? DECK_FLOOR : 0), aft);
    else crossRail(aft ? -half + KIT_RAIL / 2 : half - KIT_RAIL / 2, yy, hb - KIT_RAIL, aft ? -1 : 1);
  };
  if (!d.fore) endRail(false, d.deck);
  const sternRail = (yy: number): void => {
    endRail(true, yy);
  };
  const parts: Part[] = [];
  pushAll(parts, storeys);
  // a raised deck's sides: the kit's walls (portholes; the cabin's windows) on the main deck from `a` to `b`, a storey
  // tall with the raised deck's floor
  const wall = kit.piece("shipWall");
  const port = kit.piece("shipWindow") ?? kit.piece("shipPorthole");
  const raisedSides = (a: number, b: number): Placed[] => {
    const walls: Placed[] = [];
    if (wall)
      for (const [z, yaw] of [
        [zr, F.facePortYaw],
        [-zr, F.facePortYaw + 180],
      ] as const)
        for (let x = a, k = 0; x < b - 0.01; k++) {
          // windows between solid bays: a window, then a 2-long wall
          const p = port && k % 2 === 0 && x + port.measures.length <= b + 0.01 ? port : wall;
          if (x + p.measures.length > b + 0.01) break;
          walls.push(at(p, x + p.measures.length / 2, d.deck, z, yaw));
          x += p.measures.length;
        }
    return walls;
  };
  if (d.fore) {
    // a forecastle: its sides of the kit's walls to the bow block, the quarter-round walls round the bow, the rails
    // and the curved bulwark on its deck, a rail across its break
    const walls = [...raisedSides(d.fore.x, bowStart), ...endWalls(d, kit, h, d.deck, false, false)];
    if (walls.length > 0) parts.push(part("raised sides", "mass", walls, { role: "surface" }));
    sides(d.fore.x, bowStart, d.fore.y);
    endRail(false, d.fore.y);
    if (generatorProfile(kit.generator).railedDeckEdges)
      crossRail(d.fore.x + KIT_RAIL / 2, d.fore.y, hb - KIT_RAIL, -1);
  }
  if (d.aft) {
    const top = d.aft.y;
    // the raised deck aft: its sides; its stern a gallery of stern walls (corners and windows) across the transom, or
    // round a bow-shaped stern the quarter-round walls
    const gallery = bowStern ? null : galleryOf(kit);
    const sideFrom = gallery ? -half + gallery.depth : sternStart;
    const walls: Placed[] = [
      ...(bowStern ? curvedEnd(d, kit, h, d.deck, true) : []),
      ...raisedSides(sideFrom, aftX),
    ];
    if (gallery) pushAll(walls, gallery.place(-half, d.deck, hb));
    if (walls.length > 0) parts.push(part("raised sides", "mass", walls, { role: "surface" }));
    sides(sternStart, aftX, top);
    sternRail(top);
    // generator 6 (`railedDeckEdges`): every edge of a raised walking surface with a drop below it is railed, so the
    // raised deck's break over the main deck too (its ladder comes up through the deck, not across this edge)
    if (generatorProfile(kit.generator).railedDeckEdges)
      crossRail(aftX - KIT_RAIL / 2, top, hb - KIT_RAIL, 1);
  } else sternRail(d.deck);
  // the body's condition on every construction of it: rails and walls broken out, weed at the waterline
  const wear = WEAR[d.condition];
  const broken = (ps: Arrangement, share: number, k: string): Placed[] =>
    share > 0 ? [...vary(ps, { seed: `${d.seed}:${k}`, empty: share, maxEmptyRun: 2 })] : [...ps];
  const kept = broken(
    rail.filter((q) => !inGangway(d, q)),
    wear.rail,
    "rail",
  );
  // (a surface its wear broke out is meant to have gaps)
  const worn = parts.map((p) =>
    p.slot === "mass"
      ? {
          ...p,
          pieces: broken(p.pieces, wear.wall, p.name),
          ...(wear.wall > 0 ? { open: true as const } : {}),
        }
      : p,
  );
  const weed = waterlineGrowth(d, kit, wear.weed);
  // generator 7 (`hullEndsTuck`): an end block slid into the last side section is one fused group with the sides
  // (arrange/fused.ts; their faces stand apart by their meshes' own reach, objects/shipKitGeometry.ts MEASURED_HULL_SKIN)
  const slid = (q: Placed): boolean =>
    (q.x < 0 ? kitEndShift(d, true) : kitEndShift(d, false)) > 0 && Math.abs(q.x) > half - h.end - 1e-6;
  const fusedEnds = ends.filter(slid);
  const hullPart = part("hull", "mass", [...hull, ...fusedEnds], { role: "surface" });
  return [
    fusedEnds.length > 0 ? { ...hullPart, fused: true as const } : hullPart,
    part(
      "stem and stern",
      "supports",
      ends.filter((q) => !slid(q)),
      { role: "surface" },
    ),
    ...worn,
    // (a railing, opened where a way crosses it: a surface meant to have gaps)
    part("bulwark rail", "face", kept, { role: "surface", open: true }),
    ...(weed.length > 0 ? [part("weed", "trim", weed, { rung: 100, kind: "detail" })] : []),
  ];
}

/** How a body's condition shows on a kit hull: the share of rail and wall pieces gone, the weed along its sides. */
const WEAR: Readonly<Record<BodyFrame["condition"], { rail: number; wall: number; weed: number }>> = {
  new: { rail: 0, wall: 0, weed: 0 },
  worn: { rail: 0.1, wall: 0, weed: 0.2 },
  derelict: { rail: 0.3, wall: 0.12, weed: 0.5 },
};

/** Weed clinging to a hull's sides at the waterline: a clump at a seeded share of its stations, a tile apart. */
function waterlineGrowth(d: BodyFrame, kit: ObjectKit, share: number): Placed[] {
  const g = kit.piece("growth");
  if (!g || share <= 0) return [];
  const half = d.plan.length / 2;
  const out: Placed[] = [];
  for (let x = -half + 1; x < half - 1; x += 1)
    for (const s of [1, -1])
      if (hashUnitMixed(d.seed, "weed", x, s) < share)
        out.push(at(g, x, -0.3, s * (halfWidthAt(closedOutline(sideAt(d, 0)), x) + 0.05)));
  return out;
}

/** A kit piece's length along the wall it stands in (laid with the walls' turn, its x runs along the wall). */
const along = (p: ArrangePiece): number => p.variant.geom.size.x;

/**
 * The quarter-round walls round one end's halves (the bow, or a bow-shaped stern turned aft), a storey's walls tall
 * from `y0`, and on a widened hull a straight wall across the strip's end between them.
 */
function curvedEnd(d: BodyFrame, kit: ObjectKit, h: KitHull, y0: number, aft: boolean): Placed[] {
  const F = SHIP_KIT_FRAME;
  const curved = kit.piece("shipWallCurved");
  const wall = kit.piece("shipWall");
  if (!curved) return [];
  const half = d.plan.length / 2;
  const hb = d.plan.halfBeam;
  const x = aft ? -half + h.end / 2 : half - h.end / 2;
  const t = aft ? 180 : 0;
  const s = aft ? -1 : 1;
  const out: Placed[] = [
    at(curved, x, y0, s * (hb - h.half / 2), F.bowWallYaw + t),
    at(curved, x, y0, -s * (hb - h.half / 2), F.bowWallYaw + F.bowRailStarboardTurn + t),
  ];
  const gap = hb - h.half;
  if (gap > 0.01 && wall)
    for (let z = -gap; z + along(wall) <= gap + 0.01; z += along(wall))
      out.push(at(wall, s * (half - KIT_RAIL / 2), y0, z + along(wall) / 2, F.facePortYaw + 90 * s));
  return out;
}

/**
 * A storey's walls round one end from `y0`: the quarter-round walls round a curved end; across a square one the kit's
 * walls, its face outward, a window every other bay when `windows`.
 */
function endWalls(
  d: BodyFrame,
  kit: ObjectKit,
  h: KitHull,
  y0: number,
  aft: boolean,
  windows: boolean,
): Placed[] {
  const curved = aft ? d.stern !== "transom" : d.front !== "transom";
  if (curved) return curvedEnd(d, kit, h, y0, aft);
  const wall = kit.piece("shipWall");
  const window = kit.piece("shipWindow");
  const filler = kit.piece("shipWallFiller");
  if (!wall) return [];
  const hb = d.plan.halfBeam;
  const x = aft ? -d.plan.length / 2 + KIT_RAIL / 2 : d.plan.length / 2 - KIT_RAIL / 2;
  const out: Placed[] = [];
  for (let z = -hb + KIT_RAIL, n = 0; z < hb - KIT_RAIL - 0.01; n++) {
    const want = windows && n % 2 === 1 ? window : wall;
    const p = [want, wall, window, filler].find(
      (q): q is ArrangePiece => q !== null && z + along(q) <= hb - KIT_RAIL + 0.01,
    );
    if (!p) break;
    out.push(at(p, x, y0, z + along(p) / 2, SHIP_KIT_FRAME.facePortYaw + (aft ? -90 : 90)));
    z += along(p);
  }
  return out;
}

/** How far each wall storey over the rim one stands in from the one under it (tiles: tumblehome). */
const TUMBLE_STEP = 0.25;
/** How far the wale stands proud of the side (tiles). */
const WALE_PROUD = 0.25;

/** What stands in a wall storey's side at each bay, by the storey's use: gun ports, portholes, or plain walls. */
const BAY_OPENING: Readonly<Record<ObjectStoreyUse, "shipGunport" | "shipPorthole" | null>> = {
  gun_deck: "shipGunport",
  berth: "shipPorthole",
  hold: null,
};

/**
 * The hull's wall storeys over its bottom (objects/body.ts `storeys`; parts-method rule 6, repeat storeys, never scale):
 * each a storey of the kit's walls along both sides, a bay of wall then an opening by its use (a gun port with a gun
 * behind it, muzzle out; a porthole), across a square stern (windows on a berth) or round the quarter-round ends, the
 * entry port where people board left open on the rim storey, and a band of the kit's floor edge between storeys.
 */
function wallStoreys(d: BodyFrame, kit: ObjectKit, h: KitHull): Part[] {
  const ups = d.storeys.slice(1);
  const wall = kit.piece("shipWall");
  if (ups.length === 0 || !wall) return [];
  const F = SHIP_KIT_FRAME;
  const half = d.plan.length / 2;
  const hb = d.plan.halfBeam;
  const bowStern = d.stern !== "transom";
  const zr = hb - KIT_RAIL / 2;
  const filler = kit.piece("shipWallFiller");
  const window = kit.piece("shipWindow");
  const band = kit.piece("shipDeckEdge");
  const cannon = kit.piece("shipCannon");
  const a = bowStern ? -half + h.end : -half;
  const b = d.front !== "transom" ? half - h.end : half;
  // a square stern carries its lights: the kit's stern gallery on every storey (its walls a storey tall), else windows
  const gallery = bowStern ? null : galleryOf(kit);
  const g = d.gangway;
  const walls: Placed[] = [];
  const bands: Placed[] = [];
  const guns: Placed[] = [];
  // lay a run from lo to hi: the bay's pattern first, then whatever fits (a wall, an opening piece, a filler)
  const lay = (
    lo: number,
    hi: number,
    y0: number,
    pattern: (n: number) => ArrangePiece | null,
    put: (p: ArrangePiece, c: number) => void,
  ): void => {
    for (let x = lo, n = 0; x < hi - 0.01; n++) {
      const p = [pattern(n), wall, window, filler].find(
        (q): q is ArrangePiece => q !== null && x + along(q) <= hi + 0.01,
      );
      if (!p) break;
      put(p, x + along(p) / 2);
      x += along(p);
    }
  };
  ups.forEach((s, i) => {
    const y0 = s.floorY;
    const opening = BAY_OPENING[s.use];
    const open = opening ? kit.piece(opening) : null;
    // the side leans in a little each storey up (tumblehome: the storey over the rim one stands a quarter tile in, the
    // next half a tile), the band over the joint hiding the step
    // (generator 7, `hullEndsTuck`: under a square front's flat end walls, which span the storey's full width, the sides
    // stand plumb: a storey never narrower at an end than the one under it; a square stern's gallery spans it already)
    const plumb = generatorProfile(kit.generator).hullEndsTuck && d.front === "transom";
    const inset = plumb ? 0 : TUMBLE_STEP * i;
    // (the gallery's sides take its depth at a square stern)
    const from = gallery ? a + gallery.depth : a;
    for (const side of [1, -1] as const) {
      const yaw = side === 1 ? F.facePortYaw : F.facePortYaw + 180;
      // the entry port: the rim storey's side left open one cell where the gangway comes aboard
      const spans: Array<[number, number]> =
        i === 0 && g && g.side === side && g.x > from && g.x < b
          ? [
              [from, g.x - 0.5],
              [g.x + 0.5, b],
            ]
          : [[from, b]];
      for (const [lo, hi] of spans)
        lay(
          lo,
          hi,
          y0,
          (n) => (n % 2 === 1 ? open : wall),
          (p, c) => {
            walls.push(at(p, c, y0, side * (zr - inset), yaw));
            // a gun behind each gun port, on the storey's floor, its muzzle in the port
            if (p === open && s.use === "gun_deck" && cannon)
              guns.push(
                at(
                  cannon,
                  c,
                  y0,
                  side * (hb - inset - KIT_RAIL - cannon.measures.length / 2 + 0.3),
                  side === 1 ? yawFacing(cannon, [0, 1]) : yawFacing(cannon, [0, -1], 180),
                ),
              );
          },
        );
      // the wale: a band of the floor's edge tiles standing proud of the side at the joint under each wall storey (the
      // bottom's rim, and between storeys), a heavier line at every deck
      if (band)
        pushAll(
          bands,
          tileRun(
            [band],
            a,
            b,
            y0 - DECK_FLOOR,
            side * (hb - inset + WALE_PROUD - band.variant.geom.size.z / 2),
            yaw,
          ),
        );
    }
    if (gallery) pushAll(walls, gallery.place(-half, y0, hb));
    else pushAll(walls, endWalls(d, kit, h, y0, true, true));
    pushAll(walls, endWalls(d, kit, h, y0, false, false));
  });
  return [
    part(
      "hull storeys",
      "mass",
      walls.filter((q) => !inGangway(d, q)),
      { role: "surface" },
    ),
    part("storey bands", "trim", bands),
    part("guns below", "stowage", guns, { rung: 100, kind: "detail" }),
  ].filter((p) => p.pieces.length > 0);
}

/** The hull side: courses (mass), plug posts at the facet joints, the cap rail and the bulwark railing (face). */
/**
 * A raft's floats: logs (the heavy timber, else planks) laid lengthwise side by side under its deck, their tops at the
 * deck's underside, their bottoms in the water; worn and derelict rafts lose some.
 */
function raftParts(d: BodyFrame, kit: ObjectKit): Part[] {
  const log = kit.piece("timber") ?? kit.piece("plank");
  if (!log) return [];
  const half = d.plan.length / 2;
  const w = log.measures.width;
  const h = log.variant.geom.size.y;
  // (under the deck's planks: raftDeck)
  const y = d.deck - (kit.piece("plank")?.variant.geom.size.y ?? DECK_FLOOR) - h + 0.02;
  const out: Placed[] = [];
  const n = Math.max(2, Math.floor((2 * d.plan.halfBeam) / (w + 0.05)));
  for (let k = 0; k < n; k++) {
    const z = -d.plan.halfBeam + w / 2 + (k * (2 * d.plan.halfBeam - w)) / (n - 1);
    pushAll(
      out,
      transform(
        run(lengthwise(log), {
          path: polyline([
            [-half + 0.1, z],
            [half - 0.1, z],
          ]),
          overlap: 0.05,
        }),
        {
          dy: y,
        },
      ),
    );
  }
  const wear = WEAR[d.condition];
  const kept =
    wear.rail > 0 ? vary(out, { seed: `${d.seed}:floats`, empty: wear.rail / 2, maxEmptyRun: 1 }) : out;
  return [part("floats", "mass", kept)];
}

/** A raft's deck: planks across it side by side, their tops at the deck; null without a plank (floor tiles then). */
function raftDeck(d: BodyFrame, kit: ObjectKit, surfaces: readonly Surface[]): Placed[] | null {
  const plank = kit.piece("plank");
  const deck = surfaces.find((s) => s.id === "deck");
  if (!plank || !deck) return null;
  const w = plank.measures.width;
  const h = plank.variant.geom.size.y;
  const half = d.plan.length / 2;
  const hb = d.plan.halfBeam;
  const out: Placed[] = [];
  for (let x = -half + w / 2; x <= half - w / 2 + 1e-9; x += w + 0.01)
    pushAll(
      out,
      transform(
        run(lengthwise(plank), {
          path: polyline([
            [x, -hb + 0.05],
            [x, hb - 0.05],
          ]),
          overlap: 0.05,
        }),
        {
          dy: d.deck - h,
        },
      ),
    );
  return out;
}

function hullParts(d: BodyFrame, kit: ObjectKit, lod: number): Part[] {
  if (d.hull) return kitHullParts(d, kit, d.hull);
  if (d.form === "raft") return raftParts(d, kit);
  const plank = kit.piece("plank");
  const courses = coursesOf(d, kit);
  if (!plank || courses.length === 0) return [];
  const half = d.plan.length / 2;
  const hull: Placed[] = [];
  const capped: { y: number; pts: XZ[] }[] = [];
  const top = courses.length - 1;
  // a planked gun deck's ports: the courses across a port's height run in stretches between the ports
  const ports = plankedPorts(d, kit);
  courses.forEach((c, k) => {
    const h = c.piece.variant.geom.size.y;
    const next = courses[k + 1];
    const exists = (x: number): boolean => c.y + h <= shellTop(d, x) + 0.02 && !ports.open(x, c.y, c.y + h);
    const capHere = (x: number): boolean =>
      exists(x) && !(next && next.y + next.piece.variant.geom.size.y <= shellTop(d, x) + 0.02);
    const caps = intervals(capHere, -half - 1, half + 2);
    const keep = lod >= 2 || (lod === 1 && (k % 2 === 0 || k === top)) || caps.length > 0;
    const side = sideAt(d, c.y);
    const module = lengthwise(c.piece);
    for (const [a, b] of lod === 0 ? caps : intervals(exists, -half - 1, half + 2))
      if (keep)
        pushAll(hull, mirror(courseRun(module, clipX(side, a, b), c.y, d.seed, k), { axis: "z", at: 0 }));
    for (const [a, b] of caps) capped.push({ y: c.y + h, pts: clipX(side, a, b) });
    // a square end (a transom, aft or forward) is planked across, course by course (rule: a hull is closed all round)
    const ends: Array<[XZ, number]> = [
      [side[0] ?? [-half, 0], 500],
      [side[side.length - 1] ?? [half, 0], 600],
    ];
    for (const [[ex, sh], salt] of ends) {
      // (generator 7, `hullEndsTuck`: a tucked stern's line stands in from the stern's at the deck)
      const xe = ex < 0 ? sternAt(d, c.y) : ex;
      if (!(sh >= 0.2 && exists(xe) && keep && (lod > 0 || capHere(xe)))) continue;
      const t = c.piece.measures.width;
      pushAll(
        hull,
        courseRun(
          module,
          [
            [xe, -sh + t / 2],
            [xe, sh - t / 2],
          ],
          c.y,
          d.seed,
          k + salt,
        ),
      );
      if (capHere(xe))
        capped.push({
          y: c.y + h,
          pts: [
            [xe, -sh],
            [xe, sh],
          ],
        });
    }
  });
  // on the side's top: a level railing along the sheer (deep bodies), then one continuous cap rail
  const rail = d.railed ? kit.piece("rail") : null;
  const railing: Placed[] = [];
  const cap: Placed[] = [];
  capped.forEach((c, k) => {
    const across = Math.abs((c.pts[0]?.[0] ?? 0) - (c.pts[c.pts.length - 1]?.[0] ?? 0)) < 1e-6;
    const runs = (a: Arrangement): Arrangement => (across ? a : mirror(a, { axis: "z", at: 0 }));
    let y = c.y - 0.01;
    if (rail) {
      pushAll(railing, runs(courseRun(lengthwise(rail), c.pts, y, d.seed, 3000 + k)));
      y += rail.variant.geom.size.y - 0.02;
    }
    pushAll(cap, runs(courseRun(lengthwise(plank), c.pts, y, d.seed, 1000 + k)));
  });
  // no plank end past the stern line or the stem: a module that a short end stretch could not hold is left out
  const inside = (q: Placed): boolean => {
    const b = placedBox(q);
    return b.min.x >= -half - 0.3 && b.max.x <= stemAt(d, q.y) + 0.3;
  };
  const open = (q: Placed): boolean => inside(q) && !inGangway(d, q);
  const worn = d.condition === "derelict" ? { empty: 0.06, maxEmptyRun: 1 } : {};
  const kept = hull.filter(open);
  const parts = [
    part(
      "hull",
      "mass",
      d.condition === "new" ? kept : vary(kept, { seed: `${d.seed}:hull`, along: 0.03, ...worn }),
    ),
    part("cap rail", "face", cap.filter(open)),
    part("joint plugs", "mass", lod > 0 ? plugs(d, kit).filter((q) => !inGangway(d, q)) : []),
  ];
  if (ports.guns.length > 0)
    parts.push(part("gun deck guns", "stowage", ports.guns, { rung: 100, kind: "detail" }));
  const wear = WEAR[d.condition];
  const keptRail =
    wear.rail > 0
      ? vary(railing.filter(open), { seed: `${d.seed}:railing`, empty: wear.rail, maxEmptyRun: 2 })
      : railing.filter(open);
  if (keptRail.length > 0) parts.push(part("bulwark rail", "face", keptRail));
  const weed = d.form === "open" ? [] : waterlineGrowth(d, kit, wear.weed);
  if (weed.length > 0) parts.push(part("weed", "trim", weed, { rung: 100, kind: "detail" }));
  return parts;
}

/** How far apart (tiles) a planked gun deck's ports stand, and the opening's height over its floor. */
const PORT_PITCH = 3;
const PORT_SILL = 0.5;
const PORT_HEAD = 1.4;
/** Half a port's width: the stretch between two ports holds one plank (2 long) and a little. */
const PORT_HALF = 0.45;

/**
 * A planked hull's gun ports (the kit's wall storeys have their own): on every gun deck storey, a port each side every
 * `PORT_PITCH` along the stretch where the side runs full width, the courses across it left open there (`open`), a gun on the
 * deck behind each, its muzzle in the opening facing out. None without a gun piece (the side stays whole).
 */
function plankedPorts(
  d: BodyFrame,
  kit: ObjectKit,
): { open: (x: number, y0: number, y1: number) => boolean; guns: Placed[] } {
  const gun = kit.piece("shipCannon") ?? kit.piece("gun");
  const decks = d.hull || !gun ? [] : d.storeys.filter((s) => s.use === "gun_deck");
  if (!gun || decks.length === 0) return { open: () => false, guns: [] };
  const outline = closedOutline(sideAt(d, d.deck));
  const full = (x: number): boolean => halfWidthAt(outline, x) >= 0.6 * d.plan.halfBeam;
  const half = d.plan.length / 2;
  const xs: number[] = [];
  for (let x = -half + PORT_PITCH; x <= half - PORT_PITCH; x += PORT_PITCH)
    if (full(x) && full(x - 0.6) && full(x + 0.6)) xs.push(x);
  const windows = decks.flatMap((s) =>
    xs.map((x) => ({ x, y0: s.floorY + PORT_SILL, y1: s.floorY + PORT_HEAD, floor: s.floorY })),
  );
  const guns: Placed[] = [];
  const glen = gun.measures.length;
  for (const w of windows)
    for (const side of [1, -1]) {
      const hw = halfWidthAt(closedOutline(sideAt(d, w.y0)), w.x);
      // the muzzle in the opening: the gun's front at the side's outer face
      guns.push(at(gun, w.x, w.floor, side * (hw - glen / 2 + 0.15), yawFacing(gun, [0, side])));
    }
  // (a course across a port's height leaves the port's width open: half a tile each side of it)
  const open = (x: number, y0: number, y1: number): boolean =>
    windows.some((w) => Math.abs(x - w.x) < PORT_HALF && y0 < w.y1 && y1 > w.y0);
  return { open, guns };
}

/** A post at every joint where the side turns (the C6 plug), from the waterline to the side's top. */
function plugs(d: BodyFrame, kit: ObjectKit): Placed[] {
  const post = kit.piece(kitOr(kit, "shipSpar", "post"));
  if (!post) return [];
  const side = sideAt(d, d.deck);
  const ph = post.variant.geom.size.y;
  const out: Placed[] = [];
  for (let i = 1; i < side.length - 1; i++) {
    const [x, z] = side[i] as XZ;
    const y = Math.max(-d.draft, shellTop(d, x) - ph);
    // generator 7 (`boatsWhole`): a plug taller than the side would stand proud of the gunwale: none there
    if (generatorProfile(kit.generator).boatsWhole && y + ph > shellTop(d, x) + 0.05) continue;
    // generator 7 (`hullEndsTuck`): a joint the tuck draws in under its foot would stand out of the hull there (a post
    // cannot lean): none there
    if (d.tuck.along > 0 && Math.abs(halfWidthAt(closedOutline(sideAt(d, y)), x) - z) > 0.15) continue;
    pushAll(out, mirror([at(post, x, y, z)], { axis: "z", at: 0 }));
  }
  return out;
}

/** Stem and stern posts (stacked poles leaning with the stem, a short post on a small hull), and the keel. */
function supportParts(d: BodyFrame, kit: ObjectKit): Part[] {
  // the kit's hull tiles carry their own stem, sternpost and keel; a raft's floats are its frame
  if (d.hull || d.form === "raft") return [];
  const parts: Part[] = [];
  const half = d.plan.length / 2;
  const stack = (xAt: (y: number) => number, from: number, to: number): Placed[] => {
    const pole = kit.piece("pole");
    const post = kit.piece("post");
    // generator 7 (`hullEndsTuck`): an end line that comes out going up (the tuck) is followed in short posts, each
    // set where the line is a quarter up it (a post cannot lean: stepped, it stays on the line within a little)
    const tucked = d.tuck.along > 0;
    const piece =
      post && pole && (tucked || to - from < pole.variant.geom.size.y - 0.5) ? post : (pole ?? post);
    if (!piece) return [];
    const len = piece.variant.geom.size.y;
    // generator 7 (`boatsWhole`): a post far taller than the end it closes (a small boat's) is left out, not proud
    if (generatorProfile(kit.generator).boatsWhole && len > to - from + 0.45) return [];
    const out: Placed[] = [];
    for (let y = from; y < to - 0.05; y += len - 0.3)
      out.push(at(piece, xAt(tucked ? y + len / 4 : y + len / 2), y, 0));
    const last = out[out.length - 1];
    const prev = out[out.length - 2];
    if (last && prev && last.y + len > to + 0.3) {
      const y = Math.max(from, to - len);
      if (y > prev.y + 0.3) out[out.length - 1] = { ...last, y };
      else out.pop();
    }
    return out;
  };
  parts.push(
    part(
      "stem",
      "supports",
      stack((y) => stemAt(d, y) + 0.05, -d.draft, shellTop(d, half) + 0.4),
      {
        hold: "fastened",
      },
    ),
  );
  const sternOut = d.plan.sternHalf >= 0.2 ? 0.1 : 0.05;
  parts.push(
    part(
      "sternpost",
      "supports",
      // (the post stands where the stern line is at its foot: under a tuck the line comes aft going up)
      stack((y) => sternAt(d, y) - sternOut, -d.draft, shellTop(d, -half) + 0.3),
      { hold: "fastened" },
    ),
  );
  const timber = kit.piece("timber");
  // a keel timber is too heavy for an open hull (it would stand through the bottom boards); with rooms aboard the
  // hold's floor is the bottom (a keel would stand through it)
  if (timber && d.form !== "open" && !d.interior) {
    const keel = transform(
      run(lengthwise(timber), {
        path: polyline([
          [-half + 0.3, 0],
          [half - 0.4, 0],
        ]),
        overlap: 0.05,
      }),
      { dy: -d.draft },
    );
    parts.push(part("keel", "frame", keel, { rung: 200, kind: "interior" }));
  }
  return parts;
}

/** The decks' tiles (one texture each), the bulkheads across the breaks, and steps up to the raised decks. */
function deckParts(
  d: BodyFrame,
  kit: ObjectKit,
  surfaces: readonly Surface[],
  spaces: readonly Space[],
): Part[] {
  // one deck texture for the whole body: the ship kit's deck tiles, else the wooden floor tiles; with rooms aboard
  // the whole cells are the deck areas' floors (the level lays them) and the shell lays the margins only
  const deckTiles = {
    small: kitOr(kit, "shipDeckSmall", "deckSmall"),
    big: kitOr(kit, "shipDeck", "deck"),
  };
  // a raft's deck is planks laid across its floats (timber in any theme, never a floor tile's stone)
  const plankDeck = d.form === "raft" ? raftDeck(d, kit, surfaces) : null;
  if (plankDeck) return [part("decks", "deck", plankDeck, { rung: 50, kind: "interior" })];
  const tiles = surfaces
    .flatMap((s) => floorOver(s.polygon, s.y, kit, `${d.seed}:deck`, deckTiles, { wholeCells: !d.interior }))
    .filter((q) => !inGangway(d, q));
  // a shell is capped across its whole width at every deck level: under a raised deck the main deck's level runs on to
  // the hull's end (its stern block, under the gallery), the cabin's own floor left to the level that lays it
  // (with rooms aboard the cap is laid here: the cabin's whole cells are the level's floor)
  if (d.hull && d.aft && d.interior) {
    const half = d.plan.length / 2;
    const cabin = spaces.find((s) => s.floorY === d.deck && s.id === "stern cabin");
    const raised = surfaces.find((s) => s.id === "quarterdeck");
    const under = cabin && raised ? wholeCellKeys(raised.polygon) : new Set<string>();
    const taken = new Set([...(cabin ? wholeCellKeys(cabin.polygon) : [])].filter((k) => under.has(k)));
    const cap = floorOver(
      deckOutline(d, d.deck, 2 * KIT_RAIL, -half - 2, d.aft.x),
      d.deck,
      kit,
      `${d.seed}:deck`,
      deckTiles,
      {
        taken,
      },
    );
    pushAll(tiles, cap);
  }
  const parts = [part("decks", "deck", tiles, { rung: 50, kind: "interior" })];
  // with rooms aboard, the breaks are the cabins' walls and the steps are the level's links
  if (d.interior) return parts;
  const kitWall = d.hull ? kit.piece("shipWall") : null;
  if (d.hull && kitWall && d.aft) {
    // the kit's break: its walls across the raised deck's front, facing forward, a storey tall with the deck's floor
    const w = halfWidthAt(deckOutline(d, d.deck, 2 * KIT_RAIL, -1e3, 1e3), d.aft.x);
    const front: Placed[] = [];
    for (let z = -w; z + kitWall.measures.length <= w + 0.01; z += kitWall.measures.length)
      front.push(
        at(
          kitWall,
          d.aft.x + KIT_RAIL / 2,
          d.deck,
          z + kitWall.measures.length / 2,
          SHIP_KIT_FRAME.facePortYaw + 90,
        ),
      );
    if (front.length > 0) parts.push(part("breaks", "deck", front, { rung: 50, kind: "silhouette" }));
    return parts;
  }
  const plank = kit.piece("plank");
  const step = kit.piece("deckSmall");
  const breaks: Placed[] = [];
  for (const r of [d.fore, d.aft]) {
    if (!r || !plank) continue;
    const w = halfWidthAt(deckOutline(d, d.deck, plank.measures.width, -1e3, 1e3), r.x);
    const h = plank.variant.geom.size.y;
    for (let y = d.deck, k = 0; y + h <= r.y + 0.01; y += h - 0.037, k++)
      pushAll(
        breaks,
        courseRun(
          lengthwise(plank),
          [
            [r.x, -w],
            [r.x, w],
          ],
          y,
          d.seed,
          2000 + k,
        ),
      );
    if (step) {
      const dir = r === d.fore ? -1 : 1;
      const side = r === d.fore ? 1 : -1;
      for (const z of [0.5, 1.5]) breaks.push(at(step, r.x + dir * 0.5, d.deck, side * z));
    }
  }
  if (breaks.length > 0) parts.push(part("breaks", "deck", breaks, { rung: 50, kind: "silhouette" }));
  return parts;
}
