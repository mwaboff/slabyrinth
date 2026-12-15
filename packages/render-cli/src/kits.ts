/**
 * The kit table step of the measuring: each family (a catalog kit folder) measured over every one of its pieces
 * (scene3d kitFacts, the measured fit test: a family holds the kits its surfaces form by shared height, or none), for
 * the whole catalog into `.cache/pieces/kits.json` (`render facts`) and, for the kits the bundled palettes use, into
 * core's generated `palette/kitJoints.ts` (`render rests`): numbers by kit and asset id, the fits of palette pieces on
 * the palettes' own surface pieces only. A joint piece the palettes do not name is never committed: `rests` writes the
 * palette import's joint entries (`.cache/pieces/palette-joint-assets.json`: every piece that closes a fit on a palette
 * surface, for `packages/core/scripts/palette-joint-assets.json`) and says whether they are already the committed ones
 * (the table is then a fixed point: importing them and measuring again changes nothing).
 */
import {
  JOINT_SHAPES,
  TABLE_HASH_PREFIX,
  kitName as kitNameOf,
  lengthAxisOf,
  tableBodyHash,
  type CatalogAsset,
  type JointShapeName,
} from "@slabyrinth/core";
import {
  kitFacts,
  measurePiece,
  type JointFit,
  type KitFacts,
  type KitPiece,
  type MeasuredPiece,
  type MeshSource,
  type PieceGeom,
} from "@slabyrinth/scene3d";

