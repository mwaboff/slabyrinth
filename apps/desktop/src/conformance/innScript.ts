/** A small inn as the scripted model draws and changes it (the conformance tests of a run). */
import { readFileSync } from "node:fs";
import * as path from "node:path";
import { parsePlan } from "@slabyrinth/core/plan";
import { call } from "../main/agent/testing/scriptedProvider";

const INN = {
  title: "Roadside Inn",
  kind: "building",
  theme: "stone_dungeon",
  seed: 7,
  levels: [
    {
      id: "l1",
      name: "Ground",
      elevation: 0,
      bounds: { x: 0, y: 0, w: 16, h: 10 },
      base: { type: "solid" },
      areas: [
        { id: "tap", kind: "room", name: "Taproom", shape: { type: "rect", x: 1, y: 1, w: 6, h: 5 } },
        { id: "kitchen", kind: "room", name: "Kitchen", shape: { type: "rect", x: 7, y: 1, w: 6, h: 5 } },
      ],
      openings: [{ id: "d1", kind: "door", between: ["tap", "kitchen"] }],
      features: [],
    },
  ],
  links: [],
};

/** v1: the first draft. */
export const draft = call(
  "create_plan",
  { replace: false, summary: "Inn", changes: ["Two rooms"], plan: INN },
  "draft",
);

/** A version that changes the map: the taproom gets another name. */
export const rename = (baseVersion: number, name: string) =>
  call(
    "edit_plan",
    {
      baseVersion,
      summary: `Renamed to ${name}`,
      changes: [`The taproom is now ${name}`],
      ops: [{ op: "update", id: "tap", set: { name } }],
    },
    `rename-${String(baseVersion)}`,
  );

/** A version that only holds a design built from pieces (it is not on the map yet). */
export function design(baseVersion: number, name = "Shelter") {
  const fixtures = path.join(import.meta.dirname, "../../../../packages/core/test/fixtures/plans");
  const ground = parsePlan(JSON.parse(readFileSync(path.join(fixtures, "assembly-ground.json"), "utf8")));
  const shelter = ground.ok ? ground.plan.assemblies?.[0] : undefined;
  if (!shelter) throw new Error("the fixture has no design");
  return call(
    "write_assembly",
    {
      baseVersion,
      id: name.toLowerCase(),
      name,
      meant: shelter.meant,
      pieces: Object.entries(shelter.pieces).map(([key, id]) => ({ key, id: id.slice(0, 8) })),
      parts: shelter.parts,
    },
    `design-${String(baseVersion)}`,
  );
}
