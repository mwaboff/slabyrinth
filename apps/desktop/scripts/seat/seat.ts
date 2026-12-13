/**
 * The model's seat: a developer harness that puts a model (a fresh sub-agent) in exactly the seat the app's model sits
 * in, one short process per call. CONTRIBUTING.md "Testing generation from the model's seat" is the protocol.
 *
 *   npm run seat -- dump [--catalog <catalog.json> | --no-catalog] [--out <dir>]
 *   npm run seat -- new <session> (--catalog <catalog.json> | --no-catalog) [--install <dir> | --boxes]
 *                      [--max-revisions <n>] [--max-pictures <n>]
 *   npm run seat -- gm <session> (<text> | --file <text file>) [--answers <answers.json>] [--idle-minutes <n>]
 *   npm run seat -- continue <session> [--idle-minutes <n>]           the GM pressed "Keep going"
 *   npm run seat -- call <session> <call.json>                         the model's step: {tool,input}, a list, or {say,calls}
 *   npm run seat -- reply <session> (<text> | --file <text file>)      the model's final reply of the turn
 *   npm run seat -- status <session>
 *   npm run seat -- finish <session> [--no-renders]                    the slab and 3D renders of the last plan
 *
 * A session given as a bare name lives in `.cache/seat/<name>` (git-ignored). stdout of gm, continue, call and reply is
 * exactly what the model reads (also in out/<n>-<command>/model.txt); the lead's counters go to stderr and calls.jsonl.
 * Nothing here talks to the network, the clipboard, the app's user data or TaleSpire beyond reading its install.
 */
import { execFile, spawnSync } from "node:child_process";
import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseJsonText, type AssetCatalog } from "@slabyrinth/core";
import { DEFAULT_MODEL_ID } from "../../src/main/agent/provider/anthropic/models";
import { createCoreCompileBackend } from "../../src/main/ports/compile";
import {
  locateTaleSpireViaSteam,
  nodeReadonlyFs,
  validateInstall,
} from "../../src/main/services/talespire/steamLocator";
import { NO_MAP_IMAGE, SeatHost, piecesDirOf, readCatalog, type SeatWorld } from "./host";
import { seatDump, writeDump } from "./dump";
import { applyEvent, digestOf, replay, statusLine, statusOf, wireBlocks, type Seat } from "./seatEngine";
import { SeatError, Session, readJson, type NewEvent, type SessionConfig, type StepInput } from "./session";
import { REPLY_TAKEN, TURN_ENDED, modelView } from "./view";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
export const SEAT_DIR = join(REPO_ROOT, ".cache", "seat");
export const MESH_CACHE = join(SEAT_DIR, "meshes");

export const USAGE = `usage: npm run seat -- <command> …  (CONTRIBUTING.md "Testing generation from the model's seat")
  dump [--catalog <catalog.json> | --no-catalog] [--out <dir>]
  new <session> (--catalog <catalog.json> | --no-catalog) [--install <dir> | --boxes] [--max-revisions <n>] [--max-pictures <n>]
  gm <session> (<text> | --file <text file>) [--answers <answers.json>] [--idle-minutes <n>]
  continue <session> [--idle-minutes <n>]
  call <session> <call.json>
  reply <session> (<text> | --file <text file>)
  status <session>
  finish <session> [--no-renders]`;

export interface Io {
  out: (s: string) => void;
  err: (s: string) => void;
}

