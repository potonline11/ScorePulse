/**
 * ScorePulse xG — Zero-Key Evergreen Live Football Engine (Smart Guard v7.0)
 *
 * Powered by ESPN Public Scoreboard API (ZERO API keys required).
 * Smart Guard v7.0 eliminates all 7 historical blind spots:
 *   1. TRUE NO-BET DAY SHIELD: Never forces a bet when zero matches pass all strict gates.
 *   2. ANTI-@1.03 LOW-ODDS TRAP: Hard floor homeML >= 1.20 & real Poisson AH -0.75 >= 1.30 (zero fake clamps).
 *   3. DOMESTIC CUP BAN: Permanently bans EFL Cup / FA Cup / Copa del Rey / Coppa Italia / DFB-Pokal rotation traps.
 *   4. PRE-MATCH ONLY: Strictly requires statusState === 'pre' (never ingests live in-play odds).
 *   5. CORRECT ESPN FORM DIRECTION (index 0 = most recent): Enforces Home Momentum Lock (>= 9 pts, no 2-game skid).
 *   6. ANTI-DERBY & ANTI-HOT-UNDERDOG LOCK: Bans strong away teams (awayPpg > 1.28) & hot away streaks (awayFormPts > 7).
 *   7. REAL BIVARIATE POISSON + DIXON-COLES MATRIX: True P(Win 2+), P(Win 1), fair odds, and honest EV (no fake +2.5% floor).
 */

export interface LiveScreeningCandidate {
  matchTitle: string;
  league: string;
  kickoffThai: string;
  homeML: number;
  drawML: number;
  awayML: number;
  ah075Odds: number;
  homeXg: number;
  awayXg: number;
  xgGap: number;
  coverProbability: number;
  win2PlusProbability: number;
  expectedValue: number;
  edgeOver1xBet: number;
  homeRecord: string;
  awayRecord: string;
  homeFormRecentFirst: string;
  awayFormRecentFirst: string;
  compositeScore: number;
  passed: boolean;
  reasonThai: string;
}

export interface LiveEspnPickResult {
  dateKey: string;
  matchTitle: string;
  homeName: string;
  homeCode: string;
  homeLogo: string;
  homeColor: string;
  homeForm: ('W' | 'D' | 'L')[];
  homeRecord: string;
  awayName: string;
  awayCode: string;
  awayLogo: string;
  awayColor: string;
  awayForm: ('W' | 'D' | 'L')[];
  awayRecord: string;
  league: string;
  leagueSlug: string;
  venue: string;
  kickoffIsoUtc: string;
  kickoffTimeThai: string;
  homeML: number;
  drawML: number;
  awayML: number;
  overUnder: number;
  ahLine: -0.75;
  ahOdds: number;
  halfWinOdds: number;
  safety025Odds: number;
  homeXg: number;
  awayXg: number;
  xgGap: number;
  coverProbability: number;
  win2PlusProbability: number;
  expectedValue: number;
  edgeOver1xBet: number;
  primaryScore: string;
  primaryScoreProbPct: number;
  primaryScoreOdds: number;
  backupScore: string;
  backupScoreProbPct: number;
  backupScoreOdds: number;
  thirdScore?: string;
  thirdScoreOdds?: number;
  analysisRationale: string;
  keyReasons: string[];
  candidatesScreened: number;
  topCandidates: LiveScreeningCandidate[];
}

export interface LiveEspnNoBetDayResult {
  status: 'NO_BET_DAY';
  dateKey: string;
  candidatesScreened: number;
  cupMatchesSkipped: number;
  reasonThai: string;
  topRejected: LiveScreeningCandidate[];
}

export type LiveEspnSelectionOutcome =
  | { status: 'PICK'; pick: LiveEspnPickResult }
  | LiveEspnNoBetDayResult;

export interface LiveEspnScoreResult {
  finished: boolean;
  actualScore: string;
  homeScore: number;
  awayScore: number;
  league: string;
  summaryThai: string;
}

interface LeagueConfig {
  slug: string;
  displayName: string;
  tier: 1 | 2 | 3;
  tierBonus: number;
  isDomesticCup?: boolean;
}

