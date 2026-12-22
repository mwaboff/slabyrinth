/**
 * The joint checks (open_seam, detached, member_broken) on synthetic scenes of known shape: each seeded fault is found
 * by its own check and by no other check; the same build made right, a plain walled room and a flat platform of
 * lashed members report nothing new; dressing standing on the ground is not detached. Original shapes only; no game
 * meshes, no install.
 */
import {
  TILE_STEP_ACROSS,
  TILE_STEP_UP,
  snapTile,
  snapTilePoint,
  tileTurn,
  toScaled,
} from "@slabyrinth/core";
import { describe, expect, it } from "vitest";
import {
  GAME_GRID,
  runChecks,
  tileAsDrawn,
  type CheckCode,
  type MeshData,
  type PlanFacts,
  type PlanPassage,
  type PieceRole,
  type Scene,
} from "../src/index";
import { box, cylinderX, planOf, prism, saysOf, sceneOf, type Piece } from "./jointScene";

const NEW: readonly CheckCode[] = ["open_seam", "detached", "member_broken"];

/** The codes every check finds (the joint checks on), one entry per finding, sorted. */
const found = (scene: Scene, plan: PlanFacts | null = null): string[] =>
  runChecks(scene, plan, { joints: true })
    .findings.map((f) => f.code)
    .sort();

const wall = (name: string, mesh: MeshData, at: [number, number, number], rot = 0): Piece => ({
  name,
  mesh,
  at,
  rot,
  role: "wall",
  cls: "wall",
  element: "shell",
});

// ── seeded faults ──

/** A closed ring of `n` upright facets 0.5 wide and 2 tall, each turned to face out (a 15° step a facet). */
function ring(skip: number | null): Piece[] {
  const n = 24;
  const w = 0.5;
  const R = w / (2 * Math.tan(Math.PI / n));
  const out: Piece[] = [];
  for (let k = 0; k < n; k++) {
    if (k === skip) continue;
    const t = (k * 360) / n;
    const rad = (t * Math.PI) / 180;
    out.push(
      wall(
        `facet ${String(k)}`,
        box(-w / 2 - 0.01, 0, -0.05, w / 2 + 0.01, 2, 0.05),
        [R * Math.sin(rad), 0, R * Math.cos(rad)],
        t,
      ),
    );
  }
  return out;
}

/** Two courses of a straight run between end posts; the upper course raised by `lift`. */
function courses(lift: number): Piece[] {
  const out: Piece[] = [
    wall("end post", box(-0.4, 0, -0.2, 0, 4.4, 0.2), [0, 0, 0]),
    wall("end post", box(0, 0, -0.2, 0.4, 4.4, 0.2), [8, 0, 0]),
  ];
  for (let k = 0; k < 4; k++) {
    out.push(wall("course panel", box(0, 0, -0.1, 2, 2, 0.1), [2 * k, 0, 0]));
    out.push(wall("course panel", box(0, 0, -0.1, 2, 2, 0.1), [2 * k, 2 + lift, 0]));
  }
  return out;
}

/** A run of 2-tile panels laid from one end post toward another `span` away. */
function run(span: number): Piece[] {
  const out: Piece[] = [
    wall("end post", box(-0.4, 0, -0.2, 0, 2.5, 0.2), [0, 0, 0]),
    wall("end post", box(0, 0, -0.2, 0.4, 2.5, 0.2), [span, 0, 0]),
  ];
  for (let x = 0; x + 2 <= span + 1e-9; x += 2)
    out.push(wall("run panel", box(0, 0, -0.1, 2, 2.5, 0.1), [x, 0, 0]));
  return out;
}

/** A sloped section: `len` along its own axis rising at `rise` a tile, `t` thick across the axis, `w` wide. */
function slopedSection(len: number, rise: number, t: number, w: number): MeshData {
  const a = Math.atan(rise);
  const ax = [Math.cos(a), Math.sin(a)] as const;
  const nr = [-Math.sin(a), Math.cos(a)] as const;
  return prism((u, v, k) => [
    u * len * ax[0] + (v - 0.5) * t * nr[0],
    u * len * ax[1] + (v - 0.5) * t * nr[1] + t / 2,
    (k - 0.5) * w,
  ]);
}

