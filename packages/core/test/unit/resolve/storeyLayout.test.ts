/**
 * Upper-storey layout families (generator 8, design 09 §1.3, unit U3a; resolve/building/storeyLayout.ts) on synthetic
 * plates (storeyPlates.ts): every laid set is whole, every room is reached from the arrival, an attached room is entered
 * only through its main room, a shared room opens off the landing, no room is under its least size, no cell is in two
 * rooms, the landing holds together, at most 64 layouts are built per set, a too-small plate drops whole units and says
 * which, each family lays what only it can, and the same plate gives the same layout whatever ran before. A failure
 * prints the plate.
 */
import { describe, expect, it, vi } from "vitest";
import { SIDE_STEP, SIDES } from "../../../src/gen/gridGeometry";
import { ordinaryCells } from "../../../src/gen/buildingProgramme";
import { key } from "../../../src/resolve/building/footprint";
import {
  LANDING_MOST,
  type LayoutRoom,
  layGrid,
  layStoreySet,
  OVERSIZE_LIMIT,
  SEARCH_CAP,
  STANDING,
  type StoreyLayout,
  type StoreyPlate,
  type StoreySet,
  type StoreyUnit,
  virtualDoor,
} from "../../../src/resolve/building/storeyLayout";
import {
  attic,
  type Case,
  cases,
  drawLayout,
  GUEST,
  hippedAttic,
  HOUSE,
  INN,
  LANDING,
  LINEN,
  R,
  rect,
  SETS,
  union,
  WASH,
} from "./storeyPlates";

// ───────────────────────────── the properties ─────────────────────────────

