/**
 * The logo as a waiting sign: its labyrinth is walked line by line from the outer gap to the stone, and then goes the
 * way it came. Every line is a bar that slides through its own slot, so only transforms and opacity are animated and
 * the sign keeps moving while the page is busy. With reduced motion it is the finished mark, standing still.
 */
import type { CSSProperties } from "react";
import { MARK, type MarkRing } from "../../shared/brandMark";

/** The box the logo is laid out in, in px (as <Mark>'s view box: the 100-unit tile and 4 units around it, twice). */
const UNIT = 2;
const BOX = 108 * UNIT;
/** Normalised logo coordinate (-1…1) to px in that box. */
const px = (n: number): number => ((n + 1) * 50 + 4) * UNIT;

interface Line {
  left: number;
  top: number;
  width: number;
  height: number;
  /** The way it is walked: one step along x or y. */
  dx: number;
  dy: number;
}

/** A ring's lines, walked clockwise from one end of its gap to the other; a corner belongs to the line that ends there. */
function linesOf({ half, gap }: MarkRing): Line[] {
  const g = MARK.gapHalfLength;
  const w = MARK.ringHalfWidth;
  const corners: Array<[x: number, y: number]> =
    gap === "bottom"
      ? [
          [-g, half],
          [-half, half],
          [-half, -half],
          [half, -half],
          [half, half],
          [g, half],
        ]
      : [
          [-half, -g],
          [-half, -half],
          [half, -half],
          [half, half],
          [-half, half],
          [-half, g],
        ];
  return corners.slice(1).map((to, i) => {
    const from = corners[i] ?? to;
    const dx = Math.sign(to[0] - from[0]);
    const dy = Math.sign(to[1] - from[1]);
    const start = i === 0 ? 0 : w;
    const end = i === corners.length - 2 ? 0 : w;
    const xs = [from[0] + dx * start, to[0] + dx * end].map((v, k) => (dx === 0 ? v + (k * 2 - 1) * w : v));
    const ys = [from[1] + dy * start, to[1] + dy * end].map((v, k) => (dy === 0 ? v + (k * 2 - 1) * w : v));
    const [left, right] = [px(Math.min(...xs)), px(Math.max(...xs))];
    const [top, bottom] = [px(Math.min(...ys)), px(Math.max(...ys))];
    return { left, top, width: right - left, height: bottom - top, dx, dy };
  });
}

const LINES = MARK.rings.flatMap(linesOf);
const STONE = px(-MARK.centreHalf);

export function MazeLoader({ size }: { size: number }) {
  return (
    <span className="maze" style={{ width: size, height: size }} aria-hidden="true">
      <span className="maze__box" style={{ width: BOX, height: BOX, transform: `scale(${size / BOX})` }}>
        <span className="maze__tile" style={{ inset: px(-1), borderRadius: MARK.tileRadius * 50 * UNIT }} />
        {LINES.map(({ dx, dy, ...at }, i) => (
          <span key={i} className="maze__line" style={at}>
            <i style={{ "--dx": dx, "--dy": dy, "--step": i } as CSSProperties} />
          </span>
        ))}
        <span className="maze__stone" style={{ inset: STONE }}>
          <i style={{ "--step": LINES.length } as CSSProperties} />
        </span>
      </span>
    </span>
  );
}
