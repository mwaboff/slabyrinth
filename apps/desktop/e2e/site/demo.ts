/**
 * The maps the landing page shows (../site.capture.ts): maps Claude built from a GM's words, and one of our own fixture
 * plans. Never a user's map, never a community design. No reply uses tokens, so the app has no spending to show.
 *
 * Each map is a file beside this one. To show another build, put its files here (scripts/site-capture/build-folder.ts
 * --page writes them from the session that made it) and turn the camera to it:
 *  - <map>.slabyrinth: the project, with its real conversation, versions and times;
 *  - <map>.json: the plan alone, enough for a picture without the chat, and used when there is no project;
 *  - carnival-session.json: the first steps of the carnival's session, played again at their own pace.
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { thought } from "../../src/main/agent/testing/thoughts";

type Json = Record<string, unknown>;
const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
const read = (p: string): unknown => JSON.parse(readFileSync(here(p), "utf8"));

/** Where a map is kept: as a project (with its chat), else as a plan. */
export function mapFile(map: string): { file: string; project: boolean } {
  const file = here(`./${map}.slabyrinth`);
  return existsSync(file) ? { file, project: true } : { file: here(`./${map}.json`), project: false };
}

const say = (text: string) => ({ type: "text", text });
const call = (callId: string, name: string, input: unknown) => ({ type: "tool_call", callId, name, input });
const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
const reply = (stream: ReturnType<typeof thought>, ...parts: unknown[]) => ({
  kind: "reply",
  usage,
  stream,
  parts,
});

// ───────────── the carnival's session ─────────────

export const CARNIVAL_NAME = "The Last Night Carnival";

/**
 * What Claude called, word for word, and the seconds from the step before to this one, up to version `versions`; then
 * what it was at `next` (a session keeps no thoughts: these are the words of the version it became).
 */
export const SESSION = read("./carnival-session.json") as {
  /** The GM's sentence, word for word (it is on the page too). */
  ask: string;
  /** The plan's seed: the app drew it then, and a script has to name it. */
  seed: number;
  versions: number;
  next: { words: string; seconds: number };
  steps: Array<{ seconds: number; say?: string; calls: Array<{ tool: string; input: Json }> }>;
};
const seeded = (input: Json): Json =>
  input["plan"] === undefined
    ? input
    : { ...input, plan: { ...(input["plan"] as Json), seed: SESSION.seed } };
export const SESSION_STEPS = [
  ...SESSION.steps.map((s, i) =>
    reply(
      thought(s.seconds * 1000),
      ...(s.say === undefined ? [] : [say(s.say)]),
      ...s.calls.map((c, k) => call(`s${String(i)}_${String(k)}`, c.tool, seeded(c.input))),
    ),
  ),
  reply(thought(SESSION.next.words, SESSION.next.seconds * 1000), say("(the picture is taken before this)")),
];

// ───────────── the dungeon ─────────────

/** As Claude writes a plan: without what the app adds itself. */
const authored = (plan: Json): Json =>
  Object.fromEntries(Object.entries(plan).filter(([k]) => !["schema", "generator", "id"].includes(k)));
const keep = read("../../../../packages/core/test/fixtures/plans/keep-dungeon-v8.json") as Json & {
  levels: Array<{ name: string }>;
};

/**
 * Our fixture, made at once in one version, so no picture may show how long that took. As soon as dungeon.slabyrinth is
 * here, the pictures are of that map and its own conversation instead.
 */
export const DUNGEON = {
  name: "Under the Old Keep",
  ask: "A dungeon under a ruined keep. The floor of the great hall has fallen into the crypt below, and there's a hidden shrine under the cells.",
  steps: [
    reply(
      thought(),
      call("v1", "create_plan", {
        replace: false,
        summary: "First draft",
        changes: [`${String(keep.levels.length)} levels: ${keep.levels.map((l) => l.name).join(", ")}`],
        plan: authored(keep),
      }),
    ),
    reply(
      thought(),
      say(
        "Three levels under the keep. The hall's floor lies in the crypt, so your players can look down into it before they find the stairs. A ladder under the straw in Cell D leads to the shrine.",
      ),
    ),
  ],
};

// ───────────── the other places ─────────────

/** Pictures of a map alone, and where its camera stands. */
export const PLACES = [
  {
    map: "christmas-market",
    picture: "place-market",
    view: { bearing: 220, elevation: 28, near: 0.5 },
  },
  { map: "ship", picture: "place-ship", view: { bearing: 130, elevation: 24, near: 0.5 } },
];

/** One question to the piece search: the app then measures the game's pieces, once (it keeps what it measured). */
export const MEASURE_STEPS = [
  reply(thought(), call("f", "find_pieces", { words: "beam", kind: "prop" })),
  reply(thought(), say("Found them.")),
];
