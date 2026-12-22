/**
 * The model's seat (CONTRIBUTING.md "Testing generation from the model's seat"): the dump is what the app's request
 * builder sends for a new map, and the shell's rules are the engine's. Temp folders, the bundled palettes and pieces
 * drawn as boxes only: nothing here reads the user's data folder, the game install, the clipboard or the network.
 */
import * as fsp from "node:fs/promises";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  CONTINUE_TEXT,
  DROPPED_PICTURE_TEXT,
  SYSTEM_PROMPT,
  SYSTEM_PROMPT_VERSION,
  TOOLS_VERSION,
  systemPromptFor,
  toolsForConversation,
} from "@slabyrinth/core/agent";
import { buildCatalogFromInstall } from "@slabyrinth/core/catalog";
import { bundledPalettes } from "@slabyrinth/core/palette";
import { renderTools } from "../../src/main/agent/provider/anthropic/render";
import { SYNTH_INSTALL, syntheticInstall } from "../../src/main/services/testing/view3dRig";
import { DUMP_GM_TEXT, seatDump } from "./dump";
import { piecesDirOf } from "./host";
import { finishRenderArgs, runSeat, type Io } from "./seat";
import {
  applyEvent,
  currentRequest,
  newSeat,
  replay,
  wireBlocks,
  wireRequest,
  type Seat,
} from "./seatEngine";
import { GM_IDLE_MS, MODEL_STEP_MS, SeatError, Session, type SessionConfig } from "./session";
import { REPLY_TAKEN, TURN_ENDED } from "./view";

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await fsp.rm(d, { recursive: true, force: true });
});

async function temp(): Promise<string> {
  const d = await fsp.mkdtemp(join(tmpdir(), "slab-seat-"));
  dirs.push(d);
  return d;
}

const PLAN = {
  title: "Room",
  kind: "dungeon",
  theme: "stone_dungeon",
  levels: [
    {
      id: "l1",
      name: "One",
      elevation: 0,
      bounds: { x: 0, y: 0, w: 8, h: 8 },
      base: { type: "solid" },
      areas: [{ id: "r1", kind: "room", shape: { type: "rect", x: 1, y: 1, w: 4, h: 4 } }],
    },
  ],
  links: [],
};

const create = { tool: "create_plan", input: { replace: false, summary: "Draft", plan: PLAN } };
/** An edit that always applies: renames the room (a new version each time). */
const rename = (base: number, name: string) => ({
  tool: "edit_plan",
  input: {
    baseVersion: base,
    summary: name,
    changes: [name],
    ops: [{ op: "update", id: "r1", set: { name } }],
  },
});
const look = { tool: "view_build_3d", input: { shots: ["overview"], max: 1 } };

interface Run {
  dir: string;
  /** Runs a command: stdout lines joined, stderr lines joined, exit code. */
  seat: (...argv: string[]) => Promise<{ out: string; err: string; code: number }>;
  /** Writes a call file and runs `call`. */
  call: (c: unknown) => Promise<{ out: string; err: string; code: number }>;
}

/** A session in a temp folder: no catalog, every piece a box (no install is looked for). */
async function session(...extra: string[]): Promise<Run> {
  const root = await temp();
  const dir = join(root, "s");
  let n = 0;
  const seat = async (...argv: string[]) => {
    const out: string[] = [];
    const err: string[] = [];
    const io: Io = { out: (s) => out.push(s), err: (s) => err.push(s) };
    const code = await runSeat(argv, io, root);
    return { out: out.join("\n"), err: err.join("\n"), code };
  };
  const r = await seat("new", dir, "--no-catalog", "--boxes", ...extra);
  expect(r.code).toBe(0);
  return {
    dir,
    seat,
    call: (c) => {
      const f = join(root, `call-${String(++n)}.json`);
      writeFileSync(f, JSON.stringify(c));
      return seat("call", dir, f);
    },
  };
}

