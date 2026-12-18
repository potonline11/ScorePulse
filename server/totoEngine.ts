/**
 * ScorePulse xG — 1xBet TOTO Live Engine, Active Draw Sync & Schedule Dispatcher
 *
 * Capabilities:
 *   1. Live Weekend & Major League ESPN Pool Loader (ZERO API key required)
 *   2. Thai/English Fuzzy Team Matcher -> enriches real 1xBet TOTO coupons with sharp DraftKings 1X2 odds, W-D-L records & 5-match form
 *   3. Persistent Active 1xBet Coupon Store (.toto-active-coupon.json) pre-seeded with real 1xBet TOTO Football Draw № 1170 (Pairs 1–6 verified from user screenshots + Weekend Top-5 pairs 7–14 ready to swap/scan)
 *   4. Automated Telegram Notification Scheduler (06:30 ICT) synced with the active 1xBet Draw!
 */

import fs from 'fs';
import path from 'path';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import {
  TotoMode,
  TotoStrategy,
  TotoOutcome,
  TotoSelectionMap,
  ReducedSystemPlan,
  TOTO_MODE_CONFIGS,
  TotoRawMatchInput,
  TotoAnalyzedMatch,
  TotoHistoryEntry,
  TotoHistoryMatchSnapshot,
  TotoHistorySetSnapshot,
  analyzeTotoSlate,
  buildReducedSystemPlan,
  computeTicketDistribution,
  evaluateTotoHistoryEntry,
  escapeTelegramHtml,
  optimizeTotoTicket,
  formatOutcomeCode,
  formatTotoTicketText,
  formatTotoResultReportText,
  formatTotoMatchPairLabel,
  getSyncedValuePickOutcome,
  normalizeTotoClubPair,
  sortOutcomesCanonical,
} from '../src/utils/totoMath.js';
import {
  getBangkokServerTime,
  loadTelegramConfig,
  saveTelegramConfig,
  sendTelegramMessage,
  RUNTIME_DATA_DIR,
} from './dailyEngine.js';

interface TotoLeagueSpec {
  slug: string;
  name: string;
  priority: number;
}

const TOTO_LEAGUES: TotoLeagueSpec[] = [
  { slug: 'eng.1', name: 'Premier League', priority: 10 },
  { slug: 'ger.1', name: 'Bundesliga', priority: 10 },
  { slug: 'esp.1', name: 'La Liga', priority: 10 },
  { slug: 'ita.1', name: 'Serie A', priority: 10 },
  { slug: 'fra.1', name: 'Ligue 1', priority: 9 },
  { slug: 'uefa.champions', name: 'Champions League', priority: 10 },
  { slug: 'uefa.europa', name: 'Europa League', priority: 9 },
  { slug: 'uefa.europa.conf', name: 'Conference League', priority: 8 },
  { slug: 'eng.2', name: 'Championship', priority: 8 },
  { slug: 'ned.1', name: 'Eredivisie', priority: 8 },
  { slug: 'por.1', name: 'Liga Portugal', priority: 8 },
  { slug: 'ger.2', name: '2. Bundesliga', priority: 7 },
  { slug: 'esp.2', name: 'La Liga 2', priority: 6 },
  { slug: 'ita.2', name: 'Serie B', priority: 6 },
  { slug: 'bel.1', name: 'Belgian Pro League', priority: 7 },
  { slug: 'tur.1', name: 'Süper Lig', priority: 7 },
  { slug: 'sco.1', name: 'Scottish Premiership', priority: 7 },
  { slug: 'eng.3', name: 'EFL League One', priority: 5 },
  { slug: 'eng.4', name: 'EFL League Two', priority: 5 },
  { slug: 'esp.copa_del_rey', name: 'Copa del Rey', priority: 5 },
  { slug: 'eng.league_cup', name: 'EFL Cup', priority: 5 },
  { slug: 'uefa.wchampions', name: "UEFA Women's CL", priority: 5 },
  { slug: 'rsa.1', name: 'South Africa PSL', priority: 5 },
  { slug: 'jpn.1', name: 'J1 League', priority: 5 },
];

const THAI_MONTHS_SHORT = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
];

// Thai club name -> canonical English search tokens (covers 1xBet Thai app spelling)
const THAI_TO_EN_CLUBS: Array<[string, string]> = [
  ['ซันเดอร์แลนด์', 'sunderland'],
  ['คริสตัลพาเลซ', 'crystal palace'],
  ['คริสตัล พาเลซ', 'crystal palace'],
  ['นอตทิงแฮมฟอเรสต์', 'nottingham forest'],
  ['นอตติงแฮม', 'nottingham forest'],
  ['เอฟเวอร์ตัน', 'everton'],
  ['ไฟร์บวร์ก', 'freiburg'],
  ['ชตุทท์การ์ท', 'stuttgart'],
  ['สตุ๊ตการ์ท', 'stuttgart'],
  ['ชัลเคอ', 'schalke'],
  ['กลัดบัค', 'monchengladbach'],
  ['มึนเช่นกลัดบัค', 'monchengladbach'],
  ['บาเลนเซีย', 'valencia'],
  ['อัสปัญญ็อล', 'espanyol'],
  ['เอสปันญ่อล', 'espanyol'],
  ['โอซาซูนา', 'osasuna'],
  ['บียาร์เรอัล', 'villarreal'],
  ['เบรนท์ฟอร์ด', 'brentford'],
  ['นิวคาสเซิล', 'newcastle'],
  ['นิวคาสเซิ่ล', 'newcastle'],
  ['บอร์นมัธ', 'bournemouth'],
  ['โคเวนทรี', 'coventry'],
  ['ลีดส์', 'leeds'],
  ['ฟูแล่ม', 'fulham'],
  ['ฟูแลม', 'fulham'],
  ['แมนเชสเตอร์ ซิตี้', 'manchester city'],
  ['แมนซิตี้', 'manchester city'],
  ['ฮัลล์', 'hull'],
  ['ลิเวอร์พูล', 'liverpool'],
  ['ท็อตแนม', 'tottenham'],
  ['สเปอร์ส', 'tottenham'],
  ['ไบรท์ตัน', 'brighton'],
  ['อิปสวิช', 'ipswich'],
  ['อาร์เซนอล', 'arsenal'],
  ['อาร์เซน่อล', 'arsenal'],
  ['แมนเชสเตอร์ ยูไนเต็ด', 'manchester united'],
  ['แมนยู', 'manchester united'],
  ['เชลซี', 'chelsea'],
  ['แอสตัน วิลล่า', 'aston villa'],
  ['แอสตันวิลล่า', 'aston villa'],
  ['เลเวอร์คูเซ่น', 'leverkusen'],
  ['แฟรงก์เฟิร์ต', 'frankfurt'],
  ['เอาก์สบวร์ก', 'augsburg'],
  ['ไมนซ์', 'mainz'],
  ['โคโลญจน์', 'cologne'],
  ['ฮัมบูร์ก', 'hamburg'],
  ['ไลป์ซิก', 'leipzig'],
  ['ดอร์ทมุนด์', 'dortmund'],
  ['ยูเนี่ยน เบอร์ลิน', 'union berlin'],
  ['ฮอฟเฟนไฮม์', 'hoffenheim'],
  ['เซบีย่า', 'sevilla'],
  ['เซบีญา', 'sevilla'],
  ['บาร์เซโลนา', 'barcelona'],
  ['บาร์เซโลน่า', 'barcelona'],
  ['โซเซียดาด', 'sociedad'],
  ['ราโย', 'rayo vallecano'],
  ['มาลาก้า', 'malaga'],
  ['เซลต้า', 'celta'],
  ['แอตเลติโก มาดริด', 'atletico madrid'],
  ['อลาเบส', 'alaves'],
  ['เอลเช่', 'elche'],
  ['เกตาเฟ่', 'getafe'],
  ['เฆตาเฟ', 'getafe'],
  ['เลบันเต้', 'levante'],
  ['เลบันเต', 'levante'],
  ['เรอัล มาดริด', 'real madrid'],
  ['แอธเลติก บิลเบา', 'athletic club'],
  ['บิลเบา', 'athletic club'],
  ['เบติส', 'betis'],
  ['ซาสซูโอโล่', 'sassuolo'],
  ['ปาร์มา', 'parma'],
  ['ปาร์ม่า', 'parma'],
  ['เอซี มิลาน', 'ac milan'],
  ['มิลาน', 'ac milan'],
  ['โคโม', 'como'],
  ['โรม่า', 'roma'],
  ['โรมา', 'roma'],
  ['ยูเวนตุส', 'juventus'],
  ['ฟิออเรนติน่า', 'fiorentina'],
  ['ฟิออเรนตินา', 'fiorentina'],
  ['ฟีออเรนตีนา', 'fiorentina'],
  ['โบโลญญา', 'bologna'],
  ['โบโลญญ่า', 'bologna'],
  ['โตริโน่', 'torino'],
  ['โตริโน', 'torino'],
  ['กายารี่', 'cagliari'],
  ['กายารี', 'cagliari'],
  ['เวเนเซีย', 'venezia'],
  ['มอนซ่า', 'monza'],
  ['เจนัว', 'genoa'],
  ['อูดิเนเซ่', 'udinese'],
  ['อูดีเนเซกัลโช', 'udinese'],
  ['อตาลันต้า', 'atalanta'],
  ['อตาลันตา', 'atalanta'],
  ['นาโปลี', 'napoli'],
  ['อินเตอร์', 'inter'],
  ['ลาซิโอ', 'lazio'],
  ['เบอร์มิงแฮม', 'birmingham'],
  ['เวสต์แฮม', 'west ham'],
  ['บริสตอล', 'bristol'],
  ['คาร์ดิฟฟ์', 'cardiff'],
  ['มิลล์วอลล์', 'millwall'],
  ['สวอนซี', 'swansea'],
  ['วัตฟอร์ด', 'watford'],
  ['เบิร์นลี่ย์', 'burnley'],
  ['สโต๊ค', 'stoke'],
  ['ดาร์บี้', 'derby'],
  ['มิดเดิลสโบรช์', 'middlesbrough'],
  ['นอริช', 'norwich'],
  ['วูล์ฟแฮมป์ตัน', 'wolverhampton'],
  ['วูล์ฟส์', 'wolverhampton'],
  ['เซาแธมป์ตัน', 'southampton'],
  ['แบล็คเบิร์น', 'blackburn'],
  ['เร็กซ์แฮม', 'wrexham'],
  ['คิวพีอาร์', 'queens park rangers'],
  ['เฟเยนูร์ด', 'feyenoord'],
  ['ทเวนเต้', 'twente'],
  ['อาแจ็กซ์', 'ajax'],
  ['พีเอสวี', 'psv'],
  ['อูเทร็คท์', 'utrecht'],
  ['ฮีเรนวีน', 'heerenveen'],
  ['คัมบูร์', 'cambuur'],
  ['โกรนิงเก้น', 'groningen'],
  ['เซนต์ เมียร์เรน', 'st mirren'],
  ['ฟัลเคิร์ก', 'falkirk'],
  ['เบนฟิก้า', 'benfica'],
  ['ปอร์โต้', 'porto'],
  ['สปอร์ติ้ง', 'sporting'],
  ['กาลาตาซาราย', 'galatasaray'],
  ['เฟเนร์บาห์เช่', 'fenerbahce'],
  ['เบซิคตัส', 'besiktas'],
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
      signal: AbortSignal.timeout(6500),
    });
    if (!r.ok) return [];
    const data: any = await r.json();
    return Array.isArray(data?.events) ? data.events : [];
  } catch {
    return [];
  }
}

export interface EspnPoolFixture extends TotoRawMatchInput {
  priority: number;
  kickoffMs: number;
  dayBucket: string;
}

let poolCache: { ts: number; fixtures: EspnPoolFixture[] } | null = null;

/**
 * Fetches all upcoming pre-match fixtures over the next 7 days across major European leagues.
 * Cached for 5 minutes so picker searches, screenshot enrichment, and slate builds are near-instant.
 */
export async function fetchEspnFixturePool(forceRefresh = false): Promise<EspnPoolFixture[]> {
  if (!forceRefresh && poolCache && Date.now() - poolCache.ts < 5 * 60 * 1000) {
    return poolCache.fixtures;
  }

  const dateStrings = getUpcomingDateStringsBkk(7);
  const nowMs = Date.now();
  const seenEventIds = new Set<string>();
  const allCandidates: EspnPoolFixture[] = [];

  // Fetch days in 2 parallel waves so we scan all 7 days (incl. weekend Dec 19-21) fast without hammering ESPN
  const wave1 = dateStrings.slice(0, 4);
  const wave2 = dateStrings.slice(4);

  const scanDates = async (days: string[]) => {
    const tasks: Array<Promise<{ lg: TotoLeagueSpec; yyyymmdd: string; events: any[] }>> = [];
    for (const yyyymmdd of days) {
      for (const lg of TOTO_LEAGUES) {
        tasks.push(
          fetchLeagueEvents(lg.slug, yyyymmdd).then((events) => ({ lg, yyyymmdd, events }))
        );
      }
    }
    const results = await Promise.all(tasks);
    for (const { lg, yyyymmdd, events } of results) {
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
          ) ?? 3.4;

        if (!homeML || !awayML) continue;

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
  };

  await scanDates(wave1);
  await scanDates(wave2);

  allCandidates.sort((a, b) => a.kickoffMs - b.kickoffMs || b.priority - a.priority);
  poolCache = { ts: Date.now(), fixtures: allCandidates };
  return allCandidates;
}

