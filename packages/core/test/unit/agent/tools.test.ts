import { describe, expect, it } from "vitest";
import {
  DESIGN_PRINCIPLES,
  SYSTEM_PROMPT,
  SYSTEM_PROMPT_VERSION,
  TOOL_DEFINITIONS,
  conversationHasTool,
  serializeTools,
  systemPromptFor,
  tellsBudgets,
  toolsForConversation,
  validateToolInput,
} from "../../../src/agent";
import { h64hex } from "../../../src/util";
import {
  DP_1_0_0,
  DP_1_1_0,
  DP_1_2_0,
  DP_1_3_0,
  DP_1_4_0,
  DP_1_5_0,
  DP_1_6_0,
  DP_1_7_0,
} from "../../../src/agent/designPrinciples.frozen";
import { DESIGN_PRINCIPLES_VERSION } from "../../../src/agent/designPrinciples";
import { TOOLS_VERSION } from "../../../src/agent/prompt";
import { TOOLS_1_13_0 } from "../../../src/agent/tools.frozen.v1_13_0";
import { TOOLS_1_14_0 } from "../../../src/agent/tools.frozen.v1_14_0";
import { TOOLS_1_15_0 } from "../../../src/agent/tools.frozen.v1_15_0";
import { NO_LOOK_HEADER } from "../../../src/agent/toolRun/view3dTool";
import { SWITCH_DECLARATIONS } from "../../../src/plan/generator";
import { WAYS_UP } from "../../../src/resolve/level/waysUp";

/**
 * view_build_3d's description in tools-1.14.0, as signed (02-contract-text §3.1, amended 2026-12-10; its interior view
 * re-signed in the readiness round), byte for byte.
 */
const SIGNED_VIEW_BUILD_3D =
  "Look at what the build of the current version puts in TaleSpire, in 3D: one picture of up to 4 numbered views, a caption per view, and the faults measured on the real pieces in view (gaps in walls, floors and roofs, open seams in any surface, pieces floating, buried or running into each other, things facing a wall, ways too narrow to walk), each with its level, element and square and whether a plan change can fix it. By default pieces are flat colours by kind (wall, floor, roof, door or window, stairs, prop), not the game's look; close and design views default to the game's colours. Ask for colour: \"true\" (the game's colours where known, by kind elsewhere) when the question is whether materials and colours go together; \"kind\" to check what each piece is, gaps and missing pieces. Pieces are drawn where the game draws them (a tile on its grid, at a quarter turn). A piece the app could not read from the game is a box of its real size (a caption counts them as boxes), not a fault in the map. Map views and close-ups have separate budgets per GM message; each result says what is left. Views: overview (the whole map), level:<level id> (that level from above, everything over it hidden), front:<id> (a building, structure or object from the side its doors face), interior:<id> (each storey inside it, with its roof and what is over that storey hidden; a level of your own over the building is never hidden: look at it in its own storey's view, as it also covers the storeys under it), flagged (where the last design review pointed), changed (what the last version changed). Close-ups: close:<placement id> (a placed assembly in its surroundings: front three-quarter, side, high back three-quarter, and a panel with its pieces, size in tiles and feet, a 1.2-tile figure and a 1 × 2 door beside it), design:<assembly id> (the assembly alone, the same views). Leave shots out to let the app choose.";

/** Hash of the published sp-1.1.0 text (frozen). */
const SP_1_1_0_HASH = "2176e2d9b0362e06";

