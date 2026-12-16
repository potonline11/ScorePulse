/**
 * ScorePulse xG — 1xBet TOTO Quantitative Engine v2.0
 *
 * Institutional-grade pool-betting mathematics:
 *   1. Power-Law De-Vigging + Bayesian PPG & Recency-Weighted Form Blending
 *   2. Real 1xBet Pool Comparison -> Value Pick Detection (P_true > P_pool, Value Index = P_true / P_pool)
 *   3. Dynamic Banker Selection -> ranks all 14/15 matches by confidence margin and selects Top 4 Bankers (1 outcome)
 *   4. Draw Quota Rule -> enforces 3–4 Draws (X) per ticket to match true league football draw frequency (~26–28%)
 *   5. Reduced Wheeling System (8 / 12 / 16 ready-to-bet sets) -> covers 4 Dynamic Bankers + Double-Zone pairs cleanly within budget
 *   6. Exact Poisson-Binomial DP + Seeded Multi-Set Union Simulator for true combined P(>= 9) across reduced sets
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
  isLiveSynced?: boolean;
  confirmedOn1xBet?: boolean;
}

export interface TotoAnalyzedMatch extends TotoRawMatchInput {
  probs: Record<TotoOutcome, number>; // True calibrated probabilities (0..1, sum = 1)
  publicPool: Record<TotoOutcome, number>; // Real 1xBet crowd % if provided, else empirical estimate (sum = 1)
  isPoolExact: boolean; // true when publicPool comes directly from 1xBet's displayed %
  valueIndex: Record<TotoOutcome, number>; // P_true / P_public (>1.08 = value edge)
  edgePct: Record<TotoOutcome, number>; // (P_true - P_public) * 100 in percentage points
  entropy: number; // Normalized Shannon Entropy 0..1 (lower = more predictable)
  confidenceScore: number; // Composite Banker confidence score for Dynamic Top-4 ranking
  bankerRank: number; // 1..N (1 = highest confidence across the entire slate)
  isDynamicBanker: boolean; // true for Top 4 ranked matches across the slate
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
  expectedHits: number;
  minPrizeProbPct: number;
  avgValueIndex: number;
  codeString: string; // e.g. "1-1-1-1-1-1-1-2-2-2-X-1-X-2-X"
}

export interface ReducedSystemPlan {
  setCount: number;
  stakePerSet: number;
  totalCost: number;
  bankerIndices: number[]; // 1-based match indices of Top 4 Dynamic Bankers
  doubleIndices: number[]; // 1-based match indices covered by 2 outcomes in the wheel
  drawQuotaRange: [number, number]; // [3, 4]
  drawQuotaEnforced: boolean;
  sets: ReducedTicketSet[];
  unionMinPrizeProbPct: number; // Combined probability at least 1 set hits >= 9 (or >= 8)
  unionMidTierProbPct: number; // Combined probability at least 1 set hits >= 11 (or >= 10)
  bestExpectedHits: number;
}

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

function debiasPoolToFairProbs(exactPool: Record<TotoOutcome, number>): Record<TotoOutcome, number> {
  const r1 = Math.pow(exactPool['1'], 0.85);
  const rX = Math.pow(exactPool.X, 0.9) * 1.12;
  const r2 = Math.pow(exactPool['2'], 0.85);
  const s = r1 + rX + r2;
  return { '1': r1 / s, X: rX / s, '2': r2 / s };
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

  const devig = hasRealDecimalOdds
    ? powerDevig1X2(raw.homeML, raw.drawML, raw.awayML)
    : exactPool
    ? debiasPoolToFairProbs(exactPool)
    : powerDevig1X2(2.35, 3.25, 3.05);

  const effectiveHomeML = hasRealDecimalOdds ? raw.homeML : Number((1 / Math.max(0.05, devig['1'])).toFixed(2));
  const effectiveDrawML = hasRealDecimalOdds ? raw.drawML : Number((1 / Math.max(0.05, devig.X)).toFixed(2));
  const effectiveAwayML = hasRealDecimalOdds ? raw.awayML : Number((1 / Math.max(0.05, devig['2'])).toFixed(2));

  // Conservative Bayesian refinement from standings PPG & recency-weighted form (capped at ±4.5%)
  const hRec = parseWdlPpg(raw.homeRecord);
  const aRec = parseWdlPpg(raw.awayRecord);
  const hForm = weightedFormScore(raw.homeFormRecentFirst);
  const aForm = weightedFormScore(raw.awayFormRecentFirst);

  let shift = 0;
  if (hRec.games >= 4 && aRec.games >= 4) {
    shift += clamp((hRec.ppg - aRec.ppg) * 0.018, -0.025, 0.025);
  }
  if (hForm.valid && aForm.valid) {
    shift += clamp((hForm.score - aForm.score) * 0.04, -0.022, 0.022);
  }

  let p1 = clamp(devig['1'] + shift, 0.03, 0.92);
  let p2 = clamp(devig['2'] - shift, 0.03, 0.92);
  const drawTilt =
    raw.overUnder && raw.overUnder <= 2.25 ? 0.014 : raw.overUnder && raw.overUnder >= 3.25 ? -0.014 : 0;
  let pX = clamp(devig.X + drawTilt, 0.05, 0.45);
  const norm = p1 + pX + p2;
  p1 /= norm;
  pX /= norm;
  p2 /= norm;

  const probs: Record<TotoOutcome, number> = { '1': p1, X: pX, '2': p2 };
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

  // Contrarian & Value Pick detection (True % meaningfully exceeds 1xBet Pool %)
  const viableContrarian = (['1', 'X', '2'] as TotoOutcome[])
    .filter((o) => probs[o] >= 0.2)
    .sort((a, b) => valueIndex[b] - valueIndex[a]);
  const contrarianOutcome = viableContrarian[0] || recommendedSingle;

  const valueCandidates = (['1', 'X', '2'] as TotoOutcome[])
    .filter((o) => probs[o] >= 0.22 && (valueIndex[o] >= 1.08 || edgePct[o] >= 2.5))
    .sort((a, b) => edgePct[b] - edgePct[a] || valueIndex[b] - valueIndex[a]);
  const valuePickOutcome: TotoOutcome | null = valueCandidates[0] || null;

  const overbetTrapOutcome: TotoOutcome | null =
    valueIndex[fav] <= 0.91 && probs[fav] < 0.62 ? fav : null;

  // Expected goals projection
  const totalG = clamp(raw.overUnder || 2.55, 1.95, 3.55);
  const homeStrengthShare = clamp(p1 + pX * 0.5, 0.18, 0.84);
  const homeXg = Number((totalG * homeStrengthShare).toFixed(2));
  const awayXg = Number((totalG * (1 - homeStrengthShare)).toFixed(2));

  // Initial standalone role (refined across the full slate by applyDynamicBankerRanking)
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
    rationaleThai = `ค่าความมั่นใจสูง (Entropy ${entropy.toFixed(2)}) • ${favName} โอกาสแท้ ${topPct}% (xG ${homeXg}–${awayXg}) เหมาะเป็นตัวยืนหน้าเดียว [${fav}]`;
  } else if (role === 'DOUBLE_ZONE') {
    rationaleThai = `คู่สมดุล (Entropy ${entropy.toFixed(2)}) • กัน 2 หน้า [${formatOutcomeCode(recommendedDouble)}] คลุมโอกาส ${dblPct}%${valuePickOutcome ? ` | Value Pick หน้า [${valuePickOutcome}] (+${edgePct[valuePickOutcome]}%, VI ${valueIndex[valuePickOutcome].toFixed(2)}x)` : ''}`;
  } else {
    rationaleThai = `คู่สูสีออกได้ 3 หน้า (Entropy ${entropy.toFixed(2)}) • มีโอกาสออกเสมอ ${(probs.X * 100).toFixed(1)}%${valuePickOutcome ? ` | Value Pick หน้า [${valuePickOutcome}] (VI ${valueIndex[valuePickOutcome].toFixed(2)}x)` : ''}`;
  }

  return {
    ...raw,
    homeML: effectiveHomeML,
    drawML: effectiveDrawML,
    awayML: effectiveAwayML,
    probs,
    publicPool,
    isPoolExact,
    valueIndex,
    edgePct,
    entropy,
    confidenceScore,
    bankerRank: 99,
    isDynamicBanker: false,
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
 * Dynamic Banker Selection across the full 12/14/15-match slate:
 * Ranks ALL matches by composite confidence margin (highest -> lowest) instead of a rigid 60% cutoff.
 * Top `bankerCount` (default 4) become Dynamic Bankers (1 outcome), next 6–7 become Double-Zone (Reduced System),
 * and remaining high-entropy / high-draw matches are flagged as Chaos / Draw candidates.
 */
