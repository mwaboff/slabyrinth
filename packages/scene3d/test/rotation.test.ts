/**
 * The scene draws a tile where the game does (its turned footprint's min corner on the half tile across and the quarter
 * up, at the quarter turn at or below its stored turn: the calibration pastes) and a prop where it is stored. It turns
 * a piece as realize and the slab do (core `worldTurn`: the stored rotation with the calibration's rotSense): under
 * either rotation sense, every piece's box in the scene of a build is the box realize placed it with, and the same
 * pieces through the slab encoder and decoder land in the same place.
 */
import {
  buildPaletteCatalog,
  decode,
  degreesToRot,
  encode,
  loadOrientation,
  loadPalettes,
  placementBox,
  realize,
  resolvePlan,
  storedPosition,
  toScaled,
  worldTurn,
  type Box3,
} from "@slabyrinth/core";
import { describe, expect, it } from "vitest";
import {
  assembleScene,
  boxMeshSource,
  pieceLookup,
  sceneFromBuild,
  sceneFromSlab,
  type PieceLookup,
  type ScenePiece,
} from "../src/index";
import { placedBox, placementOffset } from "../src/scene/place";
import type { PieceGeom } from "../src/types/index";
import { fixturePlan } from "./helpers";

const far = (a: Box3, b: Box3): number =>
  Math.max(
    ...(["x", "y", "z"] as const).flatMap((k) => [
      Math.abs(a.min[k] - b.min[k]),
      Math.abs(a.max[k] - b.max[k]),
    ]),
  );

describe("tiles are drawn where the game draws them, props where they are stored (every scene, by default)", () => {
  const WALL = "30000000-0000-4000-8000-000000000001";
  const PROP = "30000000-0000-4000-8000-000000000002";
  const wall: PieceGeom = {
    size: { x: 1, y: 2, z: 0.25 },
    boundsCenter: { x: 0.5, y: 1, z: 0.125 },
    originAt: "minCorner",
  };
  const prop: PieceGeom = {
    size: { x: 1, y: 2, z: 0.25 },
    boundsCenter: { x: 0, y: 1, z: 0 },
    originAt: "center",
  };
  const lookup: PieceLookup = {
    info: (uuid) => ({
      name: uuid === WALL ? "wall" : "crate",
      geom: uuid === WALL ? wall : prop,
      facts: null,
    }),
  };
  const piece = (
    uuid: string,
    x: number,
    y: number,
    z: number,
    storedRot: number,
    sense = 1,
  ): ScenePiece => ({
    uuid,
    stored: { x, y, z },
    rotDeg: storedRot * sense,
    storedRot,
    levelId: "g",
    layer: "site",
    role: null,
    elementId: null,
    cell: null,
    material: null,
    geom: null,
    name: null,
  });
  // the calibration pastes' values: x 25.25, 25.75, 17.25 (z 3.75, heights 2.1 and 1.125, turns 30° and 45°)
  const stored = [
    [25.25, 2.1, 3.75, 0],
    [25.75, 0, 0, 0],
    [17.25, 0, 0, 30],
    [3, 1.125, 0, 45],
    [5, 0, 0, 105],
  ] as const;
  const sceneOf = (uuid: string, opts: { asStored?: boolean } = {}, sense = 1) =>
    assembleScene(
      "build",
      stored.map(([x, y, z, r]) => piece(uuid, x, y, z, r, sense)),
      [{ id: "g", name: "Ground" }],
      lookup,
      boxMeshSource(),
      opts,
    );

  it.each([1, -1])(
    "a tile at .25 / .75 across, an eighth up, 30° or 45°: on the game's grid (rotSense %i)",
    async (s) => {
      const scene = await sceneOf(WALL, {}, s);
      const drawn = scene.instances.map((i) => [i.aabb.min.x, i.aabb.min.y, i.aabb.min.z, i.rotDeg * s + 0]);
      expect(drawn).toEqual([
        [25, 2, 4, 0],
        [26, 0, 0, 0],
        [17, 0, 0, 0],
        // an eighth up is pasted as 1.13 (the slab's hundredths), so it is drawn at the quarter above
        [3, 1.25, 0, 0],
        // 105° is drawn at 90°: its turned footprint's min corner on the stored (snapped) point
        [5, 0, 0, 90],
      ]);
    },
  );

  it("a prop with the same stored values keeps them, turn and all", async () => {
    const scene = await sceneOf(PROP);
    expect(scene.instances.map((i) => [i.at.x, i.at.y, i.at.z, i.rotDeg])).toEqual(
      stored.map(([x, y, z, r]) => [x, y, z, r]),
    );
  });

  it("asStored draws a tile at its stored fractions and turn (debugging, comparison)", async () => {
    const scene = await sceneOf(WALL, { asStored: true });
    const first = scene.instances[0];
    expect([first?.aabb.min.x, first?.aabb.min.y, first?.aabb.min.z]).toEqual([25.25, 2.1, 3.75]);
    expect(scene.instances.map((i) => i.rotDeg)).toEqual(stored.map(([, , , r]) => r));
  });
});

