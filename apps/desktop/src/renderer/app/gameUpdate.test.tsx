/**
 * What the GM sees after a TaleSpire update, with nothing asked: a toast says how many pieces came and that they are
 * being measured, Settings › TaleSpire & assets follows the measuring, and a second toast says when it is done.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import type { CatalogChangeReport } from "@slabyrinth/core/contracts/compiler";
import { agentSettings } from "../../shared/agentSettings";
import { setBridge } from "../bridge/client";
import { createFakeBridge } from "../bridge/fake/fakeBridge";
import { MEASURED_MESSAGE, measuringMessage } from "../bridge/fake/handlers/view3d";
import { SettingsModal } from "../features/settings/SettingsModal";
import { useApp } from "../stores/app";
import { useSettings } from "../stores/settings";
import { subscribeEvents } from "./boot";

let fake: ReturnType<typeof createFakeBridge>;
const updated = (o: Partial<CatalogChangeReport>): void => {
  fake.emit("catalog:changed", {
    previousGeneratedAt: "2026-12-01T00:00:00.000Z",
    sourceUsed: {},
    added: 0,
    removed: [],
    newlyDeprecated: [],
    geometryChanged: [],
    affectedPaletteRoles: [],
    ...o,
  });
};
const toasts = (): string[] => useApp.getState().toasts.map((t) => `${t.lead} ${t.body ?? ""}`);

beforeEach(async () => {
  fake = createFakeBridge({ speed: 0 });
  setBridge(fake);
  useApp.setState({ toasts: [] });
  await useSettings.getState().load();
  subscribeEvents();
});
afterEach(() => {
  useApp.setState({ toasts: [], settingsOpen: null });
});

describe("after a TaleSpire update", () => {
  it("a toast counts the new pieces and says they are measured in the background, only with 3D on", async () => {
    updated({ added: 41 });
    updated({ added: 1 });
    updated({ removed: [{ uuid: "u", name: "Old Crate" }] });
    const settings = useSettings.getState().settings;
    if (!settings) throw new Error("no settings");
    await useSettings.getState().update({ agent: { ...agentSettings(settings), view3d: false } });
    updated({ added: 41 });
    // (the toasts on the screen are the last three)
    expect(toasts()).toEqual([
      "TaleSpire was updated: 1 piece added. Slabyrinth measures the new ones in the background.",
      "TaleSpire was updated: 1 piece removed. The asset library is up to date.",
      "TaleSpire was updated: 41 pieces added. The asset library is up to date.",
    ]);
  });

  it("Settings follows the measuring, and a toast says when it is done", async () => {
    useApp.setState({ settingsOpen: "talespire" });
    render(<SettingsModal />);
    const line = await screen.findByTestId("pieces-status");
    const step = { phase: "reading", unit: 2, units: 3 } as const;
    fake.measure(step);
    await waitFor(() => {
      expect(line).toHaveTextContent(measuringMessage(step));
    });
    expect(toasts()).toEqual([]);
    fake.measure(null);
    await waitFor(() => {
      expect(line).toHaveTextContent(MEASURED_MESSAGE);
    });
    expect(toasts()).toEqual([MEASURED_MESSAGE]);
  });
});
