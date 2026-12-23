/**
 * What the checks found, said to the GM: a sentence for every code of the plan check (PlanIssueCode) and of the build
 * check (CompileDiagnosticCode), with the thing's and the room's own names. Core's messages are written for the model,
 * which goes on getting them word for word (Issues.tsx `askToFix`); only what is shown is worded here. A code without
 * a sentence shows core's message without its "code:" prefix.
 *
 * One code can stand for several findings: a sentence is true for all of them, or picks by core's message (`says`).
 * A name may be plural ("the rocks", "the stairs"), so the word after it is one that fits both: can't, didn't, would.
 */
import type {
  CompileDiagnosticCode,
  FeatureType,
  Level,
  LinkKind,
  MapPlan,
  OpeningKind,
  PlanIssueCode,
  Shape,
  TerrainOp,
} from "@slabyrinth/core";
import { featureInfo, maskGet, rasterizeShape } from "@slabyrinth/core/gen";
import { indexElements, shapeCellBox } from "@slabyrinth/core/plan";
import { cellName } from "../../lib/format";
import { OPENING_WORD } from "../../map/exits";

/** What a finding tells of itself (a plan issue or a build diagnostic). */
export interface Finding {
  code?: string;
  message: string;
  severity?: "error" | "warning" | "info";
  levelId?: string;
  elementId?: string;
  cell?: readonly [number, number];
}

interface About {
  /** The thing with its article ("the rocks", "Cistern"); the sentence's own words when the plan has none by its id. */
  it: (otherwise?: string) => string;
  /** " in Cistern", or nothing. */
  room: string;
  /** One piece and where it is ("the rocks in Cistern"): of a room or a building only "something in Cistern" is known. */
  piece: (otherwise?: string) => string;
  info: boolean;
  error: boolean;
  /** Core's message reads like this. */
  says: (pattern: RegExp) => boolean;
  /** Core's own sentence, with names for its ids and the map's squares ("P11") for its cells. */
  asCoreSaysIt: () => string;
  /** The first group of `pattern` in core's message. */
  quoted: (pattern: RegExp) => string | undefined;
}
type Sentence = (a: About) => string;

const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const asCoreSaysIt: Sentence = (a) => a.asCoreSaysIt();
const miswritten: Sentence = (a) =>
  `${upper(a.it("part of the plan"))} can't be read as the plan describes it.`;

