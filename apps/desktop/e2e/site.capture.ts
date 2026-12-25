/**
 * The landing page's pictures (site/) and preview shots of the page itself. NOT part of `npm run test:e2e`
 * (playwright.config.ts only matches *.spec.ts); run with `npm run capture:site` from the repo root (it builds the
 * capture's own bundle first: scripts/site-capture/). One picture alone, by its test's name:
 * `npm run capture:site -w @slabyrinth/desktop -- -g "another place: ship"`.
 *
 * Same safety as the e2e specs: hidden window, throwaway settings and maps, scripted provider instead of Anthropic (no
 * network, no API cost), memory clipboard, no launch of the game. One difference: the 3D view shows the pieces' real
 * shapes, so the app reads them from this computer's TaleSpire install, read-only, as `npm run render` does. What it
 * reads stays in .cache/site-capture/ (git-ignored) and is kept between runs; the first run takes minutes.
 *
 * The maps are the ones Claude built for the page from a GM's words, each a project file in e2e/site/ with its real
 * conversation, versions and times (scripts/site-capture/build-folder.ts --page writes them). To show another build of a
 * map, put its file there and turn the camera to it. No map of a user, no community design.
 *
 * Output: site/assets/img/*.webp (their sizes are the width and height in site/index.html) and docs/renders/site-*.png
 * (page previews, git-ignored). SITE_CAPTURE_OUT=<folder> puts trial pictures there instead of in site/.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  _electron as electron,
  expect,
  test,
  type CDPSession,
  type ElectronApplication,
  type Locator,
  type Page,
} from "@playwright/test";
import { locateTaleSpire } from "@slabyrinth/core";
import { hostSteamHints, nodeReadonlyFs } from "@slabyrinth/core/cli";
import { cleanRun, invoke, newRun, unwrap, type Run } from "./helpers";
import type { ProjectSnapshot } from "../src/shared/ipc";

const repo = (p: string): string => fileURLToPath(new URL(`../../../${p}`, import.meta.url));
const mainEntry = fileURLToPath(new URL("../out-site/main/index.js", import.meta.url));
/** Kept between runs: what the app read of the game (its catalog, shapes and measures). All else in it is new per run. */
const KEPT = repo(".cache/site-capture");
const KEPT_PARTS = new Set(["catalog", "meshes", "pieces"]);
const OUT = process.env["SITE_CAPTURE_OUT"] ?? repo("site/assets/img");
const WINDOW = { width: 1440, height: 900 };
const THEMES = ["dark", "light"] as const;

// ───────────── the app ─────────────

interface Shoot {
  app: ElectronApplication;
  page: Page;
  cdp: CDPSession;
  run: Run;
}

