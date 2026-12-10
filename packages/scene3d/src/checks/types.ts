/** What a scene check reports: one finding per fault, as data (code, where, which pieces, the measure, plain words). */
import type { Box3, Scene } from "../types/index";
import type { PlanFacts } from "./plan";
import type { SceneSpace } from "./space";

export const CHECK_CODES = [
  "shell_gap",
  "deck_hole",
  "floor_over_open",
  "roof_open",
  "floating",
  "sunk",
  "clash",
  "facing",
  "way_blocked",
  "open_seam",
  "detached",
  "member_broken",
] as const;
export type CheckCode = (typeof CHECK_CODES)[number];

/**
 * What a build meant a piece to be, when it says so (a later build's part roles: core's `group` on resolved pieces).
 * `surface`: reads as one closed face with its neighbours; `member`: one body end to end with the pieces it chains
 * with; `part`: must touch the rest of what it belongs to; `rests`: attached when it stands on something; `apart`:
 * stands alone by design. Without it, the checks read every piece from its shape alone.
 */
export type PieceIntent = "surface" | "member" | "part" | "rests" | "apart";

export const PIECE_INTENTS: readonly PieceIntent[] = ["surface", "member", "part", "rests", "apart"];

/**
 * What a build says one piece is: its role and the group it belongs to (one surface, one member, one part; core's
 * `ResolvedArrangementPiece.group` in a later build). Pieces of one `surface` group must leave no slit between
 * neighbours; the sections of one `member` group must meet end to end (through the group's node pieces); a `part`
 * must touch something joined on; `apart` is never detached.
 */
export interface PieceRole {
  role: PieceIntent;
  group: string;
  /** For a part: the group it must touch (what it is meant to reach); absent: anything joined on will do. */
  on?: string;
  /** For a surface: the pieces across a declared opening from this one (the gap between them is meant). */
  opensTo?: readonly number[];
}

/** "fault": the build is wrong as built; "warn": worth a look, often acceptable. */
export type Severity = "fault" | "warn";

export interface FindingPiece {
  /** Index into Scene.instances. */
  index: number;
  name: string;
  uuid: string;
  elementId: string | null;
}

export interface Finding {
  code: CheckCode;
  severity: Severity;
  where: {
    levelId: string;
    levelIndex: number;
    /** World box of the fault. */
    box: Box3;
    /** Plan cells, when the fault is on planned cells. */
    cells: Array<readonly [number, number]>;
    /** The plan element, when one owns the fault. */
    elementId: string | null;
  };
  pieces: FindingPiece[];
  /** The measurement that decided it (tiles, fractions), by name. */
  measure: Record<string, number>;
  message: string;
  /** Which rule decided it, when a check has more than one (open_seam: "seen through" or "backed"; the opening rule). */
  detail?: string;
}

/** What every check reads. */
export interface CheckInput {
  scene: Scene;
  space: SceneSpace;
  /** What the build planned; absent for a bare slab (checks that need it are skipped). */
  plan: PlanFacts | null;
  /** What the build meant each piece (by index) to be, where it says; null or absent: read from its shape. */
  intent?: ((index: number) => PieceRole | null) | undefined;
}

export interface SceneCheck {
  code: CheckCode;
  /** Needs the plan (skipped for a bare slab). */
  needsPlan: boolean;
  run(input: CheckInput): Finding[];
}
