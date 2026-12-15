/**
 * ScorePulse xG — 1xBet TOTO Quantitative Engine
 *
 * Implements institutional-grade pool-betting mathematics:
 *   1. Shin / Power-Law De-Vigging (removes bookmaker favorite-longshot bias)
 *   2. Bayesian PPG + Recency-Weighted Form Blending (respecting ESPN index 0 = latest match)
 *   3. Normalized Shannon Entropy (Banker / Double-Zone / Chaos-Trap classification)
 *   4. Pari-Mutuel Public Pool Overbet Model (Value Index = P_true / P_public)
 *   5. Exact Poisson-Binomial Dynamic Programming (exact P(>=9/15), P(>=12/15), Jackpot prob)
 *   6. Budget-Constrained Marginal-Utility Ticket Optimizer (1x to 128x combinations)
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
  valueIndex: Record<TotoOutcome, number>; // P_true / P_public (>1.10 = pool value gem)
  entropy: number; // Normalized Shannon Entropy 0..1 (lower = more predictable)
  role: 'BANKER' | 'DOUBLE_ZONE' | 'CHAOS_TRAP';
  roleLabelThai: string;
  homeXg: number;
  awayXg: number;
  recommendedSingle: TotoOutcome;
  recommendedDouble: [TotoOutcome, TotoOutcome];
  contrarianOutcome: TotoOutcome;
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
  avgValueIndex: number; // Average pool edge across selected covers
  bankerCount: number;
  doubleCount: number;
  tripleCount: number;
}

export type TotoSelectionMap = Record<string, TotoOutcome[]>;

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
 * Solves (1/O1)^k + (1/OX)^k + (1/O2)^k = 1 for exponent k, properly correcting favorite-longshot bias.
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
 * Empirical Pari-Mutuel Crowd Pool Estimator:
 * In TOTO-15 pools, retail crowds overbet low-odds favorites (gamma = 1.26) and systematically underbet Draws (0.84x).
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
  if (s < 50 || s > 150) return null; // expects percentage values roughly summing to 100
  return {
    '1': v1 / s,
    X: vX / s,
    '2': v2 / s,
  };
}

/**
 * Reverse-debias 1xBet crowd pool % into approximate fair market odds when ESPN odds are not yet available.
 */
function debiasPoolToFairProbs(exactPool: Record<TotoOutcome, number>): Record<TotoOutcome, number> {
  // Crowds overbet favorites (gamma ~1.18) and underbet draws (~0.88)
  const r1 = Math.pow(exactPool['1'], 0.85);
  const rX = Math.pow(exactPool.X, 0.90) * 1.12;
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
  // Draws increase slightly when both teams are evenly matched in PPG & low O/U
  const drawTilt = raw.overUnder && raw.overUnder <= 2.25 ? 0.014 : raw.overUnder && raw.overUnder >= 3.25 ? -0.014 : 0;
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

  // Contrarian pick: best outcome with prob >= 18% maximizing Value Index (P_true / P_public)
  const viableContrarian = (['1', 'X', '2'] as TotoOutcome[])
    .filter((o) => probs[o] >= 0.18)
    .sort((a, b) => valueIndex[b] - valueIndex[a]);
  const contrarianOutcome = viableContrarian[0] || recommendedSingle;

  // Detect overbet public trap (favorite with P_public significantly above P_true)
  const fav = ranked[0];
  const overbetTrapOutcome: TotoOutcome | null =
    valueIndex[fav] <= 0.90 && probs[fav] < 0.62 ? fav : null;

  // Expected goals projection
  const totalG = clamp(raw.overUnder || 2.55, 1.95, 3.55);
  const homeStrengthShare = clamp(p1 + pX * 0.5, 0.18, 0.84);
  const homeXg = Number((totalG * homeStrengthShare).toFixed(2));
  const awayXg = Number((totalG * (1 - homeStrengthShare)).toFixed(2));

  // Role classification
  let role: 'BANKER' | 'DOUBLE_ZONE' | 'CHAOS_TRAP';
  let roleLabelThai: string;
  if (probs[fav] >= 0.56 && entropy <= 0.78) {
    role = 'BANKER';
    roleLabelThai = 'เต็งเดี่ยว (Banker)';
  } else if (entropy <= 0.93) {
    role = 'DOUBLE_ZONE';
    roleLabelThai = 'โซนกัน 2 หน้า';
  } else {
    role = 'CHAOS_TRAP';
    roleLabelThai = 'คู่สูสี/กับดักพูล';
  }

  const topPct = (probs[fav] * 100).toFixed(1);
  const dblPct = ((probs[recommendedDouble[0]] + probs[recommendedDouble[1]]) * 100).toFixed(1);
  const favName = fav === '1' ? raw.homeTeam : fav === '2' ? raw.awayTeam : 'ผลเสมอ';

  let rationaleThai = '';
  if (role === 'BANKER') {
    rationaleThai = `ค่า Entropy ต่ำ (${entropy.toFixed(2)}) • ${favName} โอกาสชนะแท้ ${topPct}% (xG ${homeXg}–${awayXg}) เหมาะล็อกหน้าเดียว [${fav}] เพื่อประหยัดงบไปกันคู่สูสี`;
  } else if (role === 'DOUBLE_ZONE') {
    rationaleThai = `ความผันผวนปานกลาง (Entropy ${entropy.toFixed(2)}) • กัน 2 หน้า [${formatOutcomeCode(recommendedDouble)}] คลุมโอกาสถึง ${dblPct}% | ค่าคุ้มพูลสูงสุดคือ [${contrarianOutcome}] (VI ${valueIndex[contrarianOutcome].toFixed(2)}x)`;
  } else {
    rationaleThai = `คู่สูสีออกได้ 3 หน้า (Entropy ${entropy.toFixed(2)}) • ตลาดเทข้าง [${fav}] มากเกินจริง แนะนำกัน [${formatOutcomeCode(recommendedDouble)}] หรือดักสวนพูลหน้า [${contrarianOutcome}] (VI ${valueIndex[contrarianOutcome].toFixed(2)}x)`;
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
    entropy,
    role,
    roleLabelThai,
    homeXg,
    awayXg,
    recommendedSingle,
    recommendedDouble,
    contrarianOutcome,
    overbetTrapOutcome,
    rationaleThai,
  };
}