describe("working tool list (published versions are pinned by hash below)", () => {
  it("working versions are the ones last opened", () => {
    // generator 7's sp-1.16.0, dp-1.6.0, tools-1.12.0 were released in 0.6.0; sp-1.17.0 and tools-1.13.0, opened
    // without a generator (owner 2026-12-02: the 3D pictures' colour option only), were released in 0.6.1, dp
    // unchanged. Generator 8 (owner 2026-12-08) opened sp-1.18.0 and tools-1.14.0, dp unchanged; released in 0.7.0.
    // Generator 9 opened sp-1.19.0 and tools-1.15.0, which started equal to the released texts, and dp-1.7.0 (stacked
    // levels stand on the walls below, not 4 apart); released in 0.8.0. The working texts still equal them; the next
    // edit opens sp-1.20.0 / tools-1.16.0 with generator 10.
    expect(SYSTEM_PROMPT_VERSION).toBe("sp-1.19.0");
    expect(DESIGN_PRINCIPLES_VERSION).toBe("dp-1.7.0");
    expect(TOOLS_VERSION).toBe("tools-1.15.0");
  });

  it("sp-1.18.0 is sp-1.17.0 with the signed revisions R1 to R4 (02-contract-text §5), the stand-in rule (08) and the upper storeys line, and nothing else", () => {
    const sp118 = systemPromptFor("sp-1.18.0") ?? "";
    const sp117 = systemPromptFor("sp-1.17.0") ?? "";
    const r2 = [
      "at most one look per round of edits.",
      'at most one look per round of edits. An assembly is the exception: look at every new or changed one (see "Building from pieces").',
    ] as const;
    const r1 = [
      "For a cart or a wagon use the cart or wagon feature; a siege engine, an airship or a spacecraft cannot be built yet: tell the GM so.",
      'For a cart or a wagon use the cart or wagon feature. Anything else built whole (on land or in the air) is an assembly: see "Building from pieces".',
    ] as const;
    const r3 = [
      "If something cannot be expressed in the plan (curved walls, specific TaleSpire assets, more than 8 levels), say so and offer the closest option.",
      "If something cannot be expressed in the plan (more than 8 levels, a piece that tilts or scales), say so and offer the closest option; a curved wall or a specific piece is built as an assembly.",
    ] as const;
    // upper storeys (readiness): the shells sentence made true
    const u1 = [
      "Storeys above the ground are built as shells (walls, windows, floor) with no interior plan yet.",
      "Each upper storey a figure can stand in gets furnished rooms of the building's kind and a ladder up from the storey below. A ruin, a storey open to the sky or one another part's roof reaches into, a very small storey and the space inside a pitched roof stay empty, as does every storey over them. The outline does not list these rooms, and you cannot edit them or name their levels in a tool; see them with view_build_3d interior:<building id>. Guest rooms or bedrooms upstairs need nothing from you. To lay out a storey yourself, add a level over the building with its floor at that storey's height (a warning names the height when it is off); that storey and every storey over it are then yours.",
    ] as const;
    // the stand-in rule (08, signed): change 2 (a custom feature's lines end in a decision) and change 5 (the walk)
    const s2 = [
      "Read them after placing custom features and change the hint, size, rot or type if the asset is wrong; there is no need to place test pieces to learn what a hint finds.",
      'Read them after placing custom features. If the asset is the thing but sits wrong, change size or rot. If it is not the thing, try one other hint or a feature type; if that is not the thing either, build it from pieces when the GM asked for it (see "Building from pieces"), else leave it out. There is no need to place test pieces to learn what a hint finds.',
    ] as const;
    const s5 = [
      "Check each one is really in the plan (and, for height, in the ASCII), and add what is missing.",
      'Check each one is really in the plan (and, for height, in the ASCII) as that thing, not a stand-in for it (see "Building from pieces"), and add what is missing.',
    ] as const;
    const anchor =
      'Change an object with edit_plan: update or remove it by its id, and one part by "<object id>.<part id>".';
    for (const [from] of [r1, r2, r3, u1, s2, s5, [anchor]]) expect(sp117.split(from)).toHaveLength(2);
    for (const [, to] of [r2, u1, s2, s5]) expect(sp118.split(to)).toHaveLength(2);
    const at = sp118.indexOf(
      `${anchor}\n\n# Building from pieces\n\n- An assembly is a thing you build yourself`,
    );
    expect(at).toBeGreaterThan(0);
    // the section runs to the next heading; taking it out, and undoing R1 and R3, gives sp-1.17.0 back
    const rest = sp118.slice(at + anchor.length);
    const next = rest.indexOf("\n\n#", 2);
    const section = next < 0 ? rest : rest.slice(0, next);
    expect(section).toContain("- Each result says what is left this message.");
    // the stand-in rule's changes 1 and 4, inside the section: the new bullet after the exclusion list, and "plain"
    expect(section).toContain(
      "ordinary buildings (structures), plain walls and fences, stalls, floating hulls (objects). A forest or a street of ordinary houses needs no assembly. Write one for the thing the scene turns on, and reuse it: two or three designs placed many times beat ten placed once. At most two new designs per GM message.\n- When the piece a plan word or a custom feature gives would only stand in for something the GM asked for (you would have to tell the GM it does not look like the thing, or that the game has no piece for it), build that thing from pieces instead, the things the scene turns on first. The same thing in a plainer look is not a stand-in: keep it, drop the look word it does not take, and tell the GM which look it lacks. Call a piece a stand-in to the GM only after you have tried building the thing, or when this message already has its two new designs; then keep the closest piece and offer to build the thing in the next message.\n- Before writing:",
    );
    expect(sp118).not.toContain("# Towns and city blocks: districts");
    const undone = (sp118.slice(0, at + anchor.length) + rest.slice(section.length))
      .replace(r1[1], r1[0])
      .replace(r2[1], r2[0])
      .replace(r3[1], r3[0])
      .replace(u1[1], u1[0])
      .replace(s2[1], s2[0])
      .replace(s5[1], s5[0]);
    expect(undone).toBe(sp117);
  });

  it("no system prompt before sp-1.18.0 has the stand-in rule", () => {
    for (let minor = 0; minor <= 17; minor++) {
      const text = systemPromptFor(`sp-1.${String(minor)}.0`) ?? "";
      expect(text.length, `sp-1.${String(minor)}.0`).toBeGreaterThan(0);
      expect(text).not.toContain("would only stand in for something the GM asked for");
      expect(text).not.toContain("not a stand-in for it");
      expect(text).not.toContain("If the asset is the thing but sits wrong");
      expect(text).not.toContain("plain walls and fences");
    }
  });

  it("no tools version without the two budgets offers write_assembly (the renderer's limit cards count on it)", () => {
    // apps/desktop renderer stores/changeCounts.ts reads the budget gate as open for every conversation: only a
    // conversation with the budgets can make a version that changes only assemblies
    for (let minor = 8; minor <= 13; minor++) {
      const v = `tools-1.${String(minor)}.0`;
      expect(tellsBudgets(v), v).toBe(false);
      expect(
        toolsForConversation(true, v).map((t) => t.name),
        v,
      ).not.toContain("write_assembly");
    }
    expect(tellsBudgets(TOOLS_VERSION)).toBe(true);
  });

  it("tools-1.14.0 is tools-1.13.0 with find_pieces, write_assembly and technique_cards at the end and edit_plan, create_plan and view_build_3d changed as signed", () => {
    const changed = new Set(["edit_plan", "create_plan", "view_build_3d"]);
    for (const images of [true, false]) {
      const next = toolsForConversation(images, "tools-1.14.0");
      const released = toolsForConversation(images, "tools-1.13.0");
      expect(next.map((t) => t.name)).toEqual([
        ...released.map((t) => t.name),
        "find_pieces",
        "write_assembly",
        "technique_cards",
      ]);
      for (const t of next.slice(0, -3).filter((d) => !changed.has(d.name)))
        expect(t, t.name).toEqual(released.find((r) => r.name === t.name));
    }
    expect(serializeTools(toolsForConversation(true, "tools-1.13.0"))).toBe(serializeTools(TOOLS_1_13_0));
    const now = (n: string) => toolsForConversation(true, "tools-1.14.0").find((t) => t.name === n);
    const then = (n: string) => toolsForConversation(true, "tools-1.13.0").find((t) => t.name === n);
    expect(now("create_plan")?.description).toBe(
      (then("create_plan")?.description ?? "").replace(
        "(or replace it wholesale with replace=true). ",
        "(or replace it wholesale with replace=true). Assemblies are written with write_assembly after the plan exists; create_plan with replace keeps them. ",
      ),
    );
    expect(now("edit_plan")?.description).toBe(
      (then("edit_plan")?.description ?? "").replace(
        "whole parts list. ",
        'whole parts list. An assembly is placed by an element of kind "stamp" ({id, assembly, at, rot, shift?, lift?, on?, claim?}) and written with write_assembly; remove an assembly by its id once nothing places it. ',
      ),
    );
    // view_build_3d: the description replaced whole and the views' description and pattern (02-contract-text §3.1)
    const view = now("view_build_3d");
    expect(view?.description).toBe(SIGNED_VIEW_BUILD_3D);
    const shots = (view?.inputSchema as { properties: { shots: { items: unknown } } }).properties.shots;
    expect(shots.items).toEqual({
      type: "string",
      pattern: "^(overview|flagged|changed|(level|front|interior|close|design):\\S+)$",
      description:
        "overview, flagged, changed, level:<level id>, front:<element id>, interior:<element id>, close:<placement id> or design:<assembly id>.",
    });
    // (everything else of it as tools-1.13.0 had it)
    const rest = (d: typeof view) => {
      const s = structuredClone(d?.inputSchema) as { properties: { shots: { items?: unknown } } };
      delete s.properties.shots.items;
      return s;
    };
    expect(rest(view)).toEqual(rest(then("view_build_3d")));
  });

  it("sp-1.17.0 and tools-1.13.0 add the 3D pictures' colour option and nothing else; 0.6.0's texts do not have it", () => {
    const tools = toolsForConversation(true, "tools-1.13.0");
    const released = toolsForConversation(true, "tools-1.12.0");
    const sp117 = systemPromptFor("sp-1.17.0") ?? "";
    const view = (defs: typeof tools) => {
      const def = defs.find((t) => t.name === "view_build_3d");
      return def && { ...def, inputSchema: def.inputSchema as { properties?: Record<string, unknown> } };
    };
    expect(view(tools)?.inputSchema.properties?.["colour"]).toEqual({
      type: "string",
      enum: ["kind", "true", "both"],
      description:
        "kind (default): flat colours by class. true: the game's colours where known, by class elsewhere. both: each view both ways, side by side.",
    });
    expect(view(tools)?.description).toContain(
      'Ask for colour: "true" (the game\'s colours where known, by kind elsewhere) when the question is whether materials and colours go together',
    );
    expect(view(released)?.inputSchema.properties?.["colour"]).toBeUndefined();
    expect(serializeTools(released)).not.toMatch(/colour: \\"true\\"|Ask for colour/);
    // every other tool is byte for byte tools-1.12.0's
    for (const t of tools.filter((d) => d.name !== "view_build_3d"))
      expect(t, t.name).toEqual(released.find((r) => r.name === t.name));
    // the prompt: one line revised, true for both kinds of picture
    const sp116 = systemPromptFor("sp-1.16.0") ?? "";
    expect(sp117).toContain('Ask for colour "true"');
    expect(sp117).toContain('"both" to see the two side by side');
    expect(sp117).toContain("By default colours are flat by kind of piece");
    expect(sp117).not.toContain("judge shapes and joins, not looks");
    expect(sp116).toContain("judge shapes and joins, not looks");
    expect(sp116).not.toContain("Ask for colour");
    expect(sp117.length - sp116.length).toBeLessThan(400);
  });
  it("serializes deterministically (the bytes are the cache key)", () => {
    const a = serializeTools(toolsForConversation(true));
    const b = serializeTools(toolsForConversation(true));
    expect(a).toBe(b);
    expect(a).toMatchSnapshot();
    // A cheap guard that also shows up in review diffs when the tool bytes change.
    expect(h64hex(a)).toMatchSnapshot();
  });

  it("keeps the contract order and drops the picture tools for models without image input", () => {
    expect(toolsForConversation(true).map((t) => t.name)).toEqual(TOOL_DEFINITIONS.map((t) => t.name));
    expect(toolsForConversation(false).map((t) => t.name)).not.toContain("view_map_image");
    expect(toolsForConversation(false).map((t) => t.name)).not.toContain("view_build_3d");
    expect(toolsForConversation(false)).toHaveLength(TOOL_DEFINITIONS.length - 2);
  });

  it("view_build_3d is new in tools-1.11.0: no released tool list offers it", () => {
    expect(conversationHasTool("view_build_3d", true)).toBe(true);
    expect(conversationHasTool("view_build_3d", false)).toBe(false);
    for (const v of ["tools-1.7.0", "tools-1.8.0", "tools-1.9.0", "tools-1.10.0"])
      expect(conversationHasTool("view_build_3d", true, v), v).toBe(false);
    // its guidance is in the working prompt only
    expect(SYSTEM_PROMPT).toContain("# Looking at the build in 3D");
    expect(systemPromptFor("sp-1.14.0")).not.toContain("view_build_3d");
  });

  it("sp-1.16.0, dp-1.6.0 and tools-1.12.0 teach generator 7's ways up, the walk and the first-draft look; 0.5.0's texts do not", () => {
    const released = systemPromptFor("sp-1.15.0") ?? "";
    // walk the map as a character (a principle) and the open-ground walk check (how-to)
    expect(DESIGN_PRINCIPLES).toMatch(/Walk it as a character/);
    expect(SYSTEM_PROMPT).toMatch(/A warning with code unreachable that names a piece of ground/);
    // the numbers are the generator's (WAYS_UP, the tallest stair piece in compile/realize/links.ts)
    expect(SYSTEM_PROMPT).toContain(`nearest rise within ${WAYS_UP.reach} cells along their line`);
    expect(SYSTEM_PROMPT).toContain("wanders up to about 3 cells from the line you drew");
    expect(SYSTEM_PROMPT).toContain("a step of more than 1.25 tiles is built as a ladder");
    expect(SYSTEM_PROMPT).toContain(
      `a road ${WAYS_UP.cartWidth} or more cells wide grades at ${WAYS_UP.cartGrade} cells per tile`,
    );
    expect(SYSTEM_PROMPT).toContain(`only up a bank of ${WAYS_UP.footSlopeMaxQ / 4} tiles or less`);
    expect(SWITCH_DECLARATIONS.laddersOnTallSteps.description).toContain("more than 1.25 tiles");
    // the first-draft look: a picture or the app's no-look line, never "do not look" by default
    expect(SYSTEM_PROMPT).toContain(`"${NO_LOOK_HEADER}N:"`);
    expect(SYSTEM_PROMPT).toContain('shots ["changed"]');
    expect(SYSTEM_PROMPT).not.toMatch(/By default, do not look/);
    expect(released).toMatch(/By default, do not look/);
    for (const taught of [
      /Walk it as a character/,
      /NO 3D PICTURE/,
      /gets its own way up/,
      /wanders up to about/,
    ])
      expect(released).not.toMatch(taught);
    const tools = serializeTools(toolsForConversation(true));
    expect(tools).toMatch(/a step of more than 1.25 tiles is built as a ladder/);
    expect(tools).toMatch(/where it crosses a rise it gets a way up there by itself/);
    expect(serializeTools(toolsForConversation(true, "tools-1.11.0"))).not.toMatch(/crosses a rise/);
  });

  it("tools-1.12.0 says what a feature's rot means and that size is before the turn; tools-1.11.0 does not", () => {
    const tools = serializeTools(toolsForConversation(true));
    expect(tools).toContain(
      "A piece with a front (furniture, a custom piece) faces south (+y) at 0, west at 90",
    );
    // inherit-rule pieces (logs, rubble, rocks) are turned from rest, fixed ones not at all: no front claim for them
    expect(tools).toContain(
      "Pieces without a front (logs, rubble, rocks, trees) are only turned by it, and some ignore it",
    );
    expect(tools).toContain("Cells [w, h] before rot: at rot 90 or 270 the feature covers h cells west-east");
    expect(tools).toContain("customPieces: name, size and cells as placed");
    const released = serializeTools(toolsForConversation(true, "tools-1.11.0"));
    expect(released).not.toContain("Quarter turns clockwise seen from above");
    expect(released).not.toContain("customPieces");
  });

  it("schemas have sorted keys at every level", () => {
    const check = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(check);
      else if (typeof v === "object" && v !== null) {
        const keys = Object.keys(v);
        expect(keys).toEqual([...keys].sort());
        Object.values(v).forEach(check);
      }
    };
    for (const t of toolsForConversation(true)) check(t.inputSchema);
  });
});

