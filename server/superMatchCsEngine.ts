/**
 * ScorePulse CS — Self-Contained Auto Super Match CS Backend Engine
 *
 * Responsibilities (Super Match CS ONLY):
 *   1. PRIMARY Source: ESPN Public Scoreboard API (`?dates=YYYYMMDD` parallel single-date queries)
 *      across the 5 core major European leagues (Premier League, La Liga, Bundesliga, Serie A, Ligue 1)
 *      plus UEFA Champions League, returning live schedules and DraftKings 1X2 + O/U odds.
 *   2. FALLBACK / ENRICHMENT Source (2-Step Gemini Search):
 *      - Step 1: Plain-text Google Search Grounding using English dates (e.g. "December 20, 2026")
 *        to fetch missing 1X2 / Over-Under 2.5 odds for ESPN fixtures without odds (or full fixtures if ESPN returns 0).
 *      - Step 2: Structured JSON conversion (`response_format: application/json`) from Step 1 plain text
 *        into validated fixtures for Poisson + Dixon-Coles + 2–3 score Dutching.
 *   3. Strict Poisson + Dixon-Coles (0-0..4-4) Multi-Score Dutching 3-Iron-Rules selection (at most 1 match/day).
 *   4. Persistent Super Match CS Win/Loss & ROI History (`.super-match-cs-history.json`).
 *   5. Automatic 90-minute result checker via ESPN finished scoreboards (`?dates=YYYYMMDD`) + Gemini Search.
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

function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const parts = String(dateKey || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return dateKey;
  }
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function dateKeyToCompactYyyymmdd(dateKey: string): string {
  return String(dateKey || '').replace(/-/g, '');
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
// Live Data Fetchers
//   1. PRIMARY: ESPN Public Scoreboard API (?dates=YYYYMMDD single-date queries)
//      across 5 core leagues (eng.1, esp.1, ger.1, ita.1, fra.1) + uefa.champions
//   2. FALLBACK / ODDS ENRICHMENT: 2-Step Gemini Search
//      Step 1: Plain-text Google Search with English dates (e.g. "December 20, 2026")
//      Step 2: Structured JSON extraction (response_format: application/json)
// ============================================================================

export interface EspnFixtureWithoutOdds {
  id: string;
  league: string;
  kickoffThai: string;
  kickoffIsoUtc: string;
  homeTeam: string;
  awayTeam: string;
  homeTeamThai?: string;
  awayTeamThai?: string;
  homeNewsDelta: number;
  awayNewsDelta: number;
  formNoteThai?: string;
}

const GEMINI_FIXTURES_JSON_SCHEMA = {
  type: 'object',
  properties: {
    fixtures: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          league: { type: 'string' },
          kickoffThai: { type: 'string' },
          homeTeam: { type: 'string' },
          awayTeam: { type: 'string' },
          homeTeamThai: { type: 'string' },
          awayTeamThai: { type: 'string' },
          homeOdds: { type: 'number' },
          drawOdds: { type: 'number' },
          awayOdds: { type: 'number' },
          over25Odds: { type: 'number' },
          under25Odds: { type: 'number' },
          homeNewsDelta: { type: 'number' },
          awayNewsDelta: { type: 'number' },
          newsSummaryThai: { type: 'string' },
          dataConfidence: { type: 'integer' },
        },
        required: ['league', 'homeTeam', 'awayTeam', 'homeOdds', 'drawOdds', 'awayOdds'],
      },
    },
  },
  required: ['fixtures'],
} as const;

function sanitizeParsedFixturesList(
  rawList: any[],
  dateBangkok: string,
  idPrefix: string = 'smcs'
): SuperMatchFixtureInput[] {
  const fixtures: SuperMatchFixtureInput[] = [];
  const seenMatchKeys = new Set<string>();

  for (let idx = 0; idx < rawList.length; idx++) {
    const item = rawList[idx];
    const league = normalizeLeagueName(String(item?.league || ''));
    const homeTeam = String(item?.homeTeam || '').trim();
    const awayTeam = String(item?.awayTeam || '').trim();
    if (!league || !homeTeam || !awayTeam) continue;

    const dedupKey = `${league}:${normalizeTeamKey(homeTeam)}:${normalizeTeamKey(awayTeam)}`;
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
      id: `${idPrefix}-${dateBangkok}-${idx + 1}`,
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

  return fixtures;
}

function extractCitationSources(interaction: any): Array<{ url: string; title?: string }> {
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
  return sources.slice(0, 12);
}

/**
 * Step 1 of 2-Step Gemini Search Fallback:
 * Runs Google Search Grounding with English date strings (e.g. "December 20, 2026")
 * and asks for plain text (no JSON formatting constraints during web search).
 */
