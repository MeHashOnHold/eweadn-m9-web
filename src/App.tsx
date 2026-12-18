import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity, ChevronDown, ChevronLeft, ChevronRight, Edit3, Gauge, Github, GitPullRequest,
  Keyboard, Loader2, Moon, Mouse, Plus, Settings, Sliders, Sun, Trash2, TriangleAlert, Usb,
} from 'lucide-react';
import { ButtonsPanel } from './components/ButtonsPanel';
import { ConnectionSupport, projectUrl } from './components/ConnectionSupport';
import { MacroEditorPanel } from './components/MacroEditorPanel';
import { MousePreview } from './components/MousePreview';
import { DevicePanel, DpiPanel } from './components/PerformancePanel';
import { SettingsModal } from './components/SettingsModal';
import { useWebHidMouse } from './hooks/useWebHidMouse';

const tabs = [
  { id: 'dpi', label: 'DPI', icon: Gauge },
  { id: 'device', label: 'Device', icon: Sliders },
  { id: 'buttons', label: 'Buttons', icon: Mouse },
  { id: 'macros', label: 'Macros', icon: Keyboard },
] as const;
const statuses = {
  dongle: { tone: 'ok', label: '2.4 GHz Connected' },
  wired: { tone: 'info', label: 'USB-C Connected' },
  demo: { tone: 'info', label: 'Demo Mode' },
  disconnected: { tone: 'warn', label: 'Disconnected' },
};
const themeKey = 'eweadn-m9-web:theme';
const MAX_PROFILES = 32;
const MAX_PROFILE_NAME_LENGTH = 128;

