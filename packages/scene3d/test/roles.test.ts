/**
 * The joint checks driven by declared roles, on original builds made of props (no wall tiles): a closed row of round
 * uprights along a bending line, a floor of slats side by side, a curved row of blocks two courses high, a row of panels
 * between posts, a curved row with steps in a way through it, a rail along a backing, a sagging line of thin sections
 * through small nodes, a ring of chord sections, and a part hung from a bar by a thin hanger. Each planted
 * fault is found by its own check as a fault when the roles are given; each sound build reports nothing. Without roles
 * the checks fall back to reading shapes, whose findings on these builds are recorded here (they may be poor).
 */
import { describe, expect, it } from "vitest";
import { runChecks, type CheckCode, type PieceRole, type Scene } from "../src/index";
import { box, planOf, rod, saysOf, sceneOf, type Piece } from "./jointScene";

const JOINTS: readonly CheckCode[] = ["open_seam", "detached", "member_broken"];

const says = (role: PieceRole["role"], group: string): PieceRole => ({ role, group });

const prop = (
  name: string,
  mesh: Piece["mesh"],
  at: [number, number, number],
  s: PieceRole,
  rot = 0,
): Piece => ({
  name,
  mesh,
  at,
  rot,
  role: "feature",
  cls: "prop",
  element: s.group,
  says: s,
});

/** Every finding's code, with roles given or not. */
function codes(pieces: readonly Piece[], withRoles: boolean): string[] {
  const scene: Scene = sceneOf(pieces);
  return runChecks(scene, planOf(), { joints: true, ...(withRoles ? { intent: saysOf(pieces) } : {}) })
    .findings.map((f) => `${f.code}:${f.severity}`)
    .sort();
}
const jointCodes = (pieces: readonly Piece[], withRoles: boolean): string[] =>
  codes(pieces, withRoles).filter((c) => JOINTS.some((j) => c.startsWith(`${j}:`)));

// ── the builds ──

/** A row of round uprights 0.3 across, touching, along a line that turns 15° every four, closed by end pieces. */
function uprightRow(o: { drop?: number; dropLast?: boolean } = {}): Piece[] {
  const s = says("surface", "row");
  const out: Piece[] = [];
  let x = 0;
  let z = 0;
  let turn = 0;
  const pts: Array<[number, number]> = [];
  for (let k = 0; k < 16; k++) {
    pts.push([x, z]);
    if (k % 4 === 3) turn += 15;
    const t = (turn * Math.PI) / 180;
    x += 0.29 * Math.cos(t);
    z += 0.29 * Math.sin(t);
  }
  const first = pts[0] ?? [0, 0];
  const last = pts[pts.length - 1] ?? [0, 0];
  out.push(prop("end piece", box(-0.45, 0, -0.2, -0.1, 2.2, 0.2), [first[0], 0, first[1]], s));
  pts.forEach(([px, pz], k) => {
    if (k === o.drop || (o.dropLast === true && k === pts.length - 1)) return;
    out.push(prop("upright", rod(0.15, [0, 0, 0], [0, 2, 0]), [px, 0, pz], s));
  });
  const end = (turn * Math.PI) / 180;
  out.push(
    prop(
      "end piece",
      box(0.1, 0, -0.2, 0.45, 2.2, 0.2),
      [last[0], 0, last[1]],
      s,
      // the end piece faces along the last stretch
      -((end * 180) / Math.PI),
    ),
  );
  return out;
}

/** A floor of slats 0.3 wide side by side on two cross pieces standing on the ground. */
function slats(o: { drop?: number } = {}): Piece[] {
  const out: Piece[] = [
    prop("cross piece", box(-0.15, 0, 0, 0.15, 0.42, 3), [0.4, 0, 0], says("member", "cross a")),
    prop("cross piece", box(-0.15, 0, 0, 0.15, 0.42, 3), [2.6, 0, 0], says("member", "cross b")),
  ];
  for (let k = 0; k < 10; k++) {
    if (k === o.drop) continue;
    out.push(prop("slat", box(0, 0, 0, 3, 0.08, 0.3), [0, 0.42, k * 0.3], says("surface", "slats")));
  }
  return out;
}

