/**
 * How a model's thought reaches the app, as beats of a scripted step (ScriptedProvider, and the e2e specs' JSON
 * scripts, which is why this file only imports types).
 */
import type { StepEvent } from "../provider/types";

/** What a step streams, in order: an event of the provider, or a pause (a long silent thought, a gap between titles). */
export type Beat = StepEvent | { waitMs: number };

/** A thought: it starts, then titles (strings) and silences (milliseconds) as given. `thought(50_000)` says nothing. */
export function thought(...beats: Array<string | number>): Beat[] {
  return [
    { type: "thinking" },
    ...beats.map((b): Beat => (typeof b === "number" ? { waitMs: b } : { type: "thinking", title: b })),
  ];
}

/**
 * A thought whose summary the GM reads. The 5.5 models stream it while they think; the 5.6 models only keep the line
 * open and send it whole when the thought is over.
 */
export function summarisedThought(words: string[], pauseMs: number, model: "5.5" | "5.6"): Beat[] {
  const gap: Beat = { waitMs: pauseMs };
  return model === "5.6"
    ? [...thought(), ...words.map(() => gap), { type: "reasoning_delta", text: words.join("") }]
    : [...thought(), ...words.flatMap((text): Beat[] => [{ type: "reasoning_delta", text }, gap])];
}
