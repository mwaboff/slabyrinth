/**
 * The seat's session folder: its settings (`session.json`) and its log (`log.jsonl`, one event per line). The log is
 * the whole truth: every command rebuilds the conversation by driving the engine through the logged events again
 * (seatEngine.ts), then adds its own event. Nothing else in the folder is read back except the picture cache.
 */
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseJsonText } from "@slabyrinth/core";
import type { ModelSelection } from "../../src/main/agent/provider/types";

export const SESSION_FORMAT = "slabyrinth/seat-session@1";

/** Virtual time a model step takes (from its request to the next). */
export const MODEL_STEP_MS = 30_000;
/**
 * Virtual time the GM takes to answer or press "Keep going" (default of `--idle-minutes`): 2 minutes, so with the
 * model's last step the gap stays under the app's 5-minute cold cache and stale pictures go only past the warm limit.
 */
export const GM_IDLE_MS = 120_000;

export interface SessionConfig {
  format: typeof SESSION_FORMAT;
  /** Seeds the session's ids, plan seeds and plan ids, so a replay gives the same conversation. */
  id: string;
  createdAt: string;
  /** The user's catalog index (read-only), or null for the built-in asset set. */
  catalogPath: string | null;
  /** The TaleSpire install the pictures read pieces from (read-only), or null: every piece a box ("not found"). */
  installPath: string | null;
  /** Where the pieces read from the install are cached (git-ignored). */
  meshCacheDir: string;
  selection: ModelSelection;
  /** The GM's AI settings (Settings › AI); absent fields are the app's defaults. */
  agent: { maxRevisionsPerTurn?: number; maxPicturesPerTurn?: number; view3d?: boolean };
}

/** One step of the model: optional text, then tool calls in order (none: a final reply that ends the turn). */
export interface StepInput {
  say?: string;
  calls: Array<{ tool: string; input: unknown }>;
}

interface EventBase {
  /** Virtual time of the event (ms): real time, or the GM's pause when one was given. */
  at: number;
  /** Real time when the event was logged (ms). */
  realAt: number;
  /** Content blocks of the conversation the model had been shown after this event. */
  shown: number;
  /** Hash of the transcript after this event: a replay that differs stops instead of answering wrongly. */
  digest: string;
}

export type SeatEvent =
  | (EventBase & {
      kind: "gm";
      text: string;
      /** Answers to a pending question card, by question id (absent ones are sent as unanswered). */
      answers?: Record<string, string | null>;
    })
  | (EventBase & { kind: "continue" })
  | (EventBase & { kind: "step"; step: StepInput });

export type NewEvent =
  | { kind: "gm"; text: string; answers?: Record<string, string | null> }
  | { kind: "continue" }
  | { kind: "step"; step: StepInput };

export class Session {
  constructor(
    readonly dir: string,
    readonly config: SessionConfig,
    readonly events: SeatEvent[],
  ) {}

  static create(dir: string, c: Omit<SessionConfig, "format" | "id" | "createdAt">): Session {
    if (existsSync(join(dir, "session.json"))) throw new SeatError(`a session already exists in ${dir}`);
    mkdirSync(dir, { recursive: true });
    const config: SessionConfig = {
      format: SESSION_FORMAT,
      id: randomBytes(8).toString("hex"),
      createdAt: new Date().toISOString(),
      ...c,
    };
    writeFileSync(join(dir, "session.json"), `${JSON.stringify(config, null, 2)}\n`);
    writeFileSync(join(dir, "log.jsonl"), "");
    return new Session(dir, config, []);
  }

  static open(dir: string): Session {
    const file = join(dir, "session.json");
    if (!existsSync(file)) throw new SeatError(`no seat session in ${dir} (start one with "seat new")`);
    const raw = readJson(file) as { format?: unknown } | null;
    if (raw?.format !== SESSION_FORMAT) throw new SeatError(`${file} is not a seat session`);
    const config = raw as SessionConfig;
    const events = readFileSync(join(dir, "log.jsonl"), "utf8")
      .split("\n")
      .filter((l) => l.trim().length > 0)
      .map((l) => parseJsonText(l) as unknown as SeatEvent);
    return new Session(dir, config, events);
  }

  /**
   * The virtual time of a new event: a fixed gap after the last one, never how fast the lead or the model worked (the
   * engine drops stale pictures at a GM message by the time since the last request). `idleMs` overrides the gap.
   */
  nextTime(kind: NewEvent["kind"], idleMs?: number): { at: number; realAt: number } {
    const realAt = Date.now();
    const last = this.events.at(-1);
    if (!last) return { at: Date.parse(this.config.createdAt), realAt };
    const gap = idleMs ?? (kind === "step" ? MODEL_STEP_MS : GM_IDLE_MS);
    return { at: last.at + gap, realAt };
  }

  append(e: SeatEvent): void {
    this.events.push(e);
    appendFileSync(join(this.dir, "log.jsonl"), `${JSON.stringify(e)}\n`);
  }

  /** The folder for command number `n`'s output (created). */
  outDir(n: number, what: string): string {
    const d = join(this.dir, "out", `${String(n).padStart(4, "0")}-${what}`);
    mkdirSync(d, { recursive: true });
    return d;
  }

  /** A file in the session's own cache (pictures made once are served again on replay). */
  cacheFile(kind: string, key: string): string {
    const d = join(this.dir, "cache", kind);
    mkdirSync(d, { recursive: true });
    return join(d, `${key}.json`);
  }
}

/** A JSON file the seat itself wrote, or one the lead or the model wrote for it (checked where it is used). */
export function readJson(file: string): unknown {
  return parseJsonText(readFileSync(file, "utf8"));
}

/** A refusal of the seat itself (bad command, wrong moment): printed plainly, nothing logged. */
export class SeatError extends Error {}

export function sha(s: string | Uint8Array): string {
  return createHash("sha256").update(s).digest("hex");
}

/** A deterministic 32-bit generator (mulberry32) from a string seed: the session's plan seeds. */
export function seededRandom32(seed: string): () => number {
  let a = Number.parseInt(sha(seed).slice(0, 8), 16) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}

/** A version-4-shaped uuid derived from a seed and a counter (the session's plan ids). */
export function derivedUuid(seed: string, n: number): string {
  const h = sha(`${seed}:${String(n)}`);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