async function geminiStep1PlainTextSearch(
  ai: GoogleGenAI,
  plainTextPrompt: string
): Promise<{ text: string; sources: Array<{ url: string; title?: string }> }> {
  const modelsToTry = ['gemini-helium', 'gemini-4-hydrogen'];
  let interaction: any = null;
  let lastErr: any = null;

  for (const model of modelsToTry) {
    try {
      const callPromise = ai.interactions.create({
        model,
        input: plainTextPrompt,
        tools: [{ type: 'google_search' }],
        generation_config: { thinking_level: 'low' },
        store: false,
      });
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Gemini Search Step 1 timeout (20s)')), 20000)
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
    throw lastErr || new Error('Gemini Search (Step 1) ไม่ตอบสนองชั่วคราว');
  }

  return {
    text: String(interaction.output_text || '').trim(),
    sources: extractCitationSources(interaction),
  };
}

/**
 * Step 2 of 2-Step Gemini Search Fallback:
 * Converts Step 1's plain-text search report into strict structured JSON
 * (`response_format: { type: "text", mime_type: "application/json", schema }`).
 */
async function geminiStep2ConvertPlainTextToJson(
  ai: GoogleGenAI,
  plainTextReport: string,
  dateBangkok: string
): Promise<SuperMatchFixtureInput[]> {
  if (!plainTextReport || plainTextReport.length < 25) return [];

  const conversionPrompt = `Convert the following football match and betting odds research text into structured JSON.
Rules:
- Extract ONLY real matches from Premier League, La Liga, Bundesliga, Serie A, Ligue 1, or UEFA Champions League that have numeric decimal 1X2 odds (homeOdds, drawOdds, awayOdds).
- If Over/Under 2.5 odds are not stated, set over25Odds: 1.92 and under25Odds: 1.92.
- Format kickoffThai in Bangkok time if known (e.g. "${dateBangkok} 22:00 น.").
- Provide natural Thai club names in homeTeamThai and awayTeamThai.
- Set homeNewsDelta and awayNewsDelta between -0.22 and +0.22 (0 if no major injury news).
- Write newsSummaryThai as 1 concise Thai sentence summarizing team news or market movement.
- If no matches with real odds appear in the text, return {"fixtures": []}.

RESEARCH TEXT:
${plainTextReport}`;

  const callPromise = ai.interactions.create({
    model: 'gemini-helium',
    input: conversionPrompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: GEMINI_FIXTURES_JSON_SCHEMA as any,
    },
    generation_config: { thinking_level: 'low' },
    store: false,
  });
  const timeoutPromise = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error('Gemini JSON Step 2 timeout (15s)')), 15000)
  );
  const interaction: any = await Promise.race([callPromise, timeoutPromise]);
  const rawJsonText = String(interaction?.output_text || '').trim();
  if (!rawJsonText) return [];

  let parsed: any = null;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch {
    parsed = parseJsonFromGroundedText(rawJsonText);
  }
  const rawList: any[] = Array.isArray(parsed?.fixtures) ? parsed.fixtures : [];
  return sanitizeParsedFixturesList(rawList, dateBangkok, 'smcs-g2');
}

/**
 * 2-Step Gemini Search Odds Enrichment for specific ESPN fixtures that lacked odds.
 * Uses English dates (e.g., "December 20, 2026") for accurate Google Search grounding.
 */
