/**
 * The words of the ground finding (compile/verify/assemblies.ts groundFinding), in one place so a change of wording
 * is a change of this file only, and its code in one constant (GROUND_CODE: the owner approved
 * `verify_assembly_uneven_ground`; a rename is this line and the contract's). Signed with changes (2026-12-13 and
 * 2026-12-14, the owner's delegated sign-off). Every height goes through tilesWord(round2(v)).
 */
import type { CompileDiagnosticCode } from "../../contracts/compiler";
import { fmt, round2, tilesWord } from "./words";

/** The code of every ground finding (uneven floor, no floor, a base sunk by its lift). */
export const GROUND_CODE = "verify_assembly_uneven_ground" satisfies CompileDiagnosticCode;

const tiles = (v: number): string => tilesWord(round2(v));

/** What the floor under a placement measures, piece by piece (each piece counted once). */
export interface GroundMeasure {
  /** Pieces over floor lower than the floor at the placement's cell, with air under their own bottom. */
  lower: number;
  /** The most air under one of them (tiles). */
  air: number;
  /** Pieces whose own bottom sits in floor higher than the floor at the placement's cell. */
  higher: number;
  /** The deepest one of them sits (tiles). */
  sunk: number;
}

/** "<n> pieces over lower floor with up to <d> of air under them, <m> pieces sunk up to <u> into higher floor". */
function clauses(m: GroundMeasure): string {
  return [
    ...(m.lower === 1 ? [`1 piece over lower floor with ${tiles(m.air)} of air under it`] : []),
    ...(m.lower > 1
      ? [`${String(m.lower)} pieces over lower floor with up to ${tiles(m.air)} of air under them`]
      : []),
    ...(m.higher === 1 ? [`1 piece sunk ${tiles(m.sunk)} into higher floor`] : []),
    ...(m.higher > 1 ? [`${String(m.higher)} pieces sunk up to ${tiles(m.sunk)} into higher floor`] : []),
  ].join(", ");
}

/** A: a ground placement over floor of more than one height (at least one clause). */
export const unevenWords = (placement: string, m: GroundMeasure): string =>
  `${placement} stands on floor of more than one height: ${clauses(m)}`;

export const UNEVEN_HINT =
  "Level the floor under it, move it onto level floor, give its design a base part that reaches down to the lowest floor, or split it into placements that each stand on one floor height.";

/** B: a ground placement over cells with no floor (`first`: the first of them, a plan cell). */
export const noFloorWords = (placement: string, cells: number, first: readonly [number, number]): string =>
  cells === 1
    ? `${placement} reaches over 1 cell with no floor under it, at ${fmt(first)}`
    : `${placement} reaches over ${String(cells)} cells with no floor under them, the first at ${fmt(first)}`;

export const noFloorHint = (cells: number): string =>
  `Move it onto floor, or give ${cells === 1 ? "that cell" : "those cells"} floor at the height of its base.`;

/** Both: B, then A's clauses. */
export const bothWords = (
  placement: string,
  cells: number,
  first: readonly [number, number],
  m: GroundMeasure,
): string => `${noFloorWords(placement, cells, first)}; elsewhere ${clauses(m)}`;

export const BOTH_HINT = "Move it onto level floor, or give those cells floor and level the floor under it.";

/**
 * C: a placement whose base its lift sinks below the floor under every piece that stands on it (`depth`: the smallest
 * depth among them; `whole`: the top of the design is at or below the floor too).
 */
export const sunkWords = (placement: string, depth: number, whole: boolean, lift: number): string =>
  `${placement} stands with its base ${tiles(depth)} below the floor under it${whole ? ", all of it under the floor" : ""}: its lift is ${String(lift)}`;

export const SUNK_HINT =
  "Raise the placement's lift until it stands on the floor; keep a lift below 0 only for a design meant to be part buried.";
