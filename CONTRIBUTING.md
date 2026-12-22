# Contributing

Read `docs/decisions.md` first, then `docs/architecture.md`. Where they disagree, `decisions.md` wins. `CLAUDE.md`
holds the working rules for everyone, people and coding agents alike: the checks to run, what is frozen, what never to
do, and the checklist for adding a new kind of thing.

## Package layout

| Path                                     | What it is                                                                                                                                                                                                                         |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core`                          | Pure TypeScript: contracts, plan model and ops, history, resolver and generators, text views, display list, palettes, compiler, slab codec, catalog readers, agent tools and prompt, CLI (`src/cli`, the only place with `node:*`) |
| `packages/render-canvas`                 | `drawDisplayList` (Canvas 2D), shared by the map view and PNG export                                                                                                                                                               |
| `apps/desktop/src/main`                  | Electron main: services, IPC, compile worker, the conversation engine and providers (`agent/`)                                                                                                                                     |
| `apps/desktop/src/preload`, `src/shared` | The `window.slabyrinth` bridge and the IPC/project contract copies                                                                                                                                                                 |
| `apps/desktop/src/renderer`              | React UI                                                                                                                                                                                                                           |
| `packages/scene3d`                       | Pure TypeScript: the 3D scene of a build or slab, the game-mesh readers (over bytes), the mesh-source port and cache format, the software renderer and PNG, shot rules                                                             |
| `packages/render-cli`                    | The developer render command (Node): reads the TaleSpire install read-only, caches meshes in `.cache/meshes/`                                                                                                                      |

Each package's public API goes through its folder's `index.ts`; `packages/core/src/index.ts` re-exports it.
Shared test fixtures live in `packages/core/test/fixtures/`.

## Contracts

`docs/contracts/*.ts` are the normative types. The copies are:

- `packages/core/src/contracts/{plan,ops,resolved,compiler}.ts`
- `packages/core/src/agent/toolContract.ts` (copy of `tools.ts`: the tool interface; the model-facing tool definitions are versioned code in `agent/tools.ts`)
- `apps/desktop/src/shared/{ipc,project}.ts`
- `apps/desktop/src/main/agent/provider/types.ts` (copy of `provider.ts`)

**Contract changes go through the project owner** and are recorded in `docs/decisions.md`. Edit `docs/contracts/` first, then update every copy in the same change.
Copies must match the originals byte for byte, apart from import paths. Do not reformat or lint-fix them (they are excluded from Prettier, and three documentation-style lint rules are off for them).

## Opening and releasing a generator

What a generator is: `packages/core/src/plan/generator.ts`. Opening one adds no behaviour, only the place for it. The
owner approves the contract change. To open generator N+1:

1. `docs/contracts/plan.ts` and its core copy: `GENERATOR_VERSION`, `GeneratorVersion`, `GENERATOR_VERSIONS` and a line
   in the version list.
2. `plan/generator.ts`: the header's sentence on what is open, and an open section in `SWITCHES`. (`VOCABULARY` gets a
   row only when the generator adds a word.)
3. `agent/prompt.ts`: the next `sp` with an empty revision list, and the next `TOOLS_VERSION`; the two versions in
   `test/unit/agent/tools.test.ts`.
4. `test/golden/generatorN/generatorN.test.ts`: one call of `pinReleasedGenerator` (`test/golden/frozen.ts`), like its
   neighbours. Leave generator N's golden files as they are.
5. `npm run test:golden:newest:update` writes generator N+1's golden; `test/golden/newest/opening.test.ts` then holds that
   it builds exactly as N until its first switch, tuning or word.
6. `KNOWN_WARNINGS` in `test/sweep/seeds.ts`: rename its key to N+1.
7. The frozen-output paragraph of `CLAUDE.md` and a row in `docs/decisions.md`.

To release it: fold every switch that `refines` one of the same generator into it; set `RELEASED_GENERATOR`
(`test/golden/newest/runs.ts`); generate the tools' frozen copy (`TOOL_DEFINITIONS` as it stands, through Prettier), add
it to `FROZEN_TOOLS` (`agent/serialize.ts`), and pin it, the prompt and the technique cards by hash in a row of
`test/unit/agent/releasedTexts.test.ts`, which fails until it is there; when the principles moved, freeze a copy in
`agent/designPrinciples.frozen.ts`, build the prompt from that copy instead of the working text (or a later edit would
move the released prompt) and pin it in `tools.test.ts`; add its lists to `test/unit/plan/generatorProfile.test.ts` and
the palettes it sees (`test/fixtures/released-palettes-<version>.json`) to `test/unit/palette/released.test.ts`; mark it
released in the contract's version list and its core copy (owner), `plan/generator.ts`, `agent/prompt.ts`,
`agent/designPrinciples.ts`, `agent/cards/cardSets.ts`, `CLAUDE.md` and `docs/decisions.md`. No text hash and no golden
file moves by it.

## Dependencies

There is one lockfile for all workspaces. Add a dependency with `npm install <pkg> -w <workspace> --save-exact` and say why in the pull request.

## Style

Renderer colours, fonts, radii and shadows come only from theme tokens in `apps/desktop/src/renderer/styles/tokens.css`.
Everything else the tooling enforces is in `eslint.config.js` (each guard's message says what to do instead) and the
tests; run the checks listed in `CLAUDE.md` before a pull request.

## Rendering a map in 3D

A developer tool for looking at generations without pasting them into TaleSpire (`npm run render -- 3d --help`):

- `npm run render -- 3d --fixture market-street-v3` (also `--fixture a,b` or `all`), `--plan my.json`, `--slab s.txt`
- `--seeds 1..4 --generator 5` re-seed and re-build; `--shots all` (overview, interiors, fronts, levels by the shot rules, and top) with `--max-shots n` and `--sheet`; `--camera 225,35`;
  `--eye x,y,z --target x,y,z`; `--boxes` draws boxes only (no install needed).
- Tiles are drawn where the game draws them, as in the app (on the half tile across and the quarter up, at quarter
  turns: core `util/tileGrid.ts`); `--as-stored` draws them at their stored fractions and turns instead, to compare.
- Pictures and `index.json` (what each shows, which pieces are boxes and why) go to `docs/internal/renders/` unless
  `--out`. Meshes are read from the TaleSpire install read-only and cached in `.cache/meshes/` (the first run after a
  game update takes about a minute per 40 bundles). Both folders are git-ignored: nothing from the game is committed.

To measure a visual report before judging it by eye, add `--check`: the scene checks (clashes, gaps, facing, support,
surfaces, ways) put their findings in `index.json`, print a table per render (a summary for a batch) and draw a marked
`finding-<n>.png` per cluster (`--check-pictures n` caps them). `--check` also runs the joint checks, on the real
meshes and never on boxes (the app's pictures do not carry them yet; pieces drawn as boxes are counted as not
measured): `open_seam` (a slit at least 0.1 wide and 0.25 long where one standing surface's face continues on another
piece, between stacked courses or along a run, round curves and corners: a fault when seen through between shells, a
warning when a piece stands just behind it or the slit lies between solid masses; with a plan only a planned passage or an opening piece makes a gap an opening, the
finding's detail says which rule applied), `member_broken` (two long pieces chained end to end in line whose real
surfaces stay more than 0.1 apart with nothing filling the joint) and `detached` (pieces the support check holds only
by box reach whose real surfaces touch nothing joined to the ground). Their thresholds and reasons are in
`scene3d/src/checks/thresholds.ts` (joints).

When a build says what its pieces are, the joint checks also read that: `--intent <file>` (with `--check` and one
input at one seed; in code `runChecks(..., { intent })`). A generator-8 plan says it itself: without `--intent`, the
groups its stages declared (core `declaredPieceGroups`) are read the same way. The file names groups, each with one role and its pieces by
their index in the scene: for a slab, the order its assets are read in (chunks in file order, each chunk's assets in
order, from 0); for a plan, the build's placements in order. Each finding in `index.json` gives its pieces' `index`.

```json
{
  "format": "slabyrinth-piece-roles",
  "version": 1,
  "groups": [
    { "id": "north wall", "role": "surface", "pieces": [0, 1, 2, 3] },
    { "id": "west wall", "role": "surface", "pieces": [4, 5, 6, 7], "openings": [[5, 6]] },
    { "id": "rail", "role": "member", "pieces": [10, 11, 12] },
    { "id": "hung block", "role": "part", "pieces": [20, 21], "on": "rail" }
  ]
}
```

A piece is in at most one group. A declaration adds readings and never removes the shape-only ones (a finding both
would make is made once). `surface`: neighbouring pieces of the group (real surfaces within 1.1, no piece of the group
between them) leave no slit of 0.1 or more, unless any piece stands in the gap, a door, window or steps stand in it at
any height, the plan made a passage there, or the group's `openings` names the pair and the gap is a way through (0.9
wide or more; a narrower declared opening is read as any gap, and its slit says so). A surface held at its ends or
sides must still rest on what is under it along its run: lifted off it, it is detached. `member`: each end of each long
piece of the group meets some piece (lies in it, or touches it where the piece further in does not: a backing it lies
along does not close its end), and the group is one connected whole (through its own pieces, or a piece of another
group both touch). `part`: touches something joined to the ground, and the group named by `on` when given. A surface,
member or part group is joined on only by real contact with something joined on outside it (a course lifted off what
it sat on is detached). `rests`: the support check's, but what carries it must really touch it. `apart`: never a
fault; held only by a box reach it is a warning. A piece that is absent cannot be found: nothing in the scene says it
should be there. The run reports on the declarations themselves (pieces per role; every declared opening with its
measured width; one-piece groups, groups not connected, groups that check nothing, pieces held only by a box reach) in
`index.json` and the table. What the checks find on six stored scenes without an intent file is pinned in
`packages/render-cli/test/storedSceneChecks.json`: after a change to a check, render them (the command is in
`storedScenes.test.ts`) and run that test with `SLABYRINTH_STORED_RUN=<the run's index.json>`; without it the
comparison is skipped.

`--fixture all --jobs N` renders a batch in N worker
threads with the same output as one thread. `--compare generator:<n>`, `seed:<n>` or `<plan.json>` also builds each plan
that way and writes `compare-<shot>.png` (the build asked for | the compared one, same cameras, each half captioned by its generator) plus, with `--check`, the findings that are new,
fixed and unchanged. Every option is checked before TaleSpire is looked for or anything is built.

A generator-8 plan may open no more seams than the same plan at generator 7 as the game draws it. CI holds this with
core's own measures (the sweep's gate, `test/sweep/gameSeams.ts`: uncovered wall and cliff edges, a generator-7 build
first laid where the game draws its tiles); the picture-level check, which also sees slits inside a wall run or course
and seams on pieces that are not cell walls, is local: `npm run render -- 3d --fixture <name> --generator 8 --compare
generator:7 --check` (its new, fixed and unchanged findings).

## Testing generation from the model's seat

`npm run seat` (`apps/desktop/scripts/seat/`) puts a fresh model, a Sonnet sub-agent, in exactly the seat the app's
model sits in: the app's system prompt and tools, and for every call the result the app's engine gives. Each command is
one short process: it drives the app's own `SlabyrinthConversationEngine` through the session's log again (with the
in-memory host, the user's catalog, the real compile estimate, and the app's `View3dService` and scene keeper run
in-process over the TaleSpire install, read-only), checks the rebuilt transcript against the log, then runs the new
event. So the engine itself applies every rule: the session-start and plan-changed context, the first-draft 3D look,
the revision limit per GM message (default 4), the picture budget (6), stale pictures at a new message, `ask_questions`
ending the turn, and 24 steps per turn. Sessions live in `.cache/seat/<name>/` (git-ignored); pictures made once are
cached there and served on replay. find_pieces reads the seat's own piece facts: with a catalog and an install, `new`
measures every piece of the catalog once into `.cache/seat/pieces/` (the app's whole-catalog facts pass, run in the
process, reading the install read-only; it never reads the app's data folder) and later sessions reuse it.

1. `npm run seat -- new <name> --catalog "%APPDATA%\Slabyrinth\catalog\catalog.json"` (read-only; `--no-catalog` for the
   built-in set; `--boxes` draws pieces as boxes; `--max-revisions` / `--max-pictures` are the GM's AI settings). It
   writes `<session>/seat/`: `system.txt`, `tools.json` (every tool, as sent), `seat-tools.json` (what the seat offers),
   `session_start.txt`, `first-request.json` and sizes. `npm run seat -- dump` writes the same without a session.
2. Spawn the sub-agent (model Sonnet) with only this brief, nothing about the trial or the code: "Your system prompt is
   the file `<session>/seat/system.txt` and your tools are defined in `<session>/seat/seat-tools.json`; read both first
   and follow them as if they were your own. You call a tool by writing `{"tool": name, "input": {...}}` (or
   `{"say": text, "calls": [...]}` for several calls in one step; `say` is optional text before the calls) to a new
   JSON file and running
   `npm run -s seat -- call <name> <file>` in `<repository root>`; its output is the tool result, verbatim, and
   `[picture: <path>]` lines are pictures you must open with Read. To answer the GM, run
   `npm run -s seat -- reply <name> --file <text file>`. Run no
   other command and read no other file. When the output says the app ended your turn, stop." Then give it the output of
   the lead's first `gm` command as its first message.
3. The lead scripts the GM: `npm run seat -- gm <name> "<text>"` (or `--file`); `--answers answers.json` (`{"<question
id>": "<answer>"}`, ids of the card only) answers a pending question card. Time in a session is virtual, so a trial
   never depends on how fast anyone typed: a model step takes 30 s and the GM answers 2 minutes after the model's last
   step, which keeps the app's prompt cache warm (it goes cold after 5 minutes, when the engine drops every stale
   picture); `--idle-minutes n` sets the GM's wait instead. `npm run seat -- continue <name>` is "Keep going"
   after the revision limit. Send the sub-agent each command's stdout as its next message (also in
   `out/<n>-<command>/model.txt`). A turn the app ended (revision limit, question card, step limit) withholds the
   last results; they reach the model with the next GM message, as in the app.
4. `npm run seat -- status <name>` prints the counters (also on stderr of `gm`/`continue`, and per command in
   `calls.jsonl`; never shown to the model). `npm run seat -- finish <name>` writes `final/plan.json`, `final/slab.txt`,
   `final/summary.json` and the standard 3D renders (`npm run render -- 3d`, true colour) for scoring.

Differences from the app that cannot be removed: the model reads the prompt and tool list as files beside its own agent
instructions, not as a system prompt and native tool definitions; it calls tools by command, not through the native
tool-call channel (one call per process; malformed JSON is refused by the seat instead of answered as the app answers a
broken stream); it opens pictures by reading files, and a picture the app later drops stays in its context (the seat
says so); the app's thinking settings (adaptive thinking at medium effort) are not reproduced; when the app ends a turn
the seat says "stop" where the app simply stops asking; `view_map_image` is left out of the seat's tools because the 2D
map is painted on the renderer's canvas and Node has none without a new dependency (a call to it gets the engine's own
answer for a failed image); there are no user palette or orientation files and no selection chips or pasted images.

`npm run render -- rests` measures where things set on each piece of the bundled palettes' `feature.*` and `stall.*`
roles rest (its real top surface, not its collider's top, as one height and as a grid over the top), the underside of
each stall canopy piece (a grid seen from below), how each floor piece covers its cells, each line piece's long axis,
every palette piece's measured shape (the facts pass: drawn box, real ends and slope, outline, shape class, colour
family, front, family) and side silhouette (the envelope core measures a pair's gap on), and the kit tables of the
kits the palettes use (a kit: a folder's surface pieces sharing a measured height that chain end to end; which palette
piece closes which joint on a palette surface, by the measured fit test; the joint pieces the palettes need are written
as import entries to `.cache/pieces/palette-joint-assets.json`, and rests says whether they are the committed ones: if
not, copy it over `packages/core/scripts/palette-joint-assets.json` and run the palette import, which brings them in
as `joint.<family>` roles of generator 8, until rests says the table is a fixed point), and
rewrites core's generated
`palette/restHeights.ts`, `palette/restGrids.ts`, `palette/hangGrids.ts`, `palette/coverHoles.ts`,
`palette/lineAxes.ts`, `palette/pieceShapes.ts`, `palette/pieceSilhouettes.ts` and `palette/kitJoints.ts`: numbers by
asset id (and kit) only, each with the collider size it was read against and its mesh's identity (core applies an entry
only while the palette's collider is that one: `palette/measured.ts`). Each table's header states a hash of its body,
so a hand edit fails the tests. The palette import runs it when TaleSpire is installed; a test names any palette piece
still to measure, and any whose collider changed since it was measured. `npm run render -- facts` runs the facts pass
and the kit tables over the whole catalog into the git-ignored `.cache/pieces/` (the app keeps the same in its data
folder); nothing whole-catalog is committed.