const PLAN_WORDS: Record<PlanIssueCode, Sentence> = {
  schema: miswritten,
  id_format: miswritten,
  id_duplicate: () =>
    "Two things in the plan go by the same name inside the app, so they can't be told apart.",
  ref_unknown: (a) =>
    `${upper(a.it("something in the plan"))} can't be built: a part it needs isn't in the plan.`,
  bounds_exceeded: (a) =>
    `${upper(a.it("something"))} can't fit: it lies outside the level, or is too large.`,
  limit_exceeded: () => "The plan holds more than one map can take.",
  height_step: (a) =>
    `${upper(a.it("something"))} can't stand at that height: TaleSpire builds in quarter tiles.`,
  level_order: () => "Two levels lie at the same height.",
  shape_invalid: (a) =>
    a.says(/no clear floor/)
      ? `${upper(a.it("a corridor"))} is too narrow at one spot: its walls leave no clear floor there.`
      : `${upper(a.it("something"))} can't be drawn in the shape it was given.`,
  opening_no_boundary: (a) => `There is no wall where ${a.it("a door or window")} should be.`,
  opening_overlap: (a) => `Another door or window is in the same place as ${a.it("this one")}.`,
  link_mismatch: (a) => `${upper(a.it("the way up"))} can't join its two levels as drawn.`,
  link_blocked: (a) => `There isn't enough clear floor for ${a.it("the way up")}.`,
  feature_blocked: (a) => `There is no free floor for ${a.piece()}.`,
  feature_overlap: (a) => `Something else stands in the same place as ${a.piece("this")}.`,
  area_empty: (a) => `${upper(a.it("a room"))} has no floor of its own on the map.`,
  area_disconnected: (a) => `${upper(a.it("a room"))} is split into parts that don't touch.`,
  unreachable: (a) => {
    if (a.info)
      return `${upper(a.it("part of the map"))} is water or lava, so nobody is expected to walk there.`;
    if (a.says(/come aboard/)) return `Nobody can get aboard ${a.it("it")}.`;
    if (a.says(/gangway/)) return `Some decks or rooms of ${a.it("it")} can't be reached from the gangway.`;
    if (a.says(/^The ground at/))
      return "Part of the ground can't be reached on foot from where people come onto the map.";
    return a.asCoreSaysIt();
  },
  theme_unknown: () => "The map asks for a style Slabyrinth doesn't have.",
  custom_unresolved: (a) => `No matching TaleSpire piece was found for ${a.piece()}, so nothing was placed.`,
  key_duplicate: () => "Two rooms have the same number.",
  stamp_unsupported: (a) =>
    `This version of Slabyrinth can't place ${a.it("something in the plan")} that way yet.`,
  opening_blocked: asCoreSaysIt,
  opening_dead_end: (a) => {
    const into = a.quoted(/ opens ((?:into|off) .+?)\.?$/);
    return into === undefined
      ? `There is no floor on either side of ${a.it("a door")}.`
      : `${upper(a.it("a door"))} opens ${into}.`;
  },
  reachable_secret_only: asCoreSaysIt,
  link_approach_blocked: asCoreSaysIt,
  link_run_blocked: (a) => `${upper(a.it("the stairs"))} would run through a wall or a doorway.`,
  passage_blocked: (a) => `Something blocks the way through ${a.it("a corridor")}, so nobody can get past.`,
  feature_not_at_wall: asCoreSaysIt,
  seat_detached: (a) => `${upper(a.piece("a seat"))} is near a table but not next to it.`,
  area_sealed: asCoreSaysIt,
  route_dead_end: (a) => `${upper(a.it("a corridor"))} ends before it reaches the room it should lead to.`,
  no_effect: (a) =>
    a.says(/placed (no|nothing)\b/)
      ? `${upper(a.piece())} didn't fit, so nothing was placed.`
      : a.says(/(changed|removed|cut) nothing/)
        ? `${upper(a.it("something in the plan"))}${a.room} didn't change anything on the map.`
        : `Part of what was asked for ${a.it("the map")}${a.room} has no effect.`,
  bridge_unanchored: (a) =>
    a.says(/one end only/)
      ? `${upper(a.it("a bridge"))} only reaches the floor at one end.`
      : `Nobody can get onto ${a.it("a bridge")}: it doesn't reach the floor at either end.`,
  stairs_invalid: (a) => `${upper(a.it("the stairs"))}${a.room} can't be climbed as drawn.`,
  water_level: (a) =>
    a.says(/would flood/)
      ? "Some dry floor lies lower than the water on this level, so TaleSpire's water would cover it."
      : a.says(/stay dry/)
        ? "Some of the water lies too high for TaleSpire's one water level, and would look dry."
        : a.says(/is cut 1 tile deep/)
          ? "A water channel was made a little deeper than planned (1 tile), so that TaleSpire's water stays in it."
          : a.asCoreSaysIt(),
  structure_invalid: (a) =>
    a.error
      ? `${upper(a.it("a building"))} can't be built as drawn.`
      : `Part of ${a.it("a building")} can't be built exactly as drawn.`,
  line_unanchored: (a) => `${upper(a.it("an overhead line"))} couldn't be hung there, so it was left out.`,
  opening_no_floor_below: (a) =>
    `There is little or no floor to see below ${a.it("a hole in the floor")}${a.room}.`,
  feature_moved: (a) => {
    if (!a.says(/is not laid as drawn/))
      return `${upper(a.piece())} had to be moved a little, to where it belongs.`;
    const cells = a.quoted(/up to (\d+) cells away/);
    return cells === undefined
      ? "The river runs on to the edge of the map, past where it was planned to end."
      : `The river runs up to ${cells} tiles from where it was planned, because it winds and keeps off the edges of the map.`;
  },
  object_invalid: (a) => `${upper(a.it("an object"))} can't be built as described.`,
  object_part_unbuilt: (a) =>
    a.says(/built from nothing/)
      ? `Part of ${a.it("an object")} couldn't be built, so it is missing.`
      : `Part of ${a.it("an object")} isn't built quite as asked.`,
  object_overlaps_structure: (a) =>
    `${upper(a.it("an object"))} would go through a floor that isn't part of it, above or below.`,
  object_part_made: (a) => `Slabyrinth chose how to build one part of ${a.it("an object")}.`,
  assembly_invalid: (a) => `${upper(a.it("an object"))} can't be built as designed.`,
  assembly_unplaced: (a) => `${upper(a.it("an object"))} didn't get a place on the map.`,
  assembly_overlaps: (a) => `Something else is in the same place as ${a.it("an object")}.`,
  assembly_mount_invalid: (a) => `There is no roof or wall there to hold ${a.it("an object")}.`,
  assembly_piece_missing: (a) =>
    `Your TaleSpire doesn't have one of the pieces of ${a.it("an object")}, so it was left out.`,
};

