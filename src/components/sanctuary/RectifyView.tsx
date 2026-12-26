import { useEffect, useState } from 'react';
import { pushToast } from '../Feedback';
import { TimeClockInput } from '../TimeClockInput';
import {
  astrology,
  type BirthProfile,
  type RectifyAnswer,
  type RectifyCalibrationResult,
  type RectifyQuestion,
} from '../../services';
import type { RectifySensitivitySummary, Uncertainty } from '../../services/types';

interface QuestionState {
  value: string;
  skipped: boolean;
}

export function RectifyView({ profile, onDone }: { profile: BirthProfile | null; onDone?: () => void }) {
  const [uncertainty, setUncertainty] = useState<Uncertainty>(profile?.uncertaintyMinutes ?? 15);
  const [phase, setPhase] = useState<'ready' | 'loading' | 'questions' | 'calibrating' | 'result'>('ready');
  const [questions, setQuestions] = useState<RectifyQuestion[]>([]);
  const [summary, setSummary] = useState<RectifySensitivitySummary | null>(null);
  const [answers, setAnswers] = useState<Record<string, QuestionState>>({});
  const [calibration, setCalibration] = useState<RectifyCalibrationResult | null>(null);
  const [applyTime, setApplyTime] = useState(profile?.time ?? '');
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setPhase('ready');
    setQuestions([]);
    setSummary(null);
    setAnswers({});
    setCalibration(null);
    setApplyTime(profile?.time ?? '');
    setApplied(false);
    setError('');
  }, [profile?.id]);

  const prepare = async () => {
    if (!profile) return;
    setError('');
    setPhase('loading');
    try {
      const res = await astrology.prepareRectifyQuestions(profile, uncertainty);
      if (!res.questions.length) {
        setError('No sensitive Lagna or Navamsha boundaries were found within this uncertainty window. Your current birth time is already stable.');
        setPhase('ready');
        return;
      }
      setQuestions(res.questions);
      setSummary(res.summary ?? null);
      const initial: Record<string, QuestionState> = {};
      res.questions.forEach((q) => {
        initial[q.question_id] = { value: '', skipped: false };
      });
      setAnswers(initial);
      setPhase('questions');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan planetary boundaries right now.');
      setPhase('ready');
    }
  };

  const calibrate = async () => {
    if (!profile) return;
    setError('');
    const payload: RectifyAnswer[] = questions.map((q) => {
      const state = answers[q.question_id] ?? { value: '', skipped: true };
      const val = state.value.trim();
      return {
        question_id: q.question_id,
        value: val,
        skipped: state.skipped || !val,
      };
    });

    setPhase('calibrating');
    try {
      const sol = await astrology.calibrateBirthTime(profile, uncertainty, payload);
      setCalibration(sol);
      setApplyTime(sol.rectified_time || profile.time || '');
      setApplied(false);
      setPhase('result');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Calibration failed.');
      setPhase('questions');
    }
  };

  const applyCalibratedTime = async () => {
    if (!profile || profile.example || applying) return;
    const clean = applyTime.trim();
    if (!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(clean)) {
      setError('Enter a valid 24-hour time as HH:MM.');
      return;
    }
    setError('');
    setApplying(true);
    try {
      await astrology.applyRectifiedTime(profile, {
        rectifiedTime: clean,
        inputTime: calibration?.original_time || profile.inputTime || profile.time || clean,
        offsetMinutes: calibration?.offset_minutes ?? 0,
        confidence: calibration?.confidence ?? 'Calibrated',
        reasoning: calibration?.reasoning ?? '',
      });
      setApplied(true);
      pushToast(`Applied ${clean} to ${profile.name}'s chart. Kundali and Dasha refreshed.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save rectified birth time.');
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="stack">
      <div className="panel-head">
        <div>
          <p className="label">Astro-calibration</p>
          <h2>Birth time rectification</h2>
        </div>
      </div>
      <p>
        Answer 2 discriminative life-milestone questions generated from your Lagna, D9 Navamsha, and Dasha sensitivity scan to calibrate your exact birth minute.
      </p>

      {profile?.example && (
        <p className="notice">Aarav Verma is a fictional example chart. Switch to your own saved chart in Family Vault to save a rectified time.</p>
      )}

      <label className="field" htmlFor="btr-window">
        <span>Uncertainty window</span>
        <select
          id="btr-window"
          value={uncertainty}
          disabled={phase === 'loading' || phase === 'calibrating'}
          onChange={(event) => setUncertainty(Number(event.target.value) as Uncertainty)}
        >
          <option value={15}>±15 mins (Standard)</option>
          <option value={30}>±30 mins (Half-hour)</option>
          <option value={60}>±60 mins (Hour window)</option>
        </select>
      </label>

      {error && <p className="form-error" role="alert">{error}</p>}

      {phase === 'ready' && (
        <div className="row-actions">
          <button type="button" className="btn btn--primary" onClick={() => void prepare()} disabled={!profile}>
            Prepare questions
          </button>
          {onDone && <button type="button" className="btn btn--text" onClick={onDone}>Skip to dashboard</button>}
        </div>
      )}

      {phase === 'loading' && (
        <p className="notice" role="status">Scanning Lagna, Navamsha boundaries, and historical Dasha peaks across ±{uncertainty} minutes…</p>
      )}

      {phase === 'calibrating' && (
        <p className="notice" role="status">Running Bayesian multi-offset solver against candidate charts…</p>
      )}

      {phase === 'questions' && (
        <form className="stack" onSubmit={(event) => { event.preventDefault(); void calibrate(); }}>
          {summary && (
            <p className="notice">
              Scanned {summary.candidates_evaluated ?? 'candidate'} minutes · Base Lagna: {summary.lagna || '—'}
              {summary.d9_lagna ? ` · D9 Lagna: ${summary.d9_lagna}` : ''}
              {summary.sandhi ? ' · Borderline Sandhi detected' : ''}
            </p>
          )}
          {questions.map((q, idx) => {
            const state = answers[q.question_id] ?? { value: '', skipped: false };
            return (
              <fieldset key={q.question_id} className="btr-question-card">
                <legend>Question {idx + 1} of {questions.length}</legend>
                {q.detected_window && (
                  <p className="btr-meta">
                    <span className="mark">Window: {q.detected_window}</span>
                    {q.astrological_reason && <span>{q.astrological_reason}</span>}
                  </p>
                )}
                <h3>{q.headline}</h3>
                <p>{q.question_text}</p>
                <label className="field">
                  <span className="sr-only">{q.headline}</span>
                  {q.input_type === 'select' && q.options ? (
                    <select
                      disabled={state.skipped}
                      value={state.value}
                      onChange={(e) =>
                        setAnswers((curr) => ({ ...curr, [q.question_id]: { ...state, value: e.target.value } }))
                      }
                    >
                      <option value="">Select an option…</option>
                      {q.options.map((opt) => (
                        <option key={opt.id} value={opt.id}>{opt.label}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="month"
                      placeholder="YYYY-MM"
                      disabled={state.skipped}
                      value={state.value}
                      onChange={(e) =>
                        setAnswers((curr) => ({ ...curr, [q.question_id]: { ...state, value: e.target.value } }))
                      }
                    />
                  )}
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={state.skipped}
                    onChange={(e) =>
                      setAnswers((curr) => ({
                        ...curr,
                        [q.question_id]: { value: e.target.checked ? '' : state.value, skipped: e.target.checked },
                      }))
                    }
                  />
                  {q.skip_label || 'Not applicable / Skip'}
                </label>
              </fieldset>
            );
          })}
          <div className="row-actions">
            <button type="submit" className="btn btn--primary">Calibrate stars</button>
            <button type="button" className="btn btn--ghost" onClick={() => setPhase('ready')}>Back</button>
            {onDone && <button type="button" className="btn btn--text" onClick={onDone}>Keep original time</button>}
          </div>
        </form>
      )}

      {phase === 'result' && calibration && (
        <div role="status" className="stack">
          <div className="btr-result-card">
            <div className="panel-head">
              <div>
                <p className="label label--gold">{calibration.is_adjusted ? 'Calibrated Birth Time' : 'Confirmed Birth Time'}</p>
                <h3>
                  {calibration.rectified_time}
                  {calibration.is_adjusted && (
                    <span className="muted"> ({calibration.offset_minutes > 0 ? '+' : ''}{calibration.offset_minutes} min)</span>
                  )}
                </h3>
              </div>
              <span className="mark">{calibration.confidence}</span>
            </div>
            <p>{calibration.reasoning}</p>
          </div>

          {profile && !profile.example && (
            <div className="field">
              <span id="btr-apply-time-label">Time to apply <i>(HH : MM : SS)</i></span>
              <TimeClockInput
                id="btr-apply-time"
                labelledBy="btr-apply-time-label"
                value={applyTime}
                onChange={(next) => setApplyTime(next)}
              />
            </div>
          )}

          <div className="row-actions">
            {profile && !profile.example && (
              <button
                type="button"
                className="btn btn--primary"
                disabled={applying || applied}
                onClick={() => void applyCalibratedTime()}
              >
                {applied ? 'Applied to chart' : applying ? 'Saving…' : `Apply ${applyTime || calibration.rectified_time} to ${profile.name}'s chart`}
              </button>
            )}
            <button type="button" className="btn btn--ghost" onClick={() => setPhase('ready')}>Run again</button>
            {onDone && <button type="button" className="btn btn--ghost" onClick={onDone}>Go to dashboard</button>}
          </div>
        </div>
      )}
    </div>
  );
}
