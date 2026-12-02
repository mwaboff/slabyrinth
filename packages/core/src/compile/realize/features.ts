/**
 * Realize, feature passes: every resolved feature (covered stalls through compile/stalls.ts, custom assets by name,
 * the run mix, cliff tones, wall-mounted and wall-facing pieces, assemblies), then the rock dressing piled on
 * outcrops.
 * Reads: the level's features, outcrops, edges and cells; the cliff tones (cliffBand.ts). Writes: feature placements;
 * custom, vehicle, variant, footprint and landmark diagnostics.
 */
import type { Placement, RoleName } from "../../contracts/compiler";
import type { Side, ThemeId } from "../../contracts/plan";
import { EDGE, type ResolvedFeature } from "../../contracts/resolved";
import { featureInfo, isBandRock, isLandmark } from "../../gen/catalog";
import { stallPieceOf } from "../../gen/market";
import { frontSide, glows } from "../../gen/pieceFacts";
import { roomTakesGlow } from "../../gen/roomTraits";
import { featureRoles } from "../../gen/surfaces";
import { footprintFromGeom, type ResolvedVariant, type RoleResolution } from "../../palette/resolve";
import { featureRole } from "../../palette/roles";
import { variantNamed } from "../../palette/filters";
import { quarterTurn, rotateDir, rotateXZ } from "../geometry";
import { h32Utf16 } from "../../util/hash";
import { realizeStall } from "../stalls";
import type { CliffTones } from "./cliffBand";
import { OPPOSITE } from "../../gen/gridGeometry";
import { EPS, type RealizeLevel } from "./level";
import { maxOf } from "../../util/lists";
import { hintRank } from "../../palette/hintRank";

/** What every feature of one layFeatures call shares. */
interface FeaturePass {
  lv: RealizeLevel;
  tones: CliffTones;
  /**
   * Upright pieces already realized per role, for the run mix: along a row or column, a piece does not take
   * an asset a neighbour within three cells already shows (a row of identical cypresses read as a planted hedge), when
   * its role has another weighted asset.
   */
  runPicks: Map<string, Array<{ x: number; y: number; uuid: string }>>;
  /** Feature types that stand against a wall and so must not face into one (orientation calibration). */
  wallFacing: ReadonlySet<string>;
}

/** The asset a feature is built from, the palette's rotation rule for it and the role it came from. */
interface FeatureAsset {
  v: ResolvedVariant;
  rule: string;
  role: RoleName;
}

// ── features ──
export function layFeatures(lv: RealizeLevel, tones: CliffTones): void {
  const pass: FeaturePass = {
    lv,
    tones,
    runPicks: new Map(),
    wallFacing: new Set(lv.ctx.orientation.wallFacingFeatures ?? []),
  };
  for (const f of lv.L.features) placeFeature(pass, f);
}

/** One feature: a covered stall from its parts, else one asset (choose, turn, place) with its assembly parts. */
function placeFeature(pass: FeaturePass, f: ResolvedFeature): void {
  const { lv } = pass;
  if (buildCoveredStall(lv, f)) return;
  const theme = lv.V.themeAt(f.theme, f.at[0], f.at[1]);
  const asset = f.type === "custom" ? customAsset(lv, f) : paletteAsset(pass, f, theme);
  if (!asset) return;
  const deg = featureTurn(pass, f, asset);
  if (f.type === "custom") reportCustomPiece(lv, f, asset, deg);
  noteFootprint(lv, f, asset.v, deg);
  if (f.wall) {
    mountOnWall(lv, f, asset, deg);
    return;
  }
  noteShortLandmark(lv, f, asset.v);
  placeStanding(lv, f, asset.v, deg);
}

/**
 * Generator 4 (`coveredStalls`): a covered stall is built from parts (base, counters, posts, canopy) by
 * compile/stalls.ts. False when the feature is not one or the palette lacks the parts (then the table is placed).
 */
function buildCoveredStall(lv: RealizeLevel, f: ResolvedFeature): boolean {
  if (!lv.ctx.profile.coveredStalls || f.type !== "stall" || f.stall === undefined) return false;
  return realizeStall(lv, f);
}

