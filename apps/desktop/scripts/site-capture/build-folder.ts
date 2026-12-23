/**
 * What is kept of a map made in the model's seat (scripts/seat), beside its plan.json and slab-<n>-of-<m>.txt:
 *
 *   npx tsx apps/desktop/scripts/site-capture/build-folder.ts <folder> --session <seat session> [--model <id>] [--seen <bearing>]
 *                                                              [--page [--record <versions>]]
 *
 *  - <folder name>.slabyrinth: the map as the app would have saved it, with the whole conversation and every version.
 *    The app's own engine runs the session's log again (as the seat does for each of its commands), at the times it
 *    really happened, on a project made by the app's own newProjectFile;
 *  - how-to-paste.txt: core's paste instructions for this build, the water, and where the 3D pictures are taken from.
 *
 * With --page, also what the landing page's pictures need of it, committed in e2e/site/:
 *  - <name>.json, its plan, for a picture of the map alone;
 *  - <name>.slabyrinth, the project without what the tools answered Claude (long lists of the game's pieces), for a
 *    picture with the chat: the messages, the versions and their times are the session's;
 *  - with --record <n>: <name>-session.json, the session's steps up to version n, to be played at their own pace.
 *
 * The project file is then read back with the app's own parseProject and built: its slabs must be the folder's own, to
 * the letter. The floor plan (map.png) comes from the app itself: e2e/site.capture.ts, "a build folder".
 *
 * The session is copied first and never written to. The catalog and the measured pieces are the site capture's
 * (.cache/site-capture, which `npm run capture:site` makes), not the ones the session names.
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { reconstruct } from "@slabyrinth/core/history";
import { planRules } from "@slabyrinth/core/resolve";
import type { ExportBundle, MapPlan } from "@slabyrinth/core";
import { createCoreCompileBackend } from "../../src/main/ports/compile";
import { newProjectFile, parseProject, serializeProject } from "../../src/main/services/projectFile";
import type { ProjectFile } from "../../src/shared/project";
import { readCatalog } from "../seat/host";
import { applyEvent, newSeat, type Seat } from "../seat/seatEngine";
import { Session, readJson, type SeatEvent, type SessionConfig } from "../seat/session";

const repo = (p: string): string => fileURLToPath(new URL(`../../../../${p}`, import.meta.url));
const CAPTURE = repo(".cache/site-capture");
const APP_VERSION = (readJson(repo("apps/desktop/package.json")) as { version: string }).version;

/** The session played again in the app's engine, on a map of that name, each step when it was really made. */
async function play(dir: string, name: string, model: string | undefined): Promise<Seat> {
  const logged = Session.open(dir);
  const config: SessionConfig = {
    ...logged.config,
    catalogPath: join(CAPTURE, "catalog", "catalog.json"),
    meshCacheDir: join(CAPTURE, "meshes"),
    selection: { ...logged.config.selection, ...(model !== undefined ? { modelId: model } : {}) },
  };
  const session = new Session(dir, config, logged.events);
  const seat = await newSeat({ config, catalog: readCatalog(config.catalogPath ?? ""), session });
  seat.host.project = {
    ...newProjectFile({
      name,
      selection: config.selection,
      appVersion: APP_VERSION,
      conversation: seat.engine.conversationDefaults(config.selection),
    }),
    createdAt: config.createdAt,
  };
  let began = 0;
  for (const e of session.events) {
    if (e.kind !== "step") began = e.realAt;
    await applyEvent(seat, e, e.realAt);
    keepTimes(seat, e.realAt, began);
  }
  return seat;
}

/** The versions and replies of the step just played, as old and as long as in the session (the engine took its clock's). */
const timed = new Set<object>();
function keepTimes(seat: Seat, at: number, began: number): void {
  const project = seat.host.getProject();
  for (const v of project?.history.versions ?? [])
    if (!timed.has(v)) {
      v.createdAt = new Date(at).toISOString();
      timed.add(v);
    }
  for (const m of Object.values(seat.host.conv().meta))
    if (!timed.has(m)) {
      m.durationMs = at - began;
      timed.add(m);
    }
}

