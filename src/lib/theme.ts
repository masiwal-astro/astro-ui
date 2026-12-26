import { useEffect, useState } from 'react';

const KEY = 'dasha-astro.theme';

export type ThemeName = 'dark' | 'light';

type ThemeListener = (theme: ThemeName) => void;
const listeners = new Set<ThemeListener>();

export function readTheme(): ThemeName {
  try {
    return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function applyTheme(theme: ThemeName) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // ignore storage quota errors
  }
  listeners.forEach((listener) => listener(theme));
}

export function toggleTheme(): ThemeName {
  const next: ThemeName = readTheme() === 'light' ? 'dark' : 'light';
  applyTheme(next);
  return next;
}

export function subscribeTheme(listener: ThemeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useTheme(): ThemeName {
  const [theme, setTheme] = useState<ThemeName>(readTheme);
  useEffect(() => subscribeTheme(setTheme), []);
  return theme;
}

export function bootTheme() {
  try {
    applyTheme(readTheme());
  } catch {
    document.documentElement.dataset.theme = 'dark';
    document.documentElement.style.colorScheme = 'dark';
  }
}
