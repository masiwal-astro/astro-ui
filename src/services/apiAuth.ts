/**
 * Live Firebase Auth + Firestore backend implementation of AuthService
 * targeting `astro-main` (`https://api-rkgz2ttojq-uc.a.run.app`).
 */
import { onAuthStateChanged, type ConfirmationResult, type User } from 'firebase/auth';
import { GENDERS, LANGUAGES, RELATIONSHIPS, WELCOME_CREDITS, type Gender, type LanguageCode, type Relationship } from '../content/site';
import { toApiDob } from '../lib/dob';
import { apiFetchJson } from './apiClient';
import { EXAMPLE_PROFILE, EXAMPLE_PROFILE_ID } from './exampleData';
import {
  clearRecaptcha,
  firebaseAuth,
  formatFirebaseAuthError,
  getFirebaseIdToken,
  sendPhoneOtp,
  signOutFirebase,
} from './firebase';
import { formatDestination, parseE164, toE164, validatePhone } from './phone';
import type {
  Account,
  AuthService,
  AuthStateSnapshot,
  BirthProfile,
  ChatEntry,
  PhoneInput,
  ProfileDraft,
  SavedSessionSummary,
  TraditionBreakdown,
  Uncertainty,
} from './types';

const ACTIVE_PROFILE_KEY = 'dasha-astro.activeProfileId';
const SESSION_HINT_KEY = 'dasha-astro.sessionHint.v1';
const PREFERRED_LANG_KEY = 'preferred_language';
const REFERRAL_KEY = 'astro_referral_code';

function readSessionHint(): { credits: number | null } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(SESSION_HINT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { credits?: unknown };
      const credits = typeof parsed?.credits === 'number' && Number.isFinite(parsed.credits)
        ? Math.max(0, Math.floor(parsed.credits))
        : null;
      return { credits };
    }
    if (localStorage.getItem(ACTIVE_PROFILE_KEY)) {
      return { credits: null };
    }
  } catch {
    // ignore storage failure
  }
  return null;
}

function persistSessionHint(next: Account | null) {
  if (typeof window === 'undefined') return;
  try {
    if (next) {
      localStorage.setItem(SESSION_HINT_KEY, JSON.stringify({ credits: next.credits }));
    } else {
      localStorage.removeItem(SESSION_HINT_KEY);
    }
  } catch {
    // ignore storage failure
  }
}

interface BackendUser {
  id: string;
  name?: string;
  phone?: string;
  place?: string;
  dob?: string;
  dob_time?: string;
  gender?: string;
  language?: string;
  credits?: number;
  is_admin?: boolean;
  referral_code?: string;
  created_at?: string;
}

interface BackendProfile {
  id: string;
  name?: string;
  relationship?: string;
  gender?: string;
  date?: string;
  time?: string;
  input_time?: string;
  rectified_time?: string | null;
  is_rectified?: boolean;
  tz_offset?: string;
  tz_name?: string;
  timezone?: string;
  lat?: number | null;
  lon?: number | null;
  place?: string;
  birth_time_source?: string;
  is_active?: boolean;
  rectification_confidence?: string | null;
  rectification_reasoning?: string | null;
  uncertainty?: number | null;
}

interface BackendSessionSummary {
  id: string;
  title?: string;
  created_at?: string;
  profile_name?: string;
  tradition?: string;
}

interface BackendSessionDetail {
  session?: {
    id?: string;
    title?: string;
    profile_name?: string;
    created_at?: string;
    analysis_data?: string | Record<string, unknown>;
    analysis?: Record<string, unknown>;
  };
  messages?: Array<{
    id?: string;
    role?: string;
    content?: string;
    created_at?: string;
  }>;
}

function normalizeGender(value?: string | null): Gender {
  const lowered = (value || '').trim().toLowerCase();
  if (lowered === 'female' || lowered === 'f') return 'Female';
  if (lowered === 'male' || lowered === 'm') return 'Male';
  if (lowered === 'other') return 'Other';
  const exact = GENDERS.find((g) => g.toLowerCase() === lowered);
  return exact ?? 'Male';
}

function normalizeRelationship(value?: string | null): Relationship {
  const raw = (value || '').trim().toLowerCase();
  if (!raw || raw === 'self') return 'Self';
  if (raw === 'spouse' || raw === 'partner' || raw === 'wife' || raw === 'husband') return 'Spouse';
  if (raw === 'child' || raw === 'son' || raw === 'daughter') return 'Child';
  if (raw === 'parent' || raw === 'mother' || raw === 'father') return 'Parent';
  if (raw.includes('business')) return 'Business partner';
  const match = RELATIONSHIPS.find((r) => r.toLowerCase() === raw);
  return match ?? 'Other';
}

