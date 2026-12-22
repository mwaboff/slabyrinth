/**
 * The chat's line when Claude looked at the map in 3D: read from the tool result exactly as core writes it, one short
 * sentence for the GM, the picture on request, and a plain note once the picture is no longer kept. (The sentence over
 * main's own pictures of every kind: conformance/look3d.)
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MapPlan } from "@slabyrinth/core";
import { noLookContent, picturesContent, withoutPicture } from "@slabyrinth/core/agent";
import shelter from "../../../../../../packages/core/test/fixtures/plans/assembly-ground.json?raw";
import { useChat } from "../../stores/chat";
import { useProject } from "../../stores/project";
import { Look3dRow, look3dOf } from "./Look3dRow";
import { lookWords } from "./lookWords";
import { Thread } from "./Thread";

const sel = { providerId: "anthropic", modelId: "m", effort: null };

afterEach(() => {
  cleanup();
  useChat.getState().hydrate([], {}, sel, null);
  useProject.setState({ snap: null });
});

const sheet = {
  png: new Uint8Array([137, 80, 78, 71]),
  captions: [
    "1. The whole map from the south-west (boxes: 79)",
    "2. Ground floor: levels above and roofs hidden (boxes: 12)",
  ],
  suggestions: "Measured on the pieces in view: no gaps.",
};

const result = (content: ReturnType<typeof picturesContent>) => ({
  callId: "v1",
  name: "view_build_3d",
  isError: false,
  content,
});

const closeUp = (name: string, measured = ""): string[] => [
  `${name} front three-quarter from the south-west (boxes: 66)`,
  `${name} side from the west (boxes: 66)`,
  `${name} high back three-quarter from the north-east (boxes: 66)`,
  `Measured: ${measured}680 pieces; 4 × 3.57 × 4 tiles (20 × 17.85 × 20 ft)`,
];

describe("Claude looked at the map in 3D", () => {
  it("reads core's picture result: version, its captions, the picture", () => {
    const look = look3dOf(result(picturesContent(4, sheet, "asked")));
    expect(look).toEqual({
      version: 4,
      captions: [
        "The whole map from the south-west (boxes: 79)",
        "Ground floor: levels above and roofs hidden (boxes: 12)",
      ],
      png: "iVBORw==",
    });
    // the first-draft look rides after a create_plan report
    const draft = look3dOf({
      ...result([
        { type: "text", text: '{"status":"applied"}' },
        ...picturesContent(1, sheet, "first_draft"),
      ]),
      name: "create_plan",
    });
    expect(draft?.version).toBe(1);
    expect(look3dOf(result([{ type: "text", text: "plain" }]))).toBeNull();
  });

  it("a quiet line; the picture opens on request; a dropped picture says so", async () => {
    const look = look3dOf(result(picturesContent(4, sheet, "asked")));
    if (!look) throw new Error("no look");
    render(<Look3dRow look={look} />);
    const line = "Claude looked at the map in 3D: the whole map and Ground floor.";
    expect(document.querySelector(".look3d__line")?.textContent).toBe(`${line} Show picture`);
    expect(screen.queryByRole("img")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Show picture" }));
    const img = screen.getByRole("img", { name: `The picture Claude got of v4. ${line}` });
    expect(img.getAttribute("src")).toBe("data:image/png;base64,iVBORw==");
    cleanup();
    const gone = look3dOf(result(withoutPicture(picturesContent(4, sheet, "asked"))));
    if (!gone) throw new Error("no look");
    render(<Look3dRow look={gone} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(document.querySelector(".look3d__line")?.textContent).toBe(
      `${line} (The picture of v4 is no longer kept.)`,
    );
  });

  it("a look that could not be made says why, read from core's no-look line", () => {
    const none = look3dOf({
      ...result([
        { type: "text", text: '{"status":"applied"}' },
        ...noLookContent(1, { kind: "failed", what: "timeout" }),
      ]),
      name: "create_plan",
    });
    expect(none).toEqual({
      version: 1,
      captions: [],
      png: null,
      missing: "the picture could not be made: the 3D view took too long",
    });
    if (!none) throw new Error("no line");
    render(<Look3dRow look={none} />);
    expect(
      screen.getByText("No 3D look at v1: the picture could not be made: the 3D view took too long."),
    ).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("the sentence", () => {
  const plan = JSON.parse(shelter) as MapPlan;

  it("a design has the name it had then, also when the map no longer holds it", () => {
    for (const map of [null, plan])
      expect(lookWords(closeUp("close:wheel", "Abandoned ferris wheel: "), map)).toBe(
        "Claude looked at the Abandoned ferris wheel up close, from three sides",
      );
    expect(lookWords(closeUp("design:mill", "The Old Mill: "), null)).toBe(
      "Claude looked at The Old Mill up close, from three sides",
    );
    // not measured by name: the map's own, or none
    expect(lookWords(closeUp("close:shelter_west"), plan)).toMatch(
      /^Claude looked at the Brick-backed shelter /,
    );
    expect(lookWords(closeUp("close:wheel"), plan)).toBe(
      "Claude looked at one of its designs up close, from three sides",
    );
  });

  it("several designs, and a design with other views", () => {
    const two = [...closeUp("close:shelter_west"), ...closeUp("close:wheel")];
    expect(lookWords(two, plan)).toBe(
      "Claude looked at the Brick-backed shelter and one of its designs up close",
    );
    // (one design, two placements: not one thing from six sides)
    expect(lookWords([...closeUp("close:shelter_west"), ...closeUp("close:shelter_east")], plan)).toBe(
      "Claude looked at the Brick-backed shelter up close",
    );
    expect(
      lookWords(
        ["The whole map from the south-west", ...closeUp("design:shelter"), "Inside shelter_east: x"],
        plan,
      ),
    ).toBe("Claude looked at the map in 3D: the whole map and the Brick-backed shelter up close");
  });

  it("a caption it does not know, or a part without a name, is never shown", () => {
    for (const caption of [
      "orbit:wheel_2 at 40° (boxes: 3)",
      "wall.cave_rock from the north (the side most of it shows from)",
      "Inside wall.wall, on Landing, below decks: roofs and everything above hidden",
      "",
    ])
      expect(lookWords([caption], plan)).toBe("Claude looked at the map in 3D");
  });
});

describe("a saved chat", () => {
  it("reads right: the close-up by its design's name, the brief by the words of its fields", () => {
    const at = { turnId: "t1", createdAt: "2026-12-20T10:00:00.000Z" };
    const content = picturesContent(
      3,
      {
        ...sheet,
        captions: closeUp("close:wheel", "Abandoned ferris wheel: ").map((c, i) => `${String(i + 1)}. ${c}`),
      },
      "asked",
    );
    useChat.getState().hydrate(
      [
        { type: "user", id: "u1", ...at, text: "A fair" },
        {
          type: "assistant",
          id: "a1",
          ...at,
          stopReason: "tool_calls",
          parts: [
            {
              type: "tool_call",
              callId: "b1",
              name: "update_brief",
              input: { set: { tone: "x", old_field: "y" } },
            },
            { type: "tool_call", callId: "v1", name: "view_build_3d", input: {} },
          ],
        },
        { type: "tool_results", id: "r1", ...at, results: [result(content)] },
      ] as never,
      {},
      sel,
      null,
    );
    render(<Thread />);
    expect(screen.getByText("Brief updated: Tone")).toBeTruthy();
    expect(document.querySelector(".look3d__line")?.textContent).toBe(
      "Claude looked at the Abandoned ferris wheel up close, from three sides. Show picture",
    );
    expect(document.querySelector(".thread")?.textContent).not.toMatch(/close:|old_field|Measured/);
  });
});
