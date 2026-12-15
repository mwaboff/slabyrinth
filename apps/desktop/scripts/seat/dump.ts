/**
 * The seat dump: what the app sends the model for a new map today, taken from the request the engine makes for the
 * first step of a new conversation and the app's Anthropic request builder (never from newProject()'s defaults, which
 * are the oldest prompt and tools): the system prompt, the tool list in the order and shape it is sent, and the
 * context of the first message.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BetaTool } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { NO_MAP_IMAGE, type SeatWorld } from "./host";
import { applyEvent, newSeat, wireRequest } from "./seatEngine";

/** The tool the seat cannot answer (no canvas outside the app's renderer): left out of the seat's tool list. */
export const SEAT_LEAVES_OUT = ["view_map_image"] as const;

/** Stands in for the GM's first words (the dump is about what the app adds; the GM's text is the trial's). */
export const DUMP_GM_TEXT = "<the GM's first message>";

export interface SeatDump {
  systemPromptVersion: string;
  toolsVersion: string;
  modelId: string;
  /** The system prompt, as sent (one text block). */
  system: string;
  /** Every tool the engine sends, in order, in the request's shape. */
  tools: BetaTool[];
  /** The tools the seat offers (the engine's list without SEAT_LEAVES_OUT). */
  seatTools: BetaTool[];
  /** The app's context message after the GM's first message (session_start). */
  sessionStart: string;
  /** The whole first request (the GM's text replaced by DUMP_GM_TEXT). */
  request: ReturnType<typeof wireRequest>["params"];
}

export async function seatDump(world: SeatWorld): Promise<SeatDump> {
  const seat = await newSeat({ ...world, session: null });
  await applyEvent(seat, { kind: "gm", text: DUMP_GM_TEXT }, Date.parse(world.config.createdAt));
  const req = seat.provider.waiting;
  if (!req) throw new Error("the engine did not ask for a first step");
  const built = wireRequest(req).params;
  const conv = seat.host.conv();
  const start = conv.items.find((i) => i.type === "context" && i.reason === "session_start");
  const system = built.system;
  const tools = (built.tools ?? []) as BetaTool[];
  const out: SeatDump = {
    systemPromptVersion: conv.systemPromptVersion,
    toolsVersion: conv.toolsVersion,
    modelId: req.selection.modelId,
    system: Array.isArray(system) ? system.map((b) => b.text).join("") : (system ?? ""),
    tools,
    seatTools: tools.filter((t) => !(SEAT_LEAVES_OUT as readonly string[]).includes(t.name)),
    sessionStart: start?.type === "context" ? start.text : "",
    request: built,
  };
  seat.host.dispose();
  return out;
}

/** Writes the dump's files; returns the lines the command prints. */
export function writeDump(d: SeatDump, dir: string): string[] {
  mkdirSync(dir, { recursive: true });
  const toolsJson = `${JSON.stringify(d.tools, null, 2)}\n`;
  const seatToolsJson = `${JSON.stringify(d.seatTools, null, 2)}\n`;
  writeFileSync(join(dir, "system.txt"), d.system);
  writeFileSync(join(dir, "tools.json"), toolsJson);
  writeFileSync(join(dir, "seat-tools.json"), seatToolsJson);
  writeFileSync(join(dir, "session_start.txt"), d.sessionStart);
  writeFileSync(join(dir, "first-request.json"), `${JSON.stringify(d.request, null, 2)}\n`);
  const facts = {
    systemPromptVersion: d.systemPromptVersion,
    toolsVersion: d.toolsVersion,
    modelId: d.modelId,
    sizes: {
      systemPromptChars: d.system.length,
      toolsJsonChars: JSON.stringify(d.tools).length,
      seatToolsJsonChars: JSON.stringify(d.seatTools).length,
      sessionStartChars: d.sessionStart.length,
      perTool: Object.fromEntries(d.tools.map((t) => [t.name, JSON.stringify(t).length])),
    },
    tools: d.tools.map((t) => t.name),
    seatTools: d.seatTools.map((t) => t.name),
    leftOut: SEAT_LEAVES_OUT.map((name) => ({ name, why: NO_MAP_IMAGE })),
  };
  writeFileSync(join(dir, "seat.json"), `${JSON.stringify(facts, null, 2)}\n`);
  return [
    `system prompt ${d.systemPromptVersion}: ${String(d.system.length)} chars -> ${join(dir, "system.txt")}`,
    `tools ${d.toolsVersion} (${d.tools.map((t) => t.name).join(", ")}): ${String(facts.sizes.toolsJsonChars)} chars -> ${join(dir, "tools.json")}`,
    `seat tools (what the seat offers): ${d.seatTools.map((t) => t.name).join(", ")} -> ${join(dir, "seat-tools.json")}`,
    `left out of the seat: ${SEAT_LEAVES_OUT.join(", ")}. ${NO_MAP_IMAGE}`,
    `first-message context: ${String(d.sessionStart.length)} chars -> ${join(dir, "session_start.txt")}`,
    `the whole first request: ${join(dir, "first-request.json")}`,
  ];
}