/**
 * A member of three sloped sections, the first standing on the ground. Right: each set on the previous one's measured
 * high end, sunk 0.05 along the axis. On boxes: each continues the axis with its box starting where the previous
 * section's box ends (the boxes touch; the real end faces, square to the slope, stand apart).
 */
function member(onBoxes: boolean): Piece[] {
  const m = slopedSection(1.2, 0.5, 0.4, 0.3);
  const a = Math.atan(0.5);
  // the box of one section in its own frame
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  for (let k = 0; k + 2 < m.positions.length; k += 3) {
    x0 = Math.min(x0, m.positions[k] ?? 0);
    x1 = Math.max(x1, m.positions[k] ?? 0);
    y0 = Math.min(y0, m.positions[k + 1] ?? 0);
  }
  const out: Piece[] = [];
  let at: [number, number, number] = [0, -y0, 0];
  for (let k = 0; k < 3; k++) {
    out.push({ name: "sloped section", mesh: m, at, element: "frame", role: "feature", cls: "prop" });
    // on boxes: the next section continues the axis, its box starting where the previous box ends (the boxes touch)
    const s = onBoxes ? (x1 - x0) / Math.cos(a) : 1.15;
    at = [at[0] + Math.cos(a) * s, at[1] + Math.sin(a) * s, 0];
  }
  return out;
}

/** A frame of two uprights and a rod across them, with a round part at the rod's end set `off` beyond it. */
function rodAndRound(off: number): Piece[] {
  const part = (name: string, mesh: MeshData, at: [number, number, number]): Piece => ({
    name,
    mesh,
    at,
    element: "rig",
    role: "feature",
    cls: "prop",
  });
  return [
    part("upright", box(-0.15, 0, -0.15, 0.15, 1.5, 0.15), [0, 0, 0]),
    part("upright", box(-0.15, 0, -0.15, 0.15, 1.5, 0.15), [2, 0, 0]),
    part("rod", cylinderX(0.08, 2.6), [-0.3, 1.58, 0]),
    // the round part's face should sink 0.05 over the rod's end (x 2.3)
    part("round part", cylinderX(0.5, 0.15), [2.25 + off, 1.58, 0]),
  ];
}

describe("joint checks: seeded faults, each found by its own check only", () => {
  it("a facet removed from a closed ring is an open seam", () => {
    expect(found(sceneOf(ring(null)))).toEqual([]);
    const f = found(sceneOf(ring(0)));
    expect(f.length).toBeGreaterThan(0);
    expect(new Set(f)).toEqual(new Set(["open_seam"]));
    const seam = runChecks(sceneOf(ring(0)), null, { only: ["open_seam"] }).findings[0];
    expect(seam?.measure["width"]).toBeGreaterThan(0.4);
  });

  it("a course shifted 0.3 up leaves a seam between the courses", () => {
    expect(found(sceneOf(courses(0)))).toEqual([]);
    const f = runChecks(sceneOf(courses(0.3)), null, { joints: true }).findings;
    expect(new Set(f.map((x) => x.code))).toEqual(new Set(["open_seam"]));
    for (const x of f) {
      expect(x.measure["width"]).toBeCloseTo(0.3, 1);
      expect(x.message).toContain("between courses");
    }
  });

  it("a run that does not divide its span leaves a seam at its end", () => {
    expect(found(sceneOf(run(4)))).toEqual([]);
    const f = runChecks(sceneOf(run(4.5)), null, { joints: true }).findings;
    expect(f.map((x) => x.code)).toEqual(["open_seam"]);
    expect(f[0]?.measure["width"]).toBeCloseTo(0.5, 1);
    expect(f[0]?.message).toContain("in the run");
  });

  it("member sections seated on their boxes are broken members, not detached or floating", () => {
    const plan = planOf(["frame"]);
    expect(found(sceneOf(member(false)), plan)).toEqual([]);
    const f = runChecks(sceneOf(member(true)), plan, { joints: true }).findings;
    expect(f.map((x) => x.code)).toEqual(["member_broken", "member_broken"]);
    for (const x of f) expect(x.measure["gap"]).toBeGreaterThan(0.1);
  });

  it("a round part 0.2 off the rod it should sit on is detached, not floating", () => {
    const plan = planOf(["rig"]);
    expect(found(sceneOf(rodAndRound(0)), plan)).toEqual([]);
    const f = runChecks(sceneOf(rodAndRound(0.2)), plan, { joints: true }).findings;
    expect(f.map((x) => x.code)).toEqual(["detached"]);
    expect(f[0]?.measure["gap"]).toBeCloseTo(0.15, 1);
    expect(f[0]?.pieces.map((p) => p.name)).toEqual(["round part", "rod"]);
  });
});