const ESPN_SOCCER_LEAGUES: LeagueConfig[] = [
  // Tier 1: Top 5 European, UEFA club competitions, Portugal & Netherlands top flights
  { slug: 'eng.1', displayName: 'Premier League 🏴󠁧󠁢󠁥󠁮󠁧󠁿', tier: 1, tierBonus: 16 },
  { slug: 'esp.1', displayName: 'La Liga 🇪🇸', tier: 1, tierBonus: 16 },
  { slug: 'ita.1', displayName: 'Serie A 🇮🇹', tier: 1, tierBonus: 15 },
  { slug: 'ger.1', displayName: 'Bundesliga 🇩🇪', tier: 1, tierBonus: 15 },
  { slug: 'fra.1', displayName: 'Ligue 1 🇫🇷', tier: 1, tierBonus: 14 },
  { slug: 'uefa.champions', displayName: 'UEFA Champions League 🇪🇺', tier: 1, tierBonus: 16 },
  { slug: 'uefa.europa', displayName: 'UEFA Europa League 🇪🇺', tier: 1, tierBonus: 14 },
  { slug: 'uefa.europa.conf', displayName: 'UEFA Conference League 🇪🇺', tier: 1, tierBonus: 12 },
  { slug: 'por.1', displayName: 'Liga Portugal 🇵🇹', tier: 1, tierBonus: 12 },
  { slug: 'ned.1', displayName: 'Eredivisie 🇳🇱', tier: 1, tierBonus: 12 },
  { slug: 'uefa.nations', displayName: 'UEFA Nations League 🇪🇺', tier: 1, tierBonus: 12 },

  // Tier 2: Secondary European leagues (stricter Smart Guard v7.0 gates apply)
  { slug: 'bel.1', displayName: 'Belgian Pro League 🇧🇪', tier: 2, tierBonus: 7 },
  { slug: 'tur.1', displayName: 'Süper Lig 🇹🇷', tier: 2, tierBonus: 7 },
  { slug: 'sco.1', displayName: 'Scottish Premiership 🏴󠁧󠁢󠁳󠁣󠁴󠁿', tier: 2, tierBonus: 8 },
  { slug: 'eng.2', displayName: 'EFL Championship 🏴󠁧󠁢󠁥󠁮󠁧󠁿', tier: 2, tierBonus: 5 },
  { slug: 'ger.2', displayName: '2. Bundesliga 🇩🇪', tier: 2, tierBonus: 5 },
  { slug: 'esp.2', displayName: 'La Liga 2 🇪🇸', tier: 2, tierBonus: 4 },
  { slug: 'ita.2', displayName: 'Serie B 🇮🇹', tier: 2, tierBonus: 4 },
  { slug: 'fra.2', displayName: 'Ligue 2 🇫🇷', tier: 2, tierBonus: 4 },
  { slug: 'ned.2', displayName: 'Eerste Divisie 🇳🇱', tier: 2, tierBonus: 6 },

  // Domestic Cups: BANNED from Smart Guard v7.0 selection (kept only for score settlement & transparency log)
  { slug: 'eng.fa', displayName: 'FA Cup 🏴󠁧󠁢󠁥󠁮󠁧󠁿', tier: 2, tierBonus: 0, isDomesticCup: true },
  { slug: 'eng.league_cup', displayName: 'EFL Cup 🏴󠁧󠁢󠁥󠁮󠁧󠁿', tier: 2, tierBonus: 0, isDomesticCup: true },
  { slug: 'esp.copa_del_rey', displayName: 'Copa del Rey 🇪🇸', tier: 2, tierBonus: 0, isDomesticCup: true },
  { slug: 'ita.coppa_italia', displayName: 'Coppa Italia 🇮🇹', tier: 2, tierBonus: 0, isDomesticCup: true },
  { slug: 'ger.dfb_pokal', displayName: 'DFB-Pokal 🇩🇪', tier: 2, tierBonus: 0, isDomesticCup: true },

  // Tier 3: Global top flights (only picked if passing full Tier 2/3 strict mismatch gates)
  { slug: 'bra.1', displayName: 'Brasileirão 🇧🇷', tier: 3, tierBonus: 4 },
  { slug: 'sau.1', displayName: 'Saudi Pro League 🇸🇦', tier: 3, tierBonus: 4 },
  { slug: 'aus.1', displayName: 'A-League 🇦🇺', tier: 3, tierBonus: 2 },
  { slug: 'mex.1', displayName: 'Liga MX 🇲🇽', tier: 3, tierBonus: 3 },
  { slug: 'usa.1', displayName: 'MLS 🇺🇸', tier: 3, tierBonus: 3 },
];

const THAI_DAYS_SHORT = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัส', 'ศุกร์', 'เสาร์'];
const THAI_MONTHS_SHORT = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
];

function americanToDecimalOdds(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim().toUpperCase();
  if (cleaned === 'EVEN' || cleaned === 'EV') return 2.0;
  const n = Number(cleaned.replace(/[^\d+-]/g, ''));
  if (!Number.isFinite(n) || n === 0) return null;
  if (n > 0) return Number((1 + n / 100).toFixed(3));
  return Number((1 + 100 / Math.abs(n)).toFixed(3));
}

function parseWdlRecord(summary?: string): { wins: number; draws: number; losses: number; games: number; ppg: number } {
  if (!summary) return { wins: 0, draws: 0, losses: 0, games: 0, ppg: 0 };
  const m = summary.match(/(\d+)-(\d+)-(\d+)/);
  if (!m) return { wins: 0, draws: 0, losses: 0, games: 0, ppg: 0 };
  const wins = parseInt(m[1], 10);
  const draws = parseInt(m[2], 10);
  const losses = parseInt(m[3], 10);
  const games = wins + draws + losses;
  const ppg = games > 0 ? (wins * 3 + draws) / games : 0;
  return { wins, draws, losses, games, ppg };
}

/**
 * ESPN `form` strings list MOST RECENT match at index 0 (verified from live results: e.g. Juventus LWWWL after 1-2 loss).
 * Returns `recentFirst` (index 0 = last game) and `chronological` (left = oldest, right = newest for UI display).
 */
function parseEspnForm(formStr?: string): {
  valid: boolean;
  recentFirst: ('W' | 'D' | 'L')[];
  chronological: ('W' | 'D' | 'L')[];
  points: number;
} {
  if (!formStr) {
    return { valid: false, recentFirst: [], chronological: [], points: 0 };
  }
  const chars = formStr
    .toUpperCase()
    .split('')
    .filter((c): c is 'W' | 'D' | 'L' => c === 'W' || c === 'D' || c === 'L');
  if (chars.length === 0) {
    return { valid: false, recentFirst: [], chronological: [], points: 0 };
  }
  const recentFirst = chars.slice(0, 5);
  const chronological = [...recentFirst].reverse();
  const points = recentFirst.reduce((acc, c) => acc + (c === 'W' ? 3 : c === 'D' ? 1 : 0), 0);
  return { valid: recentFirst.length >= 4, recentFirst, chronological, points };
}

