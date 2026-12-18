/**
 * ScorePulse xG — 1xBet TOTO Quantitative Engine v3.1 (Market-Anchored ±7% + Core-Heavy Wheeling + Strict Banker + Quick-Tap + History)
 *
 * Institutional-grade pool-betting mathematics:
 *   1. Market-Anchored Probability -> uses scanned 1 / X / 2 market percentages as base anchor, bounding xG / form / injury shifts strictly within ±7%
 *   2. Real 1xBet Pool Comparison -> Value Pick Detection (P_true > P_pool, Value Index = P_true / P_pool)
 *   3. Strict Banker Filter -> bans Hockey Periods (P1/P2/P3) & Cup matches from Bankers; selects Top-4 League Football Bankers only
 *   4. Core-Heavy Wheeling -> identifies Core 9 highest-probability matches and enforces >=75% Core primary consensus on every set
 *   5. Draw Quota Rule -> enforces 3–4 Draws (X) per ticket while honoring Strict Bankers and Core >=75%
 *   6. Exact Poisson-Binomial DP + 15,000-Trial Monte Carlo + Smart Skip Threshold (<45%) + Quick-Tap Telegram Slip Format
 */

export type TotoMode = 'TOTO_15' | 'TOTO_FOOTBALL_14' | 'FREE_TOTO_12';
export type TotoStrategy = 'BALANCED' | 'SAFE_CASHIN' | 'JACKPOT_CONTRARIAN';
export type TotoOutcome = '1' | 'X' | '2';

export interface TotoModeConfig {
  id: TotoMode;
  title: string;
  shortTitle: string;
  matchCount: number;
  minPrizeHits: number;
  allowMultiCoverage: boolean;
  defaultStakePerCombo: number;
  prizeNoteThai: string;
}

export const TOTO_MODE_CONFIGS: Record<TotoMode, TotoModeConfig> = {
  TOTO_15: {
    id: 'TOTO_15',
    title: '1xBet TOTO-15 (15 คู่ แจ็กพอตใหญ่)',
    shortTitle: 'TOTO-15 (15 คู่)',
    matchCount: 15,
    minPrizeHits: 9,
    allowMultiCoverage: true,
    defaultStakePerCombo: 20,
    prizeNoteThai: 'ถูก 9–15 คู่รับเงินรางวัลพูล (15/15 แตกแจ็กพอตใหญ่!)',
  },
  TOTO_FOOTBALL_14: {
    id: 'TOTO_FOOTBALL_14',
    title: '1xBet TOTO Football (14 คู่ ฟุตบอลล้วน)',
    shortTitle: 'Football-14 (14 คู่)',
    matchCount: 14,
    minPrizeHits: 9,
    allowMultiCoverage: true,
    defaultStakePerCombo: 20,
    prizeNoteThai: 'ถูก 9–14 คู่รับเงินรางวัลพูล (14/14 แตกแจ็กพอต!)',
  },
  FREE_TOTO_12: {
    id: 'FREE_TOTO_12',
    title: '1xBet 1xTOTO ฟรี (12 คู่ ลุ้นพอยต์โบนัส)',
    shortTitle: '1xTOTO ฟรี (12 คู่)',
    matchCount: 12,
    minPrizeHits: 8,
    allowMultiCoverage: false,
    defaultStakePerCombo: 0,
    prizeNoteThai: 'แทงฟรีหน้าเดียวทุกคู่: 8/12 (100 แต้ม) • 9/12 (250) • 10/12 (1,000) • 11/12 (5,000) • 12/12 (10,000 แต้ม)',
  },
};

export interface TotoRawMatchInput {
  id: string;
  index: number; // 1..15
  league: string;
  leagueSlug?: string;
  kickoffIsoUtc?: string;
  kickoffThai: string;
  homeTeam: string;
  awayTeam: string;
  homeTeamThai?: string;
  awayTeamThai?: string;
  homeCode?: string;
  awayCode?: string;
  homeRecord?: string;
  awayRecord?: string;
  homeFormRecentFirst?: string; // e.g. "WWDWL" (index 0 = most recent)
  awayFormRecentFirst?: string;
  homeML: number;
  drawML: number;
  awayML: number;
  overUnder?: number;
  /** Exact 1xBet TOTO crowd pool % displayed above the 1 / X / 2 buttons (e.g. { '1': 51, X: 25, '2': 24 }) */
  poolPct1X2?: Record<TotoOutcome, number>;
  /** Optional injury/availability impact score (-1..1; negative = key starters missing) */
  homeInjuryImpact?: number;
  awayInjuryImpact?: number;
  isLiveSynced?: boolean;
  confirmedOn1xBet?: boolean;
}

export interface TotoAnalyzedMatch extends TotoRawMatchInput {
  probs: Record<TotoOutcome, number>; // True calibrated probabilities (0..1, sum = 1), strictly within ±7% of marketAnchor
  marketAnchor: Record<TotoOutcome, number>; // Base probability anchor (scanned 1/X/2 % when available, else de-vigged market odds)
  adjustmentPct: Record<TotoOutcome, number>; // (probs - marketAnchor) * 100 in percentage points, guaranteed in [-7.0, +7.0]
  anchorSource: 'SCANNED_POOL' | 'MARKET_ODDS';
  publicPool: Record<TotoOutcome, number>; // Real 1xBet crowd % if provided, else empirical estimate (sum = 1)
  isPoolExact: boolean; // true when publicPool comes directly from 1xBet's displayed %
  valueIndex: Record<TotoOutcome, number>; // P_true / P_public (>1.07 = value edge)
  edgePct: Record<TotoOutcome, number>; // (P_true - P_public) * 100 in percentage points
  entropy: number; // Normalized Shannon Entropy 0..1 (lower = more predictable)
  confidenceScore: number; // Composite Banker confidence score for Dynamic Top-4 ranking
  bankerRank: number; // 1..N among eligible league football matches (99 if excluded)
  isDynamicBanker: boolean; // true for Top 4 eligible Football League matches only
  bankerEligible: boolean; // false for Hockey Periods (P1/P2/P3) & Cup matches
  isHockeyPeriod: boolean;
  isCupMatch: boolean;
  bankerExcludedReason: string | null; // e.g. "แบนฮอกกี้แยกพีเรียด (P1/P2/P3)" or "แบนบอลถ้วย"
  isCoreMatch: boolean; // true for Top-9 highest-probability Core Matches used in Core-Heavy Wheeling
  coreRank: number; // 1..N (1..9 = Core 9)
  role: 'BANKER' | 'DOUBLE_ZONE' | 'CHAOS_TRAP';
  roleLabelThai: string;
  homeXg: number;
  awayXg: number;
  recommendedSingle: TotoOutcome;
  recommendedDouble: [TotoOutcome, TotoOutcome];
  contrarianOutcome: TotoOutcome;
  valuePickOutcome: TotoOutcome | null; // Highlighted Value Pick where True % significantly beats Pool %
  overbetTrapOutcome: TotoOutcome | null;
  rationaleThai: string;
}

export interface TotoDistributionStats {
  matchCount: number;
  minPrizeHits: number;
  combinations: number;
  expectedHits: number;
  exactProbs: number[]; // index k = P(exactly k hits)
  atLeastProbs: number[]; // index k = P(>= k hits)
  minPrizeProbPct: number; // P(>= 9/15) or P(>= 8/12) in %
  midTierProbPct: number; // P(>= 11/15) or P(>= 10/12) in %
  highTierProbPct: number; // P(>= 13/15) or P(>= 11/12) in %
  jackpotProbPct: number; // P(N/N) in %
  avgValueIndex: number;
  bankerCount: number;
  doubleCount: number;
  tripleCount: number;
  drawPickCount: number; // Number of matches containing X in current selection
}

export type TotoSelectionMap = Record<string, TotoOutcome[]>;

export interface ReducedTicketSet {
  setNumber: number; // 1..K
  picks: TotoOutcome[]; // Ordered by match index 0..N-1
  drawCount: number; // Guaranteed 3..4 when drawQuotaEnabled
  coreMatchCount: number; // Number of Core-9 matches matching primary outcome
  coreAgreementPct: number; // % agreement with Core-9 primary outcomes (>= 75% enforced!)
  expectedHits: number;
  minPrizeProbPct: number;
  avgValueIndex: number;
  codeString: string; // e.g. "1-1-1-1-1-1-1-2-2-2-X-1-X-2-X"
}

export interface ReducedSystemPlan {
  setCount: number;
  stakePerSet: number;
  totalCost: number;
  bankerIndices: number[]; // 1-based match indices of Strict League Bankers (up to 4)
  coreIndices: number[]; // 1-based match indices of Core 9 highest-probability matches
  coreMinAgreementPct: number; // Minimum % Core-9 primary agreement across all sets (enforced >= 75%)
  coreAvgAgreementPct: number; // Average % Core-9 primary agreement across all sets
  bankerExcludedMatches: Array<{ index: number; matchTitle: string; reasonThai: string }>;
  doubleIndices: number[]; // 1-based match indices flexed/covered across sets
  drawQuotaRange: [number, number]; // [3, 4]
  drawQuotaEnforced: boolean;
  sets: ReducedTicketSet[];
  unionMinPrizeProbPct: number; // Combined Monte Carlo probability at least 1 set hits >= 9 (or >= 8)
  unionMidTierProbPct: number; // Combined Monte Carlo probability at least 1 set hits >= 11 (or >= 10)
  bestExpectedHits: number;
  smartSkipThresholdPct: number; // 45%
  isHighRiskRound: boolean; // true when unionMinPrizeProbPct < 45%
  smartSkipWarningThai: string | null;
  smartSkipAdviceThai: string | null;
}

export interface TotoHistoryMatchSnapshot {
  index: number;
  id: string;
  league: string;
  homeTeam: string;
  awayTeam: string;
  homeTeamThai?: string;
  awayTeamThai?: string;
  kickoffThai?: string;
  isDynamicBanker: boolean;
  isCoreMatch: boolean;
  recommendedSingle: TotoOutcome;
}

export interface TotoHistorySetSnapshot {
  setNumber: number;
  picks: TotoOutcome[];
  codeString: string;
  drawCount: number;
  coreAgreementPct: number;
  expectedHits: number;
}

export interface TotoHistoryEntry {
  id: string;
  createdAtIso: string;
  createdAtThai: string;
  source: 'MANUAL_TELEGRAM' | 'NEXT_DAY_TELEGRAM' | 'SCHEDULED_TELEGRAM';
  mode: TotoMode;
  strategy: TotoStrategy;
  drawNumber?: string;
  drawLabel?: string;
  closesAtThai?: string;
  jackpotThb?: string;
  matchCount: number;
  minPrizeHits: number;
  setCount: number;
  stakePerSet: number;
  totalCost: number;
  unionMinPrizeProbPct: number;
  unionMidTierProbPct: number;
  isHighRiskRound: boolean;
  bankerIndices: number[];
  coreIndices: number[];
  matches: TotoHistoryMatchSnapshot[];
  sets: TotoHistorySetSnapshot[];
  actualResults: Record<number, TotoOutcome | null>; // 1-based match index -> '1' | 'X' | '2' | null
  actualScores?: Record<number, string>; // 1-based match index -> 90-min FT score e.g. "2-1"
  status: 'PENDING' | 'PARTIAL' | 'SETTLED';
  settledMatchCount: number;
  bestSetHits: number;
  bestSetNumber: number | null;
  coreSetHits: number; // Exact hit count of Set 01 (ชุดแกนหลัก)
  prizeWinningSets: number;
  telegramSent: boolean;
  resultCheckedAtIso?: string;
  resultTelegramSent?: boolean;
  resultTelegramSentAtIso?: string;
  resultSources?: Array<{ url: string; title?: string }>;
}

export function evaluateTotoHistoryEntry(entry: TotoHistoryEntry): TotoHistoryEntry {
  const actualResults = entry.actualResults || {};
  const totalMatches = entry.matches.length || entry.matchCount;
  let settledMatchCount = 0;

  for (const m of entry.matches) {
    const res = actualResults[m.index];
    if (res === '1' || res === 'X' || res === '2') {
      settledMatchCount++;
    }
  }

  let bestSetHits = 0;
  let bestSetNumber: number | null = null;
  let coreSetHits = 0;
  let prizeWinningSets = 0;

  for (const s of entry.sets) {
    let hits = 0;
    for (let i = 0; i < entry.matches.length; i++) {
      const matchIdx = entry.matches[i].index;
      const res = actualResults[matchIdx];
      if (res && s.picks[i] === res) {
        hits++;
      }
    }
    if (s.setNumber === 1) {
      coreSetHits = hits;
    }
    if (hits > bestSetHits || bestSetNumber === null) {
      bestSetHits = hits;
      bestSetNumber = s.setNumber;
    }
    if (hits >= entry.minPrizeHits) {
      prizeWinningSets++;
    }
  }

  const status: 'PENDING' | 'PARTIAL' | 'SETTLED' =
    settledMatchCount === 0
      ? 'PENDING'
      : settledMatchCount >= totalMatches
      ? 'SETTLED'
      : 'PARTIAL';

  return {
    ...entry,
    actualResults,
    actualScores: entry.actualScores || {},
    status,
    settledMatchCount,
    bestSetHits: settledMatchCount > 0 ? bestSetHits : 0,
    bestSetNumber: settledMatchCount > 0 ? bestSetNumber : null,
    coreSetHits: settledMatchCount > 0 ? coreSetHits : 0,
    prizeWinningSets: settledMatchCount > 0 ? prizeWinningSets : 0,
  };
}

export const MARKET_ANCHOR_MAX_DELTA = 0.07; // Strictly cap auxiliary adjustments at ±7.0% from scanned market base

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function parseWdlPpg(summary?: string): { games: number; ppg: number } {
  if (!summary) return { games: 0, ppg: 1.35 };
  const m = summary.match(/(\d+)-(\d+)-(\d+)/);
  if (!m) return { games: 0, ppg: 1.35 };
  const w = parseInt(m[1], 10);
  const d = parseInt(m[2], 10);
  const l = parseInt(m[3], 10);
  const games = w + d + l;
  return { games, ppg: games > 0 ? (w * 3 + d) / games : 1.35 };
}

/**
 * Recency-weighted form score (0..1) where index 0 is MOST RECENT match (weights: 5,4,3,2,1).
 */
function weightedFormScore(recentFirst?: string): { valid: boolean; score: number } {
  if (!recentFirst) return { valid: false, score: 0.5 };
  const chars = recentFirst
    .toUpperCase()
    .split('')
    .filter((c) => c === 'W' || c === 'D' || c === 'L')
    .slice(0, 5);
  if (chars.length < 3) return { valid: false, score: 0.5 };
  const weights = [5, 4, 3, 2, 1];
  let pts = 0;
  let maxPts = 0;
  for (let i = 0; i < chars.length; i++) {
    const w = weights[i] ?? 1;
    maxPts += 3 * w;
    pts += (chars[i] === 'W' ? 3 : chars[i] === 'D' ? 1 : 0) * w;
  }
  return { valid: true, score: maxPts > 0 ? pts / maxPts : 0.5 };
}

/**
 * Power-Law / Shin-Approximation De-Vigging:
 * Solves (1/O1)^k + (1/OX)^k + (1/O2)^k = 1 for exponent k, correcting favorite-longshot bias.
 */
