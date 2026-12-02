/**
 * The maker registry: one maker per `make` word of the plan word (contracts/plan.ts OBJECT_MAKES). A maker takes its
 * part and the build's context (objects/makers/context.ts) and returns recipe parts; it never places another part's
 * pieces. A new shape class is a new word in the contract, a maker here and its rules in plan/composedObjects.ts.
 */
import type { ObjectMake } from "../../contracts/plan";
import { makeBand } from "./band";
import { makeBayRow } from "./bayRow";
import type { Maker } from "./context";
import { makeFitting } from "./fitting";
import { makeLine } from "./line";
import { makeMast } from "./mast";
import { makeHouse, makePole, makeRow } from "./onDeck";
import { makeShell } from "./shell";
import { makeSpar } from "./spar";

export const MAKERS: Readonly<Record<ObjectMake, Maker>> = {
  shell: (_p, ctx) => makeShell(ctx),
  mast: makeMast,
  spar: makeSpar,
  band: makeBand,
  bay_row: makeBayRow,
  fitting: makeFitting,
  row: makeRow,
  house: makeHouse,
  pole: makePole,
  line: makeLine,
};

export type { ComposedFitting, ComposedPart, GroundAt, Maker, MakerContext, ResolvedMast } from "./context";
export { YARD_RATIOS, mastGirth, mastHeightOf, mastStages, paleCloth, sailPanels, yardsOf } from "./mast";
export { unbuiltWhy } from "./unbuilt";
export { HEADROOM } from "./overhead";
export { ALONG_RIGS, LEAST_LONG } from "./sail";
