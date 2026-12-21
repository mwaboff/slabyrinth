/**
 * The seed sweep: a plan must build cleanly for any seed. Every stored plan (test/fixtures: the hand-written plans,
 * the proof plans and the generator test plans) and the plan the desktop e2e test builds, built under the newest
 * generator with fixed lists of other seeds, has no verify error, and no warning but those KNOWN_WARNINGS still lists;
 * the warnings include the playability issues (resolve/playability.ts) the build causes, and the plan's own playability
 * issues are allowed per plan by KNOWN_PLAN_ISSUES (`playability` says whose an issue is); and every unreachable
 * warning's hinted stairs op, added as the hint says, gives its rise a way up (hintsClear.ts, HINT_LEFT_STANDING).
 * The goldens pin one seed per plan; a fault that shows for a few seeds in a hundred only shows across many (a stored
 * seed is the one the plan was revised at until it built cleanly, so it says little about the others).
 *
 * Two runs share this module: test/unit/compile/seedSweep*.test.ts (part of `npm test`: a few seeds per plan plus the
 * seeds that once failed) and test/sweep/run.ts (`npm run test:sweep`: hundreds of seeds per plan, for CI).
 *
 * The seeds are fixed (no randomness): the i-th is spread over the 32-bit range by Knuth's multiplicative step. A plan
 * and seed that still fail are listed in KNOWN_FAILURES with the codes they fail with, so a fix shows as a stale entry
 * and a new failure as a new one.
 */
import { completeAuthoredPlan } from "../../src/agent/executor";
import { compileResolved } from "../../src/compile";
import type { CompileDiagnostic } from "../../src/contracts/compiler";
import {
  GENERATOR_VERSION,
  type GeneratorVersion,
  type MapPlan,
  type PlanIssue,
} from "../../src/contracts/plan";
import type { ResolvedPlan } from "../../src/contracts/resolved";
import { bundledPalettes } from "../../src/palette";
import { checkPlayability, resolvePlan } from "../../src/resolve/index";
import { generatorProfile } from "../../src/plan/generator";
import { slabCodec } from "../../src/slab";
import { GATE_CODES, gameDiagnostics, gateCounts, gateFamilies } from "./gameSeams";
import { hintsLeftStanding } from "./hintsClear";
import { GENERATOR_TEST_PLANS, loadPlan, STORED_PLANS, type StoredPlan } from "../fixtures";

/** Every stored plan the sweep builds. */
export const SWEEP_PLANS: readonly StoredPlan[] = [...STORED_PLANS, ...GENERATOR_TEST_PLANS];

/** The i-th sweep seed. */
export const sweepSeed = (i: number): number => Math.imul(i + 1, 2654435761) >>> 0;

/** The first `n` sweep seeds. */
export const sweepSeeds = (n: number): number[] => Array.from({ length: n }, (_, i) => sweepSeed(i));

/** The fast sweep's seeds per plan (`npm test`): enough to cross the rare cases, a few seconds of test time. */
export const FAST_SEEDS = sweepSeeds(3);

/**
 * Seeds that once failed, per plan (each a different cause, now fixed):
 * - heartroot-rift: a rock column was lowered below the higher of the two floors it walls in (`columnsCloseHighestFloor`);
 * - market-street: buildings met in each other's wall ring: a chimney breast in the neighbour's wall cell (443779575),
 *   a window under the neighbour's eave, a lean-to against the next house (1218333409), a party wall hosted outside the
 *   lower building (3929271828, 3049954367), a window across the joint of a lean-to (4203543429) (`buildingReach`,
 *   `lowMassesOffNeighbours`, `partyWallsOutsideTaller`, `windowsInOneVolume`);
 * - outdoor-scatter, example-b: a scattered tree's crown or a boulder in front of a door (`waysInKeepClear`).
 */
export const ONCE_FAILED: Partial<Record<StoredPlan, readonly number[]>> = {
  "heartroot-rift-v7": [2471588027],
  "market-street-v3": [1218333409, 443779575, 4203543429, 3929271828, 3049954367],
  "outdoor-scatter": [2027808452, 591706100],
  "example-b": [1457683801],
};

/** Plans and seeds that still build with errors, as "<plan>@<seed>" -> the error codes (sorted, distinct). */
export const KNOWN_FAILURES: Readonly<Record<string, readonly string[]>> = {};