function normalizeLanguage(value?: string | null): LanguageCode {
  const raw = (value || '').trim().toLowerCase();
  const match = LANGUAGES.find((l) => l.code === raw);
  return match ? match.code : 'en';
}

function normalizeUncertainty(value?: number | null): Uncertainty | null {
  if (value === 15 || value === 30 || value === 60) return value;
  return null;
}

function normalizeStoredTime(raw?: string | null): string | null {
  if (!raw) return null;
  const s = String(raw).trim();
  const m = /^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?/.exec(s);
  if (!m) return s.slice(0, 8);
  const hh = m[1].padStart(2, '0');
  const mm = m[2];
  const ss = m[3];
  return ss && ss !== '00' ? `${hh}:${mm}:${ss}` : `${hh}:${mm}`;
}

function mapBackendProfile(raw: BackendProfile, fallbackLang: LanguageCode): BirthProfile {
  const effectiveTime = (raw.is_rectified && raw.rectified_time) ? raw.rectified_time : (raw.time || raw.input_time || '12:00');
  const source = (raw.birth_time_source || '').toLowerCase();
  const timeUnknown = source === 'approximate' || source === 'unknown_time';
  const cleanDate = String(raw.date || '').split(' ')[0];
  return {
    id: String(raw.id),
    name: (raw.name || 'Chart').trim(),
    relationship: normalizeRelationship(raw.relationship),
    gender: normalizeGender(raw.gender),
    date: cleanDate,
    time: normalizeStoredTime(effectiveTime),
    timeUnknown,
    uncertaintyMinutes: normalizeUncertainty(raw.uncertainty) ?? (timeUnknown ? 15 : null),
    place: (raw.place || '').trim(),
    language: fallbackLang,
    example: false,
    tzOffset: raw.tz_offset || '+05:30',
    tzName: raw.tz_name || raw.timezone || undefined,
    lat: typeof raw.lat === 'number' ? raw.lat : null,
    lon: typeof raw.lon === 'number' ? raw.lon : null,
    isRectified: Boolean(raw.is_rectified),
    rectifiedTime: raw.rectified_time ?? null,
    inputTime: raw.input_time ?? raw.time ?? null,
    birthTimeSource: raw.birth_time_source || 'user',
    rectificationConfidence: raw.rectification_confidence ?? null,
    rectificationReasoning: raw.rectification_reasoning ?? null,
  };
}

function mapSessionSummary(raw: BackendSessionSummary): SavedSessionSummary {
  return {
    id: String(raw.id),
    title: raw.title || 'Consultation',
    createdAt: raw.created_at || new Date().toISOString(),
    profileName: raw.profile_name || undefined,
    tradition: raw.tradition || 'multi',
  };
}

function sanitizePlace(place: string): string {
  const clean = place.replace(/[\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (clean.length <= 120) return clean;
  const parts = clean.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const compact = `${parts[0]}, ${parts[parts.length - 2]}, ${parts[parts.length - 1]}`;
    if (compact.length <= 120) return compact;
    const shortPair = `${parts[0]}, ${parts[parts.length - 1]}`;
    if (shortPair.length <= 120) return shortPair;
  }
  return clean.slice(0, 120).trim();
}

function getBrowserTzOffset(): string {
  try {
    const mins = -new Date().getTimezoneOffset();
    const sign = mins >= 0 ? '+' : '-';
    const abs = Math.abs(mins);
    const hh = String(Math.floor(abs / 60)).padStart(2, '0');
    const mm = String(abs % 60).padStart(2, '0');
    return `${sign}${hh}:${mm}`;
  } catch {
    return '+05:30';
  }
}

function captureReferralFromUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const ref = new URLSearchParams(window.location.search).get('ref');
    if (ref && ref.trim()) {
      const normalized = ref.trim().toUpperCase();
      sessionStorage.setItem(REFERRAL_KEY, normalized);
      return normalized;
    }
    return sessionStorage.getItem(REFERRAL_KEY) || '';
  } catch {
    return '';
  }
}

// Module reactive store for React `useSyncExternalStore`
let snapshot: AuthStateSnapshot = {
  account: null,
  loading: true,
  needsSignup: false,
  pendingPhone: null,
  sessionHint: readSessionHint(),
};

