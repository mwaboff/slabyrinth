/**
 * The picture a map file keeps for its card on the home screen. Until version 0.7.0 it was drawn with the map's legend
 * under the map, up to three quarters of its height, so the card showed a list of symbols. Such a picture is cut when a
 * map is listed; the file keeps it until the plan changes and a new one is drawn (wiring/thumbnails.ts).
 */

/** The margin of a drawn map, on both sides together, in squares (render-canvas pngLayout). */
const MARGIN = 1;

/** The part of a level's picture that is the map, in px from its top; null when that is all of it. */
export function mapPart(
  pngBase64: string,
  level: { w: number; h: number },
): { width: number; height: number } | null {
  // width and height stand in the first chunk, right behind the signature
  const head = Buffer.from(pngBase64.slice(0, 32), "base64");
  if (head.length < 24) return null;
  const width = head.readUInt32BE(16);
  const height = Math.round((width * (level.h + MARGIN)) / (level.w + MARGIN));
  return head.readUInt32BE(20) > height + 1 ? { width, height } : null;
}
