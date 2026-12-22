/**
 * The 2D preview, the agent and the build resolve a plan against the same palettes, so what the GM and the model see
 * is what gets built: a generator-4
 * plan with a user palette that changes its layout gives one resolved hash through each entry point.
 *  - build: the compile worker's backend (ports/compile.ts), from the raw user palette files;
 *  - agent: the executor's resolve port with the palettes the engine puts in every tool context
 *    (EngineHost.getBuildPalettes, which app.ts wires to services/buildPalettes.ts);
 *  - preview: the renderer's resolve step (shared/resolveCore.ts) on the palettes data main sends over IPC.
 */
import { describe, expect, it } from "vitest";
import { defaultExecutorPorts } from "@slabyrinth/core/agent";
import type { AssetCatalog, CatalogAsset, Palette } from "@slabyrinth/core/contracts/compiler";
import { bundledPalettes } from "@slabyrinth/core/palette";
import { resolvePlan } from "@slabyrinth/core/resolve";
import { slabCodec } from "@slabyrinth/core/slab";
import { boxMeshSource } from "@slabyrinth/scene3d";
import { loadPlan } from "../../../../packages/core/test/fixtures";
import {
  OWN_ASSETS,
  TWINS,
  TWIN_ASSETS,
  isTwin,
  withTwins,
} from "../../../../packages/core/test/fixtures/relatives";
import { NO_STALL_CANOPY } from "../../../../packages/core/test/fixtures/userPalettes";
import { compute, palettesFromData } from "../shared/resolveCore";
import { sceneOfPlan } from "../shared/view3dScene";
import { createCoreCompileBackend, type CompileInput } from "./ports/compile";
import { BuildPalettes } from "./services/buildPalettes";

describe("one plan, one map: preview, agent and build resolve alike", () => {
  const plan = loadPlan("stall-lineup-v1");
  const userPalettes = [NO_STALL_CANOPY];
  const effective: Palette[] = [];
  const buildPalettes = new BuildPalettes({
    palettes: {
      palettes: () => effective,
      compileInputs: () => ({
        palettes: effective,
        userPalettes,
        orientation: null,
        orientationOverride: null,
      }),
    },
    catalog: { current: () => null },
  });

  const input: CompileInput = {
    plan,
    options: {},
    palettes: effective,
    userPalettes,
    orientation: null,
    orientationOverride: null,
    availability: null,
  };
  const build = createCoreCompileBackend().compile(input, () => undefined).resolvedHash;

  it("the user palette changes the generator-4 layout (so the test can tell the palettes apart)", () => {
    expect(plan.generator).toBe(4);
    expect(build).not.toBe("");
    expect(build).not.toBe(resolvePlan(plan, bundledPalettes()).hash);
  });

  it("the agent resolves the plan the build compiles", () => {
    const agent = defaultExecutorPorts.resolvePlan?.(plan, buildPalettes.current(), 0);
    expect(agent?.hash).toBe(build);
  });

  it("the preview resolves the plan the build compiles, from the palettes data sent over IPC", () => {
    const data = structuredClone(buildPalettes.data());
    const options = {
      grid: true,
      roomNumbers: true,
      roomNames: true,
      furniture: true,
      gmLayer: true,
      legend: false,
    };
    const preview = compute({ id: 1, plan, version: 0, options }, palettesFromData(data));
    expect(preview.resolved.hash).toBe(build);
  });
});

/**
 * Generator 9: a plan that remembers pieces of the GM's install (MapPlan.relatives) shows the same map everywhere: the
 * preview, the agent, the estimate, the 3D view and the slab, on a PC whose game has the pieces, on one whose game
 * lacks them and on one without a scan. (Core's own ways, the checks and the review among them:
 * packages/core/test/unit/palette/relatives.test.ts.)
 */
describe("one plan that remembers pieces, one map", () => {
  const plan = withTwins(loadPlan("stated-character-v1", { generator: 9 }));
  const listed = (assets: CatalogAsset[]): AssetCatalog => ({ assets }) as unknown as AssetCatalog;

  it.each([
    ["without a scanned catalog", null, true],
    ["with the pieces in the game", listed([...OWN_ASSETS, ...TWIN_ASSETS]), true],
    ["with a game that lacks them", listed(OWN_ASSETS), false],
  ] as const)("%s", async (_, catalog, there) => {
    const effective: Palette[] = [];
    const inputs = { palettes: effective, userPalettes: [], orientation: null, orientationOverride: null };
    const buildPalettes = new BuildPalettes({
      palettes: { palettes: () => effective, compileInputs: () => inputs },
      catalog: { current: () => catalog },
    });
    const backend = createCoreCompileBackend();
    const input: CompileInput = { plan, options: {}, ...inputs, availability: catalog?.assets ?? null };
    const bundle = backend.compile(input, () => undefined);
    const twins = new Set(
      bundle.chunks.flatMap((c) => slabCodec.decode(c.slab).assets.map((a) => a.uuid)).filter(isTwin),
    );
    expect(twins.size > 0).toBe(there);

    const agent = defaultExecutorPorts.resolvePlan?.(plan, buildPalettes.current(), 0);
    expect(agent?.hash).toBe(bundle.resolvedHash);
    const sent = palettesFromData(structuredClone(buildPalettes.data()));
    expect(resolvePlan(plan, sent).hash).toBe(bundle.resolvedHash);
    expect(backend.estimate(input).totalAssets).toBe(bundle.stats.totalAssets);

    const { scene } = await sceneOfPlan(plan, buildPalettes.current(), catalog, boxMeshSource("no-install"));
    const drawn = scene.instances.filter((i) => isTwin(i.uuid));
    expect(new Set(drawn.map((i) => i.uuid))).toEqual(twins);
    // by their own names and sizes, also where no catalog knows them
    for (const i of drawn) expect(i.name).toBe(TWINS[i.uuid]?.name);
  });
});