let confirmationResult: ConfirmationResult | null = null;
let verifiedPhoneInput: PhoneInput | null = null;
let hydrationInFlight: Promise<Account | null> | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function setState(patch: Partial<AuthStateSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  emit();
}

function commitAccount(next: Account | null) {
  persistSessionHint(next);
  if (next?.activeProfileId) {
    try {
      localStorage.setItem(ACTIVE_PROFILE_KEY, next.activeProfileId);
    } catch {
      // ignore storage failure
    }
  }
  setState({
    account: next,
    loading: false,
    needsSignup: false,
    sessionHint: next ? { credits: next.credits } : null,
  });
}

function requireAccount(): Account {
  if (!snapshot.account) throw new Error('Sign in required');
  return snapshot.account;
}

async function fetchProfilesSafe(token?: string): Promise<BackendProfile[]> {
  try {
    const res = await apiFetchJson<BackendProfile[] | { profiles?: BackendProfile[] }>('/api/profiles', {
      tokenOverride: token,
    });
    if (Array.isArray(res)) return res;
    if (res && Array.isArray(res.profiles)) return res.profiles;
    return [];
  } catch {
    return [];
  }
}

async function fetchStreakSafe(token?: string): Promise<{ lastCheckIn: string | null; streak: number }> {
  try {
    const res = await apiFetchJson<{ current_streak?: number; last_checkin?: string | null }>('/api/home/streak', {
      tokenOverride: token,
    });
    return {
      lastCheckIn: res.last_checkin || null,
      streak: typeof res.current_streak === 'number' ? res.current_streak : 0,
    };
  } catch {
    return { lastCheckIn: null, streak: 0 };
  }
}

async function fetchSessionsSafe(token?: string): Promise<SavedSessionSummary[]> {
  try {
    const res = await apiFetchJson<BackendSessionSummary[]>('/api/sessions', {
      tokenOverride: token,
    });
    return Array.isArray(res) ? res.map(mapSessionSummary) : [];
  } catch {
    return [];
  }
}

function buildAccountFromBackend(
  user: BackendUser,
  rawProfiles: BackendProfile[],
  streakInfo: { lastCheckIn: string | null; streak: number },
  sessions: SavedSessionSummary[],
  existingThreads: Record<string, ChatEntry[]> = {},
  existingProfiles: BirthProfile[] = [],
): Account {
  const storedLang = (() => {
    try {
      return localStorage.getItem(PREFERRED_LANG_KEY);
    } catch {
      return null;
    }
  })();
  const lang = normalizeLanguage(user.language || storedLang);
  const parsedPhone = parseE164(user.phone || '');

  const mappedProfiles = rawProfiles.map((p) => mapBackendProfile(p, lang));

  // Preserve locally added example profile if user had opened it
  const hadExample = existingProfiles.find((p) => p.example || p.id === EXAMPLE_PROFILE_ID);
  if (hadExample && !mappedProfiles.some((p) => p.example)) {
    mappedProfiles.push(EXAMPLE_PROFILE);
  }

  // Fallback primary profile if DB profiles list is unexpectedly empty but user has birth details
  if (mappedProfiles.length === 0 && user.dob && user.place) {
    mappedProfiles.push({
      id: user.id || 'primary',
      name: user.name || 'Self',
      relationship: 'Self',
      gender: normalizeGender(user.gender),
      date: String(user.dob).split(' ')[0],
      time: normalizeStoredTime(user.dob_time) ?? '12:00',
      timeUnknown: !user.dob_time,
      uncertaintyMinutes: !user.dob_time ? 15 : null,
      place: user.place,
      language: lang,
      example: false,
      tzOffset: '+05:30',
    });
  }

  const savedActiveId = (() => {
    try {
      return localStorage.getItem(ACTIVE_PROFILE_KEY);
    } catch {
      return null;
    }
  })();

  const serverActive = rawProfiles.find((p) => p.is_active)?.id;
  const activeProfileId =
    (savedActiveId && mappedProfiles.some((p) => p.id === savedActiveId) ? savedActiveId : null) ??
    (serverActive && mappedProfiles.some((p) => p.id === serverActive) ? serverActive : null) ??
    mappedProfiles[0]?.id ??
    null;

  return {
    id: user.id,
    phoneE164: user.phone || toE164(parsedPhone),
    dialCode: parsedPhone.dialCode,
    nationalNumber: parsedPhone.nationalNumber,
    credits: typeof user.credits === 'number' ? Math.max(0, Math.floor(user.credits)) : WELCOME_CREDITS,
    isAdmin: Boolean(user.is_admin),
    referralCode: user.referral_code || '',
    lastCheckIn: streakInfo.lastCheckIn,
    streak: streakInfo.streak,
    profiles: mappedProfiles,
    activeProfileId,
    threads: existingThreads,
    sessions,
    language: lang,
    createdAt: user.created_at || new Date().toISOString(),
    placeholder: false,
  };
}