/** The app with a script, set up as a GM's is: hidden, 2x pixels, TaleSpire found, an empty map open. */
async function open(steps: unknown[]): Promise<Shoot> {
  const install = (await locateTaleSpire(nodeReadonlyFs, hostSteamHints())).install?.installPath;
  if (install === undefined)
    throw new Error("TaleSpire isn't on this computer: the pictures need its pieces");
  expect(existsSync(mainEntry), `${mainEntry} missing: run npm run capture:site`).toBe(true);
  const run = newRun("slabyrinth-site-", steps);
  mkdirSync(KEPT, { recursive: true });
  for (const e of readdirSync(KEPT))
    if (!KEPT_PARTS.has(e)) rmSync(path.join(KEPT, e), { recursive: true, force: true, maxRetries: 10 });
  // (High: a hidden window draws a frame only when asked, so Automatic never climbs to what the card can do)
  writeFileSync(
    path.join(KEPT, "settings.json"),
    JSON.stringify({
      schema: "slabyrinth/settings@1",
      talespire: { installPath: install },
      ui: { view3dDetail: "high" },
    }),
  );
  // an empty folder in place of TaleSpire's own: the app installs and updates its add-on in the one it finds
  const symbiotes = path.join(run.dir, "Symbiotes");
  mkdirSync(symbiotes);
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  delete env["ANTHROPIC_API_KEY"];
  const app = await electron.launch({
    args: [mainEntry],
    env: {
      ...env,
      SLABYRINTH_E2E: "1",
      SLABYRINTH_USER_DATA: KEPT,
      SLABYRINTH_E2E_PROVIDER_SCRIPT: run.script,
      SLABYRINTH_E2E_PROVIDER_LOG: run.log,
      SLABYRINTH_TEST_INSTALL_DIR: install,
      SLABYRINTH_TEST_SYMBIOTES_DIR: symbiotes,
    },
    timeout: 60_000,
  });
  const page = await app.firstWindow();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-slabyrinth-ready", "true");
  const s = { app, page, cdp: await page.context().newCDPSession(page), run };
  await size(s, WINDOW);
  const setup = page.getByRole("dialog", { name: "Welcome to Slabyrinth" });
  await setup.getByLabel("Anthropic API key").fill("sk-ant-e2e-test-0000000000000000");
  await setup.getByRole("button", { name: "Check key" }).click();
  await expect(setup.getByText(/Key works/)).toBeVisible({ timeout: 15_000 });
  await setup.getByRole("button", { name: "Next" }).click();
  await expect(setup.getByText("TaleSpire found")).toBeVisible({ timeout: 60_000 });
  await setup.getByRole("button", { name: "Next" }).click();
  await setup.getByRole("button", { name: "Start mapping" }).click();
  await expect(setup).toBeHidden();
  // (the new map opens after the dialog has closed)
  await expect.poll(async () => (await invoke(page, "project:snapshot", undefined)).ok).toBe(true);
  return s;
}
/** One map's pictures: the app opened with its script, closed whatever happens. */
async function withApp(steps: unknown[], body: (s: Shoot) => Promise<void>): Promise<void> {
  const s = await open(steps);
  try {
    await body(s);
  } finally {
    await s.app.close();
    cleanRun(s.run);
  }
}
async function size(s: Shoot, w: { width: number; height: number }): Promise<void> {
  await s.page.setViewportSize(w);
  await s.cdp.send("Emulation.setDeviceMetricsOverride", { ...w, deviceScaleFactor: 2, mobile: false });
}

/** What the app's file dialogs answer from now on (scripts/site-capture/world.ts). */
async function answerDialogs(s: Shoot, files: { open?: string; saveIn?: string }): Promise<void> {
  await s.app.evaluate((_, f) => {
    Object.assign(
      (globalThis as unknown as { __slabyrinthCaptureFiles: object }).__slabyrinthCaptureFiles,
      f,
    );
  }, files);
}
/** Where the page's own maps are. */
const mapFile = (map: string): string => repo(`apps/desktop/e2e/site/${map}.slabyrinth`);
/** Opens a map: a copy of its file, since the app locks the file it opens and saves in it. */
async function openMap(s: Shoot, file: string): Promise<ProjectSnapshot> {
  const copy = path.join(s.run.dir, path.basename(file));
  copyFileSync(file, copy);
  await answerDialogs(s, { open: copy });
  const opened = unwrap(await invoke(s.page, "project:open", {}));
  if (!opened?.plan) throw new Error(`the app did not open ${file}`);
  await expect(
    s.page.getByRole("button", { name: new RegExp(`Approve plan v${String(opened.head)}`) }),
  ).toBeEnabled({ timeout: 120_000 });
  return opened;
}
// ───────────── the camera ─────────────

interface Clip {
  x: number;
  y: number;
  width: number;
  height: number;
}
async function boxOf(l: Locator): Promise<Clip> {
  const b = await l.boundingBox();
  if (!b) throw new Error(`not on screen: ${l.toString()}`);
  return b;
}
/** The largest part of `b` with this shape, in its middle. */
function middle(b: Clip, aspect: number): Clip {
  const width = Math.min(b.width, b.height * aspect);
  const height = width / aspect;
  return { x: b.x + (b.width - width) / 2, y: b.y + (b.height - height) / 2, width, height };
}

