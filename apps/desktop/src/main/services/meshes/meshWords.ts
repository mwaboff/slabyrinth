/**
 * The measuring pass's progress and its sentence (meshes:info `message`), with no other imports: the chat's measuring
 * line shortens this sentence, and the fake bridge (conformance) and the e2e spec check against it.
 */

/** Where the facts pass is: reading (a bundle a unit) or measuring (kit folders a unit), unit `unit` of `units`. */
export interface FactsProgress {
  phase: "reading" | "measuring";
  unit: number;
  units: number;
}

/** The measuring pass's sentence. */
export const measuringWords = (p: FactsProgress): string =>
  `Measuring TaleSpire's pieces for Claude's piece search (once after each game update): ${p.units === 0 ? "starting" : `${p.phase}, part ${String(p.unit)} of ${String(p.units)}`}. Turning 3D off in Settings stops it.`;
