/**
 * Scene checks (design §2.6): general measurements over the scene's real geometry that report faults as data, so a
 * test or the coding assistant finds them without looking at a picture. Each check is a rule over parts and plan data,
 * never a kind of thing: it means the same on a ship, a house, a cart or something nobody has built yet. The grid-level
 * checks (core verify) already hold the plan's boxes; these hold the meshes.
 *
 * The order of the list is the order of the findings.
 */
import type { Scene } from "../types/index";
import { clashCheck } from "./clash";
import { detachedCheck, memberBrokenCheck } from "./connection";
import { facingCheck } from "./facing";
import { shellGapCheck } from "./gaps";
import type { PlanFacts } from "./plan";
import { declarationReport, type DeclarationReport } from "./jointsDeclared";
import { openSeamCheck } from "./seams";
import { SceneSpace } from "./space";
import { floatingCheck, sunkCheck } from "./support";
import { deckHoleCheck, floorOverOpenCheck, roofOpenCheck } from "./surfaces";
import type { CheckCode, Finding, PieceRole, SceneCheck } from "./types";
import { wayBlockedCheck } from "./ways";

export const SCENE_CHECKS: readonly SceneCheck[] = [
  shellGapCheck,
  deckHoleCheck,
  floorOverOpenCheck,
  roofOpenCheck,
  floatingCheck,
  sunkCheck,
  clashCheck,
  facingCheck,
  wayBlockedCheck,
];

/**
 * The joint checks (generator 8's open seams, detached parts and broken members), on the real meshes. They run only
 * when asked (`joints`, or named in `only`): the app's pictures carry SCENE_CHECKS' findings and a released build's
 * pictures must not change; the developer command runs them with --check.
 */
export const JOINT_CHECKS: readonly SceneCheck[] = [openSeamCheck, memberBrokenCheck, detachedCheck];

export interface CheckReport {
  findings: Finding[];
  /** Milliseconds per check (and "space": building the hash). */
  ms: Record<string, number>;
  /** Checks skipped because the scene has no plan (a bare slab). */
  skipped: CheckCode[];
  /** With the joint checks: pieces drawn as boxes, which they do not measure (a box is not the piece's surface). */
  unmeasured?: number;
  /** With declared roles: pieces per role, and groups or pieces whose declaration said little (jointsDeclared.ts). */
  declarations?: DeclarationReport;
}

/**
 * Runs the checks (all, or `only`) over a scene; `plan` is what the build planned (null for a slab). `joints` adds
 * the joint checks; `intent` says what the build meant its pieces to be, where it knows (absent: read from shape).
 * The checks read only the scene given: a scene laid out as the game draws it is checked the same way.
 */
export function runChecks(
  scene: Scene,
  plan: PlanFacts | null,
  o: {
    only?: readonly CheckCode[];
    now?: () => number;
    joints?: boolean;
    intent?: (index: number) => PieceRole | null;
  } = {},
): CheckReport {
  const now = o.now ?? (() => 0);
  const t0 = now();
  const space = new SceneSpace(scene);
  const ms: Record<string, number> = { space: Math.round(now() - t0) };
  const findings: Finding[] = [];
  const skipped: CheckCode[] = [];
  const list = [
    ...SCENE_CHECKS,
    ...JOINT_CHECKS.filter((c) => o.joints === true || o.only?.includes(c.code)),
  ];
  for (const c of list) {
    if (o.only && !o.only.includes(c.code)) continue;
    if (c.needsPlan && !plan) {
      skipped.push(c.code);
      continue;
    }
    const t = now();
    for (const f of c.run({ scene, space, plan, intent: o.intent })) findings.push(f);
    ms[c.code] = Math.round(now() - t);
  }
  const joints = list.some((c) => JOINT_CHECKS.includes(c) && (!o.only || o.only.includes(c.code)));
  const unmeasured = scene.instances.filter((i) => i.role !== "marker" && i.stand === "box").length;
  const declarations = o.intent ? declarationReport({ scene, space, plan, intent: o.intent }) : null;
  return {
    findings,
    ms,
    skipped,
    ...(joints ? { unmeasured } : {}),
    ...(declarations ? { declarations } : {}),
  };
}

export { CHECK_CODES, PIECE_INTENTS } from "./types";
export type {
  CheckCode,
  CheckInput,
  Finding,
  FindingPiece,
  PieceIntent,
  PieceRole,
  SceneCheck,
  Severity,
} from "./types";
export { JointSpace, jointSpaceOf } from "./jointsMeasure";
export type { DeclarationReport } from "./jointsDeclared";
export { CHECK_THRESHOLDS } from "./thresholds";
export { planFacts } from "./plan";
export type { ObjectPlan, PlanBoundary, PlanCell, PlanFacts, PlanObject, PlanPassage } from "./plan";
export { SceneSpace } from "./space";
export type { Hit } from "./space";
export { clusterFindings, clusterShot, markedPicture } from "./mark";
export type { FindingCluster } from "./mark";
export { compareFindings, findingKey } from "./compare";
export type { FindingsDiff } from "./compare";
