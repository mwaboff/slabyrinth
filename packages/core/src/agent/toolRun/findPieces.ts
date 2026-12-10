/**
 * find_pieces (generator 8; tools-1.14.0 on): a search of the user's piece index (ToolContext.pieces: the catalog with
 * the measured piece facts, agent/pieceIndex.ts). No filter: the digest. Filters: the page of hits, or, when nothing
 * matches, a plain "no piece matches" with the nearest pieces. `show`: the pieces alone in one picture when the app
 * draws them (`PieceIndex.sheet`), else what is known of them. It reads, never changes the plan, and never throws: a
 * bad input, an unknown id or theme and a failure inside the index are each answered as a rejection; no piece list at
 * all is a plain answer (NO_PIECE_LIST).
 */
import type { AssemblyPiece } from "../../contracts/plan";
import { validateToolInput, type ReportError } from "../inputs";
import { PIECE_PAGE } from "../pieceIndex";
import type { FindPiecesInput, PieceIndex, ToolOutcome, ToolResultContent } from "../tools";
import type { ToolRunCtx } from "./context";
import type { AgentToolContext } from "./ports";
import { base64, fail } from "./results";

const TOOL = "find_pieces";

/** The filters of a search (`page` and `show` are not). */
const FILTERS = ["words", "shape", "size", "kind", "colour", "use", "like", "theme"] as const;

const ID_HINT = "use an id as find_pieces shows it (its first column: 8 or more hex digits)";

/**
 * The answer whenever there is no piece list (ToolContext.pieces absent or null: TaleSpire not found, its asset library
 * unreadable, or still in its first read): a plain answer, not a rejection, so the model does not call again.
 */
export const NO_PIECE_LIST =
  "Piece search is not available now: the app has no list of TaleSpire's pieces on this computer (TaleSpire was not found, or its asset library could not be read or is still being read). Build with what the plan's words make and do not call find_pieces again this turn. If the GM wants pieces searched, tell them to check Settings › TaleSpire & assets.";

export async function runFindPieces(
  r: ToolRunCtx,
  ctx: AgentToolContext,
  input: unknown,
): Promise<ToolOutcome> {
  const v = validateToolInput(TOOL, input);
  if (!v.ok) return fail(TOOL, ctx.head, v.errors);
  const pieces = ctx.pieces ?? null;
  if (pieces === null) return { ok: true, content: [{ type: "text", text: NO_PIECE_LIST }] };
  try {
    const q = v.value;
    const refused = refusals(ctx, pieces, q);
    if (refused.length > 0) return fail(TOOL, ctx.head, refused);
    const filtered = FILTERS.some((k) => q[k] !== undefined);
    const found: ToolResultContent[] =
      filtered || q.show === undefined ? [{ type: "text", text: searchText(pieces, q) }] : [];
    const drawn = q.show !== undefined ? await shown(pieces, q.show) : [];
    return { ok: true, content: [...found, ...drawn] };
  } catch (err) {
    r.failed("find_pieces failed", err);
    return fail(TOOL, ctx.head, [
      {
        code: "unavailable",
        msg: "the piece search failed inside the app",
        hint: "try a narrower search, or go on without it",
      },
    ]);
  }
}

/** An unknown theme, and ids that are no one piece of the catalog. */
function refusals(ctx: AgentToolContext, pieces: PieceIndex, q: FindPiecesInput): ReportError[] {
  const out: ReportError[] = [];
  if (q.theme !== undefined && !ctx.catalog.themes.some((t) => t.id === q.theme))
    out.push({
      code: "theme_unknown",
      path: "/theme",
      msg: `no installed theme "${q.theme}"`,
      hint: `themes: ${ctx.catalog.themes.map((t) => t.id).join(", ")}`,
    });
  const id = (value: string, path: string): void => {
    if (pieces.snapshot(value) === null)
      out.push({ code: "piece_unknown", path, msg: `no one piece has the id "${value}"`, hint: ID_HINT });
  };
  if (q.like !== undefined) id(q.like, "/like");
  q.show?.forEach((s, i) => {
    id(s, `/show/${String(i)}`);
  });
  return out;
}

/** The search's answer: the digest, the "no piece matches" lines, or a page (its header line first, from the index). */
function searchText(pieces: PieceIndex, q: FindPiecesInput): string {
  const found = pieces.search(q);
  if (found.digest !== undefined) return found.digest;
  if (found.total > 0 && found.lines.length === 0) {
    const pages = Math.ceil(found.total / PIECE_PAGE);
    return `Page ${String(q.page ?? 1)} is past the last page (${String(pages)}): ${String(found.total)} pieces match.`;
  }
  return found.lines.join("\n");
}

const fmt = (v: number): string => String(Math.round(v * 100) / 100);

/** What is known of a piece shown by id: its name, kind, size (drawn when measured) and descriptor. */
function knownLine(id: string, p: AssemblyPiece): string {
  const s = p.visible
    ? {
        x: p.visible.max.x - p.visible.min.x,
        y: p.visible.max.y - p.visible.min.y,
        z: p.visible.max.z - p.visible.min.z,
      }
    : p.size;
  const like = p.like && p.like.length > 0 ? ` | ${p.like.join(", ")}` : "";
  return `${id} | ${p.name.replace(/[|\r\n]+/g, " ")} | ${p.kind} | ${fmt(s.x)} × ${fmt(s.y)} × ${fmt(s.z)}${like}`;
}

async function shown(pieces: PieceIndex, ids: readonly string[]): Promise<ToolResultContent[]> {
  const known = ids.flatMap((id) => {
    const p = pieces.snapshot(id);
    return p ? [{ id, p }] : [];
  });
  const lines = known.map(({ id, p }) => knownLine(id, p));
  if (!pieces.sheet)
    return [
      {
        type: "text",
        text: [
          "No picture: pictures of single pieces are not available here. What is known of them:",
          ...lines,
        ].join("\n"),
      },
    ];
  try {
    const png = await pieces.sheet(known.map(({ p }) => p.id));
    return [
      { type: "text", text: ["PIECES SHOWN (one picture, in this order):", ...lines].join("\n") },
      { type: "image", mediaType: "image/png", dataBase64: base64(png) },
    ];
  } catch {
    return [
      {
        type: "text",
        text: ["The picture of these pieces could not be made. What is known of them:", ...lines].join("\n"),
      },
    ];
  }
}
