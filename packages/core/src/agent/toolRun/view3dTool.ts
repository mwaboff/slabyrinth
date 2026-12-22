/**
 * view_build_3d (tools-1.11.0 on): the app's 3D pictures of the current build for the model. One picture (a numbered
 * sheet of up to 4 views) with a caption per view and the app's text after it: the faults measured on the pieces in
 * view, and the views worth a look next. The same content carries the one look the engine gives the model after a
 * conversation's first draft (`picturesContent`), so the text is written once, here, with the tool version.
 *
 * The first text block always starts with PICTURES_HEADER and the version shown, so the engine can tell which version
 * a picture in the transcript shows (`pictureVersionOf`) and, once a newer version is built, replace the picture by
 * DROPPED_PICTURE_TEXT (`withoutPicture`): the captions and findings stay, the pixels go.
 */
import type { MapPlan } from "../../contracts/plan";
import type { ResolvedPlan } from "../../contracts/resolved";
import { builtThings, shareOfSpace } from "../../review";
import {
  validateToolInput,
  validateViewBuild3dBeforeCloseUps,
  validateViewBuild3dBeforeColour,
} from "../inputs";
import { toolsForConversation } from "../serialize";
import type { Render3dRequest, Render3dResult, ToolOutcome, ToolResultContent } from "../tools";
import type { ToolRunCtx } from "./context";
import type { AgentToolContext } from "./ports";
import { base64, fail, noPlan, unavailable, unknownLevel } from "./results";

/** Error code the engine puts on a refusal because this message's pictures are spent (see `pictureRefusal`). */
export const PICTURE_BUDGET_CODE = "picture_budget";
/** The same for a close-up (tools-1.14.0 on): the message's close-ups are spent. */
export const CLOSE_UP_BUDGET_CODE = "close_up_budget";
/** The same for a close-up of an assembly whose close-ups for the message are spent. */
export const ASSEMBLY_CLOSE_UP_BUDGET_CODE = "assembly_close_up_budget";

/** The hints after a refusal for a spent budget (each signed with its refusal). */
const BUDGET_HINTS: Readonly<Record<string, string>> = {
  [CLOSE_UP_BUDGET_CODE]:
    "no more close-ups until the GM's next message: go by the checks in write_assembly's results, and tell the GM what is left",
  [ASSEMBLY_CLOSE_UP_BUDGET_CODE]:
    "no more close-ups of it until the GM's next message: go by the checks in write_assembly's results, and tell the GM what is left",
  [PICTURE_BUDGET_CODE]:
    'no more pictures until the GM\'s next message: use view_plan (format "ascii") or the results you already have',
};

export const PICTURES_HEADER = "3D PICTURE of plan v";
const HEADER_RE = /^3D PICTURE of plan v(\d+)\b/;

/** What a picture becomes in the transcript once a newer version is built. */
export const DROPPED_PICTURE_TEXT =
  "(The picture itself was removed from the conversation once the plan moved to another version; the captions above are what it showed.)";

/** Why the model got the picture: it asked, or the app's one look after the first draft. */
export type PictureCause = "asked" | "first_draft";

/** What the colours of an asked picture are, after the header (by kind: the words every tools version got). */
const COLOUR_WORDS: Record<NonNullable<Render3dRequest["colour"]>, string> = {
  kind: "flat colours by kind of piece, not the game's look",
  true: "the game's colours where known, else by kind of piece",
  both: "each view twice side by side: by kind of piece, then the game's colours where known",
};

/**
 * The content of a 3D picture result: header and captions, the picture, then the app's findings and suggestions.
 * `colour`: what the picture was asked in (absent: by kind; the app's first-draft look is always by kind). `question`:
 * what the model is asked of the picture before it reads the findings.
 */
export function picturesContent(
  version: number,
  r: Render3dResult,
  cause: PictureCause,
  colour: Render3dRequest["colour"] = "kind",
  question?: string,
): ToolResultContent[] {
  const lead =
    cause === "first_draft"
      ? `${PICTURES_HEADER}${String(version)}: the app's one look at your first draft in 3D (flat colours by kind of piece, not the game's look). Check it before you tell the GM the draft is done.`
      : `${PICTURES_HEADER}${String(version)} (${COLOUR_WORDS[colour]}).`;
  const out: ToolResultContent[] = [
    { type: "text", text: [lead, ...r.captions].join("\n") },
    { type: "image", mediaType: "image/png", dataBase64: base64(r.png) },
  ];
  if (question !== undefined) out.push({ type: "text", text: question });
  const after = r.suggestions.trim();
  if (after !== "") out.push({ type: "text", text: after });
  return out;
}

