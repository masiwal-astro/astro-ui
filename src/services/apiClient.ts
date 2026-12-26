/**
 * Authenticated HTTP client for the `astro-main` Flask/Cloud Run API.
 */
import { apiUrl } from './config';
import { getFirebaseIdToken } from './firebase';

export class ApiError extends Error {
  status: number;
  payload: unknown;

  constructor(message: string, status: number, payload?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

function getImpersonateHeader(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return new URLSearchParams(window.location.search).get('view_as');
  } catch {
    return null;
  }
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  auth?: boolean;
  tokenOverride?: string | null;
}

export async function apiFetchRaw(path: string, options: ApiRequestOptions = {}): Promise<Response> {
  const { body, auth = true, tokenOverride, headers: customHeaders, ...rest } = options;
  const headers = new Headers(customHeaders);

  if (body !== undefined && !(body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (auth) {
    const token = tokenOverride !== undefined ? tokenOverride : await getFirebaseIdToken(false);
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    const viewAs = getImpersonateHeader();
    if (viewAs) {
      headers.set('X-Impersonate-User', viewAs);
    }
  }

  const serializedBody =
    body === undefined
      ? undefined
      : body instanceof FormData || typeof body === 'string'
        ? body
        : JSON.stringify(body);

  return fetch(apiUrl(path), {
    ...rest,
    headers,
    body: serializedBody,
  });
}

export async function apiFetchJson<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const res = await apiFetchRaw(path, options);
  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!res.ok) {
    const message =
      (parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : parsed && typeof parsed === 'object' && 'message' in parsed && typeof (parsed as { message?: unknown }).message === 'string'
          ? (parsed as { message: string }).message
          : typeof parsed === 'string' && parsed.trim()
            ? parsed.trim()
            : `Request failed (${res.status})`);
    throw new ApiError(message, res.status, parsed);
  }

  return parsed as T;
}
