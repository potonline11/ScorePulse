/**
 * ScorePulse CS — Focused Telegram Core & Bangkok Time Utilities
 * Self-contained server module for `.telegram-config.json` persistence,
 * Bot Token verification, group detection, and Telegram Bot API messaging.
 */

import fs from 'fs';
import path from 'path';

export const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
export const RUNTIME_DATA_DIR = IS_SERVERLESS ? '/tmp' : process.cwd();

const TELEGRAM_CONFIG_FILE = path.join(RUNTIME_DATA_DIR, '.telegram-config.json');

export interface TelegramChatInfo {
  chatId: string;
  title: string;
  type: 'group' | 'supergroup' | 'channel' | 'private';
  lastMessageAtBkk?: string;
}

export interface TelegramConfigData {
  enabled: boolean;
  botToken: string;
  chatId: string;
  notifyTime: string;
  lastSentOperationalDate?: string;
  lastSentDate?: string;
  lastSentAt?: string;
  lastDispatchStatus?: 'SUCCESS' | 'ERROR' | 'PENDING' | 'NO_TOKEN';
  lastDispatchMessage?: string;
  lastError?: string;
  verifiedBotName?: string;
  verifiedBotUsername?: string;
  detectedChats?: TelegramChatInfo[];
}

export interface BangkokServerTime {
  dateKey: string;
  formattedTime: string;
  formattedDate: string;
  fullBangkokString: string;
}

const THAI_MONTHS_SHORT = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
];

export function getBangkokServerTime(referenceDate: Date = new Date()): BangkokServerTime {
  const bkk = new Date(referenceDate.getTime() + 7 * 60 * 60 * 1000);
  const year = bkk.getUTCFullYear();
  const month = bkk.getUTCMonth() + 1;
  const day = bkk.getUTCDate();
  const hours = String(bkk.getUTCHours()).padStart(2, '0');
  const minutes = String(bkk.getUTCMinutes()).padStart(2, '0');
  const seconds = String(bkk.getUTCSeconds()).padStart(2, '0');

  const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const formattedTime = `${hours}:${minutes}:${seconds}`;
  const formattedDate = `${day} ${THAI_MONTHS_SHORT[month - 1]} ${year + 543}`;
  const fullBangkokString = `${formattedDate} ${hours}:${minutes} น.`;

  return { dateKey, formattedTime, formattedDate, fullBangkokString };
}

export function sanitizeTelegramToken(raw?: string): string {
  return String(raw || '').trim().replace(/[\r\n\s]+/g, '');
}

export function loadTelegramConfig(): TelegramConfigData {
  const envToken = sanitizeTelegramToken(process.env.TELEGRAM_BOT_TOKEN);
  const envChatId = String(process.env.TELEGRAM_CHAT_ID || '').trim();

  let fileCfg: Partial<TelegramConfigData> = {};
  try {
    if (fs.existsSync(TELEGRAM_CONFIG_FILE)) {
      fileCfg = JSON.parse(fs.readFileSync(TELEGRAM_CONFIG_FILE, 'utf-8'));
    }
  } catch {
    fileCfg = {};
  }

  const botToken = sanitizeTelegramToken(fileCfg.botToken || envToken);
  const chatId = String(fileCfg.chatId || envChatId || '').trim();

  return {
    enabled: fileCfg.enabled !== undefined ? Boolean(fileCfg.enabled) : true,
    botToken,
    chatId,
    notifyTime: String(fileCfg.notifyTime || '16:00'),
    lastSentOperationalDate: fileCfg.lastSentOperationalDate,
    lastSentDate: fileCfg.lastSentDate,
    lastSentAt: fileCfg.lastSentAt,
    lastDispatchStatus: fileCfg.lastDispatchStatus || (botToken ? 'PENDING' : 'NO_TOKEN'),
    lastDispatchMessage: fileCfg.lastDispatchMessage,
    lastError: fileCfg.lastError,
    verifiedBotName: fileCfg.verifiedBotName,
    verifiedBotUsername: fileCfg.verifiedBotUsername,
    detectedChats: Array.isArray(fileCfg.detectedChats) ? fileCfg.detectedChats : [],
  };
}

