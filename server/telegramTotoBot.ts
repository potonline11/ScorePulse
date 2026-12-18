/**
 * ScorePulse xG — Two-Way Telegram Bot & Webhook Engine for 1xBet TOTO
 *
 * Capabilities:
 *   1. Webhook-first + Polling fallback: receives single photos, multi-photo albums
 *      (`media_group_id` batched with a 2.5s debounce window), text commands, and Inline Buttons.
 *   2. Instant Auto-Acknowledge: replies immediately with
 *      "⏳ กำลังสแกนภาพและคำนวณสูตร ScorePulse v3.1..." once per batch/album,
 *      then runs Gemini Vision OCR -> Monte Carlo v3.1 -> saves coupon & History -> replies to the same chat.
 *   3. Inline Button actions:
 *      - 📥 โหลดข้อมูลรอบต่อไป (`toto_next`)
 *      - 🏁 ตรวจผลงวดล่าสุด (`toto_check`)
 *      - 🔄 อัปเดตราคาสดรอบนี้ (`toto_now`)
 *   4. Secure Webhook Setup & Verification:
 *      - Server-side setWebhook / getWebhookInfo / deleteWebhook with strict HTTPS public URL validation
 *      - Timing-safe verification of `X-Telegram-Bot-Api-Secret-Token`
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  loadTelegramConfig,
  saveTelegramConfig,
  sendTelegramMessage,
  RUNTIME_DATA_DIR,
} from './dailyEngine.js';
import {
  fetchLiveTotoSlate,
  buildNextDayTotoSlate,
  loadTotoScheduleConfig,
  saveTotoScheduleConfig,
  sanitizeReducedSetCount,
  loadActiveTotoCoupon,
  clearActiveTotoCoupon,
  scanAndSaveTotoScreenshots,
  formatTelegramTotoScanReply,
  recordTotoHistoryFromDispatch,
  loadTotoHistory,
  runAutoCheckTotoResults,
  MIXED_DRAW_WARNING_TEXT,
  hasTotoCaptionOverride,
  hasStepCaptionOverride,
  resolveImageRouteDecision,
  analyzeStepSingleOddsScreenshots,
  formatTelegramStepSingleReply,
  type TotoScreenshotInput,
  type TotoReducedSetBudget,
} from './totoEngine.js';
import {
  TOTO_MODE_CONFIGS,
  analyzeTotoSlate,
  optimizeTotoTicket,
  buildReducedSystemPlan,
  escapeTelegramHtml,
  formatTotoTicketText,
  formatTotoResultReportText,
  type TotoMode,
  type TotoHistoryEntry,
} from '../src/utils/totoMath.js';

export const INSTANT_SCAN_ACK_TEXT = '⏳ [v3.1] กำลังรวมภาพและคำนวณโพย TOTO...';
export const INSTANT_STEP_ACK_TEXT = '⏳ กำลังวิเคราะห์บอลเต็ง / สเต็ป (โหมด 2 กลยุทธ์)...';
const ALBUM_DEBOUNCE_MS = 3000;
const MAX_BATCH_IMAGES = 10;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB safety cap per image

export const TELEGRAM_BOT_COMMANDS = [
  { command: 'menu', description: 'แผงควบคุม ScorePulse TOTO v3.1' },
  { command: 'latest', description: 'ดูโพยและรหัสกดด่วนงวดล่าสุด' },
  { command: 'check', description: 'ตรวจผลบอลจริงของงวดล่าสุด' },
  { command: 'budget', description: 'ตั้งค่างบจำนวนชุดโพย (1/8/12/16 ชุด)' },
  { command: 'stats', description: 'สรุปสถิติย้อนหลังและอัตราเข้า 9+ คู่' },
  { command: 'help', description: 'วิธีใช้งานและคำสั่งบอททั้งหมด' },
] as const;

export function buildTotoTelegramKeyboard(mode: TotoMode = 'TOTO_FOOTBALL_14') {
  return {
    inline_keyboard: [
      [
        { text: '📥 โหลดข้อมูลรอบต่อไป', callback_data: `toto_next:${mode}` },
        { text: '🏁 ตรวจผลงวดล่าสุด', callback_data: `toto_check:${mode}` },
      ],
      [
        { text: '🎛️ แผงควบคุม (/menu)', callback_data: 'toto_menu' },
        { text: '⚙️ ตั้งค่างบชุดโพย', callback_data: 'toto_budget' },
      ],
    ],
  };
}

export function buildTelegramMenuKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: '📋 ดูโพยงวดล่าสุด', callback_data: 'toto_latest' },
        { text: '✅ ตรวจผลงวดนี้', callback_data: 'toto_check' },
      ],
      [
        { text: '⚙️ ตั้งค่างบ 8/12/16 ชุด', callback_data: 'toto_budget' },
        { text: '📊 สถิติย้อนหลัง', callback_data: 'toto_stats' },
      ],
      [{ text: '❓ วิธีใช้งาน / คำสั่งทั้งหมด', callback_data: 'toto_help' }],
    ],
  };
}

export function buildTelegramBudgetKeyboard(currentSets: TotoReducedSetBudget) {
  const label = (n: TotoReducedSetBudget, desc: string) =>
    currentSets === n ? `✅ ${n} ชุด (${desc})` : `${n} ชุด (${desc})`;
  return {
    inline_keyboard: [
      [
        { text: label(1, 'ประหยัดสุด'), callback_data: 'toto_set_budget:1' },
        { text: label(8, 'แนะนำ'), callback_data: 'toto_set_budget:8' },
      ],
      [
        { text: label(12, 'เกาะกลุ่ม'), callback_data: 'toto_set_budget:12' },
        { text: label(16, 'ครอบคลุมกว้าง'), callback_data: 'toto_set_budget:16' },
      ],
      [{ text: '🔙 กลับแผงควบคุม', callback_data: 'toto_menu' }],
    ],
  };
}

const INBOX_STATE_FILE = path.join(RUNTIME_DATA_DIR, '.telegram-inbox-state.json');

export interface TelegramInboxState {
  initialized: boolean;
  lastUpdateId: number;
  totalScans: number;
  lastScanAt?: string;
  lastStatus?: string;
  webhookUrl?: string;
  webhookConnectedAt?: string;
  webhookSecretEnforced?: boolean;
}

function loadInboxState(): TelegramInboxState {
  try {
    if (fs.existsSync(INBOX_STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(INBOX_STATE_FILE, 'utf-8'));
      return {
        initialized: Boolean(parsed.initialized),
        lastUpdateId: Number(parsed.lastUpdateId) || 0,
        totalScans: Number(parsed.totalScans) || 0,
        lastScanAt: parsed.lastScanAt,
        lastStatus: parsed.lastStatus,
        webhookUrl: parsed.webhookUrl,
        webhookConnectedAt: parsed.webhookConnectedAt,
        webhookSecretEnforced: Boolean(parsed.webhookSecretEnforced),
      };
    }
  } catch {
    // ignore read error
  }
  return {
    initialized: false,
    lastUpdateId: 0,
    totalScans: 0,
  };
}

function saveInboxState(state: TelegramInboxState): void {
  try {
    fs.writeFileSync(INBOX_STATE_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[TelegramTotoBot] Failed saving .telegram-inbox-state.json:', err);
  }
}

export function getTelegramBotInboxStatus(): TelegramInboxState & { active: boolean } {
  const tg = loadTelegramConfig();
  const st = loadInboxState();
  return {
    ...st,
    active: Boolean(tg.botToken && tg.chatId),
  };
}

/**
 * Computes the server-side Telegram Webhook Secret Token (`[A-Za-z0-9_-]{1,256}`).
 * Uses `TELEGRAM_WEBHOOK_SECRET` from env when configured, otherwise derives a
 * deterministic per-bot HMAC token so verification survives serverless cold starts.
 */
export function getTelegramWebhookSecret(botToken?: string): string {
  const envSecret = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  if (envSecret) {
    return envSecret.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 128);
  }
  const token = String(botToken || loadTelegramConfig().botToken || '').trim();
  if (!token) return '';
  return crypto
    .createHmac('sha256', 'scorepulse-telegram-webhook-v1')
    .update(token)
    .digest('hex')
    .slice(0, 48);
}

/**
 * Validates the `X-Telegram-Bot-Api-Secret-Token` header using constant-time comparison.
 */
export function verifyTelegramWebhookSecret(
  headerValue: string | string[] | undefined
): { ok: boolean; reason?: string } {
  const tg = loadTelegramConfig();
  const st = loadInboxState();
  const envSecretConfigured = Boolean(String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim());
  const expected = getTelegramWebhookSecret(tg.botToken);
  const provided = Array.isArray(headerValue) ? String(headerValue[0] || '') : String(headerValue || '');

  // If no secret is configured anywhere, allow only if no header was sent
  if (!expected) {
    return { ok: true };
  }

  // Enforce strictly when env secret is set, when webhook was set up via our app, or when a header is provided
  const shouldEnforce = envSecretConfigured || Boolean(st.webhookSecretEnforced) || Boolean(provided);
  if (!shouldEnforce) {
    return { ok: true };
  }

  if (!provided) {
    return { ok: false, reason: 'Missing X-Telegram-Bot-Api-Secret-Token header' };
  }

  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) {
    return { ok: false, reason: 'Invalid webhook secret token' };
  }
  if (!crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    return { ok: false, reason: 'Invalid webhook secret token' };
  }
  return { ok: true };
}

/**
 * Validates and normalizes a public HTTPS origin for Telegram setWebhook.
 * Blocks non-HTTPS schemes, loopback, private RFC1918 networks, and link-local metadata hosts.
 */
