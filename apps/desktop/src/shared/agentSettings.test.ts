import { describe, expect, it } from "vitest";
import { settingsPatchSchema } from "./schemas/settings";
import { AGENT_DEFAULTS, turnLimits } from "./agentSettings";

describe("one message's limits under generator-8 texts", () => {
  it("are derived from the GM's change and picture settings while unset", () => {
    expect(turnLimits(null)).toEqual({
      mapRevisions: 4,
      assemblyRevisions: 16,
      pictures: 6,
      closeUps: 12,
      steps: 60,
    });
    const small = { agent: { maxRevisionsPerTurn: 2, view3d: true, maxPicturesPerTurn: 3 } };
    expect(turnLimits(small)).toEqual({
      mapRevisions: 2,
      assemblyRevisions: 8,
      pictures: 3,
      closeUps: 6,
      steps: 60,
    });
  });

  it("are the GM's own once set; no close-ups when 3D is off or no pictures are allowed", () => {
    const set = {
      agent: {
        maxRevisionsPerTurn: 4,
        view3d: true,
        maxPicturesPerTurn: 6,
        maxAssemblyRevisionsPerTurn: 30,
        maxCloseUpsPerTurn: 20,
        maxStepsPerTurn: 80,
      },
    };
    expect(turnLimits(set)).toEqual({
      mapRevisions: 4,
      assemblyRevisions: 30,
      pictures: 6,
      closeUps: 20,
      steps: 80,
    });
    expect(turnLimits({ agent: { ...set.agent, view3d: false } }).closeUps).toBe(0);
    expect(turnLimits({ agent: { ...set.agent, view3d: false } }).pictures).toBe(0);
    expect(turnLimits({ agent: { ...set.agent, maxPicturesPerTurn: 0 } }).closeUps).toBe(0);
  });

  it("settings take each limit only inside its signed range", () => {
    // (the group is always sent whole)
    const ok = (agent: Record<string, number>): boolean =>
      settingsPatchSchema.safeParse({ agent: { ...AGENT_DEFAULTS, ...agent } }).success;
    expect(ok({ maxAssemblyRevisionsPerTurn: 40, maxCloseUpsPerTurn: 24, maxStepsPerTurn: 24 })).toBe(true);
    expect(ok({ maxAssemblyRevisionsPerTurn: 41 })).toBe(false);
    expect(ok({ maxCloseUpsPerTurn: 25 })).toBe(false);
    expect(ok({ maxStepsPerTurn: 23 })).toBe(false);
    expect(ok({ maxStepsPerTurn: 81 })).toBe(false);
  });
});
