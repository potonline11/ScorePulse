/**
 * ScorePulse CS — Dedicated Telegram Bot & Webhook Engine (Super Match CS ONLY)
 *
 * Clean, lightweight two-way Telegram handler exclusively for Super Match CS:
 *   - Commands: /menu, /start, /supermatch, /cs, /latest, /check, /stats, /help
 *   - Inline Buttons: Scan today's Super Match CS, View latest pick, Check 90m results, View Win/Loss & ROI stats
 *   - Always calls `answerCallbackQuery` immediately on inline button taps
 *   - Supports BOTH `message` (DM/group/supergroup) and `channel_post` (channels)
 *   - Timing-safe `X-Telegram-Bot-Api-Secret-Token` verification & secure HTTPS `setWebhook`
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  RUNTIME_DATA_DIR,
  loadTelegramConfig,
  sendTelegramMessage,
} from './telegramCore.js';
import {
  runAutoSuperMatchCs,
  loadLatestSuperMatchCs,
  loadSuperMatchHistory,
  runAutoCheckSuperMatchResults,
} from './superMatchCsEngine.js';
import {
  escapeTelegramHtml,
  formatSuperMatchCsTelegramMessage,
  formatSuperMatchResultTelegramMessage,
  formatSuperMatchStatsTelegramMessage,
  computeSuperMatchHistoryStats,
} from '../src/utils/superMatchCsMath.js';

export const TELEGRAM_BOT_COMMANDS = [
  { command: 'supermatch', description: 'ค้นหา Super Match CS วันนี้ (คัดเน้น 1 คู่)' },
  { command: 'latest', description: 'ดูโพย Super Match CS ล่าสุด' },
  { command: 'check', description: 'ตรวจผลบอลจริงและคำนวณ ROI ของระบบ CS' },
  { command: 'stats', description: 'ดูสถิติย้อนหลัง Win/Loss และ ROI' },
  { command: 'menu', description: 'เปิดแผงควบคุม Super Match CS' },
  { command: 'help', description: 'วิธีใช้งานและคำสั่งบอททั้งหมด' },
] as const;

export function buildSuperMatchMenuKeyboard() {
  return {
    inline_keyboard: [
      [{ text: '🏆 ค้นหา Super Match CS วันนี้ (Auto 1 คู่)', callback_data: 'cs_scan' }],
      [
        { text: '📋 ดูโพย CS ล่าสุด', callback_data: 'cs_latest' },
        { text: '✅ ตรวจผลบอล CS', callback_data: 'cs_check' },
      ],
      [
        { text: '📊 สถิติ Win/Loss & ROI', callback_data: 'cs_stats' },
        { text: '❓ วิธีใช้งาน', callback_data: 'cs_help' },
      ],
    ],
  };
}

const WEBHOOK_STATE_FILE = path.join(RUNTIME_DATA_DIR, '.telegram-cs-webhook-state.json');

interface WebhookState {
  initialized: boolean;
  lastUpdateId: number;
  webhookUrl?: string;
  webhookConnectedAt?: string;
  webhookSecretEnforced?: boolean;
}

function loadWebhookState(): WebhookState {
  try {
    if (fs.existsSync(WEBHOOK_STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(WEBHOOK_STATE_FILE, 'utf-8'));
      return {
        initialized: Boolean(parsed.initialized),
        lastUpdateId: Number(parsed.lastUpdateId) || 0,
        webhookUrl: parsed.webhookUrl,
        webhookConnectedAt: parsed.webhookConnectedAt,
        webhookSecretEnforced: Boolean(parsed.webhookSecretEnforced),
      };
    }
  } catch {
    // ignore
  }
  return { initialized: false, lastUpdateId: 0 };
}

function saveWebhookState(state: WebhookState): void {
  try {
    fs.writeFileSync(WEBHOOK_STATE_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch {
    // ignore
  }
}

const processedUpdateIds = new Set<number>();
function isAndMarkUpdateProcessed(updateId: unknown): boolean {
  const uid = Number(updateId);
  if (!Number.isFinite(uid) || uid <= 0) return false;
  if (processedUpdateIds.has(uid)) return true;
  processedUpdateIds.add(uid);
  if (processedUpdateIds.size > 500) {
    const first = processedUpdateIds.values().next().value;
    if (first !== undefined) processedUpdateIds.delete(first);
  }
  return false;
}

export function getTelegramWebhookSecret(botToken?: string): string {
  const envSecret = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  if (envSecret) return envSecret.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 128);
  const token = String(botToken || loadTelegramConfig().botToken || '').trim();
  if (!token) return '';
  return crypto
    .createHmac('sha256', 'scorepulse-cs-telegram-webhook-v2')
    .update(token)
    .digest('hex')
    .slice(0, 48);
}

export function verifyTelegramWebhookSecret(
  headerValue: string | string[] | undefined
): { ok: boolean; reason?: string } {
  const tg = loadTelegramConfig();
  const st = loadWebhookState();
  const envSecretConfigured = Boolean(String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim());
  const expected = getTelegramWebhookSecret(tg.botToken);
  const provided = Array.isArray(headerValue) ? String(headerValue[0] || '') : String(headerValue || '');

  if (!expected) return { ok: true };
  const shouldEnforce = envSecretConfigured || Boolean(st.webhookSecretEnforced) || Boolean(provided);
  if (!shouldEnforce) return { ok: true };
  if (!provided) return { ok: false, reason: 'Missing X-Telegram-Bot-Api-Secret-Token header' };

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

export function validatePublicHttpsOrigin(
  rawDomain: string
): { ok: true; origin: string } | { ok: false; error: string } {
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
    return { ok: false, error: 'Telegram Webhook รองรับเฉพาะโดเมน HTTPS เท่านั้น' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.endsWith('.local')
  ) {
    return { ok: false, error: 'ไม่สามารถใช้ localhost หรือ Private IP เป็น Telegram Webhook ได้' };
  }
  return { ok: true, origin: parsed.origin };
}

export async function registerTelegramBotCommands(botToken: string): Promise<boolean> {
  if (!botToken) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/setMyCommands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commands: TELEGRAM_BOT_COMMANDS }),
      signal: AbortSignal.timeout(8000),
    });
    const data: any = await res.json();
    return Boolean(res.ok && data?.ok);
  } catch {
    return false;
  }
}

export async function getTelegramWebhookInfo(botTokenOverride?: string, expectedOrigin?: string) {
  const token = String(botTokenOverride || loadTelegramConfig().botToken || '').trim();
  const expectedWebhookUrl = expectedOrigin
    ? `${expectedOrigin.replace(/\/+$/, '')}/api/telegram/webhook`
    : undefined;

  if (!token) {
    return {
      ok: false,
      configured: false,
      connected: false,
      webhookUrl: '',
      expectedWebhookUrl,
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
        configured: false,
        connected: false,
        webhookUrl: '',
        expectedWebhookUrl,
        pendingUpdateCount: 0,
        hasSecretToken: false,
        error: data?.description || 'ไม่สามารถดึงสถานะ Webhook ได้',
      };
    }
    const r = data.result;
    const url = String(r.url || '');
    const st = loadWebhookState();
    return {
      ok: true,
      configured: Boolean(url),
      connected: Boolean(url && !r.last_error_message),
      webhookUrl: url,
      expectedWebhookUrl,
      matchesCurrentDomain: expectedWebhookUrl ? url === expectedWebhookUrl : undefined,
      pendingUpdateCount: Number(r.pending_update_count) || 0,
      lastErrorMessage: r.last_error_message ? String(r.last_error_message) : undefined,
      hasSecretToken: Boolean(st.webhookSecretEnforced),
      checkedAt: new Date().toISOString(),
    };
  } catch (err: any) {
    return {
      ok: false,
      configured: false,
      connected: false,
      webhookUrl: '',
      expectedWebhookUrl,
      pendingUpdateCount: 0,
      hasSecretToken: false,
      error: err?.message || 'ตรวจสอบสถานะ Webhook ไม่สำเร็จ',
    };
  }
}

export async function setupTelegramWebhook(params: {
  botToken: string;
  baseUrl: string;
  dropPendingUpdates?: boolean;
}) {
  const valid = validatePublicHttpsOrigin(params.baseUrl);
  if (!valid.ok) {
    return { ok: false, message: valid.error };
  }

  const webhookUrl = `${valid.origin}/api/telegram/webhook`;
  const secretToken = getTelegramWebhookSecret(params.botToken);

  const res = await fetch(`https://api.telegram.org/bot${params.botToken}/setWebhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: webhookUrl,
      secret_token: secretToken,
      allowed_updates: ['message', 'channel_post', 'callback_query'],
      drop_pending_updates: Boolean(params.dropPendingUpdates),
    }),
    signal: AbortSignal.timeout(10000),
  });

  const data: any = await res.json();
  if (!res.ok || !data?.ok) {
    return {
      ok: false,
      message: data?.description || 'ตั้งค่า Telegram Webhook ไม่สำเร็จ',
    };
  }

  await registerTelegramBotCommands(params.botToken);
  saveWebhookState({
    ...loadWebhookState(),
    webhookUrl,
    webhookConnectedAt: new Date().toISOString(),
    webhookSecretEnforced: true,
  });

  return {
    ok: true,
    webhookUrl,
    message: `เชื่อมต่อ Telegram Webhook สำหรับ Super Match CS สำเร็จ (${webhookUrl})`,
  };
}

export async function deleteTelegramWebhook(botTokenOverride?: string, expectedOrigin?: string) {
  const token = String(botTokenOverride || loadTelegramConfig().botToken || '').trim();
  if (!token) return { ok: false, message: 'ไม่พบ Bot Token' };
  const res = await fetch(`https://api.telegram.org/bot${token}/deleteWebhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ drop_pending_updates: false }),
    signal: AbortSignal.timeout(8000),
  });
  const data: any = await res.json();
  if (!res.ok || !data?.ok) {
    return { ok: false, message: data?.description || 'ยกเลิก Webhook ไม่สำเร็จ' };
  }
  saveWebhookState({
    ...loadWebhookState(),
    webhookUrl: undefined,
    webhookSecretEnforced: false,
  });
  const status = await getTelegramWebhookInfo(token, expectedOrigin);
  return { ok: true, message: 'ยกเลิก Webhook เรียบร้อยแล้ว', status };
}

export async function answerTelegramCallbackQuery(
  botToken: string,
  callbackQueryId: string,
  text?: string
): Promise<boolean> {
  if (!botToken || !callbackQueryId) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        callback_query_id: callbackQueryId,
        text: text ? String(text).slice(0, 180) : undefined,
      }),
      signal: AbortSignal.timeout(5000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function sendChatAction(botToken: string, chatId: string) {
  try {
    await fetch(`https://api.telegram.org/bot${botToken}/sendChatAction`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, action: 'typing' }),
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    // non-fatal
  }
}

export function formatSuperMatchMenuMessage(): string {
  const stats = computeSuperMatchHistoryStats(loadSuperMatchHistory());
  return [
    `🏆 <b>แผงควบคุม ScorePulse Super Match CS</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `🎯 โหมดทำงาน: <b>Correct Score Value &amp; Dutching (วันละ 1 คู่)</b>`,
    `🛡️ กฎเหล็ก 3 ข้อ: Net Odds ≥ 2.75 • Prob ≥ 34.0% • EV ≥ +8.0%`,
    `📊 สถิติสะสม: <b>${stats.wins}W - ${stats.losses}L</b> (Win Rate <b>${stats.winRatePct.toFixed(1)}%</b> • ROI <b>${stats.roiPct >= 0 ? '+' : ''}${stats.roiPct.toFixed(1)}%</b>)`,
    ``,
    `กดปุ่มด้านล่างเพื่อค้นหา Super Match CS วันนี้ หรือตรวจผลย้อนหลังได้เลยครับ`,
  ].join('\n');
}

export function formatSuperMatchHelpMessage(): string {
  return [
    `❓ <b>วิธีใช้งาน ScorePulse Super Match CS</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `ระบบวิเคราะห์ฟุตบอล 6 ลีกหลักยุโรปอัตโนมัติ (Premier League, La Liga, Bundesliga, Serie A, Ligue 1, Champions League) ด้วยสูตร <b>Poisson + Dixon-Coles (0-0 ถึง 4-4)</b> คัดเหลือเพียงวันละ 1 คู่ที่ผ่านกฎเหล็กทั้ง 3 ข้อ พร้อมตารางแบ่งเงิน Dutching งบ 100 ฿`,
    ``,
    `🤖 <b>คำสั่งที่ใช้ได้:</b>`,
    `• /supermatch (หรือ /cs) — ค้นหา Super Match CS วันนี้`,
    `• /latest — ดูโพย Super Match CS ล่าสุดที่สแกนไว้`,
    `• /check — ตรวจผลบอลจริง 90 นาทีและอัปเดต Win/Loss &amp; ROI`,
    `• /stats — ดูสถิติย้อนหลัง Win/Loss และ ROI`,
    `• /menu — เปิดแผงควบคุมพร้อมปุ่มกดลัด`,
  ].join('\n');
}

async function sendSuperMatchScanToChat(botToken: string, chatId: string, forceRefresh = false) {
  await sendChatAction(botToken, chatId);
  await sendTelegramMessage(
    botToken,
    chatId,
    '⏳ กำลังดึงโปรแกรม 6 ลีกหลักวันนี้และคำนวณ Super Match CS (Poisson + Dixon-Coles)...'
  );
  try {
    const result = await runAutoSuperMatchCs({ sendTelegram: false, forceRefresh });
    await sendTelegramMessage(botToken, chatId, formatSuperMatchCsTelegramMessage(result), {
      inline_keyboard: [
        [
          { text: '🔄 สแกนลีกหลักใหม่', callback_data: 'cs_scan_refresh' },
          { text: '📊 สถิติ Win/Loss & ROI', callback_data: 'cs_stats' },
        ],
        [{ text: '🎛️ แผงควบคุม (/menu)', callback_data: 'cs_menu' }],
      ],
    });
  } catch (err: any) {
    await sendTelegramMessage(
      botToken,
      chatId,
      `⚠️ ไม่สามารถสแกน Super Match CS ได้ในขณะนี้: ${escapeTelegramHtml(err?.message || 'เกิดข้อผิดพลาดชั่วคราว')}`
    );
  }
}

async function sendLatestSuperMatchToChat(botToken: string, chatId: string) {
  const latest = loadLatestSuperMatchCs();
  if (!latest) {
    await sendTelegramMessage(
      botToken,
      chatId,
      'ℹ️ ยังไม่มีข้อมูล Super Match CS ประจำวันนี้ครับ กดปุ่มด้านล่างหรือพิมพ์ /supermatch เพื่อเริ่มค้นหาได้เลย',
      buildSuperMatchMenuKeyboard()
    );
    return;
  }
  await sendTelegramMessage(botToken, chatId, formatSuperMatchCsTelegramMessage(latest), {
    inline_keyboard: [
      [
        { text: '🔄 สแกนอัปเดตใหม่', callback_data: 'cs_scan_refresh' },
        { text: '✅ ตรวจผลบอล CS', callback_data: 'cs_check' },
      ],
      [{ text: '🎛️ แผงควบคุม (/menu)', callback_data: 'cs_menu' }],
    ],
  });
}

async function sendCheckResultsToChat(botToken: string, chatId: string) {
  await sendChatAction(botToken, chatId);
  const checked = await runAutoCheckSuperMatchResults({ sendTelegram: false });
  if (checked.newlySettledCount > 0) {
    for (const item of checked.newlySettled) {
      await sendTelegramMessage(
        botToken,
        chatId,
        formatSuperMatchResultTelegramMessage(item, checked.stats)
      );
    }
    return;
  }

  const msg =
    checked.checkedCount === 0
      ? `ℹ️ ไม่มีรายการ Super Match CS ที่รอผลแข่งขันอยู่ในขณะนี้ครับ\n\n${formatSuperMatchStatsTelegramMessage(checked.entries)}`
      : `⏳ ตรวจสอบแล้ว ${checked.checkedCount} คู่ที่รอผล — การแข่งขันยังไม่จบ 90 นาทีครับ\n\n${formatSuperMatchStatsTelegramMessage(checked.entries)}`;

  await sendTelegramMessage(botToken, chatId, msg, buildSuperMatchMenuKeyboard());
}

export interface HandleSuperMatchWebhookOptions {
  waitForCompletion?: boolean;
  dryRun?: boolean;
  onAnswerCallbackQuery?: (callbackQueryId: string, text?: string) => Promise<boolean> | boolean;
}

export interface HandleSuperMatchWebhookResult {
  handled: boolean;
  action: 'duplicate' | 'callback_query' | 'command' | 'ignored';
  sourceEvent?: 'message' | 'channel_post' | 'callback_query';
  callbackAnswered?: boolean;
}

export async function handleTelegramWebhookUpdate(
  update: any,
  options?: HandleSuperMatchWebhookOptions
): Promise<HandleSuperMatchWebhookResult> {
  if (!update || typeof update !== 'object') {
    return { handled: false, action: 'ignored' };
  }

  const tg = loadTelegramConfig();
  const dispatchAnswerCallback = async (callbackQueryId: string, text?: string): Promise<boolean> => {
    if (!callbackQueryId) return false;
    if (options?.onAnswerCallbackQuery) {
      return Boolean(await options.onAnswerCallbackQuery(callbackQueryId, text));
    }
    if (options?.dryRun) return true;
    if (!tg.botToken) return false;
    return answerTelegramCallbackQuery(tg.botToken, callbackQueryId, text);
  };

  if (isAndMarkUpdateProcessed(update.update_id)) {
    const dupCbId = update?.callback_query?.id ? String(update.callback_query.id) : '';
    const callbackAnswered = dupCbId ? await dispatchAnswerCallback(dupCbId) : false;
    return { handled: false, action: 'duplicate', ...(dupCbId ? { callbackAnswered } : {}) };
  }

  if (!tg.botToken && !options?.dryRun) {
    return { handled: false, action: 'ignored' };
  }

  const shouldAwait = Boolean(options?.waitForCompletion || process.env.VERCEL === '1');

  // 1. Handle Inline Keyboard callbacks (Super Match CS only)
  if (update?.callback_query) {
    const cq = update.callback_query;
    const cbId = cq?.id ? String(cq.id) : '';
    const cbChatId = String(cq?.message?.chat?.id || '');
    const cbData = String(cq?.data || '');
    const action = cbData.split(':')[0];

    const toastText =
      action === 'cs_scan' || action === 'cs_scan_refresh'
        ? 'กำลังค้นหา Super Match CS วันนี้...'
        : action === 'cs_latest'
        ? 'กำลังโหลดโพย CS ล่าสุด...'
        : action === 'cs_check'
        ? 'กำลังตรวจผลบอล 90 นาที...'
        : action === 'cs_stats'
        ? 'กำลังโหลดสถิติ Win/Loss & ROI...'
        : action === 'cs_menu'
        ? 'เปิดแผงควบคุม Super Match CS'
        : action === 'cs_help'
        ? 'วิธีใช้งาน Super Match CS'
        : 'รับคำสั่งเรียบร้อยแล้ว';

    const callbackAnswered = await dispatchAnswerCallback(cbId, toastText);
    if (!cbChatId || !cbData) {
      return { handled: false, action: 'ignored', sourceEvent: 'callback_query', callbackAnswered };
    }

    const knownActions = new Set([
      'cs_scan',
      'cs_scan_refresh',
      'cs_latest',
      'cs_check',
      'cs_stats',
      'cs_menu',
      'cs_help',
    ]);
    if (!knownActions.has(action)) {
      return { handled: false, action: 'ignored', sourceEvent: 'callback_query', callbackAnswered };
    }

    if (options?.dryRun) {
      return { handled: true, action: 'callback_query', sourceEvent: 'callback_query', callbackAnswered };
    }

    const runTask = async (fn: () => Promise<void>) => {
      const task = fn().catch((err) => console.error('[TelegramCSBot] Callback error:', err?.message || err));
      if (shouldAwait) await task;
      return { handled: true, action: 'callback_query' as const, sourceEvent: 'callback_query' as const, callbackAnswered };
    };

    if (action === 'cs_scan' || action === 'cs_scan_refresh') {
      return runTask(() => sendSuperMatchScanToChat(tg.botToken, cbChatId, action === 'cs_scan_refresh'));
    }
    if (action === 'cs_latest') {
      return runTask(() => sendLatestSuperMatchToChat(tg.botToken, cbChatId));
    }
    if (action === 'cs_check') {
      return runTask(() => sendCheckResultsToChat(tg.botToken, cbChatId));
    }
    if (action === 'cs_stats') {
      return runTask(async () => {
        await sendTelegramMessage(
          tg.botToken,
          cbChatId,
          formatSuperMatchStatsTelegramMessage(loadSuperMatchHistory()),
          buildSuperMatchMenuKeyboard()
        );
      });
    }
    if (action === 'cs_help') {
      return runTask(async () => {
        await sendTelegramMessage(tg.botToken, cbChatId, formatSuperMatchHelpMessage(), buildSuperMatchMenuKeyboard());
      });
    }
    return runTask(async () => {
      await sendTelegramMessage(tg.botToken, cbChatId, formatSuperMatchMenuMessage(), buildSuperMatchMenuKeyboard());
    });
  }

  // 2. Support BOTH message (DM/group) and channel_post (channels)
  const sourceEvent: 'message' | 'channel_post' | null = update?.channel_post
    ? 'channel_post'
    : update?.message
    ? 'message'
    : null;
  const msg = update?.channel_post || update?.message;
  if (!msg || !msg.chat?.id || !sourceEvent || msg.from?.is_bot) {
    return { handled: false, action: 'ignored' };
  }

  const chatId = String(msg.chat.id);
  if (typeof msg.text !== 'string') {
    return { handled: false, action: 'ignored', sourceEvent };
  }

  const parts = msg.text.trim().split(/\s+/);
  const cmd = (parts[0] || '').toLowerCase().split('@')[0];
  const arg1 = (parts[1] || '').toLowerCase();

  const supported = new Set(['/supermatch', '/cs', '/latest', '/check', '/stats', '/menu', '/start', '/help']);
  if (!supported.has(cmd)) {
    return { handled: false, action: 'ignored', sourceEvent };
  }

  if (options?.dryRun) {
    return { handled: true, action: 'command', sourceEvent };
  }

  const execCommand = async () => {
    if (cmd === '/supermatch' || cmd === '/cs') {
      await sendSuperMatchScanToChat(tg.botToken, chatId, arg1 === 'refresh' || arg1 === 'force');
    } else if (cmd === '/latest') {
      await sendLatestSuperMatchToChat(tg.botToken, chatId);
    } else if (cmd === '/check') {
      await sendCheckResultsToChat(tg.botToken, chatId);
    } else if (cmd === '/stats') {
      await sendTelegramMessage(
        tg.botToken,
        chatId,
        formatSuperMatchStatsTelegramMessage(loadSuperMatchHistory()),
        buildSuperMatchMenuKeyboard()
      );
    } else if (cmd === '/help') {
      await sendTelegramMessage(tg.botToken, chatId, formatSuperMatchHelpMessage(), buildSuperMatchMenuKeyboard());
    } else {
      await sendTelegramMessage(tg.botToken, chatId, formatSuperMatchMenuMessage(), buildSuperMatchMenuKeyboard());
    }
  };

  const task = execCommand().catch((err) => console.error('[TelegramCSBot] Command error:', err?.message || err));
  if (shouldAwait) await task;
  return { handled: true, action: 'command', sourceEvent };
}

let isPolling = false;
let conflictBackoffUntil = 0;

/**
 * Lightweight long-running server polling fallback (auto-yields when Webhook is connected).
 */
