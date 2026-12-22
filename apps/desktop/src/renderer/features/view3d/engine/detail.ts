/**
 * What each choice of the "3D detail" setting draws (shared/view3dDetail.ts), as the planner's budgets, and how
 * Automatic finds the budget a graphics card can draw smoothly from the time its frames take.
 */
import type { View3dDetail } from "../../../../shared/view3dDetail";
import { DEFAULT_BUDGETS, type PlanBudgets } from "./plan";

/** Automatic's budgets, least first: a card that is too slow at one goes to the one before it. */
const AUTO: readonly PlanBudgets[] = [
  { ...DEFAULT_BUDGETS, maxTriangles: 500_000, maxDrawCalls: 1_500 },
  { ...DEFAULT_BUDGETS, maxTriangles: 1_000_000, maxDrawCalls: 3_000 },
  DEFAULT_BUDGETS,
  { ...DEFAULT_BUDGETS, maxTriangles: 8_000_000 },
];

/** The chosen details. */
const CHOSEN: Readonly<Record<Exclude<View3dDetail, "auto">, PlanBudgets>> = {
  // the shapes themselves everywhere; past about twice our largest test map the farthest ease off after all, since a
  // frame of seconds makes Windows reset the graphics card
  high: { ...DEFAULT_BUDGETS, errorPx: 0, maxTriangles: 60_000_000, maxDrawCalls: 20_000 },
  medium: { ...DEFAULT_BUDGETS, maxTriangles: 8_000_000 },
  low: { ...DEFAULT_BUDGETS, maxTriangles: 1_000_000, maxDrawCalls: 1_500, shapesWithin: 96 },
};

/** A frame that takes longer than this is slow, ms: a screen shows one every 16.7 ms, and the window needs a share. */
const SLOW_MS = 13;
/** More detail is tried only when it should then stay well under slow. */
const ROOM_MS = SLOW_MS * 0.7;
/** Frames measured before deciding, or fewer once they took this long together (a very slow card is helped soon). */
const FRAMES = 16;
const FEW_FRAMES = 3;
const LONG_MS = 250;

/**
 * Automatic's budget. It moves one step at a time, from the median of the frames drawn at the step it is at. A step
 * that was too slow is never gone back to while the view is open, so the detail cannot swing to and fro.
 */
export class AutoDetail {
  step = AUTO.indexOf(DEFAULT_BUDGETS);
  private ceiling = AUTO.length - 1;
  private times: number[] = [];
  private total = 0;

  get budgets(): PlanBudgets {
    return AUTO[this.step] ?? DEFAULT_BUDGETS;
  }

  /** A frame drawn at `step` took `ms`. Frames still on their way from another step say nothing about this one. */
  measured(step: number, ms: number): void {
    if (step !== this.step) return;
    this.times.push(ms);
    this.total += ms;
    const n = this.times.length;
    if (n < FRAMES && (n < FEW_FRAMES || this.total < LONG_MS)) return;
    const median = [...this.times].sort((a, b) => a - b)[Math.floor(n / 2)] ?? 0;
    this.times = [];
    this.total = 0;
    if (median > SLOW_MS) {
      this.ceiling = Math.max(0, step - 1);
      this.step = this.ceiling;
      return;
    }
    const more = AUTO[step + 1];
    if (more && step < this.ceiling && median * (more.maxTriangles / this.budgets.maxTriangles) < ROOM_MS)
      this.step++;
  }
}

export function budgetsFor(detail: View3dDetail, auto: AutoDetail): PlanBudgets {
  return detail === "auto" ? auto.budgets : CHOSEN[detail];
}
