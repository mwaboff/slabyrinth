/**
 * What each choice of the "3D detail" setting draws (shared/view3dDetail.ts), as the planner's budgets, and how
 * Automatic finds the budget a graphics card can draw smoothly from the time its frames take.
 */
import type { View3dDetail } from "../../../../shared/view3dDetail";
import { DEFAULT_BUDGETS, type PlanBudgets } from "./plan";

/**
 * Automatic's budgets, least first: a card that is too slow at one goes to the one before it. At the two for weak
 * cards the farthest pieces become blocks before the near ones lose their shape (a floor close by looks crumpled).
 */
const AUTO: readonly PlanBudgets[] = [
  { ...DEFAULT_BUDGETS, maxTriangles: 500_000, maxDrawCalls: 1_500, maxErrorPx: 4 },
  { ...DEFAULT_BUDGETS, maxTriangles: 1_000_000, maxDrawCalls: 3_000, maxErrorPx: 4 },
  DEFAULT_BUDGETS,
  { ...DEFAULT_BUDGETS, maxTriangles: 8_000_000 },
];

/** The chosen details. */
const CHOSEN: Readonly<Record<Exclude<View3dDetail, "auto">, PlanBudgets>> = {
  // the shapes themselves everywhere; past about twice our largest test map the farthest ease off after all, since a
  // frame of seconds makes Windows reset the graphics card
  high: { ...DEFAULT_BUDGETS, errorPx: 0, maxTriangles: 60_000_000, maxDrawCalls: 20_000 },
  medium: { ...DEFAULT_BUDGETS, maxTriangles: 8_000_000 },
  // what is near stays real: over the budget the blocks come nearer, the shapes do not get coarser
  low: {
    ...DEFAULT_BUDGETS,
    maxTriangles: 2_000_000,
    maxDrawCalls: 1_500,
    shapesWithin: 64,
    maxErrorPx: 2,
  },
};

/** A frame that takes longer than this is slow, ms (a screen shows one every 16.7 ms). */
const SLOW_MS = 18;
/** More detail is tried only when a frame should then take no longer than this. */
const ROOM_MS = 12;
/** Frames measured before deciding, or fewer once they took this long together (a very slow card is helped soon). */
const FRAMES = 16;
const FEW_FRAMES = 3;
const LONG_MS = 600;
/** Clearly less: at most this share of what it was. */
const LESS = 0.8;

/**
 * Automatic's budget. It moves one step at a time, from the frames drawn at the step it is at. Their time is that of
 * the quicker quarter, so that a few slow ones say nothing. A step that was too slow is never gone back to while the
 * view is open, so the detail cannot swing to and fro; but a step down that draws clearly less and is still slow, and
 * not clearly faster, is taken back: it is the pixels that take the time, not the triangles.
 */
export class AutoDetail {
  step = AUTO.indexOf(DEFAULT_BUDGETS);
  private ceiling = AUTO.length - 1;
  private frames: { ms: number; triangles: number }[] = [];
  private total = 0;
  /** The frame the last step down was for, while those after it are not known to be quick. */
  private before: { ms: number; triangles: number } | null = null;
  /** Fewer triangles did not help a view of this many: no step down for one with about as many. */
  private helpless = 0;

  get budgets(): PlanBudgets {
    return AUTO[this.step] ?? DEFAULT_BUDGETS;
  }

  /**
   * A frame of `triangles` drawn at `step` took `ms`. Frames still on their way from another step say nothing about
   * this one.
   */
  measured(step: number, ms: number, triangles: number): void {
    if (step !== this.step) return;
    this.frames.push({ ms, triangles });
    this.total += ms;
    const n = this.frames.length;
    if (n < FRAMES && (n < FEW_FRAMES || this.total < LONG_MS)) return;
    const is = this.frames.sort((a, b) => a.ms - b.ms)[Math.floor(n / 4)] ?? { ms, triangles };
    const was = this.before;
    this.frames = [];
    this.total = 0;
    this.before = null;
    if (is.ms > SLOW_MS) {
      if (was && is.triangles < was.triangles * LESS && is.ms > was.ms * LESS) {
        this.helpless = was.triangles;
        this.ceiling = this.step = step + 1;
      } else if (step > 0 && is.triangles * LESS > this.helpless) {
        this.before = is;
        this.ceiling = this.step = step - 1;
      }
      return;
    }
    const more = AUTO[step + 1];
    if (more && step < this.ceiling && is.ms * (more.maxTriangles / this.budgets.maxTriangles) < ROOM_MS)
      this.step++;
  }
}

export function budgetsFor(detail: View3dDetail, auto: AutoDetail): PlanBudgets {
  return detail === "auto" ? auto.budgets : CHOSEN[detail];
}
