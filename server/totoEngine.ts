/**
 * ScorePulse xG — Zero-Key Live 1xBet TOTO Slate Loader (ESPN Public Scoreboard API)
 *
 * Scans upcoming pre-match fixtures across major European & UEFA leagues (ZERO API key required)
 * to assemble an authentic 15-match (TOTO-15), 14-match (TOTO Football), or 12-match (1xTOTO Free)
 * pool with real 1X2 market odds, W-D-L records, and recent 5-match form.
 */

import {
  TotoMode,
  TOTO_MODE_CONFIGS,
  TotoRawMatchInput,
  TotoAnalyzedMatch,
  analyzeTotoMatch,
} from '../src/utils/totoMath.js';

interface TotoLeagueSpec {
  slug: string;
  name: string;
  priority: number;
}

const TOTO_LEAGUES: TotoLeagueSpec[] = [
  { slug: 'eng.1', name: 'Premier League', priority: 10 },
  { slug: 'esp.1', name: 'La Liga', priority: 10 },
  { slug: 'ita.1', name: 'Serie A', priority: 10 },
  { slug: 'ger.1', name: 'Bundesliga', priority: 10 },
  { slug: 'fra.1', name: 'Ligue 1', priority: 9 },
  { slug: 'uefa.champions', name: 'Champions League', priority: 10 },
  { slug: 'uefa.europa', name: 'Europa League', priority: 9 },
  { slug: 'uefa.europa.conf', name: 'Conference League', priority: 8 },
  { slug: 'por.1', name: 'Liga Portugal', priority: 8 },
  { slug: 'ned.1', name: 'Eredivisie', priority: 8 },
  { slug: 'eng.2', name: 'Championship', priority: 7 },
  { slug: 'ger.2', name: '2. Bundesliga', priority: 7 },
  { slug: 'esp.2', name: 'La Liga 2', priority: 6 },
  { slug: 'ita.2', name: 'Serie B', priority: 6 },
  { slug: 'fra.2', name: 'Ligue 2', priority: 6 },
  { slug: 'ned.2', name: 'Eerste Divisie', priority: 6 },
  { slug: 'bel.1', name: 'Belgian Pro League', priority: 7 },
  { slug: 'tur.1', name: 'Süper Lig', priority: 7 },
  { slug: 'sco.1', name: 'Scottish Premiership', priority: 7 },
  { slug: 'eng.league_cup', name: 'EFL Cup', priority: 5 },
  { slug: 'ita.coppa_italia', name: 'Coppa Italia', priority: 5 },
  { slug: 'esp.copa_del_rey', name: 'Copa del Rey', priority: 5 },
  { slug: 'aus.1', name: 'A-League', priority: 4 },
];

const THAI_MONTHS_SHORT = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
];

function americanToDecimal(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim().toUpperCase();
  if (cleaned === 'EVEN' || cleaned === 'EV') return 2.0;
  const n = Number(cleaned.replace(/[^\d+-]/g, ''));
  if (!Number.isFinite(n) || n === 0) return null;
  if (n > 0) return Number((1 + n / 100).toFixed(2));
  return Number((1 + 100 / Math.abs(n)).toFixed(2));
}

function formatBkkKickoffShort(isoUtc: string): string {
  const dt = new Date(isoUtc);
  if (Number.isNaN(dt.getTime())) return 'รอเวลาแข่ง';
  const bkk = new Date(dt.getTime() + 7 * 60 * 60 * 1000);
  const d = bkk.getUTCDate();
  const m = THAI_MONTHS_SHORT[bkk.getUTCMonth()];
  const hh = String(bkk.getUTCHours()).padStart(2, '0');
  const mm = String(bkk.getUTCMinutes()).padStart(2, '0');
  return `${d} ${m} • ${hh}:${mm}`;
}

function getUpcomingDateStringsBkk(daysAhead: number): string[] {
  const nowBkk = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const res: string[] = [];
  for (let i = 0; i < daysAhead; i++) {
    const d = new Date(Date.UTC(nowBkk.getUTCFullYear(), nowBkk.getUTCMonth(), nowBkk.getUTCDate() + i));
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    res.push(`${y}${m}${day}`);
  }
  return res;
}