export async function enrichMissingOddsWithTwoStepGeminiSearch(
  missingFixtures: EspnFixtureWithoutOdds[],
  dateBangkok: string = getBangkokServerTime().dateKey
): Promise<{
  fixtures: SuperMatchFixtureInput[];
  sources: Array<{ url: string; title?: string }>;
}> {
  if (missingFixtures.length === 0) return { fixtures: [], sources: [] };
  const ai = getServerGeminiClient();
  if (!ai) return { fixtures: [], sources: [] };

  const todayEn = formatEnglishReadableDate(dateBangkok);
  const tomorrowEn = formatEnglishReadableDate(getNextDateKey(dateBangkok));
  const matchListText = missingFixtures
    .slice(0, 12)
    .map((m, i) => `${i + 1}. [${m.league}] ${m.homeTeam} vs ${m.awayTeam} (Kickoff ICT: ${m.kickoffThai})`)
    .join('\n');

  const step1Prompt = `Search Google for the latest decimal betting odds (1X2 Home/Draw/Away and Over/Under 2.5 goals) and key injury/team news for these football matches scheduled on ${todayEn} or ${tomorrowEn}:
${matchListText}

Write a clear PLAIN TEXT summary (do NOT output JSON). For each match found, list:
- League, Home Team vs Away Team, Kickoff time
- Decimal 1X2 odds (Home, Draw, Away) and Over/Under 2.5 odds
- One brief line on latest team readiness / injuries in Thai.`;

  const step1 = await geminiStep1PlainTextSearch(ai, step1Prompt);
  const parsedFixtures = await geminiStep2ConvertPlainTextToJson(ai, step1.text, dateBangkok);

  // Preserve ESPN canonical metadata (kickoffIsoUtc, Thai names, form note) when matched
  const enriched: SuperMatchFixtureInput[] = parsedFixtures.map((pf) => {
    const matchedEspn = missingFixtures.find(
      (mf) =>
        teamsMatchLoosely(mf.homeTeam, pf.homeTeam) &&
        teamsMatchLoosely(mf.awayTeam, pf.awayTeam)
    );
    if (!matchedEspn) return pf;
    return {
      ...pf,
      id: matchedEspn.id,
      league: matchedEspn.league,
      kickoffThai: matchedEspn.kickoffThai,
      kickoffIsoUtc: matchedEspn.kickoffIsoUtc,
      homeTeam: matchedEspn.homeTeam,
      awayTeam: matchedEspn.awayTeam,
      homeTeamThai: matchedEspn.homeTeamThai || pf.homeTeamThai,
      awayTeamThai: matchedEspn.awayTeamThai || pf.awayTeamThai,
      homeNewsDelta: pf.homeNewsDelta || matchedEspn.homeNewsDelta,
      awayNewsDelta: pf.awayNewsDelta || matchedEspn.awayNewsDelta,
      newsSummaryThai:
        pf.newsSummaryThai ||
        (matchedEspn.formNoteThai
          ? `อ้างอิงโปรแกรม ESPN + ราคาตลาดจาก Gemini Search (${matchedEspn.formNoteThai})`
          : 'อ้างอิงโปรแกรม ESPN + ราคาตลาด 1X2 จาก Gemini Search'),
    };
  });

  return { fixtures: enriched, sources: step1.sources };
}

/**
 * Full 2-Step Gemini Search Fallback (used only if ESPN Public Scoreboard returns 0 matches).
 * Uses English date format (e.g. "December 20, 2026" and "December 21, 2026") in plain-text
 * Step 1, then converts to strict JSON in Step 2 (with 1 automatic retry if Round 1 returns 0).
 */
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
  const todayEn = formatEnglishReadableDate(dateBangkok);
  const tomorrowEn = formatEnglishReadableDate(nextDateBangkok);

  const buildPlainTextSearchPrompt = (broadMode: boolean) =>
    broadMode
      ? `Search Google broadly across ESPN, Flashscore, Sofascore, BBC Sport, and Oddschecker for ALL scheduled football matches and decimal 1X2 + Over/Under 2.5 odds on ${todayEn} and ${tomorrowEn} in:
- Premier League (${todayEn} / ${tomorrowEn})
- La Liga (${todayEn} / ${tomorrowEn})
- Bundesliga (${todayEn} / ${tomorrowEn})
- Serie A (${todayEn} / ${tomorrowEn})
- Ligue 1 (${todayEn} / ${tomorrowEn})
- UEFA Champions League (${todayEn} / ${tomorrowEn})

Write a clear PLAIN TEXT report (do NOT output JSON). For each real scheduled match, include league, home team vs away team, kickoff time (ICT/UTC), decimal 1X2 odds, Over/Under 2.5 odds, and brief injury/team readiness notes.`
      : `Search Google for real upcoming football fixtures and current decimal 1X2 odds plus Over/Under 2.5 odds scheduled on ${todayEn} and early morning ${tomorrowEn} (Bangkok time) across these 5 major leagues plus Champions League:
Premier League, La Liga, Bundesliga, Serie A, Ligue 1, UEFA Champions League.

Write a clear PLAIN TEXT summary (do NOT output JSON). List every real match found with its league, Home vs Away teams, kickoff time, decimal 1X2 odds (Home / Draw / Away), Over/Under 2.5 odds, and 1-sentence team readiness news.`;

  // Round 1 (2-Step: Plain Text -> Structured JSON)
  const round1Text = await geminiStep1PlainTextSearch(ai, buildPlainTextSearchPrompt(false));
  const round1Fixtures = await geminiStep2ConvertPlainTextToJson(ai, round1Text.text, dateBangkok);
  if (round1Fixtures.length > 0) {
    return { fixtures: round1Fixtures, sources: round1Text.sources, retryAttempted: false };
  }

  // Round 2 Auto-Retry with broadened English-date query
  console.warn(
    `[SuperMatchCS] Gemini 2-step search round 1 returned 0 matches for ${todayEn}..${tomorrowEn}; retrying with broadened query...`
  );
  const round2Text = await geminiStep1PlainTextSearch(ai, buildPlainTextSearchPrompt(true));
  const round2Fixtures = await geminiStep2ConvertPlainTextToJson(ai, round2Text.text, dateBangkok);
  return {
    fixtures: round2Fixtures,
    sources: round2Text.sources.length > 0 ? round2Text.sources : round1Text.sources,
    retryAttempted: true,
  };
}