/**
 * The e2e plan (apps/desktop/e2e/uiScript.ts): example-a as the model authors it (the app fills schema, generator and
 * id) with a bookshelf left in the middle of the hall. Seed 1274836067 once built a cave wall with gaps (the cave floor
 * relief rose under the level above).
 */
export function e2ePlan(seed: number): MapPlan {
  const authored = loadPlan("example-a") as unknown as Record<string, unknown> & {
    levels: Array<{ id: string; features: unknown[] }>;
  };
  for (const k of ["schema", "generator", "id", "seed"]) Reflect.deleteProperty(authored, k);
  authored.levels
    .find((l) => l.id === "l1")
    ?.features.push({ id: "shelf_mid", type: "bookshelf", at: [15, 10] });
  return completeAuthoredPlan(authored, "e2e-plan", seed) as unknown as MapPlan;
}
export const E2E_ONCE_FAILED = [1274836067, 2676017210, 3620079018, 4028937384];

/**
 * A stored plan under the newest generator (or `generator`, for a test of a released generator's switch) and another
 * seed.
 */
export const sweepPlan = (
  name: StoredPlan,
  seed: number,
  generator: GeneratorVersion = GENERATOR_VERSION,
): MapPlan => ({
  ...loadPlan(name, { generator }),
  seed,
});

/** A failed build: its error codes (sorted, distinct) and the first error's message. */
export interface SweepFailure {
  codes: string[];
  first: string;
}

/**
 * Warnings about what the test run lacks, not about the build: tests load no TaleSpire catalog, so a plan's custom
 * feature (multi-level-stairs' "brass telescope") never resolves. The sweep does not count them.
 */
export const ENVIRONMENT_WARNINGS: ReadonlySet<string> = new Set(["custom_unresolved"]);

/** The sweep seeds KNOWN_WARNINGS counts are measured over: the first this many, plus the plan's once-failed seeds. */
export const WARNING_BASIS = 150;

/**
 * Warnings stored plans still raise for some seeds (not at their stored seed: the goldens and proofs show 0), per
 * generator the builds were made at, then per plan: code -> how many of the WARNING_BASIS sweep seeds (and the
 * once-failed ones) raise it. Scoped by generator: an allowance measured at one generator covers builds at that
 * generator only (`unexpectedWarnings`), so an allowance generator 7 earned cannot hide a regression at generator 8; the
 * sweep builds at the newest generator and reads its table. Every other warning fails the sweep, and so does a count
 * that grows. The list only shrinks: a sweep of at least WARNING_BASIS seeds fails on a count that is now lower (lower
 * it) or an entry no seed raises (remove it). The causes (some of them generator 7's, kept as history):
 * - market-street-v3: line_unanchored and prop_floating (the wall at a line's end stops below the rope and the
 *   building's roof deck above it is a floor piece, which verify does not take as holding it: the line and its pieces
 *   hang free); prop_in_wall (a line's lantern 0.33 into a shop roof: the room pieces in a wing's post went with
 *   `postsAtBuildingCorners`; an upper storey's window light in a ground-storey partition that stood through the floor
 *   above, with `wallsUnderCeiling`; a tailor's bench across a lowered cell and the raised pavement, prop_sunk, with
 *   `tradePropsOnOneFloor`). The lines' own faults are gone at
 *   generator 5 (`linesClearCanopies`: a rope through a shop's awning, a lantern into a porch roof or a canopy).
 * (Gone at generator 5: props_overlap between elements is info under `layeredProps`; keep-dungeon's room pieces in a
 * wall's corner post are kept clear by the room-kind furnisher, which asks each piece's outline against the posts.)
 * - dressed-cave, heartroot-rift-v7 mount_no_wall: a dress op's thorn vines hung on a cave wall edge with no wall
 *   piece (the room recipe's board-edge torches are fixed: `mountsOnBuiltWalls`).
 * - three-step-glen-v1, terraced-hill cliff_gap: a 2-tile cliff edge with no rock in front (market-street-v3's went
 *   with `plinthUnderPorch`: a porch-fronted plinth is no longer raised twice).
 * - heartroot-rift-v7, dressed-cave(-v2), hillside-v5, smugglers-grotto-v3 prop_no_floor: a dress piece (a swamp tree base, a
 *   boulder, a moss rock) anchored on a cell whose centre has no floor piece under it (a ragged cave edge, an outcrop).
 * (Gone at generator 6, `unevenTops`: prop_floating on old-stones-glade-v6 (5, then 4; 0 once settle found a thing's
 *   support by the relation the resolver made, not by its base matching the support's rest within 0.02: pebbles and
 *   ferns set on a rock now stand on its top; the 3D scene check, which reads the game's meshes, found the ferns of two
 *   of the four seeds 0.18 and 0.45 over a rock before and nothing after), heartroot-rift-v7's 4, smugglers-grotto-v3's 16, dressed-cave's 1 and
 *   sea-grotto's 19: a landing's lantern and candles set beside a crate's top and things on stacked rocks stand on the
 *   part of the top that holds them. Verify holds a thing only to a part its own outline reaches, so these are not
 *   verify agreeing with settle: the scene check over every stored plan finds 19 floating pieces before and after.)
 * - hillside-v5 play_unreachable (the playability the build causes, `playability`): the plan's walkway climbs from its
 *   watchtower to a plateau whose edge is ragged, with no path, ramp or link up the cliff; where the walkway's top
 *   meets a pocket of that edge, the plan's own walk reaches it only across the foot of the cliff, and the plateau's
 *   rock band covers that foot with its rocks (the band's job: it keeps a gap only for links, paths and, with
 *   `bandsClearBridges`, decks). Which cells of a cliff's foot are a way is the terrain's to say, not the band's; the
 *   seeds where the plan itself has no way up are its own (KNOWN_PLAN_ISSUES). 82 before `bandsClearBridges` (a face
 *   rock over the walkway's top). What the build does wrong: its rocks close the only walk to the walkway. Allowed for
 *   now because the fix is not the band's (backlog: the terrain should give a walkway's landing a way up, or the
 *   band should keep the walk from a deck's end to the nearest open ground, which needs a walk inside the band).
 */