async function fetchLeagueEvents(slug: string, yyyymmdd: string): Promise<any[]> {
  try {
    const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/scoreboard?dates=${yyyymmdd}`;
    const r = await fetch(url, {
      headers: { 'User-Agent': 'ScorePulse-TOTO/1.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(6000),
    });
    if (!r.ok) return [];
    const data: any = await r.json();
    return Array.isArray(data?.events) ? data.events : [];
  } catch {
    return [];
  }
}

export interface LiveTotoSlateResponse {
  mode: TotoMode;
  drawLabel: string;
  syncedAtBkk: string;
  totalFixturesScanned: number;
  matches: TotoAnalyzedMatch[];
}

// Lightweight 3-minute in-memory cache per mode to keep ESPN requests fast & polite
const slateCache: Record<string, { ts: number; data: LiveTotoSlateResponse }> = {};

export async function fetchLiveTotoSlate(mode: TotoMode = 'TOTO_15', forceRefresh = false): Promise<LiveTotoSlateResponse> {
  const cfg = TOTO_MODE_CONFIGS[mode] || TOTO_MODE_CONFIGS.TOTO_15;
  const cached = slateCache[mode];
  if (!forceRefresh && cached && Date.now() - cached.ts < 3 * 60 * 1000) {
    return cached.data;
  }

  // Scan next 6 days so even quiet midweeks assemble a full 15-match real pre-match coupon
  const dateStrings = getUpcomingDateStringsBkk(6);
  const nowMs = Date.now();
  const seenEventIds = new Set<string>();

  interface CandidateFixture extends TotoRawMatchInput {
    priority: number;
    kickoffMs: number;
    dayBucket: string;
  }

  const allCandidates: CandidateFixture[] = [];

  // Fetch in day-batches sequentially until we have plenty of high-quality fixtures (>= 28)
  for (const yyyymmdd of dateStrings) {
    const batches = await Promise.all(
      TOTO_LEAGUES.map(async (lg) => {
        const events = await fetchLeagueEvents(lg.slug, yyyymmdd);
        return { lg, events };
      })
    );

    for (const { lg, events } of batches) {
      for (const ev of events) {
        const evId = String(ev?.id || '');
        if (!evId || seenEventIds.has(evId)) continue;

        const comp = ev?.competitions?.[0];
        if (!comp) continue;

        const state = String(comp?.status?.type?.state || '').toLowerCase();
        const completed = Boolean(comp?.status?.type?.completed);
        if (completed || state !== 'pre') continue;

        const kickoffIso = String(ev?.date || comp?.date || '');
        const kickoffMs = Date.parse(kickoffIso);
        if (Number.isNaN(kickoffMs) || kickoffMs < nowMs + 10 * 60 * 1000) continue;

        const competitors: any[] = Array.isArray(comp.competitors) ? comp.competitors : [];
        const home = competitors.find((c) => c.homeAway === 'home');
        const away = competitors.find((c) => c.homeAway === 'away');
        if (!home?.team?.displayName || !away?.team?.displayName) continue;

        const oddsObj = Array.isArray(comp.odds) ? comp.odds[0] : null;
        const homeML = americanToDecimal(
          oddsObj?.moneyline?.home?.close?.odds ??
            oddsObj?.moneyline?.home?.open?.odds ??
            oddsObj?.homeTeamOdds?.moneyLine
        );
        const awayML = americanToDecimal(
          oddsObj?.moneyline?.away?.close?.odds ??
            oddsObj?.moneyline?.away?.open?.odds ??
            oddsObj?.awayTeamOdds?.moneyLine
        );
        const drawML =
          americanToDecimal(
            oddsObj?.moneyline?.draw?.close?.odds ??
              oddsObj?.moneyline?.draw?.open?.odds ??
              oddsObj?.drawOdds?.moneyLine
          ) ?? 3.45;

        if (!homeML || !awayML) continue;
        // Skip extreme lopsided @1.01 exhibitions that rarely appear in TOTO pools
        if (homeML < 1.12 || awayML < 1.12) continue;

        seenEventIds.add(evId);
        allCandidates.push({
          id: `toto-espn-${evId}`,
          index: 0,
          league: lg.name,
          leagueSlug: lg.slug,
          kickoffIsoUtc: kickoffIso,
          kickoffThai: formatBkkKickoffShort(kickoffIso),
          homeTeam: String(home.team.displayName),
          awayTeam: String(away.team.displayName),
          homeCode: String(home.team.abbreviation || '').slice(0, 4).toUpperCase(),
          awayCode: String(away.team.abbreviation || '').slice(0, 4).toUpperCase(),
          homeRecord: String(home?.records?.[0]?.summary || ''),
          awayRecord: String(away?.records?.[0]?.summary || ''),
          homeFormRecentFirst: String(home?.form || ''),
          awayFormRecentFirst: String(away?.form || ''),
          homeML,
          drawML,
          awayML,
          overUnder: Number(oddsObj?.overUnder) || 2.5,
          isLiveSynced: true,
          priority: lg.priority,
          kickoffMs,
          dayBucket: yyyymmdd,
        });
      }
    }

    // Stop early once we have >= 30 strong fixtures across upcoming matchdays
    if (allCandidates.length >= 30) break;
  }

  // Prefer the earliest matchday window with rich league quality: sort by (kickoff day, priority desc, kickoffMs asc)
  allCandidates.sort((a, b) => {
    // Group matches within 36 hours into the same TOTO draw window, prioritizing Tier 1 leagues first
    const dayDiff = Math.floor((a.kickoffMs - nowMs) / (36 * 3600 * 1000)) - Math.floor((b.kickoffMs - nowMs) / (36 * 3600 * 1000));
    if (dayDiff !== 0) return dayDiff;
    if (b.priority !== a.priority) return b.priority - a.priority;
    return a.kickoffMs - b.kickoffMs;
  });

  const selectedRaw = allCandidates
    .slice(0, cfg.matchCount)
    .sort((a, b) => a.kickoffMs - b.kickoffMs)
    .map((m, idx) => ({
      ...m,
      index: idx + 1,
    }));

  const analyzed = selectedRaw.map((m) => analyzeTotoMatch(m));

  const nowBkk = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const syncedAtBkk = `${String(nowBkk.getUTCHours()).padStart(2, '0')}:${String(nowBkk.getUTCMinutes()).padStart(2, '0')} น. ICT`;

  const firstKick = analyzed[0]?.kickoffThai || 'รอบล่าสุด';
  const lastKick = analyzed[analyzed.length - 1]?.kickoffThai || '';
  const drawLabel =
    analyzed.length > 0
      ? `รอบสด Live Pool (${firstKick.split('•')[0].trim()} – ${lastKick.split('•')[0].trim()})`
      : 'รอบล่าสุด (กรอกคู่เองได้)';

  const response: LiveTotoSlateResponse = {
    mode,
    drawLabel,
    syncedAtBkk,
    totalFixturesScanned: allCandidates.length,
    matches: analyzed,
  };

  slateCache[mode] = { ts: Date.now(), data: response };
  return response;
}
