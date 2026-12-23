# Slabyrinth

[![CI](https://github.com/mwaboff/slabyrinth/actions/workflows/ci.yml/badge.svg)](https://github.com/mwaboff/slabyrinth/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/mwaboff/slabyrinth)](https://github.com/mwaboff/slabyrinth/releases/latest)
[![MIT licence](https://img.shields.io/badge/licence-MIT-blue)](LICENSE)

Describe any place to Claude, look at it as a map and in 3D, and paste it into TaleSpire.

![Slabyrinth's 3D view of an abandoned carnival: a big white ferris wheel with red and blue cars and ladders up to the highest one, and around it tents, market stalls and trees](site/assets/img/hero-dark.webp)

_Slabyrinth's 3D view of what Claude built from this request, and a second one about the wheel: "An abandoned carnival at night with a big ferris wheel in the middle that the party has to climb. A few tents and stalls around it."_

Slabyrinth is a free, open-source desktop app for Windows and Linux. Website: <https://slabyrinth.aboff.com/>

## Download and install

Download the latest version from the [Releases page](https://github.com/mwaboff/slabyrinth/releases/latest).

| You want                       | Download                           |
| ------------------------------ | ---------------------------------- |
| Windows, installed             | `Slabyrinth-Setup-x.y.z.exe`       |
| Windows, no install (portable) | `Slabyrinth-x.y.z-portable.exe`    |
| Linux                          | `Slabyrinth-x.y.z-x86_64.AppImage` |

The builds are not code-signed yet, so your system warns you the first time you run one.

**Windows:** SmartScreen says "Windows protected your PC". Click **More info**, check that the file name matches what you downloaded, then click **Run anyway**.

**Linux:** make the AppImage executable, then run it.

```bash
chmod +x Slabyrinth-*.AppImage
./Slabyrinth-*.AppImage
```

AppImages need FUSE 2: install `libfuse2` (Ubuntu 22.04) or `libfuse2t64` (Ubuntu 24.04 and later). Without it, run `./Slabyrinth-*.AppImage --appimage-extract-and-run`.

## What you need

- **An Anthropic API key.** Slabyrinth chats with Claude using your own key, and Anthropic bills you for that usage. The cost varies from map to map: it depends on the map's size, the Claude model you choose and how many revisions you ask for. The app keeps a running total, counted from the tokens each reply used, and can warn you when a request or a map passes an amount you set in Settings.
- **TaleSpire**, to use what you build. Slabyrinth reads the asset library from your install. Without TaleSpire it falls back to a small built-in set of pieces: you can still design and export maps, but the newest tiles and props aren't available.

## How it works

1. **Say what you want:** a dungeon, a market street, a boat at its landing. Claude asks if something important is missing, keeps a design brief, and starts to build. When TaleSpire has no piece for a thing, Claude builds it from the pieces there are, round and slanting shapes too, with doors, floors and ladders your players can use.
2. **Watch it take shape:** every version shows in the chat the moment it's made. **Send now** stops Claude and passes on your new message; saved versions stay.
3. **Look it over** as a 2D map with a numbered room key, on one or several stacked levels, or in 3D with the pieces your board will get. Change it by chatting ("make room 3 bigger") or directly on the map. Every version is kept: undo, compare or restore.
4. **Paste it in:** approve a version, copy it, and press Ctrl+V in TaleSpire's build mode. **Copy & open TaleSpire** also starts or focuses the game. Or install the Slabyrinth Helper add-on from the app: **Send to TaleSpire** then puts each slab in your hand in turn (turn on Symbiotes in TaleSpire under Game Settings > Modding Settings).

Also included:

- Each map is checked for playability: doors you can walk through, rooms you can reach, stairs with room to climb, furniture that doesn't block the way. Remaining problems are shown on the map; ask Claude to fix them, or approve the map anyway.
- After a TaleSpire update, Slabyrinth finds the new pieces on its own, and Claude can use them in new maps.
- Choose the Claude model and effort for each conversation, and rename a map any time, also while Claude works.
- Export the map as a PNG (with or without the room key) and the room key as Markdown.
- Dark and light themes, keyboard shortcuts, and autosave.

## Privacy and network

- **Network:** the app connects to `api.anthropic.com` to chat with Claude, and to GitHub for the update check. To talk to the Slabyrinth Helper add-on it listens on `127.0.0.1` only (port 48731), with a pairing token, so nothing outside your computer can reach it. There is no telemetry and no account.
- **Your API key** is encrypted with your system's keychain (Electron `safeStorage`) and stored in the app data folder. It is only ever sent to `api.anthropic.com`, and never written to map files or logs. On Linux without a keyring, the key is kept in memory for the session unless you choose to store it with weaker protection.
- **Update check:** at most once a day the app sends one anonymous request to `api.github.com` for this repository's latest release. It carries no key, no map data and no identifiers. If a newer version exists, you see an "Update available" notice that links to its release page. Nothing is downloaded or installed for you. Turn the check off in **Settings ▸ About** ("Check for updates automatically").
- **Maps** are saved as one `.slabyrinth` file per map in `Documents/Slabyrinth` (you can change the folder in Settings). They are plain JSON, autosaved with crash-safe writes, and the previous good copy is kept as `<map>.slabyrinth.bak`.
- **App data** lives in `%APPDATA%\Slabyrinth` on Windows and `~/.config/Slabyrinth` on Linux: settings, the encrypted key, the asset library read from TaleSpire, custom palettes and logs. **Help ▸ Open data folder** opens it.
- **3D piece cache:** for the 3D view and Claude's 3D pictures, the app reads the shapes and colours of TaleSpire's pieces from your own install (read-only) and keeps them in the `meshes` folder of the app data (at most 512 MB). They stay on your computer: they are never sent anywhere and never shipped with the app. 3D pictures sent to Claude leave your computer like any map picture. Turning off **Settings ▸ AI ▸ 3D view** stops the reading; every piece then shows as a box.
- **TaleSpire** is only read, with one exception: when you install, update or remove the Slabyrinth Helper add-on, the app writes its own `slabyrinth-helper` folder in TaleSpire's Symbiotes folder and touches nothing else there. To launch TaleSpire, the app uses Steam.

## Known limitations

- Windows and Linux (x64) only.
- Claude is the only supported chat provider.
- Large maps that don't fit in one slab are split into a few, which you paste one after another from the same spot just south of the map, using the alignment markers Slabyrinth adds. The add-on hands them to you in order.
- A few placement details are correct by calculation but not yet confirmed in game, such as door-handle sides on east and west walls and water surface height.
- Slab-count estimates near the size limit can be one too high.
- No automatic updates: the app tells you about a new version, and you download it yourself.

Not yet: other chat providers (such as LM Studio), importing existing slabs as stamps.

## Development

You need Git and Node.js 26 (see [`.nvmrc`](.nvmrc)) with its bundled npm. The repository uses npm workspaces with a single lockfile.

```bash
npm ci
node node_modules/electron/install.js   # npm ci doesn't fetch the Electron binary
npm run dev                             # run the app with hot reload
```

| Command             | What it does                                                  |
| ------------------- | ------------------------------------------------------------- |
| `npm test`          | Unit tests (Vitest) for all workspaces                        |
| `npm run test:e2e`  | Builds a test bundle and runs the Playwright end-to-end tests |
| `npm run lint`      | ESLint                                                        |
| `npm run typecheck` | `tsc -b` across all projects                                  |
| `npm run format`    | Prettier                                                      |
| `npm run build`     | Compiles the packages and bundles the app                     |
| `npm run package`   | Unpacked app in `apps/desktop/release/`                       |
| `npm run dist`      | Installers for the current OS in `apps/desktop/release/`      |

On a Linux machine without a display, run the end-to-end tests under `xvfb-run -a`. In development, the app also accepts an API key from the `ANTHROPIC_API_KEY` environment variable.

Repository layout:

- `packages/core`: the map plan, validation, compiler and slab codec (pure TypeScript, no Electron).
- `packages/render-canvas`: the 2D map renderer, shared by the map view and PNG export.
- `apps/desktop`: the Electron app (main process, conversation engine, React UI, end-to-end tests).
- `docs/`: design documents and contracts. `data/`: test slabs and reference data. `site/`: the website.

Before contributing, read [CONTRIBUTING.md](CONTRIBUTING.md), [docs/decisions.md](docs/decisions.md) and [docs/architecture.md](docs/architecture.md). Test and development modes (the fake engine, smoke runs) and custom palette files are described in [docs/architecture.md §7.6](docs/architecture.md#76-development-and-test-modes). To publish a release, follow [docs/releasing.md](docs/releasing.md).

## Licence and credits

Copyright © 2026 Michael Aboff. Released under the [MIT licence](LICENSE).

- The app's fonts, [Cinzel](https://fonts.google.com/specimen/Cinzel), [Lora](https://fonts.google.com/specimen/Lora) and [Source Sans 3](https://fonts.google.com/specimen/Source+Sans+3), are bundled through Fontsource under the SIL Open Font License 1.1 (licence texts in [site/assets/fonts](site/assets/fonts)).
- The app ships the licences of its fonts and bundled open-source libraries in `THIRD-PARTY-NOTICES.txt` next to the program ([apps/desktop/third-party/THIRD-PARTY-NOTICES.txt](apps/desktop/third-party/THIRD-PARTY-NOTICES.txt)).
- Two slab test vectors come from [TaleSpire.Slab](https://github.com/svenboulanger/TaleSpire.Slab) by Sven Boulanger (MIT). See [data/THIRD-PARTY.md](data/THIRD-PARTY.md).

Slabyrinth is an unofficial fan-made tool. It is not affiliated with, endorsed by or sponsored by Bouncyrock Entertainment (makers of TaleSpire) or Anthropic (makers of Claude). TaleSpire and Claude are trademarks of their respective owners. Slabyrinth does not include or redistribute TaleSpire's models, textures or asset catalog: its built-in palettes list only the ids, names and sizes of the pieces they use, and the full asset library is read from your own TaleSpire install.