/** A picture of the window, or of `clip` of it, as WebP `width` pixels wide (Chromium encodes it: no dependency). */
async function shoot(s: Shoot, name: string, width: number, clip?: Clip): Promise<void> {
  const { page, cdp } = s;
  await page.mouse.move(0, 0); // nothing hovered
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur(); // no focus rings in frame
  });
  const { data: png } = await cdp.send("Page.captureScreenshot", {
    format: "png",
    ...(clip ? { clip: { ...clip, scale: 1 } } : {}),
  });
  const webp = await page.evaluate(
    async ([data, w]) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const outW = Math.min(w, bmp.width);
      const outH = Math.round((bmp.height * outW) / bmp.width);
      const cv = new OffscreenCanvas(outW, outH);
      const ctx = cv.getContext("2d");
      if (!ctx) throw new Error("no 2d context");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bmp, 0, 0, outW, outH);
      const blob = await cv.convertToBlob({ type: "image/webp", quality: 0.82 });
      const buf = new Uint8Array(await blob.arrayBuffer());
      let str = "";
      for (let i = 0; i < buf.length; i += 0x8000) str += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return { size: `${String(outW)}x${String(outH)}`, data: btoa(str) };
    },
    [png, width] as const,
  );
  const file = Buffer.from(webp.data, "base64");
  writeFileSync(path.join(OUT, `${name}.webp`), file);
  console.log(`${name}.webp ${webp.size}, ${String(Math.round(file.length / 1024))} KB`);
}
/** The same picture in dark and in light: `<name>-dark`, `<name>-light`. */
async function shootBoth(s: Shoot, name: string, width: number, clip?: Clip): Promise<void> {
  for (const t of THEMES) {
    await s.page.emulateMedia({ colorScheme: t });
    await expect(s.page.locator("html")).toHaveAttribute("data-theme", t);
    await s.page.waitForTimeout(800);
    await shoot(s, `${name}-${t}`, width, clip);
  }
  await s.page.emulateMedia({ colorScheme: "dark" });
}

interface View {
  target: { x: number; y: number; z: number };
  distance: number;
  bearing: number;
  elevation: number;
}
/** What the 3D tab gives a test build (View3dStage.tsx). */
interface Tab {
  __slabyrinthView3dTab?: {
    state: string;
    api: { header: { pendingDetail: number } | null; getCamera(): View; setCamera(v: View): void } | null;
  };
}

async function hideChat(page: Page): Promise<void> {
  await page.keyboard.press("Control+\\");
  await expect(page.getByRole("complementary", { name: "Chat (collapsed)" })).toBeVisible();
}
/** The 3D tab over the whole window (the chat and the list of kinds hidden), with every piece's real shape in it. */
async function open3d(page: Page): Promise<void> {
  await hideChat(page);
  await page.getByRole("tab", { name: "3D", exact: true }).click();
  const hint = page.getByRole("button", { name: "Got it" });
  await expect(hint).toBeVisible({ timeout: 120_000 });
  await hint.click();
  await everyShape(page);
  await page.getByRole("button", { name: /Collapse kinds of piece/ }).click();
}
/** Waits until the 3D view draws every piece's real shape. */
async function everyShape(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const t = (window as unknown as Tab).__slabyrinthView3dTab;
          return t?.state === "ready" ? (t.api?.header?.pendingDetail ?? -1) : -1;
        }),
      { timeout: 600_000 },
    )
    .toBe(0);
  // no box, no colour and no far part it would have to excuse
  await expect(page.getByRole("status", { name: "3D view status" })).toBeEmpty({ timeout: 60_000 });
}
/** Puts the camera where `to` says, if it says so, and gives where it stands once it is still. */
async function camera(page: Page, to?: View): Promise<View> {
  const step = (next?: View): Promise<View> =>
    page.evaluate((view) => {
      const api = (window as unknown as Tab).__slabyrinthView3dTab?.api;
      if (!api) throw new Error("no 3D view");
      if (view) api.setCamera(view);
      return api.getCamera();
    }, next);
  if (to) await step(to);
  await page.waitForTimeout(2500);
  return step();
}
/**
 * Frames the whole map, then turns the camera as asked, and gives where it stands. `near`: the part of that distance;
 * `shift`: the point looked at, moved in tiles (east, up, north).
 */