const BUILD_WORDS: Record<Exclude<CompileDiagnosticCode, PlanIssueCode>, Sentence> = {
  // (a plan issue on its way through the build: its own code stands before its message, and is looked up first)
  plan_invalid: asCoreSaysIt,
  role_missing: (a) =>
    `There is no matching piece for ${a.it("part of the map")}, so it was left out or built more simply.`,
  structure_style_fallback: (a) =>
    `This style has no piece of its own for part of ${a.it("a building")}, so a similar one stands in.`,
  asset_unknown: () => "Your TaleSpire doesn't have one of the pieces.",
  asset_substituted: () =>
    "This style has no piece of its own for part of the map, so a similar one stands in.",
  asset_deprecated: () => "TaleSpire marks one of the pieces used here as outdated.",
  variant_unknown: (a) => `The version asked for ${a.piece()} doesn't exist, so the usual one stands there.`,
  custom_resolved: (a) =>
    `Slabyrinth picked the closest TaleSpire piece for ${a.it("something in the plan")}.`,
  landmark_short: (a) => `There was no tall piece for ${a.piece("a landmark")}, so a low one stands there.`,
  thick_wall_conflict: () => "A thick wall would have filled open floor, so it was left out.",
  footprint_mismatch: (a) =>
    a.says(/nothing was placed/)
      ? `There is no piece in the right size for ${a.piece()}, so nothing was placed.`
      : `The piece used for ${a.piece()} isn't exactly the size the plan shows.`,
  secret_door_plug: (a) =>
    `To open ${a.it("the secret door")} in TaleSpire, delete the ${a.quoted(/delete the (.+) standing in/) ?? "piece"} standing in that wall.`,
  coord_overflow: (a) =>
    a.says(/pillars/)
      ? "This map is too wide to paste from beside it. Line the slabs up by the pillars at its corners instead."
      : "The map is too wide for TaleSpire. Its levels need to be smaller or closer together.",
  chunk_oversize: () => "One square of the map holds more pieces than TaleSpire can take in a slab.",
  chunk_split: () => "The map is split into several slabs, because TaleSpire limits the size of each.",
  theme_fallback: () => "The style asked for isn't available, so the standard one was used.",
  verify_cell_obstructed: (a) => `${upper(a.it("a piece"))} would stand on floor that the map shows as free.`,
  verify_door_blocked: (a) => `Nobody can use ${a.it("a door")}: something fills the space in front of it.`,
  verify_door_no_floor: (a) => `There is no floor on one side of ${a.it("a door")}.`,
  verify_door_missing: (a) => `The build has no piece for ${a.it("a door")}.`,
  verify_door_misplaced: (a) => `${upper(a.it("a door"))} didn't end up in its wall.`,
  verify_door_buried: (a) => `A wall covers ${a.it("a door")}, so nobody can get through.`,
  verify_door_leads_nowhere: (a) =>
    `Nobody can come through ${a.it("a door")}: there is only rock or empty space on one side.`,
  verify_area_unreachable: (a) => `${upper(a.it("a room"))} can't be reached once everything is built.`,
  verify_stairs_no_arrival: (a) => `The top of ${a.it("the stairs")} doesn't meet the floor above.`,
  verify_stairs_approach_blocked: (a) => `Nobody can step onto ${a.it("the stairs")} at the bottom.`,
  verify_stairs_arrival_blocked: (a) => `Nobody can step off ${a.it("the stairs")} at the top.`,
  verify_stairwell_closed: (a) =>
    `The floor above ${a.it("the stairs")} is closed, so there is no way through.`,
  verify_link_short: (a) => `${upper(a.it("the way up"))} can't be used to reach the level above.`,
  verify_props_overlap: (a) =>
    a.info
      ? "Some objects touch or overlap a little. That usually looks fine."
      : "Some objects stand in the same place. TaleSpire may leave one of them out when you paste.",
  verify_prop_in_wall: (a) => `Part of ${a.piece()} is inside a wall.`,
  verify_prop_nudged: (a) => `${upper(a.piece())} had to be moved a little, out of a wall.`,
  verify_prop_floating: (a) => `${upper(a.piece())} would hang in the air.`,
  verify_prop_sunk: (a) => `Part of ${a.piece()} is below the floor.`,
  verify_prop_no_floor: (a) => `There is no floor under ${a.piece()}.`,
  verify_mount_no_wall: (a) => `There is no wall for ${a.piece()} to hang on.`,
  verify_prop_outside: (a) => `${upper(a.piece())} ended up outside the level.`,
  verify_floor_missing: () => "Some of the floor has no tiles, so there would be holes.",
  verify_wall_gap: () => "Some of the walls have gaps.",
  verify_duplicate_removed: () =>
    "Some pieces stood twice in exactly the same place. The extra ones were removed.",
  verify_bad_coordinate: () => "One piece had no valid place, so it was left out.",
  verify_pokes_into_level_above: () =>
    "Something on this level reaches through the floor of the level above.",
  verify_material_substituted: () =>
    "This style has no piece of its own for a floor or wall on the map, so a similar one stands in.",
  verify_water_level: (a) => {
    const tiles = a.quoted(/set the water level to about (-?[\d.]+) tiles/);
    return tiles === undefined
      ? "This level has water. A slab can't carry it, so raise TaleSpire's water after you paste."
      : `This level has water. A slab can't carry it: after you paste, set TaleSpire's water about ${tiles} tiles above the bottom of the slab.`;
  },
  verify_line_unanchored: (a) => `${upper(a.it("an overhead line"))} would hang from nothing at one end.`,
  verify_cliff_gap: () => "Some cliffs have a gap in the rock, so you could see under the ground there.",
  verify_stall_uncovered: () =>
    "This style has no roof piece for a market stall, so only its table and goods stand there.",
  verify_arrangement_cap: () => "This level holds more small pieces than one level should.",
  verify_assembly_floating: (a) => `Part of ${a.it("an object")} would hang in the air.`,
  verify_assembly_walk: (a) => `People can't get everywhere they should on ${a.it("an object")}.`,
  verify_assembly_piece_missing: (a) =>
    `Your TaleSpire doesn't have one of the pieces of ${a.it("an object")}, so it was left out.`,
  verify_assembly_cap: () =>
    "The things made from single pieces need more pieces than a map may hold, so the finest detail was left out.",
  verify_surface_open: (a) => `There is a gap in a surface of ${a.it("an object")}.`,
  verify_assembly_flicker: (a) =>
    `Two flat faces of ${a.it("an object")} lie so close that they may flicker.`,
  verify_part_detached: (a) => `Part of ${a.it("an object")} doesn't touch the rest of it.`,
  verify_member_broken: (a) => `Some pieces of ${a.it("an object")} should meet end to end, but don't.`,
  verify_assembly_ground: (a) => `${upper(a.it("an object"))} doesn't stand level on the floor.`,
};

