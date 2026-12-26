# Changelog

All notable changes to Slabyrinth are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/). The section for a tagged version becomes the GitHub
Release notes, which the app shows under "What's new" when it offers that update.

## [Unreleased]

## [0.8.1] - 2026-12-26

### Fixed

- The 2D map shows the things Slabyrinth designs itself, like a ferris wheel, a tent or a sleigh. A solid line is what stands in your way; a dashed line is what hangs over your heads.

## [0.8.0] - 2026-12-22

### Added

- **Round and slanting builds.** Claude can now build wheels, balls, hollow logs, round huts, arches and rising rails in any direction, from the game's own pieces.
- **You can go on, in and under what Claude builds.** Doors, windows, hatches, floors and ladders work, and routes on the map lead through them. The app checks where a mini can go and tells Claude what is in the way.
- **New TaleSpire pieces join by themselves.** After a game update Slabyrinth measures the new pieces in the background. Close twins of pieces it already uses turn up in new maps by themselves; the others Claude can find by their shape and colour. The maps you have stay as they are.
- **Approve anyway.** If the map check finds problems, you see the list and choose: ask Claude to fix them, or approve and build all the same.
- **Send now.** While Claude works you can stop it and send your new message in one step. Versions already saved stay.
- **"3D detail" in Settings › AI.** Automatic shows as much as your graphics card can draw smoothly. Or choose High, Medium or Low yourself.

### Changed

- **Every version shows in the chat the moment it is made**, with what changed, while Claude goes on.
- **You always see what Claude is doing.** The chat, the map and the status bar say the same thing from the moment you send a message, also when Claude goes quiet for a while.
- **Large maps in the 3D view are drawn with their real pieces**, not as coloured blocks. Only at Low, or on a slow computer, far parts can still be plain blocks.
- The 3D view no longer looks frozen when the map changes: the version on screen stays and can be turned until the new one is ready.
- You can rename a map at any time, also while Claude works. Two maps can't have the same name any more.
- The map check, the approve list and the Build page use plain words and the names from your map.
- The Build page has one main button: copy your map, or send it if the TaleSpire add-on is connected.
- Everything can be reached in a small window, and small text is a little larger.
- The cards on Home show the whole map.
- The model list offers Claude Sonnet 5.6 (recommended) and Opus 5.6. Maps you have keep their model; the 5.5 models are under "Show other models". Effort is now called Low, Medium, High, xHigh or Max.
- Slabyrinth no longer guesses beforehand how much a message will use. It counts what each reply did use, and your warnings go by that.
- The window freezes for less time when Claude changes a map.
- Claude finds the right piece for a job more often: it looks for what a piece makes when you lay it (a floor, a wall, a ball, a post), not only at its name.

### Fixed

- In new maps, a bent or rising row of pieces is no longer reported as broken, nor a part held from the side as floating.
- In new maps, rooms you want tidy stay tidy, and a name with two meanings ("Fuel cells", "Entrance hall") no longer gets a gaol's or a great hall's furniture.
- A reply that was cut off can be continued with one button.
- Leaving a map while Claude works says what was saved, and removing your API key asks first.
- Double-clicking a map file opens it when Slabyrinth is already running.
- In the 3D view, a part of a large map no longer goes missing when you look at it from far away.
- In new maps, water along the edge of the map stays where it was planned, and a narrow stream no longer has gaps.
- A map that can't be saved is no longer lost without a word: the app tells you, keeps trying, and lets you save it somewhere else.
- When Anthropic turns a message down, the app says what is really wrong, for example a limit on your account or a key without permission, and what you can do.

## [0.7.0] - 2026-12-15

### Added

