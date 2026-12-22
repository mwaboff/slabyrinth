/**
 * What pieces make in bulk (catalog/pieceJobs.ts), through find_pieces `use`, on made-up pieces whose names say nothing
 * of their form: a form is found by its measures, a railing is no skin though its ends are full, a quarter round is no
 * ball, size and colour order the hits, what was not measured is said and never claimed, and a use that names no form is
 * answered as before.
 */
import { describe, expect, it } from "vitest";
import { createPieceIndex, type PieceFacts } from "../../../src/agent";
import type { CatalogAsset } from "../../../src/contracts/compiler";

type V3 = readonly [number, number, number];
type Colour = NonNullable<PieceFacts["colour"]>;
const GREY: Colour = { family: "grey", value: "mid" };

interface Made {
  name: string;
  size: V3;
  area?: number;
  /** The share of each side its drawn end reaches, across and up (1: all of it), and the height of the ends' middle. */
  across?: number;
  up?: number;
  middle?: number;
  /** The open share and unevenness of its faces along x, y and z; null: not measured. */
  faces?: Partial<Record<"x" | "y" | "z", readonly [open: number, uneven: number]>> | null;
  colour?: Colour;
}

const boxArea = ([x, y, z]: V3): number => 2 * (x * y + y * z + x * z);

/** An index of the made pieces: each a plain box of its size but for what it says. */
function indexOf(pieces: readonly Made[]) {
  const assets = pieces.map((p, i): CatalogAsset => ({
    uuid: `a${String(i).padStart(7, "0")}-0000-4000-8000-000000000001`,
    name: p.name,
    kind: "prop",
    pack: "Setting One",
    packId: "p1",
    folder: "Kit Alpha",
    groupTag: "",
    tags: [],
    deprecated: false,
    interactable: false,
    size: { x: p.size[0], y: p.size[1], z: p.size[2] },
    footprintCells: { x: 1, z: 1 },
    boundsCenter: { x: 0, y: p.size[1] / 2, z: 0 },
    boundsMin: { x: -p.size[0] / 2, y: 0, z: -p.size[2] / 2 },
    originAt: "center",
  }));
  const facts = Object.fromEntries(
    pieces.map((p, i): [string, PieceFacts] => {
      const [x, y, z] = p.size;
      const middle = (p.middle ?? 0.5) * y;
      const half = ((p.up ?? 1) * y) / 2;
      const end = (wide: number) => {
        const w = ((p.across ?? 1) * wide) / 2;
        return { lo: middle - half, hi: middle + half, across: [-w, w] as const };
      };
      const face = (axis: "x" | "y" | "z") => {
        const [open, uneven] = p.faces?.[axis] ?? [0, 0];
        return { open, uneven };
      };
      return [
        assets[i]?.uuid ?? "",
        {
          visible: { min: [-x / 2, 0, -z / 2], max: [x / 2, y, z / 2] },
          ends: { N: end(x), S: end(x), E: end(z), W: end(z) },
          shape: "block",
          colour: p.colour ?? GREY,
          area: p.area ?? boxArea(p.size),
          ...(p.faces === null ? {} : { faces: { x: face("x"), y: face("y"), z: face("z") } }),
        },
      ];
    }),
  );
  return createPieceIndex({ assets, facts });
}

const hits = (pieces: readonly Made[], use: string): string[] =>
  indexOf(pieces)
    .search({ use })
    .lines.filter((l) => l.includes(" | "));
const names = (pieces: readonly Made[], use: string): string[] =>
  hits(pieces, use).map((l) => l.split(" | ")[1] ?? "");

/** A true ball: its surface pi/6 of its box's, each side reached by a short arc round its middle. */
const ball = (name: string, across: number): Made => ({
  name,
  size: [across, across, across],
  area: Math.PI * across ** 2,
  across: (2 * Math.sqrt(across * 0.05 - 0.0025)) / across,
  up: (2 * Math.sqrt(across * 0.05 - 0.0025)) / across,
});
const board: Made = { name: "Item A", size: [2, 2, 0.1] };