export function powerDevig1X2(homeML: number, drawML: number, awayML: number): Record<TotoOutcome, number> {
  const o1 = Math.max(1.02, Number(homeML) || 2.4);
  const oX = Math.max(1.02, Number(drawML) || 3.3);
  const o2 = Math.max(1.02, Number(awayML) || 2.9);

  const q1 = 1 / o1;
  const qX = 1 / oX;
  const q2 = 1 / o2;
  const sumRaw = q1 + qX + q2;

  if (sumRaw <= 1.0001) {
    return { '1': q1 / sumRaw, X: qX / sumRaw, '2': q2 / sumRaw };
  }

  let lo = 1.0;
  let hi = 1.65;
  for (let iter = 0; iter < 26; iter++) {
    const mid = (lo + hi) / 2;
    const s = Math.pow(q1, mid) + Math.pow(qX, mid) + Math.pow(q2, mid);
    if (s > 1) lo = mid;
    else hi = mid;
  }
  const k = (lo + hi) / 2;
  const p1 = Math.pow(q1, k);
  const pX = Math.pow(qX, k);
  const p2 = Math.pow(q2, k);
  const norm = p1 + pX + p2;
  return {
    '1': p1 / norm,
    X: pX / norm,
    '2': p2 / norm,
  };
}

/**
 * Empirical Pari-Mutuel Crowd Pool Estimator when real 1xBet % isn't posted yet.
 */
export function estimatePublicPoolDistribution(probs: Record<TotoOutcome, number>): Record<TotoOutcome, number> {
  const raw1 = Math.pow(probs['1'], 1.24) * (probs['1'] >= 0.48 ? 1.08 : 1.0);
  const rawX = Math.pow(probs.X, 1.15) * 0.84;
  const raw2 = Math.pow(probs['2'], 1.24) * (probs['2'] >= 0.48 ? 1.05 : 0.98);
  const s = raw1 + rawX + raw2;
  return {
    '1': raw1 / s,
    X: rawX / s,
    '2': raw2 / s,
  };
}

export function sortOutcomesCanonical(outcomes: TotoOutcome[]): TotoOutcome[] {
  const order: Record<TotoOutcome, number> = { '1': 0, X: 1, '2': 2 };
  return [...new Set(outcomes)].sort((a, b) => order[a] - order[b]);
}

export function formatOutcomeCode(outcomes: TotoOutcome[]): string {
  const sorted = sortOutcomesCanonical(outcomes);
  return sorted.join('');
}

function normalizeExactPool(poolPct1X2?: Record<TotoOutcome, number>): Record<TotoOutcome, number> | null {
  if (!poolPct1X2) return null;
  const v1 = Number(poolPct1X2['1']);
  const vX = Number(poolPct1X2.X);
  const v2 = Number(poolPct1X2['2']);
  if (!Number.isFinite(v1) || !Number.isFinite(vX) || !Number.isFinite(v2)) return null;
  if (v1 <= 0 || vX <= 0 || v2 <= 0) return null;
  const s = v1 + vX + v2;
  if (s < 50 || s > 150) return null;
  return {
    '1': v1 / s,
    X: vX / s,
    '2': v2 / s,
  };
}

export interface BankerEligibilityResult {
  eligible: boolean;
  isHockeyPeriod: boolean;
  isCupMatch: boolean;
  excludedReasonThai: string | null;
}

const HOCKEY_PERIOD_REGEX =
  /(?:^|[\s(\[/\-.,:])(?:p[123]|1p|2p|3p|1st\s*period|2nd\s*period|3rd\s*period|period\s*[123]|พีเรียด\s*[123]|ช่วงที่\s*[123])(?:$|[\s)\]/\-.,:])|\b(?:nhl|khl|ahl|shl|vhl|mhl|whl|ohl|qmjhl|liiga|ice\s*hockey|hockey)\b|ฮอกกี้|ฮ็อกกี้|พีเรียด/i;

const CUP_MATCH_TEXT_REGEX =
  /\b(?:cup|copa|coppa|pokal|coupe|beker|taca|taça|trophy|shield|super\s*cup|supercopa|supercoppa|fa\s*cup|efl\s*cup|carabao|dfb|knvb|champions\s*league|europa\s*league|conference\s*league|libertadores|sudamericana|nations\s*league|world\s*cup|african\s*cup|asian\s*cup|gold\s*cup|friendly|friendlies|qualif\w*|play[\s-]*offs?)\b|บอลถ้วย|ลีกคัพ|เอฟเอ\s*คัพ|คัพ|โคปา|เดเอฟเบ|แชมเปี้ยนส์ลีก|แชมเปียนส์ลีก|ยูโรปา|ยูโรป้า|คอนเฟอเรนซ์|ซูเปอร์คัพ|กระชับมิตร|ทีมชาติ/i;

const CUP_SLUG_REGEX =
  /(?:^|\.)(?:fa|cup|copa|coppa|pokal|coupe|taca|trophy|shield|league_cup|copa_del_rey|champions|wchampions|europa|conf|nations|friendly|world)(?:$|\.|_)/i;

/**
 * Strict Banker Filter:
 * - BANS Ice Hockey / Period matches (P1, P2, P3, NHL, KHL, 1st/2nd/3rd Period)
 * - BANS Cup matches (FA Cup, EFL/Carabao Cup, Copa del Rey, Coppa Italia, DFB-Pokal, UEFA Cups, etc.)
 * Only Football League matches are eligible to become Primary Bankers!
 */
export function classifyTotoMatchBankerEligibility(raw: {
  league?: string;
  leagueSlug?: string;
  homeTeam?: string;
  awayTeam?: string;
  homeTeamThai?: string;
  awayTeamThai?: string;
}): BankerEligibilityResult {
  const combinedText = [
    raw.league || '',
    raw.homeTeam || '',
    raw.awayTeam || '',
    raw.homeTeamThai || '',
    raw.awayTeamThai || '',
  ].join(' ');
  const slug = String(raw.leagueSlug || '');

  if (HOCKEY_PERIOD_REGEX.test(combinedText) || /\b(nhl|hockey|khl)\b/i.test(slug)) {
    return {
      eligible: false,
      isHockeyPeriod: true,
      isCupMatch: false,
      excludedReasonThai: 'แบนฮอกกี้แยกพีเรียด (P1/P2/P3)',
    };
  }

  if (CUP_MATCH_TEXT_REGEX.test(combinedText) || (slug && CUP_SLUG_REGEX.test(slug))) {
    return {
      eligible: false,
      isHockeyPeriod: false,
      isCupMatch: true,
      excludedReasonThai: 'แบนบอลถ้วย (เสี่ยงโรเตชัน)',
    };
  }

  return {
    eligible: true,
    isHockeyPeriod: false,
    isCupMatch: false,
    excludedReasonThai: null,
  };
}

/**
 * Exact bounded simplex projection:
 * Finds p = (p1, pX, p2) closest to `target` such that:
 *   1. p1 + pX + p2 = 1.0
 *   2. lo[o] <= p[o] <= hi[o]  (guaranteeing |p[o] - anchor[o]| <= 0.07 for EVERY outcome!)
 */
function projectBoundedSimplex(
  target: Record<TotoOutcome, number>,
  anchor: Record<TotoOutcome, number>,
  maxDelta = MARKET_ANCHOR_MAX_DELTA
): Record<TotoOutcome, number> {
  const outcomes: TotoOutcome[] = ['1', 'X', '2'];
  const lo: Record<TotoOutcome, number> = {
    '1': Math.max(0.03, anchor['1'] - maxDelta),
    X: Math.max(0.05, anchor.X - maxDelta),
    '2': Math.max(0.03, anchor['2'] - maxDelta),
  };
  const hi: Record<TotoOutcome, number> = {
    '1': Math.min(0.94, anchor['1'] + maxDelta),
    X: Math.min(0.48, anchor.X + maxDelta),
    '2': Math.min(0.94, anchor['2'] + maxDelta),
  };

  // Water-filling bisection for lambda such that sum_o clamp(target[o] + lambda, lo[o], hi[o]) === 1
  let lamLo = -1.0;
  let lamHi = 1.0;
  for (let iter = 0; iter < 32; iter++) {
    const mid = (lamLo + lamHi) / 2;
    let sum = 0;
    for (const o of outcomes) {
      sum += clamp(target[o] + mid, lo[o], hi[o]);
    }
    if (sum < 1) lamLo = mid;
    else lamHi = mid;
  }
  const lam = (lamLo + lamHi) / 2;
  const p1 = clamp(target['1'] + lam, lo['1'], hi['1']);
  const pX = clamp(target.X + lam, lo.X, hi.X);
  const p2 = clamp(target['2'] + lam, lo['2'], hi['2']);
  const sum = p1 + pX + p2;
  return {
    '1': p1 / sum,
    X: pX / sum,
    '2': p2 / sum,
  };
}

export function analyzeTotoMatch(raw: TotoRawMatchInput): TotoAnalyzedMatch {
  const exactPool = normalizeExactPool(raw.poolPct1X2);
  const hasRealDecimalOdds =
    Number.isFinite(raw.homeML) &&
    raw.homeML >= 1.05 &&
    Number.isFinite(raw.drawML) &&
    raw.drawML >= 1.05 &&
    Number.isFinite(raw.awayML) &&
    raw.awayML >= 1.05;

  const devig = hasRealDecimalOdds ? powerDevig1X2(raw.homeML, raw.drawML, raw.awayML) : null;

  // v3.1 Market-Anchored Base:
  // 1) If scanned 1 / X / 2 percentages exist from screenshot/coupon -> use them directly as base anchor!
  // 2) Otherwise fall back to sharp de-vigged decimal market odds (or neutral league prior).
  const anchorSource: 'SCANNED_POOL' | 'MARKET_ODDS' = exactPool ? 'SCANNED_POOL' : 'MARKET_ODDS';
  const marketAnchor: Record<TotoOutcome, number> = exactPool
    ? { '1': exactPool['1'], X: exactPool.X, '2': exactPool['2'] }
    : devig
    ? { '1': devig['1'], X: devig.X, '2': devig['2'] }
    : powerDevig1X2(2.35, 3.25, 3.05);

  const effectiveHomeML = hasRealDecimalOdds
    ? raw.homeML
    : Number((1 / Math.max(0.05, marketAnchor['1'])).toFixed(2));
  const effectiveDrawML = hasRealDecimalOdds
    ? raw.drawML
    : Number((1 / Math.max(0.05, marketAnchor.X)).toFixed(2));
  const effectiveAwayML = hasRealDecimalOdds
    ? raw.awayML
    : Number((1 / Math.max(0.05, marketAnchor['2'])).toFixed(2));

  // Auxiliary adjustments from xG/Sharp Odds, Standings PPG, Recency Form & Injury Delta — STRICTLY CAPPED AT ±7%!
  const hRec = parseWdlPpg(raw.homeRecord);
  const aRec = parseWdlPpg(raw.awayRecord);
  const hForm = weightedFormScore(raw.homeFormRecentFirst);
  const aForm = weightedFormScore(raw.awayFormRecentFirst);

  let delta1 = 0;
  let deltaX = 0;
  let delta2 = 0;

  // Factor A: Sharp bookmaker / xG implied probability vs scanned pool (when both exist)
  if (exactPool && devig) {
    delta1 += clamp((devig['1'] - exactPool['1']) * 0.42, -0.045, 0.045);
    deltaX += clamp((devig.X - exactPool.X) * 0.42, -0.035, 0.035);
    delta2 += clamp((devig['2'] - exactPool['2']) * 0.42, -0.045, 0.045);
  }

  // Factor B: Season PPG + Recency-Weighted 5-Match Form
  let teamStrengthShift = 0;
  if (hRec.games >= 4 && aRec.games >= 4) {
    teamStrengthShift += clamp((hRec.ppg - aRec.ppg) * 0.018, -0.025, 0.025);
  }
  if (hForm.valid && aForm.valid) {
    teamStrengthShift += clamp((hForm.score - aForm.score) * 0.04, -0.025, 0.025);
  }

  // Factor C: Injury / Squad Availability Delta (if provided, -1..+1)
  const hInj = Number.isFinite(raw.homeInjuryImpact) ? clamp(Number(raw.homeInjuryImpact), -1, 1) : 0;
  const aInj = Number.isFinite(raw.awayInjuryImpact) ? clamp(Number(raw.awayInjuryImpact), -1, 1) : 0;
  if (hInj !== 0 || aInj !== 0) {
    teamStrengthShift += clamp((hInj - aInj) * 0.02, -0.025, 0.025);
  }

  delta1 += teamStrengthShift;
  delta2 -= teamStrengthShift;

  // Factor D: Over/Under xG total draw expectation tilt
  if (raw.overUnder && raw.overUnder <= 2.25) {
    deltaX += 0.015;
    delta1 -= 0.0075;
    delta2 -= 0.0075;
  } else if (raw.overUnder && raw.overUnder >= 3.25) {
    deltaX -= 0.015;
    delta1 += 0.0075;
    delta2 += 0.0075;
  }

  const rawTarget: Record<TotoOutcome, number> = {
    '1': marketAnchor['1'] + clamp(delta1, -MARKET_ANCHOR_MAX_DELTA, MARKET_ANCHOR_MAX_DELTA),
    X: marketAnchor.X + clamp(deltaX, -MARKET_ANCHOR_MAX_DELTA, MARKET_ANCHOR_MAX_DELTA),
    '2': marketAnchor['2'] + clamp(delta2, -MARKET_ANCHOR_MAX_DELTA, MARKET_ANCHOR_MAX_DELTA),
  };

  // Exact simplex projection guaranteeing |probs[o] - marketAnchor[o]| <= 0.07 (±7%) AND sum === 1!
  const probs = projectBoundedSimplex(rawTarget, marketAnchor, MARKET_ANCHOR_MAX_DELTA);
  const { '1': p1, X: pX, '2': p2 } = probs;

  const adjustmentPct: Record<TotoOutcome, number> = {
    '1': Number(((probs['1'] - marketAnchor['1']) * 100).toFixed(1)),
    X: Number(((probs.X - marketAnchor.X) * 100).toFixed(1)),
    '2': Number(((probs['2'] - marketAnchor['2']) * 100).toFixed(1)),
  };

  const publicPool = exactPool ?? estimatePublicPoolDistribution(probs);
  const isPoolExact = Boolean(exactPool);
  const valueIndex: Record<TotoOutcome, number> = {
    '1': Number((probs['1'] / Math.max(0.01, publicPool['1'])).toFixed(2)),
    X: Number((probs.X / Math.max(0.01, publicPool.X)).toFixed(2)),
    '2': Number((probs['2'] / Math.max(0.01, publicPool['2'])).toFixed(2)),
  };
  const edgePct: Record<TotoOutcome, number> = {
    '1': Number(((probs['1'] - publicPool['1']) * 100).toFixed(1)),
    X: Number(((probs.X - publicPool.X) * 100).toFixed(1)),
    '2': Number(((probs['2'] - publicPool['2']) * 100).toFixed(1)),
  };

  // Normalized Shannon Entropy H in [0, 1]
  const rawEntropy = -(
    p1 * Math.log(Math.max(1e-9, p1)) +
    pX * Math.log(Math.max(1e-9, pX)) +
    p2 * Math.log(Math.max(1e-9, p2))
  );
  const entropy = Number(clamp(rawEntropy / Math.log(3), 0, 1).toFixed(3));

  const ranked = (['1', 'X', '2'] as TotoOutcome[]).sort((a, b) => probs[b] - probs[a]);
  const recommendedSingle = ranked[0];
  const recommendedDouble: [TotoOutcome, TotoOutcome] = sortOutcomesCanonical([ranked[0], ranked[1]]) as [
    TotoOutcome,
    TotoOutcome
  ];

  // Composite Dynamic Banker Confidence Score (used to rank Top-4 Bankers dynamically across any draw)
  const fav = ranked[0];
  const runnerUp = ranked[1];
  const probMargin = probs[fav] - probs[runnerUp];
  const confidenceScore = Number(
    (probs[fav] + probMargin * 0.65 - entropy * 0.35 + (valueIndex[fav] >= 1.0 ? 0.025 : 0)).toFixed(4)
  );

  // Contrarian & Value Pick detection (True % meaningfully exceeds 1xBet Pool %, calibrated for ±7% Market-Anchored model)
  const viableContrarian = (['1', 'X', '2'] as TotoOutcome[])
    .filter((o) => probs[o] >= 0.2)
    .sort((a, b) => valueIndex[b] - valueIndex[a]);
  const contrarianOutcome = viableContrarian[0] || recommendedSingle;

  const valueCandidates = (['1', 'X', '2'] as TotoOutcome[])
    .filter((o) => probs[o] >= 0.22 && (edgePct[o] >= 2.0 || valueIndex[o] >= 1.07))
    .sort((a, b) => edgePct[b] - edgePct[a] || valueIndex[b] - valueIndex[a]);
  const valuePickOutcome: TotoOutcome | null = valueCandidates[0] || null;

  const overbetTrapOutcome: TotoOutcome | null =
    valueIndex[fav] <= 0.92 && probs[fav] < 0.62 ? fav : null;

  // Expected goals projection
  const totalG = clamp(raw.overUnder || 2.55, 1.95, 3.55);
  const homeStrengthShare = clamp(p1 + pX * 0.5, 0.18, 0.84);
  const homeXg = Number((totalG * homeStrengthShare).toFixed(2));
  const awayXg = Number((totalG * (1 - homeStrengthShare)).toFixed(2));

  // Initial standalone role (refined across the full slate by analyzeTotoSlate)
  let role: 'BANKER' | 'DOUBLE_ZONE' | 'CHAOS_TRAP';
  let roleLabelThai: string;
  if (probs[fav] >= 0.52 && entropy <= 0.86) {
    role = 'BANKER';
    roleLabelThai = 'ตัวยืน (Banker)';
  } else if (entropy <= 0.96) {
    role = 'DOUBLE_ZONE';
    roleLabelThai = 'กัน 2 หน้า (Double)';
  } else {
    role = 'CHAOS_TRAP';
    roleLabelThai = 'คู่สูสี/ดักเสมอ';
  }

  const topPct = (probs[fav] * 100).toFixed(1);
  const dblPct = ((probs[recommendedDouble[0]] + probs[recommendedDouble[1]]) * 100).toFixed(1);
  const favName = fav === '1' ? raw.homeTeamThai || raw.homeTeam : fav === '2' ? raw.awayTeamThai || raw.awayTeam : 'ผลเสมอ';

  let rationaleThai = '';
  if (role === 'BANKER') {
    rationaleThai = `ฐานตลาด ±7% • ${favName} โอกาสแท้ ${topPct}% (xG ${homeXg}–${awayXg}) เหมาะเป็นตัวยืนหน้าเดียว [${fav}]`;
  } else if (role === 'DOUBLE_ZONE') {
    rationaleThai = `คู่สมดุล (Entropy ${entropy.toFixed(2)}) • กัน 2 หน้า [${formatOutcomeCode(recommendedDouble)}] คลุมโอกาส ${dblPct}%${valuePickOutcome ? ` | Value Pick หน้า [${valuePickOutcome}] (+${edgePct[valuePickOutcome]}%, VI ${valueIndex[valuePickOutcome].toFixed(2)}x)` : ''}`;
  } else {
    rationaleThai = `คู่สูสีออกได้ 3 หน้า (Entropy ${entropy.toFixed(2)}) • มีโอกาสออกเสมอ ${(probs.X * 100).toFixed(1)}%${valuePickOutcome ? ` | Value Pick หน้า [${valuePickOutcome}] (VI ${valueIndex[valuePickOutcome].toFixed(2)}x)` : ''}`;
  }

  const eligibility = classifyTotoMatchBankerEligibility(raw);

  return {
    ...raw,
    homeML: effectiveHomeML,
    drawML: effectiveDrawML,
    awayML: effectiveAwayML,
    probs,
    marketAnchor,
    adjustmentPct,
    anchorSource,
    publicPool,
    isPoolExact,
    valueIndex,
    edgePct,
    entropy,
    confidenceScore,
    bankerRank: 99,
    isDynamicBanker: false,
    bankerEligible: eligibility.eligible,
    isHockeyPeriod: eligibility.isHockeyPeriod,
    isCupMatch: eligibility.isCupMatch,
    bankerExcludedReason: eligibility.excludedReasonThai,
    isCoreMatch: false,
    coreRank: 99,
    role,
    roleLabelThai,
    homeXg,
    awayXg,
    recommendedSingle,
    recommendedDouble,
    contrarianOutcome,
    valuePickOutcome,
    overbetTrapOutcome,
    rationaleThai,
  };
}