- **Claude builds its own pieces.** When you ask for something TaleSpire has no single piece for (a crane, a siege engine, a statue group, a well with its winch, an odd tower), Claude now builds it from the game's stock pieces instead of settling for a piece that only stands in for it. It searches the game's pieces by shape, size, colour and use, builds the thing once and places it on the ground as often as the map needs it, turned as it needs. Rounded shapes (domes, bowls, cones) and shapes built up in courses are built in rings and layers that close. Tiles are laid on TaleSpire's grid, so a built piece pastes as it was drawn. Claude starts with the things your scene turns on, at most two new designs per message, and tells you what is left when it stops with one unfinished.
- **Claude looks at what it builds, close up, and fixes it.** After each new or changed design Claude takes a close-up: three views from its front, with a figure and a door beside it for scale and its measured size. Each design is also checked on the game's real shapes for gaps between pieces, parts that hang with nothing holding them, pieces no one can see, faces that would flicker, and whether it stands on level ground. Claude fixes the worst fault and looks again. You can see the same close-up in the 3D tab: pick it from the **Close-up** list beside the view's tools. If a turn ends with a change Claude did not look at, the chat says so.
- **Furnished rooms upstairs.** Every upper storey of a building that a figure can stand in now gets rooms of the building's kind (bedrooms over an inn, a hall in a keep, flats in a tenement), with partitions, doors, a landing that reaches every room, furniture and light, and a ladder up from the storey below. Floors stay at least 2.5 tiles apart, so minis land on the right floor. A ruin, a storey open to the sky, a very small storey and a storey that another part's roof reaches into stay empty, as does every storey over them. Claude can look inside each storey of a building in 3D, one storey at a time.
- **Technique cards.** About a hundred short cards of general building techniques (shapes, joints, surfaces, colour, scale, detail, dressing a scene) that Claude can ask for while it builds a piece or dresses a scene.
- **New limits per message**, in Settings › AI, each Automatic until you choose: Changes to built pieces per message, Close-ups per message and Steps per message. When Claude reaches the built-pieces limit, the chat asks you, as it does for map changes.
- **A quiet line while TaleSpire's pieces are measured.** So Claude can search the game's pieces, Slabyrinth measures them in the background once after each game update (kept on this PC, never sent anywhere). The chat shows one line while it runs; turning 3D off in Settings stops it.

### Changed

- A building now gets the number of storeys you ask for. Before, some building styles drew their own count (a three-storey inn could come out with two, a four-storey tower with more).
- The 3D tab and Claude's pictures draw each tile where TaleSpire puts it, on the game's grid and turns, so what you see matches the game.
- Claude is told when a word it wrote for a piece does nothing (a look the theme has no piece for, a hint on a feature that does not read one), and builds the thing or tells you which look it lacks.

### Fixed

- Ships and other things built whole: thin gaps between the stacked courses of a hull are closed with the kit's own pieces, and long spars built of several sections line up end to end.
- When the map check said a door could not be reached and suggested stairs, adding those stairs now clears it: a wall added later no longer closes over the stairs, and a low raised base leaves a gap in its rim at each door.
- Maps you made with earlier versions rebuild unchanged. The changes above are for new maps.

### Known limits

- Upper floors are reached by ladders only; stairs inside buildings come in a later version.
- The space inside a pitched roof (an attic) stays closed and empty.
- The Plan tab does not show upper storeys yet; look at them in the 3D tab.
- A piece Claude builds itself stands on the ground only, not on a roof, a deck or another piece.
- A map that contains pieces Claude built itself does not open in versions before 0.7.0.
- Pieces Claude builds itself are new. They have been checked in 3D renders and tests, not yet through long use in TaleSpire; if one looks wrong in the game, tell Claude what you see.
- Stairs from a cellar or crypt up into a building that stands on a raised base stop short of its floor, as they did in earlier versions. The map check tells Claude, but Claude cannot fix it yet.

## [0.6.1] - 2026-12-03

### Added