describe("joint checks: sound builds report nothing", () => {
  /** A 4 × 4 room: floor tiles, 2-tile wall panels on three sides, the fourth with an opening piece in a 1-tile gap. */
  function room(): Piece[] {
    const out: Piece[] = [];
    for (let x = 0; x < 4; x++)
      for (let z = 0; z < 4; z++)
        out.push({
          name: "floor tile",
          mesh: box(0, 0, 0, 1, 0.25, 1),
          at: [x, 0, z],
          role: "floor",
          cls: "floor",
          element: "floor",
        });
    const panel = box(0, 0, -0.1, 2, 2.5, 0.1);
    for (const x of [0, 2]) out.push(wall("wall panel", panel, [x, 0.25, 0]));
    for (const x of [0, 2]) out.push(wall("wall panel", panel, [x, 0.25, 4]));
    for (const z of [0, 2]) out.push(wall("wall panel", panel, [0, 0.25, z + 2], 90));
    out.push(wall("wall panel", box(0, 0, -0.1, 1.5, 2.5, 0.1), [4, 0.25, 4], 90));
    out.push(wall("wall panel", box(0, 0, -0.1, 1.5, 2.5, 0.1), [4, 0.25, 1.5], 90));
    out.push({
      name: "opening",
      mesh: box(-0.08, 0, 0, 0.08, 2.5, 1),
      at: [4, 0.25, 1.5],
      role: "opening",
      cls: "opening",
      element: "opening",
    });
    for (const [x, z] of [
      [0, 0],
      [4, 0],
      [0, 4],
      [4, 4],
    ] as const)
      out.push(wall("corner post", box(-0.15, 0, -0.15, 0.15, 2.6, 0.15), [x, 0.25, z]));
    // dressing on the floor and on the ground outside
    out.push({ name: "drum", mesh: cylinderX(0.3, 0.7), at: [1.5, 0.55, 1.5], rot: 90, element: "drum" });
    out.push({ name: "lump", mesh: box(-0.4, 0, -0.3, 0.4, 0.5, 0.3), at: [6, 0, 6], element: "lump" });
    return out;
  }

  /** A flat platform: lashed members side by side on two cross members, dressing on top. */
  function platform(): Piece[] {
    const out: Piece[] = [];
    for (const x of [0.4, 2.6])
      out.push({
        name: "cross member",
        mesh: box(-0.15, 0, 0, 0.15, 0.3, 3),
        at: [x, 0, 0],
        element: "deck",
        role: "feature",
        cls: "prop",
      });
    for (let z = 0; z < 10; z++)
      out.push({
        name: "deck member",
        mesh: cylinderX(0.15, 3),
        at: [0, 0.45, 0.15 + z * 0.3],
        element: "deck",
        role: "feature",
        cls: "prop",
      });
    out.push({
      name: "block",
      mesh: box(-0.3, 0, -0.3, 0.3, 0.6, 0.3),
      at: [1.5, 0.56, 1.5],
      element: "block",
    });
    return out;
  }

  it("a plain walled room with its opening, a drum on its floor and a lump outside", () => {
    expect(
      runChecks(sceneOf(room()), null, { joints: true }).findings.filter((f) => NEW.includes(f.code)),
    ).toEqual([]);
  });

  it("a flat platform of members side by side reads as one connected group", () => {
    expect(
      runChecks(sceneOf(platform()), planOf(["deck"]), { joints: true }).findings.map((f) => f.message),
    ).toEqual([]);
  });

  it("a declaration never silences a reading: a piece declared apart but held only by box reach is still reported", () => {
    const scene = sceneOf(rodAndRound(0.2));
    const apart = (i: number): PieceRole | null =>
      scene.instances[i]?.name === "round part" ? { role: "apart", group: "round" } : null;
    const r = runChecks(scene, planOf(["rig"]), { joints: true, intent: apart });
    expect(r.findings.map((f) => [f.code, f.severity, f.detail])).toEqual([
      ["detached", "warn", "declared apart, but held only by a box reach"],
    ]);
    expect(r.declarations?.notes.map((n) => n.note)).toEqual([
      "declared apart: held only by a box reach (its real surface touches nothing that carries it)",
    ]);
  });

  it("declaring the sections of a broken member as anything else does not hide the break", () => {
    const pieces = member(true);
    const plan = planOf(["frame"]);
    for (const say of [
      (): PieceRole => ({ role: "part", group: "p" }),
      (): PieceRole => ({ role: "rests", group: "r" }),
      (): PieceRole => ({ role: "apart", group: "a" }),
      (i: number): PieceRole => ({ role: "member", group: `own ${String(i)}` }),
    ]) {
      const codes = runChecks(sceneOf(pieces), plan, { joints: true, intent: say }).findings.map(
        (f) => f.code,
      );
      expect(codes).toContain("member_broken");
    }
  });

  it("a line of level boards stepped up overlaps all along: whole where assemblies are held by contact, broken at a gap", () => {
    // each board 0.13 up and 0.4 on from the one before, from the ground; its own end lies clear of the next one
    const line = (left: readonly number[]): Piece[] =>
      left.map((k) => ({
        name: "board",
        mesh: box(0, 0, -0.07, 2, 0.16, 0.07),
        at: [k * 0.4, k * 0.13, 0],
        element: "line",
        says: { role: "member", group: "line" },
      }));
    const breaks = (pieces: Piece[], held: string[]): number =>
      runChecks(sceneOf(pieces), planOf([], [], held), {
        joints: true,
        only: ["member_broken"],
        intent: saysOf(pieces),
      }).findings.length;
    const all = Array.from({ length: 14 }, (_, k) => k);
    expect(breaks(line(all), ["line"])).toBe(0);
    expect(breaks(line(all.filter((k) => k !== 6)), ["line"])).toBe(1);
    // (a generator 8 placement keeps the reading it had, by reach alone)
    expect(breaks(line(all), [])).toBeGreaterThan(0);
  });

  it("runs only when asked: the default checks (the app's pictures) never report the joint codes", () => {
    const codes = runChecks(sceneOf(ring(0)), null).findings.map((f) => f.code);
    expect(codes.filter((c) => NEW.includes(c))).toEqual([]);
  });

  it("leaves the default checks' findings as they were (codes, order, measures), joints off or on", () => {
    // a floating block, a sunk block, two clashing blocks and the room's opening
    const scene = sceneOf([
      ...room(),
      { name: "block", mesh: box(-0.3, 0, -0.3, 0.3, 0.6, 0.3), at: [2.5, 1.2, 2.5], element: "b1" },
      { name: "block", mesh: box(-0.3, 0, -0.3, 0.3, 0.6, 0.3), at: [1, -0.2, 3], element: "b2" },
      { name: "block", mesh: box(-0.3, 0, -0.3, 0.3, 0.6, 0.3), at: [3, 0.25, 3], element: "b3" },
      { name: "block", mesh: box(-0.3, 0, -0.3, 0.3, 0.6, 0.3), at: [3.1, 0.25, 3.1], element: "b4" },
    ]);
    const shown = (fs: ReturnType<typeof runChecks>["findings"]): string[] =>
      fs
        .filter((f) => !NEW.includes(f.code))
        .map((f) => `${f.code} ${f.severity} ${JSON.stringify(f.measure)}`);
    const off = shown(runChecks(scene, null).findings);
    // (on real scenes: render-cli test/storedScenes.test.ts pins every check's findings on six stored scenes, compared
    // with a run you make with the game's meshes)
    expect(off).toEqual([
      'floating fault {"pieces":1,"gap":0.35,"underBoxTop":-0.35}',
      'sunk warn {"buried":0.75,"depth":0.45}',
      'clash fault {"share":0.69,"volume":0.15}',
    ]);
    expect(shown(runChecks(scene, null, { joints: true }).findings)).toEqual(off);
  });

  it("does not measure pieces drawn as boxes, and counts them", () => {
    const scene = sceneOf(ring(0));
    for (const i of scene.instances) i.stand = "box";
    const r = runChecks(scene, null, { joints: true });
    expect(r.findings.filter((f) => NEW.includes(f.code))).toEqual([]);
    expect(r.unmeasured).toBe(scene.instances.length);
    expect(runChecks(scene, null).unmeasured).toBeUndefined();
  });
});

