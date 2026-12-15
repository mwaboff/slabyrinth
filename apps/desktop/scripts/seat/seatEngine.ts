/**
 * The seat's engine: the app's own SlabyrinthConversationEngine, over the seat's host (host.ts), with a provider whose
 * every step comes from outside (the model in the seat, through the session log). The engine itself runs every rule
 * of a conversation: the session-start and plan-changed context, the first-draft look, the revision limit per GM
 * message, the picture budget, stale pictures at a new message, ask_questions ending the turn, the step limit.
 *
 * Each seat command is one short process, so the conversation is rebuilt every time: a fresh engine is driven through
 * the logged events in order (ids, plan seeds, plan ids and the clock come from the session, so the replay is the same
 * conversation), and after each event the transcript must equal the logged digest. Pictures made once are served from
 * the session's cache on replay (they need the game's pieces and take seconds), so a replay shows what was shown.
 */
import {
  createToolExecutor,
  systemPromptFor,
  tellsBudgets,
  toolsForConversation,
  type AgentExecuteTool,
} from "@slabyrinth/core/agent";
import {
  DEFAULT_MAX_OUTPUT,
  MAX_STEPS_PER_TURN,
  SlabyrinthConversationEngine,
} from "../../src/main/agent/engine";
import { ProviderFailure } from "../../src/main/agent/provider/errors";
import { BetaFlags } from "../../src/main/agent/provider/anthropic/betas";
import { modelSpec, staticDescriptors } from "../../src/main/agent/provider/anthropic/models";
import {
  createAnthropicProvider,
  parseAnthropicOptions,
} from "../../src/main/agent/provider/anthropic/provider";
import { buildRequest, type BuiltRequest } from "../../src/main/agent/provider/anthropic/render";
import { DefaultProviderRegistry } from "../../src/main/agent/provider/registry";
import type {
  AssistantPart,
  ChatProvider,
  ModelDescriptor,
  ModelSelection,
  StepEventSink,
  StepRequest,
  StepResult,
  SwitchImpact,
} from "../../src/main/agent/provider/types";
import { ZERO_USAGE } from "../../src/main/agent/cost";
import { newProject } from "../../src/main/agent/testing/memoryHost";
import type { ChatEvent } from "../../src/shared/ipc";
import { agentSettings, turnLimits } from "../../src/shared/agentSettings";
import { SeatHost, type SeatWorld } from "./host";
import {
  SeatError,
  derivedUuid,
  seededRandom32,
  sha,
  type NewEvent,
  type SeatEvent,
  type StepInput,
} from "./session";

interface Parked {
  request: StepRequest;
  onEvent: StepEventSink;
  resolve: (r: StepResult) => void;
}

/**
 * The provider of the seat: it never answers by itself. When the engine asks for a step it parks the request until
 * the model in the seat gives one (`answer`).
 */
export class SeatProvider implements ChatProvider {
  readonly id = "anthropic";
  /** The app's Anthropic provider, for what it says about itself (no request is ever sent through it). */
  private readonly real = createAnthropicProvider();
  readonly info = this.real.info;
  private parked: Parked | null = null;
  private onPark: (() => void) | null = null;
  /** Steps answered so far in the session (they number the tool calls). */
  private steps = 0;

  constructor(private readonly clock: () => number) {}

  configure(): void {
    /* nothing to configure: no request leaves the process */
  }
  checkConnection(): Promise<{ ok: true }> {
    return Promise.resolve({ ok: true });
  }
  /** The bundled model table: what the app's provider answers without the network. */
  listModels(): Promise<ModelDescriptor[]> {
    return Promise.resolve(staticDescriptors());
  }
  describeSwitch(from: ModelSelection, to: ModelSelection, tokens: number): SwitchImpact {
    return this.real.describeSwitch(from, to, tokens);
  }

  /** The engine is waiting for the model's next step. */
  get waiting(): StepRequest | null {
    return this.parked?.request ?? null;
  }

  /** Resolves when the engine next asks for a step. */
  nextAsk(): Promise<"ask"> {
    return new Promise((resolve) => {
      this.onPark = () => {
        resolve("ask");
      };
    });
  }