/** A curved row of blocks, each turned 15° from the last, two courses high; the upper course lifted by `lift`. */
function curvedCourses(lift = 0): Piece[] {
  const s = says("surface", "curve");
  const R = 0.6 / (2 * Math.sin((7.5 * Math.PI) / 180));
  const out: Piece[] = [];
  for (const [y, course] of [
    [0, "lower"],
    [0.5 + lift, "upper"],
  ] as const)
    for (let k = 0; k < 8; k++) {
      const t = k * 15;
      const r = (t * Math.PI) / 180;
      out.push(
        prop(
          `${course} block`,
          box(-0.3, 0, -0.15, 0.3, 0.5, 0.15),
          [R * Math.sin(r), y, R * Math.cos(r)],
          s,
          t,
        ),
      );
    }
  return out;
}

/** A closed ring of twelve blocks on the ground, each turned 30° from the last, touching at their inner corners. */
function blockRing(drop?: number): Piece[] {
  const R = 1.5;
  const L = 2 * R * Math.sin((15 * Math.PI) / 180) + 0.01;
  const out: Piece[] = [];
  for (let k = 0; k < 12; k++) {
    if (k === drop) continue;
    const t = k * 30;
    const r = (t * Math.PI) / 180;
    const d = R * Math.cos((15 * Math.PI) / 180);
    out.push(
      prop(
        "block",
        box(-L / 2, 0, -0.1, L / 2, 0.5, 0.1),
        [d * Math.sin(r), 0, d * Math.cos(r)],
        says("surface", "ring"),
        t,
      ),
    );
  }
  return out;
}

/**
 * A row of panels with a one-tile gap: with a piece of another group standing in it, or declared an opening (the
 * panels either side say so), or neither.
 */
function wayThrough(o: { stander?: boolean; declared?: boolean; gap?: number }): Piece[] {
  const g = o.gap ?? 1;
  const out = [0, 1, 2, 3 + g, 4 + g, 5 + g].map((x, k) =>
    prop("panel", box(0, 0, -0.1, 1, 2.2, 0.1), [x, 0, 0], {
      role: "surface",
      group: "row",
      ...(o.declared === true && k === 2 ? { opensTo: [3] } : {}),
    }),
  );
  if (o.stander === true)
    out.push(prop("stander", box(0.05, 0, -0.08, 0.95, 2.1, 0.08), [3, 0, 0], says("rests", "in the gap")));
  return out;
}

/**
 * A row of four panels between two posts on a floor slab, a cap laid over the posts. The row may be lifted: its end
 * panels still touch the posts, and a lift of 0.3 brings its top against the cap.
 */
function rowBetweenPosts(lift = 0): Piece[] {
  return [
    prop("floor slab", box(0, -0.2, -0.6, 6, 0, 0.6), [0, 0, 0], says("rests", "floor")),
    prop("post", box(0, 0, -0.15, 0.3, 2.3, 0.15), [0, 0, 0], says("rests", "post a")),
    prop("post", box(0, 0, -0.15, 0.3, 2.3, 0.15), [5.7, 0, 0], says("rests", "post b")),
    prop("cap", box(0, 0, -0.15, 6, 0.2, 0.15), [0, 2.3, 0], says("rests", "cap")),
    ...[0, 1, 2, 3].map((k) =>
      prop("panel", box(0, 0, -0.1, 1.35, 2, 0.1), [0.3 + k * 1.35, lift, 0], says("surface", "row")),
    ),
  ];
}

/**
 * A curved row of blocks a tile long, three courses high, with a one-block way through it, and a flight of three steps
 * standing in the way at different levels (or not).
 */
function curvedGap(steps: boolean): Piece[] {
  const s = says("surface", "curve");
  const R = 1 / (2 * Math.sin((7.5 * Math.PI) / 180));
  const out: Piece[] = [];
  for (const y of [0, 0.5, 1])
    for (let k = 0; k < 9; k++) {
      if (k === 4) continue;
      const t = k * 15;
      const r = (t * Math.PI) / 180;
      out.push(
        prop("block", box(-0.5, 0, -0.15, 0.5, 0.5, 0.15), [R * Math.sin(r), y, R * Math.cos(r)], s, t),
      );
    }
  if (steps) {
    // in block 4's place, the flight climbing across the row
    const t = 60;
    const r = (t * Math.PI) / 180;
    for (const [k, d] of [-0.4, 0, 0.4].entries()) {
      const step = prop(
        "step",
        box(-0.45, 0, -0.2, 0.45, 0.25 * (k + 1), 0.2),
        [(R + d) * Math.sin(r), 0, (R + d) * Math.cos(r)],
        says("rests", `step ${String(k)}`),
        t,
      );
      step.cls = "stairs";
      out.push(step);
    }
  }
  return out;
}

