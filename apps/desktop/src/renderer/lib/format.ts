/** Small pure formatting helpers shared across the UI (and the fake bridge). */
import type { Cost, Usage } from "../../main/agent/provider/types";

/** Ruler column letters: 0 → A, 25 → Z, 26 → AA. */
export function colLetters(i: number): string {
  let n = Math.max(0, Math.floor(i));
  let s = "";
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

/** Square reference like "H12" (column letters + 1-based row) in level-local coordinates. */
export function cellName(lx: number, ly: number): string {
  return `${colLetters(lx)}${ly + 1}`;
}

export const FEET_PER_SQ = 5;

export function sqSize(w: number, h: number): string {
  return `${w}×${h} sq (${w * FEET_PER_SQ}×${h * FEET_PER_SQ} ft)`;
}

export function ftSize(w: number, h: number): string {
  return `${w * FEET_PER_SQ}×${h * FEET_PER_SQ} ft`;
}

/** Dollars; a counted amount that would round to nothing says so instead of $0.00. */
export function money(usd: number, digits = 2): string {
  if (usd > 0 && usd < 0.005) return "< $0.01";
  return `$${usd.toFixed(digits)}`;
}

export function tokens(n: number): string {
  if (n < 1000) return `${n} tok`;
  return `${Math.round(n / 1000)}k tok`;
}

/** Every token of a usage record, however it was priced. */
export function allTokens(u: Usage): number {
  return u.inputTokens + u.outputTokens + u.cacheReadTokens + u.cacheWriteTokens;
}

/**
 * What was spent, from the counted cost and tokens. No cost with tokens used means the model has no known price: the
 * tokens are shown and nothing stands in for the money (never $0.00).
 */
export function spentText(cost: Cost | null | undefined, usage: Usage): string {
  if (cost) return money(cost.amount);
  const n = allTokens(usage);
  return n > 0 ? `${tokens(n)} · cost not counted` : money(0);
}

/** Where the spending figures come from, said wherever they are summed up. */
export const SPENDING_NOTE =
  "Counted from the tokens each reply used, at Anthropic's published prices. A reply you stop or that fails can " +
  "be counted low. Models with no known price aren't counted.";

export function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function clock(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function relativeTime(iso: string, now = Date.now()): string {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const m = Math.round(diff / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return "yesterday";
  if (d < 7) return `${d} days ago`;
  const w = Math.round(d / 7);
  if (w === 1) return "last week";
  if (d < 30) return `${w} weeks ago`;
  const mo = Math.round(d / 30);
  return mo <= 1 ? "last month" : `${mo} months ago`;
}

export function kb(bytes: number): string {
  return (bytes / 1024).toFixed(1);
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function greeting(date = new Date()): string {
  const h = date.getHours();
  if (h < 5) return "Good evening.";
  if (h < 12) return "Good morning.";
  if (h < 18) return "Good afternoon.";
  return "Good evening.";
}

/**
 * Pre-build slab count from `compile:estimate`, always worded as an estimate: the estimate has no real gzip and may
 * over-count by one near the 30,720-byte limit (decisions.md, contract rulings).
 */
export function slabEstimate(n: number): string {
  return n <= 1 ? "about one slab" : `about ${n} slab parts`;
}