export function validatePublicHttpsOrigin(rawDomain: string): { ok: true; origin: string } | { ok: false; error: string } {
  const trimmed = String(rawDomain || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'กรุณาระบุโดเมน HTTPS ของแอป (เช่น https://your-app.vercel.app)' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
  } catch {
    return { ok: false, error: 'รูปแบบโดเมน URL ไม่ถูกต้อง' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Telegram Webhook รองรับเฉพาะโดเมน HTTPS เท่านั้น (ไม่สามารถใช้ http:// ได้)' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    !host.includes('.') ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return {
      ok: false,
      error: 'Telegram ไม่สามารถส่ง Webhook มายัง localhost หรือ IP ภายในได้ — กรุณาใช้โดเมนสาธารณะ HTTPS (เช่น Vercel URL)',
    };
  }

  return { ok: true, origin: `https://${parsed.host}` };
}

export interface TelegramWebhookStatusInfo {
  ok: boolean;
  configured: boolean;
  connected: boolean;
  webhookUrl: string;
  expectedWebhookUrl?: string;
  matchesCurrentDomain?: boolean;
  pendingUpdateCount: number;
  lastErrorDate?: string;
  lastErrorMessage?: string;
  maxConnections?: number;
  allowedUpdates?: string[];
  hasSecretToken: boolean;
  ipAddress?: string;
  hasCustomCertificate?: boolean;
  albumStorageMode?: 'vercel-kv' | 'tmp-cache';
  supportsChannelPost?: boolean;
  checkedAt?: string;
  error?: string;
}

export async function getTelegramWebhookInfo(
  botTokenOverride?: string,
  expectedBaseOrigin?: string
): Promise<TelegramWebhookStatusInfo> {
  const tg = loadTelegramConfig();
  const token = String(botTokenOverride || tg.botToken || '').trim();
  const expectedWebhookUrl = expectedBaseOrigin
    ? `${expectedBaseOrigin.replace(/\/+$/, '')}/api/telegram/webhook`
    : undefined;

  const albumStorageMode = getAlbumStorageMode();
  const checkedAt = new Date().toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' });

  if (!token) {
    return {
      ok: false,
      configured: false,
      connected: false,
      webhookUrl: '',
      expectedWebhookUrl,
      matchesCurrentDomain: false,
      pendingUpdateCount: 0,
      hasSecretToken: false,
      albumStorageMode,
      supportsChannelPost: true,
      checkedAt,
      error: 'ยังไม่ได้ตั้งค่า Telegram Bot Token',
    };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getWebhookInfo`, {
      signal: AbortSignal.timeout(8000),
    });
    const data: any = await res.json();
    if (!res.ok || !data?.ok || !data?.result) {
      return {
        ok: false,
        configured: true,
        connected: false,
        webhookUrl: '',
        expectedWebhookUrl,
        matchesCurrentDomain: false,
        pendingUpdateCount: 0,
        hasSecretToken: false,
        albumStorageMode,
        supportsChannelPost: true,
        checkedAt,
        error: data?.description || `Telegram API error (HTTP ${res.status})`,
      };
    }

    const r = data.result;
    const webhookUrl = String(r.url || '').trim();
    const connected = Boolean(webhookUrl);
    const normalizedUrl = webhookUrl.replace(/\/+$/, '');
    const normalizedOrigin = expectedBaseOrigin ? expectedBaseOrigin.replace(/\/+$/, '') : '';
    const matchesCurrentDomain = Boolean(
      connected &&
        normalizedOrigin &&
        (normalizedUrl === `${normalizedOrigin}/api/telegram/webhook` ||
          normalizedUrl === `${normalizedOrigin}/api/telegram-webhook`)
    );

    const lastErrorDate =
      typeof r.last_error_date === 'number' && r.last_error_date > 0
        ? new Date(r.last_error_date * 1000).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })
        : undefined;

    const allowedUpdates: string[] | undefined = Array.isArray(r.allowed_updates)
      ? r.allowed_updates.map((x: unknown) => String(x))
      : undefined;
    // Per Telegram Bot API: when allowed_updates is omitted/empty, Telegram sends default updates including message & channel_post
    const supportsChannelPost =
      !allowedUpdates || allowedUpdates.length === 0 || allowedUpdates.includes('channel_post');

    const st = loadInboxState();
    if (st.webhookUrl !== webhookUrl) {
      saveInboxState({
        ...st,
        webhookUrl: webhookUrl || undefined,
      });
    }

    return {
      ok: true,
      configured: true,
      connected,
      webhookUrl,
      expectedWebhookUrl,
      matchesCurrentDomain,
      pendingUpdateCount: Number(r.pending_update_count) || 0,
      lastErrorDate,
      lastErrorMessage: r.last_error_message ? String(r.last_error_message) : undefined,
      maxConnections: Number(r.max_connections) || undefined,
      allowedUpdates,
      hasSecretToken: Boolean(st.webhookSecretEnforced || process.env.TELEGRAM_WEBHOOK_SECRET),
      ipAddress: r.ip_address ? String(r.ip_address) : undefined,
      hasCustomCertificate: Boolean(r.has_custom_certificate),
      albumStorageMode,
      supportsChannelPost,
      checkedAt,
    };
  } catch (err: any) {
    return {
      ok: false,
      configured: true,
      connected: false,
      webhookUrl: '',
      expectedWebhookUrl,
      matchesCurrentDomain: false,
      pendingUpdateCount: 0,
      hasSecretToken: false,
      albumStorageMode,
      supportsChannelPost: true,
      checkedAt,
      error: err?.message || 'ไม่สามารถตรวจสอบสถานะ Webhook จาก Telegram ได้',
    };
  }
}

export async function setupTelegramWebhook(params: {
  botToken?: string;
  baseUrl: string;
  dropPendingUpdates?: boolean;
}): Promise<{
  ok: boolean;
  webhookUrl?: string;
  message: string;
  status?: TelegramWebhookStatusInfo;
}> {
  const tg = loadTelegramConfig();
  const token = String(params.botToken || tg.botToken || '').trim();
  if (!token) {
    return { ok: false, message: 'กรุณากรอกและบันทึก Telegram Bot Token ก่อนเชื่อมต่อ Webhook ครับ' };
  }

  const originCheck = validatePublicHttpsOrigin(params.baseUrl);
  if (!originCheck.ok) {
    return { ok: false, message: originCheck.error };
  }

  const webhookUrl = `${originCheck.origin}/api/telegram/webhook`;
  const secretToken = getTelegramWebhookSecret(token);

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: webhookUrl,
        secret_token: secretToken || undefined,
        allowed_updates: ['message', 'channel_post', 'callback_query'],
        drop_pending_updates: Boolean(params.dropPendingUpdates),
      }),
      signal: AbortSignal.timeout(10000),
    });
    const data: any = await res.json();
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        webhookUrl,
        message: `Telegram ปฏิเสธการตั้งค่า Webhook: ${data?.description || `HTTP ${res.status}`}`,
      };
    }

    const st = loadInboxState();
    saveInboxState({
      ...st,
      webhookUrl,
      webhookConnectedAt: new Date().toISOString(),
      webhookSecretEnforced: Boolean(secretToken),
      lastStatus: `เชื่อมต่อ Two-Way Webhook แล้ว (${webhookUrl})`,
    });

    // Best-effort: register Bot Commands menu (/menu, /latest, /check, /budget, /stats, /help) with Telegram
    await registerTelegramBotCommands(token).catch(() => {});

    const status = await getTelegramWebhookInfo(token, originCheck.origin);
    return {
      ok: true,
      webhookUrl,
      message: `เชื่อมต่อ Telegram Two-Way Webhook สำเร็จแล้ว! (${webhookUrl})`,
      status,
    };
  } catch (err: any) {
    return {
      ok: false,
      webhookUrl,
      message: `เชื่อมต่อ Webhook ไม่สำเร็จ: ${err?.message || 'Network Error'}`,
    };
  }
}

export async function deleteTelegramWebhook(
  botTokenOverride?: string,
  expectedBaseOrigin?: string
): Promise<{ ok: boolean; message: string; status?: TelegramWebhookStatusInfo }> {
  const tg = loadTelegramConfig();
  const token = String(botTokenOverride || tg.botToken || '').trim();
  if (!token) {
    return { ok: false, message: 'ยังไม่ได้ตั้งค่า Telegram Bot Token' };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/deleteWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ drop_pending_updates: false }),
      signal: AbortSignal.timeout(8000),
    });
    const data: any = await res.json();
    if (!res.ok || !data?.ok) {
      return { ok: false, message: data?.description || `deleteWebhook failed (HTTP ${res.status})` };
    }

    const st = loadInboxState();
    saveInboxState({
      ...st,
      webhookUrl: undefined,
      webhookConnectedAt: undefined,
      webhookSecretEnforced: false,
      lastStatus: 'ยกเลิก Webhook แล้ว (สลับกลับโหมด Polling อัตโนมัติ)',
    });

    const status = await getTelegramWebhookInfo(token, expectedBaseOrigin);
    return { ok: true, message: 'ยกเลิกการเชื่อมต่อ Webhook เรียบร้อยแล้ว', status };
  } catch (err: any) {
    return { ok: false, message: `ยกเลิก Webhook ไม่สำเร็จ: ${err?.message || 'Network Error'}` };
  }
}

async function sendTelegramChatAction(botToken: string, chatId: string, action: 'typing' = 'typing'): Promise<void> {
  try {
    await fetch(`https://api.telegram.org/bot${botToken}/sendChatAction`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, action }),
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    // non-fatal UX hint
  }
}

async function sendInstantTelegramMessageWithId(
  botToken: string,
  chatId: string,
  text: string
): Promise<number | null> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(6000),
    });
    const data: any = await res.json();
    if (res.ok && data?.ok && typeof data?.result?.message_id === 'number') {
      return data.result.message_id;
    }
  } catch {
    // non-fatal
  }
  return null;
}

async function deleteTelegramMessageSilent(botToken: string, chatId: string, messageId: number): Promise<void> {
  try {
    await fetch(`https://api.telegram.org/bot${botToken}/deleteMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, message_id: messageId }),
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    // non-fatal
  }
}

async function downloadTelegramFileAsBase64(
  botToken: string,
  fileId: string,
  fallbackMime = 'image/jpeg'
): Promise<TotoScreenshotInput | null> {
  try {
    const infoRes = await fetch(
      `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`,
      { signal: AbortSignal.timeout(8000) }
    );
    const infoJson: any = await infoRes.json();
    const filePath = String(infoJson?.result?.file_path || '');
    // Validate Telegram file_path cleanly (no path traversal or URL schemes)
    if (
      !infoRes.ok ||
      !infoJson?.ok ||
      !filePath ||
      filePath.includes('..') ||
      filePath.includes('://') ||
      filePath.startsWith('/')
    ) {
      return null;
    }

    const fileRes = await fetch(`https://api.telegram.org/file/bot${botToken}/${filePath}`, {
      signal: AbortSignal.timeout(15000),
    });
    if (!fileRes.ok) return null;

    const arrayBuf = await fileRes.arrayBuffer();
    if (arrayBuf.byteLength > MAX_IMAGE_BYTES) {
      console.warn('[TelegramTotoBot] Image exceeds 10MB safety cap, skipping');
      return null;
    }

    const base64 = Buffer.from(arrayBuf).toString('base64');
    const lowerPath = filePath.toLowerCase();
    const mimeType = lowerPath.endsWith('.png')
      ? 'image/png'
      : lowerPath.endsWith('.webp')
      ? 'image/webp'
      : fallbackMime;

    return { mimeType, data: base64 };
  } catch (err: any) {
    console.warn('[TelegramTotoBot] Failed downloading file:', err?.message);
    return null;
  }
}

export interface AlbumPhotoEntry {
  fileId: string;
  mimeType: string;
  caption?: string;
  messageId?: number;
  addedAt: number;
}

interface PendingPhotoBatch {
  batchKey: string;
  chatId: string;
  botToken: string;
  mediaGroupId?: string;
  items: AlbumPhotoEntry[];
  ackSent: boolean;
  ackMessageId?: number | null;
  timer: ReturnType<typeof setTimeout>;
  completionPromise: Promise<void>;
  resolveCompletion: () => void;
}

const pendingBatches = new Map<string, PendingPhotoBatch>();

// ============================================================================
// Stateless Album Aggregation Store for Vercel Serverless (Vercel KV / Upstash REST + /tmp Atomic Lock + Memory Cache)
// Collects concurrent media_group_id photo webhooks, elects ONE leader atomically, waits 2.5s, and scans all together.
// ============================================================================

const ALBUM_CACHE_DIR = path.join(RUNTIME_DATA_DIR, '.telegram-albums');
const ALBUM_TTL_SEC = 180;
const albumMemoryItems = new Map<string, AlbumPhotoEntry[]>();
const albumMemoryLeaders = new Set<string>();