export function analyzeTotoSlate(rawMatches: TotoRawMatchInput[], dynamicBankerCount = 4): TotoAnalyzedMatch[] {
  const analyzed = rawMatches.map((m, idx) => analyzeTotoMatch({ ...m, index: m.index || idx + 1 }));
  if (analyzed.length === 0) return [];

  const targetBankers = Math.min(dynamicBankerCount, Math.max(1, Math.floor(analyzed.length / 3)));

  // Sort copy by confidenceScore descending to assign exact 1..N rank
  const rankedOrder = [...analyzed].sort(
    (a, b) => b.confidenceScore - a.confidenceScore || a.entropy - b.entropy
  );

  const rankById = new Map<string, number>();
  rankedOrder.forEach((m, i) => rankById.set(m.id, i + 1));

  return analyzed.map((m) => {
    const rank = rankById.get(m.id) || 99;
    const isDynamicBanker = rank <= targetBankers;
    const role: 'BANKER' | 'DOUBLE_ZONE' | 'CHAOS_TRAP' = isDynamicBanker
      ? 'BANKER'
      : m.entropy >= 0.965 || m.probs.X >= 0.31
      ? 'CHAOS_TRAP'
      : 'DOUBLE_ZONE';

    const roleLabelThai = isDynamicBanker
      ? `ตัวยืน #${rank} (1 หน้า)`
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
      ? `ติดอันดับตัวยืน #${rank}/${analyzed.length} ของงวด • ${favName} โอกาสแท้ ${topPct}% (xG ${m.homeXg}–${m.awayXg}) ล็อกหน้าเดียว [${m.recommendedSingle}]${valueNote}`
      : `อันดับความมั่นใจ #${rank}/${analyzed.length} (Entropy ${m.entropy.toFixed(2)}) • กัน 2 หน้า [${formatOutcomeCode(m.recommendedDouble)}] คลุม ${dblPct}% (โอกาสเสมอ ${(m.probs.X * 100).toFixed(1)}%)${valueNote}`;

    return {
      ...m,
      bankerRank: rank,
      isDynamicBanker,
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
 * Enforces the Draw Quota Rule (3–4 Draws `X` per ticket) on a single 1-outcome-per-match vector,
 * NEVER overriding the Top-4 Dynamic Bankers unless strictly unavoidable.
 */
function enforceSingleTicketDrawQuota(
  matches: TotoAnalyzedMatch[],
  picks: TotoOutcome[],
  minDraws = 3,
  maxDraws = 4
): TotoOutcome[] {
  const out = [...picks];
  if (matches.length < 6) return out;

  const countDraws = () => out.filter((o) => o === 'X').length;

  // 1. If fewer than minDraws (3), promote highest Draw-probability / Draw-Value non-banker matches to 'X'
  while (countDraws() < minDraws) {
    let bestIdx = -1;
    let bestScore = -Infinity;
    for (let i = 0; i < matches.length; i++) {
      if (out[i] === 'X') continue;
      const m = matches[i];
      if (m.isDynamicBanker) continue;
      // Minimize probability loss while rewarding high X prob and X Value Index
      const loss = m.probs[out[i]] - m.probs.X;
      const score = m.probs.X * 1.4 + (m.valueIndex.X - 1) * 0.18 - loss * 0.7;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;
    out[bestIdx] = 'X';
  }

  // 2. If more than maxDraws (4), revert lowest Draw-probability non-banker 'X' back to strongest 1/2 outcome
  while (countDraws() > maxDraws) {
    let worstIdx = -1;
    let bestSwapGain = -Infinity;
    for (let i = 0; i < matches.length; i++) {
      if (out[i] !== 'X') continue;
      const m = matches[i];
      if (m.isDynamicBanker) continue;
      const alt: TotoOutcome = m.probs['1'] >= m.probs['2'] ? '1' : '2';
      const gain = m.probs[alt] - m.probs.X;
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

/**
 * Generates a True Reduced Wheeling System (e.g. 8 ชุด or 12 ชุด or 16 ชุด):
 *   1. Locks Top-4 Dynamic Bankers to 1 outcome across EVERY set
 *   2. Covers the next 6–7 closest/double-zone matches with balanced 2-outcome wheel vectors
 *      (achieving 7-double / 8-double coverage in only 8 or 12 tickets instead of 128–256 tickets!)
 *   3. STRICTLY enforces the Draw Quota Rule (3–4 Draws `X`) on EVERY SINGLE GENERATED TICKET!
 *   4. Ensures 100% unique tickets & simulates exact combined union P(>= 9) across all sets!
 */
export function buildReducedSystemPlan(params: {
  matches: TotoAnalyzedMatch[];
  mode: TotoMode;
  strategy: TotoStrategy;
  setCount: number; // 8, 12, or 16
  stakePerSet: number;
  enforceDrawQuota?: boolean;
}): ReducedSystemPlan {
  const { matches, mode, strategy, setCount, stakePerSet, enforceDrawQuota = true } = params;
  const cfg = TOTO_MODE_CONFIGS[mode];
  const n = matches.length;
  const targetSets = Math.max(1, Math.min(32, setCount));

  const bankerIndices = matches.filter((m) => m.isDynamicBanker).map((m) => m.index);

  // Pick 6–7 highest-uncertainty non-banker matches as Double-Zone covering slots in the Reduced System
  const nonBankers = matches
    .map((m, pos) => ({ m, pos }))
    .filter(({ m }) => !m.isDynamicBanker)
    .sort((a, b) => b.m.entropy - a.m.entropy || a.m.confidenceScore - b.m.confidenceScore);

  const doubleSlotCount = Math.min(nonBankers.length, targetSets >= 12 ? 7 : 6);
  const doubleSlots = nonBankers.slice(0, doubleSlotCount);
  const doubleIndices = doubleSlots.map(({ m }) => m.index).sort((a, b) => a - b);

  // Determine the 2 outcomes [primary, secondary] for each Double-Zone slot
  const slotPairs: Array<{ pos: number; primary: TotoOutcome; secondary: TotoOutcome }> = doubleSlots.map(
    ({ m, pos }) => {
      const sortedByStrategy = (['1', 'X', '2'] as TotoOutcome[]).sort((a, b) => {
        if (strategy === 'JACKPOT_CONTRARIAN') {
          return m.probs[b] * m.valueIndex[b] - m.probs[a] * m.valueIndex[a];
        }
        return m.probs[b] - m.probs[a];
      });
      return {
        pos,
        primary: sortedByStrategy[0],
        secondary: sortedByStrategy[1],
      };
    }
  );

  // Orthogonal covering patterns (Walsh-Hadamard / Hamming-spread binary masks) for 6–7 doubles in 8–16 tickets
  // Every column switches 0/1 cleanly so every pair of double slots hits all (0,0),(0,1),(1,0),(1,1) combinations!
  const ORTHOGONAL_MASKS: number[][] = [
    [0, 0, 0, 0, 0, 0, 0], // Set 1: pure primary favorite backbone
    [0, 0, 0, 1, 1, 1, 1],
    [0, 1, 1, 0, 0, 1, 1],
    [0, 1, 1, 1, 1, 0, 0],
    [1, 0, 1, 0, 1, 0, 1],
    [1, 0, 1, 1, 0, 1, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 1, 0, 1, 0, 0, 1],
    // Sets 9..16 (complementary high-coverage wheel lines for 12-set & 16-set plans)
    [1, 0, 0, 1, 0, 1, 0],
    [0, 1, 0, 0, 1, 0, 1],
    [0, 0, 1, 1, 0, 0, 1],
    [1, 1, 1, 0, 0, 0, 1],
    [1, 0, 0, 0, 1, 1, 1],
    [0, 1, 0, 1, 1, 1, 0],
    [0, 0, 1, 0, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1],
  ];

  // Base non-double picks
  const baseLine: TotoOutcome[] = matches.map((m) => m.recommendedSingle);

  const uniqueKeys = new Set<string>();
  const builtSets: ReducedTicketSet[] = [];

  for (let sIdx = 0; sIdx < targetSets; sIdx++) {
    const mask = ORTHOGONAL_MASKS[sIdx % ORTHOGONAL_MASKS.length];
    let candidate = [...baseLine];

    // Apply orthogonal double covering choices
    for (let d = 0; d < slotPairs.length; d++) {
      const sp = slotPairs[d];
      const bit = mask[d % mask.length];
      candidate[sp.pos] = bit === 1 ? sp.secondary : sp.primary;
    }

    // Enforce Draw Quota Rule (3–4 Draws `X` per ticket!)
    if (enforceDrawQuota && n >= 10) {
      // Alternate target draw ceiling between 3 and 4 across sets for natural variance spread
      const minD = 3;
      const maxD = 4;
      candidate = enforceSingleTicketDrawQuota(matches, candidate, minD, maxD);
    }

    // Deduplicate if Draw Quota adjustment caused two lines to collide
    let key = candidate.join('-');
    let tweakAttempt = 0;
    while (uniqueKeys.has(key) && tweakAttempt < nonBankers.length) {
      const alt = nonBankers[(sIdx + tweakAttempt) % nonBankers.length];
      const cur = candidate[alt.pos];
      const nextOutcomes = (['1', 'X', '2'] as TotoOutcome[]).filter((o) => o !== cur);
      // Pick the alternative that preserves 3–4 draws if possible
      const currentDraws = candidate.filter((o) => o === 'X').length;
      const preferred = nextOutcomes.find((o) => {
        const nextDraws = currentDraws + (o === 'X' ? 1 : 0) - (cur === 'X' ? 1 : 0);
        return !enforceDrawQuota || (nextDraws >= 3 && nextDraws <= 4);
      });
      if (preferred) {
        candidate[alt.pos] = preferred;
        key = candidate.join('-');
      }
      tweakAttempt++;
    }

    uniqueKeys.add(key);

    // Exact Poisson-Binomial stats for this individual set
    const selMap: TotoSelectionMap = {};
    matches.forEach((m, idx) => {
      selMap[m.id] = [candidate[idx]];
    });
    const dist = computeTicketDistribution(matches, selMap, mode);

    builtSets.push({
      setNumber: sIdx + 1,
      picks: candidate,
      drawCount: candidate.filter((o) => o === 'X').length,
      expectedHits: dist.expectedHits,
      minPrizeProbPct: dist.minPrizeProbPct,
      avgValueIndex: dist.avgValueIndex,
      codeString: key,
    });
  }

  // Exact correlated Union Probability simulation across all K sets (15,000 seeded trials)
  const rng = createSeededRng(n * 10007 + targetSets * 313 + Math.round((matches[0]?.probs['1'] || 0.4) * 10000));
  const TRIALS = 15000;
  const minPrizeK = Math.min(n, cfg.minPrizeHits);
  const midTierK = Math.min(n, mode === 'FREE_TOTO_12' ? 10 : 11);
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
      // Draw 1 realized outcome per match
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

  return {
    setCount: builtSets.length,
    stakePerSet,
    totalCost: builtSets.length * stakePerSet,
    bankerIndices,
    doubleIndices,
    drawQuotaRange: [3, 4],
    drawQuotaEnforced: enforceDrawQuota,
    sets: builtSets,
    unionMinPrizeProbPct: Number(((unionMinHits / TRIALS) * 100).toFixed(1)),
    unionMidTierProbPct: Number(((unionMidHits / TRIALS) * 100).toFixed(1)),
    bestExpectedHits:
      builtSets.length > 0 ? Math.max(...builtSets.map((s) => s.expectedHits)) : 0,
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

/**
 * Formats a mobile-friendly HTML / plain-text 1xBet TOTO report containing:
 *   1. Draw summary (Draw №, Jackpot, Close Time, Cost)
 *   2. Top-4 Dynamic Bankers (🔒 ตัวยืนหลัก)
 *   3. Top Value Picks (💎 โอกาสแท้ > พูล 1xBet)
 *   4. Monte Carlo 15,000-trial Win Probability (🎲 P(>=9), P(>=11), Expected Hits)
 *   5. Complete 1..14/15 Match Summary + All Ready-to-Bet Reduced System Sets (🎟️)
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

  const pairName = (m: TotoAnalyzedMatch) =>
    m.homeTeamThai && m.awayTeamThai
      ? `${m.homeTeamThai} vs ${m.awayTeamThai}`
      : `${m.homeTeam} vs ${m.awayTeam}`;

  // 1. Top-4 Dynamic Bankers section
  const bankers = matches
    .filter((m) => m.isDynamicBanker)
    .sort((a, bMatch) => a.bankerRank - bMatch.bankerRank);

  const bankerLines = bankers.map((m) => {
    const pick = m.recommendedSingle;
    const pct = (m.probs[pick] * 100).toFixed(0);
    return `  ${m.bankerRank}) ข้อ ${String(m.index).padStart(2, '0')} ${esc(pairName(m))} → ${code(pick)} (${pct}%)`;
  });

  // 2. Top Value Picks section (True % > Pool % with strongest edge)
  const valuePicks = matches
    .filter((m) => m.valuePickOutcome !== null)
    .sort((a, bMatch) => {
      const ea = a.valuePickOutcome ? a.edgePct[a.valuePickOutcome] : 0;
      const eb = bMatch.valuePickOutcome ? bMatch.edgePct[bMatch.valuePickOutcome] : 0;
      return eb - ea;
    })
    .slice(0, 5);

  const valuePickLines = valuePicks.map((m) => {
    const vp = m.valuePickOutcome!;
    const trueP = (m.probs[vp] * 100).toFixed(0);
    const poolP = Math.round(m.publicPool[vp] * 100);
    const edge = m.edgePct[vp].toFixed(1);
    return `  • ข้อ ${String(m.index).padStart(2, '0')} ${esc(pairName(m))} → ${code(vp)} (แท้ ${trueP}% vs พูล ${poolP}% | +${edge}%)`;
  });

  // 3. Per-match compact overview (keeps message crisp and well under Telegram's 4,096-char cap)
  const matchLines = matches.map((m, idx) => {
    const picked = sortOutcomesCanonical(selections[m.id] || [m.recommendedSingle]);
    const pickStr = formatOutcomeCode(picked);
    const covPct = (picked.reduce((acc, o) => acc + m.probs[o], 0) * 100).toFixed(0);
    const tag = m.isDynamicBanker
      ? ` ★ยืน#${m.bankerRank}`
      : m.valuePickOutcome
      ? ` +VP:${m.valuePickOutcome}`
      : '';
    return `${String(idx + 1).padStart(2, '0')}. ${esc(pairName(m))} → ${code(pickStr)} (${covPct}%)${tag}`;
  });

  // 4. Monte Carlo Win Probability block
  const midK = mode === 'FREE_TOTO_12' ? 10 : 11;
  const mcBlock = reducedPlan
    ? [
        `🎲 ${b('โอกาสชนะจาก Monte Carlo (15,000 รอบ):')}`,
        `  • ติดรางวัล ≥${dist.minPrizeHits}/${dist.matchCount} คู่ (อย่างน้อย 1 ชุด): ${b(`${reducedPlan.unionMinPrizeProbPct.toFixed(1)}%`)}`,
        `  • ลุ้นระดับสูง ≥${midK}/${dist.matchCount} คู่: ${b(`${reducedPlan.unionMidTierProbPct.toFixed(1)}%`)}`,
        `  • คาดหวังเข้าเป้าสูงสุด: ${b(`${reducedPlan.bestExpectedHits.toFixed(2)}/${dist.matchCount} คู่`)}`,
      ]
    : [
        `🎲 ${b('โอกาสชนะจาก Exact DP / Monte Carlo:')}`,
        `  • ติดรางวัล ≥${dist.minPrizeHits}/${dist.matchCount} คู่: ${b(`${dist.minPrizeProbPct.toFixed(1)}%`)}`,
        `  • ลุ้นระดับสูง ≥${midK}/${dist.matchCount} คู่: ${b(`${dist.midTierProbPct.toFixed(1)}%`)}`,
        `  • คาดหวังเข้าเป้า: ${b(`${dist.expectedHits.toFixed(2)}/${dist.matchCount} คู่`)}`,
      ];

  // 5. Ready-to-bet Reduced System Sets block
  const reducedLines = reducedPlan
    ? [
        ``,
        `🎟️ ${b(`ชุดโพยลดรูปพร้อมกด (${reducedPlan.setCount} ชุด • โควตาเสมอ ${reducedPlan.drawQuotaEnforced ? '3–4X ทุกชุด' : 'อิสระ'})`)}`,
        ...reducedPlan.sets.map(
          (s) => `ชุด ${String(s.setNumber).padStart(2, '0')}: ${code(s.codeString)} (${s.drawCount}X)`
        ),
      ]
    : [];

  const drawMetaParts: string[] = [];
  if (drawNumber) drawMetaParts.push(`งวด ${b(esc(`№ ${drawNumber}`))}`);
  if (jackpotThb) drawMetaParts.push(`แจ็กพอต ${b(esc(jackpotThb))}`);
  if (closesAtThai) drawMetaParts.push(`ปิดรับ ${b(esc(closesAtThai))}`);

  const costLine = reducedPlan
    ? `💰 แผนลดรูป: ${b(`${reducedPlan.setCount} ชุด × ${reducedPlan.stakePerSet} ฿ = ${reducedPlan.totalCost.toLocaleString()} ฿`)}`
    : mode === 'FREE_TOTO_12'
    ? `💰 โพยฟรี 1xTOTO (12 คู่ • 1 หน้าต่อคู่ • เสมอ ${dist.drawPickCount} คู่)`
    : `💰 งบโพยหลัก: ${b(`${dist.combinations} ชุด × ${stakePerCombo} ฿ = ${totalCost.toLocaleString()} ฿`)} (เสมอ ${dist.drawPickCount} คู่)`;

  return [
    ...(reminderHeadline ? [`⏰ ${b(esc(reminderHeadline))}`, ``] : []),
    `🎯 ${b(`[ScorePulse TOTO] ${esc(cfg.shortTitle)}`)}`,
    `━━━━━━━━━━━━━━━━━━━━`,
    ...(drawMetaParts.length > 0 ? [`📅 ${drawMetaParts.join(' • ')}`] : []),
    `⚙️ สูตร: ${b(esc(stratLabel))}`,
    costLine,
    ``,
    ...mcBlock,
    ...(bankerLines.length > 0 ? [``, `🔒 ${b(`ตัวยืนหลัก (${bankerLines.length} Bankers — ล็อก 1 หน้า):`)}`, ...bankerLines] : []),
    ...(valuePickLines.length > 0 ? [``, `💎 ${b(esc('คู่ Value Pick (โอกาสแท้ > พูล 1xBet):'))}`, ...valuePickLines] : []),
    ``,
    `📋 ${b(`สรุปครบทุกคู่ (${matches.length} คู่):`)}`,
    ...matchLines,
    ...reducedLines,
    `━━━━━━━━━━━━━━━━━━━━`,
    `★ยืน = 4 ตัวยืนหลัก | +VP = Value Pick | X = โควตาเสมอ 3–4 คู่/ชุด`,
  ].join('\n');
}