- **The 3D view in the pieces' real colours.** The 3D tab now shows each piece in its own colours by default, read from your TaleSpire install (kept on this PC beside the pieces' shapes, never sent anywhere): red clay and slate roofs, wood and stone floors, grass. The **Real colours | By kind** choice beside the view's tools switches to one plain colour per kind of piece, which is easier for telling walls, floors, doors and props apart; the colour key comes with it, and the camera stays where it was. The first time, the colours are read in the background and fill in by themselves. Pieces whose colours can't be read keep their colour by kind, and a line under the view says how many; without TaleSpire, every piece shows its colour by kind and the view says why.
- **Claude can look at the map in its real colours too.** In new chats, when the question is whether materials and colours go together (roofs against walls, which floor each room got), Claude can ask for its 3D pictures in the game's colours, or each view both ways side by side. Its pictures say how many pieces it could not see in their real colours. Chats started before 0.6.1 keep their pictures by kind.

### Fixed

- A map with deep water (a harbour, a lake) could not be approved, and the approve popup did not say why. A note no longer blocks approval, and the popup now always lists whatever is blocking it.
- Maps you made with earlier versions rebuild unchanged.

## [0.6.0] - 2026-12-01

### Added

- **Ships, barges and boats.** Ask for a ship at a quay and Claude now builds a real one: a hull from TaleSpire's ship pieces, masts with yards and sails, a bowsprit, guns along the sides, a helm, anchors and lanterns, with its decks, hold and captain's cabin walkable and furnished like any room, and a gangway to the quay. A barge gets its cabin and open hold, a rowing boat its seats and oars. A ship can lie at a quay or out in a harbour of your own water: the water gives way under the hull, with a sea bed below the keel. Every vessel floats on the board's one water level (a barge beside a ship sits lower, on the same water), and the paste steps say where to raise it; pasted with levels side by side, a ship stays whole with its own level. Claude is told when a ship sits on dry land or in water too shallow for it, and when a part was built short of what it asked (fewer guns than asked, a mast moved off a door). In the Plan tab a hull is drawn as an outline over the water.
- **More kinds of vessel, and things on deck.** Claude can now build a raft (planks on log floats, for a river crossing, a ferry or a castaway's craft), give a mast a fore-and-aft sail, a tall panel sail or none, break a mast at a chosen height, and put up a bare pole or flagstaff. It can put a piece from your map's theme on a deck by naming it in a few words (a statue at the bow, a barrel, a cook fire, a cannon), choosing a whole thing of a sensible size over a pile or a part of one, hang a row of things along the side (lanterns on the rail, fences round a ferry), and build a small timber deckhouse with a door or an open canopy on posts. Each thing named in words is shown in the plan outline with the piece it became, its size and which way it faces. A planked warship's gun deck has open ports with a gun in each, square ends are closed, ladders end at the deck they reach, and a derelict ship's masts each break at a height of their own. Custom features choose among their matches the same way.
- **Rope lines.** Claude can string shrouds, stays, mooring lines and washing lines between masts, poles, the rail and the quay. A line is built only in ways TaleSpire's rope pieces allow (level, along a sloped piece's own slope, or straight down), and when one can't be built Claude is told why and what would work.
- **Small boats.** An open boat is built whole, without joint pieces standing up over its sides, and a ship can carry its boat slung over the side on davits as well as in the waist.
- **Queue messages while Claude works.** Keep writing while Claude is busy: Enter adds the message to a queue above the message box, and each one is sent when the reply before it finishes. Edit, reorder or remove queued messages before they go. If a reply is stopped, fails, reaches the changes-per-message limit or ends with a question, the queue pauses, says why, and stays paused until you press Resume queue (or Clear queue). Closing the map sends nothing: the words go back into its message box.

### Changed