describe("released in 0.1.2: sp-1.11.0, dp-1.1.0, tools-1.7.0 (frozen)", () => {
  it("sp-1.11.0 is byte-identical to the release", () => {
    expect(h64hex(systemPromptFor("sp-1.11.0") ?? "")).toBe("d074cc244ed28a6b");
  });
  it("dp-1.1.0 is byte-identical to the release", () => {
    expect(h64hex(DP_1_1_0)).toBe("867eda4554f73167");
    expect(systemPromptFor("sp-1.11.0")).toContain(DP_1_1_0);
  });
  it("tools-1.7.0 is byte-identical to the release and served from its frozen copy", () => {
    const frozen = serializeTools(toolsForConversation(true, "tools-1.7.0"));
    expect(h64hex(frozen)).toBe("89b914883f0a96b1");
    const released = toolsForConversation(true, "tools-1.7.0");
    expect(released.map((t) => t.streamInput)).toEqual(
      TOOL_DEFINITIONS.filter((t) => released.some((r) => r.name === t.name)).map((t) => t.streamInput),
    );
    expect(toolsForConversation(false, "tools-1.7.0").map((t) => t.name)).not.toContain("view_map_image");
  });
});

describe("released in 0.2.0: sp-1.12.0, dp-1.2.0, tools-1.8.0 (frozen with generator 3)", () => {
  it("sp-1.12.0 is byte-identical to the release", () => {
    expect(h64hex(systemPromptFor("sp-1.12.0") ?? "")).toBe("6e121502f667d0e5");
  });
  it("dp-1.2.0 is byte-identical to the release and sp-1.12.0 carries it", () => {
    expect(h64hex(DP_1_2_0)).toBe("bcc0e06e28bf86c5");
    expect(systemPromptFor("sp-1.12.0")).toContain(DP_1_2_0);
  });
  it("tools-1.8.0 is byte-identical to the release and served from its frozen copy", () => {
    const frozen = serializeTools(toolsForConversation(true, "tools-1.8.0"));
    expect(h64hex(frozen)).toBe("89e7f4b8549a4d20");
    expect(toolsForConversation(false, "tools-1.8.0").map((t) => t.name)).not.toContain("view_map_image");
  });
});

