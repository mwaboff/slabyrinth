/**
 * What each choice of the "3D detail" setting draws (shared/view3dDetail.ts), as the planner's budgets, and how
 * Automatic finds the budget a graphics card can draw smoothly from the time its frames take.
 */
import type { View3dDetail } from "../../../../shared/view3dDetail";
import { DEFAULT_BUDGETS, type PlanBudgets } from "./plan";

/**
 * Automatic's budgets, least first. It starts at the first, which any card can draw: real shapes near, blocks where a
 * tile is small, and no lighter copies. At the second the farthest pieces become blocks before the near ones lose
 * their shape (a floor close by looks crumpled).
 */
const AUTO: readonly PlanBudgets[] = [
  {
    ...DEFAULT_BUDGETS,
    maxTriangles: 500_000,
    maxDrawCalls: 1_500,
    shapesPx: 7,
    errorPx: 0,
    maxErrorPx: 0,
  },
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
/** Past this a step up is not even tried: its frames could take three times as long. */
const TRY_MS = 40;
/** Frames measured before deciding, or fewer once they took this long together (a very slow card is known soon) ... */
const FRAMES = 16;
const FEW_FRAMES = 3;
const LONG_MS = 600;
/** ... or once they are this quick: a good card is at its best within half a second. */
const QUICK_FRAMES = 8;
export const QUICK_MS = 8;
/** Clearly less: at most this share of the other. */
const LESS = 0.8;

interface Frame {
  ms: number;
  triangles: number;
}

/**
 * Automatic's budget. It climbs a step at a time while the frames stay quick, and goes down when they get slow (their
 * time is that of the quicker quarter, so that a few slow ones say nothing). A step that was too slow is not gone back
 * to while the view is open, so the detail cannot swing to and fro. Where more triangles make a slow frame no slower,
 * or fewer no faster, it is the pixels that take the time, and the step with more is kept.
 */
export class AutoDetail {
  step = 0;
  /** The most this card can draw is found, for the views seen so far. */
  settled = false;
  private ceiling = AUTO.length - 1;
  private frames: Frame[] = [];
  private total = 0;
  /** The step the last one was taken from, and its frame, until this step's own is known. */
  private from: (Frame & { step: number }) | null = null;
  /** A view of this many triangles was no slower than one of fewer: no step down for one with about as many. */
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
    const is = [...this.frames].sort((a, b) => a.ms - b.ms)[Math.floor(n / 4)] ?? { ms, triangles };
    const known = n >= FRAMES || (n >= FEW_FRAMES && this.total >= LONG_MS);
    if (!known && (n < QUICK_FRAMES || is.ms > QUICK_MS)) return;
    const from = this.from;
    const slow = is.ms > SLOW_MS;
    this.go(step, null);
    this.settled = false;
    if (slow && from && from.step < step) {
      if (from.ms < is.ms * LESS) {
        this.stay(from.step);
        return;
      }
      this.helpless = is.triangles;
    } else if (slow && from && is.triangles < from.triangles * LESS && is.ms > from.ms * LESS) {
      this.helpless = from.triangles;
      this.stay(from.step);
      return;
    }
    if (slow && step > 0 && is.triangles * LESS > this.helpless) {
      this.ceiling = step - 1;
      this.go(step - 1, { ...is, step });
    } else if (step < this.ceiling && is.ms <= TRY_MS) this.go(step + 1, { ...is, step });
    else this.settled = true;
  }

  private go(step: number, from: AutoDetail["from"]): void {
    this.step = step;
    this.from = from;
    this.frames = [];
    this.total = 0;
  }

  /** Back to a step, for good. */
  private stay(step: number): void {
    this.go(step, null);
    this.ceiling = step;
    this.settled = true;
  }
}

export function budgetsFor(detail: View3dDetail, auto: AutoDetail): PlanBudgets {
  return detail === "auto" ? auto.budgets : CHOSEN[detail];
}