export function normalizeTeamNameForMatch(raw: string): string {
  let s = String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  for (const [thai, en] of THAI_TO_EN_CLUBS) {
    if (s.includes(thai)) {
      s = `${s} ${en}`;
    }
  }

  return s
    .replace(/\b(fc|sc|vfb|sv|afc|cf|cd|ud|rcd|ac|as|us|ss|bc|rb|1\.|04|05|1899|1909|club|deportivo|real|athletic|united|city|town|rovers|wanderers|albion|hotspur|hove)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function teamSimilarityScore(queryRaw: string, targetRaw: string): number {
  const q = normalizeTeamNameForMatch(queryRaw);
  const t = normalizeTeamNameForMatch(targetRaw);
  if (!q || !t) return 0;
  if (q === t) return 1.0;
  if (t.includes(q) || q.includes(t)) return 0.9;

  const qTokens = q.split(' ').filter((w) => w.length >= 3);
  const tTokens = t.split(' ').filter((w) => w.length >= 3);
  if (qTokens.length === 0 || tTokens.length === 0) return 0;

  let hits = 0;
  for (const qt of qTokens) {
    if (tTokens.some((tt) => tt === qt || tt.startsWith(qt) || qt.startsWith(tt))) {
      hits++;
    }
  }
  return hits / Math.max(qTokens.length, tTokens.length);
}

/**
 * Matches a 1xBet TOTO pair (Thai or English names) against the live ESPN fixture pool
 * and enriches it with live sharp DraftKings 1X2 odds, W-D-L records, and 5-match form.
 */
export function enrichMatchWithEspnPool(
  raw: TotoRawMatchInput,
  pool: EspnPoolFixture[]
): TotoRawMatchInput {
  let bestFixture: EspnPoolFixture | null = null;
  let bestScore = 0;

  const homeQuery = `${raw.homeTeam} ${raw.homeTeamThai || ''}`;
  const awayQuery = `${raw.awayTeam} ${raw.awayTeamThai || ''}`;

  for (const cand of pool) {
    const hs = teamSimilarityScore(homeQuery, cand.homeTeam);
    const as = teamSimilarityScore(awayQuery, cand.awayTeam);
    if (hs >= 0.65 && as >= 0.65) {
      const combined = (hs + as) / 2;
      if (combined > bestScore) {
        bestScore = combined;
        bestFixture = cand;
      }
    }
  }

  if (!bestFixture) {
    const homeNorm = normalizeTotoClubPair(raw.homeTeam, raw.homeTeamThai);
    const awayNorm = normalizeTotoClubPair(raw.awayTeam, raw.awayTeamThai);
    return {
      ...raw,
      homeTeam: homeNorm.en,
      awayTeam: awayNorm.en,
      homeTeamThai: homeNorm.displayThaiWithEn,
      awayTeamThai: awayNorm.displayThaiWithEn,
    };
  }

  const homeNorm = normalizeTotoClubPair(bestFixture.homeTeam, raw.homeTeamThai);
  const awayNorm = normalizeTotoClubPair(bestFixture.awayTeam, raw.awayTeamThai);

  return {
    ...raw,
    league: bestFixture.league,
    leagueSlug: bestFixture.leagueSlug,
    kickoffIsoUtc: bestFixture.kickoffIsoUtc,
    kickoffThai: bestFixture.kickoffThai,
    homeTeam: homeNorm.en,
    awayTeam: awayNorm.en,
    homeCode: bestFixture.homeCode,
    awayCode: bestFixture.awayCode,
    homeRecord: bestFixture.homeRecord,
    awayRecord: bestFixture.awayRecord,
    homeFormRecentFirst: bestFixture.homeFormRecentFirst,
    awayFormRecentFirst: bestFixture.awayFormRecentFirst,
    homeML: bestFixture.homeML,
    drawML: bestFixture.drawML,
    awayML: bestFixture.awayML,
    overUnder: bestFixture.overUnder,
    isLiveSynced: true,
    // Preserve exact 1xBet crowd pool % and confirmation flag with normalized bilingual team labels
    poolPct1X2: raw.poolPct1X2,
    homeTeamThai: homeNorm.displayThaiWithEn,
    awayTeamThai: awayNorm.displayThaiWithEn,
    confirmedOn1xBet: raw.confirmedOn1xBet,
  };
}

// ============================================================================
// Persistent Active 1xBet Coupon Store (.toto-active-coupon.json)
// ============================================================================

const TOTO_ACTIVE_COUPON_FILE = path.join(RUNTIME_DATA_DIR, '.toto-active-coupon.json');

export interface SavedTotoCoupon {
  mode: TotoMode;
  drawNumber?: string;
  closesAtThai?: string;
  closesAtIsoUtc?: string;
  jackpotThb?: string;
  matches: TotoRawMatchInput[];
  updatedAt: string;
}

type SavedCouponStore = Partial<Record<TotoMode, SavedTotoCoupon>>;

/**
 * Parses Thai/1xBet close date string such as "19.12.2026 (22:00)" or "17.12.2026 01:00"
 * assuming Asia/Bangkok (UTC+7) into an exact ISO UTC timestamp for 1-hour pre-close reminders.
 */
export function parseThaiCloseTimeToIsoUtc(closesAtThai?: string): string | null {
  if (!closesAtThai) return null;
  const s = String(closesAtThai).trim();
  // Match DD.MM.YYYY (HH:MM) or DD/MM/YYYY HH:MM
  const m = s.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})\D+(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const day = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  let year = parseInt(m[3], 10);
  if (year > 2400) year -= 543; // Buddhist year conversion if ever supplied
  const hour = parseInt(m[4], 10);
  const minute = parseInt(m[5], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  // Convert Bangkok local (UTC+7) to UTC epoch
  const utcMs = Date.UTC(year, month - 1, day, hour - 7, minute, 0);
  if (Number.isNaN(utcMs)) return null;
  return new Date(utcMs).toISOString();
}

/**
 * ALL 14/14 Verified matches of 1xBet TOTO Football Draw № 1170 directly from user's real 1xBet screenshots!
 * Automatically enriched with live ESPN/DraftKings 1X2 odds, W-D-L records & 5-match form on every load.
 */
const DRAW_1170_VERIFIED_ALL_14: TotoRawMatchInput[] = [
  {
    id: '1xbet-1170-1',
    index: 1,
    league: 'Premier League',
    kickoffThai: '20 ธ.ค. • 21:00',
    homeTeam: 'Sunderland',
    awayTeam: 'Crystal Palace',
    homeTeamThai: 'ซันเดอร์แลนด์',
    awayTeamThai: 'คริสตัลพาเลซ',
    homeML: 2.3,
    drawML: 3.35,
    awayML: 3.1,
    poolPct1X2: { '1': 51, X: 25, '2': 24 },
    confirmedOn1xBet: true,
  },
  {
    id: '1xbet-1170-2',
    index: 2,
    league: 'Premier League',
    kickoffThai: '20 ธ.ค. • 21:00',
    homeTeam: 'Nottingham Forest',
    awayTeam: 'Everton',
    homeTeamThai: 'นอตทิงแฮมฟอเรสต์',
    awayTeamThai: 'เอฟเวอร์ตัน',
    homeML: 2.15,
    drawML: 3.35,
    awayML: 3.45,
    poolPct1X2: { '1': 52, X: 25, '2': 23 },
    confirmedOn1xBet: true,
  },
  {
    id: '1xbet-1170-3',
    index: 3,
    league: 'Bundesliga',
    kickoffThai: '20 ธ.ค. • 21:30',
    homeTeam: 'SC Freiburg',
    awayTeam: 'VfB Stuttgart',
    homeTeamThai: 'ไฟร์บวร์ก',
    awayTeamThai: 'ชตุทท์การ์ท',
    homeML: 1.95,
    drawML: 3.6,
    awayML: 3.35,
    poolPct1X2: { '1': 50, X: 21, '2': 29 },
    confirmedOn1xBet: true,
  },
  {
    id: '1xbet-1170-4',
    index: 4,
    league: 'Bundesliga',
    kickoffThai: '21 ธ.ค. • 01:30',
    homeTeam: 'Schalke 04',
    awayTeam: 'Borussia Mönchengladbach',
    homeTeamThai: 'ชัลเคอ 04',
    awayTeamThai: 'มึนเช่นกลัดบัค',
    homeML: 2.1,
    drawML: 3.6,
    awayML: 3.0,
    poolPct1X2: { '1': 45, X: 22, '2': 33 },
    confirmedOn1xBet: true,
  },
  {
    id: '1xbet-1170-5',
    index: 5,
    league: 'La Liga',
    kickoffThai: '19 ธ.ค. • 22:15',
    homeTeam: 'Valencia',
    awayTeam: 'Espanyol',
    homeTeamThai: 'บาเลนเซีย',
    awayTeamThai: 'อัสปัญญ็อล',
    homeML: 2.1,
    drawML: 3.35,
    awayML: 3.55,
    poolPct1X2: { '1': 48, X: 26, '2': 26 },
    confirmedOn1xBet: true,
  },
  {
    id: '1xbet-1170-6',
    index: 6,
    league: 'La Liga',
    kickoffThai: '20 ธ.ค. • 00:30',
    homeTeam: 'Osasuna',
    awayTeam: 'Villarreal',
    homeTeamThai: 'โอซาซูนา',
    awayTeamThai: 'บียาร์เรอัล',
    homeML: 2.95,
    drawML: 3.6,
    awayML: 2.25,
    poolPct1X2: { '1': 33, X: 24, '2': 43 },
    confirmedOn1xBet: true,
  },
  {
    id: '1xbet-1170-7',
    index: 7,
    league: 'La Liga',
    kickoffThai: '21 ธ.ค. • 00:30',
    homeTeam: 'Getafe',
    awayTeam: 'Levante',
    homeTeamThai: 'เฆตาเฟ',
    awayTeamThai: 'เลบันเต อูเด',
    homeML: 2.1,
    drawML: 3.25,
    awayML: 3.65,
    poolPct1X2: { '1': 46, X: 26, '2': 28 },
    confirmedOn1xBet: true,
  },
  {
    id: '1xbet-1170-8',
    index: 8,
    league: 'Serie A',
    kickoffThai: '20 ธ.ค. • 00:00',
    homeTeam: 'AC Milan',
    awayTeam: 'Como',
    homeTeamThai: 'มิลาน',
    awayTeamThai: 'โคโม',
    homeML: 2.45,
    drawML: 3.4,
    awayML: 2.85,
    poolPct1X2: { '1': 38, X: 24, '2': 38 },
    confirmedOn1xBet: true,
  },
  {
    id: '1xbet-1170-9',
    index: 9,
    league: 'Serie A',
    kickoffThai: '20 ธ.ค. • 18:30',
    homeTeam: 'Fiorentina',
    awayTeam: 'Bologna',
    homeTeamThai: 'ฟีออเรนตีนา',
    awayTeamThai: 'โบโลญญา 1909',
    homeML: 2.25,
    drawML: 3.3,
    awayML: 3.25,
    poolPct1X2: { '1': 44, X: 27, '2': 29 },
    confirmedOn1xBet: true,
  },
  {
    id: '1xbet-1170-10',
    index: 10,
    league: 'Serie A',
    kickoffThai: '20 ธ.ค. • 21:00',
    homeTeam: 'Venezia',
    awayTeam: 'Monza',
    homeTeamThai: 'เวเนเซีย',
    awayTeamThai: 'มอนซ่า 1912',
    homeML: 2.2,
    drawML: 3.35,
    awayML: 3.2,
    poolPct1X2: { '1': 45, X: 24, '2': 31 },
    confirmedOn1xBet: true,
  },
  {
    id: '1xbet-1170-11',
    index: 11,
    league: 'Serie A',
    kickoffThai: '21 ธ.ค. • 00:00',
    homeTeam: 'Genoa',
    awayTeam: 'Udinese',
    homeTeamThai: 'เจนัว',
    awayTeamThai: 'อูดีเนเซกัลโช',
    homeML: 2.15,
    drawML: 3.3,
    awayML: 3.45,
    poolPct1X2: { '1': 48, X: 26, '2': 26 },
    confirmedOn1xBet: true,
  },
  {
    id: '1xbet-1170-12',
    index: 12,
    league: 'Serie A',
    kickoffThai: '21 ธ.ค. • 02:45',
    homeTeam: 'Atalanta',
    awayTeam: 'Napoli',
    homeTeamThai: 'อตาลันต้า',
    awayTeamThai: 'นาโปลี',
    homeML: 3.05,
    drawML: 3.55,
    awayML: 2.15,
    poolPct1X2: { '1': 32, X: 20, '2': 48 },
    confirmedOn1xBet: true,
  },
  {
    id: '1xbet-1170-13',
    index: 13,
    league: 'Eredivisie',
    kickoffThai: '20 ธ.ค. • 20:30',
    homeTeam: 'SC Cambuur',
    awayTeam: 'FC Groningen',
    homeTeamThai: 'คัมบูร์',
    awayTeamThai: 'โกรนิงเก้น',
    homeML: 2.95,
    drawML: 3.5,
    awayML: 2.25,
    poolPct1X2: { '1': 33, X: 21, '2': 46 },
    confirmedOn1xBet: true,
  },
  {
    id: '1xbet-1170-14',
    index: 14,
    league: 'Scottish Premiership',
    kickoffThai: '19 ธ.ค. • 22:00',
    homeTeam: 'St Mirren',
    awayTeam: 'Falkirk',
    homeTeamThai: 'เซนต์ เมียร์เรน',
    awayTeamThai: 'ฟัลเคิร์ก',
    homeML: 2.75,
    drawML: 3.4,
    awayML: 2.45,
    poolPct1X2: { '1': 36, X: 22, '2': 42 },
    confirmedOn1xBet: true,
  },
];

function readCouponStore(): SavedCouponStore {
  try {
    if (fs.existsSync(TOTO_ACTIVE_COUPON_FILE)) {
      return JSON.parse(fs.readFileSync(TOTO_ACTIVE_COUPON_FILE, 'utf-8')) || {};
    }
  } catch (err) {
    console.warn('[TotoCoupon] Failed reading .toto-active-coupon.json:', err);
  }
  return {};
}

export function saveActiveTotoCoupon(coupon: SavedTotoCoupon): SavedTotoCoupon {
  const store = readCouponStore();
  const resolvedCloseUtc =
    coupon.closesAtIsoUtc || parseThaiCloseTimeToIsoUtc(coupon.closesAtThai) || undefined;
  const next: SavedTotoCoupon = {
    ...coupon,
    closesAtIsoUtc: resolvedCloseUtc,
    updatedAt: new Date().toISOString(),
  };
  store[coupon.mode] = next;
  try {
    fs.writeFileSync(TOTO_ACTIVE_COUPON_FILE, JSON.stringify(store, null, 2), 'utf-8');
  } catch (err) {
    console.error('[TotoCoupon] Failed saving .toto-active-coupon.json:', err);
  }
  delete slateCache[coupon.mode];
  return next;
}

export function clearActiveTotoCoupon(mode: TotoMode): void {
  const store = readCouponStore();
  delete store[mode];
  try {
    fs.writeFileSync(TOTO_ACTIVE_COUPON_FILE, JSON.stringify(store, null, 2), 'utf-8');
  } catch {
    // ignore
  }
  delete slateCache[mode];
}

export function loadActiveTotoCoupon(mode: TotoMode): SavedTotoCoupon | null {
  const normalizeCouponMatches = (list: TotoRawMatchInput[]): TotoRawMatchInput[] =>
    list.map((m) => {
      const h = normalizeTotoClubPair(m.homeTeam, m.homeTeamThai);
      const a = normalizeTotoClubPair(m.awayTeam, m.awayTeamThai);
      return {
        ...m,
        homeTeam: h.en,
        awayTeam: a.en,
        homeTeamThai: h.displayThaiWithEn,
        awayTeamThai: a.displayThaiWithEn,
      };
    });

  const store = readCouponStore();
  const saved = store[mode];
  if (saved && Array.isArray(saved.matches) && saved.matches.length > 0) {
    const closeUtc = saved.closesAtIsoUtc || parseThaiCloseTimeToIsoUtc(saved.closesAtThai) || undefined;
    // Check expiration if closesAtIsoUtc is set (keep until 24h after close so user can review results)
    if (closeUtc) {
      const expMs = Date.parse(closeUtc) + 24 * 3600 * 1000;
      if (!Number.isNaN(expMs) && Date.now() > expMs) {
        return null;
      }
    }
    return { ...saved, matches: normalizeCouponMatches(saved.matches), closesAtIsoUtc: closeUtc };
  }

  // Auto-seed ALL 14/14 verified matches of real 1xBet TOTO Football Draw № 1170 until its close (19 Dec 2026 22:00 ICT)
  if (mode === 'TOTO_FOOTBALL_14') {
    const draw1170CloseUtc = '2026-12-19T15:00:00Z';
    if (Date.now() < Date.parse(draw1170CloseUtc) + 24 * 3600 * 1000) {
      return {
        mode: 'TOTO_FOOTBALL_14',
        drawNumber: '1170',
        closesAtThai: '19.12.2026 (22:00)',
        closesAtIsoUtc: draw1170CloseUtc,
        jackpotThb: '8,227,139 ฿',
        matches: normalizeCouponMatches(DRAW_1170_VERIFIED_ALL_14),
        updatedAt: new Date().toISOString(),
      };
    }
  }

  return null;
}

/**
 * Selects balanced weekend Top-5 / European fixtures resembling how 1xBet curates official TOTO draws
 * (avoids random midweek cup games or extreme 1.05 blowouts).
 */
function pickBalancedWeekendFixtures(
  pool: EspnPoolFixture[],
  count: number,
  excludeKeys = new Set<string>()
): EspnPoolFixture[] {
  const scored = pool
    .filter((f) => {
      const key = `${normalizeTeamNameForMatch(f.homeTeam)}__${normalizeTeamNameForMatch(f.awayTeam)}`;
      if (excludeKeys.has(key)) return false;
      const minML = Math.min(f.homeML, f.awayML);
      return minML >= 1.38; // 1xBet TOTO avoids extreme 1.08–1.25 bankers
    })
    .map((f) => {
      // Score matches that resemble real 1xBet TOTO selections: Top-5 leagues + balanced odds (1.75–2.50) + weekend Sat/Sun
      const minML = Math.min(f.homeML, f.awayML);
      const balanceScore = minML >= 1.7 && minML <= 2.45 ? 12 : minML >= 1.45 ? 7 : 2;
      const bkkDate = new Date(f.kickoffMs + 7 * 3600 * 1000);
      const dow = bkkDate.getUTCDay(); // 0=Sun, 6=Sat, 1=Mon early morning
      const weekendBonus = dow === 6 || dow === 0 || (dow === 1 && bkkDate.getUTCHours() <= 5) ? 10 : 0;
      return { f, score: f.priority * 2 + balanceScore + weekendBonus };
    });

  scored.sort((a, b) => b.score - a.score || a.f.kickoffMs - b.f.kickoffMs);
  return scored
    .slice(0, count)
    .map((x) => x.f)
    .sort((a, b) => a.kickoffMs - b.kickoffMs);
}

export interface LiveTotoSlateResponse {
  mode: TotoMode;
  drawLabel: string;
  drawNumber?: string;
  closesAtThai?: string;
  jackpotThb?: string;
  isCustomSynced: boolean;
  confirmedCount: number;
  syncedAtBkk: string;
  totalFixturesScanned: number;
  matches: TotoAnalyzedMatch[];
}

const slateCache: Record<string, { ts: number; data: LiveTotoSlateResponse }> = {};

export async function fetchLiveTotoSlate(
  mode: TotoMode = 'TOTO_FOOTBALL_14',
  forceRefresh = false
): Promise<LiveTotoSlateResponse> {
  const cfg = TOTO_MODE_CONFIGS[mode] || TOTO_MODE_CONFIGS.TOTO_FOOTBALL_14;
  const cached = slateCache[mode];
  if (!forceRefresh && cached && Date.now() - cached.ts < 3 * 60 * 1000) {
    return cached.data;
  }

  const pool = await fetchEspnFixturePool(forceRefresh);
  const savedCoupon = loadActiveTotoCoupon(mode);

  let assembledRaw: TotoRawMatchInput[] = [];
  let drawNumber: string | undefined;
  let closesAtThai: string | undefined;
  let jackpotThb: string | undefined;
  let isCustomSynced = false;

  if (savedCoupon) {
    isCustomSynced = true;
    drawNumber = savedCoupon.drawNumber;
    closesAtThai = savedCoupon.closesAtThai;
    jackpotThb = savedCoupon.jackpotThb;

    const usedKeys = new Set<string>();
    const bySlot = new Map<number, TotoRawMatchInput>();
    for (let i = 0; i < savedCoupon.matches.length; i++) {
      const m = savedCoupon.matches[i];
      const slot = m.index >= 1 && m.index <= cfg.matchCount ? m.index : i + 1;
      if (slot < 1 || slot > cfg.matchCount) continue;
      const enriched = enrichMatchWithEspnPool(m, pool);
      usedKeys.add(`${normalizeTeamNameForMatch(enriched.homeTeam)}__${normalizeTeamNameForMatch(enriched.awayTeam)}`);
      bySlot.set(slot, { ...enriched, index: slot });
    }

    const missingSlots: number[] = [];
    for (let slot = 1; slot <= cfg.matchCount; slot++) {
      if (!bySlot.has(slot)) missingSlots.push(slot);
    }

    if (missingSlots.length > 0) {
      const fillers = pickBalancedWeekendFixtures(pool, missingSlots.length, usedKeys);
      for (let i = 0; i < missingSlots.length; i++) {
        const slot = missingSlots[i];
        const f = fillers[i];
        if (!f) continue;
        bySlot.set(slot, {
          ...f,
          id: `toto-filler-${slot}-${f.id}`,
          index: slot,
          confirmedOn1xBet: false,
        });
      }
    }

    assembledRaw = Array.from(bySlot.values()).sort((a, b) => a.index - b.index);
  } else {
    // No saved 1xBet coupon for this mode yet -> build balanced weekend Top-5 European pool
    const picked = pickBalancedWeekendFixtures(pool, cfg.matchCount);
    assembledRaw = picked.map((m, idx) => ({
      ...m,
      index: idx + 1,
      confirmedOn1xBet: false,
    }));
  }

  const analyzed = analyzeTotoSlate(assembledRaw, 4);
  const confirmedCount = analyzed.filter((m) => m.confirmedOn1xBet).length;

  const nowBkk = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const syncedAtBkk = `${String(nowBkk.getUTCHours()).padStart(2, '0')}:${String(nowBkk.getUTCMinutes()).padStart(2, '0')} น. ICT`;

  const drawLabel = drawNumber
    ? `1xBet งวด № ${drawNumber}${closesAtThai ? ` • ปิดรับ ${closesAtThai}` : ''}`
    : `พูลลีกใหญ่สุดสัปดาห์ (${analyzed[0]?.kickoffThai.split('•')[0].trim() || 'ล่าสุด'} – ${analyzed[analyzed.length - 1]?.kickoffThai.split('•')[0].trim() || ''})`;

  const response: LiveTotoSlateResponse = {
    mode,
    drawLabel,
    drawNumber,
    closesAtThai,
    jackpotThb,
    isCustomSynced,
    confirmedCount,
    syncedAtBkk,
    totalFixturesScanned: pool.length,
    matches: analyzed,
  };

  slateCache[mode] = { ts: Date.now(), data: response };
  return response;
}

// ============================================================================
// TOTO 1xBet Automated Scheduled Telegram Notification Engine (Asia/Bangkok)
// ============================================================================

const TOTO_SCHEDULE_FILE = path.join(RUNTIME_DATA_DIR, '.toto-schedule-config.json');

export interface TotoScheduleConfig {
  enabled: boolean;
  notifyTime: string; // HH:MM in Asia/Bangkok (UTC+7), e.g. "06:30"
  mode: TotoMode;
  strategy: TotoStrategy;
  maxCombinations: number;
  stakePerCombo: number;
  lastSentCalendarDate?: string; // YYYY-MM-DD (Bangkok calendar day)
  lastSentAt?: string;
  lastStatus?: 'SUCCESS' | 'ERROR' | 'PENDING' | 'NO_TOKEN' | 'DISABLED';
  lastMessage?: string;
  lastError?: string;
  updatedAt?: string;
}

function sanitizeTimeHHMM(raw: unknown, fallback = '06:30'): string {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallback;
  const hh = Math.min(23, Math.max(0, parseInt(m[1], 10)));
  const mm = Math.min(59, Math.max(0, parseInt(m[2], 10)));
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function loadTotoScheduleConfig(): TotoScheduleConfig {
  const envEnabled =
    process.env.TOTO_AUTO_ENABLED !== undefined
      ? process.env.TOTO_AUTO_ENABLED === 'true' || process.env.TOTO_AUTO_ENABLED === '1'
      : true;
  const envTime = sanitizeTimeHHMM(process.env.TOTO_NOTIFY_TIME, '06:30');
  const defaults: TotoScheduleConfig = {
    enabled: envEnabled,
    notifyTime: envTime,
    mode: 'TOTO_FOOTBALL_14',
    strategy: 'BALANCED',
    maxCombinations: 16,
    stakePerCombo: 20,
    lastStatus: envEnabled ? 'PENDING' : 'DISABLED',
  };

  try {
    if (fs.existsSync(TOTO_SCHEDULE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(TOTO_SCHEDULE_FILE, 'utf-8'));
      const mode: TotoMode =
        parsed.mode === 'TOTO_FOOTBALL_14' || parsed.mode === 'FREE_TOTO_12'
          ? parsed.mode
          : parsed.mode === 'TOTO_15'
          ? 'TOTO_15'
          : 'TOTO_FOOTBALL_14';
      const strategy: TotoStrategy =
        parsed.strategy === 'SAFE_CASHIN' || parsed.strategy === 'JACKPOT_CONTRARIAN'
          ? parsed.strategy
          : 'BALANCED';
      return {
        ...defaults,
        ...parsed,
        mode,
        strategy,
        notifyTime: sanitizeTimeHHMM(parsed.notifyTime, defaults.notifyTime),
        maxCombinations: Math.max(1, Math.min(256, Number(parsed.maxCombinations) || 16)),
        stakePerCombo: Math.max(0, Number(parsed.stakePerCombo ?? 20)),
      };
    }
  } catch (err) {
    console.warn('[TotoSchedule] Failed reading .toto-schedule-config.json:', err);
  }

  return defaults;
}

export function saveTotoScheduleConfig(config: TotoScheduleConfig): TotoScheduleConfig {
  const sanitized: TotoScheduleConfig = {
    ...config,
    notifyTime: sanitizeTimeHHMM(config.notifyTime, '06:30'),
    maxCombinations: Math.max(1, Math.min(256, Number(config.maxCombinations) || 16)),
    stakePerCombo: Math.max(0, Number(config.stakePerCombo ?? 20)),
    updatedAt: new Date().toISOString(),
  };
  try {
    fs.writeFileSync(TOTO_SCHEDULE_FILE, JSON.stringify(sanitized, null, 2), 'utf-8');
  } catch (err) {
    console.error('[TotoSchedule] Failed saving .toto-schedule-config.json:', err);
  }
  return sanitized;
}

let isTotoTickRunning = false;

/**
 * Idempotent scheduled TOTO 1xBet Telegram dispatcher (Asia/Bangkok UTC+7).
 * Uses the user's saved active 1xBet coupon (e.g. Draw № 1170) re-enriched with fresh live ESPN odds every morning!
 */
export async function runAutomatedTotoNotificationTick(
  allowAutoDispatch = true,
  isCronTrigger = false,
  forceDispatch = false
): Promise<{
  dispatched: boolean;
  status: string;
  config: TotoScheduleConfig;
}> {
  const cfg = loadTotoScheduleConfig();
  const tg = loadTelegramConfig();
  const bkk = getBangkokServerTime(new Date());

  if (isTotoTickRunning && !forceDispatch) {
    return { dispatched: false, status: 'กำลังประมวลผลรอบ TOTO อยู่', config: cfg };
  }

  if (!tg.botToken || !tg.chatId) {
    const nextCfg = { ...cfg, lastStatus: 'NO_TOKEN' as const };
    return {
      dispatched: false,
      status: 'ยังไม่ได้ตั้งค่า Telegram Bot Token หรือ Chat ID กลุ่ม',
      config: nextCfg,
    };
  }

  if (!cfg.enabled && !forceDispatch) {
    return {
      dispatched: false,
      status: 'ปิดการแจ้งเตือน TOTO อัตโนมัติอยู่',
      config: { ...cfg, lastStatus: 'DISABLED' },
    };
  }

  if (cfg.lastSentCalendarDate === bkk.calendarDateKey && !forceDispatch) {
    return {
      dispatched: false,
      status: cfg.lastMessage || `ส่งโพย TOTO รอบวันที่ ${bkk.calendarDateKey} เรียบร้อยแล้ว`,
      config: cfg,
    };
  }

  const [targetH, targetM] = cfg.notifyTime.split(':').map((n) => parseInt(n, 10) || 0);
  const targetMinutes = targetH * 60 + targetM;
  const isWithinWindow = isCronTrigger
    ? bkk.minutesOfDay >= targetMinutes - 5
    : bkk.minutesOfDay >= targetMinutes;

  if (!allowAutoDispatch || (!forceDispatch && !isWithinWindow)) {
    return {
      dispatched: false,
      status: `รอถึงเวลา ${cfg.notifyTime} น. (เวลาไทย) เพื่อส่งโพย ${TOTO_MODE_CONFIGS[cfg.mode].shortTitle} อัตโนมัติ`,
      config: cfg,
    };
  }

  isTotoTickRunning = true;
  try {
    const slate = await fetchLiveTotoSlate(cfg.mode, true);
    if (!slate.matches || slate.matches.length === 0) {
      const msg = `ยังไม่พบโปรแกรมแข่งขันสำหรับ ${TOTO_MODE_CONFIGS[cfg.mode].shortTitle} ในรอบนี้`;
      const saved = saveTotoScheduleConfig({
        ...cfg,
        lastStatus: 'ERROR',
        lastError: msg,
        lastMessage: msg,
      });
      return { dispatched: false, status: msg, config: saved };
    }

    const modeCfg = TOTO_MODE_CONFIGS[cfg.mode];
    const effectiveMax = modeCfg.allowMultiCoverage ? cfg.maxCombinations : 1;
    const selections = optimizeTotoTicket(slate.matches, cfg.mode, cfg.strategy, effectiveMax, true);
    const reducedPlan = modeCfg.allowMultiCoverage
      ? buildReducedSystemPlan({
          matches: slate.matches,
          mode: cfg.mode,
          strategy: cfg.strategy,
          setCount: 8,
          stakePerSet: cfg.stakePerCombo,
          enforceDrawQuota: true,
        })
      : undefined;
    const htmlMsg = formatTotoTicketText({
      mode: cfg.mode,
      strategy: cfg.strategy,
      matches: slate.matches,
      selections,
      stakePerCombo: modeCfg.allowMultiCoverage ? cfg.stakePerCombo : 0,
      drawNumber: slate.drawNumber,
      closesAtThai: slate.closesAtThai,
      jackpotThb: slate.jackpotThb,
      reducedPlan,
      html: true,
    });

    const sendRes = await sendTelegramMessage(tg.botToken, tg.chatId, htmlMsg, {
      inline_keyboard: [
        [
          { text: '📥 โหลดข้อมูลรอบต่อไป', callback_data: `toto_next:${cfg.mode}` },
          { text: '🏁 ตรวจผลงวดล่าสุด', callback_data: `toto_check:${cfg.mode}` },
        ],
        [{ text: '🔄 อัปเดตราคาสดรอบนี้', callback_data: `toto_now:${cfg.mode}` }],
      ],
    });
    if (sendRes.migratedChatId) {
      saveTelegramConfig({ ...tg, chatId: sendRes.migratedChatId });
    }

    // v3.1 Auto-save sent draft to History for post-match result tracking
    recordTotoHistoryFromDispatch({
      source: 'SCHEDULED_TELEGRAM',
      mode: cfg.mode,
      strategy: cfg.strategy,
      matches: slate.matches,
      selections,
      stakePerCombo: modeCfg.allowMultiCoverage ? cfg.stakePerCombo : 0,
      drawNumber: slate.drawNumber,
      drawLabel: slate.drawLabel,
      closesAtThai: slate.closesAtThai,
      jackpotThb: slate.jackpotThb,
      reducedPlan,
    });

    const successMsg = `ส่งโพย ${modeCfg.shortTitle}${slate.drawNumber ? ` งวด № ${slate.drawNumber}` : ''} (${slate.matches.length} คู่) เข้ากลุ่ม Telegram สำเร็จเวลา ${bkk.formattedTime} น.`;
    const saved = saveTotoScheduleConfig({
      ...cfg,
      lastSentCalendarDate: bkk.calendarDateKey,
      lastSentAt: new Date().toISOString(),
      lastStatus: 'SUCCESS',
      lastMessage: successMsg,
      lastError: undefined,
    });

    return { dispatched: true, status: successMsg, config: saved };
  } catch (err: any) {
    const errMsg = err?.message || 'ส่งโพย TOTO เข้า Telegram ไม่สำเร็จ';
    const saved = saveTotoScheduleConfig({
      ...cfg,
      lastStatus: 'ERROR',
      lastError: errMsg,
      lastMessage: errMsg,
    });
    return { dispatched: false, status: errMsg, config: saved };
  } finally {
    isTotoTickRunning = false;
  }
}

// ============================================================================
// Shared 1xBet TOTO Multi-Screenshot AI Vision Scanner (Web UI + Telegram Bot)
// ============================================================================

export interface TotoScreenshotInput {
  mimeType?: string;
  data: string; // raw base64 or DataURL
}

export const MIXED_DRAW_WARNING_TEXT =
  '⚠️ พบภาพจากคนละงวดปนกัน กรุณาส่งรูปแยกทีละงวดครับ';

export interface ScanTotoScreenshotsResult {
  isTotoScreenshot: boolean;
  mixedDraws?: boolean;
  detectedDrawNumbers?: string[];
  detectedTotalMatchCounts?: number[];
  mixedDrawReason?: string;
  extractedCount: number;
  extractedIndices: number[];
  matchedEspnCount: number;
  missingIndices: number[];
  isComplete: boolean;
  message: string;
  slate?: LiveTotoSlateResponse;
}

/**
 * Deterministic Mixed Draw Guard:
 * Checks whether an OCR scan payload contains screenshots from MORE THAN ONE draw:
 *   1. AI explicitly flagged `hasMixedDraws: true`
 *   2. Multiple distinct Draw Numbers `№` appear across images (e.g. № 1170 and № 1171)
 *   3. Multiple distinct total-match formats appear (e.g. 0/14 mixed with 0/15 or 0/12)
 *   4. The same match index appears twice with completely conflicting teams
 */
export function detectMixedDrawsFromScanPayload(parsed: any): {
  isMixed: boolean;
  detectedDrawNumbers: string[];
  detectedTotalMatchCounts: number[];
  reason?: string;
} {
  const drawNumSet = new Set<string>();
  const totalCountSet = new Set<number>();

  const pushDrawNum = (raw: unknown) => {
    const clean = String(raw || '').replace(/[^\d]/g, '').trim();
    if (clean.length >= 2) drawNumSet.add(clean);
  };
  const pushTotalCount = (raw: unknown) => {
    const n = Number(raw);
    if (n === 12 || n === 14 || n === 15) totalCountSet.add(n);
  };

  pushDrawNum(parsed?.drawNumber);
  pushTotalCount(parsed?.totalMatches);

  if (Array.isArray(parsed?.detectedDrawNumbers)) {
    for (const d of parsed.detectedDrawNumbers) pushDrawNum(d);
  }
  if (Array.isArray(parsed?.detectedTotalMatchCounts)) {
    for (const c of parsed.detectedTotalMatchCounts) pushTotalCount(c);
  }
  if (Array.isArray(parsed?.perImageMeta)) {
    for (const meta of parsed.perImageMeta) {
      pushDrawNum(meta?.drawNumber);
      pushTotalCount(meta?.totalMatches);
    }
  }

  const detectedDrawNumbers = Array.from(drawNumSet);
  const detectedTotalMatchCounts = Array.from(totalCountSet).sort((a, b) => a - b);

  if (detectedDrawNumbers.length > 1) {
    return {
      isMixed: true,
      detectedDrawNumbers,
      detectedTotalMatchCounts,
      reason: `พบเลขงวดไม่ตรงกัน (№ ${detectedDrawNumbers.join(' vs № ')})`,
    };
  }

  if (detectedTotalMatchCounts.length > 1) {
    return {
      isMixed: true,
      detectedDrawNumbers,
      detectedTotalMatchCounts,
      reason: `พบจำนวนคู่คนละประเภทปนกัน (${detectedTotalMatchCounts.map((c) => `0/${c}`).join(' vs ')})`,
    };
  }

  // Check if the same match index appears multiple times with completely different teams
  if (Array.isArray(parsed?.matches)) {
    const seenByIdx = new Map<number, { home: string; away: string }>();
    for (const item of parsed.matches) {
      const idx = Number(item?.index);
      if (!Number.isFinite(idx) || idx < 1 || idx > 15) continue;
      const home = String(item?.homeTeamEn || item?.homeTeamThai || item?.homeTeam || '').trim();
      const away = String(item?.awayTeamEn || item?.awayTeamThai || item?.awayTeam || '').trim();
      if (!home || !away) continue;
      const prev = seenByIdx.get(idx);
      if (prev) {
        const hs = teamSimilarityScore(prev.home, home);
        const as = teamSimilarityScore(prev.away, away);
        if (hs < 0.45 && as < 0.45) {
          return {
            isMixed: true,
            detectedDrawNumbers,
            detectedTotalMatchCounts,
            reason: `พบคู่หมายเลข ${idx} มีชื่อทีมไม่ตรงกันในภาพชุดเดียวกัน`,
          };
        }
      } else {
        seenByIdx.set(idx, { home, away });
      }
    }
  }

  if (parsed?.hasMixedDraws === true) {
    return {
      isMixed: true,
      detectedDrawNumbers,
      detectedTotalMatchCounts,
      reason: String(parsed?.mixedDrawReason || '').trim() || 'ตรวจพบภาพจากคนละงวดปนกันในอัลบั้ม',
    };
  }

  return {
    isMixed: false,
    detectedDrawNumbers,
    detectedTotalMatchCounts,
  };
}

function getServerGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.startsWith('MY_')) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function scanAndSaveTotoScreenshots(params: {
  images: TotoScreenshotInput[];
  defaultMode?: TotoMode;
  mergeExisting?: boolean;
  forceTotoMode?: boolean;
}): Promise<ScanTotoScreenshotsResult> {
  const ai = getServerGeminiClient();
  if (!ai) {
    throw new Error('ยังไม่พบคีย์ AI สำหรับอ่านภาพหน้าจอ กรุณาใช้ปุ่ม "เปลี่ยนคู่จากตารางจริง" แทนครับ');
  }

  const defaultMode: TotoMode = params.defaultMode || 'TOTO_FOOTBALL_14';
  const mergeExisting = params.mergeExisting !== false;
  const forceTotoMode = Boolean(params.forceTotoMode);

  const imageParts = (params.images || [])
    .slice(0, 6)
    .filter((img) => img && typeof img.data === 'string' && img.data.length > 100)
    .map((img) => {
      const base64 = img.data.includes(',') ? img.data.split(',')[1] : img.data;
      return {
        inlineData: {
          mimeType: img.mimeType || 'image/jpeg',
          data: base64,
        },
      };
    });

  if (imageParts.length === 0) {
    throw new Error('ไฟล์ภาพไม่ถูกต้อง กรุณาส่งรูปภาพหน้าจอ 1xBet TOTO');
  }

  const promptText = `You are inspecting image(s) sent by a user to detect and extract a 1xBet TOTO coupon screen (Football 0/14, TOTO-15 0/15, or 1xTOTO Free 0/12, in Thai or English).
${forceTotoMode ? 'IMPORTANT USER OVERRIDE: The user explicitly tagged this image with "toto" / "/toto". Treat any visible football match list / 1X2 pool cards as a 1xBet TOTO coupon (set is1xBetTotoScreenshot: true if football fixtures are visible, even if the top TOTO header is cropped out).' : ''}
First determine:
- is1xBetTotoScreenshot: TRUE if at least one image shows a 1xBet TOTO coupon list with numbered match cards (1..15), "TOTO" header, "0/14" / "0/15" / "0/12" counter, draw number "№", or 1 / X / 2 percentage pool buttons${forceTotoMode ? ' (or football fixtures explicitly tagged with toto by the user)' : ''}. Set FALSE for random photos, memes, chat screenshots, bank slips, or regular Asian Handicap / Over-Under betting tables.
CRITICAL MIXED-DRAW CHECK (inspect EVERY attached image individually before merging):
- perImageMeta: for EACH attached image (1-indexed), record { imageIndex, drawNumber (digits after "№" if visible on that image, else ""), totalMatches (14 if "0/14", 15 if "0/15", 12 if "0/12", else 0) }.
- detectedDrawNumbers: array of ALL distinct draw numbers ("№") visible across all attached images (e.g. ["1170"] if all same, or ["1170", "1171"] if mixed!).
- detectedTotalMatchCounts: array of ALL distinct total match formats (12, 14, or 15) visible across all attached images (e.g. [14] if all 0/14, or [14, 15] if 0/14 and 0/15 are mixed!).
- hasMixedDraws: set TRUE if images come from DIFFERENT draws — specifically if:
  (a) 2 or more different draw numbers ("№") appear across images, OR
  (b) 2 or more different total-match formats appear (e.g. 0/14 mixed with 0/15 or 0/12), OR
  (c) the same match number (e.g. #1 or #4) shows completely different teams in different images, OR
  (d) one image is Football TOTO and another image is a completely different draw/date/jackpot.
  Otherwise set FALSE.
- mixedDrawReason: short explanation in Thai if hasMixedDraws is TRUE, else empty string.

If is1xBetTotoScreenshot is TRUE (and hasMixedDraws is FALSE), extract EVERY visible match card from ALL attached images cleanly:
- drawNumber: the draw number after "№" (e.g. "1170"), or empty string if not visible.
- closesAtThai: the betting close date/time (e.g. "19.12.2026 (22:00)"), or empty string if not visible.
- jackpotThb: jackpot amount string if visible (e.g. "8,206,796 ฿"), else empty string.
- totalMatches: total matches shown at bottom like "0/14" -> 14, "0/15" -> 15, "0/12" -> 12, else 0.
- matches: array of every visible match card, each with:
  - index: the match number badge (1..15) shown on the left of each card.
  - league: league/tournament name in English. Preserve cup names verbatim (e.g. "FA Cup", "EFL Cup", "Copa del Rey", "Coppa Italia", "DFB-Pokal", "UEFA Champions League", "UEFA Europa League") and if a TOTO-15 card is Ice Hockey or a period market, ALWAYS include the sport/league and period tag (e.g. "NHL (P1)", "KHL (P2)", "Ice Hockey (P3)", "NHL 1st Period"). For regular football leagues use standard names (e.g. "Premier League", "Bundesliga", "La Liga", "Serie A", "Ligue 1", "Championship", "Eredivisie", "Liga Portugal").
  - kickoffThai: date and time shown on card (e.g. "20.12.2026 (21:00)").
  - homeTeamEn: OFFICIAL standardized English football club name used on ESPN/Flashscore/Sofascore (top team of the pair). ALWAYS fix OCR typos, expand unclear abbreviations, and translate Thai club names to official international English names (e.g., "Schalke 04", "Borussia Monchengladbach", "AC Milan", "Espanyol", "Udinese", "Getafe", "Levante", "Fiorentina", "Bologna", "Monza", "VfB Stuttgart", "SC Freiburg", "Nottingham Forest", "Crystal Palace"). NEVER put Thai text in homeTeamEn.
  - awayTeamEn: OFFICIAL standardized English football club name used on ESPN/Flashscore/Sofascore (bottom team of the pair). NEVER put Thai text in awayTeamEn.
  - homeTeamThai: STANDARD natural Thai football club name commonly used in Thai sports media (NOT awkward 1xBet machine transliterations — e.g., use "ชาลเก้ 04" instead of "ชัลเคอ 04", "เอสปันญ่อล" instead of "อัสปัญญ็อล", "อูดิเนเซ่" instead of "อูดีเนเซกัลโช", "เกตาเฟ่" instead of "เฆตาเฟ", "เลบันเต้" instead of "เลบันเต อูเด", "เอซี มิลาน" instead of "มิลาน", "ฟิออเรนติน่า" instead of "ฟีออเรนตีนา", "โบโลญญ่า" instead of "โบโลญญา 1909", "มอนซ่า" instead of "มอนซ่า 1912"). Do NOT include parentheses here (English will be appended automatically).
  - awayTeamThai: STANDARD natural Thai football club name commonly used in Thai sports media (clean Thai name only, without parentheses).
  - poolPct1: integer percentage under "1" (e.g. 51).
  - poolPctX: integer percentage under "X" (e.g. 25).
  - poolPct2: integer percentage under "2" (e.g. 24).
Deduplicate ONLY if the exact same match (same index AND same teams) appears across two overlapping screenshots.`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      is1xBetTotoScreenshot: { type: Type.BOOLEAN },
      hasMixedDraws: { type: Type.BOOLEAN },
      mixedDrawReason: { type: Type.STRING },
      detectedDrawNumbers: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      detectedTotalMatchCounts: {
        type: Type.ARRAY,
        items: { type: Type.INTEGER },
      },
      perImageMeta: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            imageIndex: { type: Type.INTEGER },
            drawNumber: { type: Type.STRING },
            totalMatches: { type: Type.INTEGER },
          },
        },
      },
      drawNumber: { type: Type.STRING },
      closesAtThai: { type: Type.STRING },
      jackpotThb: { type: Type.STRING },
      totalMatches: { type: Type.INTEGER },
      matches: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            index: { type: Type.INTEGER },
            league: { type: Type.STRING },
            kickoffThai: { type: Type.STRING },
            homeTeamEn: { type: Type.STRING },
            awayTeamEn: { type: Type.STRING },
            homeTeamThai: { type: Type.STRING },
            awayTeamThai: { type: Type.STRING },
            poolPct1: { type: Type.NUMBER },
            poolPctX: { type: Type.NUMBER },
            poolPct2: { type: Type.NUMBER },
          },
        },
      },
    },
  };

  // Resilient retry with exponential backoff + fast flash-lite fallback on transient 503/429 demand spikes
  const attempts: Array<{ model: string; useLowThinking: boolean; delayMs: number }> = [
    { model: 'gemini-4-hydrogen', useLowThinking: true, delayMs: 0 },
    { model: 'gemini-3.5-flash-lite', useLowThinking: false, delayMs: 600 },
    { model: 'gemini-4-hydrogen', useLowThinking: true, delayMs: 1400 },
    { model: 'gemini-3.5-flash-lite', useLowThinking: false, delayMs: 2200 },
  ];

  let response: any = null;
  let lastErr: any = null;

  for (const att of attempts) {
    if (att.delayMs > 0) {
      await new Promise((r) => setTimeout(r, att.delayMs));
    }
    try {
      response = await ai.models.generateContent({
        model: att.model,
        contents: { parts: [...imageParts, { text: promptText }] },
        config: {
          responseMimeType: 'application/json',
          responseSchema,
          ...(att.useLowThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
        },
      });
      if (response?.text) break;
    } catch (err: any) {
      lastErr = err;
      const msg = String(err?.message || '');
      const isTransient = msg.includes('503') || msg.includes('429') || msg.includes('UNAVAILABLE') || msg.includes('RESOURCE_EXHAUSTED');
      if (!isTransient) throw err;
    }
  }

  if (!response?.text) {
    throw lastErr || new Error('เซิร์ฟเวอร์ AI หนาแน่นชั่วคราว กรุณาลองส่งภาพอีกครั้งในอีกสักครู่ครับ');
  }

  const parsed = JSON.parse(response.text || '{}');
  const extractedList: any[] = Array.isArray(parsed?.matches) ? parsed.matches : [];

  if (!parsed?.is1xBetTotoScreenshot && !(forceTotoMode && extractedList.length > 0)) {
    return {
      isTotoScreenshot: false,
      extractedCount: 0,
      extractedIndices: [],
      matchedEspnCount: 0,
      missingIndices: [],
      isComplete: false,
      message: 'ไม่พบรายการคูปอง TOTO 1xBet ในภาพนี้',
    };
  }

  // Mixed Draw Guard: abort calculation & saving BEFORE touching active coupon if images come from different draws!
  const mixedCheck = detectMixedDrawsFromScanPayload(parsed);
  if (mixedCheck.isMixed) {
    return {
      isTotoScreenshot: true,
      mixedDraws: true,
      detectedDrawNumbers: mixedCheck.detectedDrawNumbers,
      detectedTotalMatchCounts: mixedCheck.detectedTotalMatchCounts,
      mixedDrawReason: mixedCheck.reason,
      extractedCount: 0,
      extractedIndices: [],
      matchedEspnCount: 0,
      missingIndices: [],
      isComplete: false,
      message: MIXED_DRAW_WARNING_TEXT,
    };
  }

  if (extractedList.length === 0) {
    return {
      isTotoScreenshot: false,
      extractedCount: 0,
      extractedIndices: [],
      matchedEspnCount: 0,
      missingIndices: [],
      isComplete: false,
      message: 'ไม่พบรายการคูปอง TOTO 1xBet ในภาพนี้',
    };
  }

  const detectedMode: TotoMode =
    parsed.totalMatches === 15
      ? 'TOTO_15'
      : parsed.totalMatches === 12
      ? 'FREE_TOTO_12'
      : parsed.totalMatches === 14
      ? 'TOTO_FOOTBALL_14'
      : defaultMode;

  const cfg = TOTO_MODE_CONFIGS[detectedMode];
  const pool = await fetchEspnFixturePool(false);
  const existingCoupon = mergeExisting ? loadActiveTotoCoupon(detectedMode) : null;

  const incomingDraw = String(parsed.drawNumber || '').replace(/[^\d]/g, '').trim();
  const canMerge =
    mergeExisting &&
    existingCoupon &&
    (!incomingDraw || !existingCoupon.drawNumber || incomingDraw === existingCoupon.drawNumber);

  const byIndex = new Map<number, TotoRawMatchInput>();
  if (canMerge && existingCoupon) {
    for (const em of existingCoupon.matches) {
      if (em.confirmedOn1xBet && em.index >= 1 && em.index <= cfg.matchCount) {
        byIndex.set(em.index, em);
      }
    }
  }

  const extractedIndices: number[] = [];
  let matchedEspnCount = 0;

  for (const item of extractedList) {
    const idx = Number(item.index);
    if (!Number.isFinite(idx) || idx < 1 || idx > cfg.matchCount) continue;
    const p1 = Math.max(1, Math.round(Number(item.poolPct1) || 0));
    const pX = Math.max(1, Math.round(Number(item.poolPctX) || 0));
    const p2 = Math.max(1, Math.round(Number(item.poolPct2) || 0));
    const hasPool = p1 + pX + p2 >= 80 && p1 + pX + p2 <= 120;

    const homeNorm = normalizeTotoClubPair(
      String(item.homeTeamEn || '').trim(),
      String(item.homeTeamThai || '').trim()
    );
    const awayNorm = normalizeTotoClubPair(
      String(item.awayTeamEn || '').trim(),
      String(item.awayTeamThai || '').trim()
    );

    const baseInput: TotoRawMatchInput = {
      id: `1xbet-${incomingDraw || existingCoupon?.drawNumber || 'draw'}-${idx}`,
      index: idx,
      league: String(item.league || '1xBet TOTO').trim(),
      kickoffThai: String(item.kickoffThai || 'รอบ 1xBet').trim(),
      homeTeam: homeNorm.en || `Team ${idx}A`,
      awayTeam: awayNorm.en || `Team ${idx}B`,
      homeTeamThai: homeNorm.displayThaiWithEn || undefined,
      awayTeamThai: awayNorm.displayThaiWithEn || undefined,
      homeML: 0,
      drawML: 0,
      awayML: 0,
      poolPct1X2: hasPool ? { '1': p1, X: pX, '2': p2 } : undefined,
      confirmedOn1xBet: true,
    };

    const enriched = enrichMatchWithEspnPool(baseInput, pool);
    if (enriched.isLiveSynced) matchedEspnCount++;
    byIndex.set(idx, enriched);
    if (!extractedIndices.includes(idx)) extractedIndices.push(idx);
  }

  extractedIndices.sort((a, b) => a - b);
  const mergedMatches = Array.from(byIndex.values()).sort((a, b) => a.index - b.index);

  const finalDrawNumber = incomingDraw || (canMerge ? existingCoupon?.drawNumber : undefined);
  const finalClosesAtThai =
    String(parsed.closesAtThai || '').trim() || (canMerge ? existingCoupon?.closesAtThai : undefined);
  const finalJackpot =
    String(parsed.jackpotThb || '').trim() || (canMerge ? existingCoupon?.jackpotThb : undefined);

  saveActiveTotoCoupon({
    mode: detectedMode,
    drawNumber: finalDrawNumber,
    closesAtThai: finalClosesAtThai,
    closesAtIsoUtc: canMerge ? existingCoupon?.closesAtIsoUtc : undefined,
    jackpotThb: finalJackpot,
    matches: mergedMatches,
    updatedAt: new Date().toISOString(),
  });

  // Align daily 06:30 schedule mode to the scanned draw mode automatically
  const sched = loadTotoScheduleConfig();
  if (sched.mode !== detectedMode) {
    saveTotoScheduleConfig({ ...sched, mode: detectedMode });
  }

  const slate = await fetchLiveTotoSlate(detectedMode, true);
  const missingIndices: number[] = [];
  for (let i = 1; i <= cfg.matchCount; i++) {
    const found = slate.matches.find((m) => m.index === i);
    if (!found || !found.confirmedOn1xBet) missingIndices.push(i);
  }

  const isComplete = missingIndices.length === 0;
  const message = isComplete
    ? `อ่านภาพครบ ${cfg.matchCount}/${cfg.matchCount} คู่แล้ว! (ซิงก์ราคาตลาดจริงรอบนี้ ${matchedEspnCount} คู่)`
    : `อ่านภาพสำเร็จ ${extractedIndices.length} คู่ (รวมยืนยันตรง 1xBet แล้ว ${slate.confirmedCount}/${cfg.matchCount} คู่ • ยังขาดคู่ที่ ${missingIndices.join(', ')})`;

  return {
    isTotoScreenshot: true,
    extractedCount: extractedIndices.length,
    extractedIndices,
    matchedEspnCount,
    missingIndices,
    isComplete,
    message,
    slate,
  };
}