export async function pollTelegramSuperMatchTick(): Promise<void> {
  if (isPolling || Date.now() < conflictBackoffUntil) return;
  const tg = loadTelegramConfig();
  if (!tg.botToken) return;
  const st = loadWebhookState();
  if (st.webhookUrl) return;

  isPolling = true;
  try {
    const params = new URLSearchParams({
      limit: '30',
      timeout: '0',
      allowed_updates: JSON.stringify(['message', 'channel_post', 'callback_query']),
    });
    if (st.initialized && st.lastUpdateId > 0) {
      params.set('offset', String(st.lastUpdateId + 1));
    }

    const res = await fetch(`https://api.telegram.org/bot${tg.botToken}/getUpdates?${params.toString()}`, {
      signal: AbortSignal.timeout(7000),
    });
    if (res.status === 409) {
      conflictBackoffUntil = Date.now() + 60 * 1000;
      return;
    }
    if (!res.ok) return;
    const data: any = await res.json();
    if (!data?.ok || !Array.isArray(data.result)) return;

    const updates: any[] = data.result;
    if (!st.initialized) {
      const maxId = updates.reduce((acc, u) => Math.max(acc, Number(u?.update_id) || 0), 0);
      saveWebhookState({ ...st, initialized: true, lastUpdateId: maxId });
      return;
    }
    if (updates.length === 0) return;

    let maxSeen = st.lastUpdateId;
    for (const u of updates) {
      const uid = Number(u?.update_id) || 0;
      if (uid > maxSeen) maxSeen = uid;
      await handleTelegramWebhookUpdate(u);
    }
    if (maxSeen > st.lastUpdateId) {
      saveWebhookState({ ...loadWebhookState(), initialized: true, lastUpdateId: maxSeen });
    }
  } catch {
    // silent transient retry
  } finally {
    isPolling = false;
  }
}