/**
 * A custom feature's asset: a real match only (strict name search), and a plausible size for the thing asked: a wrong
 * object is worse than none ("car" once became a cardboard carton). Footprint area within 9× either way.
 */
function customAsset(lv: RealizeLevel, f: ResolvedFeature): FeatureAsset | null {
  const { L } = lv;
  const { palettes, addDiag } = lv.ctx;
  const want = Math.max(1, f.size[0] * f.size[1]);
  const found = palettes.availability.search(f.hint ?? "", undefined);
  // generator 7 (`hintRanking`): the shared ranking (palette/hintRank.ts), a whole thing of the asked size first; the
  // catalog's kind is the one fact a catalog hit carries beyond its name and size (the search by kind tells it)
  const props = lv.ctx.profile.hintRanking
    ? new Set(palettes.availability.search(f.hint ?? "", "prop").map((h) => h.uuid))
    : new Set<string>();
  const rank = (h: (typeof found)[number]): number =>
    hintRank(
      f.hint ?? "",
      { name: h.name, size: h.geom.size, kind: props.has(h.uuid) ? "prop" : "tile" },
      { size: { x: f.size[0], z: f.size[1] } },
    ) ?? 1e6;
  const hits = lv.ctx.profile.hintRanking
    ? found
        .map((h, i) => ({ h, i, r: rank(h) }))
        .sort((a, b) => a.r - b.r || a.i - b.i)
        .map((e) => e.h)
    : found;
  const hit = hits.find((h) => {
    const [fw, fh] = footprintFromGeom(h.geom);
    const area = Math.max(1, fw * fh);
    return area <= want * 9 && area * 9 >= want;
  });
  if (!hit) {
    // no catalog at all is a setup problem (warning); a catalog with no such thing is information for the model,
    // which should pick another type or hint
    const noCatalog = palettes.availability.search("chest").length === 0;
    addDiag({
      severity: noCatalog ? "warning" : "info",
      code: "custom_unresolved",
      message: `Custom feature "${f.hint ?? ""}" matched no asset${noCatalog ? " (no TaleSpire catalog loaded)" : hits.length > 0 ? ` of a plausible size (nearest name match "${hits[0]?.name ?? ""}" is the wrong size)` : " whose name is that thing"}; nothing was placed. Try another hint or a feature type.`,
      levelId: L.id,
      elementId: f.id,
    });
    const nearest = hits[0]?.name;
    lv.ctx.customPieces.push({
      levelId: L.id,
      elementId: f.id,
      hint: f.hint ?? "",
      ...(nearest !== undefined ? { nearestWrongSize: nearest } : {}),
    });
    return null;
  }
  const g = hit.geom;
  const fpHit = footprintFromGeom(g);
  addDiag({
    severity: "info",
    code: "custom_resolved",
    message: `Custom feature "${f.hint ?? ""}" is "${hit.name}" (${Math.round(g.size.y * 10) / 10} tiles tall, ${fpHit[0]}×${fpHit[1]} cells; feature is ${f.size[0]}×${f.size[1]})`,
    levelId: L.id,
    elementId: f.id,
  });
  const v: ResolvedVariant = {
    uuid: hit.uuid,
    wanted: hit.uuid,
    substituted: false,
    geom: g,
    name: hit.name,
    weight: 1,
    variant: undefined,
    footprint: footprintFromGeom(g),
    rot: 0,
    offset: { x: 0, y: 0, z: 0 },
    unitHeight: g.size.y,
    facing: undefined,
  };
  return { v, rule: "facing", role: featureRole(f.type) };
}

/**
 * A feature's asset from the theme's palette: the role's pool narrowed by the generator's rules, one pick, then the run
 * mix. Null when there is nothing more to place: no asset, a vehicle of the wrong size, or a stall of 1x1 tiles (which
 * this places itself).
 */
