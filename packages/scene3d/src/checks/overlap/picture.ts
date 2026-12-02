/**
 * The picture of a hotspot: two panels from the hotspot's framed camera. Left, the place as it is seen, with the pieces
 * of its collisions and flicker pairs tinted magenta; right, an x-ray: only the pieces no view shows (or barely), in
 * the same camera, so what is hidden there and how much of it reads at a glance (left alone when nothing is hidden
 * there). Panel size is the caller's.
 */
import { contactSheet, type Picture } from "../../raster/sheet";
import { renderScene } from "../../raster/raster";
import type { Scene } from "../../types/index";
import type { Hotspot } from "./report";

const TINT: readonly [number, number, number] = [255, 0, 200];

export function hotspotPicture(scene: Scene, h: Hotspot): Picture | null {
  const shot = h.camera?.shot;
  if (!shot) return null;
  const seen = renderScene(scene, shot);
  const marked = new Set(h.marked);
  for (let k = 0; k < seen.idAt.length; k++) {
    if (!marked.has(seen.idAt[k] ?? -1)) continue;
    for (let ch = 0; ch < 3; ch++)
      seen.rgba[k * 4 + ch] = Math.round(((seen.rgba[k * 4 + ch] ?? 0) + (TINT[ch] ?? 0) * 2) / 3);
  }
  const tiles = [
    {
      picture: seen,
      caption: `#${String(h.rank)} as seen${h.marked.length ? " (magenta: collide/flicker)" : ""}`,
    },
  ];
  if (h.waste.length > 0)
    tiles.push({
      // every unseen piece of the place, whatever level or layer the left panel hides
      picture: renderScene(
        scene,
        { ...shot, cutaway: shot.cutaway.within ? { within: shot.cutaway.within } : {} },
        { only: h.waste },
      ),
      caption: `#${String(h.rank)} unseen pieces only (${String(h.counts.waste)})`,
    });
  return contactSheet(tiles, { columns: tiles.length, tileWidth: shot.width });
}