/**
 * Formats an instant, ultra-scannable Telegram HTML reply when a user drops 1xBet TOTO screenshot(s) into the group.
 */
export function formatTelegramTotoScanReply(result: ScanTotoScreenshotsResult): string {
  const slate = result.slate;
  if (!slate) return '';

  const sched = loadTotoScheduleConfig();
  const modeCfg = TOTO_MODE_CONFIGS[slate.mode];
  const effectiveMax = modeCfg.allowMultiCoverage ? sched.maxCombinations : 1;
  const selections = optimizeTotoTicket(slate.matches, slate.mode, sched.strategy, effectiveMax, true);
  const esc = escapeTelegramHtml;

  // If ALL matches in the draw are confirmed (e.g. 14/14 or 15/15), output the complete ready-to-bet Reduced System coupon!
  if (result.isComplete) {
    const reducedPlan = modeCfg.allowMultiCoverage
      ? buildReducedSystemPlan({
          matches: slate.matches,
          mode: slate.mode,
          strategy: sched.strategy,
          setCount: 8,
          stakePerSet: sched.stakePerCombo,
          enforceDrawQuota: true,
        })
      : undefined;
    const baseTicket = formatTotoTicketText({
      mode: slate.mode,
      strategy: sched.strategy,
      matches: slate.matches,
      selections,
      stakePerCombo: modeCfg.allowMultiCoverage ? sched.stakePerCombo : 0,
      drawNumber: slate.drawNumber,
      closesAtThai: slate.closesAtThai,
      jackpotThb: slate.jackpotThb,
      reducedPlan,
      html: true,
    });

    return [
      `✅ <b>สแกนคูปอง 1xBet ครบ ${modeCfg.matchCount}/${modeCfg.matchCount} คู่แล้ว!</b>`,
      ``,
      baseTicket,
      ``,
      `⏰ บันทึกงวดนี้ไว้แล้ว ระบบจะอัปเดตราคาตลาดสดส่งตอน <b>${esc(sched.notifyTime)} น.</b> และแจ้งเตือนซ้ำก่อนปิดรับแทง 1 ชั่วโมง (พิมพ์ <code>/toto</code> ดูโพยล่าสุดได้ทุกเวลา)`,
    ].join('\n');
  }

  // Partial scan (e.g. user sent pairs 1–6 or 7–10 first, still missing some pairs):
  // Show clean analysis of ALL confirmed pairs so far + exact missing pair numbers!
  const confirmedMatches = slate.matches.filter((m) => m.confirmedOn1xBet);
  const dist = computeTicketDistribution(slate.matches, selections, slate.mode);

  const confirmedLines = confirmedMatches.map((m) => {
    const picked = sortOutcomesCanonical(selections[m.id] || [m.recommendedSingle]);
    const pickStr = formatOutcomeCode(picked);
    const covPct = (picked.reduce((acc, o) => acc + m.probs[o], 0) * 100).toFixed(0);
    const pair = formatTotoMatchPairLabel(m);
    const isNew = result.extractedIndices.includes(m.index) ? ' 🆕' : '';
    const syncedVp = getSyncedValuePickOutcome(m, picked);
    const vpNote = syncedVp ? ` | +VP:${syncedVp}` : '';
    return `${String(m.index).padStart(2, '0')}. ${esc(pair)} → <code>${pickStr}</code> (${covPct}%)${vpNote}${isNew}`;
  });

  return [
    `📸 <b>สแกนภาพคูปอง 1xBet สำเร็จ (+${result.extractedCount} คู่)</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `งวด 1xBet: <b>${esc(slate.drawNumber ? `№ ${slate.drawNumber}` : modeCfg.shortTitle)}</b>${slate.closesAtThai ? ` • ปิดรับ ${esc(slate.closesAtThai)}` : ''}`,
    `สถานะคูปอง: ยืนยันตรงงวดแล้ว <b>${slate.confirmedCount}/${modeCfg.matchCount} คู่</b> (งบ ${dist.combinations}x)`,
    ``,
    ...confirmedLines,
    `━━━━━━━━━━━━━━━━━━━━`,
    `⏳ <b>ยังขาดคู่ที่: ${result.missingIndices.join(', ')}</b>`,
    `โยนรูปแคปหน้าจอคู่ที่เหลือเข้ากลุ่มนี้ต่อได้เลย บอทจะรวมครบ ${modeCfg.matchCount} คู่แล้วสรุปโพยเต็มให้อัตโนมัติครับ!`,
  ].join('\n');
}

// ============================================================================
// Dual-Mode Photo Router: ScorePulse TOTO v3.1 vs ThaiPulse Step/Single Odds
//   1. Caption Override: "toto" or "/toto" forces ScorePulse TOTO v3.1 immediately
//   2. Auto-Detect TOTO Screenshot: TOTO keyword, 0/14 or 0/15 counter, № draw badge, or 1/X/2 pool grid -> TOTO v3.1
//   3. Step/Single Mode Fallback: Asian Handicap / Over-Under odds table -> ThaiPulse 2-Strategy Analysis
// ============================================================================

export type TelegramImageRouteMode = 'TOTO' | 'STEP_SINGLE' | 'OTHER';

export interface TelegramImageClassification {
  detectedMode: TelegramImageRouteMode;
  hasTotoKeyword: boolean;
  hasMatchCounter: boolean;
  hasDrawNumberSymbol: boolean;
  hasPool1X2Grid: boolean;
  hasHandicapOrOverUnder: boolean;
  detectedTextSnippets?: string[];
  confidence: number;
  reasonThai: string;
}

export interface TelegramImageRouteDecision {
  mode: TelegramImageRouteMode;
  overrideApplied: boolean;
  reason: string;
}

/**
 * Checks whether a caption or message explicitly forces ScorePulse TOTO v3.1 mode.
 * Matches: "toto", "/toto", "TOTO", "toto 14", "toto 15", "โตโต้", "โทโท", "ทายผล 14/15".
 */
export function hasTotoCaptionOverride(caption?: string): boolean {
  const text = String(caption || '').trim();
  if (!text) return false;
  return /(?:^|[\s,.;:!?()[\]])\/?toto(?:\b|[\d_-])|โตโต้|โทโท|ทายผล\s*1[245]/i.test(text);
}

/**
 * Checks whether a caption or message explicitly forces 2-Strategy Step/Single mode.
 * Matches: "step", "/step", "สเต็ป", "บอลสเต็ป", "บอลเต็ง", "2 กลยุทธ์", "thaipulse".
 */
export function hasStepCaptionOverride(caption?: string): boolean {
  const text = String(caption || '').trim();
  if (!text) return false;
  return /(?:^|[\s,.;:!?()[\]])\/?step(?:\b|[\d_-])|สเต็ป|บอลเต็ง|2\s*กลยุทธ์|thaipulse/i.test(text);
}

/**
 * Deterministic text-pattern detector for 1xBet TOTO coupons (Thai & English):
 *   - TOTO / 1xTOTO / TOTO-15 / แจ็คพอต / แจ็กพอต / พูลจาก / เลขงวด № / เลือกแล้ว: 0/14 / 0/15 / 0/12
 *   - 3 percentage values on 1 X 2 pool buttons (e.g. "51% 25% 24%") without Asian Handicap/O-U
 */
export function detectTotoTextPatternSignals(snippets: string[] = []): {
  matchedHeaderOrCounter: boolean;
  matchedThreePctPattern: boolean;
  matchedLabels: string[];
} {
  const combined = snippets.filter(Boolean).join(' | ');
  if (!combined.trim()) {
    return { matchedHeaderOrCounter: false, matchedThreePctPattern: false, matchedLabels: [] };
  }

  const labels: string[] = [];
  if (/\btoto\b|1xtoto|โตโต้/i.test(combined)) labels.push('คำว่า TOTO');
  if (/แจ็[คก]พอต|jackpot/i.test(combined)) labels.push('คำว่า แจ็คพอต');
  if (/พูลจาก|pool\s*from|พูลรวม/i.test(combined)) labels.push('คำว่า พูลจาก');
  if (/№\s*\d{2,}|เลขงวด/i.test(combined)) labels.push('เลขงวด №');
  if (
    /(?:เลือกแล้ว|selected)\s*[:：]?\s*\d{1,2}\s*\/\s*(12|14|15)|(?<![\d.])0\s*\/\s*(12|14|15)(?!\d)|(?<![\d.])(?:[1-9]|1[0-5])\s*\/\s*(14|15)(?!\d)/i.test(
      combined
    )
  ) {
    labels.push('ตัวนับ เลือกแล้ว: 0/14 หรือ 0/15');
  }

  // Detect 3 percentage values in sequence (e.g. "51% 25% 24%") typical of TOTO 1 X 2 pool cards
  const pctMatches = combined.match(/\b\d{1,2}\s*%/g) || [];
  const matchedThreePctPattern = pctMatches.length >= 3;
  if (matchedThreePctPattern) {
    labels.push('ตัวเลขเปอร์เซ็นต์ 3 ค่าบนปุ่ม 1 X 2');
  }

  return {
    matchedHeaderOrCounter: labels.some((l) => l !== 'ตัวเลขเปอร์เซ็นต์ 3 ค่าบนปุ่ม 1 X 2'),
    matchedThreePctPattern,
    matchedLabels: labels,
  };
}

/**
 * Deterministic 2-Mode Router combining Caption Override + Visual & Text Pattern TOTO Detection:
 *   1. Caption Override: "toto" / "/toto" -> ScorePulse TOTO v3.1; "step" / "/step" -> 2-Strategy Step/Single
 *   2. TOTO Visual & Text Pattern Check BEFORE 2-Strategy:
 *      - Any TOTO header/counter marker (TOTO, แจ็คพอต, พูลจาก, เลขงวด №, เลือกแล้ว: 0/14 / 0/15) -> TOTO v3.1
 *      - OR 1 X 2 buttons with 3 percentages (e.g. 51% 25% 24%) AND NO Asian Handicap / Over-Under -> TOTO v3.1
 *   3. Otherwise if Asian Handicap / Over-Under odds table -> 2-Strategy Step/Single
 *   4. Otherwise -> OTHER
 */
export function resolveImageRouteDecision(params: {
  caption?: string;
  classification?: Partial<TelegramImageClassification> | null;
}): TelegramImageRouteDecision {
  // 1A. Explicit TOTO Caption Override ("toto" / "/toto")
  if (hasTotoCaptionOverride(params.caption)) {
    return {
      mode: 'TOTO',
      overrideApplied: true,
      reason: 'บังคับโหมด ScorePulse TOTO v3.1 จากคำสั่ง Caption (toto / /toto)',
    };
  }

  // 1B. Explicit Step/2-Strategy Caption Override ("step" / "/step")
  if (hasStepCaptionOverride(params.caption)) {
    return {
      mode: 'STEP_SINGLE',
      overrideApplied: true,
      reason: 'บังคับโหมดวิเคราะห์ 2 กลยุทธ์ (บอลเต็ง/สเต็ป) จากคำสั่ง Caption (step)',
    };
  }

  const cls = params.classification;
  if (!cls) {
    return {
      mode: 'OTHER',
      overrideApplied: false,
      reason: 'ไม่สามารถจำแนกประเภทภาพได้',
    };
  }

  // Only scan verbatim text snippets from the image (never cls.reasonThai, which may say "ไม่ใช่โพย TOTO")
  const textScan = detectTotoTextPatternSignals(
    Array.isArray(cls.detectedTextSnippets) ? cls.detectedTextSnippets : []
  );

  // 2A. Strong TOTO Header / Counter / Draw Markers (TOTO, แจ็คพอต, พูลจาก, เลขงวด №, เลือกแล้ว: 0/14 / 0/15)
  const strongTotoSignals: string[] = [];
  if (cls.hasTotoKeyword) strongTotoSignals.push('พบคำว่า TOTO / แจ็คพอต / พูลจาก');
  if (cls.hasMatchCounter) strongTotoSignals.push('พบตัวนับ เลือกแล้ว: 0/14 หรือ 0/15');
  if (cls.hasDrawNumberSymbol) strongTotoSignals.push('พบเลขงวด №');
  if (textScan.matchedHeaderOrCounter) {
    for (const lbl of textScan.matchedLabels) {
      if (lbl !== 'ตัวเลขเปอร์เซ็นต์ 3 ค่าบนปุ่ม 1 X 2' && !strongTotoSignals.includes(lbl)) {
        strongTotoSignals.push(lbl);
      }
    }
  }

  if (strongTotoSignals.length > 0) {
    return {
      mode: 'TOTO',
      overrideApplied: false,
      reason: `ตรวจพบโครงสร้างโพย TOTO (${strongTotoSignals.join(', ')})`,
    };
  }

  // 2B. 1 X 2 Pool Buttons with 3 percentages (e.g. 51% 25% 24%) WITHOUT Asian Handicap / Over-Under odds
  const hasThreePct1X2Pool = Boolean(cls.hasPool1X2Grid || textScan.matchedThreePctPattern);
  const hasHdpOrOu = Boolean(cls.hasHandicapOrOverUnder);
  if ((hasThreePct1X2Pool && !hasHdpOrOu) || cls.detectedMode === 'TOTO') {
    return {
      mode: 'TOTO',
      overrideApplied: false,
      reason:
        hasThreePct1X2Pool && !hasHdpOrOu
          ? 'ตรวจพบปุ่มตัวเลือก 1 X 2 ที่มีตัวเลขเปอร์เซ็นต์ 3 ค่าโดยไม่มีราคาแฮนดิแคป/สูงต่ำ (โหมด TOTO v3.1)'
          : cls.reasonThai || 'ตรวจพบคูปอง TOTO',
    };
  }

  // 3. Regular Asian Handicap / Over-Under Odds Table -> 2-Strategy Step/Single
  if (cls.detectedMode === 'STEP_SINGLE' || hasHdpOrOu) {
    return {
      mode: 'STEP_SINGLE',
      overrideApplied: false,
      reason: cls.reasonThai || 'ตรวจพบตารางราคาต่อรองแฮนดิแคป/สูงต่ำ (โหมดวิเคราะห์ 2 กลยุทธ์)',
    };
  }

  return {
    mode: 'OTHER',
    overrideApplied: false,
    reason: cls.reasonThai || 'ไม่ใช่ภาพคูปอง TOTO หรือตารางราคาบอล',
  };
}

/**
 * Fast multimodal classifier using Gemini Interactions API (gemini-4-hydrogen) to distinguish:
 *   - TOTO (1xBet TOTO 12/14/15 pool coupon)
 *   - STEP_SINGLE (regular Asian Handicap / Over-Under odds table -> 2-Strategy mode)
 *   - OTHER (random images, memes, slips, non-sports)
 */
export async function classifyTelegramFootballImages(
  images: TotoScreenshotInput[]
): Promise<TelegramImageClassification> {
  const ai = getServerGeminiClient();
  if (!ai) {
    return {
      detectedMode: 'TOTO',
      hasTotoKeyword: false,
      hasMatchCounter: false,
      hasDrawNumberSymbol: false,
      hasPool1X2Grid: false,
      hasHandicapOrOverUnder: false,
      detectedTextSnippets: [],
      confidence: 0,
      reasonThai: 'ไม่พบคีย์ AI สำหรับจำแนกภาพ',
    };
  }

  const mediaInputs = (images || [])
    .slice(0, 6)
    .filter((img) => img && typeof img.data === 'string' && img.data.length > 100)
    .map((img) => ({
      type: 'image' as const,
      mime_type: (img.mimeType || 'image/jpeg') as any,
      data: img.data.includes(',') ? img.data.split(',')[1] : img.data,
    }));

  if (mediaInputs.length === 0) {
    return {
      detectedMode: 'OTHER',
      hasTotoKeyword: false,
      hasMatchCounter: false,
      hasDrawNumberSymbol: false,
      hasPool1X2Grid: false,
      hasHandicapOrOverUnder: false,
      detectedTextSnippets: [],
      confidence: 100,
      reasonThai: 'ไม่พบไฟล์ภาพที่ใช้งานได้',
    };
  }

  const classifierPrompt = `Inspect ALL attached screenshot(s) carefully and classify the exact table structure & text patterns:

1. "TOTO" (ScorePulse TOTO v3.1 — 12/14/15 pool coupon):
   Set detectedMode = "TOTO" if ANY image matches EITHER condition:
   - Condition A (Header / Counter / Pool Text): Contains "TOTO", "1xTOTO", "TOTO-15", "แจ็คพอต", "แจ็กพอต", "Jackpot", "พูลจาก", "พูล", draw number "№" (e.g. "№ 1170"), or match counter "เลือกแล้ว: 0/14", "0/14", "0/15", "0/12", "14/14", "15/15".
   - Condition B (Pool Button Structure): Shows numbered fixture cards with "1", "X", "2" buttons labeled with 3 percentage values (e.g. "51%", "25%", "24%") and NO Asian Handicap or Over/Under lines.
   CRITICAL: If Condition A or Condition B is true, ALWAYS set detectedMode = "TOTO" (NEVER "STEP_SINGLE").

2. "STEP_SINGLE" (ThaiPulse 2-Strategy Single/Step odds table):
   Set detectedMode = "STEP_SINGLE" ONLY when NO TOTO pattern exists AND the screenshot shows a regular football betting odds table with Asian Handicap lines (-0.5, -0.5/1, -1, +0.25, ต่อ/รอง, HDP) or Over/Under goal lines (O/U 2.5, 2.5/3, สูง/ต่ำ, 2.75) or standard bookmaker decimal odds (e.g. 1.85, 2.10, 3.40) WITHOUT 1 X 2 pool percentages.

3. "OTHER": Non-betting photos, memes, receipts, bank transfer slips, unrelated chat screenshots.

In detectedTextSnippets, list up to 8 exact short text tokens spotted on screen that prove your classification (e.g. ["TOTO", "แจ็คพอต", "พูลจาก", "№ 1170", "เลือกแล้ว: 0/14", "51% 25% 24%"] or ["HDP -0.75", "O/U 2.5"]).
Return valid JSON strictly matching the schema.`;

  const classificationSchema = {
    type: 'object',
    properties: {
      detectedMode: { type: 'string', enum: ['TOTO', 'STEP_SINGLE', 'OTHER'] },
      hasTotoKeyword: { type: 'boolean' },
      hasMatchCounter: { type: 'boolean' },
      hasDrawNumberSymbol: { type: 'boolean' },
      hasPool1X2Grid: { type: 'boolean' },
      hasHandicapOrOverUnder: { type: 'boolean' },
      detectedTextSnippets: {
        type: 'array',
        items: { type: 'string' },
      },
      confidence: { type: 'number' },
      reasonThai: { type: 'string' },
    },
    required: [
      'detectedMode',
      'hasTotoKeyword',
      'hasMatchCounter',
      'hasDrawNumberSymbol',
      'hasPool1X2Grid',
      'hasHandicapOrOverUnder',
      'detectedTextSnippets',
      'confidence',
      'reasonThai',
    ],
  };

  const attempts: Array<{ model: string; useLowThinking: boolean; delayMs: number }> = [
    { model: 'gemini-4-hydrogen', useLowThinking: true, delayMs: 0 },
    { model: 'gemini-3.5-flash-lite', useLowThinking: false, delayMs: 500 },
  ];

  let rawText = '';
  for (const att of attempts) {
    if (att.delayMs > 0) await new Promise((r) => setTimeout(r, att.delayMs));
    try {
      const interaction = await ai.interactions.create({
        model: att.model,
        input: [...mediaInputs, { type: 'text', text: classifierPrompt }],
        store: false,
        ...(att.useLowThinking ? { generation_config: { thinking_level: 'low' } } : {}),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: classificationSchema,
        },
      });
      rawText = interaction.output_text?.trim() || '';
      if (rawText) break;
    } catch (err: any) {
      const msg = String(err?.message || '');
      const isTransient =
        msg.includes('503') || msg.includes('429') || msg.includes('UNAVAILABLE') || msg.includes('RESOURCE_EXHAUSTED');
      if (!isTransient) {
        console.warn('[TelegramPhotoClassifier] Non-transient error:', msg);
        break;
      }
    }
  }

  try {
    const parsed = JSON.parse(rawText || '{}');
    const modeRaw = String(parsed?.detectedMode || '').toUpperCase();
    const detectedMode: TelegramImageRouteMode =
      modeRaw === 'TOTO' || modeRaw === 'STEP_SINGLE' ? (modeRaw as TelegramImageRouteMode) : 'OTHER';
    return {
      detectedMode,
      hasTotoKeyword: Boolean(parsed?.hasTotoKeyword),
      hasMatchCounter: Boolean(parsed?.hasMatchCounter),
      hasDrawNumberSymbol: Boolean(parsed?.hasDrawNumberSymbol),
      hasPool1X2Grid: Boolean(parsed?.hasPool1X2Grid),
      hasHandicapOrOverUnder: Boolean(parsed?.hasHandicapOrOverUnder),
      detectedTextSnippets: Array.isArray(parsed?.detectedTextSnippets)
        ? parsed.detectedTextSnippets.map((s: unknown) => String(s || '').trim()).filter(Boolean).slice(0, 12)
        : [],
      confidence: Math.max(0, Math.min(100, Number(parsed?.confidence) || 0)),
      reasonThai: String(parsed?.reasonThai || '').trim(),
    };
  } catch {
    return {
      detectedMode: 'OTHER',
      hasTotoKeyword: false,
      hasMatchCounter: false,
      hasDrawNumberSymbol: false,
      hasPool1X2Grid: false,
      hasHandicapOrOverUnder: false,
      detectedTextSnippets: [],
      confidence: 0,
      reasonThai: 'ไม่สามารถอ่านผลจำแนกภาพได้',
    };
  }
}

export interface StepSingleAnalyzedPick {
  matchLabel: string;
  league: string;
  kickoffThai: string;
  marketLine: string;
  recommendedPick: string;
  odds: string;
  confidencePct: number;
  reasonThai: string;
}

export interface StepSingleAnalysisResult {
  ok: boolean;
  isOddsTable: boolean;
  headlineThai: string;
  singlePicks: StepSingleAnalyzedPick[];
  stepParlayPicks: StepSingleAnalyzedPick[];
  estimatedStepOdds: string;
  riskWarningThai: string;
  allMatches: Array<{
    matchLabel: string;
    league: string;
    handicapOrOu: string;
    lean: string;
  }>;
}

/**
 * Fallback ThaiPulse Single & Step (บอลเต็ง/สเต็ป 2 กลยุทธ์) analyzer for regular Asian Handicap / Over-Under screenshots.
 * Powered by Gemini Interactions API (gemini-4-hydrogen, store: false).
 */
export async function analyzeStepSingleOddsScreenshots(
  images: TotoScreenshotInput[]
): Promise<StepSingleAnalysisResult> {
  const ai = getServerGeminiClient();
  if (!ai) {
    throw new Error('ไม่พบคีย์ AI สำหรับวิเคราะห์ตารางราคาบอล');
  }

  const mediaInputs = (images || [])
    .slice(0, 6)
    .filter((img) => img && typeof img.data === 'string' && img.data.length > 100)
    .map((img) => ({
      type: 'image' as const,
      mime_type: (img.mimeType || 'image/jpeg') as any,
      data: img.data.includes(',') ? img.data.split(',')[1] : img.data,
    }));

  if (mediaInputs.length === 0) {
    throw new Error('ไม่พบภาพตารางราคาบอลสำหรับวิเคราะห์');
  }

  const stepPrompt = `You are ThaiPulse VIP Football Analyst. Inspect the attached Asian Handicap / Over-Under football odds table screenshot(s) and produce a disciplined 2-strategy betting analysis in Thai:

1. Extract every visible football match with standardized club names (Thai + English in parentheses, e.g. "อาร์เซน่อล (Arsenal) vs เชลซี (Chelsea)"), league name, kickoff time (if visible), and the visible Asian Handicap (ต่อ/รอง) or Over/Under (สูง/ต่ำ) line.
2. Strategy 1 (singlePicks — บอลเต็งเน้นทำกำไร): Select the top 1 to 2 highest-value, cleanest single picks from the table with exact recommended line (e.g. "ต่อ อาร์เซน่อล -0.75" or "สูง 2.5"), approximate odds, realistic confidencePct (58..76), and concise 1-sentence tactical/xG reasoning in Thai.
3. Strategy 2 (stepParlayPicks — บอลสเต็ปชุดคัดเน้น): Select 2 to 4 complementary picks from the table (or fewer if fewer matches exist) for a balanced accumulator, plus estimatedStepOdds (e.g. "@5.40").
4. riskWarningThai: Flag any trap matches (domestic cups, derby volatility, overly short odds, or high-variance handicap lines) to watch out for.

Return strict JSON matching the schema.`;

  const stepSchema = {
    type: 'object',
    properties: {
      isOddsTable: { type: 'boolean' },
      headlineThai: { type: 'string' },
      singlePicks: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            matchLabel: { type: 'string' },
            league: { type: 'string' },
            kickoffThai: { type: 'string' },
            marketLine: { type: 'string' },
            recommendedPick: { type: 'string' },
            odds: { type: 'string' },
            confidencePct: { type: 'number' },
            reasonThai: { type: 'string' },
          },
          required: ['matchLabel', 'recommendedPick', 'confidencePct', 'reasonThai'],
        },
      },
      stepParlayPicks: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            matchLabel: { type: 'string' },
            league: { type: 'string' },
            kickoffThai: { type: 'string' },
            marketLine: { type: 'string' },
            recommendedPick: { type: 'string' },
            odds: { type: 'string' },
            confidencePct: { type: 'number' },
            reasonThai: { type: 'string' },
          },
          required: ['matchLabel', 'recommendedPick', 'confidencePct', 'reasonThai'],
        },
      },
      estimatedStepOdds: { type: 'string' },
      riskWarningThai: { type: 'string' },
      allMatches: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            matchLabel: { type: 'string' },
            league: { type: 'string' },
            handicapOrOu: { type: 'string' },
            lean: { type: 'string' },
          },
          required: ['matchLabel', 'handicapOrOu', 'lean'],
        },
      },
    },
    required: ['isOddsTable', 'headlineThai', 'singlePicks', 'stepParlayPicks', 'riskWarningThai', 'allMatches'],
  };

  const attempts: Array<{ model: string; useLowThinking: boolean; delayMs: number }> = [
    { model: 'gemini-4-hydrogen', useLowThinking: true, delayMs: 0 },
    { model: 'gemini-3.5-flash-lite', useLowThinking: false, delayMs: 600 },
  ];

  let rawText = '';
  let lastErr: any = null;
  for (const att of attempts) {
    if (att.delayMs > 0) await new Promise((r) => setTimeout(r, att.delayMs));
    try {
      const interaction = await ai.interactions.create({
        model: att.model,
        input: [...mediaInputs, { type: 'text', text: stepPrompt }],
        store: false,
        ...(att.useLowThinking ? { generation_config: { thinking_level: 'low' } } : {}),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: stepSchema,
        },
      });
      rawText = interaction.output_text?.trim() || '';
      if (rawText) break;
    } catch (err: any) {
      lastErr = err;
      const msg = String(err?.message || '');
      const isTransient =
        msg.includes('503') || msg.includes('429') || msg.includes('UNAVAILABLE') || msg.includes('RESOURCE_EXHAUSTED');
      if (!isTransient) throw err;
    }
  }

  if (!rawText) {
    throw lastErr || new Error('เซิร์ฟเวอร์ AI หนาแน่นชั่วคราว กรุณาลองส่งภาพอีกครั้งครับ');
  }

  const parsed = JSON.parse(rawText);
  return {
    ok: true,
    isOddsTable: Boolean(parsed?.isOddsTable),
    headlineThai: String(parsed?.headlineThai || 'วิเคราะห์ตารางราคาบอลเต็ง / สเต็ป (ThaiPulse 2 กลยุทธ์)'),
    singlePicks: Array.isArray(parsed?.singlePicks) ? parsed.singlePicks.slice(0, 3) : [],
    stepParlayPicks: Array.isArray(parsed?.stepParlayPicks) ? parsed.stepParlayPicks.slice(0, 5) : [],
    estimatedStepOdds: String(parsed?.estimatedStepOdds || '').trim(),
    riskWarningThai: String(parsed?.riskWarningThai || '').trim(),
    allMatches: Array.isArray(parsed?.allMatches) ? parsed.allMatches.slice(0, 15) : [],
  };
}

/**
 * Formats a clean, mobile-friendly Telegram HTML reply for ThaiPulse Single/Step (2 กลยุทธ์) odds table analysis.
 */
export function formatTelegramStepSingleReply(result: StepSingleAnalysisResult): string {
  if (!result.isOddsTable || (result.singlePicks.length === 0 && result.stepParlayPicks.length === 0 && result.allMatches.length === 0)) {
    return '';
  }

  const esc = escapeTelegramHtml;
  const lines: string[] = [
    `⚽ <b>[ThaiPulse • โหมดบอลเต็ง / สเต็ป 2 กลยุทธ์]</b>`,
    `<i>${esc(result.headlineThai)}</i>`,
    `━━━━━━━━━━━━━━━━━━━━`,
  ];

  if (result.singlePicks.length > 0) {
    lines.push(`🎯 <b>กลยุทธ์ที่ 1: บอลเต็งเน้นทำกำไร (Single Pick)</b>`);
    result.singlePicks.forEach((p, idx) => {
      const oddsBadge = p.odds ? ` (${esc(p.odds)})` : '';
      const conf = Math.max(50, Math.min(85, Math.round(Number(p.confidencePct) || 65)));
      lines.push(
        `  ${idx + 1}) <b>${esc(p.matchLabel)}</b>${p.league ? ` [${esc(p.league)}]` : ''}\n` +
          `     👉 แนะนำ: <code>${esc(p.recommendedPick)}</code>${oddsBadge} • มั่นใจ <b>${conf}%</b>\n` +
          `     💡 ${esc(p.reasonThai)}`
      );
    });
    lines.push(``);
  }

  if (result.stepParlayPicks.length > 0) {
    const stepHeader = result.estimatedStepOdds
      ? `🔥 <b>กลยุทธ์ที่ 2: บอลสเต็ป ${result.stepParlayPicks.length} คู่ (${esc(result.estimatedStepOdds)})</b>`
      : `🔥 <b>กลยุทธ์ที่ 2: บอลสเต็ปชุดคัดเน้น (${result.stepParlayPicks.length} คู่)</b>`;
    lines.push(stepHeader);
    result.stepParlayPicks.forEach((p, idx) => {
      const conf = Math.max(50, Math.min(85, Math.round(Number(p.confidencePct) || 62)));
      lines.push(
        `  ${idx + 1}. ${esc(p.matchLabel)} → <code>${esc(p.recommendedPick)}</code> (${conf}%)`
      );
    });
    lines.push(``);
  }

  if (result.allMatches.length > 0) {
    lines.push(`📋 <b>สรุปตารางราคาที่สแกนได้ (${result.allMatches.length} คู่):</b>`);
    result.allMatches.forEach((m, idx) => {
      lines.push(
        `${String(idx + 1).padStart(2, '0')}. ${esc(m.matchLabel)} (${esc(m.handicapOrOu)}) → <code>${esc(m.lean)}</code>`
      );
    });
    lines.push(``);
  }

  if (result.riskWarningThai) {
    lines.push(`⚠️ <b>จุดควรระวัง:</b> ${esc(result.riskWarningThai)}`);
  }

  lines.push(`━━━━━━━━━━━━━━━━━━━━`);
  lines.push(`💡 <i>พิมพ์ <code>toto</code> ในคำอธิบายภาพเพื่อบังคับเข้าโหมด ScorePulse TOTO v3.1 หรือพิมพ์ <code>step</code> เพื่อบังคับโหมด 2 กลยุทธ์ครับ</i>`);

  return lines.join('\n');
}

// ============================================================================
// 1-Hour Pre-Close TOTO Reminder Engine (Vercel Cron /api/cron/toto-reminder + Node Ticker)
// ============================================================================

const TOTO_REMINDER_STATE_FILE = path.join(RUNTIME_DATA_DIR, '.toto-reminder-state.json');

interface TotoReminderState {
  remindedDrawKeys: Record<string, string>; // key -> ISO sentAt
}

function loadReminderState(): TotoReminderState {
  try {
    if (fs.existsSync(TOTO_REMINDER_STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(TOTO_REMINDER_STATE_FILE, 'utf-8'));
      if (parsed && typeof parsed.remindedDrawKeys === 'object') {
        return { remindedDrawKeys: parsed.remindedDrawKeys };
      }
    }
  } catch {
    // ignore
  }
  return { remindedDrawKeys: {} };
}

function saveReminderState(state: TotoReminderState): void {
  try {
    fs.writeFileSync(TOTO_REMINDER_STATE_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[TotoReminder] Failed saving .toto-reminder-state.json:', err);
  }
}

export interface TotoPreCloseReminderResult {
  ok: boolean;
  dispatched: boolean;
  remindedDraws: Array<{ mode: TotoMode; drawNumber?: string; minutesRemaining: number }>;
  checkedDraws: Array<{
    mode: TotoMode;
    drawNumber?: string;
    closesAtThai?: string;
    closesAtIsoUtc?: string;
    minutesRemaining: number | null;
    alreadyReminded: boolean;
  }>;
  message: string;
}

let isReminderTickRunning = false;

/**
 * Checks all saved active TOTO draws and sends a 1-hour pre-close Telegram HTML alert
 * (when 0 < minutesUntilClose <= 65, or immediately when forceDispatch=true).
 */
export async function runTotoPreCloseReminderTick(
  forceDispatch = false,
  targetMode?: TotoMode,
  windowMinutes = 65
): Promise<TotoPreCloseReminderResult> {
  if (isReminderTickRunning && !forceDispatch) {
    return {
      ok: true,
      dispatched: false,
      remindedDraws: [],
      checkedDraws: [],
      message: 'กำลังตรวจสอบรอบแจ้งเตือนก่อนปิดรับแทงอยู่',
    };
  }

  const tg = loadTelegramConfig();
  if (!tg.botToken || !tg.chatId) {
    return {
      ok: false,
      dispatched: false,
      remindedDraws: [],
      checkedDraws: [],
      message: 'ยังไม่ได้ตั้งค่า Telegram Bot Token หรือ Chat ID กลุ่ม',
    };
  }

  isReminderTickRunning = true;
  try {
    const reminderState = loadReminderState();
    const sched = loadTotoScheduleConfig();
    const modesToCheck: TotoMode[] = targetMode
      ? [targetMode]
      : ['TOTO_FOOTBALL_14', 'TOTO_15', 'FREE_TOTO_12'];

    const checkedDraws: TotoPreCloseReminderResult['checkedDraws'] = [];
    const remindedDraws: TotoPreCloseReminderResult['remindedDraws'] = [];
    const nowMs = Date.now();

    for (const m of modesToCheck) {
      const coupon = loadActiveTotoCoupon(m);
      if (!coupon || !coupon.matches || coupon.matches.length === 0) continue;

      const closeIso = coupon.closesAtIsoUtc || parseThaiCloseTimeToIsoUtc(coupon.closesAtThai);
      const closeMs = closeIso ? Date.parse(closeIso) : NaN;
      const minutesRemaining = !Number.isNaN(closeMs) ? Math.round((closeMs - nowMs) / 60000) : null;
      const drawKey = `${m}:${coupon.drawNumber || closeIso || 'active'}`;
      const alreadyReminded = Boolean(reminderState.remindedDrawKeys[drawKey]);

      checkedDraws.push({
        mode: m,
        drawNumber: coupon.drawNumber,
        closesAtThai: coupon.closesAtThai,
        closesAtIsoUtc: closeIso || undefined,
        minutesRemaining,
        alreadyReminded,
      });

      const isWithinReminderWindow =
        minutesRemaining !== null && minutesRemaining > 0 && minutesRemaining <= windowMinutes;

      const shouldSend =
        (forceDispatch && (!targetMode || targetMode === m)) ||
        (isWithinReminderWindow && !alreadyReminded);

      if (!shouldSend) continue;

      const slate = await fetchLiveTotoSlate(m, true);
      const modeCfg = TOTO_MODE_CONFIGS[m];
      const effectiveMax = modeCfg.allowMultiCoverage ? sched.maxCombinations : 1;
      const selections = optimizeTotoTicket(slate.matches, m, sched.strategy, effectiveMax, true);
      const reducedPlan = modeCfg.allowMultiCoverage
        ? buildReducedSystemPlan({
            matches: slate.matches,
            mode: m,
            strategy: sched.strategy,
            setCount: 8,
            stakePerSet: sched.stakePerCombo,
            enforceDrawQuota: true,
          })
        : undefined;

      const countdownLabel =
        minutesRemaining !== null && minutesRemaining > 0
          ? minutesRemaining >= 120
            ? `เหลือเวลา ${Math.floor(minutesRemaining / 60)} ชม. ${minutesRemaining % 60} นาที`
            : `เหลือเวลาอีก ~${minutesRemaining} นาที ก่อนปิดรับแทง!`
          : 'แจ้งเตือนตรวจโพยก่อนปิดรับแทง 1xBet!';

      const htmlMsg = formatTotoTicketText({
        mode: m,
        strategy: sched.strategy,
        matches: slate.matches,
        selections,
        stakePerCombo: modeCfg.allowMultiCoverage ? sched.stakePerCombo : 0,
        drawNumber: slate.drawNumber,
        closesAtThai: slate.closesAtThai,
        jackpotThb: slate.jackpotThb,
        reducedPlan,
        reminderHeadline: `ย้ำเตือน TOTO 1xBet (${countdownLabel})`,
        html: true,
      });

      const sendRes = await sendTelegramMessage(tg.botToken, tg.chatId, htmlMsg, {
        inline_keyboard: [
          [
            { text: '📥 โหลดข้อมูลรอบต่อไป', callback_data: `toto_next:${m}` },
            { text: '🏁 ตรวจผลงวดล่าสุด', callback_data: `toto_check:${m}` },
          ],
          [{ text: '🔄 อัปเดตราคาสดรอบนี้', callback_data: `toto_now:${m}` }],
        ],
      });
      if (sendRes.migratedChatId) {
        saveTelegramConfig({ ...tg, chatId: sendRes.migratedChatId });
      }

      if (!forceDispatch) {
        reminderState.remindedDrawKeys[drawKey] = new Date().toISOString();
        saveReminderState(reminderState);
      }

      remindedDraws.push({
        mode: m,
        drawNumber: slate.drawNumber,
        minutesRemaining: minutesRemaining ?? 0,
      });

      // On manual force without targetMode, send only the primary active draw to avoid double spam
      if (forceDispatch && !targetMode) break;
    }

    const message =
      remindedDraws.length > 0
        ? `ส่งแจ้งเตือนก่อนปิดรับแทงสำเร็จ ${remindedDraws.length} งวด (${remindedDraws.map((d) => `${TOTO_MODE_CONFIGS[d.mode].shortTitle}${d.drawNumber ? ` № ${d.drawNumber}` : ''}`).join(', ')})`
        : checkedDraws.length > 0
        ? `พบโพยที่บันทึกไว้ ${checkedDraws.length} งวด — ยังไม่ถึงช่วงแจ้งเตือนก่อนปิดรับแทง (${Math.round(windowMinutes / 60)} ชม.)`
        : 'ยังไม่พบโพย TOTO ที่บันทึกไว้สำหรับแจ้งเตือนก่อนปิดรับแทง';

    return {
      ok: true,
      dispatched: remindedDraws.length > 0,
      remindedDraws,
      checkedDraws,
      message,
    };
  } finally {
    isReminderTickRunning = false;
  }
}

/**
 * Builds a live Next-Day TOTO slate exclusively from tomorrow's Bangkok operational date
 * real ESPN football fixtures (extending into +2 days only if fewer than matchCount games exist),
 * ready for instant Telegram HTML dispatch.
 */
export async function buildNextDayTotoSlate(
  mode: TotoMode = 'TOTO_FOOTBALL_14'
): Promise<{
  slate: LiveTotoSlateResponse;
  nextDayDateKey: string;
  nextDayThaiLabel: string;
  exactNextDayCount: number;
}> {
  const cfg = TOTO_MODE_CONFIGS[mode] || TOTO_MODE_CONFIGS.TOTO_FOOTBALL_14;
  const bkk = getBangkokServerTime(new Date());
  const [y, m, d] = bkk.operationalDateKey.split('-').map(Number);
  const nextUtc = new Date(Date.UTC(y, m - 1, d + 1));
  const nextDayDateKey = `${nextUtc.getUTCFullYear()}-${String(nextUtc.getUTCMonth() + 1).padStart(2, '0')}-${String(nextUtc.getUTCDate()).padStart(2, '0')}`;
  const thaiMonths = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const nextDayThaiLabel = `${nextUtc.getUTCDate()} ${thaiMonths[nextUtc.getUTCMonth()]} ${nextUtc.getUTCFullYear() + 543}`;

  // Bangkok operational day for nextDayDateKey: 06:00 BKK on nextDayDateKey -> 05:59 BKK on nextDayDateKey+1
  const nextOpStartMs = Date.UTC(y, m - 1, d + 1, 6 - 7, 0, 0);
  const nextOpEndMs = nextOpStartMs + 24 * 3600 * 1000;

  const pool = await fetchEspnFixturePool(false);
  const exactNextDay = pool
    .filter((f) => f.kickoffMs >= nextOpStartMs && f.kickoffMs < nextOpEndMs)
    .sort((a, bMatch) => bMatch.priority - a.priority || a.kickoffMs - bMatch.kickoffMs);

  const chosen: EspnPoolFixture[] = [...exactNextDay.slice(0, cfg.matchCount)];
  const usedIds = new Set(chosen.map((f) => f.id));

  // If fewer than matchCount games exist in tomorrow's 24h window, top up with following-day (+2d) fixtures in chronological order
  if (chosen.length < cfg.matchCount) {
    const followingDays = pool
      .filter((f) => f.kickoffMs >= nextOpEndMs && !usedIds.has(f.id))
      .sort((a, bMatch) => a.kickoffMs - bMatch.kickoffMs || bMatch.priority - a.priority);
    for (const f of followingDays) {
      if (chosen.length >= cfg.matchCount) break;
      chosen.push(f);
      usedIds.add(f.id);
    }
  }

  chosen.sort((a, bMatch) => a.kickoffMs - bMatch.kickoffMs);

  const rawMatches: TotoRawMatchInput[] = chosen.map((f, idx) => ({
    id: `nextday-${nextDayDateKey}-${idx + 1}`,
    index: idx + 1,
    league: f.league,
    leagueSlug: f.leagueSlug,
    kickoffIsoUtc: f.kickoffIsoUtc,
    kickoffThai: f.kickoffThai,
    homeTeam: f.homeTeam,
    awayTeam: f.awayTeam,
    homeCode: f.homeCode,
    awayCode: f.awayCode,
    homeRecord: f.homeRecord,
    awayRecord: f.awayRecord,
    homeFormRecentFirst: f.homeFormRecentFirst,
    awayFormRecentFirst: f.awayFormRecentFirst,
    homeML: f.homeML,
    drawML: f.drawML,
    awayML: f.awayML,
    overUnder: f.overUnder,
    isLiveSynced: true,
    confirmedOn1xBet: false,
  }));

  const analyzed = analyzeTotoSlate(rawMatches, 4);
  const exactNextDayCount = chosen.filter((f) => f.kickoffMs >= nextOpStartMs && f.kickoffMs < nextOpEndMs).length;

  return {
    nextDayDateKey,
    nextDayThaiLabel,
    exactNextDayCount,
    slate: {
      mode,
      drawLabel: `โปรแกรมวันถัดไป ${nextDayThaiLabel} (${analyzed.length} คู่จากตลาดสด)`,
      drawNumber: undefined,
      closesAtThai: `${nextDayThaiLabel}`,
      jackpotThb: undefined,
      isCustomSynced: false,
      confirmedCount: 0,
      syncedAtBkk: bkk.formattedTime,
      totalFixturesScanned: pool.length,
      matches: analyzed,
    },
  };
}

// ============================================================================
// Persistent TOTO Slip History & Post-Match Result Tracking Store (v3.1)
// ============================================================================

const TOTO_HISTORY_FILE = path.join(RUNTIME_DATA_DIR, '.toto-history.json');
const MAX_TOTO_HISTORY_ENTRIES = 40;

let inMemoryTotoHistory: TotoHistoryEntry[] | null = null;

function writeTotoHistoryFile(entries: TotoHistoryEntry[]): void {
  inMemoryTotoHistory = entries;
  try {
    fs.writeFileSync(TOTO_HISTORY_FILE, JSON.stringify(entries, null, 2), 'utf8');
  } catch (err) {
    console.warn('[TotoHistory] Failed writing .toto-history.json:', err);
  }
}

export function loadTotoHistory(): TotoHistoryEntry[] {
  if (inMemoryTotoHistory) {
    return inMemoryTotoHistory.map((e) => evaluateTotoHistoryEntry(e));
  }
  try {
    if (fs.existsSync(TOTO_HISTORY_FILE)) {
      const raw = JSON.parse(fs.readFileSync(TOTO_HISTORY_FILE, 'utf8'));
      if (Array.isArray(raw)) {
        const evaluated = raw.map((e) => evaluateTotoHistoryEntry(e as TotoHistoryEntry));
        inMemoryTotoHistory = evaluated;
        return evaluated;
      }
    }
  } catch (err) {
    console.warn('[TotoHistory] Failed reading .toto-history.json:', err);
  }
  inMemoryTotoHistory = [];
  return [];
}

export function recordTotoHistoryFromDispatch(params: {
  source: 'MANUAL_TELEGRAM' | 'NEXT_DAY_TELEGRAM' | 'SCHEDULED_TELEGRAM';
  mode: TotoMode;
  strategy: TotoStrategy;
  matches: TotoAnalyzedMatch[];
  selections: TotoSelectionMap;
  stakePerCombo: number;
  drawNumber?: string;
  drawLabel?: string;
  closesAtThai?: string;
  jackpotThb?: string;
  reducedPlan?: ReducedSystemPlan;
}): TotoHistoryEntry {
  const {
    source,
    mode,
    strategy,
    matches,
    selections,
    stakePerCombo,
    drawNumber,
    drawLabel,
    closesAtThai,
    jackpotThb,
    reducedPlan,
  } = params;

  const cfg = TOTO_MODE_CONFIGS[mode];
  const dist = computeTicketDistribution(matches, selections, mode);
  const now = new Date();
  const bkk = getBangkokServerTime(now);

  const matchSnapshots: TotoHistoryMatchSnapshot[] = matches.map((m) => ({
    index: m.index,
    id: m.id,
    league: m.league,
    homeTeam: m.homeTeam,
    awayTeam: m.awayTeam,
    homeTeamThai: m.homeTeamThai,
    awayTeamThai: m.awayTeamThai,
    kickoffThai: m.kickoffThai,
    isDynamicBanker: m.isDynamicBanker,
    isCoreMatch: m.isCoreMatch,
    recommendedSingle: m.recommendedSingle,
  }));

  const setSnapshots: TotoHistorySetSnapshot[] = reducedPlan
    ? reducedPlan.sets.map((s) => ({
        setNumber: s.setNumber,
        picks: [...s.picks],
        codeString: s.codeString,
        drawCount: s.drawCount,
        coreAgreementPct: s.coreAgreementPct,
        expectedHits: s.expectedHits,
      }))
    : [
        (() => {
          const singlePicks: TotoOutcome[] = matches.map((m) => {
            const picked = sortOutcomesCanonical(selections[m.id] || [m.recommendedSingle]);
            return picked[0] || m.recommendedSingle;
          });
          const coreMatches = matches.filter((m) => m.isCoreMatch);
          const coreHits = coreMatches.filter((m, idx) => {
            const pos = matches.findIndex((x) => x.id === m.id);
            return pos >= 0 ? singlePicks[pos] === m.recommendedSingle : singlePicks[idx] === m.recommendedSingle;
          }).length;
          return {
            setNumber: 1,
            picks: singlePicks,
            codeString: matches
              .map((m) => formatOutcomeCode(sortOutcomesCanonical(selections[m.id] || [m.recommendedSingle])))
              .join('-'),
            drawCount: singlePicks.filter((p) => p === 'X').length,
            coreAgreementPct:
              coreMatches.length > 0 ? Number(((coreHits / coreMatches.length) * 100).toFixed(1)) : 100,
            expectedHits: dist.expectedHits,
          };
        })(),
      ];

  const entry: TotoHistoryEntry = evaluateTotoHistoryEntry({
    id: `toto-hist-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAtIso: now.toISOString(),
    createdAtThai: `${bkk.formattedDate} ${bkk.formattedTime} น.`,
    source,
    mode,
    strategy,
    drawNumber: drawNumber || undefined,
    drawLabel: drawLabel || (drawNumber ? `${cfg.shortTitle} งวด № ${drawNumber}` : cfg.shortTitle),
    closesAtThai: closesAtThai || undefined,
    jackpotThb: jackpotThb || undefined,
    matchCount: matches.length,
    minPrizeHits: cfg.minPrizeHits,
    setCount: setSnapshots.length,
    stakePerSet: reducedPlan ? reducedPlan.stakePerSet : stakePerCombo,
    totalCost: reducedPlan ? reducedPlan.totalCost : dist.combinations * stakePerCombo,
    unionMinPrizeProbPct: reducedPlan ? reducedPlan.unionMinPrizeProbPct : dist.minPrizeProbPct,
    unionMidTierProbPct: reducedPlan ? reducedPlan.unionMidTierProbPct : dist.midTierProbPct,
    isHighRiskRound: reducedPlan ? reducedPlan.isHighRiskRound : dist.minPrizeProbPct < 45,
    bankerIndices: reducedPlan
      ? reducedPlan.bankerIndices
      : matches.filter((m) => m.isDynamicBanker).map((m) => m.index),
    coreIndices: reducedPlan
      ? reducedPlan.coreIndices
      : matches.filter((m) => m.isCoreMatch).map((m) => m.index),
    matches: matchSnapshots,
    sets: setSnapshots,
    actualResults: {},
    actualScores: {},
    status: 'PENDING',
    settledMatchCount: 0,
    bestSetHits: 0,
    bestSetNumber: null,
    coreSetHits: 0,
    prizeWinningSets: 0,
    telegramSent: true,
    resultTelegramSent: false,
  });

  const existing = loadTotoHistory();
  const updated = [entry, ...existing].slice(0, MAX_TOTO_HISTORY_ENTRIES);
  writeTotoHistoryFile(updated);
  return entry;
}

