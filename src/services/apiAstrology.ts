/**
 * Live backend AstrologyService wired to `astro-main` Cloud Run APIs:
 * - GET  /api/search_place
 * - GET  /api/chart/planets (plus exact Parashari D9 & D10 divisional math matching `astro_engine.py`)
 * - GET  /api/dasha (plus Vimshottari Pratyantardasha subdivision)
 * - POST /api/analyze (NDJSON streaming with progress, clarification_needed, and 3-tradition synthesis)
 * - POST /api/analyze/cancel
 * - POST /api/rectify/prepare-questions, /api/rectify/calibrate, PUT /api/profiles/<id>/rectify
 */
import { ApiError, apiFetchJson, apiFetchRaw } from './apiClient';
import { auth, patchProfileLocally } from './apiAuth';
import {
  EXAMPLE_AYANAMSHA,
  EXAMPLE_DASHA,
  EXAMPLE_DASHA_SUMMARY,
  EXAMPLE_DISCLAIMER,
  EXAMPLE_GRAHAS,
  EXAMPLE_LAGNA,
  EXAMPLE_PROFILE_ID,
  PUBLISHED_QUESTION,
  PUBLISHED_READING,
} from './exampleData';
import type {
  AstrologyService,
  BirthProfile,
  ChartHouse,
  ChartModel,
  ConsultReply,
  ConsultRequest,
  DashaModel,
  DashaNode,
  FutureMahadasha,
  GrahaMark,
  PlaceSuggestion,
  RectifyCalibrationResult,
  RectifyQuestion,
  RectifySensitivitySummary,
  TraditionBreakdown,
  Varga,
} from './types';

const SANSKRIT_SIGNS = [
  'Mesha',
  'Vrishabha',
  'Mithuna',
  'Karka',
  'Simha',
  'Kanya',
  'Tula',
  'Vrischika',
  'Dhanu',
  'Makara',
  'Kumbha',
  'Meena',
] as const;

const WESTERN_TO_SIGN_NUM: Record<string, number> = {
  aries: 1,
  taurus: 2,
  gemini: 3,
  cancer: 4,
  leo: 5,
  virgo: 6,
  libra: 7,
  scorpio: 8,
  sagittarius: 9,
  capricorn: 10,
  aquarius: 11,
  pisces: 12,
};

const SIGN_NUM_TO_WESTERN = [
  'Aries',
  'Taurus',
  'Gemini',
  'Cancer',
  'Leo',
  'Virgo',
  'Libra',
  'Scorpio',
  'Sagittarius',
  'Capricorn',
  'Aquarius',
  'Pisces',
] as const;

const PLANET_DISPLAY: Record<string, { name: string; short: string }> = {
  Sun: { name: 'Surya (Sun)', short: 'Su' },
  Moon: { name: 'Chandra (Moon)', short: 'Mo' },
  Mars: { name: 'Mangala (Mars)', short: 'Ma' },
  Mercury: { name: 'Budha (Mercury)', short: 'Me' },
  Jupiter: { name: 'Guru (Jupiter)', short: 'Ju' },
  Venus: { name: 'Shukra (Venus)', short: 'Ve' },
  Saturn: { name: 'Shani (Saturn)', short: 'Sa' },
  Rahu: { name: 'Rahu', short: 'Ra' },
  Ketu: { name: 'Ketu', short: 'Ke' },
};

const VIMSHOTTARI_LORDS = ['Ketu', 'Venus', 'Sun', 'Moon', 'Mars', 'Rahu', 'Jupiter', 'Saturn', 'Mercury'] as const;
const VIMSHOTTARI_YEARS = [7, 20, 6, 10, 7, 18, 16, 19, 17] as const;

interface RawPlanetsResponse {
  ascendant?: {
    sign?: string;
    sign_num?: number;
    nakshatra?: string;
    degree?: number;
  };
  planets?: Array<{
    name: string;
    sign?: string;
    sign_num?: number;
    house?: number;
    degree?: number;
    nakshatra?: string;
    nakshatra_lord?: string;
    dignity?: string;
    retrograde?: boolean;
  }>;
  _error?: string;
}

interface RawDashaPeriod {
  planet: string;
  start?: string;
  end?: string;
  start_year?: number;
  end_year?: number;
  years?: number;
  duration_years?: number;
  status?: 'past' | 'current' | 'future';
  theme?: string;
  insight?: string;
}

interface RawDashaResponse {
  current_mahadasha?: RawDashaPeriod;
  current_antardasha?: RawDashaPeriod;
  previous_mahadasha?: RawDashaPeriod;
  future_mahadashas?: RawDashaPeriod[];
  all_antardashas?: RawDashaPeriod[];
  active_yogas?: string[];
  life_pattern?: string;
  coming_next?: string;
  md_insight?: string;
  _error?: string;
}

const rawPlanetsCache = new Map<string, RawPlanetsResponse>();
const dashaCache = new Map<string, DashaModel>();
const inflightPlanets = new Map<string, Promise<RawPlanetsResponse>>();
const inflightDasha = new Map<string, Promise<DashaModel>>();