export const KNOWN_WARNINGS: Readonly<
  Partial<Record<GeneratorVersion, Readonly<Record<string, Readonly<Record<string, number>>>>>>
> = {
  // The newest generator's. A generator opens building exactly as the one before (golden/newest/opening.test.ts), so
  // opening one renames this key; its changes then move the counts. Measured at 8 (the first WARNING_BASIS sweep seeds and the once-failed ones, 2026-12-10, after the cave
  // rock and the shell cap were laid on the grid by construction). Its seam warnings and what they do to the pieces by
  // them (gameSeams.ts GATE_CODES: wall and cliff gaps, mount_no_wall, prop_in_wall, cell_obstructed) are the signed
  // gate's to judge (`gated`), not this table's: generator 7's allowances for them (heartroot-rift-v7 and dressed-cave
  // mount_no_wall, three-step-glen-v1 and terraced-hill cliff_gap, market-street-v3 prop_in_wall) raise nothing at 8.
  // (Generator 7's own table went once the sweep stopped building at 7: no build read it; git keeps it.)
  9: {
    "heartroot-rift-v7": { verify_prop_no_floor: 4 },
    "market-street-v3": { verify_line_unanchored: 4, verify_prop_floating: 4 },
    "smugglers-grotto-v3": { verify_prop_no_floor: 1 },
    // `surfaceSeams`, the joints between parts: the closer fills the deck-thick slits under a body's raised course and
    // under its railing with its kit's joint piece only where the strip stays within the two parts' shape (its depth
    // under a floor); round the curved end and under its unmeasured pieces it lays nothing and the joint is said.
    // `partsConnected`, the one-axis member check: the spar's stock sections are cut to slopes of their own, so seated
    // on one another's centreline each join meets but the next section still leaves the line (0.43 on the bowsprit); a
    // maker's member is reported as any other. Every seed (both are the plan's own).
    "tern-cove-landing-v1": { verify_surface_open: 150, verify_member_broken: 150 },
    "gull-wharf-natural-v1": { verify_surface_open: 150, verify_member_broken: 150 },
    // the joints round a body's rounded ends between its wall storeys: the straight runs are closed by the maker's own
    // wale over them, the curves by nothing the committed palettes measure (the kit's 4 x 4 rounded floor pieces read as
    // an area, or carry no kit), so the eight curved slits are said every seed
    "round-ends-mooring-v1": { verify_surface_open: 150 },
    "dressed-cave": { verify_prop_no_floor: 11 },
    "dressed-cave-v2": { verify_prop_no_floor: 17 },
    "hillside-v5": { verify_prop_no_floor: 10, play_unreachable: 60 },
  },
};

