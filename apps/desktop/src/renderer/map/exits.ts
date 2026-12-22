/** Exits of a room, generated from resolved geometry (UX §6.8: "W door → ②, E door → ⑤"). Pure. */
import type { OpeningKind, ResolvedLevel, ResolvedLink, ResolvedOpening } from "@slabyrinth/core";

export interface Exit {
  side: "N" | "E" | "S" | "W";
  kind: string;
  /** Room key on the other side, or null (outside / unnumbered space). */
  toKey: string | null;
  toName: string | null;
  /** The plan level a link leads to (the one holding the level it reaches: a building's storey is its ground's). */
  levelJump?: string;
  /** The name of the level the link reaches ("Street, storey 1"). */
  levelName?: string;
}

/** What the map knows of the plan's own levels and every level built, to name and follow a link. */
export interface ExitLevels {
  readonly planLevels: ReadonlySet<string>;
  readonly levels: readonly { readonly id: string; readonly name: string }[];
}

/**
 * The plan level a built level belongs to: itself when the plan has it, else the level a link climbs to it from,
 * followed down until one the plan has (the resolver's ladders climb a building's storey levels from its ground).
 * Null when none leads there.
 */
export function planLevelFor(
  levelId: string,
  links: readonly ResolvedLink[],
  planLevels: ReadonlySet<string>,
): string | null {
  const seen = new Set<string>();
  let at: string | undefined = levelId;
  while (at !== undefined && !planLevels.has(at)) {
    if (seen.has(at)) return null;
    seen.add(at);
    const here: string = at;
    at = links.find((l) => l.toLevel === here)?.fromLevel;
  }
  return at ?? null;
}

/** How the room key and the checks name each opening kind (typed over every kind: a new kind needs its word here). */
export const OPENING_WORD: Readonly<Record<OpeningKind, string>> = {
  door: "door",
  double_door: "double door",
  locked_door: "locked door",
  secret_door: "secret door",
  portcullis: "portcullis",
  archway: "arch",
  open: "opening",
  window: "window",
  arrow_slit: "arrow slit",
  bars: "bars",
};

function sideOf(o: ResolvedOpening, areaId: string): "N" | "E" | "S" | "W" | null {
  const [a, b] = o.sides;
  if (o.orientation === "h") return a === areaId ? "S" : b === areaId ? "N" : null;
  return a === areaId ? "E" : b === areaId ? "W" : null;
}

export function roomExits(
  level: ResolvedLevel,
  links: readonly ResolvedLink[],
  areaId: string,
  known?: ExitLevels,
): Exit[] {
  const areaById = new Map(level.areas.map((a) => [a.id, a]));
  const out: Exit[] = [];
  const keyed = (id: string | null, via: Set<string>): Array<{ key: string | null; name: string | null }> => {
    if (id === null) return [{ key: null, name: "outside" }];
    const a = areaById.get(id);
    if (!a) return [{ key: null, name: null }];
    if (a.key !== undefined) return [{ key: a.key, name: a.name ?? null }];
    // unnumbered corridor: follow one hop to the rooms it connects
    if (via.has(id)) return [];
    via.add(id);
    const next = level.openings
      .filter((o) => o.sides.includes(id))
      .flatMap((o) => keyed(o.sides[0] === id ? o.sides[1] : o.sides[0], via));
    return next.length > 0
      ? next.filter((n) => n.key !== areaId)
      : [{ key: null, name: a.name ?? "corridor" }];
  };
  for (const o of level.openings) {
    const side = sideOf(o, areaId);
    if (side === null) continue;
    const other = o.sides[0] === areaId ? o.sides[1] : o.sides[0];
    const targets = keyed(other, new Set([areaId]));
    const room = areaById.get(areaId);
    for (const t of targets.length > 0 ? targets : [{ key: null, name: null }]) {
      if (t.key !== null && t.key === room?.key) continue;
      out.push({ side, kind: OPENING_WORD[o.kind], toKey: t.key, toName: t.name });
    }
  }
  for (const l of links) {
    const cells = l.fromLevel === level.id ? l.lowerCells : l.toLevel === level.id ? l.upperCells : [];
    const inRoom = cells.some(([x, y]) => {
      const i = (y - level.bounds.y) * level.bounds.w + (x - level.bounds.x);
      const ai = level.cells.area[i] ?? 0;
      return ai > 0 && level.areaIds[ai - 1] === areaId;
    });
    if (!inRoom) continue;
    const up = l.fromLevel === level.id;
    const other = up ? l.toLevel : l.fromLevel;
    out.push({
      side: l.dir,
      kind: `${l.kind.replace("_", " ")} ${up ? "up" : "down"}`,
      toKey: null,
      toName: null,
      levelJump: known ? (planLevelFor(other, links, known.planLevels) ?? other) : other,
      ...(known ? { levelName: known.levels.find((v) => v.id === other)?.name ?? other } : {}),
    });
  }
  // de-duplicate identical lines
  const seen = new Set<string>();
  return out.filter((e) => {
    const k = `${e.side}${e.kind}${e.toKey ?? e.toName ?? ""}${e.levelJump ?? ""}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const SIDE_WORD = { N: "north", E: "east", S: "south", W: "west" } as const;

/** "Room 4, Hall of Pillars, 60 by 45 feet, exits west, north, east, south" (UX §13.3). */
export function roomA11yLabel(
  key: string | undefined,
  name: string | undefined,
  wFt: number,
  hFt: number,
  exits: readonly Exit[],
): string {
  const sides = [...new Set(exits.map((e) => SIDE_WORD[e.side]))];
  return `Room ${key ?? ""}, ${name ?? "unnamed"}, ${wFt} by ${hFt} feet${sides.length > 0 ? `, exits ${sides.join(", ")}` : ""}`;
}
