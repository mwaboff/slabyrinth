/**
 * The sentence of a "retrying" notice while main waits before it asks Claude again. Main writes it and the window reads
 * the reason and the seconds back to count them down; both live here so the words can't drift apart.
 */
export interface RetryWait {
  /** "Connection lost", "Anthropic is busy" or "Too many requests in a short time". */
  why: string;
  seconds: number;
}

export const retryNotice = (w: RetryWait): string => `${w.why} — retrying in ${String(w.seconds)}s.`;

/** null: a retrying notice that names no wait ("trying again in smaller pieces"). */
export function readRetryNotice(text: string): RetryWait | null {
  const m = /^(.+) — retrying in (\d+)s\.$/.exec(text);
  return m?.[1] !== undefined ? { why: m[1], seconds: Number(m[2]) } : null;
}