/**
 * Playability issues that are the stored plan's own (see `playability`), per plan: "<code> <level>/<element>" -> the
 * seeds that raise it and why. Counted the way KNOWN_WARNINGS is: a sweep of at most WARNING_BASIS seeds fails when
 * more seeds raise an entry than it allows, one of at least WARNING_BASIS seeds when fewer do (lower it, or remove it at
 * 0), and every unlisted issue fails. The count holds the seeded part of a plan's own walk too (hillside's ragged
 * plateau edge): a terrain change that cuts the walkway on more seeds fails. Counts measured at 150 seeds plus each
 * plan's once-failed seeds (docs: test/sweep/run.ts prints them per plan).
 */
export const KNOWN_PLAN_ISSUES: Readonly<
  Record<string, Readonly<Record<string, { readonly seeds: number; readonly why: string }>>>
> = {
  "dungeon-complex-v1": {
    "route_dead_end l1/to_vault": {
      seeds: 150,
      why: "the route to the treasury (bend vh) ends at a wall or another room, never opening into the passage it starts from",
    },
    "unreachable l1/to_vault": {
      seeds: 150,
      why: "the route that never opens into the passage (route_dead_end) has no other way in",
    },
    "unreachable l1/vault": { seeds: 150, why: "the treasury's only way in is that route" },
  },
  "three-step-glen-v1": {
    "unreachable glen/": {
      seeds: 34,
      why: "generator 7's open-ground walk: the over-layer trail is painted into the brook's bed and out again, a 1-tile bank each side with no way down, so the meadow between the brook's bends is cut off",
    },
  },
  "dressed-forest-v4": {
    "unreachable g/": {
      seeds: 5,
      why: "generator 7's open-ground walk: for a few seeds a piece of ground holding 9 of the path's cells sits a 1-tile rise from the rest (near 23,21) and the path's crossing there gets no way up (cause not yet read: backlog)",
    },
  },
  "keep-dungeon-v8": {
    "route_dead_end l2/pass": {
      seeds: 150,
      why: "the crypt passage's route never opens into the cell block's hall (it is reached by the crypt stairs instead)",
    },
  },
  "hillside-v5": {
    "unreachable hill/walk": {
      seeds: 32,
      why: "the walkway lands on the plateau's ragged edge with no path, ramp or link up the cliff: for some seeds the edge's pocket under its top meets neither the plateau nor the lowland",
    },
    "unreachable hill/tower": { seeds: 32, why: "the watchtower's only way is that walkway" },
    "unreachable hill/stone1": {
      seeds: 51,
      why: "generator 7's open-ground walk: the standing stone stands on a 3-tile knob of the plateau's ragged rim with no stairs, path or ramp up it",
    },
    "unreachable hill/": {
      seeds: 24,
      why: "generator 7's open-ground walk: the trail runs along a 1-tile rise of the rough ground instead of over it (a path along a rise gets no way up), so a strip of it is cut off",
    },
    "area_sealed hill/tower": {
      seeds: 1,
      why: "for a seed the walkway, sloped to where it meets the ragged edge, meets the tower's deck a tile above it and the joint is walled",
    },
  },
  e2e: {
    "feature_not_at_wall l1/shelf_mid": {
      seeds: 154,
      why: "the e2e plan leaves a bookshelf in the middle of the hall on purpose (apps/desktop/e2e/uiScript.ts)",
    },
  },
};

/** The diagnostics of one severity a build has, as a failure (codes sorted and distinct); null when it has none. */
function problems(
  diagnostics: readonly CompileDiagnostic[],
  severity: "error" | "warning",
): SweepFailure | null {
  const found = diagnostics.filter(
    (d) => d.severity === severity && !(severity === "warning" && ENVIRONMENT_WARNINGS.has(d.code)),
  );
  if (found.length === 0) return null;
  return { codes: [...new Set(found.map((d) => d.code))].sort(), first: found[0]?.message ?? "" };
}

/** Builds a plan; null when it has no verify (or any) error. */
export function buildErrors(plan: MapPlan): SweepFailure | null {
  return problems(build(plan).diagnostics, "error");
}