/** Every code with a sentence (issueWords.test.ts holds it against the contracts' own lists). */
export const ISSUE_WORDS: Readonly<Record<string, Sentence>> = { ...BUILD_WORDS, ...PLAN_WORDS };

// ───────────── the names in the sentences ─────────────

/** Kinds of thing there is no "a" of: a scatter of them is not "the rubbles". */
const UNCOUNTED: ReadonlySet<FeatureType> = new Set<FeatureType>([
  "rubble",
  "debris",
  "tall_grass",
  "undergrowth",
  "ground_cover",
  "seating",
  "signage",
  "clutter",
  "goods",
]);

function many(type: FeatureType): string {
  const one = featureInfo(type).label.toLowerCase();
  if (UNCOUNTED.has(type) || one.endsWith("s")) return one;
  if (one.endsWith("shelf")) return `${one.slice(0, -1)}ves`;
  return /(ch|sh|x)$/.test(one) ? `${one}es` : one.endsWith("y") ? `${one.slice(0, -1)}ies` : `${one}s`;
}

const LINK_WORD: Readonly<Record<LinkKind, string>> = {
  stairs: "stairs",
  spiral_stairs: "spiral stairs",
  ladder: "ladder",
  ramp: "ramp",
  trapdoor: "trapdoor",
  pit_drop: "pit",
};

