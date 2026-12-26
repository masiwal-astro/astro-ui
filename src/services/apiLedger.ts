/**
 * Live backend LedgerService wired to `astro-main`:
 * - POST /api/home/checkin
 * - POST /api/user/credits/recharge
 * - POST /api/feedback
 */
import { CREDIT_PACKS } from '../content/site';
import { ApiError, apiFetchJson } from './apiClient';
import { auth } from './apiAuth';
import type { LedgerService } from './types';

const BACKEND_PACK_MAP: Record<'starter' | 'pro' | 'family', { pack_id: string; amount: number }> = {
  starter: { pack_id: 'starter', amount: 5 },
  pro: { pack_id: 'seeker', amount: 15 },
  family: { pack_id: 'patron', amount: 40 },
};

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export const ledger: LedgerService = {
  async purchase(packId) {
    const pack = CREDIT_PACKS.find((item) => item.id === packId);
    if (!pack) throw new Error('Unknown credit pack.');
    const account = auth.getAccount();
    if (!account) throw new Error('Sign in required.');

    const mapped = BACKEND_PACK_MAP[packId];
    try {
      const data = await apiFetchJson<{
        success?: boolean;
        added?: number;
        credits?: number;
        error?: string;
      }>('/api/user/credits/recharge', {
        method: 'POST',
        body: mapped,
      });

      const credits = typeof data.credits === 'number' ? data.credits : account.credits + (data.added ?? pack.credits);
      const granted = typeof data.added === 'number' ? data.added : pack.credits;
      auth.syncCredits(credits);

      return {
        credits,
        granted,
        note: `Added ${granted} credits (${pack.tier}). Updated balance: ${credits} credits. Credits never expire.`,
      };
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        throw new Error(
          'Online payment checkout is not enabled on this server yet. You can earn complimentary credits via Daily Check-in (+1) or Consultation Feedback (+1).',
        );
      }
      throw err;
    }
  },

  async checkIn() {
    const account = auth.getAccount();
    if (!account) throw new Error('Sign in required.');

    const data = await apiFetchJson<{
      success?: boolean;
      current_streak?: number;
      already_checked_in?: boolean;
      credits?: number;
    }>('/api/home/checkin', {
      method: 'POST',
      body: {},
    });

    const already = Boolean(data.already_checked_in);
    const streak = typeof data.current_streak === 'number' ? data.current_streak : (account.streak ?? 0) + (already ? 0 : 1);
    const credits = typeof data.credits === 'number' ? data.credits : account.credits + (already ? 0 : 1);

    auth.syncCheckIn(todayIso(), streak, credits);

    return {
      credits,
      granted: already ? 0 : 1,
      streak,
      alreadyCheckedIn: already,
      note: already
        ? `Already checked in today (Streak: ${streak} day${streak === 1 ? '' : 's'}). Return tomorrow for +1 credit.`
        : `Daily check-in complete! +1 credit added (Streak: ${streak} day${streak === 1 ? '' : 's'}). Balance: ${credits} credits.`,
    };
  },

  async submitFeedback(feedbackText, sessionId, messageId) {
    const account = auth.getAccount();
    if (!account) throw new Error('Sign in required.');
    const trimmed = feedbackText.trim();
    if (!trimmed) throw new Error('Please share a brief note before submitting.');

    const data = await apiFetchJson<{
      success?: boolean;
      feedback_id?: string;
      credits?: number;
    }>('/api/feedback', {
      method: 'POST',
      body: {
        session_id: sessionId || 'app_general',
        message_id: messageId,
        feedback_text: trimmed,
      },
    });

    const credits = typeof data.credits === 'number' ? data.credits : account.credits + 1;
    auth.syncCredits(credits);

    return {
      credits,
      granted: 1,
      note: `Thank you for your feedback! +1 credit added. Balance: ${credits} credits.`,
    };
  },
};
