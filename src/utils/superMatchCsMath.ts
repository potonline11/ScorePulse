/**
 * ScorePulse CS — Auto Super Match CS Quantitative & Dutching Engine
 *
 * Strictly selects at most ONE Correct Score (CS) Super Match per day across major European leagues:
 *   1. Solves market-implied Poisson + Dixon-Coles (rho = -0.11) goal intensities (lambdaH, lambdaA)
 *      from real 1X2 + Over/Under 2.5 odds, then applies bounded team-readiness news adjustments.
 *   2. Computes exact 0-0 through 4-4 scoreline probabilities (25 scorelines).
 *   3. Searches optimal 2–3 score Dutching clusters enforcing ALL 3 Iron Rules:
 *        - Net Dutching Odds  >= 2.75
 *        - Combined Hit Prob  >= 32.0%
 *        - Expected Value EV  >= +5.0%
 *   4. Picks ONLY the single match with highest EV & Stability Score; if none pass
 *      (with >= 1 scanned fixture), outputs "🚫 NO SUPER MATCH TODAY (งดลงทุนเพื่อรักษาทุน)".
 *      If 0 fixtures were retrieved from search sources, outputs a dedicated SEARCH_UNAVAILABLE warning.
 *   5. Tracks Super Match CS Win/Loss History, Net Profit, and ROI (default 100 THB unit stake).
 */

import { poissonProb, dixonColesTau } from './xgModel.js';

export const SUPER_MATCH_MAJOR_LEAGUES = [
  'Premier League',
  'La Liga',
  'Bundesliga',
  'Serie A',
  'Ligue 1',
  'UEFA Champions League',
] as const;

export const SUPER_MATCH_IRON_RULES = {
  MIN_NET_DUTCHING_ODDS: 2.75,
  MIN_COMBINED_HIT_PROB_PCT: 32.0,
  MIN_EV_PCT: 5.0,
  MIN_SCORES: 2,
  MAX_SCORES: 3,
  TOP_SCORE_POOL_SIZE: 5,
  DEFAULT_UNIT_STAKE_THB: 100,
} as const;

export const SUPER_MATCH_ZERO_FIXTURES_MESSAGE =
  '⚠️ ไม่พบข้อมูลโปรแกรมบอลจากแหล่งค้นหา (0 คู่) กรุณากดปุ่มค้นหาใหม่อีกครั้งในอีก 1-2 นาที';

export function escapeTelegramHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export interface SuperMatchFixtureInput {
  id: string;
  league: string;
  kickoffThai: string;
  kickoffIsoUtc?: string;
  homeTeam: string;
  awayTeam: string;
  homeTeamThai?: string;
  awayTeamThai?: string;
  homeOdds: number;
  drawOdds: number;
  awayOdds: number;
  over25Odds: number;
  under25Odds: number;
  csOdds?: Record<string, number>;
  homeNewsDelta?: number;
  awayNewsDelta?: number;
  newsSummaryThai?: string;
  dataConfidence?: number;
}

export interface ScoreMatrixCell {
  homeGoals: number;
  awayGoals: number;
  score: string;
  probPct: number;
  marketOdds: number;
  fairOdds: number;
  singleEvPct: number;
}

export interface DutchingScoreLeg {
  score: string;
  probPct: number;
  odds: number;
  stakeSharePct: number;
  stakeFor100Thb: number;
  returnFor100Thb: number;
  stakeFor1000Thb: number;
  returnFor1000Thb: number;
}

export interface DutchingClusterEvaluation {
  scores: DutchingScoreLeg[];
  scoreCount: 2 | 3;
  netDutchingOdds: number;
  combinedHitProbPct: number;
  evPct: number;
  passesNetOdds: boolean;
  passesHitProb: boolean;
  passesEv: boolean;
  passesAllIronRules: boolean;
  stabilityScore: number;
  compositeRankScore: number;
}

export interface SuperMatchCandidateAnalysis {
  fixture: SuperMatchFixtureInput;
  marketLambdaHome: number;
  marketLambdaAway: number;
  adjustedLambdaHome: number;
  adjustedLambdaAway: number;
  marketImplied1X2: { homePct: number; drawPct: number; awayPct: number };
  marketOver25Pct: number;
  scoreMatrix: ScoreMatrixCell[];
  bestCluster: DutchingClusterEvaluation;
  passesAllIronRules: boolean;
  failReasonsThai: string[];
}

export interface SuperMatchDailySelectionResult {
  dateBangkok: string;
  dateWindowThai?: string;
  generatedAtIso: string;
  generatedAtThai: string;
  status: 'SUPER_MATCH_FOUND' | 'NO_SUPER_MATCH' | 'SEARCH_UNAVAILABLE';
  headlineThai: string;
  scannedLeagueCount: number;
  scannedFixtureCount: number;
  qualifiedCount: number;
  retryAttempted?: boolean;
  superMatch: SuperMatchCandidateAnalysis | null;
  closestRunnerUp: SuperMatchCandidateAnalysis | null;
  allEvaluated: SuperMatchCandidateAnalysis[];
  sources: Array<{ url: string; title?: string }>;
  telegramSent?: boolean;
  telegramSentAtIso?: string;
  error?: string;
}

export type SuperMatchHistoryStatus = 'PENDING' | 'WON' | 'LOST';

export interface SuperMatchHistoryEntry {
  id: string;
  dateBangkok: string;
  createdAtIso: string;
  createdAtThai: string;
  league: string;
  kickoffThai: string;
  kickoffIsoUtc?: string;
  homeTeam: string;
  awayTeam: string;
  homeTeamThai?: string;
  awayTeamThai?: string;
  scores: DutchingScoreLeg[];
  netDutchingOdds: number;
  combinedHitProbPct: number;
  evPct: number;
  stabilityScore: number;
  unitStakeThb: number;
  status: SuperMatchHistoryStatus;
  actualHomeGoals?: number;
  actualAwayGoals?: number;
  actualScore?: string;
  matchedScore?: string;
  payoutThb: number;
  netProfitThb: number;
  settledAtIso?: string;
  resultNotifiedTelegram?: boolean;
  newsSummaryThai?: string;
}

