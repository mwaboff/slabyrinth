/**
 * The "3D detail" setting (AppSettings.ui.view3dDetail): how much of a map the 3D tab draws as real shapes. The one
 * list and the one reader, for the settings schema, the settings row and the tab. What each choice draws is the
 * viewer's (renderer/features/view3d/engine/detail.ts).
 */
import type { AppSettings } from "./project";

export type View3dDetail = NonNullable<AppSettings["ui"]["view3dDetail"]>;

export const VIEW3D_DETAILS = ["auto", "high", "medium", "low"] as const satisfies readonly View3dDetail[];

/** The setting; a file written before there was one, and no settings yet, read as Automatic. */
export function view3dDetail(s: Pick<AppSettings, "ui"> | null | undefined): View3dDetail {
  return s?.ui.view3dDetail ?? "auto";
}
