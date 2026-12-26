import { FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Moon, Sun } from 'lucide-react';
import { WELCOME_CREDITS } from '../content/site';
import { BirthForm, emptyDraft, toProfileDraft, validateDraft, type BirthDraft } from '../components/BirthForm';
import { pushToast, ToastRegion } from '../components/Feedback';
import { OtpInput, PhoneBlocksInput } from '../components/OtpInput';
import { RectifyView } from '../components/sanctuary/RectifyView';
import { StaticSky } from '../components/StaticSky';
import { isoToDisplayDob } from '../lib/dob';
import { toggleTheme, useTheme } from '../lib/theme';
import { useAuthState } from '../lib/useAccount';
import { astrology, auth, formatDestination, validatePhone } from '../services';
import { guestHasQuestion, readGuestThreads } from '../lib/guestThreads';
import { clearPending, readPending } from '../services/pending';

type Phase = 'phone' | 'code' | 'profile' | 'welcome' | 'returning' | 'btr';

const FIXED_DIAL_CODE = '+91' as const;

export function AuthPage({ intent }: { intent: 'login' | 'signup' }) {
  const navigate = useNavigate();
  const { account, loading: authLoading, needsSignup, pendingPhone } = useAuthState();
  const [params] = useSearchParams();
  const pack = params.get('pack');
  const pending = readPending();
  const [phase, setPhase] = useState<Phase>('phone');
  const [phoneSlots, setPhoneSlots] = useState<string[]>(() => Array(10).fill(''));
  const [destination, setDestination] = useState('');
  const [otpSlots, setOtpSlots] = useState<string[]>(() => Array(6).fill(''));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const [draft, setDraft] = useState<BirthDraft>(() => emptyDraft({
    date: isoToDisplayDob(pending?.date ?? ''),
    time: pending?.time ?? '',
    timeUnknown: pending?.unknownTime ?? false,
    place: pending?.place ?? '',
    tzOffset: pending?.tzOffset ?? '+05:30',
    tzName: pending?.tzName,
    lat: pending?.lat ?? null,
    lon: pending?.lon ?? null,
  }));
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof BirthDraft, string>>>({});
  const [newNumber, setNewNumber] = useState(false);
  const [keepPreview, setKeepPreview] = useState(false);
  const previewWaiting = guestHasQuestion();
  const verifyingRef = useRef(false);
  const dialCode = FIXED_DIAL_CODE;
  const nationalNumber = phoneSlots.join('');
  const code = otpSlots.join('');
  const theme = useTheme();

  useEffect(() => {
    document.title = intent === 'login' ? 'Sign in — Dasha Astro' : 'Begin free — Dasha Astro';
  }, [intent]);

  // Resume smoothly if Firebase session is already active
  useEffect(() => {
    if (authLoading) return;
    if (account && phase === 'phone') {
      navigate(pack ? `/app?panel=credits&pack=${encodeURIComponent(pack)}` : '/app', { replace: true });
      return;
    }
    if (needsSignup && (phase === 'phone' || phase === 'code')) {
      if (pendingPhone?.nationalNumber) {
        const digits = pendingPhone.nationalNumber.replace(/\D/g, '').slice(0, 10);
        setPhoneSlots(Array.from({ length: 10 }, (_, i) => digits[i] || ''));
      }
      setNewNumber(true);
      setPhase('profile');
    }
  }, [authLoading, account, needsSignup, pendingPhone, phase, navigate, pack]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = window.setTimeout(() => setResendIn((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendIn]);

  const destinationFor = () => formatDestination({ dialCode, nationalNumber });
  const nextPath = () => (pack ? `/app?panel=credits&pack=${encodeURIComponent(pack)}` : '/app');

  const enter = () => {
    const question = readPending()?.question ?? '';
    if (keepPreview && account?.activeProfileId) {
      Object.values(readGuestThreads()).flat().forEach((entry) => auth.appendMessage(account.activeProfileId!, entry));
    }
    clearPending();
    navigate(nextPath(), { state: { question: keepPreview ? '' : question } });
  };

  const sendCode = async (event?: FormEvent, resent = false) => {
    event?.preventDefault();
    setError('');
    const phoneError = validatePhone({ dialCode, nationalNumber });
    if (phoneError) {
      setError(phoneError);
      return;
    }
    setBusy(true);
    try {
      const result = await auth.requestCode({ dialCode, nationalNumber });
      setDestination(result.destination);
      setPhase('code');
      setResendIn(30);
      setOtpSlots(Array(6).fill(''));
      if (resent) pushToast('Verification code resent');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The verification code could not be sent.');
    } finally {
      setBusy(false);
    }
  };

  const verifyCodeValue = async (candidate: string) => {
    if (verifyingRef.current) return;
    setError('');
    if (!/^\d{6}$/.test(candidate)) {
      setError('Enter the 6-digit verification code.');
      return;
    }
    verifyingRef.current = true;
    setBusy(true);
    try {
      const result = await auth.verifyCode({ dialCode, nationalNumber, code: candidate });
      if (result.status === 'existing') {
        // Warm chart & dasha caches in background for immediate sanctuary readiness
        const acc = auth.getAccount();
        const activeProf = acc?.profiles.find((p) => p.id === acc.activeProfileId);
        if (activeProf && !activeProf.example) {
          astrology.chart(activeProf, 'D1').catch(() => {});
          astrology.dasha(activeProf).catch(() => {});
        }
        if (intent === 'signup') {
          setPhase('returning');
          return;
        }
        const question = readPending()?.question ?? '';
        const hasBirth = !!readPending()?.date;
        navigate(hasBirth ? '/app?panel=vault&prefill=1' : nextPath(), { state: { question } });
        return;
      }
      setNewNumber(true);
      setPhase('profile');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The code could not be verified.');
    } finally {
      verifyingRef.current = false;
      setBusy(false);
    }
  };

  const verify = async (event: FormEvent) => {
    event.preventDefault();
    await verifyCodeValue(code);
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors = validateDraft(draft);
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setBusy(true);
    setError('');
    try {
      const createdAccount = await auth.completeSignup(toProfileDraft(draft));
      const activeProf = createdAccount.profiles.find((p) => p.id === createdAccount.activeProfileId);
      if (activeProf && !activeProf.example) {
        // Prefetch Swiss Ephemeris chart & Vimshottari Dasha while user sees Welcome screen
        astrology.chart(activeProf, 'D1').catch(() => {});
        astrology.dasha(activeProf).catch(() => {});
      }
      setPhase('welcome');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Your account could not be created.');
    } finally {
      setBusy(false);
    }
  };

  const active = account?.profiles.find((profile) => profile.id === account.activeProfileId) ?? null;

  return (
    <div className="auth-screen">
      <div className="scene-layer" aria-hidden><StaticSky /><div className="vignette" /></div>
      <a className="skip" href="#auth-card">Skip to sign in</a>
      <header className="auth-bar">
        <Link to="/" className="nav-brand">DASHA<span>·</span>ASTRO</Link>
        <div className="auth-bar-actions">
          <button
            type="button"
            className="theme-icon-btn"
            aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
            title={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
            onClick={() => toggleTheme()}
          >
            {theme === 'light' ? <Moon size={16} strokeWidth={1.6} /> : <Sun size={16} strokeWidth={1.6} />}
          </button>
          <Link className="auth-bar-link" to={intent === 'login' ? '/signup' : '/login'}>
            {intent === 'login' ? 'Begin free' : 'Log in'}
          </Link>
        </div>
      </header>
      <main className="auth-card glass" id="auth-card">
        <p className="label label--gold">
          {phase === 'phone'
            ? 'Step 1 of 2 · Phone'
            : phase === 'code'
              ? 'Step 2 of 2 · Verify'
              : phase === 'profile'
                ? 'Step 3 of 3 · Birth Chart'
                : 'Account'}
        </p>

        {phase === 'phone' && (
          <form onSubmit={sendCode} noValidate>
            <h1>{intent === 'login' ? 'Sign in to Dasha Astro' : 'Create your free account'}</h1>
            <p>Enter your mobile number. We’ll text you a 6-digit verification code. No password needed.</p>
            <div className="field phone-field">
              <span>Mobile number</span>
              <div className="phone-row phone-row--fixed">
                <div className="dial-badge" aria-label="Country code +91 India">+91 (IN)</div>
                <PhoneBlocksInput
                  slots={phoneSlots}
                  disabled={busy}
                  invalid={!!error}
                  onChange={(next) => {
                    setPhoneSlots(next);
                    if (error) setError('');
                  }}
                />
              </div>
            </div>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="btn btn--primary btn--lg auth-submit" type="submit" disabled={busy}>
              {busy ? 'Sending code…' : 'Send verification code'}
            </button>
          </form>
        )}

        {phase === 'code' && (
          <form onSubmit={verify} noValidate>
            <h1>Enter the code</h1>
            <p>Verification code sent to {destination || destinationFor()}.</p>
            <div className="field">
              <span>6-digit code</span>
              <OtpInput
                slots={otpSlots}
                disabled={busy}
                invalid={!!error}
                onChange={(next) => {
                  setOtpSlots(next);
                  if (error) setError('');
                }}
                onComplete={(completed) => {
                  void verifyCodeValue(completed);
                }}
              />
            </div>
            <p className="muted">
              {resendIn > 0 ? `Resend code in ${resendIn}s` : <button type="button" className="btn btn--text" disabled={busy} onClick={() => sendCode(undefined, true)}>Resend code</button>}
            </p>
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="row-actions">
              <button className="btn btn--primary" type="submit" disabled={busy || code.length !== 6}>
                {busy ? 'Verifying…' : 'Verify code'}
              </button>
              <button className="btn btn--text" type="button" disabled={busy} onClick={() => { setPhase('phone'); setOtpSlots(Array(6).fill('')); setError(''); }}>
                Change number
              </button>
            </div>
          </form>
        )}

        {phase === 'profile' && (
          <form onSubmit={create} noValidate>
            <h1>{newNumber && intent === 'login' ? 'Complete your birth profile' : 'Your birth chart'}</h1>
            <p>
              {newNumber && intent === 'login'
                ? `Welcome! Complete your birth coordinates to set up your Kundali. New accounts include ${WELCOME_CREDITS} complimentary credits that never expire.`
                : `Enter your birth coordinates once to compute your Swiss Ephemeris Kundali and Vimshottari Dasha. Includes ${WELCOME_CREDITS} complimentary credits.`}
            </p>
            <BirthForm idPrefix="signup" draft={draft} errors={fieldErrors} onChange={(next) => { setDraft(next); setFieldErrors({}); }} showRelationship={false} />
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="btn btn--primary btn--lg" type="submit" disabled={busy}>
              {busy ? 'Setting up your chart…' : 'Continue'}
            </button>
          </form>
        )}

        {phase === 'welcome' && (
          <div className="stack">
            <h1>Welcome, {draft.name.trim().split(' ')[0] || 'seeker'}</h1>
            <p>Your Swiss Ephemeris Kundali and Vimshottari Dasha timeline are ready.</p>
            <p>{account?.credits ?? WELCOME_CREDITS} complimentary credits are active on your account and never expire.</p>
            {previewWaiting && (
              <label className="check">
                <input type="checkbox" checked={keepPreview} onChange={(event) => setKeepPreview(event.target.checked)} />
                Keep your preview question in {draft.name.trim().split(' ')[0] || 'this'}&apos;s thread?
              </label>
            )}
            <div className="row-actions">
              <button type="button" className="btn btn--primary" onClick={enter}>Go to dashboard</button>
              <button type="button" className="btn btn--ghost" onClick={() => setPhase('btr')}>Birth time rectification</button>
            </div>
          </div>
        )}

        {phase === 'returning' && (
          <div className="stack">
            <h1>Welcome back</h1>
            <p>Welcome back — this mobile number already has an account ({account?.credits ?? 0} credits available).</p>
            <button type="button" className="btn btn--primary" onClick={() => navigate(nextPath())}>Go to dashboard</button>
          </div>
        )}

        {phase === 'btr' && (
          <RectifyView profile={active} onDone={enter} />
        )}
        <div id="dasha-recaptcha-container" />
      </main>
      <ToastRegion />
    </div>
  );
}