export interface SuperMatchHistoryStats {
  totalPicks: number;
  settledCount: number;
  pendingCount: number;
  wins: number;
  losses: number;
  winRatePct: number;
  totalStakedThb: number;
  totalReturnThb: number;
  netProfitThb: number;
  roiPct: number;
  avgNetOdds: number;
  avgEvPct: number;
}

const RHO_DIXON_COLES = -0.11;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/**
 * Splits a given total budget (e.g. 100 THB) across Dutching scorelines for equal returns
 * while guaranteeing integer THB stakes sum cleanly to the exact total budget.
 */
export function computeDutchingStakesForBudget(
  legs: Array<{ score: string; probPct: number; odds: number; stakeSharePct: number }>,
  totalBudgetThb: number
): Array<{
  score: string;
  probPct: number;
  odds: number;
  stakeSharePct: number;
  stakeThb: number;
  payoutThb: number;
  netProfitThb: number;
}> {
  const safeBudget = Math.max(10, Math.round(Number(totalBudgetThb) || 100));
  const invSum = legs.reduce((acc, leg) => acc + 1 / Math.max(1.05, leg.odds), 0) || 1;

  const rawRows = legs.map((leg) => {
    const share = (1 / Math.max(1.05, leg.odds)) / invSum;
    const exactStake = safeBudget * share;
    const floorStake = Math.floor(exactStake);
    return {
      ...leg,
      exactStake,
      floorStake,
      fraction: exactStake - floorStake,
    };
  });

  // Largest-remainder rounding so stakes always sum to exact safeBudget
  let remaining = safeBudget - rawRows.reduce((s, r) => s + r.floorStake, 0);
  const byFraction = [...rawRows].sort((a, b) => b.fraction - a.fraction);
  for (let i = 0; i < byFraction.length && remaining > 0; i++) {
    byFraction[i].floorStake += 1;
    remaining -= 1;
  }

  return rawRows.map((r) => {
    const stakeThb = r.floorStake;
    const payoutThb = round2(stakeThb * r.odds);
    const netProfitThb = round2(payoutThb - safeBudget);
    return {
      score: r.score,
      probPct: r.probPct,
      odds: r.odds,
      stakeSharePct: r.stakeSharePct,
      stakeThb,
      payoutThb,
      netProfitThb,
    };
  });
}

/**
 * Generates normalized Poisson + Dixon-Coles 0-0..4-4 probability grid (25 cells, sum = 1.0)
 * plus aggregate 1X2 and Over 2.5 probabilities.
 */
export function computePoissonDixonColesGrid(
  lambdaHome: number,
  lambdaAway: number,
  rho: number = RHO_DIXON_COLES
): {
  cells: Array<{ homeGoals: number; awayGoals: number; score: string; prob: number }>;
  pHome: number;
  pDraw: number;
  pAway: number;
  pOver25: number;
} {
  const lh = clamp(lambdaHome, 0.25, 3.6);
  const la = clamp(lambdaAway, 0.25, 3.6);

  const raw: Array<{ homeGoals: number; awayGoals: number; score: string; prob: number }> = [];
  let sum = 0;

  for (let h = 0; h <= 4; h++) {
    const ph = poissonProb(h, lh);
    for (let a = 0; a <= 4; a++) {
      const pa = poissonProb(a, la);
      const tau = dixonColesTau(h, a, lh, la, rho);
      const p = Math.max(0.00001, tau * ph * pa);
      raw.push({ homeGoals: h, awayGoals: a, score: `${h}-${a}`, prob: p });
      sum += p;
    }
  }

  let pHome = 0;
  let pDraw = 0;
  let pAway = 0;
  let pOver25 = 0;

  const cells = raw.map((c) => {
    const prob = c.prob / (sum || 1);
    if (c.homeGoals > c.awayGoals) pHome += prob;
    else if (c.homeGoals === c.awayGoals) pDraw += prob;
    else pAway += prob;
    if (c.homeGoals + c.awayGoals >= 3) pOver25 += prob;
    return { ...c, prob };
  });

  return { cells, pHome, pDraw, pAway, pOver25 };
}

/**
 * De-vigs 1X2 and Over/Under 2.5 decimal odds and solves the best-fit
 * market goal intensities (lambdaHome, lambdaAway) under Poisson + Dixon-Coles.
 */
