/**
 * Kind words stay out of the general code (owner, generator 8: "make sure that the lesson we take from the ship is
 * generalized and not just ship"). The measured piece facts, the kit table, the joint closer, the seam and connection
 * checks and the data they read are stated over things every build has (surfaces, members, joints, spans, kits), never
 * over a kind of thing: so no word naming a kind of build (ship, hull, house, tower, car and the like, as a word of an
 * identifier, a string or a comment) appears in the files GUARDED lists. Existing makers and model-facing example
 * lines are not guarded: they are allowed to know what they make. A reasoned exception goes in kindWords.allow.json
 * (file, word, one-line reason); an exception that no longer matches anything fails, so the list stays true.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../../../../", import.meta.url));

/** The kind words (singular; plurals are caught too). Extend the list; do not shorten it without a reason. */
const KIND_WORDS: readonly string[] = [
  "ship",
  "hull",
  "bow",
  "stern",
  "mast",
  "spar",
  "sail",
  "boat",
  "vessel",
  "keel",
  "house",
  "tower",
  "castle",
  "car",
  "truck",
  "tank",
  "wagon",
  "cart",
];

/**
 * The general code from generator 8 on: files, and patterns (relative to the repository root, "/"-separated) that
 * cover files still to come. A listed file must exist (a rename must move its guard with it).
 */
const GUARDED_FILES: readonly string[] = [
  "packages/scene3d/src/geom/samples.ts",
  "packages/scene3d/src/geom/pieceShape.ts",
  "packages/scene3d/src/geom/kitJoints.ts",
  "packages/scene3d/src/geom/triangleDistance.ts",
  "packages/scene3d/src/geom/principalAxes.ts",
  "packages/scene3d/src/geom/gameGrid.ts",
  "packages/scene3d/src/checks/seams.ts",
  "packages/scene3d/src/checks/connection.ts",
  "packages/scene3d/src/checks/jointsMeasure.ts",
  "packages/scene3d/test/joints.test.ts",
  "packages/scene3d/test/jointScene.ts",
  "packages/scene3d/test/roles.test.ts",
  "packages/render-cli/src/intent.ts",
  "packages/scene3d/src/checks/jointsDeclared.ts",
  "packages/scene3d/src/checks/support.ts",
  "packages/scene3d/src/checks/util.ts",
  "packages/scene3d/src/checks/types.ts",
  "packages/scene3d/src/source/factsFile.ts",
  "packages/core/src/catalog/pieceWords.ts",
  "packages/core/src/palette/pieceShape.ts",
  "packages/core/src/palette/kits.ts",
  "packages/core/src/palette/silhouette.ts",
  "packages/render-cli/src/facts.ts",
  "packages/render-cli/src/kits.ts",
  "apps/desktop/src/main/services/meshes/factsStore.ts",
  // the piece search (find_pieces): what a piece is good for is read from its words and measures, never a kind
  "packages/core/src/agent/pieceIndex.ts",
  "packages/core/src/agent/toolRun/findPieces.ts",
  "apps/desktop/src/main/services/meshes/pieceIndexStore.ts",
  // a member on one axis, the game's grid net, the roles a build declares, the thing a piece belongs to
  "packages/core/src/arrange/member.ts",
  "packages/core/src/compile/realize/tileGrid.ts",
  "packages/core/src/compile/pieceRoles.ts",
];
const GUARDED_PATTERNS: readonly RegExp[] = [
  // the joint closer and the assembly operators (generator 8)
  /^packages\/core\/src\/arrange\/(joints|assembly|operators)[^/]*\.ts$/,
  // the seam and connection checks, in the scene and in core verify
  /^packages\/scene3d\/src\/checks\/(seams?|connection|joints?)[^/]*\.ts$/,
  /^packages\/core\/src\/compile\/verify\/(seams?|connection|joints?)[^/]*\.ts$/,
];

interface Allowed {
  file: string;
  word: string;
  reason: string;
}
const ALLOWED: readonly Allowed[] = JSON.parse(
  readFileSync(fileURLToPath(new URL("./kindWords.allow.json", import.meta.url)), "utf8"),
) as Allowed[];

/** The words of a text: runs of letters, camelCase split, lower case. */
function wordsOf(text: string): string[] {
  return text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z]+/)
    .filter((w) => w.length > 0)
    .map((w) => w.toLowerCase());
}

/** The kind word a word is (itself or its plural), or null. */
function kindWordOf(word: string): string | null {
  for (const k of KIND_WORDS) if (word === k || word === `${k}s` || word === `${k}es`) return k;
  return null;
}

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.name === "node_modules" || e.name.startsWith(".")
      ? []
      : e.isDirectory()
        ? files(join(dir, e.name))
        : e.name.endsWith(".ts") && !e.name.endsWith(".test.ts")
          ? [join(dir, e.name)]
          : [],
  );
}

const guarded = (): string[] => {
  const matched = ["packages", "apps"]
    .flatMap((d) => files(join(ROOT, d)))
    .map((f) => relative(ROOT, f).split("\\").join("/"))
    .filter((f) => GUARDED_PATTERNS.some((p) => p.test(f)));
  return [...new Set([...GUARDED_FILES, ...matched])].sort();
};

describe("kind words in the general code", () => {
  it("every guarded file exists", () => {
    expect(GUARDED_FILES.filter((f) => !existsSync(join(ROOT, f)))).toEqual([]);
  });

  it("no guarded file names a kind of build (unless kindWords.allow.json gives the reason)", () => {
    const hits: string[] = [];
    for (const f of guarded()) {
      const lines = readFileSync(join(ROOT, f), "utf8").split("\n");
      lines.forEach((line, i) => {
        for (const w of wordsOf(line)) {
          const k = kindWordOf(w);
          if (k && !ALLOWED.some((a) => a.file === f && a.word === k))
            hits.push(`${f}:${String(i + 1)}: "${w}"`);
        }
      });
    }
    expect(
      hits,
      "state the rule over what every build has (a surface, a member, a joint, a span, a kit), not over a kind of thing; a reasoned exception goes in kindWords.allow.json",
    ).toEqual([]);
  });

  it("every allowed exception has a reason and still matches its file", () => {
    for (const a of ALLOWED) {
      expect(a.reason.trim().length, `${a.file} ${a.word}`).toBeGreaterThan(10);
      expect(KIND_WORDS, a.word).toContain(a.word);
      const text = existsSync(join(ROOT, a.file)) ? readFileSync(join(ROOT, a.file), "utf8") : "";
      expect(
        wordsOf(text).some((w) => kindWordOf(w) === a.word),
        `${a.file} no longer names "${a.word}": drop the exception`,
      ).toBe(true);
    }
  });

  it("catches a kind word in an identifier, a string or a comment, and leaves words that only contain one", () => {
    const code =
      'const hullCourses = 2; // the stern joint\nconst s = "towers";\nconst elbow = carrier + scart;';
    expect(wordsOf(code).flatMap((w) => kindWordOf(w) ?? [])).toEqual(["hull", "stern", "tower"]);
  });
});
