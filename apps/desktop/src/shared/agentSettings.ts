/**
 * The AI's working limits (AppSettings.agent): defaults, ranges, and the one reader every caller uses, so a settings
 * file written before the group existed reads as the defaults everywhere (main's engine, the renderer, the fake bridge).
 * The generator-8 limits (tools-1.14.0 on: assembly changes, close-ups, steps) are derived from the GM's other settings
 * while unset (`turnLimits`).
 */
import type { AppSettings } from "./project";

export type AgentSettings = NonNullable<AppSettings["agent"]>;

export const AGENT_DEFAULTS: Readonly<AgentSettings> = Object.freeze({
  maxRevisionsPerTurn: 4,
  view3d: true,
  maxPicturesPerTurn: 6,
});

/** Plan versions the model may commit for one message before the app asks (Settings › AI › Map changes per message). */
export const REVISION_LIMIT_RANGE = { min: 1, max: 20 } as const;
/** 3D pictures the model may take for one message. */
export const PICTURES_RANGE = { min: 0, max: 12 } as const;
/** Versions that change only assemblies and their placements, for one message (generator-8 texts). */
export const ASSEMBLY_REVISIONS_RANGE = { min: 1, max: 40 } as const;
/** Close-ups for one message (generator-8 texts). */
export const CLOSE_UPS_RANGE = { min: 0, max: 24 } as const;
/** Model steps in one turn, the app's own nudge steps included (generator-8 texts). */
export const STEPS_RANGE = { min: 24, max: 80 } as const;
/** "Keep going": the versions a continued turn may commit, of the budget it continues (chat:continue allowance). */
export const CONTINUE_ALLOWANCE_RANGE = { min: 1, max: 40 } as const;
/** Close-ups of one assembly for one message, whatever the message's close-up budget. */
export const CLOSE_UPS_PER_ASSEMBLY = 4;
/** Steps per turn while maxStepsPerTurn is unset. */
export const DEFAULT_STEPS_PER_TURN = 60;

/** The settings' agent group with every field filled in (absent group or field = the default). */
export function agentSettings(s: Pick<AppSettings, "agent"> | null | undefined): AgentSettings {
  return { ...AGENT_DEFAULTS, ...(s?.agent ?? {}) };
}

/** What one message may spend under generator-8 texts, every limit read (derived where the GM set none). */
export interface TurnLimits {
  mapRevisions: number;
  assemblyRevisions: number;
  pictures: number;
  closeUps: number;
  steps: number;
}

/**
 * The limits of one message (AppSettings.agent as signed): assembly changes 4 × the change setting, at most 16; close-ups
 * 2 × the picture setting, at most 12, and none when 3D is off or no pictures are allowed; 60 steps.
 */
export function turnLimits(s: Pick<AppSettings, "agent"> | null | undefined): TurnLimits {
  const a = agentSettings(s);
  const pictures = a.view3d ? a.maxPicturesPerTurn : 0;
  return {
    mapRevisions: a.maxRevisionsPerTurn,
    assemblyRevisions: a.maxAssemblyRevisionsPerTurn ?? Math.min(16, 4 * a.maxRevisionsPerTurn),
    pictures,
    closeUps: pictures <= 0 ? 0 : (a.maxCloseUpsPerTurn ?? Math.min(12, 2 * a.maxPicturesPerTurn)),
    steps: a.maxStepsPerTurn ?? DEFAULT_STEPS_PER_TURN,
  };
}
