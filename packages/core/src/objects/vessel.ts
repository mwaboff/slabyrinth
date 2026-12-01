/**
 * The vessel PRESET: "a boat, a river barge or a sailing ship of length L and this rig" written as a body and parts of
 * the composed recipe (objects/composed.ts), so a vessel is built by the same makers as any composed object; there is no
 * vessel path of its own. Used by the harbour fixture, the tests and the proof; the plan word (`Level.objects`) writes
 * its body and parts itself.
 *
 * What the preset decides (each a parameter or a ratio of the length, never a per-vessel tweak):
 * - The form by length: under 9 an open boat, under 20 a flat barge, else a deep ship (`kind`).
 * - With the ship kit in the palettes, a barge or a ship as the kit builds it: its length on the kit's grid, a square
 *   back, no stated beam, no raised forecastle (the kit's bow is a curved bulwark at the main deck).
 * - Rig proportions are ratios: a ship's overall height `rig` x its length (0.8-1.4, default 1.0), masts by length at
 *   fixed stations (the main mast the tallest, the others 0.9 of it), yards by the mast maker. A boat has no mast
 *   unless asked; set sails on a ship, furled on a barge or a boat.
 * - Budget goes to function: on a ship a bowsprit forward and a boom aft, coils at every mast foot, a hatch (no rooms
 *   aboard), guns and stores along the waist, a capstan, a boat, the helm, anchors; lanterns on every decked vessel;
 *   cargo, a shelter and a sweep on a barge without rooms; thwarts and oars in a boat.
 */
import type { ComposedObject, ObjectEnd, ObjectForm, ObjectPart } from "../contracts/plan";
import { bodyFrame, kitGridLength, kitHullOf, type BodyFrame, type SternForm } from "./body";
import { bodySpecOf, composedDraft, COMPOSED_SLOTS, resolveMasts, type ComposedParams } from "./composed";
import type { ObjectKit } from "./kit";
import type { ComposedFitting, ComposedPart, ResolvedMast } from "./makers";
import type { ObjectParams, ObjectRecipe } from "./recipe";

export type VesselKind = "boat" | "barge" | "ship";
export type SailState = "set" | "furled" | "none";

export interface VesselParams extends ObjectParams {
  /** Default by length: under 9 a boat, under 20 a barge, else a ship. */
  readonly kind?: VesselKind;
  /** Beam (full width), default by kind. */
  readonly beam?: number;
  /** Masts, default by kind and length (a boat: none). */
  readonly masts?: number;
  /** Set falls back to furled when no pale cloth exists (`paleCloth`). */
  readonly sails?: SailState;
  /** Raised fore and aft decks (default: ships). */
  readonly raisedDecks?: boolean;
  /** How far the hull reaches below the waterline (default 0.3: into the floor it stands on). */
  readonly draft?: number;
  readonly stern?: SternForm;
  /** Overall height (deck foot to masthead plus freeboard) over hull length: ships 0.8-1.4 (default 1.0). */
  readonly rig?: number;
  /** Rooms aboard (objects/body.ts BodySpec.interior). */
  readonly interior?: boolean;
  /** Stations the deck props keep clear (objects/body.ts BodySpec.clear). */
  readonly clear?: readonly number[];
  /** A gangway port (objects/body.ts BodySpec.gangway). */
  readonly gangway?: { readonly x: number; readonly side: 1 | -1 };
}

/** The ranges of the rig ratio per kind (ships: hand-built range 0.8-1.4). */
export const RIG_RANGE: Readonly<Record<VesselKind, readonly [number, number, number]>> = {
  boat: [0.5, 1.0, 0.7],
  barge: [0.4, 1.0, 0.6],
  ship: [0.8, 1.4, 1.0],
};
/** Mast stations as shares of the length from the bow, by mast count. */
const MAST_STATIONS: Readonly<Record<number, readonly number[]>> = {
  1: [0.4],
  2: [0.28, 0.6],
  3: [0.2, 0.5, 0.77],
};

export const VESSEL_FORM: Readonly<Record<VesselKind, ObjectForm>> = {
  boat: "open",
  barge: "flat",
  ship: "deep",
};
/** The vessel kind a form is read as by the vessel tables (objects/vesselProgramme.ts). */
export const formKind = (form: ObjectForm): VesselKind =>
  form === "open" || form === "raft" ? "boat" : form === "flat" ? "barge" : "ship";
const END_OF: Readonly<Record<SternForm, ObjectEnd>> = {
  transom: "square",
  round: "round",
  pointed: "pointed",
};

const KIND_OF = (length: number): VesselKind => (length < 9 ? "boat" : length < 20 ? "barge" : "ship");