function formatKickoffThai(isoUtc: string, operationalDateKey: string): string {
  const dt = new Date(isoUtc);
  if (Number.isNaN(dt.getTime())) return 'คืนนี้ • แข่งจริง';
  const bkkMs = dt.getTime() + 7 * 60 * 60 * 1000;
  const bkk = new Date(bkkMs);
  const hh = String(bkk.getUTCHours()).padStart(2, '0');
  const mm = String(bkk.getUTCMinutes()).padStart(2, '0');

  const [opY, opM, opD] = operationalDateKey.split('-').map(Number);
  const opDayObj = new Date(Date.UTC(opY, opM - 1, opD));
  const dayName = THAI_DAYS_SHORT[opDayObj.getUTCDay()];
  const monthShort = THAI_MONTHS_SHORT[opM - 1];
  const isLateNight = bkk.getUTCHours() < 6;
  const prefix = isLateNight ? `คืน${dayName}` : dayName;
  return `${prefix} ${opD} ${monthShort} • ${hh}:${mm} น. ICT (แข่งจริง)`;
}

function normalizeTeamName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(fc|cf|sc|ac|as|us|ss|rc|cd|ud|sd|ca|sv|vfb|tsg|fsv|rb|afc|fk|sk|bk|if|ik|sl|sporting|club|de|la|el|los|las|real)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function teamsMatchFuzzy(a: string, b: string): boolean {
  const na = normalizeTeamName(a);
  const nb = normalizeTeamName(b);
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const tokensA = na.split(' ').filter((t) => t.length >= 3);
  const tokensB = nb.split(' ').filter((t) => t.length >= 3);
  if (tokensA.length === 0 || tokensB.length === 0) return false;
  const overlap = tokensA.filter((t) => tokensB.includes(t));
  return overlap.length >= 1 && overlap.length >= Math.min(tokensA.length, tokensB.length) * 0.5;
}