export function solveMarketLambdasFromOdds(params: {
  homeOdds: number;
  drawOdds: number;
  awayOdds: number;
  over25Odds: number;
  under25Odds: number;
}): {
  lambdaHome: number;
  lambdaAway: number;
  pHome: number;
  pDraw: number;
  pAway: number;
  pOver25: number;
} {
  const hO = params.homeOdds > 1.02 ? params.homeOdds : 2.3;
  const dO = params.drawOdds > 1.02 ? params.drawOdds : 3.3;
  const aO = params.awayOdds > 1.02 ? params.awayOdds : 3.1;
  const ovO = params.over25Odds > 1.02 ? params.over25Odds : 1.95;
  const unO = params.under25Odds > 1.02 ? params.under25Odds : 1.9;

  const inv1X2 = 1 / hO + 1 / dO + 1 / aO;
  const targetH = (1 / hO) / inv1X2;
  const targetD = (1 / dO) / inv1X2;
  const targetA = (1 / aO) / inv1X2;

  const invOU = 1 / ovO + 1 / unO;
  const targetOver25 = (1 / ovO) / invOU;

  const loss = (lh: number, la: number): number => {
    const g = computePoissonDixonColesGrid(lh, la);
    const eH = g.pHome - targetH;
    const eD = g.pDraw - targetD;
    const eA = g.pAway - targetA;
    const eO = g.pOver25 - targetOver25;
    return 1.35 * (eH * eH + eA * eA) + 1.0 * (eD * eD) + 1.8 * (eO * eO);
  };

  let bestLh = 1.35;
  let bestLa = 1.15;
  let bestErr = Number.POSITIVE_INFINITY;

  for (let lh = 0.4; lh <= 2.95; lh += 0.15) {
    for (let la = 0.4; la <= 2.95; la += 0.15) {
      const err = loss(lh, la);
      if (err < bestErr) {
        bestErr = err;
        bestLh = lh;
        bestLa = la;
      }
    }
  }

  for (const step of [0.03, 0.01]) {
    let improved = true;
    let iter = 0;
    while (improved && iter < 20) {
      improved = false;
      iter++;
      const cLh = bestLh;
      const cLa = bestLa;
      for (const dh of [-step, 0, step]) {
        for (const da of [-step, 0, step]) {
          if (dh === 0 && da === 0) continue;
          const nLh = clamp(cLh + dh, 0.3, 3.3);
          const nLa = clamp(cLa + da, 0.3, 3.3);
          const err = loss(nLh, nLa);
          if (err < bestErr - 1e-9) {
            bestErr = err;
            bestLh = nLh;
            bestLa = nLa;
            improved = true;
          }
        }
      }
    }
  }

  return {
    lambdaHome: round2(bestLh),
    lambdaAway: round2(bestLa),
    pHome: targetH,
    pDraw: targetD,
    pAway: targetA,
    pOver25: targetOver25,
  };
}

/**
 * Evaluates a candidate 2-score or 3-score Dutching group against ALL 3 Iron Rules:
 *   1. Net Dutching Odds >= 2.75
 *   2. Combined Hit Prob >= 32.0%
 *   3. EV >= +5.0%
 */
export function evaluateDutchingCluster(
  cells: ScoreMatrixCell[],
  dataConfidence: number = 82
): DutchingClusterEvaluation {
  const sorted = [...cells].sort((a, b) => b.probPct - a.probPct);
  const invSum = sorted.reduce((acc, c) => acc + 1 / Math.max(1.05, c.marketOdds), 0);
  const netDutchingOdds = round2(1 / (invSum || 1));
  const combinedHitProbPct = round1(sorted.reduce((acc, c) => acc + c.probPct, 0));
  const evPct = round1(((combinedHitProbPct / 100) * netDutchingOdds - 1) * 100);

  const baseLegs = sorted.map((c) => {
    const share = (1 / Math.max(1.05, c.marketOdds)) / (invSum || 1);
    return {
      score: c.score,
      probPct: c.probPct,
      odds: c.marketOdds,
      stakeSharePct: round1(share * 100),
    };
  });

  if (baseLegs.length > 0) {
    const shareSum = baseLegs.reduce((acc, s) => acc + s.stakeSharePct, 0);
    const diff = round1(100 - shareSum);
    baseLegs[0].stakeSharePct = round1(baseLegs[0].stakeSharePct + diff);
  }

  const stakes100 = computeDutchingStakesForBudget(baseLegs, 100);
  const stakes1000 = computeDutchingStakesForBudget(baseLegs, 1000);

  const scores: DutchingScoreLeg[] = baseLegs.map((leg, i) => ({
    score: leg.score,
    probPct: leg.probPct,
    odds: leg.odds,
    stakeSharePct: leg.stakeSharePct,
    stakeFor100Thb: stakes100[i].stakeThb,
    returnFor100Thb: stakes100[i].payoutThb,
    stakeFor1000Thb: stakes1000[i].stakeThb,
    returnFor1000Thb: stakes1000[i].payoutThb,
  }));

  const passesNetOdds = netDutchingOdds >= SUPER_MATCH_IRON_RULES.MIN_NET_DUTCHING_ODDS;
  const passesHitProb = combinedHitProbPct >= SUPER_MATCH_IRON_RULES.MIN_COMBINED_HIT_PROB_PCT;
  const passesEv = evPct >= SUPER_MATCH_IRON_RULES.MIN_EV_PCT;
  const passesAllIronRules = passesNetOdds && passesHitProb && passesEv;

  let maxGoalSpread = 0;
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const dist =
        Math.abs(sorted[i].homeGoals - sorted[j].homeGoals) +
        Math.abs(sorted[i].awayGoals - sorted[j].awayGoals);
      if (dist > maxGoalSpread) maxGoalSpread = dist;
    }
  }
  const hitProbComponent = clamp((combinedHitProbPct / 45) * 45, 0, 45);
  const cohesionComponent = clamp(25 - Math.max(0, maxGoalSpread - 2) * 5, 8, 25);
  const oddsBalanceComponent = clamp(15 - Math.max(0, netDutchingOdds - 4.2) * 3, 5, 15);
  const confidenceComponent = clamp((dataConfidence / 100) * 15, 5, 15);
  const stabilityScore = round1(
    hitProbComponent + cohesionComponent + oddsBalanceComponent + confidenceComponent
  );

  const compositeRankScore = round2(evPct * 1.4 + stabilityScore * 0.35 + (sorted.length === 3 ? 0.5 : 0));

  return {
    scores,
    scoreCount: (sorted.length === 2 ? 2 : 3) as 2 | 3,
    netDutchingOdds,
    combinedHitProbPct,
    evPct,
    passesNetOdds,
    passesHitProb,
    passesEv,
    passesAllIronRules,
    stabilityScore,
    compositeRankScore,
  };
}

/**
 * Analyzes a single fixture using Poisson + Dixon-Coles (0-0..4-4) and finds the
 * strongest 2-score or 3-score Dutching cluster against the 3 Iron Rules.
 */
