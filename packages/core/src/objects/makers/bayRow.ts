/**
 * The `bay_row` maker (an assembly, rule 8 "one functional bay, repeated"): one station repeated at a pitch along both
 * sides of the main deck, from the back deck's break forward, each side drawn on its own (the shell is symmetric, the
 * load is not). A station is skipped where a mast, a hatch, a way across (a site's lanes) or another row's station
 * stands; the stations it takes are taken for the makers after it.
 * - guns: the ship kit's cannon on the kit's hull, a pair per station, muzzles out over the rail (objects/facing.ts),
 *   along the straight midship only (the bow block narrows); default 3 stations 4 apart.
 * - stores: a barrel, a crate or a coil against each rail (the ship kit's cargo and coils first, seeded among its
 *   pieces), slightly askew; default as many stations as fit, 2.2 apart.
 */
import { single, type Placed } from "../../arrange/piece";
import { vary } from "../../arrange/modifiers";
import { hashUnitMixed } from "../../util/hash";
import { maxOf, minOf, pushAll } from "../../util/lists";
import { yawFacing } from "../facing";
import { halfWidthAt } from "../outline";
import { at, part, type Part } from "../recipe";
import { onDeck, type ComposedPart, type MakerContext } from "./context";

/** How far a station keeps from a taken one: a gun's, and a store's. */
const GUN_CLEAR = 1.6;
const STORE_CLEAR = 1.3;

export function makeBayRow(p: ComposedPart, ctx: MakerContext): Part[] {
  return p.opts?.bay === "guns" ? guns(p, ctx) : stores(p, ctx);
}

function guns(p: ComposedPart, ctx: MakerContext): Part[] {
  const { frame: d, kit } = ctx;
  const main = ctx.surfaces.find((s) => s.id === "deck");
  const cannon = kit.piece("shipCannon");
  if (!main || !cannon) return [];
  const count = p.repeat?.count ?? 3;
  const pitch = p.repeat?.pitch ?? 4;
  const xs = main.polygon.map((q) => q[0]);
  // along the straight midship, on any hull: where the deck is nearly its full width (the kit's hull: short of its
  // bow block; a planked one: short of its taper), and wide enough for a gun each side
  const widest = maxOf(xs.map((x) => halfWidthAt(main.polygon, x)));
  const room = (x: number): boolean =>
    halfWidthAt(main.polygon, x) >= Math.max(0.85 * widest, cannon.measures.length + 0.1) &&
    (!d.hull || x <= d.plan.length / 2 - d.hull.end - 1);
  const out: Placed[] = [];
  for (let x = minOf(xs) + 2; x <= maxOf(xs) - 1 && out.length < 2 * count; x += pitch) {
    if (!room(x)) continue;
    if (ctx.busy.some((b) => Math.abs(b - x) < GUN_CLEAR)) continue;
    const z = halfWidthAt(main.polygon, x) - cannon.measures.length / 2 - 0.05;
    out.push(
      // (mounted: muzzle out from the centre line, objects/facing.ts)
      at(cannon, x, d.deck, z, yawFacing(cannon, [0, 1])),
      at(cannon, x, d.deck, -z, yawFacing(cannon, [0, -1], 180)),
    );
    ctx.busy.push(x);
  }
  noteShort(
    p,
    ctx,
    out.length / 2,
    count,
    `the straight midship holds no more stations ${pitch} apart clear of the masts, the hatch and the ways across`,
  );
  return out.length > 0 ? [part("cannon", "stowage", out, { rung: 100, kind: "detail" })] : [];
}

/** A row built short of the stations its repeat asked (only when it asked a count): what was built and why. */
function noteShort(p: ComposedPart, ctx: MakerContext, built: number, asked: number, why: string): void {
  if (p.repeat?.count === undefined || built >= asked) return;
  ctx.notes.set(p.id, { built: built > 0 ? `${built} a side of the ${asked} asked` : "", why });
}

function stores(p: ComposedPart, ctx: MakerContext): Part[] {
  const { frame: d, kit } = ctx;
  const main = ctx.surfaces.find((s) => s.id === "deck");
  if (!main) return [];
  const pitch = p.repeat?.pitch ?? 2.2;
  const count = p.repeat?.count ?? Infinity;
  const choice = ["barrel", "smallCrate", "fitting", "crate"] as const;
  const xs = main.polygon.map((q) => q[0]);
  const kits: Placed[] = [];
  let stations = 0;
  for (let x = minOf(xs) + 1.3; x <= maxOf(xs) - 1.3 && stations < count; x += pitch) {
    if (ctx.busy.some((b) => Math.abs(b - x) < STORE_CLEAR)) continue;
    stations++;
    const w = halfWidthAt(main.polygon, x) - 0.55;
    for (const side of [-1, 1]) {
      const id = choice[Math.floor(hashUnitMixed(d.seed, "kit", x, side) * choice.length)] ?? "barrel";
      // the ship kit's cargo and coils first (seeded among its pieces), else today's stand-ins
      const own = id === "fitting" ? "shipCoil" : "shipCargo";
      const q = kit.standIn(own) ? kit.pick(own, d.seed, x, side) : kit.piece(id);
      if (q && w > 1)
        pushAll(
          kits,
          onDeck(d, single(q, 90 * Math.floor(4 * hashUnitMixed(d.seed, "kit-turn", x, side))), x, side * w),
        );
    }
  }
  noteShort(
    p,
    ctx,
    stations,
    count,
    `the main deck holds no more stations ${pitch} apart clear of the masts, the hatch, the ways across and the other rows`,
  );
  const tilt = { seed: `${d.seed}:cargo`, yaw: 15, along: 0.06, across: 0.06 };
  return kits.length > 0
    ? [part("deck kits", "stowage", vary(kits, tilt), { rung: 100, kind: "detail" })]
    : [];
}