describe("joint checks: openings need a plan's word or an opening piece", () => {
  /** A run stopping one tile short of the next run on a floored strip, with floor on both sides. */
  function shortOnFloor(): Piece[] {
    const panel = box(0, 0, -0.1, 2, 2.5, 0.1);
    const out = [
      wall("run panel", panel, [0, 0, 0]),
      wall("run panel", panel, [2, 0, 0]),
      wall("run panel", panel, [5, 0, 0]),
    ];
    for (let x = -1; x < 8; x++)
      for (const z of [-1, 0])
        out.push({
          name: "floor tile",
          mesh: box(0, -0.25, 0, 1, 0, 1),
          at: [x, 0, z],
          role: "floor",
          cls: "floor",
          element: "floor",
        });
    return out;
  }
  const door = (y: number, level = 0): PlanPassage => ({
    id: "d",
    kind: "door",
    levelIndex: level,
    a: { x: 4, y, z: 0 },
    b: { x: 5, y, z: 0 },
    normal: { x: 0, y: 0, z: 1 },
    width: 1,
  });

  it("reports a run a tile short on a floored room where the plan made no passage", () => {
    const f = runChecks(sceneOf(shortOnFloor()), planOf(), { joints: true }).findings;
    expect(f.map((x) => x.code)).toEqual(["open_seam"]);
    expect(f[0]?.measure["width"]).toBeCloseTo(1, 1);
    expect(f[0]?.detail).toContain("no planned passage");
  });

  it("takes the plan's passage there as an opening, but not one on another storey", () => {
    expect(runChecks(sceneOf(shortOnFloor()), planOf([], [door(0)]), { joints: true }).findings).toEqual([]);
    const above = runChecks(sceneOf(shortOnFloor()), planOf([], [door(5)]), { joints: true }).findings;
    expect(above.map((x) => x.code)).toEqual(["open_seam"]);
    const otherLevel = runChecks(sceneOf(shortOnFloor()), planOf([], [door(0, 1)]), {
      joints: true,
    }).findings;
    expect(otherLevel.map((x) => x.code)).toEqual(["open_seam"]);
  });

  it("takes a gap the plan left between walls (no wall on the grid there) as an opening, and still reports the slit where a wall was planned", () => {
    // the gap edge at x 4..5: the resolved grid has no wall there (a rim open before a door, a gate between runs)
    const gapped = { ...planOf(), wallGaps: [{ ...door(0), id: "gap h 4,0", kind: "gap" }] };
    expect(runChecks(sceneOf(shortOnFloor()), gapped, { joints: true }).findings).toEqual([]);
    // a gap elsewhere on the line excuses nothing here: the wall planned over 4..5 is missing a piece
    const elsewhere = {
      ...planOf(),
      wallGaps: [
        { ...door(0), id: "gap h 9,0", kind: "gap", a: { x: 9, y: 0, z: 0 }, b: { x: 10, y: 0, z: 0 } },
      ],
    };
    const f = runChecks(sceneOf(shortOnFloor()), elsewhere, { joints: true }).findings;
    expect(f.map((x) => x.code)).toEqual(["open_seam"]);
    expect(f[0]?.detail).toContain("no planned passage");
  });

  it("excuses a slit only within a gap's own span: one at a wall end beside a gap is still reported, a door's frame reaches", () => {
    // a gap over 5..6 ends half a tile past the slit's middle (4.5): it is the next edge's, not this one's
    const beside = (kind: string) => ({
      ...planOf(),
      wallGaps: [{ ...door(0), id: "beside", kind, a: { x: 5, y: 0, z: 0 }, b: { x: 6, y: 0, z: 0 } }],
    });
    const f = runChecks(sceneOf(shortOnFloor()), beside("gap"), { joints: true }).findings;
    expect(f.map((x) => x.code)).toEqual(["open_seam"]);
    // a door there keeps its reach (its piece has a frame)
    const asDoor = { ...planOf(), passages: beside("door").wallGaps };
    const g = runChecks(sceneOf(shortOnFloor()), asDoor, { joints: true }).findings;
    expect(g.filter((x) => x.code === "open_seam")).toEqual([]);
  });

  it("falls back to the shape only with no plan (a bare slab)", () => {
    expect(runChecks(sceneOf(shortOnFloor()), null, { joints: true }).findings).toEqual([]);
  });

  it("tells a slit seen through from one backed by a piece right behind it", () => {
    const backed = [...run(4.5), wall("panel behind", box(0, 0, -0.1, 2, 2.5, 0.1), [3.5, 0, 0.6])];
    const f = runChecks(sceneOf(backed), null, { only: ["open_seam"] }).findings;
    expect(f.map((x) => [x.severity, x.measure["seenThrough"]])).toEqual([["warn", 0]]);
    expect(f[0]?.detail).toContain("backed");
    const g = runChecks(sceneOf(run(4.5)), null, { only: ["open_seam"] }).findings;
    expect(g.map((x) => [x.severity, x.measure["seenThrough"]])).toEqual([["fault", 1]]);
  });
});