function profileCacheKey(profile: BirthProfile): string {
  const effectiveTime = (profile.isRectified && profile.rectifiedTime) ? profile.rectifiedTime : (profile.time || '12:00');
  return `${profile.id}|${profile.date}|${effectiveTime}|${profile.place}|${profile.tzOffset || '+05:30'}`;
}

function resolveSignNum(signNum?: number, signName?: string): number {
  if (typeof signNum === 'number' && signNum >= 1 && signNum <= 12) return signNum;
  const key = (signName || '').trim().toLowerCase();
  if (WESTERN_TO_SIGN_NUM[key]) return WESTERN_TO_SIGN_NUM[key];
  const sIdx = SANSKRIT_SIGNS.findIndex((s) => s.toLowerCase() === key);
  return sIdx >= 0 ? sIdx + 1 : 1;
}

/** Exact Parashari D9 (Navamsha) sign calculation matching `astro_engine.py` lines 664–674. */
export function computeD9SignNum(signNum: number, degInSign: number): number {
  const clamped = Math.max(0, Math.min(29.9999, degInSign));
  const part = Math.min(Math.floor(clamped / (30 / 9)), 8);
  let start: number;
  if (signNum === 1 || signNum === 5 || signNum === 9) start = 1;
  else if (signNum === 2 || signNum === 6 || signNum === 10) start = 10;
  else if (signNum === 3 || signNum === 7 || signNum === 11) start = 7;
  else start = 4;
  return ((start + part - 1) % 12) + 1;
}

/** Exact Parashari D10 (Dashamsha) sign calculation matching `astro_engine.py` lines 787–799. */
export function computeD10SignNum(signNum: number, degInSign: number): number {
  const clamped = Math.max(0, Math.min(29.9999, degInSign));
  const part = Math.min(Math.floor(clamped / 3.0), 9);
  const start = signNum % 2 !== 0 ? signNum : ((signNum - 1 + 8) % 12) + 1;
  return ((start - 1 + part) % 12) + 1;
}

function formatDegMin(deg?: number): string {
  if (typeof deg !== 'number' || Number.isNaN(deg)) return '';
  const d = Math.floor(deg);
  const m = Math.round((deg - d) * 60);
  if (m === 60) return `${d + 1}°00′`;
  return `${d}°${String(m).padStart(2, '0')}′`;
}

function buildSignCells(houses: ChartHouse[] | null): ChartModel['signs'] {
  return SANSKRIT_SIGNS.map((sign) => {
    const match = houses?.find((h) => h.sign === sign);
    return { sign, grahas: match?.grahas ?? [], lagna: match?.lagna ?? false };
  });
}

export function buildChartModelFromRaw(raw: RawPlanetsResponse, varga: Varga, profile: BirthProfile): ChartModel {
  const asc = raw.ascendant || { sign: 'Aries', sign_num: 1, degree: 0 };
  const d1AscSign = resolveSignNum(asc.sign_num, asc.sign);
  const d1AscDeg = typeof asc.degree === 'number' ? asc.degree : 0;

  const targetAscSign =
    varga === 'D1'
      ? d1AscSign
      : varga === 'D9'
        ? computeD9SignNum(d1AscSign, d1AscDeg)
        : computeD10SignNum(d1AscSign, d1AscDeg);

  const houses: ChartHouse[] = Array.from({ length: 12 }, (_, idx) => {
    const signNum = ((targetAscSign - 1 + idx) % 12) + 1;
    return {
      house: idx + 1,
      sign: SANSKRIT_SIGNS[signNum - 1],
      grahas: [],
      lagna: idx === 0,
    };
  });

  const planets = Array.isArray(raw.planets) ? raw.planets : [];
  for (const p of planets) {
    const pD1Sign = resolveSignNum(p.sign_num, p.sign);
    const pDeg = typeof p.degree === 'number' ? p.degree : 0;
    const pSign =
      varga === 'D1'
        ? pD1Sign
        : varga === 'D9'
          ? computeD9SignNum(pD1Sign, pDeg)
          : computeD10SignNum(pD1Sign, pDeg);
    const houseNum = ((pSign - targetAscSign + 12) % 12) + 1;
    const display = PLANET_DISPLAY[p.name] || { name: p.name, short: p.name.slice(0, 2) };

    const parts: string[] = [];
    if (varga === 'D1') {
      const degStr = formatDegMin(pDeg);
      if (degStr) parts.push(degStr);
      if (p.nakshatra) parts.push(p.nakshatra);
    }
    if (p.retrograde && p.name !== 'Rahu' && p.name !== 'Ketu') parts.push('Retrograde');
    if (p.dignity && p.dignity !== 'neutral') {
      parts.push(p.dignity.charAt(0).toUpperCase() + p.dignity.slice(1));
    }

    const mark: GrahaMark = {
      name: display.name,
      short: `${display.short}${p.retrograde && p.name !== 'Rahu' && p.name !== 'Ketu' ? '(R)' : ''}`,
      detail: parts.length ? parts.join(' · ') : null,
      dignity: p.dignity,
      retrograde: p.retrograde,
    };

    const houseBucket = houses[houseNum - 1];
    if (houseBucket) houseBucket.grahas.push(mark);
  }

  const ascSanskrit = SANSKRIT_SIGNS[targetAscSign - 1];
  const ascWestern = SIGN_NUM_TO_WESTERN[targetAscSign - 1];
  const lagnaLabel =
    varga === 'D1'
      ? `${ascSanskrit} (${ascWestern}) ${formatDegMin(d1AscDeg)}${asc.nakshatra ? ` · ${asc.nakshatra}` : ''}`
      : `${ascSanskrit} (${ascWestern}) · ${varga === 'D9' ? 'Navamsha' : 'Dashamsha'} Lagna`;

  const notice = profile.timeUnknown
    ? `Computed with Swiss Ephemeris using approximate birth time (${profile.time || '12:00'}). Use Birth Time Rectification to lock exact Lagna and ${varga} boundaries.`
    : varga === 'D1'
      ? 'Computed live via Swiss Ephemeris (Chitrapaksha / Lahiri sidereal longitudes).'
      : `${varga === 'D9' ? 'Navamsha (D9)' : 'Dashamsha (D10)'} divisional positions derived from live Swiss Ephemeris sidereal longitudes (Parashari BPHS).`;

  return {
    varga,
    example: false,
    lagnaLabel,
    ayanamsha: 'Chitrapaksha / Lahiri · Swiss Ephemeris',
    houses,
    signs: buildSignCells(houses),
    notice,
  };
}