function build(plan: MapPlan): { resolved: ResolvedPlan; diagnostics: CompileDiagnostic[] } {
  const pal = bundledPalettes();
  const resolved = resolvePlan(plan, pal);
  let moved: ReadonlyMap<string, number> = new Map();
  const { diagnostics } = compileResolved(resolved, pal, slabCodec, {
    createdAt: "sweep",
    plan,
    onRealized: (set) => {
      moved = set.gridStages;
    },
  });
  return { resolved, diagnostics: [...diagnostics, ...offGrid(moved)] };
}

/**
 * The realize stages (compile/realize.ts names them) whose tiles the grid net may still move (generator 8
 * `tilesOnGrid`), each with why: what in the stage's own arithmetic still puts a tile off the grid. Every other stage
 * lays its tiles on the game's grid itself: the sweep fails any build, at any seed, where the net moved one of its tiles
 * (`offGrid`), and tilesByConstruction.test.ts holds the golden's builds to it.
 */
export const NET_STAGES: Readonly<Record<string, string>> = {
  arrangements:
    "detail recipes compose trims in the anchor's frame from the wall's surface (a band's proud and depth, a post's thickness), and makers lay hulls and decks by their own module; neither yet lays an instance's tiles on the game's grid",
  features:
    "a placed feature's piece is centred on its cells by its collider, so a tile of an odd half width (a 0.5-wide beam, a filler) stands a quarter off the grid",
  structures:
    "a building's attachment (a chimney or a stall part) is laid by its collider's centre, as features are",
};

/** An error for each stage not in NET_STAGES whose tiles the net moved in a build (RealizedSet.gridStages). */
export function offGrid(moved: ReadonlyMap<string, number>): CompileDiagnostic[] {
  return [...moved]
    .filter(([stage, n]) => n > 0 && !Object.hasOwn(NET_STAGES, stage))
    .map(([stage, n]) => ({
      severity: "error",
      code: "net_moved_stage" as CompileDiagnostic["code"],
      message: `the grid net moved ${String(n)} tile(s) of stage "${stage}", which lays its tiles on the grid itself`,
      stage: "realize",
    }));
}

/**
 * Generator 8 (`tilesOnGrid`) stores every tile where the game draws it, so verify sees the seams the game shows, which
 * it never saw at generator 7 (it measured where 7 stored a tile, not where the game draws it). Such a build's seam
 * warnings (gameSeams.ts GATE_CODES) are judged by the signed gate instead: allowed while the build has, family by
 * family, no more than the same plan at generator 7 as the game draws it, else one error `gate_more_than_7`. An error
 * is never excused: it stays in the build's failures whatever the counts.
 */
export function gated(plan: MapPlan, diagnostics: CompileDiagnostic[]): CompileDiagnostic[] {
  const now = gateFamilies(gateCounts(diagnostics));
  if (now.size === 0 || !generatorProfile(plan).tilesOnGrid) return diagnostics;
  const before = gateFamilies(gateCounts(gameDiagnostics(plan, 7)));
  const worse = [...now].filter(([code, n]) => n > (before.get(code) ?? 0));
  // (the gate compares counts; it never excuses an error: a build error stays one, whatever generator 7 drew)
  const rest = diagnostics.filter((d) => !GATE_CODES.has(d.code) || d.severity === "error");
  if (worse.length === 0) return rest;
  return [
    ...rest,
    {
      severity: "error",
      code: "gate_more_than_7" as CompileDiagnostic["code"],
      message: `more at generator ${String(plan.generator)} than at generator 7 as the game draws it: ${worse
        .map(([code, n]) => `${code} ${String(n)} against ${String(before.get(code) ?? 0)}`)
        .join(", ")}`,
      stage: "verify",
    },
  ];
}

/** The prefix of a playability code the build causes, among a build's warning codes ("play_unreachable"). */
export const PLAY_PREFIX = "play_";

/** A playability issue's key: code, level and element ("unreachable l2/crypt"). */
const playKey = (i: PlanIssue): string => `${i.code} ${i.levelId ?? ""}/${i.elementId ?? ""}`;

/**
 * The playability issues of a build (resolve/playability.ts `checkPlayability`: its warnings and errors; the verify
 * stage leaves out what it reports, so the diagnostics never show them), split by whose they are. `own`: those the
 * same resolved plan raises with only the plan's own features on it, every generated one left out (a room's furniture,
 * a dress op's rubble, a scatter, a cliff band's rock): the plan has no way there, whatever is placed. `built`: the
 * rest, matched by code, level and element: something generation placed cut a way the plan had.
 */
