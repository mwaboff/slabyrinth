/**
 * `render facts`: the facts pass over the whole catalog, for development: every piece of the TaleSpire install's catalog
 * measured from its mesh (scene3d measurePiece: drawn box, ends, slope, outline, shape class, colour family, front, the
 * coarse shape probe), each once, and every family's kits (scene3d kitFacts), family by family so a family's surface
 * samples are released before the next is read, written to the repository's git-ignored `.cache/pieces/`
 * (facts.json, shapes.bin, kits.json). It is what the app keeps in its own data folder; nothing whole-catalog is ever
 * written into the repository (the committed tables, for the bundled palettes' pieces and kits only, are `render
 * rests`'s). The report says how many readings changed since the last run, the time and the peak memory.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  JOINT_SHAPES,
  decodeFactsFile,
  encodeFactsFile,
  encodeKitsFile,
  encodeProbes,
  membersKey,
  type KitFactsEntry,
  type PieceFactsEntry,
  type ShapeProbe,
} from "@slabyrinth/scene3d";
import { flag, type Args } from "./args";
import { REPO_ROOT } from "./inputs";
import { familiesOf, measureFamily } from "./kits";
import { openMeshes } from "./meshes";
import type { Io, RenderEnv } from "./render3d";

export const USAGE_FACTS = `usage: npm run render -- facts [--install <folder>] [--folder <kit folder>]
  measures every piece of the TaleSpire install's catalog (read-only) from its mesh: drawn box, ends, slope, outline,
  shape class, colour family, front and the coarse shape probe, and every family's kits (the measured fit test), and
  writes .cache/pieces/facts.json, shapes.bin and kits.json (git-ignored: nothing whole-catalog is committed).
  --folder measures one kit folder only.`;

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
  let before: Record<string, PieceFactsEntry> = {};
  try {
    before = decodeFactsFile(readFileSync(join(dir, "facts.json"), "utf8"));
  } catch {
    // no cache yet
  }
  const facts: Record<string, PieceFactsEntry> = only === undefined ? {} : { ...before };
  const probes = new Map<string, { key: string; probe: ShapeProbe }>();
  const kits: Record<string, KitFactsEntry> = {};
  let changed = 0;
  let pieces = 0;
  let unread = 0;
  let ms = 0;
  let kitCount = 0;
  let withJoints = 0;
  let none = 0;
  let peak = process.memoryUsage().rss;
  for (const [name, assets] of familiesOf(meshes.catalog.assets)) {
    if (only !== undefined && name !== only) continue;
    const t = performance.now();
    const family = await measureFamily(name, assets, meshes.source);
    ms += performance.now() - t;
    peak = Math.max(peak, process.memoryUsage().rss);
    unread += assets.length - family.members.length;
    for (const m of family.members) {
      const id = m.asset.uuid;
      if (before[id]?.key !== m.reading.key) changed++;
      facts[id] = { key: m.reading.key, mesh: m.reading.mesh, shape: m.reading.shape };
      probes.set(id, { key: m.reading.key, probe: m.reading.probe });
    }
    pieces += family.members.length;
    kits[name] = {
      members: membersKey(family.members.map((m) => ({ id: m.asset.uuid, key: m.reading.key }))),
      kits: family.kits,
    };
    for (const k of family.kits) {
      kitCount++;
      const shapes = JOINT_SHAPES.filter((s) => k.surfaces[s].length > 0);
      if (shapes.some((s) => k.joints[s].length > 0)) withJoints++;
      none += shapes.filter((s) => k.joints[s].length === 0).length;
    }
  }
  mkdirSync(dir, { recursive: true });
  const text = encodeFactsFile(facts);
  const bin = encodeProbes(probes);
  const kitText = encodeKitsFile(kits);
  writeFileSync(join(dir, "facts.json"), text);
  writeFileSync(join(dir, "shapes.bin"), bin);
  writeFileSync(join(dir, "kits.json"), kitText);
  const kb = (n: number): string => `${String(Math.round(n / 1024))} KB`;
  io.out(
    `facts: ${String(pieces)} pieces (${String(changed)} new or changed readings, ${String(unread)} unread), ${String(Object.keys(kits).length)} families holding ${String(kitCount)} kits (${String(withJoints)} with joint pieces, ${String(none)} joint shapes with none) in ${String(Math.round(ms))} ms (${(pieces > 0 ? ms / pieces : 0).toFixed(1)} ms a piece: its mesh from the cache, its facts and its share of the kit tables), peak memory ${String(Math.round(peak / 1048576))} MB; facts.json ${kb(text.length)}, shapes.bin ${kb(bin.length)}, kits.json ${kb(kitText.length)} in ${dir}`,
  );
  return 0;
}
