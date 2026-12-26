/**
 * Firebase Web Auth setup for `dasha-astro-5e819` (Phone OTP + ID Token).
 */
import { getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  onAuthStateChanged,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signOut as firebaseSignOut,
  type ConfirmationResult,
  type User,
} from 'firebase/auth';
import { FIREBASE_CONFIG, isLocalHostname } from './config';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
export const firebaseAuth = getAuth(app);
firebaseAuth.languageCode = 'en';

let authReadyResolved = false;
const authReadyPromise = new Promise<User | null>((resolve) => {
  const unsubscribe = onAuthStateChanged(firebaseAuth, (user) => {
    authReadyResolved = true;
    unsubscribe();
    resolve(user);
  });
});

export async function waitForAuthReady(timeoutMs = 4000): Promise<User | null> {
  if (authReadyResolved) return firebaseAuth.currentUser;
  return Promise.race([
    authReadyPromise,
    new Promise<User | null>((resolve) => window.setTimeout(() => resolve(firebaseAuth.currentUser), timeoutMs)),
  ]);
}

export async function getFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  if (!authReadyResolved) {
    await waitForAuthReady(3500);
  }
  const user = firebaseAuth.currentUser;
  if (!user) return null;
  try {
    return await Promise.race([
      user.getIdToken(forceRefresh),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 5000)),
    ]);
  } catch {
    return null;
  }
}

export const RECAPTCHA_CONTAINER_ID = 'dasha-recaptcha-container';
let recaptchaVerifier: RecaptchaVerifier | null = null;

function createRecaptchaWidgetElement(): HTMLElement {
  // Always mount inside a fresh child element so we NEVER replace a React-managed DOM node.
  let host = document.getElementById(RECAPTCHA_CONTAINER_ID);
  if (!host) {
    host = document.createElement('div');
    host.id = RECAPTCHA_CONTAINER_ID;
    document.body.appendChild(host);
  }
  host.innerHTML = '';
  const child = document.createElement('div');
  host.appendChild(child);
  return child;
}

export function clearRecaptcha() {
  if (recaptchaVerifier) {
    try {
      recaptchaVerifier.clear();
    } catch {
      // ignore teardown errors
    }
    recaptchaVerifier = null;
  }
  const host = document.getElementById(RECAPTCHA_CONTAINER_ID);
  if (host) host.innerHTML = '';
}

function getFirebaseErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    return String((error as { code?: unknown }).code ?? '');
  }
  return '';
}

async function attemptSendOtp(phoneE164: string, disableAppVerification: boolean): Promise<ConfirmationResult> {
  clearRecaptcha();
  try {
    firebaseAuth.settings.appVerificationDisabledForTesting = disableAppVerification;
  } catch {
    // ignore if unsupported
  }
  const container = createRecaptchaWidgetElement();
  recaptchaVerifier = new RecaptchaVerifier(firebaseAuth, container, {
    size: 'invisible',
    badge: 'bottomright',
    callback: () => {},
    'expired-callback': () => {
      clearRecaptcha();
    },
  });
  return signInWithPhoneNumber(firebaseAuth, phoneE164, recaptchaVerifier);
}

export async function sendPhoneOtp(phoneE164: string): Promise<ConfirmationResult> {
  const local = isLocalHostname();
  try {
    // On localhost, try Firebase's test-number mode first (matches astro-main/frontend/src/firebase.js),
    // which lets Firebase Console test phone numbers (e.g. +919999900000 / 123456) verify immediately.
    return await attemptSendOtp(phoneE164, local);
  } catch (err) {
    const code = getFirebaseErrorCode(err);
    // If on localhost and the user entered a real (non-test) phone number, Firebase rejects the
    // testing verifier with captcha-check-failed / invalid-app-credential; automatically fall back to live reCAPTCHA.
    if (local && (code === 'auth/captcha-check-failed' || code === 'auth/invalid-app-credential')) {
      try {
        return await attemptSendOtp(phoneE164, false);
      } catch (fallbackErr) {
        clearRecaptcha();
        throw new Error(formatFirebaseAuthError(fallbackErr, 'send'));
      }
    }
    clearRecaptcha();
    throw new Error(formatFirebaseAuthError(err, 'send'));
  }
}

export async function signOutFirebase() {
  clearRecaptcha();
  try {
    await firebaseSignOut(firebaseAuth);
  } catch {
    // ignore
  }
}

export function formatFirebaseAuthError(error: unknown, context: 'send' | 'verify' = 'send'): string {
  const code = getFirebaseErrorCode(error);
  switch (code) {
    case 'auth/invalid-verification-code':
      return "That code didn't match. Check the SMS and try again, or resend a new code.";
    case 'auth/code-expired':
      return 'Verification code expired — tap Resend code to get a new one.';
    case 'auth/too-many-requests':
      return 'Too many requests from this device right now. Please wait a few minutes and try again.';
    case 'auth/network-request-failed':
      return 'Network connection issue. Please check your internet and try again.';
    case 'auth/session-expired':
      return 'Your session expired. Please sign in again to continue.';
    case 'auth/invalid-phone-number':
      return 'Please enter a valid mobile phone number.';
    case 'auth/quota-exceeded':
      return 'SMS verification quota reached for now. Please try again shortly.';
    case 'auth/captcha-check-failed':
    case 'auth/invalid-app-credential':
      return 'App verification failed for this number/origin. On localhost, use a Firebase whitelisted test number or verify authorized domains in Firebase Console.';
    case 'auth/unauthorized-domain':
      return 'This domain is not yet authorized in Firebase Authentication settings (dasha-astro-5e819).';
    default:
      if (context === 'verify') {
        return "That code didn't match. Check the SMS and try again, or resend a new code.";
      }
      if (error instanceof Error && error.message) return error.message;
      return 'Verification could not be completed. Please try again.';
  }
}