export function updateTotoHistoryResults(
  entryId: string,
  incomingResults: Record<number, TotoOutcome | null>,
  extra?: {
    actualScores?: Record<number, string>;
    resultCheckedAtIso?: string;
    resultTelegramSent?: boolean;
    resultTelegramSentAtIso?: string;
    resultSources?: Array<{ url: string; title?: string }>;
  }
): TotoHistoryEntry | null {
  const existing = loadTotoHistory();
  const idx = existing.findIndex((e) => e.id === entryId);
  if (idx === -1) return null;

  const cleaned: Record<number, TotoOutcome | null> = {};
  for (const [k, v] of Object.entries(incomingResults || {})) {
    const numKey = Number(k);
    if (!Number.isInteger(numKey) || numKey < 1 || numKey > 20) continue;
    if (v === '1' || v === 'X' || v === '2') {
      cleaned[numKey] = v;
    } else if (v === null) {
      cleaned[numKey] = null;
    }
  }

  const cleanedScores: Record<number, string> = { ...(existing[idx].actualScores || {}) };
  if (extra?.actualScores) {
    for (const [k, v] of Object.entries(extra.actualScores)) {
      const numKey = Number(k);
      if (Number.isInteger(numKey) && typeof v === 'string' && v.trim()) {
        cleanedScores[numKey] = v.trim();
      }
    }
  }

  const nextEntry = evaluateTotoHistoryEntry({
    ...existing[idx],
    actualResults: {
      ...(existing[idx].actualResults || {}),
      ...cleaned,
    },
    actualScores: cleanedScores,
    ...(extra?.resultCheckedAtIso ? { resultCheckedAtIso: extra.resultCheckedAtIso } : {}),
    ...(extra?.resultTelegramSent !== undefined ? { resultTelegramSent: extra.resultTelegramSent } : {}),
    ...(extra?.resultTelegramSentAtIso
      ? { resultTelegramSentAtIso: extra.resultTelegramSentAtIso }
      : {}),
    ...(extra?.resultSources && extra.resultSources.length > 0
      ? { resultSources: extra.resultSources }
      : {}),
  });

  const updated = [...existing];
  updated[idx] = nextEntry;
  writeTotoHistoryFile(updated);
  return nextEntry;
}

