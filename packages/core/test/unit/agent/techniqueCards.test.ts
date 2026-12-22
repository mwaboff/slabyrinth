/**
 * technique_cards (generator 8, tools-1.14.0; 02-contract-text §3.4) through the real executor: the signed description
 * with the generated index, the asked cards, the refusals (an unknown id, neither need nor ids), the no-match answer,
 * a card not sent twice in one conversation (the cards sent are read back from the conversation's results) and sent
 * again in a new one, and no tool at all on a released tool list.
 */
import { describe, expect, it } from "vitest";
import {
  TECHNIQUE_CARDS,
  TOOLS_VERSION,
  cardsFor,
  cardsSentIn,
  conversationHasTool,
  createToolExecutor,
  serializeTools,
  toolsForConversation,
  type AgentToolContext,
  type SentResult,
} from "../../../src/agent";
import { cardIndexText, cardText, type TechniqueCard } from "../../../src/agent/cards/card";
import { CARD_INDEX } from "../../../src/agent/cards/cardIndex";
import { TOOLS_1_13_0 } from "../../../src/agent/tools.frozen.v1_13_0";
import { bundledPalettes } from "../../../src/palette";

const SIGNED =
  "Short cards of general techniques from well-made builds, for writing assemblies and dressing scenes: when to use one, how (operators and pieces by their properties), typical numbers, when to overlap and when not, and pitfalls. Ask by need (a few words) or by ids from the index below; at most 3 cards per call; a card already sent in this conversation is not sent again. Cards are options, not rules: use what fits the thing and the GM's ask.\nIndex:\n{CARD_INDEX}";

const exec = createToolExecutor();

function ctx(over: Partial<AgentToolContext> = {}): AgentToolContext {
  return {
    plan: null,
    head: 0,
    brief: {},
    renderImage: null,
    estimate: () => null,
    catalog: { themes: [], featureCoverage: () => ({}) },
    newSeed: () => 1,
    newPlanId: () => "00000000-0000-4000-8000-000000000001",
    palettes: bundledPalettes(),
    toolsVersion: TOOLS_VERSION,
    ...over,
  };
}

const text = (o: { content: ReadonlyArray<{ type: string; text?: string }> }): string =>
  o.content.flatMap((c) => (c.type === "text" ? [c.text ?? ""] : [])).join("\n");

function card(id: string): TechniqueCard {
  const c = TECHNIQUE_CARDS.find((x) => x.id === id);
  if (!c) throw new Error(`no card ${id}`);
  return c;
}