/** What a layout breaks, in words (empty when it holds). */
function problems(
  plate: StoreyPlate,
  set: StoreySet<LayoutRoom>,
  layout: StoreyLayout<LayoutRoom>,
): string[] {
  const out: string[] = [];
  const plateCells = new Set(plate.cells.map(([x, y]) => key(x, y)));
  const owner = new Map<string, number>();
  layout.rooms.forEach((r, i) => {
    for (const [x, y] of r.cells) {
      const k = key(x, y);
      if (owner.has(k)) out.push(`cell ${k} in rooms ${owner.get(k)} and ${i}`);
      if (!plateCells.has(k)) out.push(`cell ${k} of room ${i} off the plate`);
      owner.set(k, i);
    }
  });
  if (owner.size !== plateCells.size) out.push(`${plateCells.size - owner.size} cells in no room`);
  // sizes
  layout.rooms.forEach((r, i) => {
    if (i === 0) return;
    const xs = r.cells.map((c) => c[0]);
    const ys = r.cells.map((c) => c[1]);
    const w = Math.max(...xs) - Math.min(...xs) + 1;
    const h = Math.max(...ys) - Math.min(...ys) + 1;
    const mw = r.room.minWidth ?? 3;
    if (r.cells.length < r.room.minCells)
      out.push(`${r.room.name} has ${r.cells.length} cells, under ${r.room.minCells}`);
    if (w < mw || h < mw) out.push(`${r.room.name} is ${w}x${h}, under ${mw}`);
  });
  // the landing: holds the way up, and holds together round the stairwell
  const holes = new Set(plate.arrival.cells.map(([x, y]) => key(x, y)));
  const at = key(plate.arrival.at[0], plate.arrival.at[1]);
  holes.delete(at);
  for (const k of [...holes, at]) if (owner.get(k) !== 0) out.push(`way-up cell ${k} not in the landing`);
  const landing = new Set(
    (layout.rooms[0]?.cells ?? []).map(([x, y]) => key(x, y)).filter((k) => !holes.has(k)),
  );
  const reached = new Set([at]);
  const front = [at];
  while (front.length) {
    const [x, y] = (front.pop() as string).split(",").map(Number) as [number, number];
    for (const s of SIDES) {
      const n = key(x + SIDE_STEP[s][0], y + SIDE_STEP[s][1]);
      if (landing.has(n) && !reached.has(n)) {
        reached.add(n);
        front.push(n);
      }
    }
  }
  if (reached.size !== landing.size)
    out.push(`landing in pieces (${reached.size} of ${landing.size} reached)`);
  // doorways: on a real wall between the rooms they name, never on the stairwell, standing in an attic
  for (const d of layout.doorways) {
    const [dx, dy] = SIDE_STEP[d.side];
    const a = key(d.at[0], d.at[1]);
    const b = key(d.at[0] + dx, d.at[1] + dy);
    if (owner.get(a) !== d.rooms[0] || owner.get(b) !== d.rooms[1])
      out.push(`doorway ${a} ${d.side} not between ${d.rooms.join(" and ")}`);
    if (holes.has(a) || holes.has(b)) out.push(`doorway ${a} ${d.side} on the stairwell`);
    const clear = plate.clearAt;
    if (clear && (clear(d.at[0], d.at[1]) < STANDING || clear(d.at[0] + dx, d.at[1] + dy) < STANDING))
      out.push(`doorway ${a} ${d.side} under the eaves`);
  }
  // every room reached from the landing; an attached room only through its main room; the rest off the landing
  const reachedRooms = new Set([0]);
  for (let round = 0; round < layout.rooms.length; round++)
    for (const d of layout.doorways)
      if (reachedRooms.has(d.rooms[0]) || reachedRooms.has(d.rooms[1])) {
        reachedRooms.add(d.rooms[0]);
        reachedRooms.add(d.rooms[1]);
      }
  layout.rooms.forEach((r, i) => {
    if (!reachedRooms.has(i)) out.push(`${r.room.name} (${i}) not reached`);
    if (i === 0) return;
    const ds = layout.doorways.filter((d) => d.rooms.includes(i));
    if (ds.length === 0) out.push(`${r.room.name} (${i}) has no doorway`);
    const others = ds.map((d) => (d.rooms[0] === i ? d.rooms[1] : d.rooms[0]));
    if (r.part === "attached") {
      const main = layout.rooms[r.via];
      if (main?.part !== "unit" || main.unit !== r.unit)
        out.push(`${r.room.name} (${i}) attached to no main room`);
      if (others.some((o) => o !== r.via))
        out.push(`${r.room.name} (${i}) opens into ${others.join(",")} besides its main room ${r.via}`);
    } else if (!others.includes(0)) out.push(`${r.room.name} (${i}) does not open off the landing`);
  });
  // every set whole: each unit's copies laid or dropped, each copy with all its attached rooms or none (and said)
  set.units.forEach((u, ui) => {
    const mains = layout.rooms
      .map((r, i) => [r, i] as const)
      .filter(([r]) => r.unit === ui && r.part !== "attached");
    const droppedCopies = layout.dropped.filter((d) => d.part === "unit" && d.unit === ui).length;
    const full = u.repeat?.[1] ?? 1;
    const least = u.repeat?.[0] ?? 1;
    if (mains.length > full) out.push(`${u.room.name}: ${mains.length} laid, more than ${full}`);
    if (mains.length > 0 && mains.length < least)
      out.push(`${u.room.name}: ${mains.length} laid, under ${least}`);
    for (const [, mi] of mains) {
      const att = layout.rooms.filter((r) => r.part === "attached" && r.via === mi);
      const want = u.attached?.length ?? 0;
      if (att.length !== 0 && att.length !== want)
        out.push(`${u.room.name} (${mi}) laid with ${att.length} of ${want} attached rooms`);
      if (att.length === 0 && want > 0) {
        if (!u.detachable) out.push(`${u.room.name} (${mi}) lost its attached rooms but is not detachable`);
        if (!layout.dropped.some((d) => d.part === "attached" && d.unit === ui))
          out.push(`${u.room.name} (${mi}) lost its attached rooms unsaid`);
      }
    }
    if (droppedCopies + mains.length !== full)
      out.push(`${u.room.name}: ${mains.length} laid and ${droppedCopies} dropped of ${full}`);
  });
  return out;
}

/** Lays a set, with its drawing; fails (printing the plate) when nothing is laid. */
function laid(
  plate: StoreyPlate,
  set: StoreySet<LayoutRoom>,
): { l: StoreyLayout<LayoutRoom>; drawn: string } {
  const got = layStoreySet(plate, set);
  const drawn = drawLayout(plate, got);
  if (!got) throw new Error(`nothing laid\n${drawn}`);
  return { l: got, drawn };
}

/** The landing's cells, and a room's bounding sides. */
const landingOf = (l: StoreyLayout<LayoutRoom>): Array<readonly [number, number]> => l.rooms[0]?.cells ?? [];
const sizeOf = (cells: ReadonlyArray<readonly [number, number]>): [number, number] => {
  const xs = cells.map(([x]) => x);
  const ys = cells.map(([, y]) => y);
  return [Math.max(...xs) - Math.min(...xs) + 1, Math.max(...ys) - Math.min(...ys) + 1];
};

