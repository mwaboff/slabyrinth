/**
 * The render command end to end, in temporary folders, never touching the install or the app's data: boxes only
 * (--boxes, or an --install folder that holds no game), each kind of input, and the run's index.json.
 */
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bundledPalettes, degreesToRot, encode, toScaled, type MapPlan } from "@slabyrinth/core";
import { pieceLookup } from "@slabyrinth/scene3d";
import { afterAll, describe, expect, it } from "vitest";
import { USAGE, runRender } from "../src/index";
import { FIXTURE_DIRS, buildPlan } from "../src/inputs";
import { parseIntent } from "../src/intent";
import {
  runJobsInWorkers,
  splitJobs,
  type SpawnWorker,
  type WorkerData,
  type WorkerHandle,
  type WorkerMessage,
} from "../src/batch";
import { runWorker } from "../src/workerMain";

/** A render "thread" that runs the worker's code in this thread (tests do not start worker threads). */
function inThread(data: WorkerData): WorkerHandle {
  const em = new EventEmitter();
  queueMicrotask(() => {
    void runWorker(data, (m: WorkerMessage) => em.emit("message", m)).then(() => em.emit("exit", 0));
  });
  return Object.assign(em, { terminate: () => Promise.resolve(0) });
}

const tmp = mkdtempSync(join(tmpdir(), "render3d-"));
afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});

/** How many times a run looked for TaleSpire (it never finds one here: tests never read the real install). */
let lookups = 0;

async function run(argv: string[]): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runRender(
    argv,
    { out: (s) => out.push(s), err: (s) => err.push(s) },
    {
      cwd: tmp,
      appData: null,
      locate: () => {
        lookups++;
        return Promise.resolve(null);
      },
    },
  );
  return { code, out: out.join("\n"), err: err.join("\n") };
}

interface IndexJson {
  meshSource: string;
  note: string;
  renders: Array<{
    input: string;
    folder: string;
    instances: number;
    boxes: number;
    plan?: { seed: number; generator: number };
    fallbacks: Array<{ reason: string; count: number }>;
    shots: Array<{ id: string; file: string; rule: string; instancesDrawn: number }>;
    colour?: { pieces: number; fallbackPieces: number; wholeFallbackPieces: number; waterSheets: number };
  }>;
}
const readIndex = (dir: string): IndexJson =>
  JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) as IndexJson;

