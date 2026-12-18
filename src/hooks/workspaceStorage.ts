import {
  DEFAULT_MOUSE_CONFIG,
  DEFAULT_PROFILES,
  MAX_PROFILES,
  MAX_TEXT_LENGTH,
} from '../protocol/constants';
import { parseProfileConfig } from '../protocol/profileConfig';
import type { MouseConfig, MouseProfile } from '../types/mouse';

export const WORKSPACE_STORAGE_KEY = 'eweadn-m9-web:workspace:v2';
export const LEGACY_CONFIG_KEY = 'eweadn-m9-web:config:v1';
export const WORKSPACE_PERSIST_DEBOUNCE_MS = 300;

export interface StoredWorkspace {
  activeProfileId: string;
  autoApplyEnabled: boolean;
  profiles: MouseProfile[];
}

export interface LoadedWorkspace {
  workspace: StoredWorkspace;
  needsPersist: boolean;
}

export interface WorkspacePersister {
  schedule: () => void;
  flush: () => void;
  markDirty: () => void;
  dispose: () => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function tryNormalizeStoredConfig(raw: unknown): { config: MouseConfig; fellBack: boolean } {
  if (!isRecord(raw)) {
    return { config: structuredClone(DEFAULT_MOUSE_CONFIG), fellBack: true };
  }
  const candidate = Object.hasOwn(raw, 'dpiStages')
    ? raw
    : { ...raw, dpiStages: structuredClone(DEFAULT_MOUSE_CONFIG.dpiStages) };
  try {
    return { config: parseProfileConfig(candidate), fellBack: false };
  } catch {
    return { config: structuredClone(DEFAULT_MOUSE_CONFIG), fellBack: true };
  }
}

function isUneditedLegacyPreset(profile: MouseProfile): boolean {
  const baseline = structuredClone(DEFAULT_MOUSE_CONFIG);
  baseline.dpiStages[5].dpi = 5000;
  switch (profile.id) {
    case 'profile-desktop':
      if (profile.name !== 'Desktop') return false;
      break;
    case 'profile-fps':
      if (profile.name !== 'FPS Esports') return false;
      Object.assign(baseline, { pollingRateHz: 4000, rippleControl: false, keyDebounceMs: 2, sleepMinutes: 5 });
      break;
    case 'profile-work':
      if (profile.name !== 'Work & Edit') return false;
      Object.assign(baseline, {
        activeDpiStage: 2,
        pollingRateHz: 1000,
        rippleControl: false,
        keyDebounceMs: 4,
        lightOffMinutes: 5,
        sleepMinutes: 15,
      });
      break;
    default:
      return false;
  }
  return JSON.stringify(profile.config) === JSON.stringify(parseProfileConfig(baseline));
}

export function deduplicateProfiles(profiles: MouseProfile[]): MouseProfile[] {
  const seen = new Set<string>();
  return profiles.map((profile) => {
    let id = profile.id;
    if (seen.has(id)) {
      let suffix = 2;
      while (seen.has(`${profile.id}-${suffix}`)) {
        suffix++;
      }
      id = `${profile.id}-${suffix}`;
    }
    seen.add(id);
    return id === profile.id ? profile : { ...profile, id };
  });
}

export function getActiveProfile(workspace: StoredWorkspace): MouseProfile {
  return workspace.profiles.find((p) => p.id === workspace.activeProfileId) ?? workspace.profiles[0];
}

export function withActiveConfig(workspace: StoredWorkspace, config: MouseConfig): StoredWorkspace {
  return {
    ...workspace,
    profiles: workspace.profiles.map((p) => (p.id === workspace.activeProfileId ? { ...p, config } : p)),
  };
}

function createDefaultWorkspace(): StoredWorkspace {
  const fresh = structuredClone(DEFAULT_PROFILES);
  return {
    activeProfileId: fresh[0].id,
    autoApplyEnabled: false,
    profiles: fresh,
  };
}

export function loadStoredWorkspace(): LoadedWorkspace {
  const storage = getStorage();
  if (!storage) {
    return { workspace: createDefaultWorkspace(), needsPersist: false };
  }

  try {
    const raw = storage.getItem(WORKSPACE_STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed) && Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
        const rawProfiles = parsed.profiles.length > MAX_PROFILES
          ? parsed.profiles.slice(0, MAX_PROFILES)
          : parsed.profiles;

        const legacyStages = rawProfiles.some((profile) =>
          isRecord(profile) &&
          isRecord(profile.config) &&
          Array.isArray(profile.config.dpiStages) &&
          profile.config.dpiStages.length === 8
        );

        let hadFallback = false;
        const storedProfiles: MouseProfile[] = rawProfiles.map((entry, idx) => {
          const p = isRecord(entry) ? entry : null;
          const id = typeof p?.id === 'string' && p.id.trim().length > 0
            ? p.id.slice(0, MAX_TEXT_LENGTH)
            : `profile-${idx}`;
          const name = typeof p?.name === 'string' && p.name.trim().length > 0
            ? p.name.trim().slice(0, MAX_TEXT_LENGTH)
            : `Profile ${idx + 1}`;
          const normalized = tryNormalizeStoredConfig(p?.config);
          if (normalized.fellBack) hadFallback = true;
          return { id, name, config: normalized.config };
        });

        const migrated = legacyStages
          ? [
              ...structuredClone(DEFAULT_PROFILES),
              ...storedProfiles.filter((profile, index) => {
                const rawEntry = rawProfiles[index];
                const original = isRecord(rawEntry) && isRecord(rawEntry.config) ? rawEntry.config : null;
                const usedExtraStage = Boolean(
                  original && (
                    (typeof original.activeDpiStage === 'number' && original.activeDpiStage >= 6) ||
                    (Array.isArray(original.dpiStages) &&
                      original.dpiStages.slice(6).some((stage) => isRecord(stage) && stage.enabled === true))
                  )
                );
                return !profile.id.startsWith('preset-') && (usedExtraStage || !isUneditedLegacyPreset(profile));
              }),
            ]
          : storedProfiles;

        const bounded = migrated.length > MAX_PROFILES ? migrated.slice(0, MAX_PROFILES) : migrated;
        const profiles = deduplicateProfiles(bounded);
        const activeId = typeof parsed.activeProfileId === 'string' &&
            profiles.some((p) => p.id === parsed.activeProfileId)
          ? parsed.activeProfileId
          : profiles[0].id;

        return {
          workspace: {
            activeProfileId: activeId,
            autoApplyEnabled: parsed.autoApplyEnabled === true,
            profiles,
          },
          needsPersist: legacyStages && !hadFallback,
        };
      }
    }