export function deleteTotoHistoryEntry(entryId: string): boolean {
  const existing = loadTotoHistory();
  const next = existing.filter((e) => e.id !== entryId);
  if (next.length === existing.length) return false;
  writeTotoHistoryFile(next);
  return true;
}

// ============================================================================
// Auto-Result Checker Engine (Vercel Cron /api/cron/check-results — 01:00 UTC)
// Dual-Source: 1) ESPN Football API 90-Min FT Scores -> 2) Gemini Google Search
// ============================================================================

interface EspnCompletedFixture {
  id: string;
  league: string;
  kickoffIsoUtc: string;
  homeTeam: string;
  awayTeam: string;
  homeScore90: number;
  awayScore90: number;
  scoreLabel: string;
  outcome: TotoOutcome;
}

function getRecentPastDateStringsBkk(daysBack = 5): string[] {
  const now = new Date();
  const out: string[] = [];
  // Include today + past N days in Asia/Bangkok timezone (YYYYMMDD)
  for (let offset = 0; offset <= daysBack; offset++) {
    const d = new Date(now.getTime() - offset * 24 * 3600 * 1000);
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Bangkok',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
    out.push(fmt.replace(/-/g, ''));
  }
  return out;
}

function extractExtraDatesFromKickoffLabels(matches: TotoHistoryMatchSnapshot[]): string[] {
  const dates = new Set<string>();
  for (const m of matches) {
    const label = String(m.kickoffThai || '');
    // Match DD.MM.YYYY or DD/MM/YYYY
    const dm = label.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
    if (dm) {
      const dd = dm[1].padStart(2, '0');
      const mm = dm[2].padStart(2, '0');
      let yyyy = parseInt(dm[3], 10);
      if (yyyy > 2400) yyyy -= 543; // Buddhist Era -> Gregorian
      if (yyyy >= 2024 && yyyy <= 2030) {
        dates.add(`${yyyy}${mm}${dd}`);
      }
    }
  }
  return Array.from(dates);
}

