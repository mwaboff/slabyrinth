import type { IpcEvents } from "../../shared/ipc";

/** Main → renderer event sink (webContents.send on the app window; a recorder in tests). */
export type EmitEvent = <C extends keyof IpcEvents>(channel: C, payload: IpcEvents[C]) => void;

/** `also`: a window that is there (tests that run main and the renderer together). */
export function recordingEmitter(also?: EmitEvent): EmitEvent & {
  events: Array<{ channel: keyof IpcEvents; payload: unknown }>;
} {
  const events: Array<{ channel: keyof IpcEvents; payload: unknown }> = [];
  const fn = ((channel, payload) => {
    events.push({ channel, payload });
    also?.(channel, payload);
  }) as EmitEvent;
  return Object.assign(fn, { events });
}