/**
 * A rail of two sections fixed along a backing board, the board on uprights: the sections meet end to end between two
 * uprights, or one slides along the board, still touching it all along.
 */
function railOnBacking(slide = 0): Piece[] {
  const rail = says("member", "rail");
  return [
    ...[0.25, 1.25, 2.75, 3.75].map((x, k) =>
      prop("upright", box(-0.05, 0, -0.05, 0.05, 2, 0.05), [x, 0, 0], says("rests", `upright ${String(k)}`)),
    ),
    prop("backing", box(0, 0, 0.05, 4, 0.6, 0.1), [0, 1.2, 0], says("part", "backing")),
    prop("section", box(0, 0, 0.1, 2, 0.12, 0.2), [0, 1.4, 0], rail),
    prop("section", box(0, 0, 0.1, 2, 0.12, 0.2), [2 + slide, 1.4, 0], rail),
  ];
}

/** A bar of two sections over three supports of another group, each section ending on a support's face. */
function overSupport(short = 0): Piece[] {
  const bar = says("member", "bar");
  return [
    ...[0, 2, 4].map((x) =>
      prop(
        "support",
        box(-0.15, 0, -0.15, 0.15, 1.2, 0.15),
        [x, 0, 0],
        says("rests", `support ${String(x)}`),
      ),
    ),
    prop("section", rod(0.05, [0.15, 1, 0], [1.85, 1, 0]), [0, 0, 0], bar),
    prop("section", rod(0.05, [2.15 + short, 1, 0], [3.85, 1, 0]), [0, 0, 0], bar),
  ];
}

/** A line sagging between two stands: small nodes along the sag, thin sections between them; one may slide. */
function sagLine(o: { slide?: number; at?: number; drop?: number } = {}): Piece[] {
  const line = says("member", "line");
  const out: Piece[] = [
    prop("stand", box(-0.15, 0, -0.15, 0.15, 2.2, 0.15), [0, 0, 0], says("rests", "stand a")),
    prop("stand", box(-0.15, 0, -0.15, 0.15, 2.2, 0.15), [6, 0, 0], says("rests", "stand b")),
  ];
  const n = 8;
  const node = (k: number): [number, number, number] => {
    const x = (6 * k) / n;
    return [x, 2 - 0.6 * Math.sin((Math.PI * k) / n), 0];
  };
  for (let k = 1; k < n; k++)
    out.push(prop("node", box(-0.06, -0.06, -0.06, 0.06, 0.06, 0.06), node(k), line));
  for (let k = 0; k < n; k++) {
    if (k === o.drop) continue;
    const a = node(k);
    const b = node(k + 1);
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const l = Math.hypot(d[0], d[1], d[2]);
    const u = [d[0] / l, d[1] / l, d[2] / l] as const;
    const shift = k === o.at ? (o.slide ?? 0) : 0;
    // the section runs node to node, ends sunk 0.03 into the nodes (or the stands), slid along itself by `shift`
    const from: [number, number, number] = [-u[0] * 0.03, -u[1] * 0.03, -u[2] * 0.03];
    const to: [number, number, number] = [d[0] + u[0] * 0.03, d[1] + u[1] * 0.03, d[2] + u[2] * 0.03];
    out.push(
      prop(
        "section",
        rod(0.03, from, to),
        [a[0] + u[0] * shift, a[1] + u[1] * shift, a[2] + u[2] * shift],
        line,
      ),
    );
  }
  return out;
}

/** A level ring of twelve chord sections lying on the ground, ends overlapping at its corners. */
function chordRing(o: { slide?: number; drop?: number } = {}): Piece[] {
  const ring = says("member", "ring");
  const R = 1.5;
  const out: Piece[] = [];
  const corner = (k: number): [number, number] => {
    const t = (k * 30 * Math.PI) / 180;
    return [R * Math.cos(t), R * Math.sin(t)];
  };
  for (let k = 0; k < 12; k++) {
    if (k === o.drop) continue;
    const a = corner(k);
    const b = corner(k + 1);
    const d = [b[0] - a[0], b[1] - a[1]] as const;
    const l = Math.hypot(d[0], d[1]);
    const u = [d[0] / l, d[1] / l] as const;
    const shift = k === 0 ? (o.slide ?? 0) : 0;
    out.push(
      prop(
        "chord",
        rod(0.04, [-u[0] * 0.04, 0.04, -u[1] * 0.04], [d[0] + u[0] * 0.04, 0.04, d[1] + u[1] * 0.04]),
        [a[0] + u[0] * shift, 0, a[1] + u[1] * shift],
        ring,
      ),
    );
  }
  return out;
}