/**
 * What a close-up asks before its faults (new working text): a model that is given a list of faults first checks the
 * faults, and never whether the thing is like what was asked for. With a placement, how much of its space it fills: a
 * main thing came out small for its hall, and nothing said so.
 */
function likenessQuestion(shot: string, resolved: ResolvedPlan | null): string {
  const id = shot.startsWith("close:") ? shot.slice("close:".length) : null;
  const shares = (resolved?.levels ?? []).flatMap((L) => {
    const thing = builtThings(L).find((a) => a.id === id);
    const s = thing ? shareOfSpace(L, thing) : null;
    if (s === null) return [];
    const space = s.area ? (s.area.name ?? s.area.id) : `the open ground of level ${L.id}`;
    const percent = Math.round((100 * s.taken) / s.of);
    return [
      ` It takes ${String(s.taken)} of the ${String(s.of)} cells of ${space} (${percent < 1 ? "under 1" : String(percent)} %).`,
    ];
  });
  return `First its likeness, then the faults: would someone who had not read the request name this thing from its outline, and which single change to that outline would help most?${shares[0] ?? ""}`;
}

/**
 * The line a first draft's create_plan result carries when the app's one look could not be made (tools-1.12.0 on,
 * `saysWhenNoLook`): the header, why in a few plain words (also what the GM's look row shows), and what the model may
 * do. It never starts with PICTURES_HEADER, so it is never taken for a picture (the renderer's Look3dRow reads it).
 */
export const NO_LOOK_HEADER = "NO 3D PICTURE of plan v";

/** Why the app's look at a first draft was not made, worded for the model and the GM alike. */
export type NoLookReason =
  | { kind: "off" }
  | { kind: "none_allowed" }
  | { kind: "no_images" }
  | { kind: "unavailable" }
  | { kind: "budget" }
  | { kind: "failed"; what: keyof typeof FAILED_WORDS };

/** How a picture that was tried failed, in fixed words (an error's own text, with its paths, never reaches the model). */
const FAILED_WORDS = {
  timeout: "the 3D view took too long",
  too_big: "the map is too big to show in 3D on this PC",
  restarted: "the 3D view was restarted",
  error: "the 3D view failed inside the app",
} as const;

function noLookWhy(r: NoLookReason): { why: string; next: string } {
  const ask = "You may ask for one with view_build_3d.";
  switch (r.kind) {
    case "off":
      return {
        why: "3D pictures are turned off (Settings › AI › 3D view)",
        next: 'view_build_3d is off too: check the draft with view_map_image or view_plan (format "ascii").',
      };
    case "none_allowed":
      return {
        why: "no 3D pictures are allowed per message (Settings › AI › 3D view)",
        next: 'view_build_3d is off too: check the draft with view_map_image or view_plan (format "ascii").',
      };
    case "no_images":
      return {
        why: "the model in use does not read pictures",
        next: 'check the draft with view_plan (format "ascii").',
      };
    case "unavailable":
      return { why: "3D pictures are not available in this session", next: ask };
    case "budget":
      return {
        why: "this message's 3D pictures are used up",
        next: "You may ask for one with view_build_3d after the GM's next message.",
      };
    case "failed":
      return { why: `the picture could not be made: ${FAILED_WORDS[r.what]}`, next: ask };
  }
}

/** The no-look line appended to a first draft's create_plan result (see NO_LOOK_HEADER). */
export function noLookContent(version: number, reason: NoLookReason): ToolResultContent[] {
  const { why, next } = noLookWhy(reason);
  return [
    {
      type: "text",
      text: `${NO_LOOK_HEADER}${String(version)}: ${why}.\nThe app did not look at your first draft in 3D. ${next}`,
    },
  ];
}

const TOOLS_RE = /^tools-(\d+)\.(\d+)\.(\d+)$/;