describe("released in 0.3.0: sp-1.13.0, dp-1.3.0, tools-1.9.0 (frozen with generator 4)", () => {
  it("sp-1.13.0 is byte-identical to the release", () => {
    expect(h64hex(systemPromptFor("sp-1.13.0") ?? "")).toBe("3a3b40c1e0bbe663");
  });
  it("dp-1.3.0 is byte-identical to the release and sp-1.13.0 carries it", () => {
    expect(h64hex(DP_1_3_0)).toBe("b742a7f442a2c475");
    expect(systemPromptFor("sp-1.13.0")).toContain(DP_1_3_0);
  });
  it("tools-1.9.0 is byte-identical to the release and served from its frozen copy", () => {
    const frozen = serializeTools(toolsForConversation(true, "tools-1.9.0"));
    expect(h64hex(frozen)).toBe("63d3313aed2d1faa");
    expect(toolsForConversation(false, "tools-1.9.0").map((t) => t.name)).not.toContain("view_map_image");
  });
  it("the released 0.1.2 texts did not move", () => {
    expect(h64hex(systemPromptFor("sp-1.11.0") ?? "")).toBe("d074cc244ed28a6b");
    expect(h64hex(serializeTools(toolsForConversation(true, "tools-1.7.0")))).toBe("89b914883f0a96b1");
  });
});