function exampleChart(varga: Varga): ChartModel {
  if (varga === 'D1') {
    const lagnaIndex = SANSKRIT_SIGNS.indexOf('Makara');
    const houses: ChartHouse[] = SANSKRIT_SIGNS.map((sign, index) => {
      const house = ((index - lagnaIndex + 12) % 12) + 1;
      const grahas: GrahaMark[] = EXAMPLE_GRAHAS.filter((g) => g.sign === sign).map(({ name, short, detail }) => ({
        name,
        short,
        detail,
      }));
      return { house, sign, grahas, lagna: house === 1 };
    }).sort((a, b) => a.house - b.house);
    return {
      varga,
      example: true,
      lagnaLabel: EXAMPLE_LAGNA,
      ayanamsha: EXAMPLE_AYANAMSHA,
      houses,
      signs: buildSignCells(houses),
      notice: `${EXAMPLE_DISCLAIMER} Sign in to compute your live Swiss Ephemeris Kundali.`,
    };
  }
  const empty: ChartHouse[] = Array.from({ length: 12 }, (_, i) => ({
    house: i + 1,
    sign: null,
    grahas: [],
    lagna: false,
  }));
  return {
    varga,
    example: true,
    lagnaLabel: null,
    ayanamsha: EXAMPLE_AYANAMSHA,
    houses: empty,
    signs: buildSignCells(null),
    notice: `${varga === 'D9' ? 'Navamsha (D9)' : 'Dashamsha (D10)'} positions are computed live for your own birth chart once signed in.`,
  };
}

function ymToIsoStart(ym?: string): string | null {
  if (!ym) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(ym)) return ym;
  if (/^\d{4}-\d{2}$/.test(ym)) return `${ym}-01`;
  return null;
}

function ymToIsoEnd(ym?: string): string | null {
  if (!ym) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(ym)) return ym;
  if (/^\d{4}-\d{2}$/.test(ym)) {
    const [y, m] = ym.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    return `${ym}-${String(lastDay).padStart(2, '0')}`;
  }
  return null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

function formatMonthLabel(raw?: string): string | null {
  if (!raw) return null;
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(raw.trim());
  if (!match) return raw;
  const year = match[1];
  const monthIdx = Math.max(0, Math.min(11, Number(match[2]) - 1));
  const day = match[3] ? `${Number(match[3])} ` : '';
  return `${day}${MONTHS[monthIdx]} ${year}`;
}

const MS_PER_YEAR = 365.2425 * 24 * 60 * 60 * 1000;

function formatMonthShort(iso: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(iso);
  if (!match) return iso;
  const monthIdx = Math.max(0, Math.min(11, Number(match[2]) - 1));
  return `${MONTHS[monthIdx]} ${match[1]}`;
}

