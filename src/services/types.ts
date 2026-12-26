/**
 * Service interfaces for the Dasha Astro backend (`astro-main`).
 */
import type { Gender, LanguageCode, Relationship } from '../content/site';

export type Varga = 'D1' | 'D9' | 'D10';
export type ChartStyle = 'north' | 'south';
export type Uncertainty = 15 | 30 | 60;

export interface PlaceSuggestion {
  name: string;
  lat: number;
  lon: number;
  timezone?: string;
  tz_name?: string;
  tz_offset: string;
}

export interface BirthProfile {
  id: string;
  name: string;
  relationship: Relationship;
  gender: Gender;
  /** ISO date YYYY-MM-DD */
  date: string;
  /** HH:MM, or null when the minute is unknown */
  time: string | null;
  timeUnknown: boolean;
  uncertaintyMinutes: Uncertainty | null;
  place: string;
  language: LanguageCode;
  /** True only for the published fictional illustration. */
  example: boolean;
  /** Historical UTC offset e.g. '+05:30' */
  tzOffset?: string;
  tzName?: string;
  lat?: number | null;
  lon?: number | null;
  isRectified?: boolean;
  rectifiedTime?: string | null;
  inputTime?: string | null;
  birthTimeSource?: string;
  rectificationConfidence?: string | null;
  rectificationReasoning?: string | null;
}

export interface ProfileDraft {
  name: string;
  relationship: Relationship;
  gender: Gender;
  /** Canonical ISO YYYY-MM-DD */
  date: string;
  /** Wire format entered by user (e.g. DD/MM/YY) */
  dobInput?: string;
  time: string | null;
  timeUnknown: boolean;
  uncertaintyMinutes: Uncertainty | null;
  place: string;
  language: LanguageCode;
  tzOffset?: string;
  tzName?: string;
  lat?: number | null;
  lon?: number | null;
}

export interface PhoneInput {
  dialCode: string;
  nationalNumber: string;
}

export interface TraditionBreakdown {
  parashari?: string;
  jaimini?: string;
  kp?: string;
}

export interface ClarificationPrompt {
  message: string;
  options: string[];
  fieldType?: string;
  inputType?: string;
  originalQuestion?: string;
}

export type ChatEntry =
  | { id: string; role: 'user'; text: string; createdAt: string; language: LanguageCode }
  | {
      id: string;
      role: 'assistant';
      kind: 'reading' | 'clarification' | 'notice' | 'published-example' | 'error';
      title: string;
      body: string;
      createdAt: string;
      markdown?: boolean;
      traditions?: TraditionBreakdown;
      sessionId?: string;
      messageId?: string;
      clarification?: ClarificationPrompt;
      feedbackSent?: boolean;
    };

export interface SavedSessionSummary {
  id: string;
  title: string;
  createdAt: string;
  profileName?: string;
  tradition?: string;
}

export interface Account {
  id?: string;
  phoneE164: string;
  dialCode: string;
  nationalNumber: string;
  credits: number;
  isAdmin?: boolean;
  referralCode?: string;
  /** YYYY-MM-DD of the last daily check-in. */
  lastCheckIn: string | null;
  streak?: number;
  profiles: BirthProfile[];
  activeProfileId: string | null;
  threads: Record<string, ChatEntry[]>;
  sessions?: SavedSessionSummary[];
  /** Preferred answer language for this account. */
  language?: LanguageCode;
  createdAt: string;
  placeholder?: boolean;
}

export interface SessionHint {
  credits: number | null;
}

export interface AuthStateSnapshot {
  account: Account | null;
  loading: boolean;
  needsSignup: boolean;
  pendingPhone: PhoneInput | null;
  sessionHint: SessionHint | null;
}

export interface AuthService {
  requestCode(input: PhoneInput): Promise<{ destination: string }>;
  verifyCode(input: PhoneInput & { code: string }): Promise<{ status: 'existing' | 'new' }>;
  completeSignup(profile: ProfileDraft): Promise<Account>;
  signOut(): void | Promise<void>;
  getAccount(): Account | null;
  getSnapshot(): AuthStateSnapshot;
  subscribe(listener: () => void): () => void;
  addProfile(draft: ProfileDraft): Promise<BirthProfile>;
  /** Inserts the published fictional sample locally, if it is not already in the vault. */
  addExampleProfile(): void;
  removeProfile(id: string): Promise<void>;
  /** Puts a removed chart and its thread back. Used by the 8-second undo. */
  restoreProfile(profile: BirthProfile, thread: ChatEntry[], active: boolean): Promise<void>;
  setActiveProfile(id: string): void;
  updateProfile(id: string, patch: Partial<Omit<BirthProfile, 'id' | 'example'>>): Promise<void>;
  setPreferredLanguage(language: LanguageCode): void;
  deleteAccount(): Promise<void>;
  appendMessage(profileId: string, message: ChatEntry): void;
  updateMessage(profileId: string, messageId: string, patch: Partial<Extract<ChatEntry, { role: 'assistant' }>>): void;
  refreshCredits(): Promise<number | null>;
  refreshSessions(): Promise<SavedSessionSummary[]>;
  loadSession(sessionId: string): Promise<ChatEntry[]>;
  deleteSession(sessionId: string): Promise<void>;
  syncCredits(credits: number): void;
  syncCheckIn(lastCheckIn: string, streak: number, credits?: number): void;
}

