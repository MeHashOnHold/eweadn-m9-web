import {
  memo,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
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

const MAX_IMPORT_BYTES = 256 * 1024;

function sanitizeProfileSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'profile';
}

export const SettingsModal = memo(function SettingsModal({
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
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const openSessionRef = useRef(0);

  useEffect(() => {
    openSessionRef.current += 1;
    setImportError(null);

    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        triggerRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        dialog.showModal();
      }
      return;
    }

    if (dialog.open) {
      dialog.close();
    }
    const previousTrigger = triggerRef.current;
    triggerRef.current = null;
    if (previousTrigger && previousTrigger.isConnected) {
      previousTrigger.focus();
    }
  }, [isOpen]);

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `eweadn-m9-${sanitizeProfileSlug(profileName)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImport = async (e: ChangeEvent<HTMLInputElement>) => {
    setImportError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setImportError('Profile backup files must be 256 KB or smaller.');
      return;
    }
    const sessionAtStart = openSessionRef.current;
    try {
      const text = await file.text();
      if (!isOpenRef.current || openSessionRef.current !== sessionAtStart) return;
      onImportConfig(JSON.parse(text) as unknown);
      if (isOpenRef.current && openSessionRef.current === sessionAtStart) {
        onClose();
      }
    } catch (err) {
      if (!isOpenRef.current || openSessionRef.current !== sessionAtStart) return;
      setImportError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleBackdropClick = (e: ReactMouseEvent<HTMLDialogElement>) => {
    if (e.target !== dialogRef.current) return;
    const rect = dialogRef.current.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && (e.clientX !== 0 || e.clientY !== 0)) {
      const insideCard =
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom;
      if (insideCard) return;
    }
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="modal-card"
      aria-label="Profile settings and backup"
      onClose={() => {
        if (isOpenRef.current) onClose();
      }}
      onClick={handleBackdropClick}
    >
      <div className="modal-header">
        <div>
          <div className="eyebrow">Preferences &amp; Backup</div>
          <h2 className="atelier-title">Profile Settings ({profileName})</h2>
        </div>
        <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close modal">
          <X size={15} />
        </button>
      </div>

      {importError && <div className="error-banner" role="alert">{importError}</div>}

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
            <button type="button" className="btn btn-sm" onClick={handleExport}>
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
            type="button"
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
    </dialog>
  );
});