  runStep(request: StepRequest, onEvent: StepEventSink, signal: AbortSignal): Promise<StepResult> {
    return new Promise<StepResult>((resolve, reject) => {
      this.parked = { request, onEvent, resolve };
      signal.addEventListener(
        "abort",
        () => {
          reject(new ProviderFailure({ kind: "cancelled", retryable: false, message: "Stopped." }));
        },
        { once: true },
      );
      const tell = this.onPark;
      this.onPark = null;
      tell?.();
    });
  }

  /** Gives the parked request the model's step: text, then its tool calls (none: the final reply of the turn). */
  answer(step: StepInput): void {
    const p = this.parked;
    if (!p) throw new SeatError("the app is not waiting for a step of the model");
    this.parked = null;
    const n = ++this.steps;
    const parts: AssistantPart[] = [];
    if (step.say !== undefined && step.say.length > 0) parts.push({ type: "text", text: step.say });
    step.calls.forEach((c, k) => {
      parts.push({
        type: "tool_call",
        callId: `toolu_seat${String(n).padStart(3, "0")}_${String(k + 1)}`,
        name: c.tool,
        input: c.input,
      });
    });
    const modelId = p.request.selection.modelId;
    p.onEvent({ type: "started", servedBy: { providerId: "anthropic", modelId } });
    for (const part of parts) {
      if (part.type === "text") p.onEvent({ type: "text_delta", text: part.text });
      if (part.type !== "tool_call") continue;
      p.onEvent({ type: "tool_call_start", callId: part.callId, name: part.name });
      p.onEvent({ type: "tool_call_delta", callId: part.callId, partialJson: JSON.stringify(part.input) });
      p.onEvent({ type: "tool_call_end", callId: part.callId });
    }
    const stopReason = step.calls.length > 0 ? "tool_use" : "end_turn";
    p.resolve({
      stopReason,
      usage: ZERO_USAGE,
      cost: null,
      assistant: {
        type: "assistant",
        id: `msg_seat${String(n).padStart(3, "0")}`,
        turnId: p.request.turnId,
        parts,
        stopReason,
        servedBy: { providerId: "anthropic", modelId },
        usage: ZERO_USAGE,
        createdAt: new Date(this.clock()).toISOString(),
      },
    });
  }
}

export interface Seat {
  host: SeatHost;
  engine: SlabyrinthConversationEngine;
  provider: SeatProvider;
  setClock(ms: number): void;
}

/** A fresh engine on a new map, as the app opens one: the conversation gets the engine's defaults for new ones. */
export async function newSeat(world: SeatWorld): Promise<Seat> {
  let clock = world.config.createdAt ? Date.parse(world.config.createdAt) : 0;
  const host = new SeatHost(world);
  const provider = new SeatProvider(() => clock);
  const real = createToolExecutor(undefined, (what, err) => {
    host.logger.warn(what, { error: err });
  });
  let planIds = 0;
  // the engine's own executor; only the plan id of a new plan comes from the session (the engine draws a random one)
  const executor: AgentExecuteTool = (ctx, name, input) =>
    real({ ...ctx, newPlanId: () => derivedUuid(world.config.id, ++planIds) }, name, input);
  let ids = 0;
  const engine = new SlabyrinthConversationEngine(host, {
    registry: new DefaultProviderRegistry([provider]),
    executor,
    newId: () => `seat-${String(++ids)}`,
    now: () => new Date(clock),
    random32: seededRandom32(world.config.id),
  });
  // the model list first (the app has it before a map is made), then the conversation's frozen versions
  await engine.listModels("anthropic", false);
  host.project = newProject(world.config.selection, engine.conversationDefaults(world.config.selection));
  return {
    host,
    engine,
    provider,
    setClock: (ms) => {
      clock = ms;
    },
  };
}

/** The transcript's digest (every item the model's requests are made of). */
export function digestOf(seat: Seat): string {
  return sha(JSON.stringify(seat.host.conv().items));
}