/**
 * Derives accurate Over/Under 2.5 decimal odds from ESPN's DraftKings `total` object.
 * Uses exact 2.5 odds when `overUnder === 2.5`, or shifts smoothly from the real total line.
 */
function deriveOverUnder25OddsFromEspn(oddsObj: any): { over25Odds: number; under25Odds: number } {
  const ouLine = Number(oddsObj?.overUnder) || 2.5;
  const rawOver = americanToDecimal(
    oddsObj?.total?.over?.close?.odds ?? oddsObj?.total?.over?.open?.odds ?? oddsObj?.overOdds
  );
  const rawUnder = americanToDecimal(
    oddsObj?.total?.under?.close?.odds ?? oddsObj?.total?.under?.open?.odds ?? oddsObj?.underOdds
  );

  if (Math.abs(ouLine - 2.5) < 0.05 && rawOver && rawUnder) {
    return { over25Odds: rawOver, under25Odds: rawUnder };
  }

  let pOverAtLine = 0.51;
  if (rawOver && rawUnder) {
    const inv = 1 / rawOver + 1 / rawUnder;
    pOverAtLine = (1 / rawOver) / inv;
  }

  // Convert line-L Over probability to equivalent Over 2.5 probability
  const pOver25 = Math.max(0.30, Math.min(0.76, pOverAtLine + (ouLine - 2.5) * 0.22));
  return {
    over25Odds: Math.round((1 / (pOver25 * 1.045)) * 100) / 100,
    under25Odds: Math.round((1 / ((1 - pOver25) * 1.045)) * 100) / 100,
  };
}

/**
 * PRIMARY DATA SOURCE: ESPN Public Scoreboard API (free, fast, 100% stable).
 * Queries single-date `?dates=YYYYMMDD` endpoints in parallel across the 5 core leagues
 * (`eng.1`, `esp.1`, `ger.1`, `ita.1`, `fra.1`) plus `uefa.champions` to avoid ESPN's 400 error
 * on hyphenated date ranges. Returns BOTH fixtures with live odds AND scheduled fixtures
 * missing odds (so 2-Step Gemini Search can enrich missing odds).
 */
