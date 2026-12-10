/**
 * The measuring pass's sentence: the renderer's fake says it word for word as main does, and the chat's measuring line
 * recognises main's own words (an edit of main's sentence that the line no longer reads fails here, not in the GM's
 * chat, where the line would silently stop showing).
 */
import { describe, expect, it } from "vitest";
import { measuringWords } from "../main/services/meshes/meshService";
import { measuringMessage } from "../renderer/bridge/fake/handlers/view3d";
import { measuringLine } from "../renderer/features/chat/measuring";

const steps = [
  { phase: "reading", unit: 0, units: 0 },
  { phase: "reading", unit: 3, units: 40 },
  { phase: "measuring", unit: 9, units: 9 },
] as const;

describe("the measuring pass's sentence", () => {
  it("is the same in main and the fake, and the chat's line reads main's", () => {
    for (const p of steps) {
      const said = measuringWords({ ...p });
      expect(measuringMessage({ ...p })).toBe(said);
      expect(measuringLine({ state: "reading", message: said })?.lead).toBe(
        `Measuring TaleSpire's pieces: ${p.units === 0 ? "starting" : `${p.phase}, part ${String(p.unit)} of ${String(p.units)}`}.`,
      );
    }
  });
});
