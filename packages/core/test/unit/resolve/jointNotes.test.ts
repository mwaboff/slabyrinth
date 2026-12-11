/**
 * The notes a composed object's build gives for the joints the closer closed by overlap or by a band of props: the
 * design's words (§1.6) and their hint, and no plan path for a part the maker named itself (only plan parts have one).
 */
import { describe, expect, it } from "vitest";
import { jointNotes } from "../../../src/objects/recipe";
import { unbuiltIssues } from "../../../src/resolve/objects";
import { loadPlan } from "../../fixtures";

describe("the notes of joints closed by overlap or by a band", () => {
  const notes = jointNotes({
    spans: [],
    overlapped: [{ lower: "hull", upper: "hull storeys", pieces: 3 }],
    bands: [{ lower: "hull storeys", upper: "hull", pieces: 6 }],
  });

  it("say the signed words with the hint that another kit may close it", () => {
    expect(notes.map((n) => n.built)).toEqual(["with an overlap", "with a band of props"]);
    expect(notes[0]?.why).toContain("closed by overlap");
    expect(notes[1]?.why).toContain("closed by a band of props");
    for (const n of notes) expect(n.hint).toMatch(/another kit/);
  });

  it("give a plan path only for a part of the plan, never /parts/-1 for a part the maker named", () => {
    const plan = loadPlan("round-ends-mooring-v1");
    const spec = plan.levels.flatMap((l) => l.objects ?? [])[0];
    if (!spec) throw new Error("no object");
    // "hull" is the plan's own part; "hull storeys" a part its maker named
    const issues = unbuiltIssues(plan, [{ spec: { ...spec, level: "jetty" }, built: { unbuilt: notes } }]);
    expect(issues).toHaveLength(2);
    const byPart = (p: string) => issues.find((i) => i.message.includes(`part "${p}"`));
    expect(byPart("hull storeys")?.path).toBeUndefined();
    expect(byPart("hull")?.path).toMatch(/\/parts\/0$/);
    for (const i of issues) {
      expect(i.path ?? "").not.toContain("-1");
      expect(i.hint).toMatch(/another kit/);
    }
  });
});