async function look(
  page: Page,
  o: { bearing: number; elevation: number; near: number; shift?: [east: number, up: number, north: number] },
): Promise<View> {
  await page.getByRole("button", { name: "Frame all" }).click();
  const { target: t, distance } = await camera(page);
  const [east, up, north] = o.shift ?? [0, 0, 0];
  return camera(page, {
    target: { x: t.x + east, y: t.y + up, z: t.z + north },
    distance: distance * o.near,
    bearing: o.bearing,
    elevation: o.elevation,
  });
}

// ───────────── the pictures ─────────────

const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
const search = {
  type: "tool_call",
  callId: "f",
  name: "find_pieces",
  input: { words: "beam", kind: "prop" },
};

test("the game's pieces are read and measured (minutes, the first time)", async () => {
  test.setTimeout(60 * 60_000);
  const steps = [search, { type: "text", text: "Found them." }].map((p) => ({
    kind: "reply",
    usage,
    parts: [p],
  }));
  await withApp(steps, async ({ page }) => {
    // (one question to the piece search, and the app measures them: it keeps what it measured)
    await page.getByLabel("Message Slabyrinth").fill("Which beams are there?");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(5000);
    await expect
      .poll(async () => unwrap(await invoke(page, "meshes:info", undefined)).extracting, {
        timeout: 55 * 60_000,
        intervals: [5000],
      })
      .toBe(false);
    console.log(unwrap(await invoke(page, "meshes:info", undefined)).message);
  });
});

/** The chat from the GM's message number `from` (1: the first) to the card of version `to`, as it stands in the app. */
async function shootChat(s: Shoot, name: string, from: number, to: number): Promise<void> {
  const { page } = s;
  await size(s, { width: WINDOW.width, height: 6000 }); // all of it on screen
  await page.waitForTimeout(1500);
  const chat = await boxOf(page.getByRole("complementary", { name: "Chat", exact: true }));
  const first = await boxOf(page.locator(".msg-user").nth(from - 1));
  const last = await boxOf(page.locator(".upd").filter({ hasText: new RegExp(`^v${String(to)}\\D`) }));
  const y = first.y - 16;
  await shootBoth(s, name, 800, { x: chat.x, y, width: chat.width, height: last.y + last.height + 11 - y });
  await size(s, WINDOW);
}

test("the carnival: the chat, the 3D view, the build", async () => {
  test.setTimeout(30 * 60_000);
  await withApp([], async (s) => {
    const { page } = s;
    const { head } = await openMap(s, mapFile("carnival"));
    await shootChat(s, "versions", 1, 2);
    await open3d(page);
    // (the top left stays empty: the page lays the request over it)
    await look(page, { bearing: 168, elevation: 15, near: 0.44, shift: [-3.5, -1, -2] });
    await shootBoth(s, "hero", 2400);
    await shoot(s, "hero-phone", 780, middle(await boxOf(page.locator(".v3stage")), 780 / 900));

    const v = `v${String(head)}`;
    await page.getByRole("button", { name: new RegExp(`Approve plan ${v}`) }).click();
    await page
      .getByRole("dialog", { name: `Approve ${v}` })
      .getByRole("button", { name: /Approve.* build/ })
      .click();
    await expect(page.getByRole("heading", { name: `Built from ${v}` })).toBeVisible({ timeout: 120_000 });
    // a smaller window: this picture stands in one column of the page, and its words should still be read
    await size(s, { width: 1040, height: 650 });
    await page.waitForTimeout(1500);
    await shootBoth(s, "build", 1600);
  });
});

test("the floor plan: the carnival with its room key", async () => {
  test.setTimeout(10 * 60_000);
  await withApp([], async (s) => {
    const { page } = s;
    await openMap(s, mapFile("carnival"));
    await hideChat(page);
    const closed = page.getByRole("button", { name: /Show room key/ });
    await expect(page.getByRole("complementary", { name: "Room key" }).or(closed)).toBeVisible();
    if (await closed.isVisible()) await closed.click();
    await page.getByRole("button", { name: "Fit level (0)" }).click();
    // closer, so that the names show: from the tents in the north to the ticket booth in the south
    const map = await boxOf(page.getByRole("application", { name: /^Map of / }));
    await page.mouse.move(map.x + map.width * 0.5, map.y + map.height * 0.46);
    await page.mouse.wheel(0, -190);
    await page.waitForTimeout(800);
    await shootBoth(s, "plan", 2000);
    // (a phone gets the square from the map's west edge: the tents, the wheel and the stalls)
    const square = { x: map.x + map.width * 0.124, y: map.y, width: map.height, height: map.height };
    await shootBoth(s, "plan-phone", 780, square);
  });
});