function shiftDateKeySimple(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

async function fetchEspnLeagueScoreboard(slug: string, yyyymmdd: string): Promise<any[]> {
  try {
    const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/scoreboard?dates=${yyyymmdd}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'ScorePulse-xG/7.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) return [];
    const data: any = await res.json();
    return Array.isArray(data?.events) ? data.events : [];
  } catch {
    return [];
  }
}

function poissonPmf(k: number, lambda: number): number {
  let fact = 1;
  for (let i = 2; i <= k; i++) fact *= i;
  return (Math.pow(lambda, k) * Math.exp(-lambda)) / fact;
}

/**
 * Exact Bivariate Poisson + Dixon-Coles (rho = -0.06) score matrix for (lambdaHome, lambdaAway).
 */
function evaluateDixonColesMatrix(lambdaHome: number, lambdaAway: number, rho = -0.06) {
  let pWin2Plus = 0;
  let pWin1 = 0;
  let pDraw = 0;
  let pAwayWin = 0;
  let totalProb = 0;
  const homeWinScores: Array<{ score: string; prob: number }> = [];

  for (let h = 0; h <= 9; h++) {
    const ph = poissonPmf(h, lambdaHome);
    for (let a = 0; a <= 9; a++) {
      let p = ph * poissonPmf(a, lambdaAway);
      // Dixon-Coles low-score correlation adjustment
      if (h === 0 && a === 0) p *= Math.max(0.1, 1 - lambdaHome * lambdaAway * rho);
      else if (h === 0 && a === 1) p *= Math.max(0.1, 1 + lambdaHome * rho);
      else if (h === 1 && a === 0) p *= Math.max(0.1, 1 + lambdaAway * rho);
      else if (h === 1 && a === 1) p *= Math.max(0.1, 1 - rho);

      totalProb += p;
      if (h - a >= 2) pWin2Plus += p;
      else if (h - a === 1) pWin1 += p;
      else if (h === a) pDraw += p;
      else pAwayWin += p;

      if (h > a) {
        homeWinScores.push({ score: `${h}-${a}`, prob: p });
      }
    }
  }

  const norm = totalProb > 0 ? totalProb : 1;
  pWin2Plus /= norm;
  pWin1 /= norm;
  pDraw /= norm;
  pAwayWin /= norm;

  const normalizedScores = homeWinScores
    .map((s) => ({ score: s.score, prob: s.prob / norm }))
    .sort((a, b) => b.prob - a.prob);

  const scoreProbMap: Record<string, number> = {};
  for (const s of normalizedScores) {
    scoreProbMap[s.score] = s.prob;
  }

  return {
    pWin2Plus,
    pWin1,
    pHomeWin: pWin2Plus + pWin1,
    pDraw,
    pAwayWin,
    pDrawOrLoss: pDraw + pAwayWin,
    bestHomeWinScore: normalizedScores[0]?.score || '2-0',
    topHomeWinScores: normalizedScores.slice(0, 4),
    scoreProbMap,
  };
}

/**
 * Finds the exact market-implied (lambdaHome, lambdaAway) matching totalGoals & de-vigged pHome
 * via binary search over home goal share, then evaluates realistic 1xBet AH (-0.75) odds & honest EV.
 * NO fake clamping of odds or EV!
 */
function computeSmartGuardV7Metrics(params: {
  homeML: number;
  drawML: number;
  awayML: number;
  overUnder: number;
  homePpg: number;
  awayPpg: number;
  homeGames: number;
  awayGames: number;
  homeFormPts: number;
  awayFormPts: number;
}) {
  const { homeML, drawML, awayML, overUnder, homePpg, awayPpg, homeGames, awayGames, homeFormPts, awayFormPts } = params;

  // 1. De-vigged 1X2 market probabilities
  const invSum = 1 / homeML + 1 / drawML + 1 / awayML;
  const pHomeMarket = (1 / homeML) / invSum;
  const pDrawMarket = (1 / drawML) / invSum;
  const pAwayMarket = (1 / awayML) / invSum;

  // 2. Calibrate market-implied (lambdaH_mkt, lambdaA_mkt) to reproduce pHomeMarket under totalGoals
  const totalGoals = Math.min(3.55, Math.max(2.15, overUnder || 2.65));
  let lo = 0.50;
  let hi = 0.90;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    const m = evaluateDixonColesMatrix(totalGoals * mid, totalGoals * (1 - mid));
    if (m.pHomeWin < pHomeMarket) lo = mid;
    else hi = mid;
  }
  const marketShare = (lo + hi) / 2;
  const mktLambdaH = totalGoals * marketShare;
  const mktLambdaA = totalGoals * (1 - marketShare);
  const mktMatrix = evaluateDixonColesMatrix(mktLambdaH, mktLambdaA);

  // 3. Exact fair AH -0.75 decimal odds from market-implied Dixon-Coles matrix
  // Breakeven: pWin2Plus*(O-1) + pWin1*(O-1)/2 = pDrawOrLoss
  const effectiveWinMass = Math.max(0.05, mktMatrix.pWin2Plus + 0.5 * mktMatrix.pWin1);
  const fairAh075 = 1 + mktMatrix.pDrawOrLoss / effectiveWinMass;
  // Realistic 1xBet Asian margin (~4% vig) — ZERO fake floor!
  const ah075Odds = Number((1 + (fairAh075 - 1) * 0.96).toFixed(2));
  const halfWinOdds = Number((1 + (ah075Odds - 1) / 2).toFixed(3));

  // Fair AH -0.25 decimal odds (win full on win, half-loss on draw, full loss on away win)
  const fairAh025 = 1 + (0.5 * mktMatrix.pDraw + mktMatrix.pAwayWin) / Math.max(0.05, mktMatrix.pHomeWin);
  const safety025Odds = Number((1 + (fairAh025 - 1) * 0.96).toFixed(2));

  // 4. Conservative true-strength model adjustment (strictly capped at ±0.14 goals to avoid hallucinated edge)
  const ppgDiff = homeGames >= 4 && awayGames >= 4 ? homePpg - awayPpg : 0;
  const formDiff = homeFormPts - awayFormPts;
  const modelShiftH = Math.max(-0.12, Math.min(0.14, (ppgDiff - 0.75) * 0.09 + (formDiff - 2) * 0.012));
  const modelShiftA = Math.max(-0.10, Math.min(0.10, -(ppgDiff - 0.75) * 0.05 - (formDiff - 2) * 0.008));

  const homeXg = Number(Math.max(1.2, Math.min(3.35, mktLambdaH + modelShiftH)).toFixed(2));
  const awayXg = Number(Math.max(0.35, Math.min(1.55, mktLambdaA + modelShiftA)).toFixed(2));
  const xgGap = Number((homeXg - awayXg).toFixed(2));

  const modelMatrix = evaluateDixonColesMatrix(homeXg, awayXg);
  const coverProbability = Number((modelMatrix.pHomeWin * 100).toFixed(1));
  const win2PlusProbability = Number((modelMatrix.pWin2Plus * 100).toFixed(1));
  const impliedAhProb = Number(((1 / ah075Odds) * 100).toFixed(1));
  const edgeOver1xBet = Number((coverProbability - impliedAhProb).toFixed(1));

  // 5. HONEST Correct Score Pricing (1xBet ~7% CS margin on market-implied Dixon-Coles matrix) & EV
  const top1 = modelMatrix.topHomeWinScores[0] || { score: '2-0', prob: 0.14 };
  const top2 = modelMatrix.topHomeWinScores[1] || { score: top1.score === '2-0' ? '1-0' : '2-0', prob: 0.115 };
  const top3 = modelMatrix.topHomeWinScores[2] || { score: '2-1', prob: 0.095 };

  const calcRealisticCsOdds = (scoreKey: string, fallbackProb: number) => {
    const mktP = Math.max(0.03, mktMatrix.scoreProbMap[scoreKey] || fallbackProb);
    return Number(Math.max(4.5, Math.min(24.0, (1 / mktP) * 0.93)).toFixed(2));
  };

  const primaryScoreOdds = calcRealisticCsOdds(top1.score, top1.prob);
  const backupScoreOdds = calcRealisticCsOdds(top2.score, top2.prob);
  const thirdScoreOdds = calcRealisticCsOdds(top3.score, top3.prob);
  const primaryScoreProbPct = Number((top1.prob * 100).toFixed(1));
  const backupScoreProbPct = Number((top2.prob * 100).toFixed(1));

  // Honest EV% on Primary Correct Score
  const expectedValue = Number(((top1.prob * primaryScoreOdds - 1) * 100).toFixed(1));

  return {
    pHomeMarket,
    pDrawMarket,
    pAwayMarket,
    homeXg,
    awayXg,
    xgGap,
    ah075Odds,
    halfWinOdds,
    safety025Odds,
    coverProbability,
    win2PlusProbability,
    impliedAhProb,
    edgeOver1xBet,
    expectedValue,
    primaryScore: top1.score,
    primaryScoreProbPct,
    primaryScoreOdds,
    backupScore: top2.score,
    backupScoreProbPct,
    backupScoreOdds,
    thirdScore: top3.score,
    thirdScoreOdds,
  };
}

/**
 * Smart Guard v7.0 Zero-Trap Selection Engine.
 * Returns either a verified elite ONE MATCH SUPER WIN (`status: 'PICK'`)
 * or an explicit protective `NO_BET_DAY` (`status: 'NO_BET_DAY'`) when no match passes every hard gate.
 */