async function hydrateFromUser(user: BackendUser, token?: string): Promise<Account> {
  const [rawProfiles, streakInfo, sessions] = await Promise.all([
    fetchProfilesSafe(token),
    fetchStreakSafe(token),
    fetchSessionsSafe(token),
  ]);
  const account = buildAccountFromBackend(
    user,
    rawProfiles,
    streakInfo,
    sessions,
    snapshot.account?.threads ?? {},
    snapshot.account?.profiles ?? [],
  );
  commitAccount(account);
  return account;
}

async function hydrateFromFirebaseUser(fbUser: User | null): Promise<Account | null> {
  if (!fbUser) {
    persistSessionHint(null);
    setState({ account: null, loading: false, needsSignup: false, pendingPhone: null, sessionHint: null });
    return null;
  }

  try {
    const token = await fbUser.getIdToken(false);
    const me = await apiFetchJson<{
      authenticated?: boolean;
      needs_signup?: boolean;
      phone?: string;
      user?: BackendUser;
    }>('/api/auth/me', { tokenOverride: token });

    if (me.authenticated && me.user) {
      return await hydrateFromUser(me.user, token);
    }

    if (me.needs_signup) {
      const phone = parseE164(me.phone || fbUser.phoneNumber || '');
      verifiedPhoneInput = phone;
      persistSessionHint(null);
      setState({
        account: null,
        loading: false,
        needsSignup: true,
        pendingPhone: phone,
        sessionHint: null,
      });
      return null;
    }

    persistSessionHint(null);
    setState({ account: null, loading: false, needsSignup: false, sessionHint: null });
    return null;
  } catch {
    setState({ account: null, loading: false, sessionHint: null });
    return null;
  }
}

// Listen to Firebase Auth session persistence across reloads
if (typeof window !== 'undefined') {
  captureReferralFromUrl();
  onAuthStateChanged(firebaseAuth, (fbUser) => {
    // If verifyCode / completeSignup is already driving the flow, avoid double-hydrating mid-step
    if (hydrationInFlight) return;
    if (!fbUser) {
      persistSessionHint(null);
      setState({ account: null, loading: false, needsSignup: false, pendingPhone: null, sessionHint: null });
      return;
    }
    // If we already have a hydrated account for this phone, keep it and silently finish loading
    if (snapshot.account && fbUser.phoneNumber && snapshot.account.phoneE164 === fbUser.phoneNumber) {
      setState({ loading: false });
      return;
    }
    setState({ loading: true });
    hydrationInFlight = hydrateFromFirebaseUser(fbUser).finally(() => {
      hydrationInFlight = null;
    });
  });
}

function parseSessionMessages(detail: BackendSessionDetail): ChatEntry[] {
  const rawMsgs = Array.isArray(detail.messages) ? detail.messages : [];
  const traditions: TraditionBreakdown = {};
  const entries: ChatEntry[] = [];

  // Parse analysis_data JSON if present on session
  let analysisObj: Record<string, unknown> = {};
  const rawAnalysis = detail.session?.analysis_data ?? detail.session?.analysis;
  if (typeof rawAnalysis === 'string') {
    try {
      analysisObj = JSON.parse(rawAnalysis) as Record<string, unknown>;
    } catch {
      analysisObj = {};
    }
  } else if (rawAnalysis && typeof rawAnalysis === 'object') {
    analysisObj = rawAnalysis;
  }
  if (typeof analysisObj.parashari === 'string' && analysisObj.parashari.trim()) traditions.parashari = analysisObj.parashari;
  if (typeof analysisObj.jaimini === 'string' && analysisObj.jaimini.trim()) traditions.jaimini = analysisObj.jaimini;
  if (typeof analysisObj.kp === 'string' && analysisObj.kp.trim()) traditions.kp = analysisObj.kp;

  for (const m of rawMsgs) {
    const role = String(m.role || '');
    const content = String(m.content || '');
    if (!content.trim()) continue;
    if (role.startsWith('tradition:')) {
      const key = role.slice('tradition:'.length).trim() as keyof TraditionBreakdown;
      if ((key === 'parashari' || key === 'jaimini' || key === 'kp') && !traditions[key]) {
        traditions[key] = content;
      }
    }
  }

  for (const m of rawMsgs) {
    const role = String(m.role || '');
    const content = String(m.content || '');
    if (!content.trim()) continue;
    const createdAt = m.created_at || detail.session?.created_at || new Date().toISOString();
    if (role === 'user') {
      entries.push({
        id: String(m.id || `u-${entries.length}`),
        role: 'user',
        text: content,
        createdAt,
        language: snapshot.account?.language || 'en',
      });
    } else if (role === 'assistant') {
      const hasTraditions = Boolean(traditions.parashari || traditions.jaimini || traditions.kp);
      entries.push({
        id: String(m.id || `a-${entries.length}`),
        role: 'assistant',
        kind: 'reading',
        title: detail.session?.title || 'Dasha Consultation',
        body: content,
        createdAt,
        markdown: true,
        sessionId: detail.session?.id,
        messageId: m.id,
        traditions: hasTraditions ? traditions : undefined,
      });
    }
  }

  return entries;
}