function paletteAsset(pass: FeaturePass, f: ResolvedFeature, theme: ThemeId): FeatureAsset | null {
  const { lv } = pass;
  const { L } = lv;
  const { profile, lookup, pick } = lv.ctx;
  const roleName = featureRole(f.type);
  // generator 4: small things on a surface (clutter, goods) are one family table over two roles (gen/surfaces.ts): the
  // first role that has the asked family wins, else the first role there is (the variant note below applies)
  const roles = profile.sharedSmallThings ? featureRoles(f.type) : [roleName];
  const wantFamily = f.variant;
  const res =
    (roles.length > 1 && wantFamily !== undefined
      ? lookup(L.id, theme, [...roles], variantNamed(wantFamily), true)
      : null) ?? lookup(L.id, theme, [...roles]);
  if (!res) return null;
  // (generator 3 turns the band's rocks as the generator set them)
  const rule = profile.restingCliffBand && isBandRock(f.type) ? "inherit" : (res.def.rotation ?? "facing");
  const pool = featurePool(pass, f, theme, res);
  let v = pick(pool, `${L.id}:feature:${f.id}`);
  if (!v) return null;
  // generator 3: a stall made of 1x1 tiles (fruit, vegetables, spices) is one tile in each of its two cells
  if (
    profile.stallsAndLines &&
    f.type === "stall" &&
    v.footprint[0] * v.footprint[1] === 1 &&
    f.size[0] * f.size[1] === 2
  ) {
    placeStallTiles(lv, f, pool, v, res.role);
    return null;
  }
  // upright pieces whose assets are mixed along a run (feature trait `runMix`; see `FeaturePass.runPicks`)
  if (featureInfo(f.type).runMix === true) v = mixAlongRun(pass, f, pool, v, res.role);
  if (f.type === "vehicle" && !vehicleFits(lv, f, v)) return null;
  return { v, rule, role: res.role };
}

/** The variants a feature may take: its role's, narrowed by the cliff tone, natural standing and variant rules. */
function featurePool(
  pass: FeaturePass,
  f: ResolvedFeature,
  theme: ThemeId,
  res: RoleResolution,
): ResolvedVariant[] {
  const { lv, tones } = pass;
  const { L } = lv;
  const { profile, addDiag } = lv.ctx;
  let pool = res.variants;
  // generator 3: the band's rocks turn as the generator set them (the palette's role says "fixed", which left every
  // rock at one turn; see paletteAsset), and a boulder is a tall one (Moss Rock 01 is knee-high and hides no face)
  if (profile.restingCliffBand && isBandRock(f.type)) {
    if (f.type === "cliff_crest") {
      const tallOnes = pool.filter((u) => u.geom.size.y >= 1.2);
      if (tallOnes.length > 0) pool = tallOnes;
    }
    // one rock tone per cliff: the face piece decides; boulders match it (the palette's same-tone boulder role when the
    // boulder role has none), and keep their own tone only when the palette has no piece of that tone
    const tone = tones.kinds(theme).tone;
    if (tone !== undefined) {
      const same = pool.filter((u) => u.weight > 0 && u.tone === tone);
      if (same.length > 0) pool = same;
      else if (f.type === "cliff_crest") {
        const alt = tones.boulders(theme, tone);
        if (alt.length > 0) pool = [...alt];
      }
    }
  }
  // generator 3: the loose rock within 3 cells of a cliff follows the cliff's tone (untagged pieces are unknown: kept)
  if (profile.cliffToneRule && featureInfo(f.type).cliffDressing === true && tones.near(f.at[0], f.at[1])) {
    const tone = tones.kinds(theme).tone;
    const tagged = pool.filter((u) => u.weight > 0 && u.tone !== undefined);
    if (tone !== undefined && tagged.length > 0) {
      if (tagged.some((u) => u.tone === tone))
        pool = pool.filter((u) => u.tone === undefined || u.tone === tone);
      else {
        const alt = tones.boulders(theme, tone);
        if (alt.length > 0) pool = [...pool.filter((u) => u.tone === undefined), ...alt];
      }
    }
  }
  // generator 3: a wall block (a tile, minCorner) is not a natural standing piece: a cave's stone columns are
  // stalagmites, never a row of Cave Wall stubs that read as a brick maze
  if (profile.naturalStanding && featureInfo(f.type).naturalStanding === true) {
    const notTiles = pool.filter((u) => u.geom.originAt !== "minCorner");
    if (notTiles.length > 0) pool = notTiles;
  }
  // generator 3: a stall's kind is the goods it sells; kinds that stand on the bare table share its variant
  const wantVariant =
    profile.stallsAndLines && f.type === "stall" && f.variant !== undefined
      ? stallPieceOf(f.variant)
      : f.variant;
  if (wantVariant !== undefined) {
    const m = res.variants.filter((u) => u.variant === wantVariant);
    if (m.length) pool = m;
    else
      addDiag({
        severity: "info",
        code: "variant_unknown",
        message: `Variant "${f.variant}" not in "${res.role}"; default used`,
        levelId: L.id,
        role: featureRole(f.type),
        elementId: f.id,
      });
  }
  // generator 5 (pieceFacts): a piece that only glows (gen/pieceFacts.ts) reads as a light that lights nothing, so a
  // furnished room's things leave it out unless its kind's row takes glowing things (a laboratory)
  if (profile.pieceFacts && featureInfo(f.type).light !== true && f.area !== undefined) {
    const area = L.areas.find((a) => a.id === f.area);
    const kind = area?.roomKind ?? area?.purpose;
    if (kind !== undefined && !roomTakesGlow(kind)) {
      const plain = pool.filter((u) => !glows(u.name));
      if (plain.length > 0) pool = plain;
    }
  }
  return pool;
}