describe("released in 0.4.0: sp-1.14.0, dp-1.4.0, tools-1.10.0 (frozen with generator 5)", () => {
  it("sp-1.14.0 is byte-identical to the release", () => {
    expect(h64hex(systemPromptFor("sp-1.14.0") ?? "")).toBe("b7f8febdc9a089f4");
  });
  it("dp-1.4.0 is byte-identical to the release and sp-1.14.0 carries it", () => {
    expect(h64hex(DP_1_4_0)).toBe("8afea61ec9f53ad8");
    expect(systemPromptFor("sp-1.14.0")).toContain(DP_1_4_0);
  });
  it("tools-1.10.0 is byte-identical to the release and served from its frozen copy", () => {
    const frozen = serializeTools(toolsForConversation(true, "tools-1.10.0"));
    expect(h64hex(frozen)).toBe("dc1a240414b9222c");
    expect(toolsForConversation(false, "tools-1.10.0").map((t) => t.name)).not.toContain("view_map_image");
  });
});

describe("released in 0.5.0: sp-1.15.0, dp-1.5.0, tools-1.11.0 (frozen with generator 6)", () => {
  it("sp-1.15.0 is byte-identical to the release", () => {
    expect(h64hex(systemPromptFor("sp-1.15.0") ?? "")).toBe("c690dcd40178d086");
  });
  it("dp-1.5.0 is byte-identical to the release (the words of dp-1.4.0) and sp-1.15.0 carries it", () => {
    expect(h64hex(DP_1_5_0)).toBe("8afea61ec9f53ad8");
    expect(systemPromptFor("sp-1.15.0")).toContain(DP_1_5_0);
  });
  it("tools-1.11.0 is byte-identical to the release and served from its frozen copy", () => {
    const frozen = serializeTools(toolsForConversation(true, "tools-1.11.0"));
    expect(h64hex(frozen)).toBe("4e62727aa7e7ce41");
    const names = toolsForConversation(false, "tools-1.11.0").map((t) => t.name);
    expect(names).not.toContain("view_map_image");
    expect(names).not.toContain("view_build_3d");
  });
});

describe("released in 0.6.0: sp-1.16.0, dp-1.6.0, tools-1.12.0 (frozen with generator 7)", () => {
  it("sp-1.16.0 is byte-identical to the release", () => {
    expect(h64hex(systemPromptFor("sp-1.16.0") ?? "")).toBe("a3ff5399d285e2ca");
  });
  it("dp-1.6.0 is byte-identical to the release and sp-1.16.0 carries it", () => {
    expect(h64hex(DP_1_6_0)).toBe("5f299707383bd698");
    expect(systemPromptFor("sp-1.16.0")).toContain(DP_1_6_0);
  });
  it("tools-1.12.0 is byte-identical to the release and served from its frozen copy", () => {
    const frozen = serializeTools(toolsForConversation(true, "tools-1.12.0"));
    expect(h64hex(frozen)).toBe("3891d50b57abd666");
    const names = toolsForConversation(false, "tools-1.12.0").map((t) => t.name);
    expect(names).not.toContain("view_map_image");
    expect(names).not.toContain("view_build_3d");
  });
});

describe("released in 0.6.1: sp-1.17.0, tools-1.13.0 (dp-1.6.0; no generator)", () => {
  it("sp-1.17.0 is byte-identical to the release", () => {
    expect(h64hex(systemPromptFor("sp-1.17.0") ?? "")).toBe("bd6b1fdba30dbac5");
    expect(systemPromptFor("sp-1.17.0")).toContain(DP_1_6_0);
  });
  it("tools-1.13.0 is byte-identical to the release and served from its frozen copy", () => {
    const frozen = serializeTools(toolsForConversation(true, "tools-1.13.0"));
    expect(h64hex(frozen)).toBe("2acef6fad6feeb03");
    expect(h64hex(serializeTools(toolsForConversation(false, "tools-1.13.0")))).toBe("077a093a7ee15442");
    const names = toolsForConversation(false, "tools-1.13.0").map((t) => t.name);
    expect(names).not.toContain("view_map_image");
    expect(names).not.toContain("view_build_3d");
    // what a tools-1.13.0 conversation gets is the frozen copy, byte for byte
    expect(serializeTools(TOOLS_1_13_0)).toBe(frozen);
  });
});