/**
 * A bar on two stands, and a part hung under it by a thin hanger, declared to be on the bar. The part may be moved off
 * sideways, or stop short of the bar (0.28 below it) while standing on a grounded block.
 */
function hungPart(o: { off?: number; short?: boolean } = {}): Piece[] {
  const part: PieceRole = { role: "part", group: "hung block", on: "bar" };
  const off = o.off ?? 0;
  const down = o.short === true ? 0.3 : 0;
  return [
    prop("stand", box(-0.15, 0, -0.15, 0.15, 2, 0.15), [0, 0, 0], says("rests", "stand a")),
    prop("stand", box(-0.15, 0, -0.15, 0.15, 2, 0.15), [3, 0, 0], says("rests", "stand b")),
    prop("bar", box(-0.2, 0, -0.1, 3.2, 0.2, 0.1), [0, 2, 0], says("member", "bar")),
    prop("hanger", rod(0.02, [0, 0, 0], [0, 0.42, 0]), [1.5, 1.6 - down, off], part),
    prop("hung block", box(-0.15, -0.3, -0.15, 0.15, 0.02, 0.15), [1.5, 1.6 - down, off], part),
    ...(o.short === true
      ? [prop("block under", box(-0.2, 0, -0.2, 0.2, 1.0, 0.2), [1.5, 0, 0], says("rests", "under"))]
      : []),
  ];
}