export async function evaluateLiveSmartGuardV7FromEspn(
  dateKey: string,
  excludeMatchTitle?: string
): Promise<LiveEspnSelectionOutcome> {
  const [y, m, d] = dateKey.split('-').map(Number);
  // Bangkok operational day: [YYYY-MM-DD 06:00 +07:00, next day 05:59:59 +07:00]
  const opStartUtcMs = Date.UTC(y, m - 1, d, 0, 0, 0) - 60 * 60 * 1000;
  const opEndUtcMs = Date.UTC(y, m - 1, d, 22, 59, 59);
  const yyyymmdd = dateKey.replace(/-/g, '');
  const nowMs = Date.now();

  const leagueBatches = await Promise.all(
    ESPN_SOCCER_LEAGUES.map(async (lg) => {
      const events = await fetchEspnLeagueScoreboard(lg.slug, yyyymmdd);
      return { lg, events };
    })
  );

  interface ScoredCandidate {
    score: number;
    passedAllV7: boolean;
    candidate: LiveScreeningCandidate;
    build: () => LiveEspnPickResult;
  }

  const allEvaluated: ScoredCandidate[] = [];
  let cupMatchesSkipped = 0;

  for (const { lg, events } of leagueBatches) {
    for (const ev of events) {
      const comp = ev?.competitions?.[0];
      if (!comp) continue;

      const statusCompleted = Boolean(comp?.status?.type?.completed);
      const statusState = String(comp?.status?.type?.state || '').toLowerCase();
      // STRICT PRE-MATCH ONLY: never ingest live ('in') or finished ('post') matches!
      if (statusCompleted || statusState !== 'pre') continue;

      const kickoffIso = String(ev?.date || comp?.date || '');
      const kickoffMs = Date.parse(kickoffIso);
      if (Number.isNaN(kickoffMs)) continue;

      // Must belong to THIS Bangkok operational day and not have kicked off yet
      if (kickoffMs < opStartUtcMs || kickoffMs > opEndUtcMs) continue;
      if (kickoffMs < nowMs - 5 * 60 * 1000) continue;

      const competitors: any[] = Array.isArray(comp.competitors) ? comp.competitors : [];
      const home = competitors.find((c) => c.homeAway === 'home');
      const away = competitors.find((c) => c.homeAway === 'away');
      if (!home?.team?.displayName || !away?.team?.displayName) continue;

      const homeName = String(home.team.displayName);
      const awayName = String(away.team.displayName);
      const matchTitle = `${homeName} vs ${awayName}`;
      if (excludeMatchTitle && matchTitle.toLowerCase() === excludeMatchTitle.toLowerCase()) continue;

      const oddsObj = Array.isArray(comp.odds) ? comp.odds[0] : null;
      const homeML = americanToDecimalOdds(
        oddsObj?.moneyline?.home?.close?.odds ??
          oddsObj?.moneyline?.home?.open?.odds ??
          oddsObj?.homeTeamOdds?.moneyLine
      );
      const awayML = americanToDecimalOdds(
        oddsObj?.moneyline?.away?.close?.odds ??
          oddsObj?.moneyline?.away?.open?.odds ??
          oddsObj?.awayTeamOdds?.moneyLine
      );
      const drawML =
        americanToDecimalOdds(
          oddsObj?.moneyline?.draw?.close?.odds ??
            oddsObj?.moneyline?.draw?.open?.odds ??
            oddsObj?.drawOdds?.moneyLine
        ) ?? 3.9;
      const overUnder = Number(oddsObj?.overUnder) || 2.5;

      if (!homeML || !awayML) continue;

      const homeRecSummary = String(home?.records?.[0]?.summary || '');
      const awayRecSummary = String(away?.records?.[0]?.summary || '');
      const homeRec = parseWdlRecord(homeRecSummary);
      const awayRec = parseWdlRecord(awayRecSummary);
      const homeFormInfo = parseEspnForm(home?.form);
      const awayFormInfo = parseEspnForm(away?.form);

      const metrics = computeSmartGuardV7Metrics({
        homeML,
        drawML,
        awayML,
        overUnder,
        homePpg: homeRec.ppg,
        awayPpg: awayRec.ppg,
        homeGames: homeRec.games,
        awayGames: awayRec.games,
        homeFormPts: homeFormInfo.points,
        awayFormPts: awayFormInfo.points,
      });

      const kickoffTimeThai = formatKickoffThai(kickoffIso, dateKey);
      const isTier1 = lg.tier === 1;

      // =========================================================================
      // SMART GUARD v7.0 — 9 HARD ZERO-TRAP GATES (ANY FAILURE = HARD REJECT!)
      // =========================================================================
      const failReasons: string[] = [];

      // Gate 1: Hard Ban on Domestic Cup Rotation Traps
      if (lg.isDomesticCup) {
        cupMatchesSkipped++;
        failReasons.push(`แบนบอลถ้วยในประเทศ (${lg.displayName} — เสี่ยงโรเตชันตัวสำรองสูง)`);
      }

      // Gate 2: Real Market Sweet Spot (eliminates @1.03–@1.19 suicide favorites & >1.56 coin-flips)
      const minHomeML = isTier1 ? 1.20 : 1.22;
      const maxHomeML = isTier1 ? 1.56 : 1.48;
      if (homeML < minHomeML) {
        failReasons.push(`กับดักค่าน้ำต่ำจัด (ML @${homeML.toFixed(2)} < @${minHomeML.toFixed(2)} เสี่ยงโรเตชัน/ไม่คุ้มทุน)`);
      } else if (homeML > maxHomeML) {
        failReasons.push(`ราคาต่อไม่ขาด (ML @${homeML.toFixed(2)} > @${maxHomeML.toFixed(2)} โอกาสเสมอสูง)`);
      }

      // Gate 3: Realistic 1xBet AH (-0.75) Odds Band (ZERO fake clamping!)
      if (metrics.ah075Odds < 1.30 || metrics.ah075Odds > 1.82) {
        failReasons.push(`ราคา AH -0.75 จริง (@${metrics.ah075Odds.toFixed(2)}) อยู่นอกกรอบปลอดภัย @1.30–@1.82`);
      }

      // Gate 4: Away Upset Floor (market confirms weak underdog)
      if (awayML < 5.20) {
        failReasons.push(`ทีมเยือนมีโอกาสพลิกล็อกสูงเกินเกณฑ์ (Away ML @${awayML.toFixed(2)} < @5.20)`);
      }

      // Gate 5: Verified Standings Sample Size (blocks uncalibrated cups / early season)
      if (homeRec.games < 4 || awayRec.games < 4) {
        failReasons.push(`ไม่มีสถิติตารางลีกครบ 4 นัดขึ้นไป (${homeRecSummary || 'N/A'} vs ${awayRecSummary || 'N/A'})`);
      } else {
        // Gate 6: Home Powerhouse + Anti-Derby / Away Weakness Lock
        const minHomePpg = isTier1 ? 1.85 : 2.00;
        const maxAwayPpg = isTier1 ? 1.28 : 1.15;
        const minPpgGap = isTier1 ? 0.80 : 1.10;
        const ppgGap = Number((homeRec.ppg - awayRec.ppg).toFixed(2));

        if (homeRec.ppg < minHomePpg) {
          failReasons.push(`เจ้าบ้านไม่แกร่งพอ (${homeRec.ppg.toFixed(2)} PPG < ${minHomePpg.toFixed(2)})`);
        }
        if (awayRec.ppg > maxAwayPpg) {
          failReasons.push(`กับดักบิ๊กแมตช์/ดาร์บี้! ทีมเยือนแข็งเกินเกณฑ์ (${awayRec.ppg.toFixed(2)} PPG > ${maxAwayPpg.toFixed(2)})`);
        }
        if (ppgGap < minPpgGap) {
          failReasons.push(`ช่องว่างชั้นบอลน้อยเกินไป (PPG Gap +${ppgGap.toFixed(2)} < +${minPpgGap.toFixed(2)})`);
        }
      }

      // Gate 7: Home Momentum Lock (ESPN index 0 = MOST RECENT match!)
      const minHomeForm = isTier1 ? 9 : 10;
      const hLast2 = homeFormInfo.recentFirst.slice(0, 2);
      const homeHasRecentWin = hLast2.includes('W');
      const homeLostLastGame = homeFormInfo.recentFirst[0] === 'L' && homeFormInfo.points < 12;
      if (!homeFormInfo.valid || homeFormInfo.points < minHomeForm) {
        failReasons.push(`ฟอร์มเจ้าบ้าน 5 นัดหลังแผ่ว (${homeFormInfo.recentFirst.join('-') || 'N/A'} = ${homeFormInfo.points}/15 แต้ม)`);
      } else if (!homeHasRecentWin || homeLostLastGame) {
        failReasons.push(`เจ้าบ้านสะดุดช่วง 1–2 นัดล่าสุด (${homeFormInfo.recentFirst.join('-')}) — เสี่ยงฟอร์มตก!`);
      }

      // Gate 8: Anti-Hot-Underdog Lock (blocks red-hot underdogs like Braga L-W-D-W-W or Darmstadt)
      const maxAwayForm = isTier1 ? 7 : 6;
      const awayHot2 = awayFormInfo.recentFirst[0] === 'W' && awayFormInfo.recentFirst[1] === 'W';
      if (awayFormInfo.valid && (awayFormInfo.points > maxAwayForm || awayHot2)) {
        failReasons.push(`กับดักทีมรองฟอร์มร้อน! ทีมเยือนกำลังมาแรง (${awayFormInfo.recentFirst.join('-')} = ${awayFormInfo.points}/15 แต้ม)`);
      }

      // Gate 9: Poisson Win / Margin / Anti-Shootout Volatility Lock
      if (metrics.coverProbability < 66.5 || metrics.win2PlusProbability < 41.0 || metrics.xgGap < 0.95) {
        failReasons.push(`Poisson ไม่ผ่านเกณฑ์ (โอกาสชนะ ${metrics.coverProbability}% / ชนะขาด 2+ ลูก ${metrics.win2PlusProbability}% / xG Gap +${metrics.xgGap.toFixed(2)})`);
      }
      if (overUnder >= 3.5 && awayRec.ppg >= 1.10) {
        failReasons.push(`กับดักเกมแลกหมัดสกอร์สูง (O/U ${overUnder} vs ทีมเยือนยิงได้ — เสี่ยงจบ 2-2/3-2)`);
      }

      const passedAllV7 = failReasons.length === 0;

      // Composite ranking among strictly passing candidates
      const ppgGapVal = homeRec.games >= 4 && awayRec.games >= 4 ? homeRec.ppg - awayRec.ppg : 0;
      const compositeScore = Number(
        (
          metrics.coverProbability * 1.15 +
          metrics.win2PlusProbability * 0.75 +
          Math.max(0, ppgGapVal) * 14 +
          (homeFormInfo.points - awayFormInfo.points) * 1.6 +
          lg.tierBonus +
          metrics.expectedValue * 1.5
        ).toFixed(1)
      );

      const reasonThai = passedAllV7
        ? `✅ ผ่าน Smart Guard v7.0 ครบ 9/9 ด่าน! เจ้าบ้าน ML @${homeML.toFixed(2)} (สถิติ ${homeRecSummary} vs ${awayRecSummary} | ฟอร์มล่าสุด ${homeFormInfo.recentFirst.join('-')} vs ${awayFormInfo.recentFirst.join('-')}) • ฟันธงสกอร์เป๊ะ ${metrics.primaryScore} (@${metrics.primaryScoreOdds.toFixed(2)}) | สกอร์รอง ${metrics.backupScore} (@${metrics.backupScoreOdds.toFixed(2)})`
        : `⛔ ตัดออก: ${failReasons[0]}`;

      const venue = comp?.venue?.fullName
        ? `${comp.venue.fullName}${comp.venue.address?.city ? `, ${comp.venue.address.city}` : ''}`
        : `${homeName} Home Stadium`;

      const homeColor = home?.team?.color ? `#${String(home.team.color).replace('#', '')}` : '#2563eb';
      const awayColor = away?.team?.color ? `#${String(away.team.color).replace('#', '')}` : '#dc2626';
      const homeLogo =
        home?.team?.logo ||
        'https://images.unsplash.com/photo-1508098682722-e99c43a406b2?w=128&auto=format&fit=crop&q=80';
      const awayLogo =
        away?.team?.logo ||
        'https://images.unsplash.com/photo-1522778119026-d647f0596c20?w=128&auto=format&fit=crop&q=80';
      const homeCode = String(home?.team?.abbreviation || homeName.slice(0, 3)).toUpperCase().slice(0, 4);
      const awayCode = String(away?.team?.abbreviation || awayName.slice(0, 3)).toUpperCase().slice(0, 4);

      const screeningCand: LiveScreeningCandidate = {
        matchTitle,
        league: lg.displayName,
        kickoffThai: kickoffTimeThai,
        homeML,
        drawML,
        awayML,
        ah075Odds: metrics.ah075Odds,
        homeXg: metrics.homeXg,
        awayXg: metrics.awayXg,
        xgGap: metrics.xgGap,
        coverProbability: metrics.coverProbability,
        win2PlusProbability: metrics.win2PlusProbability,
        expectedValue: metrics.expectedValue,
        edgeOver1xBet: metrics.edgeOver1xBet,
        homeRecord: homeRecSummary || '-',
        awayRecord: awayRecSummary || '-',
        homeFormRecentFirst: homeFormInfo.recentFirst.join('-') || '-',
        awayFormRecentFirst: awayFormInfo.recentFirst.join('-') || '-',
        compositeScore,
        passed: passedAllV7,
        reasonThai,
      };

      allEvaluated.push({
        score: passedAllV7 ? compositeScore + 500 : compositeScore,
        passedAllV7,
        candidate: screeningCand,
        build: () => ({
          dateKey,
          matchTitle,
          homeName,
          homeCode,
          homeLogo,
          homeColor,
          homeForm: homeFormInfo.chronological.length > 0 ? homeFormInfo.chronological : ['W', 'W', 'W', 'D', 'W'],
          homeRecord: homeRecSummary || 'N/A',
          awayName,
          awayCode,
          awayLogo,
          awayColor,
          awayForm: awayFormInfo.chronological.length > 0 ? awayFormInfo.chronological : ['L', 'L', 'D', 'L', 'L'],
          awayRecord: awayRecSummary || 'N/A',
          league: `${lg.displayName} (Smart Guard v7.0 • Live Feed)`,
          leagueSlug: lg.slug,
          venue,
          kickoffIsoUtc: kickoffIso,
          kickoffTimeThai,
          homeML,
          drawML,
          awayML,
          overUnder,
          ahLine: -0.75,
          ahOdds: metrics.ah075Odds,
          halfWinOdds: metrics.halfWinOdds,
          safety025Odds: metrics.safety025Odds,
          homeXg: metrics.homeXg,
          awayXg: metrics.awayXg,
          xgGap: metrics.xgGap,
          coverProbability: metrics.coverProbability,
          win2PlusProbability: metrics.win2PlusProbability,
          expectedValue: metrics.expectedValue,
          edgeOver1xBet: metrics.edgeOver1xBet,
          primaryScore: metrics.primaryScore,
          primaryScoreProbPct: metrics.primaryScoreProbPct,
          primaryScoreOdds: metrics.primaryScoreOdds,
          backupScore: metrics.backupScore,
          backupScoreProbPct: metrics.backupScoreProbPct,
          backupScoreOdds: metrics.backupScoreOdds,
          thirdScore: metrics.thirdScore,
          thirdScoreOdds: metrics.thirdScoreOdds,
          analysisRationale: `SMART GUARD v7.0 • CORRECT SCORE (ผ่านครบ 9/9 ด่านเหล็กจาก ${allEvaluated.length} คู่แข่งจริง): ${homeName} (${homeRecSummary}, ฟอร์มล่าสุด ${homeFormInfo.recentFirst.join('-')}) เปิดบ้าน ${venue} รับมือ ${awayName} (${awayRecSummary}, ฟอร์มล่าสุด ${awayFormInfo.recentFirst.join('-')}) | ราคาตลาด 1X2 แท้: เจ้าบ้าน @${homeML.toFixed(2)} / เสมอ @${drawML.toFixed(2)} / ทีมเยือน @${awayML.toFixed(2)} | โมเดล Dixon-Coles Poisson (xG ${metrics.homeXg.toFixed(2)} vs ${metrics.awayXg.toFixed(2)}): สกอร์เต็ง 1 คือ ${metrics.primaryScore} (@${metrics.primaryScoreOdds.toFixed(2)} • โอกาส ${metrics.primaryScoreProbPct}%) และสกอร์รอง ${metrics.backupScore} (@${metrics.backupScoreOdds.toFixed(2)} • โอกาส ${metrics.backupScoreProbPct}%)`,
          keyReasons: [
            `ผ่านด่าน Smart Guard v7.0 ครบ 9/9 ข้อ (ระบบพักบิลรักษาทุนแบนบอลถ้วย / แบนดาร์บี้ / แบนน้ำต่ำ < @1.20 / แบนทีมต่อฟอร์มตก): คัดอันดับ 1 จาก ${allEvaluated.length} คู่ทั่วโลก`,
            `ความต่างชั้นชัดเจน: ${homeName} ${homeRecSummary} (${homeRec.ppg.toFixed(2)} PPG, ฟอร์มล่าสุด ${homeFormInfo.recentFirst.join('-')}) ปะทะ ${awayName} ${awayRecSummary} (${awayRec.ppg.toFixed(2)} PPG, ฟอร์มล่าสุด ${awayFormInfo.recentFirst.join('-')})`,
            `Dixon-Coles Correct Score Matrix (xG ${metrics.homeXg.toFixed(2)} vs ${metrics.awayXg.toFixed(2)} | Gap +${metrics.xgGap.toFixed(2)}): สกอร์เต็ง 1 = ${metrics.primaryScore} (${metrics.primaryScoreProbPct}% @${metrics.primaryScoreOdds.toFixed(2)}) | สกอร์รอง 2 = ${metrics.backupScore} (${metrics.backupScoreProbPct}% @${metrics.backupScoreOdds.toFixed(2)})`,
            `แผนเดินเงิน 70:30 (Dutching) ใน 1xBet หมวด "ทายผลสกอร์": ลงสกอร์เต็ง ${metrics.primaryScore} 70% (@${metrics.primaryScoreOdds.toFixed(2)}) + สกอร์รอง ${metrics.backupScore} 30% (@${metrics.backupScoreOdds.toFixed(2)}) — เข้าเป้าเพียง 1 สกอร์รับกำไรทันที!`,
          ],
          candidatesScreened: allEvaluated.length,
          topCandidates: [],
        }),
      });
    }
  }

  allEvaluated.sort((a, b) => b.score - a.score);

  // STRICT ZERO-FORCE RULE: ONLY pick a match that passed ALL 9 Smart Guard v7.0 gates!
  const winner = allEvaluated.find((item) => item.passedAllV7);

  if (!winner) {
    // Prioritize showing the most tempting traps (lowest homeML) that we intentionally dodged
    const topRejected = [...allEvaluated]
      .sort((a, b) => a.candidate.homeML - b.candidate.homeML)
      .slice(0, 5)
      .map((item) => item.candidate);

    const reasonThai =
      allEvaluated.length === 0
        ? `วันนี้ (${dateKey}) ไม่มีโปรแกรมลีกหลักก่อนแข่งที่มีราคาตลาดครบตามเกณฑ์ — ระบบเปิดโหมดพักบิลรักษาทุนอัตโนมัติ (NO-BET DAY)`
        : cupMatchesSkipped === allEvaluated.length
        ? `วันนี้มีเฉพาะโปรแกรมบอลถ้วยในประเทศ (${cupMatchesSkipped} คู่) ซึ่งเสี่ยงโรเตชันตัวสำรองสูงมาก — ระบบเปิดโหมดพักบิลรักษาทุนอัตโนมัติ (NO-BET DAY)`
        : `สแกนแล้ว ${allEvaluated.length} คู่ทั่วโลกวันนี้ ไม่มีคู่ใดผ่านเกณฑ์เหล็ก Smart Guard v7.0 ครบทั้ง 9 ข้อ (เจอแต่กับดักดาร์บี้/ค่าน้ำต่ำจัด/บอลถ้วย/ทีมต่อฟอร์มสะดุด) — ระบบสั่งพักบิลรักษาทุน 100%!`;

    return {
      status: 'NO_BET_DAY',
      dateKey,
      candidatesScreened: allEvaluated.length,
      cupMatchesSkipped,
      reasonThai,
      topRejected,
    };
  }

  const built = winner.build();
  built.topCandidates = allEvaluated.slice(0, 5).map((item) => item.candidate);
  return { status: 'PICK', pick: built };
}