/**
 * Strict Dynamic Banker Selection + Core 9 Identification across the full 12/14/15-match slate:
 *   1. STRICT BANKER FILTER: Only Football League matches (bankerEligible === true) can become Bankers!
 *      Hockey Period matches (P1/P2/P3) and Cup matches are NEVER picked as Bankers.
 *   2. CORE 9 MATCHES: Selects the 9 matches with highest top-outcome probability (anchored by the Strict League Bankers)
 *      for Core-Heavy Wheeling (>=75% primary agreement across all generated sets).
 */
export function analyzeTotoSlate(rawMatches: TotoRawMatchInput[], dynamicBankerCount = 4): TotoAnalyzedMatch[] {
  const analyzed = rawMatches.map((m, idx) => analyzeTotoMatch({ ...m, index: m.index || idx + 1 }));
  if (analyzed.length === 0) return [];

  const targetBankers = Math.min(dynamicBankerCount, Math.max(1, Math.floor(analyzed.length / 3)));

  // 1. Strict Banker Filter: rank ONLY eligible Football League matches for Top-4 Banker slots
  const eligibleForBanker = analyzed
    .filter((m) => m.bankerEligible)
    .sort((a, b) => b.confidenceScore - a.confidenceScore || a.entropy - b.entropy);

  const bankerRankById = new Map<string, number>();
  eligibleForBanker.forEach((m, i) => bankerRankById.set(m.id, i + 1));

  // 2. Core 9 Ranking: Bankers first (1..K), then remaining matches by highest top-outcome true probability
  const coreCount = Math.min(9, analyzed.length);
  const coreRankedOrder = [...analyzed].sort((a, b) => {
    const aIsBanker = (bankerRankById.get(a.id) ?? 99) <= targetBankers ? 1 : 0;
    const bIsBanker = (bankerRankById.get(b.id) ?? 99) <= targetBankers ? 1 : 0;
    if (aIsBanker !== bIsBanker) return bIsBanker - aIsBanker;
    const aTopProb = a.probs[a.recommendedSingle];
    const bTopProb = b.probs[b.recommendedSingle];
    if (Math.abs(bTopProb - aTopProb) > 0.001) return bTopProb - aTopProb;
    return b.confidenceScore - a.confidenceScore || a.entropy - b.entropy;
  });

  const coreRankById = new Map<string, number>();
  coreRankedOrder.forEach((m, i) => coreRankById.set(m.id, i + 1));

  return analyzed.map((m) => {
    const rank = bankerRankById.get(m.id) ?? 99;
    const isDynamicBanker = m.bankerEligible && rank <= targetBankers;
    const coreRank = coreRankById.get(m.id) ?? 99;
    const isCoreMatch = coreRank <= coreCount;

    const role: 'BANKER' | 'DOUBLE_ZONE' | 'CHAOS_TRAP' = isDynamicBanker
      ? 'BANKER'
      : !m.bankerEligible || m.entropy >= 0.965 || m.probs.X >= 0.31
      ? 'CHAOS_TRAP'
      : 'DOUBLE_ZONE';

    const roleLabelThai = isDynamicBanker
      ? `ตัวยืนลีก #${rank} (1 หน้า)`
      : !m.bankerEligible
      ? `ห้ามยืน (${m.isHockeyPeriod ? 'ฮอกกี้ P1–P3' : 'บอลถ้วย'})`
      : isCoreMatch
      ? `แกนหลัก Core #${coreRank}`
      : role === 'CHAOS_TRAP'
      ? 'กัน 2 หน้า / โซนเสมอ'
      : 'กัน 2 หน้า (ลดรูป)';

    const topPct = (m.probs[m.recommendedSingle] * 100).toFixed(1);
    const dblPct = ((m.probs[m.recommendedDouble[0]] + m.probs[m.recommendedDouble[1]]) * 100).toFixed(1);
    const favName =
      m.recommendedSingle === '1'
        ? m.homeTeamThai || m.homeTeam
        : m.recommendedSingle === '2'
        ? m.awayTeamThai || m.awayTeam
        : 'เสมอ';

    const valueNote = m.valuePickOutcome
      ? ` • Value Pick หน้า [${m.valuePickOutcome}] โอกาสแท้ ${(m.probs[m.valuePickOutcome] * 100).toFixed(1)}% vs พูล ${(m.publicPool[m.valuePickOutcome] * 100).toFixed(0)}% (VI ${m.valueIndex[m.valuePickOutcome].toFixed(2)}x)`
      : '';

    const rationaleThai = isDynamicBanker
      ? `ติดอันดับตัวยืนฟุตบอลลีก #${rank}/${eligibleForBanker.length} • ${favName} โอกาสแท้ ${topPct}% (xG ${m.homeXg}–${m.awayXg}) ล็อกหน้าเดียว [${m.recommendedSingle}]${valueNote}`
      : !m.bankerEligible
      ? `🚫 ${m.bankerExcludedReason} — ระบบห้ามใช้เป็นตัวยืนหลักเด็ดขาด • กัน 2 หน้า [${formatOutcomeCode(m.recommendedDouble)}] คลุม ${dblPct}%${valueNote}`
      : isCoreMatch
      ? `กลุ่มแกนหลัก Core #${coreRank}/9 (บังคับเกาะกลุ่ม ≥75% ทุกชุด) • หน้าหลัก [${m.recommendedSingle}] โอกาสแท้ ${topPct}% | กันรอง [${formatOutcomeCode(m.recommendedDouble)}] (${dblPct}%)${valueNote}`
      : `โซนกระจายลดรูป #${coreRank}/${analyzed.length} (Entropy ${m.entropy.toFixed(2)}) • กัน 2 หน้า [${formatOutcomeCode(m.recommendedDouble)}] คลุม ${dblPct}% (โอกาสเสมอ ${(m.probs.X * 100).toFixed(1)}%)${valueNote}`;

    return {
      ...m,
      bankerRank: rank,
      isDynamicBanker,
      isCoreMatch,
      coreRank,
      role,
      roleLabelThai,
      rationaleThai,
    };
  });
}

/**
 * Exact Poisson-Binomial Dynamic Programming calculator.
 */
export function computeTicketDistribution(
  matches: TotoAnalyzedMatch[],
  selections: TotoSelectionMap,
  mode: TotoMode
): TotoDistributionStats {
  const cfg = TOTO_MODE_CONFIGS[mode];
  const n = matches.length;
  let combinations = 1;
  let expectedHits = 0;
  let bankerCount = 0;
  let doubleCount = 0;
  let tripleCount = 0;
  let drawPickCount = 0;
  let totalVi = 0;

  let dp: number[] = [1];

  for (const m of matches) {
    const picked = sortOutcomesCanonical(
      selections[m.id] && selections[m.id].length > 0 ? selections[m.id] : [m.recommendedSingle]
    );
    const k = picked.length;
    combinations *= k;
    if (k === 1) bankerCount++;
    else if (k === 2) doubleCount++;
    else tripleCount++;
    if (picked.includes('X')) drawPickCount++;

    const hitProb = clamp(
      picked.reduce((acc, o) => acc + (m.probs[o] || 0), 0),
      0,
      1
    );
    expectedHits += hitProb;

    const avgMatchVi = picked.reduce((acc, o) => acc + (m.valueIndex[o] || 1), 0) / k;
    totalVi += avgMatchVi;

    const next = new Array<number>(dp.length + 1).fill(0);
    for (let j = 0; j < dp.length; j++) {
      next[j] += dp[j] * (1 - hitProb);
      next[j + 1] += dp[j] * hitProb;
    }
    dp = next;
  }

  const atLeastProbs = new Array<number>(n + 1).fill(0);
  let suffix = 0;
  for (let k = n; k >= 0; k--) {
    suffix += dp[k] || 0;
    atLeastProbs[k] = clamp(suffix, 0, 1);
  }

  const minPrizeK = Math.min(n, cfg.minPrizeHits);
  const midTierK = Math.min(n, mode === 'FREE_TOTO_12' ? 10 : 11);
  const highTierK = Math.min(n, mode === 'FREE_TOTO_12' ? 11 : 13);

  return {
    matchCount: n,
    minPrizeHits: minPrizeK,
    combinations,
    expectedHits: Number(expectedHits.toFixed(2)),
    exactProbs: dp,
    atLeastProbs,
    minPrizeProbPct: Number(((atLeastProbs[minPrizeK] || 0) * 100).toFixed(2)),
    midTierProbPct: Number(((atLeastProbs[midTierK] || 0) * 100).toFixed(2)),
    highTierProbPct: Number(((atLeastProbs[highTierK] || 0) * 100).toFixed(2)),
    jackpotProbPct: Number(((dp[n] || 0) * 100).toFixed(4)),
    avgValueIndex: n > 0 ? Number((totalVi / n).toFixed(2)) : 1.0,
    bankerCount,
    doubleCount,
    tripleCount,
    drawPickCount,
  };
}

/**
 * Enforces the Draw Quota Rule (3–4 Draws `X` per ticket) on a single 1-outcome-per-match vector:
 *   - NEVER overrides Strict League Bankers
 *   - Respects Core-Heavy Consensus >= 75% (prefers flexing non-Core matches first, and only touches
 *     non-banker Core matches if remaining Core primary agreement stays >= minCorePrimaryHits!)
 */
