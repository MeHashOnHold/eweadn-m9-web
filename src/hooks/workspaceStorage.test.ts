import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MOUSE_CONFIG,
  DEFAULT_PROFILES,
  MAX_PROFILES,
} from '../protocol/constants';
import type { MouseConfig, MouseProfile } from '../types/mouse';
import {
  createWorkspacePersister,
  deduplicateProfiles,
  LEGACY_CONFIG_KEY,
  loadStoredWorkspace,
  WORKSPACE_PERSIST_DEBOUNCE_MS,
  WORKSPACE_STORAGE_KEY,
  type StoredWorkspace,
} from './workspaceStorage';

function createMemoryStorage() {
  const store = new Map<string, string>();
  const setItem = vi.fn((key: string, value: string) => {
    store.set(key, value);
  });
  const getItem = vi.fn((key: string) => store.get(key) ?? null);
  const removeItem = vi.fn((key: string) => {
    store.delete(key);
  });
  const clear = vi.fn(() => {
    store.clear();
  });
  const storage: Storage = {
    get length() {
      return store.size;
    },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    getItem,
    setItem,
    removeItem,
    clear,
  };
  return { storage, store, getItem, setItem };
}

function make8StageConfig(overrides: Partial<MouseConfig> = {}): MouseConfig {
  const cfg = structuredClone(DEFAULT_MOUSE_CONFIG);
  cfg.dpiStages[5].dpi = 5000;
  cfg.dpiStages.push(
    { id: 6, enabled: false, dpi: 9000, color: '#ffffff' },
    { id: 7, enabled: false, dpi: 12000, color: '#ffffff' }
  );
  return { ...cfg, ...overrides };
}

