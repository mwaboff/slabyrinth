/**
 * The chat's quiet line while the app measures TaleSpire's pieces for Claude's piece search (main's facts pass). Main
 * says where the pass is in one sentence (`meshes:info` message, its own words); this shortens it for one line and
 * keeps the whole sentence for the tooltip and screen readers. Nothing here is a contract: an unrecognised sentence
 * is shown as it is.
 */
import type { MeshCacheInfo } from "../../../shared/ipc";

export interface MeasuringLine {
  /** What is happening and how far along, first (never cut). */
  lead: string;
  /** How to stop it, then why it happens: after the lead, each shown whole or not at all, as the chat's width allows. */
  rest: string[];
  /** Main's whole sentence, for the tooltip. */
  full: string;
}

/** Main's facts-pass sentence starts so; a scene's own reading ("Reading TaleSpire's pieces") is the 3D tab's. */
const PASS = /^Measuring TaleSpire's pieces\b/;
/** "…: starting." or "…: reading, part 3 of 40." / "…: measuring, part 2 of 9." */
const WHERE = /:\s*(starting|(?:reading|measuring), part \d+ of \d+)\./;

/** The line for this cache state, or null when no measuring pass runs. */
export function measuringLine(
  info: Pick<MeshCacheInfo, "state" | "message"> | null | undefined,
): MeasuringLine | null {
  if (info?.state !== "reading" || typeof info.message !== "string") return null;
  const full = info.message.trim();
  if (!PASS.test(full)) return null;
  const where = WHERE.exec(full)?.[1];
  if (where === undefined) return { lead: full, rest: [], full };
  return {
    lead: `Measuring TaleSpire's pieces: ${where}.`,
    rest: ["Turning 3D off in Settings stops it.", "Once per game update."],
    full,
  };
}

/** Same line, same words: no re-render for a push that changed nothing the GM sees. */
export function sameLine(a: MeasuringLine | null, b: MeasuringLine | null): boolean {
  return a === b || (a !== null && b !== null && a.full === b.full);
}
