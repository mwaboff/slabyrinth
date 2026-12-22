import { describe, expect, it } from "vitest";
import { STILL_THINKING_MS, TITLE_MS, ThinkingPace } from "./thinkingPace";

describe("ThinkingPace", () => {
  it("sends the start of a thought at once, then a sign of life about once a second", () => {
    const pace = new ThinkingPace();
    // an event every 20 ms for three seconds
    const sent = Array.from({ length: 151 }, (_, i) => i * 20).filter(
      (t) => pace.next(undefined, t) !== null,
    );
    expect(sent).toEqual([0, STILL_THINKING_MS, 2 * STILL_THINKING_MS, 3 * STILL_THINKING_MS]);
  });

  it("sends a title at once, and only the last one of a burst", () => {
    const pace = new ThinkingPace();
    pace.next(undefined, 0);
    expect(pace.next("First", 10)).toEqual({ title: "First" });
    expect(pace.next("Second", 20)).toBeNull();
    expect(pace.next("Third", 30)).toBeNull();
    // the next event, whatever it is, carries the title that waited
    expect(pace.next(undefined, 10 + TITLE_MS)).toEqual({ title: "Third" });
    expect(pace.next(undefined, 20 + TITLE_MS)).toBeNull();
  });

  it("sends the start of the next thought at once, without a title of the last one", () => {
    const pace = new ThinkingPace();
    pace.next("First", 0);
    pace.next("Too soon", 10);
    pace.ended();
    expect(pace.next(undefined, 20)).toEqual({});
  });
});
