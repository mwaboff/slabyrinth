/**
 * Which budget a version spends (plan/assemblyChanges.ts): only a change of assemblies, their placements or what the
 * app writes for them, and nothing else, is an assembly change; a version that changes nothing is a map change, as is
 * any version of a conversation without the two budgets. And which assembly a close-up shows (agent/budgets.ts).
 */
import { describe, expect, it } from "vitest";
import type { MapPlan } from "../../../src/contracts/plan";
import { assemblyOnlyChange, changedDesigns, versionBudget } from "../../../src/plan/assemblyChanges";
import { closeUpAssembly } from "../../../src/agent/budgets";
import { loadPlan } from "../../fixtures";

const base = (): MapPlan => loadPlan("assembly-ground");
const edit = (f: (p: MapPlan) => void): MapPlan => {
  const p = base();
  f(p);
  return p;
};

describe("the budget a version spends", () => {
  it("a placement moved, a design changed, or only the piece and kit snapshots: assembly changes", () => {
    const moved = edit((p) => {
      const s = p.levels[0]?.stamps?.[0];
      if (s) s.at = [6, 6];
    });
    expect(assemblyOnlyChange(base(), moved)).toBe(true);
    const redesigned = edit((p) => {
      const a = p.assemblies?.[0];
      if (a) a.notes = "taller";
    });
    expect(assemblyOnlyChange(base(), redesigned)).toBe(true);
    const snapshots = edit((p) => {
      p.pieces = {};
    });
    expect(assemblyOnlyChange(base(), snapshots)).toBe(true);
  });

  it("a version that changes the map too, or nothing at all, or the first plan: map changes", () => {
    const both = edit((p) => {
      p.title = "Another yard";
      const s = p.levels[0]?.stamps?.[0];
      if (s) s.at = [6, 6];
    });
    expect(assemblyOnlyChange(base(), both)).toBe(false);
    expect(assemblyOnlyChange(base(), base())).toBe(false);
    expect(assemblyOnlyChange(null, base())).toBe(false);
  });

  it("only a conversation with the two budgets spends the assembly budget", () => {
    const moved = edit((p) => {
      const s = p.levels[0]?.stamps?.[0];
      if (s) s.at = [6, 6];
    });
    expect(versionBudget(true, base(), moved)).toBe("assembly");
    expect(versionBudget(false, base(), moved)).toBe("map");
    expect(versionBudget(true, base(), base())).toBe("map");
  });

  it("the designs a version adds or changes, not the placements it moves", () => {
    const moved = edit((p) => {
      const s = p.levels[0]?.stamps?.[0];
      if (s) s.at = [6, 6];
    });
    expect(changedDesigns(base(), moved)).toEqual([]);
    const redesigned = edit((p) => {
      const a = p.assemblies?.[0];
      if (a) a.notes = "taller";
    });
    expect(changedDesigns(base(), redesigned)).toEqual(["shelter"]);
    expect(changedDesigns(null, base())).toEqual(["shelter"]);
  });
});

describe("the assembly a close-up shows", () => {
  it("a placement's assembly, a design by its id, and nothing for any other view", () => {
    expect(closeUpAssembly(base(), "close:shelter_west")).toBe("shelter");
    expect(closeUpAssembly(base(), "design:shelter")).toBe("shelter");
    expect(closeUpAssembly(base(), "close:nowhere")).toBeNull();
    expect(closeUpAssembly(base(), "overview")).toBeNull();
    expect(closeUpAssembly(base(), "front:shelter_west")).toBeNull();
  });
});