/**
 * Fetches officially completed 90-minute football match scores from ESPN public scoreboards
 * across all major European & international leagues.
 */
async function fetchEspnCompletedMatchScores(
  targetMatches: TotoHistoryMatchSnapshot[]
): Promise<EspnCompletedFixture[]> {
  const dateSet = new Set<string>([
    ...getRecentPastDateStringsBkk(4),
    ...extractExtraDatesFromKickoffLabels(targetMatches),
  ]);
  const dates = Array.from(dateSet).slice(0, 7);
  const seenIds = new Set<string>();
  const completedFixtures: EspnCompletedFixture[] = [];

  const tasks: Array<Promise<{ lg: TotoLeagueSpec; events: any[] }>> = [];
  for (const yyyymmdd of dates) {
    for (const lg of TOTO_LEAGUES) {
      tasks.push(fetchLeagueEvents(lg.slug, yyyymmdd).then((events) => ({ lg, events })));
    }
  }

  const results = await Promise.all(tasks);
  for (const { lg, events } of results) {
    for (const ev of events) {
      const evId = String(ev?.id || '');
      if (!evId || seenIds.has(evId)) continue;

      const comp = ev?.competitions?.[0];
      if (!comp) continue;

      const statusType = comp?.status?.type || {};
      const state = String(statusType.state || '').toLowerCase();
      const statusName = String(statusType.name || '').toUpperCase();
      const shortDetail = String(statusType.shortDetail || '').toUpperCase();
      const isCompleted = Boolean(statusType.completed) && state === 'post';

      if (!isCompleted) continue;
      if (
        statusName.includes('POSTPONED') ||
        statusName.includes('CANCELED') ||
        statusName.includes('CANCELLED') ||
        statusName.includes('ABANDONED')
      ) {
        continue;
      }

      const competitors: any[] = Array.isArray(comp.competitors) ? comp.competitors : [];
      const home = competitors.find((c) => c.homeAway === 'home');
      const away = competitors.find((c) => c.homeAway === 'away');
      if (!home?.team?.displayName || !away?.team?.displayName) continue;

      const rawHomeScore = Number(home.score);
      const rawAwayScore = Number(away.score);
      if (!Number.isFinite(rawHomeScore) || !Number.isFinite(rawAwayScore)) continue;

      // TOTO 1X2 rules ALWAYS grade on 90-minute regular time!
      // If match went to Extra Time (AET) or Penalties (PEN/PK), 90-min regular time ended in a Draw (X).
      const wentPast90 =
        statusName.includes('AET') ||
        statusName.includes('PEN') ||
        statusName.includes('SHOOTOUT') ||
        shortDetail.includes('AET') ||
        shortDetail.includes('PEN') ||
        shortDetail.includes('PK');

      let homeScore90 = Math.round(rawHomeScore);
      let awayScore90 = Math.round(rawAwayScore);
      let outcome: TotoOutcome;
      let scoreLabel: string;

      if (wentPast90) {
        // In extra time / penalty shootout, 90-minute regular time was level (Draw = X)
        const minGoals = Math.min(homeScore90, awayScore90);
        homeScore90 = minGoals;
        awayScore90 = minGoals;
        outcome = 'X';
        scoreLabel = `${minGoals}-${minGoals} (90m)`;
      } else {
        outcome = homeScore90 > awayScore90 ? '1' : homeScore90 < awayScore90 ? '2' : 'X';
        scoreLabel = `${homeScore90}-${awayScore90}`;
      }

      seenIds.add(evId);
      completedFixtures.push({
        id: evId,
        league: lg.name,
        kickoffIsoUtc: String(ev?.date || comp?.date || ''),
        homeTeam: String(home.team.displayName),
        awayTeam: String(away.team.displayName),
        homeScore90,
        awayScore90,
        scoreLabel,
        outcome,
      });
    }
  }

  return completedFixtures;
}

