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

/**
 * How the last pass of this start ended: how many of the pieces it had to read were measured, how many of those new maps
 * use by themselves (MapPlan.relatives), and how many cannot be measured (their files are read again only when the game
 * changes them), or "failed": some are still to be tried.
 */
export type FactsEnd = { pieces: number; joined: number; unread: number } | "failed";

/** The ended pass's sentences: what happened first, then what it means. */
export function measuredWords(end: FactsEnd): string {
  if (end === "failed")
    return "Couldn't measure all of TaleSpire's pieces. Maps still build with the built-in set, and Slabyrinth will try again.";
  const { pieces, joined, unread } = end;
  const some = (n: number): string =>
    `${n.toLocaleString("en-US")} new or changed ${n === 1 ? "piece" : "pieces"}`;
  if (pieces === 0)
    return unread === 0
      ? "TaleSpire's pieces are up to date."
      : `${some(unread)} could not be read. Claude can find ${unread === 1 ? "it" : "them"} only by name and size.`;
  const left = unread === 0 ? "" : `; ${unread.toLocaleString("en-US")} more could not be read`;
  if (pieces === 1) {
    const joins = joined === 0 ? "" : ", and it joins the themes of new maps";
    return `Measured ${some(1)}. Claude can now find it by its shape and colour${joins}${left}.`;
  }
  const join =
    joined === 0
      ? ""
      : `, and ${joined.toLocaleString("en-US")} of them ${joined === 1 ? "joins" : "join"} the themes of new maps`;
  return `Measured ${some(pieces)}. Claude can now find them by their shape and colour${join}${left}.`;
}
