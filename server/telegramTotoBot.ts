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
  clearActiveTotoCoupon,
  scanAndSaveTotoScreenshots,
  formatTelegramTotoScanReply,
  recordTotoHistoryFromDispatch,
  loadTotoHistory,
  runAutoCheckTotoResults,
  MIXED_DRAW_WARNING_TEXT,
  type TotoScreenshotInput,
} from './totoEngine.js';
import {
  TOTO_MODE_CONFIGS,
  optimizeTotoTicket,
  buildReducedSystemPlan,
  escapeTelegramHtml,
  formatTotoTicketText,
  formatTotoResultReportText,
  type TotoMode,
} from '../src/utils/totoMath.js';

export const INSTANT_SCAN_ACK_TEXT = '⏳ กำลังสแกนภาพและคำนวณสูตร ScorePulse v3.1...';
const ALBUM_DEBOUNCE_MS = 2500;
const MAX_BATCH_IMAGES = 6;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB safety cap per image

export function buildTotoTelegramKeyboard(mode: TotoMode = 'TOTO_FOOTBALL_14') {
  return {
    inline_keyboard: [
      [
        { text: '📥 โหลดข้อมูลรอบต่อไป', callback_data: `toto_next:${mode}` },
        { text: '🏁 ตรวจผลงวดล่าสุด', callback_data: `toto_check:${mode}` },
      ],
      [{ text: '🔄 อัปเดตราคาสดรอบนี้', callback_data: `toto_now:${mode}` }],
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
        error: data?.description || `Telegram API error (HTTP ${res.status})`,
      };
    }

    const r = data.result;
    const webhookUrl = String(r.url || '').trim();
    const connected = Boolean(webhookUrl);
    const matchesCurrentDomain = Boolean(
      connected && expectedWebhookUrl && webhookUrl.replace(/\/+$/, '') === expectedWebhookUrl.replace(/\/+$/, '')
    );

    const lastErrorDate =
      typeof r.last_error_date === 'number' && r.last_error_date > 0
        ? new Date(r.last_error_date * 1000).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })
        : undefined;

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
      allowedUpdates: Array.isArray(r.allowed_updates) ? r.allowed_updates : undefined,
      hasSecretToken: Boolean(st.webhookSecretEnforced || process.env.TELEGRAM_WEBHOOK_SECRET),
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

interface PendingPhotoBatch {
  batchKey: string;
  chatId: string;
  botToken: string;
  mediaGroupId?: string;
  items: Array<{ fileId: string; mimeType: string; caption?: string }>;
  ackSent: boolean;
  ackMessageId?: number | null;
  timer: ReturnType<typeof setTimeout>;
  completionPromise: Promise<void>;
  resolveCompletion: () => void;
}

const pendingBatches = new Map<string, PendingPhotoBatch>();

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
  for (const mg of opts.mediaGroupKeys || []) delete state.mediaGroups[mg];
  saveDedupState(state);
}

