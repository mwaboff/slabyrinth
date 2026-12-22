import { useApp } from "../stores/app";
import { useSettings } from "../stores/settings";

/** TaleSpire isn't on this PC (as far as Slabyrinth can see): the status bar's asset item says so, in its one place. */
export const useTsNotFound = (): boolean => useSettings((s) => s.catalog?.state === "no_install");

/**
 * Is the "TaleSpire wasn't found" banner on screen? Other surfaces ask so they need not say it again: one notice with
 * the way out, not the same news in every corner of the window. First-run setup says it too, so its "Continue without
 * it" answers the banner as well (dismissTsBanner).
 */
export function useTsBannerShown(): boolean {
  const route = useApp((s) => s.route);
  const missing = useApp((s) => s.banners.tsMissing);
  const dismissed = useApp((s) => s.tsBannerDismissed);
  const suppressed = useSettings((s) => s.settings?.suppressAssetWarning === true);
  return route !== "setup" && route !== "boot" && missing && !dismissed && !suppressed;
}