describe("released in 0.7.0: sp-1.18.0, tools-1.14.0 (dp-1.6.0; frozen with generator 8)", () => {
  it("sp-1.18.0 is byte-identical to the release", () => {
    expect(h64hex(systemPromptFor("sp-1.18.0") ?? "")).toBe("31a39e29c482ba7a");
    expect(systemPromptFor("sp-1.18.0")).toContain(DP_1_6_0);
  });
  it("tools-1.14.0 is byte-identical to the release and served from its frozen copy", () => {
    const frozen = serializeTools(toolsForConversation(true, "tools-1.14.0"));
    expect(h64hex(frozen)).toBe("68fa789c6b160c1c");
    expect(h64hex(serializeTools(toolsForConversation(false, "tools-1.14.0")))).toBe("94d957e4d7955969");
    const names = toolsForConversation(false, "tools-1.14.0").map((t) => t.name);
    expect(names).not.toContain("view_map_image");
    expect(names).not.toContain("view_build_3d");
    // what a tools-1.14.0 conversation gets is the frozen copy, byte for byte
    expect(serializeTools(TOOLS_1_14_0)).toBe(frozen);
  });
});

describe("released in 0.8.0: sp-1.19.0, dp-1.7.0, tools-1.15.0 (frozen with generator 9)", () => {
  it("sp-1.19.0 is byte-identical to the release", () => {
    expect(h64hex(systemPromptFor("sp-1.19.0") ?? "")).toBe("d94e9c270c29d70a");
  });
  it("dp-1.7.0 is byte-identical to the release and sp-1.19.0 carries it", () => {
    expect(h64hex(DP_1_7_0)).toBe("f3828c6361f86d7e");
    expect(systemPromptFor("sp-1.19.0")).toContain(DP_1_7_0);
  });
  it("tools-1.15.0 is byte-identical to the release and served from its frozen copy", () => {
    const frozen = serializeTools(toolsForConversation(true, "tools-1.15.0"));
    expect(h64hex(frozen)).toBe("d85c1ef4110fa702");
    expect(h64hex(serializeTools(toolsForConversation(false, "tools-1.15.0")))).toBe("904992aae65affb9");
    const names = toolsForConversation(false, "tools-1.15.0").map((t) => t.name);
    expect(names).not.toContain("view_map_image");
    expect(names).not.toContain("view_build_3d");
    // what a tools-1.15.0 conversation gets is the frozen copy, byte for byte
    expect(serializeTools(TOOLS_1_15_0)).toBe(frozen);
  });
});

