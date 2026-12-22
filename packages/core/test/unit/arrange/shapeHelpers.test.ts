/**
 * The shape helpers (generator 8, switch `shapeHelpers`): `revolve` and `loft` (arrange/assemblyRevolve.ts,
 * assemblyLoft.ts, laid by assemblyShell.ts).
 *
 * On the fixture `shape-helpers-yard` (bundled pieces, measured silhouettes): a convex and a concave revolve and a
 * four-course loft on a polygon outline leave no line of sight through their shells on the pieces' measured shapes
 * (palette/pieceShape.ts measuredInside, the readings the seam checks share), sideways at every height and from above
 * over every closed top, and the build's own seam and connection checks report nothing; seeded faults (a facet
 * removed, a course shifted, courses stacked box on box without the overlap) are found by the same reading. On
 * synthetic pieces:
 * facet counts divide 24, the refusals name the part (a revolve's tile, a loft's corner tile at a corner that is not
 * square, a loft's tile on a slanting side), tiles stand on the grid, the flicker assumption is read, and generator 7
 * (the switch off) refuses both operators.
 */
import { describe, expect, it } from "vitest";
import type {
  Assembly,
  AssemblyLoft,
  AssemblyPart,
  AssemblyPiece,
  MapPlan,
} from "../../../src/contracts/plan";
import {
  expandAssembly,
  libraryOf,
  placedBox,
  type AssemblyExpansion,
  type AssemblyLibrary,
  type Placed,
} from "../../../src/arrange";
import { measured } from "../../../src/arrange/assemblyShell";
import { SnapshotPieces } from "../../../src/arrange/assemblyFrame";
import { PROUD } from "../../../src/arrange/fused";
import { measuredInside } from "../../../src/palette/pieceShape";
import { bundledPalettes } from "../../../src/palette";
import { validatePlan } from "../../../src/plan";
import { generatorProfile } from "../../../src/plan/generator";
import { planRules, resolvePlan } from "../../../src/resolve";
import { compileResolved } from "../../../src/compile";
import { slabCodec } from "../../../src/slab";
import { TILE_STEP_ACROSS, TILE_STEP_UP } from "../../../src/util/tileGrid";
import { turnedHalfExtents } from "../../../src/util/turn";
import { maxOf } from "../../../src/util/lists";
import { paletteSnapshot } from "../../../src/agent/toolRun/writeAssembly";
import { OPEN_SEAM, openJoints, type OpenJoint } from "../../../src/arrange/shellSeams";
import { openJointWords } from "../../../src/arrange/assembly";
import { SEAMS } from "../../../src/compile/verify/joints";
import { loadPlan } from "../../fixtures";

type V3 = readonly [number, number, number];

// ─────────────────────────────── measured lines of sight ───────────────────────────────

/** The pieces' measured shapes as one test of points (every piece of the fixture is measured). */
function solidOf(pieces: readonly Placed[]): (x: number, y: number, z: number) => boolean {
  const cells = new Map<string, Array<(x: number, y: number, z: number) => boolean>>();
  for (const p of pieces) {
    const inside = measuredInside({
      asset: p.piece.variant.wanted,
      geom: p.piece.variant.geom,
      pose: { turn: p.yaw, at: { x: p.x, y: p.y, z: p.z } },
    });
    if (!inside) throw new Error(`${p.piece.variant.name} is not measured`);
    const b = placedBox(p);
    for (let x = Math.floor(b.min.x - 0.5); x <= Math.floor(b.max.x + 0.5); x++)
      for (let z = Math.floor(b.min.z - 0.5); z <= Math.floor(b.max.z + 0.5); z++) {
        const k = `${String(x)},${String(z)}`;
        const l = cells.get(k) ?? [];
        l.push(inside);
        cells.set(k, l);
      }
  }
  return (x, y, z) =>
    (cells.get(`${String(Math.floor(x))},${String(Math.floor(z))}`) ?? []).some((f) => f(x, y, z));
}

/** Does the line from `a` to `b` pass every piece (meet none)? */
function through(held: (x: number, y: number, z: number) => boolean, a: V3, b: V3, step = 0.02): boolean {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const n = Math.ceil(d / step);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (held(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)) return false;
  }
  return true;
}

/** The drawn top of a set of pieces (their colliders' tops; the fixture's pieces are drawn to them within 0.02). */
const topOf = (ps: readonly Placed[]): number =>
  Math.max(...ps.map((p) => p.y + p.piece.variant.geom.size.y));

/**
 * The top of a shell's skyline a level line may pass: the dips in its top edge are the piece's own shape, not a seam
 * (the 3D seam check's least slit length, 0.25, as compile/realize/rockSight.ts reads a skyline).
 */
const SKYLINE = 0.25;

/**
 * Lines of sight through a round shell about `c`: level ones from outside to the axis at every height of the shell
 * below its skyline, every `every` degrees; and, from above, straight down at the radii given.
 */
