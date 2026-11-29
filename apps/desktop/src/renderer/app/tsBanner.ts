import { useApp } from "../stores/app";
import { useSettings } from "../stores/settings";

/**
 * Is the "TaleSpire wasn't found" banner on screen? Other surfaces ask so they need not say it again: one notice with
 * the way out, not the same news in every corner of the window.
 */
export function useTsBannerShown(): boolean {
  const route = useApp((s) => s.route);
  const missing = useApp((s) => s.banners.tsMissing);
  const dismissed = useApp((s) => s.tsBannerDismissed);
  const suppressed = useSettings((s) => s.settings?.suppressAssetWarning === true);
  return route !== "setup" && route !== "boot" && missing && !dismissed && !suppressed;
}
