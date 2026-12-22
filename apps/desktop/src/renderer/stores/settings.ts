/** settingsStore + catalogStore (architecture §6.3): settings, providers, models, key status, asset library. */
import { create } from "zustand";
import type { IpcRequests } from "../../shared/ipc";
import type { AppSettings } from "../../shared/project";
import { applySettingsPatch, type SettingsUpdate } from "../../shared/settingsPatch";
import type { ModelDescriptor, ProviderInfo } from "../../main/agent/provider/types";
import { call } from "../bridge/client";

export type CatalogStatus = IpcRequests["catalog:status"]["res"];
type SecretRow = IpcRequests["secrets:status"]["res"][string] & { hint?: string | null };

interface SettingsState {
  settings: AppSettings | null;
  providers: Array<ProviderInfo & { enabled: boolean }>;
  models: ModelDescriptor[];
  secrets: Record<string, SecretRow>;
  catalog: CatalogStatus | null;
  catalogBusy: boolean;
  load: () => Promise<void>;
  /** Only what changed: a field the request schema refuses (main-owned, or spread from `settings`) does not compile. */
  update: (patch: SettingsUpdate) => Promise<void>;
  apply: (s: AppSettings) => void;
  refreshSecrets: () => Promise<void>;
  refreshCatalog: () => Promise<void>;
  setCatalogBusy: (b: boolean) => void;
  refreshModels: (refresh?: boolean) => Promise<void>;
}

export const useSettings = create<SettingsState>((set, get) => ({
  settings: null,
  providers: [],
  models: [],
  secrets: {},
  catalog: null,
  catalogBusy: false,
  load: async () => {
    const [settings, providers, secrets, catalog] = await Promise.all([
      call("settings:get", undefined),
      call("providers:list", undefined),
      call("secrets:status", undefined),
      call("catalog:status", undefined),
    ]);
    set({ settings, providers, secrets, catalog });
    await get().refreshModels();
  },
  refreshModels: async (refresh) => {
    const providerId = get().settings?.defaultSelection.providerId ?? "anthropic";
    const models = await call("models:list", refresh === true ? { providerId, refresh } : { providerId });
    set({ models });
  },
  update: async (patch) => {
    const cur = get().settings;
    if (cur) set({ settings: applySettingsPatch(cur, patch) }); // optimistic, merged as main merges it
    // The contract types the request as Partial<AppSettings> (shallow); main takes the nested patch the request schema
    // describes (shared/schemas/ipc.ts, the one declared difference), which is what SettingsUpdate is.
    try {
      const settings = await call(
        "settings:update",
        patch as unknown as IpcRequests["settings:update"]["req"],
      );
      set({ settings });
    } catch (e) {
      // refused, or not written: what main has is what holds
      set({ settings: await call("settings:get", undefined) });
      throw e;
    }
  },
  apply: (settings) => {
    set({ settings });
  },
  refreshSecrets: async () => {
    set({ secrets: await call("secrets:status", undefined) });
  },
  refreshCatalog: async () => {
    set({ catalog: await call("catalog:status", undefined) });
  },
  setCatalogBusy: (catalogBusy) => {
    set({ catalogBusy });
  },
}));

/** Short model name for pills and meta lines: "Opus 5.5" → "Opus". */
export function shortModelName(modelId: string, models: readonly ModelDescriptor[]): string {
  const d = models.find((m) => m.modelId === modelId);
  const name = d?.displayName ?? modelId.replace(/^claude-/, "");
  // Models outside the curated list (no guidance) keep their version so two of one family stay distinguishable.
  const keepVersion = d !== undefined && d.guidance === undefined;
  return name
    .replace(/^Claude\s+/i, "")
    .replace(keepVersion ? /$^/ : /\s+[\d.]+$/, "")
    .replace(/^\w/, (c) => c.toUpperCase());
}

export const EFFORT_LABEL: Record<string, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "xHigh",
  max: "Max",
};

export const EFFORT_NOTE: Record<string, string> = {
  low: "Fastest and cheapest. Fine for small tweaks and chat.",
  medium: "Good for most edits.",
  high: "Worth it for a first plan or a big multi-level change.",
  xhigh: "Slower. For large, intricate maps.",
  max: "Slowest and most expensive. Use when nothing else gets it right.",
};