const TERRAIN_WORD: Readonly<Record<Exclude<TerrainOp["op"], "scatter">, string>> = {
  paint: "painted ground",
  height: "raised or sunken ground",
  noise: "patches on the ground",
  path: "path",
  dress: "decoration",
  chasm: "chasm",
  platform: "platform",
  stairs: "steps",
  uneven: "uneven ground",
  outcrop: "rock outcrop",
  floor_opening: "hole in the floor",
};

interface Named {
  /** Undefined: the plan does not name it, only the room or building that made it. */
  name?: string;
  /** Where it is, when its name does not say. */
  room?: string;
  /** It is a room or a building itself. */
  place?: true;
  /** A place with neither name nor number in the plan: core's messages say its id. */
  unnamed?: boolean;
}

/** The room (or yard, cave, corridor) of a square: a later one lies over an earlier one, as on the map. */
function roomAt(
  plan: MapPlan,
  level: Level | undefined,
  cell: readonly [number, number] | undefined,
): string | undefined {
  if (!level || !cell) return undefined;
  const [x, y] = cell;
  const covers = (shape: Shape): boolean =>
    maskGet(rasterizeShape(shape, { planSeed: plan.seed, clip: { x0: x, y0: y, x1: x, y1: y } }), x, y);
  const a = level.areas.findLast(
    (r) => (r.name ?? r.key) !== undefined && r.kind !== "zone" && covers(r.shape),
  );
  return a && areaName(a);
}

const areaName = (a: Level["areas"][number]): string =>
  a.name ?? (a.key !== undefined ? `room ${a.key}` : `the ${a.kind}`);

function middle(shape: Shape | undefined): [number, number] | undefined {
  const box = shape && shapeCellBox(shape);
  return box ? [Math.floor((box.x0 + box.x1) / 2), Math.floor((box.y0 + box.y1) / 2)] : undefined;
}