describe('workspaceStorage', () => {
  let memory: ReturnType<typeof createMemoryStorage>;

  beforeEach(() => {
    memory = createMemoryStorage();
    vi.stubGlobal('localStorage', memory.storage);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('migrates legacy v1 config into v2 workspace with needsPersist = true', () => {
    const legacyConfig = structuredClone(DEFAULT_MOUSE_CONFIG);
    legacyConfig.pollingRateHz = 2000;
    legacyConfig.sleepMinutes = 25;
    memory.store.set(LEGACY_CONFIG_KEY, JSON.stringify(legacyConfig));

    const loaded = loadStoredWorkspace();
    expect(loaded.needsPersist).toBe(true);
    expect(loaded.workspace.profiles).toHaveLength(DEFAULT_PROFILES.length);
    expect(loaded.workspace.activeProfileId).toBe(DEFAULT_PROFILES[0].id);
    expect(loaded.workspace.profiles[0].config.pollingRateHz).toBe(2000);
    expect(loaded.workspace.profiles[0].config.sleepMinutes).toBe(25);
  });

  it('migrates 8-stage profiles to 6-stage, drops unedited legacy presets, preserves custom profiles, and guards non-array dpiStages', () => {
    const uneditedDesktop: MouseProfile = {
      id: 'profile-desktop',
      name: 'Desktop',
      config: make8StageConfig(),
    };
    const editedCustom: MouseProfile = {
      id: 'custom-1',
      name: 'Custom Sniper',
      config: make8StageConfig({ pollingRateHz: 4000, activeDpiStage: 7 }),
    };
    memory.store.set(
      WORKSPACE_STORAGE_KEY,
      JSON.stringify({
        activeProfileId: 'custom-1',
        autoApplyEnabled: true,
        profiles: [uneditedDesktop, editedCustom],
      })
    );

    const loaded = loadStoredWorkspace();
    expect(loaded.needsPersist).toBe(true);
    expect(loaded.workspace.autoApplyEnabled).toBe(true);
    expect(loaded.workspace.activeProfileId).toBe('custom-1');
    expect(loaded.workspace.profiles.map((p) => p.id)).toEqual([
      ...DEFAULT_PROFILES.map((p) => p.id),
      'custom-1',
    ]);
    const custom = loaded.workspace.profiles.find((p) => p.id === 'custom-1')!;
    expect(custom.config.dpiStages).toHaveLength(6);
    expect(custom.config.activeDpiStage).toBe(5);

    // Non-array dpiStages with length 8 (e.g., an 8-char string) must NOT trigger 8-stage migration.
    memory.store.set(
      WORKSPACE_STORAGE_KEY,
      JSON.stringify({
        activeProfileId: 'p1',
        autoApplyEnabled: false,
        profiles: [{ id: 'p1', name: 'Broken', config: { dpiStages: '12345678' } }],
      })
    );
    const nonArray = loadStoredWorkspace();
    expect(nonArray.needsPersist).toBe(false);
    expect(nonArray.workspace.profiles).toHaveLength(1);
    expect(nonArray.workspace.profiles[0].id).toBe('p1');
  });

  it('deduplicates colliding profile IDs deterministically', () => {
    const base = structuredClone(DEFAULT_MOUSE_CONFIG);
    const input: MouseProfile[] = [
      { id: 'dup', name: 'First', config: base },
      { id: 'dup-2', name: 'Existing Suffix', config: base },
      { id: 'dup', name: 'Second', config: base },
      { id: 'dup', name: 'Third', config: base },
    ];
    expect(deduplicateProfiles(input).map((p) => p.id)).toEqual([
      'dup',
      'dup-2',
      'dup-3',
      'dup-4',
    ]);

    memory.store.set(
      WORKSPACE_STORAGE_KEY,
      JSON.stringify({
        activeProfileId: 'dup',
        autoApplyEnabled: false,
        profiles: [
          { id: 'dup', name: 'A', config: base },
          { id: 'dup', name: 'B', config: base },
        ],
      })
    );
    const loaded = loadStoredWorkspace();
    expect(loaded.workspace.profiles.map((p) => p.id)).toEqual(['dup', 'dup-2']);
    expect(loaded.needsPersist).toBe(false);
  });

  it('truncates workspaces exceeding MAX_PROFILES before normalizing', () => {
    const base = structuredClone(DEFAULT_MOUSE_CONFIG);
    const profiles = Array.from({ length: MAX_PROFILES + 12 }, (_, idx) => ({
      id: `p-${idx}`,
      name: `Profile ${idx + 1}`,
      config: base,
    }));
    memory.store.set(
      WORKSPACE_STORAGE_KEY,
      JSON.stringify({
        activeProfileId: `p-${MAX_PROFILES + 5}`,
        autoApplyEnabled: false,
        profiles,
      })
    );

    const loaded = loadStoredWorkspace();
    expect(loaded.workspace.profiles).toHaveLength(MAX_PROFILES);
    expect(loaded.workspace.profiles[0].id).toBe('p-0');
    expect(loaded.workspace.profiles[MAX_PROFILES - 1].id).toBe(`p-${MAX_PROFILES - 1}`);
    expect(loaded.workspace.activeProfileId).toBe('p-0');
    expect(loaded.needsPersist).toBe(false);
  });

  it('recovers non-destructively on parse failures (needsPersist === false)', () => {
    // 1. Corrupt JSON in v2 key.
    memory.store.set(WORKSPACE_STORAGE_KEY, '{corrupt-json');
    const corruptJson = loadStoredWorkspace();
    expect(corruptJson.needsPersist).toBe(false);
    expect(corruptJson.workspace.profiles).toHaveLength(DEFAULT_PROFILES.length);
    expect(memory.store.get(WORKSPACE_STORAGE_KEY)).toBe('{corrupt-json');

    // 2. Valid JSON wrapper with invalid profile config that falls back to defaults.
    const invalidProfilePayload = JSON.stringify({
      activeProfileId: 'broken-1',
      autoApplyEnabled: false,
      profiles: [
        {
          id: 'broken-1',
          name: 'Broken',
          config: { ...structuredClone(DEFAULT_MOUSE_CONFIG), pollingRateHz: 99999 },
        },
      ],
    });
    memory.store.set(WORKSPACE_STORAGE_KEY, invalidProfilePayload);
    const invalidConfig = loadStoredWorkspace();
    expect(invalidConfig.needsPersist).toBe(false);
    expect(invalidConfig.workspace.profiles[0].config.pollingRateHz).toBe(DEFAULT_MOUSE_CONFIG.pollingRateHz);
    expect(memory.store.get(WORKSPACE_STORAGE_KEY)).toBe(invalidProfilePayload);

    // 3. Invalid legacy v1 config.
    memory.store.delete(WORKSPACE_STORAGE_KEY);
    memory.store.set(LEGACY_CONFIG_KEY, JSON.stringify({ pollingRateHz: 99999 }));
    const invalidLegacy = loadStoredWorkspace();
    expect(invalidLegacy.needsPersist).toBe(false);
    expect(memory.setItem).not.toHaveBeenCalled();
  });

  it('coalesces 100 debounced writes into 1 and supports immediate flush()', () => {
    vi.useFakeTimers();

    let current: StoredWorkspace = {
      activeProfileId: DEFAULT_PROFILES[0].id,
      autoApplyEnabled: false,
      profiles: structuredClone(DEFAULT_PROFILES),
    };
    const persister = createWorkspacePersister(() => current);

    // Flush when clean is a no-op.
    persister.flush();
    expect(memory.setItem).not.toHaveBeenCalled();

    // 100 rapid scheduled edits coalesce into a single write after WORKSPACE_PERSIST_DEBOUNCE_MS.
    for (let i = 1; i <= 100; i++) {
      current = {
        ...current,
        profiles: current.profiles.map((p, idx) =>
          idx === 0 ? { ...p, name: `Edit ${i}` } : p
        ),
      };
      persister.schedule();
      if (i < 100) {
        vi.advanceTimersByTime(10);
      }
    }
    expect(memory.setItem).not.toHaveBeenCalled();

    vi.advanceTimersByTime(WORKSPACE_PERSIST_DEBOUNCE_MS - 1);
    expect(memory.setItem).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(memory.setItem).toHaveBeenCalledTimes(1);
    const saved = JSON.parse(memory.store.get(WORKSPACE_STORAGE_KEY)!) as StoredWorkspace;
    expect(saved.profiles[0].name).toBe('Edit 100');

    // Immediate flush cancels a pending debounced write and writes synchronously once.
    current = {
      ...current,
      autoApplyEnabled: true,
    };
    persister.schedule();
    persister.flush();
    expect(memory.setItem).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(WORKSPACE_PERSIST_DEBOUNCE_MS * 2);
    expect(memory.setItem).toHaveBeenCalledTimes(2);
    expect((JSON.parse(memory.store.get(WORKSPACE_STORAGE_KEY)!) as StoredWorkspace).autoApplyEnabled).toBe(true);

    // markDirty + flush writes immediately.
    current = { ...current, autoApplyEnabled: false };
    persister.markDirty();
    persister.flush();
    expect(memory.setItem).toHaveBeenCalledTimes(3);

    // dispose cancels pending timer without writing.
    current = { ...current, autoApplyEnabled: true };
    persister.schedule();
    persister.dispose();
    vi.advanceTimersByTime(WORKSPACE_PERSIST_DEBOUNCE_MS * 2);
    expect(memory.setItem).toHaveBeenCalledTimes(3);
  });
});