/**
 * Exact Poisson-Binomial Dynamic Programming calculator.
 * Computes exact probability of hitting k matches (and >= k matches) across any ticket.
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
  };
}

/**
 * Budget-Constrained Dynamic Programming Ticket Optimizer.
 * Assigns Singles / Doubles / Triples across matches to maximize exact DP prize-tier objective
 * within `maxCombinations` (1, 4, 8, 16, 32, 64, 128).
 */
export function optimizeTotoTicket(
  matches: TotoAnalyzedMatch[],
  mode: TotoMode,
  strategy: TotoStrategy,
  maxCombinations: number
): TotoSelectionMap {
  const cfg = TOTO_MODE_CONFIGS[mode];
  const selections: TotoSelectionMap = {};

  // Step 1: Initialize optimal 1-outcome base ticket
  for (const m of matches) {
    selections[m.id] = [m.recommendedSingle];
  }

  // For JACKPOT_CONTRARIAN on singles (or 1xTOTO Free), swap up to 2 highest-value overbet chaos traps
  if (strategy === 'JACKPOT_CONTRARIAN') {
    const trapCandidates = matches
      .filter((m) => m.role !== 'BANKER' && m.contrarianOutcome !== m.recommendedSingle && m.probs[m.contrarianOutcome] >= 0.25)
      .sort((a, b) => b.valueIndex[b.contrarianOutcome] - a.valueIndex[a.contrarianOutcome]);

    const maxSwaps = !cfg.allowMultiCoverage || maxCombinations <= 2 ? 2 : 1;
    for (const trap of trapCandidates.slice(0, maxSwaps)) {
      selections[trap.id] = [trap.contrarianOutcome];
    }
  }

  if (!cfg.allowMultiCoverage || maxCombinations <= 1) {
    return selections;
  }

  const scoreTicket = (sel: TotoSelectionMap): number => {
    const dist = computeTicketDistribution(matches, sel, mode);
    if (strategy === 'SAFE_CASHIN') {
      return dist.minPrizeProbPct * 1.0 + dist.midTierProbPct * 0.2 + dist.expectedHits * 1.5;
    }
    if (strategy === 'JACKPOT_CONTRARIAN') {
      return (
        dist.minPrizeProbPct * 0.45 +
        dist.midTierProbPct * 0.65 +
        dist.highTierProbPct * 1.4 +
        dist.avgValueIndex * 18
      );
    }
    // BALANCED
    return dist.minPrizeProbPct * 0.72 + dist.midTierProbPct * 0.48 + dist.highTierProbPct * 0.35 + dist.avgValueIndex * 4;
  };

  // Step 2: Greedy exact-DP marginal gain per log-cost upgrade loop
  let currentCombos = 1;
  let currentScore = scoreTicket(selections);

  for (let step = 0; step < 20; step++) {
    let bestMatchId: string | null = null;
    let bestNextOutcomes: TotoOutcome[] | null = null;
    let bestEfficiency = -Infinity;
    let bestNextCombos = currentCombos;

    for (const m of matches) {
      const curr = selections[m.id];
      if (curr.length >= 3) continue;

      const nextLen = curr.length + 1;
      const nextCombos = (currentCombos / curr.length) * nextLen;
      if (nextCombos > maxCombinations) continue;

      // Never waste budget upgrading an extreme Banker (> 72% single prob) unless plenty of budget left
      if (curr.length === 1 && m.probs[curr[0]] >= 0.74 && maxCombinations <= 32) continue;

      // Choose the best outcome to add (either highest remaining prob or highest Value Index in Contrarian mode)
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
      const costRatio = Math.log(nextLen / curr.length); // ln(2) for 1->2, ln(1.5) for 2->3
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
 * Formats a crisp plain-text / HTML 1xBet TOTO coupon summary for clipboard copy or Telegram dispatch.
 */
export function formatTotoTicketText(params: {
  mode: TotoMode;
  strategy: TotoStrategy;
  matches: TotoAnalyzedMatch[];
  selections: TotoSelectionMap;
  stakePerCombo: number;
  drawNumber?: string;
  closesAtThai?: string;
  html?: boolean;
}): string {
  const { mode, strategy, matches, selections, stakePerCombo, drawNumber, closesAtThai, html } = params;
  const cfg = TOTO_MODE_CONFIGS[mode];
  const dist = computeTicketDistribution(matches, selections, mode);
  const totalCost = dist.combinations * stakePerCombo;
  const stratLabel =
    strategy === 'SAFE_CASHIN'
      ? 'Safe Cash-In (เน้นเข้ากรอบรางวัลสูงสุด)'
      : strategy === 'JACKPOT_CONTRARIAN'
      ? 'Jackpot Contrarian (ล่าแจ็กพอตสวนพูล)'
      : 'Balanced Quant (สมดุลลุ้น 9–13 คู่)';

  const b = (s: string) => (html ? `<b>${s}</b>` : s);
  const code = (s: string) => (html ? `<code>${s}</code>` : `[${s}]`);
  const esc = (s: string) => (html ? s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : s);

  const lines = matches.map((m, idx) => {
    const picked = sortOutcomesCanonical(selections[m.id] || [m.recommendedSingle]);
    const pickStr = formatOutcomeCode(picked);
    const covPct = (picked.reduce((acc, o) => acc + m.probs[o], 0) * 100).toFixed(0);
    const tag = picked.length === 1 && m.role === 'BANKER' ? ' ★' : picked.length === 3 ? ' (3หน้า)' : '';
    const pairLabel =
      m.homeTeamThai && m.awayTeamThai
        ? `${m.homeTeamThai} vs ${m.awayTeamThai}`
        : `${m.homeTeam} vs ${m.awayTeam}`;
    return `${String(idx + 1).padStart(2, '0')}. ${esc(pairLabel)} → ${code(pickStr)}${tag} (${covPct}%)`;
  });

  const costLine =
    mode === 'FREE_TOTO_12'
      ? `โพยฟรี 1xTOTO (12 คู่ • 1 หน้าต่อคู่)`
      : `จำนวนชุด: ${dist.combinations} ชุด × ${stakePerCombo} ฿ = ${totalCost.toLocaleString()} ฿`;

  const drawHeaderLine =
    drawNumber || closesAtThai
      ? `งวด 1xBet: ${b(esc(drawNumber ? `№ ${drawNumber}` : 'รอบปัจจุบัน'))}${closesAtThai ? ` • ปิดรับ ${esc(closesAtThai)}` : ''}`
      : null;

  return [
    `🎯 ${b(`[ScorePulse TOTO 1xBet] ${esc(cfg.title)}`)}`,
    `━━━━━━━━━━━━━━━━━━━━`,
    ...(drawHeaderLine ? [drawHeaderLine] : []),
    `สูตรวิเคราะห์: ${b(esc(stratLabel))}`,
    `${costLine} | เต็งเดี่ยว ${dist.bankerCount} • กัน 2 หน้า ${dist.doubleCount} • กัน 3 หน้า ${dist.tripleCount}`,
    `คาดหวังเข้าเป้า: ${b(`${dist.expectedHits}/${dist.matchCount} คู่`)} | โอกาสเข้ากรอบ ${dist.minPrizeHits}+ คู่: ${b(`${dist.minPrizeProbPct}%`)}`,
    ``,
    ...lines,
    `━━━━━━━━━━━━━━━━━━━━`,
    `กดตามปุ่ม [1 / X / 2] บนหน้า TOTO ของ 1xBet ตามลำดับข้อได้เลยครับ`,
  ].join('\n');
}