export function analyzeSuperMatchCsCandidate(
  fixture: SuperMatchFixtureInput
): SuperMatchCandidateAnalysis {
  const solved = solveMarketLambdasFromOdds({
    homeOdds: fixture.homeOdds,
    drawOdds: fixture.drawOdds,
    awayOdds: fixture.awayOdds,
    over25Odds: fixture.over25Odds,
    under25Odds: fixture.under25Odds,
  });

  const marketGrid = computePoissonDixonColesGrid(solved.lambdaHome, solved.lambdaAway);
  const marketProbByScore = new Map(marketGrid.cells.map((c) => [c.score, c.prob]));

  const deltaH = clamp(Number(fixture.homeNewsDelta) || 0, -0.22, 0.22);
  const deltaA = clamp(Number(fixture.awayNewsDelta) || 0, -0.22, 0.22);
  const adjustedLambdaHome = round2(clamp(solved.lambdaHome + deltaH, 0.35, 3.4));
  const adjustedLambdaAway = round2(clamp(solved.lambdaAway + deltaA, 0.35, 3.4));

  const trueGrid = computePoissonDixonColesGrid(adjustedLambdaHome, adjustedLambdaAway);
  const csOddsInput = fixture.csOdds || {};

  const scoreMatrix: ScoreMatrixCell[] = trueGrid.cells
    .map((cell) => {
      const probPct = round2(cell.prob * 100);
      const fairOdds = round2(1 / Math.max(0.002, cell.prob));

      const rawGiven = Number(csOddsInput[cell.score]);
      const marketBaseProb = marketProbByScore.get(cell.score) || cell.prob;
      const derivedBookOdds = round2(clamp(1 / (marketBaseProb * 1.07), 4.2, 65.0));
      const marketOdds =
        Number.isFinite(rawGiven) && rawGiven >= 3.5 && rawGiven <= 80
          ? round2(rawGiven)
          : derivedBookOdds;

      const singleEvPct = round1((cell.prob * marketOdds - 1) * 100);
      return {
        homeGoals: cell.homeGoals,
        awayGoals: cell.awayGoals,
        score: cell.score,
        probPct,
        marketOdds,
        fairOdds,
        singleEvPct,
      };
    })
    .sort((a, b) => b.probPct - a.probPct);

  // Strictly take the Top 5 highest-probability Poisson + Dixon-Coles scorelines
  // and build all 2-score (10 combos) and 3-score (10 combos) Multi-Score Dutching clusters.
  const pool = scoreMatrix.slice(0, SUPER_MATCH_IRON_RULES.TOP_SCORE_POOL_SIZE);
  const candidates: DutchingClusterEvaluation[] = [];
  const dataConf = clamp(Number(fixture.dataConfidence) || 82, 40, 99);

  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      candidates.push(evaluateDutchingCluster([pool[i], pool[j]], dataConf));
    }
  }
  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      for (let k = j + 1; k < pool.length; k++) {
        candidates.push(evaluateDutchingCluster([pool[i], pool[j], pool[k]], dataConf));
      }
    }
  }

  const passingClusters = candidates
    .filter((c) => c.passesAllIronRules)
    .sort((a, b) => b.evPct - a.evPct || b.stabilityScore - a.stabilityScore);

  const fallbackClusters = [...candidates].sort((a, b) => {
    const aPassCount = Number(a.passesNetOdds) + Number(a.passesHitProb) + Number(a.passesEv);
    const bPassCount = Number(b.passesNetOdds) + Number(b.passesHitProb) + Number(b.passesEv);
    if (bPassCount !== aPassCount) return bPassCount - aPassCount;
    if (Number(b.passesHitProb) !== Number(a.passesHitProb)) {
      return Number(b.passesHitProb) - Number(a.passesHitProb);
    }
    if (b.combinedHitProbPct !== a.combinedHitProbPct && !a.passesHitProb && !b.passesHitProb) {
      return b.combinedHitProbPct - a.combinedHitProbPct;
    }
    return b.evPct - a.evPct || b.combinedHitProbPct - a.combinedHitProbPct;
  });

  const bestCluster = passingClusters[0] || fallbackClusters[0];
  const failReasonsThai: string[] = [];
  if (!bestCluster.passesNetOdds) {
    failReasonsThai.push(
      `Net Dutching Odds ${bestCluster.netDutchingOdds.toFixed(2)} < ${SUPER_MATCH_IRON_RULES.MIN_NET_DUTCHING_ODDS.toFixed(2)}`
    );
  }
  if (!bestCluster.passesHitProb) {
    failReasonsThai.push(
      `Combined Prob ${bestCluster.combinedHitProbPct.toFixed(1)}% < ${SUPER_MATCH_IRON_RULES.MIN_COMBINED_HIT_PROB_PCT.toFixed(1)}%`
    );
  }
  if (!bestCluster.passesEv) {
    failReasonsThai.push(
      `EV ${bestCluster.evPct >= 0 ? '+' : ''}${bestCluster.evPct.toFixed(1)}% < +${SUPER_MATCH_IRON_RULES.MIN_EV_PCT.toFixed(1)}%`
    );
  }

  return {
    fixture,
    marketLambdaHome: solved.lambdaHome,
    marketLambdaAway: solved.lambdaAway,
    adjustedLambdaHome,
    adjustedLambdaAway,
    marketImplied1X2: {
      homePct: round1(solved.pHome * 100),
      drawPct: round1(solved.pDraw * 100),
      awayPct: round1(solved.pAway * 100),
    },
    marketOver25Pct: round1(solved.pOver25 * 100),
    scoreMatrix,
    bestCluster,
    passesAllIronRules: bestCluster.passesAllIronRules,
    failReasonsThai,
  };
}