function matchCompletedFixtureFromEspn(
  m: TotoHistoryMatchSnapshot,
  pool: EspnCompletedFixture[]
): EspnCompletedFixture | null {
  const homeQuery = `${m.homeTeam} ${m.homeTeamThai || ''}`;
  const awayQuery = `${m.awayTeam} ${m.awayTeamThai || ''}`;
  let best: EspnCompletedFixture | null = null;
  let bestScore = 0;

  for (const cand of pool) {
    const hs = teamSimilarityScore(homeQuery, cand.homeTeam);
    const as = teamSimilarityScore(awayQuery, cand.awayTeam);
    if (hs >= 0.6 && as >= 0.6) {
      const combined = (hs + as) / 2;
      if (combined > bestScore) {
        bestScore = combined;
        best = cand;
      }
    }
  }
  return best;
}

/**
 * Uses Gemini Interactions API (`gemini-4-hydrogen`) with Google Search Grounding
 * to look up official 90-minute full-time results for any matches not yet resolved by ESPN.
 * Strictly refuses to guess scores for upcoming, live, or postponed fixtures.
 */
async function lookupUnresolvedMatchesWithGeminiSearch(
  unresolved: TotoHistoryMatchSnapshot[],
  drawContext: string
): Promise<{
  resolved: Record<number, { outcome: TotoOutcome; scoreLabel: string }>;
  sources: Array<{ url: string; title?: string }>;
}> {
  const resolved: Record<number, { outcome: TotoOutcome; scoreLabel: string }> = {};
  const sources: Array<{ url: string; title?: string }> = [];
  if (unresolved.length === 0) return { resolved, sources };

  const ai = getServerGeminiClient();
  if (!ai) {
    return { resolved, sources };
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const matchListText = unresolved
    .map((m) => {
      const h = normalizeTotoClubPair(m.homeTeam, m.homeTeamThai);
      const a = normalizeTotoClubPair(m.awayTeam, m.awayTeamThai);
      const thaiNote = h.thai && a.thai ? ` (Thai: ${h.thai} vs ${a.thai})` : '';
      return `#${m.index} | League: ${m.league} | Kickoff: ${m.kickoffThai || 'recent'} | ${h.en} vs ${a.en}${thaiNote}`;
    })
    .join('\n');

  const prompt = `Today's date is ${todayIso}. Context: ${drawContext}.
Search Google for the official FINAL 90-MINUTE REGULAR TIME football score (NOT including extra time or penalty shootouts) for each of the following matches:

${matchListText}

STRICT RULES:
1. Only set "finished": true when you have verified the official FULL-TIME 90-minute final score from reliable sports results.
2. If a match has NOT been played yet, is currently live, was postponed/abandoned, or you cannot verify the final score with certainty, MUST set "finished": false, "homeScore90": null, "awayScore90": null, "outcome": null. NEVER guess or fabricate a score!
3. For finished matches, compute 90-minute outcome: "1" if homeScore90 > awayScore90, "X" if homeScore90 == awayScore90, "2" if homeScore90 < awayScore90.
4. Reply ONLY with a valid JSON object matching this exact structure:
{
  "results": [
    { "index": 1, "finished": true, "homeScore90": 2, "awayScore90": 1, "outcome": "1" },
    { "index": 2, "finished": false, "homeScore90": null, "awayScore90": null, "outcome": null }
  ]
}`;

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: prompt,
      tools: [{ type: 'google_search' }],
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    // Extract grounded web citation URLs from interaction.steps
    const seenUrls = new Set<string>();
    for (const step of interaction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url && !seenUrls.has(ann.url)) {
                seenUrls.add(ann.url);
                sources.push({ url: ann.url, title: ann.title });
              }
            }
          }
        }
      }
    }

    const rawText = String(interaction.output_text || '').trim();
    if (!rawText) return { resolved, sources };

    // Extract JSON block cleanly (supports raw JSON or ```json ... ``` fenced output)
    const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const jsonCandidate = fenced ? fenced[1].trim() : rawText;
    const firstBrace = jsonCandidate.indexOf('{');
    const lastBrace = jsonCandidate.lastIndexOf('}');
    if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
      return { resolved, sources };
    }

    const parsed = JSON.parse(jsonCandidate.slice(firstBrace, lastBrace + 1));
    const items: any[] = Array.isArray(parsed?.results) ? parsed.results : [];
    const allowedIndices = new Set(unresolved.map((u) => u.index));

    for (const item of items) {
      const idx = Number(item?.index);
      if (!allowedIndices.has(idx) || item?.finished !== true) continue;

      const hs = Number(item?.homeScore90);
      const as = Number(item?.awayScore90);
      if (!Number.isInteger(hs) || !Number.isInteger(as) || hs < 0 || as < 0 || hs > 20 || as > 20) {
        continue;
      }

      // Compute authoritative 1 / X / 2 directly from verified 90-minute goals
      const computedOutcome: TotoOutcome = hs > as ? '1' : hs < as ? '2' : 'X';
      resolved[idx] = {
        outcome: computedOutcome,
        scoreLabel: `${hs}-${as}`,
      };
    }
  } catch (err) {
    console.warn('[AutoResultChecker] Gemini Search grounding lookup failed:', err);
  }

  return { resolved, sources: sources.slice(0, 8) };
}