/** Lays a case, counting the candidates built per set. */
function lay(c: Case): { layout: StoreyLayout<LayoutRoom> | null; tries: Map<string, number> } {
  const tries = new Map<string, number>();
  const layout = layStoreySet(c.plate, c.set, { onTry: (s) => tries.set(s, (tries.get(s) ?? 0) + 1) });
  return { layout, tries };
}

// ───────────────────────────── tests ─────────────────────────────

describe("the properties, over synthetic plates and sets", () => {
  const all = [...cases(1, 70), ...cases(2, 70), ...cases(3, 70)];
  const results = all.map((c) => ({ c, ...lay(c) }));

  it("lays nothing on a plate in two pieces, attic or not", () => {
    const apart = results.filter((r) => r.c.apart === true);
    expect(apart.length).toBeGreaterThan(0);
    for (const { c, layout } of apart) expect(layout, c.name).toBeNull();
  });

  it("lays every set whole: rooms reached, attached rooms only through their main room, sizes held, no cell twice", () => {
    for (const { c, layout } of results) {
      if (!layout) continue;
      expect(problems(c.plate, c.set, layout), `${c.name}\n${drawLayout(c.plate, layout)}`).toEqual([]);
    }
  });

  it("builds at most 64 candidate layouts per set, counted as they are built", () => {
    for (const { c, layout, tries } of results) {
      for (const [, n] of tries) expect(n, c.name).toBeLessThanOrEqual(64);
      if (layout) expect(layout.tried).toBe(tries.get(c.set.id) ?? 0);
    }
    expect(SEARCH_CAP).toBe(64);
    // the cap is reached somewhere (big plates with many units), so the count is a real limit
    expect(Math.max(...results.map((r) => r.tries.get(r.c.set.id) ?? 0))).toBe(64);
  });

  it("lays most plates of 40 cells or more with room for the set's least unit twice over: a set, else the grid", () => {
    // the least a set comes down to: its first unit that is not optional (units go from the last), at its least count
    const least = (s: StoreySet<LayoutRoom>): number => {
      const u: StoreyUnit<LayoutRoom> | undefined = s.units.find((x) => !x.optional) ?? s.units[0];
      if (!u) return 0;
      const attached = u.detachable ? 0 : (u.attached ?? []).reduce((t, a) => t + a.minCells, 0);
      return (u.repeat?.[0] ?? 1) * (u.room.minCells + attached);
    };
    // (and whose rooms at twice their ordinary size fill it but for a landing's share: no layout has a room past that,
    // so a set too few for its plate is filled by its caller first, gen/upperProgramme.ts filledFor)
    const most = (s: StoreySet<LayoutRoom>): number =>
      s.units.reduce(
        (t, u) =>
          t +
          (u.repeat?.[1] ?? 1) *
            OVERSIZE_LIMIT *
            (ordinaryCells(u.room) + (u.attached ?? []).reduce((a, r) => a + ordinaryCells(r), 0)),
        0,
      );
    const big = results.filter(
      (r) =>
        r.c.apart !== true &&
        r.c.plate.cells.length >= Math.max(40, 2 * least(r.c.set)) &&
        (r.c.plate.clearAt !== undefined || most(r.c.set) >= (1 - LANDING_MOST) * r.c.plate.cells.length),
    );
    // (no room past OVERSIZE_LIMIT, so some plates no set lays within it: the build then lays the grid, as here)
    const failed = big.filter(
      (r) =>
        !r.layout && !layGrid(r.c.plate, r.c.set.landing, (r.c.set.units[0] as StoreyUnit<LayoutRoom>).room),
    );
    expect(failed.length / big.length, failed.map((r) => r.c.name).join("\n")).toBeLessThan(0.1);
    // (the set alone still lays most of them)
    expect(big.filter((r) => !r.layout).length / big.length).toBeLessThan(0.2);
  });

  it("the grid keeps every room within twice its ordinary size and reached from the landing", () => {
    let laidGrids = 0;
    for (const r of results) {
      if (r.c.apart === true || r.c.plate.clearAt !== undefined) continue;
      const room = (r.c.set.units[0] as StoreyUnit<LayoutRoom>).room;
      const g = layGrid(r.c.plate, r.c.set.landing, room);
      if (!g) continue;
      laidGrids++;
      expect(g.family).toBe("grid");
      // every room but the landing is entered from a room laid before it, so all are reached from the landing
      g.rooms.forEach((x, i) => {
        if (i === 0) return;
        expect(x.via, r.c.name).toBeGreaterThanOrEqual(0);
        expect(x.via, r.c.name).toBeLessThan(i);
        expect(
          g.doorways.some((d) => d.rooms[0] === x.via && d.rooms[1] === i),
          r.c.name,
        ).toBe(true);
      });
      const owned = g.rooms.reduce((t, x) => t + x.cells.length, 0);
      expect(owned, r.c.name).toBe(r.c.plate.cells.length);
    }
    expect(laidGrids).toBeGreaterThan(50);
  });

  it("uses every family", () => {
    const families = new Set(results.map((r) => r.layout?.family).filter((f) => f !== undefined));
    expect([...families].sort()).toEqual(["L", "corridor", "hall"]);
  });
});