export async function fetchDailyMajorLeagueFixturesFromEspnPrimary(
  dateBangkok: string = getBangkokServerTime().dateKey,
  dateKeysToQuery?: string[]
): Promise<{
  fixturesWithOdds: SuperMatchFixtureInput[];
  fixturesMissingOdds: EspnFixtureWithoutOdds[];
  sources: Array<{ url: string; title?: string }>;
}> {
  const nextDateBangkok = getNextDateKey(dateBangkok);
  const prevDateBangkok = addDaysToDateKey(dateBangkok, -1);

  // Query individual YYYYMMDD dates in parallel (covers today ICT + late-night/early-morning next day ICT)
  const targetDateKeys =
    dateKeysToQuery && dateKeysToQuery.length > 0
      ? dateKeysToQuery
      : [prevDateBangkok, dateBangkok, nextDateBangkok];

  const compactDates = Array.from(new Set(targetDateKeys.map(dateKeyToCompactYyyymmdd)));

  const fetchTasks: Array<Promise<{ lg: (typeof MAJOR_LEAGUE_SPECS)[number]; events: any[] }>> = [];
  for (const lg of MAJOR_LEAGUE_SPECS) {
    for (const compactDate of compactDates) {
      fetchTasks.push(
        (async () => {
          try {
            const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${lg.slug}/scoreboard?dates=${compactDate}`;
            const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
            if (!res.ok) return { lg, events: [] as any[] };
            const json: any = await res.json();
            return { lg, events: Array.isArray(json?.events) ? json.events : [] };
          } catch {
            return { lg, events: [] as any[] };
          }
        })()
      );
    }
  }

  const leaguePayloads = await Promise.all(fetchTasks);
  const nowMs = Date.now();
  const seenIds = new Set<string>();
  const upcomingWithOdds: Array<{ kickoffMs: number; fixture: SuperMatchFixtureInput }> = [];
  const upcomingMissingOdds: Array<{ kickoffMs: number; fixture: EspnFixtureWithoutOdds }> = [];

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

      const homeTeam = String(home.team.displayName);
      const awayTeam = String(away.team.displayName);
      const homeTeamThai = lookupThaiClubName(homeTeam);
      const awayTeamThai = lookupThaiClubName(awayTeam);
      const homeForm = String(home?.form || '');
      const awayForm = String(away?.form || '');
      const homeNewsDelta = computeFormDeltaFromRecentForm(homeForm);
      const awayNewsDelta = computeFormDeltaFromRecentForm(awayForm);

      const formParts: string[] = [];
      if (homeForm) formParts.push(`${homeTeamThai || homeTeam} ฟอร์ม 5 นัด: ${homeForm}`);
      if (awayForm) formParts.push(`${awayTeamThai || awayTeam} ฟอร์ม 5 นัด: ${awayForm}`);
      const formNoteThai = formParts.length > 0 ? formParts.join(' • ') : undefined;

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
      const drawML = americanToDecimal(
        oddsObj?.moneyline?.draw?.close?.odds ??
          oddsObj?.moneyline?.draw?.open?.odds ??
          oddsObj?.drawOdds?.moneyLine
      );

      seenIds.add(evId);

      if (!homeML || !awayML) {
        upcomingMissingOdds.push({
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
            homeNewsDelta,
            awayNewsDelta,
            formNoteThai,
          },
        });
        continue;
      }

      const { over25Odds, under25Odds } = deriveOverUnder25OddsFromEspn(oddsObj);

      upcomingWithOdds.push({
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
          drawOdds: drawML ?? 3.4,
          awayOdds: awayML,
          over25Odds,
          under25Odds,
          homeNewsDelta,
          awayNewsDelta,
          newsSummaryThai: formNoteThai
            ? `อ้างอิงราคาตลาดสด ESPN/DraftKings (${formNoteThai})`
            : 'อ้างอิงราคาตลาดสด 1X2 และสูง/ต่ำจาก ESPN/DraftKings ล่าสุด',
          dataConfidence: 86,
        },
      });
    }
  }

  upcomingWithOdds.sort((a, b) => a.kickoffMs - b.kickoffMs);
  upcomingMissingOdds.sort((a, b) => a.kickoffMs - b.kickoffMs);

  const windowEndMs = nowMs + 36 * 60 * 60 * 1000;
  const withOddsInWindow = upcomingWithOdds.filter((u) => u.kickoffMs <= windowEndMs);
  const missingInWindow = upcomingMissingOdds.filter((u) => u.kickoffMs <= windowEndMs);

  const fixturesWithOdds = (withOddsInWindow.length > 0 ? withOddsInWindow : upcomingWithOdds.slice(0, 20)).map(
    (u) => u.fixture
  );
  const fixturesMissingOdds = (
    missingInWindow.length > 0 ? missingInWindow : upcomingMissingOdds.slice(0, 10)
  ).map((u) => u.fixture);

  return {
    fixturesWithOdds,
    fixturesMissingOdds,
    sources: [
      {
        url: 'https://www.espn.com/soccer/scoreboard',
        title: 'ESPN Public Scoreboard API & DraftKings Odds (5 Major Leagues + UCL)',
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

    // 1. PRIMARY: ESPN Public Scoreboard API (eng.1, esp.1, ger.1, ita.1, fra.1 + uefa.champions)
    let espnResult = await fetchDailyMajorLeagueFixturesFromEspnPrimary(dateBangkok);
    fixtures = [...espnResult.fixturesWithOdds];
    if (espnResult.fixturesWithOdds.length > 0 || espnResult.fixturesMissingOdds.length > 0) {
      sources = [...espnResult.sources];
    }

    // Auto-retry ESPN once with +2/+3 day lookahead if today+tomorrow returned 0 matches
    if (espnResult.fixturesWithOdds.length === 0 && espnResult.fixturesMissingOdds.length === 0) {
      retryAttempted = true;
      console.warn(
        `[SuperMatchCS] ESPN primary returned 0 matches for ${dateBangkok}; retrying with extended 48h window...`
      );
      espnResult = await fetchDailyMajorLeagueFixturesFromEspnPrimary(dateBangkok, [
        dateBangkok,
        getNextDateKey(dateBangkok),
        addDaysToDateKey(dateBangkok, 2),
      ]);
      fixtures = [...espnResult.fixturesWithOdds];
      if (espnResult.fixturesWithOdds.length > 0 || espnResult.fixturesMissingOdds.length > 0) {
        sources = [...espnResult.sources];
      }
    }

    // 2A. 2-Step Gemini Search Odds Enrichment for any ESPN fixtures missing 1X2 odds
    if (espnResult.fixturesMissingOdds.length > 0) {
      try {
        const enriched = await enrichMissingOddsWithTwoStepGeminiSearch(
          espnResult.fixturesMissingOdds,
          dateBangkok
        );
        if (enriched.fixtures.length > 0) {
          const seenIds = new Set(fixtures.map((f) => f.id));
          for (const ef of enriched.fixtures) {
            if (!seenIds.has(ef.id)) {
              fixtures.push(ef);
              seenIds.add(ef.id);
            }
          }
          sources = [...sources, ...enriched.sources].slice(0, 12);
        }
      } catch (enrichErr: any) {
        console.warn(
          '[SuperMatchCS] Gemini 2-step odds enrichment skipped (continuing with ESPN odds):',
          enrichErr?.message || enrichErr
        );
      }
    }

    // 2B. Full 2-Step Gemini Search Fallback ONLY if ESPN yielded 0 usable fixtures
    if (fixtures.length === 0) {
      try {
        const grounded = await fetchDailyMajorLeagueFixturesWithGeminiSearch(dateBangkok);
        fixtures = grounded.fixtures;
        if (grounded.sources.length > 0) {
          sources = [...sources, ...grounded.sources].slice(0, 12);
        }
        if (grounded.retryAttempted) retryAttempted = true;
      } catch (geminiErr: any) {
        console.warn(
          '[SuperMatchCS] Gemini 2-step fallback unavailable/rate-limited:',
          geminiErr?.message || geminiErr
        );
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
  // Query individual single-date YYYYMMDD endpoints (avoiding ESPN 400 on date ranges)
  const compactDates = [-3, -2, -1, 0].map((offset) =>
    formatYyyymmddUtc(new Date(now.getTime() + offset * 24 * 60 * 60 * 1000))
  );

  const results: Array<{ homeTeam: string; awayTeam: string; homeScore: number; awayScore: number }> = [];
  const seenKeys = new Set<string>();

  const tasks: Array<Promise<void>> = [];
  for (const lg of MAJOR_LEAGUE_SPECS) {
    for (const compactDate of compactDates) {
      tasks.push(
        (async () => {
          try {
            const res = await fetch(
              `https://site.api.espn.com/apis/site/v2/sports/soccer/${lg.slug}/scoreboard?dates=${compactDate}`,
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

              const key = `${home.team.displayName}::${away.team.displayName}::${hs}-${as}`;
              if (seenKeys.has(key)) continue;
              seenKeys.add(key);

              results.push({
                homeTeam: String(home.team.displayName),
                awayTeam: String(away.team.displayName),
                homeScore: hs,
                awayScore: as,
              });
            }
          } catch {
            // non-fatal per league/date
          }
        })()
      );
    }
  }

  await Promise.all(tasks);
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
