/**
 * The measuring pass's sentences: the renderer's fake says them word for word as main does, and the chat's measuring
 * line recognises main's own words (an edit of main's sentence that the line no longer reads fails here, not in the
 * GM's chat, where the line would silently stop showing).
 */
import { describe, expect, it } from "vitest";
import { measuredWords, measuringWords } from "../main/services/meshes/meshWords";
import { FAKE_MEASURED, MEASURED_MESSAGE, measuringMessage } from "../renderer/bridge/fake/handlers/view3d";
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
    expect(MEASURED_MESSAGE).toBe(measuredWords({ pieces: FAKE_MEASURED }));
  });

  it("says how the pass ended in two sentences, which the window's toast shows as its lead and its body", () => {
    for (const end of ["failed", { pieces: 1 }, { pieces: 1200 }] as const)
      expect(measuredWords(end).split(/(?<=\.) /)).toHaveLength(2);
    // the toast tells a failure by its first word
    expect(measuredWords("failed")).toMatch(/^Couldn't /);
    expect(measuredWords({ pieces: 1200 })).toMatch(/^Measured 1,200 new or changed pieces\. /);
  });
});