function roundSight(
  shell: readonly Placed[],
  all: readonly Placed[],
  c: readonly [number, number],
  reach: number,
  downAt: readonly number[],
  every = 2,
): { level: string[]; down: string[] } {
  const held = solidOf(all);
  const top = topOf(shell);
  const level: string[] = [];
  for (let y = 0.05; y < top - SKYLINE; y += 0.1)
    for (let a = 0; a < 360; a += every) {
      const u = [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
      const from: V3 = [c[0] + (u[0] ?? 0) * reach, y, c[1] + (u[1] ?? 0) * reach];
      if (through(held, from, [c[0], y, c[1]])) level.push(`${a}° at ${y.toFixed(2)}`);
    }
  const down: string[] = [];
  for (const r of downAt)
    for (let a = 0; a < 360; a += 10) {
      const x = c[0] + r * Math.cos((a * Math.PI) / 180);
      const z = c[1] + r * Math.sin((a * Math.PI) / 180);
      if (through(held, [x, top + 1.5, z], [x, -0.05, z])) down.push(`r ${r.toFixed(2)} ${a}°`);
    }
  return { level, down };
}

const plan = (): MapPlan => loadPlan("shape-helpers-yard");
const expanded = (p: MapPlan, id: string): AssemblyExpansion => expandAssembly(id, libraryOf(p));
const of = (e: AssemblyExpansion, path: string): Placed[] => e.pieces.filter((p) => p.group?.path === path);
const range = (from: number, to: number, step: number): number[] => {
  const out: number[] = [];
  for (let v = from; v <= to + 1e-9; v += step) out.push(v);
  return out;
};

describe("the fixture's shells close on the pieces' measured shapes", () => {
  it("expands with no problem, every revolve and loft piece's role a surface, its band and cap parts of their own", () => {
    const p = plan();
    for (const id of ["domed_shell", "flared_shell", "leaning_courses"]) {
      const e = expanded(p, id);
      expect(e.problems, id).toEqual([]);
      expect(of(e, "/parts/0").length, id).toBeGreaterThan(30);
      expect(new Set(of(e, "/parts/0").map((q) => q.group?.role))).toEqual(new Set(["surface"]));
    }
    expect(of(expanded(p, "domed_shell"), "/parts/0/cap").map((q) => q.group?.role)).toEqual(["part"]);
    // (one band round each joint between courses, each its own part)
    const bands = expanded(p, "leaning_courses").pieces.filter((q) =>
      q.group?.path.startsWith("/parts/0/band/"),
    );
    expect(new Set(bands.map((q) => q.group?.path))).toEqual(
      new Set(["/parts/0/band/0", "/parts/0/band/1", "/parts/0/band/2"]),
    );
    expect(new Set(bands.map((q) => q.group?.role))).toEqual(new Set(["part"]));
    expect(new Set(of(expanded(p, "leaning_courses"), "/parts/0/top").map((q) => q.group?.role))).toEqual(
      new Set(["surface"]),
    );
  });

  it("the convex revolve (a dome): no line of sight through it sideways at any height, nor down through its top", () => {
    const e = expanded(plan(), "domed_shell");
    const sight = roundSight(of(e, "/parts/0"), e.pieces, [0, 0], 4, range(0, 2.3, 0.1));
    expect(sight.level).toEqual([]);
    expect(sight.down).toEqual([]);
  }, 60_000);

  it("the concave revolve (a profile flaring out): none sideways, none down onto its stepped rings", () => {
    const e = expanded(plan(), "flared_shell");
    // (its middle stays open: the rings' innermost faces stand about 0.8 from the axis)
    const sight = roundSight(of(e, "/parts/0"), e.pieces, [0, 0], 4, range(1, 2.4, 0.1));
    expect(sight.level).toEqual([]);
    expect(sight.down).toEqual([]);
  }, 60_000);

  it("the four-course loft on a polygon: none sideways toward its middle at any height, none down through its top", () => {
    const p = plan();
    const e = expanded(p, "leaning_courses");
    const held = solidOf(e.pieces);
    const shell = of(e, "/parts/0");
    const top = topOf(shell);
    const level: string[] = [];
    for (let y = 0.05; y < top - SKYLINE; y += 0.1)
      for (let a = 0; a < 360; a += 2) {
        const u = [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
        if (through(held, [(u[0] ?? 0) * 6, y, (u[1] ?? 0) * 6], [0, y, 0]))
          level.push(`${a}° at ${y.toFixed(2)}`);
      }
    expect(level).toEqual([]);
    // from above, over the last course's outline less a little (its corners are rounded)
    const last = [
      [-2.5, -1.85],
      [1.3, -1.85],
      [2.4, 0],
      [1.3, 1.85],
      [-2.5, 1.85],
    ] as const;
    const insideLast = (x: number, z: number): boolean => {
      let hit = false;
      for (let i = 0, j = last.length - 1; i < last.length; j = i++) {
        const [ax, az] = last[i] as readonly [number, number];
        const [bx, bz] = last[j] as readonly [number, number];
        if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit;
      }
      return hit;
    };
    const down: string[] = [];
    for (let x = -2.4; x <= 2.3; x += 0.1)
      for (let z = -1.8; z <= 1.8; z += 0.1)
        if (insideLast(x, z) && through(held, [x, top + 2, z], [x, -0.05, z]))
          down.push(`${x.toFixed(1)}, ${z.toFixed(1)}`);
    expect(down).toEqual([]);
  }, 60_000);

  it("every ring's facet count divides 24, every piece turns in 15° steps", () => {
    for (const id of ["domed_shell", "flared_shell"]) {
      const shell = of(expanded(plan(), id), "/parts/0");
      // (a ring: the pieces at one height whose distances from the axis lie within 0.05 of each other's)
      const rings = new Map<string, number>();
      const byHeight = new Map<string, number[]>();
      for (const q of shell)
        byHeight.set(q.y.toFixed(3), [...(byHeight.get(q.y.toFixed(3)) ?? []), Math.hypot(q.x, q.z)]);
      for (const [y, rs] of byHeight) {
        const sorted = [...rs].sort((a, b) => a - b);
        let start = 0;
        sorted.forEach((r, i) => {
          if (i + 1 === sorted.length || (sorted[i + 1] ?? 0) - r > 0.05) {
            rings.set(`${y} r${r.toFixed(2)}`, i + 1 - start);
            start = i + 1;
          }
        });
      }
      for (const [y, n] of rings) expect(24 % n, `${id} ring at ${y}: ${n} facets`).toBe(0);
      for (const q of shell) expect(q.yaw % 15).toBe(0);
    }
  });

  it("the build's own seam and connection checks report nothing on the fixture, and it validates clean", () => {
    const palettes = bundledPalettes();
    const p = plan();
    expect(validatePlan(p, planRules(palettes)).issues.filter((i) => i.severity !== "info")).toEqual([]);
    // (the whole compile: realize, then verify's seam, connection and support checks on the measured shapes)
    const bundle = compileResolved(resolvePlan(p, palettes), palettes, slabCodec, {
      createdAt: "t",
      plan: p,
    });
    expect(bundle.diagnostics.map((d) => `${d.code}: ${d.message}`)).toEqual([]);
  }, 60_000);
});

describe("seeded faults are found by the same reading", () => {
  /** A cylinder of the fixture's stone piece: three rings of 12, the last flush with the top. */
  const cylinder = (): { e: AssemblyExpansion; lib: AssemblyLibrary } => {
    const p = plan();
    const design: Assembly = {
      id: "drum",
      name: "drum",
      pieces: { stone: "4e8c2ded-fd67-4c63-890e-8c655d445d1d" },
      parts: [{ op: "revolve", piece: "stone", centre: [0, 0], shape: "cylinder", radius: 2.3, height: 2.5 }],
    };
    const lib = libraryOf({ ...p, assemblies: [design] });
    return { e: expandAssembly("drum", lib), lib };
  };
  /** The rings, lowest first: pieces within 0.2 of each other's height (a ring's pieces stand on planes PROUD apart). */
  const ringsOf = (ps: readonly Placed[]): Placed[][] => {
    const out: Placed[][] = [];
    for (const q of [...ps].sort((a, b) => a.y - b.y)) {
      const last = out[out.length - 1];
      if (last && q.y - (last[0]?.y ?? 0) < 0.2) last.push(q);
      else out.push([q]);
    }
    return out;
  };

  it("the helper's own cylinder is closed", () => {
    const { e } = cylinder();
    expect(e.problems).toEqual([]);
    expect(ringsOf(e.pieces).map((r) => r.length)).toEqual([12, 12, 12]);
    expect(roundSight(e.pieces, e.pieces, [0, 0], 3.5, [], 1).level).toEqual([]);
  }, 60_000);

  it("a facet removed from the middle course opens a line of sight", () => {
    const { e } = cylinder();
    const [r0, r1, r2] = ringsOf(e.pieces);
    const cut = [...(r0 ?? []), ...(r1 ?? []).slice(1), ...(r2 ?? [])];
    expect(roundSight(cut, cut, [0, 0], 3.5, [], 1).level.length).toBeGreaterThan(0);
  }, 60_000);

  it("the middle course shifted up 0.3 opens a slit under it", () => {
    const { e } = cylinder();
    const [r0, r1, r2] = ringsOf(e.pieces);
    const moved = [...(r0 ?? []), ...(r1 ?? []).map((q) => ({ ...q, y: q.y + 0.3 })), ...(r2 ?? [])];
    expect(roundSight(moved, moved, [0, 0], 3.5, [], 1).level.length).toBeGreaterThan(0);
  }, 60_000);

  it("a shell that nothing changed is not read again; with its courses moved, or its piece's size changed, it is", () => {
    const drum = cylinder().e.pieces;
    const closed = openJoints(drum);
    expect(closed).toEqual([]);
    expect(openJoints(cylinder().e.pieces)).toBe(closed);
    const [, , r2] = ringsOf(drum);
    const lifted = drum.map((q) => (r2?.includes(q) ? { ...q, y: q.y + 0.4 } : q));
    expect(openJoints(lifted)).not.toEqual([]);
    const wider = drum.map((q) => {
      const { geom } = q.piece.variant;
      const variant = { ...q.piece.variant, geom: { ...geom, size: { ...geom.size, x: geom.size.x + 1 } } };
      return { ...q, piece: { ...q.piece, variant } };
    });
    expect(openJoints(wider)).not.toBe(closed);
  });

  it("the courses laid without the helper's overlap (each on the box top of the one under it) open slits", () => {
    const { e, lib } = cylinder();
    const [r0, r1] = ringsOf(e.pieces);
    const snaps = new SnapshotPieces(lib.pieces);
    const stone = snaps.piece(lib.pieces["4e8c2ded-fd67-4c63-890e-8c655d445d1d"] as AssemblyPiece);
    const m = measured(stone, snaps);
    // the helper's step: at most the drawn height less the course overlap and the dips in the measured top
    const step = (r1?.[0]?.y ?? 0) - (r0?.[0]?.y ?? 0);
    expect(step).toBeLessThanOrEqual(m.height - m.topDip - 0.02 + 1e-9);
    expect(step).toBeGreaterThan(m.height - m.topDip - 0.05);
    // a box rule's: courses stacked a whole drawn height apart (touching boxes, no overlap)
    const boxed = [0, 1].flatMap((k) => (r0 ?? []).map((q) => ({ ...q, y: q.y + k * m.height })));
    expect(roundSight(boxed, boxed, [0, 0], 3.5, [], 1).level.length).toBeGreaterThan(0);
  }, 60_000);
});

// ─────────────────────────────── synthetic pieces ───────────────────────────────

const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
function snap(
  n: number,
  kind: "tile" | "prop",
  x: number,
  y: number,
  z: number,
  more: Partial<AssemblyPiece> = {},
): AssemblyPiece {
  return {
    id: uuid(n),
    name: `piece ${n}`,
    kind,
    size: { x, y, z },
    originAt: kind === "tile" ? "minCorner" : "center",
    boundsCenter: { x: 0, y: y / 2, z: 0 },
    ...more,
  };
}
const PANEL = snap(1, "prop", 1, 1, 0.1);
const SLAB = snap(2, "prop", 2, 1, 0.4);
const WALL = snap(3, "tile", 1, 2, 0.5, { kit: "wallkit" });
const CURVE = snap(4, "tile", 1, 2, 1, { kit: "wallkit" });
const FLAT = snap(5, "prop", 1, 0.2, 1);
const TABLE: Record<string, AssemblyPiece> = Object.fromEntries(
  [PANEL, SLAB, WALL, CURVE, FLAT].map((p) => [p.id, p]),
);
const KEYS = { panel: PANEL.id, slab: SLAB.id, wall: WALL.id, curve: CURVE.id, flat: FLAT.id };
const lib = (parts: AssemblyPart[], more: Partial<AssemblyLibrary> = {}): AssemblyLibrary => ({
  assemblies: [{ id: "thing", name: "thing", pieces: KEYS, parts }],
  pieces: TABLE,
  ...more,
});
const expand = (parts: AssemblyPart[], more: Partial<AssemblyLibrary> = {}): AssemblyExpansion =>
  expandAssembly("thing", lib(parts, more));

// ─────────────────────────────── bundled pieces ───────────────────────────────

const PAL = bundledPalettes();
/** Bundled pieces by key: their snapshots as the write tool stores them. */
const BUNDLED: Record<string, string> = {
  brick: "1072c6a5-c5b0-4dab-bab8-b0ba63474b4b", // a wall tile 1 x 2 x 0.5 (a kit)
  brick2: "bc45f985-92aa-42de-8bea-9f5e9ed26060", // a wall tile 2 x 2 x 0.5
  curve: "fc97447a-03a8-45fa-9bf4-94d8670830ff", // a curved wall tile 4 x 2 x 4, its inside measured
  banner: "4e6ea0bb-509c-4cfd-b8d1-0bcfd952b857", // a tall panel prop 1.22 x 3.31 x 0.37
  stone: "4e8c2ded-fd67-4c63-890e-8c655d445d1d", // a panel prop 1.98 x 1.0 x 0.43
  stub: "4bfa31f6-193d-4a17-9989-322b18451faa", // a small upright prop 0.47 across
  pallet: "a28a145c-9009-4f95-98e7-4dfc79bd52c9", // a flat prop 1 x 0.26 x 1
  pole: "fbcb8d3a-9cdd-4b73-850e-894cf6d4f9b9", // a tall narrow prop 0.27 x 3.66 x 0.28
};
/** One part over bundled pieces, expanded. */
function bundled(part: AssemblyPart, keys: readonly string[]): AssemblyExpansion {
  const pieces: Record<string, AssemblyPiece> = {};
  for (const k of keys) {
    const s = paletteSnapshot(PAL, BUNDLED[k] as string);
    if (s) pieces[s.id] = s;
  }
  const a: Assembly = {
    id: "thing",
    name: "thing",
    pieces: Object.fromEntries(keys.map((k) => [k, BUNDLED[k] as string])),
    parts: [part],
  };
  return expandAssembly("thing", { assemblies: [a], pieces });
}

describe("refusals name the part", () => {
  it("a revolve with a tile piece is refused as any tile turned off a quarter turn (the signed text)", () => {
    const e = expand([
      { op: "revolve", id: "shell", piece: "wall", centre: [0, 0], shape: "cylinder", radius: 2, height: 2 },
    ]);
    expect(e.pieces).toEqual([]);
    expect(e.problems.map((p) => [p.path, p.message, p.hint])).toEqual([
      [
        "/parts/0",
        'part "shell": wall is a tile and turns only in quarter turns.',
        "Use a prop of the same shape (find_pieces like:00000000 kind:prop) or the kit's own curved piece.",
      ],
    ]);
  });

  it("a revolve's band or cap that is a tile is refused, naming the part", () => {
    const band = expand([
      {
        op: "revolve",
        id: "shell",
        piece: "slab",
        band: "wall",
        centre: [0, 0],
        shape: "cylinder",
        radius: 2,
        height: 2,
      },
    ]);
    expect(band.problems[0]?.message).toBe('part "shell": wall is a tile and turns only in quarter turns.');
    const cap = expand([
      {
        op: "revolve",
        id: "shell",
        piece: "slab",
        cap: "wall",
        centre: [0, 0],
        shape: "dome",
        radius: 2,
        height: 2,
      },
    ]);
    expect(cap.problems[0]?.message).toBe('part "shell": wall is a tile: revolve lays props only.');
  });

  it("a loft whose corner is a curved tile at a corner that is not square is refused, naming the part (the signed text)", () => {
    const e = bundled(
      {
        op: "loft",
        id: "body",
        piece: "brick",
        corner: "curve",
        outline: {
          points: [
            [-4, -4],
            [4, -4],
            [0, 4],
          ],
        },
        courses: [0],
      },
      ["brick", "curve"],
    );
    expect(e.pieces).toEqual([]);
    expect(e.problems.map((p) => [p.path, p.message])).toEqual([
      ["/parts/0", 'part "body": curve is a tile and turns only in quarter turns.'],
    ]);
  });

  it("a corner tile never measured is refused: whether it curves, and which way, is not known", () => {
    const e = expand([
      { op: "loft", id: "body", piece: "wall", corner: "curve", outline: { we: 6, ns: 4 }, courses: [0] },
    ]);
    expect(e.problems[0]?.message).toBe(
      'part "body": curve is a tile whose shape was never measured, so whether it curves, and which way, is not known',
    );
  });

  it("a measured straight tile as the corner is refused as straight, with a hint true for the outline at hand", () => {
    const tiles = bundled(
      { op: "loft", id: "body", piece: "brick", corner: "brick2", outline: { we: 6, ns: 4 }, courses: [0] },
      ["brick", "brick2"],
    );
    expect(tiles.problems[0]?.message).toBe(
      'part "body": brick2 is a straight tile: it cannot turn a corner',
    );
    expect(tiles.problems[0]?.hint).toBe("leave corner out (the tile sides then meet square at each corner)");
    // (prop sides on a triangle: they overlap at each corner, square or not)
    const props = bundled(
      {
        op: "loft",
        id: "body",
        piece: "stone",
        corner: "brick",
        outline: {
          points: [
            [-3, -2],
            [3, -2],
            [0, 3],
          ],
        },
        courses: [0],
      },
      ["stone", "brick"],
    );
    expect(props.problems[0]?.message).toBe('part "body": brick is a straight tile: it cannot turn a corner');
    expect(props.problems[0]?.hint).toBe(
      "leave corner out (the sides then overlap at each corner), or use a prop as the corner piece",
    );
  });

  it("a loft of tiles on a side at a slant is refused naming the side, whatever turn the tile would snap to", () => {
    // (a side 4° off east-west: its tiles would snap to a quarter turn and stagger; the side's direction is checked)
    const e = bundled(
      {
        op: "loft",
        id: "body",
        piece: "brick",
        outline: {
          points: [
            [0, 0],
            [6, 0.4],
            [6, 4],
            [0, 4],
          ],
        },
        courses: [0],
      },
      ["brick"],
    );
    expect(e.pieces).toEqual([]);
    expect(e.problems[0]?.message).toBe(
      'part "body": brick is a tile and lies only along sides running east-west or north-south; its side from [0, 0] to [6, 0.4] runs at a slant.',
    );
    expect(e.problems[0]?.hint).toBe(
      "Use a prop of the same shape (find_pieces like:1072c6a5 kind:prop), or move the outline's points so every side runs east-west or north-south.",
    );
  });

  it("names the slanted side by the points the model wrote: its order, about at, whatever the course's inset", () => {
    // (written clockwise and about a centre off the origin; the second course moved in: the laid course runs the
    // other way round, from other points; the side named is the written one)
    const e = bundled(
      {
        op: "loft",
        id: "body",
        piece: "brick",
        at: [5, -3],
        outline: {
          points: [
            [0, 0],
            [0, 4],
            [6, 4],
            [6, 0.4],
          ],
        },
        courses: [0, 0.5],
      },
      ["brick"],
    );
    expect(e.problems[0]?.message).toBe(
      'part "body": brick is a tile and lies only along sides running east-west or north-south; its side from [6, 0.4] to [0, 0] runs at a slant.',
    );
  });

  it("neither shape nor profile, or a shape without its sizes, is refused naming the part", () => {
    expect(expand([{ op: "revolve", id: "s", piece: "slab", centre: [0, 0] }]).problems[0]?.message).toBe(
      'part "s": it has neither shape nor profile',
    );
    expect(
      expand([{ op: "revolve", id: "s", piece: "slab", centre: [0, 0], shape: "dome" }]).problems[0]?.message,
    ).toBe('part "s": a dome needs radius and height');
  });
});

describe("tiles in a loft", () => {
  const onGrid = (p: Placed): boolean => {
    const s = p.piece.variant.geom.size;
    const h = turnedHalfExtents(s.x, s.z, p.yaw);
    const on = (v: number, step: number): boolean => Math.abs(v / step - Math.round(v / step)) < 1e-6;
    return (
      p.yaw % 90 === 0 &&
      on(p.x - h.x, TILE_STEP_ACROSS) &&
      on(p.y, TILE_STEP_UP) &&
      on(p.z - h.z, TILE_STEP_ACROSS)
    );
  };

  it("a rectangle of wall tiles with a kit's curved tile a corner: on the grid, no tile moved, courses touching", () => {
    const e = bundled(
      {
        op: "loft",
        id: "body",
        piece: "brick",
        corner: "curve",
        outline: { we: 12, ns: 10 },
        courses: [0, 0],
      },
      ["brick", "curve"],
    );
    expect(e.problems).toEqual([]);
    expect(e.moves).toEqual([]);
    for (const p of e.pieces) expect(onGrid(p), JSON.stringify([p.x, p.y, p.z, p.yaw])).toBe(true);
    const curves = e.pieces.filter((p) => p.piece.variant.uuid === BUNDLED["curve"]);
    expect(curves).toHaveLength(8);
    expect(new Set(curves.map((p) => p.yaw)).size).toBe(4);
    expect([...new Set(e.pieces.map((p) => p.y))].sort()).toEqual([0, 2]);
    // (no corner was written: nothing is said of one)
    expect(e.notes).toEqual([]);
  });

  it("a written outline on the module is laid as written: the sides one way run through, the others butt, no move", () => {
    for (const [we, ns] of [
      [6, 4],
      [7, 3],
    ] as const) {
      const e = bundled({ op: "loft", id: "body", piece: "brick", outline: { we, ns }, courses: [0, 0, 0] }, [
        "brick",
      ]);
      expect(e.problems).toEqual([]);
      expect(e.notes).toEqual([]);
      expect(e.moves).toEqual([]);
    }
  });

  it("a rectangle off the module is fitted to the nearest whole module, said in the signed words and its side", () => {
    const e = bundled(
      { op: "loft", id: "body", piece: "brick2", outline: { we: 5, ns: 3 }, courses: [0, 0] },
      ["brick2"],
    );
    expect(e.problems).toEqual([]);
    expect(e.notes).toEqual([
      'part "body": length 5 → 4 to fit the module of brick2 (2), its east-west sides.',
    ]);
    expect(e.moves).toEqual([]);
    const xs = e.pieces.map((p) => p.x);
    // (4 wide: no tile past the fitted outline, so none past the written one)
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(4);
  });

  it("an L of tiles whose runs come whole is laid with no move; one whose runs cannot is refused naming the side", () => {
    const L = (w: number): AssemblyPart => ({
      op: "loft",
      id: "body",
      piece: "brick",
      outline: {
        points: [
          [0, 0],
          [w, 0],
          [w, 2],
          [2, 2],
          [2, 5],
          [0, 5],
        ],
      },
      courses: [0],
    });
    const whole = bundled(L(6), ["brick"]);
    expect(whole.problems).toEqual([]);
    expect(whole.moves).toEqual([]);
    const off = bundled(L(6.25), ["brick"]);
    expect(off.pieces).toEqual([]);
    expect(off.problems[0]?.message).toBe(
      "part \"body\": course 1's side of brick from [0, 0] to [6.25, 0] runs 5.75, not a whole number of brick's module (1)",
    );
    expect(off.problems[0]?.hint).toBe(
      "use a prop of the same shape (find_pieces like:1072c6a5 kind:prop), or move the outline's points so every run of brick is a whole number of 1: a side's run is its length, less 0.5 at each outside corner where it ends against the side across, plus 0.5 at each inside corner it runs through",
    );
  });

  it("names the side whose run is not whole by the points the model wrote, in a later course too", () => {
    // (clockwise, about a centre off the origin, the second course moved in by a quarter: its runs are not whole)
    const e = bundled(
      {
        op: "loft",
        id: "body",
        piece: "brick",
        at: [2, 1],
        outline: {
          points: [
            [0, 0],
            [0, 5],
            [2, 5],
            [2, 2],
            [6, 2],
            [6, 0],
          ],
        },
        courses: [0, 0.25],
      },
      ["brick"],
    );
    // (the written points about `at`, in the written order; the laid course stands at [2.25, 5.75] and so on)
    expect(e.problems[0]?.message).toBe(
      "part \"body\": course 2's side of brick from [0, 5] to [2, 5] runs 0.5, not a whole number of brick's module (1)",
    );
  });
});

describe("the cap, a thin revolve and its height", () => {
  it("a cap is refused naming the part where the top is open wider than it spans; on a closed top it sits on the top ring", () => {
    const open = bundled(
      {
        op: "revolve",
        id: "basin",
        piece: "stone",
        cap: "stub",
        centre: [0, 0],
        shape: "bowl",
        radius: 4,
        height: 2.5,
      },
      ["stone", "stub"],
    );
    expect(open.pieces).toEqual([]);
    expect(open.problems[0]?.message).toMatch(
      /^part "basin": its cap stub \(0\.46 across\) cannot close its top, which is open .* across$/,
    );
    const closed = bundled(
      {
        op: "revolve",
        id: "dome",
        piece: "stone",
        cap: "stub",
        centre: [0, 0],
        shape: "dome",
        radius: 2.5,
        height: 3,
      },
      ["stone", "stub"],
    );
    expect(closed.problems).toEqual([]);
    const cap = closed.pieces.find((p) => p.group?.path === "/parts/0/cap");
    const ringTop = Math.max(
      ...closed.pieces.filter((p) => p.group?.path === "/parts/0").map((p) => p.y + 1),
    );
    expect(cap).toBeDefined();
    // (its drawn foot within the top ring's band: sunk into it, never above it)
    expect((cap?.y ?? 0) - 0.155).toBeLessThan(ringTop);
  });

  it("a radius under the piece's depth for more than a course is refused naming the part; at the axis' end it closes", () => {
    const thin = bundled(
      {
        op: "revolve",
        id: "post",
        piece: "stone",
        centre: [0, 0],
        shape: "cylinder",
        radius: 0.3,
        height: 4,
      },
      ["stone"],
    );
    expect(thin.pieces).toEqual([]);
    expect(thin.problems[0]?.message).toBe(
      'part "post": stone (0.43 deep) is deeper than the radius between 0 and 4 high, where the radius falls to 0.3: rings of it there would cross the axis',
    );
    expect(thin.problems[0]?.hint).toBe(
      "use a thinner piece, or a larger radius: the radius may be under the piece's depth for one course at most",
    );
    const cone = bundled(
      { op: "revolve", id: "cone", piece: "stone", centre: [0, 0], shape: "cone", radius: 4, height: 5 },
      ["stone"],
    );
    expect(cone.problems).toEqual([]);
    // (reaches its written height, to the planes its pieces stand PROUD apart on)
    const top = Math.max(...cone.pieces.map((p) => p.y + 1));
    expect(Math.abs(top - 5)).toBeLessThan(0.1);
  });

  it("a thin column of a thinner piece is built ring over ring to its height, and a height a ring cannot meet is said", () => {
    const e = bundled(
      {
        op: "revolve",
        id: "column",
        piece: "pole",
        centre: [0, 0],
        shape: "cylinder",
        radius: 0.4,
        height: 8,
      },
      ["pole"],
    );
    expect(e.problems).toEqual([]);
    const ys = [...new Set(e.pieces.map((p) => Math.round(p.y * 10) / 10))].sort((a, b) => a - b);
    expect(ys[0]).toBeCloseTo(0, 1);
    expect(Math.max(...e.pieces.map((p) => p.y)) + 3.66).toBeGreaterThan(7.9);
    const short = bundled(
      {
        op: "revolve",
        id: "ring",
        piece: "stone",
        centre: [0, 0],
        shape: "cylinder",
        radius: 3,
        height: 0.5,
      },
      ["stone"],
    );
    expect(short.notes).toEqual(['part "ring": height 0.5 → 1, as rings of stone reach']);
  });

  it("topRadius on a shape that does not read it is said", () => {
    const e = bundled(
      {
        op: "revolve",
        id: "d",
        piece: "stone",
        centre: [0, 0],
        shape: "dome",
        radius: 2,
        height: 2,
        topRadius: 1,
      },
      ["stone"],
    );
    expect(e.notes).toContain('part "d": topRadius 1 is not used: only a cone narrows to it');
  });
});

describe("a line that turns back", () => {
  it("lays no ring twice: an S profile of a piece taller than its turns comes back to rings it laid", () => {
    const e = bundled(
      {
        op: "revolve",
        id: "s",
        piece: "banner",
        centre: [0, 0],
        profile: [
          [2.2, 0],
          [2.83, 0.38],
          [2.83, 0.75],
          [2.2, 1.13],
          [1.56, 1.51],
          [1.56, 1.88],
          [2.2, 2.26],
        ],
        face: "out",
      },
      ["banner"],
    );
    expect(e.problems).toEqual([]);
    const pose = (p: Placed): string =>
      [p.piece.variant.uuid, p.x.toFixed(2), p.y.toFixed(2), p.z.toFixed(2), Math.round(p.yaw)].join(" ");
    expect(new Set(e.pieces.map(pose)).size).toBe(e.pieces.length);
  });
});

describe("a loft's top over any outline", () => {
  const ring = (n: number, r: number, turn = 0): Array<[number, number]> =>
    Array.from({ length: n }, (_, i) => {
      const a = turn + (2 * Math.PI * i) / n;
      return [Math.round(r * Math.cos(a) * 1000) / 1000, Math.round(r * Math.sin(a) * 1000) / 1000];
    });
  const topped = (points: Array<[number, number]>, courses: number[]): AssemblyExpansion =>
    bundled({ op: "loft", id: "body", piece: "stone", top: "pallet", outline: { points }, courses }, [
      "stone",
      "pallet",
    ]);
  const top = (e: AssemblyExpansion): Placed[] => e.pieces.filter((p) => p.group?.path === "/parts/0/top");

  it("a hexagon, a 32-gon and a triangle build with their tops, every top piece sunk into the last course", () => {
    for (const [points, courses] of [
      [ring(6, 3), [0]],
      [ring(6, 3), [0, 0.5]],
      [ring(6, 3), [0, 0, 0]],
      [ring(32, 3), [0, 0.2, 0.4]],
      [
        [
          [-3, -2],
          [3, -2],
          [0, 3],
        ],
        [0, 0.3],
      ],
    ] as Array<[Array<[number, number]>, number[]]>) {
      const e = topped(points, courses);
      expect(e.problems, JSON.stringify([points.length, courses])).toEqual([]);
      const courseTop = maxOf(e.pieces.filter((p) => p.shell?.kind === "course").map((p) => p.y + 1));
      for (const p of top(e)) expect(p.y).toBeLessThan(courseTop);
    }
  });

  it("a square turned 45° is topped as the square: the same pieces, turned", () => {
    const square = top(topped(ring(4, 3, Math.PI / 4), [0]));
    const turned = top(topped(ring(4, 3), [0]));
    expect(turned).toHaveLength(square.length);
    // (the same distances from the middle and the same planes; the outlines' points are written to a thousandth)
    const across = (l: Placed[]): number[] => l.map((p) => Math.hypot(p.x, p.z)).sort((a, b) => a - b);
    const planes = (l: Placed[]): string[] => l.map((p) => p.y.toFixed(2)).sort();
    const a = across(square);
    for (const [i, r] of across(turned).entries()) expect(Math.abs(r - (a[i] ?? 0))).toBeLessThan(0.02);
    expect(planes(turned)).toEqual(planes(square));
    expect(new Set(turned.map((p) => p.yaw))).toEqual(new Set([45]));
  });

  it("a top over a course leaning out past the one under it is refused naming that course", () => {
    const e = topped(ring(6, 3), [0, -0.5]);
    expect(e.problems[0]?.message).toMatch(
      /^part "body": its top would stand [\d.]+ clear of the pieces next to it, between [\d.]+ and [\d.]+ high$/,
    );
    expect(e.problems[0]?.hint).toBe(
      "course 2 leans out past the one under it: let the insets grow toward the top, or leave top out",
    );
  });
});

describe("a loft's top", () => {
  it("covers the inside of narrow outlines, every piece within the outline", () => {
    for (const [we, ns] of [
      [12, 1.2],
      [8, 1.6],
    ] as const) {
      const e = bundled(
        { op: "loft", id: "body", piece: "stone", top: "pallet", outline: { we, ns }, courses: [0, 0] },
        ["stone", "pallet"],
      );
      expect(e.problems).toEqual([]);
      const top = e.pieces.filter((p) => p.group?.path === "/parts/0/top");
      expect(top.length).toBeGreaterThan(0);
      for (const p of top) {
        expect(Math.abs(p.x) + 0.507).toBeLessThanOrEqual(we / 2 + 0.03);
        expect(Math.abs(p.z) + 0.512).toBeLessThanOrEqual(ns / 2 + 0.03);
      }
    }
  });

  it("is refused naming the part where its piece cannot cover the inside within the outline", () => {
    const e = bundled(
      { op: "loft", id: "body", piece: "stone", top: "pallet", outline: { we: 0.8, ns: 0.8 }, courses: [0] },
      ["stone", "pallet"],
    );
    expect(e.pieces).toEqual([]);
    expect(e.problems[0]?.message).toBe(
      'part "body": its top pallet (1.01 by 1.02) cannot cover the inside of the last course within its outline',
    );
  });
});

describe("small words", () => {
  it("an outline that crosses itself says so; the piece limit says pieces once", () => {
    const bowtie = expand([
      {
        op: "loft",
        id: "l",
        piece: "slab",
        outline: {
          points: [
            [0, 0],
            [3, 3],
            [3, 0],
            [0, 3],
          ],
        },
        courses: [0],
      },
    ]);
    expect(bowtie.problems[0]?.message).toBe('part "l": its outline crosses itself');
    const big = expand([
      { op: "revolve", id: "r", piece: "panel", centre: [0, 0], shape: "cylinder", radius: 40, height: 30 },
    ]);
    expect(big.problems[0]?.message).toMatch(/^part "r": it would make about \d+ pieces, over 1024$/);
    expect(big.problems[0]?.hint).toBe("use a larger piece, or a smaller shape");
  });

  it("a rectangle's north-south sides fitted are said as such", () => {
    const e = bundled(
      { op: "loft", id: "body", piece: "brick2", outline: { we: 4, ns: 4.5 }, courses: [0] },
      ["brick2"],
    );
    expect(e.notes).toEqual([
      'part "body": length 4.5 → 5 to fit the module of brick2 (2), its north-south sides.',
    ]);
  });

  it("a corner that cannot be turned: the hint is true for the outline at hand", () => {
    const rounded = bundled(
      {
        op: "loft",
        id: "body",
        piece: "brick",
        corner: "brick2",
        outline: { we: 6, ns: 4, corner: 1 },
        courses: [0],
      },
      ["brick", "brick2"],
    );
    expect(rounded.problems[0]?.hint).toBe(
      "leave corner out and set the outline's corner to 0 (the tile sides then meet square at each corner), or use a prop as the corner piece",
    );
    const slanted = bundled(
      {
        op: "loft",
        id: "body",
        piece: "brick",
        corner: "brick2",
        outline: {
          points: [
            [-3, -2],
            [3, -2],
            [0, 3],
          ],
        },
        courses: [0],
      },
      ["brick", "brick2"],
    );
    expect(slanted.problems[0]?.hint).toBe(
      "use props for the sides and the corner piece; a tile side must run east-west or north-south",
    );
  });

  it("a corner tile known only from its snapshot, which does not say how it curves, is refused saying so", () => {
    // (the bundled curved tile under an id no table holds: what the plan's snapshot says is all there is)
    const id = "0ff1ce00-0000-4000-8000-000000000001";
    const snap = paletteSnapshot(PAL, BUNDLED["curve"] as string);
    const brick = paletteSnapshot(PAL, BUNDLED["brick"] as string);
    if (!snap || !brick) throw new Error("no snapshot");
    const a: Assembly = {
      id: "thing",
      name: "thing",
      pieces: { brick: brick.id, curve: id },
      parts: [
        {
          op: "loft",
          id: "body",
          piece: "brick",
          corner: "curve",
          outline: { we: 12, ns: 10 },
          courses: [0],
        },
      ],
    };
    const e = expandAssembly("thing", {
      assemblies: [a],
      pieces: { [brick.id]: brick, [id]: { ...snap, id } },
    });
    expect(e.problems[0]?.message).toBe(
      'part "body": curve is a tile whose measured facts do not say whether it curves, or which way',
    );
  });

  it("a corner tile's size changes the outline's corner, said as the outline's", () => {
    const e = bundled(
      {
        op: "loft",
        id: "body",
        piece: "brick",
        corner: "curve",
        outline: { we: 12, ns: 10, corner: 2 },
        courses: [0],
      },
      ["brick", "curve"],
    );
    expect(e.notes).toContain('part "body": outline corner 2 → 4, the size of curve');
  });

  it("a kit's curved tile at a corner that is not square: the signed words, a hint that does not offer it back", () => {
    const e = bundled(
      {
        op: "loft",
        id: "body",
        piece: "stone",
        corner: "curve",
        outline: {
          points: [
            [-3, -2],
            [3, -2],
            [0, 3],
          ],
        },
        courses: [0],
      },
      ["stone", "curve"],
    );
    expect(e.problems[0]?.message).toBe('part "body": curve is a tile and turns only in quarter turns.');
    expect(e.problems[0]?.hint).toBe(
      "Use a prop as the corner piece (find_pieces like:fc97447a kind:prop), or move the outline's points so its corners are square.",
    );
  });

  it("a top over a course that leaves no open inside is refused saying the course closes it", () => {
    const e = bundled(
      { op: "loft", id: "body", piece: "stone", top: "pallet", outline: { we: 0.5, ns: 0.5 }, courses: [0] },
      ["stone", "pallet"],
    );
    expect(e.problems[0]?.message).toBe(
      'part "body": its last course leaves no open inside for its top pallet to cover',
    );
    expect(e.problems[0]?.hint).toBe("leave top out: the course's own pieces close it");
  });

  it("an open joint is worded by what it lies between, at heights above the part's base", () => {
    const loft: AssemblyPart = {
      op: "loft",
      id: "body",
      piece: "brick",
      base: 2,
      top: "slab",
      outline: { we: 6, ns: 4 },
      courses: [0],
    };
    const joint = (lower: string, upper: string, kind: "slit" | "hole"): OpenJoint => ({
      kind,
      gap: 0.2,
      from: 3,
      to: 3.2,
      lower,
      upper,
      pieces: ["aaaaaaaa-1", "bbbbbbbb-2"],
    });
    const words = (o: OpenJoint, part: AssemblyPart, tile = false): [string, string] =>
      openJointWords(
        o,
        part as AssemblyLoft,
        "/parts/0",
        "brick",
        (id) => id.slice(0, 1),
        () => tile,
      );
    // a top apart from the course under it
    expect(words(joint("/parts/0", "/parts/0/top", "slit"), loft)[0]).toBe(
      "its top would stand 0.2 clear of the pieces next to it, between 1 and 1.2 high",
    );
    // two pieces of one top apart: a seam or a hole of it, not the top standing clear
    expect(words(joint("/parts/0/top", "/parts/0/top", "slit"), loft)).toEqual([
      "its courses would leave a seam 0.2 wide between 1 and 1.2 high",
      "there its courses step further than brick closes: step the insets less, or use a smaller piece",
    ]);
    expect(words(joint("/parts/0/top", "/parts/0/top", "hole"), loft, true)).toEqual([
      "its pieces a and b would not meet along a course, leaving a gap 0.2 wide between 1 and 1.2 high",
      "use pieces whose ends meet there: another corner piece, or a prop of the same shape (find_pieces like:aaaaaaaa kind:prop)",
    ]);
    expect(words(joint("/parts/0", "/parts/0", "hole"), loft)[1]).toBe(
      "use pieces whose ends meet there: another corner piece, or a piece with square, full ends",
    );
    const revolve = (profile: boolean): AssemblyPart =>
      profile
        ? {
            op: "revolve",
            id: "r",
            piece: "brick",
            centre: [0, 0],
            profile: [
              [2, 0],
              [3, 2],
            ],
          }
        : { op: "revolve", id: "r", piece: "brick", centre: [0, 0], shape: "dome", radius: 2, height: 2 };
    expect(words(joint("/parts/0", "/parts/0", "hole"), revolve(true))[1]).toBe(
      "use a piece whose ends meet round a ring: one with square, full ends",
    );
    expect(words(joint("/parts/0", "/parts/0", "slit"), revolve(true))[1]).toBe(
      "there its profile turns back on itself or steps further than brick closes: make it run only outward or only inward there, step it less, or use a smaller piece",
    );
    expect(words(joint("/parts/0", "/parts/0", "slit"), revolve(false))[1]).toBe(
      "there its shape steps further than brick closes: use a smaller piece, or change its radius or height",
    );
  });

  it("the helpers' seam threshold is the build's", () => {
    expect(OPEN_SEAM).toBe(SEAMS.open);
  });
});

describe("the flicker assumption is read where courses overlap in one plane", () => {
  const drum: AssemblyPart[] = [
    { op: "revolve", id: "drum", piece: "panel", centre: [0, 0], shape: "cylinder", radius: 3, height: 1.6 },
  ];
  /** Each course's mean distance from the axis, lowest course first (pieces within 0.2 of each other's height). */
  const radii = (e: AssemblyExpansion): number[] => {
    const courses: Placed[][] = [];
    for (const q of [...e.pieces].sort((a, b) => a.y - b.y)) {
      const last = courses[courses.length - 1];
      if (last && q.y - (last[0]?.y ?? 0) < 0.2) last.push(q);
      else courses.push([q]);
    }
    return courses.map((c) => c.reduce((s, p) => s + Math.hypot(p.x, p.z), 0) / c.length);
  };

  it("while one piece overlapped in one plane flickers, the course over its own outline stands PROUD off it", () => {
    const on = expand(drum, { flickers: { sameOverlap: true, sharedPlane: true } });
    expect(on.problems).toEqual([]);
    // 24 facets (no half-facet turn on the 15° grid), two courses of one outline
    expect(on.pieces).toHaveLength(48);
    const r = radii(on);
    expect(r).toHaveLength(2);
    expect((r[1] ?? 0) - (r[0] ?? 0)).toBeCloseTo(2 * PROUD, 2);
  });

  it("while it does not, both courses keep the one plane", () => {
    const r = radii(expand(drum, { flickers: { sameOverlap: false, sharedPlane: false } }));
    expect(Math.abs((r[1] ?? 0) - (r[0] ?? 0))).toBeLessThan(0.01);
  });
});

describe("the switch", () => {
  it("off (generator 7), revolve and loft are refused as not built, naming the part", () => {
    const e = expand(
      [{ op: "revolve", id: "s", piece: "slab", centre: [0, 0], shape: "dome", radius: 2, height: 2 }],
      {
        shapeHelpers: false,
      },
    );
    expect(e.problems[0]?.message).toBe('part "s": revolve is not built yet');
    const l = expand([{ op: "loft", id: "l", piece: "slab", outline: { we: 4, ns: 4 }, courses: [0] }], {
      shapeHelpers: false,
    });
    expect(l.problems[0]?.message).toBe('part "l": loft is not built yet');
  });

  it("generator 7 has it off and refuses the fixture's assemblies; generator 8 has it on", () => {
    expect(generatorProfile(7).shapeHelpers).toBe(false);
    expect(generatorProfile(8).shapeHelpers).toBe(true);
    expect(libraryOf(loadPlan("shape-helpers-yard", { generator: 7 })).shapeHelpers).toBe(false);
    const issues = validatePlan(
      loadPlan("shape-helpers-yard", { generator: 7 }),
      planRules(bundledPalettes()),
    ).issues;
    expect(issues.filter((i) => i.severity === "error").length).toBeGreaterThan(0);
  });
});