function enforceSingleTicketDrawQuota(
  matches: TotoAnalyzedMatch[],
  picks: TotoOutcome[],
  minDraws = 3,
  maxDraws = 4,
  minCorePrimaryHits = 0
): TotoOutcome[] {
  const out = [...picks];
  if (matches.length < 6) return out;

  const countDraws = () => out.filter((o) => o === 'X').length;
  const countCorePrimary = () =>
    matches.reduce((acc, m, i) => acc + (m.isCoreMatch && out[i] === m.recommendedSingle ? 1 : 0), 0);

  // 1. If fewer than minDraws (3), promote highest Draw-probability non-banker matches to 'X'
  //    Strictly prefer non-Core matches first so Core-9 cohesion stays maximally intact!
  while (countDraws() < minDraws) {
    let bestIdx = -1;
    let bestScore = -Infinity;
    const corePrimaryNow = countCorePrimary();

    for (let i = 0; i < matches.length; i++) {
      if (out[i] === 'X') continue;
      const m = matches[i];
      if (m.isDynamicBanker) continue;

      const breaksCoreMatch = m.isCoreMatch && out[i] === m.recommendedSingle;
      if (breaksCoreMatch && corePrimaryNow - 1 < minCorePrimaryHits) continue;

      // Minimize probability loss while rewarding high X prob & keeping Core matches untouched
      const loss = m.probs[out[i]] - m.probs.X;
      const corePenalty = breaksCoreMatch ? 0.32 : 0;
      const score = m.probs.X * 1.45 + (m.valueIndex.X - 1) * 0.14 - loss * 0.85 - corePenalty;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;
    out[bestIdx] = 'X';
  }

  // 2. If more than maxDraws (4), revert lowest Draw-probability non-banker 'X' back to strongest 1/2 outcome
  //    Prefer restoring Core matches back to their primary outcome first!
  while (countDraws() > maxDraws) {
    let worstIdx = -1;
    let bestSwapGain = -Infinity;
    for (let i = 0; i < matches.length; i++) {
      if (out[i] !== 'X') continue;
      const m = matches[i];
      if (m.isDynamicBanker) continue;
      const alt: TotoOutcome = m.probs['1'] >= m.probs['2'] ? '1' : '2';
      const restoresCore = m.isCoreMatch && alt === m.recommendedSingle ? 0.25 : 0;
      const gain = m.probs[alt] - m.probs.X + restoresCore;
      if (gain > bestSwapGain) {
        bestSwapGain = gain;
        worstIdx = i;
      }
    }
    if (worstIdx === -1) break;
    const m = matches[worstIdx];
    out[worstIdx] = m.probs['1'] >= m.probs['2'] ? '1' : '2';
  }

  return out;
}

/**
 * Budget-Constrained Dynamic Programming Ticket Optimizer with Dynamic Bankers + Draw Quota Rule (3–4 X).
 */
export function optimizeTotoTicket(
  matches: TotoAnalyzedMatch[],
  mode: TotoMode,
  strategy: TotoStrategy,
  maxCombinations: number,
  enforceDrawQuota = true
): TotoSelectionMap {
  const cfg = TOTO_MODE_CONFIGS[mode];
  const selections: TotoSelectionMap = {};

  // Step 1: Base 1-outcome vector respecting Dynamic Bankers + Contrarian swaps
  let baseVector: TotoOutcome[] = matches.map((m) => m.recommendedSingle);

  if (strategy === 'JACKPOT_CONTRARIAN') {
    const trapCandidates = matches
      .map((m, idx) => ({ m, idx }))
      .filter(
        ({ m }) =>
          !m.isDynamicBanker &&
          m.contrarianOutcome !== m.recommendedSingle &&
          m.probs[m.contrarianOutcome] >= 0.25
      )
      .sort((a, b) => b.m.valueIndex[b.m.contrarianOutcome] - a.m.valueIndex[a.m.contrarianOutcome]);

    const maxSwaps = !cfg.allowMultiCoverage || maxCombinations <= 2 ? 2 : 1;
    for (const trap of trapCandidates.slice(0, maxSwaps)) {
      baseVector[trap.idx] = trap.m.contrarianOutcome;
    }
  }

  // Apply Draw Quota Rule (3–4 X) on base single ticket
  if (enforceDrawQuota && matches.length >= 10) {
    baseVector = enforceSingleTicketDrawQuota(matches, baseVector, 3, 4);
  }

  matches.forEach((m, idx) => {
    selections[m.id] = [baseVector[idx]];
  });

  if (!cfg.allowMultiCoverage || maxCombinations <= 1) {
    return selections;
  }

  const scoreTicket = (sel: TotoSelectionMap): number => {
    const dist = computeTicketDistribution(matches, sel, mode);
    const drawBonus = enforceDrawQuota && dist.drawPickCount >= 3 ? 1.5 : 0;
    if (strategy === 'SAFE_CASHIN') {
      return dist.minPrizeProbPct * 1.0 + dist.midTierProbPct * 0.2 + dist.expectedHits * 1.5 + drawBonus;
    }
    if (strategy === 'JACKPOT_CONTRARIAN') {
      return (
        dist.minPrizeProbPct * 0.45 +
        dist.midTierProbPct * 0.65 +
        dist.highTierProbPct * 1.4 +
        dist.avgValueIndex * 18 +
        drawBonus
      );
    }
    return (
      dist.minPrizeProbPct * 0.72 +
      dist.midTierProbPct * 0.48 +
      dist.highTierProbPct * 0.35 +
      dist.avgValueIndex * 4 +
      drawBonus
    );
  };

  // Step 2: Greedy exact-DP marginal gain loop — protects Top-4 Dynamic Bankers as 1-outcome singles
  let currentCombos = 1;
  let currentScore = scoreTicket(selections);

  for (let step = 0; step < 20; step++) {
    let bestMatchId: string | null = null;
    let bestNextOutcomes: TotoOutcome[] | null = null;
    let bestEfficiency = -Infinity;
    let bestNextCombos = currentCombos;

    for (const m of matches) {
      // Keep Top-4 Dynamic Bankers strictly as 1-outcome anchors unless user gives huge 64x+ budget
      if (m.isDynamicBanker && maxCombinations <= 32) continue;

      const curr = selections[m.id];
      // Reduced System prefers Doubles (2 outcomes) over Triples on <= 32x budgets
      const maxLen = maxCombinations <= 32 ? 2 : 3;
      if (curr.length >= maxLen) continue;

      const nextLen = curr.length + 1;
      const nextCombos = (currentCombos / curr.length) * nextLen;
      if (nextCombos > maxCombinations) continue;

      const remaining = (['1', 'X', '2'] as TotoOutcome[]).filter((o) => !curr.includes(o));
      remaining.sort((a, b) => {
        if (strategy === 'JACKPOT_CONTRARIAN') {
          return m.probs[b] * m.valueIndex[b] - m.probs[a] * m.valueIndex[a];
        }
        return m.probs[b] - m.probs[a];
      });
      const addOutcome = remaining[0];
      const nextOutcomes = sortOutcomesCanonical([...curr, addOutcome]);

      const trial: TotoSelectionMap = { ...selections, [m.id]: nextOutcomes };
      const trialScore = scoreTicket(trial);
      const gain = trialScore - currentScore;
      const costRatio = Math.log(nextLen / curr.length);
      const efficiency = gain / costRatio;

      if (efficiency > bestEfficiency) {
        bestEfficiency = efficiency;
        bestMatchId = m.id;
        bestNextOutcomes = nextOutcomes;
        bestNextCombos = nextCombos;
      }
    }

    if (!bestMatchId || !bestNextOutcomes || bestEfficiency <= 0) break;

    selections[bestMatchId] = bestNextOutcomes;
    currentCombos = bestNextCombos;
    currentScore = scoreTicket(selections);
  }

  return selections;
}

/**
 * Deterministic PRNG (Mulberry32) so union probabilities across Reduced System sets are stable & reproducible.
 */
function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const SMART_SKIP_THRESHOLD_PCT = 45;

/**
 * Generates a Core-Heavy Wheeling Reduced System (1 / 8 / 12 / 16 sets) engineered to maximize Monte Carlo P(>= 9):
 *   1. Strict Banker Filter: Locks ONLY eligible Football League Bankers (no Hockey P1-P3 / no Cup matches) to 1 outcome across EVERY set
 *   2. Core-Heavy Wheeling: Identifies the Core 9 highest-probability matches and STRICTLY enforces >= 75% primary agreement
 *      (>= 7 out of 9 Core matches identical to primary outcome) on EVERY SINGLE TICKET so tickets cluster together to cross 9+ hits!
 *   3. Greedy Submodular Monte Carlo Selection: Evaluates a rich Core-Heavy candidate pool and picks the K sets that maximize
 *      combined Union P(>= 9) across correlated simulations (while enforcing Draw Quota 3–4X on every set).
 *   4. Independent 15,000-Trial Monte Carlo Verification + Smart Skip Threshold (< 45% flags high-risk round & recommends 1 set).
 */
export function buildReducedSystemPlan(params: {
  matches: TotoAnalyzedMatch[];
  mode: TotoMode;
  strategy: TotoStrategy;
  setCount: number; // 1, 8, 12, or 16
  stakePerSet: number;
  enforceDrawQuota?: boolean;
}): ReducedSystemPlan {
  const { matches, mode, strategy, setCount, stakePerSet, enforceDrawQuota = true } = params;
  const cfg = TOTO_MODE_CONFIGS[mode];
  const n = matches.length;
  const targetSets = Math.max(1, Math.min(32, setCount));
  const minPrizeK = Math.min(n, cfg.minPrizeHits);
  const midTierK = Math.min(n, mode === 'FREE_TOTO_12' ? 10 : 11);

  const bankerIndices = matches
    .filter((m) => m.isDynamicBanker)
    .sort((a, b) => a.bankerRank - b.bankerRank)
    .map((m) => m.index);

  const bankerExcludedMatches = matches
    .filter((m) => !m.bankerEligible && m.bankerExcludedReason)
    .map((m) => ({
      index: m.index,
      matchTitle:
        m.homeTeamThai && m.awayTeamThai
          ? `${m.homeTeamThai} vs ${m.awayTeamThai}`
          : `${m.homeTeam} vs ${m.awayTeam}`,
      reasonThai: m.bankerExcludedReason!,
    }));

  // Core 9 Matches (top 9 highest-probability matches, anchored by Strict League Bankers)
  const corePositions = matches
    .map((m, pos) => ({ m, pos }))
    .filter(({ m }) => m.isCoreMatch)
    .sort((a, b) => a.m.coreRank - b.m.coreRank);
  const coreIndices = corePositions.map(({ m }) => m.index).sort((a, b) => a - b);
  const coreTotal = corePositions.length;
  // Enforce >= 75% primary agreement inside Core 9 (for 9 matches -> ceil(6.75) = 7/9 = 77.8% >= 75%!)
  const minCorePrimaryHits = coreTotal > 0 ? Math.ceil(coreTotal * 0.75) : 0;
  const maxCoreFlips = Math.max(0, coreTotal - minCorePrimaryHits);

  // Core Flex slots = non-banker matches inside Core 9 (typically 5 matches: Core #5..#9)
  const coreFlexSlots = corePositions
    .filter(({ m }) => !m.isDynamicBanker)
    .sort((a, b) => b.m.entropy - a.m.entropy); // weakest Core flex first

  // Outer slots = volatile non-Core matches (ranks 10..14/15) — primary zone for wheeling & Draw Quota!
  const outerSlots = matches
    .map((m, pos) => ({ m, pos }))
    .filter(({ m }) => !m.isCoreMatch && !m.isDynamicBanker)
    .sort((a, b) => b.m.entropy - a.m.entropy || a.m.confidenceScore - b.m.confidenceScore);

  const getSecondaryOutcome = (m: TotoAnalyzedMatch): TotoOutcome => {
    const others = (['1', 'X', '2'] as TotoOutcome[]).filter((o) => o !== m.recommendedSingle);
    others.sort((a, b) => {
      if (strategy === 'JACKPOT_CONTRARIAN') {
        return m.probs[b] * m.valueIndex[b] - m.probs[a] * m.valueIndex[a];
      }
      return m.probs[b] - m.probs[a];
    });
    return others[0];
  };

  const getThirdOutcome = (m: TotoAnalyzedMatch): TotoOutcome => {
    const others = (['1', 'X', '2'] as TotoOutcome[]).filter((o) => o !== m.recommendedSingle);
    others.sort((a, b) => m.probs[b] - m.probs[a]);
    return others[1] || others[0];
  };

  // Base vector = 100% primary highest-probability outcome on every match
  const baseLine: TotoOutcome[] = matches.map((m) => m.recommendedSingle);

  const countCorePrimary = (vec: TotoOutcome[]): number =>
    corePositions.reduce((acc, { m, pos }) => acc + (vec[pos] === m.recommendedSingle ? 1 : 0), 0);

  // Build a rich pool of strictly valid Core-Heavy candidate tickets
  const candidateMap = new Map<string, TotoOutcome[]>();

  const registerCandidate = (rawVec: TotoOutcome[]) => {
    let vec = [...rawVec];
    // Guarantee Strict Bankers stay locked to primary outcome
    for (let i = 0; i < n; i++) {
      if (matches[i].isDynamicBanker) {
        vec[i] = matches[i].recommendedSingle;
      }
    }
    // Enforce Draw Quota (3–4 X) without ever breaking Core >= 75% or Strict Bankers
    if (enforceDrawQuota && n >= 10) {
      vec = enforceSingleTicketDrawQuota(matches, vec, 3, 4, minCorePrimaryHits);
    }
    // Final hard verification: Core >= 75% consensus
    if (countCorePrimary(vec) < minCorePrimaryHits) {
      // Repair any excess Core flips back to primary outcome (strongest Core first)
      for (const { m, pos } of [...coreFlexSlots].reverse()) {
        if (countCorePrimary(vec) >= minCorePrimaryHits) break;
        if (vec[pos] !== m.recommendedSingle) {
          vec[pos] = m.recommendedSingle;
        }
      }
      if (enforceDrawQuota && n >= 10) {
        vec = enforceSingleTicketDrawQuota(matches, vec, 3, 4, minCorePrimaryHits);
      }
    }
    if (countCorePrimary(vec) < minCorePrimaryHits) return;
    const key = vec.join('-');
    if (!candidateMap.has(key)) {
      candidateMap.set(key, vec);
    }
  };

  // Candidate Group 1: Pure Core (0 Core flips) + systematic combinations of 0..3 Outer flips (secondary & X)
  const outerCount = outerSlots.length;
  registerCandidate(baseLine);

  // All 1-flip, 2-flip, and 3-flip outer patterns (using 2nd outcome)
  for (let i = 0; i < outerCount; i++) {
    const v1 = [...baseLine];
    v1[outerSlots[i].pos] = getSecondaryOutcome(outerSlots[i].m);
    registerCandidate(v1);

    // Also try X on outer slot if secondary wasn't X
    if (v1[outerSlots[i].pos] !== 'X' && outerSlots[i].m.recommendedSingle !== 'X') {
      const v1x = [...baseLine];
      v1x[outerSlots[i].pos] = 'X';
      registerCandidate(v1x);
    }

    for (let j = i + 1; j < outerCount; j++) {
      const v2 = [...v1];
      v2[outerSlots[j].pos] = getSecondaryOutcome(outerSlots[j].m);
      registerCandidate(v2);

      for (let k = j + 1; k < outerCount; k++) {
        const v3 = [...v2];
        v3[outerSlots[k].pos] = getSecondaryOutcome(outerSlots[k].m);
        registerCandidate(v3);
      }
    }
  }

  // Candidate Group 2: Exactly 1 Core Flex flip (8/9 = 88.9% Core cohesion) + 0..2 Outer flips
  if (maxCoreFlips >= 1) {
    for (let c1 = 0; c1 < coreFlexSlots.length; c1++) {
      const cf1 = coreFlexSlots[c1];
      const baseC1 = [...baseLine];
      baseC1[cf1.pos] = getSecondaryOutcome(cf1.m);
      registerCandidate(baseC1);

      for (let i = 0; i < outerCount; i++) {
        const v1 = [...baseC1];
        v1[outerSlots[i].pos] = getSecondaryOutcome(outerSlots[i].m);
        registerCandidate(v1);

        for (let j = i + 1; j < outerCount; j++) {
          const v2 = [...v1];
          v2[outerSlots[j].pos] = getSecondaryOutcome(outerSlots[j].m);
          registerCandidate(v2);
        }
      }
    }
  }

  // Candidate Group 3: Exactly 2 Core Flex flips (7/9 = 77.8% >= 75% Core cohesion) + 0..2 Outer flips
  if (maxCoreFlips >= 2) {
    for (let c1 = 0; c1 < coreFlexSlots.length; c1++) {
      for (let c2 = c1 + 1; c2 < coreFlexSlots.length; c2++) {
        const baseC2 = [...baseLine];
        baseC2[coreFlexSlots[c1].pos] = getSecondaryOutcome(coreFlexSlots[c1].m);
        baseC2[coreFlexSlots[c2].pos] = getSecondaryOutcome(coreFlexSlots[c2].m);
        registerCandidate(baseC2);

        for (let i = 0; i < Math.min(outerCount, 4); i++) {
          const v1 = [...baseC2];
          v1[outerSlots[i].pos] = getSecondaryOutcome(outerSlots[i].m);
          registerCandidate(v1);
        }
      }
    }
  }

  // Candidate Group 4: Third-outcome outer hedges if pool needs extra diversity for 12–16 sets
  if (candidateMap.size < targetSets * 3 && outerCount > 0) {
    for (let i = 0; i < outerCount; i++) {
      const vt = [...baseLine];
      vt[outerSlots[i].pos] = getThirdOutcome(outerSlots[i].m);
      registerCandidate(vt);
      for (let j = 0; j < outerCount; j++) {
        if (i === j) continue;
        const vt2 = [...vt];
        vt2[outerSlots[j].pos] = getSecondaryOutcome(outerSlots[j].m);
        registerCandidate(vt2);
      }
    }
  }

  // Rank candidates by individual exact P(>= minPrizeK) & keep top 180 for fast greedy submodular selection
  const allCandidates = Array.from(candidateMap.values()).map((vec) => {
    const selMap: TotoSelectionMap = {};
    matches.forEach((m, idx) => {
      selMap[m.id] = [vec[idx]];
    });
    const dist = computeTicketDistribution(matches, selMap, mode);
    return {
      vec,
      numVec: vec.map((o) => (o === '1' ? 0 : o === 'X' ? 1 : 2)),
      dist,
    };
  });

  allCandidates.sort(
    (a, b) =>
      b.dist.minPrizeProbPct - a.dist.minPrizeProbPct ||
      b.dist.expectedHits - a.dist.expectedHits ||
      b.dist.midTierProbPct - a.dist.midTierProbPct
  );

  const optPool = allCandidates.slice(0, Math.max(targetSets * 6, 180));

  // Greedy Submodular Selection on a fast seeded 4,000-trial training batch to MAXIMIZE Union P(>= 9)!
  const selectedCandidates: typeof optPool = [];
  if (optPool.length > 0 && n > 0) {
    const OPT_TRIALS = 4000;
    const optRng = createSeededRng(n * 7919 + targetSets * 997 + Math.round((matches[0]?.probs['1'] || 0.4) * 9973));
    const p1Arr = matches.map((m) => m.probs['1']);
    const p1XArr = matches.map((m) => m.probs['1'] + m.probs.X);

    const optRealized = new Uint8Array(OPT_TRIALS * n);
    for (let t = 0; t < OPT_TRIALS; t++) {
      const baseOff = t * n;
      for (let i = 0; i < n; i++) {
        const u = optRng();
        optRealized[baseOff + i] = u < p1Arr[i] ? 0 : u < p1XArr[i] ? 1 : 2;
      }
    }

    const chosenIdxSet = new Set<number>();
    const coveredMin = new Uint8Array(OPT_TRIALS);
    const coveredMid = new Uint8Array(OPT_TRIALS);

    // Ticket 1: always pick the #1 highest individual P(>= 9) Core-Heavy anchor ticket
    selectedCandidates.push(optPool[0]);
    chosenIdxSet.add(0);
    {
      const v0 = optPool[0].numVec;
      for (let t = 0; t < OPT_TRIALS; t++) {
        const off = t * n;
        let h = 0;
        for (let i = 0; i < n; i++) {
          if (v0[i] === optRealized[off + i]) h++;
        }
        if (h >= minPrizeK) coveredMin[t] = 1;
        if (h >= midTierK) coveredMid[t] = 1;
      }
    }

    // Tickets 2..K: greedily pick the next Core-Heavy candidate adding maximum NEW 9+ wins!
    while (selectedCandidates.length < targetSets && chosenIdxSet.size < optPool.length) {
      let bestIdx = -1;
      let bestGainScore = -1;

      for (let cIdx = 0; cIdx < optPool.length; cIdx++) {
        if (chosenIdxSet.has(cIdx)) continue;
        const cand = optPool[cIdx];
        const v = cand.numVec;
        let newMin = 0;
        let newMid = 0;

        for (let t = 0; t < OPT_TRIALS; t++) {
          if (coveredMin[t] && coveredMid[t]) continue;
          const off = t * n;
          let h = 0;
          for (let i = 0; i < n; i++) {
            if (v[i] === optRealized[off + i]) h++;
          }
          if (!coveredMin[t] && h >= minPrizeK) newMin++;
          if (!coveredMid[t] && h >= midTierK) newMid++;
        }

        const contrarianBonus = strategy === 'JACKPOT_CONTRARIAN' ? cand.dist.avgValueIndex * 2.5 : 0;
        const gainScore =
          newMin * 1.0 + newMid * 0.35 + cand.dist.expectedHits * 0.05 + contrarianBonus;

        if (gainScore > bestGainScore) {
          bestGainScore = gainScore;
          bestIdx = cIdx;
        }
      }

      if (bestIdx === -1) break;
      chosenIdxSet.add(bestIdx);
      const picked = optPool[bestIdx];
      selectedCandidates.push(picked);

      const vp = picked.numVec;
      for (let t = 0; t < OPT_TRIALS; t++) {
        if (coveredMin[t] && coveredMid[t]) continue;
        const off = t * n;
        let h = 0;
        for (let i = 0; i < n; i++) {
          if (vp[i] === optRealized[off + i]) h++;
        }
        if (h >= minPrizeK) coveredMin[t] = 1;
        if (h >= midTierK) coveredMid[t] = 1;
      }
    }
  }

  // Finalize ReducedTicketSet entries
  const builtSets: ReducedTicketSet[] = selectedCandidates.map((item, idx) => {
    const coreHits = countCorePrimary(item.vec);
    const coreAgreementPct = coreTotal > 0 ? Number(((coreHits / coreTotal) * 100).toFixed(1)) : 100;
    return {
      setNumber: idx + 1,
      picks: item.vec,
      drawCount: item.vec.filter((o) => o === 'X').length,
      coreMatchCount: coreHits,
      coreAgreementPct,
      expectedHits: item.dist.expectedHits,
      minPrizeProbPct: item.dist.minPrizeProbPct,
      avgValueIndex: item.dist.avgValueIndex,
      codeString: item.vec.join('-'),
    };
  });

  // Compute which match indices actually varied across the selected sets (Double/Wheel indices)
  const doubleIndices: number[] = [];
  for (let i = 0; i < n; i++) {
    const distinctOutcomes = new Set(builtSets.map((s) => s.picks[i]));
    if (distinctOutcomes.size >= 2) {
      doubleIndices.push(matches[i].index);
    }
  }

  // Independent 15,000-Trial Seeded Monte Carlo Evaluation (completely separate seed from optimization!)
  const rng = createSeededRng(n * 10007 + targetSets * 313 + Math.round((matches[0]?.probs['1'] || 0.4) * 10000));
  const TRIALS = 15000;
  let unionMinHits = 0;
  let unionMidHits = 0;

  if (n > 0 && builtSets.length > 0) {
    const p1Arr = matches.map((m) => m.probs['1']);
    const p1XArr = matches.map((m) => m.probs['1'] + m.probs.X);
    const setPicksNum = builtSets.map((s) =>
      s.picks.map((o) => (o === '1' ? 0 : o === 'X' ? 1 : 2))
    );

    for (let t = 0; t < TRIALS; t++) {
      let bestHitInTrial = 0;
      const realized = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const u = rng();
        realized[i] = u < p1Arr[i] ? 0 : u < p1XArr[i] ? 1 : 2;
      }
      for (let s = 0; s < setPicksNum.length; s++) {
        const vec = setPicksNum[s];
        let hits = 0;
        for (let i = 0; i < n; i++) {
          if (vec[i] === realized[i]) hits++;
        }
        if (hits > bestHitInTrial) bestHitInTrial = hits;
      }
      if (bestHitInTrial >= minPrizeK) unionMinHits++;
      if (bestHitInTrial >= midTierK) unionMidHits++;
    }
  }

  const unionMinPrizeProbPct = Number(((unionMinHits / TRIALS) * 100).toFixed(1));
  const unionMidTierProbPct = Number(((unionMidHits / TRIALS) * 100).toFixed(1));
  const coreMinAgreementPct =
    builtSets.length > 0 ? Math.min(...builtSets.map((s) => s.coreAgreementPct)) : 100;
  const coreAvgAgreementPct =
    builtSets.length > 0
      ? Number(
          (builtSets.reduce((acc, s) => acc + s.coreAgreementPct, 0) / builtSets.length).toFixed(1)
        )
      : 100;

  // Strict Skip Rule (< 45.0% Monte Carlo chance of hitting 9+ matches -> 0 THB Paper Trade only)
  const isHighRiskRound = unionMinPrizeProbPct < SMART_SKIP_THRESHOLD_PCT;
  const smartSkipWarningThai = isHighRiskRound
    ? '🚫 SKIP (งดเล่นทุกกรณี — งบ 0 ฿)'
    : null;
  const smartSkipAdviceThai = isHighRiskRound
    ? `โอกาสติดรางวัล ≥${minPrizeK} คู่จาก Monte Carlo เพียง ${unionMinPrizeProbPct.toFixed(1)}% (ต่ำกว่าเกณฑ์ 45.0%) — งดเล่นทุกกรณี (งบ 0 ฿) บันทึกข้อมูลชุดที่ 01 เป็น Paper Trade สำหรับตรวจสถิติหลังจบเกมเรียบร้อยแล้ว`
    : null;

  return {
    setCount: builtSets.length,
    stakePerSet,
    totalCost: builtSets.length * stakePerSet,
    bankerIndices,
    coreIndices,
    coreMinAgreementPct,
    coreAvgAgreementPct,
    bankerExcludedMatches,
    doubleIndices,
    drawQuotaRange: [3, 4],
    drawQuotaEnforced: enforceDrawQuota,
    sets: builtSets,
    unionMinPrizeProbPct,
    unionMidTierProbPct,
    bestExpectedHits:
      builtSets.length > 0 ? Math.max(...builtSets.map((s) => s.expectedHits)) : 0,
    smartSkipThresholdPct: SMART_SKIP_THRESHOLD_PCT,
    isHighRiskRound,
    smartSkipWarningThai,
    smartSkipAdviceThai,
  };
}

