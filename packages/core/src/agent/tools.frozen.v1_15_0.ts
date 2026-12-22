/**
 * tools-1.15.0, published in 0.8.0 with sp-1.19.0 (generator 9), frozen: a conversation that started on this tools
 * version keeps these exact definitions (the bytes are part of the prompt-cache key). Generated from
 * TOOL_DEFINITIONS at release (tools.frozen.ts holds tools-1.7.0, tools.frozen.v1_8_0.ts tools-1.8.0,
 * tools.frozen.v1_9_0.ts tools-1.9.0, tools.frozen.v1_10_0.ts tools-1.10.0, tools.frozen.v1_11_0.ts tools-1.11.0,
 * tools.frozen.v1_12_0.ts tools-1.12.0, tools.frozen.v1_13_0.ts tools-1.13.0, tools.frozen.v1_14_0.ts tools-1.14.0);
 * never edit by hand. Edit TOOL_DEFINITIONS (tools.ts) for the next working version, tools-1.16.0, when generator 10
 * opens.
 */
import type { ToolDefinition } from "./tools";

export const TOOLS_1_15_0: readonly ToolDefinition[] = [
  {
    name: "update_brief",
    streamInput: false,
    description:
      "Record what you and the GM have agreed in the design brief card (map type, game system, party, footprint, levels, tone, must-include, avoid, theme). Call it whenever the conversation settles or changes one of these, in the same turn. Fields the GM set by hand are kept; the result tells you which were skipped.",
    inputSchema: {
      type: "object",
      required: ["set"],
      additionalProperties: false,
      properties: {
        set: {
          type: "object",
          additionalProperties: false,
          properties: {
            mapType: {
              type: "string",
            },
            system: {
              type: "string",
              enum: ["daggerheart", "dnd5e", "other"],
            },
            party: {
              type: "object",
              additionalProperties: false,
              properties: {
                tier: {
                  type: "integer",
                },
                level: {
                  type: "integer",
                },
                size: {
                  type: "integer",
                },
              },
            },
            footprint: {
              type: "object",
              required: ["preset", "widthSq", "heightSq"],
              additionalProperties: false,
              properties: {
                preset: {
                  type: "string",
                  enum: ["small", "medium", "large", "custom"],
                },
                widthSq: {
                  type: "integer",
                },
                heightSq: {
                  type: "integer",
                },
              },
            },
            levels: {
              type: "object",
              required: ["count", "names"],
              additionalProperties: false,
              properties: {
                count: {
                  type: "integer",
                },
                names: {
                  type: "array",
                  items: {
                    type: "string",
                  },
                },
              },
            },
            tone: {
              type: "string",
            },
            mustInclude: {
              type: "array",
              items: {
                type: "string",
              },
            },
            avoid: {
              type: "array",
              items: {
                type: "string",
              },
            },
            theme: {
              type: "string",
            },
          },
        },
      },
    },
  },
  {
    name: "ask_questions",
    streamInput: false,
    description:
      "Ask the GM up to 3 clarifying questions as a card with answer chips. Use at most once per turn and normally only once before the first draft; every question must state the default you will use if it is ignored. Your turn ends with this call — the answers arrive as its result together with the GM's next message. Do not repeat the questions in text.",
    inputSchema: {
      type: "object",
      required: ["questions"],
      additionalProperties: false,
      properties: {
        questions: {
          type: "array",
          minItems: 1,
          maxItems: 3,
          items: {
            type: "object",
            required: ["id", "text", "default", "options"],
            additionalProperties: false,
            properties: {
              id: {
                type: "string",
              },
              text: {
                type: "string",
              },
              default: {
                type: "string",
              },
              options: {
                type: "array",
                items: {
                  type: "string",
                },
                minItems: 2,
                maxItems: 4,
              },
            },
          },
        },
      },
    },
  },
  {
    name: "create_plan",
    streamInput: true,
    description:
      "Create the map plan from scratch (or replace it wholesale with replace=true). Assemblies are written with write_assembly after the plan exists; create_plan with replace keeps them. Call this once the GM has agreed on the brief, to produce the FIRST complete draft. For any later change use edit_plan instead — never re-send the whole plan to change a part of it. The app validates the plan; if it is rejected nothing changes and the result lists every problem with hints.",
    inputSchema: {
      type: "object",
      required: ["summary", "plan"],
      additionalProperties: false,
      properties: {
        replace: {
          type: "boolean",
          description: "Left out: false.",
        },
        summary: {
          type: "string",
          description: "≤ 80 chars, becomes the version label.",
        },
        changes: {
          type: "array",
          items: {
            type: "string",
          },
          maxItems: 6,
        },
        plan: {
          type: "object",
          required: ["title", "kind", "theme", "levels", "links"],
          additionalProperties: false,
          properties: {
            title: {
              type: "string",
            },
            summary: {
              type: "string",
            },
            kind: {
              type: "string",
              enum: ["dungeon", "cave", "building", "tower", "town", "outdoor", "mixed"],
            },
            seed: {
              type: "integer",
              description: "Optional root seed; omitted = app picks one.",
            },
            theme: {
              type: "string",
            },
            levels: {
              type: "array",
              items: {
                $ref: "#/$defs/level",
              },
              minItems: 1,
              maxItems: 8,
            },
            entryLevel: {
              type: "string",
            },
            links: {
              type: "array",
              items: {
                $ref: "#/$defs/link",
              },
            },
            notes: {
              type: "string",
            },
          },
        },
      },
      $defs: {
        shape: {
          description:
            "Cell-set shape. A cell is inside iff its center is inside. Prefer rect for rooms, route for corridors, cave/blob for organic spaces.",
          oneOf: [
            {
              type: "object",
              required: ["type", "x", "y", "w", "h"],
              additionalProperties: false,
              properties: {
                type: {
                  const: "rect",
                },
                x: {
                  type: "integer",
                },
                y: {
                  type: "integer",
                },
                w: {
                  type: "integer",
                },
                h: {
                  type: "integer",
                },
              },
            },
            {
              type: "object",
              required: ["type", "points"],
              additionalProperties: false,
              properties: {
                type: {
                  const: "polygon",
                },
                points: {
                  type: "array",
                  items: {
                    type: "array",
                    items: {
                      type: "integer",
                    },
                    minItems: 2,
                    maxItems: 2,
                    description: "[x, y] grid VERTEX (corner) coordinates.",
                  },
                  minItems: 3,
                  maxItems: 64,
                },
              },
            },
            {
              type: "object",
              required: ["type", "cx", "cy", "r"],
              additionalProperties: false,
              properties: {
                type: {
                  const: "circle",
                },
                cx: {
                  type: "number",
                },
                cy: {
                  type: "number",
                },
                r: {
                  type: "number",
                },
              },
            },
            {
              type: "object",
              required: ["type", "cx", "cy", "rx", "ry"],
              additionalProperties: false,
              properties: {
                type: {
                  const: "ellipse",
                },
                cx: {
                  type: "number",
                },
                cy: {
                  type: "number",
                },
                rx: {
                  type: "number",
                },
                ry: {
                  type: "number",
                },
              },
            },
            {
              type: "object",
              required: ["type", "cx", "cy", "r"],
              additionalProperties: false,
              properties: {
                type: {
                  const: "blob",
                },
                cx: {
                  type: "number",
                },
                cy: {
                  type: "number",
                },
                r: {
                  type: "number",
                },
                roughness: {
                  type: "number",
                  description: "0..1, default 0.35",
                },
                seed: {
                  type: "integer",
                },
              },
            },
            {
              type: "object",
              required: ["type", "x", "y", "w", "h"],
              additionalProperties: false,
              properties: {
                type: {
                  const: "cave",
                },
                x: {
                  type: "integer",
                },
                y: {
                  type: "integer",
                },
                w: {
                  type: "integer",
                },
                h: {
                  type: "integer",
                },
                fill: {
                  type: "number",
                  description: "0.3..0.7, default 0.45",
                },
                steps: {
                  type: "integer",
                  description: "0..8, default 4",
                },
                seed: {
                  type: "integer",
                },
              },
            },
            {
              type: "object",
              required: ["type", "x", "y", "rows"],
              additionalProperties: false,
              properties: {
                type: {
                  const: "cells",
                },
                x: {
                  type: "integer",
                },
                y: {
                  type: "integer",
                },
                rows: {
                  type: "array",
                  items: {
                    type: "string",
                  },
                  maxItems: 64,
                  description: "'#' = in, '.' = out; ≤ 64×64",
                },
              },
            },
            {
              type: "object",
              required: ["type", "points"],
              additionalProperties: false,
              properties: {
                type: {
                  const: "path",
                },
                points: {
                  type: "array",
                  items: {
                    type: "array",
                    items: {
                      type: "integer",
                    },
                    minItems: 2,
                    maxItems: 2,
                    description: "[x, y] cell coordinates (x east, y south).",
                  },
                  minItems: 2,
                },
                width: {
                  type: "integer",
                  description: "1..5, default 1",
                },
              },
              description: "Thick polyline through cell centers; consecutive points axis-aligned.",
            },
            {
              type: "object",
              required: ["type", "from", "to"],
              additionalProperties: false,
              properties: {
                type: {
                  const: "route",
                },
                from: {
                  oneOf: [
                    {
                      type: "string",
                      pattern: "^[a-z][a-z0-9_]{0,31}$",
                      description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                    },
                    {
                      type: "array",
                      items: {
                        type: "integer",
                      },
                      minItems: 2,
                      maxItems: 2,
                      description: "[x, y] cell coordinates (x east, y south).",
                    },
                  ],
                },
                to: {
                  oneOf: [
                    {
                      type: "string",
                      pattern: "^[a-z][a-z0-9_]{0,31}$",
                      description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                    },
                    {
                      type: "array",
                      items: {
                        type: "integer",
                      },
                      minItems: 2,
                      maxItems: 2,
                      description: "[x, y] cell coordinates (x east, y south).",
                    },
                  ],
                },
                width: {
                  type: "integer",
                  enum: [1, 2, 3],
                },
                bend: {
                  type: "string",
                  enum: ["hv", "vh"],
                },
                openings: {
                  type: "string",
                  enum: [
                    "door",
                    "double_door",
                    "locked_door",
                    "secret_door",
                    "portcullis",
                    "archway",
                    "open",
                    "window",
                    "arrow_slit",
                    "bars",
                  ],
                },
              },
              description:
                "L-shaped corridor between two areas (or cells); never overwrites other areas; auto-adds openings where it meets them.",
            },
          ],
        },
        area: {
          type: "object",
          required: ["id", "kind", "shape"],
          additionalProperties: false,
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
              description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
            },
            kind: {
              type: "string",
              enum: ["room", "corridor", "cave", "building", "courtyard", "zone", "bridge"],
              description:
                "zone = names cells only (never changes floor, height or walls). bridge = a walkable deck over a drop: open air under it, railings on the sides facing the drop, deck height = floorHeight or the floor at its ends; list it AFTER the areas it crosses.",
            },
            name: {
              type: "string",
            },
            key: {
              type: "string",
              description: 'Room-key label, e.g. "1" or "A3".',
            },
            shape: {
              $ref: "#/$defs/shape",
            },
            floor: {
              type: "string",
              enum: [
                "flagstone",
                "stone_tile",
                "marble",
                "brick",
                "cobble",
                "wood_plank",
                "carpet",
                "rock",
                "dirt",
                "grass",
                "sand",
                "gravel",
                "mud",
                "snow",
                "ice",
                "swamp",
                "water_shallow",
                "water_deep",
                "lava",
                "bridge_wood",
                "asphalt",
                "concrete",
                "none",
              ],
              description:
                "Omitted = the theme default. Generator 4, a room on a solid-base level: leave it off and the room takes a floor from its purpose in the theme's floor family, unlike its neighbours' where it can; a passage or an abandoned room keeps the default. Name a floor only to choose one (naming the theme default counts as leaving it off).",
            },
            floorHeight: {
              type: "number",
              description:
                "Tiles relative to the level, multiple of 0.25, -4..4 (dais 0.5, pit -1). Omitted = keep the height underneath (e.g. from a height op). Generator 4: a room on a solid-base level that a corridor opens into (an opening, a route ending on it, or no wall between) sits a quarter tile above it when this is omitted; 0 keeps it level.",
            },
            walls: {
              type: "string",
              enum: ["auto", "perimeter", "none"],
            },
            wallStyle: {
              type: "string",
              enum: [
                "wall",
                "stone",
                "brick",
                "wood",
                "cave_rock",
                "plaster",
                "palisade",
                "fence",
                "hedge",
                "low_wall",
                "railing",
                "iron_bars",
                "ruined",
                "railing_stone",
                "concrete",
                "metal",
                "panel",
                "marble",
                "dark_stone",
                "timber",
              ],
            },
            wallHeight: {
              type: "number",
              description: "Tiles (1 = 5 ft), multiple of 0.25.",
            },
            labelAt: {
              type: "array",
              items: {
                type: "integer",
              },
              minItems: 2,
              maxItems: 2,
              description: "[x, y] cell coordinates (x east, y south).",
            },
            theme: {
              type: "string",
            },
            notes: {
              type: "string",
            },
            readAloud: {
              type: "string",
              description: "Boxed text read to players on entry.",
            },
            encounter: {
              type: "string",
              description: "Encounter line(s) in the brief's game system.",
            },
            tags: {
              type: "array",
              items: {
                type: "string",
              },
            },
            purpose: {
              type: "string",
              enum: [
                "tavern",
                "dining",
                "kitchen",
                "library",
                "study",
                "armoury",
                "barracks",
                "bedroom",
                "storeroom",
                "shrine",
                "crypt",
                "prison",
                "forge",
                "laboratory",
                "treasury",
                "washroom",
                "throne_room",
                "ruin",
                "passage",
              ],
              description:
                "Generator 4: set it only when the name does not say what the room is for (its outline line says how it reads); it wins over the name, tags and notes. Generator 5: the name also picks kinds this list lacks (shop, stable, lounge or parlour, classroom, command, ward or infirmary); leave purpose off for those. Generator 9: a name with a word that often means something else (Entrance hall, Lower cells) and nothing in the map to back it settles no use: set purpose, or the room gets plain furniture.",
            },
            light: {
              type: "string",
              enum: ["dark", "dim", "moderate", "bright", "flooded"],
              description:
                "Generator 5: how many lights mark the place in use, dark (none) to flooded; not the board's brightness. Omitted = read from its words, else the place around it.",
            },
            condition: {
              type: "string",
              enum: ["intact", "weathered", "ramshackle", "ruined"],
              description:
                "Generator 5: how kept the place is (a ruined room is rubble, sparsely dressed). Omitted = read from its words, else the place around it.",
            },
            wealth: {
              type: "string",
              enum: ["poor", "modest", "wealthy", "lavish"],
              description:
                "Generator 5: how plain or rich its trims and contents are. Omitted = read from its words, else the place around it.",
            },
            railing: {
              type: "string",
              enum: [
                "wall",
                "stone",
                "brick",
                "wood",
                "cave_rock",
                "plaster",
                "palisade",
                "fence",
                "hedge",
                "low_wall",
                "railing",
                "iron_bars",
                "ruined",
                "railing_stone",
                "concrete",
                "metal",
                "panel",
                "marble",
                "dark_stone",
                "timber",
                "none",
              ],
              description:
                "bridge only: railing style on the edges facing the drop (default low_wall; ruined for a crumbling bridge).",
            },
            broken: {
              type: "array",
              items: {
                type: "array",
                items: {
                  type: "integer",
                },
                minItems: 2,
                maxItems: 2,
                description: "[x, y] cell coordinates (x east, y south).",
              },
              maxItems: 64,
              description: "bridge only: deck cells that have fallen away.",
            },
            crumble: {
              type: "number",
              description:
                "bridge only: 0..0.6 fraction of deck cells crumbled away; a way across always remains.",
            },
            span: {
              type: "string",
              enum: ["arch", "flat", "plank", "natural"],
              description:
                "bridge only: arch (stone, rises to the middle, piers, parapet), flat, plank (wood, sags, rope railing), natural (rock span or fallen column). Default by floor. A bridge whose ends touch floors at different heights becomes an inclined span with steps.",
            },
            arch: {
              type: "number",
              description: "bridge only: rise of the middle above the ends, tiles 0..2.",
            },
          },
        },
        opening: {
          type: "object",
          required: ["id", "kind"],
          additionalProperties: false,
          description:
            "Give EITHER between (preferred) OR at. secret_door is a wall that looks solid to players and opens only for the GM (always gmOnly): use it for a hidden shrine, vault or escape, with the room behind reached some other way too if players must be able to find it. Generator 4 builds it as one wall piece standing in the doorway; the build notes tell the GM which piece to delete in TaleSpire to open the way.",
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
              description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
            },
            kind: {
              type: "string",
              enum: [
                "door",
                "double_door",
                "locked_door",
                "secret_door",
                "portcullis",
                "archway",
                "open",
                "window",
                "arrow_slit",
                "bars",
              ],
            },
            between: {
              type: "array",
              items: {
                type: "string",
              },
              minItems: 2,
              maxItems: 2,
              description: '[areaId, areaId|"@outside"]',
            },
            position: {
              type: "number",
              description: "0..1 along the shared boundary, default 0.5",
            },
            at: {
              type: "object",
              required: ["x", "y", "side"],
              additionalProperties: false,
              properties: {
                x: {
                  type: "integer",
                },
                y: {
                  type: "integer",
                },
                side: {
                  type: "string",
                  enum: ["N", "E", "S", "W"],
                },
              },
            },
            width: {
              type: "integer",
              enum: [1, 2, 3],
            },
            label: {
              type: "string",
            },
            notes: {
              type: "string",
            },
            gmOnly: {
              type: "boolean",
            },
          },
        },
        wallRun: {
          type: "object",
          required: ["id", "op", "points"],
          additionalProperties: false,
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
              description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
            },
            op: {
              type: "string",
              enum: ["add", "remove"],
            },
            points: {
              type: "array",
              items: {
                type: "array",
                items: {
                  type: "integer",
                },
                minItems: 2,
                maxItems: 2,
                description: "[x, y] grid VERTEX (corner) coordinates.",
              },
              minItems: 2,
              maxItems: 64,
            },
            style: {
              type: "string",
              enum: [
                "wall",
                "stone",
                "brick",
                "wood",
                "cave_rock",
                "plaster",
                "palisade",
                "fence",
                "hedge",
                "low_wall",
                "railing",
                "iron_bars",
                "ruined",
                "railing_stone",
                "concrete",
                "metal",
                "panel",
                "marble",
                "dark_stone",
                "timber",
              ],
            },
            height: {
              type: "number",
              description: "Tiles (1 = 5 ft), multiple of 0.25.",
            },
          },
        },
        feature: {
          type: "object",
          required: ["id", "type", "at"],
          additionalProperties: false,
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
              description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
            },
            type: {
              type: "string",
              enum: [
                "table",
                "round_table",
                "chair",
                "bench",
                "stool",
                "bed",
                "bunk_bed",
                "wardrobe",
                "bookshelf",
                "desk",
                "chest",
                "barrel",
                "crate",
                "sack",
                "shelf",
                "counter",
                "bar_counter",
                "throne",
                "rug",
                "cauldron",
                "anvil",
                "forge",
                "weapon_rack",
                "armor_stand",
                "cage",
                "stocks",
                "pillar",
                "statue",
                "altar",
                "fountain",
                "well",
                "brazier",
                "torch_wall",
                "candelabra",
                "banner_wall",
                "painting_wall",
                "sarcophagus",
                "coffin",
                "tomb",
                "bones",
                "rubble",
                "web",
                "debris",
                "pool",
                "lever",
                "trap",
                "trap_plate",
                "chandelier",
                "tree",
                "dead_tree",
                "pine_tree",
                "bush",
                "rock",
                "boulder",
                "stump",
                "log",
                "mushroom",
                "flowers",
                "tall_grass",
                "reeds",
                "campfire",
                "tent",
                "cart",
                "wagon",
                "fence_post",
                "signpost",
                "standing_stone",
                "grave",
                "stalagmite",
                "stalactite",
                "rock_formation",
                "cave_in",
                "crystal",
                "giant_mushroom",
                "root",
                "root_large",
                "roots_wall",
                "vines",
                "tree_large",
                "candles",
                "skull_pile",
                "spawn_point",
                "torch_floor",
                "lantern",
                "magic_fire",
                "lava_glow",
                "fire_pit",
                "monolith",
                "cave_column",
                "statue_large",
                "mine_cart",
                "rails",
                "mine_support",
                "chains",
                "landmark",
                "tall_marker",
                "formation",
                "cluster_tall",
                "undergrowth",
                "ground_cover",
                "accent_light",
                "edge_dressing",
                "small_detail",
                "wall_dressing",
                "bank_dressing",
                "jetty",
                "vehicle",
                "seating",
                "signage",
                "cliff_face",
                "cliff_crest",
                "stall",
                "goods",
                "overhead",
                "line_post",
                "clutter",
                "shelf_line",
                "custom",
              ],
              description:
                "Generator 4: clutter is the small things a room's dressing stands on its furniture (variant table, study, store, tools or shelf) and shelf_line a wall shelf plank for them (needs wall); a room dressed by default or by a preset already has both.",
            },
            at: {
              type: "array",
              items: {
                type: "integer",
              },
              minItems: 2,
              maxItems: 2,
              description: "[x, y] cell coordinates (x east, y south).",
            },
            rot: {
              type: "integer",
              enum: [0, 90, 180, 270],
              description:
                "Quarter turns clockwise seen from above (north up). A piece with a front (furniture, a custom piece) faces south (+y) at 0, west at 90, north at 180, east at 270; a wall-mounted piece faces out of its wall. Pieces without a front (logs, rubble, rocks, trees) are only turned by it, and some ignore it. compile_preview's customPieces says which side a custom piece faces as built; check others in the 3D look.",
            },
            size: {
              type: "array",
              items: {
                type: "integer",
              },
              minItems: 2,
              maxItems: 2,
              description:
                "Cells [w, h] before rot: at rot 90 or 270 the feature covers h cells west-east and w north-south. Leave it off for a named type (the piece keeps its own footprint). For custom, the size of the thing: only an asset within about nine times its area either way is taken. On a footprint longer one way than the other, a piece is turned a further quarter when that lays its long side along the footprint's.",
            },
            wall: {
              type: "string",
              enum: ["N", "E", "S", "W"],
            },
            lift: {
              type: "number",
              description: "Tiles (1 = 5 ft), multiple of 0.25.",
            },
            variant: {
              type: "string",
            },
            hint: {
              type: "string",
              description:
                'Required for type "custom": a plain noun that is a whole word of the game asset\'s name ("wheel", "anchor", "skull"); its last word must be in the name.',
            },
            label: {
              type: "string",
            },
            notes: {
              type: "string",
            },
            gmOnly: {
              type: "boolean",
            },
          },
        },
        terrain: {
          oneOf: [
            {
              type: "object",
              required: ["id", "op", "shape", "material"],
              additionalProperties: false,
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "paint",
                },
                shape: {
                  $ref: "#/$defs/shape",
                },
                material: {
                  type: "string",
                  enum: [
                    "flagstone",
                    "stone_tile",
                    "marble",
                    "brick",
                    "cobble",
                    "wood_plank",
                    "carpet",
                    "rock",
                    "dirt",
                    "grass",
                    "sand",
                    "gravel",
                    "mud",
                    "snow",
                    "ice",
                    "swamp",
                    "water_shallow",
                    "water_deep",
                    "lava",
                    "bridge_wood",
                    "asphalt",
                    "concrete",
                  ],
                },
                layer: {
                  type: "string",
                  enum: ["under", "over"],
                  description:
                    "under (default) = applied before the areas: paint/noise/path under are replaced wherever an area sets its floor (use under for outdoor ground and roads); a height op under sets the ground height that areas without floorHeight inherit. over = applied after the areas, on their floor (water or lava in a cave, a dais or pit inside a room).",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op", "shape"],
              additionalProperties: false,
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "height",
                },
                shape: {
                  $ref: "#/$defs/shape",
                },
                delta: {
                  type: "number",
                  description: "Tiles (1 = 5 ft), multiple of 0.25.",
                },
                set: {
                  type: "number",
                  description: "Tiles (1 = 5 ft), multiple of 0.25.",
                },
                smooth: {
                  type: "integer",
                },
                layer: {
                  type: "string",
                  enum: ["under", "over"],
                  description:
                    "under (default) = applied before the areas: paint/noise/path under are replaced wherever an area sets its floor (use under for outdoor ground and roads); a height op under sets the ground height that areas without floorHeight inherit. over = applied after the areas, on their floor (water or lava in a cave, a dais or pit inside a room).",
                },
                edge: {
                  type: "string",
                  enum: ["ragged", "clean"],
                  description: "ragged breaks the outline (natural ground; default on open-air levels).",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op", "shape", "material", "coverage"],
              additionalProperties: false,
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "noise",
                },
                shape: {
                  $ref: "#/$defs/shape",
                },
                material: {
                  type: "string",
                  enum: [
                    "flagstone",
                    "stone_tile",
                    "marble",
                    "brick",
                    "cobble",
                    "wood_plank",
                    "carpet",
                    "rock",
                    "dirt",
                    "grass",
                    "sand",
                    "gravel",
                    "mud",
                    "snow",
                    "ice",
                    "swamp",
                    "water_shallow",
                    "water_deep",
                    "lava",
                    "bridge_wood",
                    "asphalt",
                    "concrete",
                  ],
                },
                coverage: {
                  type: "number",
                },
                scale: {
                  type: "integer",
                },
                seed: {
                  type: "integer",
                },
                layer: {
                  type: "string",
                  enum: ["under", "over"],
                  description:
                    "under (default) = applied before the areas: paint/noise/path under are replaced wherever an area sets its floor (use under for outdoor ground and roads); a height op under sets the ground height that areas without floorHeight inherit. over = applied after the areas, on their floor (water or lava in a cave, a dais or pit inside a room).",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op", "width", "material"],
              additionalProperties: false,
              description:
                "Road, trail, track or stream bed of a material along a line: give points (cell centres), or connect (area ids, feature ids or [x,y] cells joined in order, winding with jitter). kerb edges it with kerb pieces. Generator 7: where it crosses a rise it gets a way up there by itself (a slope, steps or a ladder, by the run free of buildings in front of and behind the edge).",
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "path",
                },
                points: {
                  type: "array",
                  items: {
                    type: "array",
                    items: {
                      type: "integer",
                    },
                    minItems: 2,
                    maxItems: 2,
                    description: "[x, y] cell coordinates (x east, y south).",
                  },
                  minItems: 2,
                },
                connect: {
                  type: "array",
                  items: {
                    oneOf: [
                      {
                        type: "string",
                      },
                      {
                        type: "array",
                        items: {
                          type: "integer",
                        },
                        minItems: 2,
                        maxItems: 2,
                        description: "[x, y] cell coordinates (x east, y south).",
                      },
                    ],
                  },
                  minItems: 2,
                  maxItems: 16,
                },
                width: {
                  type: "integer",
                },
                material: {
                  type: "string",
                  enum: [
                    "flagstone",
                    "stone_tile",
                    "marble",
                    "brick",
                    "cobble",
                    "wood_plank",
                    "carpet",
                    "rock",
                    "dirt",
                    "grass",
                    "sand",
                    "gravel",
                    "mud",
                    "snow",
                    "ice",
                    "swamp",
                    "water_shallow",
                    "water_deep",
                    "lava",
                    "bridge_wood",
                    "asphalt",
                    "concrete",
                  ],
                },
                jitter: {
                  type: "number",
                },
                seed: {
                  type: "integer",
                },
                layer: {
                  type: "string",
                  enum: ["under", "over"],
                  description:
                    "under (default) = applied before the areas: paint/noise/path under are replaced wherever an area sets its floor (use under for outdoor ground and roads); a height op under sets the ground height that areas without floorHeight inherit. over = applied after the areas, on their floor (water or lava in a cave, a dais or pit inside a room).",
                },
                kerb: {
                  type: "boolean",
                  description: "Broken kerb stones here and there along the path's edges.",
                },
                style: {
                  type: "string",
                  enum: ["natural", "straight"],
                  description:
                    "natural winds and varies in width (default for dirt, gravel, grass, sand, mud, snow, rock); straight for paved roads and corridors.",
                },
                sidewalk: {
                  type: "object",
                  required: ["width", "material"],
                  additionalProperties: false,
                  description:
                    "Makes the path a road (straight, no jitter) with a raised pavement on both sides and kerbs between (kerb false turns them off).",
                  properties: {
                    width: {
                      type: "integer",
                    },
                    material: {
                      type: "string",
                      enum: [
                        "flagstone",
                        "stone_tile",
                        "marble",
                        "brick",
                        "cobble",
                        "wood_plank",
                        "carpet",
                        "rock",
                        "dirt",
                        "grass",
                        "sand",
                        "gravel",
                        "mud",
                        "snow",
                        "ice",
                        "swamp",
                        "water_shallow",
                        "water_deep",
                        "lava",
                        "bridge_wood",
                        "asphalt",
                        "concrete",
                      ],
                    },
                    raise: {
                      type: "number",
                      description: "pavement height above the road, tiles (default 0.25)",
                    },
                  },
                },
                crossings: {
                  type: "array",
                  items: {
                    type: "number",
                  },
                  description:
                    "Pedestrian crossings at these fractions of the road's length (0..1); makes the path a road.",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op", "feature", "density"],
              additionalProperties: false,
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "scatter",
                },
                feature: {
                  type: "string",
                  enum: [
                    "table",
                    "round_table",
                    "chair",
                    "bench",
                    "stool",
                    "bed",
                    "bunk_bed",
                    "wardrobe",
                    "bookshelf",
                    "desk",
                    "chest",
                    "barrel",
                    "crate",
                    "sack",
                    "shelf",
                    "counter",
                    "bar_counter",
                    "throne",
                    "rug",
                    "cauldron",
                    "anvil",
                    "forge",
                    "weapon_rack",
                    "armor_stand",
                    "cage",
                    "stocks",
                    "pillar",
                    "statue",
                    "altar",
                    "fountain",
                    "well",
                    "brazier",
                    "torch_wall",
                    "candelabra",
                    "banner_wall",
                    "painting_wall",
                    "sarcophagus",
                    "coffin",
                    "tomb",
                    "bones",
                    "rubble",
                    "web",
                    "debris",
                    "pool",
                    "lever",
                    "trap",
                    "trap_plate",
                    "chandelier",
                    "tree",
                    "dead_tree",
                    "pine_tree",
                    "bush",
                    "rock",
                    "boulder",
                    "stump",
                    "log",
                    "mushroom",
                    "flowers",
                    "tall_grass",
                    "reeds",
                    "campfire",
                    "tent",
                    "cart",
                    "wagon",
                    "fence_post",
                    "signpost",
                    "standing_stone",
                    "grave",
                    "stalagmite",
                    "stalactite",
                    "rock_formation",
                    "cave_in",
                    "crystal",
                    "giant_mushroom",
                    "root",
                    "root_large",
                    "roots_wall",
                    "vines",
                    "tree_large",
                    "candles",
                    "skull_pile",
                    "spawn_point",
                    "torch_floor",
                    "lantern",
                    "magic_fire",
                    "lava_glow",
                    "fire_pit",
                    "monolith",
                    "cave_column",
                    "statue_large",
                    "mine_cart",
                    "rails",
                    "mine_support",
                    "chains",
                    "landmark",
                    "tall_marker",
                    "formation",
                    "cluster_tall",
                    "undergrowth",
                    "ground_cover",
                    "accent_light",
                    "edge_dressing",
                    "small_detail",
                    "wall_dressing",
                    "bank_dressing",
                    "jetty",
                    "vehicle",
                    "seating",
                    "signage",
                    "cliff_face",
                    "cliff_crest",
                    "stall",
                    "goods",
                    "overhead",
                    "line_post",
                    "clutter",
                    "shelf_line",
                    "custom",
                  ],
                },
                shape: {
                  $ref: "#/$defs/shape",
                },
                exclude: {
                  type: "array",
                  items: {
                    $ref: "#/$defs/shape",
                  },
                  maxItems: 8,
                },
                density: {
                  type: "number",
                  description: "0..1",
                },
                minSpacing: {
                  type: "integer",
                },
                avoid: {
                  type: "array",
                  items: {
                    type: "string",
                    enum: ["water", "paths", "areas", "walls", "features", "links"],
                  },
                },
                variants: {
                  type: "array",
                  items: {
                    type: "string",
                  },
                },
                randomRotation: {
                  type: "boolean",
                },
                seed: {
                  type: "integer",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op", "preset"],
              additionalProperties: false,
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "dress",
                },
                area: {
                  type: "string",
                  description:
                    "area: optional on generator 2 — leave it out (or give the level id) to dress the whole level: the open ground and each zone.",
                },
                preset: {
                  type: "string",
                  enum: [
                    "tavern",
                    "library",
                    "barracks",
                    "bedroom",
                    "kitchen",
                    "storeroom",
                    "throne_room",
                    "shrine",
                    "crypt",
                    "prison",
                    "forge",
                    "laboratory",
                    "treasury",
                    "ruin",
                    "camp",
                    "ritual_circle",
                    "overgrown",
                    "cavern",
                    "collapse",
                    "crystal_grotto",
                    "campsite",
                    "shrine_ruin",
                    "bone_pit",
                    "mine_works",
                    "mushroom_grove",
                    "barricade",
                    "natural_clusters",
                    "woodland",
                    "forest",
                    "dense_forest",
                    "street",
                    "alley",
                    "plaza",
                  ],
                  description:
                    "Generator 4: a room preset (tavern to treasury in this list) furnishes and lights the room as that purpose, the way a room named for it is dressed by default (density 0.5 is the default amount); use one to choose the purpose or the amount.",
                },
                density: {
                  type: "number",
                },
                seed: {
                  type: "integer",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op", "points", "width"],
              additionalProperties: false,
              description:
                "A meandering trench cut into the floor of the areas it crosses (always applied after the areas): a chasm, crevasse, ravine or rift, and also a stream or river bed (floor water_shallow, depth 0.5..1) or a dry gully. Cliff sides, optional bridges across.",
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "chasm",
                },
                points: {
                  type: "array",
                  items: {
                    type: "array",
                    items: {
                      type: "integer",
                    },
                    minItems: 2,
                    maxItems: 2,
                    description: "[x, y] cell coordinates (x east, y south).",
                  },
                  minItems: 2,
                  maxItems: 64,
                  description:
                    "Course as cell centres, any direction; run it from wall to wall across the room.",
                },
                width: {
                  type: "number",
                  description: "Average width in cells, 1..12.",
                },
                depth: {
                  type: "number",
                  description: "Tiles below the floor, 0.5..4, multiple of 0.25 (default 3).",
                },
                meander: {
                  type: "number",
                  description: "0..1 (default 0.5): how much the course and the banks wander.",
                },
                floor: {
                  type: "string",
                  enum: [
                    "flagstone",
                    "stone_tile",
                    "marble",
                    "brick",
                    "cobble",
                    "wood_plank",
                    "carpet",
                    "rock",
                    "dirt",
                    "grass",
                    "sand",
                    "gravel",
                    "mud",
                    "snow",
                    "ice",
                    "swamp",
                    "water_shallow",
                    "water_deep",
                    "lava",
                    "bridge_wood",
                    "asphalt",
                    "concrete",
                    "none",
                  ],
                  description:
                    "Bottom: lava, water_deep, water_shallow, rock… (default: keep the floor); none = bottomless.",
                },
                bridges: {
                  type: "array",
                  maxItems: 4,
                  items: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      at: {
                        type: "number",
                        description: "0..1 along the chasm (default 0.5).",
                      },
                      width: {
                        type: "integer",
                        description: "1..4 cells (default 2).",
                      },
                      floor: {
                        type: "string",
                        enum: [
                          "flagstone",
                          "stone_tile",
                          "marble",
                          "brick",
                          "cobble",
                          "wood_plank",
                          "carpet",
                          "rock",
                          "dirt",
                          "grass",
                          "sand",
                          "gravel",
                          "mud",
                          "snow",
                          "ice",
                          "swamp",
                          "water_shallow",
                          "water_deep",
                          "lava",
                          "bridge_wood",
                          "asphalt",
                          "concrete",
                        ],
                        description: "Deck material (default flagstone).",
                      },
                      railing: {
                        type: "string",
                        enum: [
                          "wall",
                          "stone",
                          "brick",
                          "wood",
                          "cave_rock",
                          "plaster",
                          "palisade",
                          "fence",
                          "hedge",
                          "low_wall",
                          "railing",
                          "iron_bars",
                          "ruined",
                          "railing_stone",
                          "concrete",
                          "metal",
                          "panel",
                          "marble",
                          "dark_stone",
                          "timber",
                          "none",
                        ],
                        description: "default low_wall; ruined suits an old bridge.",
                      },
                      crumble: {
                        type: "number",
                        description:
                          "0..0.6 fraction of the deck crumbled away (a way across always remains).",
                      },
                      span: {
                        type: "string",
                        enum: ["arch", "flat", "plank", "natural"],
                        description: "default arch (stone) or plank (wood floor).",
                      },
                      arch: {
                        type: "number",
                        description: "rise of the middle above the ends, tiles 0..2.",
                      },
                    },
                  },
                },
                seed: {
                  type: "integer",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op", "shape"],
              additionalProperties: false,
              description:
                "Tiered platform: dais, stepped pyramid, terrace, raised walkway, plateau; negative rise = sunken pit or amphitheatre. Rings each inset cells inside the one below and rise tiles higher. Cut into open floor (after the areas). Steps of 0.5 are walkable everywhere; stairs adds a flight on those sides.",
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "platform",
                },
                shape: {
                  $ref: "#/$defs/shape",
                },
                tiers: {
                  type: "integer",
                  description: "1..5 (default 3).",
                },
                rise: {
                  type: "number",
                  description: "Tiles per tier, -2..2, not 0, multiple of 0.25 (default 0.5).",
                },
                inset: {
                  type: "integer",
                  description: "Cells each tier steps in, 1..4 (default 1).",
                },
                material: {
                  type: "string",
                  enum: [
                    "flagstone",
                    "stone_tile",
                    "marble",
                    "brick",
                    "cobble",
                    "wood_plank",
                    "carpet",
                    "rock",
                    "dirt",
                    "grass",
                    "sand",
                    "gravel",
                    "mud",
                    "snow",
                    "ice",
                    "swamp",
                    "water_shallow",
                    "water_deep",
                    "lava",
                    "bridge_wood",
                    "asphalt",
                    "concrete",
                  ],
                },
                topMaterial: {
                  type: "string",
                  enum: [
                    "flagstone",
                    "stone_tile",
                    "marble",
                    "brick",
                    "cobble",
                    "wood_plank",
                    "carpet",
                    "rock",
                    "dirt",
                    "grass",
                    "sand",
                    "gravel",
                    "mud",
                    "snow",
                    "ice",
                    "swamp",
                    "water_shallow",
                    "water_deep",
                    "lava",
                    "bridge_wood",
                    "asphalt",
                    "concrete",
                  ],
                },
                stairs: {
                  type: "array",
                  items: {
                    type: "string",
                    enum: ["N", "E", "S", "W"],
                  },
                  maxItems: 4,
                  description: "Sides that get a 2-wide flight of steps to the top.",
                },
                edge: {
                  type: "string",
                  enum: ["ragged", "clean"],
                  description:
                    "ragged = organic wandering contours (mounds, terraces, hills; default on open-air levels for natural materials); clean = crisp built tiers (daises).",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op", "from", "to"],
              additionalProperties: false,
              description:
                "A straight flight of steps between two floor cells on one row or column, at any two heights (ledge to floor, into a dry chasm, up to a terrace or plateau). The cells between step evenly; every step is walkable. Give it at least a cell of run per tile of climb; a step of more than 1.25 tiles is built as a ladder. Generator 7: stairs whose ends do not climb are laid across the nearest rise within 6 cells along their line, so put the ends well either side of a ragged edge.",
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "stairs",
                },
                from: {
                  type: "array",
                  items: {
                    type: "integer",
                  },
                  minItems: 2,
                  maxItems: 2,
                  description: "[x, y] cell coordinates (x east, y south).",
                },
                to: {
                  type: "array",
                  items: {
                    type: "integer",
                  },
                  minItems: 2,
                  maxItems: 2,
                  description: "[x, y] cell coordinates (x east, y south).",
                },
                width: {
                  type: "integer",
                  minimum: 1,
                  maximum: 6,
                  description: "Stairs 1..3 (default 1); a ramp 3..6 (default 4).",
                },
                style: {
                  type: "string",
                  enum: ["stairs", "ramp"],
                  description:
                    "stairs (default): a flight of steps. ramp (generator 2): a rock ramp cut through a cliff, 3..6 cells wide, in any direction (a diagonal suits it), climbing at most 1 tile per 2.5 cells, so it needs a long run. An option for a natural slope where stairs would look built; whether minis walk it in game is not yet confirmed.",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op"],
              additionalProperties: false,
              description:
                "Uneven ground: gentle seeded bumps and hollows that stay walkable. Leave fighting space and paths out with exclude.",
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "uneven",
                },
                shape: {
                  $ref: "#/$defs/shape",
                },
                exclude: {
                  type: "array",
                  items: {
                    $ref: "#/$defs/shape",
                  },
                  maxItems: 8,
                },
                amount: {
                  type: "number",
                  description: "Largest change in tiles, 0.25..1 (default 0.5).",
                },
                scale: {
                  type: "number",
                  description: "Bump size in cells, 3..12 (default 6).",
                },
                seed: {
                  type: "integer",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op", "shape"],
              additionalProperties: false,
              description:
                "Outcrop: a rock mass, column, crag or buttress rising out of the floor with cliff sides (any setting).",
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "outcrop",
                },
                shape: {
                  $ref: "#/$defs/shape",
                },
                height: {
                  type: "number",
                  description: "Tiles, 0.5..4 (default 2).",
                },
                material: {
                  type: "string",
                  enum: [
                    "flagstone",
                    "stone_tile",
                    "marble",
                    "brick",
                    "cobble",
                    "wood_plank",
                    "carpet",
                    "rock",
                    "dirt",
                    "grass",
                    "sand",
                    "gravel",
                    "mud",
                    "snow",
                    "ice",
                    "swamp",
                    "water_shallow",
                    "water_deep",
                    "lava",
                    "bridge_wood",
                    "asphalt",
                    "concrete",
                  ],
                  description: "Top surface (default rock).",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op", "shape"],
              additionalProperties: false,
              description:
                'Generator 3. An opening in the floor of this level so the level below shows through: a collapsed floor, a shaft, a gallery or balcony looking down into a hall. Put it inside a room of the upper level, over open floor of a room on the level below (stack the levels by elevation, one storey = 2.5). No wall is built round it (unlike an area with floor "none"): the edge gets a low railing or broken rim, a collapse gets a ragged outline and a heap of rubble on the floor below, and the build checks the cells beneath are open floor.',
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "floor_opening",
                },
                shape: {
                  $ref: "#/$defs/shape",
                },
                kind: {
                  type: "string",
                  enum: ["collapse", "shaft", "balcony"],
                  description:
                    "collapse (default): ragged hole, broken edge, rubble below. shaft: clean hole with a railing. balcony: like shaft, for a gallery over a room.",
                },
                edge: {
                  type: "string",
                  enum: ["ragged", "clean"],
                  description: "Outline (default: ragged for a collapse, clean otherwise).",
                },
                rim: {
                  type: "string",
                  enum: [
                    "wall",
                    "stone",
                    "brick",
                    "wood",
                    "cave_rock",
                    "plaster",
                    "palisade",
                    "fence",
                    "hedge",
                    "low_wall",
                    "railing",
                    "iron_bars",
                    "ruined",
                    "railing_stone",
                    "concrete",
                    "metal",
                    "panel",
                    "marble",
                    "dark_stone",
                    "timber",
                    "none",
                  ],
                  description:
                    "Edge piece. Generator 4 default: a collapse has none (broken rubble on the rim), a shaft a low_wall kerb, a balcony a railing; never ask for a 2-tall wall style, it hides the hole. Earlier generators: ruined for a collapse, iron_bars otherwise.",
                },
                rubble: {
                  type: "boolean",
                  description: "Collapse: heap rubble on the floor below (default true).",
                },
              },
            },
          ],
        },
        label: {
          type: "object",
          required: ["id", "text", "at"],
          additionalProperties: false,
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
              description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
            },
            text: {
              type: "string",
            },
            at: {
              type: "array",
              items: {
                type: "integer",
              },
              minItems: 2,
              maxItems: 2,
              description: "[x, y] cell coordinates (x east, y south).",
            },
            size: {
              type: "string",
              enum: ["s", "m", "l"],
            },
          },
        },
        link: {
          type: "object",
          required: ["id", "kind", "from", "to"],
          additionalProperties: false,
          description:
            'A way between two levels. `from` is always the LOWER level (lower elevation), `to` the upper; walkers go either way. Stairs: `from.at` is the first step (the foot, on the lower level) and `dir` is the way the run climbs; it covers one cell per tile of rise in a straight line (rise 2.5 = 3 cells, a 1-wide strip, or `width` wide), the cell BEHIND the foot (opposite `dir`) must be open floor, and the cells the run climbs over must be free floor on the lower level (a corridor the run climbs along becomes the stair). The top lands on the upper level one cell past the last step, which must be open floor there; the run\'s cells on the upper level become a stair well with no floor. Example: levels hall (elevation 0) and crypt (elevation -2.5); { kind: "stairs", from: { level: "crypt", at: [10, 20] }, to: { level: "hall" }, dir: "N" } occupies crypt (10,20), (10,19), (10,18), you step on from (10,21) (open floor), and you arrive on the hall at (10,17); the hall cells (10,18..20) get no floor (a stair well). A ladder or trapdoor occupies one cell: { kind: "ladder", from: { level: "shrine", at: [15, 20] }, to: { level: "crypt" } } climbs from shrine (15,20) up through a one-cell hole in the crypt floor at (15,20); you step on from any side cell of the lower level and off beside the hole above. Keep links out of the cells you build features on.',
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
              description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
            },
            kind: {
              type: "string",
              enum: ["stairs", "spiral_stairs", "ladder", "ramp", "trapdoor", "pit_drop"],
            },
            from: {
              type: "object",
              required: ["level", "at"],
              additionalProperties: false,
              properties: {
                level: {
                  type: "string",
                },
                at: {
                  type: "array",
                  items: {
                    type: "integer",
                  },
                  minItems: 2,
                  maxItems: 2,
                  description: "[x, y] cell coordinates (x east, y south).",
                },
              },
            },
            to: {
              type: "object",
              required: ["level"],
              additionalProperties: false,
              properties: {
                level: {
                  type: "string",
                },
                at: {
                  type: "array",
                  items: {
                    type: "integer",
                  },
                  minItems: 2,
                  maxItems: 2,
                  description: "[x, y] cell coordinates (x east, y south).",
                },
              },
            },
            dir: {
              type: "string",
              enum: ["N", "E", "S", "W"],
              description: "Stairs/ramp only: the way the run climbs from the foot (from.at).",
            },
            width: {
              type: "integer",
              enum: [1, 2],
            },
            label: {
              type: "string",
            },
            notes: {
              type: "string",
            },
          },
        },
        level: {
          type: "object",
          required: ["id", "name", "elevation", "bounds", "base"],
          additionalProperties: false,
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
              description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
            },
            name: {
              type: "string",
            },
            elevation: {
              type: "number",
              description:
                "Base of the floor in tiles. A level stacked over another (a dungeon of rooms above rooms) stands on its wall tops: put it the lower level's wall height + 0.5 (its floor) above it, 2.5 for the usual 2-tall walls. For a taller storey raise the lower level's wallHeight too (4 above 3.5-tall walls): higher than its walls reach, the floor hangs over an open slit. A stairs link covers one cell per tile of rise (2.5 = 3 cells). Let the levels overlap in plan (a hall over a crypt, cells under a guard room) and join them with a floor_opening terrain op as well as stairs.",
            },
            wallHeight: {
              type: "number",
              description: "Tiles (1 = 5 ft), multiple of 0.25.",
            },
            bounds: {
              type: "object",
              required: ["x", "y", "w", "h"],
              additionalProperties: false,
              properties: {
                x: {
                  type: "integer",
                },
                y: {
                  type: "integer",
                },
                w: {
                  type: "integer",
                },
                h: {
                  type: "integer",
                },
              },
            },
            foundation: {
              type: "number",
              description:
                "Depth of the solid base under the level's edge, tiles 0..4 (default 2 on open-air levels, 0 otherwise).",
            },
            outline: {
              type: "string",
              enum: ["natural", "rect"],
              description:
                "The board's edge (generator 2). natural (default on open-air natural levels at least 16x16 with no roads and fewer than 3 buildings): a ragged, rounded edge with a low strip round the outside. Choose rect for built-up maps (streets, towns), a map that must tile against another, or when the GM asks for a full rectangle.",
            },
            roomDress: {
              const: false,
              description:
                "Generator 4. false turns off the default dressing of rooms (a room whose name, tags or notes say its purpose, with no dress op over it and little furniture of its own, is furnished and lit from that purpose). Leave it out.",
            },
            light: {
              type: "string",
              enum: ["dark", "dim", "moderate", "bright", "flooded"],
              description:
                "Generator 5: how many lights mark the place in use, dark (none) to flooded; not the board's brightness. Omitted = read from its words, else the place around it.",
            },
            condition: {
              type: "string",
              enum: ["intact", "weathered", "ramshackle", "ruined"],
              description:
                "Generator 5: how kept the place is (a ruined room is rubble, sparsely dressed). Omitted = read from its words, else the place around it.",
            },
            wealth: {
              type: "string",
              enum: ["poor", "modest", "wealthy", "lavish"],
              description:
                "Generator 5: how plain or rich its trims and contents are. Omitted = read from its words, else the place around it.",
            },
            base: {
              oneOf: [
                {
                  type: "object",
                  required: ["type"],
                  additionalProperties: false,
                  properties: {
                    type: {
                      const: "solid",
                    },
                  },
                },
                {
                  type: "object",
                  required: ["type"],
                  additionalProperties: false,
                  properties: {
                    type: {
                      const: "void",
                    },
                  },
                },
                {
                  type: "object",
                  required: ["type", "material"],
                  additionalProperties: false,
                  properties: {
                    type: {
                      const: "ground",
                    },
                    material: {
                      type: "string",
                      enum: [
                        "flagstone",
                        "stone_tile",
                        "marble",
                        "brick",
                        "cobble",
                        "wood_plank",
                        "carpet",
                        "rock",
                        "dirt",
                        "grass",
                        "sand",
                        "gravel",
                        "mud",
                        "snow",
                        "ice",
                        "swamp",
                        "water_shallow",
                        "water_deep",
                        "lava",
                        "bridge_wood",
                        "asphalt",
                        "concrete",
                      ],
                    },
                    layer: {
                      type: "string",
                      enum: ["under", "over"],
                      description:
                        "under (default) = applied before the areas: paint/noise/path under are replaced wherever an area sets its floor (use under for outdoor ground and roads); a height op under sets the ground height that areas without floorHeight inherit. over = applied after the areas, on their floor (water or lava in a cave, a dais or pit inside a room).",
                    },
                  },
                },
              ],
            },
            theme: {
              type: "string",
            },
            areas: {
              type: "array",
              items: {
                $ref: "#/$defs/area",
              },
            },
            openings: {
              type: "array",
              items: {
                $ref: "#/$defs/opening",
              },
            },
            walls: {
              type: "array",
              items: {
                $ref: "#/$defs/wallRun",
              },
            },
            features: {
              type: "array",
              items: {
                $ref: "#/$defs/feature",
              },
            },
            terrain: {
              type: "array",
              items: {
                $ref: "#/$defs/terrain",
              },
            },
            labels: {
              type: "array",
              items: {
                $ref: "#/$defs/label",
              },
            },
            structures: {
              type: "array",
              items: {
                $ref: "#/$defs/structure",
              },
              maxItems: 32,
            },
            objects: {
              type: "array",
              maxItems: 6,
              description:
                "Generator 7. Things built whole as a body and its parts (today: a ship, a barge, a boat), each moored on this level's water beside its dry ground. Never build such a thing from rooms and custom features. See the object definition.",
              items: {
                $ref: "#/$defs/object",
              },
            },
            stamps: {
              type: "array",
              maxItems: 400,
              items: {
                $ref: "#/$defs/stamp",
              },
            },
            stalls: {
              type: "array",
              maxItems: 8,
              description:
                'Generator 3. Rows or clusters of market stalls, laid out for you in a rectangle whose long side is the row, kinds from `goods` in shuffled order; cells already taken (a well, a building) are skipped. Generator 4: covered stalls that differ: small 2x3, medium 3x3, large 4x4 (and 4x3, 3x2, 2x2), a raised base, skirted counters with a walk-in gap or goods trays, corner posts, a gable or flat cloth canopy, a stool and a lantern, an empty one when `goods` has "empty", a few open tables, loose gaps and the odd turned stall. Two rows face each other across the aisle when the rectangle is at least aisle + 4 deep (aisle + 6 for full-size stalls), else one row up to 4 deep faces `facing`. A theme without canopy pieces builds generator 3\'s stalls. Keep overhead lines along the aisle or street: a line through a covered stall is dropped. Generator 3: tables 2 cells wide, spaced irregularly, two rows from aisle + 2 deep; fruit, vegetables, spices, magic and weapons use the theme\'s stall pieces, the rest a bare table with bread, dairy, fish, potions or grain on it. Example: {"id": "market", "area": {"x": 17, "y": 6, "w": 14, "h": 7}, "goods": ["fruit", "bread", "potions", "vegetables"]}. A single stall: a feature of type stall with variant = the kind. Do not dress the same square with the plaza preset: it plants trees and seats in the aisle.',
              items: {
                type: "object",
                additionalProperties: false,
                required: ["id", "area"],
                properties: {
                  id: {
                    type: "string",
                  },
                  area: {
                    type: "object",
                    additionalProperties: false,
                    required: ["x", "y", "w", "h"],
                    properties: {
                      x: {
                        type: "integer",
                      },
                      y: {
                        type: "integer",
                      },
                      w: {
                        type: "integer",
                      },
                      h: {
                        type: "integer",
                      },
                    },
                  },
                  goods: {
                    type: "array",
                    items: {
                      type: "string",
                      enum: [
                        "fruit",
                        "vegetables",
                        "spices",
                        "magic",
                        "weapons",
                        "empty",
                        "bread",
                        "dairy",
                        "fish",
                        "potions",
                        "grain",
                      ],
                    },
                    description: "Kinds on offer; default fruit, vegetables, bread, dairy, potions, spices.",
                  },
                  facing: {
                    type: "string",
                    enum: ["N", "E", "S", "W"],
                    description: "The side a lone row faces (default S).",
                  },
                  count: {
                    type: "integer",
                    description: "Most stalls (default: as many as fit).",
                  },
                  aisle: {
                    type: "integer",
                    description: "Clear aisle between two rows, 1 to 4 cells (default 2).",
                  },
                  seed: {
                    type: "integer",
                  },
                },
              },
            },
            lines: {
              type: "array",
              maxItems: 12,
              description:
                'Generator 3. A line strung overhead between two cells on one row or column: lanterns (rope with lanterns hung along it), lights (a string of lights) or flags (rope with cloth flags; the data has no bunting piece). Each end is anchored on a building wall within 3 cells beyond it, else on a post the generator stands there; the line hangs `height` tiles up (2 to 3, default 2.6, clear of shop awnings). A wall shorter than the line cannot hold it: the build warns (verify_line_unanchored) and the pieces float, so end such a line on a post or pick taller buildings. Generator 5: a line over the canopy or awning of a shop front is raised above it, or dropped (line_unanchored) when its walls cannot hold it that high, so end it clear of such fronts. Example across a street between facing buildings: {"id": "across1", "from": [12, 14], "to": [12, 22], "kind": "lanterns"}. Lines over a street are the way to light it from above; do not float lanterns with lift.',
              items: {
                type: "object",
                additionalProperties: false,
                required: ["id", "from", "to"],
                properties: {
                  id: {
                    type: "string",
                  },
                  from: {
                    type: "array",
                    items: {
                      type: "integer",
                    },
                    minItems: 2,
                    maxItems: 2,
                  },
                  to: {
                    type: "array",
                    items: {
                      type: "integer",
                    },
                    minItems: 2,
                    maxItems: 2,
                  },
                  kind: {
                    type: "string",
                    enum: ["lanterns", "lights", "flags"],
                  },
                  height: {
                    type: "number",
                  },
                  spacing: {
                    type: "integer",
                    description: "Cells between hung pieces, 2 to 6 (default 3).",
                  },
                },
              },
            },
            notes: {
              type: "string",
            },
          },
        },
        structure: {
          type: "object",
          required: ["id"],
          additionalProperties: false,
          description:
            'A building (kind omitted) or a yard (kind "enclosure"). Buildings: wings, volumes or footprint; everything else comes from the style, the use and the seed unless given (one wing with no storeys list and no roof lets the style draw the whole design). Example: {"id": "bakery", "style": "modern_block", "use": "shop", "front": "S", "wings": [{"x": 4, "y": 2, "w": 7, "h": 8}]}; bare x, y, w, h on the building are read as that one wing.',
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
              description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
            },
            kind: {
              type: "string",
              enum: ["building", "enclosure"],
            },
            name: {
              type: "string",
            },
            key: {
              type: "string",
              description: "Room-key label of the building's ground storey / yard.",
            },
            theme: {
              type: "string",
            },
            notes: {
              type: "string",
            },
            style: {
              type: "string",
              description:
                'Style profile: cottage: timber walls on a stone footing, pitched slate roof on an attic deck, windows every few cells, a light by the door; keep: thick stone walls, few narrow windows, flat roof with a stone parapet, battlemented ledges where storeys step in; tower: tall and narrow stone storeys, sparse windows, a spire; wizard_tower: a slender tapering shaft (grey stone, red brick on a stone foot, sandstone or dark stone), a lantern room under a steep spire with a finial or a magic orb (the lantern sometimes half-timbered), bartizans or a stair turret, glowing windows, on a raised rocky base; ruin: an old building fallen to ruin (for a ruined tower, cottage, keep or warehouse use that style with condition "ruined" instead, so it keeps its kind); modern: plain panel walls, many large windows, flat roof with a low parapet; modern_block: a city building drawn from many shapes (plain block, set-back top, podium and tower, twin heights, corner L, stepped, low shed) in brick, concrete, metal or panel, with a shopfront, stoop or garage at street level, varied windows, flat parapet roofs with a hut, plant, mast or terrace; desert: plastered walls, few small windows, flat roof with a low parapet. Default cottage.',
            },
            seed: {
              type: "integer",
              description:
                "Another seed gives another variant of the same spec (door slide, windows, porch, chimney).",
            },
            wings: {
              type: "array",
              maxItems: 8,
              items: {
                type: "object",
                required: ["x", "y", "w", "h"],
                additionalProperties: false,
                properties: {
                  x: {
                    type: "integer",
                  },
                  y: {
                    type: "integer",
                  },
                  w: {
                    type: "integer",
                  },
                  h: {
                    type: "integer",
                  },
                  ridge: {
                    type: "string",
                    enum: ["ew", "ns"],
                  },
                },
              },
              description:
                "Rectangles whose union is the footprint (an L or T is two wings); each gets its own roof ridge (default along its longer side).",
            },
            footprint: {
              $ref: "#/$defs/shape",
              description: "Any other ground plan (round, polygonal); built with a flat roof for now.",
            },
            storeys: {
              oneOf: [
                {
                  type: "integer",
                  description: "1..12",
                },
                {
                  type: "array",
                  maxItems: 12,
                  items: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      walls: {
                        type: "string",
                        enum: [
                          "wall",
                          "stone",
                          "brick",
                          "wood",
                          "cave_rock",
                          "plaster",
                          "palisade",
                          "fence",
                          "hedge",
                          "low_wall",
                          "railing",
                          "iron_bars",
                          "ruined",
                          "railing_stone",
                          "concrete",
                          "metal",
                          "panel",
                          "marble",
                          "dark_stone",
                          "timber",
                          "none",
                        ],
                      },
                      footing: {
                        type: "string",
                        enum: [
                          "wall",
                          "stone",
                          "brick",
                          "wood",
                          "cave_rock",
                          "plaster",
                          "palisade",
                          "fence",
                          "hedge",
                          "low_wall",
                          "railing",
                          "iron_bars",
                          "ruined",
                          "railing_stone",
                          "concrete",
                          "metal",
                          "panel",
                          "marble",
                          "dark_stone",
                          "timber",
                          "none",
                        ],
                        description: "ground storey only: a lower course (stone under timber)",
                      },
                      floor: {
                        type: "string",
                        enum: [
                          "flagstone",
                          "stone_tile",
                          "marble",
                          "brick",
                          "cobble",
                          "wood_plank",
                          "carpet",
                          "rock",
                          "dirt",
                          "grass",
                          "sand",
                          "gravel",
                          "mud",
                          "snow",
                          "ice",
                          "swamp",
                          "water_shallow",
                          "water_deep",
                          "lava",
                          "bridge_wood",
                          "asphalt",
                          "concrete",
                        ],
                      },
                      windows: {
                        type: "string",
                        enum: ["none", "sparse", "regular", "dense"],
                      },
                      height: {
                        type: "number",
                        description: "this storey's wall height, 1..8 tiles",
                      },
                      inset: {
                        type: "integer",
                        description: "0..2 cells this storey steps in from the one below on every side",
                      },
                      seam: {
                        type: "string",
                        enum: ["skirt", "plain", "crenellated"],
                        description: "the ledge a set-in leaves: roofed, plain or battlemented",
                      },
                    },
                  },
                },
              ],
            },
            storeyHeight: {
              type: "number",
              description:
                "wall height of each storey in tiles, 1..8 in steps of 0.25 (default from the style)",
            },
            volumes: {
              type: "array",
              maxItems: 8,
              items: {
                type: "object",
                required: ["id", "x", "y", "w", "h"],
                additionalProperties: false,
                properties: {
                  id: {
                    type: "string",
                    description: "short volume id, unique in the building",
                  },
                  x: {
                    type: "integer",
                  },
                  y: {
                    type: "integer",
                  },
                  w: {
                    type: "integer",
                  },
                  h: {
                    type: "integer",
                  },
                  on: {
                    type: "string",
                    description: "id of the volume it stands on",
                  },
                  storeys: {
                    oneOf: [
                      {
                        type: "integer",
                        description: "1..12",
                      },
                      {
                        type: "array",
                        maxItems: 12,
                        items: {
                          type: "object",
                          additionalProperties: false,
                          properties: {
                            walls: {
                              type: "string",
                              enum: [
                                "wall",
                                "stone",
                                "brick",
                                "wood",
                                "cave_rock",
                                "plaster",
                                "palisade",
                                "fence",
                                "hedge",
                                "low_wall",
                                "railing",
                                "iron_bars",
                                "ruined",
                                "railing_stone",
                                "concrete",
                                "metal",
                                "panel",
                                "marble",
                                "dark_stone",
                                "timber",
                                "none",
                              ],
                            },
                            footing: {
                              type: "string",
                              enum: [
                                "wall",
                                "stone",
                                "brick",
                                "wood",
                                "cave_rock",
                                "plaster",
                                "palisade",
                                "fence",
                                "hedge",
                                "low_wall",
                                "railing",
                                "iron_bars",
                                "ruined",
                                "railing_stone",
                                "concrete",
                                "metal",
                                "panel",
                                "marble",
                                "dark_stone",
                                "timber",
                                "none",
                              ],
                              description: "ground storey only: a lower course (stone under timber)",
                            },
                            floor: {
                              type: "string",
                              enum: [
                                "flagstone",
                                "stone_tile",
                                "marble",
                                "brick",
                                "cobble",
                                "wood_plank",
                                "carpet",
                                "rock",
                                "dirt",
                                "grass",
                                "sand",
                                "gravel",
                                "mud",
                                "snow",
                                "ice",
                                "swamp",
                                "water_shallow",
                                "water_deep",
                                "lava",
                                "bridge_wood",
                                "asphalt",
                                "concrete",
                              ],
                            },
                            windows: {
                              type: "string",
                              enum: ["none", "sparse", "regular", "dense"],
                            },
                            height: {
                              type: "number",
                              description: "this storey's wall height, 1..8 tiles",
                            },
                            inset: {
                              type: "integer",
                              description: "0..2 cells this storey steps in from the one below on every side",
                            },
                            seam: {
                              type: "string",
                              enum: ["skirt", "plain", "crenellated"],
                              description: "the ledge a set-in leaves: roofed, plain or battlemented",
                            },
                          },
                        },
                      },
                    ],
                  },
                  storeyHeight: {
                    type: "number",
                  },
                  corners: {
                    type: "string",
                    enum: ["square", "chamfer"],
                  },
                  roof: {
                    oneOf: [
                      {
                        const: "none",
                      },
                      {
                        type: "object",
                        required: ["type"],
                        additionalProperties: false,
                        properties: {
                          type: {
                            type: "string",
                            enum: [
                              "gable",
                              "flat",
                              "none",
                              "hip",
                              "shed",
                              "cone",
                              "dome",
                              "skirt",
                              "stepped",
                              "spire",
                              "vault",
                            ],
                            description:
                              "built: gable, hip, shed, flat, skirt (mansard ring), stepped, spire (cone builds as spire), none; dome and vault are built flat for now",
                          },
                          layers: {
                            type: "array",
                            maxItems: 4,
                            items: {
                              type: "object",
                              required: ["type"],
                              additionalProperties: false,
                              properties: {
                                type: {
                                  type: "string",
                                  enum: [
                                    "gable",
                                    "flat",
                                    "none",
                                    "hip",
                                    "shed",
                                    "cone",
                                    "dome",
                                    "skirt",
                                    "stepped",
                                    "spire",
                                    "vault",
                                  ],
                                  description:
                                    "built: gable, hip, shed, flat, skirt (mansard ring), stepped, spire (cone builds as spire), none; dome and vault are built flat for now",
                                },
                                style: {
                                  type: "string",
                                },
                                ridge: {
                                  type: "string",
                                  enum: ["ew", "ns"],
                                },
                                courses: {
                                  type: "integer",
                                  description: "skirt, stepped: rings (1..6); spire: flared bands",
                                },
                                low: {
                                  type: "string",
                                  enum: ["N", "E", "S", "W"],
                                },
                                parapet: {
                                  type: "string",
                                  enum: [
                                    "wall",
                                    "stone",
                                    "brick",
                                    "wood",
                                    "cave_rock",
                                    "plaster",
                                    "palisade",
                                    "fence",
                                    "hedge",
                                    "low_wall",
                                    "railing",
                                    "iron_bars",
                                    "ruined",
                                    "railing_stone",
                                    "concrete",
                                    "metal",
                                    "panel",
                                    "marble",
                                    "dark_stone",
                                    "timber",
                                    "none",
                                  ],
                                },
                              },
                            },
                            description:
                              "Stacked roof strategies, bottom first, each on the flat top the one below leaves (skirt then spire; stepped then flat).",
                          },
                          courses: {
                            type: "integer",
                            description: "skirt, stepped: rings (1..6); spire: flared bands",
                          },
                          low: {
                            type: "string",
                            enum: ["N", "E", "S", "W"],
                            description: "shed: the side the roof falls to",
                          },
                          ridge: {
                            type: "string",
                            enum: ["ew", "ns"],
                          },
                          style: {
                            type: "string",
                            description: "roof kit, e.g. slate",
                          },
                          deck: {
                            type: "boolean",
                          },
                          broken: {
                            type: "number",
                            description: "0..0.6 fraction of roof built broken (ruins); default 0",
                          },
                          parapet: {
                            type: "string",
                            enum: [
                              "wall",
                              "stone",
                              "brick",
                              "wood",
                              "cave_rock",
                              "plaster",
                              "palisade",
                              "fence",
                              "hedge",
                              "low_wall",
                              "railing",
                              "iron_bars",
                              "ruined",
                              "railing_stone",
                              "concrete",
                              "metal",
                              "panel",
                              "marble",
                              "dark_stone",
                              "timber",
                              "none",
                            ],
                          },
                        },
                      },
                    ],
                  },
                  ridge: {
                    type: "string",
                    enum: ["ew", "ns"],
                  },
                },
              },
              description:
                "Massing: blocks of different heights instead of wings, e.g. a tall tenement beside a low warehouse. Each has its own storeys, storeyHeight and roof; on: the volume it stands on (a tower on a hall). The ground volumes together are the ground storey.",
            },
            plinth: {
              type: "object",
              required: ["height"],
              additionalProperties: false,
              description: "A raised base under the building (a crag, a podium) with steps to every door.",
              properties: {
                height: {
                  type: "number",
                  description: "0.5..6 tiles",
                },
                margin: {
                  type: "integer",
                  description: "cells of base round the walls, 1..4",
                },
                face: {
                  type: "string",
                  enum: [
                    "flagstone",
                    "stone_tile",
                    "marble",
                    "brick",
                    "cobble",
                    "wood_plank",
                    "carpet",
                    "rock",
                    "dirt",
                    "grass",
                    "sand",
                    "gravel",
                    "mud",
                    "snow",
                    "ice",
                    "swamp",
                    "water_shallow",
                    "water_deep",
                    "lava",
                    "bridge_wood",
                    "asphalt",
                    "concrete",
                  ],
                },
                rim: {
                  type: "string",
                  enum: [
                    "wall",
                    "stone",
                    "brick",
                    "wood",
                    "cave_rock",
                    "plaster",
                    "palisade",
                    "fence",
                    "hedge",
                    "low_wall",
                    "railing",
                    "iron_bars",
                    "ruined",
                    "railing_stone",
                    "concrete",
                    "metal",
                    "panel",
                    "marble",
                    "dark_stone",
                    "timber",
                    "none",
                  ],
                },
                approach: {
                  type: "string",
                  enum: ["steps", "none"],
                },
              },
            },
            corners: {
              type: "string",
              enum: ["square", "chamfer"],
              description: "chamfer cuts the outer corners of every storey",
            },
            roof: {
              oneOf: [
                {
                  const: "none",
                },
                {
                  type: "object",
                  required: ["type"],
                  additionalProperties: false,
                  properties: {
                    type: {
                      type: "string",
                      enum: [
                        "gable",
                        "flat",
                        "none",
                        "hip",
                        "shed",
                        "cone",
                        "dome",
                        "skirt",
                        "stepped",
                        "spire",
                        "vault",
                      ],
                      description:
                        "built: gable, hip, shed, flat, skirt (mansard ring), stepped, spire (cone builds as spire), none; dome and vault are built flat for now",
                    },
                    layers: {
                      type: "array",
                      maxItems: 4,
                      items: {
                        type: "object",
                        required: ["type"],
                        additionalProperties: false,
                        properties: {
                          type: {
                            type: "string",
                            enum: [
                              "gable",
                              "flat",
                              "none",
                              "hip",
                              "shed",
                              "cone",
                              "dome",
                              "skirt",
                              "stepped",
                              "spire",
                              "vault",
                            ],
                            description:
                              "built: gable, hip, shed, flat, skirt (mansard ring), stepped, spire (cone builds as spire), none; dome and vault are built flat for now",
                          },
                          style: {
                            type: "string",
                          },
                          ridge: {
                            type: "string",
                            enum: ["ew", "ns"],
                          },
                          courses: {
                            type: "integer",
                            description: "skirt, stepped: rings (1..6); spire: flared bands",
                          },
                          low: {
                            type: "string",
                            enum: ["N", "E", "S", "W"],
                          },
                          parapet: {
                            type: "string",
                            enum: [
                              "wall",
                              "stone",
                              "brick",
                              "wood",
                              "cave_rock",
                              "plaster",
                              "palisade",
                              "fence",
                              "hedge",
                              "low_wall",
                              "railing",
                              "iron_bars",
                              "ruined",
                              "railing_stone",
                              "concrete",
                              "metal",
                              "panel",
                              "marble",
                              "dark_stone",
                              "timber",
                              "none",
                            ],
                          },
                        },
                      },
                      description:
                        "Stacked roof strategies, bottom first, each on the flat top the one below leaves (skirt then spire; stepped then flat).",
                    },
                    courses: {
                      type: "integer",
                      description: "skirt, stepped: rings (1..6); spire: flared bands",
                    },
                    low: {
                      type: "string",
                      enum: ["N", "E", "S", "W"],
                      description: "shed: the side the roof falls to",
                    },
                    ridge: {
                      type: "string",
                      enum: ["ew", "ns"],
                    },
                    style: {
                      type: "string",
                      description: "roof kit, e.g. slate",
                    },
                    deck: {
                      type: "boolean",
                    },
                    broken: {
                      type: "number",
                      description: "0..0.6 fraction of roof built broken (ruins); default 0",
                    },
                    parapet: {
                      type: "string",
                      enum: [
                        "wall",
                        "stone",
                        "brick",
                        "wood",
                        "cave_rock",
                        "plaster",
                        "palisade",
                        "fence",
                        "hedge",
                        "low_wall",
                        "railing",
                        "iron_bars",
                        "ruined",
                        "railing_stone",
                        "concrete",
                        "metal",
                        "panel",
                        "marble",
                        "dark_stone",
                        "timber",
                        "none",
                      ],
                    },
                  },
                },
              ],
            },
            roofFurniture: {
              type: "object",
              additionalProperties: false,
              description: "Override the style's roof furniture.",
              properties: {
                dormers: {
                  type: "boolean",
                },
                clutter: {
                  type: "number",
                  description: "0..0.5 share of a flat roof covered by vents, crates and the like",
                },
                mast: {
                  type: "boolean",
                },
                finial: {
                  type: "boolean",
                },
                hut: {
                  type: "boolean",
                  description: "a stair hut on a flat roof",
                },
              },
            },
            x: {
              type: "integer",
              description: "shorthand: x, y, w, h = wings [{x, y, w, h}]",
            },
            y: {
              type: "integer",
            },
            w: {
              type: "integer",
            },
            h: {
              type: "integer",
            },
            character: {
              type: "array",
              maxItems: 4,
              items: {
                type: "string",
                enum: ["twisted", "leaning", "crooked", "top_heavy", "squat", "slender"],
              },
              description:
                "How the request's adjectives bend the form (combines with condition): twisted = the shaft's storeys step round its axis in turn (a corkscrew), each overhang on a corbel; leaning = storeys step one way; crooked = small random offsets, uneven storeys; top_heavy = upper storeys wider; squat / slender. Leave storeys, roof and volumes unset so the style can draw it.",
            },
            light: {
              type: "string",
              enum: ["dark", "dim", "moderate", "bright", "flooded"],
              description:
                "Generator 5: how many lights mark the place in use, dark (none) to flooded; not the board's brightness. Omitted = read from its words, else the place around it.",
            },
            condition: {
              type: "string",
              enum: ["intact", "weathered", "ramshackle", "ruined"],
              description:
                "State: words in the request about it must be honoured (ruined, abandoned, burnt → ruined; worn, old, overgrown → weathered). Ruined: falls away from one standing corner (low wall stubs against a tall remnant, ragged tops, holed floors, roof fallen in, a gable wall may stand), breaches, rubble mostly inside, no lights. Weathered: whole, with a patch of roof fallen in, most windows dark, growth and rubble at its foot. Generator 5: ramshackle (older generators build it weathered) is a patched roof, boarded windows, a lean-to, and ramshackle words in its name, tags or notes make an intact or weathered building so too; a ruin loses a few whole bays, and crumbling or collapsed in its words make it a lighter or a heavier one.",
            },
            wealth: {
              type: "string",
              enum: ["poor", "modest", "wealthy", "lavish"],
              description:
                "Generator 5: how plain or rich its trims and contents are. Omitted = read from its words, else the place around it.",
            },
            growth: {
              type: "string",
              enum: ["none", "light", "medium", "heavy"],
              description:
                "How overgrown a weathered or ruined building is. light (the weathered default): a few vines, a bush or two at the foot. medium (the ruined default): vines on about a fifth of the wall. heavy: vines and creepers climbing from the ground on a third to half of the walls, bushes at the wall feet and inside, plants on the wall tops, a tree in a roofless part. Words overgrown, ivy-covered, reclaimed, abandoned, nature taking it back → heavy.",
            },
            use: {
              type: "string",
              description:
                "What the building is for (shop, apartments, office, warehouse, garage, townhouse, diner, civic, workshop; shack, farmhouse, tavern …). Leave shape and looks to the style and set a different use per building: the style draws silhouette, material, roof, windows and street level from it. Generator 3 cottages know trades: baker, smith, shop (store, general, grocer), butcher, apothecary (herbalist), cobbler, tailor, inn (tavern): each gets a glazed shop front with a sign, a tent-cloth awning over it and a few trade props outside the door (sacks, anvil, crates, barrels, benches). Neighbours that share a wall stand wing to wing; vary wing depth by a cell so the street front is not a ruler line. Generator 5: the use also picks the ground storey's rooms (an inn's taproom and kitchen, a shop floor and store, a workshop, a shrine, a guardroom and armoury, a store room and office, else a home).",
            },
            front: {
              type: "string",
              enum: ["N", "E", "S", "W"],
              description:
                "The face toward the street or square: door, shopfront and entrance lights go there. Default: the face onto the most open ground.",
            },
            shopfront: {
              type: "boolean",
              description:
                "ground storey on the front face as a shopfront (wide glazing, sign band). Works on cottage and the other styles too (generator 3: corner cells keep their wall); a trade `use` sets it for you.",
            },
            lighting: {
              type: "object",
              additionalProperties: false,
              description: "Override the style's lights.",
              properties: {
                windows: {
                  type: "string",
                  enum: ["none", "warm", "glow"],
                  description: "lit windows: warm room light or a magical glow",
                },
                colour: {
                  type: "string",
                  description: "glow colour, e.g. violet",
                },
                doors: {
                  type: "boolean",
                  description: "a light beside every door",
                },
                strips: {
                  type: "boolean",
                  description: "light strips flanking the main entrance",
                },
              },
            },
            openings: {
              type: "array",
              maxItems: 32,
              items: {
                type: "object",
                required: ["kind", "side"],
                additionalProperties: false,
                properties: {
                  kind: {
                    type: "string",
                    enum: [
                      "door",
                      "double_door",
                      "locked_door",
                      "secret_door",
                      "portcullis",
                      "archway",
                      "open",
                      "window",
                      "arrow_slit",
                      "bars",
                    ],
                  },
                  side: {
                    type: "string",
                    enum: ["N", "E", "S", "W"],
                  },
                  position: {
                    type: "number",
                    description: "0..1 along that face",
                  },
                  storey: {
                    type: "integer",
                  },
                  width: {
                    type: "integer",
                    enum: [1, 2, 3],
                  },
                },
              },
              description:
                "Doors, windows, arches by face. Without a door the building gets one on a face the seed picks.",
            },
            windows: {
              type: "string",
              enum: ["none", "sparse", "regular", "dense"],
            },
            chimneys: {
              type: "array",
              maxItems: 4,
              items: {
                type: "object",
                required: ["side"],
                additionalProperties: false,
                properties: {
                  side: {
                    type: "string",
                    enum: ["N", "E", "S", "W"],
                  },
                  position: {
                    type: "number",
                  },
                },
              },
              description:
                "Chimney breasts in the wall line (on a gable end for a pitched roof); [] for none.",
            },
            attachments: {
              type: "array",
              maxItems: 8,
              items: {
                type: "object",
                required: ["type", "side"],
                additionalProperties: false,
                properties: {
                  type: {
                    type: "string",
                    enum: ["porch", "lean_to", "balcony", "outside_stairs"],
                    description: "built today: porch",
                  },
                  side: {
                    type: "string",
                    enum: ["N", "E", "S", "W"],
                  },
                  position: {
                    type: "number",
                  },
                  width: {
                    type: "integer",
                  },
                  depth: {
                    type: "integer",
                  },
                  floor: {
                    type: "string",
                    enum: [
                      "flagstone",
                      "stone_tile",
                      "marble",
                      "brick",
                      "cobble",
                      "wood_plank",
                      "carpet",
                      "rock",
                      "dirt",
                      "grass",
                      "sand",
                      "gravel",
                      "mud",
                      "snow",
                      "ice",
                      "swamp",
                      "water_shallow",
                      "water_deep",
                      "lava",
                      "bridge_wood",
                      "asphalt",
                      "concrete",
                    ],
                  },
                  roof: {
                    type: "string",
                    enum: ["flat", "none"],
                  },
                },
              },
            },
            readAloud: {
              type: "string",
            },
            encounter: {
              type: "string",
            },
            tags: {
              type: "array",
              items: {
                type: "string",
              },
            },
            shape: {
              $ref: "#/$defs/shape",
              description: "enclosure: the yard",
            },
            wall: {
              type: "string",
              enum: [
                "wall",
                "stone",
                "brick",
                "wood",
                "cave_rock",
                "plaster",
                "palisade",
                "fence",
                "hedge",
                "low_wall",
                "railing",
                "iron_bars",
                "ruined",
                "railing_stone",
                "concrete",
                "metal",
                "panel",
                "marble",
                "dark_stone",
                "timber",
                "none",
              ],
              description: "enclosure: fence style (default fence)",
            },
            gates: {
              type: "array",
              maxItems: 8,
              items: {
                type: "object",
                required: ["side"],
                additionalProperties: false,
                properties: {
                  side: {
                    type: "string",
                    enum: ["N", "E", "S", "W"],
                  },
                  position: {
                    type: "number",
                  },
                  width: {
                    type: "integer",
                    enum: [1, 2, 3],
                  },
                },
              },
            },
            floor: {
              type: "string",
              enum: [
                "flagstone",
                "stone_tile",
                "marble",
                "brick",
                "cobble",
                "wood_plank",
                "carpet",
                "rock",
                "dirt",
                "grass",
                "sand",
                "gravel",
                "mud",
                "snow",
                "ice",
                "swamp",
                "water_shallow",
                "water_deep",
                "lava",
                "bridge_wood",
                "asphalt",
                "concrete",
              ],
              description: "enclosure: yard floor",
            },
          },
        },
        object: {
          type: "object",
          required: ["id", "at", "heading", "body", "parts"],
          additionalProperties: false,
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
              description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
            },
            at: {
              type: "array",
              items: {
                type: "integer",
              },
              minItems: 2,
              maxItems: 2,
              description: "The cell under the body's centre.",
            },
            heading: {
              type: "integer",
              enum: [0, 90, 180, 270],
              description: "Where the front points, degrees clockwise from north.",
            },
            condition: {
              type: "string",
              enum: ["new", "worn", "derelict"],
              description:
                "Default: the place's condition (the area under it, else its level): intact is new, weathered or ramshackle worn, ruined derelict. worn weathers a planked hull (the ship kit's hull has no worn look); derelict does too and breaks every mast at a height of its own (0.35 to 0.65 of it), keeping one yard under the break at most and no sails.",
            },
            boardFrom: {
              type: "string",
              enum: ["left", "right"],
              description:
                "The side people board from, looking forward (default left): face it toward the quay.",
            },
            body: {
              type: "object",
              required: ["length", "form"],
              additionalProperties: false,
              properties: {
                length: {
                  type: "number",
                  minimum: 3,
                  maximum: 60,
                },
                form: {
                  type: "string",
                  enum: ["open", "flat", "deep", "raft"],
                  description:
                    "open: a rowing boat, no deck or rooms. flat: a barge, a raised deck aft over a cabin, the waist open over the hold. deep: a ship, a railed main deck over the hold. raft: a platform of planks on log floats, square at both ends, no rail, hold or raised decks. A decked body (flat, deep) has its hold one storey under the main deck.",
                },
                beam: {
                  type: "number",
                  minimum: 1.5,
                  maximum: 16,
                },
                back: {
                  type: "string",
                  enum: ["square", "round", "pointed"],
                },
                front: {
                  type: "string",
                  enum: ["square", "round", "pointed"],
                  description: "The front end's shape (default pointed).",
                },
                freeboard: {
                  type: "number",
                  minimum: 0.25,
                  maximum: 3,
                  description:
                    "How high the side stands over the water to the main deck (a planked hull only).",
                },
                sheer: {
                  type: "number",
                  minimum: 0,
                  maximum: 3,
                  description:
                    "How far the side's top rises from the waist to each end (a planked hull only).",
                },
                raised: {
                  type: "array",
                  items: {
                    type: "string",
                    enum: ["back", "front"],
                  },
                  maxItems: 2,
                },
                storeys: {
                  type: "array",
                  minItems: 1,
                  maxItems: 4,
                  items: {
                    type: "object",
                    required: ["use"],
                    additionalProperties: false,
                    properties: {
                      use: {
                        type: "string",
                        enum: ["hold", "berth", "gun_deck"],
                      },
                    },
                  },
                  description: "A deep body's storeys inside, bottom up (default one hold).",
                },
              },
            },
            parts: {
              type: "array",
              items: {
                type: "object",
                required: ["id", "make"],
                additionalProperties: false,
                properties: {
                  id: {
                    type: "string",
                    description:
                      'Unique within the object; edit_plan addresses it as "<object id>.<part id>".',
                  },
                  make: {
                    type: "string",
                    enum: [
                      "shell",
                      "mast",
                      "spar",
                      "band",
                      "bay_row",
                      "fitting",
                      "row",
                      "house",
                      "pole",
                      "line",
                    ],
                    description:
                      "shell: the body itself (exactly one, no other field). mast: an upright with yards and sails, sized from the body (needs at.along; size.height overrides the body's; opts.sails, opts.rig, opts.broken). spar: a bowsprit from the front end (no other field). band: a rubbing strake round a planked shell (no other field). bay_row: one station repeated along both sides of the main deck (needs opts.bay; repeat optional). fitting: one thing where it belongs (opts.fitting), or a thing named in free words (opts.hint) at at.along, at.across, at.deck, facing opts.facing; object_part_made says what it became. row: a thing (opts.hint) repeated along the side, facing out (opts.side, opts.place, repeat). house: a small house or shelter on the main deck (at.along, at.across, size.length and size.width; size.height when opts.walls is open; opts.roof). pole: a bare upright, no rig (at.along, size.height). line: a rope between two points, from and to (shrouds, stays, a mooring line, a washing line), each on a part (a mast's or pole's foot, mid or top, a yard's end, the rail beside it) or a point { along, across, height } that may lie off the object; opts.sag, opts.side, opts.hint.",
                  },
                  at: {
                    oneOf: [
                      {
                        type: "object",
                        required: ["along"],
                        additionalProperties: false,
                        properties: {
                          along: {
                            type: "number",
                            minimum: 0,
                            maximum: 1,
                            description: "0 the back .. 1 the front.",
                          },
                          across: {
                            type: "number",
                            minimum: -8,
                            maximum: 8,
                            description:
                              "Tiles off the centre line, + to the left looking forward (a fitting by hint, a house, a pole).",
                          },
                          deck: {
                            type: "string",
                            enum: ["main", "back", "front"],
                            description: "The deck a fitting by hint stands on (default main).",
                          },
                        },
                      },
                      {
                        type: "object",
                        required: ["on", "where"],
                        additionalProperties: false,
                        properties: {
                          on: {
                            type: "string",
                          },
                          where: {
                            const: "foot",
                          },
                        },
                      },
                    ],
                    description:
                      "A mast's, a pole's or a house's place (along), a fitting by hint's (along, across, deck), or a coils fitting's mast (on, where: foot); no other part takes one.",
                  },
                  size: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      height: {
                        type: "number",
                        minimum: 1.5,
                        maximum: 60,
                        description:
                          "A mast's (optional: else the body's) or a pole's height over its deck (3 or more); an open house's (1.5 to 4).",
                      },
                      length: {
                        type: "number",
                        minimum: 1,
                        maximum: 12,
                        description: "A house's length along the body.",
                      },
                      width: {
                        type: "number",
                        minimum: 1,
                        maximum: 12,
                        description: "A house's width across the body.",
                      },
                    },
                  },
                  from: {
                    oneOf: [
                      {
                        type: "object",
                        required: ["on", "where"],
                        additionalProperties: false,
                        properties: {
                          on: {
                            type: "string",
                            description: "A mast, pole, spar or house of this object.",
                          },
                          where: {
                            type: "string",
                            enum: ["foot", "mid", "top", "end", "rim"],
                          },
                        },
                      },
                      {
                        type: "object",
                        required: ["along"],
                        additionalProperties: false,
                        properties: {
                          along: {
                            type: "number",
                            minimum: -1,
                            maximum: 2,
                            description: "0 the back .. 1 the front; beyond: off it.",
                          },
                          across: {
                            type: "number",
                            minimum: -30,
                            maximum: 30,
                            description: "Tiles off the centre line, + left.",
                          },
                          height: {
                            type: "number",
                            minimum: -5,
                            maximum: 60,
                            description: "Tiles over the main deck.",
                          },
                        },
                      },
                    ],
                    description: "Where a line starts (a line only).",
                  },
                  to: {
                    oneOf: [
                      {
                        type: "object",
                        required: ["on", "where"],
                        additionalProperties: false,
                        properties: {
                          on: {
                            type: "string",
                            description: "A mast, pole, spar or house of this object.",
                          },
                          where: {
                            type: "string",
                            enum: ["foot", "mid", "top", "end", "rim"],
                          },
                        },
                      },
                      {
                        type: "object",
                        required: ["along"],
                        additionalProperties: false,
                        properties: {
                          along: {
                            type: "number",
                            minimum: -1,
                            maximum: 2,
                            description: "0 the back .. 1 the front; beyond: off it.",
                          },
                          across: {
                            type: "number",
                            minimum: -30,
                            maximum: 30,
                            description: "Tiles off the centre line, + left.",
                          },
                          height: {
                            type: "number",
                            minimum: -5,
                            maximum: 60,
                            description: "Tiles over the main deck.",
                          },
                        },
                      },
                    ],
                    description: "Where a line ends (a line only).",
                  },
                  repeat: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      count: {
                        type: "integer",
                        minimum: 1,
                        maximum: 12,
                        description: "Stations per side.",
                      },
                      pitch: {
                        type: "number",
                        minimum: 1,
                        maximum: 8,
                        description: "Tiles between stations.",
                      },
                    },
                  },
                  opts: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      sails: {
                        type: "string",
                        enum: ["furled", "set", "none"],
                      },
                      bay: {
                        type: "string",
                        enum: ["guns", "stores"],
                      },
                      fitting: {
                        type: "string",
                        enum: ["coils", "helm", "anchor", "capstan", "lantern", "boat", "thwarts", "oars"],
                      },
                      hint: {
                        type: "string",
                        minLength: 2,
                        maxLength: 40,
                        description:
                          "Free words naming a stock piece (a fitting by hint, a row's thing), matched by its name.",
                      },
                      rig: {
                        type: "string",
                        enum: ["square", "fore_and_aft", "panel", "bare"],
                        description:
                          "A mast's sail: square (yards across, the default), fore_and_aft (a gaff sail along the body over the lower stage, square sails over it on a square-rigged ship), panel (a battened sail beside the mast), bare (no yards).",
                      },
                      broken: {
                        type: "number",
                        minimum: 0.2,
                        maximum: 0.9,
                        description: "A mast broken at this share of its height, no sails over the break.",
                      },
                      side: {
                        type: "string",
                        enum: ["both", "left", "right"],
                        description: "A row's side (default both).",
                      },
                      place: {
                        type: "string",
                        enum: ["on", "outside", "over"],
                        description:
                          "A row on the rail (default), hung outside it, or lying over it half outboard; a boat fitting stowed on deck (default) or slung outside the rail.",
                      },
                      facing: {
                        type: "string",
                        enum: ["forward", "aft", "out", "in"],
                        description:
                          "Which way a fitting by hint faces (default forward; out and in by the side it stands on).",
                      },
                      walls: {
                        type: "string",
                        enum: ["walled", "open"],
                        description:
                          "A house walled (a room with a door onto the deck, on a decked body only; the default) or open on corner posts.",
                      },
                      roof: {
                        type: "string",
                        enum: ["roof", "canopy", "none"],
                        description: "A house's roof (default roof).",
                      },
                      sag: {
                        type: "number",
                        minimum: 0,
                        maximum: 0.3,
                        description: "A line's sag at its middle, a share of its span (default 0.03).",
                      },
                    },
                  },
                },
              },
              minItems: 1,
              maxItems: 40,
            },
          },
        },
        stamp: {
          type: "object",
          additionalProperties: false,
          description:
            "A placement of an assembly. at: the cell under its origin. rot: quarter turn (left out: 0). on: leave it out (the ground; the only mount built yet). claim: leave it out: from generator 9 people go wherever its pieces leave room (before: solid). solid: every cell it covers is blocked. none (from generator 9): small decoration that never blocks.",
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
            },
            assembly: {
              type: "string",
            },
            at: {
              type: "array",
              items: {
                type: "integer",
              },
              minItems: 2,
              maxItems: 2,
            },
            rot: {
              type: "integer",
              enum: [0, 90, 180, 270],
            },
            shift: {
              type: "array",
              items: {
                type: "number",
                minimum: -0.99,
                maximum: 0.99,
              },
              minItems: 2,
              maxItems: 2,
              description: "Tiles east, north.",
            },
            lift: {
              type: "number",
              description: "Tiles, a multiple of 0.25.",
            },
            on: {
              type: "object",
              additionalProperties: false,
              properties: {
                to: {
                  const: "ground",
                },
              },
              required: ["to"],
            },
            claim: {
              type: "string",
              enum: ["solid", "none"],
            },
            name: {
              type: "string",
              maxLength: 60,
            },
            notes: {
              type: "string",
              maxLength: 2000,
            },
          },
          required: ["id", "assembly", "at"],
        },
      },
    },
  },
  {
    name: "edit_plan",
    streamInput: true,
    description:
      'Change the existing plan with a batch of operations applied in order as ONE transaction: if any op or the resulting plan is invalid, nothing is applied and you get every problem with hints — fix them and call edit_plan again. Use for every change after the first draft: add/update/remove/move/duplicate elements by id, reshape areas, materialize generated features. Group related changes into one call. A composed object is an element too (add with kind "object"); update or remove one of its parts by "<object id>.<part id>", and add a part by updating the object\'s whole parts list. An assembly is placed by an element of kind "stamp" ({id, assembly, at, rot?, shift?, lift?, on?, claim?}) and written with write_assembly; remove an assembly by its id once nothing places it. baseVersion must be the current plan version.',
    inputSchema: {
      type: "object",
      required: ["baseVersion", "summary", "ops"],
      additionalProperties: false,
      properties: {
        baseVersion: {
          type: "integer",
        },
        summary: {
          type: "string",
          description: "≤ 80 chars, becomes the version label.",
        },
        changes: {
          type: "array",
          items: {
            type: "string",
          },
          maxItems: 6,
          description: "≤ 6 short bullets describing what changed, naming rooms by key.",
        },
        ops: {
          type: "array",
          items: {
            $ref: "#/$defs/op",
          },
          minItems: 1,
          maxItems: 100,
        },
      },
      $defs: {
        shape: {
          description:
            "Cell-set shape. A cell is inside iff its center is inside. Prefer rect for rooms, route for corridors, cave/blob for organic spaces.",
          oneOf: [
            {
              type: "object",
              required: ["type", "x", "y", "w", "h"],
              additionalProperties: false,
              properties: {
                type: {
                  const: "rect",
                },
                x: {
                  type: "integer",
                },
                y: {
                  type: "integer",
                },
                w: {
                  type: "integer",
                },
                h: {
                  type: "integer",
                },
              },
            },
            {
              type: "object",
              required: ["type", "points"],
              additionalProperties: false,
              properties: {
                type: {
                  const: "polygon",
                },
                points: {
                  type: "array",
                  items: {
                    type: "array",
                    items: {
                      type: "integer",
                    },
                    minItems: 2,
                    maxItems: 2,
                    description: "[x, y] grid VERTEX (corner) coordinates.",
                  },
                  minItems: 3,
                  maxItems: 64,
                },
              },
            },
            {
              type: "object",
              required: ["type", "cx", "cy", "r"],
              additionalProperties: false,
              properties: {
                type: {
                  const: "circle",
                },
                cx: {
                  type: "number",
                },
                cy: {
                  type: "number",
                },
                r: {
                  type: "number",
                },
              },
            },
            {
              type: "object",
              required: ["type", "cx", "cy", "rx", "ry"],
              additionalProperties: false,
              properties: {
                type: {
                  const: "ellipse",
                },
                cx: {
                  type: "number",
                },
                cy: {
                  type: "number",
                },
                rx: {
                  type: "number",
                },
                ry: {
                  type: "number",
                },
              },
            },
            {
              type: "object",
              required: ["type", "cx", "cy", "r"],
              additionalProperties: false,
              properties: {
                type: {
                  const: "blob",
                },
                cx: {
                  type: "number",
                },
                cy: {
                  type: "number",
                },
                r: {
                  type: "number",
                },
                roughness: {
                  type: "number",
                  description: "0..1, default 0.35",
                },
                seed: {
                  type: "integer",
                },
              },
            },
            {
              type: "object",
              required: ["type", "x", "y", "w", "h"],
              additionalProperties: false,
              properties: {
                type: {
                  const: "cave",
                },
                x: {
                  type: "integer",
                },
                y: {
                  type: "integer",
                },
                w: {
                  type: "integer",
                },
                h: {
                  type: "integer",
                },
                fill: {
                  type: "number",
                  description: "0.3..0.7, default 0.45",
                },
                steps: {
                  type: "integer",
                  description: "0..8, default 4",
                },
                seed: {
                  type: "integer",
                },
              },
            },
            {
              type: "object",
              required: ["type", "x", "y", "rows"],
              additionalProperties: false,
              properties: {
                type: {
                  const: "cells",
                },
                x: {
                  type: "integer",
                },
                y: {
                  type: "integer",
                },
                rows: {
                  type: "array",
                  items: {
                    type: "string",
                  },
                  maxItems: 64,
                  description: "'#' = in, '.' = out; ≤ 64×64",
                },
              },
            },
            {
              type: "object",
              required: ["type", "points"],
              additionalProperties: false,
              properties: {
                type: {
                  const: "path",
                },
                points: {
                  type: "array",
                  items: {
                    type: "array",
                    items: {
                      type: "integer",
                    },
                    minItems: 2,
                    maxItems: 2,
                    description: "[x, y] cell coordinates (x east, y south).",
                  },
                  minItems: 2,
                },
                width: {
                  type: "integer",
                  description: "1..5, default 1",
                },
              },
              description: "Thick polyline through cell centers; consecutive points axis-aligned.",
            },
            {
              type: "object",
              required: ["type", "from", "to"],
              additionalProperties: false,
              properties: {
                type: {
                  const: "route",
                },
                from: {
                  oneOf: [
                    {
                      type: "string",
                      pattern: "^[a-z][a-z0-9_]{0,31}$",
                      description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                    },
                    {
                      type: "array",
                      items: {
                        type: "integer",
                      },
                      minItems: 2,
                      maxItems: 2,
                      description: "[x, y] cell coordinates (x east, y south).",
                    },
                  ],
                },
                to: {
                  oneOf: [
                    {
                      type: "string",
                      pattern: "^[a-z][a-z0-9_]{0,31}$",
                      description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                    },
                    {
                      type: "array",
                      items: {
                        type: "integer",
                      },
                      minItems: 2,
                      maxItems: 2,
                      description: "[x, y] cell coordinates (x east, y south).",
                    },
                  ],
                },
                width: {
                  type: "integer",
                  enum: [1, 2, 3],
                },
                bend: {
                  type: "string",
                  enum: ["hv", "vh"],
                },
                openings: {
                  type: "string",
                  enum: [
                    "door",
                    "double_door",
                    "locked_door",
                    "secret_door",
                    "portcullis",
                    "archway",
                    "open",
                    "window",
                    "arrow_slit",
                    "bars",
                  ],
                },
              },
              description:
                "L-shaped corridor between two areas (or cells); never overwrites other areas; auto-adds openings where it meets them.",
            },
          ],
        },
        area: {
          type: "object",
          required: ["id", "kind", "shape"],
          additionalProperties: false,
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
              description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
            },
            kind: {
              type: "string",
              enum: ["room", "corridor", "cave", "building", "courtyard", "zone", "bridge"],
              description:
                "zone = names cells only (never changes floor, height or walls). bridge = a walkable deck over a drop: open air under it, railings on the sides facing the drop, deck height = floorHeight or the floor at its ends; list it AFTER the areas it crosses.",
            },
            name: {
              type: "string",
            },
            key: {
              type: "string",
              description: 'Room-key label, e.g. "1" or "A3".',
            },
            shape: {
              $ref: "#/$defs/shape",
            },
            floor: {
              type: "string",
              enum: [
                "flagstone",
                "stone_tile",
                "marble",
                "brick",
                "cobble",
                "wood_plank",
                "carpet",
                "rock",
                "dirt",
                "grass",
                "sand",
                "gravel",
                "mud",
                "snow",
                "ice",
                "swamp",
                "water_shallow",
                "water_deep",
                "lava",
                "bridge_wood",
                "asphalt",
                "concrete",
                "none",
              ],
              description:
                "Omitted = the theme default. Generator 4, a room on a solid-base level: leave it off and the room takes a floor from its purpose in the theme's floor family, unlike its neighbours' where it can; a passage or an abandoned room keeps the default. Name a floor only to choose one (naming the theme default counts as leaving it off).",
            },
            floorHeight: {
              type: "number",
              description:
                "Tiles relative to the level, multiple of 0.25, -4..4 (dais 0.5, pit -1). Omitted = keep the height underneath (e.g. from a height op). Generator 4: a room on a solid-base level that a corridor opens into (an opening, a route ending on it, or no wall between) sits a quarter tile above it when this is omitted; 0 keeps it level.",
            },
            walls: {
              type: "string",
              enum: ["auto", "perimeter", "none"],
            },
            wallStyle: {
              type: "string",
              enum: [
                "wall",
                "stone",
                "brick",
                "wood",
                "cave_rock",
                "plaster",
                "palisade",
                "fence",
                "hedge",
                "low_wall",
                "railing",
                "iron_bars",
                "ruined",
                "railing_stone",
                "concrete",
                "metal",
                "panel",
                "marble",
                "dark_stone",
                "timber",
              ],
            },
            wallHeight: {
              type: "number",
              description: "Tiles (1 = 5 ft), multiple of 0.25.",
            },
            labelAt: {
              type: "array",
              items: {
                type: "integer",
              },
              minItems: 2,
              maxItems: 2,
              description: "[x, y] cell coordinates (x east, y south).",
            },
            theme: {
              type: "string",
            },
            notes: {
              type: "string",
            },
            readAloud: {
              type: "string",
              description: "Boxed text read to players on entry.",
            },
            encounter: {
              type: "string",
              description: "Encounter line(s) in the brief's game system.",
            },
            tags: {
              type: "array",
              items: {
                type: "string",
              },
            },
            purpose: {
              type: "string",
              enum: [
                "tavern",
                "dining",
                "kitchen",
                "library",
                "study",
                "armoury",
                "barracks",
                "bedroom",
                "storeroom",
                "shrine",
                "crypt",
                "prison",
                "forge",
                "laboratory",
                "treasury",
                "washroom",
                "throne_room",
                "ruin",
                "passage",
              ],
              description:
                "Generator 4: set it only when the name does not say what the room is for (its outline line says how it reads); it wins over the name, tags and notes. Generator 5: the name also picks kinds this list lacks (shop, stable, lounge or parlour, classroom, command, ward or infirmary); leave purpose off for those. Generator 9: a name with a word that often means something else (Entrance hall, Lower cells) and nothing in the map to back it settles no use: set purpose, or the room gets plain furniture.",
            },
            light: {
              type: "string",
              enum: ["dark", "dim", "moderate", "bright", "flooded"],
              description:
                "Generator 5: how many lights mark the place in use, dark (none) to flooded; not the board's brightness. Omitted = read from its words, else the place around it.",
            },
            condition: {
              type: "string",
              enum: ["intact", "weathered", "ramshackle", "ruined"],
              description:
                "Generator 5: how kept the place is (a ruined room is rubble, sparsely dressed). Omitted = read from its words, else the place around it.",
            },
            wealth: {
              type: "string",
              enum: ["poor", "modest", "wealthy", "lavish"],
              description:
                "Generator 5: how plain or rich its trims and contents are. Omitted = read from its words, else the place around it.",
            },
            railing: {
              type: "string",
              enum: [
                "wall",
                "stone",
                "brick",
                "wood",
                "cave_rock",
                "plaster",
                "palisade",
                "fence",
                "hedge",
                "low_wall",
                "railing",
                "iron_bars",
                "ruined",
                "railing_stone",
                "concrete",
                "metal",
                "panel",
                "marble",
                "dark_stone",
                "timber",
                "none",
              ],
              description:
                "bridge only: railing style on the edges facing the drop (default low_wall; ruined for a crumbling bridge).",
            },
            broken: {
              type: "array",
              items: {
                type: "array",
                items: {
                  type: "integer",
                },
                minItems: 2,
                maxItems: 2,
                description: "[x, y] cell coordinates (x east, y south).",
              },
              maxItems: 64,
              description: "bridge only: deck cells that have fallen away.",
            },
            crumble: {
              type: "number",
              description:
                "bridge only: 0..0.6 fraction of deck cells crumbled away; a way across always remains.",
            },
            span: {
              type: "string",
              enum: ["arch", "flat", "plank", "natural"],
              description:
                "bridge only: arch (stone, rises to the middle, piers, parapet), flat, plank (wood, sags, rope railing), natural (rock span or fallen column). Default by floor. A bridge whose ends touch floors at different heights becomes an inclined span with steps.",
            },
            arch: {
              type: "number",
              description: "bridge only: rise of the middle above the ends, tiles 0..2.",
            },
          },
        },
        opening: {
          type: "object",
          required: ["id", "kind"],
          additionalProperties: false,
          description:
            "Give EITHER between (preferred) OR at. secret_door is a wall that looks solid to players and opens only for the GM (always gmOnly): use it for a hidden shrine, vault or escape, with the room behind reached some other way too if players must be able to find it. Generator 4 builds it as one wall piece standing in the doorway; the build notes tell the GM which piece to delete in TaleSpire to open the way.",
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
              description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
            },
            kind: {
              type: "string",
              enum: [
                "door",
                "double_door",
                "locked_door",
                "secret_door",
                "portcullis",
                "archway",
                "open",
                "window",
                "arrow_slit",
                "bars",
              ],
            },
            between: {
              type: "array",
              items: {
                type: "string",
              },
              minItems: 2,
              maxItems: 2,
              description: '[areaId, areaId|"@outside"]',
            },
            position: {
              type: "number",
              description: "0..1 along the shared boundary, default 0.5",
            },
            at: {
              type: "object",
              required: ["x", "y", "side"],
              additionalProperties: false,
              properties: {
                x: {
                  type: "integer",
                },
                y: {
                  type: "integer",
                },
                side: {
                  type: "string",
                  enum: ["N", "E", "S", "W"],
                },
              },
            },
            width: {
              type: "integer",
              enum: [1, 2, 3],
            },
            label: {
              type: "string",
            },
            notes: {
              type: "string",
            },
            gmOnly: {
              type: "boolean",
            },
          },
        },
        wallRun: {
          type: "object",
          required: ["id", "op", "points"],
          additionalProperties: false,
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
              description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
            },
            op: {
              type: "string",
              enum: ["add", "remove"],
            },
            points: {
              type: "array",
              items: {
                type: "array",
                items: {
                  type: "integer",
                },
                minItems: 2,
                maxItems: 2,
                description: "[x, y] grid VERTEX (corner) coordinates.",
              },
              minItems: 2,
              maxItems: 64,
            },
            style: {
              type: "string",
              enum: [
                "wall",
                "stone",
                "brick",
                "wood",
                "cave_rock",
                "plaster",
                "palisade",
                "fence",
                "hedge",
                "low_wall",
                "railing",
                "iron_bars",
                "ruined",
                "railing_stone",
                "concrete",
                "metal",
                "panel",
                "marble",
                "dark_stone",
                "timber",
              ],
            },
            height: {
              type: "number",
              description: "Tiles (1 = 5 ft), multiple of 0.25.",
            },
          },
        },
        feature: {
          type: "object",
          required: ["id", "type", "at"],
          additionalProperties: false,
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
              description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
            },
            type: {
              type: "string",
              enum: [
                "table",
                "round_table",
                "chair",
                "bench",
                "stool",
                "bed",
                "bunk_bed",
                "wardrobe",
                "bookshelf",
                "desk",
                "chest",
                "barrel",
                "crate",
                "sack",
                "shelf",
                "counter",
                "bar_counter",
                "throne",
                "rug",
                "cauldron",
                "anvil",
                "forge",
                "weapon_rack",
                "armor_stand",
                "cage",
                "stocks",
                "pillar",
                "statue",
                "altar",
                "fountain",
                "well",
                "brazier",
                "torch_wall",
                "candelabra",
                "banner_wall",
                "painting_wall",
                "sarcophagus",
                "coffin",
                "tomb",
                "bones",
                "rubble",
                "web",
                "debris",
                "pool",
                "lever",
                "trap",
                "trap_plate",
                "chandelier",
                "tree",
                "dead_tree",
                "pine_tree",
                "bush",
                "rock",
                "boulder",
                "stump",
                "log",
                "mushroom",
                "flowers",
                "tall_grass",
                "reeds",
                "campfire",
                "tent",
                "cart",
                "wagon",
                "fence_post",
                "signpost",
                "standing_stone",
                "grave",
                "stalagmite",
                "stalactite",
                "rock_formation",
                "cave_in",
                "crystal",
                "giant_mushroom",
                "root",
                "root_large",
                "roots_wall",
                "vines",
                "tree_large",
                "candles",
                "skull_pile",
                "spawn_point",
                "torch_floor",
                "lantern",
                "magic_fire",
                "lava_glow",
                "fire_pit",
                "monolith",
                "cave_column",
                "statue_large",
                "mine_cart",
                "rails",
                "mine_support",
                "chains",
                "landmark",
                "tall_marker",
                "formation",
                "cluster_tall",
                "undergrowth",
                "ground_cover",
                "accent_light",
                "edge_dressing",
                "small_detail",
                "wall_dressing",
                "bank_dressing",
                "jetty",
                "vehicle",
                "seating",
                "signage",
                "cliff_face",
                "cliff_crest",
                "stall",
                "goods",
                "overhead",
                "line_post",
                "clutter",
                "shelf_line",
                "custom",
              ],
              description:
                "Generator 4: clutter is the small things a room's dressing stands on its furniture (variant table, study, store, tools or shelf) and shelf_line a wall shelf plank for them (needs wall); a room dressed by default or by a preset already has both.",
            },
            at: {
              type: "array",
              items: {
                type: "integer",
              },
              minItems: 2,
              maxItems: 2,
              description: "[x, y] cell coordinates (x east, y south).",
            },
            rot: {
              type: "integer",
              enum: [0, 90, 180, 270],
              description:
                "Quarter turns clockwise seen from above (north up). A piece with a front (furniture, a custom piece) faces south (+y) at 0, west at 90, north at 180, east at 270; a wall-mounted piece faces out of its wall. Pieces without a front (logs, rubble, rocks, trees) are only turned by it, and some ignore it. compile_preview's customPieces says which side a custom piece faces as built; check others in the 3D look.",
            },
            size: {
              type: "array",
              items: {
                type: "integer",
              },
              minItems: 2,
              maxItems: 2,
              description:
                "Cells [w, h] before rot: at rot 90 or 270 the feature covers h cells west-east and w north-south. Leave it off for a named type (the piece keeps its own footprint). For custom, the size of the thing: only an asset within about nine times its area either way is taken. On a footprint longer one way than the other, a piece is turned a further quarter when that lays its long side along the footprint's.",
            },
            wall: {
              type: "string",
              enum: ["N", "E", "S", "W"],
            },
            lift: {
              type: "number",
              description: "Tiles (1 = 5 ft), multiple of 0.25.",
            },
            variant: {
              type: "string",
            },
            hint: {
              type: "string",
              description:
                'Required for type "custom": a plain noun that is a whole word of the game asset\'s name ("wheel", "anchor", "skull"); its last word must be in the name.',
            },
            label: {
              type: "string",
            },
            notes: {
              type: "string",
            },
            gmOnly: {
              type: "boolean",
            },
          },
        },
        terrain: {
          oneOf: [
            {
              type: "object",
              required: ["id", "op", "shape", "material"],
              additionalProperties: false,
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "paint",
                },
                shape: {
                  $ref: "#/$defs/shape",
                },
                material: {
                  type: "string",
                  enum: [
                    "flagstone",
                    "stone_tile",
                    "marble",
                    "brick",
                    "cobble",
                    "wood_plank",
                    "carpet",
                    "rock",
                    "dirt",
                    "grass",
                    "sand",
                    "gravel",
                    "mud",
                    "snow",
                    "ice",
                    "swamp",
                    "water_shallow",
                    "water_deep",
                    "lava",
                    "bridge_wood",
                    "asphalt",
                    "concrete",
                  ],
                },
                layer: {
                  type: "string",
                  enum: ["under", "over"],
                  description:
                    "under (default) = applied before the areas: paint/noise/path under are replaced wherever an area sets its floor (use under for outdoor ground and roads); a height op under sets the ground height that areas without floorHeight inherit. over = applied after the areas, on their floor (water or lava in a cave, a dais or pit inside a room).",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op", "shape"],
              additionalProperties: false,
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "height",
                },
                shape: {
                  $ref: "#/$defs/shape",
                },
                delta: {
                  type: "number",
                  description: "Tiles (1 = 5 ft), multiple of 0.25.",
                },
                set: {
                  type: "number",
                  description: "Tiles (1 = 5 ft), multiple of 0.25.",
                },
                smooth: {
                  type: "integer",
                },
                layer: {
                  type: "string",
                  enum: ["under", "over"],
                  description:
                    "under (default) = applied before the areas: paint/noise/path under are replaced wherever an area sets its floor (use under for outdoor ground and roads); a height op under sets the ground height that areas without floorHeight inherit. over = applied after the areas, on their floor (water or lava in a cave, a dais or pit inside a room).",
                },
                edge: {
                  type: "string",
                  enum: ["ragged", "clean"],
                  description: "ragged breaks the outline (natural ground; default on open-air levels).",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op", "shape", "material", "coverage"],
              additionalProperties: false,
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "noise",
                },
                shape: {
                  $ref: "#/$defs/shape",
                },
                material: {
                  type: "string",
                  enum: [
                    "flagstone",
                    "stone_tile",
                    "marble",
                    "brick",
                    "cobble",
                    "wood_plank",
                    "carpet",
                    "rock",
                    "dirt",
                    "grass",
                    "sand",
                    "gravel",
                    "mud",
                    "snow",
                    "ice",
                    "swamp",
                    "water_shallow",
                    "water_deep",
                    "lava",
                    "bridge_wood",
                    "asphalt",
                    "concrete",
                  ],
                },
                coverage: {
                  type: "number",
                },
                scale: {
                  type: "integer",
                },
                seed: {
                  type: "integer",
                },
                layer: {
                  type: "string",
                  enum: ["under", "over"],
                  description:
                    "under (default) = applied before the areas: paint/noise/path under are replaced wherever an area sets its floor (use under for outdoor ground and roads); a height op under sets the ground height that areas without floorHeight inherit. over = applied after the areas, on their floor (water or lava in a cave, a dais or pit inside a room).",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op", "width", "material"],
              additionalProperties: false,
              description:
                "Road, trail, track or stream bed of a material along a line: give points (cell centres), or connect (area ids, feature ids or [x,y] cells joined in order, winding with jitter). kerb edges it with kerb pieces. Generator 7: where it crosses a rise it gets a way up there by itself (a slope, steps or a ladder, by the run free of buildings in front of and behind the edge).",
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "path",
                },
                points: {
                  type: "array",
                  items: {
                    type: "array",
                    items: {
                      type: "integer",
                    },
                    minItems: 2,
                    maxItems: 2,
                    description: "[x, y] cell coordinates (x east, y south).",
                  },
                  minItems: 2,
                },
                connect: {
                  type: "array",
                  items: {
                    oneOf: [
                      {
                        type: "string",
                      },
                      {
                        type: "array",
                        items: {
                          type: "integer",
                        },
                        minItems: 2,
                        maxItems: 2,
                        description: "[x, y] cell coordinates (x east, y south).",
                      },
                    ],
                  },
                  minItems: 2,
                  maxItems: 16,
                },
                width: {
                  type: "integer",
                },
                material: {
                  type: "string",
                  enum: [
                    "flagstone",
                    "stone_tile",
                    "marble",
                    "brick",
                    "cobble",
                    "wood_plank",
                    "carpet",
                    "rock",
                    "dirt",
                    "grass",
                    "sand",
                    "gravel",
                    "mud",
                    "snow",
                    "ice",
                    "swamp",
                    "water_shallow",
                    "water_deep",
                    "lava",
                    "bridge_wood",
                    "asphalt",
                    "concrete",
                  ],
                },
                jitter: {
                  type: "number",
                },
                seed: {
                  type: "integer",
                },
                layer: {
                  type: "string",
                  enum: ["under", "over"],
                  description:
                    "under (default) = applied before the areas: paint/noise/path under are replaced wherever an area sets its floor (use under for outdoor ground and roads); a height op under sets the ground height that areas without floorHeight inherit. over = applied after the areas, on their floor (water or lava in a cave, a dais or pit inside a room).",
                },
                kerb: {
                  type: "boolean",
                  description: "Broken kerb stones here and there along the path's edges.",
                },
                style: {
                  type: "string",
                  enum: ["natural", "straight"],
                  description:
                    "natural winds and varies in width (default for dirt, gravel, grass, sand, mud, snow, rock); straight for paved roads and corridors.",
                },
                sidewalk: {
                  type: "object",
                  required: ["width", "material"],
                  additionalProperties: false,
                  description:
                    "Makes the path a road (straight, no jitter) with a raised pavement on both sides and kerbs between (kerb false turns them off).",
                  properties: {
                    width: {
                      type: "integer",
                    },
                    material: {
                      type: "string",
                      enum: [
                        "flagstone",
                        "stone_tile",
                        "marble",
                        "brick",
                        "cobble",
                        "wood_plank",
                        "carpet",
                        "rock",
                        "dirt",
                        "grass",
                        "sand",
                        "gravel",
                        "mud",
                        "snow",
                        "ice",
                        "swamp",
                        "water_shallow",
                        "water_deep",
                        "lava",
                        "bridge_wood",
                        "asphalt",
                        "concrete",
                      ],
                    },
                    raise: {
                      type: "number",
                      description: "pavement height above the road, tiles (default 0.25)",
                    },
                  },
                },
                crossings: {
                  type: "array",
                  items: {
                    type: "number",
                  },
                  description:
                    "Pedestrian crossings at these fractions of the road's length (0..1); makes the path a road.",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op", "feature", "density"],
              additionalProperties: false,
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "scatter",
                },
                feature: {
                  type: "string",
                  enum: [
                    "table",
                    "round_table",
                    "chair",
                    "bench",
                    "stool",
                    "bed",
                    "bunk_bed",
                    "wardrobe",
                    "bookshelf",
                    "desk",
                    "chest",
                    "barrel",
                    "crate",
                    "sack",
                    "shelf",
                    "counter",
                    "bar_counter",
                    "throne",
                    "rug",
                    "cauldron",
                    "anvil",
                    "forge",
                    "weapon_rack",
                    "armor_stand",
                    "cage",
                    "stocks",
                    "pillar",
                    "statue",
                    "altar",
                    "fountain",
                    "well",
                    "brazier",
                    "torch_wall",
                    "candelabra",
                    "banner_wall",
                    "painting_wall",
                    "sarcophagus",
                    "coffin",
                    "tomb",
                    "bones",
                    "rubble",
                    "web",
                    "debris",
                    "pool",
                    "lever",
                    "trap",
                    "trap_plate",
                    "chandelier",
                    "tree",
                    "dead_tree",
                    "pine_tree",
                    "bush",
                    "rock",
                    "boulder",
                    "stump",
                    "log",
                    "mushroom",
                    "flowers",
                    "tall_grass",
                    "reeds",
                    "campfire",
                    "tent",
                    "cart",
                    "wagon",
                    "fence_post",
                    "signpost",
                    "standing_stone",
                    "grave",
                    "stalagmite",
                    "stalactite",
                    "rock_formation",
                    "cave_in",
                    "crystal",
                    "giant_mushroom",
                    "root",
                    "root_large",
                    "roots_wall",
                    "vines",
                    "tree_large",
                    "candles",
                    "skull_pile",
                    "spawn_point",
                    "torch_floor",
                    "lantern",
                    "magic_fire",
                    "lava_glow",
                    "fire_pit",
                    "monolith",
                    "cave_column",
                    "statue_large",
                    "mine_cart",
                    "rails",
                    "mine_support",
                    "chains",
                    "landmark",
                    "tall_marker",
                    "formation",
                    "cluster_tall",
                    "undergrowth",
                    "ground_cover",
                    "accent_light",
                    "edge_dressing",
                    "small_detail",
                    "wall_dressing",
                    "bank_dressing",
                    "jetty",
                    "vehicle",
                    "seating",
                    "signage",
                    "cliff_face",
                    "cliff_crest",
                    "stall",
                    "goods",
                    "overhead",
                    "line_post",
                    "clutter",
                    "shelf_line",
                    "custom",
                  ],
                },
                shape: {
                  $ref: "#/$defs/shape",
                },
                exclude: {
                  type: "array",
                  items: {
                    $ref: "#/$defs/shape",
                  },
                  maxItems: 8,
                },
                density: {
                  type: "number",
                  description: "0..1",
                },
                minSpacing: {
                  type: "integer",
                },
                avoid: {
                  type: "array",
                  items: {
                    type: "string",
                    enum: ["water", "paths", "areas", "walls", "features", "links"],
                  },
                },
                variants: {
                  type: "array",
                  items: {
                    type: "string",
                  },
                },
                randomRotation: {
                  type: "boolean",
                },
                seed: {
                  type: "integer",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op", "preset"],
              additionalProperties: false,
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "dress",
                },
                area: {
                  type: "string",
                  description:
                    "area: optional on generator 2 — leave it out (or give the level id) to dress the whole level: the open ground and each zone.",
                },
                preset: {
                  type: "string",
                  enum: [
                    "tavern",
                    "library",
                    "barracks",
                    "bedroom",
                    "kitchen",
                    "storeroom",
                    "throne_room",
                    "shrine",
                    "crypt",
                    "prison",
                    "forge",
                    "laboratory",
                    "treasury",
                    "ruin",
                    "camp",
                    "ritual_circle",
                    "overgrown",
                    "cavern",
                    "collapse",
                    "crystal_grotto",
                    "campsite",
                    "shrine_ruin",
                    "bone_pit",
                    "mine_works",
                    "mushroom_grove",
                    "barricade",
                    "natural_clusters",
                    "woodland",
                    "forest",
                    "dense_forest",
                    "street",
                    "alley",
                    "plaza",
                  ],
                  description:
                    "Generator 4: a room preset (tavern to treasury in this list) furnishes and lights the room as that purpose, the way a room named for it is dressed by default (density 0.5 is the default amount); use one to choose the purpose or the amount.",
                },
                density: {
                  type: "number",
                },
                seed: {
                  type: "integer",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op", "points", "width"],
              additionalProperties: false,
              description:
                "A meandering trench cut into the floor of the areas it crosses (always applied after the areas): a chasm, crevasse, ravine or rift, and also a stream or river bed (floor water_shallow, depth 0.5..1) or a dry gully. Cliff sides, optional bridges across.",
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "chasm",
                },
                points: {
                  type: "array",
                  items: {
                    type: "array",
                    items: {
                      type: "integer",
                    },
                    minItems: 2,
                    maxItems: 2,
                    description: "[x, y] cell coordinates (x east, y south).",
                  },
                  minItems: 2,
                  maxItems: 64,
                  description:
                    "Course as cell centres, any direction; run it from wall to wall across the room.",
                },
                width: {
                  type: "number",
                  description: "Average width in cells, 1..12.",
                },
                depth: {
                  type: "number",
                  description: "Tiles below the floor, 0.5..4, multiple of 0.25 (default 3).",
                },
                meander: {
                  type: "number",
                  description: "0..1 (default 0.5): how much the course and the banks wander.",
                },
                floor: {
                  type: "string",
                  enum: [
                    "flagstone",
                    "stone_tile",
                    "marble",
                    "brick",
                    "cobble",
                    "wood_plank",
                    "carpet",
                    "rock",
                    "dirt",
                    "grass",
                    "sand",
                    "gravel",
                    "mud",
                    "snow",
                    "ice",
                    "swamp",
                    "water_shallow",
                    "water_deep",
                    "lava",
                    "bridge_wood",
                    "asphalt",
                    "concrete",
                    "none",
                  ],
                  description:
                    "Bottom: lava, water_deep, water_shallow, rock… (default: keep the floor); none = bottomless.",
                },
                bridges: {
                  type: "array",
                  maxItems: 4,
                  items: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      at: {
                        type: "number",
                        description: "0..1 along the chasm (default 0.5).",
                      },
                      width: {
                        type: "integer",
                        description: "1..4 cells (default 2).",
                      },
                      floor: {
                        type: "string",
                        enum: [
                          "flagstone",
                          "stone_tile",
                          "marble",
                          "brick",
                          "cobble",
                          "wood_plank",
                          "carpet",
                          "rock",
                          "dirt",
                          "grass",
                          "sand",
                          "gravel",
                          "mud",
                          "snow",
                          "ice",
                          "swamp",
                          "water_shallow",
                          "water_deep",
                          "lava",
                          "bridge_wood",
                          "asphalt",
                          "concrete",
                        ],
                        description: "Deck material (default flagstone).",
                      },
                      railing: {
                        type: "string",
                        enum: [
                          "wall",
                          "stone",
                          "brick",
                          "wood",
                          "cave_rock",
                          "plaster",
                          "palisade",
                          "fence",
                          "hedge",
                          "low_wall",
                          "railing",
                          "iron_bars",
                          "ruined",
                          "railing_stone",
                          "concrete",
                          "metal",
                          "panel",
                          "marble",
                          "dark_stone",
                          "timber",
                          "none",
                        ],
                        description: "default low_wall; ruined suits an old bridge.",
                      },
                      crumble: {
                        type: "number",
                        description:
                          "0..0.6 fraction of the deck crumbled away (a way across always remains).",
                      },
                      span: {
                        type: "string",
                        enum: ["arch", "flat", "plank", "natural"],
                        description: "default arch (stone) or plank (wood floor).",
                      },
                      arch: {
                        type: "number",
                        description: "rise of the middle above the ends, tiles 0..2.",
                      },
                    },
                  },
                },
                seed: {
                  type: "integer",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op", "shape"],
              additionalProperties: false,
              description:
                "Tiered platform: dais, stepped pyramid, terrace, raised walkway, plateau; negative rise = sunken pit or amphitheatre. Rings each inset cells inside the one below and rise tiles higher. Cut into open floor (after the areas). Steps of 0.5 are walkable everywhere; stairs adds a flight on those sides.",
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "platform",
                },
                shape: {
                  $ref: "#/$defs/shape",
                },
                tiers: {
                  type: "integer",
                  description: "1..5 (default 3).",
                },
                rise: {
                  type: "number",
                  description: "Tiles per tier, -2..2, not 0, multiple of 0.25 (default 0.5).",
                },
                inset: {
                  type: "integer",
                  description: "Cells each tier steps in, 1..4 (default 1).",
                },
                material: {
                  type: "string",
                  enum: [
                    "flagstone",
                    "stone_tile",
                    "marble",
                    "brick",
                    "cobble",
                    "wood_plank",
                    "carpet",
                    "rock",
                    "dirt",
                    "grass",
                    "sand",
                    "gravel",
                    "mud",
                    "snow",
                    "ice",
                    "swamp",
                    "water_shallow",
                    "water_deep",
                    "lava",
                    "bridge_wood",
                    "asphalt",
                    "concrete",
                  ],
                },
                topMaterial: {
                  type: "string",
                  enum: [
                    "flagstone",
                    "stone_tile",
                    "marble",
                    "brick",
                    "cobble",
                    "wood_plank",
                    "carpet",
                    "rock",
                    "dirt",
                    "grass",
                    "sand",
                    "gravel",
                    "mud",
                    "snow",
                    "ice",
                    "swamp",
                    "water_shallow",
                    "water_deep",
                    "lava",
                    "bridge_wood",
                    "asphalt",
                    "concrete",
                  ],
                },
                stairs: {
                  type: "array",
                  items: {
                    type: "string",
                    enum: ["N", "E", "S", "W"],
                  },
                  maxItems: 4,
                  description: "Sides that get a 2-wide flight of steps to the top.",
                },
                edge: {
                  type: "string",
                  enum: ["ragged", "clean"],
                  description:
                    "ragged = organic wandering contours (mounds, terraces, hills; default on open-air levels for natural materials); clean = crisp built tiers (daises).",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op", "from", "to"],
              additionalProperties: false,
              description:
                "A straight flight of steps between two floor cells on one row or column, at any two heights (ledge to floor, into a dry chasm, up to a terrace or plateau). The cells between step evenly; every step is walkable. Give it at least a cell of run per tile of climb; a step of more than 1.25 tiles is built as a ladder. Generator 7: stairs whose ends do not climb are laid across the nearest rise within 6 cells along their line, so put the ends well either side of a ragged edge.",
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "stairs",
                },
                from: {
                  type: "array",
                  items: {
                    type: "integer",
                  },
                  minItems: 2,
                  maxItems: 2,
                  description: "[x, y] cell coordinates (x east, y south).",
                },
                to: {
                  type: "array",
                  items: {
                    type: "integer",
                  },
                  minItems: 2,
                  maxItems: 2,
                  description: "[x, y] cell coordinates (x east, y south).",
                },
                width: {
                  type: "integer",
                  minimum: 1,
                  maximum: 6,
                  description: "Stairs 1..3 (default 1); a ramp 3..6 (default 4).",
                },
                style: {
                  type: "string",
                  enum: ["stairs", "ramp"],
                  description:
                    "stairs (default): a flight of steps. ramp (generator 2): a rock ramp cut through a cliff, 3..6 cells wide, in any direction (a diagonal suits it), climbing at most 1 tile per 2.5 cells, so it needs a long run. An option for a natural slope where stairs would look built; whether minis walk it in game is not yet confirmed.",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op"],
              additionalProperties: false,
              description:
                "Uneven ground: gentle seeded bumps and hollows that stay walkable. Leave fighting space and paths out with exclude.",
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "uneven",
                },
                shape: {
                  $ref: "#/$defs/shape",
                },
                exclude: {
                  type: "array",
                  items: {
                    $ref: "#/$defs/shape",
                  },
                  maxItems: 8,
                },
                amount: {
                  type: "number",
                  description: "Largest change in tiles, 0.25..1 (default 0.5).",
                },
                scale: {
                  type: "number",
                  description: "Bump size in cells, 3..12 (default 6).",
                },
                seed: {
                  type: "integer",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op", "shape"],
              additionalProperties: false,
              description:
                "Outcrop: a rock mass, column, crag or buttress rising out of the floor with cliff sides (any setting).",
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "outcrop",
                },
                shape: {
                  $ref: "#/$defs/shape",
                },
                height: {
                  type: "number",
                  description: "Tiles, 0.5..4 (default 2).",
                },
                material: {
                  type: "string",
                  enum: [
                    "flagstone",
                    "stone_tile",
                    "marble",
                    "brick",
                    "cobble",
                    "wood_plank",
                    "carpet",
                    "rock",
                    "dirt",
                    "grass",
                    "sand",
                    "gravel",
                    "mud",
                    "snow",
                    "ice",
                    "swamp",
                    "water_shallow",
                    "water_deep",
                    "lava",
                    "bridge_wood",
                    "asphalt",
                    "concrete",
                  ],
                  description: "Top surface (default rock).",
                },
              },
            },
            {
              type: "object",
              required: ["id", "op", "shape"],
              additionalProperties: false,
              description:
                'Generator 3. An opening in the floor of this level so the level below shows through: a collapsed floor, a shaft, a gallery or balcony looking down into a hall. Put it inside a room of the upper level, over open floor of a room on the level below (stack the levels by elevation, one storey = 2.5). No wall is built round it (unlike an area with floor "none"): the edge gets a low railing or broken rim, a collapse gets a ragged outline and a heap of rubble on the floor below, and the build checks the cells beneath are open floor.',
              properties: {
                id: {
                  type: "string",
                  pattern: "^[a-z][a-z0-9_]{0,31}$",
                  description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
                },
                op: {
                  const: "floor_opening",
                },
                shape: {
                  $ref: "#/$defs/shape",
                },
                kind: {
                  type: "string",
                  enum: ["collapse", "shaft", "balcony"],
                  description:
                    "collapse (default): ragged hole, broken edge, rubble below. shaft: clean hole with a railing. balcony: like shaft, for a gallery over a room.",
                },
                edge: {
                  type: "string",
                  enum: ["ragged", "clean"],
                  description: "Outline (default: ragged for a collapse, clean otherwise).",
                },
                rim: {
                  type: "string",
                  enum: [
                    "wall",
                    "stone",
                    "brick",
                    "wood",
                    "cave_rock",
                    "plaster",
                    "palisade",
                    "fence",
                    "hedge",
                    "low_wall",
                    "railing",
                    "iron_bars",
                    "ruined",
                    "railing_stone",
                    "concrete",
                    "metal",
                    "panel",
                    "marble",
                    "dark_stone",
                    "timber",
                    "none",
                  ],
                  description:
                    "Edge piece. Generator 4 default: a collapse has none (broken rubble on the rim), a shaft a low_wall kerb, a balcony a railing; never ask for a 2-tall wall style, it hides the hole. Earlier generators: ruined for a collapse, iron_bars otherwise.",
                },
                rubble: {
                  type: "boolean",
                  description: "Collapse: heap rubble on the floor below (default true).",
                },
              },
            },
          ],
        },
        label: {
          type: "object",
          required: ["id", "text", "at"],
          additionalProperties: false,
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
              description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
            },
            text: {
              type: "string",
            },
            at: {
              type: "array",
              items: {
                type: "integer",
              },
              minItems: 2,
              maxItems: 2,
              description: "[x, y] cell coordinates (x east, y south).",
            },
            size: {
              type: "string",
              enum: ["s", "m", "l"],
            },
          },
        },
        link: {
          type: "object",
          required: ["id", "kind", "from", "to"],
          additionalProperties: false,
          description:
            'A way between two levels. `from` is always the LOWER level (lower elevation), `to` the upper; walkers go either way. Stairs: `from.at` is the first step (the foot, on the lower level) and `dir` is the way the run climbs; it covers one cell per tile of rise in a straight line (rise 2.5 = 3 cells, a 1-wide strip, or `width` wide), the cell BEHIND the foot (opposite `dir`) must be open floor, and the cells the run climbs over must be free floor on the lower level (a corridor the run climbs along becomes the stair). The top lands on the upper level one cell past the last step, which must be open floor there; the run\'s cells on the upper level become a stair well with no floor. Example: levels hall (elevation 0) and crypt (elevation -2.5); { kind: "stairs", from: { level: "crypt", at: [10, 20] }, to: { level: "hall" }, dir: "N" } occupies crypt (10,20), (10,19), (10,18), you step on from (10,21) (open floor), and you arrive on the hall at (10,17); the hall cells (10,18..20) get no floor (a stair well). A ladder or trapdoor occupies one cell: { kind: "ladder", from: { level: "shrine", at: [15, 20] }, to: { level: "crypt" } } climbs from shrine (15,20) up through a one-cell hole in the crypt floor at (15,20); you step on from any side cell of the lower level and off beside the hole above. Keep links out of the cells you build features on.',
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
              description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
            },
            kind: {
              type: "string",
              enum: ["stairs", "spiral_stairs", "ladder", "ramp", "trapdoor", "pit_drop"],
            },
            from: {
              type: "object",
              required: ["level", "at"],
              additionalProperties: false,
              properties: {
                level: {
                  type: "string",
                },
                at: {
                  type: "array",
                  items: {
                    type: "integer",
                  },
                  minItems: 2,
                  maxItems: 2,
                  description: "[x, y] cell coordinates (x east, y south).",
                },
              },
            },
            to: {
              type: "object",
              required: ["level"],
              additionalProperties: false,
              properties: {
                level: {
                  type: "string",
                },
                at: {
                  type: "array",
                  items: {
                    type: "integer",
                  },
                  minItems: 2,
                  maxItems: 2,
                  description: "[x, y] cell coordinates (x east, y south).",
                },
              },
            },
            dir: {
              type: "string",
              enum: ["N", "E", "S", "W"],
              description: "Stairs/ramp only: the way the run climbs from the foot (from.at).",
            },
            width: {
              type: "integer",
              enum: [1, 2],
            },
            label: {
              type: "string",
            },
            notes: {
              type: "string",
            },
          },
        },
        level: {
          type: "object",
          required: ["id", "name", "elevation", "bounds", "base"],
          additionalProperties: false,
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
              description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
            },
            name: {
              type: "string",
            },
            elevation: {
              type: "number",
              description:
                "Base of the floor in tiles. A level stacked over another (a dungeon of rooms above rooms) stands on its wall tops: put it the lower level's wall height + 0.5 (its floor) above it, 2.5 for the usual 2-tall walls. For a taller storey raise the lower level's wallHeight too (4 above 3.5-tall walls): higher than its walls reach, the floor hangs over an open slit. A stairs link covers one cell per tile of rise (2.5 = 3 cells). Let the levels overlap in plan (a hall over a crypt, cells under a guard room) and join them with a floor_opening terrain op as well as stairs.",
            },
            wallHeight: {
              type: "number",
              description: "Tiles (1 = 5 ft), multiple of 0.25.",
            },
            bounds: {
              type: "object",
              required: ["x", "y", "w", "h"],
              additionalProperties: false,
              properties: {
                x: {
                  type: "integer",
                },
                y: {
                  type: "integer",
                },
                w: {
                  type: "integer",
                },
                h: {
                  type: "integer",
                },
              },
            },
            foundation: {
              type: "number",
              description:
                "Depth of the solid base under the level's edge, tiles 0..4 (default 2 on open-air levels, 0 otherwise).",
            },
            outline: {
              type: "string",
              enum: ["natural", "rect"],
              description:
                "The board's edge (generator 2). natural (default on open-air natural levels at least 16x16 with no roads and fewer than 3 buildings): a ragged, rounded edge with a low strip round the outside. Choose rect for built-up maps (streets, towns), a map that must tile against another, or when the GM asks for a full rectangle.",
            },
            roomDress: {
              const: false,
              description:
                "Generator 4. false turns off the default dressing of rooms (a room whose name, tags or notes say its purpose, with no dress op over it and little furniture of its own, is furnished and lit from that purpose). Leave it out.",
            },
            light: {
              type: "string",
              enum: ["dark", "dim", "moderate", "bright", "flooded"],
              description:
                "Generator 5: how many lights mark the place in use, dark (none) to flooded; not the board's brightness. Omitted = read from its words, else the place around it.",
            },
            condition: {
              type: "string",
              enum: ["intact", "weathered", "ramshackle", "ruined"],
              description:
                "Generator 5: how kept the place is (a ruined room is rubble, sparsely dressed). Omitted = read from its words, else the place around it.",
            },
            wealth: {
              type: "string",
              enum: ["poor", "modest", "wealthy", "lavish"],
              description:
                "Generator 5: how plain or rich its trims and contents are. Omitted = read from its words, else the place around it.",
            },
            base: {
              oneOf: [
                {
                  type: "object",
                  required: ["type"],
                  additionalProperties: false,
                  properties: {
                    type: {
                      const: "solid",
                    },
                  },
                },
                {
                  type: "object",
                  required: ["type"],
                  additionalProperties: false,
                  properties: {
                    type: {
                      const: "void",
                    },
                  },
                },
                {
                  type: "object",
                  required: ["type", "material"],
                  additionalProperties: false,
                  properties: {
                    type: {
                      const: "ground",
                    },
                    material: {
                      type: "string",
                      enum: [
                        "flagstone",
                        "stone_tile",
                        "marble",
                        "brick",
                        "cobble",
                        "wood_plank",
                        "carpet",
                        "rock",
                        "dirt",
                        "grass",
                        "sand",
                        "gravel",
                        "mud",
                        "snow",
                        "ice",
                        "swamp",
                        "water_shallow",
                        "water_deep",
                        "lava",
                        "bridge_wood",
                        "asphalt",
                        "concrete",
                      ],
                    },
                    layer: {
                      type: "string",
                      enum: ["under", "over"],
                      description:
                        "under (default) = applied before the areas: paint/noise/path under are replaced wherever an area sets its floor (use under for outdoor ground and roads); a height op under sets the ground height that areas without floorHeight inherit. over = applied after the areas, on their floor (water or lava in a cave, a dais or pit inside a room).",
                    },
                  },
                },
              ],
            },
            theme: {
              type: "string",
            },
            areas: {
              type: "array",
              items: {
                $ref: "#/$defs/area",
              },
            },
            openings: {
              type: "array",
              items: {
                $ref: "#/$defs/opening",
              },
            },
            walls: {
              type: "array",
              items: {
                $ref: "#/$defs/wallRun",
              },
            },
            features: {
              type: "array",
              items: {
                $ref: "#/$defs/feature",
              },
            },
            terrain: {
              type: "array",
              items: {
                $ref: "#/$defs/terrain",
              },
            },
            labels: {
              type: "array",
              items: {
                $ref: "#/$defs/label",
              },
            },
            structures: {
              type: "array",
              items: {
                $ref: "#/$defs/structure",
              },
              maxItems: 32,
            },
            objects: {
              type: "array",
              maxItems: 6,
              description:
                "Generator 7. Things built whole as a body and its parts (today: a ship, a barge, a boat), each moored on this level's water beside its dry ground. Never build such a thing from rooms and custom features. See the object definition.",
              items: {
                $ref: "#/$defs/object",
              },
            },
            stamps: {
              type: "array",
              maxItems: 400,
              items: {
                $ref: "#/$defs/stamp",
              },
            },
            stalls: {
              type: "array",
              maxItems: 8,
              description:
                'Generator 3. Rows or clusters of market stalls, laid out for you in a rectangle whose long side is the row, kinds from `goods` in shuffled order; cells already taken (a well, a building) are skipped. Generator 4: covered stalls that differ: small 2x3, medium 3x3, large 4x4 (and 4x3, 3x2, 2x2), a raised base, skirted counters with a walk-in gap or goods trays, corner posts, a gable or flat cloth canopy, a stool and a lantern, an empty one when `goods` has "empty", a few open tables, loose gaps and the odd turned stall. Two rows face each other across the aisle when the rectangle is at least aisle + 4 deep (aisle + 6 for full-size stalls), else one row up to 4 deep faces `facing`. A theme without canopy pieces builds generator 3\'s stalls. Keep overhead lines along the aisle or street: a line through a covered stall is dropped. Generator 3: tables 2 cells wide, spaced irregularly, two rows from aisle + 2 deep; fruit, vegetables, spices, magic and weapons use the theme\'s stall pieces, the rest a bare table with bread, dairy, fish, potions or grain on it. Example: {"id": "market", "area": {"x": 17, "y": 6, "w": 14, "h": 7}, "goods": ["fruit", "bread", "potions", "vegetables"]}. A single stall: a feature of type stall with variant = the kind. Do not dress the same square with the plaza preset: it plants trees and seats in the aisle.',
              items: {
                type: "object",
                additionalProperties: false,
                required: ["id", "area"],
                properties: {
                  id: {
                    type: "string",
                  },
                  area: {
                    type: "object",
                    additionalProperties: false,
                    required: ["x", "y", "w", "h"],
                    properties: {
                      x: {
                        type: "integer",
                      },
                      y: {
                        type: "integer",
                      },
                      w: {
                        type: "integer",
                      },
                      h: {
                        type: "integer",
                      },
                    },
                  },
                  goods: {
                    type: "array",
                    items: {
                      type: "string",
                      enum: [
                        "fruit",
                        "vegetables",
                        "spices",
                        "magic",
                        "weapons",
                        "empty",
                        "bread",
                        "dairy",
                        "fish",
                        "potions",
                        "grain",
                      ],
                    },
                    description: "Kinds on offer; default fruit, vegetables, bread, dairy, potions, spices.",
                  },
                  facing: {
                    type: "string",
                    enum: ["N", "E", "S", "W"],
                    description: "The side a lone row faces (default S).",
                  },
                  count: {
                    type: "integer",
                    description: "Most stalls (default: as many as fit).",
                  },
                  aisle: {
                    type: "integer",
                    description: "Clear aisle between two rows, 1 to 4 cells (default 2).",
                  },
                  seed: {
                    type: "integer",
                  },
                },
              },
            },
            lines: {
              type: "array",
              maxItems: 12,
              description:
                'Generator 3. A line strung overhead between two cells on one row or column: lanterns (rope with lanterns hung along it), lights (a string of lights) or flags (rope with cloth flags; the data has no bunting piece). Each end is anchored on a building wall within 3 cells beyond it, else on a post the generator stands there; the line hangs `height` tiles up (2 to 3, default 2.6, clear of shop awnings). A wall shorter than the line cannot hold it: the build warns (verify_line_unanchored) and the pieces float, so end such a line on a post or pick taller buildings. Generator 5: a line over the canopy or awning of a shop front is raised above it, or dropped (line_unanchored) when its walls cannot hold it that high, so end it clear of such fronts. Example across a street between facing buildings: {"id": "across1", "from": [12, 14], "to": [12, 22], "kind": "lanterns"}. Lines over a street are the way to light it from above; do not float lanterns with lift.',
              items: {
                type: "object",
                additionalProperties: false,
                required: ["id", "from", "to"],
                properties: {
                  id: {
                    type: "string",
                  },
                  from: {
                    type: "array",
                    items: {
                      type: "integer",
                    },
                    minItems: 2,
                    maxItems: 2,
                  },
                  to: {
                    type: "array",
                    items: {
                      type: "integer",
                    },
                    minItems: 2,
                    maxItems: 2,
                  },
                  kind: {
                    type: "string",
                    enum: ["lanterns", "lights", "flags"],
                  },
                  height: {
                    type: "number",
                  },
                  spacing: {
                    type: "integer",
                    description: "Cells between hung pieces, 2 to 6 (default 3).",
                  },
                },
              },
            },
            notes: {
              type: "string",
            },
          },
        },
        structure: {
          type: "object",
          required: ["id"],
          additionalProperties: false,
          description:
            'A building (kind omitted) or a yard (kind "enclosure"). Buildings: wings, volumes or footprint; everything else comes from the style, the use and the seed unless given (one wing with no storeys list and no roof lets the style draw the whole design). Example: {"id": "bakery", "style": "modern_block", "use": "shop", "front": "S", "wings": [{"x": 4, "y": 2, "w": 7, "h": 8}]}; bare x, y, w, h on the building are read as that one wing.',
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
              description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
            },
            kind: {
              type: "string",
              enum: ["building", "enclosure"],
            },
            name: {
              type: "string",
            },
            key: {
              type: "string",
              description: "Room-key label of the building's ground storey / yard.",
            },
            theme: {
              type: "string",
            },
            notes: {
              type: "string",
            },
            style: {
              type: "string",
              description:
                'Style profile: cottage: timber walls on a stone footing, pitched slate roof on an attic deck, windows every few cells, a light by the door; keep: thick stone walls, few narrow windows, flat roof with a stone parapet, battlemented ledges where storeys step in; tower: tall and narrow stone storeys, sparse windows, a spire; wizard_tower: a slender tapering shaft (grey stone, red brick on a stone foot, sandstone or dark stone), a lantern room under a steep spire with a finial or a magic orb (the lantern sometimes half-timbered), bartizans or a stair turret, glowing windows, on a raised rocky base; ruin: an old building fallen to ruin (for a ruined tower, cottage, keep or warehouse use that style with condition "ruined" instead, so it keeps its kind); modern: plain panel walls, many large windows, flat roof with a low parapet; modern_block: a city building drawn from many shapes (plain block, set-back top, podium and tower, twin heights, corner L, stepped, low shed) in brick, concrete, metal or panel, with a shopfront, stoop or garage at street level, varied windows, flat parapet roofs with a hut, plant, mast or terrace; desert: plastered walls, few small windows, flat roof with a low parapet. Default cottage.',
            },
            seed: {
              type: "integer",
              description:
                "Another seed gives another variant of the same spec (door slide, windows, porch, chimney).",
            },
            wings: {
              type: "array",
              maxItems: 8,
              items: {
                type: "object",
                required: ["x", "y", "w", "h"],
                additionalProperties: false,
                properties: {
                  x: {
                    type: "integer",
                  },
                  y: {
                    type: "integer",
                  },
                  w: {
                    type: "integer",
                  },
                  h: {
                    type: "integer",
                  },
                  ridge: {
                    type: "string",
                    enum: ["ew", "ns"],
                  },
                },
              },
              description:
                "Rectangles whose union is the footprint (an L or T is two wings); each gets its own roof ridge (default along its longer side).",
            },
            footprint: {
              $ref: "#/$defs/shape",
              description: "Any other ground plan (round, polygonal); built with a flat roof for now.",
            },
            storeys: {
              oneOf: [
                {
                  type: "integer",
                  description: "1..12",
                },
                {
                  type: "array",
                  maxItems: 12,
                  items: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      walls: {
                        type: "string",
                        enum: [
                          "wall",
                          "stone",
                          "brick",
                          "wood",
                          "cave_rock",
                          "plaster",
                          "palisade",
                          "fence",
                          "hedge",
                          "low_wall",
                          "railing",
                          "iron_bars",
                          "ruined",
                          "railing_stone",
                          "concrete",
                          "metal",
                          "panel",
                          "marble",
                          "dark_stone",
                          "timber",
                          "none",
                        ],
                      },
                      footing: {
                        type: "string",
                        enum: [
                          "wall",
                          "stone",
                          "brick",
                          "wood",
                          "cave_rock",
                          "plaster",
                          "palisade",
                          "fence",
                          "hedge",
                          "low_wall",
                          "railing",
                          "iron_bars",
                          "ruined",
                          "railing_stone",
                          "concrete",
                          "metal",
                          "panel",
                          "marble",
                          "dark_stone",
                          "timber",
                          "none",
                        ],
                        description: "ground storey only: a lower course (stone under timber)",
                      },
                      floor: {
                        type: "string",
                        enum: [
                          "flagstone",
                          "stone_tile",
                          "marble",
                          "brick",
                          "cobble",
                          "wood_plank",
                          "carpet",
                          "rock",
                          "dirt",
                          "grass",
                          "sand",
                          "gravel",
                          "mud",
                          "snow",
                          "ice",
                          "swamp",
                          "water_shallow",
                          "water_deep",
                          "lava",
                          "bridge_wood",
                          "asphalt",
                          "concrete",
                        ],
                      },
                      windows: {
                        type: "string",
                        enum: ["none", "sparse", "regular", "dense"],
                      },
                      height: {
                        type: "number",
                        description: "this storey's wall height, 1..8 tiles",
                      },
                      inset: {
                        type: "integer",
                        description: "0..2 cells this storey steps in from the one below on every side",
                      },
                      seam: {
                        type: "string",
                        enum: ["skirt", "plain", "crenellated"],
                        description: "the ledge a set-in leaves: roofed, plain or battlemented",
                      },
                    },
                  },
                },
              ],
            },
            storeyHeight: {
              type: "number",
              description:
                "wall height of each storey in tiles, 1..8 in steps of 0.25 (default from the style)",
            },
            volumes: {
              type: "array",
              maxItems: 8,
              items: {
                type: "object",
                required: ["id", "x", "y", "w", "h"],
                additionalProperties: false,
                properties: {
                  id: {
                    type: "string",
                    description: "short volume id, unique in the building",
                  },
                  x: {
                    type: "integer",
                  },
                  y: {
                    type: "integer",
                  },
                  w: {
                    type: "integer",
                  },
                  h: {
                    type: "integer",
                  },
                  on: {
                    type: "string",
                    description: "id of the volume it stands on",
                  },
                  storeys: {
                    oneOf: [
                      {
                        type: "integer",
                        description: "1..12",
                      },
                      {
                        type: "array",
                        maxItems: 12,
                        items: {
                          type: "object",
                          additionalProperties: false,
                          properties: {
                            walls: {
                              type: "string",
                              enum: [
                                "wall",
                                "stone",
                                "brick",
                                "wood",
                                "cave_rock",
                                "plaster",
                                "palisade",
                                "fence",
                                "hedge",
                                "low_wall",
                                "railing",
                                "iron_bars",
                                "ruined",
                                "railing_stone",
                                "concrete",
                                "metal",
                                "panel",
                                "marble",
                                "dark_stone",
                                "timber",
                                "none",
                              ],
                            },
                            footing: {
                              type: "string",
                              enum: [
                                "wall",
                                "stone",
                                "brick",
                                "wood",
                                "cave_rock",
                                "plaster",
                                "palisade",
                                "fence",
                                "hedge",
                                "low_wall",
                                "railing",
                                "iron_bars",
                                "ruined",
                                "railing_stone",
                                "concrete",
                                "metal",
                                "panel",
                                "marble",
                                "dark_stone",
                                "timber",
                                "none",
                              ],
                              description: "ground storey only: a lower course (stone under timber)",
                            },
                            floor: {
                              type: "string",
                              enum: [
                                "flagstone",
                                "stone_tile",
                                "marble",
                                "brick",
                                "cobble",
                                "wood_plank",
                                "carpet",
                                "rock",
                                "dirt",
                                "grass",
                                "sand",
                                "gravel",
                                "mud",
                                "snow",
                                "ice",
                                "swamp",
                                "water_shallow",
                                "water_deep",
                                "lava",
                                "bridge_wood",
                                "asphalt",
                                "concrete",
                              ],
                            },
                            windows: {
                              type: "string",
                              enum: ["none", "sparse", "regular", "dense"],
                            },
                            height: {
                              type: "number",
                              description: "this storey's wall height, 1..8 tiles",
                            },
                            inset: {
                              type: "integer",
                              description: "0..2 cells this storey steps in from the one below on every side",
                            },
                            seam: {
                              type: "string",
                              enum: ["skirt", "plain", "crenellated"],
                              description: "the ledge a set-in leaves: roofed, plain or battlemented",
                            },
                          },
                        },
                      },
                    ],
                  },
                  storeyHeight: {
                    type: "number",
                  },
                  corners: {
                    type: "string",
                    enum: ["square", "chamfer"],
                  },
                  roof: {
                    oneOf: [
                      {
                        const: "none",
                      },
                      {
                        type: "object",
                        required: ["type"],
                        additionalProperties: false,
                        properties: {
                          type: {
                            type: "string",
                            enum: [
                              "gable",
                              "flat",
                              "none",
                              "hip",
                              "shed",
                              "cone",
                              "dome",
                              "skirt",
                              "stepped",
                              "spire",
                              "vault",
                            ],
                            description:
                              "built: gable, hip, shed, flat, skirt (mansard ring), stepped, spire (cone builds as spire), none; dome and vault are built flat for now",
                          },
                          layers: {
                            type: "array",
                            maxItems: 4,
                            items: {
                              type: "object",
                              required: ["type"],
                              additionalProperties: false,
                              properties: {
                                type: {
                                  type: "string",
                                  enum: [
                                    "gable",
                                    "flat",
                                    "none",
                                    "hip",
                                    "shed",
                                    "cone",
                                    "dome",
                                    "skirt",
                                    "stepped",
                                    "spire",
                                    "vault",
                                  ],
                                  description:
                                    "built: gable, hip, shed, flat, skirt (mansard ring), stepped, spire (cone builds as spire), none; dome and vault are built flat for now",
                                },
                                style: {
                                  type: "string",
                                },
                                ridge: {
                                  type: "string",
                                  enum: ["ew", "ns"],
                                },
                                courses: {
                                  type: "integer",
                                  description: "skirt, stepped: rings (1..6); spire: flared bands",
                                },
                                low: {
                                  type: "string",
                                  enum: ["N", "E", "S", "W"],
                                },
                                parapet: {
                                  type: "string",
                                  enum: [
                                    "wall",
                                    "stone",
                                    "brick",
                                    "wood",
                                    "cave_rock",
                                    "plaster",
                                    "palisade",
                                    "fence",
                                    "hedge",
                                    "low_wall",
                                    "railing",
                                    "iron_bars",
                                    "ruined",
                                    "railing_stone",
                                    "concrete",
                                    "metal",
                                    "panel",
                                    "marble",
                                    "dark_stone",
                                    "timber",
                                    "none",
                                  ],
                                },
                              },
                            },
                            description:
                              "Stacked roof strategies, bottom first, each on the flat top the one below leaves (skirt then spire; stepped then flat).",
                          },
                          courses: {
                            type: "integer",
                            description: "skirt, stepped: rings (1..6); spire: flared bands",
                          },
                          low: {
                            type: "string",
                            enum: ["N", "E", "S", "W"],
                            description: "shed: the side the roof falls to",
                          },
                          ridge: {
                            type: "string",
                            enum: ["ew", "ns"],
                          },
                          style: {
                            type: "string",
                            description: "roof kit, e.g. slate",
                          },
                          deck: {
                            type: "boolean",
                          },
                          broken: {
                            type: "number",
                            description: "0..0.6 fraction of roof built broken (ruins); default 0",
                          },
                          parapet: {
                            type: "string",
                            enum: [
                              "wall",
                              "stone",
                              "brick",
                              "wood",
                              "cave_rock",
                              "plaster",
                              "palisade",
                              "fence",
                              "hedge",
                              "low_wall",
                              "railing",
                              "iron_bars",
                              "ruined",
                              "railing_stone",
                              "concrete",
                              "metal",
                              "panel",
                              "marble",
                              "dark_stone",
                              "timber",
                              "none",
                            ],
                          },
                        },
                      },
                    ],
                  },
                  ridge: {
                    type: "string",
                    enum: ["ew", "ns"],
                  },
                },
              },
              description:
                "Massing: blocks of different heights instead of wings, e.g. a tall tenement beside a low warehouse. Each has its own storeys, storeyHeight and roof; on: the volume it stands on (a tower on a hall). The ground volumes together are the ground storey.",
            },
            plinth: {
              type: "object",
              required: ["height"],
              additionalProperties: false,
              description: "A raised base under the building (a crag, a podium) with steps to every door.",
              properties: {
                height: {
                  type: "number",
                  description: "0.5..6 tiles",
                },
                margin: {
                  type: "integer",
                  description: "cells of base round the walls, 1..4",
                },
                face: {
                  type: "string",
                  enum: [
                    "flagstone",
                    "stone_tile",
                    "marble",
                    "brick",
                    "cobble",
                    "wood_plank",
                    "carpet",
                    "rock",
                    "dirt",
                    "grass",
                    "sand",
                    "gravel",
                    "mud",
                    "snow",
                    "ice",
                    "swamp",
                    "water_shallow",
                    "water_deep",
                    "lava",
                    "bridge_wood",
                    "asphalt",
                    "concrete",
                  ],
                },
                rim: {
                  type: "string",
                  enum: [
                    "wall",
                    "stone",
                    "brick",
                    "wood",
                    "cave_rock",
                    "plaster",
                    "palisade",
                    "fence",
                    "hedge",
                    "low_wall",
                    "railing",
                    "iron_bars",
                    "ruined",
                    "railing_stone",
                    "concrete",
                    "metal",
                    "panel",
                    "marble",
                    "dark_stone",
                    "timber",
                    "none",
                  ],
                },
                approach: {
                  type: "string",
                  enum: ["steps", "none"],
                },
              },
            },
            corners: {
              type: "string",
              enum: ["square", "chamfer"],
              description: "chamfer cuts the outer corners of every storey",
            },
            roof: {
              oneOf: [
                {
                  const: "none",
                },
                {
                  type: "object",
                  required: ["type"],
                  additionalProperties: false,
                  properties: {
                    type: {
                      type: "string",
                      enum: [
                        "gable",
                        "flat",
                        "none",
                        "hip",
                        "shed",
                        "cone",
                        "dome",
                        "skirt",
                        "stepped",
                        "spire",
                        "vault",
                      ],
                      description:
                        "built: gable, hip, shed, flat, skirt (mansard ring), stepped, spire (cone builds as spire), none; dome and vault are built flat for now",
                    },
                    layers: {
                      type: "array",
                      maxItems: 4,
                      items: {
                        type: "object",
                        required: ["type"],
                        additionalProperties: false,
                        properties: {
                          type: {
                            type: "string",
                            enum: [
                              "gable",
                              "flat",
                              "none",
                              "hip",
                              "shed",
                              "cone",
                              "dome",
                              "skirt",
                              "stepped",
                              "spire",
                              "vault",
                            ],
                            description:
                              "built: gable, hip, shed, flat, skirt (mansard ring), stepped, spire (cone builds as spire), none; dome and vault are built flat for now",
                          },
                          style: {
                            type: "string",
                          },
                          ridge: {
                            type: "string",
                            enum: ["ew", "ns"],
                          },
                          courses: {
                            type: "integer",
                            description: "skirt, stepped: rings (1..6); spire: flared bands",
                          },
                          low: {
                            type: "string",
                            enum: ["N", "E", "S", "W"],
                          },
                          parapet: {
                            type: "string",
                            enum: [
                              "wall",
                              "stone",
                              "brick",
                              "wood",
                              "cave_rock",
                              "plaster",
                              "palisade",
                              "fence",
                              "hedge",
                              "low_wall",
                              "railing",
                              "iron_bars",
                              "ruined",
                              "railing_stone",
                              "concrete",
                              "metal",
                              "panel",
                              "marble",
                              "dark_stone",
                              "timber",
                              "none",
                            ],
                          },
                        },
                      },
                      description:
                        "Stacked roof strategies, bottom first, each on the flat top the one below leaves (skirt then spire; stepped then flat).",
                    },
                    courses: {
                      type: "integer",
                      description: "skirt, stepped: rings (1..6); spire: flared bands",
                    },
                    low: {
                      type: "string",
                      enum: ["N", "E", "S", "W"],
                      description: "shed: the side the roof falls to",
                    },
                    ridge: {
                      type: "string",
                      enum: ["ew", "ns"],
                    },
                    style: {
                      type: "string",
                      description: "roof kit, e.g. slate",
                    },
                    deck: {
                      type: "boolean",
                    },
                    broken: {
                      type: "number",
                      description: "0..0.6 fraction of roof built broken (ruins); default 0",
                    },
                    parapet: {
                      type: "string",
                      enum: [
                        "wall",
                        "stone",
                        "brick",
                        "wood",
                        "cave_rock",
                        "plaster",
                        "palisade",
                        "fence",
                        "hedge",
                        "low_wall",
                        "railing",
                        "iron_bars",
                        "ruined",
                        "railing_stone",
                        "concrete",
                        "metal",
                        "panel",
                        "marble",
                        "dark_stone",
                        "timber",
                        "none",
                      ],
                    },
                  },
                },
              ],
            },
            roofFurniture: {
              type: "object",
              additionalProperties: false,
              description: "Override the style's roof furniture.",
              properties: {
                dormers: {
                  type: "boolean",
                },
                clutter: {
                  type: "number",
                  description: "0..0.5 share of a flat roof covered by vents, crates and the like",
                },
                mast: {
                  type: "boolean",
                },
                finial: {
                  type: "boolean",
                },
                hut: {
                  type: "boolean",
                  description: "a stair hut on a flat roof",
                },
              },
            },
            x: {
              type: "integer",
              description: "shorthand: x, y, w, h = wings [{x, y, w, h}]",
            },
            y: {
              type: "integer",
            },
            w: {
              type: "integer",
            },
            h: {
              type: "integer",
            },
            character: {
              type: "array",
              maxItems: 4,
              items: {
                type: "string",
                enum: ["twisted", "leaning", "crooked", "top_heavy", "squat", "slender"],
              },
              description:
                "How the request's adjectives bend the form (combines with condition): twisted = the shaft's storeys step round its axis in turn (a corkscrew), each overhang on a corbel; leaning = storeys step one way; crooked = small random offsets, uneven storeys; top_heavy = upper storeys wider; squat / slender. Leave storeys, roof and volumes unset so the style can draw it.",
            },
            light: {
              type: "string",
              enum: ["dark", "dim", "moderate", "bright", "flooded"],
              description:
                "Generator 5: how many lights mark the place in use, dark (none) to flooded; not the board's brightness. Omitted = read from its words, else the place around it.",
            },
            condition: {
              type: "string",
              enum: ["intact", "weathered", "ramshackle", "ruined"],
              description:
                "State: words in the request about it must be honoured (ruined, abandoned, burnt → ruined; worn, old, overgrown → weathered). Ruined: falls away from one standing corner (low wall stubs against a tall remnant, ragged tops, holed floors, roof fallen in, a gable wall may stand), breaches, rubble mostly inside, no lights. Weathered: whole, with a patch of roof fallen in, most windows dark, growth and rubble at its foot. Generator 5: ramshackle (older generators build it weathered) is a patched roof, boarded windows, a lean-to, and ramshackle words in its name, tags or notes make an intact or weathered building so too; a ruin loses a few whole bays, and crumbling or collapsed in its words make it a lighter or a heavier one.",
            },
            wealth: {
              type: "string",
              enum: ["poor", "modest", "wealthy", "lavish"],
              description:
                "Generator 5: how plain or rich its trims and contents are. Omitted = read from its words, else the place around it.",
            },
            growth: {
              type: "string",
              enum: ["none", "light", "medium", "heavy"],
              description:
                "How overgrown a weathered or ruined building is. light (the weathered default): a few vines, a bush or two at the foot. medium (the ruined default): vines on about a fifth of the wall. heavy: vines and creepers climbing from the ground on a third to half of the walls, bushes at the wall feet and inside, plants on the wall tops, a tree in a roofless part. Words overgrown, ivy-covered, reclaimed, abandoned, nature taking it back → heavy.",
            },
            use: {
              type: "string",
              description:
                "What the building is for (shop, apartments, office, warehouse, garage, townhouse, diner, civic, workshop; shack, farmhouse, tavern …). Leave shape and looks to the style and set a different use per building: the style draws silhouette, material, roof, windows and street level from it. Generator 3 cottages know trades: baker, smith, shop (store, general, grocer), butcher, apothecary (herbalist), cobbler, tailor, inn (tavern): each gets a glazed shop front with a sign, a tent-cloth awning over it and a few trade props outside the door (sacks, anvil, crates, barrels, benches). Neighbours that share a wall stand wing to wing; vary wing depth by a cell so the street front is not a ruler line. Generator 5: the use also picks the ground storey's rooms (an inn's taproom and kitchen, a shop floor and store, a workshop, a shrine, a guardroom and armoury, a store room and office, else a home).",
            },
            front: {
              type: "string",
              enum: ["N", "E", "S", "W"],
              description:
                "The face toward the street or square: door, shopfront and entrance lights go there. Default: the face onto the most open ground.",
            },
            shopfront: {
              type: "boolean",
              description:
                "ground storey on the front face as a shopfront (wide glazing, sign band). Works on cottage and the other styles too (generator 3: corner cells keep their wall); a trade `use` sets it for you.",
            },
            lighting: {
              type: "object",
              additionalProperties: false,
              description: "Override the style's lights.",
              properties: {
                windows: {
                  type: "string",
                  enum: ["none", "warm", "glow"],
                  description: "lit windows: warm room light or a magical glow",
                },
                colour: {
                  type: "string",
                  description: "glow colour, e.g. violet",
                },
                doors: {
                  type: "boolean",
                  description: "a light beside every door",
                },
                strips: {
                  type: "boolean",
                  description: "light strips flanking the main entrance",
                },
              },
            },
            openings: {
              type: "array",
              maxItems: 32,
              items: {
                type: "object",
                required: ["kind", "side"],
                additionalProperties: false,
                properties: {
                  kind: {
                    type: "string",
                    enum: [
                      "door",
                      "double_door",
                      "locked_door",
                      "secret_door",
                      "portcullis",
                      "archway",
                      "open",
                      "window",
                      "arrow_slit",
                      "bars",
                    ],
                  },
                  side: {
                    type: "string",
                    enum: ["N", "E", "S", "W"],
                  },
                  position: {
                    type: "number",
                    description: "0..1 along that face",
                  },
                  storey: {
                    type: "integer",
                  },
                  width: {
                    type: "integer",
                    enum: [1, 2, 3],
                  },
                },
              },
              description:
                "Doors, windows, arches by face. Without a door the building gets one on a face the seed picks.",
            },
            windows: {
              type: "string",
              enum: ["none", "sparse", "regular", "dense"],
            },
            chimneys: {
              type: "array",
              maxItems: 4,
              items: {
                type: "object",
                required: ["side"],
                additionalProperties: false,
                properties: {
                  side: {
                    type: "string",
                    enum: ["N", "E", "S", "W"],
                  },
                  position: {
                    type: "number",
                  },
                },
              },
              description:
                "Chimney breasts in the wall line (on a gable end for a pitched roof); [] for none.",
            },
            attachments: {
              type: "array",
              maxItems: 8,
              items: {
                type: "object",
                required: ["type", "side"],
                additionalProperties: false,
                properties: {
                  type: {
                    type: "string",
                    enum: ["porch", "lean_to", "balcony", "outside_stairs"],
                    description: "built today: porch",
                  },
                  side: {
                    type: "string",
                    enum: ["N", "E", "S", "W"],
                  },
                  position: {
                    type: "number",
                  },
                  width: {
                    type: "integer",
                  },
                  depth: {
                    type: "integer",
                  },
                  floor: {
                    type: "string",
                    enum: [
                      "flagstone",
                      "stone_tile",
                      "marble",
                      "brick",
                      "cobble",
                      "wood_plank",
                      "carpet",
                      "rock",
                      "dirt",
                      "grass",
                      "sand",
                      "gravel",
                      "mud",
                      "snow",
                      "ice",
                      "swamp",
                      "water_shallow",
                      "water_deep",
                      "lava",
                      "bridge_wood",
                      "asphalt",
                      "concrete",
                    ],
                  },
                  roof: {
                    type: "string",
                    enum: ["flat", "none"],
                  },
                },
              },
            },
            readAloud: {
              type: "string",
            },
            encounter: {
              type: "string",
            },
            tags: {
              type: "array",
              items: {
                type: "string",
              },
            },
            shape: {
              $ref: "#/$defs/shape",
              description: "enclosure: the yard",
            },
            wall: {
              type: "string",
              enum: [
                "wall",
                "stone",
                "brick",
                "wood",
                "cave_rock",
                "plaster",
                "palisade",
                "fence",
                "hedge",
                "low_wall",
                "railing",
                "iron_bars",
                "ruined",
                "railing_stone",
                "concrete",
                "metal",
                "panel",
                "marble",
                "dark_stone",
                "timber",
                "none",
              ],
              description: "enclosure: fence style (default fence)",
            },
            gates: {
              type: "array",
              maxItems: 8,
              items: {
                type: "object",
                required: ["side"],
                additionalProperties: false,
                properties: {
                  side: {
                    type: "string",
                    enum: ["N", "E", "S", "W"],
                  },
                  position: {
                    type: "number",
                  },
                  width: {
                    type: "integer",
                    enum: [1, 2, 3],
                  },
                },
              },
            },
            floor: {
              type: "string",
              enum: [
                "flagstone",
                "stone_tile",
                "marble",
                "brick",
                "cobble",
                "wood_plank",
                "carpet",
                "rock",
                "dirt",
                "grass",
                "sand",
                "gravel",
                "mud",
                "snow",
                "ice",
                "swamp",
                "water_shallow",
                "water_deep",
                "lava",
                "bridge_wood",
                "asphalt",
                "concrete",
              ],
              description: "enclosure: yard floor",
            },
          },
        },
        object: {
          type: "object",
          required: ["id", "at", "heading", "body", "parts"],
          additionalProperties: false,
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
              description: 'Lowercase id, unique across the whole plan, e.g. "r1", "crypt_hall".',
            },
            at: {
              type: "array",
              items: {
                type: "integer",
              },
              minItems: 2,
              maxItems: 2,
              description: "The cell under the body's centre.",
            },
            heading: {
              type: "integer",
              enum: [0, 90, 180, 270],
              description: "Where the front points, degrees clockwise from north.",
            },
            condition: {
              type: "string",
              enum: ["new", "worn", "derelict"],
              description:
                "Default: the place's condition (the area under it, else its level): intact is new, weathered or ramshackle worn, ruined derelict. worn weathers a planked hull (the ship kit's hull has no worn look); derelict does too and breaks every mast at a height of its own (0.35 to 0.65 of it), keeping one yard under the break at most and no sails.",
            },
            boardFrom: {
              type: "string",
              enum: ["left", "right"],
              description:
                "The side people board from, looking forward (default left): face it toward the quay.",
            },
            body: {
              type: "object",
              required: ["length", "form"],
              additionalProperties: false,
              properties: {
                length: {
                  type: "number",
                  minimum: 3,
                  maximum: 60,
                },
                form: {
                  type: "string",
                  enum: ["open", "flat", "deep", "raft"],
                  description:
                    "open: a rowing boat, no deck or rooms. flat: a barge, a raised deck aft over a cabin, the waist open over the hold. deep: a ship, a railed main deck over the hold. raft: a platform of planks on log floats, square at both ends, no rail, hold or raised decks. A decked body (flat, deep) has its hold one storey under the main deck.",
                },
                beam: {
                  type: "number",
                  minimum: 1.5,
                  maximum: 16,
                },
                back: {
                  type: "string",
                  enum: ["square", "round", "pointed"],
                },
                front: {
                  type: "string",
                  enum: ["square", "round", "pointed"],
                  description: "The front end's shape (default pointed).",
                },
                freeboard: {
                  type: "number",
                  minimum: 0.25,
                  maximum: 3,
                  description:
                    "How high the side stands over the water to the main deck (a planked hull only).",
                },
                sheer: {
                  type: "number",
                  minimum: 0,
                  maximum: 3,
                  description:
                    "How far the side's top rises from the waist to each end (a planked hull only).",
                },
                raised: {
                  type: "array",
                  items: {
                    type: "string",
                    enum: ["back", "front"],
                  },
                  maxItems: 2,
                },
                storeys: {
                  type: "array",
                  minItems: 1,
                  maxItems: 4,
                  items: {
                    type: "object",
                    required: ["use"],
                    additionalProperties: false,
                    properties: {
                      use: {
                        type: "string",
                        enum: ["hold", "berth", "gun_deck"],
                      },
                    },
                  },
                  description: "A deep body's storeys inside, bottom up (default one hold).",
                },
              },
            },
            parts: {
              type: "array",
              items: {
                type: "object",
                required: ["id", "make"],
                additionalProperties: false,
                properties: {
                  id: {
                    type: "string",
                    description:
                      'Unique within the object; edit_plan addresses it as "<object id>.<part id>".',
                  },
                  make: {
                    type: "string",
                    enum: [
                      "shell",
                      "mast",
                      "spar",
                      "band",
                      "bay_row",
                      "fitting",
                      "row",
                      "house",
                      "pole",
                      "line",
                    ],
                    description:
                      "shell: the body itself (exactly one, no other field). mast: an upright with yards and sails, sized from the body (needs at.along; size.height overrides the body's; opts.sails, opts.rig, opts.broken). spar: a bowsprit from the front end (no other field). band: a rubbing strake round a planked shell (no other field). bay_row: one station repeated along both sides of the main deck (needs opts.bay; repeat optional). fitting: one thing where it belongs (opts.fitting), or a thing named in free words (opts.hint) at at.along, at.across, at.deck, facing opts.facing; object_part_made says what it became. row: a thing (opts.hint) repeated along the side, facing out (opts.side, opts.place, repeat). house: a small house or shelter on the main deck (at.along, at.across, size.length and size.width; size.height when opts.walls is open; opts.roof). pole: a bare upright, no rig (at.along, size.height). line: a rope between two points, from and to (shrouds, stays, a mooring line, a washing line), each on a part (a mast's or pole's foot, mid or top, a yard's end, the rail beside it) or a point { along, across, height } that may lie off the object; opts.sag, opts.side, opts.hint.",
                  },
                  at: {
                    oneOf: [
                      {
                        type: "object",
                        required: ["along"],
                        additionalProperties: false,
                        properties: {
                          along: {
                            type: "number",
                            minimum: 0,
                            maximum: 1,
                            description: "0 the back .. 1 the front.",
                          },
                          across: {
                            type: "number",
                            minimum: -8,
                            maximum: 8,
                            description:
                              "Tiles off the centre line, + to the left looking forward (a fitting by hint, a house, a pole).",
                          },
                          deck: {
                            type: "string",
                            enum: ["main", "back", "front"],
                            description: "The deck a fitting by hint stands on (default main).",
                          },
                        },
                      },
                      {
                        type: "object",
                        required: ["on", "where"],
                        additionalProperties: false,
                        properties: {
                          on: {
                            type: "string",
                          },
                          where: {
                            const: "foot",
                          },
                        },
                      },
                    ],
                    description:
                      "A mast's, a pole's or a house's place (along), a fitting by hint's (along, across, deck), or a coils fitting's mast (on, where: foot); no other part takes one.",
                  },
                  size: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      height: {
                        type: "number",
                        minimum: 1.5,
                        maximum: 60,
                        description:
                          "A mast's (optional: else the body's) or a pole's height over its deck (3 or more); an open house's (1.5 to 4).",
                      },
                      length: {
                        type: "number",
                        minimum: 1,
                        maximum: 12,
                        description: "A house's length along the body.",
                      },
                      width: {
                        type: "number",
                        minimum: 1,
                        maximum: 12,
                        description: "A house's width across the body.",
                      },
                    },
                  },
                  from: {
                    oneOf: [
                      {
                        type: "object",
                        required: ["on", "where"],
                        additionalProperties: false,
                        properties: {
                          on: {
                            type: "string",
                            description: "A mast, pole, spar or house of this object.",
                          },
                          where: {
                            type: "string",
                            enum: ["foot", "mid", "top", "end", "rim"],
                          },
                        },
                      },
                      {
                        type: "object",
                        required: ["along"],
                        additionalProperties: false,
                        properties: {
                          along: {
                            type: "number",
                            minimum: -1,
                            maximum: 2,
                            description: "0 the back .. 1 the front; beyond: off it.",
                          },
                          across: {
                            type: "number",
                            minimum: -30,
                            maximum: 30,
                            description: "Tiles off the centre line, + left.",
                          },
                          height: {
                            type: "number",
                            minimum: -5,
                            maximum: 60,
                            description: "Tiles over the main deck.",
                          },
                        },
                      },
                    ],
                    description: "Where a line starts (a line only).",
                  },
                  to: {
                    oneOf: [
                      {
                        type: "object",
                        required: ["on", "where"],
                        additionalProperties: false,
                        properties: {
                          on: {
                            type: "string",
                            description: "A mast, pole, spar or house of this object.",
                          },
                          where: {
                            type: "string",
                            enum: ["foot", "mid", "top", "end", "rim"],
                          },
                        },
                      },
                      {
                        type: "object",
                        required: ["along"],
                        additionalProperties: false,
                        properties: {
                          along: {
                            type: "number",
                            minimum: -1,
                            maximum: 2,
                            description: "0 the back .. 1 the front; beyond: off it.",
                          },
                          across: {
                            type: "number",
                            minimum: -30,
                            maximum: 30,
                            description: "Tiles off the centre line, + left.",
                          },
                          height: {
                            type: "number",
                            minimum: -5,
                            maximum: 60,
                            description: "Tiles over the main deck.",
                          },
                        },
                      },
                    ],
                    description: "Where a line ends (a line only).",
                  },
                  repeat: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      count: {
                        type: "integer",
                        minimum: 1,
                        maximum: 12,
                        description: "Stations per side.",
                      },
                      pitch: {
                        type: "number",
                        minimum: 1,
                        maximum: 8,
                        description: "Tiles between stations.",
                      },
                    },
                  },
                  opts: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      sails: {
                        type: "string",
                        enum: ["furled", "set", "none"],
                      },
                      bay: {
                        type: "string",
                        enum: ["guns", "stores"],
                      },
                      fitting: {
                        type: "string",
                        enum: ["coils", "helm", "anchor", "capstan", "lantern", "boat", "thwarts", "oars"],
                      },
                      hint: {
                        type: "string",
                        minLength: 2,
                        maxLength: 40,
                        description:
                          "Free words naming a stock piece (a fitting by hint, a row's thing), matched by its name.",
                      },
                      rig: {
                        type: "string",
                        enum: ["square", "fore_and_aft", "panel", "bare"],
                        description:
                          "A mast's sail: square (yards across, the default), fore_and_aft (a gaff sail along the body over the lower stage, square sails over it on a square-rigged ship), panel (a battened sail beside the mast), bare (no yards).",
                      },
                      broken: {
                        type: "number",
                        minimum: 0.2,
                        maximum: 0.9,
                        description: "A mast broken at this share of its height, no sails over the break.",
                      },
                      side: {
                        type: "string",
                        enum: ["both", "left", "right"],
                        description: "A row's side (default both).",
                      },
                      place: {
                        type: "string",
                        enum: ["on", "outside", "over"],
                        description:
                          "A row on the rail (default), hung outside it, or lying over it half outboard; a boat fitting stowed on deck (default) or slung outside the rail.",
                      },
                      facing: {
                        type: "string",
                        enum: ["forward", "aft", "out", "in"],
                        description:
                          "Which way a fitting by hint faces (default forward; out and in by the side it stands on).",
                      },
                      walls: {
                        type: "string",
                        enum: ["walled", "open"],
                        description:
                          "A house walled (a room with a door onto the deck, on a decked body only; the default) or open on corner posts.",
                      },
                      roof: {
                        type: "string",
                        enum: ["roof", "canopy", "none"],
                        description: "A house's roof (default roof).",
                      },
                      sag: {
                        type: "number",
                        minimum: 0,
                        maximum: 0.3,
                        description: "A line's sag at its middle, a share of its span (default 0.03).",
                      },
                    },
                  },
                },
              },
              minItems: 1,
              maxItems: 40,
            },
          },
        },
        stamp: {
          type: "object",
          additionalProperties: false,
          description:
            "A placement of an assembly. at: the cell under its origin. rot: quarter turn (left out: 0). on: leave it out (the ground; the only mount built yet). claim: leave it out: from generator 9 people go wherever its pieces leave room (before: solid). solid: every cell it covers is blocked. none (from generator 9): small decoration that never blocks.",
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
            },
            assembly: {
              type: "string",
            },
            at: {
              type: "array",
              items: {
                type: "integer",
              },
              minItems: 2,
              maxItems: 2,
            },
            rot: {
              type: "integer",
              enum: [0, 90, 180, 270],
            },
            shift: {
              type: "array",
              items: {
                type: "number",
                minimum: -0.99,
                maximum: 0.99,
              },
              minItems: 2,
              maxItems: 2,
              description: "Tiles east, north.",
            },
            lift: {
              type: "number",
              description: "Tiles, a multiple of 0.25.",
            },
            on: {
              type: "object",
              additionalProperties: false,
              properties: {
                to: {
                  const: "ground",
                },
              },
              required: ["to"],
            },
            claim: {
              type: "string",
              enum: ["solid", "none"],
            },
            name: {
              type: "string",
              maxLength: 60,
            },
            notes: {
              type: "string",
              maxLength: 2000,
            },
          },
          required: ["id", "assembly", "at"],
        },
        op: {
          oneOf: [
            {
              type: "object",
              required: ["op", "element"],
              additionalProperties: false,
              properties: {
                op: {
                  const: "add",
                },
                element: {
                  oneOf: [
                    {
                      type: "object",
                      required: ["kind", "level", "value"],
                      additionalProperties: false,
                      properties: {
                        kind: {
                          const: "area",
                        },
                        level: {
                          type: "string",
                        },
                        value: {
                          $ref: "#/$defs/area",
                        },
                        index: {
                          type: "integer",
                        },
                      },
                    },
                    {
                      type: "object",
                      required: ["kind", "level", "value"],
                      additionalProperties: false,
                      properties: {
                        kind: {
                          const: "opening",
                        },
                        level: {
                          type: "string",
                        },
                        value: {
                          $ref: "#/$defs/opening",
                        },
                      },
                    },
                    {
                      type: "object",
                      required: ["kind", "level", "value"],
                      additionalProperties: false,
                      properties: {
                        kind: {
                          const: "wall_run",
                        },
                        level: {
                          type: "string",
                        },
                        value: {
                          $ref: "#/$defs/wallRun",
                        },
                      },
                    },
                    {
                      type: "object",
                      required: ["kind", "level", "value"],
                      additionalProperties: false,
                      properties: {
                        kind: {
                          const: "feature",
                        },
                        level: {
                          type: "string",
                        },
                        value: {
                          $ref: "#/$defs/feature",
                        },
                      },
                    },
                    {
                      type: "object",
                      required: ["kind", "level", "value"],
                      additionalProperties: false,
                      properties: {
                        kind: {
                          const: "terrain",
                        },
                        level: {
                          type: "string",
                        },
                        value: {
                          $ref: "#/$defs/terrain",
                        },
                        index: {
                          type: "integer",
                        },
                      },
                    },
                    {
                      type: "object",
                      required: ["kind", "level", "value"],
                      additionalProperties: false,
                      properties: {
                        kind: {
                          const: "label",
                        },
                        level: {
                          type: "string",
                        },
                        value: {
                          $ref: "#/$defs/label",
                        },
                      },
                    },
                    {
                      type: "object",
                      required: ["kind", "level", "value"],
                      additionalProperties: false,
                      properties: {
                        kind: {
                          const: "structure",
                        },
                        level: {
                          type: "string",
                        },
                        value: {
                          $ref: "#/$defs/structure",
                        },
                      },
                    },
                    {
                      type: "object",
                      required: ["kind", "level", "value"],
                      additionalProperties: false,
                      properties: {
                        kind: {
                          const: "object",
                        },
                        level: {
                          type: "string",
                        },
                        value: {
                          $ref: "#/$defs/object",
                        },
                      },
                    },
                    {
                      type: "object",
                      required: ["kind", "value"],
                      additionalProperties: false,
                      properties: {
                        kind: {
                          const: "link",
                        },
                        value: {
                          $ref: "#/$defs/link",
                        },
                      },
                    },
                    {
                      type: "object",
                      required: ["kind", "value"],
                      additionalProperties: false,
                      properties: {
                        kind: {
                          const: "level",
                        },
                        value: {
                          $ref: "#/$defs/level",
                        },
                      },
                    },
                    {
                      additionalProperties: false,
                      properties: {
                        kind: {
                          const: "stamp",
                        },
                        level: {
                          type: "string",
                        },
                        value: {
                          $ref: "#/$defs/stamp",
                        },
                      },
                      required: ["kind", "level", "value"],
                      type: "object",
                    },
                  ],
                },
              },
            },
            {
              type: "object",
              required: ["op", "level", "features"],
              additionalProperties: false,
              properties: {
                op: {
                  const: "add_features",
                },
                level: {
                  type: "string",
                },
                features: {
                  type: "array",
                  items: {
                    $ref: "#/$defs/feature",
                  },
                  maxItems: 500,
                },
              },
            },
            {
              type: "object",
              required: ["op", "id", "set"],
              additionalProperties: false,
              properties: {
                op: {
                  const: "update",
                },
                id: {
                  type: "string",
                },
                set: {
                  type: "object",
                  description:
                    "Fields to overwrite on that element (same field names as when adding it). null deletes an optional field. Nested objects (shape, bounds, from/to, base) are replaced whole.",
                },
              },
            },
            {
              type: "object",
              required: ["op", "ids"],
              additionalProperties: false,
              properties: {
                op: {
                  const: "remove",
                },
                ids: {
                  type: "array",
                  items: {
                    type: "string",
                  },
                  minItems: 0,
                  description:
                    'ids may name generated features as results show them ("rocks#5"); their scatter or dress op is turned into features first.',
                },
                where: {
                  type: "object",
                  additionalProperties: false,
                  description: "where removes every matching feature in one op.",
                  properties: {
                    generatedBy: {
                      type: "string",
                    },
                    type: {
                      type: "string",
                      enum: [
                        "table",
                        "round_table",
                        "chair",
                        "bench",
                        "stool",
                        "bed",
                        "bunk_bed",
                        "wardrobe",
                        "bookshelf",
                        "desk",
                        "chest",
                        "barrel",
                        "crate",
                        "sack",
                        "shelf",
                        "counter",
                        "bar_counter",
                        "throne",
                        "rug",
                        "cauldron",
                        "anvil",
                        "forge",
                        "weapon_rack",
                        "armor_stand",
                        "cage",
                        "stocks",
                        "pillar",
                        "statue",
                        "altar",
                        "fountain",
                        "well",
                        "brazier",
                        "torch_wall",
                        "candelabra",
                        "banner_wall",
                        "painting_wall",
                        "sarcophagus",
                        "coffin",
                        "tomb",
                        "bones",
                        "rubble",
                        "web",
                        "debris",
                        "pool",
                        "lever",
                        "trap",
                        "trap_plate",
                        "chandelier",
                        "tree",
                        "dead_tree",
                        "pine_tree",
                        "bush",
                        "rock",
                        "boulder",
                        "stump",
                        "log",
                        "mushroom",
                        "flowers",
                        "tall_grass",
                        "reeds",
                        "campfire",
                        "tent",
                        "cart",
                        "wagon",
                        "fence_post",
                        "signpost",
                        "standing_stone",
                        "grave",
                        "stalagmite",
                        "stalactite",
                        "rock_formation",
                        "cave_in",
                        "crystal",
                        "giant_mushroom",
                        "root",
                        "root_large",
                        "roots_wall",
                        "vines",
                        "tree_large",
                        "candles",
                        "skull_pile",
                        "spawn_point",
                        "torch_floor",
                        "lantern",
                        "magic_fire",
                        "lava_glow",
                        "fire_pit",
                        "monolith",
                        "cave_column",
                        "statue_large",
                        "mine_cart",
                        "rails",
                        "mine_support",
                        "chains",
                        "landmark",
                        "tall_marker",
                        "formation",
                        "cluster_tall",
                        "undergrowth",
                        "ground_cover",
                        "accent_light",
                        "edge_dressing",
                        "small_detail",
                        "wall_dressing",
                        "bank_dressing",
                        "jetty",
                        "vehicle",
                        "seating",
                        "signage",
                        "cliff_face",
                        "cliff_crest",
                        "stall",
                        "goods",
                        "overhead",
                        "line_post",
                        "clutter",
                        "shelf_line",
                        "custom",
                      ],
                    },
                    rect: {
                      type: "object",
                      required: ["x", "y", "w", "h"],
                      additionalProperties: false,
                      properties: {
                        x: {
                          type: "integer",
                        },
                        y: {
                          type: "integer",
                        },
                        w: {
                          type: "integer",
                        },
                        h: {
                          type: "integer",
                        },
                      },
                    },
                    level: {
                      type: "string",
                    },
                  },
                },
                keepDependents: {
                  type: "boolean",
                },
              },
            },
            {
              type: "object",
              required: ["op", "ids", "dx", "dy"],
              additionalProperties: false,
              properties: {
                op: {
                  const: "move",
                },
                ids: {
                  type: "array",
                  items: {
                    type: "string",
                  },
                  minItems: 1,
                },
                dx: {
                  type: "integer",
                },
                dy: {
                  type: "integer",
                },
                withContents: {
                  type: "boolean",
                },
                toLevel: {
                  type: "string",
                },
              },
            },
            {
              type: "object",
              required: ["op", "ids", "dx", "dy", "idSuffix"],
              additionalProperties: false,
              properties: {
                op: {
                  const: "duplicate",
                },
                ids: {
                  type: "array",
                  items: {
                    type: "string",
                  },
                  minItems: 1,
                },
                dx: {
                  type: "integer",
                },
                dy: {
                  type: "integer",
                },
                idSuffix: {
                  type: "string",
                },
                toLevel: {
                  type: "string",
                },
              },
            },
            {
              type: "object",
              required: ["op", "id", "index"],
              additionalProperties: false,
              properties: {
                op: {
                  const: "reorder",
                },
                id: {
                  type: "string",
                },
                index: {
                  type: "integer",
                },
              },
            },
            {
              type: "object",
              required: ["op", "id"],
              additionalProperties: false,
              properties: {
                op: {
                  const: "materialize",
                },
                id: {
                  type: "string",
                },
                keepOp: {
                  type: "boolean",
                },
              },
            },
            {
              type: "object",
              required: ["op"],
              additionalProperties: false,
              properties: {
                op: {
                  const: "set_meta",
                },
                title: {
                  type: "string",
                },
                summary: {
                  type: ["string", "null"],
                },
                kind: {
                  type: "string",
                  enum: ["dungeon", "cave", "building", "tower", "town", "outdoor", "mixed"],
                },
                seed: {
                  type: "integer",
                },
                theme: {
                  type: "string",
                },
                notes: {
                  type: ["string", "null"],
                },
              },
            },
            {
              type: "object",
              required: ["op", "id", "shape"],
              additionalProperties: false,
              properties: {
                op: {
                  const: "reshape",
                },
                id: {
                  type: "string",
                },
                shape: {
                  $ref: "#/$defs/shape",
                },
              },
            },
            {
              type: "object",
              required: ["op"],
              additionalProperties: false,
              properties: {
                op: {
                  const: "renumber",
                },
              },
            },
          ],
        },
      },
    },
  },
  {
    name: "view_plan",
    streamInput: false,
    description:
      "Look at the current plan. outline = every element with its key parameters (authoritative ids, compact); ascii = resolved map of one level (walls, doors, features, heights) optionally cropped to a region (a crop over 160×160 cells comes back as an overview, one character per block of cells with its scale stated: ask for a smaller region for every cell); json = exact JSON of selected elements. Call this before editing something you have not seen since the last change, or when the GM refers to a part of the map you need to inspect.",
    inputSchema: {
      type: "object",
      required: ["format"],
      additionalProperties: false,
      properties: {
        level: {
          type: "string",
        },
        format: {
          type: "string",
          enum: ["outline", "ascii", "json"],
        },
        region: {
          type: "object",
          required: ["x", "y", "w", "h"],
          additionalProperties: false,
          properties: {
            x: {
              type: "integer",
            },
            y: {
              type: "integer",
            },
            w: {
              type: "integer",
            },
            h: {
              type: "integer",
            },
          },
        },
        ids: {
          type: "array",
          items: {
            type: "string",
          },
        },
      },
    },
  },
  {
    name: "view_map_image",
    streamInput: false,
    description:
      "Render one level of the current plan as a PNG exactly as the GM sees it in the app. Use it sparingly — after creating a level or a large generated change — to check layout, proportions and overlaps that are hard to judge from ASCII.",
    inputSchema: {
      type: "object",
      required: ["level"],
      additionalProperties: false,
      properties: {
        level: {
          type: "string",
        },
        region: {
          type: "object",
          required: ["x", "y", "w", "h"],
          additionalProperties: false,
          properties: {
            x: {
              type: "integer",
            },
            y: {
              type: "integer",
            },
            w: {
              type: "integer",
            },
            h: {
              type: "integer",
            },
          },
        },
        showIds: {
          type: "boolean",
        },
      },
    },
  },
  {
    name: "view_build_3d",
    streamInput: false,
    description:
      "Look at what the build of the current version puts in TaleSpire, in 3D: one picture of up to 4 numbered views, a caption per view, and the faults measured on the real pieces in view (gaps in walls, floors and roofs, open seams in any surface, pieces floating, buried or running into each other, things facing a wall, ways too narrow to walk), each with its level, element and square and whether a plan change can fix it. By default pieces are flat colours by kind (wall, floor, roof, door or window, stairs, prop), not the game's look; close and design views default to the game's colours. Ask for colour: \"true\" (the game's colours where known, by kind elsewhere) when the question is whether materials and colours go together; \"kind\" to check what each piece is, gaps and missing pieces. Pieces are drawn where the game draws them (a tile on its grid, at a quarter turn). A piece the app could not read from the game is a box of its real size (a caption counts them as boxes), not a fault in the map. Map views and close-ups have separate budgets per GM message; each result says what is left. Views: overview (the whole map), level:<level id> (that level from above, everything over it hidden), front:<id> (a building, structure or object from the side its doors face), interior:<id> (each storey inside it, with its roof and what is over that storey hidden; a level of your own over the building is never hidden: look at it in its own storey's view, as it also covers the storeys under it), flagged (where the last design review pointed), changed (what the last version changed). Close-ups: close:<placement id> (a placed assembly in its surroundings: front three-quarter, side, high back three-quarter, and a panel with its pieces, size in tiles and feet, a 1.2-tile figure and a 1 × 2 door beside it), design:<assembly id> (the assembly alone, the same views). Leave shots out to let the app choose.",
    inputSchema: {
      type: "object",
      required: [],
      additionalProperties: false,
      properties: {
        shots: {
          type: "array",
          items: {
            type: "string",
            pattern: "^(overview|flagged|changed|(level|front|interior|close|design):\\S+)$",
            description:
              "overview, flagged, changed, level:<level id>, front:<element id>, interior:<element id>, close:<placement id> or design:<assembly id>.",
          },
          minItems: 1,
          maxItems: 4,
        },
        max: {
          type: "integer",
          minimum: 1,
          maximum: 4,
          description: "At most this many views (default 4).",
        },
        colour: {
          type: "string",
          enum: ["kind", "true", "both"],
          description:
            "kind (default): flat colours by class. true: the game's colours where known, by class elsewhere. both: each view both ways, side by side.",
        },
      },
    },
  },
  {
    name: "compile_preview",
    streamInput: false,
    description:
      "Estimate the TaleSpire build without exporting: asset count and slab chunk count per level, and anything that cannot be built with the current themes (missing assets, unsupported features), and for each custom feature the asset its hint became (customPieces: name, size and cells as placed, the side it faces) or that it matched nothing. Call before telling the GM the map is ready to build, when asked about size, and after placing custom features.",
    inputSchema: {
      type: "object",
      required: [],
      additionalProperties: false,
      properties: {
        levels: {
          type: "array",
          items: {
            type: "string",
          },
        },
      },
    },
  },
  {
    name: "list_catalog",
    streamInput: false,
    description:
      "List what can be built: installed themes, materials, wall styles, dress presets, or feature types (with which ones the given theme has real TaleSpire assets for). Call when choosing a theme or before using a feature you are unsure the theme supports.",
    inputSchema: {
      type: "object",
      required: ["what"],
      additionalProperties: false,
      properties: {
        what: {
          type: "string",
          enum: ["themes", "features", "materials", "wall_styles", "presets"],
        },
        theme: {
          type: "string",
        },
      },
    },
  },
  {
    name: "find_pieces",
    streamInput: false,
    description:
      "Search the game's stock pieces to build an assembly with. Call it once with no filters first: it returns a digest of what exists (shape classes, colour families, kits by setting). Then search narrowly: shape and colour are measured from each piece's mesh and textures; size about x,y,z finds pieces within 30 % (or give min and max); use is what a piece is good for; words match names, kits and tags with stems and synonyms; like finds pieces similar to one you have; theme lists pieces a theme already uses. Each hit is one line: id | name | tile or prop | size x × y × z tiles (x east-west, y up, z north-south) | shape, colour, front side. Write the id (its 8 or more hex digits) in write_assembly's pieces. A tile sits on the game's grid (half a tile across, a quarter up) and turns only in quarter turns; a prop goes exactly where you put it and turns in 15° steps. Nothing tilts or scales, so a slope or a curve must be in a piece's own shape: a kit's curved or sloped tiles, or props (like:<id> with kind prop finds a prop shaped like a tile). When nothing matches you are told so, with the nearest pieces by your other filters. Aim for 8 searches or fewer per assembly.",
    inputSchema: {
      additionalProperties: false,
      properties: {
        words: {
          type: "string",
          maxLength: 80,
          description: "Words naming the piece, its kit or what it shows.",
        },
        shape: {
          type: "string",
          enum: [
            "round",
            "curved",
            "flat",
            "panel",
            "post",
            "long",
            "block",
            "slope",
            "upright_round",
            "hollow",
            "organic",
            "pile",
            "glow",
          ],
          description:
            "Measured shape class. upright_round: round in a standing plane (a disc on edge). glow: gives or shows light.",
        },
        size: {
          type: "object",
          additionalProperties: false,
          properties: {
            about: {
              type: "array",
              items: {
                type: "number",
                minimum: 0,
              },
              minItems: 3,
              maxItems: 3,
              description: "x, y, z tiles, matched within 30 % each.",
            },
            min: {
              type: "array",
              items: {
                type: "number",
                minimum: 0,
              },
              minItems: 3,
              maxItems: 3,
            },
            max: {
              type: "array",
              items: {
                type: "number",
                minimum: 0,
              },
              minItems: 3,
              maxItems: 3,
            },
          },
        },
        kind: {
          type: "string",
          enum: ["tile", "prop"],
        },
        colour: {
          type: "string",
          enum: [
            "dark",
            "light",
            "red",
            "orange",
            "yellow",
            "green",
            "blue",
            "purple",
            "brown",
            "grey",
            "white",
            "black",
            "metal",
            "wood",
            "stone",
          ],
        },
        use: {
          type: "string",
          maxLength: 80,
          description:
            "What the piece should be good for (a rim, a joint cover, a cap, a support, a window), or the plain form its copies should make: a closed skin, smooth, light; a ball 2 across; a thin line; a flat round disc; a round column; a flat floor; a plain block. A form is found by measured shape, colour and size, not by name, and each hit then ends with what it is as that form and what else is on it. Patterns painted on a piece are not measured: look at one before you cover much with it.",
        },
        like: {
          type: "string",
          description: "An id: pieces of similar shape, size (within 40 %) and colour.",
        },
        theme: {
          type: "string",
          description: "A theme id: pieces that theme's palette already uses.",
        },
        page: {
          type: "integer",
          minimum: 1,
          maximum: 20,
          description: "12 hits per page; page 2 and on show the next 12.",
        },
      },
      required: [],
      type: "object",
    },
  },
  {
    name: "write_assembly",
    streamInput: true,
    description:
      "Write or change an assembly: a thing you build yourself from the game's pieces, for what no plan word builds. It is defined once in the plan and placed with edit_plan (add an element of kind \"stamp\" with assembly: <id>) as often as you like; every placement builds the same pieces. The frame is the assembly's own, in tiles: x east, z north, y up, the origin on the ground at the middle of its footprint, its front facing south (-z) before a placement turns it. A piece stands with the centre of its footprint at its at and its bottom at at's y, turned clockwise seen from above. A prop goes exactly where you put it and turns in 15° steps. A tile sits on the game's grid (its corner on half tiles across, quarter tiles up) and turns only in quarter turns: it is moved to the grid point that closes its joint (the result lists the moves), and a tile given another turn is refused; tiles in a run or stack step by their own size so they touch, and a length or height that does not fit is changed by less than one piece (the result says so). Nothing tilts or scales: round and sloped shapes come from props or from a kit's own curved and sloped tiles. Pieces may overlap and sink into each other: most pieces of a good build touch or pass into another; overlaps, sinks and skins finer than the grid are done with props. A surface must close and a member must hold together: operators place each piece on the real end of the one before (measured from its shape, not its box) with an overlap, and every length, height or closed ring ends flush or overlapping, never with a hole; mark a part open only for a railing, a screen of bars or a ruin, and apart only for what stands free on purpose. Write the whole design in one call (parts), then change it with edits (by part id). An assembly holds at most 160 written parts, parts inside parts counted, and builds at most 1024 pieces: plan for both before you write, repeat with an operator instead of writing each copy, and make a bigger thing as several assemblies placed side by side. Each call commits a plan version and returns the piece count, the measured size in tiles and feet, and the checks: open seams, parts that do not touch the rest, members broken between pieces, floating pieces, pieces nobody can see, faces close enough to flicker, size against meant and against a door and a figure. Look at every new or changed assembly with view_build_3d close:<placement id> or design:<id> before you tell the GM it is done.",
    inputSchema: {
      $defs: {
        xyz: {
          type: "array",
          items: {
            type: "number",
          },
          minItems: 3,
          maxItems: 3,
          description: "x east, y up, z north, tiles.",
        },
        xz: {
          type: "array",
          items: {
            type: "number",
          },
          minItems: 2,
          maxItems: 2,
          description: "x east, z north, tiles.",
        },
        turn: {
          type: "integer",
          minimum: -345,
          maximum: 345,
          description: "Degrees clockwise seen from above, a multiple of 15 (of 90 for a tile).",
        },
        key: {
          type: "string",
          pattern: "^[a-z][a-z0-9_]{0,23}$",
          description: "A key of pieces.",
        },
        vary: {
          type: "object",
          additionalProperties: false,
          description: "Small seeded imperfection between copies (shifts and turns move props only).",
          properties: {
            shift: {
              type: "number",
              minimum: 0,
              maximum: 0.25,
            },
            turn: {
              type: "integer",
              minimum: 0,
              maximum: 45,
              description: "0, 15, 30 or 45.",
            },
            skip: {
              type: "number",
              minimum: 0,
              maximum: 0.3,
            },
          },
        },
        parts: {
          type: "array",
          items: {
            $ref: "#/$defs/part",
          },
          minItems: 1,
          maxItems: 160,
        },
        part: {
          type: "object",
          description:
            "One piece {piece, at, turn} or one operator {op, ...} over inner parts. Any part may have id (to edit it later), detail (thinned first), role, open (a surface meant to have gaps) and note.",
          properties: {
            id: {
              type: "string",
              pattern: "^[a-z][a-z0-9_]{0,31}$",
            },
            detail: {
              type: "boolean",
            },
            role: {
              type: "string",
              enum: ["surface", "member", "part", "rests", "apart"],
              description:
                "What its pieces must do: surface (one closed face), member (one body end to end), part (touch the rest), rests (dressing resting on something), apart (stands free on purpose). Default from the operator: revolve, loft, sweep, a closed ring and stack with height are surfaces; along and run with length are members; grid rests; the rest are parts.",
            },
            open: {
              type: "boolean",
            },
            note: {
              type: "string",
              maxLength: 200,
            },
            piece: {
              oneOf: [
                {
                  $ref: "#/$defs/key",
                },
                {
                  type: "array",
                  items: {
                    $ref: "#/$defs/key",
                  },
                  minItems: 1,
                  maxItems: 4,
                },
              ],
              description: "A key; along and sweep (generator 9) also take a list of them.",
            },
            slope: {
              $ref: "#/$defs/key",
              description: "along: the piece used where the path rises or falls.",
            },
            sink: {
              type: "number",
              minimum: 0,
              maximum: 1,
              description: "along: how far each end goes into what it meets (a tile's in grid steps).",
            },
            at: {
              type: "array",
              items: {
                type: "number",
              },
              minItems: 2,
              maxItems: 3,
              description:
                "A piece's, a group's or a use's position [x, y, z]; a loft's centre [x, z], from which its outline's points are measured.",
            },
            line: {
              type: "number",
              description: "mirror: the line reflected across, x = line (axis x) or z = line (axis z).",
            },
            turn: {
              $ref: "#/$defs/turn",
            },
            op: {
              type: "string",
              enum: [
                "run",
                "stack",
                "grid",
                "ring",
                "mirror",
                "group",
                "use",
                "along",
                "revolve",
                "loft",
                "sweep",
              ],
              description:
                "run: copies moved by step [dx, dy, dz] each, count of them or filling length (the last flush). stack: copies up by rise (tiles), count or filling height. grid: counts [nx, nz] by step [dx, dz]. ring: copies of its parts about centre [x, z] (it takes no radius: the first copy stands where the parts put it), every (degrees, a multiple of 15) or count, face out, in, along or keep; closed raises the count until neighbours overlap; each copy turns to face out by default, so write the parts south of the centre. With axis x or z the ring goes round a level line instead, through centre [x, y, z]: every is any angle, face and closed are left out, an along in it has its path carried round and laid again there, any other part is moved round upright. mirror: the parts and a copy across x = line (axis x) or z = line (axis z), turned to point the reflected way (pieceAxis x for a piece that points east-west at turn 0). group: parts in their own frame, turned by turn and moved to at. use: another assembly, turned and moved, with its decks and ways. along: one line of pieces laid end to end on a path, each set on the previous one's real end with an overlap, ends flush: points ([x, z] at height y, or [x, y, z] where it rises, straight up too), smooth for one curve through them, closed to join the last to the first; or an arc. No piece tilts: where the path rises, level pieces are stepped so they still overlap, or slope (a piece whose own shape slopes) is used; list 2 to 4 pieces (a long one, an upright one, a short blocky one) and each place gets the one that makes the thinnest line there. The bottom of the pieces lies on a level path, their middle on an upright arc and in a ring with axis. sink pushes each end into what it meets. revolve: a round surface of one prop (piece, no parts), course on course: shape dome, bowl, cone or cylinder of radius and height (cone: topRadius), or profile [[radius, height], ...]; face out or in; cap a piece on top; band a piece over every course joint. loft: a closed outline built up in courses: outline {ns, we, corner} (a rounded rectangle) or {points, corner} (any polygon, corners rounded), courses (an inset per course, bottom first: growing leans the face in, shrinking leans it out), piece along every course (a tile only on sides running east-west or north-south), corner a prop, or a kit's curved tile one per corner, for the rounded corners, top a piece laid over the last course, band a piece over every course joint, corners included. sweep (generator 9, props only): a round hollow body, its skin closed, round a path in any direction: thick or thin, swelling or tapering, straight or curved, lying, leaning or standing. path [x, y, z] points (one alone makes a ball) or an arc; radius from the path to the outside of the skin, or a list, one number at each point; stretch makes it flat or narrow one way; openEnds leaves an end without skin. The skin is one piece thick, inward: for an inside people use, take a narrow piece and a body at least 3.5 across. cuts are boxes cut out of the skin: a way in is at least 1 wide and 2.25 above its floor; where two bodies meet inside, cut both; a cut begun more than 0.5 below a floor's top goes through the floor too. floors are laid inside it. List pieces of one look, big to small: each place gets the biggest that suits, single pieces one after another where it is about one piece thick. A slanting thick body shows steps as high as the piece; a straight leaning shaft comes out cleaner as a run of flat courses.",
            },
            parts: {
              $ref: "#/$defs/parts",
            },
            step: {
              type: "array",
              items: {
                type: "number",
              },
              minItems: 2,
              maxItems: 3,
              description: "run: [dx, dy, dz]; grid: [dx, dz].",
            },
            rise: {
              type: "number",
              description: "stack: the height of one course, above 0.",
            },
            count: {
              type: "integer",
              minimum: 1,
              maximum: 200,
              description: "run, stack, ring.",
            },
            counts: {
              type: "array",
              items: {
                type: "integer",
                minimum: 1,
                maximum: 200,
              },
              minItems: 2,
              maxItems: 2,
              description: "grid: [nx, nz].",
            },
            length: {
              type: "number",
              minimum: 0,
              description: "Above 0.",
            },
            height: {
              type: "number",
              minimum: 0,
              description: "Above 0.",
            },
            vary: {
              $ref: "#/$defs/vary",
            },
            centre: {
              type: "array",
              items: {
                type: "number",
              },
              minItems: 2,
              maxItems: 3,
              description:
                "ring, revolve: [x, z]; a ring with axis: [x, y, z]. Left out, the origin of the frame the part is written in: the assembly's, or inside a group that moves its parts, that group's.",
            },
            every: {
              type: "number",
              minimum: 1,
              maximum: 180,
              description: "Degrees, a multiple of 15 (a ring with axis: any).",
            },
            face: {
              type: "string",
              enum: ["out", "in", "along", "keep"],
            },
            closed: {
              type: "boolean",
            },
            smooth: {
              type: "boolean",
              description: "along, sweep, generator 9: one curve through the points.",
            },
            axis: {
              type: "string",
              enum: ["x", "z"],
              description:
                "mirror: the way it reflects. ring, generator 9: the level line it goes round, x west-east or z north-south.",
            },
            pieceAxis: {
              type: "string",
              enum: ["x", "z"],
            },
            assembly: {
              type: "string",
            },
            path: {
              oneOf: [
                {
                  type: "array",
                  items: {
                    type: "array",
                    items: {
                      type: "number",
                    },
                    minItems: 2,
                    maxItems: 3,
                  },
                  minItems: 1,
                  maxItems: 64,
                  description:
                    "along, 2 or more: [x, z] at height y, or [x, y, z] where it rises or falls. sweep, 1 or more: [x, y, z].",
                },
                {
                  type: "object",
                  additionalProperties: false,
                  description:
                    "Generator 9: a circle or an arc, degrees from `from` up to `to` (0 to 360 by default; across the start write 300 to 420). axis y: level, 0 east, 90 north. axis z: upright, facing south, 0 east, 90 the top. axis x: upright, facing east, 0 north, 90 the top.",
                  properties: {
                    centre: {
                      $ref: "#/$defs/xyz",
                    },
                    radius: {
                      type: "number",
                      minimum: 0,
                    },
                    axis: {
                      type: "string",
                      enum: ["x", "y", "z"],
                    },
                    from: {
                      type: "number",
                    },
                    to: {
                      type: "number",
                    },
                  },
                  required: ["centre", "radius", "axis"],
                },
              ],
            },
            y: {
              type: "number",
            },
            base: {
              type: "number",
              description: "revolve, loft: the bottom's height (default 0).",
            },
            shape: {
              type: "string",
              enum: ["dome", "bowl", "cone", "cylinder"],
            },
            radius: {
              oneOf: [
                {
                  type: "number",
                  minimum: 0,
                  maximum: 40,
                },
                {
                  type: "array",
                  items: {
                    type: "number",
                    minimum: 0.1,
                    maximum: 40,
                  },
                  minItems: 1,
                  maxItems: 64,
                },
              ],
              description:
                "revolve: above 0. sweep: 0.1 or more; a list changes it along the path: as many numbers as points, one at each; any other count, and on an arc, spread evenly from start to end (a closed path comes back to the first).",
            },
            stretch: {
              $ref: "#/$defs/xyz",
              description:
                "sweep: how many times as wide round the path along x, y and z, 0.2 to 5 each: [1, 0.4, 1] low, [1, 1, 0.2] thin from north to south.",
            },
            openEnds: {
              type: "string",
              enum: ["start", "end", "both"],
              description: "sweep: ends without a skin (both are closed when left out).",
            },
            cuts: {
              type: "array",
              maxItems: 8,
              items: {
                type: "object",
                additionalProperties: false,
                properties: {
                  from: {
                    $ref: "#/$defs/xyz",
                  },
                  to: {
                    $ref: "#/$defs/xyz",
                  },
                },
                required: ["from", "to"],
              },
              description:
                "sweep: boxes cut out of the skin, two opposite corners each, from outside the body to inside it.",
            },
            floors: {
              type: "array",
              maxItems: 4,
              items: {
                type: "object",
                additionalProperties: false,
                properties: {
                  y: {
                    type: "number",
                  },
                  piece: {
                    $ref: "#/$defs/key",
                  },
                },
                required: ["y", "piece"],
              },
              description:
                "sweep: level floors cut to fit the inside, y the height of the top. People are meant to reach them: the result says if they do.",
            },
            topRadius: {
              type: "number",
              minimum: 0,
              maximum: 40,
              description: "revolve cone: the radius at the top.",
            },
            top: {
              $ref: "#/$defs/key",
              description:
                "loft: the piece laid in rows over the last course, closing its inside like a lid.",
            },
            profile: {
              type: "array",
              items: {
                $ref: "#/$defs/xz",
              },
              minItems: 2,
              maxItems: 24,
              description: "[radius, height] points, bottom first.",
            },
            cap: {
              $ref: "#/$defs/key",
            },
            band: {
              $ref: "#/$defs/key",
            },
            corner: {
              $ref: "#/$defs/key",
            },
            outline: {
              type: "object",
              additionalProperties: false,
              description:
                "loft: a rounded rectangle {ns, we, corner} or a polygon {points: [[x, z], ...], corner}.",
              properties: {
                ns: {
                  type: "number",
                  minimum: 0,
                  maximum: 60,
                },
                we: {
                  type: "number",
                  minimum: 0,
                  maximum: 60,
                },
                points: {
                  type: "array",
                  items: {
                    $ref: "#/$defs/xz",
                  },
                  minItems: 3,
                  maxItems: 32,
                },
                corner: {
                  type: "number",
                  minimum: 0,
                },
              },
            },
            courses: {
              type: "array",
              items: {
                type: "number",
                minimum: 0,
              },
              minItems: 1,
              maxItems: 12,
            },
          },
          additionalProperties: false,
        },
      },
      additionalProperties: false,
      properties: {
        baseVersion: {
          type: "integer",
          description: "The current plan version.",
        },
        id: {
          type: "string",
          pattern: "^[a-z][a-z0-9_]{0,31}$",
          description:
            "The assembly's id (plan-wide unique). A new id writes a new assembly; an existing one is changed.",
        },
        name: {
          type: "string",
          maxLength: 60,
        },
        meant: {
          type: "object",
          additionalProperties: false,
          description:
            "What it should measure, tiles (1 tile = 5 ft): we (west-east), ns (north-south), tall.",
          properties: {
            we: {
              type: "number",
            },
            ns: {
              type: "number",
            },
            tall: {
              type: "number",
            },
          },
        },
        pieces: {
          type: "array",
          maxItems: 64,
          description:
            'The pieces the parts name: each a key and a piece id from find_pieces (8 or more hex digits). An id of "" removes a key nothing uses.',
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              key: {
                $ref: "#/$defs/key",
              },
              id: {
                type: "string",
              },
            },
            required: ["key", "id"],
          },
        },
        parts: {
          $ref: "#/$defs/parts",
          description: "The whole design (replaces the parts of an existing assembly).",
        },
        edits: {
          type: "array",
          minItems: 1,
          maxItems: 40,
          description:
            "Changes to an existing assembly, in order: {part, set} sets fields of a part (nested objects replaced whole, null deletes); {part, remove: true}; {add, after?, into?} adds a part after the part with id after (absent: first), or at the end of the inner parts of the part with id into.",
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              part: {
                type: "string",
              },
              set: {
                type: "object",
              },
              remove: {
                const: true,
              },
              add: {
                $ref: "#/$defs/part",
              },
              after: {
                type: "string",
                description: "A part id; absent: first.",
              },
              into: {
                type: "string",
              },
            },
          },
        },
        decks: {
          type: "array",
          maxItems: 8,
          description:
            "Its floors in its frame, the tops other pieces stand on (a platform, a cart bed, a vehicle's deck): x0 < x1, z0 < z1, y the floor's top. Pieces standing at that height stay where they are, and a joint piece may sink into the floor's own pieces. The result (generator 9) says whether people can stand on it and get there.",
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              x0: {
                type: "number",
              },
              z0: {
                type: "number",
              },
              x1: {
                type: "number",
              },
              z1: {
                type: "number",
              },
              y: {
                type: "number",
              },
            },
            required: ["x0", "z0", "x1", "z1", "y"],
          },
        },
        ways: {
          type: "array",
          maxItems: 8,
          description:
            "Generator 9: where people go through a piece that opens or has an opening (a door, a one-piece arch, a gate), and where they climb. Pieces are measured as boxes, so without a way those stay shut; people walk everywhere the pieces leave room without one (0.8 wide, 2 high, steps of 0.5). from and to are where people stand on either side, y the floor there; for a climb, beside what they hold at its foot and the floor at its top. The result says if each holds, and through or by which pieces.",
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              from: {
                $ref: "#/$defs/xyz",
              },
              to: {
                $ref: "#/$defs/xyz",
              },
            },
            required: ["from", "to"],
          },
        },
        notes: {
          type: "string",
          maxLength: 1000,
        },
      },
      required: ["baseVersion", "id"],
      type: "object",
    },
  },
  {
    name: "technique_cards",
    streamInput: false,
    description:
      "Short cards of general techniques from well-made builds, for writing assemblies and dressing scenes: when to use one, how (operators and pieces by their properties), typical numbers, when to overlap and when not, and pitfalls. Ask by need (a few words) or by ids from the index below; at most 3 cards per call; a card already sent in this conversation is not sent again. Cards are options, not rules: use what fits the thing and the GM's ask.\nIndex:\nShape\nshape.round-shell · A round surface from rings of one piece\nshape.soft-outline · A closed outline with soft corners, built up in courses\nshape.cut-corners-and-points · A plan that is not a rectangle, from straight pieces\nshape.yaw-sweep-solid · A round solid from copies turned about one centre\nshape.faceted-ring-arc · A curve or ring from straight pieces turned to the tangent\nshape.round-in-upright-plane · A round part seen side-on\nshape.four-corner-dome · Four curved-corner pieces about one centre\nshape.bundle-of-thin-rounds · A fat round form from thin round pieces\nshape.thin-profile-stack · A solid from a thin piece repeated closer than its thickness\nshape.tall-member-taper · A tall thin upright, round and thinner toward the top\nshape.stepped-tiers · Tiers each smaller than the one below\nshape.slope-from-sloped-pieces · A diagonal, slope or line where nothing tilts\nshape.sloped-rim-and-trough · A slope at the edge of a level change\nshape.block-and-cap-stair · A solid flight or stepped mass from blocks and a stair piece\nshape.stack-base-mid-cap · A tall opening or shaft from base, repeated middle and top\nshape.flared-head-ledge · A wide part resting on a narrow one\nshape.pole-through-parts · One thin upright through flat parts\nshape.crown-from-one-piece · A big soft mass from one piece lifted many times\nshape.break-the-silhouette · Parts that stick up or out\nshape.low-link-masses · Two masses joined by a lower link\nJoins and overlap\njoin.grid-and-free · Tiles on the grid, props between\njoin.close-every-seam · Close every seam of a surface\njoin.packed-members · A closed or see-through face from members side by side\njoin.coursed-stack · Build a height or a ribbed face in courses\njoin.seamless-run · Long members end to end with caps\njoin.sink-to-hide · Sink a piece to hide or to make a height\njoin.co-located-overlay · Two pieces at one spot combine detail\njoin.thicken-by-duplicate · Thicken a thin piece with a near-copy\njoin.stretch-by-overlap · Stretch a piece with overlapped copies\njoin.buried-line · A floor line from a barrier sunk to its top edge\njoin.overlap-only-if-seen · Overlap what shows, skip what does not\nSurface and trim\nsurface.skin-on-face · Lay thin skins on a face to change its look\nsurface.second-layer-staggered · Add a second layer, shifted half a module\nsurface.floor-line-bands · Bands at floor lines, the base and the top\nsurface.edge-trim · Dress every edge the viewer sees\nsurface.posts-at-openings-corners · Verticals at openings, corners and long runs\nsurface.twin-one-sided · Twin a one-sided piece back to back\nsurface.soft-between-hard · Soft material between hard members\nsurface.floor-variation · Let the floor carry its own pattern\nsurface.patch-and-damage · Patches and debris laid on a sound cover\nsurface.later-addition · Later work: a lighter mass, sags, odd supports\nColour\ncolour.material-by-level · Change material between levels, at a band\ncolour.trim-differs-from-face · Bands, posts, trim and accents differ from the face\ncolour.zone-by-floor-tone · Tell rooms apart by their floor material\nScale and base\nscale.size-against-figure · Size every part against a figure, a door and a step\nscale.storey-and-floor-heights · Set storey and clear heights by use\nscale.ground-pad-and-footing · Ground an object with a footing and a pad\nscale.rest-on-support · Rest every loose part on what holds it\nscale.quarter-turn-structure · Structure on quarter turns, loose things turned\nscale.turn-the-frame-whole · Square inside an object's frame, turn the frame\nDetail\ndetail.borrow-by-outline · Choose a piece by its outline, not its name\ndetail.fixture-from-parts · Build a fixture no kit has from primitive parts\ndetail.spend-by-budget · Spend pieces on cues, outline, then surface\ndetail.style-by-parameters · A fixed core, slots and a few parameters make a family\ndetail.mix-the-run · A row of like things draws on all its variants\ndetail.regular-slots-loose-occupants · Keep the frame regular, loosen what fills it\ndetail.dress-a-top · A few things on every top, loaded at the ends\ndetail.pack-stored-goods · Stored goods packed by hand\ndetail.dumped-heap · A dumped heap from copies of one small piece\ndetail.stood-group · Long thin items stood in a small group\ndetail.shelved-goods · Tiers and racks of small goods\ndetail.lines-end-on-hardware · Lines end on fittings and meet at a point\ndetail.hang-along-a-rail · Things hung along a rail at uneven spacing\ndetail.service-run · Pipes and cables along a wall under the top\ndetail.hung-light-fixture · A light that hangs from a fixture, not from nowhere\ndetail.glow-behind-grille · Light that comes from inside, through something\ndetail.mirror-structure-not-clutter · Mirror the structure, never the clutter\nScenes\nscene.layered-ground · Dress open ground in layers, thickest at boundaries\nscene.edge-clutter-lane · Clutter on the boundary, a clear lane, a zoned space\nscene.focal-density · Gather detail at working points; keep calm between\nscene.vignette · A small cluster or cue that implies an event\nscene.threshold-pair · A mirrored pair of lights or figures at a threshold\nscene.lights-on-rhythm · Lights on the structural rhythm, dark between\nscene.light-regime · Choose one lighting regime per place\nscene.entrance-sequence · The approach, the door and its porch\nscene.growth-at-edges · Growth at the foot and in the masonry\nscene.wet-ground · Dress the bed under water, or fake a small basin\nscene.sibling-variety · Siblings differ; the units inside one repeat\nscene.placement-context · Place a module by context, facing, grouping, count\nscene.gated-enclosure · A fence ring with one worn, dressed gap per side\nscene.upright-field · A dense field of upright things, with a margin or paths\nscene.asymmetric-planting · A big planting on one side, a small one on the other\nscene.ruin-in-events · Damage is a few whole-bay events, not noise\nscene.graded-rubble · Fallen material graded by distance from the breach\nscene.wear-by-distance · Wear grows away from where people work\nscene.path-edge-kerb · Gutter, grates and sunk weeds along a path edge\nscene.occupied-pocket · Life settles at the edges of an empty place\nscene.keep-view-open · Keep big overhead things out of the play view\nscene.stack-by-weight · Stack uses by weight, publicness and rank\nscene.stacked-cores · Fix stairs, fires and hatches in one cell per level\nscene.rank-in-space · Rank shows in floor, light and a deeper door\nscene.void-and-gallery · Cut a void so one level looks down into another\nscene.hall-bay-rhythm · A big room reads grand by bay, height and levels\nscene.zone-big-room · Zone a big room by furniture, not walls\nscene.raised-focal-floor · Raise the focal floor by small axial steps\nscene.rooms-touch · Rooms share walls; corridors only where needed\nscene.size-mix · Mix room sizes and narrow the way before the big one\nscene.ways-and-heights · Several ways in, loops that climb, drops with a way back\nscene.openings-by-role · The opening says what the link is\nscene.furniture-groups · Furniture in groups: seats facing in, fire with seats\nscene.station-rows · Identical stations at one pitch, facing a focus\nscene.room-floor-profile · Tall at the walls, low in the middle, a lane through",
    inputSchema: {
      additionalProperties: false,
      properties: {
        need: {
          type: "string",
          maxLength: 120,
          description:
            'What you are trying to do ("a curved face that closes", "break up a long blank face").',
        },
        ids: {
          type: "array",
          items: {
            type: "string",
          },
          minItems: 1,
          maxItems: 3,
        },
      },
      required: [],
      type: "object",
    },
  },
];