describe("checks driven by declared roles: prop builds", () => {
  const cases: ReadonlyArray<{
    name: string;
    sound: Piece[];
    faults: Array<[string, Piece[], CheckCode | CheckCode[]]>;
  }> = [
    {
      name: "a closed ring of twelve blocks turned 30° each",
      sound: blockRing(),
      faults: [["one block removed", blockRing(4), "open_seam"]],
    },
    {
      name: "a row of panels with a one-tile way through it",
      sound: wayThrough({ stander: true }),
      faults: [["the way through with nothing in it and not declared", wayThrough({}), "open_seam"]],
    },
    {
      name: "a row of panels between two posts on a floor",
      sound: rowBetweenPosts(),
      // held at its ends by the posts (and at 0.3 by the cap over it), it no longer stands on the floor
      faults: [
        ["the row lifted 0.15, touching the posts", rowBetweenPosts(0.15), "detached"],
        ["the row lifted 0.3, touching the posts and the cap", rowBetweenPosts(0.3), "detached"],
      ],
    },
    {
      name: "a curved row three courses high with steps in a way through it",
      sound: curvedGap(true),
      faults: [["the way with no steps in it and not declared", curvedGap(false), "open_seam"]],
    },
    {
      name: "a rail of two sections along a backing on uprights",
      sound: railOnBacking(),
      faults: [
        ["a section slid 0.3 along the backing, touching it all along", railOnBacking(0.3), "member_broken"],
      ],
    },
    {
      name: "a member over a support of another group",
      sound: overSupport(),
      faults: [["a section stopping 0.3 short of the support", overSupport(0.3), "member_broken"]],
    },
    {
      name: "a row of round uprights along a bending line",
      sound: uprightRow(),
      faults: [
        ["one upright removed", uprightRow({ drop: 7 }), "open_seam"],
        ["the run stopping short of its end piece", uprightRow({ dropLast: true }), "open_seam"],
      ],
    },
    {
      name: "a floor of slats side by side",
      sound: slats(),
      faults: [["one slat removed", slats({ drop: 4 }), "open_seam"]],
    },
    {
      name: "a curved row of blocks two courses high",
      sound: curvedCourses(),
      // the lifted course is a slit and, touching nothing outside its group, a group lifted off what it sat on
      faults: [["the upper course lifted 0.3", curvedCourses(0.3), ["open_seam", "detached"]]],
    },
    {
      name: "a line sagging through small nodes",
      sound: sagLine(),
      faults: [
        ["one section slid 0.3 along itself", sagLine({ at: 3, slide: 0.3 }), "member_broken"],
        ["one section missing between two nodes", sagLine({ drop: 3 }), "member_broken"],
      ],
    },
    {
      name: "a ring of chord sections",
      sound: chordRing(),
      faults: [
        ["one chord slid 0.3 along itself", chordRing({ slide: 0.3 }), "member_broken"],
        ["one chord removed", chordRing({ drop: 5 }), "member_broken"],
      ],
    },
    {
      name: "a part hung from a bar by a thin hanger",
      sound: hungPart(),
      faults: [
        ["the part moved 0.35 off", hungPart({ off: 0.35 }), "detached"],
        [
          "the part stopping short of the bar it is on, on something grounded",
          hungPart({ short: true }),
          "detached",
        ],
      ],
    },
  ];

  for (const c of cases) {
    it(`${c.name}: sound, nothing new; each planted fault found by its own check as a fault`, () => {
      expect(jointCodes(c.sound, true)).toEqual([]);
      for (const [what, pieces, code] of c.faults) {
        const got = jointCodes(pieces, true);
        expect(got.length, what).toBeGreaterThan(0);
        expect(new Set(got), what).toEqual(
          new Set((Array.isArray(code) ? code : [code]).map((x) => `${x}:fault`)),
        );
      }
    });
  }

  it("a declared opening between two pieces of a surface is not a slit", () => {
    const pieces = wayThrough({ declared: true });
    expect(jointCodes(pieces, true)).toEqual([]);
    const r = runChecks(sceneOf(pieces), planOf(), { joints: true, intent: saysOf(pieces) });
    expect(r.declarations?.openings).toEqual([{ group: "row", pieces: [2, 3], width: 1, wayThrough: true }]);
  });

  it("a declared opening narrower than a way through hides no slit: it is read as a gap, and said so", () => {
    const slit = wayThrough({ gap: 0.3 });
    const declared = wayThrough({ gap: 0.3, declared: true });
    expect(jointCodes(slit, true)).toEqual(["open_seam:fault"]);
    const r = runChecks(sceneOf(declared), planOf(), { joints: true, intent: saysOf(declared) });
    const seams = r.findings.filter((f) => f.code === "open_seam");
    expect(seams.map((f) => `${f.severity}: ${f.detail ?? ""}`)).toEqual([
      'fault: declared surface "row": declared an opening, but 0.30 tiles wide is narrower than a way through (0.90 tiles)',
    ]);
    expect(r.declarations?.openings).toEqual([
      { group: "row", pieces: [2, 3], width: 0.3, wayThrough: false },
    ]);
  });

  it("a piece drawn as a box inside a declared surface is taken as filling its place", () => {
    const pieces = uprightRow();
    const scene = sceneOf(pieces);
    const k = scene.instances.findIndex((x, i) => x.name === "upright" && i > 6);
    const inst = scene.instances[k];
    if (inst) inst.stand = "box";
    const r = runChecks(scene, planOf(), { joints: true, intent: saysOf(pieces) });
    expect(r.findings.filter((f) => JOINTS.includes(f.code))).toEqual([]);
  });

  it("a section whose end is seated in a close collar is joined to it though no surface touches; one far between two plates is not", () => {
    // a post on the ground carries a collar (two plates and a back, one piece) open on the arm's side; the arm (0.1
    // thick) ends between the plates, 0.12 off each with its surface and 0.15 off the back
    const collarOf = (lo: number, hi: number): Piece["mesh"] => {
      const plates = [
        box(-0.3, lo - 0.05, -0.3, 0.3, lo, 0.3),
        box(-0.3, hi, -0.3, 0.3, hi + 0.05, 0.3),
        box(-0.35, lo - 0.05, -0.3, -0.3, hi + 0.05, 0.3),
      ];
      return {
        positions: Float32Array.from(plates.flatMap((m) => [...m.positions])),
        indices: Uint32Array.from(
          plates.flatMap((m, k) => [...m.indices].map((i) => i + (k * m.positions.length) / 3)),
        ),
      };
    };
    const arm = (end: number, lo: number, hi: number): Piece[] => [
      prop("post", box(-0.15, 0, -0.15, 0.15, lo - 0.05, 0.15), [0, 0, 0], says("part", "stand")),
      prop("collar", collarOf(lo, hi), [0, 0, 0], says("part", "stand")),
      prop("arm", rod(0.05, [end, 1.4, 0], [2, 1.4, 0]), [0, 0, 0], says("member", "arm")),
    ];
    const detached = (pieces: Piece[], withRoles: boolean): string[] =>
      codes(pieces, withRoles).filter((c) => c.startsWith("detached"));
    // seated in a close collar: joined, read by roles or by shapes
    expect(detached(arm(-0.15, 1.23, 1.57), true)).toEqual([]);
    expect(detached(arm(-0.15, 1.23, 1.57), false)).toEqual([]);
    // an end floating between two plates 0.45 off each and 0.4 off the back (their mesh above and below it): detached
    expect(detached(arm(0.1, 0.9, 1.9), true)).toEqual(["detached:fault"]);
    // drawn out of the collar (its end 0.2 short of the plates' edge), it is detached
    expect(detached(arm(0.5, 1.23, 1.57), true)).toEqual(["detached:fault"]);
  });

  it("a member with two breaks is two findings: not an end-to-end break of its far pieces, not its sections detached", () => {
    // a post on the ground; a member of three sections in line from the post's top, 0.3 apart at both joints
    const s = says("member", "beam");
    const pieces: Piece[] = [
      prop("post", box(-0.15, 0, -0.15, 0.15, 1.5, 0.15), [0, 0, 0], says("part", "stand")),
      ...[0, 1, 2].map((k) =>
        prop("section", rod(0.06, [0, 1.4, 0], [1.5, 1.4, 0]), [0.1 + k * 1.8, 0, 0], s),
      ),
    ];
    const got = jointCodes(pieces, true);
    expect(got).toEqual(["member_broken:fault", "member_broken:fault"]);
  });

  it("a member of deliberately spaced sections is not broken at each space; a missing section is, once", () => {
    // a sloping line hung from a post, made as pieces cannot tilt: a stepped row of level sections, each 0.7 down and
    // 0.6 along from the one before (the steps are its design), its top one touching the post
    const stepped = (drop?: number): Piece[] => [
      prop("post", box(-0.1, 0, -0.1, 0.1, 6, 0.1), [0, 0, 0], says("part", "frame")),
      ...Array.from({ length: 8 }, (_, k) => k)
        .filter((k) => k !== drop)
        .map((k) =>
          prop(
            "section",
            rod(0.05, [0, 0, 0], [0.5, 0, 0]),
            [0.1 + k * 0.6, 5.9 - k * 0.7, 0],
            says("member", "line"),
          ),
        ),
    ];
    expect(jointCodes(stepped(), true)).toEqual([]);
    expect(jointCodes(stepped(3), true)).toEqual(["member_broken:fault"]);
    // a ladder lying on the ground: rungs evenly spaced between two rails; their spaces are the design, but a rung's
    // end must still meet the rail it is fixed to
    const ladder = (short: number): Piece[] => [
      prop("rail", rod(0.06, [0, 0.06, 0], [3, 0.06, 0]), [0, 0, 0], says("part", "rails")),
      prop("rail", rod(0.06, [0, 0.06, 2], [3, 0.06, 2]), [0, 0, 0], says("part", "rails")),
      ...[0.5, 1.0, 1.5, 2.0, 2.5].map((x) =>
        prop("rung", rod(0.04, [0, 0.06, 0], [0, 0.06, 2 - short]), [x, 0, 0], says("member", "rungs")),
      ),
    ];
    expect(jointCodes(ladder(0), true)).toEqual([]);
    expect(new Set(jointCodes(ladder(0.3), true))).toEqual(new Set(["member_broken:fault"]));
  });

  it("reads a hung ladder of rails and unevenly spaced rungs, all one member, like with like: whole; a rung off it broken", () => {
    // two upright rails hung from a beam, rungs between them at uneven heights, every piece one declared member: a
    // rail's free end is not a break where a rung stands near it across, nor a rung's where the next rung stands by
    const beam = prop("beam", box(-0.2, 3, -0.2, 2.2, 3.2, 0.2), [0, 0, 0], says("part", "beam"));
    const post = prop("post", box(-0.4, 0, -0.1, -0.2, 3.2, 0.1), [0, 0, 0], says("part", "beam"));
    const hung = (off: number): Piece[] => [
      beam,
      post,
      prop("rail", rod(0.05, [0, 0.4, 0], [0, 3.0, 0]), [0, 0, 0], says("member", "ladder")),
      prop("rail", rod(0.05, [2, 0.4, 0], [2, 3.0, 0]), [0, 0, 0], says("member", "ladder")),
      ...[0.6, 1.0, 1.7, 2.1, 2.7].map((y, k) =>
        prop("rung", rod(0.04, [0, y, 0], [2, y, 0]), [0, 0, k === 4 ? off : 0], says("member", "ladder")),
      ),
    ];
    expect(jointCodes(hung(0), true)).toEqual([]);
    // the top rung slid 0.5 off the rails' plane: it touches nothing of the member, one break
    expect(jointCodes(hung(0.5), true)).toEqual(["member_broken:fault"]);
  });

  it("a piece declared to rest that hangs from a bracket it touches at its top is seated, not floating", () => {
    const wall = prop("panel", box(0, 0, -1, 0.2, 2.6, 1), [1, 0, 0], says("surface", "panel"));
    wall.role = "wall";
    wall.cls = "wall";
    const pieces: Piece[] = [
      wall,
      prop("post", box(-0.1, 0, -0.1, 0.1, 2.2, 0.1), [0, 0, 0], says("part", "stand")),
      prop("bracket", box(0, 2.0, -0.05, 0.8, 2.1, 0.05), [0, 0, 0], says("part", "stand")),
      // a wall light hung under the bracket's end (touching it at its top), 0.2 off the wall's face, nothing under it
      prop(
        "Torch wall wood stone on",
        box(-0.1, -0.4, -0.1, 0.1, 0, 0.1),
        [0.7, 2.0, 0],
        says("rests", "light"),
      ),
    ];
    expect(codes(pieces, true).filter((c) => /floating|detached/.test(c))).toEqual([]);
    // moved 0.3 off the bracket it is still floating
    const off = pieces.map((p) =>
      p.says?.group === "light" ? { ...p, at: [0.7, 1.7, 0] as [number, number, number] } : p,
    );
    expect(codes(off, true).filter((c) => /floating/.test(c))).toEqual(["floating:fault"]);
  });

  it("a piece declared to rest but held only by a box reach is reported floating", () => {
    const wall = prop("panel", box(0, 0, -0.1, 2, 2, 0.1), [0, 0, 0], says("surface", "panel"));
    wall.role = "wall";
    wall.cls = "wall";
    // a wall light the support check carries within its mount reach of the panel, 0.2 off its face
    const light = prop(
      "Torch wall wood stone on",
      box(-0.1, 0, 0, 0.1, 0.3, 0.12),
      [1, 1.2, 0.3],
      says("rests", "light"),
    );
    const pieces = [wall, light];
    expect(codes(pieces, false).filter((c) => c.startsWith("floating"))).toEqual([]);
    // reported once: floating, not detached as well
    expect(codes(pieces, true).filter((c) => c.startsWith("floating") || c.startsWith("detached"))).toEqual([
      "floating:fault",
    ]);
  });

  it("reports on the declarations themselves", () => {
    const pieces = [
      ...hungPart(),
      prop("far piece", box(0, 0, 0, 0.3, 0.3, 0.3), [9, 0, 9], says("surface", "far")),
    ];
    pieces.push(prop("far piece", box(0, 0, 0, 0.3, 0.3, 0.3), [14, 0, 9], says("surface", "far")));
    const r = runChecks(sceneOf(pieces), planOf(), { joints: true, intent: saysOf(pieces) });
    expect(r.declarations?.roles).toEqual({ rests: 2, member: 1, part: 2, surface: 2 });
    expect(r.declarations?.openings).toEqual([]);
    expect(r.declarations?.notes.map((n) => `${n.group}: ${n.note}`)).toEqual([
      "bar: a group of one piece: nothing of it to compare",
      "bar: one section: no joint between sections to check",
      "far: its pieces are not all connected to each other",
      "far: its pieces are all far apart: no neighbours to compare",
    ]);
  });

  it("with roles, no check at all reports the sound builds (the support check reads what the roles hold together)", () => {
    expect(cases.flatMap((c) => codes(c.sound, true).map((x) => `${c.name}: ${x}`))).toEqual([]);
  });

  it("without roles, the support check still reports the sound builds held by their ends or by supports set in", () => {
    // its feet are the lowest vertices: a line held at its ends and a backing held at its sides find nothing under
    // them (a fix that probed the underside changed a stored scene's finding: not made). A floor or a bar on supports
    // set in from its corners rests on them: a line down through the middle of where their plans meet (support.ts),
    // which changed no stored scene's finding. Of the member over supports, one section's plan overlaps its support's
    // by a rounding hair and is held by its top that way; the other's plans only touch, and it still floats.
    expect(cases.map((c) => [c.name, codes(c.sound, false)])).toMatchInlineSnapshot(`
      [
        [
          "a closed ring of twelve blocks turned 30° each",
          [],
        ],
        [
          "a row of panels with a one-tile way through it",
          [],
        ],
        [
          "a row of panels between two posts on a floor",
          [],
        ],
        [
          "a curved row three courses high with steps in a way through it",
          [],
        ],
        [
          "a rail of two sections along a backing on uprights",
          [
            "floating:fault",
          ],
        ],
        [
          "a member over a support of another group",
          [
            "floating:fault",
          ],
        ],
        [
          "a row of round uprights along a bending line",
          [],
        ],
        [
          "a floor of slats side by side",
          [],
        ],
        [
          "a curved row of blocks two courses high",
          [],
        ],
        [
          "a line sagging through small nodes",
          [
            "floating:fault",
          ],
        ],
        [
          "a ring of chord sections",
          [],
        ],
        [
          "a part hung from a bar by a thin hanger",
          [],
        ],
      ]
    `);
  });

  it("records what the shape-only fallback finds on the same builds without roles", () => {
    const record = cases.map((c) => ({
      build: c.name,
      sound: jointCodes(c.sound, false).length,
      faults: c.faults.map(([what, pieces, code]) => [
        what,
        jointCodes(pieces, false).filter((x) =>
          (Array.isArray(code) ? code : [code]).some((k) => x.startsWith(k)),
        ).length,
      ]),
    }));
    expect(record).toMatchInlineSnapshot(`
      [
        {
          "build": "a closed ring of twelve blocks turned 30° each",
          "faults": [
            [
              "one block removed",
              0,
            ],
          ],
          "sound": 0,
        },
        {
          "build": "a row of panels with a one-tile way through it",
          "faults": [
            [
              "the way through with nothing in it and not declared",
              0,
            ],
          ],
          "sound": 0,
        },
        {
          "build": "a row of panels between two posts on a floor",
          "faults": [
            [
              "the row lifted 0.15, touching the posts",
              0,
            ],
            [
              "the row lifted 0.3, touching the posts and the cap",
              0,
            ],
          ],
          "sound": 0,
        },
        {
          "build": "a curved row three courses high with steps in a way through it",
          "faults": [
            [
              "the way with no steps in it and not declared",
              0,
            ],
          ],
          "sound": 0,
        },
        {
          "build": "a rail of two sections along a backing on uprights",
          "faults": [
            [
              "a section slid 0.3 along the backing, touching it all along",
              0,
            ],
          ],
          "sound": 0,
        },
        {
          "build": "a member over a support of another group",
          "faults": [
            [
              "a section stopping 0.3 short of the support",
              0,
            ],
          ],
          "sound": 0,
        },
        {
          "build": "a row of round uprights along a bending line",
          "faults": [
            [
              "one upright removed",
              0,
            ],
            [
              "the run stopping short of its end piece",
              0,
            ],
          ],
          "sound": 0,
        },
        {
          "build": "a floor of slats side by side",
          "faults": [
            [
              "one slat removed",
              0,
            ],
          ],
          "sound": 0,
        },
        {
          "build": "a curved row of blocks two courses high",
          "faults": [
            [
              "the upper course lifted 0.3",
              0,
            ],
          ],
          "sound": 0,
        },
        {
          "build": "a line sagging through small nodes",
          "faults": [
            [
              "one section slid 0.3 along itself",
              0,
            ],
            [
              "one section missing between two nodes",
              0,
            ],
          ],
          "sound": 0,
        },
        {
          "build": "a ring of chord sections",
          "faults": [
            [
              "one chord slid 0.3 along itself",
              0,
            ],
            [
              "one chord removed",
              0,
            ],
          ],
          "sound": 0,
        },
        {
          "build": "a part hung from a bar by a thin hanger",
          "faults": [
            [
              "the part moved 0.35 off",
              0,
            ],
            [
              "the part stopping short of the bar it is on, on something grounded",
              0,
            ],
          ],
          "sound": 0,
        },
      ]
    `);
  });
});