/** Generator 3: a two-cell stall of 1x1 tiles gets one tile per cell, square to the grid, facing the stall's front. */
function placeStallTiles(
  lv: RealizeLevel,
  f: ResolvedFeature,
  pool: ResolvedVariant[],
  v: ResolvedVariant,
  role: RoleName,
): void {
  const { L, emit } = lv;
  const { frame, pick, facingOf } = lv.ctx;
  const fct = facingOf(v, "feature", role);
  const wantPlan = rotateDir("S", Math.round(f.rot / 90));
  const degRaw = frame.stepsToFace(fct.front ?? "N", frame.worldSide(wantPlan)) * 15 + v.rot;
  const degT = quarterTurn(degRaw);
  for (let yy = f.at[1]; yy < f.at[1] + f.size[1]; yy++)
    for (let xx = f.at[0]; xx < f.at[0] + f.size[0]; xx++) {
      const vt = pick(pool, `${L.id}:feature:${f.id}:${xx}:${yy}`) ?? v;
      const m = frame.rectMin(xx, yy, 1, 1);
      emit(vt, "feature", m.x, f.baseHeight, m.z, degT, { cell: [xx, yy], elementId: f.id });
    }
}

/** The run mix (see `FeaturePass.runPicks`): another asset when a neighbour along the row or column shows this one. */
function mixAlongRun(
  pass: FeaturePass,
  f: ResolvedFeature,
  pool: ResolvedVariant[],
  v: ResolvedVariant,
  role: RoleName,
): ResolvedVariant {
  const { runPicks, lv } = pass;
  const near = (runPicks.get(role) ?? []).filter(
    (q) =>
      (q.y === f.at[1] && Math.abs(q.x - f.at[0]) <= 3) || (q.x === f.at[0] && Math.abs(q.y - f.at[1]) <= 3),
  );
  const same = near.filter((q) => q.uuid === v.uuid).length;
  const others = pool.filter((u) => u.weight > 0 && u.uuid !== v.uuid);
  const mixed =
    same >= 1 && others.length > 0 ? (lv.ctx.pick(others, `${lv.L.id}:feature:${f.id}:mix`) ?? v) : v;
  const l = runPicks.get(role) ?? [];
  l.push({ x: f.at[0], y: f.at[1], uuid: mixed.uuid });
  runPicks.set(role, l);
  return mixed;
}

/**
 * A vehicle is the thing asked for or nothing (owner's model test, 2026-11-20: a 4×2 "Stalled bus" became a taxi).
 * Its length must be close to the feature's long side; a label naming a kind the asset is not (a van that becomes a
 * taxi of the same size) is placed with a note.
 */
