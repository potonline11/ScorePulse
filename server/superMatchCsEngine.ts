/**
 * ScorePulse CS — Self-Contained Auto Super Match CS Backend Engine
 *
 * Responsibilities (Super Match CS ONLY):
 *   1. Daily Major League Auto-Fetch via Gemini Google Search Grounding (6 Major Leagues:
 *      Premier League, La Liga, Bundesliga, Serie A, Ligue 1, UEFA Champions League)
 *      with automatic real-data ESPN 6-Major-League live odds fallback when quota-limited.
 *   2. Strict Poisson + Dixon-Coles (0-0..4-4) Dutching 3-Iron-Rules selection (at most 1 match/day).
 *   3. Persistent Super Match CS Win/Loss & ROI History (`.super-match-cs-history.json`).
 *   4. Automatic 90-minute result checker via ESPN 6-Major-League finished scoreboards + Gemini Search.
 *   5. Telegram dispatch for daily Super Match CS picks and settled result reports.
 */

import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import {
  RUNTIME_DATA_DIR,
  getBangkokServerTime,
  loadTelegramConfig,
  saveTelegramConfig,
  sendTelegramMessage,
} from './telegramCore.js';
import {
  SUPER_MATCH_MAJOR_LEAGUES,
  selectBestSuperMatchCs,
  createSuperMatchHistoryEntry,
  evaluateSuperMatchHistoryEntry,
  computeSuperMatchHistoryStats,
  formatSuperMatchCsTelegramMessage,
  formatSuperMatchResultTelegramMessage,
  type SuperMatchFixtureInput,
  type SuperMatchDailySelectionResult,
  type SuperMatchHistoryEntry,
  type SuperMatchHistoryStats,
} from '../src/utils/superMatchCsMath.js';

const SUPER_MATCH_CACHE_FILE = path.join(RUNTIME_DATA_DIR, '.super-match-cs-latest.json');
const SUPER_MATCH_HISTORY_FILE = path.join(RUNTIME_DATA_DIR, '.super-match-cs-history.json');

const MAJOR_LEAGUE_SPECS = [
  { slug: 'eng.1', name: 'Premier League' },
  { slug: 'esp.1', name: 'La Liga' },
  { slug: 'ger.1', name: 'Bundesliga' },
  { slug: 'ita.1', name: 'Serie A' },
  { slug: 'fra.1', name: 'Ligue 1' },
  { slug: 'uefa.champions', name: 'UEFA Champions League' },
] as const;

const THAI_CLUB_LABELS: Array<[string, string]> = [
  ['arsenal', 'อาร์เซน่อล'],
  ['aston villa', 'แอสตัน วิลล่า'],
  ['bournemouth', 'บอร์นมัธ'],
  ['brentford', 'เบรนท์ฟอร์ด'],
  ['brighton', 'ไบรท์ตัน'],
  ['chelsea', 'เชลซี'],
  ['crystal palace', 'คริสตัล พาเลซ'],
  ['everton', 'เอฟเวอร์ตัน'],
  ['fulham', 'ฟูแล่ม'],
  ['liverpool', 'ลิเวอร์พูล'],
  ['manchester city', 'แมนเชสเตอร์ ซิตี้'],
  ['manchester united', 'แมนเชสเตอร์ ยูไนเต็ด'],
  ['newcastle', 'นิวคาสเซิ่ล'],
  ['nottingham forest', 'นอตทิงแฮม ฟอเรสต์'],
  ['tottenham', 'ท็อตแนม ฮอตสเปอร์'],
  ['west ham', 'เวสต์แฮม'],
  ['wolverhampton', 'วูล์ฟแฮมป์ตัน'],
  ['barcelona', 'บาร์เซโลน่า'],
  ['real madrid', 'เรอัล มาดริด'],
  ['atletico madrid', 'แอตเลติโก มาดริด'],
  ['sevilla', 'เซบีย่า'],
  ['villarreal', 'บียาร์เรอัล'],
  ['real sociedad', 'เรอัล โซเซียดาด'],
  ['real betis', 'เรอัล เบติส'],
  ['valencia', 'บาเลนเซีย'],
  ['athletic club', 'แอธเลติก บิลเบา'],
  ['bayern munich', 'บาเยิร์น มิวนิค'],
  ['borussia dortmund', 'โบรุสเซีย ดอร์ทมุนด์'],
  ['bayer leverkusen', 'ไบเออร์ เลเวอร์คูเซ่น'],
  ['rb leipzig', 'แอร์เบ ไลป์ซิก'],
  ['stuttgart', 'สตุ๊ตการ์ท'],
  ['freiburg', 'ไฟร์บวร์ก'],
  ['eintracht frankfurt', 'ไอน์ทรัค แฟรงก์เฟิร์ต'],
  ['inter', 'อินเตอร์ มิลาน'],
  ['ac milan', 'เอซี มิลาน'],
  ['juventus', 'ยูเวนตุส'],
  ['napoli', 'นาโปลี'],
  ['roma', 'โรม่า'],
  ['lazio', 'ลาซิโอ'],
  ['atalanta', 'อตาลันต้า'],
  ['fiorentina', 'ฟิออเรนติน่า'],
  ['bologna', 'โบโลญญ่า'],
  ['paris saint-germain', 'เปแอสเช'],
  ['marseille', 'มาร์กเซย'],
  ['monaco', 'โมนาโก'],
  ['lyon', 'ลียง'],
  ['lille', 'ลีลล์'],
  ['nice', 'นีซ'],
];