describe("a plate in two pieces", () => {
  const sets = [INN, HOUSE];
  /** Lays a set, counting the candidates built: a plate that is not sound is refused before any search. */
  const tried = (
    plate: StoreyPlate,
    set: StoreySet<LayoutRoom>,
  ): [StoreyLayout<LayoutRoom> | null, number] => {
    let n = 0;
    const got = layStoreySet(plate, set, { onTry: () => n++ });
    return [got, n];
  };
  it("an attic plate with a row standing apart gives null before any search, never a throw", () => {
    const plate = attic(12, 8, 7);
    const apart: StoreyPlate = { ...plate, cells: [...plate.cells, ...rect(0, 9, 12, 1)] };
    for (const set of sets) expect(tried(apart, set)).toEqual([null, 0]);
    // the same attic in one piece lays
    expect(layStoreySet(plate, HOUSE)).not.toBeNull();
  });
  it("a plain plate with a row standing apart gives null before any search", () => {
    const plate: StoreyPlate = {
      cells: [...rect(0, 0, 10, 7), ...rect(0, 8, 10, 1)],
      seed: 3,
      arrival: { kind: "ladder", at: [0, 3], cells: [[0, 3]] },
    };
    for (const set of sets) expect(tried(plate, set)).toEqual([null, 0]);
  });
});

describe("too small for the set", () => {
  it("drops whole units, optional first, and says which", () => {
    const plate: StoreyPlate = {
      cells: rect(0, 0, 10, 7),
      seed: 5,
      arrival: { kind: "ladder", at: [0, 3], cells: [[0, 3]] },
    };
    const { l, drawn } = laid(plate, INN);
    expect(problems(plate, INN, l), drawn).toEqual([]);
    expect(l.dropped.length).toBeGreaterThan(0);
    // the optional linen store goes before any guest room
    if (l.dropped.some((d) => d.name === "Guest room"))
      expect(l.dropped.some((d) => d.name === "Linen store")).toBe(true);
  });

  it("a detachable unit loses its attached rooms before the unit; one that is not loses whole units", () => {
    const plate: StoreyPlate = {
      cells: rect(0, 0, 9, 7),
      seed: 11,
      arrival: { kind: "ladder", at: [0, 0], cells: [[0, 0]] },
    };
    const fixed: StoreySet<LayoutRoom> = {
      id: "fixed",
      landing: LANDING,
      units: [{ room: GUEST, attached: [WASH], repeat: [1, 4] }],
    };
    const loose: StoreySet<LayoutRoom> = {
      ...fixed,
      id: "loose",
      units: [{ room: GUEST, attached: [WASH], repeat: [1, 4], detachable: true }],
    };
    for (const set of [fixed, loose]) {
      const { l, drawn } = laid(plate, set);
      expect(problems(plate, set, l), drawn).toEqual([]);
      expect(l.dropped.length, drawn).toBeGreaterThan(0);
      if (set === fixed) expect(l.dropped.every((d) => d.part === "unit")).toBe(true);
    }
  });

  it("a 3 x 3 tower lays nothing", () => {
    const plate: StoreyPlate = {
      cells: rect(0, 0, 3, 3),
      seed: 1,
      arrival: { kind: "ladder", at: [0, 0], cells: [[0, 0]] },
    };
    for (const set of SETS) expect(layStoreySet(plate, set)).toBeNull();
  });
});