function vehicleFits(lv: RealizeLevel, f: ResolvedFeature, v: ResolvedVariant): boolean {
  const { L } = lv;
  const { addDiag } = lv.ctx;
  const featLong = Math.max(f.size[0], f.size[1]);
  const assetLong = Math.max(v.geom.size.x, v.geom.size.z);
  const label = (f.label ?? "").toLowerCase();
  const kind = /\b(bus|coach|van|truck|lorry|tram|cart|wagon|carriage|car|taxi|cab|jeep|pickup)\b/.exec(
    label,
  )?.[1];
  const CARS = new Set(["car", "taxi", "cab"]);
  const nameLc = (v.name ?? "").toLowerCase();
  const sameKind =
    kind === undefined || nameLc.includes(kind) || (CARS.has(kind) && /\b(car|taxi|cab)/.test(nameLc));
  if (Math.abs(featLong - assetLong) > 1.2) {
    addDiag({
      severity: "info",
      code: "custom_unresolved",
      message: `Vehicle "${f.label ?? f.id}" (${f.size[0]}×${f.size[1]}): the theme's vehicles (${v.name ?? v.uuid}, ${assetLong.toFixed(1)} long) are not that size; nothing was placed`,
      levelId: L.id,
      elementId: f.id,
    });
    return false;
  }
  if (!sameKind)
    addDiag({
      severity: "info",
      code: "custom_resolved",
      message: `Vehicle "${f.label ?? f.id}": the theme has no ${kind}; "${v.name ?? v.uuid}" stands in`,
      levelId: L.id,
      elementId: f.id,
    });
  return true;
}

/** The feature's world rotation in degrees, by the role's rotation rule, its wall, and its footprint. */
function featureTurn(pass: FeaturePass, f: ResolvedFeature, asset: FeatureAsset): number {
  const { lv, wallFacing } = pass;
  const { seed, frame, facingOf } = lv.ctx;
  const { v, rule } = asset;
  const fp = f.size;
  const facing = facingOf(v, "feature", asset.role);
  let deg: number;
  if (rule === "inherit" || rule === "random15") {
    const fine = rule === "inherit" ? f.rotFine : (h32Utf16(`${seed}:${f.id}:r15`) % 24) * 15;
    deg = frame.planDegreesToWorld(fine) + v.rot;
  } else if (rule === "random90") {
    deg = frame.stepsForQuarters(h32Utf16(`${seed}:${f.id}:r90`) % 4) * 15 + v.rot;
  } else if (rule === "fixed") {
    deg = v.rot;
  } else if (f.wall) {
    deg = frame.stepsToFace(facing.mountsOn ?? "S", frame.worldSide(f.wall)) * 15 + v.rot;
  } else {
    let wantPlan = rotateDir("S", Math.round(f.rot / 90));
    // "Against the wall" furniture never faces into a wall: turn it to face into the room.
    const walled = (s: Side): boolean => rectSideWalled(lv, f.at[0], f.at[1], f.size[0], f.size[1], s);
    if (wallFacing.has(f.type) && walled(wantPlan)) {
      const square = f.size[0] === f.size[1];
      const alt = [
        OPPOSITE[wantPlan],
        ...(square ? [rotateDir(wantPlan, 1), rotateDir(wantPlan, 3)] : []),
      ].find((s) => !walled(s));
      if (alt) wantPlan = alt;
    }
    // asset front at rot 0 defaults to N (+z), verified on three assets (orientation.json defaultFacing.feature)
    deg = frame.stepsToFace(facing.front ?? "N", frame.worldSide(wantPlan)) * 15 + v.rot;
  }
  deg = ((deg % 360) + 360) % 360;
  // a long asset lies along a long feature (city street, 2026-11-20: a taxi on a 3×2 "parked car" stood across the
  // road): when a quarter turn fits the asset's footprint to the feature's better, take it. Wall pieces keep their
  // mounting side.
  if (!f.wall && fp[0] !== fp[1]) {
    const q = Math.round(deg / 90) % 2 === 1;
    const [aw, ah] = q ? [v.footprint[1], v.footprint[0]] : [v.footprint[0], v.footprint[1]];
    const miss = (cols: number, rows: number): number => Math.abs(cols - fp[0]) + Math.abs(rows - fp[1]);
    if (miss(ah, aw) < miss(aw, ah)) deg = (deg + 90) % 360;
  }
  // tiles (and tile assemblies) stay on quarter turns: a 15° tile would not sit on the grid
  if (v.geom.originAt === "minCorner") deg = (Math.round(deg / 90) % 4) * 90;
  return deg;
}