/** What the app holds after opening this file: its head plan, which must be the one its versions lead to. */
function opened(bytes: Buffer, seat: Seat): { project: ProjectFile; plan: MapPlan } {
  const r = parseProject(bytes, () => null);
  if (!r.ok) throw new Error(`the app would not open the project file: ${r.message}`);
  const { plan, history } = r.project;
  const head = reconstruct(history, history.head, planRules(seat.host.getBuildPalettes()));
  if (plan === null || !head.ok || !isDeepStrictEqual(head.plan, plan))
    throw new Error("the project file's plan is not the one its versions lead to");
  return { project: r.project, plan };
}

const SIDES = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];

/** The slabs of one map share a box, so the same cell under the cursor puts every one where it belongs. */
function severalPastes(files: string[], bundle: ExportBundle): string[] {
  const a = bundle.pasteAnchor;
  if (!a) return ["", bundle.instructions.replaceAll("**", "").trim()];
  const parts = bundle.chunks.map((c, i) => `${files[i] ?? c.id} (${c.label.toLowerCase()})`);
  return [
    `4. Do the same with ${files.length === 2 ? "the other file" : "the other files, in order"}, with the cursor on exactly the same cell and the camera not moved.`,
    `5. At the end, delete the two thin pillars outside the map.`,
    "",
    `Order: ${parts.join(", then ")}.`,
    `Where to click: one bare cell ${a.side} of the middle of the map, with ${String(a.clearanceCells)} empty cells between it and the map's ${a.side} edge. The map appears on the far side of the cursor, not under it.`,
    `How they line up: every file carries the same two pillars, one beyond the north-east corner of the map and one far out to the ${a.side}-west (${String(a.farMarkerCells)} empty cells from the map, so leave room there). Pasted right, the pillars land exactly on the ones already there.`,
  ];
}

function howToPaste(title: string, files: string[], bundle: ExportBundle, seen: number | null): string {
  const water = bundle.waterLevels ?? [];
  return [
    title,
    "",
    `1. Open ${files[0] ?? ""} and copy all of its text (Ctrl+A, Ctrl+C).`,
    "2. In TaleSpire, on an empty board, switch to build mode and press Ctrl+V. The map follows your cursor.",
    "3. Press and hold the left mouse button to place it, then right-click to let go.",
    ...(files.length === 1 ? [] : severalPastes(files, bundle)),
    ...(water.length === 0
      ? []
      : [
          "",
          "Water: TaleSpire has one water level for the whole board, and a slab cannot carry it. Set it by hand after pasting:",
          ...water.map(
            (w) =>
              `  ${String(w.aboveBase)} tiles (${String(w.aboveBase * 5)} ft) above the bottom of the map${w.min === w.max ? "" : ` (anything from ${String(w.min)} to ${String(w.max)} works)`}. Pasted on the board's ground, that is a water level of ${String(w.aboveBase)}.`,
          ),
          // (the map's own label counts from the level's floor, and a ship's hold lies below that)
          "  If the note on map.png says another number, go by this one.",
        ]),
    ...(seen === null
      ? []
      : [
          "",
          `Camera, to match the 3D pictures: stand to the ${SIDES[Math.round(seen / 45) % 8] ?? ""} of the map (compass bearing ${String(seen)}, north is the top of map.png) and look back at its middle, a little from above.`,
        ]),
    "",
  ].join("\n");
}

/** The project as the chat shows it: what the tools answered Claude is on no screen, and much of it is the game's. */
function forThePage(p: ProjectFile): ProjectFile {
  const page = structuredClone(p);
  for (const c of page.conversations)
    for (const i of c.items)
      if (i.type === "tool_results")
        for (const r of i.results) r.content = [{ type: "text", text: "(left out of this copy)" }];
  return page;
}