describe("seat dump", () => {
  const config: SessionConfig = {
    format: "slabyrinth/seat-session@1",
    id: "t",
    createdAt: new Date(0).toISOString(),
    catalogPath: null,
    installPath: null,
    meshCacheDir: "unused",
    selection: { providerId: "anthropic", modelId: "claude-sonnet-5-5", effort: "medium" },
    agent: {},
  };

  it("is what the request builder sends for a new map, on the current versions (not newProject's oldest)", async () => {
    const d = await seatDump({ config, catalog: null, session: null });
    expect(d.systemPromptVersion).toBe(SYSTEM_PROMPT_VERSION);
    expect(d.toolsVersion).toBe(TOOLS_VERSION);
    expect(d.systemPromptVersion).not.toBe("sp-1.0.0");
    // the released texts byte for byte (core's tests pin their hashes)
    expect(d.system).toBe(systemPromptFor(SYSTEM_PROMPT_VERSION));
    expect(d.system).toBe(SYSTEM_PROMPT);
    expect(d.tools).toEqual(renderTools(toolsForConversation(true, TOOLS_VERSION)));
    expect(d.request.tools).toEqual(d.tools);
    expect(d.request.system).toEqual([
      { type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral", ttl: "1h" } },
    ]);
    // the first message: the GM's words, then the app's session-start context as a system message
    expect(d.request.messages[0]).toEqual({ role: "user", content: [{ type: "text", text: DUMP_GM_TEXT }] });
    expect(d.request.messages[1]?.role).toBe("system");
    expect(JSON.stringify(d.request.messages[1])).toContain(JSON.stringify(d.sessionStart));
    expect(d.sessionStart).toMatch(
      /^Installed themes: .*\nAsset library: built-in set \(TaleSpire install not found\)\./,
    );
    expect(d.sessionStart).toContain("Plan: none yet.");
  });

  it("offers every tool but the 2D map image, in the engine's order", async () => {
    const d = await seatDump({ config, catalog: null, session: null });
    expect(d.tools.map((t) => t.name)).toContain("view_map_image");
    // (generator 8's tools come with the app's list: no seat-only code)
    expect(d.seatTools.map((t) => t.name)).toEqual(expect.arrayContaining(["find_pieces", "write_assembly"]));
    expect(d.seatTools.map((t) => t.name)).toEqual(
      d.tools.map((t) => t.name).filter((n) => n !== "view_map_image"),
    );
  });
});

describe("seat finish: the final pictures are of the session's own build", () => {
  it("renders the slab finish built with the session's catalog, never the plan rebuilt without it", () => {
    const args = finishRenderArgs("/s/final/slab.txt", "/s/final/renders", "/ts");
    expect(args.slice(2, 5)).toEqual(["3d", "--slab", "/s/final/slab.txt"]);
    expect(args).not.toContain("--plan");
    expect(args.slice(-2)).toEqual(["--install", "/ts"]);
    expect(finishRenderArgs("a", "b", null).at(-1)).toBe("--boxes");
  });
});

describe("seat shell: what the seat itself decides", () => {
  it("draws a picture asked again afresh (the app re-lays a scene whose pieces were loading) and replays each ask", async () => {
    const s = await session();
    await s.seat("gm", s.dir, "Draw it.");
    await s.call(create);
    await s.call(look);
    await s.call(look);
    // the first look, and each of the two asks of the same picture: three pictures drawn, none served from another
    expect(readdirSync(join(s.dir, "cache", "pictures"))).toHaveLength(3);
    expect((await s.seat("status", s.dir)).out).toContain("pictures 3/6");
  });

  it("keeps virtual time: fixed gaps logged, whatever the lead's pace; --idle-minutes sets the GM's wait", async () => {
    const s = await session();
    await s.seat("gm", s.dir, "Hello.");
    await s.seat("reply", s.dir, "Hello.");
    await s.seat("gm", s.dir, "Again.");
    await s.seat("reply", s.dir, "Yes.");
    await s.seat("gm", s.dir, "Later.", "--idle-minutes", "6");
    const at = Session.open(s.dir).events.map((e) => e.at);
    const gaps = at.slice(1).map((t, i) => t - (at[i] ?? 0));
    expect(gaps).toEqual([MODEL_STEP_MS, GM_IDLE_MS, MODEL_STEP_MS, 6 * 60_000]);
  });

  it("refuses answers to questions the card does not have", async () => {
    const s = await session();
    await s.seat("gm", s.dir, "Make me a map.");
    await s.call({
      tool: "ask_questions",
      input: { questions: [{ id: "size", text: "How big?", default: "small", options: ["small", "large"] }] },
    });
    const answers = join(s.dir, "..", "answers.json");
    writeFileSync(answers, JSON.stringify({ sise: "large" }));
    await expect(s.seat("gm", s.dir, "Go.", "--answers", answers)).rejects.toThrow(/no question "sise"/);
  });

  it("keeps text beside a single call in the model's turn, as the engine does", async () => {
    const s = await session();
    await s.seat("gm", s.dir, "Draw it.");
    await s.call({ ...create, say: "Drawing a first draft." });
    await expect(s.call({ ...look, say: 3 })).rejects.toThrow(/"say" must be text/);
    const opened = Session.open(s.dir);
    const seat = await replay({ config: opened.config, catalog: null, session: opened }, opened.events);
    const turn = seat.host.conv().items.find((i) => i.type === "assistant");
    expect(turn?.type === "assistant" ? turn.parts.map((p) => p.type) : []).toEqual(["text", "tool_call"]);
    seat.host.dispose();
  });
});

describe("seat: find_pieces through the real engine", () => {
  /** A seat over a synthetic install with these pieces, not measured yet. */
  async function piecesSeat(ids: readonly string[]): Promise<{ seat: Seat; config: SessionConfig }> {
    const root = await temp();
    const synth = syntheticInstall(ids);
    const { catalog } = await buildCatalogFromInstall(synth.fs, SYNTH_INSTALL);
    const config: SessionConfig = {
      format: "slabyrinth/seat-session@1",
      id: "pieces",
      createdAt: new Date(0).toISOString(),
      catalogPath: null,
      installPath: SYNTH_INSTALL,
      meshCacheDir: join(root, "meshes"),
      selection: { providerId: "anthropic", modelId: "claude-sonnet-5-5", effort: "medium" },
      agent: {},
    };
    const world = { config, catalog, session: null, reader: { fs: synth.fs, extract: synth.extract } };
    return { seat: await newSeat(world), config };
  }

  it("gives a new plan the pieces of the install the app would (MapPlan.relatives), measured first", async () => {
    const crate = bundledPalettes().palettes["generic"]?.roles["feature.crate"]?.variants[0]?.asset ?? "";
    const twin = "dddddddd-0000-4000-8000-000000000001";
    const { seat } = await piecesSeat([crate, twin]);
    try {
      expect(await seat.host.getRelatives()).toMatchObject({ [twin]: { of: crate } });
    } finally {
      seat.host.dispose();
    }
  });

  it("measures the catalog into its own facts folder once, and the engine answers the model's searches from it", async () => {
    const ids = Array.from(
      { length: 4 },
      (_, i) => `dddddddd-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
    );
    const { seat, config } = await piecesSeat(ids);
    try {
      expect(await seat.host.measurePieces()).toBe("done");
      expect(await seat.host.measurePieces()).toBe("unchanged");
      expect(readdirSync(piecesDirOf(config)).sort()).toEqual([
        "facts.json",
        "kits.json",
        "shapes.bin",
        "sources.json",
      ]);
      await applyEvent(seat, { kind: "gm", text: "Find me some pieces." }, 0);
      await applyEvent(
        seat,
        {
          kind: "step",
          step: {
            calls: [
              { tool: "find_pieces", input: {} },
              { tool: "find_pieces", input: { shape: "block", colour: "red" } },
              { tool: "find_pieces", input: { words: "nothing of the sort" } },
            ],
          },
        },
        30_000,
      );
      const results = seat.host
        .conv()
        .items.flatMap((i) => (i.type === "tool_results" ? i.results : []))
        .filter((r) => r.name === "find_pieces")
        .map((r) => r.content.map((c) => (c.type === "text" ? c.text : "")).join("\n"));
      expect(results).toHaveLength(3);
      expect(results[0]).toMatch(
        /^PIECE DIGEST: 4 pieces in your catalog \(4 props, 0 tiles\); shape and colour measured on 4\./,
      );
      // the four ids share all but their last hex digit, so each is shown whole (the shortest unique prefix)
      const lines = results[1]?.split("\n") ?? [];
      expect(lines[0]).toBe("4 pieces match:");
      expect(lines.slice(1).map((l) => l.split(" | ").slice(0, 4))).toEqual(
        ids.map((id, i) => [id.replace(/-/g, ""), `piece ${String(i)}`, "prop", "1 × 1 × 1"]),
      );
      for (const l of lines.slice(1)) expect(l).toMatch(/ \| block, red(, |$)/);
      expect(results[2]).toBe("No piece matches all of that.");
    } finally {
      seat.host.dispose();
    }
  });
});

describe("seat shell: the engine's rules", () => {
  it("answers a call with the engine's result, and the first plan with the app's 3D look", async () => {
    const s = await session();
    const gm = await s.seat("gm", s.dir, "A small room.");
    expect(gm.out).toContain("=== GM ===\nA small room.");
    expect(gm.out).toContain("Asset library: built-in set");
    expect(gm.err).toContain("waiting for the model");
    const r = await s.call(create);
    expect(r.out).toContain('"status":"applied","version":1');
    expect(r.out).toContain("3D PICTURE of plan v1: the app's one look at your first draft");
    const png = /\[picture: (.+\.png)\]/.exec(r.out)?.[1];
    expect(png).toBeDefined();
    expect(
      readFileSync(png ?? "")
        .subarray(1, 4)
        .toString(),
    ).toBe("PNG");
    // the model's own commands never carry the lead's counters
    expect(r.err).toBe("");
    // a second look of the same message is the model's own picture
    const l = await s.call(look);
    expect(l.out).toContain("3D PICTURE of plan v1 (flat colours by kind");
    // no 2D map outside the app's renderer: the engine's own answer to a failed image
    const m = await s.call({ tool: "view_map_image", input: { level: "l1" } });
    expect(m.out).toContain("view_map_image failed inside the app: nothing was changed.");
    expect(m.err).toContain("not available in the seat");
  });

  it("stops the turn at the revision limit, says nothing of it, and gives the results with Keep going", async () => {
    const s = await session("--max-revisions", "2");
    await s.seat("gm", s.dir, "Draw it.");
    await s.call(create);
    const r = await s.call(rename(1, "Hall"));
    expect(r.out).toBe(TURN_ENDED);
    expect(r.out).not.toContain("version");
    await expect(s.call(rename(2, "Again"))).rejects.toThrow(SeatError);
    const st = await s.seat("status", s.dir);
    expect(st.out).toContain("versions this message 2/2");
    expect(st.out).toContain("revision_limit");
    const c = await s.seat("continue", s.dir);
    // the withheld result first, then the app's "Keep going" message
    expect(c.out.indexOf('"version":2')).toBeGreaterThan(-1);
    expect(c.out.indexOf('"version":2')).toBeLessThan(c.out.indexOf(CONTINUE_TEXT));
    expect(c.err).toContain("versions this message 0/2");
    // Keep going is only for a turn the limit stopped
    await s.call({ tool: "list_catalog", input: { what: "themes" } });
    await s.seat("reply", s.dir, "Done.");
    await expect(s.seat("continue", s.dir)).rejects.toThrow(/Keep going/);
  });

  it("refuses pictures past the message's budget, in the engine's words", async () => {
    const s = await session("--max-pictures", "1");
    await s.seat("gm", s.dir, "Draw it.");
    const first = await s.call(create);
    expect(first.out).toContain("3D PICTURE of plan v1");
    const more = await s.call(look);
    expect(more.out).toContain("no more pictures until the GM's next message");
    expect(more.out).not.toContain("[picture:");
  });

  it("replaces pictures of older versions at the next GM message once the cache is cold", async () => {
    const s = await session();
    await s.seat("gm", s.dir, "Draw it.");
    await s.call(create);
    await s.call(rename(1, "Hall"));
    await s.seat("reply", s.dir, "Here it is.");
    const warm = await s.seat("gm", s.dir, "Thanks.", "--idle-minutes", "1");
    expect(warm.out).not.toContain(DROPPED_PICTURE_TEXT);
    await s.seat("reply", s.dir, "Glad to help.");
    const cold = await s.seat("gm", s.dir, "One more thing.", "--idle-minutes", "6");
    expect(cold.out).toContain(DROPPED_PICTURE_TEXT);
    // the transcript itself (what the next request carries) has the picture replaced
    const seat = await replay(
      { config: Session.open(s.dir).config, catalog: null, session: Session.open(s.dir) },
      Session.open(s.dir).events,
    );
    const images = wireBlocks(seat).filter((b) => JSON.stringify(b.block).includes('"type":"image"'));
    expect(images).toHaveLength(0);
    seat.host.dispose();
  });

  it("ends the turn at ask_questions; the answers arrive as its result with the GM's next message", async () => {
    const s = await session();
    await s.seat("gm", s.dir, "Make me a map.");
    const q = await s.call({
      tool: "ask_questions",
      input: { questions: [{ id: "size", text: "How big?", default: "small", options: ["small", "large"] }] },
    });
    expect(q.out).toBe(TURN_ENDED);
    const answers = join(s.dir, "..", "answers.json");
    writeFileSync(answers, JSON.stringify({ size: "large" }));
    const a = await s.seat("gm", s.dir, "Go ahead.", "--answers", answers);
    expect(a.out).toContain("=== tool_result for ask_questions");
    expect(a.out).toContain('{"answers":[{"id":"size","answer":"large"}],"note":"Go ahead."}');
  });

  it("stops a turn after 60 steps (generator-8 texts; the settings' maxStepsPerTurn while unset)", async () => {
    const s = await session();
    await s.seat("gm", s.dir, "Look around.");
    const cat = { tool: "list_catalog", input: { what: "themes" } };
    for (let i = 0; i < 59; i++) expect((await s.call(cat)).out).toContain("tool_result for list_catalog");
    expect((await s.call(cat)).out).toBe(TURN_ENDED);
    expect((await s.seat("status", s.dir)).out).toMatch(/steps 60\/60 .*turn ended: end_turn/);
  }, 180_000);

  it("takes the model's final reply, then waits for the GM", async () => {
    const s = await session();
    await s.seat("gm", s.dir, "Hello.");
    expect((await s.seat("reply", s.dir, "Hello, GM.")).out).toBe(REPLY_TAKEN);
    await expect(s.seat("reply", s.dir, "Again.")).rejects.toThrow(/waiting for the GM/);
  });

  it("shows the request the engine makes, and stops when a replay differs from the log", async () => {
    const s = await session();
    await s.seat("gm", s.dir, "Draw it.");
    await s.call(create);
    const opened = Session.open(s.dir);
    const seat = await replay({ config: opened.config, catalog: null, session: opened }, opened.events);
    // the view is the engine's own request, rendered by the app's request builder
    const waiting = seat.provider.waiting;
    expect(waiting).not.toBeNull();
    expect(wireRequest(currentRequest(seat)).params.messages).toEqual(
      wireRequest(waiting ?? currentRequest(seat)).params.messages,
    );
    seat.host.dispose();
    const log = join(s.dir, "log.jsonl");
    writeFileSync(log, readFileSync(log, "utf8").replace(/"digest":"[0-9a-f]{8}/, '"digest":"00000000'));
    await expect(s.seat("status", s.dir)).rejects.toThrow(/differs from its log/);
  });

  it("refuses a second command on a busy session, and writes the slab at the end", async () => {
    const s = await session();
    await s.seat("gm", s.dir, "Draw it.");
    await s.call(create);
    writeFileSync(join(s.dir, "lock"), "");
    await expect(s.call(look)).rejects.toThrow(/another seat command/);
    await fsp.rm(join(s.dir, "lock"));
    const f = await s.seat("finish", s.dir, "--no-renders");
    expect(f.code).toBe(0);
    expect(readFileSync(join(s.dir, "final", "slab.txt"), "utf8").trim().length).toBeGreaterThan(0);
    expect(existsSync(join(s.dir, "final", "summary.json"))).toBe(true);
    expect(readFileSync(join(s.dir, "calls.jsonl"), "utf8").trim().split("\n")).toHaveLength(2);
  });
});

describe("seat: technique_cards through the real engine", () => {
  it("is offered as the app offers it, and sends a card once per conversation and again in a new one", async () => {
    const config: SessionConfig = {
      format: "slabyrinth/seat-session@1",
      id: "cards",
      createdAt: new Date(0).toISOString(),
      catalogPath: null,
      installPath: null,
      meshCacheDir: "unused",
      selection: { providerId: "anthropic", modelId: "claude-sonnet-5-5", effort: "medium" },
      agent: {},
    };
    const d = await seatDump({ config, catalog: null, session: null });
    expect(d.seatTools.at(-1)?.name).toBe("technique_cards");
    const cards = async (): Promise<string[]> => {
      const seat = await newSeat({ config, catalog: null, session: null });
      try {
        await applyEvent(seat, { kind: "gm", text: "A dome, please." }, 0);
        const ask = { tool: "technique_cards", input: { ids: ["shape.round-shell"] } };
        await applyEvent(seat, { kind: "step", step: { calls: [ask] } }, 30_000);
        await applyEvent(seat, { kind: "step", step: { calls: [ask] } }, 30_000);
        return seat.host
          .conv()
          .items.flatMap((i) => (i.type === "tool_results" ? i.results : []))
          .filter((r) => r.name === "technique_cards")
          .map((r) => r.content.map((c) => (c.type === "text" ? c.text : "")).join("\n"));
      } finally {
        seat.host.dispose();
      }
    };
    const first = await cards();
    expect(first[0]).toMatch(/^shape\.round-shell · A round surface from rings of one piece\n/);
    expect(first[1]).toBe("Given above, not sent again: shape.round-shell.");
    // a new session is a new conversation: the card is sent again
    expect((await cards())[0]).toBe(first[0]);
  });
});
