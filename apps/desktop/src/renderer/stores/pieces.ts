/**
 * The 3D piece cache as main last described it (`meshes:info`): the chat's measuring line and Settings read it here.
 * Main pushes `meshes:status` at each step of a reading or measuring pass; the store asks for main's sentence once per
 * burst of pushes (and after a settings change), never two reads at once, and says with a toast how a measuring pass
 * ended.
 */
import { create } from "zustand";
import type { MeshCacheInfo } from "../../shared/ipc";
import { on, tryCall } from "../bridge/client";
import { measuringLine } from "../features/chat/measuring";
import { useApp } from "./app";

/** Pushes this close together are one read of `meshes:info`. */
export const PIECES_COALESCE_MS = 250;

/** `info` is null until main has answered, and while it can't. */
export const usePieces = create<{ info: MeshCacheInfo | null }>(() => ({ info: null }));

/** Follows main from now on (once per window, app/boot.ts); returns how to stop. */
export function followPieces(): () => void {
  let alive = true;
  let reading = false;
  let again = false;
  // read through a function: `again` changes while a read waits, which flow narrowing can't see
  const pending = (): boolean => again;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** A measuring pass was seen, and its end not yet said. */
  let measuring = false;
  const heard = (info: MeshCacheInfo | null): void => {
    usePieces.setState({ info });
    if (measuringLine(info) !== null) measuring = true;
    else if (measuring && info?.state !== "reading") {
      measuring = false;
      // main's first sentence says what happened, its second what it means (nothing when 3D was turned off meanwhile)
      const [lead, body] = info?.state === "ready" ? info.message.split(/(?<=\.) /) : [];
      const failed = lead?.startsWith("Couldn't") === true;
      if (lead !== undefined && body !== undefined)
        useApp.getState().toast({ lead, body, ...(failed ? { tone: "warn" } : {}) });
    }
  };
  const read = async (): Promise<void> => {
    if (reading) {
      // a push during a read: one more read when it ends, for all of them
      again = true;
      return;
    }
    reading = true;
    try {
      do {
        again = false;
        let info: MeshCacheInfo | null = null;
        try {
          const r = await tryCall("meshes:info", undefined);
          if (r.ok) info = r.value;
        } catch {
          info = null;
        }
        if (!alive) return;
        heard(info);
      } while (pending());
    } finally {
      reading = false;
    }
  };
  const pushed = (): void => {
    timer ??= setTimeout(() => {
      timer = null;
      void read();
    }, PIECES_COALESCE_MS);
  };
  // (3D turned on or off, another TaleSpire folder: main says something else from now on)
  const offs = [on("meshes:status", pushed), on("settings:changed", pushed)];
  // a pass may already be running when the window opens
  void read();
  return () => {
    alive = false;
    for (const off of offs) off();
    if (timer !== null) clearTimeout(timer);
  };
}