describe("a turned tile's collider stands by core's one storage rule (scene/place.ts placementOffset)", () => {
  // square and non-square footprints, with the collider's centre off the piece's origin as tiles have it
  const geoms: PieceGeom[] = [
    { size: { x: 1, y: 0.5, z: 1 }, boundsCenter: { x: 0.5, y: 0.25, z: 0.5 }, originAt: "minCorner" },
    { size: { x: 2, y: 0.25, z: 1 }, boundsCenter: { x: 1, y: 0.125, z: 0.5 }, originAt: "minCorner" },
    { size: { x: 3, y: 1, z: 0.5 }, boundsCenter: { x: 1.4, y: 0.5, z: 0.3 }, originAt: "minCorner" },
  ];
  it.each(geoms.map((g) => [`${String(g.size.x)}x${String(g.size.z)}`, g] as const))(
    "%s: at all 24 turns both senses, the drawn collider is core's placementBox, and storedPosition stores it back",
    (_, geom) => {
      const stored = { x: 7.25, y: 2, z: 3.5 };
      const local: Box3 = {
        min: {
          x: geom.boundsCenter.x - geom.size.x / 2,
          y: geom.boundsCenter.y - geom.size.y / 2,
          z: geom.boundsCenter.z - geom.size.z / 2,
        },
        max: {
          x: geom.boundsCenter.x + geom.size.x / 2,
          y: geom.boundsCenter.y + geom.size.y / 2,
          z: geom.boundsCenter.z + geom.size.z / 2,
        },
      };
      for (let step = 0; step < 24; step++)
        for (const sense of [1, -1]) {
          const deg = step * 15 * sense;
          const drawn = placedBox(local, deg, placementOffset(geom, stored, deg));
          const core = placementBox(geom, stored.x, stored.y, stored.z, deg);
          expect(far(drawn, core), `turn ${String(deg)}`).toBeLessThan(1e-9);
          const back = storedPosition(
            geom,
            (core.min.x + core.max.x) / 2,
            core.min.y,
            (core.min.z + core.max.z) / 2,
            deg,
          );
          expect(Math.hypot(back.x - stored.x, back.z - stored.z), `turn ${String(deg)}`).toBeLessThan(1e-9);
        }
    },
  );
});

describe("rotation sense", () => {
  it.each([1, -1] as const)(
    "draws every piece where realize and the slab put it (rotSense %i)",
    async (sense) => {
      const orientation = { ...loadOrientation().orientation, rotSense: sense };
      const palettes = buildPaletteCatalog([], null);
      const resolved = resolvePlan(fixturePlan("inn-interior-v1"), palettes);
      const set = realize(resolved, palettes, { orientation });
      const lookup = pieceLookup(loadPalettes().palettes, null);
      // drawn as stored, so that every box is realize's (the game's grid is pinned above)
      const asStored = await sceneFromBuild(resolved, set, lookup, boxMeshSource(), {
        orientation,
        asStored: true,
      });
      const placements = set.levels.flatMap((l) => l.placements);
      expect(asStored.instances).toHaveLength(placements.length);
      // the build: every scene box is realize's own box of the placement
      let senseMatters = 0;
      placements.forEach((p, i) => {
        const placed = set.placed.get(p);
        const inst = asStored.instances[i];
        if (!placed || !inst) throw new Error("placement without a scene piece");
        // (to the float32 of a mesh's vertices)
        expect(far(inst.aabb, placed.box), `${placed.name} at rot ${String(p.rot)}`).toBeLessThan(1e-3);
        // (the other sense would put this piece elsewhere: the test can tell the senses apart)
        if (far(placementBox(placed.geom, p.x, p.y, p.z, -worldTurn(p.rot, orientation)), placed.box) > 0.01)
          senseMatters++;
      });
      expect(senseMatters).toBeGreaterThan(0);
      // the slab: the same pieces encoded and decoded land on the build's boxes (to the slab's 0.01 tile), both as the
      // game draws them (the slab's origin on the game's grid, as the encoder's is)
      const scene = await sceneFromBuild(resolved, set, lookup, boxMeshSource(), { orientation });
      const o = {
        x: Math.floor(scene.bounds.min.x) - 1,
        y: Math.floor(scene.bounds.min.y * 4) / 4 - 1,
        z: Math.floor(scene.bounds.min.z) - 1,
      };
      const assets = placements.map((p) => ({
        uuid: p.asset,
        sx: toScaled(p.x - o.x),
        sy: toScaled(p.y - o.y),
        sz: toScaled(p.z - o.z),
        rot: degreesToRot(p.rot),
      }));
      const slab = await sceneFromSlab(decode(encode(assets).slab).assets, lookup, boxMeshSource(), {
        orientation,
      });
      const shift = (b: Box3): Box3 => ({
        min: { x: b.min.x - o.x, y: b.min.y - o.y, z: b.min.z - o.z },
        max: { x: b.max.x - o.x, y: b.max.y - o.y, z: b.max.z - o.z },
      });
      const left = slab.instances.slice();
      for (const inst of scene.instances) {
        const want = shift(inst.aabb);
        const k = left.findIndex((s) => s.uuid === inst.uuid && far(s.aabb, want) < 0.02);
        expect(k, `${inst.name}: no slab piece in its place`).toBeGreaterThanOrEqual(0);
        left.splice(k, 1);
      }
    },
  );
});