export function saveTelegramConfig(config: TelegramConfigData): void {
  try {
    fs.writeFileSync(TELEGRAM_CONFIG_FILE, JSON.stringify(config, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[TelegramCore] Failed saving .telegram-config.json:', err);
  }
}

export async function verifyTelegramBotToken(token: string): Promise<{
  valid: boolean;
  displayName?: string;
  username?: string;
  error?: string;
}> {
  const clean = sanitizeTelegramToken(token);
  if (!clean) return { valid: false, error: 'กรุณากรอก Telegram Bot Token' };
  try {
    const res = await fetch(`https://api.telegram.org/bot${clean}/getMe`, {
      signal: AbortSignal.timeout(8000),
    });
    const data: any = await res.json();
    if (!res.ok || !data?.ok || !data?.result) {
      return { valid: false, error: data?.description || 'Bot Token ไม่ถูกต้อง' };
    }
    return {
      valid: true,
      displayName: data.result.first_name || 'ScorePulse CS Bot',
      username: data.result.username || '',
    };
  } catch (err: any) {
    return { valid: false, error: err?.message || 'เชื่อมต่อ Telegram API ไม่สำเร็จ' };
  }
}

export async function detectTelegramGroupChats(token: string): Promise<{
  ok: boolean;
  chats: TelegramChatInfo[];
  error?: string;
}> {
  const clean = sanitizeTelegramToken(token);
  if (!clean) return { ok: false, chats: [], error: 'ไม่พบ Telegram Bot Token' };
  try {
    const res = await fetch(`https://api.telegram.org/bot${clean}/getUpdates?limit=50`, {
      signal: AbortSignal.timeout(8000),
    });
    const data: any = await res.json();
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        chats: [],
        error:
          res.status === 409
            ? 'บอทกำลังเชื่อมต่อ Webhook อยู่ กรุณากรอก Chat ID ด้วยตนเองหรือส่งข้อความเข้ากลุ่ม'
            : data?.description || 'ไม่สามารถดึงรายการกลุ่มจาก Telegram ได้',
      };
    }

    const byId = new Map<string, TelegramChatInfo>();
    for (const u of data.result || []) {
      const msg = u?.message || u?.channel_post || u?.my_chat_member;
      const chat = msg?.chat;
      if (!chat?.id) continue;
      const cid = String(chat.id);
      const title = String(chat.title || chat.username || chat.first_name || cid);
      const type = (chat.type || 'private') as TelegramChatInfo['type'];
      const ts = msg?.date ? getBangkokServerTime(new Date(msg.date * 1000)).fullBangkokString : undefined;
      byId.set(cid, { chatId: cid, title, type, lastMessageAtBkk: ts });
    }
    return { ok: true, chats: Array.from(byId.values()) };
  } catch (err: any) {
    return { ok: false, chats: [], error: err?.message || 'ดึงรายการกลุ่ม Telegram ไม่สำเร็จ' };
  }
}

export async function sendTelegramMessage(
  botToken: string,
  chatId: string,
  htmlText: string,
  replyMarkup?: any
): Promise<{ ok: boolean; messageId?: number; migratedChatId?: string }> {
  const cleanToken = sanitizeTelegramToken(botToken);
  const cleanChatId = String(chatId || '').trim();
  if (!cleanToken || !cleanChatId) {
    throw new Error('ไม่พบ Bot Token หรือ Chat ID สำหรับส่งข้อความ Telegram');
  }

  const sendOnce = async (targetChatId: string) => {
    const payload: Record<string, any> = {
      chat_id: targetChatId,
      text: htmlText,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    };
    if (replyMarkup) {
      payload.reply_markup = replyMarkup;
    }
    const res = await fetch(`https://api.telegram.org/bot${cleanToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12000),
    });
    return { res, data: (await res.json()) as any };
  };

  const first = await sendOnce(cleanChatId);
  if (first.res.ok && first.data?.ok) {
    return { ok: true, messageId: first.data?.result?.message_id };
  }

  // Handle group -> supergroup automatic chat_id migration
  const migratedId = first.data?.parameters?.migrate_to_chat_id;
  if (migratedId) {
    const second = await sendOnce(String(migratedId));
    if (second.res.ok && second.data?.ok) {
      return {
        ok: true,
        messageId: second.data?.result?.message_id,
        migratedChatId: String(migratedId),
      };
    }
  }

  throw new Error(first.data?.description || `Telegram sendMessage failed (HTTP ${first.res.status})`);
}
