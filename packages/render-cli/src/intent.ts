/**
 * `--intent <file>`: what a build says its pieces are, for the joint checks (scene3d PieceRole). The file names groups,
 * each with one role and the pieces in it, by their index in the scene: for a slab, the order its assets are read in
 * (chunks in file order, each chunk's assets in order, from 0); for a plan, the build's placements in order. The same
 * index is each finding's piece `index` in index.json.
 *
 *   {
 *     "format": "slabyrinth-piece-roles",
 *     "version": 1,
 *     "groups": [
 *       { "id": "north wall", "role": "surface", "pieces": [0, 1, 2, 3] },
 *       { "id": "west wall", "role": "surface", "pieces": [4, 5, 6, 7], "openings": [[5, 6]] },
 *       { "id": "rail", "role": "member", "pieces": [10, 11, 12] },
 *       { "id": "hung block", "role": "part", "pieces": [20, 21], "on": "rail" }
 *     ]
 *   }
 *
 * Roles: surface, member, part, rests, apart. A piece is in at most one group; pieces in none are read by shape only
 * (every piece is read by shape too). Optional: a surface's `openings`, pairs of its own pieces with a meant gap (a way
 * through) between them; a part's `on`, the id of the group it must touch.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { declaredPieceGroups, parseJsonText } from "@slabyrinth/core";
import { PIECE_INTENTS, type PieceIntent, type PieceRole } from "@slabyrinth/scene3d";
import { UsageError } from "./args";

export const INTENT_FORMAT = "slabyrinth-piece-roles";

/** A read intent file: each piece's role by its scene index. */
export interface PieceRoles {
  byIndex: ReadonlyMap<number, PieceRole>;
  /** The highest index named (checked against the scene's pieces). */
  maxIndex: number;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Reads and checks an intent file (a usage error names what is wrong). */
export function readIntentFile(path: string, cwd: string): PieceRoles {
  const f = resolve(cwd, path);
  let raw: unknown;
  try {
    raw = parseJsonText(readFileSync(f, "utf8"));
  } catch (e) {
    throw new UsageError(
      `--intent ${path}: not readable JSON (${e instanceof Error ? e.message : String(e)})`,
    );
  }
  return parseIntent(raw, `--intent ${path}`);
}

/**
 * What a build declares its pieces to be, read from the build itself (core declaredPieceGroups: generator 8's groups,
 * by the build's placement order, which is the scene's), as an intent document is read; null when it declares nothing.
 */
export function rolesOfBuild(set: Parameters<typeof declaredPieceGroups>[0]): PieceRoles | null {
  const groups = declaredPieceGroups(set);
  if (groups.length === 0) return null;
  return parseIntent({ format: INTENT_FORMAT, version: 1, groups }, "the build's declared groups");
}

/** Checks an intent document. */
export function parseIntent(raw: unknown, where: string): PieceRoles {
  if (
    !isRecord(raw) ||
    raw["format"] !== INTENT_FORMAT ||
    raw["version"] !== 1 ||
    !Array.isArray(raw["groups"])
  )
    throw new UsageError(
      `${where}: expected { "format": "${INTENT_FORMAT}", "version": 1, "groups": [...] }`,
    );
  const byIndex = new Map<number, PieceRole>();
  let maxIndex = -1;
  raw["groups"].forEach((g: unknown, k) => {
    if (!isRecord(g)) throw new UsageError(`${where}: groups[${String(k)}] is not an object`);
    const id = g["id"];
    const role = g["role"];
    const pieces = g["pieces"];
    if (typeof id !== "string" || id.length === 0)
      throw new UsageError(`${where}: groups[${String(k)}].id: a non-empty string`);
    if (typeof role !== "string" || !(PIECE_INTENTS as readonly string[]).includes(role))
      throw new UsageError(`${where}: groups[${String(k)}].role: one of ${PIECE_INTENTS.join(", ")}`);
    if (!Array.isArray(pieces) || pieces.length === 0)
      throw new UsageError(`${where}: groups[${String(k)}].pieces: a list of piece indexes`);
    const on = g["on"];
    if (on !== undefined && (role !== "part" || typeof on !== "string" || on.length === 0))
      throw new UsageError(
        `${where}: groups[${String(k)}].on: the id of the group a part is on (parts only)`,
      );
    const own = new Set<number>();
    for (const p of pieces) {
      if (typeof p !== "number" || !Number.isInteger(p) || p < 0)
        throw new UsageError(`${where}: groups[${String(k)}].pieces: whole numbers from 0`);
      if (byIndex.has(p)) throw new UsageError(`${where}: piece ${String(p)} is in more than one group`);
      byIndex.set(p, { role: role as PieceIntent, group: id, ...(typeof on === "string" ? { on } : {}) });
      own.add(p);
      maxIndex = Math.max(maxIndex, p);
    }
    const openings = g["openings"];
    if (openings === undefined) return;
    const pair = (o: unknown): o is [number, number] =>
      Array.isArray(o) && o.length === 2 && o.every((p) => typeof p === "number" && own.has(p));
    if (role !== "surface" || !Array.isArray(openings) || !openings.every(pair))
      throw new UsageError(
        `${where}: groups[${String(k)}].openings: pairs of the surface's own pieces with a meant opening between them`,
      );
    for (const [a, b] of openings) {
      const r = byIndex.get(a);
      if (r) byIndex.set(a, { ...r, opensTo: [...(r.opensTo ?? []), b] });
    }
  });
  return { byIndex, maxIndex };
}
