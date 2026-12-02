/**
 * The plan word reaches the build (generator 7, switch `composedObjects`): a level's `objects` are placed as sites by
 * resolvePlan itself, so the harbour written with the word builds exactly what the site stage builds from the same
 * objects given beside the plan; the decks and rooms aboard are areas the site stage adds (never plan levels of the
 * model's), and the pieces are the composed recipe's.
 */
import { describe, expect, it } from "vitest";
import type { MapPlan } from "../../../src/contracts/plan";
import { isObjectBody, objectOf } from "../../../src/objects";
import { loadPalettes } from "../../../src/palette";
import { STRUCTURE_ONLY, validatePlan } from "../../../src/plan";
import { resolvePlan } from "../../../src/resolve";
import { resolveWithObjects } from "../../../src/resolve/objectSite";
import { canonicalJson } from "../../../src/util/canonical";
import { harbourPlan, harbourSpecs } from "../../fixtures/harbour";

const cat = loadPalettes();

/** The harbour at generator 7 with its vessels written as the quay level's `objects`. */
function harbourWithWord(): MapPlan {
  const plan: MapPlan = { ...harbourPlan(), generator: 7 };
  const quay = plan.levels.find((l) => l.id === "quay");
  if (!quay) throw new Error("no quay");
  quay.objects = harbourSpecs(cat).map((s) => ({
    id: s.id,
    at: s.at,
    heading: s.heading,
    ...(s.boardFrom !== undefined ? { boardFrom: s.boardFrom } : {}),
    body: s.body,
    parts: s.parts,
  }));
  return plan;
}

describe("Level.objects is built (generator 7)", () => {
  it("validates: the preset writes only what the word accepts", () => {
    // (the harbour's own level and area share the id "quay", a fixture built in code that predates validation)
    const issues = validatePlan(harbourWithWord(), STRUCTURE_ONLY).issues;
    expect(issues.filter((i) => i.path?.includes("/objects"))).toEqual([]);
  });

  it("builds each object as a site: its pieces, decks and rooms, the same as the site stage given the objects", () => {
    const word = resolvePlan(harbourWithWord(), cat);
    const beside = resolveWithObjects({ ...harbourPlan(), generator: 7 }, harbourSpecs(cat), cat).resolved;
    // (the same levels and links; the issues differ only in words: the word's name the objects, not their site's ids)
    expect(canonicalJson(word.levels)).toBe(canonicalJson(beside.levels));
    expect(canonicalJson(word.links)).toBe(canonicalJson(beside.links));
    const bodies = word.levels.flatMap((l) => (l.arrangements ?? []).filter(isObjectBody));
    expect(new Set(bodies.map((a) => a.recipe))).toEqual(new Set(["object:composed"]));
    // (an instance of each object's own body, however its pieces were split among instances)
    expect(
      bodies.some((a) => objectOf(a.id) === "brig") && bodies.some((a) => objectOf(a.id) === "barge"),
    ).toBe(true);
    // the decks below and above are the site's levels, not the plan's: the plan still has its two
    expect(harbourWithWord().levels.map((l) => l.id)).toEqual(["harbour", "quay"]);
    // (the barge's hold half a tile under the brig's: its waterline on the brig's plane; its raised deck lifted back)
    expect(word.levels.map((l) => l.id)).toEqual([
      "harbour",
      "quay~below2",
      "quay~below",
      "quay",
      "quay~above",
    ]);
    const areas = word.levels.flatMap((l) => l.areas.map((a) => a.id));
    expect(areas).toEqual(expect.arrayContaining(["brig~~deck", "brig~~quarterdeck", "barge~~deck"]));
  });

  it("builds nothing for a plan with no objects (the plan resolves as before)", () => {
    const plain: MapPlan = { ...harbourPlan(), generator: 7 };
    const r = resolvePlan(plain, cat);
    expect(r.levels.flatMap((l) => (l.arrangements ?? []).filter(isObjectBody))).toEqual([]);
    expect(r.levels.map((l) => l.id)).toEqual(["harbour", "quay"]);
  });
});