async function flushPhotoBatch(batchKey: string): Promise<void> {
  const batch = pendingBatches.get(batchKey);
  if (!batch) return;
  pendingBatches.delete(batchKey);

  const { chatId, botToken, mediaGroupId, items, ackMessageId, resolveCompletion } = batch;
  if (items.length === 0) {
    resolveCompletion();
    return;
  }

  // Lock this media_group_id immediately BEFORE async work so webhook retries can NEVER double-reply
  if (mediaGroupId) {
    const existingStatus = getMediaGroupDedupStatus(chatId, mediaGroupId);
    if (existingStatus === 'PROCESSING' || existingStatus === 'DONE') {
      resolveCompletion();
      return;
    }
    setMediaGroupDedupStatus(chatId, mediaGroupId, 'PROCESSING', true);
  }

  try {
    await sendTelegramChatAction(botToken, chatId, 'typing');

    const downloaded: TotoScreenshotInput[] = [];
    for (const item of items.slice(0, MAX_BATCH_IMAGES)) {
      const img = await downloadTelegramFileAsBase64(botToken, item.fileId, item.mimeType);
      if (img) downloaded.push(img);
    }

    if (downloaded.length === 0) {
      if (ackMessageId) await deleteTelegramMessageSilent(botToken, chatId, ackMessageId);
      resolveCompletion();
      return;
    }

    // Keep showing typing while Gemini Vision OCR + ESPN odds + Monte Carlo v3.1 run
    await sendTelegramChatAction(botToken, chatId, 'typing');

    const sched = loadTotoScheduleConfig();
    const combinedCaptions = items
      .map((i) => i.caption || '')
      .join(' ')
      .toLowerCase();
    const forceFresh = combinedCaptions.includes('ใหม่') || combinedCaptions.includes('reset');

    const scanRes = await scanAndSaveTotoScreenshots({
      images: downloaded,
      defaultMode: sched.mode,
      mergeExisting: !forceFresh,
    });

    // Silently remove the temporary ack message for non-1xBet photos (memes, personal pics) so zero group spam!
    if (!scanRes.isTotoScreenshot) {
      if (ackMessageId) await deleteTelegramMessageSilent(botToken, chatId, ackMessageId);
      resolveCompletion();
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
      resolveCompletion();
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
              setCount: 8,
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
      resolveCompletion();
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
    }
    resolveCompletion();
  }
}

