import { describe, expect, it } from "vitest";
import { THINKING_LINES } from "./thinkingLines";

/** How the app begins a line about something that really happens (activity.ts, core's progress labels). */
const REAL_WORK =
  /^(adding|browsing|building|checking|claude|drawing|furnishing|laying|looking|moving|placing|putting|reading|replying|retrying|revising|stopping|thinking|updating|waiting|working|writing)\b/i;

describe("the playful lines", () => {
  it("there are enough of them that a long thought does not repeat itself", () => {
    expect(THINKING_LINES.length).toBeGreaterThanOrEqual(25);
  });

  it.each(THINKING_LINES)("%s", (line) => {
    // (e2e/thinking.spec.ts measures that each fits its card in the real fonts)
    expect(line.length, "26 characters at most").toBeLessThanOrEqual(26);
    expect(line, "one … at the end, a capital at the start").toMatch(/^\p{Lu}[^.…]*[^.…\s]…$/u);
    expect(line.split(" ").length, "five words at most").toBeLessThanOrEqual(5);
    expect(line, "sounds like real work on the map").not.toMatch(REAL_WORK);
  });

  it("none is there twice", () => {
    expect(new Set(THINKING_LINES.map((l) => l.toLowerCase())).size).toBe(THINKING_LINES.length);
  });
});
