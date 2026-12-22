/**
 * The maps the landing page shows (../site.capture.ts) and the replies that make them again in the app: a carnival
 * Claude Sonnet built from one sentence of a GM, and three of our own fixture plans. Never a user's map, never a
 * community design. The replies use no tokens, so the app has no spending to show.
 *
 * Times: only the versions picture shows any, and it plays the carnival's recorded session (carnival-session.json) step
 * by step, each as long as it took Claude then. The other maps are made at once from their plans, so no picture may show
 * how long that took.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { thought } from "../../src/main/agent/testing/thoughts";

type Json = Record<string, unknown>;
const read = (p: string): Json =>
  JSON.parse(readFileSync(fileURLToPath(new URL(p, import.meta.url)), "utf8")) as Json;

const say = (text: string) => ({ type: "text", text });
const call = (callId: string, name: string, input: unknown) => ({ type: "tool_call", callId, name, input });
const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
const reply = (stream: ReturnType<typeof thought>, ...parts: unknown[]) => ({
  kind: "reply",
  usage,
  stream,
  parts,
});

/** A plan as Claude writes it: without what the app adds itself. */
const authored = (plan: Json): Json =>
  Object.fromEntries(
    Object.entries(plan).filter(
      ([k]) => !["schema", "generator", "id", "assemblies", "pieces", "kits"].includes(k),
    ),
  );

// ───────────── the carnival ─────────────

export const CARNIVAL_NAME = "The Last Night Carnival";
/** The GM's sentence, word for word (it is on the page too). */
export const CARNIVAL_ASK =
  "An abandoned carnival at night with a big ferris wheel in the middle that the party has to climb. A few tents and stalls around it.";

/**
 * The first six steps of that session (Sonnet 5.6, Medium, 2026-12-22), word for word: what Claude called, and the
 * seconds from the step before to this one. The first version came after 167 s (its first draft was refused), the next
 * three in one step after 61 s more.
 */
const session = read("./carnival-session.json") as unknown as Array<{
  seconds: number;
  calls: Array<{ tool: string; input: Json }>;
}>;
/** A script's plan names its seed; the app chose this one then. */
const seeded = (input: Json): Json =>
  input["plan"] === undefined ? input : { ...input, plan: { ...(input["plan"] as Json), seed: 157364553 } };
export const SESSION_VERSIONS = 4;
/** What Claude was at next, 36 s long (the session kept no thoughts: these are the words of the version it became). */
export const SESSION_NEXT = "Adding tents, overgrowth and clutter";
export const SESSION_STEPS = [
  ...session.map((s, i) =>
    reply(
      thought(s.seconds * 1000),
      ...s.calls.map((c, k) => call(`s${String(i)}_${String(k)}`, c.tool, seeded(c.input))),
    ),
  ),
  reply(thought(SESSION_NEXT, 36_300), say("(the picture is taken before this)")),
];

/** The carnival as the session left it, after fourteen versions. */
const carnival = read("./carnival.json") as Json & {
  levels: Array<Json & { id: string; stamps: Array<{ id: string }> }>;
  assemblies: Array<{ id: string; pieces: Record<string, string> }>;
};

const design = (version: number, id: string) => {
  const d = carnival.assemblies.find((a) => a.id === id);
  if (!d) throw new Error(`carnival.json has no design ${id}`);
  return call(`v${String(version)}`, "write_assembly", {
    ...d,
    baseVersion: version - 1,
    pieces: Object.entries(d.pieces).map(([key, piece]) => ({ key, id: piece })),
  });
};
const place = (version: number, ids: string[], summary: string) =>
  call(`v${String(version)}`, "edit_plan", {
    baseVersion: version - 1,
    summary,
    ops: carnival.levels.flatMap((l) =>
      l.stamps
        .filter((s) => ids.includes(s.id))
        .map((value) => ({ op: "add", element: { kind: "stamp", level: l.id, value } })),
    ),
  });

/** The finished map, made at once: the ground, the wheel, its place, the tent, its three places. */
export const CARNIVAL_STEPS = [
  reply(
    thought(),
    call("v1", "create_plan", {
      replace: false,
      summary: "The abandoned fairground",
      plan: { ...authored(carnival), levels: carnival.levels.map((l) => ({ ...l, stamps: [] })) },
    }),
  ),
  reply(thought(), design(2, "ferris")),
  reply(thought(), place(3, ["wheel"], "Place the ferris wheel")),
  reply(thought(), design(4, "marquee")),
  reply(thought(), place(5, ["tent_a", "tent_b", "tent_c"], "Place the tents")),
  reply(thought(), say("The carnival is ready to build.")),
  // (the app may ask once more, about a design nobody has looked at)
  reply(thought(), say("I looked at it again and found nothing to fix.")),
];

// ───────────── our own maps ─────────────

export interface FixtureMap {
  fixture: string;
  name: string;
  ask: string;
  answer: string;
}

export const KEEP: FixtureMap = {
  fixture: "keep-dungeon-v8",
  name: "Under the Old Keep",
  ask: "A dungeon under a ruined keep. The floor of the great hall has fallen into the crypt below, and there's a hidden shrine under the cells.",
  answer:
    "Three levels under the keep. The hall's floor lies in the crypt, so your players can look down into it before they find the stairs. A ladder under the straw in Cell D leads to the shrine.",
};
export const MARKET: FixtureMap = {
  fixture: "market-street-v3",
  name: "Market Day on Cobble Street",
  ask: "A village street on market day.",
  answer: "Shops along both sides, and two rows of stalls on the square.",
};
export const FERRY: FixtureMap = {
  fixture: "reed-ferry-crossing-v1",
  name: "Reed Ferry Crossing",
  ask: "A river landing with a market barge and a cable ferry.",
  answer: "The barge lies along the quay, and the ferry has a cart on it.",
};

/** One of core's fixture plans, made in one version. */
export const fixtureSteps = (m: FixtureMap) => {
  const plan = read(`../../../../packages/core/test/fixtures/plans/${m.fixture}.json`);
  const levels = (plan["levels"] as Array<{ name: string }>).map((l) => l.name);
  return [
    reply(
      thought(),
      call("v1", "create_plan", {
        replace: false,
        summary: "First draft",
        changes: levels.length > 1 ? [`${String(levels.length)} levels: ${levels.join(", ")}`] : [],
        plan: authored(plan),
      }),
    ),
    reply(thought(), say(m.answer)),
  ];
};

/** One question to the piece search: the app then measures the game's pieces, once (it keeps what it measured). */
export const MEASURE_STEPS = [
  reply(thought(), call("f", "find_pieces", { words: "beam", kind: "prop" })),
  reply(thought(), say("Found them.")),
];