export default function App() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [visitedTabs, setVisitedTabs] = useState(1);
  const [direction, setDirection] = useState(1);
  const [testingMouse, setTestingMouse] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState(5);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editingName, setEditingName] = useState<string | null>(null);
  const [light, setLight] = useState(() => {
    try { return localStorage.getItem(themeKey) === 'light'; } catch { return false; }
  });
  const mouse = useWebHidMouse();
  const support = useRef<HTMLDialogElement>(null);
  const contribute = useRef<HTMLDialogElement>(null);
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;
  const activeProfileIdRef = useRef(mouse.activeProfile.id);
  activeProfileIdRef.current = mouse.activeProfile.id;

  const canSend = mouse.connectionMode !== 'disconnected';
  const currentTab = tabs[activeIndex];
  const badge = statuses[mouse.connectionMode];
  const sharedSettingsUnsent =
    (mouse.connectionMode === 'wired' || mouse.connectionMode === 'dongle') &&
    !mouse.liveStatus.dpiTableSent;
  const reportedPollingRate =
    mouse.liveStatus.pollingRate?.source === 'reported'
      ? mouse.liveStatus.pollingRate.value
      : null;

  useEffect(() => {
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    try { localStorage.setItem(themeKey, light ? 'light' : 'dark'); } catch { /* Still usable for this page. */ }
  }, [light]);

  const showTab = useCallback((index: number) => {
    const current = activeIndexRef.current;
    const next = ((index % tabs.length) + tabs.length) % tabs.length;
    if (next === current) return;
    activeIndexRef.current = next;
    setDirection(index > current ? 1 : -1);
    setActiveIndex(next);
    setVisitedTabs((prev) => prev | (1 << next));
  }, []);

  const {
    applyManually,
    sendButtonsAndMacros,
    connectTelemetryPipe,
    refreshLiveStatus,
    importConfig,
  } = mouse;

  const handleSelectSlot = useCallback((slot: number) => {
    setSelectedSlot(slot);
  }, []);

  const handlePreviewSelectSlot = useCallback((slot: number) => {
    setSelectedSlot(slot);
    showTab(2);
  }, [showTab]);

  const handleManualTuningApply = useCallback((kind: 'dpi' | 'sensor' | 'polling' | 'power') => {
    void applyManually(kind);
  }, [applyManually]);

  const handleManualButtonsApply = useCallback(() => {
    void sendButtonsAndMacros();
  }, [sendButtonsAndMacros]);

  const handlePairTelemetry = useCallback(() => {
    void connectTelemetryPipe();
  }, [connectTelemetryPipe]);

  const handleRefreshStatus = useCallback(() => {
    void refreshLiveStatus();
  }, [refreshLiveStatus]);

  const handleCloseSettings = useCallback(() => {
    setSettingsOpen(false);
  }, []);

  const handleImportConfig = useCallback((data: unknown) => {
    importConfig(data, activeProfileIdRef.current);
  }, [importConfig]);

  function commitRename() {
    if (editingName === null) return;
    mouse.renameActiveProfile(editingName.slice(0, MAX_PROFILE_NAME_LENGTH));
    setEditingName(null);
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-row">
          <div className="brand-badge" aria-hidden="true">
            <svg viewBox="0 0 28 42" width="18" height="26" fill="none" stroke="currentColor"
              strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 3c-5 0-9 3-10 7-1 4 1 12 0 17-2 8 3 12 10 12s12-4 10-12c-1-5 1-13 0-17-1-4-5-7-10-7Z" />
              <path d="M5 17c5 2 13 2 18 0M14 4v3m0 4v4" />
            </svg>
          </div>
          <h1 className="brand-title">M9 Mini-Ultra</h1>
          <span className="brand-sub">Web Configurator</span>
        </div>
        <div className="topbar-controls">
          <span className={`status-pill ${badge.tone}`} role="status">
            <Activity size={13} aria-hidden="true" />{badge.label}
          </span>
          {canSend ? (
            <>
              <button className="btn" disabled={mouse.isBusy} onClick={() => void mouse.syncAllSettings()}>Apply Full Profile</button>
              <button className="btn" onClick={() => void mouse.disconnect()}>Disconnect</button>
            </>
          ) : (
            <>
              <button className="btn btn-primary" disabled={mouse.isConnecting} onClick={() => void mouse.connect()}>
                <Usb size={15} aria-hidden="true" />{mouse.isConnecting ? 'Connecting…' : 'Connect Mouse'}
              </button>
              <button className="btn" disabled={mouse.isConnecting} onClick={mouse.enterDemoMode}>Try Demo</button>
            </>
          )}
          <button className="theme-switch" role="switch" aria-checked={light} aria-label="Light mode"
            title={light ? 'Switch to dark mode' : 'Switch to light mode'} onClick={() => setLight(!light)}>
            <Moon size={15} aria-hidden="true" /><Sun size={15} aria-hidden="true" />
          </button>
          <button className="btn settings-trigger" aria-label="Profile settings and backup"
            title="Settings" onClick={() => setSettingsOpen(true)}><Settings size={16} aria-hidden="true" /></button>
        </div>
      </header>

      {(!mouse.webHidSupported || mouse.lastError) && (
        <div className="notice-row">
          {!mouse.webHidSupported && <div className="error-banner">Use desktop Chrome or Edge to connect a mouse. Try Demo to explore without it.</div>}
          {mouse.lastError && <div className="error-banner" role="alert">{mouse.lastError}</div>}
        </div>
      )}

      <div className="hybrid-workspace">
        <aside className="device-sidebar" aria-label="Profiles and mouse preview">
          <div className="tabs-bar mouse-mode-tabs" role="group" aria-label="Mouse display">
            <button type="button" className="tab-btn" aria-pressed={!testingMouse} onClick={() => setTestingMouse(false)}>Preview</button>
            <button type="button" className="tab-btn" aria-pressed={testingMouse} onClick={() => setTestingMouse(true)}>Test</button>
          </div>
          <div className="profile-picker">
            <label htmlFor="profile-select">Profile</label>
            <div className="profile-inputs">
              {editingName !== null ? (
                <input
                  id="profile-select"
                  type="text"
                  aria-label="Profile name"
                  autoFocus
                  maxLength={MAX_PROFILE_NAME_LENGTH}
                  value={editingName}
                  onChange={(event) => setEditingName(event.target.value.slice(0, MAX_PROFILE_NAME_LENGTH))}
                  onBlur={commitRename}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') commitRename();
                    if (event.key === 'Escape') setEditingName(null);
                  }}
                />
              ) : (
                <div className="profile-select-wrap">
                  <select id="profile-select" value={mouse.activeProfile.id}
                    onChange={(event) => mouse.switchProfile(event.target.value)}>
                    {mouse.profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
                  </select>
                  <ChevronDown size={16} aria-hidden="true" />
                </div>
              )}
              <button
                className="btn icon-control"
                aria-label="Create new profile"
                title="New profile"
                disabled={mouse.profiles.length >= MAX_PROFILES}
                onClick={() => {
                  if (mouse.profiles.length < MAX_PROFILES) {
                    mouse.createProfile(`Profile ${mouse.profiles.length + 1}`);
                  }
                }}
              >
                <Plus size={15} />
              </button>
              <button className="btn icon-control" aria-label="Rename active profile" title="Rename profile"
                onClick={() => setEditingName(mouse.activeProfile.name)}><Edit3 size={14} /></button>
              <button className="btn icon-control" aria-label="Delete active profile" title="Delete profile"
                disabled={mouse.profiles.length < 2} onClick={mouse.deleteActiveProfile}><Trash2 size={14} /></button>
            </div>
          </div>
          <MousePreview
            testing={testingMouse}
            connectionMode={mouse.connectionMode}
            hasTelemetryPipe={mouse.hasTelemetryPipe}
            liveStatus={mouse.liveStatus}
            isBusy={mouse.isBusy}
            selectedSlot={currentTab.id === 'buttons' ? selectedSlot : null}
            onSelectSlot={handlePreviewSelectSlot}
            onPairTelemetry={handlePairTelemetry}
            onRefreshStatus={handleRefreshStatus}
          />
        </aside>

        <main className="configuration-deck" aria-label="Mouse settings">
          <nav className="tabs-bar" role="tablist" aria-label="Configuration sections">
            {tabs.map(({ id, label, icon: Icon }, index) => (
              <button type="button" key={id} id={`tab-${id}`} role="tab"
                className="tab-btn" aria-selected={index === activeIndex} tabIndex={index === activeIndex ? 0 : -1}
                aria-controls={`pane-${id}`} onClick={() => showTab(index)}
                onKeyDown={(event) => {
                  const indices: Record<string, number> = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: tabs.length - 1 };
                  if (!Object.hasOwn(indices, event.key)) return;
                  event.preventDefault();
                  const target = indices[event.key];
                  showTab(target);
                  document.getElementById(`tab-${tabs[(target + tabs.length) % tabs.length].id}`)?.focus();
                }}>
                <Icon size={15} aria-hidden="true" /> {label}
              </button>
            ))}
          </nav>

          <div className="card-track">
            {[-1, 1].map((offset) => {
              const neighbor = tabs[(activeIndex + offset + tabs.length) % tabs.length];
              const Arrow = offset < 0 ? ChevronLeft : ChevronRight;
              return <button type="button" key={offset} className={`card-peek ${offset < 0 ? 'previous' : 'next'}`}
                aria-label={`Open ${neighbor.label}`} title={neighbor.label} onClick={() => showTab(activeIndex + offset)}>
                <span className="peek-glass" aria-hidden="true"><neighbor.icon size={15} />{neighbor.label}</span>
                <Arrow size={14} aria-hidden="true" />
              </button>;
            })}
            {tabs.map(({ id }, index) => (
              <div key={id} id={`pane-${id}`} role="tabpanel" aria-labelledby={`tab-${id}`} tabIndex={0}
                hidden={index !== activeIndex} className={`deck-panel ${direction < 0 ? 'from-left' : ''}`}>
                {(visitedTabs & (1 << index)) !== 0 && (
                  <>
                    {id === 'dpi' && (
                      <DpiPanel
                        config={mouse.config}
                        autoApply={mouse.autoApply}
                        canSend={canSend}
                        isBusy={mouse.isBusy}
                        sharedSettingsUnsent={sharedSettingsUnsent}
                        onPatch={mouse.patchConfig}
                        onManualApply={handleManualTuningApply}
                      />
                    )}
                    {id === 'device' && (
                      <DevicePanel
                        config={mouse.config}
                        autoApply={mouse.autoApply}
                        canSend={canSend}
                        isBusy={mouse.isBusy}
                        sharedSettingsUnsent={sharedSettingsUnsent}
                        reportedPollingRate={reportedPollingRate}
                        onPatch={mouse.patchConfig}
                        onManualApply={handleManualTuningApply}
                      />
                    )}
                    {id === 'buttons' && (
                      <ButtonsPanel
                        config={mouse.config}
                        selectedSlot={selectedSlot}
                        autoApply={mouse.autoApply}
                        canSend={canSend}
                        isBusy={mouse.isBusy}
                        onSelectSlot={handleSelectSlot}
                        onPatch={mouse.patchConfig}
                        onManualApply={handleManualButtonsApply}
                      />
                    )}
                    {id === 'macros' && (
                      <MacroEditorPanel
                        config={mouse.config}
                        profileId={mouse.activeProfile.id}
                        isActive={currentTab.id === 'macros'}
                        autoApply={mouse.autoApply}
                        canSend={canSend}
                        isBusy={mouse.isBusy}
                        onPatch={mouse.patchConfig}
                        onManualApply={handleManualButtonsApply}
                      />
                    )}
                  </>
                )}
              </div>
            ))}
          </div>

          <div className="deck-status">
            <button type="button" role="switch" aria-checked={mouse.autoApply} aria-label="Auto-Apply changes"
              className="save-mode-switch" onClick={() => mouse.setAutoApply(!mouse.autoApply)}>
              <span>Manual Save</span><span>Auto-Apply</span>
            </button>
            <div className="deck-send-status" role="status">
              {mouse.syncState === 'syncing' && <><Loader2 className="spin" size={13} aria-hidden="true" />Sending…</>}
            </div>
          </div>
        </main>
      </div>

      <footer className="app-footer">
        <span>An open-source project created by MeHashOnHold · GPL-3.0 · Not affiliated with Eweadn</span>
        <div>
          <button type="button" className="btn btn-sm wired-notice" onClick={() => support.current?.showModal()}>
            <TriangleAlert size={14} aria-hidden="true" /> USB-C under investigation <span className="wired-notice-detail">Use 2.4 GHz if wired input fails</span>
          </button>
          <button type="button" className="btn btn-sm" onClick={() => contribute.current?.showModal()}>
            <GitPullRequest size={14} aria-hidden="true" /> Contribute
          </button>
          <a className="btn btn-sm" href={projectUrl} target="_blank" rel="noopener noreferrer">
            <Github size={14} aria-hidden="true" /> GitHub
          </a>
        </div>
      </footer>

      <ConnectionSupport dialogRef={support} contributionRef={contribute} />
      <SettingsModal
        isOpen={settingsOpen}
        profileName={mouse.activeProfile.name}
        config={mouse.config}
        autoApply={mouse.autoApply}
        onClose={handleCloseSettings}
        onToggleAutoApply={mouse.setAutoApply}
        onImportConfig={handleImportConfig}
        onResetProfile={mouse.resetToFactoryDefaults}
      />
    </div>
  );
}
