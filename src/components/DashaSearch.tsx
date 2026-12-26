import { createPortal } from 'react-dom';
import { FormEvent, useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, X } from 'lucide-react';
import { QUESTION_CHIPS } from '../content/site';
import { formatDobInput, parseDob } from '../lib/dob';
import { useAccount } from '../lib/useAccount';
import { savePending, type PendingBirth } from '../services/pending';
import { PlaceAutocomplete } from './PlaceAutocomplete';
import { TimeClockInput } from './TimeClockInput';

type Status = 'idle' | 'open' | 'ready';
const EMPTY: PendingBirth = {
  date: '',
  time: '',
  unknownTime: false,
  place: '',
  question: '',
  tzOffset: '+05:30',
  tzName: undefined,
  lat: null,
  lon: null,
};

export function composeHandoff(d: PendingBirth) {
  const time = d.unknownTime || !d.time ? 'time unknown / approximate' : d.time;
  const question = d.question.trim() || 'What does my current Mahadasha indicate?';
  return `Birth details — Date: ${d.date}, Time: ${time}, Place: ${d.place.trim()}. Question: ${question}`;
}

/** Birth-details search on the landing page. Captures birth coordinates and hands off smoothly to signup or the vault. */
export function DashaSearch() {
  const navigate = useNavigate();
  const account = useAccount();
  const [status, setStatus] = useState<Status>('idle');
  const [details, setDetails] = useState<PendingBirth>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof PendingBirth, string>>>({});
  const id = useId();
  const firstField = useRef<HTMLInputElement>(null);
  const parsedDob = details.date.trim() ? parseDob(details.date) : null;

  useEffect(() => { if (status === 'open') firstField.current?.focus(); }, [status]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && status !== 'idle') setStatus('idle'); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [status]);

  const set = <K extends keyof PendingBirth>(key: K, value: PendingBirth[K]) => {
    setDetails((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next: typeof errors = {};
    const dobCheck = parseDob(details.date);
    if (!dobCheck.ok) next.date = dobCheck.error;
    if (!details.unknownTime && !details.time) next.time = 'Select a time of birth, or mark it as unknown';
    else if (!details.unknownTime && !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(details.time)) next.time = 'Select a valid time of birth';
    if (details.place.trim().length < 2) next.place = 'Enter your birthplace (city)';
    setErrors(next);
    if (Object.keys(next).length) return;
    const normalizedDetails: PendingBirth = {
      ...details,
      date: dobCheck.ok ? dobCheck.apiValue : details.date.trim(),
    };
    setDetails(normalizedDetails);
    savePending(normalizedDetails);
    setStatus('ready');
  };

  const continueTo = () => {
    if (account) navigate('/app?panel=vault&prefill=1');
    else navigate('/signup');
  };

  return (
    <div className="search" data-status={status}>
      <button type="button" className="search-pill" onClick={() => setStatus('open')} aria-haspopup="dialog" aria-expanded={status !== 'idle'} aria-label="Find my Dasha">
        <span className="search-placeholder">Find my Dasha</span>
        <span className="search-go" aria-hidden><ArrowRight size={18} strokeWidth={1.4} /></span>
      </button>

      {status !== 'idle' && createPortal(
        <div className="search-overlay" data-lenis-prevent onClick={(event) => { if (event.target === event.currentTarget) setStatus('idle'); }}>
          {status === 'open' && (
            <form className="search-panel glass" onSubmit={submit} noValidate role="dialog" aria-label="Birth details" aria-describedby={`${id}-note`}>
              <div className="search-head">
                <span className="label">Birth coordinates</span>
                <button type="button" className="icon-btn" onClick={() => setStatus('idle')} aria-label="Close birth details"><X size={16} strokeWidth={1.4} /></button>
              </div>
              <div className="search-fields">
                <label className="field">
                  <span>Date of birth <i>(DD/MM/YY)</i></span>
                  <input
                    ref={firstField}
                    type="text"
                    inputMode="numeric"
                    placeholder="DD/MM/YY"
                    maxLength={10}
                    autoComplete="bday"
                    value={details.date}
                    onChange={(event) => set('date', formatDobInput(event.target.value, details.date))}
                    aria-invalid={!!errors.date}
                  />
                  {!errors.date && parsedDob?.ok && <span className="field-hint">{parsedDob.humanLabel}</span>}
                  {errors.date && <em role="alert">{errors.date}</em>}
                </label>
                <div className="field">
                  <span id={`${id}-time-label`}>Time of birth <i>(HH : MM : SS)</i></span>
                  <TimeClockInput
                    id={`${id}-time`}
                    labelledBy={`${id}-time-label`}
                    value={details.time}
                    disabled={details.unknownTime}
                    invalid={!!errors.time}
                    onChange={(next) => set('time', next)}
                  />
                  <label className="check"><input type="checkbox" checked={details.unknownTime} onChange={(event) => set('unknownTime', event.target.checked)} /> Not sure of exact time</label>
                  {errors.time && <em role="alert">{errors.time}</em>}
                </div>
                <div className="field field--wide">
                  <label htmlFor={`${id}-place`}><span>Birthplace</span></label>
                  <PlaceAutocomplete
                    id={`${id}-place`}
                    value={details.place}
                    date={parsedDob?.ok ? parsedDob.iso : details.date}
                    time={details.unknownTime ? '12:00' : details.time}
                    tzOffset={details.tzOffset}
                    tzName={details.tzName}
                    invalid={!!errors.place}
                    onChangeText={(text) => setDetails((c) => ({ ...c, place: text, lat: null, lon: null }))}
                    onSelectPlace={(selected) =>
                      setDetails((c) => ({
                        ...c,
                        place: selected.name,
                        lat: selected.lat,
                        lon: selected.lon,
                        tzOffset: selected.tz_offset || c.tzOffset || '+05:30',
                        tzName: selected.tz_name || selected.timezone,
                      }))
                    }
                  />
                  {errors.place && <em role="alert">{errors.place}</em>}
                </div>
                <label className="field field--wide">
                  <span>Your question <i>(optional)</i></span>
                  <input type="text" placeholder="Ask in plain language" value={details.question} onChange={(event) => set('question', event.target.value)} />
                </label>
              </div>
              <div className="chips" role="group" aria-label="Try asking">
                {QUESTION_CHIPS.map((chip) => (
                  <button type="button" key={chip.label} className="chip" aria-pressed={details.question === chip.prompt} onClick={() => set('question', chip.prompt)}>{chip.label}</button>
                ))}
              </div>
              <div className="search-foot">
                <p id={`${id}-note`} className="note">Your birth coordinates carry directly into your account to compute your live Swiss Ephemeris Kundali and Vimshottari Dasha.</p>
                <button type="submit" className="search-go search-go--submit" aria-label="Continue"><ArrowRight size={18} strokeWidth={1.4} /></button>
              </div>
            </form>
          )}
          {status === 'ready' && (
            <div className="search-panel glass search-ready" role="status" aria-live="polite">
              <div className="search-head">
                <span className="label label--gold">Birth coordinates ready</span>
                <button type="button" className="icon-btn" onClick={() => setStatus('idle')} aria-label="Close"><X size={16} strokeWidth={1.4} /></button>
              </div>
              <p className="ready-text">{composeHandoff(details)}</p>
              <p className="note">Continue to {account ? 'save this chart in your Family Vault and run a live reading' : 'sign in with your mobile number — new accounts receive 10 complimentary consultation credits'}.</p>
              <div className="ready-actions">
                <button type="button" className="btn btn--primary" onClick={continueTo}>{account ? 'Save to Family Vault' : 'Continue — 10 free credits'}</button>
                <button type="button" className="btn btn--text" onClick={() => setStatus('open')}>Edit</button>
                {!account && <Link className="link-arrow" to="/login">Already registered?</Link>}
              </div>
            </div>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
}