describe("system prompt", () => {
  it("is frozen per version", () => {
    // sp-1.10.0 shipped in the owner's second snapshot with dp-1.0.0: frozen byte for byte
    expect(h64hex(systemPromptFor("sp-1.10.0") ?? "")).toBe("74e5072df0fd89e2");
    expect(systemPromptFor(SYSTEM_PROMPT_VERSION)).toBe(SYSTEM_PROMPT);
    expect(systemPromptFor("sp-0.0.0")).toBeNull();
    // Published versions never change: conversations started on sp-1.0.0 keep byte-identical text.
    expect(h64hex(systemPromptFor("sp-1.0.0") ?? "")).toBe("79bd3a0fc09ea537");
    // sp-1.1.0 is published too (0.1.x): its text must never change either.
    expect(h64hex(systemPromptFor("sp-1.1.0") ?? "")).toBe(SP_1_1_0_HASH);
    expect(h64hex(SYSTEM_PROMPT)).toMatchSnapshot();
  });
  it("sp-1.13.0 (and the working prompt after it) says the generator-4 room rules once, where they apply", () => {
    // the dressing how-to lives in the set-dressing section only; the principle carries no list of purposes
    expect(SYSTEM_PROMPT.match(/Rooms dress themselves/g)).toHaveLength(1);
    expect(SYSTEM_PROMPT).toMatch(/Name every room for its use .* and leave its floor off/);
    expect(DESIGN_PRINCIPLES).not.toMatch(/Kitchen|Guard room|Inhabited places are lit/);
    // a carved interior and a kept-up building are told apart, not given contradictory rules
    expect(DESIGN_PRINCIPLES).toMatch(/Rooms cut into rock sit in solid mass/);
    expect(DESIGN_PRINCIPLES).toMatch(/Rooms of a kept-up building .* share their walls/);
    expect(DESIGN_PRINCIPLES).not.toMatch(/roughens the wall tops/);
    // the review runs from generator 2 on, so the prompt no longer scopes it to "a generator-2 plan"
    expect(SYSTEM_PROMPT).not.toMatch(/generator-2 plan/);
  });
  it("sp-1.1.0 makes the checking method explicit", () => {
    expect(SYSTEM_PROMPT).toContain("# Checking your work");
    expect(SYSTEM_PROMPT).toMatch(/Fix every error, and every warning that is a genuine mistake/);
    expect(SYSTEM_PROMPT).toMatch(/tell the GM in a sentence what you left and why/);
    expect(SYSTEM_PROMPT).toMatch(/call compile_preview, resolve its build errors/);
    expect(SYSTEM_PROMPT).toMatch(/Never tell the GM a map is checked, clean or ready unless/);
    expect(SYSTEM_PROMPT).not.toContain("cave_rock");
  });
  it("sp-1.7.0 teaches buildings: style first, every building its own, yards", () => {
    const sp17 = systemPromptFor("sp-1.7.0") ?? "";
    expect(sp17).toContain("# Buildings and yards");
    expect(sp17).toMatch(/pick the style that fits/);
    expect(sp17).toMatch(/Never reuse the previous building's numbers/);
    expect(sp17).toMatch(/kind "enclosure"/);
    expect(sp17).toMatch(/modern or sci-fi block/);
    expect(systemPromptFor("sp-1.6.0")).not.toContain("# Buildings and yards");
  });
  it("sp-1.12.0 is sp-1.11.0 plus the working principles (dp-1.2.0), a few sentences", () => {
    const old = systemPromptFor("sp-1.11.0") ?? "";
    const released = systemPromptFor("sp-1.12.0") ?? "";
    expect(released).not.toBe(old);
    // the building sentences: things attach to the structure; the roof is the larger half of a cottage or inn
    expect(SYSTEM_PROMPT).toContain(
      "- Attach things. Vines climb upper walls and rubble lies at wall feet; little stands alone on open floor.",
    );
    expect(SYSTEM_PROMPT).toContain(
      "On cottages and inns the roof is the larger half; the top storey can sit inside it.",
    );
    expect(released.length - old.length).toBeLessThan(500);
  });
  it("sp-1.11.0: current principles, streets with junctions and green, plot sizes by kind, condition and character honoured", () => {
    expect(SYSTEM_PROMPT).toContain(DESIGN_PRINCIPLES);
    expect(SYSTEM_PROMPT).toMatch(/a side street is a road too, with its own sidewalk/);
    expect(SYSTEM_PROMPT).toMatch(/a watchtower 3 to 5 cells wide/);
    expect(SYSTEM_PROMPT).toMatch(/must be honoured/);
    expect(SYSTEM_PROMPT).toContain("twisted (the shaft corkscrews)");
    expect(SYSTEM_PROMPT).toMatch(/tell the GM instead of quietly building a plain version/);
    expect(SYSTEM_PROMPT).toMatch(/look at a new map.s image once even when the review is clean/);
  });
  it("sp-1.10.0 carries the design principles (dp-1.0.0) and names the DESIGN REVIEW, pruning what they repeat", () => {
    const sp110 = systemPromptFor("sp-1.10.0") ?? "";
    expect(sp110).toContain(DP_1_0_0);
    expect(sp110).toMatch(/ends with a DESIGN REVIEW block/);
    // said in general by the principles now: gone or shortened
    expect(sp110).not.toMatch(/Built places follow order, not nature/);
    expect(sp110).not.toMatch(/Leave open ground on purpose/);
    expect(sp110).toMatch(/Lots, courtyards and clearings get a use/);
    const grew = sp110.length - (systemPromptFor("sp-1.9.0") ?? "").length;
    expect(grew).toBeLessThan(DP_1_0_0.length - 300);
  });
  it("sp-1.9.0 gives every open space a use", () => {
    const sp19 = systemPromptFor("sp-1.9.0") ?? "";
    expect(sp19).toMatch(/Give every open space a use/);
    expect(sp19).toMatch(/purposeless open ground reads as unfinished/);
    expect(systemPromptFor("sp-1.8.0")).not.toMatch(/Give every open space a use/);
  });
  it("sp-1.8.0 teaches massing, silhouette, stacked roofs, roof furniture and light, principles first", () => {
    expect(SYSTEM_PROMPT).toContain("# Buildings and yards");
    expect(SYSTEM_PROMPT).toMatch(/Design it like an architect, in this order/);
    expect(SYSTEM_PROMPT).toMatch(/volumes \[\{id, x, y, w, h, storeys, storeyHeight, roof, on\}\]/);
    expect(SYSTEM_PROMPT).toMatch(/inset 1 steps a storey in/);
    expect(SYSTEM_PROMPT).toMatch(/roof\.layers, bottom first/);
    expect(SYSTEM_PROMPT).toMatch(/wizard_tower/);
    expect(SYSTEM_PROMPT).toMatch(/modern_block/);
    expect(systemPromptFor("sp-1.8.0")).toMatch(/Never reuse the previous building's numbers/);
    expect(SYSTEM_PROMPT).toMatch(/kind "enclosure"/);
    expect(SYSTEM_PROMPT).not.toMatch(/built flat until cone roofs land/);
    expect(systemPromptFor("sp-1.7.0")).not.toMatch(/Design it like an architect/);
  });
  it("sp-1.6.0 teaches winding paths, ragged natural contours and deep water channels", () => {
    expect(SYSTEM_PROMPT).toMatch(/wind and vary in width/);
    expect(SYSTEM_PROMPT).toMatch(/edge "ragged"/);
    expect(SYSTEM_PROMPT).toMatch(/at least a tile deep/);
  });
  it("sp-1.5.0 teaches raised decks on supports, connected kerbed paths, the water plane and outcrops", () => {
    expect(SYSTEM_PROMPT).toMatch(/Raised platform on supports/);
    expect(SYSTEM_PROMPT).toContain("connect: [an area, a feature or a cell");
    expect(SYSTEM_PROMPT).toMatch(/one board-wide water plane/);
    expect(SYSTEM_PROMPT).toMatch(/Outcrops are rock masses/);
  });
  it("sp-1.4.0 teaches theme-neutral set dressing: principles, slots, presets, asset discovery and a final look", () => {
    expect(SYSTEM_PROMPT).toContain("# Set dressing, lighting and density");
    expect(SYSTEM_PROMPT).toMatch(/Big pieces first, then medium, then garnish/);
    expect(SYSTEM_PROMPT).toMatch(/Cluster and overlap/);
    expect(SYSTEM_PROMPT).toMatch(/Dress every edge/);
    expect(SYSTEM_PROMPT).toMatch(/Open space is deliberate/); // sp-1.10.0: in the design principles
    expect(SYSTEM_PROMPT).toMatch(/One dominant material/); // sp-1.10.0: in the design principles
    expect(SYSTEM_PROMPT).toMatch(/A forest hillside/);
    expect(SYSTEM_PROMPT).toMatch(/A ruined temple/);
    expect(SYSTEM_PROMPT).toMatch(/A cave:/);
    // sp-1.16.0: compile_preview's customPieces lines (the released texts named info notes it never showed)
    expect(SYSTEM_PROMPT).toMatch(/compile_preview's customPieces lines say what each custom feature became/);
    expect(systemPromptFor("sp-1.15.0")).toMatch(/custom_resolved/);
    expect(SYSTEM_PROMPT).toMatch(/flat.*pale.*repetitive.*littered/);
    // the interim cave-heavy wording is gone from the current prompt, kept only in sp-1.3.0
    expect(SYSTEM_PROMPT).not.toMatch(/layer two presets on a large cave/);
    expect(systemPromptFor("sp-1.3.0")).toMatch(/layer two presets on a large cave/);
  });
  it("sp-1.3.0 teaches vertical structure in every setting", () => {
    expect(SYSTEM_PROMPT).toContain("# Height, structure and spans");
    expect(SYSTEM_PROMPT).toMatch(/at least three distinct heights/);
    expect(SYSTEM_PROMPT).toMatch(/platform terrain op/);
    expect(SYSTEM_PROMPT).toMatch(/stairs terrain op/);
    expect(SYSTEM_PROMPT).toMatch(/inclined span/);
    expect(SYSTEM_PROMPT).toMatch(/is this one flat plane/);
    // principles, not a cave manual: outdoor and built-interior examples sit beside the cave one
    expect(SYSTEM_PROMPT).toMatch(/outdoors, a grass plateau/);
    expect(SYSTEM_PROMPT).toMatch(/in a temple/);
  });
  it("sp-1.2.0 (unreleased predecessor) still teaches depth: chasms, bridges, daises, ASCII heights, no_effect and the request checklist", () => {
    const SYSTEM_PROMPT = systemPromptFor("sp-1.2.0") ?? "";
    expect(SYSTEM_PROMPT).toContain("# Depth, chasms and bridges");
    expect(SYSTEM_PROMPT).toMatch(/use one chasm terrain op/);
    expect(SYSTEM_PROMPT).toMatch(/Never fake a chasm with a paint or path op/);
    expect(SYSTEM_PROMPT).toMatch(/kind "bridge"/);
    expect(SYSTEM_PROMPT).toMatch(/height terrain op with layer "over"/);
    expect(SYSTEM_PROMPT).toMatch(/"_" is floor below/);
    expect(SYSTEM_PROMPT).toMatch(/no_effect/);
    expect(SYSTEM_PROMPT).toContain("# Set dressing, lighting and density");
    expect(SYSTEM_PROMPT).toContain("# Finishing a turn");
    expect(SYSTEM_PROMPT).toMatch(/go through their request item by item/);
  });
  it("contains nothing volatile and follows the GM-notes and one-slab decisions", () => {
    expect(SYSTEM_PROMPT).not.toMatch(/\b20\d\d-\d\d-\d\d\b/);
    expect(SYSTEM_PROMPT).toMatch(/only when the GM asks/);
    expect(SYSTEM_PROMPT).toMatch(/one slab/);
  });
});

describe("architecture §3 examples pass the tool schemas", () => {
  it("edit_plan with a between-door and a stairs link", () => {
    const r = validateToolInput("edit_plan", {
      baseVersion: 7,
      summary: "Added secret door to crypt",
      changes: ["Added a secret door between 3 and 5"],
      ops: [
        {
          op: "add",
          element: {
            kind: "opening",
            level: "l1",
            value: { id: "d_secret", kind: "secret_door", between: ["hall", "ossuary"], position: 0.5 },
          },
        },
        {
          op: "add",
          element: {
            kind: "link",
            value: {
              id: "stair_main",
              kind: "stairs",
              from: { level: "l2", at: [26, 11] },
              to: { level: "l1" },
              dir: "N",
            },
          },
        },
        { op: "update", id: "hall", set: { notes: "Pillars carved as drowned monks." } },
      ],
    });
    expect(r.ok).toBe(true);
  });
  it("view_plan, update_brief, ask_questions, list_catalog", () => {
    expect(
      validateToolInput("view_plan", { format: "ascii", level: "l1", region: { x: 0, y: 0, w: 10, h: 10 } })
        .ok,
    ).toBe(true);
    expect(
      validateToolInput("update_brief", {
        set: { mapType: "Dungeon", system: "daggerheart", party: { tier: 2, size: 4 } },
      }).ok,
    ).toBe(true);
    expect(
      validateToolInput("ask_questions", {
        questions: [
          { id: "q1", text: "Party tier?", default: "I'll assume Tier 2", options: ["Tier 1", "Tier 2"] },
        ],
      }).ok,
    ).toBe(true);
    expect(validateToolInput("list_catalog", { what: "features", theme: "stone_dungeon" }).ok).toBe(true);
  });
});