/**
 * Whether a conversation on `toolsVersion` is told when the first-draft look could not be made (tools-1.12.0 on).
 * Released tool versions (tools-1.11.0 and older) and an unparseable version get exactly what they got before: no
 * line at all.
 */
export const saysWhenNoLook = (toolsVersion: string | undefined): boolean => since(toolsVersion, 12);

/** Whether a conversation on `toolsVersion` is asked about a close-up's likeness (tools-1.15.0 on). */
export const asksLikeness = (toolsVersion: string | undefined): boolean => since(toolsVersion, 15);

/** Whether `toolsVersion` is tools-1.<minor>.0 or later; an unparseable one is not. */
function since(toolsVersion: string | undefined, minor: number): boolean {
  const m = TOOLS_RE.exec(toolsVersion ?? "");
  return m !== null && (Number(m[1]) > 1 || (Number(m[1]) === 1 && Number(m[2]) >= minor));
}

/**
 * Whether a conversation on `toolsVersion` may ask view_build_3d for its colours: exactly when the tool list it is
 * served (`toolsForConversation`) shows `colour` (tools-1.13.0 on, and the working list a conversation with no
 * published version gets). A conversation on tools-1.7.0 to 1.12.0 is held to the schema it was shown: a colour is
 * refused as an unknown field, as before, and its pictures stay by kind. A context that names no version (a caller
 * that did not say) is refused too.
 */
export function offersColour(toolsVersion: string | undefined): boolean {
  if (toolsVersion === undefined) return false;
  const view = toolsForConversation(true, toolsVersion).find((t) => t.name === "view_build_3d");
  const props = (view?.inputSchema as { properties?: Record<string, unknown> } | undefined)?.properties;
  return props?.["colour"] !== undefined;
}

/**
 * Whether a conversation on `toolsVersion` may ask view_build_3d for close-ups (close:<placement id>, design:<assembly
 * id>): exactly when the tool list it is served shows them in the views' pattern (tools-1.14.0 on). A conversation on
 * tools-1.13.0 or older is held to the views it was shown: a close-up is refused as an invalid view name, as before.
 */
export function offersCloseUps(toolsVersion: string | undefined): boolean {
  if (toolsVersion === undefined) return false;
  const view = toolsForConversation(true, toolsVersion).find((t) => t.name === "view_build_3d");
  const props = (
    view?.inputSchema as { properties?: Record<string, { items?: { pattern?: string } }> } | undefined
  )?.properties;
  return props?.["shots"]?.items?.pattern?.includes("close") === true;
}

/** A close-up's name (close:<placement id> or design:<assembly id>). */
export const isCloseUp = (shot: string): boolean => shot.startsWith("close:") || shot.startsWith("design:");

/**
 * The plan version the 3D picture in a tool result shows (the text block that starts with PICTURES_HEADER: the whole
 * result of view_build_3d, or the look appended to a first draft's create_plan result), or null when it has none.
 */
export function pictureVersionOf(content: readonly ToolResultContent[]): number | null {
  for (const c of content) {
    if (c.type !== "text") continue;
    const m = HEADER_RE.exec(c.text);
    if (m?.[1] !== undefined) return Number(m[1]);
  }
  return null;
}

/** A 3D picture result with its picture replaced by DROPPED_PICTURE_TEXT (unchanged when it has none). */
export function withoutPicture(content: readonly ToolResultContent[]): ToolResultContent[] {
  return content.map((c) => (c.type === "image" ? { type: "text", text: DROPPED_PICTURE_TEXT } : c));
}

/** The level a level: view names that the plan does not have (null when every named level exists). */
function missingLevel(plan: MapPlan, shots: readonly string[]): string | null {
  for (const s of shots)
    if (s.startsWith("level:")) {
      const id = s.slice("level:".length);
      if (!plan.levels.some((l) => l.id === id)) return id;
    }
  return null;
}

