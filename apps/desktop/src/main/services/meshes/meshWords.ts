/**
 * The measuring pass's progress and its sentences (meshes:info `message`), with no other imports: the chat's measuring
 * line shortens the running one, the window says the ended one, and the fake bridge (conformance) and the e2e spec
 * check against both.
 */

/** Where the facts pass is: reading (a bundle a unit) or measuring (kit folders a unit), unit `unit` of `units`. */
export interface FactsProgress {
  phase: "reading" | "measuring";
  unit: number;
  units: number;
}

/** The measuring pass's sentence. */
export const measuringWords = (p: FactsProgress): string =>
  `Measuring TaleSpire's pieces for Claude's piece search (once after each game update): ${p.phase}, part ${String(p.unit)} of ${String(p.units)}. Turning 3D off in Settings stops it.`;

/** How the last pass of this start ended: how many pieces it had to read, or that some could not be measured. */
export type FactsEnd = { pieces: number } | "failed";

/** The ended pass's sentences: what happened first, then what it means. */
export function measuredWords(end: FactsEnd): string {
  if (end === "failed")
    return "Couldn't measure all of TaleSpire's pieces. Maps still build with the built-in set, and Slabyrinth will try again.";
  if (end.pieces === 0) return "TaleSpire's pieces are up to date.";
  return end.pieces === 1
    ? "Measured 1 new or changed piece. Claude can now find it by its shape and colour."
    : `Measured ${end.pieces.toLocaleString("en-US")} new or changed pieces. Claude can now find them by their shape and colour.`;
}
