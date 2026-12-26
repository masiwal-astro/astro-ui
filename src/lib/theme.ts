import { useEffect, useState } from 'react';

const KEY = 'dasha-astro.theme.v2';

export type ThemeName = 'light' | 'dark';
export type ThemePreference = 'light' | 'dark' | 'system';

interface ThemeSnapshot {
  preference: ThemePreference;
  resolved: ThemeName;
}

type ThemeListener = (snapshot: ThemeSnapshot) => void;
const listeners = new Set<ThemeListener>();
let systemWatcherAttached = false;

function getSystemTheme(): ThemeName {
  try {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function readThemePreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored;
    return 'light';
  } catch {
    return 'light';
  }
}

export function resolveTheme(preference: ThemePreference): ThemeName {
  return preference === 'system' ? getSystemTheme() : preference;
}

export function readTheme(): ThemeName {
  return resolveTheme(readThemePreference());
}

function writeDomTheme(resolved: ThemeName) {
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', resolved === 'dark' ? '#030303' : '#fbf8f2');
  }
}

function emit(preference: ThemePreference, resolved: ThemeName) {
  const snap: ThemeSnapshot = { preference, resolved };
  listeners.forEach((listener) => listener(snap));
}

function ensureSystemWatcher() {
  if (systemWatcherAttached || typeof window === 'undefined' || !window.matchMedia) return;
  systemWatcherAttached = true;
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => {
    const pref = readThemePreference();
    if (pref !== 'system') return;
    const resolved = getSystemTheme();
    writeDomTheme(resolved);
    emit(pref, resolved);
  };
  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', onChange);
  } else if (typeof mq.addListener === 'function') {
    mq.addListener(onChange);
  }
}

export function applyTheme(preference: ThemePreference) {
  ensureSystemWatcher();
  const resolved = resolveTheme(preference);
  writeDomTheme(resolved);
  try {
    localStorage.setItem(KEY, preference);
  } catch {
    // ignore storage quota errors
  }
  emit(preference, resolved);
}

export function toggleTheme(): ThemePreference {
  const order: ThemePreference[] = ['light', 'dark', 'system'];
  const current = readThemePreference();
  const next = order[(order.indexOf(current) + 1) % order.length];
  applyTheme(next);
  return next;
}

export function subscribeTheme(listener: ThemeListener): () => void {
  ensureSystemWatcher();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Returns the resolved rendered theme ('light' | 'dark'). */
export function useTheme(): ThemeName {
  const [resolved, setResolved] = useState<ThemeName>(readTheme);
  useEffect(() => subscribeTheme((snap) => setResolved(snap.resolved)), []);
  return resolved;
}

/** Returns both the selected preference ('light' | 'dark' | 'system') and resolved theme. */
export function useThemePreference(): ThemeSnapshot & { setTheme: (pref: ThemePreference) => void } {
  const [snap, setSnap] = useState<ThemeSnapshot>(() => {
    const preference = readThemePreference();
    return { preference, resolved: resolveTheme(preference) };
  });
  useEffect(() => subscribeTheme(setSnap), []);
  return { ...snap, setTheme: applyTheme };
}

export function bootTheme() {
  ensureSystemWatcher();
  try {
    const pref = readThemePreference();
    writeDomTheme(resolveTheme(pref));
  } catch {
    writeDomTheme('light');
  }
}
