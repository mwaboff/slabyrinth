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
 *       { "id": "rail", "role": "member", "pieces": [10, 11, 12] },
 *       { "id": "lamp", "role": "part", "pieces": [20, 21] }
 *     ]
 *   }
 *
 * Roles: surface, member, part, rests, apart. A piece is in at most one group; pieces in none are read by shape.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseJsonText } from "@slabyrinth/core";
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
    for (const p of pieces) {
      if (typeof p !== "number" || !Number.isInteger(p) || p < 0)
        throw new UsageError(`${where}: groups[${String(k)}].pieces: whole numbers from 0`);
      if (byIndex.has(p)) throw new UsageError(`${where}: piece ${String(p)} is in more than one group`);
      byIndex.set(p, { role: role as PieceIntent, group: id });
      maxIndex = Math.max(maxIndex, p);
    }
  });
  return { byIndex, maxIndex };
}