function enqueuePhotoForChat(params: {
  botToken: string;
  chatId: string;
  fileId: string;
  mimeType: string;
  caption?: string;
  mediaGroupId?: string;
  skipInstantAck?: boolean;
}): { batchKey: string; isLeader: boolean; duplicated: boolean; completionPromise: Promise<void> } {
  const { botToken, chatId, fileId, mimeType, caption, mediaGroupId, skipInstantAck } = params;
  const batchKey = mediaGroupId ? `${chatId}:mg:${mediaGroupId}` : `${chatId}:single`;

  // Deduplication lock: if this media_group_id is already PROCESSING or DONE, drop duplicate retries immediately!
  if (mediaGroupId) {
    const mgStatus = getMediaGroupDedupStatus(chatId, mediaGroupId);
    if (mgStatus === 'PROCESSING' || mgStatus === 'DONE') {
      return {
        batchKey,
        isLeader: false,
        duplicated: true,
        completionPromise: Promise.resolve(),
      };
    }
  }

  const existing = pendingBatches.get(batchKey);
  if (existing) {
    clearTimeout(existing.timer);
    if (existing.items.length < MAX_BATCH_IMAGES && !existing.items.some((i) => i.fileId === fileId)) {
      existing.items.push({ fileId, mimeType, caption });
    }
    existing.timer = setTimeout(() => {
      flushPhotoBatch(batchKey).catch((err) => console.error('[TelegramTotoBot] Flush error:', err));
    }, ALBUM_DEBOUNCE_MS);
    return { batchKey, isLeader: false, duplicated: false, completionPromise: existing.completionPromise };
  }

  let resolveCompletion!: () => void;
  const completionPromise = new Promise<void>((resolve) => {
    resolveCompletion = resolve;
  });

  if (mediaGroupId) {
    setMediaGroupDedupStatus(chatId, mediaGroupId, 'COLLECTING', !skipInstantAck);
  }

  const timer = setTimeout(() => {
    flushPhotoBatch(batchKey).catch((err) => console.error('[TelegramTotoBot] Flush error:', err));
  }, ALBUM_DEBOUNCE_MS);

  const batch: PendingPhotoBatch = {
    batchKey,
    chatId,
    botToken,
    mediaGroupId,
    items: [{ fileId, mimeType, caption }],
    ackSent: false,
    ackMessageId: null,
    timer,
    completionPromise,
    resolveCompletion,
  };
  pendingBatches.set(batchKey, batch);

  // Immediately send the "⏳ กำลังสแกนภาพและคำนวณสูตร ScorePulse v3.1..." acknowledgement ONCE per batch/album
  if (!skipInstantAck) {
    batch.ackSent = true;
    sendInstantTelegramMessageWithId(botToken, chatId, INSTANT_SCAN_ACK_TEXT)
      .then((msgId) => {
        batch.ackMessageId = msgId;
      })
      .catch(() => {
        // non-fatal
      });
    sendTelegramChatAction(botToken, chatId, 'typing').catch(() => {});
  }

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
        setCount: 8,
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
        setCount: 8,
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

async function handleTextCommand(botToken: string, chatId: string, text: string): Promise<void> {
  const cmd = text.trim().split(/\s+/)[0].toLowerCase().split('@')[0];

  if (cmd === '/toto') {
    await sendCurrentTotoSlateToChat(botToken, chatId);
    return;
  }

  if (cmd === '/next' || cmd === '/toto_next') {
    await sendNextDayTotoSlateToChat(botToken, chatId);
    return;
  }

  if (cmd === '/check' || cmd === '/toto_check' || cmd === '/result') {
    await checkLatestTotoResultToChat(botToken, chatId);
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
  /** Optional test hook invoked whenever answerCallbackQuery is triggered */
  onAnswerCallbackQuery?: (callbackQueryId: string, text?: string) => Promise<boolean> | boolean;
}

export interface HandleWebhookResult {
  handled: boolean;
  action: 'duplicate' | 'callback_query' | 'photo' | 'command' | 'ignored';
  batchKey?: string;
  callbackAnswered?: boolean;
}

/**
 * Processes a single Telegram Update object (used by both /api/telegram/webhook and live polling).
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

  // 1. Handle Inline Keyboard button taps ("📥 โหลดข้อมูลรอบต่อไป" / "🏁 ตรวจผลงวดล่าสุด" / "🔄 อัปเดตราคาสดรอบนี้")
  if (update?.callback_query) {
    const cq = update.callback_query;
    const callbackId = cq?.id ? String(cq.id) : '';
    const cbChatId = String(cq?.message?.chat?.id || '');
    const cbData = String(cq?.data || '');
    const [action, rawMode] = cbData.split(':');
    const parsedMode: TotoMode | undefined =
      rawMode === 'TOTO_FOOTBALL_14' || rawMode === 'TOTO_15' || rawMode === 'FREE_TOTO_12'
        ? (rawMode as TotoMode)
        : undefined;

    const toastText =
      action === 'toto_next'
        ? 'กำลังโหลดโพยรอบต่อไป...'
        : action === 'toto_check'
        ? 'กำลังตรวจผลบอล 90 นาทีงวดล่าสุด...'
        : action === 'toto_now'
        ? 'กำลังอัปเดตราคาสดรอบนี้...'
        : 'รับคำสั่งเรียบร้อยแล้ว';

    // ALWAYS call answerCallbackQuery immediately on EVERY inline button tap so Telegram's top loading bar clears right away
    const callbackAnswered = await dispatchAnswerCallback(callbackId, toastText);

    if (!cbChatId || !cbData) {
      return { handled: false, action: 'ignored', callbackAnswered };
    }

    if (options?.dryRun) {
      const isKnownAction = action === 'toto_next' || action === 'toto_check' || action === 'toto_now';
      return {
        handled: isKnownAction,
        action: isKnownAction ? 'callback_query' : 'ignored',
        callbackAnswered,
      };
    }

    if (action === 'toto_next') {
      const task = sendNextDayTotoSlateToChat(tg.botToken, cbChatId, parsedMode).catch((err) =>
        console.error('[TelegramTotoBot] Callback next error:', err?.message || err)
      );
      if (shouldAwait) await task;
      return { handled: true, action: 'callback_query', callbackAnswered };
    }
    if (action === 'toto_check') {
      const task = checkLatestTotoResultToChat(tg.botToken, cbChatId, parsedMode).catch((err) =>
        console.error('[TelegramTotoBot] Callback check error:', err?.message || err)
      );
      if (shouldAwait) await task;
      return { handled: true, action: 'callback_query', callbackAnswered };
    }
    if (action === 'toto_now') {
      const task = sendCurrentTotoSlateToChat(tg.botToken, cbChatId, parsedMode).catch((err) =>
        console.error('[TelegramTotoBot] Callback refresh error:', err?.message || err)
      );
      if (shouldAwait) await task;
      return { handled: true, action: 'callback_query', callbackAnswered };
    }

    return { handled: false, action: 'ignored', callbackAnswered };
  }

  const msg = update?.message || update?.channel_post;
  if (!msg || !msg.chat?.id) return { handled: false, action: 'ignored' };
  if (msg.from?.is_bot) return { handled: false, action: 'ignored' };

  const incomingChatId = String(msg.chat.id);
  const configuredChatId = String(tg.chatId || '').trim();
  const isPrivateChat = msg.chat.type === 'private';

  // Only process messages from the configured group OR a direct private DM to the bot
  if (!isPrivateChat && configuredChatId && incomingChatId !== configuredChatId) {
    return { handled: false, action: 'ignored' };
  }

  // Secondary message_id deduplication guard (protects against retried deliveries of the exact same message)
  if (msg.message_id && isAndMarkMessageProcessed(incomingChatId, msg.message_id, !options?.dryRun)) {
    return { handled: false, action: 'duplicate' };
  }

  const mediaGroupId = msg.media_group_id ? String(msg.media_group_id) : undefined;

  // 2. Photo message (single photo OR multi-photo album via media_group_id -> pick largest resolution)
  if (Array.isArray(msg.photo) && msg.photo.length > 0) {
    const largest = msg.photo[msg.photo.length - 1];
    if (largest?.file_id) {
      const enqueued = enqueuePhotoForChat({
        botToken: tg.botToken,
        chatId: incomingChatId,
        fileId: String(largest.file_id),
        mimeType: 'image/jpeg',
        caption: typeof msg.caption === 'string' ? msg.caption : undefined,
        mediaGroupId,
        skipInstantAck: options?.dryRun,
      });
      if (enqueued.duplicated) {
        return { handled: false, action: 'duplicate', batchKey: enqueued.batchKey };
      }
      if (shouldAwait && enqueued.isLeader && !options?.dryRun) {
        await enqueued.completionPromise;
      }
      return { handled: true, action: 'photo', batchKey: enqueued.batchKey };
    }
  }

  // 3. Uncompressed image sent as document/file (also supports media_group_id albums)
  if (msg.document?.file_id && String(msg.document?.mime_type || '').startsWith('image/')) {
    const enqueued = enqueuePhotoForChat({
      botToken: tg.botToken,
      chatId: incomingChatId,
      fileId: String(msg.document.file_id),
      mimeType: String(msg.document.mime_type || 'image/jpeg'),
      caption: typeof msg.caption === 'string' ? msg.caption : undefined,
      mediaGroupId,
      skipInstantAck: options?.dryRun,
    });
    if (enqueued.duplicated) {
      return { handled: false, action: 'duplicate', batchKey: enqueued.batchKey };
    }
    if (shouldAwait && enqueued.isLeader && !options?.dryRun) {
      await enqueued.completionPromise;
    }
    return { handled: true, action: 'photo', batchKey: enqueued.batchKey };
  }

  // 4. Text commands (/toto, /next, /toto_next, /check, /toto_check, /result, /toto_reset)
  if (typeof msg.text === 'string') {
    const trimmed = msg.text.trim();
    if (
      trimmed.startsWith('/toto') ||
      trimmed.startsWith('/next') ||
      trimmed.startsWith('/check') ||
      trimmed.startsWith('/result')
    ) {
      if (options?.dryRun) {
        return { handled: true, action: 'command' };
      }
      const task = handleTextCommand(tg.botToken, incomingChatId, trimmed).catch((err) =>
        console.error('[TelegramTotoBot] Command error:', err?.message || err)
      );
      if (shouldAwait) await task;
      return { handled: true, action: 'command' };
    }
  }

  return { handled: false, action: 'ignored' };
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