/** True when any edge along `side` of the plan rect is a wall (or a door) edge. */
function rectSideWalled(
  lv: RealizeLevel,
  x: number,
  y: number,
  cols: number,
  rows: number,
  side: Side,
): boolean {
  const { V } = lv;
  const n = side === "N" || side === "S" ? cols : rows;
  for (let k = 0; k < n; k++) {
    // the k-th cell along that side of the rect, and its edge on the side
    const kind =
      side === "N"
        ? V.edgeKind(x + k, y, "N")
        : side === "S"
          ? V.edgeKind(x + k, y + rows - 1, "S")
          : side === "W"
            ? V.edgeKind(x, y + k, "W")
            : V.edgeKind(x + cols - 1, y + k, "E");
    if (kind === EDGE.WALL || kind === EDGE.OPENING) return true;
  }
  return false;
}

/** An info note when the asset, turned, covers other cells than the feature (it is centred on the feature). */
function noteFootprint(lv: RealizeLevel, f: ResolvedFeature, v: ResolvedVariant, deg: number): void {
  const fp = f.size;
  // quarter turns swap the asset's footprint
  const quarter = Math.round(deg / 90) % 2 === 1;
  const afp = quarter ? [v.footprint[1], v.footprint[0]] : [v.footprint[0], v.footprint[1]];
  if (afp[0] !== fp[0] || afp[1] !== fp[1]) {
    lv.ctx.addDiag({
      severity: "info",
      code: "footprint_mismatch",
      message: `"${v.name ?? v.uuid}" covers ${afp[0]}×${afp[1]} cells, feature is ${fp[0]}×${fp[1]}; centred on the feature`,
      levelId: lv.L.id,
      role: featureRole(f.type),
    });
  }
}

/**
 * What a custom feature became, as placed (RealizeCtx.customPieces, which compile_preview tells the model): the asset's
 * name, its size and cells after the turn, the plan side its front faces (measured on the piece, gen/pieceFacts.ts, else
 * the calibration's default front, its +z side). Whether the piece is one part of a multi-part thing (a boat's stern) is
 * not said: no data tells a role's parts from its alternatives (a variant tag is free text, "stern" and "crate" alike).
 */
function reportCustomPiece(lv: RealizeLevel, f: ResolvedFeature, asset: FeatureAsset, deg: number): void {
  const { frame, facingOf } = lv.ctx;
  const { v } = asset;
  const quarter = Math.round(deg / 90) % 2 === 1;
  const s = v.geom.size;
  const [we, ns] = quarter ? [s.z, s.x] : [s.x, s.z];
  const covers: [number, number] = quarter
    ? [v.footprint[1], v.footprint[0]]
    : [v.footprint[0], v.footprint[1]];
  const front = facingOf(v, "feature", asset.role).front ?? "N";
  const tenth = (n: number): number => Math.round(n * 10) / 10;
  lv.ctx.customPieces.push({
    levelId: lv.L.id,
    elementId: f.id,
    hint: f.hint ?? "",
    asset: {
      name: v.name ?? v.uuid,
      size: { we: tenth(we), ns: tenth(ns), tall: tenth(s.y) },
      covers,
      faces: frame.worldSide(frame.dirAfter(front, Math.round(deg / 15))),
      frontMeasured: frontSide(v.name) !== undefined,
    },
  });
}