export const auth: AuthService = {
  async requestCode(input) {
    const error = validatePhone(input);
    if (error) throw new Error(error);
    const e164 = toE164(input);
    confirmationResult = await sendPhoneOtp(e164);
    verifiedPhoneInput = { dialCode: input.dialCode, nationalNumber: input.nationalNumber };
    return { destination: formatDestination(input) };
  },

  async verifyCode(input) {
    const error = validatePhone(input);
    if (error) throw new Error(error);
    if (!/^\d{6}$/.test(input.code)) throw new Error('Enter the 6-digit code.');
    if (!confirmationResult) {
      throw new Error('Verification session expired. Please request a new code.');
    }

    let idToken: string;
    try {
      const credential = await confirmationResult.confirm(input.code);
      idToken = await credential.user.getIdToken(true);
    } catch (err) {
      throw new Error(formatFirebaseAuthError(err, 'verify'));
    }

    verifiedPhoneInput = { dialCode: input.dialCode, nationalNumber: input.nationalNumber };

    const data = await apiFetchJson<{
      status: 'logged_in' | 'needs_signup';
      user?: BackendUser;
      phone?: string;
      error?: string;
    }>('/api/auth/verify-otp', {
      method: 'POST',
      tokenOverride: idToken,
      body: { id_token: idToken },
    });

    if (data.status === 'logged_in' && data.user) {
      hydrationInFlight = hydrateFromUser(data.user, idToken).finally(() => {
        hydrationInFlight = null;
      });
      await hydrationInFlight;
      return { status: 'existing' as const };
    }

    if (data.status === 'needs_signup') {
      setState({
        account: null,
        loading: false,
        needsSignup: true,
        pendingPhone: verifiedPhoneInput,
      });
      return { status: 'new' as const };
    }

    throw new Error(data.error || 'Verification failed. Please try again.');
  },

  async completeSignup(profile: ProfileDraft) {
    const idToken = await getFirebaseIdToken(true);
    if (!idToken) {
      throw new Error('Verify your mobile number first.');
    }

    const tzOffset = profile.tzOffset || getBrowserTzOffset() || '+05:30';
    const dobTime = profile.time || '12:00';
    const referralCode = captureReferralFromUrl();

    const payload: Record<string, unknown> = {
      id_token: idToken,
      name: profile.name.trim(),
      dob: profile.dobInput || toApiDob(profile.date),
      dob_time: dobTime,
      place: sanitizePlace(profile.place),
      tz_offset: tzOffset,
      gender: profile.gender.toLowerCase(),
      language: profile.language,
      birth_time_source: profile.timeUnknown ? 'approximate' : 'user',
    };
    if (referralCode) payload.referral_code = referralCode;

    const data = await apiFetchJson<{
      status: 'signed_up' | 'logged_in' | 'ok';
      user?: BackendUser;
      error?: string;
    }>('/api/auth/signup', {
      method: 'POST',
      tokenOverride: idToken,
      body: payload,
    });

    if (!data.user && data.status !== 'signed_up' && data.status !== 'logged_in' && data.status !== 'ok') {
      throw new Error(data.error || 'Failed to create your account.');
    }

    try {
      localStorage.setItem(PREFERRED_LANG_KEY, profile.language);
    } catch {
      // ignore
    }

    const user: BackendUser = data.user || {
      id: 'primary',
      name: profile.name,
      phone: verifiedPhoneInput ? toE164(verifiedPhoneInput) : (firebaseAuth.currentUser?.phoneNumber || ''),
      dob: profile.date,
      dob_time: dobTime,
      place: profile.place,
      gender: profile.gender.toLowerCase(),
      language: profile.language,
      credits: WELCOME_CREDITS,
      is_admin: false,
    };

    hydrationInFlight = hydrateFromUser(user, idToken).finally(() => {
      hydrationInFlight = null;
    });
    const hydrated = await hydrationInFlight;
    if (!hydrated) throw new Error('Could not load your new profile.');

    // Attach optional geocode/uncertainty metadata from signup form onto the active profile in memory
    if (hydrated.activeProfileId && (profile.lat != null || profile.lon != null || profile.timeUnknown)) {
      const updatedProfiles = hydrated.profiles.map((p) =>
        p.id === hydrated.activeProfileId
          ? {
              ...p,
              timeUnknown: profile.timeUnknown,
              uncertaintyMinutes: profile.uncertaintyMinutes,
              tzOffset,
              tzName: profile.tzName ?? p.tzName,
              lat: profile.lat ?? p.lat,
              lon: profile.lon ?? p.lon,
            }
          : p,
      );
      const next = { ...hydrated, profiles: updatedProfiles };
      commitAccount(next);
      return next;
    }

    return hydrated;
  },

  async signOut() {
    confirmationResult = null;
    verifiedPhoneInput = null;
    clearRecaptcha();
    try {
      await apiFetchJson('/api/auth/logout', { method: 'POST' });
    } catch {
      // best-effort
    }
    await signOutFirebase();
    try {
      localStorage.removeItem(ACTIVE_PROFILE_KEY);
      localStorage.removeItem(SESSION_HINT_KEY);
    } catch {
      // ignore
    }
    setState({ account: null, loading: false, needsSignup: false, pendingPhone: null, sessionHint: null });
  },

  getAccount() {
    return snapshot.account;
  },

  getSnapshot() {
    return snapshot;
  },

  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  async addProfile(draft) {
    const account = requireAccount();
    const tzOffset = draft.tzOffset || '+05:30';
    const timeStr = draft.time || '12:00';

    const payload: Record<string, unknown> = {
      name: draft.name.trim(),
      gender: draft.gender,
      date: draft.dobInput || toApiDob(draft.date),
      time: timeStr,
      tz_offset: tzOffset,
      place: sanitizePlace(draft.place),
      relationship: draft.relationship,
      birth_time_source: draft.timeUnknown ? 'approximate' : 'user',
    };
    if (draft.tzName) payload.tz_name = draft.tzName;
    if (typeof draft.lat === 'number') payload.lat = draft.lat;
    if (typeof draft.lon === 'number') payload.lon = draft.lon;

    const created = await apiFetchJson<{ id: string; success?: boolean }>('/api/profiles', {
      method: 'POST',
      body: payload,
    });

    const profile: BirthProfile = {
      ...draft,
      id: String(created.id),
      time: timeStr,
      tzOffset,
      example: false,
      birthTimeSource: draft.timeUnknown ? 'approximate' : 'user',
    };

    // Activate on server (best-effort)
    apiFetchJson(`/api/profiles/${encodeURIComponent(profile.id)}/activate`, { method: 'PUT' }).catch(() => {});

    commitAccount({
      ...account,
      profiles: [...account.profiles, profile],
      activeProfileId: profile.id,
    });
    return profile;
  },

  addExampleProfile() {
    const account = requireAccount();
    const existing = account.profiles.find((p) => p.id === EXAMPLE_PROFILE_ID || p.example);
    if (existing) {
      commitAccount({ ...account, activeProfileId: existing.id });
      return;
    }
    commitAccount({
      ...account,
      profiles: [...account.profiles, EXAMPLE_PROFILE],
      activeProfileId: EXAMPLE_PROFILE.id,
    });
  },

  async removeProfile(id) {
    const account = requireAccount();
    const target = account.profiles.find((p) => p.id === id);
    if (target && !target.example) {
      await apiFetchJson(`/api/profiles/${encodeURIComponent(id)}`, { method: 'DELETE' });
    }
    const profiles = account.profiles.filter((p) => p.id !== id);
    const threads = { ...account.threads };
    delete threads[id];
    const activeProfileId = account.activeProfileId === id ? profiles[0]?.id ?? null : account.activeProfileId;
    if (activeProfileId) {
      const nextActive = profiles.find((p) => p.id === activeProfileId);
      if (nextActive && !nextActive.example) {
        apiFetchJson(`/api/profiles/${encodeURIComponent(activeProfileId)}/activate`, { method: 'PUT' }).catch(() => {});
      }
    }
    commitAccount({ ...account, profiles, threads, activeProfileId });
  },

  async restoreProfile(profile, thread, active) {
    const account = requireAccount();
    if (account.profiles.some((p) => p.id === profile.id)) return;
    let restored = profile;
    if (!profile.example) {
      const created = await apiFetchJson<{ id: string }>('/api/profiles', {
        method: 'POST',
        body: {
          name: profile.name,
          gender: profile.gender,
          date: profile.date,
          time: profile.time || '12:00',
          tz_offset: profile.tzOffset || '+05:30',
          place: sanitizePlace(profile.place),
          relationship: profile.relationship,
          birth_time_source: profile.birthTimeSource || (profile.timeUnknown ? 'approximate' : 'user'),
          lat: profile.lat ?? undefined,
          lon: profile.lon ?? undefined,
          tz_name: profile.tzName ?? undefined,
        },
      });
      restored = { ...profile, id: String(created.id) };
      if (active) {
        apiFetchJson(`/api/profiles/${encodeURIComponent(restored.id)}/activate`, { method: 'PUT' }).catch(() => {});
      }
    }
    const latest = requireAccount();
    commitAccount({
      ...latest,
      profiles: [...latest.profiles, restored],
      threads: { ...latest.threads, [restored.id]: thread },
      activeProfileId: active ? restored.id : latest.activeProfileId,
    });
  },

  setActiveProfile(id) {
    const account = requireAccount();
    const target = account.profiles.find((p) => p.id === id);
    if (!target) return;
    commitAccount({ ...account, activeProfileId: id });
    if (!target.example) {
      apiFetchJson(`/api/profiles/${encodeURIComponent(id)}/activate`, { method: 'PUT' }).catch(() => {});
    }
  },

  async updateProfile(id, patch) {
    const account = requireAccount();
    const existing = account.profiles.find((p) => p.id === id);
    if (!existing) return;

    const merged: BirthProfile = { ...existing, ...patch };
    if (existing.example) {
      commitAccount({
        ...account,
        profiles: account.profiles.map((p) => (p.id === id ? merged : p)),
      });
      return;
    }

    const coreFieldsChanged =
      (patch.name !== undefined && patch.name !== existing.name) ||
      (patch.date !== undefined && patch.date !== existing.date) ||
      (patch.place !== undefined && patch.place !== existing.place) ||
      (patch.gender !== undefined && patch.gender !== existing.gender) ||
      (patch.relationship !== undefined && patch.relationship !== existing.relationship) ||
      (patch.tzOffset !== undefined && patch.tzOffset !== existing.tzOffset);

    if (coreFieldsChanged) {
      // Backend does not expose generic PUT /api/profiles/<id>; create updated record & remove old one.
      const created = await apiFetchJson<{ id: string }>('/api/profiles', {
        method: 'POST',
        body: {
          name: merged.name,
          gender: merged.gender,
          date: toApiDob(merged.date),
          time: merged.time || '12:00',
          tz_offset: merged.tzOffset || '+05:30',
          place: sanitizePlace(merged.place),
          relationship: merged.relationship,
          birth_time_source: merged.timeUnknown ? 'approximate' : 'user',
          lat: merged.lat ?? undefined,
          lon: merged.lon ?? undefined,
          tz_name: merged.tzName ?? undefined,
        },
      });
      const newId = String(created.id);
      const wasActive = account.activeProfileId === id;
      if (wasActive) {
        apiFetchJson(`/api/profiles/${encodeURIComponent(newId)}/activate`, { method: 'PUT' }).catch(() => {});
      }
      apiFetchJson(`/api/profiles/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});

      const latest = requireAccount();
      const threads = { ...latest.threads };
      if (threads[id]) {
        threads[newId] = threads[id];
        delete threads[id];
      }
      const nextProfile: BirthProfile = { ...merged, id: newId };
      commitAccount({
        ...latest,
        profiles: latest.profiles.map((p) => (p.id === id ? nextProfile : p)),
        activeProfileId: wasActive ? newId : latest.activeProfileId,
        threads,
      });
      return;
    }

    // Time-only update uses PUT /api/profiles/<id>/rectify
    if (patch.time && patch.time !== existing.time) {
      await apiFetchJson(`/api/profiles/${encodeURIComponent(id)}/rectify`, {
        method: 'PUT',
        body: {
          input_time: existing.inputTime || existing.time || patch.time,
          rectified_time: patch.time,
          is_rectified: patch.isRectified ?? true,
          rectification_confidence: patch.rectificationConfidence ? patch.rectificationConfidence.slice(0, 50) : undefined,
          rectification_reasoning: patch.rectificationReasoning ? patch.rectificationReasoning.slice(0, 2000) : undefined,
        },
      });
    }

    const latest = requireAccount();
    commitAccount({
      ...latest,
      profiles: latest.profiles.map((p) => (p.id === id ? merged : p)),
    });
  },

  setPreferredLanguage(language) {
    const account = requireAccount();
    try {
      localStorage.setItem(PREFERRED_LANG_KEY, language);
    } catch {
      // ignore
    }
    commitAccount({ ...account, language });
    // Backend /api/auth/update persists en/hi/kn/te/mr; ta/gu are passed directly on /api/analyze
    if (['en', 'hi', 'kn', 'te', 'mr'].includes(language)) {
      apiFetchJson('/api/auth/update', {
        method: 'POST',
        body: { language },
      }).catch(() => {});
    }
  },

  async deleteAccount() {
    await apiFetchJson<{ success?: boolean; deleted?: boolean }>('/api/auth/account', {
      method: 'DELETE',
    });
    confirmationResult = null;
    verifiedPhoneInput = null;
    clearRecaptcha();
    try {
      await signOutFirebase();
    } catch {
      // Server may have already deleted the Firebase Auth user; clear local state cleanly.
    }
    try {
      localStorage.removeItem(ACTIVE_PROFILE_KEY);
      localStorage.removeItem(SESSION_HINT_KEY);
      localStorage.removeItem(PREFERRED_LANG_KEY);
    } catch {
      // ignore
    }
    setState({ account: null, loading: false, needsSignup: false, pendingPhone: null, sessionHint: null });
  },

  appendMessage(profileId, message) {
    const account = requireAccount();
    const existing = account.threads[profileId] ?? [];
    commitAccount({
      ...account,
      threads: { ...account.threads, [profileId]: [...existing, message] },
    });
  },

  updateMessage(profileId, messageId, patch) {
    const account = requireAccount();
    const existing = account.threads[profileId] ?? [];
    const next = existing.map((entry) =>
      entry.id === messageId && entry.role === 'assistant' ? { ...entry, ...patch } : entry,
    );
    commitAccount({
      ...account,
      threads: { ...account.threads, [profileId]: next },
    });
  },

  async refreshCredits() {
    if (!snapshot.account) return null;
    try {
      const data = await apiFetchJson<{ success?: boolean; credits?: number; is_admin?: boolean }>('/api/user/credits');
      if (typeof data.credits === 'number' && snapshot.account) {
        const nextCredits = Math.max(0, Math.floor(data.credits));
        commitAccount({
          ...snapshot.account,
          credits: nextCredits,
          isAdmin: typeof data.is_admin === 'boolean' ? data.is_admin : snapshot.account.isAdmin,
        });
        return nextCredits;
      }
    } catch {
      // ignore transient credit refresh errors
    }
    return snapshot.account?.credits ?? null;
  },

  async refreshSessions() {
    if (!snapshot.account) return [];
    const sessions = await fetchSessionsSafe();
    if (snapshot.account) {
      commitAccount({ ...snapshot.account, sessions });
    }
    return sessions;
  },

  async loadSession(sessionId) {
    const detail = await apiFetchJson<BackendSessionDetail>(`/api/sessions/${encodeURIComponent(sessionId)}`);
    return parseSessionMessages(detail);
  },

  async deleteSession(sessionId) {
    await apiFetchJson(`/api/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
    if (snapshot.account) {
      commitAccount({
        ...snapshot.account,
        sessions: (snapshot.account.sessions ?? []).filter((s) => s.id !== sessionId),
      });
    }
  },

  syncCredits(credits) {
    if (!snapshot.account) return;
    commitAccount({ ...snapshot.account, credits: Math.max(0, Math.floor(credits)) });
  },

  syncCheckIn(lastCheckIn, streak, credits) {
    if (!snapshot.account) return;
    commitAccount({
      ...snapshot.account,
      lastCheckIn,
      streak,
      credits: typeof credits === 'number' ? Math.max(0, Math.floor(credits)) : snapshot.account.credits,
    });
  },
};

export function patchProfileLocally(id: string, patch: Partial<Omit<BirthProfile, 'id' | 'example'>>) {
  if (!snapshot.account) return;
  commitAccount({
    ...snapshot.account,
    profiles: snapshot.account.profiles.map((p) => (p.id === id ? { ...p, ...patch } : p)),
  });
}