function lookupThaiClubName(enName: string): string | undefined {
  const low = String(enName || '').toLowerCase();
  for (const [token, thai] of THAI_CLUB_LABELS) {
    if (low.includes(token)) return thai;
  }
  return undefined;
}

function getServerGeminiClient(): GoogleGenAI | null {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.startsWith('MY_')) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function normalizeLeagueName(raw: string): string | null {
  const s = String(raw || '').toLowerCase();
  if (s.includes('premier league') || s.includes('พรีเมียร์') || s === 'epl' || s.includes('english premier')) {
    return 'Premier League';
  }
  if (s.includes('la liga') || s.includes('laliga') || s.includes('ลาลีกา') || s.includes('primera division')) {
    return 'La Liga';
  }
  if (s.includes('bundesliga') || s.includes('บุนเดสลีกา')) return 'Bundesliga';
  if (s.includes('serie a') || s.includes('เซเรีย อา') || s.includes('กัลโช่')) return 'Serie A';
  if (s.includes('ligue 1') || s.includes('ลีกเอิง') || s.includes('french ligue')) return 'Ligue 1';
  if (s.includes('champions league') || s.includes('ucl') || s.includes('แชมเปียนส์ลีก')) {
    return 'UEFA Champions League';
  }
  return null;
}

function parseDecimalOdd(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/^@/, '')
    .replace(/,/g, '');
  return Number(cleaned);
}