/** The version before the GM's second message; the map as it stands (v20) is the one after it. */
const BEFORE_THE_CHANGE = 14;

test("a change: the message that asks for it, the map before and after", async () => {
  test.setTimeout(30 * 60_000);
  await withApp([], async (s) => {
    const { page } = s;
    await openMap(s, mapFile("carnival"));
    await shootChat(s, "change", 2, BEFORE_THE_CHANGE + 1);
    await open3d(page);
    const from = await look(page, { bearing: 150, elevation: 18, near: 0.42 });
    await shootPlace(s, "change-after", 1400, 16 / 9);
    // the app goes back to the old version, and the camera stands where it stood: the ground is in the same place
    const { head } = unwrap(await invoke(page, "plan:restore", { version: BEFORE_THE_CHANGE }));
    await expect(page.locator(".v3tools__what")).toHaveText(`v${String(head)} as TaleSpire will get it`);
    await everyShape(page);
    await camera(page, from);
    await shootPlace(s, "change-before", 1400, 16 / 9);
  });
});

interface Place {
  map: string;
  level?: string;
  picture: string;
  width: number;
  height: number;
  view: Parameters<typeof look>[1];
}

// (the ship has the page's large slot, the others the small ones)
const PLACES: Place[] = [
  {
    map: "ship",
    picture: "place-ship",
    width: 1600,
    height: 1100,
    view: { bearing: 137, elevation: 15, near: 0.505, shift: [4, -1.3, 3.2] },
  },
  {
    map: "dungeon",
    // (its tab hides the level above, the keep)
    level: "Crypt and cells",
    picture: "place-dungeon",
    width: 1200,
    height: 750,
    view: { bearing: 215, elevation: 54, near: 0.35, shift: [-3.5, -4, 5.5] },
  },
  {
    map: "christmas-market",
    picture: "place-market",
    width: 1200,
    height: 750,
    view: { bearing: 205, elevation: 26, near: 0.55, shift: [-1.5, -3.5, -2] },
  },
];

for (const { map, level, picture, width, height, view } of PLACES)
  test(`another place: ${map}`, async () => {
    test.setTimeout(30 * 60_000);
    await withApp([], async (s) => {
      await openMap(s, mapFile(map));
      await open3d(s.page);
      if (level !== undefined) await s.page.getByRole("tab", { name: level }).click();
      await look(s.page, view);
      await shootPlace(s, picture, width, width / height);
    });
  });

/**
 * A build folder (scripts/site-capture/build-folder.ts), named by SLABYRINTH_BUILD_FOLDER: its project file opened in
 * the app, every level's floor plan exported beside it by the app (map.png, or map-<level>.png), and the slabs the app
 * then copies compared with the folder's own.
 */
test("a build folder: its floor plan, and its slabs from the app", async () => {
  const folder = process.env["SLABYRINTH_BUILD_FOLDER"];
  test.skip(folder === undefined, "SLABYRINTH_BUILD_FOLDER names no folder");
  if (folder === undefined) return;
  test.setTimeout(10 * 60_000);
  const name = path.basename(folder);
  const slabs = readdirSync(folder)
    .filter((f) => /^slab-\d+-of-\d+\.txt$/.test(f))
    .sort((a, b) => Number(a.split("-")[1]) - Number(b.split("-")[1]))
    .map((f) => readFileSync(path.join(folder, f), "utf8").trim());
  await withApp([], async (s) => {
    const { page, run } = s;
    const { plan } = await openMap(s, path.join(folder, `${name}.slabyrinth`));
    const levels = plan?.levels ?? [];

    await answerDialogs(s, { saveIn: run.dir });
    await page.getByRole("button", { name: "Export PNG" }).click();
    const png = page.getByRole("dialog", { name: "Export PNG" });
    if (levels.length > 1) await png.getByRole("radio", { name: "All levels" }).click();
    await png.getByLabel("Pixels per square").selectOption("50");
    await png.getByRole("button", { name: "Export…" }).click();
    await expect(png).toBeHidden({ timeout: 60_000 });
    const made = readdirSync(run.dir).filter((f) => f.endsWith(".png"));
    expect(made).toHaveLength(levels.length);
    for (const f of made) {
      const level = levels.find((l) => f.endsWith(`-${l.id}.png`));
      copyFileSync(path.join(run.dir, f), path.join(folder, level ? `map-${level.id}.png` : "map.png"));
    }

    const built = unwrap(await invoke(page, "compile:run", {}));
    expect(built.chunks.map((c) => c.slab)).toEqual(slabs);
    console.log(
      `${name}: ${String(made.length)} floor plan(s); the app builds the folder's ${String(slabs.length)} slab(s)`,
    );
  });
});