/** A design's name in a sentence: "the Abandoned ferris wheel", but "The Old Mill" and "Maud's cart" as they are. */
export const withThe = (name: string): string =>
  /^(the|an?)\s|^\S+['’]s?\s/i.test(name) ? name : `the ${name}`;

/** What the plan calls the thing `id`, with its article, or undefined when it has none by that id. */
export function namer(plan: MapPlan): (id: string) => Named | undefined {
  const index = indexElements(plan);
  const areaOf = (id: string): Level["areas"][number] | undefined => {
    const at = index.get(id);
    return at?.kind === "area" ? plan.levels[at.levelIndex]?.areas[at.index] : undefined;
  };
  const side = (id: string): string | undefined => {
    if (id === "@outside") return "the outside";
    const a = areaOf(id);
    return a && areaName(a);
  };
  const nameOf = (asked: string): Named | undefined => {
    const at = index.get(asked);
    if (!at) {
      for (const l of plan.levels) {
        const line = l.lines?.find((x) => x.id === asked);
        if (line) return { name: `the string of ${line.kind ?? "lanterns"}` };
        const row = l.stalls?.find((x) => x.id === asked.split("#")[0]);
        if (row) {
          const room = roomAt(plan, l, [row.area.x, row.area.y]);
          return { name: "the market stalls", ...(room !== undefined ? { room } : {}) };
        }
      }
      // what a room, a building or a terrain op made has its maker's id before the mark ("cellar~room#21"): one of a
      // scatter's rocks is "the rocks", anything else has no name of its own, only the place it is in
      const maker = asked.split(/[#~]/)[0] ?? asked;
      const by = maker === asked ? undefined : index.get(maker);
      if (!by) return undefined;
      const made = nameOf(maker);
      if (made?.place && made.name !== undefined) return { room: made.name };
      const op = by.kind === "terrain" ? plan.levels[by.levelIndex]?.terrain[by.index]?.op : undefined;
      if (op === "scatter") return made;
      return made?.room === undefined ? undefined : { room: made.room };
    }
    const level = plan.levels[at.levelIndex];
    const inRoom = (name: string, cell: readonly [number, number] | undefined): Named => {
      const room = roomAt(plan, level, cell);
      return room === undefined ? { name } : { name, room };
    };
    switch (at.kind) {
      case "level":
        return level && { name: level.name };
      case "area": {
        const a = level?.areas[at.index];
        return a && { name: areaName(a), place: true, unnamed: (a.name ?? a.key) === undefined };
      }
      case "feature": {
        const f = level?.features[at.index];
        const word = f && (f.label ?? (f.type === "custom" ? f.hint : undefined));
        return f && inRoom(`the ${word ?? featureInfo(f.type).label.toLowerCase()}`, f.at);
      }
      case "opening": {
        const o = level?.openings[at.index];
        if (!o) return undefined;
        const [a, b] = (o.between ?? []).map(side);
        const where = a !== undefined && b !== undefined ? ` between ${a} and ${b}` : "";
        return { name: `the ${OPENING_WORD[o.kind]}${where}` };
      }
      case "link": {
        const k = plan.links[at.index];
        return k && { name: `the ${LINK_WORD[k.kind]}` };
      }
      case "terrain": {
        const op = level?.terrain[at.index];
        if (!op) return undefined;
        if (op.op === "scatter") return inRoom(`the ${many(op.feature)}`, middle(op.shape));
        if (op.op === "dress") {
          const a = op.area === undefined ? undefined : areaOf(op.area);
          return { name: "the decoration", ...(a ? { room: areaName(a) } : {}) };
        }
        const floor = op.op === "chasm" ? op.floor : op.op === "path" ? op.material : undefined;
        return { name: floor?.startsWith("water_") === true ? "the water" : `the ${TERRAIN_WORD[op.op]}` };
      }
      case "structure": {
        const s = level?.structures?.[at.index];
        return (
          s && {
            name: s.name ?? (s.kind === "enclosure" ? "the yard" : "the building"),
            place: true,
            unnamed: (s.name ?? s.key) === undefined,
          }
        );
      }
      case "stamp": {
        const s = level?.stamps?.[at.index];
        const made = plan.assemblies?.find((x) => x.id === s?.assembly);
        return made && { name: withThe(made.name) };
      }
      case "wall_run":
        return { name: "the wall" };
      case "object":
      case "label":
        return undefined;
    }
  };
  return nameOf;
}

/** Core calls an opening by its kind as the plan writes it (`The open "d1"`): the app's own word stands there instead. */
const openingWord = (noun: string): string | undefined => {
  const kind = (Object.keys(OPENING_WORD) as OpeningKind[]).find(
    (k) => noun === `the ${k.replace("_", " ")}`,
  );
  return kind && OPENING_WORD[kind];
};

/**
 * Core writes `the bookshelf "shelf_0"`, `15,10`, and an area's bare id where it has neither name nor number: the id
 * goes, or gives way to its name; the cell gets the map's own.
 */
function named(message: string, nameOf: (id: string) => Named | undefined, level: Level | undefined): string {
  return message
    .replace(
      /(\b[Tt]he (?:(?!of\b)[\w-]+ ){1,4})?"([^"\s]+)"/g,
      (whole, the: string | undefined, id: string) => {
        const n = nameOf(id);
        const own = /[~#]/.test(id); // (no element of the plan: a room, a building or a corridor made it)
        if (n === undefined && !own) return whole;
        if (the === undefined)
          return n?.name ?? (n?.room === undefined ? "something" : `something in ${n.room}`);
        const opening = openingWord(the.trimEnd().toLowerCase());
        const noun = opening === undefined ? the.trimEnd() : `${the.slice(0, 3)} ${opening}`;
        return own && n?.name === undefined && n?.room !== undefined
          ? `${noun} ${opening === undefined ? "in" : "of"} ${n.room}`
          : noun;
      },
    )
    .replace(
      /(^|\b(?:from|into|to|of|between|and) )([A-Za-z][a-z0-9_]*)(?![\w~'])/g,
      (whole, before: string, word: string) => {
        const n = nameOf(before === "" ? word.charAt(0).toLowerCase() + word.slice(1) : word);
        return n?.unnamed === true && n.name !== undefined ? `${before}${n.name}` : whole;
      },
    )
    .replace(/(?<![\w.])(-?\d+),(-?\d+)(?![\w])/g, (whole, x: string, y: string) => {
      const b = level?.bounds;
      const [lx, ly] = [Number(x) - (b?.x ?? 0), Number(y) - (b?.y ?? 0)];
      return b && lx >= 0 && ly >= 0 && lx < b.w && ly < b.h ? cellName(lx, ly) : whole;
    });
}

/** The words for what was found in `plan`. */
export function issueWords(plan: MapPlan): (i: Finding) => string {
  let names: ReturnType<typeof namer> | undefined; // (made when the first finding names something)
  const nameOf = (id: string): Named | undefined => (names ??= namer(plan))(id);
  return (i) => {
    // a plan issue reported by the build has its own code before the message
    const [, own, rest] = /^([a-z][a-z_]+): (.+)$/s.exec(i.message) ?? [];
    const message = rest ?? i.message;
    const sentence = ISSUE_WORDS[own ?? ""] ?? ISSUE_WORDS[i.code ?? ""];
    if (!sentence) return upper(message);
    const level = plan.levels.find((l) => l.id === i.levelId);
    const thing = i.elementId === undefined ? undefined : nameOf(i.elementId);
    const it = (otherwise = "something"): string => thing?.name ?? otherwise;
    const room = thing?.room === undefined ? "" : ` in ${thing.room}`;
    return sentence({
      it,
      room,
      piece: (otherwise = "something") =>
        thing?.place ? `${otherwise} in ${it()}` : `${it(otherwise)}${room}`,
      info: i.severity === "info",
      error: i.severity === "error",
      says: (pattern) => pattern.test(message),
      asCoreSaysIt: () => upper(named(message, nameOf, level)),
      quoted: (pattern) => pattern.exec(message)?.[1],
    });
  };
}