function buildSubPeriods(
  level: 'Antardasha' | 'Pratyantar',
  parentLord: string,
  parentStartIso: string,
  parentEndIso: string,
  forcedStatus?: 'past' | 'future',
): DashaNode[] {
  const startMs = new Date(`${parentStartIso}T00:00:00`).getTime();
  const endMs = new Date(`${parentEndIso}T23:59:59`).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return [];

  const startIdx = VIMSHOTTARI_LORDS.indexOf(parentLord as (typeof VIMSHOTTARI_LORDS)[number]);
  if (startIdx < 0) return [];

  const totalMs = endMs - startMs;
  const now = Date.now();
  let cursor = startMs;
  const nodes: DashaNode[] = [];

  for (let i = 0; i < 9; i++) {
    const idx = (startIdx + i) % 9;
    const lord = VIMSHOTTARI_LORDS[idx];
    const spanMs = totalMs * (VIMSHOTTARI_YEARS[idx] / 120);
    const segStart = cursor;
    const segEnd = i === 8 ? endMs : cursor + spanMs;
    cursor = segEnd;

    const sIso = new Date(segStart).toISOString().slice(0, 10);
    const eIso = new Date(segEnd).toISOString().slice(0, 10);
    const status: 'past' | 'current' | 'future' =
      forcedStatus ?? (now >= segStart && now <= segEnd ? 'current' : now > segEnd ? 'past' : 'future');

    const children =
      level === 'Antardasha'
        ? buildSubPeriods('Pratyantar', lord, sIso, eIso, forcedStatus)
        : [];

    nodes.push({
      level,
      lord,
      start: level === 'Antardasha' ? formatMonthShort(sIso) : formatMonthLabel(sIso),
      end: level === 'Antardasha' ? formatMonthShort(eIso) : formatMonthLabel(eIso),
      startIso: sIso,
      endIso: eIso,
      note:
        level === 'Antardasha'
          ? `${parentLord}–${lord} Antardasha sub-period.`
          : status === 'current'
            ? 'Active Pratyantar sub-window inside your running Antardasha.'
            : `${parentLord}–${lord} Pratyantar sub-window.`,
      status,
      children,
    });
  }

  return nodes;
}

function buildPratyantars(adLord: string, adStartIso: string, adEndIso: string, forcedStatus?: 'past' | 'future'): DashaNode[] {
  return buildSubPeriods('Pratyantar', adLord, adStartIso, adEndIso, forcedStatus);
}

function buildMahadashaBranch(
  planet: string,
  startIso: string,
  endIso: string,
  status: 'past' | 'future',
  theme?: string,
): DashaNode {
  return {
    level: 'Mahadasha',
    lord: planet,
    start: formatMonthShort(startIso),
    end: formatMonthShort(endIso),
    startIso,
    endIso,
    note: theme || `${planet} Mahadasha period.`,
    status,
    children: buildSubPeriods('Antardasha', planet, startIso, endIso, status),
  };
}