export interface AutoCheckSingleDrawReport {
  entryId: string;
  drawLabel: string;
  drawNumber?: string;
  matchCount: number;
  settledMatchCount: number;
  pendingIndices: number[];
  status: 'PENDING' | 'PARTIAL' | 'SETTLED';
  bestSetHits: number;
  bestSetNumber: number | null;
  coreSetHits: number;
  prizeWinningSets: number;
  resolvedViaEspn: number;
  resolvedViaGeminiSearch: number;
  telegramReportSent: boolean;
  skippedReason?: string;
  sourcesCount: number;
}

export interface AutoCheckTotoResultsSummary {
  ok: boolean;
  checkedCount: number;
  completedCount: number;
  skippedIncompleteCount: number;
  telegramReportsSent: number;
  results: AutoCheckSingleDrawReport[];
  message: string;
}

let isAutoResultCheckRunning = false;

/**
 * Automatic Result Checker for Vercel Cron (/api/cron/check-results — daily 01:00 UTC / 08:00 ICT)
 * and manual on-demand UI triggers:
 *   1. Inspects all saved TOTO History draws whose Telegram grading report has not been sent yet
 *   2. Resolves 90-min full-time scores via ESPN Football API first, then Gemini Google Search Grounding
 *   3. Grades every ticket set (Best Set Hits + Set 01 Core Hits + Prize-Winning Sets)
 *   4. Sends Telegram HTML grading report ONLY when ALL matches in the draw have finished;
 *      if any match is still unfinished, saves partial progress and skips to the next cron cycle.
 */
export async function runAutoCheckTotoResults(options?: {
  entryId?: string;
  dryRun?: boolean;
  forceResend?: boolean;
  skipExternalLookup?: boolean;
}): Promise<AutoCheckTotoResultsSummary> {
  if (isAutoResultCheckRunning) {
    return {
      ok: true,
      checkedCount: 0,
      completedCount: 0,
      skippedIncompleteCount: 0,
      telegramReportsSent: 0,
      results: [],
      message: 'ระบบกำลังตรวจผลโพย TOTO อยู่ในขณะนี้',
    };
  }

  isAutoResultCheckRunning = true;
  try {
    const allHistory = loadTotoHistory();
    const candidates = options?.entryId
      ? allHistory.filter((e) => e.id === options.entryId)
      : allHistory.filter((e) => options?.forceResend || !e.resultTelegramSent);

    if (candidates.length === 0) {
      return {
        ok: true,
        checkedCount: 0,
        completedCount: 0,
        skippedIncompleteCount: 0,
        telegramReportsSent: 0,
        results: [],
        message: 'ไม่มีโพย TOTO ค้างรอตรวจผลในประวัติ (History) แล้วครับ',
      };
    }

    const tg = loadTelegramConfig();
    const nowIso = new Date().toISOString();

    // Fetch ESPN completed scores once across all candidate matches
    const allUnresolvedMatches = candidates.flatMap((e) =>
      e.matches.filter((m) => !e.actualResults?.[m.index])
    );
    const espnCompletedPool =
      !options?.skipExternalLookup && allUnresolvedMatches.length > 0
        ? await fetchEspnCompletedMatchScores(allUnresolvedMatches)
        : [];

    const reports: AutoCheckSingleDrawReport[] = [];
    let completedCount = 0;
    let skippedIncompleteCount = 0;
    let telegramReportsSent = 0;

    for (const entry of candidates) {
      const mergedResults: Record<number, TotoOutcome | null> = { ...(entry.actualResults || {}) };
      const mergedScores: Record<number, string> = { ...(entry.actualScores || {}) };
      let resolvedViaEspn = 0;
      let resolvedViaGeminiSearch = 0;
      const drawSources: Array<{ url: string; title?: string }> = [...(entry.resultSources || [])];

      // Step A: Resolve via ESPN Completed Scores API first
      if (!options?.skipExternalLookup) {
        for (const m of entry.matches) {
          if (mergedResults[m.index]) continue;
          const espnHit = matchCompletedFixtureFromEspn(m, espnCompletedPool);
          if (espnHit) {
            mergedResults[m.index] = espnHit.outcome;
            mergedScores[m.index] = espnHit.scoreLabel;
            resolvedViaEspn++;
          }
        }

        // Step B: Resolve remaining unfinished/non-ESPN matches via Gemini Google Search Grounding
        const stillUnresolved = entry.matches.filter((m) => !mergedResults[m.index]);
        if (stillUnresolved.length > 0) {
          const geminiRes = await lookupUnresolvedMatchesWithGeminiSearch(
            stillUnresolved,
            `${entry.drawLabel || entry.mode}${entry.drawNumber ? ` Draw № ${entry.drawNumber}` : ''}`
          );
          for (const [idxStr, val] of Object.entries(geminiRes.resolved)) {
            const idxNum = Number(idxStr);
            if (!mergedResults[idxNum]) {
              mergedResults[idxNum] = val.outcome;
              mergedScores[idxNum] = val.scoreLabel;
              resolvedViaGeminiSearch++;
            }
          }
          const existingUrls = new Set(drawSources.map((s) => s.url));
          for (const src of geminiRes.sources) {
            if (!existingUrls.has(src.url)) {
              existingUrls.add(src.url);
              drawSources.push(src);
            }
          }
        }
      }

      // Persist latest checked results & grade all sets
      const graded =
        updateTotoHistoryResults(entry.id, mergedResults, {
          actualScores: mergedScores,
          resultCheckedAtIso: nowIso,
          resultSources: drawSources.slice(0, 8),
        }) || evaluateTotoHistoryEntry({ ...entry, actualResults: mergedResults, actualScores: mergedScores });

      const pendingIndices = graded.matches
        .filter((m) => !graded.actualResults?.[m.index])
        .map((m) => m.index);

      // Step C: Only send Telegram grading report when ALL matches in the draw have completed!
      if (pendingIndices.length > 0) {
        skippedIncompleteCount++;
        reports.push({
          entryId: graded.id,
          drawLabel: graded.drawLabel || graded.mode,
          drawNumber: graded.drawNumber,
          matchCount: graded.matchCount,
          settledMatchCount: graded.settledMatchCount,
          pendingIndices,
          status: graded.status,
          bestSetHits: graded.bestSetHits,
          bestSetNumber: graded.bestSetNumber,
          coreSetHits: graded.coreSetHits,
          prizeWinningSets: graded.prizeWinningSets,
          resolvedViaEspn,
          resolvedViaGeminiSearch,
          telegramReportSent: false,
          skippedReason: `ยังมี ${pendingIndices.length} คู่ที่ยังไม่แข่งจบ (ข้อ ${pendingIndices.join(', ')}) — ข้ามไปตรวจใหม่ในรอบถัดไป`,
          sourcesCount: drawSources.length,
        });
        continue;
      }

      // All 12/14/15 matches are SETTLED!
      completedCount++;
      let sentNow = false;
      let skippedReason: string | undefined;

      if (graded.resultTelegramSent && !options?.forceResend) {
        skippedReason = 'ส่งสรุปผลงวดนี้เข้า Telegram ไปแล้ว';
      } else if (options?.dryRun) {
        skippedReason = 'โหมดทดสอบ (dryRun) — ตรวจครบทุกคู่แต่ยังไม่ส่งเข้า Telegram';
      } else if (!tg.botToken || !tg.chatId) {
        skippedReason = 'ยังไม่ได้ตั้งค่า Telegram Bot Token หรือ Chat ID';
      } else {
        const htmlReport = formatTotoResultReportText(graded, true);
        const sendRes = await sendTelegramMessage(tg.botToken, tg.chatId, htmlReport);
        if (sendRes.migratedChatId) {
          saveTelegramConfig({ ...tg, chatId: sendRes.migratedChatId });
        }
        sentNow = true;
        telegramReportsSent++;
        updateTotoHistoryResults(graded.id, mergedResults, {
          actualScores: mergedScores,
          resultCheckedAtIso: nowIso,
          resultTelegramSent: true,
          resultTelegramSentAtIso: new Date().toISOString(),
          resultSources: drawSources.slice(0, 8),
        });
      }

      reports.push({
        entryId: graded.id,
        drawLabel: graded.drawLabel || graded.mode,
        drawNumber: graded.drawNumber,
        matchCount: graded.matchCount,
        settledMatchCount: graded.settledMatchCount,
        pendingIndices: [],
        status: 'SETTLED',
        bestSetHits: graded.bestSetHits,
        bestSetNumber: graded.bestSetNumber,
        coreSetHits: graded.coreSetHits,
        prizeWinningSets: graded.prizeWinningSets,
        resolvedViaEspn,
        resolvedViaGeminiSearch,
        telegramReportSent: sentNow,
        skippedReason,
        sourcesCount: drawSources.length,
      });
    }

    const message =
      telegramReportsSent > 0
        ? `ตรวจผลครบและส่งสรุปเข้า Telegram แล้ว ${telegramReportsSent} งวด${skippedIncompleteCount > 0 ? ` (ข้าม ${skippedIncompleteCount} งวดที่ยังแข่งไม่ครบ)` : ''}`
        : completedCount > 0
        ? `ตรวจผลครบแล้ว ${completedCount} งวด${options?.dryRun ? ' (โหมดทดสอบ dryRun)' : ''}`
        : `ตรวจแล้ว ${reports.length} งวด — ยังมีคู่ที่ยังไม่แข่งจบ ข้ามไปตรวจใหม่ในรอบถัดไป`;

    return {
      ok: true,
      checkedCount: reports.length,
      completedCount,
      skippedIncompleteCount,
      telegramReportsSent,
      results: reports,
      message,
    };
  } finally {
    isAutoResultCheckRunning = false;
  }
}