/** `--flag value` pairs and positionals. */
function parse(argv: readonly string[]): { pos: string[]; flags: Map<string, string | true> } {
  const pos: string[] = [];
  const flags = new Map<string, string | true>();
  const bare = new Set(["no-catalog", "boxes", "no-renders"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? "";
    if (!a.startsWith("--")) {
      pos.push(a);
      continue;
    }
    const k = a.slice(2);
    if (bare.has(k)) flags.set(k, true);
    else {
      const v = argv[i + 1];
      if (v === undefined) throw new SeatError(`--${k} needs a value`);
      flags.set(k, v);
      i++;
    }
  }
  return { pos, flags };
}

const str = (f: Map<string, string | true>, k: string): string | undefined => {
  const v = f.get(k);
  return typeof v === "string" ? v : undefined;
};

function sessionDir(arg: string | undefined, cwd: string): string {
  if (arg === undefined)
    throw new SeatError("name the session (a folder, or a bare name for .cache/seat/<name>)");
  if (isAbsolute(arg)) return arg;
  if (/[\\/]/.test(arg) || arg.startsWith(".")) return resolve(cwd, arg);
  return join(SEAT_DIR, arg);
}

/** The catalog the command was given: the user's catalog index (read-only), or none. */
function catalogOf(
  flags: Map<string, string | true>,
  cwd: string,
): { path: string | null; catalog: AssetCatalog | null } {
  const path = str(flags, "catalog");
  if (path !== undefined) {
    const abs = resolve(cwd, path);
    return { path: abs, catalog: readCatalog(abs) };
  }
  if (flags.get("no-catalog") === true) return { path: null, catalog: null };
  throw new SeatError(
    "give the catalog index: --catalog %APPDATA%\\Slabyrinth\\catalog\\catalog.json (read-only), or --no-catalog for the built-in asset set",
  );
}

/** The TaleSpire install, as the app finds it (Steam), unless one is named or boxes are asked for. */
async function installOf(flags: Map<string, string | true>, cwd: string): Promise<string | null> {
  if (flags.get("boxes") === true) return null;
  const named = str(flags, "install");
  if (named !== undefined) {
    const v = await validateInstall({ fs: nodeReadonlyFs }, resolve(cwd, named));
    if (!v.valid) throw new SeatError(`${named}: ${v.reason ?? "not a TaleSpire install"}`);
    return v.path;
  }
  const found = await locateTaleSpireViaSteam({
    platform: process.platform,
    homedir: homedir(),
    execFile: (file, args) => promisify(execFile)(file, args, { windowsHide: true }),
    fs: nodeReadonlyFs,
  });
  return found[0] ?? null;
}

function worldOf(session: Session): SeatWorld {
  const c = session.config;
  return { config: c, catalog: c.catalogPath === null ? null : readCatalog(c.catalogPath), session };
}

function textArg(pos: string[], flags: Map<string, string | true>, cwd: string, what: string): string {
  const file = str(flags, "file");
  if (file !== undefined) return readFileSync(resolve(cwd, file), "utf8").replace(/\r\n/g, "\n").trimEnd();
  const t = pos.slice(2).join(" ");
  if (t.trim().length === 0) throw new SeatError(`give the ${what} text, or --file <text file>`);
  return t;
}

/** The model's step from a call file: {tool, input}, a list of them, or {say?, calls}. */
export function stepOf(raw: unknown): StepInput {
  const one = (c: unknown): { tool: string; input: unknown } => {
    const o = c as { tool?: unknown; input?: unknown } | null;
    if (typeof o?.tool !== "string" || o.tool.length === 0)
      throw new SeatError('each call needs "tool" (a tool name) and "input" (its input object)');
    return { tool: o.tool, input: o.input ?? {} };
  };
  if (Array.isArray(raw)) return { calls: raw.map(one) };
  const o = raw as { say?: unknown; calls?: unknown; tool?: unknown } | null;
  if (o?.say !== undefined && typeof o.say !== "string") throw new SeatError('"say" must be text');
  // text beside the calls: the engine keeps it in the model's turn, before the calls (as a native reply has it)
  const step: StepInput = {
    calls: o !== null && typeof o === "object" && Array.isArray(o.calls) ? o.calls.map(one) : [one(raw)],
  };
  if (typeof o?.say === "string" && o.say.length > 0) step.say = o.say;
  return step;
}

/** One command at a time per session (a second process waits for nothing: it is refused). */
function lock(dir: string): () => void {
  const file = join(dir, "lock");
  let fd: number;
  try {
    fd = openSync(file, "wx");
  } catch {
    throw new SeatError(`another seat command is running on this session (or one crashed: delete ${file})`);
  }
  closeSync(fd);
  return () => {
    rmSync(file, { force: true });
  };
}

/** Runs one event on a replayed session, logs it, and writes what the model is shown. */
async function record(
  session: Session,
  e: NewEvent,
  io: Io,
  o: { idleMs?: number; lead: boolean },
): Promise<number> {
  const unlock = lock(session.dir);
  let seat: Seat | null = null;
  try {
    seat = await replay(worldOf(session), session.events);
    const shownBefore = session.events.at(-1)?.shown ?? 0;
    const before = wireBlocks(seat);
    const { at, realAt } = session.nextTime(e.kind, o.idleMs);
    const t0 = performance.now();
    await applyEvent(seat, e, at);
    const ms = Math.round(performance.now() - t0);
    const after = wireBlocks(seat);
    const status = statusOf(seat);
    const n = session.events.length + 1;
    const what = e.kind === "step" ? (e.step.calls.length > 0 ? "call" : "reply") : e.kind;
    const dir = session.outDir(n, what);
    // the model reads what the app's request adds: after a GM message or a step that the app answers with a next
    // request; when the app ends the turn instead, the results wait for the GM's next message (as in the app)
    let text: string;
    let shown = shownBefore;
    if (status.waitingFor === "model") {
      const dropped = before
        .slice(0, shownBefore)
        .flatMap((b, i) => (after[i] !== undefined && after[i].hash !== b.hash ? [i] : []));
      const view = modelView(after, shownBefore, dir, dropped);
      writeFileSync(join(dir, "model.json"), `${JSON.stringify(view.blocks, null, 2)}\n`);
      text = view.text;
      shown = after.length;
    } else text = e.kind === "step" && e.step.calls.length === 0 ? REPLY_TAKEN : TURN_ENDED;
    writeFileSync(join(dir, "model.txt"), `${text}\n`);
    session.append({ ...e, at, realAt, shown, digest: digestOf(seat) });
    const tools = e.kind === "step" ? e.step.calls.map((c) => c.tool) : [];
    appendFileSync(
      join(session.dir, "calls.jsonl"),
      `${JSON.stringify({ n, command: what, tools, at: new Date(at).toISOString(), ms, out: dir, ...status })}\n`,
    );
    writeFileSync(join(dir, "status.json"), `${JSON.stringify(status, null, 2)}\n`);
    writeFileSync(join(dir, "log.txt"), seat.host.logger.records.map((r) => JSON.stringify(r)).join("\n"));
    io.out(text);
    // the lead's counters: never on the model's own commands (the model is not told them in the app)
    if (o.lead) io.err(`[seat] ${statusLine(status)} | ${dir}`);
    return 0;
  } finally {
    seat?.host.dispose();
    unlock();
  }
}

async function cmdNew(
  pos: string[],
  flags: Map<string, string | true>,
  io: Io,
  cwd: string,
): Promise<number> {
  const dir = sessionDir(pos[1], cwd);
  const { path } = catalogOf(flags, cwd);
  const installPath = await installOf(flags, cwd);
  const agent: SessionConfig["agent"] = {};
  const rev = str(flags, "max-revisions");
  if (rev !== undefined) agent.maxRevisionsPerTurn = Number(rev);
  const pics = str(flags, "max-pictures");
  if (pics !== undefined) agent.maxPicturesPerTurn = Number(pics);
  const session = Session.create(dir, {
    catalogPath: path,
    installPath,
    // boxes read nothing: the session keeps to its own folder
    meshCacheDir: installPath === null ? join(dir, "meshes") : MESH_CACHE,
    selection: { providerId: "anthropic", modelId: DEFAULT_MODEL_ID, effort: "medium" },
    agent,
  });
  const lines = writeDump(await seatDump(worldOf(session)), join(dir, "seat"));
  io.out(`session ${dir}`);
  io.out(`catalog: ${path ?? "none (built-in asset set)"}`);
  io.out(`pieces: ${installPath ?? "boxes (no TaleSpire install)"}`);
  // find_pieces reads the seat's own piece facts: measured here once, so the model's first search does not wait
  const host = new SeatHost(worldOf(session));
  const t0 = performance.now();
  let peak = process.memoryUsage().rss;
  const sample = setInterval(() => {
    peak = Math.max(peak, process.memoryUsage().rss);
  }, 250);
  // one line per unit of the pass (a bundle read, or kit folders measured) with its seconds: how long a 3D read waits
  let unit: { label: string; at: number } | null = null;
  const longest: Record<string, { label: string; s: number }> = {};
  const ended = (now: number): void => {
    if (!unit) return;
    const s = (now - unit.at) / 1000;
    io.err(`[seat] piece facts: ${unit.label}: ${s.toFixed(1)} s`);
    const phase = unit.label.split(" ")[0] ?? "";
    if (s > (longest[phase]?.s ?? -1)) longest[phase] = { label: unit.label, s };
  };
  try {
    const facts = await host.measurePieces((p) => {
      const now = performance.now();
      ended(now);
      unit = { label: `${p.phase} ${String(p.unit)}/${String(p.units)}`, at: now };
    });
    ended(performance.now());
    const mb = Math.round(Math.max(peak, process.memoryUsage().rss) / 1048576);
    const total = Math.round((performance.now() - t0) / 1000);
    const slowest = Object.values(longest)
      .map((l) => `${l.label} ${l.s.toFixed(1)} s`)
      .join(", ");
    if (facts !== "none")
      io.out(
        `piece facts: ${piecesDirOf(session.config)} (${facts === "unchanged" ? "up to date" : `${facts} in ${String(total)} s, peak memory ${String(mb)} MB; longest units: ${slowest || "none"}`})`,
      );
  } finally {
    clearInterval(sample);
    host.dispose();
  }
  for (const l of lines) io.out(l);
  return 0;
}

/**
 * The standard 3D renders of a finished session (render-cli, true colour, from the install the session reads), drawn
 * from the slab `finish` built with the session's own catalog and piece facts. A plan given to render-cli is built
 * again with the bundled palettes only, so what the session's catalog matched (a custom feature's piece) went missing.
 */
export function finishRenderArgs(slabFile: string, out: string, installPath: string | null): string[] {
  return [
    fileURLToPath(import.meta.resolve("tsx/cli")),
    join(REPO_ROOT, "packages", "render-cli", "src", "index.ts"),
    "3d",
    "--slab",
    slabFile,
    "--colour",
    "true",
    "--sheet",
    "--out",
    out,
    ...(installPath !== null ? ["--install", installPath] : ["--boxes"]),
  ];
}

async function cmdFinish(session: Session, flags: Map<string, string | true>, io: Io): Promise<number> {
  const unlock = lock(session.dir);
  let seat: Seat | null = null;
  try {
    seat = await replay(worldOf(session), session.events);
    const plan = seat.host.getPlan();
    if (!plan) throw new SeatError("the session has no plan yet");
    const dir = join(session.dir, "final");
    mkdirSync(dir, { recursive: true });
    const planFile = join(dir, "plan.json");
    writeFileSync(planFile, `${JSON.stringify(plan, null, 2)}\n`);
    // the build, as BuildService runs it (the compile worker's backend)
    const bundle = createCoreCompileBackend().compile(seat.host.compileInput(plan), () => undefined);
    writeFileSync(join(dir, "slab.txt"), `${bundle.chunks.map((c) => c.slab).join("\n")}\n`);
    const status = statusOf(seat);
    const events = seat.host.events;
    const calls = events.filter((x) => x.type === "tool_call_finished");
    const byTool: Record<string, { calls: number; rejected: number }> = {};
    for (const c of calls) {
      const t = (byTool[c.name] ??= { calls: 0, rejected: 0 });
      t.calls++;
      if (!c.ok) t.rejected++;
    }
    const conv = seat.host.conv();
    const summary = {
      session: session.dir,
      systemPromptVersion: conv.systemPromptVersion,
      toolsVersion: conv.toolsVersion,
      model: conv.selection,
      head: status.head,
      gmMessages: session.events.filter((x) => x.kind === "gm").length,
      keepGoing: session.events.filter((x) => x.kind === "continue").length,
      steps: session.events.filter((x) => x.kind === "step").length,
      tools: byTool,
      pictures: conv.items.reduce(
        (n, i) =>
          n +
          (i.type === "tool_results"
            ? i.results.filter((r) =>
                r.content.some((c) => c.type === "text" && c.text.startsWith("3D PICTURE")),
              ).length
            : 0),
        0,
      ),
      build: {
        chunks: bundle.stats.totalChunks,
        assets: bundle.stats.totalAssets,
        slabChars: bundle.chunks.reduce((n, c) => n + c.slab.length, 0),
        errors: bundle.diagnostics.filter((d) => d.severity === "error").length,
        warnings: bundle.diagnostics.filter((d) => d.severity === "warning").length,
        substitutions: bundle.substitutions.length,
      },
      outstandingIssues: lastOutstanding(seat),
    };
    writeFileSync(join(dir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
    io.out(`plan v${String(status.head)}: ${planFile}`);
    io.out(
      `slab (${String(bundle.chunks.length)} chunk(s), ${String(bundle.stats.totalAssets)} assets): ${join(dir, "slab.txt")}`,
    );
    io.out(`summary: ${join(dir, "summary.json")}`);
    if (flags.get("no-renders") === true) return 0;
    const renders = join(dir, "renders");
    const args = finishRenderArgs(join(dir, "slab.txt"), renders, session.config.installPath);
    const r = spawnSync(process.execPath, args, {
      cwd: REPO_ROOT,
      stdio: ["ignore", "pipe", "pipe"],
      encoding: "utf8",
    });
    writeFileSync(join(dir, "renders.log"), `${r.stdout}\n${r.stderr}`);
    io.out(`3D renders: ${renders} (exit ${String(r.status)}; log ${join(dir, "renders.log")})`);
    return r.status ?? 1;
  } finally {
    seat?.host.dispose();
    unlock();
  }
}

function lastOutstanding(seat: Seat): unknown {
  for (let i = seat.host.events.length - 1; i >= 0; i--) {
    const e = seat.host.events[i];
    if (e?.type === "turn_finished" || e?.type === "turn_failed") return e.outstandingIssues ?? null;
  }
  return null;
}

export async function runSeat(argv: readonly string[], io: Io, cwd = process.cwd()): Promise<number> {
  const { pos, flags } = parse(argv);
  const cmd = pos[0];
  const idle = str(flags, "idle-minutes");
  const idleMs = idle !== undefined ? Number(idle) * 60_000 : undefined;
  if (idleMs !== undefined && !(idleMs >= 0)) throw new SeatError("--idle-minutes: a number of minutes");
  switch (cmd) {
    case "dump": {
      const { path, catalog } = catalogOf(flags, cwd);
      const out = resolve(cwd, str(flags, "out") ?? join(SEAT_DIR, "dump"));
      const config: SessionConfig = {
        format: "slabyrinth/seat-session@1",
        id: "dump",
        createdAt: new Date().toISOString(),
        catalogPath: path,
        installPath: null,
        meshCacheDir: MESH_CACHE,
        selection: { providerId: "anthropic", modelId: DEFAULT_MODEL_ID, effort: "medium" },
        agent: {},
      };
      for (const l of writeDump(await seatDump({ config, catalog, session: null }), out)) io.out(l);
      return 0;
    }
    case "new":
      return cmdNew(pos, flags, io, cwd);
    case "gm": {
      const session = Session.open(sessionDir(pos[1], cwd));
      const text = textArg(pos, flags, cwd, "GM message");
      const answersFile = str(flags, "answers");
      const e: NewEvent = { kind: "gm", text };
      if (answersFile !== undefined)
        e.answers = readJson(resolve(cwd, answersFile)) as Record<string, string | null>;
      return record(session, e, io, { ...(idleMs !== undefined ? { idleMs } : {}), lead: true });
    }
    case "continue": {
      const session = Session.open(sessionDir(pos[1], cwd));
      return record(session, { kind: "continue" }, io, {
        ...(idleMs !== undefined ? { idleMs } : {}),
        lead: true,
      });
    }
    case "call": {
      const session = Session.open(sessionDir(pos[1], cwd));
      const file = pos[2];
      if (file === undefined) throw new SeatError("give the call file: seat call <session> <call.json>");
      let raw: unknown;
      try {
        raw = parseJsonText(readFileSync(resolve(cwd, file), "utf8"));
      } catch (err) {
        throw new SeatError(
          `${file} is not valid JSON (${err instanceof Error ? err.message : String(err)}); fix it and call again`,
        );
      }
      const step = stepOf(raw);
      if (step.calls.some((c) => c.tool === "view_map_image"))
        io.err(`[seat] note: ${NO_MAP_IMAGE} The app's own answer to a failed map image follows.`);
      return record(session, { kind: "step", step }, io, { lead: false });
    }
    case "reply": {
      const session = Session.open(sessionDir(pos[1], cwd));
      const text = textArg(pos, flags, cwd, "reply");
      return record(session, { kind: "step", step: { say: text, calls: [] } }, io, { lead: false });
    }
    case "status": {
      const session = Session.open(sessionDir(pos[1], cwd));
      const seat = await replay(worldOf(session), session.events);
      try {
        io.out(statusLine(statusOf(seat)));
        io.out(`events: ${String(session.events.length)}; calls log: ${join(session.dir, "calls.jsonl")}`);
      } finally {
        seat.host.dispose();
      }
      return 0;
    }
    case "finish":
      return cmdFinish(Session.open(sessionDir(pos[1], cwd)), flags, io);
    default:
      io.err(USAGE);
      return cmd === undefined || cmd === "help" ? 0 : 2;
  }
}

const invoked = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === invoked) {
  const io: Io = {
    out: (s) => {
      process.stdout.write(`${s}\n`);
    },
    err: (s) => {
      process.stderr.write(`${s}\n`);
    },
  };
  void runSeat(process.argv.slice(2), io)
    .catch((err: unknown) => {
      if (err instanceof SeatError) io.err(`seat: ${err.message}`);
      else io.err(`seat failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
      return err instanceof SeatError ? 2 : 1;
    })
    .then((code) => {
      // the engine's parked request and any piece reader left waiting must not keep the process alive
      process.exit(code);
    });
}