describe("the families", () => {
  const six: StoreySet<LayoutRoom> = {
    id: "rooms",
    landing: LANDING,
    units: [{ room: GUEST, repeat: [6, 6] }],
  };

  it("corridor: units on both sides of a corridor down the long axis", () => {
    // under 120 cells, so the corridor does not bend
    const plate: StoreyPlate = {
      cells: rect(0, 0, 14, 8),
      seed: 3,
      arrival: {
        kind: "wallFlight",
        at: [0, 4],
        cells: [
          [0, 1],
          [0, 2],
          [0, 3],
        ],
        side: "W",
      },
    };
    const { l, drawn } = laid(plate, six);
    expect(l.family, drawn).toBe("corridor");
    expect(l.dropped).toEqual([]);
    expect(problems(plate, six, l), drawn).toEqual([]);
    const landingYs = landingOf(l)
      .filter(([x]) => x > 3)
      .map(([, y]) => y);
    const above = l.rooms.filter((r, i) => i > 0 && r.cells.every(([, y]) => y < Math.min(...landingYs)));
    const below = l.rooms.filter((r, i) => i > 0 && r.cells.every(([, y]) => y > Math.max(...landingYs)));
    expect(above.length, drawn).toBeGreaterThan(0);
    expect(below.length, drawn).toBeGreaterThan(0);
  });

  it("attached rooms: a washroom entered only through its bedroom", () => {
    const plate: StoreyPlate = {
      cells: rect(0, 0, 12, 8),
      seed: 8,
      arrival: {
        kind: "wallFlight",
        at: [3, 0],
        cells: [
          [0, 0],
          [1, 0],
          [2, 0],
        ],
        side: "N",
      },
    };
    const { l, drawn } = laid(plate, HOUSE);
    expect(problems(plate, HOUSE, l), drawn).toEqual([]);
    const wash = l.rooms.findIndex((r) => r.part === "attached");
    expect(wash, drawn).toBeGreaterThan(0);
    const main = l.rooms[wash]?.via ?? -1;
    expect(l.rooms[main]?.room.name).toBe("Owner's bedroom");
    expect(l.doorways.filter((d) => d.rooms.includes(wash)).map((d) => d.rooms)).toEqual([[main, wash]]);
  });

  it("L: the corridor bends once on an L plate, every room compact", () => {
    const eight: StoreySet<LayoutRoom> = { ...six, units: [{ room: GUEST, repeat: [8, 8] }] };
    const plate: StoreyPlate = {
      cells: union(rect(0, 0, 16, 7), rect(9, 7, 7, 12)),
      seed: 21,
      arrival: {
        kind: "wallFlight",
        at: [0, 4],
        cells: [
          [0, 1],
          [0, 2],
          [0, 3],
        ],
        side: "W",
      },
    };
    const { l, drawn } = laid(plate, eight);
    expect(l.family, drawn).toBe("L");
    expect(l.dropped, drawn).toEqual([]);
    expect(problems(plate, eight, l), drawn).toEqual([]);
    // the landing runs along the bar (x) and down the wing (y), and no room is more than three times as long as wide
    const landing = landingOf(l);
    expect(landing.filter(([, y]) => y >= 9).length, drawn).toBeGreaterThan(4);
    expect(landing.filter(([x, y]) => y < 7 && x < 8).length, drawn).toBeGreaterThan(4);
    for (const r of l.rooms.slice(1)) {
      const [w, h] = sizeOf(r.cells);
      expect(Math.max(w, h), drawn).toBeLessThanOrEqual(3 * Math.min(w, h));
    }
  });

  it("attic: only the standing strip is split, the landing along the ridge, the eaves to the rooms beside them", () => {
    const plate = attic(14, 9, 4);
    const set: StoreySet<LayoutRoom> = {
      id: "loft",
      landing: LANDING,
      units: [
        { room: R("Attic bedroom", 9), repeat: [2, 4] },
        { room: LINEN, shared: true },
      ],
    };
    const { l, drawn } = laid(plate, set);
    expect(problems(plate, set, l), drawn).toEqual([]);
    const clear = plate.clearAt ?? ((): number => Infinity);
    // the landing stands; each low cell belongs to the room of the first standing cell toward the ridge
    for (const [x, y] of landingOf(l)) expect(clear(x, y), drawn).toBeGreaterThanOrEqual(STANDING);
    const owner = new Map<string, number>();
    l.rooms.forEach((r, i) => {
      for (const [x, y] of r.cells) owner.set(key(x, y), i);
    });
    for (const [x, y] of plate.cells) {
      if (clear(x, y) >= STANDING) continue;
      const toward = y < 4 ? 1 : -1;
      let t = y;
      while (clear(x, t) < STANDING) t += toward;
      expect(owner.get(key(x, y)), `${x},${y}\n${drawn}`).toBe(owner.get(key(x, t)));
    }
    // partitions cross the strip: rooms on both sides of the corridor along the ridge (the row the landing runs down)
    const rows = new Map<number, number>();
    for (const [, y] of landingOf(l)) rows.set(y, (rows.get(y) ?? 0) + 1);
    const ridgeRow = [...rows].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1;
    expect(Math.abs(ridgeRow - 4), drawn).toBeLessThanOrEqual(1);
    expect(
      l.rooms.some((r) => r.cells.every(([, y]) => y < ridgeRow)),
      drawn,
    ).toBe(true);
    expect(
      l.rooms.some((r) => r.cells.every(([, y]) => y > ridgeRow)),
      drawn,
    ).toBe(true);
  });
});