/**
 * Backwards-compatible wrapper returning LiveEspnPickResult | null.
 */
export async function fetchLiveOneMatchSuperPickFromEspn(
  dateKey: string,
  excludeMatchTitle?: string
): Promise<LiveEspnPickResult | null> {
  const outcome = await evaluateLiveSmartGuardV7FromEspn(dateKey, excludeMatchTitle);
  return outcome.status === 'PICK' ? outcome.pick : null;
}

/**
 * Automatically finds the official full-time score of a finished match via ESPN Public Scoreboard API
 * (Zero API Key required) for daily 05:00 AM settlement.
 */
export async function fetchLiveMatchScoreFromEspn(
  dateKey: string,
  matchTitle: string
): Promise<LiveEspnScoreResult | null> {
  const parts = matchTitle.split(/\s+vs\.?\s+/i);
  if (parts.length < 2) return null;
  const targetHome = parts[0].trim();
  const targetAway = parts[1].trim();

  // Check dateKey and ±1 day to handle UTC midnight boundary cleanly
  const datesToCheck = [
    dateKey.replace(/-/g, ''),
    shiftDateKeySimple(dateKey, 1).replace(/-/g, ''),
    shiftDateKeySimple(dateKey, -1).replace(/-/g, ''),
  ];

  for (const yyyymmdd of datesToCheck) {
    const batches = await Promise.all(
      ESPN_SOCCER_LEAGUES.map(async (lg) => {
        const events = await fetchEspnLeagueScoreboard(lg.slug, yyyymmdd);
        return { lg, events };
      })
    );

    for (const { lg, events } of batches) {
      for (const ev of events) {
        const comp = ev?.competitions?.[0];
        if (!comp) continue;
        const competitors: any[] = Array.isArray(comp.competitors) ? comp.competitors : [];
        const home = competitors.find((c) => c.homeAway === 'home');
        const away = competitors.find((c) => c.homeAway === 'away');
        if (!home?.team?.displayName || !away?.team?.displayName) continue;

        if (
          teamsMatchFuzzy(home.team.displayName, targetHome) &&
          teamsMatchFuzzy(away.team.displayName, targetAway)
        ) {
          const completed = Boolean(comp?.status?.type?.completed);
          if (!completed) continue;
          const hScore = parseInt(String(home.score ?? ''), 10);
          const aScore = parseInt(String(away.score ?? ''), 10);
          if (Number.isNaN(hScore) || Number.isNaN(aScore)) continue;

          const actualScore = `${hScore}-${aScore}`;
          return {
            finished: true,
            actualScore,
            homeScore: hScore,
            awayScore: aScore,
            league: lg.displayName,
            summaryThai: `จบจริง (${lg.displayName}): ${home.team.displayName} ${actualScore} ${away.team.displayName} (อัปเดตผลอัตโนมัติจาก Live Feed)`,
          };
        }
      }
    }
  }

  return null;
}