export interface GrahaMark {
  name: string;
  short: string;
  detail: string | null;
  dignity?: string;
  retrograde?: boolean;
}

export interface ChartHouse {
  house: number;
  sign: string | null;
  grahas: GrahaMark[];
  lagna: boolean;
}

export interface ChartModel {
  varga: Varga;
  example: boolean;
  lagnaLabel: string | null;
  ayanamsha: string | null;
  houses: ChartHouse[];
  signs: { sign: string; grahas: GrahaMark[]; lagna: boolean }[];
  notice: string;
}

export interface DashaNode {
  level: 'Mahadasha' | 'Antardasha' | 'Pratyantar';
  lord: string;
  start: string | null;
  end: string | null;
  startIso: string | null;
  endIso: string | null;
  note: string;
  status?: 'past' | 'current' | 'future';
  children: DashaNode[];
}

export interface FutureMahadasha {
  planet: string;
  startYear: number;
  endYear: number;
  years: number;
  theme: string;
}

export interface DashaModel {
  example: boolean;
  available: boolean;
  summary: string;
  /** Currently active Mahadasha node (used by DashaRibbon). */
  tree: DashaNode | null;
  /** Full chronological Mahadasha branches (previous, active, upcoming), each nested to AD -> PD. */
  roots?: DashaNode[];
  notice: string;
  previousMahadasha?: FutureMahadasha | null;
  futureMahadashas?: FutureMahadasha[];
  activeYogas?: string[];
  lifePattern?: string;
  comingNext?: string;
}

export interface ConsultRequest {
  profile: BirthProfile;
  question: string;
  language: LanguageCode;
  requestId?: string;
  skipClarity?: boolean;
  signal?: AbortSignal;
  onProgress?: (message: string, percent?: number) => void;
}

export interface ConsultReply {
  kind: 'reading' | 'clarification' | 'notice' | 'published-example' | 'error';
  title: string;
  body: string;
  markdown?: boolean;
  traditions?: TraditionBreakdown;
  sessionId?: string;
  messageId?: string;
  credits?: number;
  clarification?: ClarificationPrompt;
}

export interface RectifyQuestionOption {
  id: string;
  label: string;
}

export interface RectifyQuestion {
  question_id: string;
  headline: string;
  question_text: string;
  input_type: 'select' | 'month' | string;
  options?: RectifyQuestionOption[];
  detected_window?: string;
  astrological_reason?: string;
  skip_label?: string;
}

export interface RectifySensitivitySummary {
  lagna?: string;
  sandhi?: boolean;
  d9_lagna?: string;
  candidates_evaluated?: number;
}

export interface RectifyAnswer {
  question_id: string;
  value: string;
  skipped: boolean;
}

export interface RectifyCalibrationResult {
  original_time: string;
  rectified_time: string;
  is_adjusted: boolean;
  offset_minutes: number;
  confidence: string;
  reasoning: string;
}

export interface AstrologyService {
  searchPlace(query: string, date?: string, time?: string, signal?: AbortSignal): Promise<PlaceSuggestion[]>;
  chart(profile: BirthProfile, varga: Varga, options?: { force?: boolean }): Promise<ChartModel>;
  getCachedChart(profile: BirthProfile, varga: Varga): ChartModel | null;
  dasha(profile: BirthProfile, options?: { force?: boolean }): Promise<DashaModel>;
  getCachedDasha(profile: BirthProfile): DashaModel | null;
  invalidateProfileCache(profileId: string): void;
  consult(input: ConsultRequest): Promise<ConsultReply>;
  pollConsultStatus(requestId: string): Promise<{ status: 'running' | 'completed' | 'refunded' | 'not_found'; reply?: ConsultReply }>;
  cancelConsult(requestId: string): Promise<void>;
  prepareRectifyQuestions(
    profile: BirthProfile,
    uncertaintyMinutes: Uncertainty,
  ): Promise<{ questions: RectifyQuestion[]; summary?: RectifySensitivitySummary }>;
  calibrateBirthTime(
    profile: BirthProfile,
    uncertaintyMinutes: Uncertainty,
    answers: RectifyAnswer[],
  ): Promise<RectifyCalibrationResult>;
  applyRectifiedTime(
    profile: BirthProfile,
    calibration: {
      rectifiedTime: string;
      inputTime?: string;
      offsetMinutes?: number;
      confidence?: string;
      reasoning?: string;
    },
  ): Promise<void>;
}

export interface LedgerReceipt {
  credits: number;
  granted: number;
  note: string;
  streak?: number;
  alreadyCheckedIn?: boolean;
}

export interface LedgerService {
  purchase(packId: 'starter' | 'pro' | 'family'): Promise<LedgerReceipt>;
  checkIn(): Promise<LedgerReceipt>;
  submitFeedback(feedbackText: string, sessionId?: string, messageId?: string): Promise<LedgerReceipt>;
}