export function buildDashaModelFromRaw(raw: RawDashaResponse): DashaModel {
  const md = raw.current_mahadasha;
  const ad = raw.current_antardasha;
  if (!md?.planet) {
    return {
      example: false,
      available: false,
      summary: 'Dasha timeline unavailable',
      tree: null,
      roots: [],
      notice: raw._error || 'Unable to compute Vimshottari Dasha for these birth details.',
    };
  }

  const allAds = Array.isArray(raw.all_antardashas) && raw.all_antardashas.length > 0
    ? raw.all_antardashas
    : ad
      ? [{ ...ad, status: 'current' as const }]
      : [];

  const adNodes: DashaNode[] = allAds.map((item) => {
    const startIso = ymToIsoStart(item.start);
    const endIso = ymToIsoEnd(item.end);
    const isCurrent = item.status === 'current' || (!item.status && item.planet === ad?.planet);
    const forcedPdStatus = item.status === 'past' ? 'past' : item.status === 'future' ? 'future' : undefined;
    const children = startIso && endIso ? buildPratyantars(item.planet, startIso, endIso, forcedPdStatus) : [];

    return {
      level: 'Antardasha',
      lord: item.planet,
      start: formatMonthLabel(item.start),
      end: formatMonthLabel(item.end),
      startIso,
      endIso,
      note: item.insight || item.theme || 'Antardasha period.',
      status: item.status ?? (isCurrent ? 'current' : undefined),
      children,
    };
  });

  const mdStartIso = ymToIsoStart(md.start) ?? adNodes[0]?.startIso ?? null;
  const mdEndIso = ymToIsoEnd(md.end) ?? adNodes[adNodes.length - 1]?.endIso ?? null;

  const mdNode: DashaNode = {
    level: 'Mahadasha',
    lord: md.planet,
    start: formatMonthLabel(md.start),
    end: formatMonthLabel(md.end),
    startIso: mdStartIso,
    endIso: mdEndIso,
    note: raw.md_insight || md.theme || `${md.planet} Mahadasha period.`,
    status: 'current',
    children: adNodes,
  };

  const currentAd = adNodes.find((n) => n.status === 'current') ?? adNodes[0];
  const currentPd = currentAd?.children.find((n) => n.status === 'current');
  const summaryParts = [`${md.planet} MD`];
  if (currentAd) summaryParts.push(`${currentAd.lord} AD`);
  if (currentPd) summaryParts.push(`${currentPd.lord} PD`);

  const futureMahadashas: FutureMahadasha[] = (raw.future_mahadashas ?? []).map((f) => ({
    planet: f.planet,
    startYear: f.start_year ?? 0,
    endYear: f.end_year ?? 0,
    years: f.years ?? 0,
    theme: f.theme || '',
  }));

  const prev = raw.previous_mahadasha
    ? {
        planet: raw.previous_mahadasha.planet,
        startYear: raw.previous_mahadasha.start_year ?? 0,
        endYear: raw.previous_mahadasha.end_year ?? 0,
        years: raw.previous_mahadasha.years ?? 0,
        theme: raw.previous_mahadasha.theme || '',
      }
    : null;

  const roots: DashaNode[] = [];

  if (prev?.planet) {
    const prevIdx = VIMSHOTTARI_LORDS.indexOf(prev.planet as (typeof VIMSHOTTARI_LORDS)[number]);
    const prevYears = prev.years || (prevIdx >= 0 ? VIMSHOTTARI_YEARS[prevIdx] : 0);
    const mdStartMs = mdStartIso ? new Date(`${mdStartIso}T00:00:00`).getTime() : NaN;
    if (Number.isFinite(mdStartMs) && prevYears > 0) {
      const prevEndIso = new Date(mdStartMs).toISOString().slice(0, 10);
      const prevStartIso = new Date(mdStartMs - prevYears * MS_PER_YEAR).toISOString().slice(0, 10);
      roots.push(buildMahadashaBranch(prev.planet, prevStartIso, prevEndIso, 'past', prev.theme));
    } else if (prev.startYear && prev.endYear) {
      roots.push(buildMahadashaBranch(prev.planet, `${prev.startYear}-01-01`, `${prev.endYear}-12-31`, 'past', prev.theme));
    }
  }

  roots.push(mdNode);

  let futureCursorMs = mdEndIso ? new Date(`${mdEndIso}T00:00:00`).getTime() : NaN;
  for (const f of futureMahadashas) {
    if (!f.planet) continue;
    const fIdx = VIMSHOTTARI_LORDS.indexOf(f.planet as (typeof VIMSHOTTARI_LORDS)[number]);
    const years = f.years || (fIdx >= 0 ? VIMSHOTTARI_YEARS[fIdx] : 0);
    if (Number.isFinite(futureCursorMs) && years > 0) {
      const fStartIso = new Date(futureCursorMs).toISOString().slice(0, 10);
      const nextMs = futureCursorMs + years * MS_PER_YEAR;
      const fEndIso = new Date(nextMs).toISOString().slice(0, 10);
      futureCursorMs = nextMs;
      roots.push(buildMahadashaBranch(f.planet, fStartIso, fEndIso, 'future', f.theme));
    } else if (f.startYear && f.endYear) {
      roots.push(buildMahadashaBranch(f.planet, `${f.startYear}-01-01`, `${f.endYear}-12-31`, 'future', f.theme));
    }
  }

  return {
    example: false,
    available: true,
    summary: summaryParts.join(' · '),
    tree: mdNode,
    roots,
    notice: 'Computed live from Swiss Ephemeris sidereal Moon longitude (Vimshottari 120-year cycle).',
    previousMahadasha: prev,
    futureMahadashas,
    activeYogas: Array.isArray(raw.active_yogas) ? raw.active_yogas : [],
    lifePattern: raw.life_pattern || undefined,
    comingNext: raw.coming_next || undefined,
  };
}

const publishedBody = [
  PUBLISHED_QUESTION,
  '',
  `${PUBLISHED_READING.title} · ${PUBLISHED_READING.support}`,
  PUBLISHED_READING.window,
  '',
  `Parashari · BPHS — ${PUBLISHED_READING.parashari}`,
  '',
  `Jaimini · Chara Dasha & AL — ${PUBLISHED_READING.jaimini}`,
  '',
  `KP · Cuspal Sub-Lord Timing — ${PUBLISHED_READING.kp}`,
  '',
  `Shastric guidance — ${PUBLISHED_READING.guidance}`,
  '',
  EXAMPLE_DISCLAIMER,
].join('\n');

function buildProfileQuery(profile: BirthProfile): string {
  const effectiveTime = (profile.isRectified && profile.rectifiedTime) ? profile.rectifiedTime : (profile.time || '12:00');
  const params = new URLSearchParams({
    profile_id: profile.id,
    date: profile.date,
    time: effectiveTime,
    place: profile.place || 'New Delhi, India',
    tz_offset: profile.tzOffset || '+05:30',
  });
  return params.toString();
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
}

