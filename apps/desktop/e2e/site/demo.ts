/**
 * The maps the landing page shows (../site.capture.ts) and the replies that make them again in the app: a carnival
 * Claude Sonnet built from one sentence of a GM (carnival.json, as it left it), and three of our own fixture plans.
 * Never a user's map, never a community design. The replies use no tokens, so the app has no spending to show; Claude
 * thinks about as long as such a step takes, so the times on the cards promise nothing it can't do.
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
const place = (version: number, ids: string[], summary: string, changes: string[]) =>
  call(`v${String(version)}`, "edit_plan", {
    baseVersion: version - 1,
    summary,
    changes,
    ops: carnival.levels.flatMap((l) =>
      l.stamps
        .filter((s) => ids.includes(s.id))
        .map((value) => ({ op: "add", element: { kind: "stamp", level: l.id, value } })),
    ),
  });

/** What Claude thinks about after the third version, long enough for a picture of a run that goes on. */
export const CARNIVAL_THOUGHT = "Choosing canvas for the tents";
/** The carnival, as five versions: the ground, the wheel, its place, the tent, its three places. */
export const CARNIVAL_STEPS = [
  reply(
    thought("Laying out the midway", 38_000),
    say("I'll lay out the fairground first, then build the wheel piece by piece."),
    call("v1", "create_plan", {
      replace: false,
      summary: "The abandoned fairground",
      changes: [
        "A midway from the south gate, between game stalls and food stalls",
        "The ringmaster's stage at the far end",
      ],
      plan: { ...authored(carnival), levels: carnival.levels.map((l) => ({ ...l, stamps: [] })) },
    }),
  ),
  reply(thought("Working out the rim and the spokes", 55_000), design(2, "ferris")),
  reply(
    thought(8000),
    place(3, ["wheel"], "The wheel stands in the middle", [
      "Ladders up to the low cars and the axle",
      "More ladders on to the high cars",
    ]),
  ),
  reply(thought(CARNIVAL_THOUGHT, 45_000), design(4, "marquee")),
  reply(
    thought(8000),
    place(5, ["tent_a", "tent_b", "tent_c"], "Three torn tents around it", [
      "Two in a row on the west side, one in the east",
    ]),
  ),
  reply(
    thought(2000),
    say(
      "Your carnival is ready. The wheel has turned for the last time, but the party can climb it: ladders lead to the low cars, up to the axle and on to the high cars.",
    ),
  ),
  // (the app may ask once more, about a design nobody has looked at)
  reply(thought(2000), say("Tell me if you want more light, or something waiting in the tents.")),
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
      thought("Fitting the levels together", 42_000),
      call("v1", "create_plan", {
        replace: false,
        summary: "First draft",
        changes: levels.length > 1 ? [`${String(levels.length)} levels: ${levels.join(", ")}`] : [],
        plan: authored(plan),
      }),
    ),
    reply(thought(2000), say(m.answer)),
  ];
};

/** One question to the piece search: the app then measures the game's pieces, once (it keeps what it measured). */
export const MEASURE_STEPS = [
  reply(thought(), call("f", "find_pieces", { words: "beam", kind: "prop" })),
  reply(thought(), say("Found them.")),
];