/**
 * Selects AT MOST ONE Super Match CS for the day across all evaluated major league fixtures.
 */
export function selectBestSuperMatchCs(params: {
  fixtures: SuperMatchFixtureInput[];
  dateBangkok: string;
  dateWindowThai?: string;
  retryAttempted?: boolean;
  generatedAtIso?: string;
  generatedAtThai?: string;
  sources?: Array<{ url: string; title?: string }>;
}): SuperMatchDailySelectionResult {
  const nowIso = params.generatedAtIso || new Date().toISOString();
  const nowThai =
    params.generatedAtThai ||
    new Date(nowIso).toLocaleString('th-TH', {
      timeZone: 'Asia/Bangkok',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

  const evaluated = (params.fixtures || []).map((f) => analyzeSuperMatchCsCandidate(f));

  if (evaluated.length === 0) {
    return {
      dateBangkok: params.dateBangkok,
      dateWindowThai: params.dateWindowThai,
      generatedAtIso: nowIso,
      generatedAtThai: nowThai,
      status: 'SEARCH_UNAVAILABLE',
      headlineThai: SUPER_MATCH_ZERO_FIXTURES_MESSAGE,
      scannedLeagueCount: 0,
      scannedFixtureCount: 0,
      qualifiedCount: 0,
      retryAttempted: Boolean(params.retryAttempted),
      superMatch: null,
      closestRunnerUp: null,
      allEvaluated: [],
      sources: params.sources || [],
      error: SUPER_MATCH_ZERO_FIXTURES_MESSAGE,
    };
  }

  const qualified = evaluated
    .filter((e) => e.passesAllIronRules)
    .sort(
      (a, b) =>
        b.bestCluster.evPct - a.bestCluster.evPct ||
        b.bestCluster.stabilityScore - a.bestCluster.stabilityScore ||
        b.bestCluster.combinedHitProbPct - a.bestCluster.combinedHitProbPct
    );

  const leaguesFound = new Set(evaluated.map((e) => e.fixture.league)).size;

  if (qualified.length > 0) {
    const winner = qualified[0];
    const runnerUp = qualified[1] || null;
    const homeLabel = winner.fixture.homeTeamThai
      ? `${winner.fixture.homeTeamThai} (${winner.fixture.homeTeam})`
      : winner.fixture.homeTeam;
    const awayLabel = winner.fixture.awayTeamThai
      ? `${winner.fixture.awayTeamThai} (${winner.fixture.awayTeam})`
      : winner.fixture.awayTeam;

    return {
      dateBangkok: params.dateBangkok,
      dateWindowThai: params.dateWindowThai,
      generatedAtIso: nowIso,
      generatedAtThai: nowThai,
      status: 'SUPER_MATCH_FOUND',
      headlineThai: `SUPER MATCH CS วันนี้: ${homeLabel} vs ${awayLabel}`,
      scannedLeagueCount: leaguesFound,
      scannedFixtureCount: evaluated.length,
      qualifiedCount: qualified.length,
      retryAttempted: Boolean(params.retryAttempted),
      superMatch: winner,
      closestRunnerUp: runnerUp,
      allEvaluated: evaluated.sort(
        (a, b) =>
          Number(b.passesAllIronRules) - Number(a.passesAllIronRules) ||
          b.bestCluster.evPct - a.bestCluster.evPct
      ),
      sources: params.sources || [],
    };
  }

  const rankFallback = (a: SuperMatchCandidateAnalysis, b: SuperMatchCandidateAnalysis) => {
    const aPass =
      Number(a.bestCluster.passesNetOdds) +
      Number(a.bestCluster.passesHitProb) +
      Number(a.bestCluster.passesEv);
    const bPass =
      Number(b.bestCluster.passesNetOdds) +
      Number(b.bestCluster.passesHitProb) +
      Number(b.bestCluster.passesEv);
    if (bPass !== aPass) return bPass - aPass;
    if (Number(b.bestCluster.passesHitProb) !== Number(a.bestCluster.passesHitProb)) {
      return Number(b.bestCluster.passesHitProb) - Number(a.bestCluster.passesHitProb);
    }
    return (
      b.bestCluster.evPct - a.bestCluster.evPct ||
      b.bestCluster.combinedHitProbPct - a.bestCluster.combinedHitProbPct
    );
  };

  const sortedFallback = [...evaluated].sort(rankFallback);
  const closest = sortedFallback[0] || null;

  return {
    dateBangkok: params.dateBangkok,
    dateWindowThai: params.dateWindowThai,
    generatedAtIso: nowIso,
    generatedAtThai: nowThai,
    status: 'NO_SUPER_MATCH',
    headlineThai: '🚫 NO SUPER MATCH TODAY (งดลงทุนเพื่อรักษาทุน)',
    scannedLeagueCount: leaguesFound,
    scannedFixtureCount: evaluated.length,
    qualifiedCount: 0,
    retryAttempted: Boolean(params.retryAttempted),
    superMatch: null,
    closestRunnerUp: closest,
    allEvaluated: sortedFallback,
    sources: params.sources || [],
  };
}

/**
 * Converts a winning SUPER_MATCH_FOUND result into a persisted CS History entry (100 THB unit stake).
 */
export function createSuperMatchHistoryEntry(
  result: SuperMatchDailySelectionResult
): SuperMatchHistoryEntry | null {
  if (result.status !== 'SUPER_MATCH_FOUND' || !result.superMatch) return null;
  const sm = result.superMatch;
  const f = sm.fixture;
  const c = sm.bestCluster;
  const slug = `${f.homeTeam}_${f.awayTeam}`.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 48);

  return {
    id: `cs-${result.dateBangkok}-${slug}`,
    dateBangkok: result.dateBangkok,
    createdAtIso: result.generatedAtIso,
    createdAtThai: result.generatedAtThai,
    league: f.league,
    kickoffThai: f.kickoffThai,
    kickoffIsoUtc: f.kickoffIsoUtc,
    homeTeam: f.homeTeam,
    awayTeam: f.awayTeam,
    homeTeamThai: f.homeTeamThai,
    awayTeamThai: f.awayTeamThai,
    scores: c.scores,
    netDutchingOdds: c.netDutchingOdds,
    combinedHitProbPct: c.combinedHitProbPct,
    evPct: c.evPct,
    stabilityScore: c.stabilityScore,
    unitStakeThb: SUPER_MATCH_IRON_RULES.DEFAULT_UNIT_STAKE_THB,
    status: 'PENDING',
    payoutThb: 0,
    netProfitThb: 0,
    newsSummaryThai: f.newsSummaryThai,
  };
}

/**
 * Grades a Super Match CS history entry against the actual 90-minute final scoreline.
 */
export function evaluateSuperMatchHistoryEntry(
  entry: SuperMatchHistoryEntry,
  actualHomeGoals: number,
  actualAwayGoals: number
): SuperMatchHistoryEntry {
  const actualScore = `${actualHomeGoals}-${actualAwayGoals}`;
  const unitStake = entry.unitStakeThb || SUPER_MATCH_IRON_RULES.DEFAULT_UNIT_STAKE_THB;
  const matched = entry.scores.find((leg) => leg.score === actualScore);

  if (matched) {
    const legStake =
      unitStake === 100
        ? matched.stakeFor100Thb
        : Math.round(unitStake * (matched.stakeSharePct / 100));
    const payoutThb = round2(legStake * matched.odds);
    const netProfitThb = round2(payoutThb - unitStake);
    return {
      ...entry,
      status: 'WON',
      actualHomeGoals,
      actualAwayGoals,
      actualScore,
      matchedScore: matched.score,
      payoutThb,
      netProfitThb,
      settledAtIso: new Date().toISOString(),
    };
  }

  return {
    ...entry,
    status: 'LOST',
    actualHomeGoals,
    actualAwayGoals,
    actualScore,
    matchedScore: undefined,
    payoutThb: 0,
    netProfitThb: -unitStake,
    settledAtIso: new Date().toISOString(),
  };
}

/**
 * Computes aggregate Win/Loss & ROI statistics strictly for Super Match CS history.
 */
export function computeSuperMatchHistoryStats(
  entries: SuperMatchHistoryEntry[]
): SuperMatchHistoryStats {
  const list = Array.isArray(entries) ? entries : [];
  const settled = list.filter((e) => e.status === 'WON' || e.status === 'LOST');
  const wins = settled.filter((e) => e.status === 'WON').length;
  const losses = settled.filter((e) => e.status === 'LOST').length;
  const pendingCount = list.length - settled.length;

  const totalStakedThb = round2(
    settled.reduce((acc, e) => acc + (e.unitStakeThb || SUPER_MATCH_IRON_RULES.DEFAULT_UNIT_STAKE_THB), 0)
  );
  const totalReturnThb = round2(settled.reduce((acc, e) => acc + (Number(e.payoutThb) || 0), 0));
  const netProfitThb = round2(totalReturnThb - totalStakedThb);
  const roiPct = totalStakedThb > 0 ? round1((netProfitThb / totalStakedThb) * 100) : 0;
  const winRatePct = settled.length > 0 ? round1((wins / settled.length) * 100) : 0;
  const avgNetOdds =
    list.length > 0 ? round2(list.reduce((acc, e) => acc + e.netDutchingOdds, 0) / list.length) : 0;
  const avgEvPct =
    list.length > 0 ? round1(list.reduce((acc, e) => acc + e.evPct, 0) / list.length) : 0;

  return {
    totalPicks: list.length,
    settledCount: settled.length,
    pendingCount,
    wins,
    losses,
    winRatePct,
    totalStakedThb,
    totalReturnThb,
    netProfitThb,
    roiPct,
    avgNetOdds,
    avgEvPct,
  };
}

/**
 * Formats the daily Auto Super Match CS report for Telegram (parse_mode: "HTML"),
 * showing the Auto-Dutching Stake 100 THB allocation clearly.
 */
export function formatSuperMatchCsTelegramMessage(result: SuperMatchDailySelectionResult): string {
  const esc = escapeTelegramHtml;

  if (result.status === 'SEARCH_UNAVAILABLE' || result.scannedFixtureCount === 0) {
    const lines: string[] = [
      `<b>${esc(SUPER_MATCH_ZERO_FIXTURES_MESSAGE)}</b>`,
      `━━━━━━━━━━━━━━━━━━━━`,
      `📅 ช่วงเวลาที่ค้นหา: <b>${esc(result.dateWindowThai || result.dateBangkok)}</b>`,
      `🔎 ผลจากแหล่งค้นหา: <b>0 คู่</b> (0 ลีกหลัก)${result.retryAttempted ? ' • ค้นหาซ้ำอัตโนมัติแล้ว 1 ครั้ง' : ''}`,
      `🏟️ ลีกหลักที่ตรวจสอบ: Premier League, La Liga, Bundesliga, Serie A, Ligue 1, Champions League`,
      ``,
      `💡 <i>หมายเหตุ: ระบบไม่แสดงสถานะ NO SUPER MATCH TODAY เนื่องจากยังไม่ได้รับข้อมูลโปรแกรมบอลจากแหล่งค้นหา กรุณากดปุ่มค้นหาใหม่อีกครั้งในอีก 1-2 นาทีครับ</i>`,
    ];
    return lines.join('\n');
  }

  if (result.status === 'NO_SUPER_MATCH' || !result.superMatch) {
    const lines: string[] = [
      `🚫 <b>NO SUPER MATCH TODAY (งดลงทุนเพื่อรักษาทุน)</b>`,
      `━━━━━━━━━━━━━━━━━━━━`,
      `📅 ประจำวันที่: <b>${esc(result.dateWindowThai || result.dateBangkok)}</b>`,
      `🔎 สแกนลีกหลักวันนี้: <b>${result.scannedFixtureCount} คู่</b> (${result.scannedLeagueCount} ลีกหลัก)`,
      `🛡️ คู่ที่ผ่านกฎเหล็ก 3 ข้อ: <b>0 คู่</b>`,
      ``,
      `📌 <b>เกณฑ์คัดกรองเหล็ก Super Match CS:</b>`,
      `  • Net Dutching Odds <b>≥ ${SUPER_MATCH_IRON_RULES.MIN_NET_DUTCHING_ODDS.toFixed(2)}</b>`,
      `  • Combined Hit Prob <b>≥ ${SUPER_MATCH_IRON_RULES.MIN_COMBINED_HIT_PROB_PCT.toFixed(1)}%</b>`,
      `  • Expected Value (EV) <b>≥ +${SUPER_MATCH_IRON_RULES.MIN_EV_PCT.toFixed(1)}%</b>`,
    ];

    if (result.closestRunnerUp) {
      const f = result.closestRunnerUp.fixture;
      const c = result.closestRunnerUp.bestCluster;
      const pair =
        f.homeTeamThai && f.awayTeamThai
          ? `${f.homeTeamThai} vs ${f.awayTeamThai}`
          : `${f.homeTeam} vs ${f.awayTeam}`;
      const scoreGroupLabel = c.scores.map((s) => s.score).join(', ');
      const runnerStakeLines = c.scores.map(
        (s) =>
          `    - <code>${esc(s.score)}</code> @<b>${s.odds.toFixed(2)}</b> (โอกาส ${s.probPct.toFixed(1)}%) → วาง <b>${s.stakeFor100Thb} ฿</b> (${s.stakeSharePct.toFixed(1)}%)`
      );
      lines.push(
        ``,
        `📉 <b>คู่ใกล้เคียงที่สุด (ไม่ผ่านเกณฑ์):</b>`,
        `  • ${esc(pair)} [${esc(f.league)}]`,
        `  • 🎯 <b>กลุ่มสกอร์:</b> <code>${esc(scoreGroupLabel)}</code> (${c.scoreCount} สกอร์ • แผนอ้างอิงงบ 100 ฿):`,
        ...runnerStakeLines,
        `  • Net Odds <code>${c.netDutchingOdds.toFixed(2)}</code> • Prob <code>${c.combinedHitProbPct.toFixed(1)}%</code> • EV <code>${c.evPct >= 0 ? '+' : ''}${c.evPct.toFixed(1)}%</code>`,
        `  • ตัดออกเพราะ: ${esc(result.closestRunnerUp.failReasonsThai.join(' | '))}`
      );
    }

    lines.push(
      ``,
      `💡 <i>ระบบงดลงทุนอัตโนมัติ (งบ 0 ฿) เพื่อรักษาทุนไว้รอคู่ที่คุ้มค่าจริงในวันถัดไปครับ</i>`
    );
    return lines.join('\n');
  }

  const sm = result.superMatch;
  const f = sm.fixture;
  const c = sm.bestCluster;
  const homeTitle = f.homeTeamThai ? `${f.homeTeamThai} (${f.homeTeam})` : f.homeTeam;
  const awayTitle = f.awayTeamThai ? `${f.awayTeamThai} (${f.awayTeam})` : f.awayTeam;
  const selectedScoreGroup = c.scores.map((s) => s.score).join(', ');

  const scoreLines = c.scores.map(
    (s, idx) =>
      `  ${idx + 1}) สกอร์ <code>${esc(s.score)}</code> @ <b>${s.odds.toFixed(2)}</b> • โอกาส <b>${s.probPct.toFixed(1)}%</b> • วาง <b>${s.stakeFor100Thb} ฿</b> (${s.stakeSharePct.toFixed(1)}%) → รับ <b>${s.returnFor100Thb.toFixed(0)} ฿</b>`
  );

  const lines: string[] = [
    `🏆 <b>SUPER MATCH CS • คัดเน้นวันละ 1 คู่</b>`,
    `✅ <b>ผ่านกฎเหล็กครบทั้ง 3 ข้อ (Poisson + Dixon-Coles)</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `⚽ <b>${esc(homeTitle)} vs ${esc(awayTitle)}</b>`,
    `🏟️ ลีก: <b>${esc(f.league)}</b> • ⏰ <b>${esc(f.kickoffThai)}</b>`,
    `📊 ตลาด 1X2: <code>${f.homeOdds.toFixed(2)} / ${f.drawOdds.toFixed(2)} / ${f.awayOdds.toFixed(2)}</code> • O/U 2.5: <code>${f.over25Odds.toFixed(2)} / ${f.under25Odds.toFixed(2)}</code>`,
    `📈 คาดการณ์ประตู (xG λ): เจ้าบ้าน <b>${sm.adjustedLambdaHome.toFixed(2)}</b> — ทีมเยือน <b>${sm.adjustedLambdaAway.toFixed(2)}</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `🎯 <b>กลุ่มสกอร์:</b> <code>${esc(selectedScoreGroup)}</code> (${c.scoreCount} สกอร์ • งบ 100 ฿):`,
    ...scoreLines,
    `━━━━━━━━━━━━━━━━━━━━`,
    `💎 <b>ผลลัพธ์กฎเหล็ก 3 ข้อ:</b>`,
    `  ✅ Net Dutching Odds: <b>${c.netDutchingOdds.toFixed(2)}</b> (≥ ${SUPER_MATCH_IRON_RULES.MIN_NET_DUTCHING_ODDS.toFixed(2)})`,
    `  ✅ Combined Hit Prob: <b>${c.combinedHitProbPct.toFixed(1)}%</b> (≥ ${SUPER_MATCH_IRON_RULES.MIN_COMBINED_HIT_PROB_PCT.toFixed(1)}%)`,
    `  ✅ Expected Value (EV): <b>+${c.evPct.toFixed(1)}%</b> (≥ +${SUPER_MATCH_IRON_RULES.MIN_EV_PCT.toFixed(1)}%)`,
  ];

  if (f.newsSummaryThai) {
    lines.push(``, `📰 <b>ข่าวความพร้อมล่าสุด:</b>`, esc(f.newsSummaryThai));
  }

  lines.push(
    ``,
    `🔎 <i>คัดเน้น 1 คู่ที่ดีที่สุดจาก ${result.scannedFixtureCount} คู่ลีกหลัก • อัปเดต ${esc(result.generatedAtThai)}</i>`
  );

  return lines.join('\n');
}

export function formatSuperMatchResultTelegramMessage(
  entry: SuperMatchHistoryEntry,
  stats: SuperMatchHistoryStats
): string {
  const esc = escapeTelegramHtml;
  const pair =
    entry.homeTeamThai && entry.awayTeamThai
      ? `${entry.homeTeamThai} vs ${entry.awayTeamThai}`
      : `${entry.homeTeam} vs ${entry.awayTeam}`;

  const statusHeader =
    entry.status === 'WON'
      ? `✅ <b>SUPER MATCH CS เข้าเป้า! (WIN +${entry.netProfitThb.toFixed(0)} ฿)</b>`
      : `❌ <b>SUPER MATCH CS พลาดเป้า (LOSS ${entry.netProfitThb.toFixed(0)} ฿)</b>`;

  return [
    statusHeader,
    `━━━━━━━━━━━━━━━━━━━━`,
    `⚽ <b>${esc(pair)}</b> [${esc(entry.league)}]`,
    `📅 วันที่: <b>${esc(entry.dateBangkok)}</b>`,
    `🏁 ผลบอลจริง 90 นาที: <code>${esc(entry.actualScore || '-')}</code>`,
    `🎯 สกอร์ Dutching ที่คัดไว้: <code>${esc(entry.scores.map((s) => s.score).join(' / '))}</code> (Net Odds ${entry.netDutchingOdds.toFixed(2)})`,
    `💰 งบหน่วย ${entry.unitStakeThb} ฿ → รับคืน <b>${entry.payoutThb.toFixed(0)} ฿</b> (สุทธิ <b>${entry.netProfitThb >= 0 ? '+' : ''}${entry.netProfitThb.toFixed(0)} ฿</b>)`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `📊 <b>สถิติสะสม Super Match CS:</b>`,
    `  • ชนะ <b>${stats.wins}</b> / แพ้ <b>${stats.losses}</b> (Win Rate <b>${stats.winRatePct.toFixed(1)}%</b>)`,
    `  • กำไรสุทธิ: <b>${stats.netProfitThb >= 0 ? '+' : ''}${stats.netProfitThb.toFixed(0)} ฿</b> • ROI: <b>${stats.roiPct >= 0 ? '+' : ''}${stats.roiPct.toFixed(1)}%</b>`,
  ].join('\n');
}

export function formatSuperMatchStatsTelegramMessage(entries: SuperMatchHistoryEntry[]): string {
  const esc = escapeTelegramHtml;
  const stats = computeSuperMatchHistoryStats(entries);

  if (stats.totalPicks === 0) {
    return [
      `📊 <b>สถิติย้อนหลัง Super Match CS</b>`,
      `━━━━━━━━━━━━━━━━━━━━`,
      `ยังไม่มีประวัติคู่ที่ผ่านกฎเหล็กในระบบครับ`,
      `พิมพ์ /supermatch เพื่อสแกนโปรแกรมลีกหลักวันนี้ได้เลย`,
    ].join('\n');
  }

  const recentLines = entries.slice(0, 6).map((e, i) => {
    const pair = e.homeTeamThai && e.awayTeamThai ? `${e.homeTeamThai} vs ${e.awayTeamThai}` : `${e.homeTeam} vs ${e.awayTeam}`;
    const icon = e.status === 'WON' ? '✅' : e.status === 'LOST' ? '❌' : '⏳';
    const scorePart = e.actualScore ? ` [ผล ${e.actualScore}]` : ' [รอผล]';
    const pnlPart =
      e.status === 'PENDING'
        ? ''
        : ` (${e.netProfitThb >= 0 ? '+' : ''}${e.netProfitThb.toFixed(0)} ฿)`;
    return `${i + 1}. ${icon} <b>${esc(pair)}</b> (${esc(e.scores.map((s) => s.score).join('/'))})${esc(scorePart)}${pnlPart}`;
  });

  return [
    `📊 <b>สถิติย้อนหลัง Super Match CS (หน่วยละ 100 ฿)</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `🏆 ชนะ / แพ้ / รอผล: <b>${stats.wins}W - ${stats.losses}L</b> (รอผล ${stats.pendingCount})`,
    `🎯 Win Rate: <b>${stats.winRatePct.toFixed(1)}%</b>`,
    `💰 กำไรสุทธิ: <b>${stats.netProfitThb >= 0 ? '+' : ''}${stats.netProfitThb.toFixed(0)} ฿</b> (ROI <b>${stats.roiPct >= 0 ? '+' : ''}${stats.roiPct.toFixed(1)}%</b>)`,
    `📈 เฉลี่ย Net Odds: <b>${stats.avgNetOdds.toFixed(2)}</b> • เฉลี่ย EV: <b>+${stats.avgEvPct.toFixed(1)}%</b>`,
    ``,
    `📋 <b>รายการล่าสุด:</b>`,
    ...recentLines,
  ].join('\n');
}
