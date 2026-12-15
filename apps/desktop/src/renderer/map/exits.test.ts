/**
 * A ladder the resolver lays up a building's storeys (generator 8) leads to a level the plan does not have: the room
 * key names it by its own name ("Street, storey 1"), never its id, and the jump goes to the plan level holding it.
 */
import { describe, expect, it } from "vitest";
import type { MapPlan } from "@slabyrinth/core";
import { bundledPalettes } from "@slabyrinth/core/palette";
import upper from "../../../../../packages/core/test/fixtures/plans/upper-storeys-v1.json?raw";
import { compute } from "../../shared/resolveCore";
import { planLevelFor, roomExits } from "./exits";

const plan = { ...(JSON.parse(upper) as MapPlan), generator: 8 } as MapPlan;
const r = compute(
  {
    id: 1,
    plan,
    version: 1,
    options: {
      grid: true,
      roomNumbers: true,
      roomNames: true,
      furniture: true,
      gmLayer: true,
      legend: false,
    },
  },
  bundledPalettes(),
);
const planLevels = new Set(plan.levels.map((l) => l.id));

describe("a ladder up a building's storeys in the room key", () => {
  const ground = r.resolved.levels.find((l) => planLevels.has(l.id));
  const ladder = r.resolved.links.find((l) => l.fromLevel === ground?.id && !planLevels.has(l.toLevel));

  it("leads to a level the plan does not have, whose plan level is the ground's", () => {
    expect(ground && ladder).toBeTruthy();
    expect(planLevelFor(ladder?.toLevel ?? "", r.resolved.links, planLevels)).toBe(ground?.id);
    // and a level further up (storey 2) is held by the same plan level
    const up = r.resolved.links.find((l) => l.fromLevel === ladder?.toLevel && !planLevels.has(l.toLevel));
    if (up) expect(planLevelFor(up.toLevel, r.resolved.links, planLevels)).toBe(ground?.id);
  });

  it("is named by the storey level's name and jumps to the plan level", () => {
    if (!ground || !ladder) throw new Error("fixture changed: no ladder up from the ground");
    const [x, y] = ladder.lowerCells[0] ?? [0, 0];
    const room =
      ground.areaIds[
        (ground.cells.area[(y - ground.bounds.y) * ground.bounds.w + (x - ground.bounds.x)] ?? 0) - 1
      ];
    if (room === undefined) throw new Error("fixture changed: the ladder stands in no room");
    const exits = roomExits(ground, r.resolved.links, room, { planLevels, levels: r.resolved.levels });
    const up = exits.find((e) => e.kind === "ladder up");
    const storey = r.resolved.levels.find((l) => l.id === ladder.toLevel);
    expect(up).toMatchObject({ levelJump: ground.id, levelName: storey?.name });
    expect(up?.levelName).toMatch(/, storey 1$/);
    expect(up?.levelName).not.toContain("~");
  });
});
