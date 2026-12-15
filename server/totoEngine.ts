/**
 * ScorePulse xG — Zero-Key Live 1xBet TOTO Slate Loader (ESPN Public Scoreboard API)
 *
 * Scans upcoming pre-match fixtures across major European & UEFA leagues (ZERO API key required)
 * to assemble an authentic 15-match (TOTO-15), 14-match (TOTO Football), or 12-match (1xTOTO Free)
 * pool with real 1X2 market odds, W-D-L records, and recent 5-match form.
 */

import fs from 'fs';
import path from 'path';
import {
  TotoMode,
  TotoStrategy,
  TOTO_MODE_CONFIGS,
  TotoRawMatchInput,
  TotoAnalyzedMatch,
  analyzeTotoMatch,
  optimizeTotoTicket,
  formatTotoTicketText,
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

// ============================================================================
// TOTO 1xBet Automated Scheduled Telegram Notification Engine (Asia/Bangkok)
// ============================================================================

const TOTO_SCHEDULE_FILE = path.join(RUNTIME_DATA_DIR, '.toto-schedule-config.json');

export interface TotoScheduleConfig {
  enabled: boolean;
  notifyTime: string; // HH:MM in Asia/Bangkok (UTC+7), e.g. "10:00"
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
    mode: 'TOTO_15',
    strategy: 'BALANCED',
    maxCombinations: 16,
    stakePerCombo: 20,
    lastStatus: envEnabled ? 'PENDING' : 'DISABLED',
  };

  try {
    if (fs.existsSync(TOTO_SCHEDULE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(TOTO_SCHEDULE_FILE, 'utf-8'));
      const mode: TotoMode =
        parsed.mode === 'TOTO_FOOTBALL_14' || parsed.mode === 'FREE_TOTO_12' ? parsed.mode : 'TOTO_15';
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
    notifyTime: sanitizeTimeHHMM(config.notifyTime, '10:00'),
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
 * Mirrors the Daily Super Pick 06:30 automation: runs every 15s on Node server AND on /api/cron/tick.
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
    const selections = optimizeTotoTicket(slate.matches, cfg.mode, cfg.strategy, effectiveMax);
    const htmlMsg = formatTotoTicketText({
      mode: cfg.mode,
      strategy: cfg.strategy,
      matches: slate.matches,
      selections,
      stakePerCombo: modeCfg.allowMultiCoverage ? cfg.stakePerCombo : 0,
      html: true,
    });

    const sendRes = await sendTelegramMessage(tg.botToken, tg.chatId, htmlMsg);
    if (sendRes.migratedChatId) {
      saveTelegramConfig({ ...tg, chatId: sendRes.migratedChatId });
    }

    const successMsg = `ส่งโพย ${modeCfg.shortTitle} (${slate.matches.length} คู่) เข้ากลุ่ม Telegram สำเร็จเวลา ${bkk.formattedTime} น.`;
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