describe("render 3d", () => {
  it("prints its usage and exits 2 without a command or an input", async () => {
    expect((await run([])).code).toBe(2);
    const r = await run(["3d"]);
    expect(r.code).toBe(2);
    expect(r.err).toContain(USAGE.split("\n")[0]);
  });

  it("builds a plan with the pieces it remembers of an install (MapPlan.relatives)", () => {
    const file = join(FIXTURE_DIRS[0] ?? "", "stated-character-v1.json");
    const plan = { ...(JSON.parse(readFileSync(file, "utf8")) as MapPlan), generator: 9 as const };
    // an invented twin of every floor piece
    const palettes = bundledPalettes();
    const floors = Object.values(palettes.palettes).flatMap((p) =>
      Object.entries(p.roles).flatMap(([role, d]) => (role.startsWith("floor.") ? d.variants : [])),
    );
    plan.relatives = Object.fromEntries(
      floors.map(({ asset, geom: { size, originAt, boundsCenter } }, i) => [
        `11111111-0000-4000-8000-${String(i).padStart(12, "0")}`,
        { of: asset, name: `Twin ${String(i)}`, size, originAt, boundsCenter },
      ]),
    );
    const built = buildPlan(plan, palettes);
    const twin = built.set.levels.flatMap((l) => l.placements).find((p) => p.asset.startsWith("11111111-"));
    // drawn by its own name and size where no catalog knows it
    expect(pieceLookup(built.palettes.palettes, null).info(twin?.asset ?? "").name).toMatch(/^Twin /);
  });

  it("draws a fixture as boxes and writes what each picture shows", async () => {
    const out = join(tmp, "boxes");
    const r = await run([
      "3d",
      "--fixture",
      "multi-level-stairs",
      "--boxes",
      "--size",
      "160x120",
      "--out",
      out,
    ]);
    expect(r.code).toBe(0);
    const index = readIndex(out);
    expect(index.note).toContain("box of its real size");
    const render = index.renders[0];
    expect(render?.boxes).toBe(render?.instances);
    expect(render?.fallbacks.every((f) => f.reason === "boxes-requested")).toBe(true);
    expect(render?.shots.map((s) => s.id)).toEqual([
      "overview",
      "level-ground",
      "level-study-lvl",
      "level-roof",
    ]);
    for (const s of render?.shots ?? []) expect(existsSync(join(out, s.file))).toBe(true);
  });

  it("says in plain words when TaleSpire is not there, and still draws", async () => {
    const out = join(tmp, "noinstall");
    const r = await run([
      "3d",
      "--fixture",
      "single-room",
      "--install",
      tmp,
      "--size",
      "64x48",
      "--out",
      out,
    ]);
    expect(r.code).toBe(0);
    expect(r.err).toContain("TaleSpire isn't installed on this PC");
    expect(readIndex(out).renders[0]?.fallbacks.every((f) => f.reason === "no-install")).toBe(true);
  });

  it("reads a plan file, re-seeds it per --seeds and builds it at another generator", async () => {
    const plan = readFileSync(join(FIXTURE_DIRS[0] ?? "", "two-rooms-door.json"), "utf8");
    writeFileSync(
      join(tmp, "mine.json"),
      JSON.stringify({ format: "slabyrinth/plan-export@1", plan: JSON.parse(plan) as unknown }),
    );
    const out = join(tmp, "planfile");
    const r = await run([
      "3d",
      "--plan",
      "mine.json",
      "--seeds",
      "1..2",
      "--generator",
      "4",
      "--boxes",
      "--shots",
      "top",
      "--size",
      "64x48",
      "--out",
      out,
    ]);
    expect(r.code).toBe(0);
    const index = readIndex(out);
    expect(index.renders.map((x) => [x.input, x.plan?.seed, x.plan?.generator, x.folder])).toEqual([
      ["mine", 1, 4, "mine/s1"],
      ["mine", 2, 4, "mine/s2"],
    ]);
  });

  it("reads a slab file, one chunk per line, and adds explicit cameras", async () => {
    const floor = "4c4e9e0b-8b6c-4e1f-9b7b-6a5b9e3e2f11";
    const slab = encode(
      [0, 1, 2].map((i) => ({ uuid: floor, sx: toScaled(i), sy: 0, sz: 0, rot: degreesToRot(i * 90) })),
    ).slab;
    writeFileSync(join(tmp, "s.txt"), "```\n" + slab + "\n```\n");
    const out = join(tmp, "slab");
    const r = await run([
      "3d",
      "--slab",
      "s.txt",
      "--boxes",
      "--shots",
      "overview",
      "--camera",
      "0,30;90,30",
      "--eye",
      "1,5,-6",
      "--target",
      "1,0,0",
      "--size",
      "64x48",
      "--out",
      out,
    ]);
    expect(r.code).toBe(0);
    const render = readIndex(out).renders[0];
    expect(render?.instances).toBe(3);
    // an unknown piece still stands as a small box, reported
    expect(render?.fallbacks).toEqual([expect.objectContaining({ reason: "no-geometry", count: 3 })]);
    expect(render?.shots.map((s) => s.id)).toEqual(["overview", "camera-1", "camera-2", "eye"]);
  });

  it("reads what the pieces are from --intent for the joint checks, one input at a time", async () => {
    const piece = "4c4e9e0b-8b6c-4e1f-9b7b-6a5b9e3e2f11";
    const slab = encode([0, 1, 2].map((i) => ({ uuid: piece, sx: toScaled(i), sy: 0, sz: 0, rot: 0 }))).slab;
    writeFileSync(join(tmp, "roles-slab.txt"), slab + "\n");
    const roles = (pieces: number[]): string =>
      JSON.stringify({
        format: "slabyrinth-piece-roles",
        version: 1,
        groups: [{ id: "row", role: "surface", pieces }],
      });
    writeFileSync(join(tmp, "roles.json"), roles([0, 1, 2]));
    writeFileSync(join(tmp, "roles-far.json"), roles([0, 7]));
    writeFileSync(
      join(tmp, "roles-bad.json"),
      JSON.stringify({
        format: "slabyrinth-piece-roles",
        version: 1,
        groups: [{ id: "x", role: "wall", pieces: [0] }],
      }),
    );
    const base = ["3d", "--slab", "roles-slab.txt", "--boxes", "--shots", "top", "--size", "48x36"];
    // usage: with --check only, one input, a well-formed file
    expect((await run([...base, "--intent", "roles.json"])).code).toBe(2);
    expect((await run([...base, "--check", "--intent", "roles-bad.json"])).err).toContain(
      "role: one of surface",
    );
    expect(
      (await run(["3d", "--fixture", "single-room,harbour", "--boxes", "--check", "--intent", "roles.json"]))
        .code,
    ).toBe(2);
    const out = join(tmp, "roles");
    const r = await run([...base, "--check", "--intent", "roles.json", "--out", out]);
    expect(r.code).toBe(0);
    const index = JSON.parse(readFileSync(join(out, "index.json"), "utf8")) as {
      renders: Array<{ checks: { unmeasured?: number } }>;
    };
    // drawn as boxes, the pieces are counted as not measured (a box is not the piece's surface)
    expect(index.renders[0]?.checks.unmeasured).toBe(3);
    // a piece the scene does not have is refused
    const far = await run([
      ...base,
      "--check",
      "--intent",
      "roles-far.json",
      "--out",
      join(tmp, "roles-far"),
    ]);
    expect(far.code).toBe(2);
    expect(far.err).toContain("names piece 7");
    // before anything is read or built
    expect(far.err).toContain("the slab has 3 pieces");
  });

  it("reads a surface's declared openings and a part's group in an intent file", () => {
    const r = parseIntent(
      {
        format: "slabyrinth-piece-roles",
        version: 1,
        groups: [
          { id: "w", role: "surface", pieces: [0, 1, 2], openings: [[1, 2]] },
          { id: "p", role: "part", pieces: [3], on: "w" },
        ],
      },
      "t",
    );
    expect(r.byIndex.get(1)).toEqual({ role: "surface", group: "w", opensTo: [2] });
    expect(r.byIndex.get(3)).toEqual({ role: "part", group: "p", on: "w" });
    expect(() =>
      parseIntent(
        {
          format: "slabyrinth-piece-roles",
          version: 1,
          groups: [{ id: "w", role: "member", pieces: [0], on: "x" }],
        },
        "t",
      ),
    ).toThrow("parts only");
    expect(() =>
      parseIntent(
        {
          format: "slabyrinth-piece-roles",
          version: 1,
          groups: [{ id: "w", role: "surface", pieces: [0], openings: [[0, 5]] }],
        },
        "t",
      ),
    ).toThrow("openings");
  });

  it("batches fixtures with the shot rules under a budget, with contact sheets", async () => {
    const out = join(tmp, "batch");
    const r = await run([
      "3d",
      "--fixture",
      "two-rooms-door,single-room",
      "--shots",
      "all",
      "--max-shots",
      "2",
      "--sheet",
      "--boxes",
      "--size",
      "96x72",
      "--out",
      out,
    ]);
    expect(r.code).toBe(0);
    const index = readIndex(out);
    expect(index.renders.map((x) => x.input)).toEqual(["two-rooms-door", "single-room"]);
    // two ranked shots, then the top view
    for (const x of index.renders) expect(x.shots.map((s) => s.rule).slice(0, 1)).toEqual(["overview"]);
    expect(existsSync(join(out, "run-sheet.png"))).toBe(true);
    expect(existsSync(join(out, index.renders[0]?.folder ?? "", "sheet.png"))).toBe(true);
  });

  it("runs the scene checks: findings in the index, a table, a summary for a batch", async () => {
    const out = join(tmp, "check");
    const r = await run([
      "3d",
      "--fixture",
      "harbour,single-room",
      "--boxes",
      "--check",
      "--shots",
      "top",
      "--size",
      "96x72",
      "--out",
      out,
    ]);
    expect(r.code).toBe(0);
    const index = JSON.parse(readFileSync(join(out, "index.json"), "utf8")) as {
      renders: Array<{
        input: string;
        checks: {
          counts: Record<string, number>;
          findings: Array<{ code: string; message: string; picture?: string }>;
        };
      }>;
    };
    expect(index.renders.map((x) => x.input)).toEqual(["harbour", "single-room"]);
    for (const x of index.renders) {
      expect(Object.values(x.checks.counts).reduce((a, b) => a + b, 0)).toBe(x.checks.findings.length);
      for (const f of x.checks.findings) if (f.picture) expect(existsSync(join(out, f.picture))).toBe(true);
    }
    expect(r.err).toContain("faults/findings per code");
  });

  it("compares two builds from the same cameras with the findings that moved", async () => {
    const out = join(tmp, "compare");
    const r = await run([
      "3d",
      "--fixture",
      "two-rooms-door",
      "--boxes",
      "--check",
      "--compare",
      "seed:9",
      "--shots",
      "overview",
      "--size",
      "96x72",
      "--out",
      out,
    ]);
    expect(r.code).toBe(0);
    const render = (
      JSON.parse(readFileSync(join(out, "index.json"), "utf8")) as {
        renders: Array<{ compare: { against: string; pictures: string[]; findings: { unchanged: number } } }>;
      }
    ).renders[0];
    expect(render?.compare.against).toBe("seed:9");
    expect(render?.compare.pictures).toEqual(["two-rooms-door/s2/compare-overview.png"]);
    for (const p of render?.compare.pictures ?? []) expect(existsSync(join(out, p))).toBe(true);
    expect(typeof render?.compare.findings.unchanged).toBe("number");
  });

  it("runs --jobs workers on the install this thread found, from the cache only", async () => {
    const seen: WorkerData[] = [];
    const before = lookups;
    const out = join(tmp, "jobs");
    const r = await runRender(
      [
        "3d",
        "--fixture",
        "two-rooms-door,single-room",
        "--jobs",
        "2",
        "--shots",
        "top",
        "--size",
        "32x24",
        "--out",
        out,
      ],
      { out: () => undefined, err: () => undefined },
      {
        cwd: tmp,
        appData: null,
        locate: () => {
          lookups++;
          return Promise.resolve(null);
        },
        spawnWorker: (data) => {
          seen.push(data);
          return inThread(data);
        },
      },
    );
    expect(r).toBe(0);
    // looked for once, here; each worker was handed what was found and reads the cache only
    expect(lookups).toBe(before + 1);
    expect(seen.map((d) => [d.install, d.env.coldRead, d.jobs.length])).toEqual([
      [null, false, 1],
      [null, false, 1],
    ]);
    expect(readIndex(out).renders.map((x) => x.input)).toEqual(["two-rooms-door", "single-room"]);
  });

  it("--colour true in --jobs workers: each render reports what is drawn in by-kind colour", async () => {
    const out = join(tmp, "jobs-colour");
    const seen: WorkerData[] = [];
    const r = await runRender(
      [
        "3d",
        "--fixture",
        "two-rooms-door,single-room",
        "--jobs",
        "2",
        "--colour",
        "true",
        "--shots",
        "top",
        "--size",
        "32x24",
        "--out",
        out,
      ],
      { out: () => undefined, err: () => undefined },
      {
        cwd: tmp,
        appData: null,
        locate: () => Promise.resolve(null),
        spawnWorker: (data) => {
          seen.push(data);
          return inThread(data);
        },
      },
    );
    expect(r).toBe(0);
    expect(seen.every((d) => d.argv.includes("--colour=true"))).toBe(true);
    // no install: every piece is a box, so every piece is wholly in its by-kind colour, and says so
    for (const x of readIndex(out).renders) {
      expect(x.colour?.pieces).toBe(x.instances);
      expect(x.colour?.wholeFallbackPieces).toBe(x.instances);
    }
    // the by-kind default writes no colour report at all
    expect(readIndex(join(tmp, "jobs")).renders.every((x) => x.colour === undefined)).toBe(true);
  });

  it("stops every other render thread when one fails", async () => {
    const stopped: number[] = [];
    let next = 0;
    const spawn: SpawnWorker = (data) => {
      const k = next++;
      const em = new EventEmitter();
      const w = Object.assign(em, {
        terminate: () => {
          stopped.push(k);
          return Promise.resolve(1);
        },
      }) as unknown as WorkerHandle;
      // the first thread fails at once; the others never finish on their own
      if (data.jobs[0]?.n === 0) queueMicrotask(() => em.emit("message", { kind: "error", message: "boom" }));
      return w;
    };
    const jobs = [0, 1, 2].map((n) => ({
      n,
      input: { kind: "slab" as const, name: "x", assets: [] },
      seed: undefined,
    }));
    await expect(
      runJobsInWorkers(
        jobs,
        3,
        { argv: [], env: { cwd: tmp, appData: null }, out: tmp, install: null },
        {
          out: () => undefined,
          err: () => undefined,
        },
        spawn,
      ),
    ).rejects.toThrow("boom");
    expect(stopped.sort()).toEqual([0, 1, 2]);
  });

  it("splits a batch over threads by a fixed rule", () => {
    expect(splitJobs([0, 1, 2, 3, 4], 2)).toEqual([
      [0, 2, 4],
      [1, 3],
    ]);
    expect(splitJobs([0], 4)).toEqual([[0]]);
  });

  it("refuses bad options with a usage error, before looking for TaleSpire or building anything", async () => {
    const before = lookups;
    expect((await run(["3d", "--fixture", "single-room", "--size", "big"])).code).toBe(2);
    expect((await run(["3d", "--fixture", "single-room", "--shots", "sideways"])).code).toBe(2);
    expect((await run(["3d", "--fixture", "single-room", "--eye", "1,2,3"])).code).toBe(2);
    expect((await run(["3d", "--fixture", "no-such-plan", "--boxes"])).code).toBe(2);
    expect((await run(["3d", "--fixture", "single-room", "--plan", "x.json"])).code).toBe(2);
    expect((await run(["3d", "--fixture", "single-room", "--jobs", "0"])).code).toBe(2);
    expect((await run(["3d", "--fixture", "single-room", "--compare", "nothing"])).code).toBe(2);
    expect((await run(["3d", "--fixture", "single-room", "--check-pictures", "x"])).code).toBe(2);
    expect((await run(["3d", "--fixture", "single-room", "--colour", "rainbow"])).code).toBe(2);
    expect(lookups).toBe(before);
  });

  it("without --install, looks for TaleSpire once and draws boxes when there is none", async () => {
    const before = lookups;
    const out = join(tmp, "located");
    const r = await run([
      "3d",
      "--fixture",
      "single-room",
      "--shots",
      "top",
      "--size",
      "32x24",
      "--out",
      out,
    ]);
    expect(r.code).toBe(0);
    expect(lookups).toBe(before + 1);
    expect(readIndex(out).renders[0]?.fallbacks.every((f) => f.reason === "no-install")).toBe(true);
  });
});