- On a new install, new maps start on Claude Sonnet 5.5 at Balanced effort. If you already use Slabyrinth, your default model in Settings stays as it is, and maps you already have keep their model.
- Claude's first look at a new draft in 3D waits for TaleSpire's piece shapes to be read (once after each game update), and the chat says so while it waits, so the look shows real shapes instead of boxes.
- Claude now walks a new map the way a character would, from where people come onto it to every door, terrace and raised floor, and gives each change of height a way up: it lays stairs across the real edge of a rise, runs paths over a rise instead of beside it, and acts on the warning when a place can't be reached on foot. It also checks its first draft in 3D (or asks for a look when the app couldn't take one) before calling the draft done.
- The brief at the top of the chat is a short summary until you open it, so the conversation has the room.
- The menu, title bar and Settings say "map" where they said "project", and File › Copy room key (Markdown) is named for what it does.
- With TaleSpire not found, the Build tab has one Copy slab button and says the install is missing once.
- Developer tools: the 3D render command can report pieces no view shows, pieces that cross or flicker against each other, and where they cluster (`--overlaps`).

### Fixed

- Roof ends close: the gable at the end of a roof, including on a top storey in a wall style the theme has no piece for, is walled up to the roof instead of left open, and so is the gap under a small lean-to roof.
- Ships: the ends of a hull tuck in under the deck's rim instead of standing out square below it; fore-and-aft and battened sails take the real shape of their rig; and yards, booms and sails keep clear of deckhouses, poles and their own masts.
- When you ask for something Slabyrinth has no ready-made piece for (a mast, a sail, a ship's boat), Claude now learns which TaleSpire piece it found: its name, its size and which way it faces. It no longer spends turns placing test pieces to find out, and it is told plainly when nothing matched.
- Claude is no longer asked to lay stairs down into deep water: a harbour, a moat or a lake is not a place to walk to. A new map's first check now reports the same findings as every later check of it.
- When Claude can't get its 3D look at a first draft, the chat says why ("No 3D look at v1: …"), and Claude is told so it can ask for one later.
- History and Edit notes open at the default window size (they did nothing while the room key was collapsed).
- The starting points (Drowned crypt, Wizard's tower…) show in a new map's chat.
- The keyboard shortcut sheet opens at its top.
- Maps you made with earlier versions rebuild unchanged. The fixes above are for new maps.

### Known limits

- Ships, barges, rafts and boats are new. They have been checked in 3D renders and tests, not yet through long use in TaleSpire; if a part looks wrong in the game, tell Claude what you see.
- Maps that use ships (or any other thing built whole) do not open in app versions before 0.6.0.
- Airships, spacecraft and siege engines cannot be built yet; Claude says so instead of faking one from rooms.
- A level still holds at most 32 buildings.
- In the 3D view, cave rock of a map made with an earlier version is drawn at angles TaleSpire does not use, so that rock looks a little different there than in the game.

## [0.5.0] - 2026-11-28

### Added

- **Changes per message.** Choose how many times Claude may change the map for one message before it asks you (Settings › AI › Changes per message, default 4). When Claude reaches that limit, the chat says so, with what the message has cost so far: Keep going or That's enough.
- **A 3D view of your map**, between Map and Build: every piece as TaleSpire will get it, in plain colours by kind. Turn, move and zoom around it, pick a level tab to look inside lower levels, hide roofs, hide kinds of piece from the colour key, and click a piece to see what it is, show it on the map or mention it in the chat.
- Claude can look at your map in 3D while revising it, up to a set number of pictures per message (Settings › AI › 3D view).
- **The 3D piece cache.** The shapes of TaleSpire's pieces are read from your own TaleSpire install and kept in the app data folder (512 MB at most).

### Changed

- When you have changed the plan since building, Approve & rebuild is the main button and the old map is "Copy vN anyway".
- Build problems show above the paste guide button, which then says "anyway".
- Changing the level layout asks first if you have marked slabs as pasted.

### Fixed

- Things set on tables, desks and altars now sit on them instead of hovering above.
- Cave walls stand where they belong: rock no longer swallows the camp's sacks and crates or the roots and torches on the wall.
- Cave floors no longer show wedge-shaped holes where a rounded-corner tile was laid in the middle of the floor.
- Things on chests, altars, anvils and desks sit on the part of the top that can hold them, instead of floating over a curved lid or hanging off an edge.
- Jars and candles on a tall shelf no longer poke into the floor of the storey above.
- Ships' raised decks are railed along their front edge, and a gangway no longer leaves a barge's bow open.
- Market stall lanterns hang from the awning instead of in mid-air, and no rocks are strewn over a deep harbour bed nobody can see.
- Cave rock and a fallen wall's rubble blocks are turned only the ways TaleSpire can draw them, so the rock band round a cave is closed and its pieces land exactly where they were planned.
- A build that fails now says what happened and offers Build again.
- Stopping a build is no longer reported as an error.
- Maps you made with earlier versions rebuild unchanged. The fixes above are for new maps.

### Known limits

- The 3D view and Claude's 3D look are new. They have been checked against TaleSpire with test maps, but not yet through long use in the app; if a piece looks wrong in 3D and right in the game, the game is right.
- In the 3D view, cave rock of a map made with an earlier version is drawn at angles TaleSpire does not use, so that rock looks a little different there than in the game.
- A level still holds at most 32 buildings.
- The AI still cannot place a ship.

## [0.4.0] - 2026-11-24

### Added

- **Rooms furnished by purpose.** A room named for its use is laid out like one: a bed with its nightstand and a light, a bar with stools and a back store, a desk with its chair. Taverns and dining halls get tables with seats in the middle, barracks and wards rows of beds, classrooms rows of desks, stores aisles of stock. New kinds of room: shops, stables, sitting rooms, classrooms, command rooms and infirmary wards. Tidy rooms stay square; lived-in and working rooms look used.
- **Buildings with rooms inside.** A building's ground floor is split into rooms by what the building is: an inn's taproom with the kitchen behind it, a shop floor and its store, a workshop, a shrine, a guardroom and armoury, a warehouse office, or a home with a kitchen and a bedroom. Small houses are one room with a sleeping corner by the hearth.
- **Light that follows the mood.** A dim tavern has a few warm pools of light, a hospital ward is lit at every bed, a crypt stays dark. Lights stand where they make sense: candles on tables, lanterns on counters, torches on the walls, fires only where a fire belongs. The AI tells you which board lighting suits the scene.
- **Towns with character.** Quarters can be rich and bright or poor, run-down and gloomy, and their houses follow with small differences of their own. Neighbouring buildings are drawn to differ in walls, roofs and height.
- **Say how lit, kept and rich a place is.** The AI can set the light, the upkeep (including ramshackle) and the wealth of a whole map, a quarter, a building or a single room, so a mine called "The Lost Mine" can still be busy and bright. Anything left unsaid is still judged from the names and the place around it.
- **Streets with detail.** Posts at doors and corners, bands along the floor lines, low plinths and pilasters, and ground cover gathered in clusters along walls and paths, chosen per building so a street repeats a few treatments, never one.
- **Wear and ruins.** Worn houses get patched roofs and growth at their feet; ramshackle ones get boarded windows and a lean-to. A ruin loses a few whole bays, roof and all, with rubble spilling from the breach. Temples and grand buildings get a pair of statues at the door and lights along the approach.
- **Halls, cells and dead ends.** A great hall, throne room or temple nave gets rows of columns or a pair at each third, a clear way down the middle and its high table, throne or altar at the far end. Prisons, stables, infirmary wards and barracks can be divided into a row of cells, stalls or bays, a few left empty or untidy. In a dungeon, a dead-end room holds something (a cache, remains, stores or a small shrine), and doors between rooms suit the rooms they join.
- **A review that knows rooms and dungeons.** The AI's design review judges each room by its kind, and a dungeon by its layout: rooms all of one size, too much corridor, empty dead ends, a single way in, a drop with no way back up.

### Changed

- The water height the build suggests stays below the floor of a cellar or lower level standing in the water.
- Rooms in use stay tidy: no rubble or remains in a kept room, only in ruined, ramshackle or abandoned places, crypts and cells. Lights on a room's floor stand against a wall or a piece, never alone mid-floor, and furniture never cuts a room's doors off from each other. A dark room divided into cells stays dark.
- By the water, no land plants grow under the water line, and a wharf's edge is straight.
- Rich and poor read from the street. A poor building leans to rough plank walls and odd-matched roofs, a rich one to dressed stone, a quarter's roofs alike and more trim; a rich house may get a lit approach, and a rich home or temple a pair of statues at its door (never an inn or a shop). A map that says nothing about wealth looks as before. Worn roofs show patches, not holes; only a ruin's roof is open. Roofs fit their house: no tall one-sided roof over a deep house, and no flat tops in a timber village unless asked for.
- Blocked rooms and stairs are caught before they reach you. Nothing the generator places stands where you step on or off stairs, a ramp or a ladder, rubble at a wall's foot never closes the way through a room, and a cliff's rocks keep off a walkway that climbs to it. Before a release, every test map is now built many times over and checked that each room and stair can be walked to.
- Maps you made with earlier versions rebuild unchanged. The new rules are for new maps only.

### Fixed

- Maps of several slabs now carry their two alignment pillars again, so the slabs land in line instead of piling up under the cursor. A build made without them says so and asks you to build again; the add-on will not send it. If your palettes have no pillar piece at all, the build page says that instead, since building again cannot add one.
- Settings that could not be saved now save: the TaleSpire level layout and alignment pillar options (in Settings and on the build page), the spending warnings, and the projects folder.

### Known limits

- Upper storeys of buildings are still empty shells; only the ground floor is furnished.
- A level still holds at most 32 buildings. Larger cities come in a later release.
- Maps of 512 × 512 tiles with alignment pillars have not been tried in the game yet.
- Ships built from the game's own ship kit (hull, decks, masts, sails, cannon and furnished cabins) are in the generator and have been checked in renders from the game's meshes, but the AI cannot place one yet; asking for a ship comes in a later release.
- The new rooms, lights, streets and ruins have been checked by the app's own tests but not yet looked at in TaleSpire.

## [0.3.0] - 2026-11-22

### Added

- **Send to TaleSpire.** A built map now goes straight into TaleSpire through the Slabyrinth Helper add-on, on Windows and Linux. Install the add-on from the app, then turn on Symbiotes in TaleSpire under Game Settings > Modding Settings. Press Send to TaleSpire and the add-on puts each slab in your hand in turn and says what to do next. While you place a map, Ctrl+Alt+D puts the next slab in your hand, Ctrl+Alt+A goes back one and Ctrl+Alt+S puts the current slab in your hand again. The app keeps the add-on up to date and can remove it.
- **Bigger maps.** Maps can be up to 320 × 320 tiles. An experimental setting (Settings > Experimental > Maximum map size) goes up to 1024 × 1024; very large maps take longer to build and use more memory.
- **Caves with shape.** Cave chambers and passages get ragged outlines, flat cave floors get shelves and steps, and rock is filled in layers.
- **Rooms that tell their purpose.** Name a room for its use (kitchen, guard room, library, barracks) and it gets its own floor, furniture, things on the furniture and lights, different in every room. A crypt or a ruined room stays sparse and dark.
- **Covered market stalls** with posts, cloth canopies, counters and goods, in several sizes.
- **Better floor openings, roofs and doors.** A collapsed floor has a broken rim and a heap of debris below, shafts have a kerb and balconies a railing. Roofs are filled underneath and capped along the ridge, and lean-tos slope properly. Secret doors are one piece you can lift out.
- **More design-review notes** for stalls, caves, roofs, rooms and floors.

### Changed

- Maps made of several slabs are pasted from just south of the map, so the slabs line up without lining them up by hand. The build page and the add-on say where to click.
- The light and dark toggle moved from the title bar to Settings > Appearance, and the app now follows your system's light or dark setting by default.
- Maps you made with earlier versions rebuild unchanged. The new rules are for new maps only.

### Known limits

- The add-on finds TaleSpire's Symbiotes folder on Windows and Linux. On Linux this is new and has not been tried on a real install yet. If the app cannot find the folder, you can choose it yourself.
- Sending to TaleSpire, the hotkeys and the 1024 × 1024 setting have been checked by the app's own tests but not yet in a full game session.

## [0.2.0] - 2026-11-20

### Added

- **Rock-faced cliffs in clusters.** Hills and terraces are faced with real rock. Boulders gather in clusters with bare patches between them instead of standing in even rows, each cliff keeps to one rock tone, and a ledge piece is chosen to fit the height of the step.
- **Cave walls as solid rock.** A cave is now surrounded by a thick mass of overlapping rock instead of a single row of posts, with a few cells of solid rock between the floor and the edge of the map and an open passage where the cave meets the border.
- **Wandering rifts and rivers.** A rift reads as one ragged crack that bends across the cave, with a short bridge across it. Rivers can step down in reaches with falls, and the build tells you the water height to set in TaleSpire.
- **Buildings grow and fall apart better.** A building can be lightly, moderately or heavily overgrown, with vines on upper walls and rubble at the wall feet. Ruins have broken wall tops, collapse from the top down and no longer carry a roof that floats over missing walls. Weathered buildings now look different from intact ones.
- **Trade shop fronts.** Cottages can be a baker, smith, shop, butcher, apothecary, cobbler, tailor or inn, each with a glazed front, a sign, an awning and a few props at the door.
- **Market stalls.** Rows of stalls with different goods, such as fruit, vegetables, potions and weapons, with a clear aisle between them.
- **Lines strung overhead.** Lanterns, strings of lights or flags hung between walls or posts, over a street or square.
- **Floor openings between dungeon levels.** A collapsed floor, a shaft or a balcony lets you look down into the level below, with rubble on the floor beneath. The AI also keeps the levels of a dungeon further apart, so each one is easier to see.
- **Many more design-review notes.** The AI's review now catches rocks in even rows, cliffs that bury the ground, thin or gappy cave walls, mixed rock tones, unlit landmarks, buildings with a blank wall, a map with no real depth, levels packed too close together and more, and it fixes what matters.
- **A "revising" indicator** shows when the AI is going over its own map, so you can see it is still working.

### Changed

- Maps you made with earlier versions rebuild unchanged. The new rules are for new maps only.
- A map's name is saved when you click away from the name box, not only when you press Enter.

### Known limits

- Rivers have no water piece in the game's library for their upper reaches or falls, so those stay dry until you raise the water or place pieces yourself.
- The new stalls, floor openings and cave walls have been checked by the app's own tests but not yet looked at in TaleSpire.

## [0.1.2] - 2026-11-20

### Added

- **Buildings.** The AI can now put real buildings on a map: cottages, keeps, town houses, shops, warehouses, city blocks and a wizard's tower, with doors, windows, a roof and one or more storeys. Buildings next to each other come out different, and any building can be asked for as weathered or ruined. The roof builds as its own layer, so you can also paste a see-inside version without it.
- **Yards:** fenced gardens, farmyards and graveyards with a gate.
- **Height and depth.** Raised daises, sunken pits, terraces, hills with bold rock cliffs, chasms and ravines cut into the floor, and bridges across them. Natural cliffs are faced with real rock instead of square blocks.
- **Water and paths.** Rivers and brooks that cross the map, trails that wind, and streets with pavements, kerbs and crossings. The build tells you what water level to set in TaleSpire after pasting.
- **Richer dressing.** Many more props for caves, dungeons, forests and towns; set pieces by name, such as a ritual circle, a campsite, a ruined shrine or mine works; trees and rocks that cluster like real growth; and floors that mix several tiles.
- **New themes:** Forest, and a modern City built from the game's Cyberpunk and Sci-fi pieces.
- **The AI reviews its own maps.** It follows written design principles and, after every change, reads a short review of the map: flat ground, ruler-straight natural edges, lookalike buildings, paths that lead nowhere, and parts of your request the map does not show yet. It fixes what matters and tells you what it could not do.
- Pieces added by TaleSpire updates are used automatically, and asking for something the app has no name for finds the closest piece in your game.

### Changed

- Maps you made with 0.1.1 keep their layout. The new terrain, buildings and dressing are for new maps.
- The 2D map shows heights, cliffs, bridges, roof outlines and the water level.
- Release notes in the update notice are formatted (headings, lists, bold) instead of shown as raw text.
- The app includes the licence notices for its fonts and libraries (Settings ▸ About ▸ Third-party notices).

### Fixed

- The model list no longer fills up with rows that all read "Opus", "Sonnet" or "Fable". Other models show their full name behind a "Show other models" toggle.
- The AI's "look at the map image" step always timed out. It works again.
- Lava was built as ordinary cave floor, low walls and railings were left out, caves at the edge of the map had gaps in their walls, and a watchtower on posts was reported as sealed off.
- Fewer wasted AI turns: the AI is told when part of its plan changed nothing, and it checks every item of your request before saying it is done.

### Known limits

- Natural maps now have a ragged outline by default. Ask for a rectangular board (`outline: "rect"`) to turn it off.
- A "twisted" tower is built from stepped, offset blocks, not truly rotated ones, and "weathered" buildings are subtle.
- Rock ramps have not been tested yet for moving minis up and down.
- Maps saved by 0.1.2 may not open in 0.1.1.

## [0.1.1] - 2026-11-18

### Changed

- The settings icon is now a gear, so it no longer looks like the theme toggle's sun.
- The app now uses the same logo as the website, and the icon is sharper at small sizes.

### Fixed

- On Linux, the app window and taskbar now show the Slabyrinth icon instead of a generic one.
- On Windows, the running app now groups with its pinned taskbar or Start menu shortcut. If you pinned Slabyrinth while using 0.1.0, you may need to unpin it and pin it again.

## [0.1.0] - 2026-11-18

The first release.

### Added

- Describe a dungeon, crypt or tower by chatting with Claude, using your own Anthropic API key. Slabyrinth
  asks a few questions, keeps a design brief, and draws a first plan.
- Review the plan as a 2D map with a numbered room key, on one or several stacked levels. Edit it by
  chatting ("make room 3 bigger") or directly on the map; every change is a version you can undo,
  compare or restore.
- Approve a version and build it: Slabyrinth compiles the plan into TaleSpire slabs and guides you
  through pasting them, with "Copy & open TaleSpire".
- Export the map as a PNG (with or without the room key) and the room key as Markdown.
- Uses the asset catalog of your own TaleSpire install, or a small built-in set of pieces when TaleSpire
  isn't installed.
- Choose the Claude model and effort per conversation, with a cost estimate before you send and spend
  warnings you can set.
- Your API key is encrypted with your system's keychain and only ever sent to api.anthropic.com. Maps are
  plain files in your Documents folder and never contain the key.
- Dark and light themes, keyboard shortcuts, autosave with crash-safe writes.
- An "Update available" notice: at most once a day the app asks GitHub, anonymously, whether a newer
  version exists, and links to its release page. You can turn the check off in Settings ▸ About.
- Windows installer and portable build, Linux AppImage. The builds are not code-signed yet.

[Unreleased]: https://github.com/mwaboff/slabyrinth/compare/v0.8.1...HEAD
[0.8.1]: https://github.com/mwaboff/slabyrinth/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/mwaboff/slabyrinth/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/mwaboff/slabyrinth/compare/v0.6.1...v0.7.0
[0.6.1]: https://github.com/mwaboff/slabyrinth/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/mwaboff/slabyrinth/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/mwaboff/slabyrinth/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/mwaboff/slabyrinth/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/mwaboff/slabyrinth/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/mwaboff/slabyrinth/compare/v0.1.2...v0.2.0
[0.1.2]: https://github.com/mwaboff/slabyrinth/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/mwaboff/slabyrinth/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/mwaboff/slabyrinth/releases/tag/v0.1.0