/** The 3D view alone, above its buttons. (Its ground is dark in both themes, so one picture does for both.) */
async function shootPlace(s: Shoot, name: string, width: number, aspect: number): Promise<void> {
  const b = await boxOf(s.page.locator(".v3stage"));
  await shoot(s, name, width, middle({ ...b, height: b.height - 64 }, aspect));
}

// ───────────── the page itself ─────────────

const PREVIEW_MAIN = `
import { app, BrowserWindow } from "electron";
app.whenReady().then(() => {
  const w = new BrowserWindow({ show: false, width: 1440, height: 900, webPreferences: { sandbox: true, javascript: true } });
  void w.loadURL(process.env.SITE_URL);
});
`;

test("landing page previews", async () => {
  test.setTimeout(120_000);
  const dir = mkdtempSync(path.join(os.tmpdir(), "slabyrinth-site-preview-"));
  const main = path.join(dir, "main.mjs");
  writeFileSync(main, PREVIEW_MAIN);
  const app = await electron.launch({
    args: [main],
    env: { ...process.env, SITE_URL: pathToFileURL(repo("site/index.html")).href },
    timeout: 30_000,
  });
  try {
    const page = await app.firstWindow();
    await page.waitForLoadState("load");
    for (const [label, size] of [
      ["phone", { width: 390, height: 844 }],
      ["800", { width: 800, height: 1100 }],
      ["1280", { width: 1280, height: 800 }],
      ["1920", { width: 1920, height: 1080 }],
    ] as const) {
      for (const scheme of THEMES) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(size);
        await page.evaluate(() => document.fonts.ready);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `${label}-${scheme} horizontal overflow`).toBeLessThanOrEqual(0);
        // what a visitor sees first
        await page.screenshot({
          path: repo(`docs/renders/site-${label}-${scheme}-top.png`),
          animations: "disabled",
        });
        // fullPage repeats the first viewport in Electron: make the viewport as tall as the page instead.
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        await page.setViewportSize({ width: size.width, height });
        await page.waitForFunction(() =>
          Array.from(document.images).every(
            (i) => i.complete || i.closest("picture, a")?.checkVisibility() === false,
          ),
        );
        // the width and height the page gives each picture keep its place while it loads: they must be its own shape
        const wrong = await page.evaluate(() =>
          Array.from(document.images)
            .filter((i) => i.checkVisibility())
            .filter((i) => {
              const sources = Array.from(i.closest("picture")?.querySelectorAll("source") ?? []);
              const told = sources.find((x) => i.currentSrc.endsWith(x.srcset)) ?? i;
              const shape = Number(told.getAttribute("width")) / Number(told.getAttribute("height"));
              return !(Math.abs(shape / (i.naturalWidth / i.naturalHeight) - 1) < 0.005);
            })
            .map((i) => `${i.currentSrc} is ${String(i.naturalWidth)}x${String(i.naturalHeight)}`),
        );
        expect(wrong, `${label}-${scheme}: pictures of another shape than the page says`).toEqual([]);
        await page.screenshot({
          path: repo(`docs/renders/site-${label}-${scheme}.png`),
          animations: "disabled",
        });
      }
    }
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