export async function runViewBuild3d(
  r: ToolRunCtx,
  ctx: AgentToolContext,
  input: unknown,
): Promise<ToolOutcome> {
  const tool = "view_build_3d";
  // a conversation is held to the schema its tools version showed it (the colour option is tools-1.13.0 on, the
  // close-ups tools-1.14.0 on)
  const v = offersCloseUps(ctx.toolsVersion)
    ? validateToolInput(tool, input)
    : offersColour(ctx.toolsVersion)
      ? validateViewBuild3dBeforeCloseUps(input)
      : validateViewBuild3dBeforeColour(input);
  if (!v.ok) return fail(tool, ctx.head, v.errors);
  const plan = ctx.plan;
  if (plan === null) return noPlan(tool, "there is nothing built to look at yet: call create_plan first");
  const render = ctx.render3d ?? null;
  if (render === null)
    return unavailable(
      tool,
      ctx.head,
      "3D pictures are not available now: the GM turned them off or allows none per message (Settings › AI › 3D view), or the model in use does not read images",
      'use view_map_image or view_plan with format "ascii" instead; mention it to the GM only if a 3D check matters',
    );
  const shots = v.value.shots ?? [];
  const missing = missingLevel(plan, shots);
  if (missing !== null) return unknownLevel(tool, ctx.head, plan, "/shots", `no level "${missing}"`);
  const unknown = unknownCloseUp(plan, shots);
  if (unknown !== null) return fail(tool, ctx.head, [{ code: "invalid_input", path: "/shots", ...unknown }]);
  // a close-up is a sheet of its own: the first one named is the picture, the other names are not drawn (and the
  // result says so); it is in the game's colours unless "kind" is asked (the signed text), so the header is true
  const close = shots.find(isCloseUp);
  const notDrawn = close === undefined ? [] : shots.filter((s) => s !== close);
  const req: typeof v.value =
    close === undefined ? v.value : { shots: [close], colour: v.value.colour === "kind" ? "kind" : "true" };
  let result: Render3dResult;
  try {
    result = await render(req);
  } catch (err) {
    const code = (err as { code?: unknown } | null)?.code;
    const msg = err instanceof Error && err.message !== "" ? err.message : "the 3D picture could not be made";
    return unavailable(
      tool,
      ctx.head,
      msg,
      (typeof code === "string" ? BUDGET_HINTS[code] : undefined) ??
        'try fewer views, or use view_map_image or view_plan with format "ascii" instead',
    );
  }
  const question =
    close !== undefined && asksLikeness(ctx.toolsVersion)
      ? likenessQuestion(close, close.startsWith("close:") ? r.resolve(ctx.palettes, plan, ctx.head) : null)
      : undefined;
  const content = picturesContent(ctx.head, result, "asked", req.colour, question);
  if (notDrawn.length > 0) content.push({ type: "text", text: notDrawnWords(notDrawn) });
  return { ok: true, content };
}

/** The views a close-up's sheet leaves out, said (new working text). */
export const notDrawnWords = (names: readonly string[]): string =>
  `Not drawn: ${names.join(", ")}. A close-up is a picture of its own, one per call: ask for the others in later calls.`;

/**
 * The first close-up whose id the plan does not have as that kind of thing, with what to ask instead (new working
 * text); null when every close-up names a placement of an assembly (close:) or an assembly (design:).
 */
function unknownCloseUp(plan: MapPlan, shots: readonly string[]): { msg: string; hint: string } | null {
  const placements = plan.levels.flatMap((l) => (l.stamps ?? []).filter((s) => s.assembly !== undefined));
  const designs = plan.assemblies ?? [];
  const list = (ids: readonly string[]): string => (ids.length > 0 ? ids.join(", ") : "none yet");
  for (const s of shots) {
    if (s.startsWith("close:")) {
      const id = s.slice("close:".length);
      if (placements.some((p) => p.id === id)) continue;
      const design = designs.find((a) => a.id === id);
      if (design)
        return {
          msg: `"${id}" is an assembly, not a placement`,
          hint: `its placements: ${list(placements.filter((p) => p.assembly === id).map((p) => `close:${p.id}`))}; or design:${id} to see it alone`,
        };
      return {
        msg: `no placement "${id}"`,
        hint: `placements of assemblies: ${list(placements.map((p) => `close:${p.id}`))}`,
      };
    }
    if (s.startsWith("design:")) {
      const id = s.slice("design:".length);
      if (designs.some((a) => a.id === id)) continue;
      return {
        msg: `no assembly "${id}"`,
        hint: `assemblies: ${list(designs.map((a) => `design:${a.id}`))}`,
      };
    }
  }
  return null;
}
