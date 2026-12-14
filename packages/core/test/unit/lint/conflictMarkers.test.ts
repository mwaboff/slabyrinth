/**
 * No merge conflict markers in the repository's tracked text (a merge once committed them into docs/decisions.md, and
 * no other check reads markdown). A file fails on a line that starts `<<<<<<< ` or `>>>>>>> `, or a line that is
 * exactly `=======` between the two; a `=======` line anywhere else (a markdown heading's underline) is content. One
 * pass over what `git ls-files` lists, text files only.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../../../../", import.meta.url));

/** The text files read (by extension, lower case). */
const TEXT = /\.(md|ts|tsx|js|mjs|cjs|json|yml|yaml|txt|css|html|snap)$/i;

const OURS = `${"<".repeat(7)} `;
const THEIRS = `${">".repeat(7)} `;
const MIDDLE = "=".repeat(7);

/** The lines (1-based) of `text` that are conflict markers. */
export function conflictMarkers(text: string): number[] {
  const lines = text.split(/\r?\n/);
  const out: number[] = [];
  let open = -1;
  let middle: number[] = [];
  lines.forEach((l, i) => {
    if (l.startsWith(OURS)) {
      out.push(i + 1);
      open = i;
      middle = [];
    } else if (l.startsWith(THEIRS)) {
      out.push(i + 1);
      // (a middle line counts only between the two ends)
      if (open >= 0) out.push(...middle);
      open = -1;
      middle = [];
    } else if (l === MIDDLE && open >= 0) middle.push(i + 1);
  });
  return out.sort((a, b) => a - b);
}

describe("merge conflict markers", () => {
  it("tell a planted conflict from a markdown heading's underline", () => {
    const planted = ["# Notes", `${OURS}HEAD`, "ours", MIDDLE, "theirs", `${THEIRS}origin/next`, ""].join(
      "\n",
    );
    expect(conflictMarkers(planted)).toEqual([2, 4, 6]);
    expect(conflictMarkers(["Title", MIDDLE, "", "text"].join("\n"))).toEqual([]);
    // (one end alone is still a marker; a middle line without both ends is not)
    expect(conflictMarkers(`a\n${THEIRS}origin/next\n`)).toEqual([2]);
    expect(conflictMarkers(`a\n${MIDDLE}\n${OURS}HEAD\n`)).toEqual([3]);
    // (files with Windows line ends too)
    expect(conflictMarkers(["x", `${OURS}HEAD`, "y", MIDDLE, `${THEIRS}b`].join("\r\n"))).toEqual([2, 4, 5]);
  });

  // (outside a git checkout, a source archive, there are no tracked files to read: skipped, said by its name)
  it.skipIf(!existsSync(join(ROOT, ".git")))(
    "no tracked text file holds one (skipped outside a git checkout)",
    () => {
      const files = execFileSync("git", ["ls-files", "-z"], {
        cwd: ROOT,
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
      })
        .split("\0")
        .filter((f) => f !== "" && TEXT.test(f));
      expect(files.length).toBeGreaterThan(100);
      const found: string[] = [];
      for (const f of files) {
        const path = join(ROOT, f);
        if (!existsSync(path)) continue;
        const text = readFileSync(path, "utf8");
        // (most files hold no marker character run at all)
        if (!text.includes(OURS) && !text.includes(THEIRS)) continue;
        for (const line of conflictMarkers(text)) found.push(`${f}:${String(line)}`);
      }
      expect(found, "resolve the merge: a conflict marker was committed").toEqual([]);
    },
  );
});
