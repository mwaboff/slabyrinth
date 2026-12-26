import { describe, expect, it } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { SlabyrinthApi } from "../../../shared/ipc";
import type { AppSettings } from "../../../shared/project";
import { agentSettings } from "../../../shared/agentSettings";
import { bridge, setBridge } from "../../bridge/client";
import { createFakeBridge } from "../../bridge/fake/fakeBridge";
import { ConfirmDialog } from "../../app/ConfirmDialog";
import { useApp } from "../../stores/app";
import { useSettings } from "../../stores/settings";
import { SettingsModal, THIRD_PARTY_NOTICES_URL } from "./SettingsModal";

/**
 * The settings controls against the fake main, which parses every request with main's own schemas: a control that
 * sends a field main refuses (0.3.0 spread the stored `talespire` group, with the main-owned installPath and
 * lastScanAt, into every change) leaves the setting unchanged here as it did in the app.
 */
describe("Settings controls save through main's request schema", () => {
  async function saved(): Promise<AppSettings> {
    const r = await bridge().invoke("settings:get", undefined);
    if (!r.ok) throw new Error(r.error.message);
    return r.value;
  }

  it("TaleSpire ▸ alignment pillars and level layout stick, and main-owned fields stay", async () => {
    setBridge(createFakeBridge({ speed: 0 }));
    await useSettings.getState().load();
    const before = await saved();
    expect(before.talespire).toMatchObject({ alignmentMarkers: false, levelLayout: "stacked" });
    useApp.setState({ settingsOpen: "talespire" });
    render(<SettingsModal />);
    await userEvent.click(
      screen.getByRole("checkbox", { name: /Add alignment pillars to single-slab builds/ }),
    );
    await waitFor(async () => {
      expect((await saved()).talespire.alignmentMarkers).toBe(true);
    });
    await userEvent.click(screen.getByRole("radio", { name: "Side by side" }));
    await waitFor(async () => {
      expect((await saved()).talespire.levelLayout).toBe("side_by_side");
    });
    const after = await saved();
    expect(after.talespire.installPath).toBe(before.talespire.installPath);
    expect(after.talespire.lastScanAt).toBe(before.talespire.lastScanAt);
    expect(useSettings.getState().settings?.talespire).toEqual(after.talespire);
  });

  it("Spending warnings and the projects folder go through as single fields", async () => {
    setBridge(createFakeBridge({ speed: 0 }));
    await useSettings.getState().load();
    const before = await saved();
    await useSettings.getState().update({ spending: { perActionWarnUsd: 3 } });
    await useSettings.getState().update({ projects: { folder: "D:\\Maps" } });
    const after = await saved();
    expect(after.spending).toEqual({ ...before.spending, perActionWarnUsd: 3 });
    expect(after.projects).toEqual({ ...before.projects, folder: "D:\\Maps" });
  });

  it("AI ▸ Remove takes the key away only after a second click", async () => {
    setBridge(createFakeBridge({ speed: 0 }));
    await useSettings.getState().load();
    useApp.setState({ settingsOpen: "ai" });
    render(
      <>
        <SettingsModal />
        <ConfirmDialog />
      </>,
    );
    const hasKey = async (): Promise<boolean | undefined> => {
      const r = await bridge().invoke("secrets:status", undefined);
      return r.ok ? r.value["anthropic"].hasKey : undefined;
    };
    const ask = async (): Promise<HTMLElement> => {
      await userEvent.click(screen.getByRole("button", { name: "Remove" }));
      return screen.getByRole("alertdialog", { name: "Remove your key from this computer?" });
    };
    const first = await ask();
    expect(first).toHaveTextContent("You'll need to paste it again to keep mapping.");
    await userEvent.click(within(first).getByRole("button", { name: "Keep it" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(await hasKey()).toBe(true);

    await userEvent.click(within(await ask()).getByRole("button", { name: "Remove key" }));
    await waitFor(async () => {
      expect(await hasKey()).toBe(false);
    });
    expect(await screen.findByText("Not set up")).toBeInTheDocument();
  });

  it("AI ▸ a check that answers after its key was removed says nothing about the next key", async () => {
    const fake = createFakeBridge({ speed: 0 });
    const answers: Array<(value: unknown) => void> = [];
    setBridge({
      ...fake,
      invoke: (channel: string, req: unknown) =>
        channel === "providers:check"
          ? new Promise((resolve) => answers.push(resolve))
          : (fake.invoke as (c: string, r: unknown) => Promise<unknown>)(channel, req),
    } as unknown as SlabyrinthApi);
    await useSettings.getState().load();
    useApp.setState({ settingsOpen: "ai" });
    render(<SettingsModal />);
    const setKey = (hasKey: boolean): void => {
      act(() => {
        useSettings.setState(({ secrets }) => ({
          secrets: { ...secrets, anthropic: { ...secrets["anthropic"], hasKey } },
        }));
      });
    };
    const answer = async (i: number, message: string): Promise<void> => {
      await act(async () => {
        answers[i]?.({ ok: true, value: { ok: false, error: { message } } });
        await Promise.resolve();
      });
    };
    setKey(false);
    await answer(0, "The old key was refused.");
    setKey(true);
    expect(answers).toHaveLength(2);
    expect(screen.queryByText("The old key was refused.")).toBeNull();
    await answer(1, "The new key was refused.");
    expect(await screen.findByText("The new key was refused.")).toBeInTheDocument();
  });

  it("AI ▸ Map changes per message sticks, and the rest of the group stays", async () => {
    setBridge(createFakeBridge({ speed: 0 }));
    await useSettings.getState().load();
    const before = await saved();
    expect(before.agent?.maxRevisionsPerTurn).toBe(4);
    useApp.setState({ settingsOpen: "ai" });
    render(<SettingsModal />);
    const field = screen.getByRole("combobox", { name: "Map changes per message" });
    expect(field).toHaveValue("4");
    expect(screen.getByText(/for each message you send, then asks you before going on/)).toBeInTheDocument();
    // the help says what the sentence does not
    expect(screen.getByText("Every change is kept, whether you go on or stop there.")).toBeInTheDocument();
    // the range is the schema's: 1 to 20
    const options = within(field)
      .getAllByRole("option")
      .map((o) => o.textContent);
    expect(options[0]).toBe("1");
    expect(options.at(-1)).toBe("20");
    await userEvent.selectOptions(field, "7");
    await waitFor(async () => {
      expect((await saved()).agent?.maxRevisionsPerTurn).toBe(7);
    });
    const after = await saved();
    expect(after.agent).toEqual({ ...before.agent, maxRevisionsPerTurn: 7 });
    expect(useSettings.getState().settings?.agent).toEqual(after.agent);
  });

  it("AI ▸ 3D view: on/off and pictures per message save as single fields, the rest of the group stays", async () => {
    setBridge(createFakeBridge({ speed: 0 }));
    await useSettings.getState().load();
    const before = await saved();
    expect(before.agent).toMatchObject({ view3d: true, maxPicturesPerTurn: 6 });
    useApp.setState({ settingsOpen: "ai" });
    render(<SettingsModal />);
    // no price quoted
    expect(screen.getByText(/adds a little to what a message costs/).textContent).not.toMatch(/[$\d]/);
    const pictures = screen.getByRole("combobox", { name: "3D pictures per message" });
    expect(pictures).toHaveValue("6");
    const options = within(pictures)
      .getAllByRole("option")
      .map((o) => o.textContent);
    expect([options[0], options.at(-1)]).toEqual(["0", "12"]);
    await userEvent.selectOptions(pictures, "2");
    await waitFor(async () => {
      expect((await saved()).agent?.maxPicturesPerTurn).toBe(2);
    });
    // one switch, both of its effects in its words: the 3D tab's shapes and Claude's 3D pictures
    const look = screen.getByRole("checkbox", { name: /Use TaleSpire's 3D pieces/ });
    expect(look).toHaveAccessibleName(
      /3D tab shows each piece's real shape.*Claude can look at the map in 3D/,
    );
    expect(look).toBeChecked();
    await userEvent.click(look);
    await waitFor(async () => {
      expect((await saved()).agent?.view3d).toBe(false);
    });
    expect(await saved()).toMatchObject({ agent: { ...before.agent, maxPicturesPerTurn: 2, view3d: false } });
    expect(screen.getByRole("combobox", { name: "3D pictures per message" })).toBeDisabled();
  });

  it("AI ▸ 3D detail: Automatic until chosen; a choice saves as one field and says what it draws", async () => {
    setBridge(createFakeBridge({ speed: 0 }));
    await useSettings.getState().load();
    const before = await saved();
    expect(before.ui.view3dDetail).toBeUndefined();
    useApp.setState({ settingsOpen: "ai" });
    render(<SettingsModal />);
    const group = screen.getByRole("radiogroup", { name: "3D detail" });
    expect(within(group).getByRole("radio", { checked: true })).toHaveTextContent("Automatic");
    expect(screen.getByText(/If turning a map gets slow, it draws less by itself/)).toBeInTheDocument();
    for (const [name, id, says] of [
      ["Low", "low", /plain coloured blocks far away\. For weaker graphics cards/],
      ["Medium", "medium", /lighter copies of them far away/],
      ["High", "high", /in its real shape, near and far/],
      ["Automatic", "auto", /draws smoothly/],
    ] as const) {
      await userEvent.click(within(group).getByRole("radio", { name }));
      await waitFor(async () => {
        expect((await saved()).ui).toEqual({ ...before.ui, view3dDetail: id });
      });
      expect(within(group).getByRole("radio", { checked: true })).toHaveTextContent(name);
      expect(screen.getByText(says)).toBeInTheDocument();
    }
    expect((await saved()).agent).toEqual(before.agent);
  });

  it("AI ▸ the generator-8 limits: Automatic shows what it derives; a value sticks; Automatic again unsets it", async () => {
    setBridge(createFakeBridge({ speed: 0 }));
    await useSettings.getState().load();
    useApp.setState({ settingsOpen: "ai" });
    render(<SettingsModal />);
    const built = screen.getByRole("combobox", { name: "Changes to built pieces per message" });
    const closeUps = screen.getByRole("combobox", { name: "Close-ups per message" });
    const steps = screen.getByRole("combobox", { name: "Steps per message" });
    const first = (field: HTMLElement): string | null =>
      within(field).getAllByRole("option")[0]?.textContent ?? null;
    expect([first(built), first(closeUps), first(steps)]).toEqual([
      "Automatic (16)",
      "Automatic (12)",
      "Automatic (60)",
    ]);
    // the ranges are the schema's
    expect(within(built).getAllByRole("option").at(-1)?.textContent).toBe("40");
    expect(within(steps).getAllByRole("option")[1]?.textContent).toBe("24");
    expect(screen.getByText(/Automatic is 4 for each map change, at most 16\./)).toBeInTheDocument();
    await userEvent.selectOptions(steps, "30");
    await waitFor(async () => {
      expect((await saved()).agent?.maxStepsPerTurn).toBe(30);
    });
    // the derived value follows the GM's other settings while unset
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Map changes per message" }), "2");
    await waitFor(() => {
      expect(first(built)).toBe("Automatic (8)");
    });
    await userEvent.selectOptions(steps, "automatic");
    await waitFor(async () => {
      expect((await saved()).agent?.maxStepsPerTurn).toBeUndefined();
    });
    expect((await saved()).agent).toMatchObject({
      maxRevisionsPerTurn: 2,
      view3d: true,
      maxPicturesPerTurn: 6,
    });
    // close-ups are off while Claude may take no 3D pictures
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "3D pictures per message" }), "0");
    await waitFor(() => {
      expect(closeUps).toBeDisabled();
    });
  });

  it("AI ▸ Advanced: closed at first, with the two limits nobody needs and Claude's reasoning", async () => {
    setBridge(createFakeBridge({ speed: 0 }));
    await useSettings.getState().load();
    useApp.setState({ settingsOpen: "ai" });
    render(<SettingsModal />);
    const part = screen.getByText("Advanced").closest("details") as HTMLElement;
    expect(part).not.toHaveAttribute("open");
    await userEvent.click(screen.getByText("Advanced"));
    expect(part).toHaveAttribute("open");
    expect(
      within(part)
        .getAllByRole("combobox")
        .map((c) => c.getAttribute("aria-label")),
    ).toEqual(["Close-ups per message", "Steps per message"]);
    const reasoning = within(part).getByRole("checkbox", { name: /^Show Claude's reasoning/ });
    expect(reasoning).not.toBeChecked();
    await userEvent.click(reasoning);
    await waitFor(async () => {
      expect((await saved()).showReasoning).toBe(true);
    });
    expect(reasoning).toBeChecked();
  });

  it("the agent group has no main-owned field: a patch spread from the stored group is saved", async () => {
    setBridge(createFakeBridge({ speed: 0 }));
    await useSettings.getState().load();
    const s = useSettings.getState().settings;
    if (!s) throw new Error("settings not loaded");
    await useSettings.getState().update({ agent: { ...agentSettings(s), maxPicturesPerTurn: 2 } });
    expect((await saved()).agent).toEqual({ ...agentSettings(s), maxPicturesPerTurn: 2 });
  });

  it("a patch spread from the stored settings does not compile", () => {
    const s = {
      talespire: { installPath: null, lastScanAt: null, levelLayout: "stacked", alignmentMarkers: false },
    };
    // never called: the point is the compile error under `npm run typecheck`
    const send = (): Promise<void> =>
      // @ts-expect-error installPath and lastScanAt are main-owned: settings:update refuses them
      useSettings.getState().update({ talespire: { ...s.talespire, alignmentMarkers: true } });
    expect(typeof send).toBe("function");
  });
});

describe("Settings ▸ About ▸ Licences", () => {
  it("opens the third-party notices in the repository", async () => {
    const calls: Array<[string, unknown]> = [];
    setBridge({
      invoke: (channel: string, req: unknown) => {
        calls.push([channel, req]);
        const value =
          channel === "app:getInfo"
            ? { version: "0.1.0", platform: "linux", userDataPath: "/data" }
            : undefined;
        return Promise.resolve({ ok: true, value });
      },
      on: () => () => undefined,
      send: () => undefined,
    } as unknown as SlabyrinthApi);
    useApp.setState({ settingsOpen: "about", version: "0.1.0" });
    useSettings.setState({
      settings: {
        defaultSelection: { providerId: "anthropic", modelId: "claude-opus-5-5", effort: "medium" },
        updates: { autoCheck: true },
      } as unknown as AppSettings,
    });
    render(<SettingsModal />);
    expect(screen.getByText(/THIRD-PARTY-NOTICES\.txt in the app's folder/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Third-party notices" }));
    expect(calls).toContainEqual(["shell:openExternal", { url: THIRD_PARTY_NOTICES_URL }]);
    expect(THIRD_PARTY_NOTICES_URL).toMatch(
      /^https:\/\/github\.com\/mwaboff\/slabyrinth\/blob\/main\/apps\/desktop\/third-party\/THIRD-PARTY-NOTICES\.txt$/,
    );
  });
});