describe("joint checks: thick pieces, posts and steps do not hide a slit", () => {
  it("a course of tile-thick blocks raised 0.3 is reported, as a warning between solid masses", () => {
    const block = box(0, 0, -0.5, 2, 1, 0.5);
    const pieces: Piece[] = [wall("end block", box(-1, 0, -0.5, 0, 2.3, 0.5), [0, 0, 0])];
    for (const x of [0, 2]) {
      pieces.push(wall("block", block, [x, 0, 0]));
      pieces.push(wall("block", block, [x, 1.3, 0]));
    }
    pieces.push(wall("end block", box(0, 0, -0.5, 1, 2.3, 0.5), [4, 0, 0]));
    const f = runChecks(sceneOf(pieces), null, { only: ["open_seam"] }).findings;
    expect(f.length).toBeGreaterThan(0);
    for (const x of f) {
      expect(x.severity).toBe("warn");
      expect(x.detail).toContain("between solid masses");
      expect(x.measure["width"]).toBeCloseTo(0.3, 1);
    }
  });

  it("a wall stopping short of a post is reported", () => {
    const pieces = [
      wall("run panel", box(0, 0, -0.1, 2, 2.5, 0.1), [0, 0, 0]),
      wall("post", box(0, 0, -0.15, 0.3, 2.6, 0.15), [2.4, 0, 0]),
      wall("run panel", box(0, 0, -0.1, 2, 2.5, 0.1), [2.7, 0, 0]),
    ];
    const f = runChecks(sceneOf(pieces), null, { only: ["open_seam"] }).findings;
    expect(
      f.map((x) =>
        x.pieces
          .map((p) => p.name)
          .sort()
          .join("+"),
      ),
    ).toContain("post+run panel");
  });

  it("steps standing against the wall beside a slit do not make it an opening; steps across the gap do", () => {
    const steps = (z: number): Piece => ({
      name: "steps",
      mesh: box(0, 0, 0, 1, 1, 1),
      at: [4, 0, z],
      role: "link",
      cls: "stairs",
      element: "steps",
    });
    const beside = runChecks(sceneOf([...run(4.5), steps(0.15)]), planOf(), { only: ["open_seam"] }).findings;
    expect(beside.map((x) => x.code)).toEqual(["open_seam"]);
    const across = runChecks(sceneOf([...run(4.5), steps(-0.5)]), planOf(), { only: ["open_seam"] }).findings;
    expect(across).toEqual([]);
  });
});