/** The last turn_finished / turn_failed event, or null before the first turn ends. */
export function lastTurnEnd(
  seat: Seat,
): Extract<ChatEvent, { type: "turn_finished" | "turn_failed" }> | null {
  for (let i = seat.host.events.length - 1; i >= 0; i--) {
    const e = seat.host.events[i];
    if (e?.type === "turn_finished" || e?.type === "turn_failed") return e;
    if (e?.type === "turn_started") return null;
  }
  return null;
}

/** Runs one event: waits until the engine asks the model for its next step or the turn has ended. */
export async function applyEvent(seat: Seat, e: NewEvent, at: number): Promise<void> {
  const { engine, provider, host } = seat;
  seat.setClock(at);
  const asked = provider.nextAsk();
  switch (e.kind) {
    case "gm": {
      if (provider.waiting)
        throw new SeatError("the model's turn is still open: it must call a tool or reply first");
      const conv = host.conv();
      const pending = conv.pendingQuestions;
      const req: Parameters<SlabyrinthConversationEngine["send"]>[0] = { text: e.text };
      if (pending) {
        // as the app's chat store sends them: every question of the card, unanswered ones as null
        const item = conv.items.find((i) => i.type === "assistant" && i.id === pending.itemId);
        const call =
          item?.type === "assistant"
            ? item.parts.find((p) => p.type === "tool_call" && p.callId === pending.callId)
            : undefined;
        const qs = (
          (call?.type === "tool_call" ? call.input : null) as { questions?: Array<{ id: string }> } | null
        )?.questions;
        const known = new Set((qs ?? []).map((q) => q.id));
        const unknown = Object.keys(e.answers ?? {}).filter((id) => !known.has(id));
        if (unknown.length > 0)
          throw new SeatError(
            `the question card has no question ${unknown.map((id) => `"${id}"`).join(", ")} (its ids: ${[...known].join(", ")})`,
          );
        req.answers = {
          callId: pending.callId,
          answers: (qs ?? []).map((q) => ({ id: q.id, answer: e.answers?.[q.id] ?? null })),
        };
      } else if (e.answers !== undefined) throw new SeatError("no question card is waiting for answers");
      await engine.send(req);
      break;
    }
    case "continue": {
      if (provider.waiting) throw new SeatError("the model's turn is still open");
      const end = lastTurnEnd(seat);
      if (
        end?.type !== "turn_finished" ||
        (end.stopReason !== "revision_limit" && end.stopReason !== "assembly_limit")
      )
        throw new SeatError(`"Keep going" is offered only after a limit stopped a turn`);
      // RevisionLimitCard: "Keep going" grants another allowance of the settings' size, of the budget it stopped on
      if (end.stopReason === "assembly_limit")
        await engine.continue({
          allowance: turnLimits(host.getSettings()).assemblyRevisions,
          budget: "assembly",
        });
      else
        await engine.continue({
          allowance: agentSettings(host.getSettings()).maxRevisionsPerTurn,
          budget: "map",
        });
      break;
    }
    case "step": {
      if (!provider.waiting) throw new SeatError("the app is waiting for the GM, not for the model");
      if (e.step.calls.length === 0 && (e.step.say ?? "").trim().length === 0)
        throw new SeatError("a reply needs text");
      provider.answer(e.step);
      break;
    }
  }
  await Promise.race([asked, engine.whenIdle()]);
}

/** Rebuilds the session's conversation from its log, checking every event against its digest. */
export async function replay(world: SeatWorld, events: readonly SeatEvent[]): Promise<Seat> {
  const seat = await newSeat(world);
  for (const [i, e] of events.entries()) {
    await applyEvent(seat, e, e.at);
    const d = digestOf(seat);
    if (d !== e.digest)
      throw new SeatError(
        `replaying the session differs from its log at event ${String(i + 1)} (${e.kind}); the session cannot go on`,
      );
  }
  return seat;
}

// ───────────────────────────── what the model is sent ─────────────────────────────

/** The request the app's Anthropic provider builds for a step (its default options; no network). */
export function wireRequest(request: StepRequest): BuiltRequest {
  const spec = modelSpec(request.selection.modelId);
  const o = parseAnthropicOptions(undefined);
  return buildRequest(request, {
    spec,
    flags: new BetaFlags(o.disabledBetas),
    effortSupported: spec !== undefined,
    cacheTtl: o.cacheTtl,
    bindingBehavior: o.bindingBehavior,
  });
}

