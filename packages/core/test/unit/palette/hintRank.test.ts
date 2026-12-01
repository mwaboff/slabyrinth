/**
 * The one ranking of a stock piece for free words (review of PR 11, item 6; rewritten on facts in slice 3), shared by
 * custom features and a composed object's parts by hint: the palette role that names the thing, a whole thing over a
 * part of a structure or its remains, the place's own family, a thing a person stands beside on a deck, the size asked,
 * the plainest name; a hint word must begin a word of the name. And on the bundled palettes: "wheel" aboard a ship is
 * the ship's wheel, not a cart's.
 */
import { describe, expect, it } from "vitest";
import { createKit } from "../../../src/objects";
import { findByHint } from "../../../src/objects/lexicon";
import { loadPalettes } from "../../../src/palette";
import { hintRank, type HintPiece, type HintPlace } from "../../../src/palette/hintRank";
import { createPlanRoles } from "../../../src/palette/planRoles";

const S = { x: 1, y: 1, z: 1 };
const best = (hint: string, pieces: HintPiece[], place: HintPlace = {}): string | undefined =>
  pieces
    .map((p) => ({ n: p.name, r: hintRank(hint, p, place) }))
    .filter((e) => e.r !== null)
    .sort((a, b) => (a.r ?? 0) - (b.r ?? 0))[0]?.n;

describe("ranking stock pieces for free words, by the facts their source holds", () => {
  it("the role that names the thing over one listed under another", () => {
    expect(
      best("cannon", [
        { name: "cannon pile", size: S, role: "ship.shot" },
        { name: "cannon line up", size: S, role: "ship.shot" },
        { name: "ship cannon static", size: S, role: "ship.cannon" },
      ]),
    ).toBe("ship cannon static");
    expect(
      best("anchor", [
        { name: "Anchor wheel", size: S, role: "ship.capstan" },
        { name: "anchor_ship_01", size: S, role: "ship.anchor" },
      ]),
    ).toBe("anchor_ship_01");
  });
  it("a whole thing over a part of a structure or its remains (role family, catalog kind)", () => {
    expect(
      best("tent", [
        { name: "Tent Roof A 01", size: S, role: "canopy.awning" },
        { name: "Tent small", size: S, role: "feature.tent" },
      ]),
    ).toBe("Tent small");
    expect(
      best("door", [
        { name: "Door frame", size: S, kind: "tile" },
        { name: "Door old", size: S, kind: "prop" },
      ]),
    ).toBe("Door old");
  });
  it("where such a piece normally stands: the place's own family first", () => {
    const wheels: HintPiece[] = [
      { name: "wagon_wheel_01", size: { x: 1.2, y: 1.2, z: 0.3 }, role: "ruin_prop.default" },
      { name: "Ship floor Steering wheel", size: { x: 1.2, y: 1.6, z: 0.8 }, role: "ship.helm" },
    ];
    expect(best("wheel", wheels, { onDeck: true, family: "ship" })).toBe("Ship floor Steering wheel");
  });
  it("a hint word begins a word of the name", () => {
    expect(hintRank("tent", { name: "Harbor Extention 01", size: S })).toBeNull();
    expect(hintRank("tent", { name: "Tent Roof A 01", size: S })).not.toBeNull();
  });
  it("on a deck, a thing a person stands beside over a post-shaped fixture", () => {
    expect(
      best(
        "lantern",
        [
          { name: "Street Lantern", size: { x: 0.7, y: 1.7, z: 0.6 }, role: "feature.lantern" },
          { name: "Lantern -Small", size: { x: 0.2, y: 0.4, z: 0.2 }, role: "feature.candelabra" },
        ],
        { onDeck: true },
      ),
    ).toBe("Lantern -Small");
  });
  it("the size asked", () => {
    const small = { x: 0.5, y: 0.5, z: 0.5 };
    const big = { x: 2, y: 2, z: 2 };
    const crates: HintPiece[] = [
      { name: "Crate A", size: small },
      { name: "Crate B", size: big },
    ];
    expect(best("crate", crates, { size: { x: 2, z: 2, y: 2 } })).toBe("Crate B");
    expect(best("crate", crates, { size: { x: 0.5, z: 0.5 } })).toBe("Crate A");
  });
  it("on the bundled palettes, aboard a ship: a ship's wheel, the ship's cannon, the ship's anchor", () => {
    const roles = createPlanRoles(loadPalettes(), 7);
    const on = { onDeck: true, family: "ship" };
    // "wheel" alone is a ship's fitting (the plainest named: the anchor wheel), never the wagon wheel of the theme's
    // ruins; "steering wheel" is the helm
    expect(findByHint(roles, "wood_town", "wheel", on)?.role.startsWith("ship.")).toBe(true);
    expect(findByHint(roles, "wood_town", "steering wheel", on)?.role).toBe("ship.helm");
    expect(findByHint(roles, "wood_town", "cannon", on)?.role).toBe("ship.cannon");
    expect(findByHint(roles, "wood_town", "anchor", on)?.role).toBe("ship.anchor");
    // (the kit a vessel's parts are built with asks so)
    expect(createKit(roles, "wood_town", [], "ship").byHint("wheel")?.role.startsWith("ship.")).toBe(true);
  });
});