describe("the standing strip under a hipped roof", () => {
  it("splits only the strip: the landing stands, the low ends belong to rooms", () => {
    const set: StoreySet<LayoutRoom> = {
      id: "loft",
      landing: LANDING,
      units: [
        { room: R("Attic bedroom", 9), repeat: [2, 4] },
        { room: LINEN, shared: true },
      ],
    };
    for (const seed of [1, 2, 3]) {
      const plate = hippedAttic(14, 10, seed);
      const { l, drawn } = laid(plate, set);
      expect(problems(plate, set, l), drawn).toEqual([]);
      const clear = plate.clearAt ?? ((): number => Infinity);
      for (const [x, y] of landingOf(l)) expect(clear(x, y), drawn).toBeGreaterThanOrEqual(STANDING);
    }
  });
});

describe("the virtual door per arrival kind", () => {
  const cells = rect(0, 0, 8, 6);
  it("a flight along a wall: that wall", () => {
    const arrival = {
      kind: "wallFlight",
      at: [4, 0],
      cells: [
        [1, 0],
        [2, 0],
        [3, 0],
      ],
      side: "N",
    } as const;
    expect(virtualDoor({ cells, arrival })).toEqual({ at: [4, 0], side: "N" });
  });
  it("a free flight: the side facing the stairwell", () => {
    const arrival = {
      kind: "freeFlight",
      at: [4, 3],
      cells: [
        [1, 3],
        [2, 3],
        [3, 3],
      ],
      side: "W",
    } as const;
    expect(virtualDoor({ cells, arrival })).toEqual({ at: [4, 3], side: "W" });
  });
  it("a ladder: the nearest wall, whatever side was stated", () => {
    expect(
      virtualDoor({ cells, arrival: { kind: "ladder", at: [6, 2], cells: [[6, 2]], side: "W" } }).side,
    ).toBe("E");
    expect(virtualDoor({ cells, arrival: { kind: "ladder", at: [3, 4], cells: [[3, 4]] } }).side).toBe("S");
  });
});

describe("determinism", () => {
  const list = cases(9, 40);
  const json = (fn: typeof layStoreySet, c: Case, cells = c.plate.cells): string =>
    JSON.stringify(fn({ ...c.plate, cells }, c.set));

  it("the same plate and seed give the same layout forwards, in reverse order and with its cells reordered", () => {
    const forwards = list.map((c) => json(layStoreySet, c));
    const backwards = [...list]
      .reverse()
      .map((c) => json(layStoreySet, c))
      .reverse();
    expect(backwards).toEqual(forwards);
    expect(list.map((c) => json(layStoreySet, c, [...c.plate.cells].reverse()))).toEqual(forwards);
  });

  it("and the same alone, in a fresh module registry", async () => {
    for (const c of list.slice(0, 6)) {
      vi.resetModules();
      const fresh = await import("../../../src/resolve/building/storeyLayout");
      expect(json(fresh.layStoreySet, c)).toEqual(json(layStoreySet, c));
    }
  });
});
