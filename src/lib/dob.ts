const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export type DobParseResult =
  | {
      ok: true;
      iso: string;
      ddMmYy: string;
      /** Preferred wire format sent to backend (`DD/MM/YY` when unambiguous, else `DD/MM/YYYY`). */
      apiValue: string;
      humanLabel: string;
    }
  | {
      ok: false;
      error: string;
    };

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function todayParts(): { year: number; month: number; day: number; iso: string } {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const day = now.getDate();
  return { year, month, day, iso: `${year}-${pad2(month)}-${pad2(day)}` };
}

function resolveTwoDigitYear(day: number, month: number, yy: number): number | null {
  const today = todayParts();
  const cand2000 = 2000 + yy;
  if (cand2000 <= today.year) {
    if (isValidCalendarDate(cand2000, month, day)) {
      const iso2000 = `${cand2000}-${pad2(month)}-${pad2(day)}`;
      if (iso2000 <= today.iso) return cand2000;
    }
    if (isValidCalendarDate(1900 + yy, month, day)) return 1900 + yy;
    return null;
  }
  return isValidCalendarDate(1900 + yy, month, day) ? 1900 + yy : null;
}

/**
 * Parses a birth date entered as DD/MM/YY (primary), DD/MM/YYYY, or YYYY-MM-DD.
 * Validates real calendar dates and rejects future dates.
 */
export function parseDob(raw: string): DobParseResult {
  const s = raw.trim();
  if (!s) return { ok: false, error: 'Enter the date of birth as DD/MM/YY.' };

  const today = todayParts();
  let year: number | null = null;
  let month = 0;
  let day = 0;

  const mShort = /^(\d{2})[/\-](\d{2})[/\-](\d{2})$/.exec(s);
  const mLong = /^(\d{2})[/\-](\d{2})[/\-](\d{4})$/.exec(s);
  const mIso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);

  if (mShort) {
    day = Number(mShort[1]);
    month = Number(mShort[2]);
    const yy = Number(mShort[3]);
    year = resolveTwoDigitYear(day, month, yy);
    if (year === null) {
      return { ok: false, error: 'Enter a valid calendar date as DD/MM/YY, e.g. 15/08/92.' };
    }
  } else if (mLong) {
    day = Number(mLong[1]);
    month = Number(mLong[2]);
    const y = Number(mLong[3]);
    if (y < 1800 || y > today.year + 1 || !isValidCalendarDate(y, month, day)) {
      return { ok: false, error: 'Enter a valid calendar date as DD/MM/YY, e.g. 15/08/92.' };
    }
    year = y;
  } else if (mIso) {
    const y = Number(mIso[1]);
    month = Number(mIso[2]);
    day = Number(mIso[3]);
    if (y < 1800 || y > today.year + 1 || !isValidCalendarDate(y, month, day)) {
      return { ok: false, error: 'Enter a valid calendar date as DD/MM/YY, e.g. 15/08/92.' };
    }
    year = y;
  } else {
    return { ok: false, error: 'Use DD/MM/YY format, for example 15/08/92.' };
  }

  const iso = `${year}-${pad2(month)}-${pad2(day)}`;
  if (iso > today.iso) {
    return { ok: false, error: 'Date of birth cannot be in the future.' };
  }

  const yyStr = pad2(year % 100);
  const ddMmYy = `${pad2(day)}/${pad2(month)}/${yyStr}`;
  const ddMmYyyy = `${pad2(day)}/${pad2(month)}/${year}`;
  // Confirm dd/mm/yy round-trips to the exact same year; otherwise preserve 4-digit year (e.g. >100 yrs old)
  const roundTripYear = resolveTwoDigitYear(day, month, year % 100);
  const apiValue = roundTripYear === year ? ddMmYy : ddMmYyyy;
  const humanLabel = `${day} ${MONTHS[month - 1]} ${year}`;

  return { ok: true, iso, ddMmYy, apiValue, humanLabel };
}

/**
 * Formats user typing into DD/MM/YY (auto-inserting slashes cleanly while allowing effortless backspace
 * and supporting pasted YYYY-MM-DD or DD/MM/YYYY values).
 */
export function formatDobInput(raw: string, previous = ''): string {
  const trimmed = raw.trim();
  // Convert pasted ISO YYYY-MM-DD directly into DD/MM/YY (or DD/MM/YYYY if >100 yrs ago)
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return isoToDisplayDob(trimmed);
  }

  // Allow user to backspace cleanly past a trailing slash
  if (previous && raw.length < previous.length && previous.endsWith('/') && raw === previous.slice(0, -1)) {
    return raw;
  }

  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) {
    if (raw.endsWith('/') && digits.length === 2) return `${digits}/`;
    return digits;
  }
  if (digits.length <= 4) {
    const base = `${digits.slice(0, 2)}/${digits.slice(2)}`;
    if (raw.endsWith('/') && digits.length === 4) return `${base}/`;
    return base;
  }
  // If user pasted 8-digit DDMMYYYY (e.g. 15/08/1992), keep 4-digit year if typed, or format cleanly
  const formatted = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
  return formatted;
}

/** Converts an ISO YYYY-MM-DD (or already formatted date) to DD/MM/YY for display/input prefilling. */
export function isoToDisplayDob(value: string): string {
  if (!value) return '';
  const parsed = parseDob(value);
  return parsed.ok ? parsed.apiValue : value;
}

/** Converts canonical ISO YYYY-MM-DD into the DD/MM/YY wire string accepted by the backend. */
export function toApiDob(value: string): string {
  const parsed = parseDob(value);
  return parsed.ok ? parsed.apiValue : value;
}