/** The request of the model's next step as the engine makes it (stepRequest), from the conversation as it stands. */
export function currentRequest(seat: Seat): StepRequest {
  const waiting = seat.provider.waiting;
  if (waiting) return waiting;
  const c = seat.host.conv();
  return {
    conversationId: c.id,
    turnId: "seat-view",
    selection: c.selection,
    systemPrompt: systemPromptFor(c.systemPromptVersion) ?? "",
    tools: c.toolMode === "none" ? [] : toolsForConversation(c.imageToolEnabled, c.toolsVersion),
    transcript: c.items,
    maxOutputTokens: DEFAULT_MAX_OUTPUT,
    effort: c.selection.effort,
    toolMode: c.toolMode,
  };
}

/** One content block of the request's messages, in order, with the role of its message. */
export interface WireBlock {
  role: "user" | "assistant" | "system";
  block: Record<string, unknown>;
  hash: string;
}

export function wireBlocks(seat: Seat): WireBlock[] {
  const out: WireBlock[] = [];
  for (const m of wireRequest(currentRequest(seat)).params.messages) {
    const content = typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content;
    for (const b of content as unknown as Array<Record<string, unknown>>)
      out.push({ role: m.role, block: b, hash: sha(JSON.stringify(b)) });
  }
  return out;
}

/** The lead's counters for the current (or last) turn. */
export interface SeatStatus {
  /** GM messages so far ("Keep going" counts as one, as in the app). */
  turns: number;
  stepsThisTurn: number;
  /** The engine's step limit for the conversation (generator-8 texts: the settings', 60 unset; before them 24). */
  stepLimit: number;
  versionsThisTurn: number;
  revisionLimit: number;
  picturesThisTurn: number;
  pictureLimit: number;
  head: number;
  /** Who the app waits for. */
  waitingFor: "model" | "gm";
  /** How the last turn ended (when the app waits for the GM). */
  ended: string | null;
}

export function statusOf(seat: Seat): SeatStatus {
  const ev = seat.host.events;
  let start = -1;
  for (let i = ev.length - 1; i >= 0; i--)
    if (ev[i]?.type === "turn_started") {
      start = i;
      break;
    }
  const turn = start >= 0 ? ev.slice(start) : [];
  const settings = agentSettings(seat.host.getSettings());
  const end = lastTurnEnd(seat);
  const conv = seat.host.getProject()?.conversations.find((c) => !c.archived);
  return {
    turns: ev.filter((e) => e.type === "turn_started").length,
    stepsThisTurn: turn.filter((e) => e.type === "step_started").length,
    stepLimit: tellsBudgets(conv?.toolsVersion)
      ? turnLimits(seat.host.getSettings()).steps
      : MAX_STEPS_PER_TURN,
    versionsThisTurn: turn.filter((e) => e.type === "tool_call_finished" && e.newVersion !== undefined)
      .length,
    revisionLimit: settings.maxRevisionsPerTurn,
    picturesThisTurn: seat.host.picturesThisTurn,
    pictureLimit: settings.maxPicturesPerTurn,
    head: seat.host.getProject()?.history.head ?? 0,
    waitingFor: seat.provider.waiting ? "model" : "gm",
    ended:
      end === null
        ? null
        : end.type === "turn_failed"
          ? `failed: ${end.error.message}`
          : end.stopReason + (end.canContinue ? " (the GM may Keep going)" : ""),
  };
}

export function statusLine(s: SeatStatus): string {
  return [
    `turn ${String(s.turns)}`,
    `steps ${String(s.stepsThisTurn)}/${String(s.stepLimit)}`,
    `versions this message ${String(s.versionsThisTurn)}/${String(s.revisionLimit)}`,
    `pictures ${String(s.picturesThisTurn)}/${String(s.pictureLimit)}`,
    `head v${String(s.head)}`,
    s.waitingFor === "model" ? "waiting for the model" : `waiting for the GM (turn ended: ${s.ended ?? "?"})`,
  ].join(" | ");
}
