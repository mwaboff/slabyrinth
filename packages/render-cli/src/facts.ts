/**
 * `render facts`: the facts pass over the whole catalog, for development: every piece of the TaleSpire install's catalog
 * measured from its mesh (scene3d measurePiece: drawn box, ends, slope, outline, shape class, colour family, front, the
 * coarse shape probe), written to the repository's git-ignored `.cache/pieces/` (facts.json, shapes.bin). It is what
 * the app keeps in its own data folder; nothing whole-catalog is ever written into the repository (the committed
 * tables, for the bundled palettes' pieces only, are `render rests`'s). Every piece is measured each run (about 5 ms a
 * piece once its mesh is cached); the report says how many meshes changed since the last run.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  decodeFactsFile,
  encodeFactsFile,
  encodeProbes,
  measurePiece,
  meshIdentity,
  type PieceFactsEntry,
  type ShapeProbe,
} from "@slabyrinth/scene3d";
import { flag, type Args } from "./args";
import { REPO_ROOT } from "./inputs";
import { openMeshes } from "./meshes";
import type { Io, RenderEnv } from "./render3d";

export const USAGE_FACTS = `usage: npm run render -- facts [--install <folder>] [--folder <kit folder>]
  measures every piece of the TaleSpire install's catalog (read-only) from its mesh: drawn box, ends, slope, outline,
  shape class, colour family, front and the coarse shape probe, and writes .cache/pieces/facts.json and shapes.bin
  (git-ignored: nothing whole-catalog is committed). --folder measures one kit folder only.`;

export const PIECES_CACHE_DIR = join(REPO_ROOT, ".cache", "pieces");

export async function renderFacts(a: Args, io: Io, env: RenderEnv, dir = PIECES_CACHE_DIR): Promise<number> {
  const meshes = await openMeshes({
    boxes: false,
    installFlag: flag(a, "install"),
    appData: null,
    ...(env.locate ? { locate: env.locate } : {}),
    colour: true,
    log: (s) => {
      io.err(s);
    },
  });
  if (!meshes.install || !meshes.catalog) {
    io.err(`facts: ${meshes.note} Nothing was measured.`);
    return 1;
  }
  const only = flag(a, "folder");
  const assets = meshes.catalog.assets.filter(
    (c) => !c.deprecated && (only === undefined || c.folder === only),
  );
  let before: Record<string, PieceFactsEntry> = {};
  try {
    before = decodeFactsFile(readFileSync(join(dir, "facts.json"), "utf8"));
  } catch {
    // no cache yet
  }
  const looked = await meshes.source.load(assets.map((c) => c.uuid));
  const facts: Record<string, PieceFactsEntry> = only === undefined ? {} : { ...before };
  const probes = new Map<string, { mesh: string; probe: ShapeProbe }>();
  let measured = 0;
  let kept = 0;
  let unread = 0;
  let ms = 0;
  for (const c of assets) {
    const m = looked.get(c.uuid);
    if (m?.kind !== "mesh") {
      unread++;
      continue;
    }
    const id = meshIdentity(m.mesh);
    const had = before[c.uuid];
    const t = performance.now();
    const reading = measurePiece(m.mesh, m.geom ?? c);
    ms += performance.now() - t;
    if (!reading) {
      unread++;
      continue;
    }
    if (had?.mesh === id) kept++;
    else measured++;
    facts[c.uuid] = { mesh: id, shape: reading.shape };
    probes.set(c.uuid, { mesh: id, probe: reading.probe });
  }
  mkdirSync(dir, { recursive: true });
  const text = encodeFactsFile(facts);
  const bin = encodeProbes(probes);
  writeFileSync(join(dir, "facts.json"), text);
  writeFileSync(join(dir, "shapes.bin"), bin);
  const n = measured + kept;
  io.out(
    `facts: ${String(n)} pieces (${String(measured)} new or changed, ${String(kept)} unchanged, ${String(unread)} unread) in ${String(Math.round(ms))} ms (${(n > 0 ? ms / n : 0).toFixed(1)} ms a piece); facts.json ${String(Math.round(text.length / 1024))} KB, shapes.bin ${String(Math.round(bin.length / 1024))} KB in ${dir}`,
  );
  return 0;
}