function getKvRestConfig(): { url: string; token: string } | null {
  const url = String(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const token = String(process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (!url || !token) return null;
  return { url, token };
}

export function getAlbumStorageMode(): 'vercel-kv' | 'tmp-cache' {
  return getKvRestConfig() ? 'vercel-kv' : 'tmp-cache';
}

async function runKvCommand(args: Array<string | number>): Promise<any> {
  const cfg = getKvRestConfig();
  if (!cfg) return null;
  try {
    const res = await fetch(cfg.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    return data?.result ?? null;
  } catch {
    return null;
  }
}

function ensureAlbumCacheDir(): void {
  try {
    if (!fs.existsSync(ALBUM_CACHE_DIR)) {
      fs.mkdirSync(ALBUM_CACHE_DIR, { recursive: true });
    }
  } catch {
    // non-fatal
  }
}

function safeAlbumFilePrefix(chatId: string, mediaGroupId: string): string {
  const raw = `${chatId}_${mediaGroupId}`;
  return raw.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 120);
}

function albumItemsFilePath(chatId: string, mediaGroupId: string): string {
  return path.join(ALBUM_CACHE_DIR, `${safeAlbumFilePrefix(chatId, mediaGroupId)}.items.json`);
}

function albumPerItemFilePath(chatId: string, mediaGroupId: string, entry: AlbumPhotoEntry): string {
  const prefix = safeAlbumFilePrefix(chatId, mediaGroupId);
  const msgPart = typeof entry.messageId === 'number' ? String(entry.messageId) : '0';
  const hash = crypto.createHash('sha1').update(entry.fileId).digest('hex').slice(0, 12);
  return path.join(ALBUM_CACHE_DIR, `${prefix}__item__${msgPart}__${hash}.json`);
}

function listAlbumPerItemFiles(chatId: string, mediaGroupId: string): string[] {
  try {
    if (!fs.existsSync(ALBUM_CACHE_DIR)) return [];
    const prefix = `${safeAlbumFilePrefix(chatId, mediaGroupId)}__item__`;
    return fs
      .readdirSync(ALBUM_CACHE_DIR)
      .filter((name) => name.startsWith(prefix) && name.endsWith('.json'))
      .map((name) => path.join(ALBUM_CACHE_DIR, name));
  } catch {
    return [];
  }
}

function albumLeaderLockPath(chatId: string, mediaGroupId: string): string {
  return path.join(ALBUM_CACHE_DIR, `${safeAlbumFilePrefix(chatId, mediaGroupId)}.leader.lock`);
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

function mergeAndSortAlbumEntries(lists: AlbumPhotoEntry[][]): AlbumPhotoEntry[] {
  const byFileId = new Map<string, AlbumPhotoEntry>();
  for (const list of lists) {
    for (const item of list) {
      if (!item?.fileId) continue;
      if (!byFileId.has(item.fileId)) {
        byFileId.set(item.fileId, item);
      }
    }
  }
  return Array.from(byFileId.values())
    .sort((a, b) => {
      const ma = typeof a.messageId === 'number' ? a.messageId : Number.MAX_SAFE_INTEGER;
      const mb = typeof b.messageId === 'number' ? b.messageId : Number.MAX_SAFE_INTEGER;
      if (ma !== mb) return ma - mb;
      return (a.addedAt || 0) - (b.addedAt || 0);
    })
    .slice(0, MAX_BATCH_IMAGES);
}

async function appendStatelessAlbumItem(
  chatId: string,
  mediaGroupId: string,
  entry: AlbumPhotoEntry,
  persistDisk = true
): Promise<AlbumPhotoEntry[]> {
  const memKey = `${chatId}:mg:${mediaGroupId}`;
  const currentMem = albumMemoryItems.get(memKey) || [];
  const mergedMem = mergeAndSortAlbumEntries([currentMem, [entry]]);
  albumMemoryItems.set(memKey, mergedMem);

  if (getKvRestConfig()) {
    const kvKey = `sp:album:items:${memKey}`;
    await runKvCommand(['RPUSH', kvKey, JSON.stringify(entry)]);
    await runKvCommand(['EXPIRE', kvKey, ALBUM_TTL_SEC]);
  }

  // Write ONE atomic file per photo (zero read-modify-write races when 5+ photos hit concurrently!)
  if (persistDisk) {
    try {
      ensureAlbumCacheDir();
      const itemFile = albumPerItemFilePath(chatId, mediaGroupId, entry);
      fs.writeFileSync(itemFile, JSON.stringify(entry), 'utf-8');
    } catch {
      // non-fatal; memory / KV still has the entry
    }
  }

  return mergedMem;
}

async function claimStatelessAlbumLeader(
  chatId: string,
  mediaGroupId: string,
  persistDisk = true
): Promise<boolean> {
  const memKey = `${chatId}:mg:${mediaGroupId}`;

  // 1. If Vercel KV / Upstash Redis is configured, use atomic SET NX across ALL Serverless containers!
  if (getKvRestConfig()) {
    const kvLockKey = `sp:album:leader:${memKey}`;
    const res = await runKvCommand(['SET', kvLockKey, '1', 'NX', 'EX', ALBUM_TTL_SEC]);
    const won = res === 'OK';
    if (won) albumMemoryLeaders.add(memKey);
    return won;
  }

  // 2. Same-process atomic check
  if (albumMemoryLeaders.has(memKey)) {
    return false;
  }

  // 3. Cross-process POSIX atomic O_EXCL lock in /tmp (works on warm Vercel containers & local Node)
  if (persistDisk) {
    try {
      ensureAlbumCacheDir();
      const lockPath = albumLeaderLockPath(chatId, mediaGroupId);
      const fd = fs.openSync(lockPath, 'wx');
      fs.writeSync(fd, String(Date.now()));
      fs.closeSync(fd);
      albumMemoryLeaders.add(memKey);
      return true;
    } catch (err: any) {
      if (err?.code === 'EEXIST') {
        // Stale lock guard (> 3 minutes old)
        try {
          const lockPath = albumLeaderLockPath(chatId, mediaGroupId);
          const stat = fs.statSync(lockPath);
          if (Date.now() - stat.mtimeMs > ALBUM_TTL_SEC * 1000) {
            fs.unlinkSync(lockPath);
            const fd = fs.openSync(lockPath, 'wx');
            fs.writeSync(fd, String(Date.now()));
            fs.closeSync(fd);
            albumMemoryLeaders.add(memKey);
            return true;
          }
        } catch {
          // another request holds the lock
        }
        return false;
      }
      // Filesystem error (e.g. read-only): fall back to in-memory leader claim
    }
  }

  albumMemoryLeaders.add(memKey);
  return true;
}

async function readStatelessAlbumItems(chatId: string, mediaGroupId: string): Promise<AlbumPhotoEntry[]> {
  const memKey = `${chatId}:mg:${mediaGroupId}`;
  const lists: AlbumPhotoEntry[][] = [albumMemoryItems.get(memKey) || []];

  if (getKvRestConfig()) {
    const kvKey = `sp:album:items:${memKey}`;
    const rawItems = await runKvCommand(['LRANGE', kvKey, 0, -1]);
    if (Array.isArray(rawItems)) {
      const parsedKv: AlbumPhotoEntry[] = [];
      for (const raw of rawItems) {
        try {
          const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
          if (obj?.fileId) parsedKv.push(obj);
        } catch {
          // ignore bad entry
        }
      }
      lists.push(parsedKv);
    }
  }

  // Read all per-photo atomic files (plus legacy single .items.json if present)
  try {
    const perItemFiles = listAlbumPerItemFiles(chatId, mediaGroupId);
    const diskItems: AlbumPhotoEntry[] = [];
    for (const fp of perItemFiles) {
      try {
        const parsed = JSON.parse(fs.readFileSync(fp, 'utf-8'));
        if (parsed?.fileId) diskItems.push(parsed);
      } catch {
        // ignore partial/corrupt entry
      }
    }
    if (diskItems.length > 0) lists.push(diskItems);

    const legacyPath = albumItemsFilePath(chatId, mediaGroupId);
    if (fs.existsSync(legacyPath)) {
      const parsed = JSON.parse(fs.readFileSync(legacyPath, 'utf-8'));
      if (Array.isArray(parsed)) lists.push(parsed);
    }
  } catch {
    // ignore
  }

  return mergeAndSortAlbumEntries(lists);
}

async function cleanupStatelessAlbum(chatId: string, mediaGroupId: string): Promise<void> {
  const memKey = `${chatId}:mg:${mediaGroupId}`;
  albumMemoryItems.delete(memKey);
  albumMemoryLeaders.delete(memKey);

  if (getKvRestConfig()) {
    await runKvCommand(['DEL', `sp:album:items:${memKey}`, `sp:album:leader:${memKey}`]);
  }

  const filesToDelete = [
    ...listAlbumPerItemFiles(chatId, mediaGroupId),
    albumItemsFilePath(chatId, mediaGroupId),
    albumLeaderLockPath(chatId, mediaGroupId),
  ];
  for (const fp of filesToDelete) {
    try {
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
    } catch {
      // ignore
    }
  }
}

// ============================================================================
// Persistent + In-Memory Webhook Deduplication (update_id, message_id, media_group_id)
// Prevents Telegram webhook retries from sending duplicate slips or double acknowledgements.
// ============================================================================

const DEDUP_STATE_FILE = path.join(RUNTIME_DATA_DIR, '.telegram-dedup-state.json');
const DEDUP_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_DEDUP_ENTRIES = 500;

type MediaGroupDedupStatus = 'COLLECTING' | 'PROCESSING' | 'DONE';

interface TelegramDedupState {
  updateIds: Record<string, number>;
  messageKeys: Record<string, number>;
  mediaGroups: Record<string, { status: MediaGroupDedupStatus; updatedAt: number }>;
}

let dedupMemoryCache: TelegramDedupState | null = null;

function pruneDedupState(state: TelegramDedupState, now = Date.now()): TelegramDedupState {
  const cutoff = now - DEDUP_TTL_MS;

  const pruneTimestampMap = (map: Record<string, number>, maxCount: number): Record<string, number> => {
    const entries = Object.entries(map).filter(([, ts]) => Number.isFinite(ts) && ts >= cutoff);
    if (entries.length > maxCount) {
      entries.sort((a, b) => b[1] - a[1]);
      entries.length = maxCount;
    }
    return Object.fromEntries(entries);
  };

  const mgEntries = Object.entries(state.mediaGroups).filter(
    ([, v]) => v && Number.isFinite(v.updatedAt) && v.updatedAt >= cutoff
  );
  if (mgEntries.length > 250) {
    mgEntries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
    mgEntries.length = 250;
  }

  return {
    updateIds: pruneTimestampMap(state.updateIds || {}, MAX_DEDUP_ENTRIES),
    messageKeys: pruneTimestampMap(state.messageKeys || {}, MAX_DEDUP_ENTRIES),
    mediaGroups: Object.fromEntries(mgEntries),
  };
}

function loadDedupState(): TelegramDedupState {
  const base: TelegramDedupState = dedupMemoryCache
    ? {
        updateIds: { ...dedupMemoryCache.updateIds },
        messageKeys: { ...dedupMemoryCache.messageKeys },
        mediaGroups: { ...dedupMemoryCache.mediaGroups },
      }
    : { updateIds: {}, messageKeys: {}, mediaGroups: {} };

  try {
    if (fs.existsSync(DEDUP_STATE_FILE)) {
      const disk = JSON.parse(fs.readFileSync(DEDUP_STATE_FILE, 'utf-8'));
      if (disk && typeof disk === 'object') {
        Object.assign(base.updateIds, disk.updateIds || {});
        Object.assign(base.messageKeys, disk.messageKeys || {});
        Object.assign(base.mediaGroups, disk.mediaGroups || {});
      }
    }
  } catch {
    // ignore corrupt disk dedup file
  }

  const pruned = pruneDedupState(base);
  dedupMemoryCache = pruned;
  return pruned;
}

function saveDedupState(state: TelegramDedupState): void {
  const pruned = pruneDedupState(state);
  dedupMemoryCache = pruned;
  try {
    fs.writeFileSync(DEDUP_STATE_FILE, JSON.stringify(pruned, null, 2), 'utf-8');
  } catch {
    // non-fatal on read-only fs; in-memory cache still protects the warm process
  }
}

function isAndMarkUpdateProcessed(updateId: unknown, persist = true): boolean {
  const uid = Number(updateId);
  if (!Number.isFinite(uid) || uid <= 0) return false;
  const key = String(uid);
  const state = loadDedupState();
  if (state.updateIds[key]) return true;
  state.updateIds[key] = Date.now();
  if (persist) {
    saveDedupState(state);
  } else {
    dedupMemoryCache = state;
  }
  return false;
}

function isAndMarkMessageProcessed(chatId: string, messageId: unknown, persist = true): boolean {
  const mid = Number(messageId);
  if (!chatId || !Number.isFinite(mid) || mid <= 0) return false;
  const key = `${chatId}:${mid}`;
  const state = loadDedupState();
  if (state.messageKeys[key]) return true;
  state.messageKeys[key] = Date.now();
  if (persist) {
    saveDedupState(state);
  } else {
    dedupMemoryCache = state;
  }
  return false;
}

export function getMediaGroupDedupStatus(chatId: string, mediaGroupId: string): MediaGroupDedupStatus | null {
  if (!chatId || !mediaGroupId) return null;
  const state = loadDedupState();
  return state.mediaGroups[`${chatId}:${mediaGroupId}`]?.status || null;
}

export function setMediaGroupDedupStatus(
  chatId: string,
  mediaGroupId: string,
  status: MediaGroupDedupStatus,
  persist = true
): void {
  if (!chatId || !mediaGroupId) return;
  const state = loadDedupState();
  state.mediaGroups[`${chatId}:${mediaGroupId}`] = { status, updatedAt: Date.now() };
  if (persist) {
    saveDedupState(state);
  } else {
    dedupMemoryCache = state;
  }
}

export function clearDedupEntriesForTest(opts: {
  updateIds?: number[];
  messageKeys?: string[];
  mediaGroupKeys?: string[];
}): void {
  const state = loadDedupState();
  for (const id of opts.updateIds || []) delete state.updateIds[String(id)];
  for (const mk of opts.messageKeys || []) delete state.messageKeys[mk];
  for (const mg of opts.mediaGroupKeys || []) {
    delete state.mediaGroups[mg];
    const [chatId, ...rest] = mg.split(':');
    const mgId = rest.join(':');
    if (chatId && mgId) {
      const memKey = `${chatId}:mg:${mgId}`;
      albumMemoryItems.delete(memKey);
      albumMemoryLeaders.delete(memKey);
      const filesToClean = [
        ...listAlbumPerItemFiles(chatId, mgId),
        albumItemsFilePath(chatId, mgId),
        albumLeaderLockPath(chatId, mgId),
      ];
      for (const fp of filesToClean) {
        try {
          if (fs.existsSync(fp)) fs.unlinkSync(fp);
        } catch {
          // ignore
        }
      }
    }
  }
  saveDedupState(state);
}

async function processCollectedPhotoItems(params: {
  botToken: string;
  chatId: string;
  mediaGroupId?: string;
  items: AlbumPhotoEntry[];
  ackMessageId?: number | null;
}): Promise<void> {
  const { botToken, chatId, mediaGroupId, items, ackMessageId } = params;
  if (items.length === 0) return;

  // Lock this media_group_id immediately BEFORE async work so webhook retries can NEVER double-reply
  if (mediaGroupId) {
    const existingStatus = getMediaGroupDedupStatus(chatId, mediaGroupId);
    if (existingStatus === 'PROCESSING' || existingStatus === 'DONE') {
      return;
    }
    setMediaGroupDedupStatus(chatId, mediaGroupId, 'PROCESSING', true);
    if (getKvRestConfig()) {
      await runKvCommand(['SET', `sp:album:status:${chatId}:${mediaGroupId}`, 'PROCESSING', 'EX', 3600]);
    }
  }

  try {
    await sendTelegramChatAction(botToken, chatId, 'typing');

    // Download ALL collected images in parallel while preserving exact sorted page order (1..N)
    const batchItems = items.slice(0, MAX_BATCH_IMAGES);
    const downloadedResults = await Promise.all(
      batchItems.map((item) => downloadTelegramFileAsBase64(botToken, item.fileId, item.mimeType))
    );
    const downloaded: TotoScreenshotInput[] = downloadedResults.filter(
      (img): img is TotoScreenshotInput => Boolean(img)
    );

    if (downloaded.length === 0) {
      if (ackMessageId) await deleteTelegramMessageSilent(botToken, chatId, ackMessageId);
      return;
    }

    // Keep showing typing while Gemini Vision OCR + ESPN odds + Monte Carlo v3.1 run
    await sendTelegramChatAction(botToken, chatId, 'typing');

    const sched = loadTotoScheduleConfig();
    const combinedCaptions = items
      .map((i) => i.caption || '')
      .join(' ')
      .trim();
    const lowerCaptions = combinedCaptions.toLowerCase();
    const forceFresh = lowerCaptions.includes('ใหม่') || lowerCaptions.includes('reset');

    // Step 1: TOTO-First Routing — ONLY divert to 2-Strategy mode when caption explicitly contains "step" or "2กลยุทธ์" (or /step intent)
    const hasDirectTotoOverride = hasTotoCaptionOverride(combinedCaptions);
    const hasDirectStepOverride = !hasDirectTotoOverride && hasStepCaptionOverride(combinedCaptions);
    const recentIntent = !hasDirectTotoOverride && !hasDirectStepOverride ? consumeRecentChatModeOverride(chatId) : null;

    const routeDecision = hasDirectTotoOverride
      ? resolveImageRouteDecision({ caption: combinedCaptions })
      : hasDirectStepOverride
      ? resolveImageRouteDecision({ caption: combinedCaptions })
      : recentIntent === 'STEP_SINGLE'
      ? resolveImageRouteDecision({ caption: '/step' })
      : resolveImageRouteDecision({ caption: combinedCaptions });

    // Step 2: Explicit 2-Strategy Step/Single Mode (ONLY when user wrote "step" / "2กลยุทธ์" in Caption or /step)
    if (routeDecision.mode === 'STEP_SINGLE') {
      await sendTelegramChatAction(botToken, chatId, 'typing');
      const stepRes = await analyzeStepSingleOddsScreenshots(downloaded);
      const stepReplyHtml = formatTelegramStepSingleReply(stepRes);

      if (ackMessageId) {
        await deleteTelegramMessageSilent(botToken, chatId, ackMessageId);
      }
      if (!stepReplyHtml) {
        return;
      }

      const sendRes = await sendTelegramMessage(botToken, chatId, stepReplyHtml);
      if (sendRes.migratedChatId) {
        const tgCfg = loadTelegramConfig();
        saveTelegramConfig({ ...tgCfg, chatId: sendRes.migratedChatId });
      }
      const st = loadInboxState();
      saveInboxState({
        ...st,
        totalScans: (st.totalScans || 0) + 1,
        lastScanAt: new Date().toISOString(),
        lastStatus: `วิเคราะห์โหมดบอลเต็ง/สเต็ป (ThaiPulse 2 กลยุทธ์): ${stepRes.allMatches.length} คู่`,
      });
      return;
    }

    // Step 3: PRIMARY MODE (TOTO First) — ScorePulse TOTO v3.1 immediately scans ALL collected images (5+ pages -> 14/15 matches)
    const scanRes = await scanAndSaveTotoScreenshots({
      images: downloaded,
      defaultMode: sched.mode,
      mergeExisting: !forceFresh,
      forceTotoMode: true,
    });

    if (!scanRes.isTotoScreenshot) {
      if (ackMessageId) await deleteTelegramMessageSilent(botToken, chatId, ackMessageId);
      if (routeDecision.overrideApplied) {
        await sendTelegramMessage(
          botToken,
          chatId,
          `⚠️ บอทไม่พบคู่แข่งขันฟุตบอลในภาพที่ส่งมา กรุณาส่งภาพหน้าจอคูปอง 1xBet TOTO ที่เห็นรายชื่อคู่ชัดเจนอีกครั้งครับ`
        );
      }
      return;
    }

    // Mixed Draw Guard: abort calculation & immediately warn the user in Telegram!
    if (scanRes.mixedDraws) {
      if (ackMessageId) await deleteTelegramMessageSilent(botToken, chatId, ackMessageId);
      const detailLine = scanRes.mixedDrawReason
        ? `\n<i>(${escapeTelegramHtml(scanRes.mixedDrawReason)})</i>`
        : '';
      await sendTelegramMessage(
        botToken,
        chatId,
        `${MIXED_DRAW_WARNING_TEXT}${detailLine}`
      );
      const st = loadInboxState();
      saveInboxState({
        ...st,
        lastScanAt: new Date().toISOString(),
        lastStatus: `${MIXED_DRAW_WARNING_TEXT}${scanRes.mixedDrawReason ? ` (${scanRes.mixedDrawReason})` : ''}`,
      });
      return;
    }

    // Auto-save History draft immediately when the draw scan is complete so Auto-Result Checker can grade it!
    if (scanRes.isComplete && scanRes.slate) {
      try {
        const modeCfg = TOTO_MODE_CONFIGS[scanRes.slate.mode];
        const effectiveMax = modeCfg.allowMultiCoverage ? sched.maxCombinations : 1;
        const selections = optimizeTotoTicket(
          scanRes.slate.matches,
          scanRes.slate.mode,
          sched.strategy,
          effectiveMax,
          true
        );
        const reducedPlan = modeCfg.allowMultiCoverage
          ? buildReducedSystemPlan({
              matches: scanRes.slate.matches,
              mode: scanRes.slate.mode,
              strategy: sched.strategy,
              setCount: sanitizeReducedSetCount(sched.reducedSetCount, 8),
              stakePerSet: sched.stakePerCombo,
              enforceDrawQuota: true,
            })
          : undefined;

        recordTotoHistoryFromDispatch({
          source: 'MANUAL_TELEGRAM',
          mode: scanRes.slate.mode,
          strategy: sched.strategy,
          matches: scanRes.slate.matches,
          selections,
          stakePerCombo: modeCfg.allowMultiCoverage ? sched.stakePerCombo : 0,
          drawNumber: scanRes.slate.drawNumber,
          drawLabel: scanRes.slate.drawLabel,
          closesAtThai: scanRes.slate.closesAtThai,
          jackpotThb: scanRes.slate.jackpotThb,
          reducedPlan,
        });
      } catch (histErr: any) {
        console.warn('[TelegramTotoBot] Failed recording scan history:', histErr?.message);
      }
    }

    const replyHtml = formatTelegramTotoScanReply(scanRes);
    if (!replyHtml) {
      if (ackMessageId) await deleteTelegramMessageSilent(botToken, chatId, ackMessageId);
      return;
    }

    // Remove the temporary "⏳ กำลังสแกน..." status bubble right before sending the final analysis
    if (ackMessageId) {
      await deleteTelegramMessageSilent(botToken, chatId, ackMessageId);
    }

    const sendRes = await sendTelegramMessage(
      botToken,
      chatId,
      replyHtml,
      scanRes.slate ? buildTotoTelegramKeyboard(scanRes.slate.mode) : undefined
    );
    if (sendRes.migratedChatId) {
      const tgCfg = loadTelegramConfig();
      saveTelegramConfig({ ...tgCfg, chatId: sendRes.migratedChatId });
    }

    const st = loadInboxState();
    saveInboxState({
      ...st,
      totalScans: (st.totalScans || 0) + 1,
      lastScanAt: new Date().toISOString(),
      lastStatus: scanRes.message,
    });
  } catch (err: any) {
    console.error('[TelegramTotoBot] Batch scan error:', err?.message || err);
    if (ackMessageId) {
      await deleteTelegramMessageSilent(botToken, chatId, ackMessageId);
    }
    try {
      const safeErr = escapeTelegramHtml(String(err?.message || 'เกิดข้อผิดพลาด').slice(0, 140));
      await sendTelegramMessage(
        botToken,
        chatId,
        `⚠️ บอทอ่านภาพคูปอง 1xBet ไม่สำเร็จชั่วคราว (${safeErr}) กรุณาลองส่งภาพใหม่อีกครั้งครับ`
      );
    } catch {
      // ignore reply error
    }
  } finally {
    if (mediaGroupId) {
      setMediaGroupDedupStatus(chatId, mediaGroupId, 'DONE', true);
      if (getKvRestConfig()) {
        await runKvCommand(['SET', `sp:album:status:${chatId}:${mediaGroupId}`, 'DONE', 'EX', 3600]);
      }
      await cleanupStatelessAlbum(chatId, mediaGroupId);
    }
  }
}

async function flushPhotoBatch(batchKey: string): Promise<void> {
  const batch = pendingBatches.get(batchKey);
  if (!batch) return;
  pendingBatches.delete(batchKey);

  try {
    await processCollectedPhotoItems({
      botToken: batch.botToken,
      chatId: batch.chatId,
      mediaGroupId: batch.mediaGroupId,
      items: batch.items,
      ackMessageId: batch.ackMessageId,
    });
  } finally {
    batch.resolveCompletion();
  }
}

function enqueueSinglePhotoForChat(params: {
  botToken: string;
  chatId: string;
  fileId: string;
  mimeType: string;
  caption?: string;
  messageId?: number;
  skipInstantAck?: boolean;
  immediateProcess?: boolean;
  onProcessBatch?: (items: AlbumPhotoEntry[], meta: { chatId: string; mediaGroupId?: string; sourceEvent: string }) => Promise<void> | void;
  sourceEvent: string;
}): { batchKey: string; isLeader: boolean; duplicated: boolean; completionPromise: Promise<void> } {
  const { botToken, chatId, fileId, mimeType, caption, messageId, skipInstantAck, immediateProcess, onProcessBatch, sourceEvent } = params;
  const batchKey = `${chatId}:single`;
  const entry: AlbumPhotoEntry = { fileId, mimeType, caption, messageId, addedAt: Date.now() };

  const ackText =
    !hasTotoCaptionOverride(caption) && hasStepCaptionOverride(caption)
      ? INSTANT_STEP_ACK_TEXT
      : INSTANT_SCAN_ACK_TEXT;

  // On Vercel Serverless, process single photos directly in the request without relying on an unawaited setTimeout
  if (immediateProcess) {
    const completionPromise = (async () => {
      let ackMsgId: number | null = null;
      if (!skipInstantAck) {
        ackMsgId = await sendInstantTelegramMessageWithId(botToken, chatId, ackText).catch(() => null);
        sendTelegramChatAction(botToken, chatId, 'typing').catch(() => {});
      }
      if (onProcessBatch) {
        await onProcessBatch([entry], { chatId, sourceEvent });
        return;
      }
      await processCollectedPhotoItems({
        botToken,
        chatId,
        items: [entry],
        ackMessageId: ackMsgId,
      });
    })();
    return { batchKey, isLeader: true, duplicated: false, completionPromise };
  }

  const existing = pendingBatches.get(batchKey);
  if (existing) {
    clearTimeout(existing.timer);
    if (existing.items.length < MAX_BATCH_IMAGES && !existing.items.some((i) => i.fileId === fileId)) {
      existing.items.push(entry);
    }
    existing.timer = setTimeout(() => {
      flushPhotoBatch(batchKey).catch((err) => console.error('[TelegramTotoBot] Flush error:', err));
    }, 1200);
    return { batchKey, isLeader: false, duplicated: false, completionPromise: existing.completionPromise };
  }

  let resolveCompletion!: () => void;
  const completionPromise = new Promise<void>((resolve) => {
    resolveCompletion = resolve;
  });

  const timer = setTimeout(() => {
    flushPhotoBatch(batchKey).catch((err) => console.error('[TelegramTotoBot] Flush error:', err));
  }, 1200);

  const batch: PendingPhotoBatch = {
    batchKey,
    chatId,
    botToken,
    items: [entry],
    ackSent: false,
    ackMessageId: null,
    timer,
    completionPromise,
    resolveCompletion,
  };
  pendingBatches.set(batchKey, batch);

  if (!skipInstantAck) {
    batch.ackSent = true;
    sendInstantTelegramMessageWithId(botToken, chatId, ackText)
      .then((msgId) => {
        batch.ackMessageId = msgId;
      })
      .catch(() => {});
    sendTelegramChatAction(botToken, chatId, 'typing').catch(() => {});
  }

  return { batchKey, isLeader: true, duplicated: false, completionPromise };
}

/**
 * Stateless Album Handler for Vercel Serverless + Local Node:
 *   1. Stores each photo's file_id into shared temporary storage (Vercel KV / Upstash REST or /tmp + Memory Cache).
 *   2. Elects EXACTLY ONE leader request atomically (SET NX or POSIX O_EXCL lock).
 *   3. Leader immediately replies "⏳ กำลังสแกนภาพ...", waits 2.5s for sibling photos to arrive,
 *      reads ALL file_ids in the media_group_id, and runs ONE combined Gemini Vision + ScorePulse v3.1 scan!
 */
async function enqueueStatelessAlbumPhoto(params: {
  botToken: string;
  chatId: string;
  fileId: string;
  mimeType: string;
  caption?: string;
  messageId?: number;
  mediaGroupId: string;
  skipInstantAck?: boolean;
  albumWaitMs?: number;
  persistDisk?: boolean;
  sourceEvent: string;
  onProcessBatch?: (items: AlbumPhotoEntry[], meta: { chatId: string; mediaGroupId?: string; sourceEvent: string }) => Promise<void> | void;
}): Promise<{ batchKey: string; isLeader: boolean; duplicated: boolean; completionPromise: Promise<void> }> {
  const {
    botToken,
    chatId,
    fileId,
    mimeType,
    caption,
    messageId,
    mediaGroupId,
    skipInstantAck,
    albumWaitMs,
    persistDisk = true,
    sourceEvent,
    onProcessBatch,
  } = params;
  const batchKey = `${chatId}:mg:${mediaGroupId}`;

  // Check local + KV deduplication lock first
  let mgStatus = getMediaGroupDedupStatus(chatId, mediaGroupId);
  if (!mgStatus && getKvRestConfig()) {
    const kvStatus = await runKvCommand(['GET', `sp:album:status:${chatId}:${mediaGroupId}`]);
    if (kvStatus === 'PROCESSING' || kvStatus === 'DONE') {
      mgStatus = kvStatus;
    }
  }
  if (mgStatus === 'PROCESSING' || mgStatus === 'DONE') {
    return { batchKey, isLeader: false, duplicated: true, completionPromise: Promise.resolve() };
  }

  // Always persist this photo's file_id into the shared album cache first
  const entry: AlbumPhotoEntry = { fileId, mimeType, caption, messageId, addedAt: Date.now() };
  await appendStatelessAlbumItem(chatId, mediaGroupId, entry, persistDisk);

  // Atomic leader election: ONLY Request #1 becomes the leader; sibling requests return immediately!
  const isLeader = await claimStatelessAlbumLeader(chatId, mediaGroupId, persistDisk);
  if (!isLeader) {
    return { batchKey, isLeader: false, duplicated: false, completionPromise: Promise.resolve() };
  }

  setMediaGroupDedupStatus(chatId, mediaGroupId, 'COLLECTING', persistDisk);

  // Leader immediately sends "⏳ [v3.1] กำลังรวมภาพและคำนวณโพย TOTO..." ONCE upon receiving photo #1
  const albumAckText =
    !hasTotoCaptionOverride(caption) && hasStepCaptionOverride(caption)
      ? INSTANT_STEP_ACK_TEXT
      : INSTANT_SCAN_ACK_TEXT;
  let ackMessageId: number | null = null;
  if (!skipInstantAck) {
    ackMessageId = await sendInstantTelegramMessageWithId(botToken, chatId, albumAckText).catch(() => null);
    sendTelegramChatAction(botToken, chatId, 'typing').catch(() => {});
  }

  const waitDuration = typeof albumWaitMs === 'number' && albumWaitMs >= 0 ? albumWaitMs : ALBUM_DEBOUNCE_MS;

  const completionPromise = (async () => {
    try {
      // Wait 3.0 seconds so ALL sibling requests (e.g. 5 photos = 14–15 matches) in the media_group_id finish landing
      await sleepMs(waitDuration);

      let collected = await readStatelessAlbumItems(chatId, mediaGroupId);

      // Up to 2 gentle grace extensions (700ms each) whenever another photo arrived within the last 800ms
      if (waitDuration >= 1000 && collected.length > 0) {
        for (let ext = 0; ext < 2; ext++) {
          const latestTs = Math.max(...collected.map((c) => c.addedAt || 0));
          if (Date.now() - latestTs < 800) {
            await sleepMs(700);
            collected = await readStatelessAlbumItems(chatId, mediaGroupId);
          } else {
            break;
          }
        }
      }

      if (onProcessBatch) {
        setMediaGroupDedupStatus(chatId, mediaGroupId, 'PROCESSING', persistDisk);
        await onProcessBatch(collected, { chatId, mediaGroupId, sourceEvent });
        setMediaGroupDedupStatus(chatId, mediaGroupId, 'DONE', persistDisk);
        await cleanupStatelessAlbum(chatId, mediaGroupId);
        return;
      }

      await processCollectedPhotoItems({
        botToken,
        chatId,
        mediaGroupId,
        items: collected,
        ackMessageId,
      });
    } catch (err: any) {
      console.error('[TelegramTotoBot] Stateless album leader error:', err?.message || err);
      setMediaGroupDedupStatus(chatId, mediaGroupId, 'DONE', persistDisk);
      await cleanupStatelessAlbum(chatId, mediaGroupId);
    }
  })();

  return { batchKey, isLeader: true, duplicated: false, completionPromise };
}

/**
 * Helper exported for automated verification tests to inspect active pending album batches.
 */
export function getPendingPhotoBatchSizes(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of pendingBatches.entries()) {
    out[k] = v.items.length;
  }
  for (const [k, v] of albumMemoryItems.entries()) {
    out[k] = v.length;
  }
  return out;
}

async function sendCurrentTotoSlateToChat(botToken: string, chatId: string, modeOverride?: TotoMode): Promise<void> {
  await sendTelegramChatAction(botToken, chatId, 'typing');
  const sched = loadTotoScheduleConfig();
  const targetMode = modeOverride || sched.mode;
  const slate = await fetchLiveTotoSlate(targetMode, true);
  const modeCfg = TOTO_MODE_CONFIGS[slate.mode];
  const effectiveMax = modeCfg.allowMultiCoverage ? sched.maxCombinations : 1;
  const selections = optimizeTotoTicket(slate.matches, slate.mode, sched.strategy, effectiveMax, true);
  const reducedPlan = modeCfg.allowMultiCoverage
    ? buildReducedSystemPlan({
        matches: slate.matches,
        mode: slate.mode,
        strategy: sched.strategy,
        setCount: sanitizeReducedSetCount(sched.reducedSetCount, 8),
        stakePerSet: sched.stakePerCombo,
        enforceDrawQuota: true,
      })
    : undefined;
  const htmlMsg = formatTotoTicketText({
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
  const missingCount = modeCfg.matchCount - slate.confirmedCount;
  const footerNote =
    missingCount > 0
      ? `\n\n📸 ยืนยันตรงงวด 1xBet แล้ว <b>${slate.confirmedCount}/${modeCfg.matchCount} คู่</b> — โยนรูปแคปหน้าจอคู่ที่เหลือเข้ากลุ่มนี้ได้เลยครับ`
      : '';
  await sendTelegramMessage(botToken, chatId, `${htmlMsg}${footerNote}`, buildTotoTelegramKeyboard(slate.mode));
}

async function sendNextDayTotoSlateToChat(botToken: string, chatId: string, modeOverride?: TotoMode): Promise<void> {
  await sendTelegramChatAction(botToken, chatId, 'typing');
  const sched = loadTotoScheduleConfig();
  const targetMode = modeOverride || sched.mode;
  const nextDay = await buildNextDayTotoSlate(targetMode);
  const modeCfg = TOTO_MODE_CONFIGS[targetMode];
  const effectiveMax = modeCfg.allowMultiCoverage ? sched.maxCombinations : 1;
  const selections = optimizeTotoTicket(nextDay.slate.matches, targetMode, sched.strategy, effectiveMax, true);
  const reducedPlan = modeCfg.allowMultiCoverage
    ? buildReducedSystemPlan({
        matches: nextDay.slate.matches,
        mode: targetMode,
        strategy: sched.strategy,
        setCount: sanitizeReducedSetCount(sched.reducedSetCount, 8),
        stakePerSet: sched.stakePerCombo,
        enforceDrawQuota: true,
      })
    : undefined;
  const htmlMsg = formatTotoTicketText({
    mode: targetMode,
    strategy: sched.strategy,
    matches: nextDay.slate.matches,
    selections,
    stakePerCombo: modeCfg.allowMultiCoverage ? sched.stakePerCombo : 0,
    closesAtThai: `โปรแกรมวันถัดไป ${nextDay.nextDayThaiLabel}`,
    reducedPlan,
    reminderHeadline: `โพยล่วงหน้ารอบต่อไป (${nextDay.nextDayThaiLabel} • ${nextDay.slate.matches.length} คู่สด)`,
    html: true,
  });
  await sendTelegramMessage(botToken, chatId, htmlMsg, buildTotoTelegramKeyboard(targetMode));
}

async function checkLatestTotoResultToChat(botToken: string, chatId: string, modeOverride?: TotoMode): Promise<void> {
  await sendTelegramChatAction(botToken, chatId, 'typing');
  const history = loadTotoHistory();
  const latest = modeOverride
    ? history.find((h) => h.mode === modeOverride) || history[0]
    : history[0];

  if (!latest) {
    await sendTelegramMessage(
      botToken,
      chatId,
      `ℹ️ ยังไม่มีงวด TOTO ที่บันทึกไว้ในประวัติครับ — โยนรูปแคปหน้าจอคูปอง 1xBet TOTO เข้ามาในแชทนี้เพื่อให้ระบบสแกนและบันทึกงวดก่อนได้เลย!`,
      buildTotoTelegramKeyboard(modeOverride || 'TOTO_FOOTBALL_14')
    );
    return;
  }

  // Run Auto-Result Checker on the latest draw (skipping Telegram broadcast inside runner so we reply directly to chatId)
  const checkRes = await runAutoCheckTotoResults({
    entryId: latest.id,
    dryRun: true,
  });

  const refreshed = loadTotoHistory().find((h) => h.id === latest.id) || latest;
  const reportItem = checkRes.results[0];

  if (reportItem && reportItem.pendingIndices.length === 0) {
    const htmlReport = formatTotoResultReportText(refreshed, true);
    await sendTelegramMessage(botToken, chatId, htmlReport, buildTotoTelegramKeyboard(refreshed.mode));
    return;
  }

  const pendingList = reportItem?.pendingIndices || [];
  const drawTitle = escapeTelegramHtml(refreshed.drawLabel || refreshed.mode);
  const drawNum = refreshed.drawNumber ? ` (№ ${escapeTelegramHtml(refreshed.drawNumber)})` : '';
  const summaryLines = [
    `⏳ <b>ตรวจผลงวดล่าสุด: ${drawTitle}${drawNum}</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `📊 แข่งจบแล้ว: <b>${refreshed.settledMatchCount}/${refreshed.matchCount} คู่</b>`,
    ...(refreshed.settledMatchCount > 0
      ? [
          `🏆 ทายถูกสูงสุดชั่วคราว: <b>${refreshed.bestSetHits}/${refreshed.matchCount} คู่</b>${refreshed.bestSetNumber ? ` (ชุดที่ ${String(refreshed.bestSetNumber).padStart(2, '0')})` : ''}`,
          `🔒 ชุดแกนหลัก (ชุดที่ 01): <b>เข้า ${refreshed.coreSetHits}/${refreshed.matchCount} คู่</b>`,
        ]
      : []),
    `🕒 คู่ที่ยังไม่แข่งจบ: <code>ข้อ ${pendingList.join(', ')}</code>`,
    ``,
    `ระบบจะตรวจผลอัตโนมัติทุกเช้า 08:00 น. และส่งสรุปผลฉบับเต็มทันทีเมื่อแข่งครบทุกคู่ครับ!`,
  ].join('\n');

  await sendTelegramMessage(botToken, chatId, summaryLines, buildTotoTelegramKeyboard(refreshed.mode));
}

export async function answerTelegramCallbackQuery(
  botToken: string,
  callbackQueryId: string,
  text?: string
): Promise<boolean> {
  if (!botToken || !callbackQueryId) return false;
  try {
    const payload: Record<string, string> = { callback_query_id: callbackQueryId };
    const trimmed = typeof text === 'string' ? text.trim() : '';
    if (trimmed) payload.text = trimmed.slice(0, 180);

    const resp = await fetch(`https://api.telegram.org/bot${botToken}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) {
      console.warn(`[TelegramTotoBot] answerCallbackQuery returned HTTP ${resp.status}`);
      return false;
    }
    return true;
  } catch (err: any) {
    console.warn('[TelegramTotoBot] answerCallbackQuery failed:', err?.message || err);
    return false;
  }
}

// Short-lived per-chat mode text intent cache (90s): if user types "toto" or "step" right before dropping photos
const RECENT_MODE_INTENT_TTL_MS = 90 * 1000;
const recentChatModeIntent = new Map<string, { mode: 'TOTO' | 'STEP_SINGLE'; ts: number }>();

export function markRecentChatTotoOverride(chatId: string): void {
  if (!chatId) return;
  recentChatModeIntent.set(chatId, { mode: 'TOTO', ts: Date.now() });
}

export function markRecentChatStepOverride(chatId: string): void {
  if (!chatId) return;
  recentChatModeIntent.set(chatId, { mode: 'STEP_SINGLE', ts: Date.now() });
}

export function consumeRecentChatModeOverride(chatId: string): 'TOTO' | 'STEP_SINGLE' | null {
  if (!chatId) return null;
  const entry = recentChatModeIntent.get(chatId);
  if (!entry) return null;
  recentChatModeIntent.delete(chatId);
  return Date.now() - entry.ts <= RECENT_MODE_INTENT_TTL_MS ? entry.mode : null;
}

export function consumeRecentChatTotoOverride(chatId: string): boolean {
  return consumeRecentChatModeOverride(chatId) === 'TOTO';
}

export async function registerTelegramBotCommands(botToken: string): Promise<boolean> {
  if (!botToken) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/setMyCommands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commands: TELEGRAM_BOT_COMMANDS }),
      signal: AbortSignal.timeout(6000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function formatTelegramMenuMessage(): string {
  const sched = loadTotoScheduleConfig();
  const currentSets = sanitizeReducedSetCount(sched.reducedSetCount, 8);
  const stakePerSet = Math.max(0, Number(sched.stakePerCombo) || 0);
  const costNote = stakePerSet > 0 ? ` (~${(currentSets * stakePerSet).toLocaleString()} ฿/งวด)` : '';
  const history = loadTotoHistory();
  const hit9Plus = history.filter((h) => h.bestSetHits >= 9).length;

  return [
    `🎛️ <b>แผงควบคุม ScorePulse TOTO v3.1</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `⚙️ งบจำนวนชุดโพยปัจจุบัน: <b>${currentSets} ชุด</b>${costNote}`,
    `📊 ประวัติที่บันทึกไว้: <b>${history.length} งวด</b> • เข้า 9+ คู่: <b>${hit9Plus} งวด</b>`,
    ``,
    `เลือกคำสั่งจากปุ่มด้านล่าง หรือส่งรูปแคปหน้าจอ TOTO 14/15 คู่เข้ามาในแชทนี้ได้ทันทีครับ`,
  ].join('\n');
}

export function formatTelegramBudgetMessage(justUpdatedTo?: TotoReducedSetBudget): string {
  const sched = loadTotoScheduleConfig();
  const currentSets = sanitizeReducedSetCount(sched.reducedSetCount, 8);
  const stakePerSet = Math.max(0, Number(sched.stakePerCombo) || 0);
  const costLine =
    stakePerSet > 0
      ? `💰 งบประมาณต่อรอบ (${stakePerSet.toLocaleString()} ฿/ชุด): <b>${(currentSets * stakePerSet).toLocaleString()} ฿</b>`
      : `💰 จำนวนชุดต่อรอบ: <b>${currentSets} ชุด</b>`;

  return [
    justUpdatedTo
      ? `✅ <b>อัปเดตงบจำนวนชุดโพยเป็น ${justUpdatedTo} ชุดเรียบร้อยแล้ว!</b>`
      : `⚙️ <b>ตั้งค่างบจำนวนชุดโพย (ScorePulse TOTO v3.1)</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `📌 ค่าปัจจุบันสำหรับคำนวณงวดถัดไป: <b>${currentSets} ชุด</b>`,
    costLine,
    ``,
    `• <b>1 ชุด</b> — ประหยัดสุด เน้นชุดแกนหลักตัวเต็ง 1 ใบ`,
    `• <b>8 ชุด</b> — สมดุลยอดนิยม (แนะนำ) เกาะกลุ่ม Core 9`,
    `• <b>12 ชุด</b> — กระจายกันเหนียวเพิ่มโอกาสเข้า 9+ คู่`,
    `• <b>16 ชุด</b> — ครอบคลุมกว้างสุด ลุ้นรางวัลใหญ่หลายชุด`,
    ``,
    `👇 กดเลือกจำนวนชุดที่ต้องการด้านล่างได้เลยครับ:`,
  ].join('\n');
}

export function formatTelegramStatsMessage(): string {
  const history = loadTotoHistory();
  const inbox = loadInboxState();
  const totalSavedDraws = history.length;
  const totalScans = Math.max(totalSavedDraws, Number(inbox.totalScans) || 0);

  if (totalSavedDraws === 0) {
    return [
      `📊 <b>สถิติย้อนหลัง ScorePulse TOTO v3.1</b>`,
      `━━━━━━━━━━━━━━━━━━━━`,
      `📸 จำนวนครั้งที่สแกน: <b>${totalScans} ครั้ง</b>`,
      `🗂️ งวดที่บันทึกครบชุด: <b>0 งวด</b>`,
      `🏆 งวดที่เข้า 9+ คู่: <b>0 งวด</b>`,
      ``,
      `ยังไม่มีประวัติงวดที่บันทึกไว้ครับ — ส่งรูปแคปหน้าจอโพย TOTO 14/15 คู่เข้ามาในแชทนี้เพื่อเริ่มเก็บสถิติได้เลย!`,
    ].join('\n');
  }

  const settledDraws = history.filter((h) => h.status === 'SETTLED');
  const gradedDraws = history.filter((h) => h.settledMatchCount > 0);
  const hit9PlusDraws = history.filter((h) => h.bestSetHits >= 9);
  const bestEverHits = history.reduce((max, h) => Math.max(max, h.bestSetHits || 0), 0);
  const totalPrizeSets = history.reduce((sum, h) => sum + (h.prizeWinningSets || 0), 0);
  const winRateBase = settledDraws.length > 0 ? settledDraws.length : gradedDraws.length;
  const hit9RatePct = winRateBase > 0 ? ((hit9PlusDraws.length / winRateBase) * 100).toFixed(1) : '0.0';

  const recentLines = history.slice(0, 5).map((h, idx) => {
    const label = escapeTelegramHtml(h.drawNumber ? `งวด № ${h.drawNumber}` : h.drawLabel || h.mode);
    if (h.status === 'SETTLED') {
      const badge = h.bestSetHits >= 9 ? '🏆 เข้า 9+ คู่' : '⚪ พลาดเป้า';
      return `${idx + 1}. <b>${label}</b> (${h.setCount} ชุด) → สูงสุด <b>${h.bestSetHits}/${h.matchCount}</b> ${badge}`;
    }
    if (h.settledMatchCount > 0) {
      return `${idx + 1}. <b>${label}</b> (${h.setCount} ชุด) → จบแล้ว ${h.settledMatchCount}/${h.matchCount} (สูงสุด ${h.bestSetHits} คู่)`;
    }
    return `${idx + 1}. <b>${label}</b> (${h.setCount} ชุด) → ⏳ รอตรวจผล`;
  });

  return [
    `📊 <b>สถิติย้อนหลัง ScorePulse TOTO v3.1</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `📸 สแกนทั้งหมด: <b>${totalSavedDraws} งวด</b>${totalScans > totalSavedDraws ? ` (รวม ${totalScans} ครั้ง)` : ''}`,
    `✅ ตรวจผลครบแล้ว: <b>${settledDraws.length}/${totalSavedDraws} งวด</b>`,
    `🏆 งวดที่เข้า 9+ คู่: <b>${hit9PlusDraws.length} งวด</b>${winRateBase > 0 ? ` (Win Rate <b>${hit9RatePct}%</b>)` : ''}`,
    `🎯 สถิติทายถูกสูงสุด: <b>${bestEverHits} คู่</b> • โพยเข้าเป้าสะสม: <b>${totalPrizeSets} ชุด</b>`,
    ``,
    `📋 <b>5 งวดล่าสุด:</b>`,
    ...recentLines,
  ].join('\n');
}

export function formatTelegramHelpMessage(): string {
  const sched = loadTotoScheduleConfig();
  const currentSets = sanitizeReducedSetCount(sched.reducedSetCount, 8);
  return [
    `❓ <b>วิธีใช้งาน ScorePulse TOTO v3.1</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `📸 <b>สแกนและคำนวณโพย TOTO อัตโนมัติ:</b>`,
    `ส่งรูปแคปหน้าจอโพย 1xBet TOTO <b>14 คู่ หรือ 15 คู่</b> เข้ามาในแชทนี้ได้เลย (ส่งรูปเดี่ยวทีละใบ หรือเลือกส่งพร้อมกันหลายใบเป็นอัลบั้ม 4–5 รูปก็ได้) ระบบจะรวมทุกคู่และคำนวณชุดโพย <b>${currentSets} ชุด</b> พร้อมรหัสกดด่วนให้อัตโนมัติทันที`,
    ``,
    `🤖 <b>คำสั่งบอทที่ใช้ได้:</b>`,
    `• /menu — เปิดแผงควบคุมพร้อมปุ่มกดลัด`,
    `• /latest — ดูสรุปและรหัสกดโพยด่วนงวดล่าสุดซ้ำ`,
    `• /check — ตรวจผลบอลจริง 90 นาทีของงวดล่าสุด`,
    `• /budget — เปลี่ยนงบจำนวนชุดโพย (1 / 8 / 12 / 16 ชุด)`,
    `• /stats — ดูสถิติย้อนหลังและจำนวนงวดที่เข้า 9+ คู่`,
    `• /help — แสดงคำแนะนำการใช้งานนี้`,
    ``,
    `💡 <i>โหมดเสริม: หากส่งภาพตารางราคาแฮนดิแคป/สูงต่ำ และต้องการให้วิเคราะห์แบบ 2 กลยุทธ์ (บอลเต็ง/สเต็ป) ให้พิมพ์คำว่า <code>step</code> หรือ <code>2กลยุทธ์</code> ในคำอธิบายภาพ (Caption) ครับ</i>`,
  ].join('\n');
}

export function formatLatestSavedTotoMessage(entryOverride?: TotoHistoryEntry | null): {
  html: string;
  mode: TotoMode;
  hasData: boolean;
} {
  const sched = loadTotoScheduleConfig();
  const esc = escapeTelegramHtml;
  const latest = entryOverride !== undefined ? entryOverride : loadTotoHistory()[0] || null;

  if (latest) {
    const modeCfg = TOTO_MODE_CONFIGS[latest.mode] || TOTO_MODE_CONFIGS.TOTO_FOOTBALL_14;
    const drawTitle = latest.drawNumber
      ? `${modeCfg.shortTitle} (งวด № ${latest.drawNumber})`
      : latest.drawLabel || modeCfg.shortTitle;

    const isSkipRound = latest.isHighRiskRound || latest.unionMinPrizeProbPct < 45;

    const bankerSet = new Set(latest.bankerIndices || []);
    const bankerLines = latest.matches
      .map((m, idx) => ({ m, idx }))
      .filter(({ m }) => m.isDynamicBanker || bankerSet.has(m.index))
      .map(({ m, idx }) => {
        const pair =
          m.homeTeamThai && m.awayTeamThai
            ? `${m.homeTeamThai} (${m.homeTeam}) vs ${m.awayTeamThai} (${m.awayTeam})`
            : `${m.homeTeam} vs ${m.awayTeam}`;
        const pick = latest.sets?.[0]?.picks?.[idx] || m.recommendedSingle;
        return `• คู่ ${String(m.index).padStart(2, '0')}: ${esc(pair)} → <b>[${pick}]</b>`;
      });

    if (isSkipRound) {
      const skipLines: string[] = [
        `🚫 <b>SKIP (งดเล่นทุกกรณี — งบ 0 ฿)</b>`,
        `📉 โอกาสติดรางวัล ≥${latest.minPrizeHits || 9} คู่จาก Monte Carlo เพียง <b>${latest.unionMinPrizeProbPct.toFixed(1)}%</b> (&lt; 45.0%)`,
        `━━━━━━━━━━━━━━━━━━━━`,
        `📋 <b>งวดล่าสุด: ${esc(drawTitle)}</b>`,
        ...(latest.closesAtThai
          ? [`⏰ ปิดรับแทง: ${esc(latest.closesAtThai)}${latest.jackpotThb ? ` • แจ็คพอต ${esc(latest.jackpotThb)}` : ''}`]
          : []),
        `💰 งบประมาณงวดนี้: <b>0 ฿ (งดเล่นทุกกรณี — Paper Trade)</b>`,
        ``,
        `🎲 <b>สรุปค่า Monte Carlo:</b>`,
        `  • โอกาสติดรางวัล ≥${latest.minPrizeHits || 9}/${latest.matchCount} คู่: <b>${latest.unionMinPrizeProbPct.toFixed(1)}%</b>`,
        `  • โอกาสลุ้นระดับสูง ≥${latest.mode === 'FREE_TOTO_12' ? 10 : 11}/${latest.matchCount} คู่: <b>${latest.unionMidTierProbPct.toFixed(1)}%</b>`,
      ];

      if (bankerLines.length > 0) {
        skipLines.push(``, `🔒 <b>ตัวยืนหลัก (Strict League Bankers):</b>`, ...bankerLines);
      }
      if (latest.settledMatchCount > 0) {
        skipLines.push(
          `━━━━━━━━━━━━━━━━━━━━`,
          `🏁 <b>ผลตรวจ Paper Trade ล่าสุด:</b> แข่งจบ ${latest.settledMatchCount}/${latest.matchCount} คู่ • ชุดที่ 01 เข้า <b>${latest.coreSetHits}/${latest.matchCount} คู่</b>`
        );
      }
      skipLines.push(
        ``,
        `📝 <b>บันทึกข้อมูลชุดที่ 01 เป็น Paper Trade สำหรับตรวจสถิติหลังจบเกมเรียบร้อยแล้ว</b>`,
        `🕒 <i>บันทึกเมื่อ ${esc(latest.createdAtThai)} • พิมพ์ /check เพื่อตรวจสถิติหลังจบเกม</i>`
      );
      return { html: skipLines.join('\n'), mode: latest.mode, hasData: true };
    }

    const quickSlipLines = (latest.sets || []).map((s) => {
      const tag = s.setNumber === 1 ? '⭐ แกนหลัก' : `เกาะกลุ่ม ${Math.round(s.coreAgreementPct || 0)}%`;
      const hitCount =
        latest.settledMatchCount > 0
          ? latest.matches.filter((m, idx) => latest.actualResults?.[m.index] === s.picks?.[idx]).length
          : 0;
      const hitTag = latest.settledMatchCount > 0 ? ` | เข้า ${hitCount}/${latest.settledMatchCount}` : '';
      return `<code>ชุด ${String(s.setNumber).padStart(2, '0')}</code>: <code>${esc(s.codeString)}</code> (${tag}${hitTag})`;
    });

    const coreSet = new Set(latest.coreIndices || []);
    const coreNonBankerLines = latest.matches
      .map((m, idx) => ({ m, idx }))
      .filter(({ m }) => (m.isCoreMatch || coreSet.has(m.index)) && !m.isDynamicBanker && !bankerSet.has(m.index))
      .slice(0, 5)
      .map(({ m, idx }) => {
        const pair =
          m.homeTeamThai && m.awayTeamThai
            ? `${m.homeTeamThai} vs ${m.awayTeamThai}`
            : `${m.homeTeam} vs ${m.awayTeam}`;
        const pick = latest.sets?.[0]?.picks?.[idx] || m.recommendedSingle;
        return `• คู่ ${String(m.index).padStart(2, '0')}: ${esc(pair)} → <b>[${pick}]</b>`;
      });

    const lines: string[] = [
      `✅ <b>GO SIGNAL — ผ่านเกณฑ์ลงทุน (${latest.unionMinPrizeProbPct.toFixed(1)}% ≥ 45.0%)</b>`,
      `━━━━━━━━━━━━━━━━━━━━`,
      `⚡ <b>สรุปรหัสกดโพยด่วน (${latest.setCount} ชุด • ${latest.matchCount} คู่):</b>`,
      ...(quickSlipLines.length > 0 ? quickSlipLines : [`<i>ไม่พบรหัสชุดโพยในบันทึกงวดนี้</i>`]),
      `━━━━━━━━━━━━━━━━━━━━`,
      `📋 <b>โพยงวดล่าสุด: ${esc(drawTitle)}</b>`,
      ...(latest.closesAtThai ? [`⏰ ปิดรับแทง: ${esc(latest.closesAtThai)}${latest.jackpotThb ? ` • แจ็คพอต ${esc(latest.jackpotThb)}` : ''}`] : []),
      ...(latest.totalCost > 0
        ? [`💰 แผนงบประมาณ: <b>${latest.setCount} ชุด × ${latest.stakePerSet} ฿ = ${latest.totalCost.toLocaleString()} ฿</b>`]
        : []),
    ];

    if (bankerLines.length > 0) {
      lines.push(``, `🔒 <b>ตัวยืนหลัก (Strict League Bankers):</b>`, ...bankerLines);
    }
    if (coreNonBankerLines.length > 0) {
      lines.push(``, `🎯 <b>กลุ่มแกนหลักเสริม (Core 9 Picks):</b>`, ...coreNonBankerLines);
    }
    if (latest.settledMatchCount > 0) {
      lines.push(
        `━━━━━━━━━━━━━━━━━━━━`,
        `🏁 <b>ผลตรวจล่าสุด:</b> แข่งจบ ${latest.settledMatchCount}/${latest.matchCount} คู่ • สูงสุด <b>${latest.bestSetHits}/${latest.matchCount} คู่</b> (ชุดแกนหลัก ${latest.coreSetHits} คู่)`
      );
    }
    lines.push(``, `🕒 <i>บันทึกเมื่อ ${esc(latest.createdAtThai)} • พิมพ์ /check เพื่อตรวจผลล่าสุด</i>`);

    return { html: lines.join('\n'), mode: latest.mode, hasData: true };
  }

  // Fallback to active saved coupon if history has no completed draw yet
  const activeCoupon =
    loadActiveTotoCoupon(sched.mode) ||
    loadActiveTotoCoupon('TOTO_FOOTBALL_14') ||
    loadActiveTotoCoupon('TOTO_15') ||
    loadActiveTotoCoupon('FREE_TOTO_12');

  if (activeCoupon && activeCoupon.matches.length > 0) {
    const analyzed = analyzeTotoSlate(activeCoupon.matches, 4);
    const modeCfg = TOTO_MODE_CONFIGS[activeCoupon.mode];
    const effectiveMax = modeCfg.allowMultiCoverage ? sched.maxCombinations : 1;
    const selections = optimizeTotoTicket(analyzed, activeCoupon.mode, sched.strategy, effectiveMax, true);
    const reducedPlan = modeCfg.allowMultiCoverage
      ? buildReducedSystemPlan({
          matches: analyzed,
          mode: activeCoupon.mode,
          strategy: sched.strategy,
          setCount: sanitizeReducedSetCount(sched.reducedSetCount, 8),
          stakePerSet: sched.stakePerCombo,
          enforceDrawQuota: true,
        })
      : undefined;

    const html = formatTotoTicketText({
      mode: activeCoupon.mode,
      strategy: sched.strategy,
      matches: analyzed,
      selections,
      stakePerCombo: modeCfg.allowMultiCoverage ? sched.stakePerCombo : 0,
      drawNumber: activeCoupon.drawNumber,
      closesAtThai: activeCoupon.closesAtThai,
      jackpotThb: activeCoupon.jackpotThb,
      reducedPlan,
      html: true,
    });
    return { html: `📋 <b>โพยงวดล่าสุดที่สแกนไว้:</b>\n\n${html}`, mode: activeCoupon.mode, hasData: true };
  }

  return {
    html: [
      `ℹ️ <b>ยังไม่มีโพย TOTO งวดล่าสุดที่บันทึกไว้ครับ</b>`,
      ``,
      `ส่งรูปแคปหน้าจอโพย 1xBet TOTO 14/15 คู่ (ส่งเดี่ยวหรือหลายรูปเป็นอัลบั้ม) เข้ามาในแชทนี้เพื่อให้ระบบคำนวณและบันทึกงวดแรกได้เลย!`,
    ].join('\n'),
    mode: sched.mode,
    hasData: false,
  };
}

async function sendMenuToChat(botToken: string, chatId: string): Promise<void> {
  await sendTelegramMessage(botToken, chatId, formatTelegramMenuMessage(), buildTelegramMenuKeyboard());
}

async function sendLatestSavedTotoToChat(botToken: string, chatId: string): Promise<void> {
  await sendTelegramChatAction(botToken, chatId, 'typing');
  const res = formatLatestSavedTotoMessage();
  await sendTelegramMessage(
    botToken,
    chatId,
    res.html,
    res.hasData ? buildTotoTelegramKeyboard(res.mode) : buildTelegramMenuKeyboard()
  );
}

async function sendBudgetSettingsToChat(
  botToken: string,
  chatId: string,
  updateTo?: TotoReducedSetBudget
): Promise<void> {
  let activeBudget: TotoReducedSetBudget;
  if (updateTo) {
    const sched = loadTotoScheduleConfig();
    const saved = saveTotoScheduleConfig({ ...sched, reducedSetCount: updateTo });
    activeBudget = sanitizeReducedSetCount(saved.reducedSetCount, updateTo);
  } else {
    activeBudget = sanitizeReducedSetCount(loadTotoScheduleConfig().reducedSetCount, 8);
  }
  await sendTelegramMessage(
    botToken,
    chatId,
    formatTelegramBudgetMessage(updateTo),
    buildTelegramBudgetKeyboard(activeBudget)
  );
}

async function sendStatsToChat(botToken: string, chatId: string): Promise<void> {
  await sendTelegramMessage(botToken, chatId, formatTelegramStatsMessage(), {
    inline_keyboard: [
      [
        { text: '📋 ดูโพยงวดล่าสุด', callback_data: 'toto_latest' },
        { text: '✅ ตรวจผลงวดนี้', callback_data: 'toto_check' },
      ],
      [{ text: '🔙 กลับแผงควบคุม', callback_data: 'toto_menu' }],
    ],
  });
}

async function sendHelpToChat(botToken: string, chatId: string): Promise<void> {
  await sendTelegramMessage(botToken, chatId, formatTelegramHelpMessage(), {
    inline_keyboard: [[{ text: '🎛️ เปิดแผงควบคุม (/menu)', callback_data: 'toto_menu' }]],
  });
}

async function handleTextCommand(botToken: string, chatId: string, text: string): Promise<void> {
  const parts = text.trim().split(/\s+/);
  const cmd = (parts[0] || '').toLowerCase().split('@')[0];
  const arg1 = parts[1];

  if (cmd === '/menu' || cmd === '/start') {
    await sendMenuToChat(botToken, chatId);
    return;
  }

  if (cmd === '/latest') {
    await sendLatestSavedTotoToChat(botToken, chatId);
    return;
  }

  if (cmd === '/check' || cmd === '/toto_check' || cmd === '/result') {
    await checkLatestTotoResultToChat(botToken, chatId);
    return;
  }

  if (cmd === '/budget') {
    const parsedNum = Number(arg1);
    const directBudget: TotoReducedSetBudget | undefined =
      parsedNum === 1 || parsedNum === 8 || parsedNum === 12 || parsedNum === 16 ? parsedNum : undefined;
    await sendBudgetSettingsToChat(botToken, chatId, directBudget);
    return;
  }

  if (cmd === '/stats') {
    await sendStatsToChat(botToken, chatId);
    return;
  }

  if (cmd === '/help') {
    await sendHelpToChat(botToken, chatId);
    return;
  }

  if (cmd === '/toto' || cmd === 'toto') {
    markRecentChatTotoOverride(chatId);
    await sendCurrentTotoSlateToChat(botToken, chatId);
    return;
  }

  if (cmd === '/step' || cmd === 'step') {
    markRecentChatStepOverride(chatId);
    await sendTelegramMessage(
      botToken,
      chatId,
      `📊 ล็อกโหมด <b>วิเคราะห์ 2 กลยุทธ์ (บอลเต็ง / สเต็ป)</b> ให้แล้วครับ — ส่งรูปตารางราคาต่อรองเข้ามาภายใน 2 นาที หรือพิมพ์ <code>step</code> ใน Caption ของภาพได้เลย`
    );
    return;
  }

  if (cmd === '/next' || cmd === '/toto_next') {
    await sendNextDayTotoSlateToChat(botToken, chatId);
    return;
  }

  if (cmd === '/toto_reset') {
    const sched = loadTotoScheduleConfig();
    clearActiveTotoCoupon(sched.mode);
    await sendTelegramMessage(
      botToken,
      chatId,
      `🔄 ล้างคูปอง TOTO งวดเดิมเรียบร้อยแล้วครับ — โยนรูปแคปหน้าจองวดใหม่จากแอป 1xBet เข้ากลุ่มนี้ได้เลย!`
    );
  }
}

export interface HandleWebhookOptions {
  /** When true (e.g. Vercel Serverless), awaits completion before HTTP response finishes */
  waitForCompletion?: boolean;
  /** Test-only flag to skip outbound Telegram HTTP calls when verifying batching logic */
  dryRun?: boolean;
  /** Optional custom wait duration (ms) for media_group_id album aggregation (default 2500ms) */
  albumWaitMs?: number;
  /** Optional test hook invoked whenever answerCallbackQuery is triggered */
  onAnswerCallbackQuery?: (callbackQueryId: string, text?: string) => Promise<boolean> | boolean;
  /** Optional test hook invoked when an album or photo batch finishes collecting and is ready to scan */
  onProcessBatch?: (
    items: AlbumPhotoEntry[],
    meta: { chatId: string; mediaGroupId?: string; sourceEvent: string }
  ) => Promise<void> | void;
}

export interface HandleWebhookResult {
  handled: boolean;
  action: 'duplicate' | 'callback_query' | 'photo' | 'command' | 'ignored';
  batchKey?: string;
  isLeader?: boolean;
  sourceEvent?: 'message' | 'channel_post' | 'callback_query';
  callbackAnswered?: boolean;
}

/**
 * Processes a single Telegram Update object (used by both /api/telegram/webhook and live polling).
 * Supports BOTH `body.message` (private DM / group / supergroup) AND `body.channel_post` (channels).
 */
export async function handleTelegramWebhookUpdate(
  update: any,
  options?: HandleWebhookOptions
): Promise<HandleWebhookResult> {
  if (!update || typeof update !== 'object') {
    return { handled: false, action: 'ignored' };
  }

  const tg = loadTelegramConfig();
  const dispatchAnswerCallback = async (callbackQueryId: string, text?: string): Promise<boolean> => {
    if (!callbackQueryId) return false;
    if (options?.onAnswerCallbackQuery) {
      return Boolean(await options.onAnswerCallbackQuery(callbackQueryId, text));
    }
    if (options?.dryRun) {
      return true;
    }
    if (!tg.botToken) return false;
    return answerTelegramCallbackQuery(tg.botToken, callbackQueryId, text);
  };

  if (isAndMarkUpdateProcessed(update.update_id, !options?.dryRun)) {
    // Even if Telegram retried a callback_query update_id, still dismiss its button loading spinner without re-running the action
    const dupCallbackId = update?.callback_query?.id ? String(update.callback_query.id) : '';
    const callbackAnswered = dupCallbackId ? await dispatchAnswerCallback(dupCallbackId) : false;
    return { handled: false, action: 'duplicate', ...(dupCallbackId ? { callbackAnswered } : {}) };
  }

  if (!tg.botToken) {
    return { handled: false, action: 'ignored' };
  }

  const shouldAwait = Boolean(options?.waitForCompletion || process.env.VERCEL === '1');

  // 1. Handle Inline Keyboard button taps (/menu panel, budget selector, latest, check, stats, help, next, now)
  if (update?.callback_query) {
    const cq = update.callback_query;
    const callbackId = cq?.id ? String(cq.id) : '';
    const cbChatId = String(cq?.message?.chat?.id || '');
    const cbData = String(cq?.data || '');
    const [action, rawParam] = cbData.split(':');
    const parsedMode: TotoMode | undefined =
      rawParam === 'TOTO_FOOTBALL_14' || rawParam === 'TOTO_15' || rawParam === 'FREE_TOTO_12'
        ? (rawParam as TotoMode)
        : undefined;
    const parsedBudgetNum = Number(rawParam);
    const parsedBudget: TotoReducedSetBudget | undefined =
      parsedBudgetNum === 1 || parsedBudgetNum === 8 || parsedBudgetNum === 12 || parsedBudgetNum === 16
        ? parsedBudgetNum
        : undefined;

    const toastText =
      action === 'toto_menu'
        ? 'เปิดแผงควบคุม ScorePulse TOTO v3.1'
        : action === 'toto_latest'
        ? 'กำลังโหลดโพยงวดล่าสุด...'
        : action === 'toto_budget'
        ? 'เลือกงบจำนวนชุดโพย...'
        : action === 'toto_set_budget' && parsedBudget
        ? `ตั้งค่างบเป็น ${parsedBudget} ชุดแล้ว!`
        : action === 'toto_stats'
        ? 'กำลังโหลดสถิติย้อนหลัง...'
        : action === 'toto_help'
        ? 'แสดงวิธีใช้งานบอท'
        : action === 'toto_next'
        ? 'กำลังโหลดโพยรอบต่อไป...'
        : action === 'toto_check'
        ? 'กำลังตรวจผลบอล 90 นาทีงวดล่าสุด...'
        : action === 'toto_now'
        ? 'กำลังอัปเดตราคาสดรอบนี้...'
        : 'รับคำสั่งเรียบร้อยแล้ว';

    // ALWAYS call answerCallbackQuery immediately on EVERY inline button tap so Telegram's top loading bar clears right away
    const callbackAnswered = await dispatchAnswerCallback(callbackId, toastText);

    if (!cbChatId || !cbData) {
      return { handled: false, action: 'ignored', sourceEvent: 'callback_query', callbackAnswered };
    }

    const isKnownAction =
      action === 'toto_menu' ||
      action === 'toto_latest' ||
      action === 'toto_budget' ||
      (action === 'toto_set_budget' && Boolean(parsedBudget)) ||
      action === 'toto_stats' ||
      action === 'toto_help' ||
      action === 'toto_next' ||
      action === 'toto_check' ||
      action === 'toto_now';

    if (options?.dryRun) {
      return {
        handled: isKnownAction,
        action: isKnownAction ? 'callback_query' : 'ignored',
        sourceEvent: 'callback_query',
        callbackAnswered,
      };
    }

    const runCallbackTask = async (fn: () => Promise<void>, label: string): Promise<HandleWebhookResult> => {
      const task = fn().catch((err) => console.error(`[TelegramTotoBot] Callback ${label} error:`, err?.message || err));
      if (shouldAwait) await task;
      return { handled: true, action: 'callback_query', sourceEvent: 'callback_query', callbackAnswered };
    };

    if (action === 'toto_menu') {
      return runCallbackTask(() => sendMenuToChat(tg.botToken, cbChatId), 'menu');
    }
    if (action === 'toto_latest') {
      return runCallbackTask(() => sendLatestSavedTotoToChat(tg.botToken, cbChatId), 'latest');
    }
    if (action === 'toto_budget') {
      return runCallbackTask(() => sendBudgetSettingsToChat(tg.botToken, cbChatId), 'budget');
    }
    if (action === 'toto_set_budget' && parsedBudget) {
      return runCallbackTask(() => sendBudgetSettingsToChat(tg.botToken, cbChatId, parsedBudget), 'set_budget');
    }
    if (action === 'toto_stats') {
      return runCallbackTask(() => sendStatsToChat(tg.botToken, cbChatId), 'stats');
    }
    if (action === 'toto_help') {
      return runCallbackTask(() => sendHelpToChat(tg.botToken, cbChatId), 'help');
    }
    if (action === 'toto_next') {
      return runCallbackTask(() => sendNextDayTotoSlateToChat(tg.botToken, cbChatId, parsedMode), 'next');
    }
    if (action === 'toto_check') {
      return runCallbackTask(() => checkLatestTotoResultToChat(tg.botToken, cbChatId, parsedMode), 'check');
    }
    if (action === 'toto_now') {
      return runCallbackTask(() => sendCurrentTotoSlateToChat(tg.botToken, cbChatId, parsedMode), 'now');
    }

    return { handled: false, action: 'ignored', sourceEvent: 'callback_query', callbackAnswered };
  }

  // Support BOTH body.message (private DM, group, supergroup) AND body.channel_post (channels)
  // so photos & commands sent from ANY room where the bot is added are received and processed!
  const sourceEvent: 'message' | 'channel_post' | null = update?.channel_post
    ? 'channel_post'
    : update?.message
    ? 'message'
    : null;
  const msg = update?.channel_post || update?.message;
  if (!msg || !msg.chat?.id || !sourceEvent) return { handled: false, action: 'ignored' };
  if (msg.from?.is_bot) return { handled: false, action: 'ignored', sourceEvent };

  const incomingChatId = String(msg.chat.id);
  const incomingMessageId = typeof msg.message_id === 'number' ? msg.message_id : undefined;

  // Secondary message_id deduplication guard (protects against retried deliveries of the exact same message)
  if (incomingMessageId && isAndMarkMessageProcessed(incomingChatId, incomingMessageId, !options?.dryRun)) {
    return { handled: false, action: 'duplicate', sourceEvent };
  }

  const mediaGroupId = msg.media_group_id ? String(msg.media_group_id) : undefined;

  // Helper to route any photo or image document through stateless album aggregation (media_group_id) or single-photo flow
  const handleIncomingImage = async (fileId: string, mimeType: string): Promise<HandleWebhookResult> => {
    const rawCaption = typeof msg.caption === 'string' ? msg.caption : '';
    const replyText = typeof msg.reply_to_message?.text === 'string' ? msg.reply_to_message.text : '';
    const inheritedReplyHint =
      hasTotoCaptionOverride(replyText) || hasStepCaptionOverride(replyText) ? replyText : '';
    const caption = [rawCaption, inheritedReplyHint].filter(Boolean).join(' ').trim() || undefined;

    if (mediaGroupId) {
      const enqueued = await enqueueStatelessAlbumPhoto({
        botToken: tg.botToken,
        chatId: incomingChatId,
        fileId,
        mimeType,
        caption,
        messageId: incomingMessageId,
        mediaGroupId,
        skipInstantAck: options?.dryRun,
        albumWaitMs: options?.albumWaitMs,
        persistDisk: !options?.dryRun || Boolean(options?.onProcessBatch),
        sourceEvent,
        onProcessBatch: options?.onProcessBatch,
      });
      if (enqueued.duplicated) {
        return {
          handled: false,
          action: 'duplicate',
          batchKey: enqueued.batchKey,
          isLeader: false,
          sourceEvent,
        };
      }
      if (enqueued.isLeader && (shouldAwait || Boolean(options?.onProcessBatch))) {
        await enqueued.completionPromise;
      }
      return {
        handled: true,
        action: 'photo',
        batchKey: enqueued.batchKey,
        isLeader: enqueued.isLeader,
        sourceEvent,
      };
    }

    const enqueued = enqueueSinglePhotoForChat({
      botToken: tg.botToken,
      chatId: incomingChatId,
      fileId,
      mimeType,
      caption,
      messageId: incomingMessageId,
      skipInstantAck: options?.dryRun,
      immediateProcess: shouldAwait || Boolean(options?.onProcessBatch),
      onProcessBatch: options?.onProcessBatch,
      sourceEvent,
    });
    if (enqueued.duplicated) {
      return { handled: false, action: 'duplicate', batchKey: enqueued.batchKey, isLeader: false, sourceEvent };
    }
    if (enqueued.isLeader && (shouldAwait || Boolean(options?.onProcessBatch))) {
      await enqueued.completionPromise;
    }
    return {
      handled: true,
      action: 'photo',
      batchKey: enqueued.batchKey,
      isLeader: enqueued.isLeader,
      sourceEvent,
    };
  };

  // 2. Photo message (single photo OR multi-photo album via media_group_id -> pick largest resolution)
  if (Array.isArray(msg.photo) && msg.photo.length > 0) {
    const largest = msg.photo[msg.photo.length - 1];
    if (largest?.file_id) {
      return handleIncomingImage(String(largest.file_id), 'image/jpeg');
    }
  }

  // 3. Uncompressed image sent as document/file (also supports media_group_id albums)
  if (msg.document?.file_id && String(msg.document?.mime_type || '').startsWith('image/')) {
    return handleIncomingImage(String(msg.document.file_id), String(msg.document.mime_type || 'image/jpeg'));
  }

  // 4. Text commands (/menu, /start, /latest, /check, /budget, /stats, /help, /toto, /step, /next, /toto_reset)
  if (typeof msg.text === 'string') {
    const trimmed = msg.text.trim();
    const baseCmd = (trimmed.split(/\s+/)[0] || '').toLowerCase().split('@')[0];
    if (hasTotoCaptionOverride(trimmed)) {
      markRecentChatTotoOverride(incomingChatId);
    } else if (hasStepCaptionOverride(trimmed)) {
      markRecentChatStepOverride(incomingChatId);
    }

    const supportedCommands = new Set([
      '/menu',
      '/start',
      '/latest',
      '/check',
      '/toto_check',
      '/result',
      '/budget',
      '/stats',
      '/help',
      '/toto',
      'toto',
      '/step',
      'step',
      '/next',
      '/toto_next',
      '/toto_reset',
    ]);

    if (supportedCommands.has(baseCmd)) {
      if (options?.dryRun) {
        return { handled: true, action: 'command', sourceEvent };
      }
      const task = handleTextCommand(tg.botToken, incomingChatId, trimmed).catch((err) =>
        console.error('[TelegramTotoBot] Command error:', err?.message || err)
      );
      if (shouldAwait) await task;
      return { handled: true, action: 'command', sourceEvent };
    }
  }

  return { handled: false, action: 'ignored', sourceEvent };
}

let isPolling = false;
let conflictBackoffUntil = 0;

/**
 * Fast, lightweight Telegram getUpdates poller for the long-running Node server (runs every 4s).
 * Automatically yields when a Webhook is connected so Webhook & Polling never conflict.
 */
export async function pollTelegramInboxTick(): Promise<void> {
  if (isPolling || Date.now() < conflictBackoffUntil) return;

  const tg = loadTelegramConfig();
  if (!tg.botToken || !tg.chatId) return;

  const currentState = loadInboxState();
  // Yield cleanly whenever Two-Way Webhook is actively connected
  if (currentState.webhookUrl) return;

  isPolling = true;
  try {
    const state = loadInboxState();
    const params = new URLSearchParams({
      limit: '50',
      timeout: '0',
      allowed_updates: JSON.stringify(['message', 'channel_post', 'callback_query']),
    });
    if (state.initialized && state.lastUpdateId > 0) {
      params.set('offset', String(state.lastUpdateId + 1));
    }

    const res = await fetch(
      `https://api.telegram.org/bot${tg.botToken}/getUpdates?${params.toString()}`,
      { signal: AbortSignal.timeout(7000) }
    );

    if (res.status === 409) {
      // Webhook is active on Telegram's side -> back off 60s gracefully
      conflictBackoffUntil = Date.now() + 60 * 1000;
      return;
    }

    if (!res.ok) return;
    const data: any = await res.json();
    if (!data?.ok || !Array.isArray(data.result)) return;

    const updates: any[] = data.result;

    // First-ever boot: fast-forward offset past any old messages without re-scanning old photos
    if (!state.initialized) {
      const maxId = updates.reduce((acc, u) => Math.max(acc, Number(u?.update_id) || 0), 0);
      saveInboxState({
        ...state,
        initialized: true,
        lastUpdateId: maxId,
        lastStatus: 'พร้อมรับภาพแคปหน้าจอ 1xBet TOTO ในกลุ่ม Telegram แล้ว',
      });
      return;
    }

    if (updates.length === 0) return;

    let maxSeenId = state.lastUpdateId;
    for (const u of updates) {
      const uid = Number(u?.update_id) || 0;
      if (uid > maxSeenId) maxSeenId = uid;
      await handleTelegramWebhookUpdate(u);
    }

    if (maxSeenId > state.lastUpdateId) {
      saveInboxState({
        ...loadInboxState(),
        initialized: true,
        lastUpdateId: maxSeenId,
      });
    }
  } catch {
    // silent transient network hiccup — next 4s tick retries automatically
  } finally {
    isPolling = false;
  }
}
