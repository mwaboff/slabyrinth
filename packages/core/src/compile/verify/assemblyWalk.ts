/**
 * Generator 9 (switch `assemblyWalk`): where people can go on, in and under an assembly (arrange/assemblyWalk.ts),
 * read in its own frame over the ground it stands on, and said: `verify_assembly_walk` for a way it states that fails
 * (warning) and a floor it states that nobody can stand on or reach (info), and the sentences the model reads after it
 * writes a design (agent/assemblyCheck.ts). The measure takes each piece's box, so every sentence that rests on a
 * guess names it: what a way goes through or holds, the piece that shuts a floor.
 */
import type { CompileDiagnosticCode } from "../../contracts/compiler";
import type { MapPlan } from "../../contracts/plan";
import { walkOf, type WalkFloor, type WalkResult } from "../../arrange/assemblyWalk";
import { poseOf } from "../../arrange/jointsShape";
import type { Carried, Placed } from "../../arrange/piece";
import type { Ground } from "../../arrange/walkSpace";
import { withPlanMeasures } from "../../palette/planMeasures";
import { maxOf, minOf } from "../../util/lists";
import type { PieceFinding } from "./joints";
import { round2 } from "./words";

export const WALK_CODE = "verify_assembly_walk" satisfies CompileDiagnosticCode;

/** At most this many sentences about people (contract AssemblyCheckReport.people). */
const PEOPLE_SHOWN = 4;
/** Less of a deck than this to stand on, or of that to reach, is told. */
const DECK_SHARE = 0.5;

/** Where people can go on a design as `laid`, with the floors and ways it states, over `ground` (heights in its frame). */
export function designWalk(plan: MapPlan, laid: readonly Placed[], own: Carried, ground: Ground): WalkResult {
  const nameOf = (asset: string): string => plan.pieces?.[asset.toLowerCase()]?.name ?? "a piece";
  return withPlanMeasures(plan, () =>
    walkOf(
      laid.map((p) => ({ pose: poseOf(p), name: nameOf(p.piece.variant.wanted) })),
      { ...own, ground },
    ),
  );
}

const point = (p: readonly number[]): string => `(${p.map((v) => String(round2(v))).join(", ")})`;

/** What is wrong with the ways and decks of a thing named `name`. */
export function walkFindings(name: string, r: WalkResult): PieceFinding[] {
  const ways = r.ways
    .filter((w) => !w.verdict.ok)
    .map(({ way, verdict }): PieceFinding => ({
      severity: "warning",
      code: WALK_CODE,
      count: 1,
      message: `the way of ${name} from ${point(way.from)} to ${point(way.to)} fails: ${verdict.why}`,
      hint: "Change the pieces there, or start and end the way where people stand on both sides of a door or beside a ladder.",
      path: "",
      at: way.from,
    }));
  const decks = r.decks.flatMap(({ deck, stands, reached }): PieceFinding[] => {
    const middle = (k: 0 | 1): number => {
      const all = deck.corners.map((c) => c[k]);
      return (minOf(all) + maxOf(all)) / 2;
    };
    const at = [middle(0), deck.y, middle(1)] as const;
    // (a round body's own floor is there for people: one none of them gets to is a fault, not a note)
    const severity = deck.floor && (stands === 0 || reached === 0) ? "warning" : "info";
    const note = (message: string, hint: string): PieceFinding[] => [
      { severity, code: WALK_CODE, count: 1, message, hint, path: "", at },
    ];
    const where = `the floor of ${name} at height ${String(round2(deck.y))}`;
    if (stands < DECK_SHARE)
      return note(
        `people can stand on ${stands === 0 ? "none" : `only ${percent(stands)}`} of ${where}`,
        "Lay pieces with their tops at that height all over it, and keep 2 tiles free above it; if people are not meant to stand there, leave it.",
      );
    if (reached >= DECK_SHARE) return [];
    const why = r.floors.find((f) => !f.reached && deck.y >= f.lo - 0.3 && deck.y <= f.hi + 0.3)?.why;
    return note(
      `people reach ${reached === 0 ? "none" : `only ${percent(reached)}`} of ${where}${why === undefined ? "" : `: ${why}`}`,
      "Lead steps no higher than 0.5 up to it, or a ladder with a way (ways); if people are not meant to go there, leave it.",
    );
  });
  return [...ways, ...decks];
}

const percent = (share: number): string => `${String(Math.round(share * 100))} %`;

/**
 * Where people can go, a sentence each: the floors meant for them that they do not reach, then its largest floors, then
 * the ways that hold and what they rest on. The unreached floors there is no room for share one last sentence: what the
 * model is not told of, it takes to be well.
 */
export function peopleWords(r: WalkResult): string[] {
  const ways = r.ways
    .filter((w) => w.verdict.ok)
    .map(({ way, verdict }) => `The way from ${point(way.from)} to ${point(way.to)} holds: ${verdict.why}.`);
  const meant = r.floors.filter((f) => f.meant === true);
  const floors = [...meant, ...r.floors.filter((f) => f.reached)];
  const shut = r.floors.filter((f) => !f.reached);
  const room = PEOPLE_SHOWN - Math.min(ways.length, 2);
  // (a sentence is kept for the rest, where there is a rest)
  const told = floors.slice(0, shut.length > Math.min(meant.length, room) ? room - 1 : room);
  const rest = shut.filter((f) => !told.includes(f));
  return [
    ...told.map((f) => `${upper(floorName(f))}, ${sizeOf(f)}: ${reachedWords(f)}.`),
    ...(rest.length > 0 ? [`Also NOT reached: ${listed(rest)}.`] : []),
    ...ways,
  ].slice(0, PEOPLE_SHOWN);
}

const reachedWords = (f: WalkFloor): string =>
  f.reached ? `reached${f.byWay ? " by a way" : ""}` : `NOT reached, ${f.why ?? "and why is not known"}`;
const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const sizeOf = (f: WalkFloor): string => `${String(Math.round(f.area * 10) / 10)} square tiles`;

function floorName(f: WalkFloor): string {
  if (f.ground) return f.reached && !f.byWay ? "the ground under it" : "the ground inside it";
  const high =
    f.hi - f.lo < 0.3
      ? `at ${String(round2(f.hi))}`
      : `from ${String(round2(f.lo))} up to ${String(round2(f.hi))}`;
  return `a floor ${f.covered ? "inside " : ""}${high}`;
}

/** Up to three floors by name, and how many more. */
function listed(floors: readonly WalkFloor[]): string {
  const more = floors.length - 3;
  const names = floors.slice(0, 3).map((f) => `${floorName(f)}, ${sizeOf(f)}`);
  return `${names.join("; ")}${more > 0 ? `; and ${String(more)} more` : ""}`;
}