export function playability(plan: MapPlan, resolved: ResolvedPlan): { own: PlanIssue[]; built: PlanIssue[] } {
  const serious = (issues: PlanIssue[]): PlanIssue[] => issues.filter((i) => i.severity !== "info");
  const bare: ResolvedPlan = {
    ...resolved,
    levels: resolved.levels.map((l) => ({
      ...l,
      features: l.features.filter((f) => f.generatedBy === undefined),
    })),
  };
  const planOwn = new Set(serious(checkPlayability(plan, bare)).map(playKey));
  const all = serious(checkPlayability(plan, resolved));
  return {
    own: all.filter((i) => planOwn.has(playKey(i))),
    built: all.filter((i) => !planOwn.has(playKey(i))),
  };
}

/** A sweep failure's code: an unreachable warning's hinted stairs op, added as hinted, left it standing (hintsClear.ts). */
export const HINT_LEFT_STANDING = "hint_left_standing";

/** What a sweep collects beside the failures: builds with warnings, and the plan's own playability issues. */
export interface SweepCollect {
  /** "<plan>@<seed>" -> the build's warning codes (ENVIRONMENT_WARNINGS left out; `play_<code>` for playability). */
  warnings: Record<string, SweepFailure>;
  /** The plan's own playability issues (`playability`): key -> the seeds that raise it and the first message. */
  planOwn: Map<string, { seeds: number[]; first: string }>;
}

/** An empty collection for `sweepFailures`. */
export const sweepCollect = (): SweepCollect => ({ warnings: {}, planOwn: new Map() });

/**
 * Every failing build of `name` over `seeds`, as "<plan>@<seed>" -> failure; `collect.warnings` gathers the builds with
 * warnings the same way (ENVIRONMENT_WARNINGS left out), the playability issues the build causes among them as
 * `play_<code>`, for `unexpectedWarnings`; `collect.planOwn` the plan's own, for `unexpectedPlanIssues`.
 */
export function sweepFailures(
  label: string,
  seeds: readonly number[],
  planOf: (seed: number) => MapPlan,
  collect?: SweepCollect,
): Record<string, SweepFailure> {
  const out: Record<string, SweepFailure> = {};
  for (const seed of seeds) {
    const plan = planOf(seed);
    const built = build(plan);
    const { resolved } = built;
    const diagnostics = gated(plan, built.diagnostics);
    const f = problems(diagnostics, "error");
    if (f) out[`${label}@${String(seed)}`] = f;
    if (!collect) continue;
    const play = playability(plan, resolved);
    // a hint that names a stairs op, followed exactly, gives its rise a way up (hintsClear.ts)
    const standing = hintsLeftStanding(plan, [...play.own, ...play.built]);
    if (standing.length > 0) {
      const key = `${label}@${String(seed)}`;
      const codes = [...(out[key]?.codes ?? []), HINT_LEFT_STANDING].sort();
      out[key] = { codes, first: out[key]?.first ?? standing[0] ?? "" };
    }
    for (const i of play.own) {
      const at = collect.planOwn.get(playKey(i)) ?? { seeds: [], first: i.message };
      at.seeds.push(seed);
      collect.planOwn.set(playKey(i), at);
    }
    const w = problems(diagnostics, "warning");
    const codes = [...(w?.codes ?? []), ...play.built.map((i) => `${PLAY_PREFIX}${i.code}`)];
    if (codes.length > 0)
      collect.warnings[`${label}@${String(seed)}`] = {
        codes: [...new Set(codes)].sort(),
        first: w?.first ?? play.built[0]?.message ?? "",
      };
  }
  return out;
}

/**
 * The plan's own playability issues of a plan's builds against KNOWN_PLAN_ISSUES: `failed`, one not listed for the
 * plan, or (`basisSeeds` at most WARNING_BASIS) on more seeds than its entry allows; `stale` (`basisSeeds` at least
 * WARNING_BASIS), an entry raised by fewer seeds than it lists.
 */
