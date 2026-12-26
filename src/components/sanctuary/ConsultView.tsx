import { useEffect, useRef, useState } from 'react';
import { Mic, Square, Send, X, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { LANGUAGES, QUESTION_CHIPS, SANCTUARY_TOPICS, type LanguageCode } from '../../content/site';
import { renderSafeMarkdown } from '../../lib/markdown';
import { dictationAvailable, listen } from '../../lib/speech';
import { uid } from '../../lib/uid';
import { ExampleMark } from '../Marks';
import { pushToast } from '../Feedback';
import {
  astrology,
  auth,
  ledger,
  PUBLISHED_QUESTION,
  type BirthProfile,
  type ChatEntry,
  type SavedSessionSummary,
} from '../../services';

type AssistantEntry = Extract<ChatEntry, { role: 'assistant' }>;

const INFLIGHT_KEY = 'dasha-astro.inflight-consult.v1';

interface InflightConsult {
  requestId: string;
  profileId: string;
  question: string;
  language: LanguageCode;
  startedAt: number;
}

function readInflight(): InflightConsult | null {
  try {
    const raw = sessionStorage.getItem(INFLIGHT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as InflightConsult;
    if (!parsed?.requestId || Date.now() - (parsed.startedAt || 0) > 10 * 60 * 1000) {
      sessionStorage.removeItem(INFLIGHT_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeInflight(value: InflightConsult | null) {
  try {
    if (value) sessionStorage.setItem(INFLIGHT_KEY, JSON.stringify(value));
    else sessionStorage.removeItem(INFLIGHT_KEY);
  } catch {
    // ignore
  }
}

function TraditionTabs({ entry }: { entry: AssistantEntry }) {
  const [openTab, setOpenTab] = useState<'parashari' | 'jaimini' | 'kp' | null>(null);
  const traditions = entry.traditions;
  if (!traditions) return null;
  const available = (
    [
      { id: 'parashari' as const, label: 'Parashari · BPHS', text: traditions.parashari },
      { id: 'jaimini' as const, label: 'Jaimini · Sutras', text: traditions.jaimini },
      { id: 'kp' as const, label: 'KP · Sub-Lords', text: traditions.kp },
    ] as const
  ).filter((item) => Boolean(item.text));

  if (available.length === 0) return null;
  const active = available.find((item) => item.id === openTab);

  return (
    <div className="tradition-tabs">
      <div className="sample-tabs" role="tablist" aria-label="Traditional breakdown">
        {available.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={openTab === item.id}
            onClick={() => setOpenTab((curr) => (curr === item.id ? null : item.id))}
          >
            {item.label}
          </button>
        ))}
      </div>
      {active?.text && (
        <div
          className="md-body tradition-tab-panel"
          dangerouslySetInnerHTML={{ __html: renderSafeMarkdown(active.text) }}
        />
      )}
    </div>
  );
}

function ReadingFeedback({
  profileId,
  entry,
}: {
  profileId: string;
  entry: AssistantEntry;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (entry.kind !== 'reading') return null;
  if (entry.feedbackSent) {
    return <p className="feedback-thanks">Feedback recorded (+1 credit awarded)</p>;
  }

  const submit = async () => {
    if (!text.trim() || submitting) return;
    setSubmitting(true);
    try {
      const receipt = await ledger.submitFeedback(text, entry.sessionId, entry.messageId);
      auth.updateMessage(profileId, entry.id, { feedbackSent: true });
      setOpen(false);
      setText('');
      pushToast(receipt.note);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not submit feedback.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) {
    return (
      <div className="feedback-row">
        <button type="button" className="btn btn--text btn--quiet" onClick={() => setOpen(true)}>
          Share feedback (+1 credit)
        </button>
      </div>
    );
  }

  return (
    <div className="feedback-box">
      <input
        type="text"
        placeholder="How accurate or helpful was this reading?"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            void submit();
          }
        }}
      />
      <div className="row-actions">
        <button type="button" className="btn btn--primary" disabled={submitting || !text.trim()} onClick={submit}>
          {submitting ? 'Sending…' : 'Submit (+1 credit)'}
        </button>
        <button type="button" className="btn btn--text" disabled={submitting} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

export function ConsultView({
  profile,
  signedIn,
  credits,
  messages,
  sessions = [],
  language,
  onLanguage,
  draft,
  onDraft,
  onGuestAppend,
}: {
  profile: BirthProfile | null;
  signedIn: boolean;
  credits: number | null;
  messages: ChatEntry[];
  sessions?: SavedSessionSummary[];
  language: LanguageCode;
  onLanguage: (code: LanguageCode) => void;
  draft: string;
  onDraft: (value: string) => void;
  onGuestAppend: (entry: ChatEntry) => void;
}) {
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');
  const [sending, setSending] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [progressMsg, setProgressMsg] = useState('');
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [loadedSession, setLoadedSession] = useState<{ id: string; title: string; entries: ChatEntry[] } | null>(null);
  const [loadingSessionId, setLoadingSessionId] = useState<string | null>(null);

  const scroller = useRef<HTMLDivElement>(null);
  const stopRef = useRef<{ stop: () => void } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activeReqIdRef = useRef<string | null>(null);

  const lang = LANGUAGES.find((item) => item.code === language) ?? LANGUAGES[0];
  const outOfCredits = signedIn && !profile?.example && credits === 0;
  const activeMessages = loadedSession ? loadedSession.entries : messages;

  useEffect(() => {
    const node = scroller.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [activeMessages.length, progressMsg]);

  useEffect(() => {
    setLoadedSession(null);
  }, [profile?.id]);

  useEffect(() => {
    if (!sending) {
      setElapsedSec(0);
      return;
    }
    const start = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sending]);

  useEffect(() => () => {
    stopRef.current?.stop();
    abortRef.current?.abort();
  }, []);

  // Reattach to an in-flight consultation automatically if the user reloads the page mid-analysis
  useEffect(() => {
    if (!signedIn || !profile || profile.example || sending) return;
    const pending = readInflight();
    if (!pending || pending.profileId !== profile.id) return;

    let cancelled = false;
    setSending(true);
    setProgressMsg('Reattaching to your in-flight reading…');
    setProgressPct(75);
    activeReqIdRef.current = pending.requestId;

    const resume = async () => {
      try {
        for (let i = 0; i < 60 && !cancelled; i++) {
          const res = await astrology.pollConsultStatus(pending.requestId);
          if (cancelled) return;
          if (res.status === 'completed' && res.reply) {
            writeInflight(null);
            auth.appendMessage(profile.id, {
              id: uid('msg'),
              role: 'user',
              text: pending.question,
              createdAt: new Date(pending.startedAt).toISOString(),
              language: pending.language,
            });
            auth.appendMessage(profile.id, {
              id: uid('msg'),
              role: 'assistant',
              kind: res.reply.kind,
              title: res.reply.title,
              body: res.reply.body,
              createdAt: new Date().toISOString(),
              markdown: res.reply.markdown,
              traditions: res.reply.traditions,
              sessionId: res.reply.sessionId,
              messageId: res.reply.messageId,
            });
            return;
          }
          if (res.status === 'refunded' || res.status === 'not_found') {
            writeInflight(null);
            if (res.status === 'refunded') {
              pushToast('Previous reading was refunded — 1 credit restored.');
            }
            return;
          }
          setProgressMsg('Synthesizing your 3-tradition reading (reattached)…');
          await new Promise((r) => window.setTimeout(r, 4000));
        }
      } catch {
        // leave storage cleared on error so user isn't stuck
        writeInflight(null);
      } finally {
        if (!cancelled) {
          activeReqIdRef.current = null;
          setSending(false);
          setProgressMsg('');
          setProgressPct(null);
        }
      }
    };

    void resume();
    return () => {
      cancelled = true;
    };
  }, [signedIn, profile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const append = (entry: ChatEntry) => {
    if (!profile) return;
    if (signedIn) auth.appendMessage(profile.id, entry);
    else onGuestAppend(entry);
  };

  const cancelActive = async () => {
    const reqId = activeReqIdRef.current;
    writeInflight(null);
    abortRef.current?.abort();
    abortRef.current = null;
    activeReqIdRef.current = null;
    setSending(false);
    setProgressMsg('');
    setProgressPct(null);
    if (reqId) {
      await astrology.cancelConsult(reqId);
      pushToast('Consultation cancelled.');
    }
  };

  const send = async (text: string, options?: { skipClarity?: boolean }) => {
    if (!profile || sending || outOfCredits) return;
    const question = text.trim();
    if (!question) return;

    setLoadedSession(null);
    setSending(true);
    setProgressMsg('Aligning the planets…');
    setProgressPct(5);
    onDraft('');

    const userEntry: ChatEntry = {
      id: uid('msg'),
      role: 'user',
      text: question,
      createdAt: new Date().toISOString(),
      language,
    };
    append(userEntry);

    const requestId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : uid('req');
    const controller = new AbortController();
    abortRef.current = controller;
    activeReqIdRef.current = requestId;
    if (signedIn && !profile.example) {
      writeInflight({ requestId, profileId: profile.id, question, language, startedAt: Date.now() });
    }

    try {
      const reply = await astrology.consult({
        profile,
        question,
        language,
        requestId,
        skipClarity: options?.skipClarity,
        signal: controller.signal,
        onProgress: (msg, pct) => {
          setProgressMsg(msg);
          if (typeof pct === 'number') setProgressPct(pct);
        },
      });

      const assistantEntry: ChatEntry = {
        id: uid('msg'),
        role: 'assistant',
        kind: reply.kind,
        title: reply.title,
        body: reply.body,
        createdAt: new Date().toISOString(),
        markdown: reply.markdown,
        traditions: reply.traditions,
        sessionId: reply.sessionId,
        messageId: reply.messageId,
        clarification: reply.clarification,
      };
      append(assistantEntry);
    } catch (err) {
      if (controller.signal.aborted) return;
      const errMsg = err instanceof Error ? err.message : 'Unable to complete the consultation. Please try again.';
      append({
        id: uid('msg'),
        role: 'assistant',
        kind: 'error',
        title: 'Consultation interrupted',
        body: errMsg,
        createdAt: new Date().toISOString(),
      });
    } finally {
      if (!controller.signal.aborted) {
        writeInflight(null);
      }
      abortRef.current = null;
      activeReqIdRef.current = null;
      setSending(false);
      setProgressMsg('');
      setProgressPct(null);
    }
  };

  const handleClarificationChoice = (choice: string, entry: AssistantEntry) => {
    if (sending) return;
    const c = entry.clarification;
    const orig = c?.originalQuestion || '';
    const isTimeline = c?.fieldType === 'timeline' || c?.inputType === 'date_range';
    let nextQuestion = choice;
    if (isTimeline && orig) {
      nextQuestion = `${orig}\nContext: Timeline: ${choice}`;
    } else if (c?.fieldType === 'topic') {
      nextQuestion = `What does my chart indicate about ${choice.toLowerCase()} timing and outlook?`;
    } else if (orig) {
      nextQuestion = `${orig}\nContext: ${choice}`;
    }
    void send(nextQuestion, { skipClarity: true });
  };

  const openSavedSession = async (item: SavedSessionSummary) => {
    setLoadingSessionId(item.id);
    try {
      const entries = await auth.loadSession(item.id);
      setLoadedSession({ id: item.id, title: item.title, entries });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not open saved reading.');
    } finally {
      setLoadingSessionId(null);
    }
  };

  const removeSavedSession = async (id: string) => {
    try {
      await auth.deleteSession(id);
      if (loadedSession?.id === id) setLoadedSession(null);
      pushToast('Reading deleted.');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not delete reading.');
    }
  };

  const toggleMic = () => {
    if (listening) {
      stopRef.current?.stop();
      setListening(false);
      return;
    }
    if (!dictationAvailable()) {
      setVoiceNote('Voice input is not available in this browser. Type your question instead.');
      return;
    }
    setVoiceNote(`${lang.label} · listening. Speak clearly.`);
    const handle = listen(lang.speech, {
      onPartial: (text) => onDraft(text),
      onFinal: (text) => onDraft(text),
      onError: (message) => {
        setVoiceNote(message);
        setListening(false);
      },
      onEnd: () => setListening(false),
    });
    if (!handle) {
      setListening(false);
      return;
    }
    stopRef.current = handle;
    setListening(true);
  };

  return (
    <div className="consult">
      <div className="panel-head">
        <div>
          <p className="label">Ask Dasha</p>
          <h2>{profile ? `Namaste${profile.example ? '' : `, ${profile.name.split(' ')[0]}`}` : 'Namaste, Seeker'}</h2>
        </div>
        <div className="row-actions">
          {loadedSession && (
            <button type="button" className="btn btn--ghost" onClick={() => setLoadedSession(null)}>
              New inquiry
            </button>
          )}
          {profile?.example && <ExampleMark />}
        </div>
      </div>

      <div className="thread" ref={scroller} aria-live="polite">
        {activeMessages.length === 0 && !sending && (
          <div className="zero">
            <p className="zero-title">Ask in plain language.</p>
            <p className="muted">
              {profile?.example
                ? 'Viewing the published Aarav Verma illustration. Click “Show published example” below, or sign in to compute live 3-tradition readings for your own chart.'
                : 'Each consultation runs live Swiss Ephemeris transits and synthesizes Parashari Vimshottari, Jaimini Chara Dasha, and KP Sub-Lord timing (1 credit).'}
            </p>
            <div className="chips" role="group" aria-label="Try asking">
              {SANCTUARY_TOPICS.map((topic) => (
                <button key={topic.label} type="button" className="chip chip--block" onClick={() => onDraft(topic.prompt)}>
                  <strong>{topic.label}</strong>
                  <span>{topic.hint}</span>
                </button>
              ))}
              {QUESTION_CHIPS.map((chip) => (
                <button key={chip.label} type="button" className="chip" onClick={() => onDraft(chip.prompt)}>{chip.label}</button>
              ))}
            </div>
            {profile?.example && (
              <div className="row-actions">
                <button type="button" className="btn btn--ghost" onClick={() => void send(PUBLISHED_QUESTION)}>
                  Show published example
                </button>
                {!signedIn && <Link className="btn btn--primary" to="/signup">Begin free — 10 credits</Link>}
              </div>
            )}
          </div>
        )}

        {signedIn && sessions.length > 0 && activeMessages.length === 0 && !sending && (
          <div className="past-questions">
            <p className="label">Saved readings ({sessions.length})</p>
            <ul>
              {sessions.slice(0, 8).map((item) => (
                <li key={item.id} className="saved-session-row">
                  <button
                    type="button"
                    className="saved-session-open"
                    disabled={loadingSessionId === item.id}
                    onClick={() => void openSavedSession(item)}
                  >
                    <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time>
                    <span className="saved-session-title">{loadingSessionId === item.id ? 'Loading reading…' : item.title}</span>
                  </button>
                  <button
                    type="button"
                    className="icon-btn saved-session-delete"
                    aria-label="Delete saved reading"
                    onClick={() => void removeSavedSession(item.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {activeMessages.map((message) =>
          message.role === 'user' ? (
            <article id={`msg-${message.id}`} key={message.id} className="bubble bubble--user">
              <span className="label">You · {LANGUAGES.find((item) => item.code === message.language)?.label ?? 'English'}</span>
              <p>{message.text}</p>
            </article>
          ) : (
            <article
              key={message.id}
              className={
                message.kind === 'published-example'
                  ? 'bubble bubble--example'
                  : message.kind === 'error'
                    ? 'bubble bubble--error'
                    : 'bubble'
              }
            >
              <span className="label">
                {message.kind === 'published-example'
                  ? 'Published example'
                  : message.kind === 'reading'
                    ? 'Dasha Synthesis'
                    : message.kind === 'clarification'
                      ? 'Clarification'
                      : message.kind === 'error'
                        ? 'Error'
                        : 'Notice'}
              </span>
              <h3>{message.title}</h3>
              {message.markdown ? (
                <div
                  className="md-body"
                  dangerouslySetInnerHTML={{ __html: renderSafeMarkdown(message.body) }}
                />
              ) : (
                message.body.split('\n').map((line, index) => <p key={index}>{line || '\u00a0'}</p>)
              )}
              {message.clarification && (
                <div className="chips" role="group" aria-label="Clarification choices">
                  {message.clarification.options.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      className="chip"
                      disabled={sending}
                      onClick={() => handleClarificationChoice(opt, message)}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              )}
              <TraditionTabs entry={message} />
              {profile && signedIn && !loadedSession && (
                <ReadingFeedback profileId={profile.id} entry={message} />
              )}
            </article>
          ),
        )}

        {sending && (
          <article className="bubble bubble--progress" role="status" aria-live="polite">
            <div className="progress-head">
              <span className="label label--gold">
                Consulting Jyotish Engine{elapsedSec > 0 ? ` · ${Math.floor(elapsedSec / 60)}:${String(elapsedSec % 60).padStart(2, '0')}` : ''}
              </span>
              <button type="button" className="btn btn--text btn--quiet" onClick={() => void cancelActive()}>
                <X size={13} /> Cancel
              </button>
            </div>
            <p>{progressMsg || 'Calculating planetary positions & dasha windows…'}</p>
            <div className="dasha-bar">
              <i style={{ width: `${Math.min(98, Math.max(8, progressPct ?? 20))}%` }} />
            </div>
          </article>
        )}
      </div>

      {!profile && signedIn && (
        <p className="notice">Add a birth chart in Family Vault, or open the published example, before asking.</p>
      )}
      {!profile && !signedIn && (
        <p className="notice">
          <Link to="/signup">Sign in</Link> and save a birth chart to begin live consultations.
        </p>
      )}
      {outOfCredits && (
        <p className="notice">
          0 credits remaining — earn free credits via daily check-in or choose a pack. <Link to="/app?panel=credits">Open credits</Link>
        </p>
      )}

      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          void send(draft);
        }}
      >
        <label className="sr-only" htmlFor="chat-input">Your question</label>
        <textarea
          id="chat-input"
          rows={2}
          lang={lang.speech}
          placeholder={lang.placeholder}
          value={draft}
          disabled={!profile || outOfCredits || sending}
          onChange={(event) => onDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              void send(draft);
            }
          }}
        />
        <div className="composer-bar">
          <label className="lang-select">
            <span className="sr-only">Answer language</span>
            <select
              value={language}
              aria-label="Answer language"
              onChange={(event) => onLanguage(event.target.value as LanguageCode)}
            >
              {LANGUAGES.map((item) => <option key={item.code} value={item.code}>{item.native}</option>)}
            </select>
            <span>Answer in: {lang.native}</span>
          </label>
          <div className="composer-actions">
            <button
              type="button"
              className="icon-btn"
              aria-pressed={listening}
              aria-label={listening ? 'Stop voice input' : 'Start voice input'}
              onClick={toggleMic}
            >
              {listening ? <Square size={15} /> : <Mic size={15} strokeWidth={1.6} />}
            </button>
            <button
              type="submit"
              className={draft.trim() && !outOfCredits && !sending ? 'search-go is-active' : 'search-go'}
              aria-label="Send question"
              disabled={!profile || !draft.trim() || sending || outOfCredits}
            >
              <Send size={16} strokeWidth={1.6} />
            </button>
          </div>
        </div>
        <p className="voice-note" role="status">{listening ? `Dasha is listening in ${lang.label}… Speak clearly.` : voiceNote}</p>
      </form>
    </div>
  );
}
