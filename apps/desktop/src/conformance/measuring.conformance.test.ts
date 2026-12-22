/**
 * The measuring pass's sentences: the renderer's fake says them word for word as main does, and the chat's measuring
 * line recognises main's own words (an edit of main's sentence that the line no longer reads fails here, not in the
 * GM's chat, where the line would silently stop showing).
 */
import { describe, expect, it } from "vitest";
import { measuredWords, measuringWords } from "../main/services/meshes/meshWords";
import {
  FAKE_JOINED,
  FAKE_MEASURED,
  MEASURED_MESSAGE,
  measuringMessage,
} from "../renderer/bridge/fake/handlers/view3d";
import { measuringLine } from "../renderer/features/chat/measuring";

const steps = [
  { phase: "reading", unit: 3, units: 40 },
  { phase: "measuring", unit: 9, units: 9 },
] as const;

describe("the measuring pass's sentence", () => {
  it("is the same in main and the fake, and the chat's line reads main's", () => {
    for (const p of steps) {
      const said = measuringWords({ ...p });
      expect(measuringMessage({ ...p })).toBe(said);
      expect(measuringLine({ state: "reading", message: said })?.lead).toBe(
        `Measuring TaleSpire's pieces: ${p.phase}, part ${String(p.unit)} of ${String(p.units)}.`,
      );
    }
    expect(MEASURED_MESSAGE).toBe(measuredWords({ pieces: FAKE_MEASURED, joined: FAKE_JOINED, unread: 0 }));
  });

  it("says how the pass ended in two sentences, which the window's toast shows as its lead and its body", () => {
    const ends = [0, 1, 1200].flatMap((pieces) =>
      [0, 1, 1200].flatMap((unread) => [0, 1].map((n) => ({ pieces, joined: Math.min(n, pieces), unread }))),
    );
    for (const end of ["failed" as const, ...ends.filter((e) => e.pieces + e.unread > 0)])
      expect(measuredWords(end).split(/(?<=\.) /)).toHaveLength(2);
    // the toast tells a failure by its first word
    expect(measuredWords("failed")).toMatch(/^Couldn't /);
    expect(measuredWords({ pieces: 1200, joined: 6, unread: 1 })).toBe(
      "Measured 1,200 new or changed pieces. Claude can now find them by their shape and colour, and 6 of them join the themes of new maps; 1 more could not be read.",
    );
    expect(measuredWords({ pieces: 1, joined: 1, unread: 0 })).toBe(
      "Measured 1 new or changed piece. Claude can now find it by its shape and colour, and it joins the themes of new maps.",
    );
    expect(measuredWords({ pieces: 0, joined: 0, unread: 1 })).toBe(
      "1 new or changed piece could not be read. Claude can find it only by name and size.",
    );
  });
});
