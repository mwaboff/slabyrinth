/**
 * How often a thought's events go on to the window. A provider may send many a second; the window needs to know that
 * the thought started, that it is still going on (once a second), and its latest title (a burst shows its last one).
 */
export const STILL_THINKING_MS = 1000;
export const TITLE_MS = 250;

export class ThinkingPace {
  private sentAt = -Infinity;
  private titleSentAt = -Infinity;
  private title: string | undefined;

  /** What to send for a thinking event that came at `now` (ms, any clock that only goes forward); null = nothing. */
  next(title: string | undefined, now: number): { title?: string } | null {
    if (title !== undefined) this.title = title;
    if (this.title !== undefined && now - this.titleSentAt >= TITLE_MS) {
      const latest = this.title;
      this.title = undefined;
      this.titleSentAt = this.sentAt = now;
      return { title: latest };
    }
    if (now - this.sentAt < STILL_THINKING_MS) return null;
    this.sentAt = now;
    return {};
  }

  /** The thought ended (text or a tool call came): the next thinking event starts a new one and is sent at once. */
  ended(): void {
    this.sentAt = -Infinity;
    this.title = undefined;
  }
}
