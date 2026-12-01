/**
 * The `band` maker: a rubbing strake (technique D3), one plank course just outside a plank-banded shell's side at the
 * deck line, round the whole outline. Detail: built at the finest level of detail only, cut early by the budget. The
 * ship kit's hull carries its own wale in its tiles, so there it builds nothing.
 */
import { run } from "../../arrange/along";
import { lengthwise, type Arrangement } from "../../arrange/piece";
import { transform } from "../../arrange/transform";
import { coursesOf, inGangway, sideAt } from "../body";
import { closedOutline, insetConvex } from "../outline";
import { part, type Part } from "../recipe";
import type { ComposedPart, MakerContext } from "./context";

export function makeBand(_p: ComposedPart, ctx: MakerContext): Part[] {
  const { frame: d, kit } = ctx;
  if (d.hull || ctx.lod < 2) return [];
  const plank = kit.piece("plank");
  const courses = coursesOf(d, kit);
  if (!plank || courses.length === 0) return [];
  const y = d.deck - 0.3;
  const on = courses.find((c) => c.y <= y && c.y + c.piece.variant.geom.size.y >= y) ?? courses[0];
  const out = (on?.piece.measures.width ?? plank.measures.width) / 2 + plank.measures.width / 2 + 0.005;
  const ringPts = insetConvex(closedOutline(sideAt(d, y)), -out);
  const wale: Arrangement = transform(
    run(lengthwise(plank), { path: { points: ringPts, closed: true }, overlap: 0.05 }),
    { dy: y },
  );
  return [
    part(
      "wale",
      "trim",
      wale.filter((q) => !inGangway(d, q)),
      { rung: 100, kind: "detail", hold: "fastened" },
    ),
  ];
}
