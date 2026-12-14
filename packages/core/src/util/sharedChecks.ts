/**
 * The numbers the build's checks in core and the scene checks over meshes (scene3d) both decide by, in one home: core
 * reads them on the pieces' measured shapes, scene3d on the real meshes, so the two answer alike where both can.
 */
export { SUPPORT_SLACK } from "./sunk";

/**
 * The overlap meter's coplanar rule (two large faces in one plane flicker in the game): scene3d
 * checks/overlap/pairs.ts reads it on meshes, compile/verify/assemblies.ts on measured shapes.
 */
export const COPLANAR_RULE = {
  /** Two faces closer than this (tiles) in one plane flicker. */
  gap: 0.02,
  /** Over at least this much shared face (tiles²). */
  area: 0.05,
  /** At least this share of the points read on the shared face must show both pieces' surfaces there, exposed. */
  share: 0.25,
} as const;