const r3 = (v: number): number => Math.round(v * 1000) / 1000;
const clean = (name: string): string => name.replace(/[\r\n*/"\\]/g, " ").trim();

/** One measured piece of a family: the catalog's record, the collider it was read against, the reading. */
export interface FamilyMember {
  readonly asset: CatalogAsset;
  readonly geom: PieceGeom;
  readonly reading: MeasuredPiece;
}

/** A family's members and its kits. */
export interface MeasuredFamily {
  readonly name: string;
  readonly members: readonly FamilyMember[];
  readonly kits: readonly KitFacts[];
}

/** The catalog's families (kit folders, deprecated pieces left out), by name, members in asset id order. */
export function familiesOf(assets: readonly CatalogAsset[]): Map<string, CatalogAsset[]> {
  const out = new Map<string, CatalogAsset[]>();
  for (const a of [...assets].sort((p, q) => (p.uuid < q.uuid ? -1 : p.uuid > q.uuid ? 1 : 0))) {
    if (a.deprecated) continue;
    const l = out.get(a.folder);
    if (l) l.push(a);
    else out.set(a.folder, [a]);
  }
  return out;
}

/**
 * Measures one family's pieces from their meshes, each once, and its kits (pieces with no mesh are left out). The
 * samples live only while the family is measured.
 */
export async function measureFamily(
  name: string,
  assets: readonly CatalogAsset[],
  source: MeshSource,
): Promise<MeasuredFamily> {
  const looked = await source.load(assets.map((a) => a.uuid));
  const members: FamilyMember[] = [];
  for (const asset of assets) {
    const m = looked.get(asset.uuid);
    if (m?.kind !== "mesh") continue;
    const geom = m.geom ?? asset;
    const reading = measurePiece(m.mesh, geom);
    if (reading) members.push({ asset, geom, reading });
  }
  const pieces: KitPiece[] = members.map((m) => ({
    id: m.asset.uuid,
    geom: m.geom,
    shape: m.reading.shape,
    samples: m.reading.samples,
    tile: m.asset.kind === "tile",
  }));
  return { name, members, kits: kitFacts(pieces) };
}

/**
 * The palette import's joint entries (`render rests` writes it under .cache/pieces/; the committed one is
 * packages/core/scripts/ under the same name).
 */
export const JOINT_PIECES_FILE = "palette-joint-assets.json";

/**
 * A family's joint role: `joint.<family as a slug>` (the import, scripts/import-palette-draft.ts, gives every `joint.`
 * role minGenerator 8).
 */
export const jointRoleOf = (family: string): string =>
  `joint.${family
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")}`;

/**
 * The palette import's entries (scripts/palette-*-assets.json) for joint pieces the palettes lack: each in the generic
 * theme under its family's joint role, with the catalog's collider, in role and id order.
 */
export function jointAssetEntries(pieces: ReadonlyMap<string, { asset: CatalogAsset; family: string }>): {
  description: string;
  entries: object[];
} {
  const entries = [...pieces.values()]
    .map(({ asset, family }) => ({
      theme: "generic",
      to: jointRoleOf(family),
      uuid: asset.uuid,
      name: asset.name,
      kind: asset.kind,
      size: asset.size,
      originAt: asset.originAt,
      boundsCenter: asset.boundsCenter,
      lengthAxis: lengthAxisOf(asset.size),
      footprintCells: asset.footprintCells,
    }))
    .sort((a, b) => (a.to < b.to ? -1 : a.to > b.to ? 1 : a.uuid < b.uuid ? -1 : a.uuid > b.uuid ? 1 : 0));
  return {
    description:
      "Kit joint pieces (generator 8): pieces the measured fit test (`npm run render -- rests`, scene3d geom/kitJoints.ts) found closing a joint on a palette surface piece of their kit, that no palette role named. Each is in the generic theme under its family's joint role (joint.<family>), which lends no piece by shape and is laid only by the joint closer; the import gives every joint role minGenerator 8. Entries copied from .cache/pieces/palette-joint-assets.json (the catalog's collider).",
    entries,
  };
}

/** A kit's name: its family and the height its surfaces share (core palette/kits.ts, as the piece index names it). */
export const kitName = (family: string, k: KitFacts): string => kitNameOf(family, k.height);

/**
 * A kit's table for the palettes: only the palettes' own surface pieces and the fits of palette pieces on them, and
 * the shapes it has a palette surface for.
 */
export function paletteKit(
  facts: KitFacts,
  palette: ReadonlySet<string>,
): KitFacts & { shapes: JointShapeName[] } {
  const surfaces = Object.fromEntries(
    JOINT_SHAPES.map((s) => [s, facts.surfaces[s].filter((id) => palette.has(id))]),
  ) as Record<JointShapeName, string[]>;
  // a corner cap's second runs, the palettes' only (a corner meeting none of them is dropped)
  const onPalette = (f: JointFit): JointFit[] => {
    if (!palette.has(f.on) || !palette.has(f.piece)) return [];
    if (f.meets === undefined) return [f];
    const meets = Object.fromEntries(
      Object.entries(f.meets).flatMap(([side, ids]) => {
        const kept = ids.filter((id) => palette.has(id.slice(0, id.lastIndexOf(":"))));
        return kept.length > 0 ? [[side, kept]] : [];
      }),
    );
    return Object.keys(meets).length > 0 ? [{ ...f, meets }] : [];
  };
  const joints = Object.fromEntries(
    JOINT_SHAPES.map((s) => [s, facts.joints[s].flatMap(onPalette)]),
  ) as KitFacts["joints"];
  return {
    height: facts.height,
    module: facts.module,
    surfaces,
    joints,
    leaf: facts.leaf,
    low: facts.low,
    shapes: JOINT_SHAPES.filter((s) => surfaces[s].length > 0),
  };
}

/**
 * The joint pieces the palettes need, from the pieces their other roles name (`base`): every piece that closes a fit
 * on one of those surfaces, and, since a joint piece brought in is a palette surface too, every piece that closes a fit
 * on one of those, until nothing more joins (the kits are measured over whole families, so this is the palettes' state
 * after the import, found at once: importing these and measuring again finds the same). Bounded by the families'
 * pieces. In id order, `base` left out.
 */
export function jointClosure(kits: readonly KitFacts[], base: ReadonlySet<string>): string[] {
  const fits = kits.flatMap((k) => JOINT_SHAPES.flatMap((s) => k.joints[s]));
  const have = new Set(base);
  for (let grew = true; grew;) {
    grew = false;
    for (const f of fits)
      if (have.has(f.on) && !have.has(f.piece)) {
        have.add(f.piece);
        grew = true;
      }
  }
  return [...have].filter((id) => !base.has(id)).sort();
}

/** An array of numbers as table text. */
const nums = (v: readonly number[]): string => `[${v.map((x) => String(r3(x))).join(", ")}]`;

/** A list of ids as the formatter lays it out: on one line when it fits the width, else one a line. */
function idList(key: string, ids: readonly string[], indent: string): string[] {
  const one = `${indent}${key}: [${ids.map((id) => `"${id}"`).join(", ")}],`;
  if (one.length <= 110) return [one];
  return [`${indent}${key}: [`, ...ids.map((id) => `${indent}  "${id}",`), `${indent}],`];
}

/** The generated kit table's text (palette/kitJoints.ts). */
export function kitJointsFileText(
  kits: ReadonlyArray<{ name: string; family: string; kit: ReturnType<typeof paletteKit> }>,
): string {
  const key = (name: string): string =>
    // quoted only where a key must be, as the formatter writes it
    /^[A-Za-z_$][\w$]*$/.test(name) ? name : `"${name}"`;
  const body = [
    `import type { MeasuredKit } from "./measured";`,
    "",
    `export const MEASURED_KITS: Readonly<Record<string, MeasuredKit>> = {`,
    ...kits.flatMap(({ name, family, kit }) => [
      `  ${key(clean(name))}: {`,
      `    family: "${clean(family)}",`,
      `    height: ${String(r3(kit.height))},`,
      "    module: {",
      `      heights: ${nums(kit.module.heights)},`,
      `      widths: ${nums(kit.module.widths)},`,
      `      rises: ${nums(kit.module.rises)},`,
      "    },",
      `    shapes: [${kit.shapes.map((s) => `"${s}"`).join(", ")}],`,
      `    leaf: ${String(kit.leaf)},`,
      `    low: ${String(kit.low)},`,
      "    surfaces: {",
      ...JOINT_SHAPES.flatMap((s) => idList(s, kit.surfaces[s], "      ")),
      "    },",
      "    joints: {",
      ...JOINT_SHAPES.flatMap((s) =>
        kit.joints[s].length === 0
          ? [`      ${s}: [],`]
          : [
              `      ${s}: [`,
              ...kit.joints[s].flatMap((f) => [
                "        {",
                `          piece: "${f.piece}",`,
                `          on: "${f.on}",`,
                `          turn: ${String(f.turn)},`,
                `          offset: ${nums(f.offset)},`,
                `          gap: ${String(r3(f.gap))},`,
                `          sunk: ${String(r3(f.sunk))},`,
                `          measured: ${nums(f.measured)},`,
                `          measuredGap: ${String(r3(f.measuredGap))},`,
                ...(f.end !== undefined ? [`          end: "${f.end}",`] : []),
                ...(f.meets !== undefined
                  ? [
                      "          meets: {",
                      ...(["N", "E", "S", "W"] as const).flatMap((s) => {
                        const ids = f.meets?.[s];
                        return ids ? idList(s, ids, "            ") : [];
                      }),
                      "          },",
                    ]
                  : []),
                "        },",
              ]),
              "      ],",
            ],
      ),
      "    },",
      "  },",
    ]),
    "};",
    "",
  ].join("\n");
  return [
    "/**",
    " * GENERATED by `npm run render -- rests` (packages/render-cli/src/rests.ts, kits.ts) from the TaleSpire install's",
    " * meshes; do not edit by hand. Re-run it after the palette import (which runs it when TaleSpire is installed).",
    " *",
    " * The kit table (scene3d geom/kitJoints.ts) of every kit the bundled palettes use: a kit is a group of a catalog kit",
    " * folder's surface pieces sharing a measured height, measured over all of the folder's pieces with the measured fit",
    " * test. Per kit: its family and height, its module, the palette surface pieces of each joint shape, the shapes it has",
    " * one for, whether its surfaces are leaves (no seam to close) and lower than its family's main kit (no course), and",
    " * for each shape the palette pieces that close it on",
    " * those surfaces, best first: where each is laid on the game's tile grid (core util/tileGrid.ts) and its signed gap",
    " * there (positive proud, negative set back or sunk; 0.02 or less either way is flush), where the fit test set it and",
    " * its gap there, a cap's run end and a corner cap's second runs. A shape with no piece is none (an empty list). A",
    " * surface chains: it meets another surface of its kit end to end. palette/kits.ts reads it.",
    " *",
    `${TABLE_HASH_PREFIX}${tableBodyHash(body)} (palette/measured.ts checkTableHash: a core test recomputes it).`,
    " */",
    body,
  ].join("\n");
}
