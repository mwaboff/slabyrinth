/**
 * A fake ChatProvider that plays back scripted steps (tests and the eval harness's self-test). No network.
 */
import type {
  AssistantPart,
  ChatItem,
  ChatProvider,
  Cost,
  ModelDescriptor,
  ModelSelection,
  ProviderErrorInfo,
  StepEventSink,
  StepRequest,
  StepResult,
  StopReason,
  SwitchImpact,
  Usage,
} from "../provider/types";
import { staticDescriptors } from "../provider/anthropic/models";
import { ANTHROPIC_INFO } from "../provider/anthropic/provider";
import { costOf } from "../cost";
import { ProviderFailure } from "../provider/errors";
import type { Beat } from "./thoughts";

interface Streams {
  /** Before anything comes back: a slow first answer, or a request sent again after a refused beta. */
  startDelayMs?: number;
  /** Streams first, before the step's own text and calls (or before it fails or hangs). */
  stream?: Beat[];
}

export type ScriptedStep =
  | (Streams & {
      kind: "reply";
      parts: AssistantPart[];
      stopReason?: StopReason;
      usage?: Partial<Usage>;
      delayMs?: number;
      /** Test only: hold this long after the tool calls have streamed, before the step completes. */
      holdAfterToolStartMs?: number;
      streamText?: string[];
    })
  /** Fails: at once, or after what it streams (a connection lost in the middle of a thought). */
  | (Streams & { kind: "error"; info: ProviderErrorInfo })
  /**
   * Stays until stopped; `usage` is what had streamed by then, `spentCost` what the adapter priced it at. Without a
   * `stream` of its own it has said "Partial answer".
   */
  | (Streams & { kind: "hang"; usage?: Usage; spentCost?: Cost });

let counter = 0;

export function call(name: string, input: unknown, callId = `toolu_${++counter}`): AssistantPart {
  return { type: "tool_call", callId, name, input };
}
export function say(text: string): AssistantPart {
  return { type: "text", text };
}

const stopped = (): ProviderFailure =>
  new ProviderFailure({ kind: "cancelled", retryable: false, message: "Stopped." });

/** Waits; Stop ends it at once. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(stopped());
  return new Promise<void>((resolve, reject) => {
    const onStop = (): void => {
      clearTimeout(timer);
      reject(stopped());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onStop);
      resolve();
    }, ms);
    signal.addEventListener("abort", onStop, { once: true });
  });
}

export class ScriptedProvider implements ChatProvider {
  readonly id = "anthropic";
  readonly info = ANTHROPIC_INFO;
  readonly requests: StepRequest[] = [];
  private readonly steps: ScriptedStep[];
  /** Effort switches keep the cache (per-message effort) unless false. */
  perMessageEffort = true;

  constructor(steps: ScriptedStep[] | ((req: StepRequest, i: number) => ScriptedStep)) {
    this.steps = Array.isArray(steps) ? [...steps] : [];
    if (!Array.isArray(steps)) this.dynamic = steps;
  }
  private dynamic: ((req: StepRequest, i: number) => ScriptedStep) | null = null;

  /** What the engine last configured it with. */
  config: Parameters<ChatProvider["configure"]>[0] = {};
  configure(cfg: Parameters<ChatProvider["configure"]>[0]): void {
    this.config = cfg;
  }
  checkConnection(): Promise<{ ok: true }> {
    return Promise.resolve({ ok: true });
  }
  listModels(): Promise<ModelDescriptor[]> {
    return Promise.resolve(staticDescriptors());
  }
  describeSwitch(from: ModelSelection, to: ModelSelection): SwitchImpact {
    const modelChanged = from.modelId !== to.modelId;
    const reset = modelChanged || (from.effort !== to.effort && !this.perMessageEffort);
    return {
      cacheReset: reset,
      reasoningDropped: modelChanged,
      estimatedExtraCost: reset ? 0.01 : 0,
      messages: [],
    };
  }

  async runStep(request: StepRequest, onEvent: StepEventSink, signal: AbortSignal): Promise<StepResult> {
    this.requests.push(structuredClone(request));
    const i = this.requests.length - 1;
    const step = this.dynamic ? this.dynamic(request, i) : this.steps.shift();
    if (!step) throw new Error(`script exhausted at step ${i}`);
    if (step.kind === "error" && !step.stream) throw new ProviderFailure(step.info);
    if (step.startDelayMs !== undefined) await pause(step.startDelayMs, signal);
    onEvent({ type: "started", servedBy: { providerId: "anthropic", modelId: request.selection.modelId } });
    for (const b of step.stream ?? []) {
      if ("waitMs" in b) await pause(b.waitMs, signal);
      else onEvent(b);
    }
    if (step.kind === "error") throw new ProviderFailure(step.info);
    if (step.kind === "hang") {
      if (!step.stream) onEvent({ type: "text_delta", text: "Partial answer" });
      const { usage: partial, spentCost } = step;
      await new Promise<void>((_, reject) => {
        signal.addEventListener(
          "abort",
          () => {
            if (partial) onEvent({ type: "usage", usage: partial });
            const err = stopped();
            if (spentCost) err.spentCost = spentCost;
            reject(err);
          },
          { once: true },
        );
      });
      throw new Error("unreachable");
    }
    // A slow model (e2e specs observe the app mid-turn); Stop still aborts it.
    if (step.delayMs !== undefined && step.delayMs > 0) await pause(step.delayMs, signal);
    for (const t of step.streamText ?? []) onEvent({ type: "text_delta", text: t });
    for (const p of step.parts) {
      if (p.type === "tool_call") {
        onEvent({ type: "tool_call_start", callId: p.callId, name: p.name });
        onEvent({ type: "tool_call_delta", callId: p.callId, partialJson: JSON.stringify(p.input) });
        onEvent({ type: "tool_call_end", callId: p.callId });
      }
    }
    // Test only: stay mid-turn with the plan tool streamed but not yet applied (UI captures of "revising").
    if (step.holdAfterToolStartMs !== undefined && step.holdAfterToolStartMs > 0)
      await pause(step.holdAfterToolStartMs, signal);
    const usage: Usage = {
      inputTokens: 1000,
      outputTokens: 500,
      cacheReadTokens: 8000,
      cacheWriteTokens: 200,
      ...step.usage,
    };
    const stopReason: StopReason =
      step.stopReason ?? (step.parts.some((p) => p.type === "tool_call") ? "tool_use" : "end_turn");
    const spec = staticDescriptors().find((d) => d.modelId === request.selection.modelId);
    const item: Extract<ChatItem, { type: "assistant" }> = {
      type: "assistant",
      id: `a${i}`,
      turnId: request.turnId,
      parts: step.parts,
      stopReason,
      servedBy: { providerId: "anthropic", modelId: request.selection.modelId },
      usage,
      createdAt: new Date(0).toISOString(),
    };
    const result: StepResult = {
      stopReason,
      usage,
      cost: costOf(usage, spec?.pricing ?? null),
      assistant: item,
    };
    if (stopReason === "refusal") result.refusal = { category: "cyber", explanation: null };
    return result;
  }
}
