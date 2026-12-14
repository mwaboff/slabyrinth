/**
 * The words of the uneven-ground finding (`verify_assembly_uneven_ground`, compile/verify/assemblies.ts groundFinding),
 * in one place so a change of wording is a change of this file only. Signed with changes (2026-12-13, the owner's
 * delegated sign-off); the code itself awaits the owner.
 */
import { fmt, round2, tilesWord } from "./words";

/** What the floor under a placement's base measures: how far below and above it, and how many pieces each way. */
export interface GroundMeasure {
  /** How far the lowest floor under it is below its base (tiles; 0 when none is lower). */
  below: number;
  /** How far the highest floor under it is above its base (tiles; 0 when none is higher). */
  above: number;
  /** Pieces over lower floor. */
  lower: number;
  /** Pieces sunk into higher floor. */
  higher: number;
}

/** "is up to <d> below it and up to <u> above it (<n> pieces over lower floor, <m> pieces sunk into higher floor)". */
function measured(m: GroundMeasure): string {
  const ways = [
    ...(m.lower > 0 ? [`up to ${tilesWord(round2(m.below))} below it`] : []),
    ...(m.higher > 0 ? [`up to ${tilesWord(round2(m.above))} above it`] : []),
  ];
  const counts = [
    ...(m.lower > 0
      ? [m.lower === 1 ? "1 piece over lower floor" : `${String(m.lower)} pieces over lower floor`]
      : []),
    ...(m.higher > 0
      ? [
          m.higher === 1
            ? "1 piece sunk into higher floor"
            : `${String(m.higher)} pieces sunk into higher floor`,
        ]
      : []),
  ];
  return `the floor under its base is ${ways.join(" and ")} (${counts.join(", ")})`;
}

/** A: a ground placement over floor of more than one height. */
export const unevenWords = (placement: string, m: GroundMeasure): string =>
  `${placement} stands on floor of more than one height: ${measured(m)}`;

export const UNEVEN_HINT =
  "Level the floor under it, move it onto level floor, give its design a base part that reaches down to the lowest floor, or split it into placements that each stand on one floor height.";

/** B: a ground placement over cells with no floor (`first`: the first of them, a plan cell). */
export const noFloorWords = (placement: string, cells: number, first: readonly [number, number]): string =>
  cells === 1
    ? `${placement} reaches over 1 cell with no floor under it, at ${fmt(first)}`
    : `${placement} reaches over ${String(cells)} cells with no floor under them, the first at ${fmt(first)}`;

export const noFloorHint = (cells: number): string =>
  `Move it onto floor, or give ${cells === 1 ? "that cell" : "those cells"} floor at the height of its base.`;

/** Both: B, then A's measure. */
export const bothWords = (
  placement: string,
  cells: number,
  first: readonly [number, number],
  m: GroundMeasure,
): string => `${noFloorWords(placement, cells, first)}; elsewhere ${measured(m)}`;

export const BOTH_HINT = "Move it onto level floor, or give those cells floor and level the floor under it.";