/** The steps of the first message up to the one that made version `versions`, and what Claude was at after it. */
function recorded(events: readonly SeatEvent[], project: ProjectFile, versions: number): unknown {
  const at = Date.parse(project.history.versions.find((v) => v.number === versions)?.createdAt ?? "");
  const steps = events.flatMap((e, i) =>
    e.kind === "step"
      ? [{ at: e.realAt, seconds: (e.realAt - (events[i - 1]?.realAt ?? 0)) / 1000, ...e.step }]
      : [],
  );
  const last = steps.findIndex((s) => s.at === at);
  const next = steps[last + 1];
  const became = project.history.versions.find((v) => Date.parse(v.createdAt) === next?.at);
  const first = events[0];
  const second = events.findIndex((e, i) => i > 0 && e.kind !== "step");
  if (
    last < 0 ||
    !next ||
    !became ||
    first?.kind !== "gm" ||
    (second > 0 && (events[second]?.realAt ?? 0) < next.at)
  )
    throw new Error(`version ${String(versions)} is not followed by another one in the first message's turn`);
  return {
    ask: first.text,
    seed: project.plan?.seed,
    versions: project.history.versions.filter((v) => Date.parse(v.createdAt) <= at).length,
    next: { words: became.summary, seconds: next.seconds },
    steps: steps
      .slice(0, last + 1)
      .map(({ seconds, say, calls }) => ({ seconds, ...(say ? { say } : {}), calls })),
  };
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      session: { type: "string" },
      model: { type: "string" },
      seen: { type: "string" },
      page: { type: "boolean" },
      record: { type: "string" },
    },
  });
  const cwd = process.env["INIT_CWD"] ?? process.cwd();
  if (positionals[0] === undefined || values.session === undefined)
    throw new Error(
      "usage: build-folder.ts <folder> --session <seat session> [--model <id>] [--seen <bearing>] [--page [--record <versions>]]",
    );
  const folder = resolve(cwd, positionals[0]);
  const name = basename(folder);
  const files = readdirSync(folder)
    .filter((f) => /^slab-\d+-of-\d+\.txt$/.test(f))
    .sort((a, b) => Number(a.split("-")[1]) - Number(b.split("-")[1]));
  if (files.length === 0) throw new Error(`no slab-<n>-of-<m>.txt in ${folder}`);
  const wanted = readJson(join(folder, "plan.json"));

  const copy = mkdtempSync(join(tmpdir(), "slabyrinth-session-"));
  let seat: Seat | null = null;
  try {
    const from = resolve(cwd, values.session);
    for (const part of ["session.json", "log.jsonl", "cache"])
      if (existsSync(join(from, part))) cpSync(join(from, part), join(copy, part), { recursive: true });
    seat = await play(copy, name, values.model);
    const made = seat.host.getProject();
    if (!made?.plan) throw new Error("the session has no plan");
    if (!isDeepStrictEqual(JSON.parse(JSON.stringify(made.plan)), wanted))
      throw new Error("the session played again gives another plan than the folder's plan.json");

    const last = Session.open(copy).events.at(-1)?.realAt ?? Date.now();
    const file = join(folder, `${name}.slabyrinth`);
    writeFileSync(file, serializeProject({ ...made, updatedAt: new Date(last).toISOString() }));

    const { project, plan } = opened(readFileSync(file), seat);
    const bundle = createCoreCompileBackend().compile(seat.host.compileInput(plan), () => undefined);
    const slabs = files.map((f) => readFileSync(join(folder, f), "utf8").trim());
    if (
      !isDeepStrictEqual(
        bundle.chunks.map((c) => c.slab),
        slabs,
      )
    )
      throw new Error("the project file builds other slabs than the folder's");

    const seen = values.seen === undefined ? null : Number(values.seen);
    writeFileSync(join(folder, "how-to-paste.txt"), howToPaste(plan.title, files, bundle, seen));
    if (values.page === true) {
      const page = (ending: string): string => repo(`apps/desktop/e2e/site/${name}${ending}`);
      const small = gzipSync(serializeProject(forThePage(project)));
      opened(small, seat);
      writeFileSync(page(".slabyrinth"), small);
      writeFileSync(page(".json"), `${JSON.stringify(plan, null, 2)}\n`);
      if (values.record !== undefined)
        writeFileSync(
          page("-session.json"),
          `${JSON.stringify(recorded(Session.open(copy).events, project, Number(values.record)), null, 2)}\n`,
        );
    }
    const conv = project.conversations[0];
    console.log(
      `${file}: ${String(Math.round(readFileSync(file).length / 1024))} KB, ${String(project.history.versions.length)} versions, ${String(conv?.items.filter((i) => i.type === "user").length ?? 0)} messages of the GM, ${conv?.selection.modelId ?? "?"}; ${String(slabs.length)} slab(s), the same as the folder's`,
    );
    console.log(readFileSync(join(folder, "how-to-paste.txt"), "utf8"));
  } finally {
    seat?.host.dispose();
    rmSync(copy, { recursive: true, force: true, maxRetries: 10 });
  }
}

await main();
