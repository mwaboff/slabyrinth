/**
 * Generator 8: the cheap checks of one assembly in core, with no meshes and no picture (agent/assemblyCheck.ts, the
 * contract's AssemblyCheckReport measured on probes): the design alone at its origin, read by the build's own checks
 * on measured shapes, each finding with its part (the author's id where there is one) and a point in the design's
 * frame, worst first; its size and the scale check against `meant`.
 */
import { describe, expect, it } from "vitest";
import type { Assembly, AssemblyPart, MapPlan } from "../../../src/contracts/plan";
import { checkAssemblyOnProbes, partLabel, SCALE_SHARE } from "../../../src/agent/assemblyCheck";
import { loadPlan } from "../../fixtures";

const fixture = (): MapPlan => loadPlan("assembly-ground");
const shelter = (p: MapPlan): Assembly => {
  const a = p.assemblies?.find((x) => x.id === "shelter");
  if (!a) throw new Error("the fixture has no shelter");
  return a;
};
const lintel = (a: Assembly): Extract<AssemblyPart, { op: "along" }> => {
  const part = a.parts.find((x) => x.id === "lintel");
  if (!part || !("op" in part) || part.op !== "along") throw new Error("the shelter has no lintel");
  return part;
};

describe("checkAssemblyOnProbes", () => {
  it("an along bent through a right angle closes its own bend; two beams the author set at a corner flicker", () => {
    const p = fixture();
    lintel(shelter(p)).path = [
      [-1.8, -1.3],
      [1.8, -1.3],
      [1.8, 1.3],
    ];
    const bent = checkAssemblyOnProbes(p, "shelter");
    expect(bent?.findings.filter((f) => f.code === "flicker")).toEqual([]);
    const q = fixture();
    const s = shelter(q);
    s.parts = s.parts.filter((x) => x.id !== "lintel");
    s.parts.push(
      { id: "beam_a", piece: "beam", at: [0, 2.25, -1.3] },
      { id: "beam_b", piece: "beam", at: [0.75, 2.25, -0.55], turn: 90 },
    );
    const corner = checkAssemblyOnProbes(q, "shelter");
    expect(corner?.findings.filter((f) => f.code === "flicker").map((f) => f.part)).toEqual(["beam_a"]);
  });

  it("measures the design alone on probes: its pieces, its size, and what the build's checks find", () => {
    const r = checkAssemblyOnProbes(fixture(), "shelter");
    expect(r).toMatchObject({ measuredOn: "probes", pieces: 28, size: { we: 4, ns: 3.57, tall: 4 } });
    // (the lintel's two beam sections overlap end to end as the operator lays them: no flicker)
    expect(r?.findings).toEqual([]);
  });

  it("two pieces the author placed with large faces in one plane are a flicker finding, by part id", () => {
    const p = fixture();
    // a second crate written into the first one's place, moved half a tile east
    shelter(p).parts.push({ id: "crate_two", piece: "crate", at: [-0.6, 0.25, 0.5], turn: 15 });
    const r = checkAssemblyOnProbes(p, "shelter");
    expect(r?.findings.map((f) => [f.code, f.part])).toEqual([["flicker", "crate"]]);
  });

  it("a part lifted off what holds it floats, named by its id, at its place in the design's frame; worst first", () => {
    const p = fixture();
    lintel(shelter(p)).y = 2.75;
    const r = checkAssemblyOnProbes(p, "shelter");
    // (the member's foot stands off what holds it too: a broken member weighs more than a floating group)
    expect(r?.findings.map((f) => [f.code, f.part])).toEqual([
      ["member_broken", "lintel"],
      ["floating", "lintel"],
    ]);
    const [x, y, z] = r?.findings[1]?.at ?? [];
    expect(x).toBeCloseTo(0, 1);
    expect(y).toBeCloseTo(2.75, 1);
    expect(z).toBeCloseTo(-1.3, 0);
  });

  it(`a design off its meant size by more than ${String(SCALE_SHARE * 100)} % is off scale`, () => {
    const p = fixture();
    shelter(p).meant = { we: 4.2, tall: 2 };
    const r = checkAssemblyOnProbes(p, "shelter");
    expect(r?.findings.find((f) => f.code === "scale")).toEqual({
      code: "scale",
      part: "",
      at: [0, 2, 0],
      // (named by its id, as the report's floating and flicker findings are)
      text: "shelter measures we 4, ns 3.57, tall 4, meant we 4.2, tall 2",
    });
    shelter(p).meant = { we: 4.2, tall: 4.3 };
    expect(checkAssemblyOnProbes(p, "shelter")?.findings.some((f) => f.code === "scale")).toBe(false);
  });

  it("a path that bends, rises or runs at a slant is one member at 9, and a gap in a turned run is still broken", () => {
    const broken = (generator: 8 | 9, part: AssemblyPart): boolean => {
      const p = loadPlan("assembly-ground", { generator });
      shelter(p).parts = [part];
      return (checkAssemblyOnProbes(p, "shelter")?.findings ?? []).some((f) => f.code === "member_broken");
    };
    const path = (piece: string, points: Extract<AssemblyPart, { op: "along" }>["path"]): AssemblyPart => ({
      op: "along",
      piece,
      path: points,
    });
    // (written piece by piece: a run closes its own gaps)
    const turned = (piece: string, xs: readonly number[], turn: number): AssemblyPart => ({
      op: "group",
      turn,
      parts: [{ op: "group", role: "member", parts: xs.map((x) => ({ piece, at: [x, 0, 1] as const })) }],
    });
    for (const [piece, step] of [
      ["beam", 1.9],
      ["crate", 0.7],
    ] as const) {
      for (const [name, part] of Object.entries({
        bend: path(piece, [
          [-3, -2],
          [3, -2],
          [3, 2],
        ]),
        rise: path(piece, [
          [-3, 0, -2],
          [3, 3, -2],
        ]),
        slant: path(piece, [
          [-3, -2],
          [3, 1],
        ]),
      })) {
        expect(broken(8, part), `${piece} ${name} at 8`).toBe(true);
        expect(broken(9, part), `${piece} ${name} at 9`).toBe(false);
      }
      for (const turn of [0, 30, 90, 210]) {
        const whole = [0, 1, 1.5, 2.5].map((k) => k * step);
        const open = [0, 1, 2.5, 3.5].map((k) => k * step);
        expect(broken(9, turned(piece, whole, turn)), `${piece} turned ${String(turn)}`).toBe(false);
        expect(broken(9, turned(piece, open, turn)), `${piece} open, ${String(turn)}`).toBe(true);
      }
    }
  });

  it("a plan without the design has nothing to check", () => {
    expect(checkAssemblyOnProbes(fixture(), "nowhere")).toBeNull();
  });
});

describe("partLabel", () => {
  it("names a part by the nearest id the author wrote above it, else by its pointer; copies are the part's own", () => {
    const a = shelter(fixture());
    expect(partLabel(a, "/parts/1/parts/0#2")).toBe("back_wall");
    expect(partLabel(a, "/parts/2#1")).toBe("posts");
    const bare = structuredClone(a);
    for (const part of bare.parts) delete part.id;
    expect(partLabel(bare, "/parts/1/parts/0#2")).toBe("/parts/1/parts/0");
    expect(partLabel(a, "")).toBe("");
  });
});