/** A wall-mounted piece: the back of the asset on the mounting plane (the edge line, or the face of a strip hosted in this cell). */
function mountOnWall(lv: RealizeLevel, f: ResolvedFeature, asset: FeatureAsset, deg: number): void {
  const { V, emit } = lv;
  const { frame, facingOf } = lv.ctx;
  const { v } = asset;
  const s = f.wall;
  if (!s) return;
  const facing = facingOf(v, "feature", asset.role);
  const px = s === "W" ? f.at[0] : s === "E" ? f.at[0] + 1 : f.at[0] + 0.5;
  const py = s === "N" ? f.at[1] : s === "S" ? f.at[1] + 1 : f.at[1] + 0.5;
  const hostedHere = V.hostedOn(f.at[0], f.at[1], s);
  // centred props (banners, paintings) are pushed off the wall by half their depth so the back touches it; "other"-
  // origin props (wall torch, wall lever) are authored with the origin on their back face.
  const mountAxisDepth = facing.mountsOn === "E" || facing.mountsOn === "W" ? v.geom.size.x : v.geom.size.z;
  const inward = (hostedHere ? 0.5 : 0) + (v.geom.originAt === "center" ? mountAxisDepth / 2 : 0);
  const ix = s === "W" ? inward : s === "E" ? -inward : 0;
  const iy = s === "N" ? inward : s === "S" ? -inward : 0;
  // generator 5 (shelvesWithinWalls): a sub-cell offset along the wall moves the piece along it (a plank stands
  // inward where its wall ends); across the wall the piece stays on its mounting plane
  const along = lv.ctx.profile.shelvesWithinWalls ? (f.offset ?? [0, 0]) : [0, 0];
  const ax = s === "N" || s === "S" ? (along[0] ?? 0) : 0;
  const ay = s === "W" || s === "E" ? (along[1] ?? 0) : 0;
  const p = frame.point(px + ix + ax, py + iy + ay);
  // ResolvedFeature.baseHeight is ABSOLUTE: elevation + floor thickness + cell height + lift (resolver featureBase)
  emit(v, "feature", p.x, f.baseHeight, p.z, deg, { cell: [f.at[0], f.at[1]], elementId: f.id });
}

/** Landmarks must give the map a skyline: an info note when the asset (with its parts) stands under 3 tiles. */
function noteShortLandmark(lv: RealizeLevel, f: ResolvedFeature, v: ResolvedVariant): void {
  if (!isLandmark(f.type)) return;
  const top = Math.max(v.geom.size.y, maxOf((v.parts ?? []).map((q) => (q.offset?.y ?? 0) + q.geom.size.y)));
  if (top < 3 - EPS)
    lv.ctx.addDiag({
      severity: "info",
      code: "landmark_short",
      message: `"${v.name ?? v.uuid}" for ${f.type} ${f.id} is only ${Math.round(top * 10) / 10} tiles tall; a landmark should stand 3 or more (use an assembly or a taller asset)`,
      levelId: lv.L.id,
      role: featureRole(f.type),
      elementId: f.id,
    });
}