describe("joint checks: paired members each keep their own chain", () => {
  it("two parallel lines of sections, each with a broken joint, are both reported", () => {
    const rail = (x: number, z: number, y: number): Piece => ({
      name: "rail section",
      mesh: box(0, 0, -0.06, 1.5, 0.12, 0.06),
      at: [x, y, z],
      role: "feature",
      cls: "prop",
      element: "rails",
    });
    const post = (x: number): Piece => ({
      name: "upright",
      mesh: box(-0.1, 0, -0.1, 0.1, 1.2, 0.1),
      at: [x, 0, 0],
      role: "feature",
      cls: "prop",
      element: "rails",
    });
    // two lines 0.4 apart, each of two sections 0.3 apart, held at their far ends by uprights
    const pieces = [
      post(-0.1),
      post(3.4),
      rail(0, 0, 0.6),
      rail(1.8, 0, 0.6),
      rail(0, 0, 1.0),
      rail(1.8, 0, 1.0),
    ];
    const f = runChecks(sceneOf(pieces), planOf(["rails"]), { joints: true }).findings;
    expect(f.map((x) => x.code)).toEqual(["member_broken", "member_broken"]);
  });
});

describe("tiles as the game draws them", () => {
  it("snaps x and z to the half tile and height to the quarter, ties to the even step, turns to the quarter below", () => {
    expect(GAME_GRID).toMatchObject({ tileXZ: 0.5, tileY: 0.25, tileTurn: 90 });
    expect([0, 0.2, 0.25, 0.3, 0.5, 0.7, 0.75, 0.8, 1.25, 1.75].map((v) => snapTile(v, 0.5))).toEqual([
      0, 0, 0, 0.5, 0.5, 0.5, 1, 1, 1, 2,
    ]);
    expect(tileAsDrawn({ x: 3.3, y: 1.1, z: -0.2 }, 45)).toEqual({ stored: { x: 3.5, y: 1, z: 0 }, rot: 0 });
    expect(tileAsDrawn({ x: 0, y: 0.6, z: 0 }, 105).rot).toBe(90);
  });

  it("agrees with core's tile grid (its one home), read at the slab's hundredths", () => {
    expect(GAME_GRID.tileXZ).toBe(TILE_STEP_ACROSS);
    expect(GAME_GRID.tileY).toBe(TILE_STEP_UP);
    const pasted = (v: number): number => toScaled(v) / 100;
    for (const [x, y, z, rot] of [
      [0.25, 0.125, 0.75, 15],
      [1.3, 0.6, -2.75, 60],
      [-0.25, 2.875, 4.49, 345],
      [0.749, 1.12, 0.2496, 30],
    ] as const) {
      const d = tileAsDrawn({ x, y, z }, rot);
      expect([d.stored.x, d.stored.y, d.stored.z]).toEqual(snapTilePoint(pasted(x), pasted(y), pasted(z)));
      expect(d.rot).toBe(tileTurn(rot));
    }
    // the slab holds hundredths: 0.749 is pasted as 0.75 (a tie, to the even 1.0), an eighth up as 0.13 (to 0.25)
    expect(tileAsDrawn({ x: 0.749, y: 0.125, z: 0.2496 }, 0).stored).toEqual({ x: 1, y: 0.25, z: 0 });
  });
});
