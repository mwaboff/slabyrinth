/**
 * The side panel of the map (room key, History): below 1500 px the room key starts as a rail, and what lives in the
 * panel must still open from the toolbar and the selection bar (History and Edit notes did nothing there).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { useMap } from "./map";

const map = () => useMap.getState();

beforeEach(() => {
  map().reset();
});

describe("the map's side panel", () => {
  it("History opens the panel when the room key is a rail, and closing it puts the rail back", () => {
    map().toggleKey(false);
    expect(map().keyCollapsed).toBe(true);
    map().setHistory(true);
    expect(map()).toMatchObject({ historyOpen: true, keyCollapsed: false });
    map().setHistory(false);
    expect(map()).toMatchObject({ historyOpen: false, keyCollapsed: true });
  });

  it("History over an open room key leaves the room key open afterwards", () => {
    map().setHistory(true);
    map().setHistory(false);
    expect(map()).toMatchObject({ historyOpen: false, keyCollapsed: false });
  });

  it("collapsing the panel closes History with it", () => {
    map().setHistory(true);
    map().toggleKey(false);
    expect(map()).toMatchObject({ historyOpen: false, keyCollapsed: true });
    // and the rail stays a rail the next time History closes
    map().setHistory(true);
    map().setHistory(false);
    expect(map().keyCollapsed).toBe(true);
  });

  it("Edit notes shows the room key, from a rail or from behind History", () => {
    map().toggleKey(false);
    map().editRoom("hall");
    expect(map()).toMatchObject({ editRoomId: "hall", keyCollapsed: false, historyOpen: false });
    map().editRoom(null);
    map().setHistory(true);
    map().editRoom("hall");
    expect(map()).toMatchObject({ editRoomId: "hall", keyCollapsed: false, historyOpen: false });
  });

  it("ending an edit changes nothing about the panel", () => {
    map().toggleKey(false);
    map().editRoom(null);
    expect(map().keyCollapsed).toBe(true);
  });
});
