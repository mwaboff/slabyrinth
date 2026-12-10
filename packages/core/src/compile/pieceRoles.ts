/**
 * Generator 8: what a build declares its pieces to be, as the 3D joint checks read it (scene3d PieceRole; the render
 * CLI's intent document, `slabyrinth-piece-roles` version 1): the groups the stages declared (RealizedSet.groups), each
 * with its role and its pieces by their index in the build (the realized set's placements in level order, which is the
 * order a scene of the build holds them in). A group is an element's pieces of one part path (an instance split into
 * `<id>#<n>` is one element). A surface or member meant to have gaps (`open`) is declared a part: its connection is
 * read, its seams are not. Empty for a build that declares nothing (every generator before 8).
 */
import type { Placement, PlacementSet } from "../contracts/compiler";
import type { GroupRole, PieceGroup } from "../arrange/piece";

/** One declared group: its id (element and part), its role and its pieces by index in the build. */
export interface DeclaredPieceGroup {
  readonly id: string;
  readonly role: GroupRole;
  readonly pieces: number[];
}

export function declaredPieceGroups(
  set: Pick<PlacementSet, "levels"> & { readonly groups?: ReadonlyMap<Placement, PieceGroup> },
): DeclaredPieceGroup[] {
  const groups = set.groups;
  if (!groups || groups.size === 0) return [];
  const out = new Map<string, DeclaredPieceGroup>();
  let index = 0;
  for (const lv of set.levels)
    for (const p of lv.placements) {
      const g = groups.get(p);
      const i = index++;
      if (!g) continue;
      const raw = p.source.elementId ?? "";
      const hash = raw.lastIndexOf("#");
      const element = hash > 0 && /^\d+$/.test(raw.slice(hash + 1)) ? raw.slice(0, hash) : raw;
      const role: GroupRole = g.open && (g.role === "surface" || g.role === "member") ? "part" : g.role;
      const id = `${lv.levelId}/${element}/${g.path}`;
      let d = out.get(id);
      if (!d) out.set(id, (d = { id, role, pieces: [] }));
      d.pieces.push(i);
    }
  return [...out.values()];
}
