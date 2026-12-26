import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CREDIT_EXPLAINER, CREDIT_PACKS, CREDITS_NOTE, WELCOME_CREDITS } from '../../content/site';
import { ledger, type Account } from '../../services';
import { ConfirmDialog, pushToast } from '../Feedback';

function todayStamp() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function CreditsView({ account, highlight }: { account: Account | null; highlight: string | null }) {
  const [pending, setPending] = useState<string | null>(null);
  const [receipt, setReceipt] = useState('');
  const [error, setError] = useState('');
  const [confirmId, setConfirmId] = useState<'starter' | 'pro' | 'family' | null>(null);
  const [feedbackText, setFeedbackText] = useState('');
  const pack = CREDIT_PACKS.find((item) => item.id === confirmId);
  const checkedIn = account?.lastCheckIn === todayStamp();

  const buy = async (id: 'starter' | 'pro' | 'family') => {
    setError('');
    setReceipt('');
    setPending(id);
    setConfirmId(null);
    try {
      const result = await ledger.purchase(id);
      setReceipt(result.note);
      pushToast(`+${result.granted} credits added.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete credit recharge.');
    } finally {
      setPending(null);
    }
  };

  const checkIn = async () => {
    setError('');
    setReceipt('');
    setPending('checkin');
    try {
      const result = await ledger.checkIn();
      setReceipt(result.note);
      pushToast(result.granted > 0 ? "+1 credit for today's check-in" : result.note);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Daily check-in failed.');
    } finally {
      setPending(null);
    }
  };

  const sendFeedback = async () => {
    if (!feedbackText.trim() || pending) return;
    setError('');
    setReceipt('');
    setPending('feedback');
    try {
      const result = await ledger.submitFeedback(feedbackText);
      setFeedbackText('');
      setReceipt(result.note);
      pushToast('+1 credit awarded for your feedback.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit feedback.');
    } finally {
      setPending(null);
    }
  };

  const copyReferral = async () => {
    if (!account?.referralCode) return;
    const url = `${window.location.origin}/signup?ref=${encodeURIComponent(account.referralCode)}`;
    try {
      await navigator.clipboard.writeText(url);
      pushToast('Invite link copied (+1 credit when your friend registers).');
    } catch {
      pushToast(`Your referral code: ${account.referralCode}`);
    }
  };

  return (
    <div className="stack credits-panel">
      <div className="panel-head">
        <div>
          <p className="label">Credit balance</p>
          <h2>{account ? (account.credits === 0 ? '0 credits — choose a pack' : `${account.credits} credits`) : 'Credits'}</h2>
        </div>
        {account && typeof account.streak === 'number' && account.streak > 0 && (
          <span className="mark">{account.streak}-day streak</span>
        )}
      </div>

      <p className="credits-lead">{CREDITS_NOTE}</p>
      <p className="credits-lead">
        Every new account starts with {WELCOME_CREDITS} complimentary credits. 1 credit covers a full 3-tradition consultation (Parashari, Jaimini, and KP).
      </p>

      {!account && <Link className="btn btn--primary" to="/signup">Begin free — 10 credits</Link>}
      {account?.credits === 0 && (
        <p className="notice">You have 0 credits remaining. Earn free credits below via Daily Check-in or feedback, or choose a credit pack.</p>
      )}

      {account && (
        <div className="row-actions">
          <button type="button" className="btn btn--primary" disabled={pending !== null || checkedIn} onClick={() => void checkIn()}>
            {checkedIn ? 'Checked in today' : pending === 'checkin' ? 'Checking in…' : 'Daily check-in (+1 credit)'}
          </button>
          {account.referralCode && (
            <button type="button" className="btn btn--ghost" onClick={() => void copyReferral()}>
              Invite a friend · {account.referralCode} (+1 credit)
            </button>
          )}
        </div>
      )}

      {receipt && <p className="notice" role="status">{receipt}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}

      <div className="price-grid price-grid--compact">
        {CREDIT_PACKS.map((item) => (
          <article key={item.id} className={item.featured || highlight === item.id ? 'price-card is-featured' : 'price-card'}>
            <span className="label label--gold">{item.tier}</span>
            <p className="price-amount"><span>₹</span>{item.priceInr}</p>
            <p className="price-credits">{item.credits} consultation credits</p>
            <p className="price-per">{item.perReading}</p>
            <ul>{item.features.map((feature) => <li key={feature}>{feature}</li>)}</ul>
            <button type="button" className={item.featured ? 'btn btn--primary' : 'btn btn--ghost'} disabled={!account || pending !== null} onClick={() => setConfirmId(item.id)}>
              {pending === item.id ? 'Processing…' : item.cta}
            </button>
          </article>
        ))}
      </div>

      {account && (
        <aside className="explainer">
          <h3>Earn +1 credit with feedback</h3>
          <p>Tell us what could make your Dasha readings clearer or more accurate.</p>
          <div className="feedback-box">
            <input
              type="text"
              placeholder="Share your feedback…"
              value={feedbackText}
              onChange={(e) => setFeedbackText(e.target.value)}
            />
            <button
              type="button"
              className="btn btn--ghost"
              disabled={pending !== null || !feedbackText.trim()}
              onClick={() => void sendFeedback()}
            >
              {pending === 'feedback' ? 'Submitting…' : 'Submit feedback (+1 credit)'}
            </button>
          </div>
        </aside>
      )}

      <aside className="explainer">
        <h3>What does 1 credit include?</h3>
        <p>{CREDIT_EXPLAINER}</p>
      </aside>

      {pack && (
        <ConfirmDialog
          title={`Confirm ${pack.tier}`}
          confirmLabel="Continue"
          body={`Proceed with the ₹${pack.priceInr} ${pack.tier} pack (${pack.credits} consultation credits, never expire)?`}
          onCancel={() => setConfirmId(null)}
          onConfirm={() => void buy(pack.id)}
        />
      )}
    </div>
  );
}
