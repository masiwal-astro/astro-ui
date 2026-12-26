/**
 * Runtime configuration for Dasha Astro backend integration (`astro-main`).
 *
 * Production (dashaastro.com / www.dashaastro.com) talks directly to the
 * `dasha-astro-5e819` Cloud Run backend, which whitelists dashaastro.com
 * in CORS and streams `/api/analyze` without CDN buffering.
 *
 * Local Vite dev/preview proxies `/api/*` to Cloud Run via `vite.config.ts`.
 */

const DEFAULT_CLOUD_RUN_ORIGIN = 'https://api-rkgz2ttojq-uc.a.run.app';

export const FIREBASE_CONFIG = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyBcKg1BT7fcxQ_gSc9P37YtbZPRAAuoyAs',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'dasha-astro-5e819.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'dasha-astro-5e819',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'dasha-astro-5e819.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '808718574120',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:808718574120:web:eb03bc3c8811ff7ba50b1d',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-PP1GYB4605',
};

export function isLocalHostname(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

export function getApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  // On localhost (both `vite dev` and `vite preview`), use same-origin `/api` proxy.
  if (import.meta.env.DEV || isLocalHostname()) return '';
  return DEFAULT_CLOUD_RUN_ORIGIN;
}

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${getApiBaseUrl()}${normalized}`;
}
