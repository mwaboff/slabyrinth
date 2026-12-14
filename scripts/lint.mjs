/**
 * `npm run lint`: ESLint over the whole repository with its one config, in one process per group of TypeScript
 * projects, one group after another. Typed linting builds a TypeScript program for each tsconfig a linted file belongs
 * to (the project service), and a process never releases one: `eslint .` held all of them at once (about 15, most
 * holding core's sources through their project references) and needed about 4 GB live, the default heap's limit. A
 * group's process ends, and its programs with it, before the next starts. Every file is linted exactly as by
 * `eslint .` (the same config, the same project for each file): the last group is everything the others leave.
 * Arguments are passed to every run (`npm run lint -- --fix`); the exit code is the worst of them.
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

// (the package exports its API only: its command line is beside it)
const eslint = join(dirname(createRequire(import.meta.url).resolve("eslint")), "../bin/eslint.js");

/** The groups but the last, each a directory and what of it a group before or after it lints. */
const GROUPS = [
  { dir: "packages/core/src", leave: [] },
  { dir: "packages/core", leave: ["packages/core/src/**"] },
  { dir: "apps/desktop/src/renderer", leave: [] },
  { dir: "apps/desktop", leave: ["apps/desktop/src/renderer/**"] },
];

const runs = [
  ...GROUPS.map((g) => [g.dir, ...g.leave.flatMap((p) => ["--ignore-pattern", p])]),
  // everything else: the repository less every group's directory
  [".", ...GROUPS.flatMap((g) => ["--ignore-pattern", `${g.dir}/**`])],
];

let status = 0;
for (const args of runs) {
  const run = spawnSync(process.execPath, [eslint, ...args, ...process.argv.slice(2)], { stdio: "inherit" });
  status = Math.max(status, run.status ?? 1);
}
process.exit(status);
