/**
 * The scene checks on six stored scenes with no intent file: what they find (codes, severities and counts, the joint
 * checks on) is pinned in storedSceneChecks.json, recorded from a run with the game's meshes. A test never reads the
 * game install, so this one compares a run's index.json that you made yourself:
 *
 *   npm run render -- 3d --fixture <the six, as in the json> --generator 7 --check --check-pictures 0
 *     --shots overview --max-shots 1 --out <folder>
 *   SLABYRINTH_STORED_RUN=<folder>/index.json npm test -- storedScenes
 *
 * With SLABYRINTH_STORED_RUN_RECORD=1 as well it writes the json from the run instead (a deliberate change: say why in
 * the commit). Without SLABYRINTH_STORED_RUN the comparison is skipped (CI has no install); the json's scenes are
 * still checked to be stored fixtures.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { fixtureNames } from "../src/inputs";

interface SceneSummary {
  input: string;
  generator: number | null;
  seed: number | null;
  findings: Record<string, number>;
}

interface Pinned {
  note: string;
  scenes: SceneSummary[];
}

const PINNED = fileURLToPath(new URL("./storedSceneChecks.json", import.meta.url));
const RUN = process.env["SLABYRINTH_STORED_RUN"];
const RECORD = process.env["SLABYRINTH_STORED_RUN_RECORD"] === "1";

interface RunRecord {
  input: string;
  plan?: { seed: number; generator: number };
  checks?: { findings: Array<{ code: string; severity: string }>; declarations?: unknown };
}

/** A run's renders as summaries: per scene, how many findings of each code and severity. */
function summarise(index: { renders: RunRecord[] }): SceneSummary[] {
  return index.renders.map((r) => {
    const counts = new Map<string, number>();
    for (const f of r.checks?.findings ?? []) {
      const k = `${f.code} ${f.severity}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return {
      input: r.input,
      generator: r.plan?.generator ?? null,
      seed: r.plan?.seed ?? null,
      findings: Object.fromEntries([...counts].sort((a, b) => a[0].localeCompare(b[0], "en"))),
    };
  });
}

const pinned = JSON.parse(readFileSync(PINNED, "utf8")) as Pinned;

describe("the scene checks on the stored scenes, no intent file", () => {
  it("pins six stored fixtures", () => {
    const names = new Set(fixtureNames());
    expect(pinned.scenes.map((s) => s.input).filter((n) => !names.has(n))).toEqual([]);
    expect(pinned.scenes).toHaveLength(6);
  });

  it.skipIf(RUN === undefined)(
    "a run with the game's meshes finds what is pinned (skipped unless SLABYRINTH_STORED_RUN names its index.json)",
    () => {
      const path = RUN ?? "";
      expect(existsSync(path), path).toBe(true);
      const index = JSON.parse(readFileSync(path, "utf8")) as { renders: RunRecord[]; meshSource?: string };
      // with no intent file a run reports nothing on declarations
      expect(index.renders.filter((r) => r.checks?.declarations !== undefined)).toEqual([]);
      const got = summarise(index);
      if (RECORD) {
        writeFileSync(PINNED, JSON.stringify({ note: pinned.note, scenes: got }, null, 2) + "\n");
        return;
      }
      expect(got).toEqual(pinned.scenes);
    },
  );
});