    const legacy = storage.getItem(LEGACY_CONFIG_KEY);
    if (legacy) {
      const normalized = tryNormalizeStoredConfig(JSON.parse(legacy) as unknown);
      const profiles = structuredClone(DEFAULT_PROFILES);
      profiles[0].config = normalized.config;
      return {
        workspace: {
          activeProfileId: profiles[0].id,
          autoApplyEnabled: false,
          profiles,
        },
        needsPersist: !normalized.fellBack,
      };
    }
  } catch {
    // Fall through to clean defaults without overwriting storage
  }

  return { workspace: createDefaultWorkspace(), needsPersist: false };
}

export function createWorkspacePersister(
  getWorkspace: () => StoredWorkspace,
  debounceMs = WORKSPACE_PERSIST_DEBOUNCE_MS
): WorkspacePersister {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let dirty = false;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const writeNow = () => {
    clearTimer();
    if (!dirty) return;
    dirty = false;
    try {
      getStorage()?.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(getWorkspace()));
    } catch {
      // Ignore storage quota or restricted storage errors
    }
  };

  return {
    markDirty() {
      dirty = true;
    },
    schedule() {
      dirty = true;
      clearTimer();
      timer = setTimeout(writeNow, debounceMs);
    },
    flush() {
      writeNow();
    },
    dispose() {
      clearTimer();
      dirty = false;
    },
  };
}