describe("pieces found by the form their copies make", () => {
  it("finds a closed skin by its measures: no railing, no fussy piece, though their ends are full", () => {
    const railing: Made = { name: "Closed skin 1", size: [2, 1, 0.1], faces: { z: [0.5, 0] } };
    const fussy: Made = { name: "Smooth skin 2", size: [2, 2, 0.1], area: 3 * boxArea([2, 2, 0.1]) };
    const wavy: Made = { name: "Skin 3", size: [2, 2, 0.5], faces: { z: [0, 0.4] } };
    expect(names([railing, fussy, wavy, board], "a closed skin, smooth")).toEqual(["Item A"]);
    expect(hits([board], "a closed skin, smooth")[0]).toMatch(
      /\| side by side along x: 2 wide, 2 high, 0\.1 thick$/,
    );
  });

  it("says what is open, uneven or added on a piece it does offer", () => {
    const [line] = hits(
      [{ ...board, area: 1.25 * boxArea(board.size), faces: { z: [0.1, 0.04] } }],
      "a closed skin",
    );
    expect(line).toContain(
      "; 10 % of its face is open; its face is uneven by 0.04; 1.25 times a plain one's surface",
    );
  });

  it("claims nothing of a piece's openings when they were not measured, and offers a measured one first", () => {
    const got = hits([{ ...board, name: "Item B", faces: null }, board], "a closed skin");
    expect(got.map((l) => l.split(" | ")[1])).toEqual(["Item A", "Item B"]);
    expect(got[0]).not.toContain("not measured");
    expect(got[1]).toMatch(/; openings not measured$/);
  });

  it("tells a ball from a quarter round, a box and a ball on something, the size asked for first", () => {
    // a quarter round has a ball's surface and two whole sides
    const quarter: Made = { name: "Ball 1", size: [2, 2, 2], area: 4 * Math.PI, across: 1, up: 1 };
    const box: Made = { name: "Ball 2", size: [2, 2, 2] };
    const [small, big] = [ball("Item S", 0.3), ball("Item L", 2)];
    expect(names([quarter, box, small, big], "a plain ball about 2 across")).toEqual(["Item L", "Item S"]);
    expect(names([quarter, box, small, big], "a small ball")).toEqual(["Item S", "Item L"]);
    expect(hits([big], "a ball")[0]).toMatch(/\| a ball 2 across$/);
    // a ball 1 across on a foot 1 high: its sides end in its own middle, a quarter from the top
    const onFoot: Made = {
      ...ball("Item F", 1),
      size: [1, 2, 1],
      area: (Math.PI / 6) * boxArea([1, 2, 1]),
      up: 0.2,
      middle: 0.75,
    };
    expect(hits([onFoot], "a ball")[0]).toMatch(/\| a ball 1 across on something 1 high$/);
  });

  it("finds a thin straight line, thin ones first, and leaves out one that slants through its box", () => {
    const rod: Made = { name: "Item R", size: [2, 0.1, 0.1] };
    const thick: Made = { name: "Item T", size: [2, 0.4, 0.4] };
    // (it touches each long side at one end only)
    const slants: Made = { name: "Thin line", size: [2, 0.4, 0.4], across: 0.1, up: 0.1 };
    // (thinner than the fitting at its end: far less surface than its box, and the better line)
    const wire: Made = { name: "Item Q", size: [2, 0.08, 0.08], area: 0.4 * boxArea([2, 0.08, 0.08]) };
    expect(names([thick, slants, rod, board, wire], "a thin line")).toEqual(["Item Q", "Item R", "Item T"]);
    expect(hits([rod], "a thin line")[0]).toMatch(/\| a line 2 long, 0\.1 thick, level$/);
  });

  it("puts the colour asked for first, wherever the use says it", () => {
    const dark: Made = { ...board, name: "Item D", colour: { family: "black", value: "dark" } };
    const light: Made = { ...board, name: "Item W", colour: { family: "white", value: "light" } };
    expect(names([dark, light], "a closed skin to cover a frame with, light")[0]).toBe("Item W");
    expect(names([light, dark], "a dark skin")[0]).toBe("Item D");
  });

  it("answers a use that names no form as before, and reads a form only in the thing asked for", () => {
    const post: Made = { name: "Item P", size: [0.4, 2, 0.4], area: (Math.PI / 4) * boxArea([0.4, 2, 0.4]) };
    const cap: Made = { name: "Plain cap", size: [0.5, 0.2, 0.5] };
    // "a cap for a column" asks for a cap
    expect(names([post, cap], "a cap for a column")).toContain("Plain cap");
    expect(hits([post, cap], "a cap for a column").join()).not.toContain("a round column");
    expect(names([post, cap], "a joint cover")).not.toContain("Item P");
  });
});