/**
 * Escapes HTML special characters (&, <, >) so team names like "Brighton & Hove Albion"
 * or symbols never trigger Telegram Bot API HTML parse errors.
 */
export function escapeTelegramHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

interface CanonicalClubEntry {
  en: string;
  thai: string;
  aliases: string[];
}

/**
 * Standard Football Club Name Normalization Dictionary
 * Converts awkward 1xBet Thai auto-translations & OCR variations into standard Thai club names
 * paired with official English club names (e.g., "ชาลเก้ 04 (Schalke 04)") for 100% accurate
 * Auto-Result Checker lookups on ESPN & Google Search.
 */
const CANONICAL_FOOTBALL_CLUBS: CanonicalClubEntry[] = [
  // Premier League & Championship (England)
  { en: 'Arsenal', thai: 'อาร์เซนอล', aliases: ['arsenal', 'อาร์เซนอล', 'อาร์เซน่อล'] },
  { en: 'Aston Villa', thai: 'แอสตัน วิลล่า', aliases: ['aston villa', 'แอสตันวิลล่า', 'แอสตัน วิลล่า', 'แอสตัน วิลลา'] },
  { en: 'AFC Bournemouth', thai: 'บอร์นมัธ', aliases: ['bournemouth', 'afc bournemouth', 'บอร์นมัธ'] },
  { en: 'Brentford', thai: 'เบรนท์ฟอร์ด', aliases: ['brentford', 'เบรนท์ฟอร์ด', 'เบรนต์ฟอร์ด'] },
  { en: 'Brighton & Hove Albion', thai: 'ไบรท์ตัน', aliases: ['brighton', 'brighton & hove albion', 'brighton and hove albion', 'ไบรท์ตัน', 'ไบรตัน'] },
  { en: 'Burnley', thai: 'เบิร์นลี่ย์', aliases: ['burnley', 'เบิร์นลี่ย์', 'เบิร์นลีย์'] },
  { en: 'Chelsea', thai: 'เชลซี', aliases: ['chelsea', 'เชลซี'] },
  { en: 'Crystal Palace', thai: 'คริสตัล พาเลซ', aliases: ['crystal palace', 'คริสตัลพาเลซ', 'คริสตัล พาเลซ'] },
  { en: 'Everton', thai: 'เอฟเวอร์ตัน', aliases: ['everton', 'เอฟเวอร์ตัน', 'เอเวอร์ตัน'] },
  { en: 'Fulham', thai: 'ฟูแล่ม', aliases: ['fulham', 'ฟูแล่ม', 'ฟูแลม'] },
  { en: 'Ipswich Town', thai: 'อิปสวิช ทาวน์', aliases: ['ipswich', 'ipswich town', 'อิปสวิช', 'อิปสวิช ทาวน์'] },
  { en: 'Leeds United', thai: 'ลีดส์ ยูไนเต็ด', aliases: ['leeds', 'leeds united', 'ลีดส์', 'ลีดส์ ยูไนเต็ด'] },
  { en: 'Leicester City', thai: 'เลสเตอร์ ซิตี้', aliases: ['leicester', 'leicester city', 'เลสเตอร์', 'เลสเตอร์ ซิตี้'] },
  { en: 'Liverpool', thai: 'ลิเวอร์พูล', aliases: ['liverpool', 'ลิเวอร์พูล'] },
  { en: 'Manchester City', thai: 'แมนเชสเตอร์ ซิตี้', aliases: ['manchester city', 'man city', 'แมนซิตี้', 'แมนฯ ซิตี้', 'แมนเชสเตอร์ ซิตี้', 'แมนเชสเตอร์ซิตี้'] },
  { en: 'Manchester United', thai: 'แมนเชสเตอร์ ยูไนเต็ด', aliases: ['manchester united', 'man united', 'man utd', 'แมนยู', 'แมนฯ ยูไนเต็ด', 'แมนเชสเตอร์ ยูไนเต็ด', 'แมนเชสเตอร์ยูไนเต็ด'] },
  { en: 'Newcastle United', thai: 'นิวคาสเซิ่ล', aliases: ['newcastle', 'newcastle united', 'นิวคาสเซิ่ล', 'นิวคาสเซิล'] },
  { en: 'Nottingham Forest', thai: 'น็อตติ้งแฮม ฟอเรสต์', aliases: ['nottingham forest', 'nottm forest', 'นอตทิงแฮมฟอเรสต์', 'น็อตติ้งแฮม ฟอเรสต์', 'นอตติงแฮม ฟอเรสต์'] },
  { en: 'Southampton', thai: 'เซาแธมป์ตัน', aliases: ['southampton', 'เซาแธมป์ตัน', 'เซาธ์แฮมป์ตัน'] },
  { en: 'Sunderland', thai: 'ซันเดอร์แลนด์', aliases: ['sunderland', 'ซันเดอร์แลนด์', 'ซันเดอร์แลนด'] },
  { en: 'Tottenham Hotspur', thai: 'ท็อตแน่ม ฮ็อทสเปอร์', aliases: ['tottenham', 'tottenham hotspur', 'spurs', 'สเปอร์ส', 'ท็อตแน่ม ฮ็อทสเปอร์', 'ทอตนัมฮอตสเปอร์'] },
  { en: 'West Ham United', thai: 'เวสต์แฮม', aliases: ['west ham', 'west ham united', 'เวสต์แฮม', 'เวสต์แฮม ยูไนเต็ด'] },
  { en: 'Wolverhampton Wanderers', thai: 'วูล์ฟแฮมป์ตัน', aliases: ['wolverhampton', 'wolverhampton wanderers', 'wolves', 'วูล์ฟแฮมป์ตัน', 'วูล์ฟส์'] },
  { en: 'Birmingham City', thai: 'เบอร์มิงแฮม', aliases: ['birmingham', 'birmingham city', 'เบอร์มิงแฮม'] },
  { en: 'Blackburn Rovers', thai: 'แบล็คเบิร์น', aliases: ['blackburn', 'blackburn rovers', 'แบล็คเบิร์น'] },
  { en: 'Bristol City', thai: 'บริสตอล ซิตี้', aliases: ['bristol city', 'บริสตอล', 'บริสตอล ซิตี้'] },
  { en: 'Cardiff City', thai: 'คาร์ดิฟฟ์', aliases: ['cardiff', 'cardiff city', 'คาร์ดิฟฟ์'] },
  { en: 'Coventry City', thai: 'โคเวนทรี', aliases: ['coventry', 'coventry city', 'โคเวนทรี'] },
  { en: 'Derby County', thai: 'ดาร์บี้ เคาน์ตี้', aliases: ['derby', 'derby county', 'ดาร์บี้'] },
  { en: 'Middlesbrough', thai: 'มิดเดิลสโบรช์', aliases: ['middlesbrough', 'มิดเดิลสโบรช์', 'มิดเดิลสโบรห์'] },
  { en: 'Millwall', thai: 'มิลล์วอลล์', aliases: ['millwall', 'มิลล์วอลล์'] },
  { en: 'Norwich City', thai: 'นอริช ซิตี้', aliases: ['norwich', 'norwich city', 'นอริช'] },
  { en: 'Queens Park Rangers', thai: 'คิวพีอาร์', aliases: ['qpr', 'queens park rangers', 'คิวพีอาร์'] },
  { en: 'Sheffield United', thai: 'เชฟฟิลด์ ยูไนเต็ด', aliases: ['sheffield united', 'sheffield utd', 'เชฟฟิลด์ ยูไนเต็ด'] },
  { en: 'Sheffield Wednesday', thai: 'เชฟฟิลด์ เว้นส์เดย์', aliases: ['sheffield wednesday', 'เชฟฟิลด์ เว้นส์เดย์'] },
  { en: 'Stoke City', thai: 'สโต๊ค ซิตี้', aliases: ['stoke', 'stoke city', 'สโต๊ค', 'สโต๊ค ซิตี้'] },
  { en: 'Swansea City', thai: 'สวอนซี', aliases: ['swansea', 'swansea city', 'สวอนซี'] },
  { en: 'Watford', thai: 'วัตฟอร์ด', aliases: ['watford', 'วัตฟอร์ด'] },
  { en: 'West Bromwich Albion', thai: 'เวสต์บรอมวิช', aliases: ['west brom', 'west bromwich albion', 'เวสต์บรอมวิช'] },
  { en: 'Wrexham', thai: 'เร็กซ์แฮม', aliases: ['wrexham', 'เร็กซ์แฮม'] },

  // Bundesliga & 2. Bundesliga (Germany)
  { en: 'Bayern Munich', thai: 'บาเยิร์น มิวนิค', aliases: ['bayern munich', 'bayern munchen', 'fc bayern', 'บาเยิร์น', 'บาเยิร์น มิวนิค', 'บาเยิร์นมิวนิก'] },
  { en: 'Borussia Dortmund', thai: 'โบรุสเซีย ดอร์ทมุนด์', aliases: ['borussia dortmund', 'dortmund', 'bvb', 'ดอร์ทมุนด์', 'โบรุสเซีย ดอร์ทมุนด์'] },
  { en: 'Bayer Leverkusen', thai: 'ไบเออร์ เลเวอร์คูเซ่น', aliases: ['bayer leverkusen', 'leverkusen', 'เลเวอร์คูเซ่น', 'เลเวอร์คูเซน'] },
  { en: 'RB Leipzig', thai: 'แอร์เบ ไลป์ซิก', aliases: ['rb leipzig', 'leipzig', 'ไลป์ซิก', 'แอร์เบ ไลป์ซิก'] },
  { en: 'Eintracht Frankfurt', thai: 'ไอน์ทรัค แฟร้งค์เฟิร์ต', aliases: ['eintracht frankfurt', 'frankfurt', 'แฟร้งค์เฟิร์ต', 'แฟรงก์เฟิร์ต'] },
  { en: 'SC Freiburg', thai: 'ไฟร์บวร์ก', aliases: ['freiburg', 'sc freiburg', 'ไฟร์บวร์ก', 'ไฟรบวร์ก'] },
  { en: 'VfB Stuttgart', thai: 'สตุ๊ตการ์ท', aliases: ['stuttgart', 'vfb stuttgart', 'ชตุทท์การ์ท', 'สตุ๊ตการ์ท', 'สตุตการ์ต'] },
  { en: 'Schalke 04', thai: 'ชาลเก้ 04', aliases: ['schalke', 'schalke 04', 'fc schalke 04', 'ชัลเคอ 04', 'ชัลเคอ', 'ชาลเก้ 04', 'ชาลเก้'] },
  { en: 'Borussia Monchengladbach', thai: 'มึนเช่นกลัดบัค', aliases: ['borussia monchengladbach', 'borussia mönchengladbach', 'monchengladbach', 'mönchengladbach', 'gladbach', 'มึนเช่นกลัดบัค', 'โบรุสเซีย มึนเช่นกลัดบัค'] },
  { en: 'VfL Wolfsburg', thai: 'โวล์ฟสบวร์ก', aliases: ['wolfsburg', 'vfl wolfsburg', 'โวล์ฟสบวร์ก'] },
  { en: 'Werder Bremen', thai: 'แวร์เดอร์ เบรเมน', aliases: ['werder bremen', 'bremen', 'เบรเมน', 'แวร์เดอร์ เบรเมน'] },
  { en: 'TSG Hoffenheim', thai: 'ฮอฟเฟ่นไฮม์', aliases: ['hoffenheim', 'tsg hoffenheim', 'ฮอฟเฟ่นไฮม์', 'ฮอฟเฟนไฮม์'] },
  { en: 'Mainz 05', thai: 'ไมนซ์ 05', aliases: ['mainz', 'mainz 05', '1. fsv mainz 05', 'ไมนซ์', 'ไมนซ์ 05'] },
  { en: 'FC Augsburg', thai: 'เอาก์สบวร์ก', aliases: ['augsburg', 'fc augsburg', 'เอาก์สบวร์ก'] },
  { en: 'Union Berlin', thai: 'อูนิโอน เบอร์ลิน', aliases: ['union berlin', '1. fc union berlin', 'อูนิโอน เบอร์ลิน', 'ยูเนี่ยน เบอร์ลิน'] },
  { en: 'FC Koln', thai: 'โคโลญจน์', aliases: ['koln', 'köln', 'fc koln', '1. fc koln', '1. fc köln', 'fc cologne', 'cologne', 'โคโลญจน์', 'โคโลญ'] },
  { en: 'Hamburger SV', thai: 'ฮัมบูร์ก', aliases: ['hamburg', 'hamburger sv', 'hsv', 'ฮัมบูร์ก'] },
  { en: 'Hertha Berlin', thai: 'แฮร์ธ่า เบอร์ลิน', aliases: ['hertha', 'hertha berlin', 'hertha bsc', 'แฮร์ธ่า เบอร์ลิน'] },
  { en: 'St. Pauli', thai: 'ซังต์ เพาลี', aliases: ['st pauli', 'st. pauli', 'fc st. pauli', 'ซังต์ เพาลี'] },
  { en: 'Heidenheim', thai: 'ไฮเดนไฮม์', aliases: ['heidenheim', '1. fc heidenheim', 'ไฮเดนไฮม์'] },
  { en: 'VfL Bochum', thai: 'โบคุ่ม', aliases: ['bochum', 'vfl bochum', 'โบคุ่ม'] },

  // La Liga & Segunda (Spain)
  { en: 'Real Madrid', thai: 'เรอัล มาดริด', aliases: ['real madrid', 'เรอัล มาดริด', 'เรอัลมาดริด'] },
  { en: 'Barcelona', thai: 'บาร์เซโลน่า', aliases: ['barcelona', 'fc barcelona', 'บาร์เซโลน่า', 'บาร์เซโลนา'] },
  { en: 'Atletico Madrid', thai: 'แอตเลติโก มาดริด', aliases: ['atletico madrid', 'atlético madrid', 'แอตเลติโก มาดริด', 'แอตฯ มาดริด'] },
  { en: 'Athletic Club', thai: 'แอธเลติก บิลเบา', aliases: ['athletic club', 'athletic bilbao', 'บิลเบา', 'แอธเลติก บิลเบา'] },
  { en: 'Real Sociedad', thai: 'เรอัล โซเซียดาด', aliases: ['real sociedad', 'โซเซียดาด', 'เรอัล โซเซียดาด'] },
  { en: 'Real Betis', thai: 'เรอัล เบติส', aliases: ['real betis', 'betis', 'เบติส', 'เรอัล เบติส'] },
  { en: 'Sevilla', thai: 'เซบีย่า', aliases: ['sevilla', 'sevilla fc', 'เซบีย่า', 'เซบีญา'] },
  { en: 'Valencia', thai: 'บาเลนเซีย', aliases: ['valencia', 'valencia cf', 'บาเลนเซีย'] },
  { en: 'Espanyol', thai: 'เอสปันญ่อล', aliases: ['espanyol', 'rcd espanyol', 'อัสปัญญ็อล', 'เอสปันญ่อล', 'เอสปันญอล'] },
  { en: 'Osasuna', thai: 'โอซาซูน่า', aliases: ['osasuna', 'ca osasuna', 'โอซาซูนา', 'โอซาซูน่า'] },
  { en: 'Villarreal', thai: 'บียาร์เรอัล', aliases: ['villarreal', 'villarreal cf', 'บียาร์เรอัล'] },
  { en: 'Getafe', thai: 'เกตาเฟ่', aliases: ['getafe', 'getafe cf', 'เฆตาเฟ', 'เกตาเฟ่', 'เกตาเฟ'] },
  { en: 'Levante', thai: 'เลบันเต้', aliases: ['levante', 'levante ud', 'เลบันเต อูเด', 'เลบันเต้', 'เลบันเต'] },
  { en: 'Celta Vigo', thai: 'เซลต้า บีโก้', aliases: ['celta vigo', 'celta', 'เซลต้า บีโก้', 'เซลตา บีโก'] },
  { en: 'Girona', thai: 'คิโรน่า', aliases: ['girona', 'girona fc', 'คิโรน่า', 'จิโรน่า'] },
  { en: 'Mallorca', thai: 'มายอร์ก้า', aliases: ['mallorca', 'rcd mallorca', 'มายอร์ก้า', 'มัลยอร์ก้า'] },
  { en: 'Rayo Vallecano', thai: 'ราโย่ บาเยกาโน่', aliases: ['rayo vallecano', 'ราโย่ บาเยกาโน่', 'ราโย บาเยกาโน'] },
  { en: 'Alaves', thai: 'อลาเบส', aliases: ['alaves', 'alavés', 'deportivo alaves', 'อลาเบส'] },
  { en: 'Las Palmas', thai: 'ลาส พัลมาส', aliases: ['las palmas', 'ud las palmas', 'ลาส พัลมาส'] },
  { en: 'Elche', thai: 'เอลเช่', aliases: ['elche', 'elche cf', 'เอลเช่'] },

  // Serie A & Serie B (Italy)
  { en: 'AC Milan', thai: 'เอซี มิลาน', aliases: ['ac milan', 'milan', 'มิลาน', 'เอซี มิลาน'] },
  { en: 'Inter Milan', thai: 'อินเตอร์ มิลาน', aliases: ['inter', 'inter milan', 'internazionale', 'อินเตอร์', 'อินเตอร์ มิลาน'] },
  { en: 'Juventus', thai: 'ยูเวนตุส', aliases: ['juventus', 'ยูเวนตุส'] },
  { en: 'Napoli', thai: 'นาโปลี', aliases: ['napoli', 'ssc napoli', 'นาโปลี'] },
  { en: 'Atalanta', thai: 'อตาลันต้า', aliases: ['atalanta', 'atalanta bc', 'อตาลันต้า', 'อตาลันตา'] },
  { en: 'AS Roma', thai: 'โรม่า', aliases: ['roma', 'as roma', 'โรม่า', 'โรมา'] },
  { en: 'Lazio', thai: 'ลาซิโอ', aliases: ['lazio', 'ss lazio', 'ลาซิโอ'] },
  { en: 'Fiorentina', thai: 'ฟิออเรนติน่า', aliases: ['fiorentina', 'acf fiorentina', 'ฟีออเรนตีนา', 'ฟิออเรนติน่า', 'ฟิออเรนตินา'] },
  { en: 'Bologna', thai: 'โบโลญญ่า', aliases: ['bologna', 'bologna 1909', 'bologna fc', 'โบโลญญา 1909', 'โบโลญญา', 'โบโลญญ่า'] },
  { en: 'Como', thai: 'โคโม่', aliases: ['como', 'como 1907', 'โคโม', 'โคโม่'] },
  { en: 'Venezia', thai: 'เวเนเซีย', aliases: ['venezia', 'venezia fc', 'เวเนเซีย'] },
  { en: 'Monza', thai: 'มอนซ่า', aliases: ['monza', 'ac monza', 'monza 1912', 'มอนซ่า 1912', 'มอนซ่า'] },
  { en: 'Genoa', thai: 'เจนัว', aliases: ['genoa', 'genoa cfc', 'เจนัว'] },
  { en: 'Udinese', thai: 'อูดิเนเซ่', aliases: ['udinese', 'udinese calcio', 'อูดีเนเซกัลโช', 'อูดีเนเซ่', 'อูดิเนเซ่'] },
  { en: 'Torino', thai: 'โตริโน่', aliases: ['torino', 'torino fc', 'โตริโน่', 'โตริโน'] },
  { en: 'Cagliari', thai: 'กายารี่', aliases: ['cagliari', 'กายารี่', 'กายารี'] },
  { en: 'Parma', thai: 'ปาร์ม่า', aliases: ['parma', 'parma calcio', 'ปาร์ม่า', 'ปาร์มา'] },
  { en: 'Sassuolo', thai: 'ซาสซูโอโล่', aliases: ['sassuolo', 'ซาสซูโอโล่'] },
  { en: 'Hellas Verona', thai: 'เวโรน่า', aliases: ['verona', 'hellas verona', 'เวโรน่า'] },
  { en: 'Empoli', thai: 'เอ็มโปลี', aliases: ['empoli', 'เอ็มโปลี'] },
  { en: 'Lecce', thai: 'เลชเช่', aliases: ['lecce', 'เลชเช่'] },

  // Ligue 1 (France)
  { en: 'Paris Saint-Germain', thai: 'ปารีส แซงต์-แชร์กแมง', aliases: ['psg', 'paris saint-germain', 'paris sg', 'เปแอสเช', 'ปารีส แซงต์-แชร์กแมง'] },
  { en: 'Marseille', thai: 'มาร์กเซย', aliases: ['marseille', 'olympique marseille', 'มาร์กเซย'] },
  { en: 'Lyon', thai: 'ลียง', aliases: ['lyon', 'olympique lyonnais', 'ลียง'] },
  { en: 'AS Monaco', thai: 'โมนาโก', aliases: ['monaco', 'as monaco', 'โมนาโก'] },
  { en: 'Lille', thai: 'ลีลล์', aliases: ['lille', 'losc lille', 'ลีลล์'] },
  { en: 'OGC Nice', thai: 'นีซ', aliases: ['nice', 'ogc nice', 'นีซ'] },
  { en: 'RC Lens', thai: 'ล็องส์', aliases: ['lens', 'rc lens', 'ล็องส์'] },
  { en: 'Rennes', thai: 'แรนส์', aliases: ['rennes', 'stade rennais', 'แรนส์'] },
  { en: 'Strasbourg', thai: 'สตราส์บูร์ก', aliases: ['strasbourg', 'สตราส์บูร์ก'] },
  { en: 'Nantes', thai: 'น็องต์', aliases: ['nantes', 'fc nantes', 'น็องต์'] },
  { en: 'Toulouse', thai: 'ตูลูส', aliases: ['toulouse', 'ตูลูส'] },

  // Eredivisie / Scotland / Portugal / Turkey
  { en: 'Ajax', thai: 'อาแจ็กซ์', aliases: ['ajax', 'afc ajax', 'อาแจ็กซ์'] },
  { en: 'PSV Eindhoven', thai: 'พีเอสวี ไอนด์โฮเฟ่น', aliases: ['psv', 'psv eindhoven', 'พีเอสวี'] },
  { en: 'Feyenoord', thai: 'เฟเยนูร์ด', aliases: ['feyenoord', 'เฟเยนูร์ด'] },
  { en: 'FC Twente', thai: 'ทเวนเต้', aliases: ['twente', 'fc twente', 'ทเวนเต้'] },
  { en: 'AZ Alkmaar', thai: 'อาแซด อัลค์มาร์', aliases: ['az alkmaar', 'alkmaar', 'อาแซด อัลค์มาร์'] },
  { en: 'FC Utrecht', thai: 'อูเทร็คท์', aliases: ['utrecht', 'fc utrecht', 'อูเทร็คท์'] },
  { en: 'SC Heerenveen', thai: 'ฮีเรนวีน', aliases: ['heerenveen', 'sc heerenveen', 'ฮีเรนวีน'] },
  { en: 'SC Cambuur', thai: 'คัมบูร์', aliases: ['cambuur', 'sc cambuur', 'คัมบูร์'] },
  { en: 'FC Groningen', thai: 'โกรนิงเก้น', aliases: ['groningen', 'fc groningen', 'โกรนิงเก้น'] },
  { en: 'Celtic', thai: 'เซลติก', aliases: ['celtic', 'เซลติก'] },
  { en: 'Rangers', thai: 'เรนเจอร์ส', aliases: ['rangers', 'เรนเจอร์ส'] },
  { en: 'St. Mirren', thai: 'เซนต์ เมียร์เรน', aliases: ['st mirren', 'st. mirren', 'เซนต์ เมียร์เรน'] },
  { en: 'Falkirk', thai: 'ฟัลเคิร์ก', aliases: ['falkirk', 'ฟัลเคิร์ก'] },
  { en: 'Benfica', thai: 'เบนฟิก้า', aliases: ['benfica', 'sl benfica', 'เบนฟิก้า'] },
  { en: 'FC Porto', thai: 'ปอร์โต้', aliases: ['porto', 'fc porto', 'ปอร์โต้'] },
  { en: 'Sporting CP', thai: 'สปอร์ติ้ง ลิสบอน', aliases: ['sporting', 'sporting cp', 'sporting lisbon', 'สปอร์ติ้ง', 'สปอร์ติ้ง ลิสบอน'] },
  { en: 'Galatasaray', thai: 'กาลาตาซาราย', aliases: ['galatasaray', 'กาลาตาซาราย'] },
  { en: 'Fenerbahce', thai: 'เฟเนร์บาห์เช่', aliases: ['fenerbahce', 'fenerbahçe', 'เฟเนร์บาห์เช่'] },
  { en: 'Besiktas', thai: 'เบซิคตัส', aliases: ['besiktas', 'beşiktaş', 'เบซิคตัส'] },
];

