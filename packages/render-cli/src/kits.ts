/**
 * The kit table step of the measuring: each family (a catalog kit folder) measured over every one of its pieces
 * (scene3d kitFacts, the measured fit test), for the whole catalog into `.cache/pieces/kits.json` (`render facts`) and,
 * for the families the bundled palettes use, into core's generated `palette/kitJoints.ts` (`render rests`): numbers by
 * family and asset id, the joint fits on the palettes' own surface pieces only, and each joint piece the palettes do not
 * name with the collider it is placed by, so a joint can be closed without a catalog.
 */
import {
  JOINT_SHAPES,
  TABLE_HASH_PREFIX,
  tableBodyHash,
  type CatalogAsset,
  type JointShapeName,
} from "@slabyrinth/core";
import {
  kitFacts,
  measurePiece,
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

/** A family's members and its kit table. */
export interface MeasuredFamily {
  readonly name: string;
  readonly members: readonly FamilyMember[];
  readonly facts: KitFacts;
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

/** Measures one family's pieces from their meshes and its kit table (pieces with no mesh are left out). */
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
  }));
  return { name, members, facts: kitFacts(pieces) };
}

/** A family's table for the palettes: only the fits on (and the shapes of) the palettes' own surface pieces. */
export function paletteKit(
  facts: KitFacts,
  palette: ReadonlySet<string>,
): KitFacts & { shapes: JointShapeName[] } {
  const surfaces = Object.fromEntries(
    JOINT_SHAPES.map((s) => [s, facts.surfaces[s].filter((id) => palette.has(id))]),
  ) as Record<JointShapeName, string[]>;
  const joints = Object.fromEntries(
    JOINT_SHAPES.map((s) => [s, facts.joints[s].filter((f) => palette.has(f.on))]),
  ) as KitFacts["joints"];
  return {
    module: facts.module,
    surfaces,
    joints,
    shapes: JOINT_SHAPES.filter((s) => surfaces[s].length > 0),
  };
}

/** An array of numbers as table text. */
const nums = (v: readonly number[]): string => `[${v.map((x) => String(r3(x))).join(", ")}]`;

/** The generated kit table's text (palette/kitJoints.ts). */
export function kitJointsFileText(
  kits: ReadonlyArray<{ name: string; kit: ReturnType<typeof paletteKit> }>,
  pieces: ReadonlyArray<{ asset: CatalogAsset; geom: PieceGeom; mesh: string }>,
): string {
  const body = [
    `import type { MeasuredKit, MeasuredKitPiece } from "./measured";`,
    "",
    `export const MEASURED_KITS: Readonly<Record<string, MeasuredKit>> = {`,
    ...kits.flatMap(({ name, kit }) => [
      // quoted only where a key must be, as the formatter writes it
      `  ${/^[A-Za-z_$][\w$]*$/.test(clean(name)) ? clean(name) : `"${clean(name)}"`}: {`,
      "    module: {",
      `      heights: ${nums(kit.module.heights)},`,
      `      widths: ${nums(kit.module.widths)},`,
      `      rises: ${nums(kit.module.rises)},`,
      "    },",
      `    shapes: [${kit.shapes.map((s) => `"${s}"`).join(", ")}],`,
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
    "/** The joint pieces above that the bundled palettes do not name: the collider each is placed by. */",
    ...(pieces.length === 0
      ? [`export const KIT_JOINT_PIECES: Readonly<Record<string, MeasuredKitPiece>> = {};`]
      : [
          `export const KIT_JOINT_PIECES: Readonly<Record<string, MeasuredKitPiece>> = {`,
          ...pieces.flatMap(({ asset, geom, mesh }) => [
            `  "${asset.uuid}": {`,
            `    name: "${clean(asset.name)}",`,
            `    originAt: "${geom.originAt}",`,
            `    center: ${nums([geom.boundsCenter.x, geom.boundsCenter.y, geom.boundsCenter.z])},`,
            `    size: ${nums([geom.size.x, geom.size.y, geom.size.z])},`,
            `    mesh: "${mesh}",`,
            "  },",
          ]),
          "};",
        ]),
    "",
  ].join("\n");
  return [
    "/**",
    " * GENERATED by `npm run render -- rests` (packages/render-cli/src/rests.ts, kits.ts) from the TaleSpire install's",
    " * meshes; do not edit by hand. Re-run it after the palette import (which runs it when TaleSpire is installed).",
    " *",
    " * The kit table (scene3d geom/kitJoints.ts) of every family (catalog kit folder) the bundled palettes use, measured",
    " * over all of the family's pieces with the measured fit test: its module, the joint shapes it has a palette surface",
    " * piece for, and for each the pieces that close it on those surface pieces, best first: how each is set and its gap",
    " * (0.02 or less is flush). A shape with no piece is none (an empty list). palette/kits.ts reads it; a piece's family",
    " * is its palette/pieceShapes.ts `kit`.",
    " *",
    `${TABLE_HASH_PREFIX}${tableBodyHash(body)} (palette/measured.ts checkTableHash: a core test recomputes it).`,
    " */",
    body,
  ].join("\n");
}
