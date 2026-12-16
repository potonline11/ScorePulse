/**
 * ScorePulse xG — Telegram Group Photo Bot Listener for 1xBet TOTO Screenshots
 *
 * Allows users to drop 1–6 screenshots of the 1xBet TOTO app directly into their Telegram group
 * (or private bot chat). The bot:
 *   1. Batches album/multi-photo drops cleanly (3.2s debounce window)
 *   2. Downloads high-res images via Telegram Bot API
 *   3. Runs Gemini Vision OCR (silently ignoring non-1xBet photos so zero group spam!)
 *   4. Merges into the active Draw № coupon + enriches with live sharp DraftKings odds & 5-match form
 *   5. Replies immediately in Telegram with the complete optimized 14/15/12-match ticket (or missing pair list)
 *   6. Supports /toto (instant latest slip) and /toto_reset (start a fresh draw)
 */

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
  type TotoScreenshotInput,
} from './totoEngine.js';
import {
  TOTO_MODE_CONFIGS,
  optimizeTotoTicket,
  buildReducedSystemPlan,
  formatTotoTicketText,
  type TotoMode,
} from '../src/utils/totoMath.js';

export function buildTotoTelegramKeyboard(mode: TotoMode = 'TOTO_FOOTBALL_14') {
  return {
    inline_keyboard: [
      [
        { text: '📥 โหลดข้อมูลรอบต่อไป', callback_data: `toto_next:${mode}` },
        { text: '🔄 อัปเดตราคาสดรอบนี้', callback_data: `toto_now:${mode}` },
      ],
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
    const filePath = infoJson?.result?.file_path;
    if (!infoRes.ok || !infoJson?.ok || !filePath) {
      return null;
    }

    const fileRes = await fetch(`https://api.telegram.org/file/bot${botToken}/${filePath}`, {
      signal: AbortSignal.timeout(15000),
    });
    if (!fileRes.ok) return null;

    const arrayBuf = await fileRes.arrayBuffer();
    const base64 = Buffer.from(arrayBuf).toString('base64');
    const lowerPath = String(filePath).toLowerCase();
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
  chatId: string;
  botToken: string;
  items: Array<{ fileId: string; mimeType: string; caption?: string }>;
  timer: ReturnType<typeof setTimeout>;
}

const pendingBatches = new Map<string, PendingPhotoBatch>();

async function flushPhotoBatch(chatId: string): Promise<void> {
  const batch = pendingBatches.get(chatId);
  if (!batch) return;
  pendingBatches.delete(chatId);

  const { botToken, items } = batch;
  if (items.length === 0) return;

  try {
    await sendTelegramChatAction(botToken, chatId, 'typing');

    const downloaded: TotoScreenshotInput[] = [];
    for (const item of items.slice(0, 6)) {
      const img = await downloadTelegramFileAsBase64(botToken, item.fileId, item.mimeType);
      if (img) downloaded.push(img);
    }

    if (downloaded.length === 0) return;

    // Keep showing typing while Gemini Vision + live ESPN enrichment runs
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

    // Silently ignore non-1xBet photos (memes, personal pics, etc.) so the bot NEVER spams the group!
    if (!scanRes.isTotoScreenshot) {
      return;
    }

    const replyHtml = formatTelegramTotoScanReply(scanRes);
    if (!replyHtml) return;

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
    try {
      await sendTelegramMessage(
        botToken,
        chatId,
        `⚠️ บอทอ่านภาพคูปอง 1xBet ไม่สำเร็จชั่วคราว (${String(err?.message || 'เกิดข้อผิดพลาด').slice(0, 120)}) กรุณาลองส่งภาพใหม่อีกครั้งครับ`
      );
    } catch {
      // ignore reply error
    }
  }
}

function enqueuePhotoForChat(
  botToken: string,
  chatId: string,
  fileId: string,
  mimeType: string,
  caption?: string
): void {
  const existing = pendingBatches.get(chatId);
  if (existing) {
    clearTimeout(existing.timer);
    if (existing.items.length < 6) {
      existing.items.push({ fileId, mimeType, caption });
    }
    existing.timer = setTimeout(() => {
      flushPhotoBatch(chatId).catch((err) => console.error('[TelegramTotoBot] Flush error:', err));
    }, 3200);
    return;
  }

  const timer = setTimeout(() => {
    flushPhotoBatch(chatId).catch((err) => console.error('[TelegramTotoBot] Flush error:', err));
  }, 3200);

  pendingBatches.set(chatId, {
    chatId,
    botToken,
    items: [{ fileId, mimeType, caption }],
    timer,
  });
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

async function answerTelegramCallbackQuery(botToken: string, callbackQueryId: string, text: string): Promise<void> {
  try {
    await fetch(`https://api.telegram.org/bot${botToken}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callback_query_id: callbackQueryId, text }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // non-fatal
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

/**
 * Processes a single Telegram Update object (used by both live polling and /api/telegram/webhook).
 */
export async function handleTelegramWebhookUpdate(update: any): Promise<boolean> {
  const tg = loadTelegramConfig();
  if (!tg.botToken) return false;

  // Handle Inline Keyboard button taps ("📥 โหลดข้อมูลรอบต่อไป" / "🔄 อัปเดตราคาสดรอบนี้")
  if (update?.callback_query) {
    const cq = update.callback_query;
    const cbChatId = String(cq?.message?.chat?.id || '');
    const cbData = String(cq?.data || '');
    if (cbChatId && cbData) {
      const [action, rawMode] = cbData.split(':');
      const parsedMode: TotoMode | undefined =
        rawMode === 'TOTO_FOOTBALL_14' || rawMode === 'TOTO_15' || rawMode === 'FREE_TOTO_12'
          ? (rawMode as TotoMode)
          : undefined;
      if (action === 'toto_next') {
        await answerTelegramCallbackQuery(tg.botToken, String(cq.id), 'กำลังโหลดโพยรอบต่อไป...');
        sendNextDayTotoSlateToChat(tg.botToken, cbChatId, parsedMode).catch((err) =>
          console.error('[TelegramTotoBot] Callback next error:', err?.message || err)
        );
        return true;
      }
      if (action === 'toto_now') {
        await answerTelegramCallbackQuery(tg.botToken, String(cq.id), 'กำลังอัปเดตราคาสดรอบนี้...');
        sendCurrentTotoSlateToChat(tg.botToken, cbChatId, parsedMode).catch((err) =>
          console.error('[TelegramTotoBot] Callback refresh error:', err?.message || err)
        );
        return true;
      }
    }
    return false;
  }

  const msg = update?.message || update?.channel_post;
  if (!msg || !msg.chat?.id) return false;
  if (msg.from?.is_bot) return false;

  const incomingChatId = String(msg.chat.id);
  const configuredChatId = String(tg.chatId || '').trim();
  const isPrivateChat = msg.chat.type === 'private';

  // Only process messages from the configured group OR a direct private DM to the bot
  if (!isPrivateChat && configuredChatId && incomingChatId !== configuredChatId) {
    return false;
  }

  // 1. Photo message (compressed Telegram photo array -> pick largest resolution)
  if (Array.isArray(msg.photo) && msg.photo.length > 0) {
    const largest = msg.photo[msg.photo.length - 1];
    if (largest?.file_id) {
      enqueuePhotoForChat(tg.botToken, incomingChatId, String(largest.file_id), 'image/jpeg', msg.caption);
      return true;
    }
  }

  // 2. Uncompressed image sent as document/file
  if (msg.document?.file_id && String(msg.document?.mime_type || '').startsWith('image/')) {
    enqueuePhotoForChat(
      tg.botToken,
      incomingChatId,
      String(msg.document.file_id),
      String(msg.document.mime_type || 'image/jpeg'),
      msg.caption
    );
    return true;
  }

  // 3. Text commands (/toto, /next, /toto_next, /toto_reset)
  if (
    typeof msg.text === 'string' &&
    (msg.text.trim().startsWith('/toto') || msg.text.trim().startsWith('/next'))
  ) {
    handleTextCommand(tg.botToken, incomingChatId, msg.text).catch((err) =>
      console.error('[TelegramTotoBot] Command error:', err?.message || err)
    );
    return true;
  }

  return false;
}

let isPolling = false;
let conflictBackoffUntil = 0;

/**
 * Fast, lightweight Telegram getUpdates poller for the long-running Node server (runs every 4s).
 * Safely skips historical backlog on very first initialization so old photos are never re-scanned.
 */
export async function pollTelegramInboxTick(): Promise<void> {
  if (isPolling || Date.now() < conflictBackoffUntil) return;

  const tg = loadTelegramConfig();
  if (!tg.botToken || !tg.chatId) return;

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
      // Another instance or webhook is consuming updates -> back off 60s gracefully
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