const CLUB_ALIAS_INDEX: Map<string, CanonicalClubEntry> = (() => {
  const map = new Map<string, CanonicalClubEntry>();
  const keyOf = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  for (const entry of CANONICAL_FOOTBALL_CLUBS) {
    map.set(keyOf(entry.en), entry);
    map.set(keyOf(entry.thai), entry);
    for (const a of entry.aliases) {
      map.set(keyOf(a), entry);
    }
  }
  return map;
})();

function normalizeLookupKey(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasThaiChars(text: string): boolean {
  return /[\u0E00-\u0E7F]/.test(text);
}

function stripTrailingParentheticalEnglish(text: string): { base: string; parenEn: string } {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  // Repeatedly peel trailing parenthetical English blocks like "ชาลเก้ 04 (Schalke 04)"
  const match = cleaned.match(/^(.+?)\s*\(([A-Za-z0-9 .,'&\-/]+)\)\s*$/);
  if (match) {
    const base = match[1].trim();
    const parenEn = match[2].trim();
    // Avoid peeling numeric period markers like "(P1)" or "(U21)" when no Thai precedes
    if (hasThaiChars(base) && !/^(P[123]|1st|2nd|3rd)$/i.test(parenEn)) {
      return { base, parenEn };
    }
  }
  return { base: cleaned, parenEn: '' };
}

/**
 * Normalizes a scanned or stored football club name into:
 *   - en: clean official English club name (for 100% accurate ESPN & Gemini Search matching)
 *   - thai: clean standard Thai club name (without duplicate parentheses)
 *   - displayThaiWithEn: "ชื่อไทยมาตรฐาน (Standard English)" e.g. "ชาลเก้ 04 (Schalke 04)"
 */
export function normalizeTotoClubPair(
  rawEn?: string,
  rawThai?: string
): { en: string; thai?: string; displayThaiWithEn: string } {
  const peeledThai = stripTrailingParentheticalEnglish(rawThai || '');
  const peeledEn = stripTrailingParentheticalEnglish(rawEn || '');

  let enCandidate = (peeledEn.parenEn || peeledEn.base || peeledThai.parenEn || '').replace(/\s+/g, ' ').trim();
  let thaiCandidate = (peeledThai.base || '').replace(/\s+/g, ' ').trim();

  // If rawEn accidentally received Thai text, move it to thaiCandidate
  if (enCandidate && hasThaiChars(enCandidate) && !thaiCandidate) {
    thaiCandidate = enCandidate;
    enCandidate = peeledThai.parenEn || '';
  }

  // Exact alias match on English or Thai name -> snap to official canonical club names
  const byEn = enCandidate ? CLUB_ALIAS_INDEX.get(normalizeLookupKey(enCandidate)) : undefined;
  const byThai = thaiCandidate ? CLUB_ALIAS_INDEX.get(normalizeLookupKey(thaiCandidate)) : undefined;
  const canonical = byEn || byThai;

  const finalEn = canonical
    ? canonical.en
    : (enCandidate && !hasThaiChars(enCandidate) ? enCandidate : peeledThai.parenEn || thaiCandidate || 'Unknown Club').trim();

  const finalThaiBase = canonical
    ? canonical.thai
    : hasThaiChars(thaiCandidate)
    ? thaiCandidate
    : undefined;

  const displayThaiWithEn =
    finalThaiBase && finalEn && !hasThaiChars(finalEn) && finalThaiBase.toLowerCase() !== finalEn.toLowerCase()
      ? `${finalThaiBase} (${finalEn})`
      : finalThaiBase || finalEn;

  return {
    en: finalEn,
    thai: finalThaiBase,
    displayThaiWithEn,
  };
}

/**
 * Formats a single club name cleanly for Telegram & UI as "ชาลเก้ 04 (Schalke 04)"
 * without ever duplicating parentheses.
 */
export function formatTotoTeamLabel(enName?: string, thaiName?: string): string {
  return normalizeTotoClubPair(enName, thaiName).displayThaiWithEn;
}

/**
 * Formats a full match pairing cleanly as "ทีมเหย้า (Home En) vs ทีมเยือน (Away En)".
 */
export function formatTotoMatchPairLabel(m: {
  homeTeam: string;
  awayTeam: string;
  homeTeamThai?: string;
  awayTeamThai?: string;
}): string {
  return `${formatTotoTeamLabel(m.homeTeam, m.homeTeamThai)} vs ${formatTotoTeamLabel(m.awayTeam, m.awayTeamThai)}`;
}

/**
 * Syncs Value Pick strictly with the user's Main Ticket Selection (and Reduced System sets if active).
 * Guarantees that Telegram Value Pick highlights & "+VP" tags NEVER show an unpicked / opposite outcome!
 */
export function getSyncedValuePickOutcome(
  match: TotoAnalyzedMatch,
  pickedOutcomes: TotoOutcome[],
  reducedPlanSets?: ReducedTicketSet[],
  matchPosIdx?: number
): TotoOutcome | null {
  const baseAllowed = Array.from(new Set(pickedOutcomes));
  if (baseAllowed.length === 0) return null;

  // When a Reduced System plan is active, also ensure at least one ticket set actually bets that outcome
  const allowed =
    reducedPlanSets && reducedPlanSets.length > 0 && typeof matchPosIdx === 'number'
      ? baseAllowed.filter((o) => reducedPlanSets.some((s) => s.picks[matchPosIdx] === o))
      : baseAllowed;

  if (allowed.length === 0) return null;

  const qualifying = allowed
    .filter((o) => match.probs[o] >= 0.22 && (match.edgePct[o] >= 2.0 || match.valueIndex[o] >= 1.07))
    .sort((a, b) => match.edgePct[b] - match.edgePct[a] || match.valueIndex[b] - match.valueIndex[a]);

  return qualifying[0] || null;
}

/**
 * Formats a mobile-friendly HTML / plain-text 1xBet TOTO report containing:
 *   1. Draw summary (Draw №, Jackpot, Close Time, Cost)
 *   2. Top-4 Dynamic Bankers (🔒 ตัวยืนหลัก)
 *   3. Top Value Picks synced strictly with Main Selection (💎 โอกาสแท้ > พูล 1xBet)
 *   4. Monte Carlo 15,000-trial Win Probability (🎲 P(>=9), P(>=11), Expected Hits)
 *   5. Complete 1..14/15 Match Summary (with standard bilingual club names) + Quick-Tap Slip Format (⚡)
 */
export function formatTotoTicketText(params: {
  mode: TotoMode;
  strategy: TotoStrategy;
  matches: TotoAnalyzedMatch[];
  selections: TotoSelectionMap;
  stakePerCombo: number;
  drawNumber?: string;
  closesAtThai?: string;
  jackpotThb?: string;
  reducedPlan?: ReducedSystemPlan;
  reminderHeadline?: string;
  html?: boolean;
}): string {
  const {
    mode,
    strategy,
    matches,
    selections,
    stakePerCombo,
    drawNumber,
    closesAtThai,
    jackpotThb,
    reducedPlan,
    reminderHeadline,
    html,
  } = params;

  const cfg = TOTO_MODE_CONFIGS[mode];
  const dist = computeTicketDistribution(matches, selections, mode);
  const totalCost = dist.combinations * stakePerCombo;
  const stratLabel =
    strategy === 'SAFE_CASHIN'
      ? 'Safe Cash-In (เน้นเข้ากรอบรางวัลสูงสุด)'
      : strategy === 'JACKPOT_CONTRARIAN'
      ? 'Jackpot Contrarian (ล่าแจ็กพอตสวนพูล)'
      : 'Dynamic Banker + Reduced System';

  const b = (s: string) => (html ? `<b>${s}</b>` : s);
  const code = (s: string) => (html ? `<code>${s}</code>` : `[${s}]`);
  const esc = (s: string) => (html ? escapeTelegramHtml(s) : String(s ?? ''));

  const pairNameFull = (m: TotoAnalyzedMatch) => formatTotoMatchPairLabel(m);
  const pairNameShort = (m: TotoAnalyzedMatch) => {
    const h = normalizeTotoClubPair(m.homeTeam, m.homeTeamThai);
    const a = normalizeTotoClubPair(m.awayTeam, m.awayTeamThai);
    return `${h.thai || h.en} vs ${a.thai || a.en}`;
  };

  // Precompute synced Value Pick for every match against Main Selection + active Reduced Plan sets
  const syncedVpByMatchId = new Map<string, TotoOutcome | null>();
  matches.forEach((m, idx) => {
    const picked = sortOutcomesCanonical(selections[m.id] || [m.recommendedSingle]);
    const syncedVp = getSyncedValuePickOutcome(m, picked, reducedPlan?.sets, idx);
    syncedVpByMatchId.set(m.id, syncedVp);
  });

  const buildReportBody = (useBilingualInSummary: boolean): string => {
    const labelFor = (m: TotoAnalyzedMatch) => (useBilingualInSummary ? pairNameFull(m) : pairNameShort(m));

    // 1. Top-4 Dynamic Bankers section
    const bankers = matches
      .filter((m) => m.isDynamicBanker)
      .sort((a, bMatch) => a.bankerRank - bMatch.bankerRank);

    const bankerLines = bankers.map((m) => {
      const pick = m.recommendedSingle;
      const pct = (m.probs[pick] * 100).toFixed(0);
      return `  ${m.bankerRank}) ข้อ ${String(m.index).padStart(2, '0')} ${esc(labelFor(m))} → ${code(pick)} (${pct}%)`;
    });

    // 2. Top Value Picks section — STRICTLY synced with Main Ticket Selection (never shows unpicked/opposite outcomes!)
    const valuePicks = matches
      .map((m) => ({ match: m, vp: syncedVpByMatchId.get(m.id) || null }))
      .filter((item): item is { match: TotoAnalyzedMatch; vp: TotoOutcome } => item.vp !== null)
      .sort((a, bItem) => {
        const ea = a.match.edgePct[a.vp];
        const eb = bItem.match.edgePct[bItem.vp];
        return eb - ea || bItem.match.valueIndex[bItem.vp] - a.match.valueIndex[a.vp];
      })
      .slice(0, 5);

    const valuePickLines = valuePicks.map(({ match: m, vp }) => {
      const trueP = (m.probs[vp] * 100).toFixed(0);
      const poolP = Math.round(m.publicPool[vp] * 100);
      const edge = m.edgePct[vp].toFixed(1);
      return `  • ข้อ ${String(m.index).padStart(2, '0')} ${esc(labelFor(m))} → ${code(vp)} (แท้ ${trueP}% vs พูล ${poolP}% | +${edge}%)`;
    });

    // 3. Per-match complete overview (always shows normalized Thai + English club names)
    const matchLines = matches.map((m, idx) => {
      const picked = sortOutcomesCanonical(selections[m.id] || [m.recommendedSingle]);
      const pickStr = formatOutcomeCode(picked);
      const covPct = (picked.reduce((acc, o) => acc + m.probs[o], 0) * 100).toFixed(0);
      const syncedVp = syncedVpByMatchId.get(m.id);
      const tag = m.isDynamicBanker
        ? ` ★ยืน#${m.bankerRank}`
        : !m.bankerEligible
        ? ` 🚫${m.isHockeyPeriod ? 'ฮอกกี้' : 'บอลถ้วย'}`
        : m.isCoreMatch
        ? ` ◆Core`
        : syncedVp
        ? ` +VP:${syncedVp}`
        : '';
      return `${String(idx + 1).padStart(2, '0')}. ${esc(pairNameFull(m))} → ${code(pickStr)} (${covPct}%)${tag}`;
    });

    // 4. Strict Skip Rule (< 45.0% Monte Carlo chance of hitting >= 9 matches -> SKIP, 0 THB, Paper Trade only)
    const effectiveMinPrizePct = reducedPlan ? reducedPlan.unionMinPrizeProbPct : dist.minPrizeProbPct;
    const isSkipRound = effectiveMinPrizePct < SMART_SKIP_THRESHOLD_PCT;
    const statusTopBlock = isSkipRound
      ? [
          `🚫 ${b('SKIP (งดเล่นทุกกรณี — งบ 0 ฿)')}`,
          `📉 โอกาสติดรางวัล ≥${dist.minPrizeHits} คู่จาก Monte Carlo เพียง ${b(`${effectiveMinPrizePct.toFixed(1)}%`)} (${esc('< 45.0%')})`,
          `📝 บันทึกข้อมูลชุดที่ 01 เป็น Paper Trade สำหรับตรวจสถิติหลังจบเกมเรียบร้อยแล้ว`,
          `━━━━━━━━━━━━━━━━━━━━`,
        ]
      : [
          `✅ ${b(`GO SIGNAL — ผ่านเกณฑ์ลงทุน (${effectiveMinPrizePct.toFixed(1)}% ≥ 45.0%)`)}`,
          `━━━━━━━━━━━━━━━━━━━━`,
        ];

    // 5. Monte Carlo Win Probability & Core-Heavy Wheeling block
    const midK = mode === 'FREE_TOTO_12' ? 10 : 11;
    const mcBlock = reducedPlan
      ? [
          `🎲 ${b('โอกาสชนะจาก Monte Carlo (15,000 รอบ • Core-Heavy Wheeling):')}`,
          `  • ติดรางวัล ≥${dist.minPrizeHits}/${dist.matchCount} คู่ (อย่างน้อย 1 ชุด): ${b(`${reducedPlan.unionMinPrizeProbPct.toFixed(1)}%`)}`,
          `  • ลุ้นระดับสูง ≥${midK}/${dist.matchCount} คู่: ${b(`${reducedPlan.unionMidTierProbPct.toFixed(1)}%`)}`,
          `  • คาดหวังเข้าเป้าสูงสุด: ${b(`${reducedPlan.bestExpectedHits.toFixed(2)}/${dist.matchCount} คู่`)}`,
          `  • เกาะกลุ่มแกนหลัก Core ${reducedPlan.coreIndices.length} คู่ (ข้อ ${reducedPlan.coreIndices.join(',')}): ${b(`ขั้นต่ำ ${reducedPlan.coreMinAgreementPct.toFixed(0)}% / เฉลี่ย ${reducedPlan.coreAvgAgreementPct.toFixed(0)}%`)} (เกณฑ์ ≥75%)`,
        ]
      : [
          `🎲 ${b('โอกาสชนะจาก Exact DP / Monte Carlo:')}`,
          `  • ติดรางวัล ≥${dist.minPrizeHits}/${dist.matchCount} คู่: ${b(`${dist.minPrizeProbPct.toFixed(1)}%`)}`,
          `  • ลุ้นระดับสูง ≥${midK}/${dist.matchCount} คู่: ${b(`${dist.midTierProbPct.toFixed(1)}%`)}`,
          `  • คาดหวังเข้าเป้า: ${b(`${dist.expectedHits.toFixed(2)}/${dist.matchCount} คู่`)}`,
        ];

    // Strict Banker Filter exclusion note (when hockey periods or cup matches were blocked from Bankers)
    const excludedBankers = matches.filter((m) => !m.bankerEligible && m.bankerExcludedReason);
    const excludedBankerLine =
      excludedBankers.length > 0
        ? `🚫 ตัดออกจากตัวยืน (Strict Filter): ข้อ ${excludedBankers.map((m) => `${String(m.index).padStart(2, '0')}(${esc(m.isHockeyPeriod ? 'ฮอกกี้ P1–P3' : 'บอลถ้วย')})`).join(', ')}`
        : null;

    const drawMetaParts: string[] = [];
    if (drawNumber) drawMetaParts.push(`งวด ${b(esc(`№ ${drawNumber}`))}`);
    if (jackpotThb) drawMetaParts.push(`แจ็กพอต ${b(esc(jackpotThb))}`);
    if (closesAtThai) drawMetaParts.push(`ปิดรับ ${b(esc(closesAtThai))}`);

    // SKIP ROUND (< 45.0%): Hide Quick-Tap Slips & full budget plan completely; show ONLY Monte Carlo, Strict Bankers, and Paper Trade notice
    if (isSkipRound) {
      return [
        ...statusTopBlock,
        ...(reminderHeadline ? [`⏰ ${b(esc(reminderHeadline))}`, ``] : []),
        `🎯 ${b(`[ScorePulse TOTO v3.1] ${esc(cfg.shortTitle)}`)}`,
        ...(drawMetaParts.length > 0 ? [`📅 ${drawMetaParts.join(' • ')}`] : []),
        `💰 งบประมาณงวดนี้: ${b('0 ฿ (งดเล่นทุกกรณี — Paper Trade)')}`,
        ``,
        ...mcBlock,
        ...(bankerLines.length > 0
          ? [
              ``,
              `🔒 ${b(`ตัวยืนหลักฟุตบอลลีกเท่านั้น (${bankerLines.length} Strict Bankers):`)}`,
              ...bankerLines,
              ...(excludedBankerLine ? [excludedBankerLine] : []),
            ]
          : excludedBankerLine
          ? [``, excludedBankerLine]
          : []),
        ``,
        `📝 ${b('บันทึกข้อมูลชุดที่ 01 เป็น Paper Trade สำหรับตรวจสถิติหลังจบเกมเรียบร้อยแล้ว')}`,
      ].join('\n');
    }

    // 6. GO SIGNAL (>= 45.0%): Show Quick-Tap Slip Format (สรุปรหัสกดโพยด่วน) at the VERY TOP + full budget plan!
    const drawNumTag = drawNumber ? ` งวด ${esc(`№ ${drawNumber}`)}` : '';
    const quickTapLines: string[] = reducedPlan
      ? [
          `⚡ ${b(`สรุปรหัสกดโพยด่วน${drawNumTag} (${matches.length} คู่ • ${reducedPlan.setCount} ชุด • Core ≥75% • โควตาเสมอ ${reducedPlan.drawQuotaEnforced ? '3–4X' : 'อิสระ'}):`)}`,
          ...reducedPlan.sets.map(
            (s) => `ชุด ${String(s.setNumber).padStart(2, '0')}: ${code(s.codeString)}`
          ),
          `👆 แตะที่รหัสด้านบนเพื่อคัดลอกกดแทงทันที`,
          `━━━━━━━━━━━━━━━━━━━━`,
        ]
      : [
          `⚡ ${b(`สรุปรหัสกดโพยด่วน${drawNumTag} (${matches.length} คู่):`)}`,
          `ชุด 01: ${code(
            matches
              .map((m) => formatOutcomeCode(sortOutcomesCanonical(selections[m.id] || [m.recommendedSingle])))
              .join('-')
          )}`,
          `👆 แตะที่รหัสด้านบนเพื่อคัดลอกกดแทงทันที`,
          `━━━━━━━━━━━━━━━━━━━━`,
        ];

    const costLine = reducedPlan
      ? `💰 แผนลดรูป: ${b(`${reducedPlan.setCount} ชุด × ${reducedPlan.stakePerSet} ฿ = ${reducedPlan.totalCost.toLocaleString()} ฿`)}`
      : mode === 'FREE_TOTO_12'
      ? `💰 โพยฟรี 1xTOTO (12 คู่ • 1 หน้าต่อคู่ • เสมอ ${dist.drawPickCount} คู่)`
      : `💰 งบโพยหลัก: ${b(`${dist.combinations} ชุด × ${stakePerCombo} ฿ = ${totalCost.toLocaleString()} ฿`)} (เสมอ ${dist.drawPickCount} คู่)`;

    return [
      ...statusTopBlock,
      ...quickTapLines,
      ...(reminderHeadline ? [`⏰ ${b(esc(reminderHeadline))}`, ``] : []),
      `🎯 ${b(`[ScorePulse TOTO v3.1] ${esc(cfg.shortTitle)}`)}`,
      ...(drawMetaParts.length > 0 ? [`📅 ${drawMetaParts.join(' • ')}`] : []),
      `⚙️ สูตร: ${b(esc(stratLabel))} (Market-Anchored ±7% • Strict Banker • Core-Heavy)`,
      costLine,
      ``,
      ...mcBlock,
      ...(bankerLines.length > 0
        ? [
            ``,
            `🔒 ${b(`ตัวยืนหลักฟุตบอลลีกเท่านั้น (${bankerLines.length} Strict Bankers):`)}`,
            ...bankerLines,
            ...(excludedBankerLine ? [excludedBankerLine] : []),
          ]
        : excludedBankerLine
        ? [``, excludedBankerLine]
        : []),
      ...(valuePickLines.length > 0
        ? [``, `💎 ${b(esc('คู่ Value Pick (ตรงหน้าโพยหลัก • โอกาสแท้ > พูล 1xBet):'))}`, ...valuePickLines]
        : []),
      ``,
      `📋 ${b(`สรุปครบทุกคู่ (${matches.length} คู่):`)}`,
      ...matchLines,
      `★ยืน = ตัวยืนลีก | ◆Core = แกนหลัก 9 คู่ (≥75%)`,
    ].join('\n');
  };

  // Prefer full bilingual names everywhere; if 15-match + 16-set exceeds Telegram's 4,096-char cap,
  // keep full bilingual names in the complete 1..15 match table and shorten only top Banker/VP repeats.
  const fullBody = buildReportBody(true);
  if (fullBody.length <= 3950) {
    return fullBody;
  }
  return buildReportBody(false);
}

/**
 * Formats an official Auto-Result Checker grading report for Telegram (parse_mode: "HTML")
 * once all 12/14/15 matches in a saved TOTO draw have completed (90-min full-time results).
 */
export function formatTotoResultReportText(entry: TotoHistoryEntry, html = true): string {
  const evaluated = evaluateTotoHistoryEntry(entry);
  const cfg = TOTO_MODE_CONFIGS[evaluated.mode] || TOTO_MODE_CONFIGS.TOTO_FOOTBALL_14;
  const b = (s: string) => (html ? `<b>${s}</b>` : s);
  const code = (s: string) => (html ? `<code>${s}</code>` : `[${s}]`);
  const esc = (s: string) => (html ? escapeTelegramHtml(s) : String(s ?? ''));

  const coreSet = evaluated.sets.find((s) => s.setNumber === 1) || evaluated.sets[0];
  const totalMatches = evaluated.matches.length || evaluated.matchCount;
  const officialCode = evaluated.matches
    .map((m) => evaluated.actualResults[m.index] || '?')
    .join('-');

  const outcomeLines = evaluated.matches.map((m, idx) => {
    const res = evaluated.actualResults[m.index];
    const score = evaluated.actualScores?.[m.index];
    const corePick = coreSet?.picks[idx];
    const coreHit = Boolean(res && corePick && res === corePick);
    const pairLabel = formatTotoMatchPairLabel(m);
    const scoreBadge = score ? `${esc(score)} ` : '';
    const bankerTag = m.isDynamicBanker ? ' ★' : '';
    const mark = res ? (coreHit ? '✅' : '❌') : '⏳';
    return `${String(m.index).padStart(2, '0')}. ${esc(pairLabel)}${bankerTag} → ${scoreBadge}${code(res || '?')} ${mark}`;
  });

  // Grade every set and sort display in set order
  const setLines = evaluated.sets.map((s) => {
    let hits = 0;
    for (let i = 0; i < evaluated.matches.length; i++) {
      const actual = evaluated.actualResults[evaluated.matches[i].index];
      if (actual && s.picks[i] === actual) hits++;
    }
    const isPrize = hits >= evaluated.minPrizeHits;
    const isBest = evaluated.bestSetNumber === s.setNumber && hits === evaluated.bestSetHits;
    const badge = isPrize ? ' 🏆 ติดรางวัล!' : isBest ? ' ⭐ สูงสุด' : '';
    const coreTag = s.setNumber === 1 ? ' (แกนหลัก)' : '';
    return `  • ชุด ${String(s.setNumber).padStart(2, '0')}${coreTag}: ${b(`${hits}/${totalMatches}`)} คู่${badge}`;
  });

  const prizeHeadline =
    evaluated.prizeWinningSets > 0
      ? `🎉 ${b(`ยินดีด้วย! ติดรางวัลรวม ${evaluated.prizeWinningSets}/${evaluated.setCount} ชุด (เกณฑ์ ≥${evaluated.minPrizeHits} คู่)`)}`
      : `📊 ${b(`สรุปผลงวดนี้: สูงสุด ${evaluated.bestSetHits}/${totalMatches} คู่ (เกณฑ์รางวัล ≥${evaluated.minPrizeHits} คู่)`)}`;

  return [
    `🏁 ${b(`[ScorePulse TOTO] ตรวจผลอัตโนมัติครบ ${totalMatches}/${totalMatches} คู่`)}`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `📅 งวด: ${b(esc(evaluated.drawLabel || cfg.shortTitle))}${evaluated.drawNumber ? ` (${esc(`№ ${evaluated.drawNumber}`)})` : ''}`,
    `🎯 รหัสผลจริง (90 นาที): ${code(officialCode)}`,
    ``,
    prizeHeadline,
    `🏆 ทายถูกสูงสุด: ${b(`${evaluated.bestSetHits}/${totalMatches} คู่`)} ${evaluated.bestSetNumber ? `(ชุดที่ ${String(evaluated.bestSetNumber).padStart(2, '0')})` : ''}`,
    `🔒 ชุดแกนหลัก (ชุดที่ 01): ${b(`เข้า ${evaluated.coreSetHits}/${totalMatches} คู่`)}`,
    ``,
    `📋 ${b('ผลสกอร์ 90 นาทีครบทุกคู่ (✅/❌ เทียบชุดแกนหลัก 01):')}`,
    ...outcomeLines,
    ``,
    `🎟️ ${b(`คะแนนแยกตามชุดโพย (${evaluated.setCount} ชุด):`)}`,
    ...setLines,
    `━━━━━━━━━━━━━━━━━━━━`,
    `🤖 ตรวจผลอัตโนมัติ (90-Min FT) โดย ScorePulse Auto-Result Checker`,
  ].join('\n');
}


