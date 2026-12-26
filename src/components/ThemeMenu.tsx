import { useCallback, useRef, useState } from 'react';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { applyTheme, useThemePreference, type ThemePreference } from '../lib/theme';
import { useDismissable } from '../lib/useDismissable';

const OPTIONS: { id: ThemePreference; label: string; shortLabel: string }[] = [
  { id: 'light', label: 'Light', shortLabel: 'Light' },
  { id: 'dark', label: 'Dark', shortLabel: 'Dark' },
  { id: 'system', label: 'System default', shortLabel: 'System' },
];

function ThemeIcon({ pref, size = 16 }: { pref: ThemePreference; size?: number }) {
  if (pref === 'light') return <Sun size={size} strokeWidth={1.65} aria-hidden />;
  if (pref === 'dark') return <Moon size={size} strokeWidth={1.65} aria-hidden />;
  return <Monitor size={size} strokeWidth={1.65} aria-hidden />;
}

/** Compact icon trigger with dropdown menu to choose Light, Dark, or System default. */
export function ThemeMenu({ size = 16 }: { size?: number }) {
  const { preference, setTheme } = useThemePreference();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => setOpen(false), []);
  useDismissable({ open, onClose: close, containerRef, triggerRef });

  const currentLabel = OPTIONS.find((opt) => opt.id === preference)?.label ?? 'Light';

  return (
    <div className="theme-menu" ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        className="theme-icon-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Theme: ${currentLabel}. Change appearance`}
        title={`Theme: ${currentLabel}`}
        onClick={() => setOpen((value) => !value)}
      >
        <ThemeIcon pref={preference} size={size} />
      </button>
      {open && (
        <ul className="theme-menu-list" role="menu" aria-label="Appearance theme">
          {OPTIONS.map((opt) => {
            const selected = preference === opt.id;
            return (
              <li key={opt.id} role="none">
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  onClick={() => {
                    setTheme(opt.id);
                    setOpen(false);
                  }}
                >
                  <span className="theme-menu-icon"><ThemeIcon pref={opt.id} size={14} /></span>
                  <span className="theme-menu-label">{opt.label}</span>
                  <span className="menu-check" aria-hidden>{selected ? <Check size={14} strokeWidth={2} /> : null}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Inline 3-way segmented control (Light / Dark / System) for Account panel & mobile drawer. */
export function ThemeSegmented({ onSelect }: { onSelect?: () => void }) {
  const { preference } = useThemePreference();
  return (
    <div className="theme-switch theme-switch--three" role="group" aria-label="Theme">
      {OPTIONS.map((opt) => (
        <button
          key={opt.id}
          type="button"
          aria-pressed={preference === opt.id}
          title={opt.label}
          onClick={() => {
            applyTheme(opt.id);
            onSelect?.();
          }}
        >
          <ThemeIcon pref={opt.id} size={13} />
          <span>{opt.shortLabel}</span>
        </button>
      ))}
    </div>
  );
}