/** A standing piece on the feature's cells, then its assembly parts (palette `parts`) round the same anchor. */
function placeStanding(lv: RealizeLevel, f: ResolvedFeature, v: ResolvedVariant, deg: number): void {
  const { emit } = lv;
  const { frame } = lv.ctx;
  const fp = f.size;
  // ResolvedFeature.baseHeight is ABSOLUTE: elevation + floor thickness + cell height + lift (resolver featureBase)
  const y = f.baseHeight;
  const src: Placement["source"] = { cell: [f.at[0], f.at[1]], elementId: f.id };
  if (v.geom.originAt === "minCorner") {
    const m = frame.rectMin(f.at[0], f.at[1], fp[0], fp[1]);
    emit(v, "feature", m.x, y, m.z, deg, src);
  } else {
    // generator 3: a sub-cell shift (ResolvedFeature.offset; centred pieces only, tiles stay on the grid)
    const c = frame.point(
      f.at[0] + fp[0] / 2 + (f.offset?.[0] ?? 0),
      f.at[1] + fp[1] / 2 + (f.offset?.[1] ?? 0),
    );
    const off = rotateXZ(v.geom.boundsCenter.x, v.geom.boundsCenter.z, deg * frame.o.rotSense);
    emit(v, "feature", c.x - off.x, y, c.z - off.z, deg, src);
  }
  // assembly pieces: same anchor and rotation, each moved by its own offset (palette `parts`)
  const centre = frame.point(
    f.at[0] + fp[0] / 2 + (v.geom.originAt === "minCorner" ? 0 : (f.offset?.[0] ?? 0)),
    f.at[1] + fp[1] / 2 + (v.geom.originAt === "minCorner" ? 0 : (f.offset?.[1] ?? 0)),
  );
  for (const part of v.parts ?? []) {
    const pv: ResolvedVariant = {
      ...v,
      uuid: part.asset,
      wanted: part.asset,
      geom: part.geom,
      name: part.name ?? v.name,
      offset: { x: 0, y: 0, z: 0 },
      rot: v.rot,
    };
    delete pv.parts;
    const o = rotateXZ(part.offset?.x ?? 0, part.offset?.z ?? 0, deg * frame.o.rotSense);
    const py = y + v.offset.y + (part.offset?.y ?? 0);
    if (part.geom.originAt === "minCorner") {
      const swap = Math.round(deg / 90) % 2 === 1;
      const hx = (swap ? part.geom.size.z : part.geom.size.x) / 2;
      const hz = (swap ? part.geom.size.x : part.geom.size.z) / 2;
      emit(pv, "feature", centre.x + o.x - hx, py, centre.z + o.z - hz, deg, src);
    } else {
      const off = rotateXZ(part.geom.boundsCenter.x, part.geom.boundsCenter.z, deg * frame.o.rotSense);
      emit(pv, "feature", centre.x + o.x - off.x, py, centre.z + o.z - off.z, deg, src);
    }
  }
}

// outcrops are built up with the theme's rock formations: one on the crown, and formations and edge dressing
// piled round the foot, so a crag reads as a rock mass rather than a stack of blocks
export function dressOutcrops(lv: RealizeLevel): void {
  const { L, V, topOf, emit } = lv;
  const { seed, frame, lookup, pick } = lv.ctx;
  for (const oc of L.outcrops ?? []) {
    const inOc = new Set(oc.cells.map(([x, y]) => `${x},${y}`));
    const placeDressing = (role: string, x: number, y: number, key: string): void => {
      const c = V.cell(x, y);
      const res = lookup(L.id, c.theme, [role], undefined, true);
      const v = res ? pick(res.variants, `${L.id}:outcrop:${oc.id}:${key}`) : undefined;
      if (!v) return;
      const src: Placement["source"] = { cell: [x, y], elementId: `outcrop:${oc.id}` };
      const turn = h32Utf16(`${seed}:${oc.id}:${key}:rot`);
      if (v.geom.originAt === "minCorner") {
        const m = frame.rectMin(x, y, v.footprint[0], v.footprint[1]);
        emit(v, "feature", m.x, topOf(c), m.z, (turn % 4) * 90 + v.rot, src);
        return;
      }
      const deg = (turn % 24) * 15 + v.rot;
      const ctr = frame.point(x + 0.5, y + 0.5);
      const off = rotateXZ(v.geom.boundsCenter.x, v.geom.boundsCenter.z, deg * frame.o.rotSense);
      emit(v, "feature", ctr.x - off.x, topOf(c), ctr.z - off.z, deg, src);
    };
    const crown = [...oc.cells].sort(
      (a, b) => V.cell(b[0], b[1]).height - V.cell(a[0], a[1]).height || a[1] - b[1] || a[0] - b[0],
    )[0];
    if (crown) placeDressing(featureRole("formation"), crown[0], crown[1], "crown");
    const foot = new Map<string, [number, number]>();
    for (const [x, y] of oc.cells)
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (!inOc.has(`${nx},${ny}`) && V.cell(nx, ny).floor) foot.set(`${nx},${ny}`, [nx, ny]);
      }
    [...foot.values()]
      .sort((a, b) => a[1] - b[1] || a[0] - b[0])
      .forEach(([x, y], i) => {
        const r = h32Utf16(`${seed}:${oc.id}:${x}:${y}:foot`) % 3;
        if (r === 0)
          placeDressing(featureRole(i % 2 === 0 ? "formation" : "edge_dressing"), x, y, `${x}:${y}`);
      });
  }
}
