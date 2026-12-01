/**
 * Object recipes: things that are objects, not rooms or buildings, built in their own frame from slots of
 * arrangement-engine parts over the stand-in lexicon, held to a piece budget, and placed whole. recipe.ts is the
 * mechanism, lexicon.ts and kit.ts the stand-ins, outline.ts and deck.ts shared geometry, place.ts the placement.
 * A composed object (generator 7's plan word `Level.objects`) is a body (body.ts) and parts, each made by the maker its
 * `make` names (makers/), in the composed recipe (composed.ts); the vessel is a preset that writes a body and parts
 * (vessel.ts). `OBJECT_RECIPES` are the recipes a size alone builds: the vessel preset (over the composed recipe) and
 * two places (stall, platform); the composed recipe itself needs a body and parts.
 */
import { platform } from "./platform";
import { stall } from "./stall";
import { vessel } from "./vessel";

export * from "./recipe";
export * from "./lexicon";
export * from "./kit";
export * from "./outline";
export * from "./deck";
export * from "./place";
export * from "./body";
export * from "./composed";
export * from "./makers";
export * from "./vessel";
export * from "./vesselProgramme";
export * from "./stall";
export * from "./platform";
export * from "./facing";
export * from "./siteIds";

export const OBJECT_RECIPES = { vessel, stall, platform } as const;
export type ObjectKind = keyof typeof OBJECT_RECIPES;