export function getNextDateKey(dateKey: string): string {
  const parts = String(dateKey || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return dateKey;
  }
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + 1));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatEnglishReadableDate(dateKey: string): string {
  const parts = String(dateKey || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return dateKey;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return dt.toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatBangkokDateWindowLabel(dateBangkok: string): string {
  const nextDate = getNextDateKey(dateBangkok);
  return `${dateBangkok} ถึงเช้ามืด ${nextDate} (06:00 น.)`;
}

function parseJsonFromGroundedText(rawText: string): any | null {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

function americanToDecimal(raw: any): number | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (s.toUpperCase() === 'EVEN' || s.toUpperCase() === 'EV') return 2.0;
  const n = Number(s);
  if (!Number.isFinite(n) || n === 0) return null;
  if (n > 1.01 && n < 50 && !s.startsWith('+') && !s.startsWith('-')) {
    return Math.round(n * 100) / 100;
  }
  if (n > 0) return Math.round((1 + n / 100) * 100) / 100;
  return Math.round((1 + 100 / Math.abs(n)) * 100) / 100;
}

function formatYyyymmddUtc(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

function formatKickoffBangkokShort(isoUtc: string): string {
  try {
    const dt = new Date(isoUtc);
    const bkk = getBangkokServerTime(dt);
    return `${bkk.formattedDate} ${bkk.formattedTime.slice(0, 5)} น.`;
  } catch {
    return isoUtc;
  }
}

function computeFormDeltaFromRecentForm(formStr: string): number {
  const clean = String(formStr || '').toUpperCase().replace(/[^WDL]/g, '').slice(0, 5);
  if (!clean) return 0;
  let score = 0;
  for (let i = 0; i < clean.length; i++) {
    const weight = 1 - i * 0.12;
    if (clean[i] === 'W') score += 1 * weight;
    else if (clean[i] === 'L') score -= 1 * weight;
  }
  const normalized = score / clean.length;
  return Math.max(-0.14, Math.min(0.14, Math.round(normalized * 0.12 * 100) / 100));
}

function normalizeTeamKey(name: string): string {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(fc|cf|sc|ac|as|us|ss|afc|vfb|sv|rb|1\.|04|05|club|deportivo)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function teamsMatchLoosely(a: string, b: string): boolean {
  const na = normalizeTeamKey(a);
  const nb = normalizeTeamKey(b);
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const tokA = na.split(' ').filter((w) => w.length >= 3);
  const tokB = nb.split(' ').filter((w) => w.length >= 3);
  if (tokA.length === 0 || tokB.length === 0) return false;
  let hits = 0;
  for (const t of tokA) {
    if (tokB.some((x) => x === t || x.startsWith(t) || t.startsWith(x))) hits++;
  }
  return hits / Math.max(tokA.length, tokB.length) >= 0.65;
}

// ============================================================================
// Latest Snapshot & Persistent Win/Loss History Store
// ============================================================================

export function loadLatestSuperMatchCs(): SuperMatchDailySelectionResult | null {
  try {
    if (fs.existsSync(SUPER_MATCH_CACHE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SUPER_MATCH_CACHE_FILE, 'utf-8'));
      if (parsed && typeof parsed === 'object' && parsed.status) {
        return parsed as SuperMatchDailySelectionResult;
      }
    }
  } catch (err) {
    console.warn('[SuperMatchCS] Failed reading latest cache:', err);
  }
  return null;
}

export function saveLatestSuperMatchCs(result: SuperMatchDailySelectionResult): void {
  try {
    fs.writeFileSync(SUPER_MATCH_CACHE_FILE, JSON.stringify(result, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[SuperMatchCS] Failed saving latest cache:', err);
  }
}

export function loadSuperMatchHistory(): SuperMatchHistoryEntry[] {
  try {
    if (fs.existsSync(SUPER_MATCH_HISTORY_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SUPER_MATCH_HISTORY_FILE, 'utf-8'));
      if (Array.isArray(parsed)) {
        return parsed as SuperMatchHistoryEntry[];
      }
    }
  } catch (err) {
    console.warn('[SuperMatchCS] Failed reading history file:', err);
  }
  return [];
}

export function saveSuperMatchHistory(entries: SuperMatchHistoryEntry[]): void {
  try {
    fs.writeFileSync(
      SUPER_MATCH_HISTORY_FILE,
      JSON.stringify(entries.slice(0, 120), null, 2),
      'utf-8'
    );
  } catch (err) {
    console.warn('[SuperMatchCS] Failed saving history file:', err);
  }
}

export function recordSuperMatchHistoryEntry(
  result: SuperMatchDailySelectionResult
): SuperMatchHistoryEntry | null {
  const entry = createSuperMatchHistoryEntry(result);
  if (!entry) return null;

  const history = loadSuperMatchHistory();
  const existingIdx = history.findIndex((h) => h.id === entry.id);
  if (existingIdx >= 0) {
    // Keep existing settled status if already graded
    const existing = history[existingIdx];
    if (existing.status !== 'PENDING') {
      return existing;
    }
    history[existingIdx] = { ...existing, ...entry };
    saveSuperMatchHistory(history);
    return history[existingIdx];
  }

  const next = [entry, ...history];
  saveSuperMatchHistory(next);
  return entry;
}

export function manualSettleSuperMatchHistoryEntry(
  id: string,
  actualHomeGoals: number,
  actualAwayGoals: number
): { entry: SuperMatchHistoryEntry | null; entries: SuperMatchHistoryEntry[]; stats: SuperMatchHistoryStats } {
  const history = loadSuperMatchHistory();
  const idx = history.findIndex((h) => h.id === id);
  if (idx === -1) {
    return { entry: null, entries: history, stats: computeSuperMatchHistoryStats(history) };
  }
  const graded = evaluateSuperMatchHistoryEntry(history[idx], actualHomeGoals, actualAwayGoals);
  history[idx] = graded;
  saveSuperMatchHistory(history);
  return { entry: graded, entries: history, stats: computeSuperMatchHistoryStats(history) };
}

export function deleteSuperMatchHistoryEntry(
  id: string
): { deleted: boolean; entries: SuperMatchHistoryEntry[]; stats: SuperMatchHistoryStats } {
  const history = loadSuperMatchHistory();
  const next = history.filter((h) => h.id !== id);
  const deleted = next.length !== history.length;
  if (deleted) saveSuperMatchHistory(next);
  return { deleted, entries: next, stats: computeSuperMatchHistoryStats(next) };
}

// ============================================================================
// Live Data Fetchers (Primary: Gemini Google Search Grounding, Fallback: ESPN 6 Major Leagues)
// ============================================================================

function buildGeminiMajorLeaguePrompt(
  dateBangkok: string,
  nextDateBangkok: string,
  broadMode: boolean
): string {
  const todayEn = formatEnglishReadableDate(dateBangkok);
  const tomorrowEn = formatEnglishReadableDate(nextDateBangkok);

  const searchQueriesBlock = broadMode
    ? `Run BROAD Google Search queries covering BOTH today and early-morning tomorrow (Bangkok UTC+7) across live fixture/odds sites (ESPN, Flashscore, Sofascore, BBC Sport, Oddschecker):
- "Premier League matches fixtures 1X2 odds ${todayEn} ${tomorrowEn}"
- "La Liga matches fixtures 1X2 odds ${todayEn} ${tomorrowEn}"
- "Bundesliga matches fixtures 1X2 odds ${todayEn} ${tomorrowEn}"
- "Serie A matches fixtures 1X2 odds ${todayEn} ${tomorrowEn}"
- "Ligue 1 matches fixtures 1X2 odds ${todayEn} ${tomorrowEn}"
- "UEFA Champions League fixtures 1X2 odds ${todayEn} ${tomorrowEn}"
IMPORTANT: European evening kickoffs (19:00–22:00 CET / 18:00–21:00 UTC on ${todayEn}) occur between 00:00 and 05:00 ICT on ${tomorrowEn} (${nextDateBangkok}) in Thailand! Include ALL matches kicking off from ${dateBangkok} 12:00 ICT through ${nextDateBangkok} 06:00 ICT (and if late-night fixtures are listed under ${todayEn} UTC/local European date, INCLUDE THEM).`
    : `Run targeted Google Search queries explicitly naming each major European league for BOTH ${dateBangkok} (${todayEn}) AND early-morning ${nextDateBangkok} (${tomorrowEn}, up to 06:00 ICT Bangkok time to capture all late-night European kickoffs):
- Premier League fixtures and 1X2 odds ${todayEn} / ${tomorrowEn}
- La Liga fixtures and 1X2 odds ${todayEn} / ${tomorrowEn}
- Bundesliga fixtures and 1X2 odds ${todayEn} / ${tomorrowEn}
- Serie A fixtures and 1X2 odds ${todayEn} / ${tomorrowEn}
- Ligue 1 fixtures and 1X2 odds ${todayEn} / ${tomorrowEn}
- UEFA Champions League fixtures and 1X2 odds ${todayEn} / ${tomorrowEn}`;

  return `Current Bangkok (UTC+7) operational date window: ${dateBangkok} (${todayEn}) through early morning ${nextDateBangkok} (${tomorrowEn}) 06:00 ICT.
${searchQueriesBlock}

Target leagues ONLY (do NOT include lower divisions or friendlies):
${SUPER_MATCH_MAJOR_LEAGUES.map((l) => `- ${l}`).join('\n')}

For EACH real scheduled match found inside this window (do NOT invent or fabricate fixtures), extract:
1. Official English homeTeam & awayTeam names, plus natural Thai club names (homeTeamThai, awayTeamThai).
2. Kickoff time formatted in Bangkok time (ICT, e.g. "${dateBangkok} 22:00 น." or "${nextDateBangkok} 02:45 น.").
3. Current decimal market odds: homeOdds, drawOdds, awayOdds (1X2), plus over25Odds and under25Odds (Over/Under 2.5 goals).
4. Optional bookmaker Correct Score decimal odds (csOdds object with keys like "1-0", "2-0", "2-1", "1-1", "0-0", "0-1", "0-2", "1-2", "3-0", "3-1") whenever available.
5. Latest verified team readiness / injury / suspension brief in Thai (newsSummaryThai: 1-2 concise Thai sentences).
6. Quantified bounded goal expectancy shift from verified team news ONLY:
   - homeNewsDelta: number between -0.22 and +0.22.
   - awayNewsDelta: number between -0.22 and +0.22.
   - dataConfidence: integer 60..98.

STRICT RULES:
- Include ALL real matches across Premier League, La Liga, Bundesliga, Serie A, Ligue 1, and UEFA Champions League scheduled between ${dateBangkok} 12:00 ICT and ${nextDateBangkok} 06:00 ICT (capturing all European afternoon, evening, and late-night matches).
- Only return {"fixtures": []} if you have verified across all 6 leagues that genuinely zero matches are scheduled in this date window.
- Reply ONLY with valid JSON:
{
  "fixtures": [
    {
      "league": "Premier League",
      "kickoffThai": "${nextDateBangkok} 02:00 น.",
      "homeTeam": "Arsenal",
      "awayTeam": "Everton",
      "homeTeamThai": "อาร์เซน่อล",
      "awayTeamThai": "เอฟเวอร์ตัน",
      "homeOdds": 1.45,
      "drawOdds": 4.40,
      "awayOdds": 7.20,
      "over25Odds": 1.85,
      "under25Odds": 1.98,
      "csOdds": { "1-0": 6.5, "2-0": 6.8, "2-1": 8.5, "3-0": 9.5, "1-1": 8.8 },
      "homeNewsDelta": 0.08,
      "awayNewsDelta": -0.06,
      "newsSummaryThai": "เจ้าบ้านฟูลทีมแนวรุกพร้อมลงครบ ขณะที่ทีมเยือนขาดกองหลังตัวหลัก 1 ราย",
      "dataConfidence": 88
    }
  ]
}`;
}

function extractFixturesFromGeminiOutput(
  interaction: any,
  dateBangkok: string
): {
  fixtures: SuperMatchFixtureInput[];
  sources: Array<{ url: string; title?: string }>;
} {
  const sources: Array<{ url: string; title?: string }> = [];
  const seenUrls = new Set<string>();
  for (const step of interaction?.steps ?? []) {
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

  const parsed = parseJsonFromGroundedText(String(interaction?.output_text || ''));
  const rawList: any[] = Array.isArray(parsed?.fixtures) ? parsed.fixtures : [];

  const fixtures: SuperMatchFixtureInput[] = [];
  const seenMatchKeys = new Set<string>();

  for (let idx = 0; idx < rawList.length; idx++) {
    const item = rawList[idx];
    const league = normalizeLeagueName(String(item?.league || ''));
    const homeTeam = String(item?.homeTeam || '').trim();
    const awayTeam = String(item?.awayTeam || '').trim();
    if (!league || !homeTeam || !awayTeam) continue;

    const dedupKey = `${league}:${homeTeam.toLowerCase()}:${awayTeam.toLowerCase()}`;
    if (seenMatchKeys.has(dedupKey)) continue;
    seenMatchKeys.add(dedupKey);

    const homeOdds = parseDecimalOdd(item?.homeOdds);
    const drawOdds = parseDecimalOdd(item?.drawOdds);
    const awayOdds = parseDecimalOdd(item?.awayOdds);
    const over25Odds = parseDecimalOdd(item?.over25Odds);
    const under25Odds = parseDecimalOdd(item?.under25Odds);
    if (
      !Number.isFinite(homeOdds) ||
      !Number.isFinite(drawOdds) ||
      !Number.isFinite(awayOdds) ||
      homeOdds < 1.05 ||
      drawOdds < 1.5 ||
      awayOdds < 1.05
    ) {
      continue;
    }

    const csOdds: Record<string, number> = {};
    if (item?.csOdds && typeof item.csOdds === 'object') {
      for (const [k, v] of Object.entries(item.csOdds)) {
        const num = parseDecimalOdd(v);
        if (/^[0-4]-[0-4]$/.test(k) && Number.isFinite(num) && num >= 3.5 && num <= 80) {
          csOdds[k] = num;
        }
      }
    }

    fixtures.push({
      id: `smcs-${dateBangkok}-${idx + 1}`,
      league,
      kickoffThai: String(item?.kickoffThai || `${dateBangkok} คืนนี้`).trim(),
      homeTeam,
      awayTeam,
      homeTeamThai: item?.homeTeamThai ? String(item.homeTeamThai).trim() : lookupThaiClubName(homeTeam),
      awayTeamThai: item?.awayTeamThai ? String(item.awayTeamThai).trim() : lookupThaiClubName(awayTeam),
      homeOdds,
      drawOdds,
      awayOdds,
      over25Odds: Number.isFinite(over25Odds) && over25Odds > 1.05 ? over25Odds : 1.92,
      under25Odds: Number.isFinite(under25Odds) && under25Odds > 1.05 ? under25Odds : 1.92,
      csOdds: Object.keys(csOdds).length > 0 ? csOdds : undefined,
      homeNewsDelta: Number.isFinite(Number(item?.homeNewsDelta)) ? Number(item.homeNewsDelta) : 0,
      awayNewsDelta: Number.isFinite(Number(item?.awayNewsDelta)) ? Number(item.awayNewsDelta) : 0,
      newsSummaryThai: item?.newsSummaryThai ? String(item.newsSummaryThai).trim() : undefined,
      dataConfidence: Number.isFinite(Number(item?.dataConfidence)) ? Number(item.dataConfidence) : 82,
    });
  }

  return { fixtures, sources: sources.slice(0, 12) };
}

async function runSingleGeminiFixtureSearch(
  ai: GoogleGenAI,
  prompt: string,
  dateBangkok: string
): Promise<{
  fixtures: SuperMatchFixtureInput[];
  sources: Array<{ url: string; title?: string }>;
}> {
  const modelsToTry = ['gemini-helium', 'gemini-4-hydrogen'];
  let interaction: any = null;
  let lastErr: any = null;

  for (const model of modelsToTry) {
    try {
      const callPromise = ai.interactions.create({
        model,
        input: prompt,
        tools: [{ type: 'google_search' }],
        generation_config: { thinking_level: 'low' },
        store: false,
      });
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Gemini Search timeout (20s)')), 20000)
      );
      interaction = await Promise.race([callPromise, timeoutPromise]);
      if (interaction?.output_text) break;
    } catch (err: any) {
      lastErr = err;
      const msg = String(err?.message || '');
      const isQuota = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota');
      if (isQuota) throw err;
      const isTransient = msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('timeout');
      if (!isTransient) throw err;
    }
  }

  if (!interaction?.output_text) {
    throw lastErr || new Error('Gemini Search ไม่ตอบสนองชั่วคราว');
  }

  return extractFixturesFromGeminiOutput(interaction, dateBangkok);
}

export async function fetchDailyMajorLeagueFixturesWithGeminiSearch(
  dateBangkok: string = getBangkokServerTime().dateKey
): Promise<{
  fixtures: SuperMatchFixtureInput[];
  sources: Array<{ url: string; title?: string }>;
  retryAttempted: boolean;
}> {
  const ai = getServerGeminiClient();
  if (!ai) {
    throw new Error('ไม่พบ GEMINI_API_KEY สำหรับการค้นหาโปรแกรมฟุตบอลผ่าน Gemini Search');
  }

  const nextDateBangkok = getNextDateKey(dateBangkok);

  // Round 1: Multi-League Query covering today + early-morning tomorrow (Bangkok time)
  const firstPrompt = buildGeminiMajorLeaguePrompt(dateBangkok, nextDateBangkok, false);
  const round1 = await runSingleGeminiFixtureSearch(ai, firstPrompt, dateBangkok);
  if (round1.fixtures.length > 0) {
    return { ...round1, retryAttempted: false };
  }

  // Round 2 (Auto-Retry on 0 Matches): Broader multi-league query across major live-odds sources
  console.warn(
    `[SuperMatchCS] Gemini Search round 1 returned 0 matches for ${dateBangkok}..${nextDateBangkok}; retrying automatically with broadened multi-league query...`
  );
  const broadPrompt = buildGeminiMajorLeaguePrompt(dateBangkok, nextDateBangkok, true);
  const round2 = await runSingleGeminiFixtureSearch(ai, broadPrompt, dateBangkok);
  return {
    fixtures: round2.fixtures,
    sources: round2.sources.length > 0 ? round2.sources : round1.sources,
    retryAttempted: true,
  };
}

/**
 * Self-contained ESPN 6-Major-League Scoreboard & DraftKings Odds fetcher
 * (real data fallback when Gemini Search hits 429/503 quota limits).
 */
async function fetchDailyMajorLeagueFixturesFromEspnLive(
  _dateBangkok: string = getBangkokServerTime().dateKey,
  dayOffsets: number[] = [-1, 0, 1, 2]
): Promise<{
  fixtures: SuperMatchFixtureInput[];
  sources: Array<{ url: string; title?: string }>;
}> {
  const now = new Date();
  const dateBuckets = dayOffsets.map((offset) =>
    formatYyyymmddUtc(new Date(now.getTime() + offset * 24 * 60 * 60 * 1000))
  );
  const dateRange = `${dateBuckets[0]}-${dateBuckets[dateBuckets.length - 1]}`;

  const leaguePayloads = await Promise.all(
    MAJOR_LEAGUE_SPECS.map(async (lg) => {
      try {
        const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${lg.slug}/scoreboard?dates=${dateRange}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) return { lg, events: [] as any[] };
        const json: any = await res.json();
        return { lg, events: Array.isArray(json?.events) ? json.events : [] };
      } catch {
        return { lg, events: [] as any[] };
      }
    })
  );

  const nowMs = Date.now();
  const seenIds = new Set<string>();
  const upcoming: Array<{ kickoffMs: number; fixture: SuperMatchFixtureInput }> = [];

  for (const { lg, events } of leaguePayloads) {
    for (const ev of events) {
      const evId = String(ev?.id || '');
      if (!evId || seenIds.has(evId)) continue;
      const comp = ev?.competitions?.[0];
      if (!comp) continue;

      const state = String(comp?.status?.type?.state || ev?.status?.type?.state || '');
      if (state === 'post') continue;

      const kickoffIso = String(comp?.date || ev?.date || '');
      const kickoffMs = Date.parse(kickoffIso);
      if (!Number.isFinite(kickoffMs) || kickoffMs < nowMs - 20 * 60 * 1000) continue;

      const competitors: any[] = Array.isArray(comp?.competitors) ? comp.competitors : [];
      const home = competitors.find((c) => c?.homeAway === 'home');
      const away = competitors.find((c) => c?.homeAway === 'away');
      if (!home?.team?.displayName || !away?.team?.displayName) continue;

      const oddsObj = Array.isArray(comp?.odds) ? comp.odds[0] : null;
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

      const ouLine = Number(oddsObj?.overUnder) || 2.5;
      const ouShift = Math.max(-0.35, Math.min(0.35, (ouLine - 2.5) * 0.35));
      const pOver25 = Math.max(0.32, Math.min(0.72, 0.51 + ouShift));
      const over25Odds = Math.round((1 / (pOver25 * 1.045)) * 100) / 100;
      const under25Odds = Math.round((1 / ((1 - pOver25) * 1.045)) * 100) / 100;

      const homeTeam = String(home.team.displayName);
      const awayTeam = String(away.team.displayName);
      const homeTeamThai = lookupThaiClubName(homeTeam);
      const awayTeamThai = lookupThaiClubName(awayTeam);
      const homeForm = String(home?.form || '');
      const awayForm = String(away?.form || '');

      const formParts: string[] = [];
      if (homeForm) formParts.push(`${homeTeamThai || homeTeam} ฟอร์ม 5 นัด: ${homeForm}`);
      if (awayForm) formParts.push(`${awayTeamThai || awayTeam} ฟอร์ม 5 นัด: ${awayForm}`);

      seenIds.add(evId);
      upcoming.push({
        kickoffMs,
        fixture: {
          id: `smcs-espn-${evId}`,
          league: lg.name,
          kickoffThai: formatKickoffBangkokShort(kickoffIso),
          kickoffIsoUtc: kickoffIso,
          homeTeam,
          awayTeam,
          homeTeamThai,
          awayTeamThai,
          homeOdds: homeML,
          drawOdds: drawML,
          awayOdds: awayML,
          over25Odds,
          under25Odds,
          homeNewsDelta: computeFormDeltaFromRecentForm(homeForm),
          awayNewsDelta: computeFormDeltaFromRecentForm(awayForm),
          newsSummaryThai:
            formParts.length > 0
              ? `อ้างอิงราคาตลาดสด ESPN/DraftKings (${formParts.join(' • ')})`
              : 'อ้างอิงราคาตลาดสด 1X2 และสูง/ต่ำจาก ESPN/DraftKings ล่าสุด',
          dataConfidence: 84,
        },
      });
    }
  }

  upcoming.sort((a, b) => a.kickoffMs - b.kickoffMs);
  const within36h = upcoming.filter((u) => u.kickoffMs <= nowMs + 36 * 60 * 60 * 1000);
  const chosen = (within36h.length > 0 ? within36h : upcoming.slice(0, 16)).map((u) => u.fixture);

  return {
    fixtures: chosen,
    sources: [
      {
        url: 'https://www.espn.com/soccer/scoreboard',
        title: 'ESPN Soccer Live Scoreboard & Market Odds (6 Major Leagues)',
      },
    ],
  };
}

// ============================================================================
// Main Daily Auto Super Match CS Runner & Telegram Dispatcher
// ============================================================================

let isSuperMatchRunning = false;

export async function runAutoSuperMatchCs(options?: {
  sendTelegram?: boolean;
  dryRun?: boolean;
  forceRefresh?: boolean;
  chatIdOverride?: string;
}): Promise<SuperMatchDailySelectionResult> {
  const dateBangkok = getBangkokServerTime().dateKey;
  const dateWindowThai = formatBangkokDateWindowLabel(dateBangkok);
  const cached = loadLatestSuperMatchCs();

  if (
    !options?.forceRefresh &&
    cached &&
    cached.status !== 'SEARCH_UNAVAILABLE' &&
    cached.dateBangkok === dateBangkok &&
    Date.now() - new Date(cached.generatedAtIso).getTime() < 45 * 60 * 1000
  ) {
    if (options?.sendTelegram && !options?.dryRun && !cached.telegramSent) {
      await dispatchSuperMatchToTelegram(cached, options?.chatIdOverride);
      return loadLatestSuperMatchCs() || cached;
    }
    return cached;
  }

  if (isSuperMatchRunning && cached) {
    return cached;
  }

  isSuperMatchRunning = true;
  try {
    let fixtures: SuperMatchFixtureInput[] = [];
    let sources: Array<{ url: string; title?: string }> = [];
    let retryAttempted = false;

    try {
      const grounded = await fetchDailyMajorLeagueFixturesWithGeminiSearch(dateBangkok);
      fixtures = grounded.fixtures;
      sources = grounded.sources;
      retryAttempted = grounded.retryAttempted;
    } catch (geminiErr: any) {
      console.warn(
        '[SuperMatchCS] Gemini Search unavailable/rate-limited, using live ESPN 6-Major-League feed:',
        geminiErr?.message || geminiErr
      );
    }

    if (fixtures.length === 0) {
      const espnRound1 = await fetchDailyMajorLeagueFixturesFromEspnLive(dateBangkok, [-1, 0, 1, 2]);
      fixtures = espnRound1.fixtures;
      if (fixtures.length > 0) {
        sources = sources.length > 0 ? sources : espnRound1.sources;
      } else {
        // Auto-retry once with a broader date window on 0 matches
        retryAttempted = true;
        console.warn('[SuperMatchCS] ESPN fallback returned 0 matches; retrying once with broader date window...');
        const espnRound2 = await fetchDailyMajorLeagueFixturesFromEspnLive(dateBangkok, [-1, 0, 1, 2, 3, 4]);
        fixtures = espnRound2.fixtures;
        if (fixtures.length > 0) {
          sources = sources.length > 0 ? sources : espnRound2.sources;
        }
      }
    }

    const result = selectBestSuperMatchCs({
      fixtures,
      dateBangkok,
      dateWindowThai,
      retryAttempted,
      sources,
    });

    // Save latest valid scan (and save SEARCH_UNAVAILABLE only if no valid same-day snapshot exists)
    if (
      result.status !== 'SEARCH_UNAVAILABLE' ||
      !cached ||
      cached.dateBangkok !== dateBangkok
    ) {
      saveLatestSuperMatchCs(result);
    }

    // Auto-record any winning Super Match CS pick to Win/Loss & ROI History
    if (result.status === 'SUPER_MATCH_FOUND') {
      recordSuperMatchHistoryEntry(result);
    }

    if (options?.sendTelegram && !options?.dryRun) {
      await dispatchSuperMatchToTelegram(result, options?.chatIdOverride);
      return result.status === 'SEARCH_UNAVAILABLE' ? result : loadLatestSuperMatchCs() || result;
    }

    return result;
  } finally {
    isSuperMatchRunning = false;
  }
}

export async function dispatchSuperMatchToTelegram(
  result: SuperMatchDailySelectionResult,
  chatIdOverride?: string
): Promise<{ sent: boolean; error?: string }> {
  const tg = loadTelegramConfig();
  const targetChatId = String(chatIdOverride || tg.chatId || '').trim();
  if (!tg.botToken || !targetChatId) {
    return { sent: false, error: 'ยังไม่ได้ตั้งค่า Telegram Bot Token หรือ Chat ID' };
  }

  const html = formatSuperMatchCsTelegramMessage(result);
  const sendRes = await sendTelegramMessage(tg.botToken, targetChatId, html, {
    inline_keyboard:
      result.status === 'SEARCH_UNAVAILABLE'
        ? [
            [{ text: '🔄 ค้นหาโปรแกรมบอลใหม่อีกครั้ง', callback_data: 'cs_scan_refresh' }],
            [{ text: '📊 สถิติ Win/Loss & ROI', callback_data: 'cs_stats' }],
          ]
        : [
            [
              { text: '🏆 ค้นหา Super Match CS ใหม่', callback_data: 'cs_scan_refresh' },
              { text: '📊 สถิติ Win/Loss & ROI', callback_data: 'cs_stats' },
            ],
            [{ text: '✅ ตรวจผลบอลล่าสุด', callback_data: 'cs_check' }],
          ],
  });

  if (sendRes.migratedChatId && !chatIdOverride) {
    saveTelegramConfig({ ...tg, chatId: sendRes.migratedChatId });
  }

  const bkk = getBangkokServerTime();
  if (!chatIdOverride) {
    saveTelegramConfig({
      ...loadTelegramConfig(),
      lastSentOperationalDate: result.dateBangkok,
      lastSentDate: bkk.formattedDate,
      lastSentAt: new Date().toISOString(),
      lastDispatchStatus: result.status === 'SEARCH_UNAVAILABLE' ? 'ERROR' : 'SUCCESS',
      lastDispatchMessage: result.headlineThai,
      lastError: result.status === 'SEARCH_UNAVAILABLE' ? result.headlineThai : undefined,
    });
  }

  const updated: SuperMatchDailySelectionResult = {
    ...result,
    telegramSent: true,
    telegramSentAtIso: new Date().toISOString(),
  };
  const existing = loadLatestSuperMatchCs();
  if (
    updated.status !== 'SEARCH_UNAVAILABLE' ||
    !existing ||
    existing.dateBangkok !== updated.dateBangkok
  ) {
    saveLatestSuperMatchCs(updated);
  }
  return { sent: true };
}

// ============================================================================
// Auto Result Checker for Super Match CS History (ESPN Finished Scores + Gemini Search)
// ============================================================================

async function fetchFinishedMajorLeagueScoresFromEspn(): Promise<
  Array<{ homeTeam: string; awayTeam: string; homeScore: number; awayScore: number }>
> {
  const now = new Date();
  const start = formatYyyymmddUtc(new Date(now.getTime() - 4 * 24 * 60 * 60 * 1000));
  const end = formatYyyymmddUtc(new Date(now.getTime() + 1 * 24 * 60 * 60 * 1000));
  const range = `${start}-${end}`;

  const results: Array<{ homeTeam: string; awayTeam: string; homeScore: number; awayScore: number }> = [];

  await Promise.all(
    MAJOR_LEAGUE_SPECS.map(async (lg) => {
      try {
        const res = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/soccer/${lg.slug}/scoreboard?dates=${range}`,
          { signal: AbortSignal.timeout(7000) }
        );
        if (!res.ok) return;
        const json: any = await res.json();
        for (const ev of json?.events || []) {
          const comp = ev?.competitions?.[0];
          const state = String(comp?.status?.type?.state || ev?.status?.type?.state || '');
          const completed = Boolean(comp?.status?.type?.completed || state === 'post');
          if (!completed) continue;

          const competitors: any[] = Array.isArray(comp?.competitors) ? comp.competitors : [];
          const home = competitors.find((c) => c?.homeAway === 'home');
          const away = competitors.find((c) => c?.homeAway === 'away');
          if (!home?.team?.displayName || !away?.team?.displayName) continue;

          const hs = Number(home?.score);
          const as = Number(away?.score);
          if (!Number.isFinite(hs) || !Number.isFinite(as)) continue;

          results.push({
            homeTeam: String(home.team.displayName),
            awayTeam: String(away.team.displayName),
            homeScore: hs,
            awayScore: as,
          });
        }
      } catch {
        // non-fatal per league
      }
    })
  );

  return results;
}

async function lookupFinishedScoreViaGeminiSearch(
  entry: SuperMatchHistoryEntry
): Promise<{ homeScore: number; awayScore: number } | null> {
  const ai = getServerGeminiClient();
  if (!ai) return null;
  try {
    const prompt = `Search for the final 90-minute football match score between "${entry.homeTeam}" (home) and "${entry.awayTeam}" (away) in ${entry.league} around ${entry.dateBangkok}.
If the match has finished, return ONLY JSON: {"finished": true, "homeScore": 2, "awayScore": 1}.
If it has NOT finished yet or cannot be verified, return ONLY JSON: {"finished": false}.`;

    const callPromise = ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      tools: [{ type: 'google_search' }],
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('timeout')), 12000)
    );
    const interaction: any = await Promise.race([callPromise, timeoutPromise]);
    const parsed = parseJsonFromGroundedText(String(interaction?.output_text || ''));
    if (
      parsed?.finished === true &&
      Number.isFinite(Number(parsed.homeScore)) &&
      Number.isFinite(Number(parsed.awayScore))
    ) {
      return {
        homeScore: Math.max(0, Math.round(Number(parsed.homeScore))),
        awayScore: Math.max(0, Math.round(Number(parsed.awayScore))),
      };
    }
  } catch {
    // non-fatal
  }
  return null;
}

export async function runAutoCheckSuperMatchResults(options?: {
  entryId?: string;
  dryRun?: boolean;
  sendTelegram?: boolean;
}): Promise<{
  ok: boolean;
  checkedCount: number;
  newlySettledCount: number;
  newlySettled: SuperMatchHistoryEntry[];
  entries: SuperMatchHistoryEntry[];
  stats: SuperMatchHistoryStats;
}> {
  const history = loadSuperMatchHistory();
  const pendingTargets = history.filter((h) => {
    if (options?.entryId) return h.id === options.entryId;
    return h.status === 'PENDING';
  });

  if (pendingTargets.length === 0) {
    return {
      ok: true,
      checkedCount: 0,
      newlySettledCount: 0,
      newlySettled: [],
      entries: history,
      stats: computeSuperMatchHistoryStats(history),
    };
  }

  const finishedScores = await fetchFinishedMajorLeagueScoresFromEspn();
  const newlySettled: SuperMatchHistoryEntry[] = [];

  for (const target of pendingTargets) {
    let matchedScore = finishedScores.find(
      (fsItem) =>
        teamsMatchLoosely(fsItem.homeTeam, target.homeTeam) &&
        teamsMatchLoosely(fsItem.awayTeam, target.awayTeam)
    );

    let resolved: { homeScore: number; awayScore: number } | null = matchedScore
      ? { homeScore: matchedScore.homeScore, awayScore: matchedScore.awayScore }
      : null;

    if (!resolved) {
      resolved = await lookupFinishedScoreViaGeminiSearch(target);
    }

    if (resolved) {
      const idx = history.findIndex((h) => h.id === target.id);
      if (idx >= 0) {
        const graded = evaluateSuperMatchHistoryEntry(
          history[idx],
          resolved.homeScore,
          resolved.awayScore
        );
        history[idx] = graded;
        newlySettled.push(graded);
      }
    }
  }

  if (newlySettled.length > 0 && !options?.dryRun) {
    saveSuperMatchHistory(history);
  }

  const stats = computeSuperMatchHistoryStats(history);

  if (options?.sendTelegram && !options?.dryRun && newlySettled.length > 0) {
    const tg = loadTelegramConfig();
    if (tg.botToken && tg.chatId) {
      for (const settled of newlySettled) {
        if (settled.resultNotifiedTelegram) continue;
        try {
          await sendTelegramMessage(
            tg.botToken,
            tg.chatId,
            formatSuperMatchResultTelegramMessage(settled, stats)
          );
          settled.resultNotifiedTelegram = true;
        } catch (err) {
          console.warn('[SuperMatchCS] Failed sending Telegram result report:', err);
        }
      }
      saveSuperMatchHistory(history);
    }
  }

  return {
    ok: true,
    checkedCount: pendingTargets.length,
    newlySettledCount: newlySettled.length,
    newlySettled,
    entries: history,
    stats,
  };
}
