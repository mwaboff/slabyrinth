/**
 * Releasing a generator freezes the model's texts with it (CONTRIBUTING.md "Opening and releasing a generator"): one row
 * per released generator from 8 on, the versions it shipped with and a hash of what each serves. Setting
 * RELEASED_GENERATOR (test/golden/newest/runs.ts) fails here until the row and the tools' frozen copy exist. Older
 * releases are pinned in tools.test.ts.
 *
 * The technique cards are pinned as the row's tools version is sent them (agent/cards/cardSets.ts `cardsFor`): a change
 * of a released card, its order or its tags (they decide which cards a need picks) moves the row. Leave the set as it
 * is and give the working tools version its own revisions there.
 */
import { describe, expect, it } from "vitest";
import {
  FROZEN_TOOLS,
  cardsFor,
  offersTool,
  serializeTools,
  systemPromptFor,
  toolsForConversation,
} from "../../../src/agent";
import { h64hex } from "../../../src/util";
import { canonicalJson } from "../../../src/util/canonical";
import { RELEASED_GENERATOR } from "../../golden/newest/runs";

interface Released {
  /** The system prompt's version and hash; the principles are inside it. */
  readonly prompt: readonly [version: string, hash: string];
  readonly tools: readonly [version: string, hash: string];
  /** The technique cards a conversation on that tools version is sent. */
  readonly cards: string;
}

const RELEASED: Readonly<Record<number, Released>> = {
  8: {
    prompt: ["sp-1.18.0", "31a39e29c482ba7a"],
    tools: ["tools-1.14.0", "68fa789c6b160c1c"],
    cards: "3bae8b1559252525",
  },
  9: {
    prompt: ["sp-1.19.0", "d94e9c270c29d70a"],
    tools: ["tools-1.15.0", "d85c1ef4110fa702"],
    cards: "5bf60bd880ff0102",
  },
};

describe("the texts released with a generator are frozen", () => {
  it("the newest released generator has its row", () => {
    expect(Object.keys(RELEASED).map(Number)).toContain(RELEASED_GENERATOR);
  });

  it.each(Object.entries(RELEASED))("generator %s", (_generator, { prompt, tools, cards }) => {
    const [promptVersion, promptHash] = prompt;
    const [toolsVersion, toolsHash] = tools;
    expect(h64hex(systemPromptFor(promptVersion) ?? ""), promptVersion).toBe(promptHash);
    // a frozen copy of its own: the working list goes on changing
    expect(Object.keys(FROZEN_TOOLS), `${toolsVersion} in agent/serialize.ts FROZEN_TOOLS`).toContain(
      toolsVersion,
    );
    expect(h64hex(serializeTools(toolsForConversation(true, toolsVersion))), toolsVersion).toBe(toolsHash);
    expect(offersTool("technique_cards", toolsVersion)).toBe(true);
    expect(h64hex(canonicalJson(cardsFor(toolsVersion))), `the technique cards of ${toolsVersion}`).toBe(
      cards,
    );
  });
});
