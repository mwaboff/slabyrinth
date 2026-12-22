/** A rectangle in px, measured from the map's own corner. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The largest part of a `w` × `h` map that `cover` leaves in view beside, above or below it. */
export function freePart(w: number, h: number, cover: Box): Box {
  const left = Math.min(w, Math.max(0, cover.x));
  const right = Math.min(w, Math.max(0, cover.x + cover.w));
  const top = Math.min(h, Math.max(0, cover.y));
  const bottom = Math.min(h, Math.max(0, cover.y + cover.h));
  if (right <= left || bottom <= top) return { x: 0, y: 0, w, h }; // it stands beside the map, not over it
  const parts: Box[] = [
    { x: 0, y: 0, w: left, h },
    { x: right, y: 0, w: w - right, h },
    { x: 0, y: 0, w, h: top },
    { x: 0, y: bottom, w, h: h - bottom },
  ];
  return parts.reduce((best, p) => (p.w * p.h > best.w * best.h ? p : best));
}