describe("technique_cards, the tool", () => {
  it("is the last tool of tools-1.14.0, with the signed description, the generated index and the signed schema", () => {
    for (const images of [true, false]) {
      const t = toolsForConversation(images).at(-1);
      expect(t?.name).toBe("technique_cards");
      expect(t?.description).toBe(SIGNED.replace("{CARD_INDEX}", CARD_INDEX));
      expect(t?.inputSchema).toEqual({
        additionalProperties: false,
        properties: {
          need: {
            type: "string",
            maxLength: 120,
            description:
              'What you are trying to do ("a curved face that closes", "break up a long blank face").',
          },
          ids: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 3 },
        },
        required: [],
        type: "object",
      });
    }
    for (const c of TECHNIQUE_CARDS) expect(CARD_INDEX).toContain(`${c.id} · ${c.title}`);
  });

  it("is not offered to a tools-1.13.0 conversation, whose tool list stays the released one", async () => {
    for (const v of ["tools-1.13.0", "tools-1.12.0", "tools-1.7.0"]) {
      expect(conversationHasTool("technique_cards", true, v), v).toBe(false);
      expect(toolsForConversation(true, v).map((t) => t.name)).not.toContain("technique_cards");
    }
    expect(serializeTools(toolsForConversation(true, "tools-1.13.0"))).toBe(serializeTools(TOOLS_1_13_0));
    for (const toolsVersion of ["tools-1.13.0", undefined]) {
      const c = ctx();
      if (toolsVersion === undefined) delete c.toolsVersion;
      else c.toolsVersion = toolsVersion;
      const o = await exec(c, "technique_cards", { ids: ["shape.round-shell"] });
      expect(o.ok).toBe(false);
      expect(text(o)).toContain('there is no tool \\"technique_cards\\"');
    }
  });

  it("returns the asked cards, each as sent, without its tags", async () => {
    const o = await exec(ctx(), "technique_cards", { ids: ["shape.round-shell", "join.close-every-seam"] });
    expect(o.ok).toBe(true);
    expect(text(o)).toBe(
      [cardText(card("shape.round-shell")), cardText(card("join.close-every-seam"))].join("\n\n"),
    );
    expect(text(o)).not.toContain("Tags:");
  });

  it("a tools-1.15.0 conversation is told to leave a claim out; tools-1.14.0 keeps its card, all else is the same", async () => {
    const ids = ["scene.placement-context"];
    const sent = async (toolsVersion: string): Promise<string> =>
      text(await exec(ctx({ toolsVersion }), "technique_cards", { ids }));
    expect(await sent("tools-1.14.0")).toBe(cardText(card("scene.placement-context")));
    expect(await sent("tools-1.15.0")).toBe(
      cardText(card("scene.placement-context")).replace(
        "Place with `stamp` and `claim` solid;",
        "Place with `stamp`, `claim` left out;",
      ),
    );
    const working = cardsFor(TOOLS_VERSION);
    expect(working.filter((c, k) => c !== TECHNIQUE_CARDS[k]).map((c) => c.id)).toEqual(ids);
    // (the same index, and a card the engine reads back as sent)
    expect(cardIndexText(working)).toBe(CARD_INDEX);
  });

  it("refuses an id no card has, naming it, and sends nothing", async () => {
    const o = await exec(ctx(), "technique_cards", { ids: ["shape.round-shell", "shape.no-such"] });
    expect(o.ok).toBe(false);
    expect(text(o)).toContain('no card has the id \\"shape.no-such\\"');
    expect(text(o)).toContain("use an id from the index in this tool's description");
    expect(text(o)).not.toContain("shape.round-shell ·");
  });

  it("refuses a call with neither need nor ids, and more than 3 ids", async () => {
    for (const input of [{}, { need: "  " }]) {
      const o = await exec(ctx(), "technique_cards", input);
      expect(o.ok).toBe(false);
      expect(text(o)).toContain("give need (a few words) or ids from the index");
    }
    const four = TECHNIQUE_CARDS.slice(0, 4).map((c) => c.id);
    expect((await exec(ctx(), "technique_cards", { ids: four })).ok).toBe(false);
  });

  it("says when no card matches a need", async () => {
    const o = await exec(ctx(), "technique_cards", { need: "zzz qqq" });
    expect(o.ok).toBe(true);
    expect(text(o)).toBe('No card matches "zzz qqq". Ask by ids from the index in this tool\'s description.');
  });

  it("does not send a card twice in one conversation, and sends it again in a new one", async () => {
    const results: SentResult[] = [];
    const call = async (input: unknown) => {
      const o = await exec(
        ctx({ cardsSent: cardsSentIn(TECHNIQUE_CARDS, results) }),
        "technique_cards",
        input,
      );
      results.push({ name: "technique_cards", isError: !o.ok, content: o.content });
      return o;
    };
    const first = await call({ need: "round dome shell" });
    const sent = cardsSentIn(TECHNIQUE_CARDS, results);
    expect(sent.size).toBe(3);
    const again = await call({ need: "round dome shell" });
    expect(text(again)).toBe(`Given above, not sent again: ${[...sent].join(", ")}.`);
    const mixed = await call({ ids: ["shape.round-shell", "scene.vignette"] });
    expect(text(mixed)).toBe(
      `${cardText(card("scene.vignette"))}\n\nGiven above, not sent again: shape.round-shell.`,
    );
    // a new conversation has no results yet: the same call sends the cards again
    const fresh = await exec(ctx({ cardsSent: cardsSentIn(TECHNIQUE_CARDS, []) }), "technique_cards", {
      need: "round dome shell",
    });
    expect(text(fresh)).toBe(text(first));
  });

  it("counts a card as sent only when a call really sent it (a refused or another tool's result sends nothing)", () => {
    const body = cardText(card("shape.round-shell"));
    expect(
      cardsSentIn(TECHNIQUE_CARDS, [{ name: "technique_cards", content: [{ type: "text", text: body }] }]),
    ).toEqual(new Set(["shape.round-shell"]));
    expect(
      cardsSentIn(TECHNIQUE_CARDS, [
        { name: "technique_cards", isError: true, content: [{ type: "text", text: body }] },
        { name: "find_pieces", content: [{ type: "text", text: body }] },
      ]).size,
    ).toBe(0);
  });
});
