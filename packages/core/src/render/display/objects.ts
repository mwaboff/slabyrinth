/**
 * Composed objects in plan (generator 7's `Level.objects`, and any object placed as a site): the outline of the cells
 * each object's body covers on this level (its arrangement instances, objects/place.ts), drawn over the floors so a
 * hull reads over the water and its decks inside it. Styled "object-hull", one item per object, its ref the object id.
 */
import type { DisplayItem } from "../../contracts/resolved";
import { isObjectBody, objectOf } from "../../objects/siteIds";
import type { DisplayCtx } from "./context";
import { cellRings } from "./rings";

export function objectItems(c: DisplayCtx): DisplayItem[] {
  const { level } = c;
  const byObject = new Map<string, Set<number>>();
  const { x: bx, y: by, w, h } = level.bounds;
  for (const a of level.arrangements ?? []) {
    if (!isObjectBody(a)) continue;
    const id = objectOf(a.id);
    if (id === null) continue;
    const cells = byObject.get(id) ?? new Set<number>();
    for (const [x, y] of a.cells)
      if (x >= bx && y >= by && x < bx + w && y < by + h) cells.add((y - by) * w + (x - bx));
    byObject.set(id, cells);
  }
  const items: DisplayItem[] = [];
  for (const [id, cells] of byObject) {
    const rings = cellRings(level, (i) => cells.has(i));
    if (rings.length > 0)
      items.push({ layer: "area_outline", style: "object-hull", geom: { rings, closed: true }, ref: id });
  }
  return items;
}