export const astrology: AstrologyService = {
  async searchPlace(query, date, time, signal) {
    const trimmed = query.trim();
    if (trimmed.length < 3) return [];
    const params = new URLSearchParams({ q: trimmed });
    if (date) params.set('date', date);
    if (time) params.set('time', time);

    const timeoutController = new AbortController();
    const timer = window.setTimeout(() => timeoutController.abort(), 12000);
    const onExternalAbort = () => timeoutController.abort();
    signal?.addEventListener('abort', onExternalAbort, { once: true });

    try {
      const results = await apiFetchJson<PlaceSuggestion[]>(`/api/search_place?${params.toString()}`, {
        auth: false,
        signal: timeoutController.signal,
      });
      return Array.isArray(results) ? results : [];
    } finally {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onExternalAbort);
    }
  },

  getCachedChart(profile, varga) {
    if (profile.example || profile.id === EXAMPLE_PROFILE_ID) return exampleChart(varga);
    const key = profileCacheKey(profile);
    const raw = rawPlanetsCache.get(key);
    return raw ? buildChartModelFromRaw(raw, varga, profile) : null;
  },

  async chart(profile, varga, options) {
    if (profile.example || profile.id === EXAMPLE_PROFILE_ID) {
      return exampleChart(varga);
    }
    const key = profileCacheKey(profile);
    if (!options?.force && rawPlanetsCache.has(key)) {
      return buildChartModelFromRaw(rawPlanetsCache.get(key)!, varga, profile);
    }
    let promise = !options?.force ? inflightPlanets.get(key) : undefined;
    if (!promise) {
      promise = apiFetchJson<RawPlanetsResponse>(`/api/chart/planets?${buildProfileQuery(profile)}`)
        .then((raw) => {
          if (raw._error && (!raw.planets || raw.planets.length === 0)) {
            throw new Error(raw._error);
          }
          rawPlanetsCache.set(key, raw);
          return raw;
        })
        .finally(() => {
          inflightPlanets.delete(key);
        });
      inflightPlanets.set(key, promise);
    }
    const raw = await promise;
    return buildChartModelFromRaw(raw, varga, profile);
  },

  getCachedDasha(profile) {
    if (profile.example || profile.id === EXAMPLE_PROFILE_ID) {
      return {
        example: true,
        available: true,
        summary: EXAMPLE_DASHA_SUMMARY,
        tree: EXAMPLE_DASHA,
        roots: [EXAMPLE_DASHA],
        notice: `${EXAMPLE_DISCLAIMER} Sign in to compute your live Vimshottari Mahadasha, Antardasha, and Pratyantar sequence.`,
      };
    }
    return dashaCache.get(profileCacheKey(profile)) ?? null;
  },

  async dasha(profile, options) {
    if (profile.example || profile.id === EXAMPLE_PROFILE_ID) {
      return this.getCachedDasha(profile)!;
    }
    const key = profileCacheKey(profile);
    if (!options?.force && dashaCache.has(key)) {
      return dashaCache.get(key)!;
    }
    let promise = !options?.force ? inflightDasha.get(key) : undefined;
    if (!promise) {
      promise = apiFetchJson<RawDashaResponse>(`/api/dasha?${buildProfileQuery(profile)}`)
        .then((raw) => {
          if (raw._error) {
            throw new Error(raw._error);
          }
          const model = buildDashaModelFromRaw(raw);
          if (model.available) {
            dashaCache.set(key, model);
          }
          return model;
        })
        .finally(() => {
          inflightDasha.delete(key);
        });
      inflightDasha.set(key, promise);
    }
    return promise;
  },

  invalidateProfileCache(profileId) {
    for (const key of Array.from(rawPlanetsCache.keys())) {
      if (key.startsWith(`${profileId}|`)) rawPlanetsCache.delete(key);
    }
    for (const key of Array.from(dashaCache.keys())) {
      if (key.startsWith(`${profileId}|`)) dashaCache.delete(key);
    }
  },

  async consult(input: ConsultRequest): Promise<ConsultReply> {
    const { profile, question, language, onProgress, signal, skipClarity } = input;
    const asked = question.trim();

    if (profile.example || profile.id === EXAMPLE_PROFILE_ID) {
      if (asked.toLowerCase() === PUBLISHED_QUESTION.toLowerCase()) {
        return { kind: 'published-example', title: 'Published example · not your chart', body: publishedBody };
      }
      return {
        kind: 'notice',
        title: 'Example chart selected',
        body: 'The Aarav Verma profile is a published fictional illustration. Switch to your own saved birth chart (or sign in for 10 complimentary credits) to run a live 3-tradition consultation.',
      };
    }

    const requestId = input.requestId || makeUuid();
    const effectiveTime = (profile.isRectified && profile.rectifiedTime) ? profile.rectifiedTime : (profile.time || '12:00');

    const payload: Record<string, unknown> = {
      request_id: requestId,
      profile_id: profile.id,
      name: profile.name,
      gender: profile.gender || 'Male',
      date: profile.date,
      time: effectiveTime,
      place: profile.place,
      tz_offset: profile.tzOffset || '+05:30',
      birth_time_source: profile.birthTimeSource || (profile.timeUnknown ? 'approximate' : 'user'),
      question: asked,
      language,
      answer_language: language,
      output_mode: 'text',
      skip_clarity: Boolean(skipClarity),
    };
    if (profile.isRectified && profile.rectifiedTime) {
      payload.is_rectified = true;
      payload.rectified_time = profile.rectifiedTime;
    }
    if (typeof profile.lat === 'number') payload.lat = profile.lat;
    if (typeof profile.lon === 'number') payload.lon = profile.lon;
    if (profile.tzName) payload.tz_name = profile.tzName;

    onProgress?.('Connecting to Swiss Ephemeris & Jyotish engine…', 3);

    const response = await apiFetchRaw('/api/analyze', {
      method: 'POST',
      body: payload,
      signal,
    });

    if (!response.ok) {
      const errText = await response.text();
      let errMsg = `Consultation failed (${response.status})`;
      try {
        const errJson = JSON.parse(errText) as { error?: string };
        if (errJson.error) errMsg = errJson.error;
      } catch {
        if (errText.trim()) errMsg = errText.trim();
      }
      if (response.status === 403 && errMsg.toLowerCase().includes('credit')) {
        auth.syncCredits(0);
      }
      throw new ApiError(errMsg, response.status);
    }

    if (!response.body) {
      throw new Error('Streaming response not supported by this browser.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let finalReply: ConsultReply | null = null;

    const handleParsedLine = (parsed: Record<string, unknown>) => {
      const type = parsed.type;
      if (type === 'progress') {
        const msg = typeof parsed.message === 'string' ? parsed.message : 'Synthesizing reading…';
        const pct = typeof parsed.percent === 'number' ? parsed.percent : undefined;
        onProgress?.(msg, pct);
      } else if (type === 'synthesis_chunk') {
        onProgress?.('Synthesizing final 3-tradition reading…', 90);
      } else if (type === 'clarification_needed') {
        const fields = Array.isArray(parsed.fields) ? (parsed.fields as Array<Record<string, unknown>>) : [];
        const first = fields[0] || {};
        const promptMsg =
          (typeof first.message === 'string' && first.message) ||
          (typeof parsed.message === 'string' && parsed.message) ||
          'To pinpoint exact timing, please choose a focus area or timeframe:';
        const options = Array.isArray(first.options)
          ? first.options.map(String)
          : ['Career', 'Marriage', 'Finance', 'Health', 'Children', 'Education'];

        void auth.refreshCredits();
        finalReply = {
          kind: 'clarification',
          title: 'Clarify your inquiry',
          body: promptMsg,
          clarification: {
            message: promptMsg,
            options,
            fieldType: typeof first.type === 'string' ? first.type : 'topic',
            inputType: typeof first.input_type === 'string' ? first.input_type : 'chips',
            originalQuestion: typeof parsed.original_question === 'string' ? parsed.original_question : asked,
          },
        };
      } else if (type === 'result') {
        const data = (parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed) as Record<string, unknown>;
        const analysis = (data.analysis && typeof data.analysis === 'object' ? data.analysis : {}) as Record<string, unknown>;
        const synthesis =
          (typeof analysis.synthesis === 'string' && analysis.synthesis.trim()) ||
          (typeof data.response === 'string' && data.response.trim()) ||
          '';

        if (!synthesis) {
          throw new Error('Analysis completed without a synthesis. Please try again.');
        }

        const traditions: TraditionBreakdown = {};
        if (typeof analysis.parashari === 'string' && analysis.parashari.trim()) traditions.parashari = analysis.parashari;
        if (typeof analysis.jaimini === 'string' && analysis.jaimini.trim()) traditions.jaimini = analysis.jaimini;
        if (typeof analysis.kp === 'string' && analysis.kp.trim()) traditions.kp = analysis.kp;

        const credits = typeof data.credits === 'number' ? data.credits : undefined;
        if (credits !== undefined) auth.syncCredits(credits);
        void auth.refreshCredits();
        void auth.refreshSessions();

        finalReply = {
          kind: 'reading',
          title: 'Three-Tradition Synthesis',
          body: synthesis,
          markdown: true,
          traditions: (traditions.parashari || traditions.jaimini || traditions.kp) ? traditions : undefined,
          sessionId: typeof data.session_id === 'string' ? data.session_id : undefined,
          messageId: typeof data.assistant_message_id === 'string' ? data.assistant_message_id : undefined,
          credits,
        };
      } else if (type === 'error') {
        void auth.refreshCredits();
        const err = typeof parsed.error === 'string' ? parsed.error : 'A calculation error occurred.';
        throw new Error(err);
      }
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          let parsed: Record<string, unknown> | null = null;
          try {
            parsed = JSON.parse(trimmed) as Record<string, unknown>;
          } catch {
            continue;
          }
          if (parsed) {
            handleParsedLine(parsed);
            if (finalReply) return finalReply;
          }
        }
      }

      if (buffer.trim()) {
        try {
          const parsed = JSON.parse(buffer.trim()) as Record<string, unknown>;
          handleParsedLine(parsed);
        } catch {
          // ignore trailing noise
        }
      }
    } finally {
      reader.releaseLock();
    }

    if (finalReply) return finalReply;

    // Recovery: if the stream disconnected before emitting `result`, poll `/api/analyze/status`
    // in case the backend finished delivering or is still completing the paid analysis.
    if (!signal?.aborted) {
      for (let attempt = 0; attempt < 24; attempt++) {
        if (signal?.aborted) break;
        try {
          const polled = await this.pollConsultStatus(requestId);
          if (polled.status === 'completed' && polled.reply) {
            return polled.reply;
          }
          if (polled.status !== 'running') break;
          onProgress?.('Finalizing 3-tradition synthesis…', 88);
          await new Promise((r) => window.setTimeout(r, 4000));
        } catch {
          break;
        }
      }
    }

    void auth.refreshCredits();
    throw new Error('Analysis stream ended before delivering a reading. Please try again.');
  },

  async pollConsultStatus(requestId) {
    const status = await apiFetchJson<{
      status?: string;
      session_id?: string;
      assistant_message_id?: string;
      analysis_data?: Record<string, unknown>;
    }>(`/api/analyze/status?request_id=${encodeURIComponent(requestId)}`);

    if (status.status === 'completed' || status.status === 'delivered') {
      const analysis = status.analysis_data || {};
      let synthesis = typeof analysis.synthesis === 'string' ? analysis.synthesis : '';
      const traditions: TraditionBreakdown = {};
      if (typeof analysis.parashari === 'string' && analysis.parashari.trim()) traditions.parashari = analysis.parashari;
      if (typeof analysis.jaimini === 'string' && analysis.jaimini.trim()) traditions.jaimini = analysis.jaimini;
      if (typeof analysis.kp === 'string' && analysis.kp.trim()) traditions.kp = analysis.kp;

      if (!synthesis && status.session_id) {
        const entries = await auth.loadSession(status.session_id);
        const asst = entries.find((e) => e.role === 'assistant');
        if (asst && asst.role === 'assistant') {
          synthesis = asst.body;
          if (asst.traditions) Object.assign(traditions, asst.traditions);
        }
      }

      if (synthesis) {
        void auth.refreshCredits();
        void auth.refreshSessions();
        return {
          status: 'completed',
          reply: {
            kind: 'reading',
            title: 'Three-Tradition Synthesis',
            body: synthesis,
            markdown: true,
            traditions: (traditions.parashari || traditions.jaimini || traditions.kp) ? traditions : undefined,
            sessionId: status.session_id,
            messageId: status.assistant_message_id,
          },
        };
      }
    }

    if (status.status === 'running') return { status: 'running' };
    if (status.status === 'refunded') {
      void auth.refreshCredits();
      return { status: 'refunded' };
    }
    return { status: 'not_found' };
  },

  async cancelConsult(requestId) {
    try {
      await apiFetchJson('/api/analyze/cancel', {
        method: 'POST',
        body: { request_id: requestId },
      });
      void auth.refreshCredits();
    } catch {
      // best-effort cancel
    }
  },

  async prepareRectifyQuestions(profile, uncertaintyMinutes) {
    const effectiveTime = profile.inputTime || profile.time || '12:00';
    const data = await apiFetchJson<{
      status?: string;
      questions?: RectifyQuestion[];
      sensitivity_summary?: RectifySensitivitySummary;
      error?: string;
    }>('/api/rectify/prepare-questions', {
      method: 'POST',
      body: {
        name: profile.name,
        date: profile.date,
        time: effectiveTime,
        place: profile.place,
        gender: profile.gender.toLowerCase(),
        tz_offset: profile.tzOffset || '+05:30',
        uncertainty: uncertaintyMinutes,
      },
    });
    return {
      questions: Array.isArray(data.questions) ? data.questions : [],
      summary: data.sensitivity_summary,
    };
  },

  async calibrateBirthTime(profile, uncertaintyMinutes, answers) {
    const effectiveTime = profile.inputTime || profile.time || '12:00';
    const data = await apiFetchJson<{
      status?: string;
      result?: RectifyCalibrationResult;
      error?: string;
    }>('/api/rectify/calibrate', {
      method: 'POST',
      body: {
        date: profile.date,
        time: effectiveTime,
        place: profile.place,
        gender: profile.gender.toLowerCase(),
        tz_offset: profile.tzOffset || '+05:30',
        uncertainty: uncertaintyMinutes,
        answers,
      },
    });
    if (!data.result) {
      throw new Error(data.error || 'Calibration did not return a result.');
    }
    return data.result;
  },

  async applyRectifiedTime(profile, calibration) {
    if (!profile.example) {
      await apiFetchJson(`/api/profiles/${encodeURIComponent(profile.id)}/rectify`, {
        method: 'PUT',
        body: {
          input_time: calibration.inputTime || profile.inputTime || profile.time || calibration.rectifiedTime,
          rectified_time: calibration.rectifiedTime,
          is_rectified: true,
          offset_minutes: calibration.offsetMinutes ?? 0,
          rectification_confidence: (calibration.confidence ?? 'Calibrated').slice(0, 50),
          rectification_reasoning: (calibration.reasoning ?? '').slice(0, 2000),
        },
      });
    }
    this.invalidateProfileCache(profile.id);
    patchProfileLocally(profile.id, {
      time: calibration.rectifiedTime,
      timeUnknown: false,
      isRectified: true,
      rectifiedTime: calibration.rectifiedTime,
      rectificationConfidence: calibration.confidence ?? null,
      rectificationReasoning: calibration.reasoning ?? null,
    });
  },
};
