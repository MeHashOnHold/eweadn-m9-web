import { useRef, useState } from 'react';
import { Download, RotateCcw, Upload, X } from 'lucide-react';
import type { MouseConfig } from '../types/mouse';

interface Props {
  isOpen: boolean;
  profileName: string;
  config: MouseConfig;
  autoApply: boolean;
  onClose: () => void;
  onToggleAutoApply: (enabled: boolean) => void;
  onImportConfig: (data: unknown) => void;
  onResetProfile: () => void;
}

export function SettingsModal({
  isOpen,
  profileName,
  config,
  autoApply,
  onClose,
  onToggleAutoApply,
  onImportConfig,
  onResetProfile,
}: Props) {
  const [importError, setImportError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `eweadn-m9-${profileName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      onImportConfig(JSON.parse(await file.text()) as unknown);
      onClose();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Profile settings and backup">
        <div className="modal-header">
          <div>
            <div className="eyebrow">Preferences &amp; Backup</div>
            <h2 className="atelier-title">Profile Settings ({profileName})</h2>
          </div>
          <button className="btn btn-sm" onClick={onClose} aria-label="Close modal">
            <X size={15} />
          </button>
        </div>

        {importError && <div className="error-banner">{importError}</div>}

        <div className="setting-rows">
          <label className="setting-row clickable">
            <div>
              <div className="setting-name">Auto-Apply Changes</div>
              <div className="setting-sub">
                Send edits as you make them. With Auto-Apply off, use the Apply buttons to save to the mouse.
              </div>
            </div>
            <input
              type="checkbox"
              checked={autoApply}
              onChange={(e) => onToggleAutoApply(e.target.checked)}
            />
          </label>

          <div className="setting-row">
            <div>
              <div className="setting-name">Backup &amp; Restore Profile</div>
              <div className="setting-sub">Save this profile to disk or load a shared JSON config</div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-sm" onClick={handleExport}>
                <Download size={13} />
                Export
              </button>
              <button type="button" className="btn btn-sm" onClick={() => fileInput.current?.click()}>
                <Upload size={13} />
                Import
              </button>
              <input ref={fileInput} type="file" accept=".json,application/json" onChange={handleImport} hidden />
            </div>
          </div>

          <div className="setting-row">
            <div>
              <div className="setting-name">Factory Reset Profile</div>
              <div className="setting-sub">Restore default DPI stages, 8000 Hz, and stock button binds</div>
            </div>
            <button
              className="btn btn-sm"
              onClick={() => {
                onResetProfile();
                onClose();
              }}
            >
              <RotateCcw size={13} />
              Reset Defaults
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
