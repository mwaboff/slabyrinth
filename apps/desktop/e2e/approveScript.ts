/**
 * The crypt of uiScript.ts with things the plan check finds, as many as a test or a picture asks for: rooms walled in
 * on all sides (problems: the party can't walk in) and shelves in the middle of the hall (warnings).
 */
import { UI_PLAN } from "./uiScript";

const usage = { inputTokens: 1200, outputTokens: 600, cacheReadTokens: 9000, cacheWriteTokens: 300 };
const say = (text: string) => ({ type: "text", text });
const call = (callId: string, name: string, input: unknown) => ({ type: "tool_call", callId, name, input });
const reply = (...parts: unknown[]) => ({ kind: "reply", usage, parts });

const VAULTS: Array<[name: string, x: number, y: number]> = [
  ["Sealed Vault", 1, 15],
  ["Reliquary", 6, 16],
  ["Bone Pit", 1, 20],
  ["Charnel House", 20, 16],
  ["Abbot's Tomb", 25, 16],
  ["Cold Store", 20, 20],
  ["Treasury", 25, 20],
];
const SHELVES: Array<[number, number]> = [
  [15, 10],
  [12, 10],
  [18, 10],
  [20, 10],
];

interface Level {
  id: string;
  areas: unknown[];
  features: Array<{ id: string }>;
}

function plan(sealed: number, shelves: number): object {
  const p = structuredClone(UI_PLAN) as unknown as { levels: Level[] };
  const l1 = p.levels.find((l) => l.id === "l1");
  if (!l1) throw new Error("the plan has no level l1");
  l1.features = l1.features.filter((f) => f.id !== "shelf_mid");
  SHELVES.slice(0, shelves).forEach((at, n) => {
    l1.features.push({ id: `shelf_${String(n)}`, type: "bookshelf", at } as { id: string });
  });
  VAULTS.slice(0, sealed).forEach(([name, x, y], n) => {
    const shape = { type: "rect", x, y, w: 4, h: 3 };
    l1.areas.push({ id: `vault_${String(n)}`, key: String(20 + n), kind: "room", name, shape });
  });
  return p;
}

/** One room with a door to the outside: the plan check has nothing to say. */
const CLEAN = {
  title: "Hermit's Cell",
  kind: "building",
  theme: "stone_dungeon",
  seed: 7,
  levels: [
    {
      id: "l1",
      name: "Ground",
      elevation: 0,
      bounds: { x: 0, y: 0, w: 14, h: 10 },
      base: { type: "solid" },
      areas: [
        {
          id: "cell",
          key: "1",
          kind: "room",
          name: "Hermit's Cell",
          shape: { type: "rect", x: 3, y: 3, w: 7, h: 7 },
        },
      ],
      openings: [{ id: "d1", kind: "door", between: ["cell", "@outside"] }],
      features: [],
    },
  ],
  links: [],
};

/** A tower: the cell above, once on each of `levels` levels. */
function tower(levels: number): object {
  const [ground] = CLEAN.levels;
  if (!ground) throw new Error("the plan has no level");
  return {
    ...CLEAN,
    title: "Hermit's Tower",
    levels: Array.from({ length: levels }, (_, n) => ({
      ...ground,
      id: `l${String(n + 1)}`,
      name: `Tower Storey ${String(n + 1)}`,
      elevation: n * 2.5,
      areas: ground.areas.map((a) => ({ ...a, id: `cell_${String(n)}`, key: String(n + 1) })),
      openings: n === 0 ? [{ id: "d1", kind: "door", between: ["cell_0", "@outside"] }] : [],
    })),
  };
}

/** Claude draws a tower of so many levels and says so. */
export const towerSteps = (levels: number) => [
  reply(
    call("draft", "create_plan", {
      replace: false,
      summary: "First draft",
      changes: [`${String(levels)} levels`],
      plan: tower(levels),
    }),
  ),
  reply(say("A tower, one cell on each level.")),
  reply(say("The upper cells have no way in yet.")),
];

/** Claude draws the plan above and says so. */
export const cleanSteps = [
  reply(
    call("draft", "create_plan", {
      replace: false,
      summary: "First draft",
      changes: ["A cell"],
      plan: CLEAN,
    }),
  ),
  reply(say("A small cell, with one door.")),
];

/**
 * Claude draws the crypt with `sealed` rooms and `shelves` shelves, leaves what is sealed as it is (told of it after
 * the draft), and answers one more message with a change.
 */
export const approveSteps = (sealed: number, shelves: number) => [
  reply(
    call("draft", "create_plan", {
      replace: false,
      summary: "First draft",
      changes: ["Two levels under the abbey"],
      plan: plan(sealed, shelves),
    }),
  ),
  reply(say("The vault is walled in on purpose: the party has to break through.")),
  reply(
    call("notes", "edit_plan", {
      baseVersion: 1,
      summary: "Guardroom notes",
      changes: ["Wrote notes for the guardroom"],
      ops: [{ op: "update", id: "guard", set: { notes: "Three wardens at their dice." } }],
    }),
  ),
  reply(say("Added notes for the guardroom.")),
];
