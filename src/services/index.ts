/**
 * Live backend service bindings for Dasha Astro (`astro-main`).
 */
export { auth } from './apiAuth';
export { astrology } from './apiAstrology';
export { ledger } from './apiLedger';
export { EXAMPLE_PROFILE, EXAMPLE_PROFILE_ID, PUBLISHED_QUESTION } from './exampleData';
export { formatDestination, validatePhone } from './phone';
export type {
  Account,
  AstrologyService,
  AuthService,
  AuthStateSnapshot,
  BirthProfile,
  ChartModel,
  ChatEntry,
  DashaModel,
  LedgerService,
  PlaceSuggestion,
  ProfileDraft,
  RectifyAnswer,
  RectifyCalibrationResult,
  RectifyQuestion,
  SavedSessionSummary,
  Varga,
} from './types';