export function unexpectedPlanIssues(
  label: string,
  planOwn: SweepCollect["planOwn"],
  basisSeeds?: number,
): { failed: string[]; stale: string[] } {
  const known = KNOWN_PLAN_ISSUES[label] ?? {};
  const failed: string[] = [];
  for (const [key, at] of planOwn) {
    const allowed = known[key]?.seeds;
    if (allowed === undefined)
      failed.push(
        `${label}@${at.seeds.slice(0, 3).join(", ")}: the plan's own ${key} on ${String(at.seeds.length)} seed(s) (${at.first})`,
      );
    else if (basisSeeds !== undefined && basisSeeds <= WARNING_BASIS && at.seeds.length > allowed)
      failed.push(
        `${label}: the plan's own ${key} on ${String(at.seeds.length)} seeds, KNOWN_PLAN_ISSUES allows ${String(allowed)}`,
      );
  }
  const stale =
    basisSeeds !== undefined && basisSeeds >= WARNING_BASIS
      ? Object.entries(known)
          .filter(([key, k]) => (planOwn.get(key)?.seeds.length ?? 0) < k.seeds)
          .map(
            ([key, k]) =>
              `${label}: the plan's own ${key} now on ${String(planOwn.get(key)?.seeds.length ?? 0)} seeds (listed ${String(k.seeds)}: lower or remove it in KNOWN_PLAN_ISSUES)`,
          )
      : [];
  return { failed, stale };
}

/**
 * The warnings of a plan's builds against KNOWN_WARNINGS. `failed`: a code not listed for the plan, or (`basisSeeds`
 * given: the run built the first that many sweep seeds and the once-failed ones) more seeds raising a listed code than
 * its count allows. `stale` (only when the run covered the whole basis): a listed count higher than the seeds that
 * raise it now, to lower or remove.
 */
export function unexpectedWarnings(
  label: string,
  warned: Readonly<Record<string, SweepFailure>>,
  basisSeeds?: number,
  generator: GeneratorVersion = GENERATOR_VERSION,
): { failed: string[]; stale: string[] } {
  // (only the allowances measured at the generator the builds were made at: one of another generator never covers them)
  const known = KNOWN_WARNINGS[generator]?.[label] ?? {};
  const seeds = new Map<string, string[]>();
  for (const [k, w] of Object.entries(warned))
    for (const code of w.codes) seeds.set(code, [...(seeds.get(code) ?? []), k]);
  const failed: string[] = [];
  for (const [code, at] of seeds) {
    const allowed = known[code];
    if (allowed === undefined)
      failed.push(`${at.slice(0, 3).join(", ")}: warning ${code} (${warned[at[0] ?? ""]?.first ?? ""})`);
    else if (basisSeeds !== undefined && basisSeeds <= WARNING_BASIS && at.length > allowed)
      failed.push(
        `${label}: warning ${code} on ${String(at.length)} seeds, KNOWN_WARNINGS allows ${String(allowed)}`,
      );
  }
  const stale =
    basisSeeds !== undefined && basisSeeds >= WARNING_BASIS
      ? Object.entries(known)
          .filter(([code, n]) => (seeds.get(code)?.length ?? 0) < n)
          .map(
            ([code, n]) =>
              `${label}: warning ${code} now on ${String(seeds.get(code)?.length ?? 0)} seeds (listed ${String(n)})`,
          )
      : [];
  return { failed, stale };
}

/**
 * One build of the fast sweep (`npm test`): its errors against KNOWN_FAILURES and its warnings against KNOWN_WARNINGS
 * (a code listed for the plan passes; counts are the large sweep's to check).
 */
export function sweepOne(
  label: string,
  seed: number,
  planOf: (seed: number) => MapPlan,
): { failed: string[]; stale: string[] } {
  const collect = sweepCollect();
  const errors = unexpected(label, [seed], sweepFailures(label, [seed], planOf, collect));
  return {
    failed: [
      ...errors.failed,
      ...unexpectedWarnings(label, collect.warnings).failed,
      ...unexpectedPlanIssues(label, collect.planOwn).failed,
    ],
    stale: errors.stale,
  };
}

/** The failures not listed in KNOWN_FAILURES (or listed with other codes), and the listed ones that passed. */
export function unexpected(
  label: string,
  seeds: readonly number[],
  failures: Readonly<Record<string, SweepFailure>>,
): { failed: string[]; stale: string[] } {
  const failed = Object.entries(failures)
    .filter(([k, f]) => (KNOWN_FAILURES[k] ?? []).join(",") !== f.codes.join(","))
    .map(([k, f]) => `${k}: ${f.codes.join(", ")} (${f.first})`);
  const tried = new Set(seeds.map((s) => `${label}@${String(s)}`));
  const stale = Object.keys(KNOWN_FAILURES).filter((k) => tried.has(k) && failures[k] === undefined);
  return { failed, stale };
}