/** The body and parts of a vessel (see the file header). */
export function vesselPreset(p: VesselParams, kit?: ObjectKit): ComposedParams {
  const L0 = Math.max(4, p.size);
  const kind = p.kind ?? KIND_OF(L0);
  const form = VESSEL_FORM[kind];
  const hull = kit && kind !== "boat" ? kitHullOf(kit) : null;
  const interior = p.interior === true && kind !== "boat";
  const decks = p.raisedDecks ?? true;
  const raised =
    kind === "ship"
      ? { back: decks, front: decks && !hull }
      : { back: kind === "barge" && interior, front: false };
  const body = {
    size: hull ? kitGridLength(hull, L0) : L0,
    form,
    ...(!hull && p.beam !== undefined ? { beam: p.beam } : {}),
    back: hull ? ("square" as const) : END_OF[p.stern ?? "transom"],
    raised,
    ...(p.draft !== undefined ? { draft: p.draft } : {}),
    ...(p.interior !== undefined ? { interior: p.interior } : {}),
    ...(p.clear !== undefined ? { clear: p.clear } : {}),
    ...(p.gangway !== undefined ? { gangway: p.gangway } : {}),
    seed: p.seed,
    ...(p.condition !== undefined ? { condition: p.condition } : {}),
    ...(p.budget !== undefined ? { budget: p.budget } : {}),
  };
  const frame = bodyFrame(bodySpecOf({ ...body, parts: [] }), kit);
  const L = frame.plan.length;
  // the rig: masts at their stations, the main mast's height from the rig ratio, the others 0.9 of it
  const [lo, hi, dflt] = RIG_RANGE[kind];
  const rig = Math.min(hi, Math.max(lo, p.rig ?? dflt));
  const count = p.masts ?? (kind === "boat" ? 0 : kind === "barge" ? 1 : L0 < 22 ? 1 : L0 < 34 ? 2 : 3);
  const stations = MAST_STATIONS[Math.min(3, count)] ?? [];
  const mainHeight = Math.max(3, rig * L - frame.deck);
  const mainIndex = stations.length >= 2 ? 1 : 0;
  const sails = p.sails ?? (kind === "ship" ? "set" : "furled");
  const masts: ComposedPart[] = stations.map((s, i) => ({
    id: `mast${i + 1}`,
    make: "mast",
    at: { along: 1 - s },
    size: { height: i === mainIndex ? mainHeight : 0.9 * mainHeight },
    opts: { sails },
  }));
  const fit = (id: string, fitting: ComposedFitting): ComposedPart => ({
    id,
    make: "fitting",
    opts: { fitting },
  });
  const ship = kind === "ship";
  const parts: ComposedPart[] = [
    { id: "hull", make: "shell" },
    ...(frame.hull ? [] : [{ id: "wale", make: "band" } as const]),
    ...masts,
    // (a boom only without rooms aboard: with them the raised deck aft stands a storey up, where it would run)
    ...(ship ? [{ id: "bowsprit", make: "spar" } as const] : []),
    ...(ship && !interior ? [{ id: "boom", make: "spar", at: { along: 0 } } as const] : []),
    ...masts.map((m) => ({ ...fit(`${m.id}_coils`, "coils"), at: { on: m.id, where: "foot" as const } })),
    ...(ship && !interior ? [fit("hatch", "hatch")] : []),
    ...(ship
      ? [
          { id: "guns", make: "bay_row", opts: { bay: "guns" } } as const,
          fit("capstan", "capstan"),
          { id: "stores", make: "bay_row", opts: { bay: "stores" } } as const,
          fit("boat", "boat"),
          fit("helm", "helm"),
          fit("anchor", "anchor"),
        ]
      : []),
    ...(kind !== "boat" ? [fit("lantern", "lantern")] : []),
    ...(kind === "barge" && !interior
      ? [fit("cargo", "cargo"), fit("shelter", "shelter"), fit("sweep", "sweep")]
      : []),
    ...(kind === "boat" ? [fit("thwarts", "thwarts"), fit("oars", "oars")] : []),
  ];
  return { ...body, parts };
}

/**
 * A vessel placed as a site, as the plan word writes it (`Level.objects`): the preset with rooms aboard and its sails
 * furled unless set (a moored vessel), its body and parts in the contract's words. Every part it writes is one the
 * plan word accepts (with rooms aboard the preset writes no boom, hatch or deck cargo).
 */
export function vesselObject(
  place: Pick<ComposedObject, "id" | "at" | "heading" | "boardFrom" | "condition">,
  p: Omit<VesselParams, "interior" | "clear" | "gangway" | "seed" | "condition"> & {
    readonly seed?: string | number;
  },
  kit?: ObjectKit,
): ComposedObject {
  const c = vesselPreset(
    {
      ...p,
      seed: p.seed ?? place.id,
      ...(place.condition !== undefined ? { condition: place.condition } : {}),
      interior: true,
      sails: p.sails ?? "furled",
    },
    kit,
  );
  const raised = [...(c.raised.back ? ["back" as const] : []), ...(c.raised.front ? ["front" as const] : [])];
  return {
    ...place,
    body: {
      length: c.size,
      form: c.form,
      ...(c.beam !== undefined ? { beam: c.beam } : {}),
      back: c.back,
      ...(c.form !== "open" ? { raised } : {}),
    },
    parts: c.parts.map((q) => q as ObjectPart),
  };
}

/** A vessel's body frame (its hull, decks and raised ends) and its masts, as the preset builds them. */
export function vesselDesign(
  p: VesselParams,
  kit?: ObjectKit,
): BodyFrame & { readonly masts: ResolvedMast[] } {
  const c = vesselPreset(p, kit);
  const frame = bodyFrame(bodySpecOf(c), kit);
  return { ...frame, masts: resolveMasts(frame, c.parts, kit?.generator ?? 0) };
}

/** The vessel preset as a recipe: the composed recipe over the preset's body and parts. */
export const vessel: ObjectRecipe<VesselParams> = {
  id: "vessel",
  doc: "a boat, river barge or sailing ship: the vessel preset over the composed recipe's makers",
  slots: COMPOSED_SLOTS,
  budget: 2000,
  lods: 3,
  build: (params, kit, lod) => composedDraft(vesselPreset(params, kit), kit, lod),
};
