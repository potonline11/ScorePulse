/**
 * ScorePulse CS — Clean Express API Application (Super Match CS ONLY)
 *
 * Mounts ONLY the endpoints required for:
 *   - Auto Super Match CS daily scan & cron (`/api/cron/super-match`)
 *   - Auto Super Match CS 90-minute result checker & cron (`/api/cron/check-results`)
 *   - Super Match CS latest pick, Telegram dispatch, and Win/Loss & ROI History CRUD
 *   - Telegram Bot configuration, verification, group detection, and Two-Way Webhook (`/api/telegram/webhook`)
 */

import express, { NextFunction, Request, Response } from 'express';
import dotenv from 'dotenv';
import {
  IS_SERVERLESS,
  getBangkokServerTime,
  loadTelegramConfig,
  saveTelegramConfig,
  sanitizeTelegramToken,
  verifyTelegramBotToken,
  detectTelegramGroupChats,
  sendTelegramMessage,
  type TelegramConfigData,
} from './telegramCore.js';
import {
  runAutoSuperMatchCs,
  loadLatestSuperMatchCs,
  dispatchSuperMatchToTelegram,
  loadSuperMatchHistory,
  runAutoCheckSuperMatchResults,
  manualSettleSuperMatchHistoryEntry,
  deleteSuperMatchHistoryEntry,
} from './superMatchCsEngine.js';
import {
  handleTelegramWebhookUpdate,
  getTelegramWebhookInfo,
  setupTelegramWebhook,
  deleteTelegramWebhook,
  verifyTelegramWebhookSecret,
} from './telegramSuperMatchBot.js';
import { computeSuperMatchHistoryStats } from '../src/utils/superMatchCsMath.js';

try {
  dotenv.config();
} catch {
  // ignore dotenv errors in serverless environments
}

export function createApiApp() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get(['/api/health', '/api/index'], (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'ScorePulse Super Match CS API',
      isServerless: IS_SERVERLESS,
      bangkokNow: getBangkokServerTime().formattedTime,
    });
  });

  // --------------------------------------------------------------------------
  // 1. Daily Auto Super Match CS Cron & Manual Trigger (/api/cron/super-match)
  // --------------------------------------------------------------------------
  const handleSuperMatchCron = async (req: Request, res: Response) => {
    try {
      const cronSecret = process.env.CRON_SECRET;
      const isManualUiTrigger = req.headers['x-scorepulse-manual-trigger'] === '1';
      if (cronSecret && !isManualUiTrigger) {
        const authHeader = String(req.headers.authorization || '');
        if (authHeader !== `Bearer ${cronSecret}`) {
          return res.status(401).json({ ok: false, error: 'Unauthorized Vercel Cron request' });
        }
      }

      const dryRun =
        req.query?.dryRun === '1' ||
        req.query?.dryRun === 'true' ||
        req.body?.dryRun === true;

      const forceRefresh =
        req.query?.refresh === '1' ||
        req.query?.refresh === 'true' ||
        req.body?.forceRefresh === true ||
        !isManualUiTrigger;

      const explicitSendTelegram =
        req.query?.sendTelegram !== undefined
          ? req.query.sendTelegram === '1' || req.query.sendTelegram === 'true'
          : typeof req.body?.sendTelegram === 'boolean'
          ? req.body.sendTelegram
          : !isManualUiTrigger;

      const result = await runAutoSuperMatchCs({
        sendTelegram: explicitSendTelegram && !dryRun,
        dryRun,
        forceRefresh,
      });

      const entries = loadSuperMatchHistory();
      res.json({
        ok: true,
        result,
        history: entries,
        stats: computeSuperMatchHistoryStats(entries),
        bangkokTime: getBangkokServerTime().formattedTime,
      });
    } catch (err: any) {
      console.error('[SuperMatchCS Cron Error]:', err);
      res.status(500).json({
        ok: false,
        error: err?.message || 'ไม่สามารถค้นหาและคำนวณ Super Match CS ได้ในขณะนี้',
      });
    }
  };
  app.get('/api/cron/super-match', handleSuperMatchCron);
  app.post('/api/cron/super-match', handleSuperMatchCron);

  // --------------------------------------------------------------------------
  // 2. Daily Auto Result Checker Cron (/api/cron/check-results — 01:00 UTC / 08:00 ICT)
  // --------------------------------------------------------------------------
  const handleCheckResultsCron = async (req: Request, res: Response) => {
    try {
      const cronSecret = process.env.CRON_SECRET;
      const isManualUiTrigger =
        req.headers['x-scorepulse-manual-trigger'] === '1' ||
        req.headers['x-scorepulse-manual-check'] === '1';

      if (cronSecret && !isManualUiTrigger) {
        const authHeader = String(req.headers.authorization || '');
        if (authHeader !== `Bearer ${cronSecret}`) {
          return res.status(401).json({ ok: false, error: 'Unauthorized Vercel Cron request' });
        }
      }

      const dryRun =
        req.query?.dryRun === '1' ||
        req.query?.dryRun === 'true' ||
        req.body?.dryRun === true;
      const entryId = req.query?.entryId || req.body?.entryId;
      const sendTelegram =
        req.query?.sendTelegram !== undefined
          ? req.query.sendTelegram === '1' || req.query.sendTelegram === 'true'
          : typeof req.body?.sendTelegram === 'boolean'
          ? req.body.sendTelegram
          : !isManualUiTrigger;

      const summary = await runAutoCheckSuperMatchResults({
        entryId: entryId ? String(entryId) : undefined,
        dryRun,
        sendTelegram,
      });

      res.json({
        ...summary,
        bangkokTime: getBangkokServerTime().formattedTime,
      });
    } catch (err: any) {
      res.status(500).json({
        ok: false,
        error: err?.message || 'ตรวจผลบอล Super Match CS ไม่สำเร็จ',
      });
    }
  };
  app.get('/api/cron/check-results', handleCheckResultsCron);
  app.post('/api/cron/check-results', handleCheckResultsCron);
  app.post('/api/super-match/check-results', handleCheckResultsCron);

  // --------------------------------------------------------------------------
  // 3. Super Match CS Dashboard APIs (Latest, History, Manual Settle, Telegram Dispatch)
  // --------------------------------------------------------------------------
  app.get('/api/super-match/latest', (_req: Request, res: Response) => {
    try {
      const result = loadLatestSuperMatchCs();
      const entries = loadSuperMatchHistory();
      res.json({
        ok: true,
        result,
        history: entries,
        stats: computeSuperMatchHistoryStats(entries),
        bangkokTime: getBangkokServerTime().formattedTime,
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'โหลดข้อมูล Super Match CS ล่าสุดไม่สำเร็จ' });
    }
  });

  app.get('/api/super-match/history', (_req: Request, res: Response) => {
    try {
      const entries = loadSuperMatchHistory();
      res.json({
        ok: true,
        entries,
        stats: computeSuperMatchHistoryStats(entries),
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'โหลดสถิติย้อนหลัง Super Match CS ไม่สำเร็จ' });
    }
  });

  app.post('/api/super-match/history/:id/settle', (req: Request, res: Response) => {
    try {
      const id = String(req.params.id || '').trim();
      const homeGoals = Number(req.body?.homeGoals);
      const awayGoals = Number(req.body?.awayGoals);
      if (!id || !Number.isInteger(homeGoals) || !Number.isInteger(awayGoals) || homeGoals < 0 || awayGoals < 0) {
        return res.status(400).json({ ok: false, error: 'กรุณาระบุสกอร์จริงเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป' });
      }
      const updated = manualSettleSuperMatchHistoryEntry(id, homeGoals, awayGoals);
      if (!updated.entry) {
        return res.status(404).json({ ok: false, error: 'ไม่พบรายการ Super Match CS ที่ต้องการบันทึกผล' });
      }
      res.json({ ok: true, ...updated });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'บันทึกผลแข่งขันไม่สำเร็จ' });
    }
  });

  app.delete('/api/super-match/history/:id', (req: Request, res: Response) => {
    try {
      const id = String(req.params.id || '').trim();
      const removed = deleteSuperMatchHistoryEntry(id);
      if (!removed.deleted) {
        return res.status(404).json({ ok: false, error: 'ไม่พบรายการที่ต้องการลบ' });
      }
      res.json({ ok: true, ...removed });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'ลบรายการประวัติไม่สำเร็จ' });
    }
  });

  app.post('/api/super-match/send-telegram', async (req: Request, res: Response) => {
    try {
      const forceRefresh = req.body?.forceRefresh === true;
      let result = !forceRefresh ? loadLatestSuperMatchCs() : null;
      if (!result) {
        result = await runAutoSuperMatchCs({ sendTelegram: false, forceRefresh: true });
      }
      const dispatch = await dispatchSuperMatchToTelegram(result);
      if (!dispatch.sent) {
        return res.status(400).json({
          ok: false,
          error: dispatch.error || 'ไม่สามารถส่งข้อความเข้ากลุ่ม Telegram ได้',
        });
      }
      res.json({
        ok: true,
        result: loadLatestSuperMatchCs() || result,
        message:
          result.status === 'SUPER_MATCH_FOUND'
            ? 'ส่งโพย Super Match CS เข้ากลุ่ม Telegram เรียบร้อยแล้ว!'
            : result.status === 'SEARCH_UNAVAILABLE'
            ? 'ส่งแจ้งเตือนไม่พบข้อมูลโปรแกรมบอลจากแหล่งค้นหา (0 คู่) เข้ากลุ่ม Telegram เรียบร้อยแล้ว'
            : 'ส่งแจ้งเตือน NO SUPER MATCH TODAY (งดลงทุนรักษาทุน) เข้ากลุ่ม Telegram เรียบร้อยแล้ว!',
      });
    } catch (err: any) {
      res.status(500).json({
        ok: false,
        error: err?.message || 'ส่ง Super Match CS เข้า Telegram ไม่สำเร็จ',
      });
    }
  });

  // --------------------------------------------------------------------------
  // 4. Telegram Bot Configuration & Two-Way Webhook (Super Match CS ONLY)
  // --------------------------------------------------------------------------
  app.get('/api/telegram/config', (_req: Request, res: Response) => {
    try {
      res.json(loadTelegramConfig());
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'โหลดการตั้งค่า Telegram ไม่สำเร็จ' });
    }
  });

  app.post('/api/telegram/config', async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const current = loadTelegramConfig();
      const nextToken =
        typeof body.botToken === 'string' ? sanitizeTelegramToken(body.botToken) : current.botToken;
      let nextChatId = typeof body.chatId === 'string' ? body.chatId.trim() : current.chatId;

      const updated: TelegramConfigData = {
        ...current,
        enabled: body.enabled !== undefined ? Boolean(body.enabled) : current.enabled,
        botToken: nextToken,
        chatId: nextChatId,
        notifyTime: body.notifyTime || current.notifyTime || '16:00',
      };

      let tokenValid = false;
      let verificationError: string | undefined;

      if (nextToken) {
        const verification = await verifyTelegramBotToken(nextToken);
        if (verification.valid) {
          tokenValid = true;
          updated.verifiedBotName = verification.displayName;
          updated.verifiedBotUsername = verification.username;
          updated.lastError = undefined;
          if (updated.lastDispatchStatus === 'NO_TOKEN') {
            updated.lastDispatchStatus = 'PENDING';
          }
          const detected = await detectTelegramGroupChats(nextToken);
          if (detected.ok && detected.chats.length > 0) {
            updated.detectedChats = detected.chats;
            if (!nextChatId) {
              const preferred =
                detected.chats.find((c) => c.type === 'supergroup' || c.type === 'group') || detected.chats[0];
              if (preferred) updated.chatId = preferred.chatId;
            }
          }
        } else {
          verificationError = verification.error;
          updated.lastError = verification.error;
          updated.lastDispatchStatus = 'ERROR';
        }
      } else {
        updated.lastDispatchStatus = 'NO_TOKEN';
        updated.verifiedBotName = undefined;
        updated.verifiedBotUsername = undefined;
      }

      saveTelegramConfig(updated);
      res.json({
        success: true,
        tokenValid,
        verificationError,
        config: loadTelegramConfig(),
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'บันทึกการตั้งค่า Telegram ไม่สำเร็จ' });
    }
  });

  app.post('/api/telegram/verify', async (req: Request, res: Response) => {
    try {
      const current = loadTelegramConfig();
      const token = sanitizeTelegramToken(req.body?.botToken || current.botToken);
      const verification = await verifyTelegramBotToken(token);
      if (verification.valid) {
        saveTelegramConfig({
          ...current,
          botToken: token,
          verifiedBotName: verification.displayName,
          verifiedBotUsername: verification.username,
          lastError: undefined,
        });
      }
      res.status(verification.valid ? 200 : 400).json(verification);
    } catch (err: any) {
      res.status(500).json({ valid: false, error: err?.message || 'ตรวจสอบ Bot Token ไม่สำเร็จ' });
    }
  });

  app.post('/api/telegram/detect-chats', async (req: Request, res: Response) => {
    try {
      const current = loadTelegramConfig();
      const token = sanitizeTelegramToken(req.body?.botToken || current.botToken);
      const detected = await detectTelegramGroupChats(token);
      if (!detected.ok) return res.status(400).json(detected);
      const updated: TelegramConfigData = {
        ...current,
        botToken: token || current.botToken,
        detectedChats: detected.chats,
      };
      if (!updated.chatId && detected.chats.length > 0) {
        const preferred =
          detected.chats.find((c) => c.type === 'supergroup' || c.type === 'group') || detected.chats[0];
        if (preferred) updated.chatId = preferred.chatId;
      }
      saveTelegramConfig(updated);
      res.json({ ok: true, chats: detected.chats, selectedChatId: updated.chatId });
    } catch (err: any) {
      res.status(500).json({ ok: false, chats: [], error: err?.message || 'สแกนหากลุ่ม Telegram ไม่สำเร็จ' });
    }
  });

  app.post('/api/telegram/test', async (req: Request, res: Response) => {
    const current = loadTelegramConfig();
    const token = sanitizeTelegramToken(req.body?.botToken || current.botToken);
    let chatId = req.body?.chatId !== undefined ? String(req.body.chatId).trim() : current.chatId;
    try {
      if (!token) return res.status(400).json({ error: 'ไม่พบ Telegram Bot Token' });
      if (!chatId) return res.status(400).json({ error: 'ไม่พบ Chat ID ของกลุ่ม Telegram' });
      const bkk = getBangkokServerTime();
      const testHtml = [
        `🟢 <b>ScorePulse Super Match CS — ทดสอบเชื่อมต่อ Telegram สำเร็จ</b>`,
        `━━━━━━━━━━━━━━━━━━━━`,
        `⏰ เวลาไทย: <b>${bkk.fullBangkokString}</b>`,
        `🎯 โหมดการทำงาน: <b>Super Match CS (คัดเน้นวันละ 1 คู่)</b>`,
        `🤖 พิมพ์ <code>/supermatch</code>, <code>/check</code>, หรือ <code>/stats</code> ในห้องนี้ได้ทันทีครับ`,
      ].join('\n');
      const sendRes = await sendTelegramMessage(token, chatId, testHtml);
      if (sendRes.migratedChatId) chatId = sendRes.migratedChatId;
      saveTelegramConfig({ ...current, botToken: token, chatId, lastError: undefined });
      res.json({ success: true, chatId, message: 'ส่งข้อความทดสอบเข้ากลุ่ม Telegram สำเร็จแล้ว!' });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'ส่งข้อความทดสอบไม่สำเร็จ' });
    }
  });

  const resolveRequestPublicOrigin = (req: Request): string => {
    const envAppUrl = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (envAppUrl.startsWith('https://')) return envAppUrl;
    const vercelUrl = String(process.env.VERCEL_URL || '').trim();
    if (vercelUrl) return `https://${vercelUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
    const fwdProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
      .split(',')[0]
      .trim();
    const fwdHost = String(req.headers['x-forwarded-host'] || req.get('host') || '')
      .split(',')[0]
      .trim();
    return fwdHost ? `${fwdProto}://${fwdHost}` : '';
  };

  app.get('/api/telegram/webhook/status', async (req: Request, res: Response) => {
    try {
      const expectedOrigin =
        typeof req.query?.baseUrl === 'string' && req.query.baseUrl.trim()
          ? req.query.baseUrl.trim()
          : resolveRequestPublicOrigin(req);
      const status = await getTelegramWebhookInfo(undefined, expectedOrigin);
      res.json({ success: status.ok, ...status });
    } catch (err: any) {
      res.status(500).json({ success: false, ok: false, error: err?.message });
    }
  });

  app.post('/api/telegram/webhook/setup', async (req: Request, res: Response) => {
    try {
      const current = loadTelegramConfig();
      const rawToken = req.body?.botToken ? sanitizeTelegramToken(req.body.botToken) : current.botToken;
      if (!rawToken) {
        return res.status(400).json({ success: false, ok: false, message: 'กรุณากรอก Bot Token ก่อนเชื่อมต่อ Webhook' });
      }
      if (rawToken !== current.botToken) {
        saveTelegramConfig({ ...current, botToken: rawToken });
      }
      const baseUrl = String(req.body?.baseUrl || '').trim() || resolveRequestPublicOrigin(req);
      const result = await setupTelegramWebhook({
        botToken: rawToken,
        baseUrl,
        dropPendingUpdates: Boolean(req.body?.dropPendingUpdates),
      });
      res.status(result.ok ? 200 : 400).json({ success: result.ok, ...result });
    } catch (err: any) {
      res.status(500).json({ success: false, ok: false, message: err?.message || 'เชื่อมต่อ Webhook ไม่สำเร็จ' });
    }
  });

  const handleDeleteWebhook = async (req: Request, res: Response) => {
    try {
      const expectedOrigin = resolveRequestPublicOrigin(req);
      const result = await deleteTelegramWebhook(undefined, expectedOrigin);
      res.status(result.ok ? 200 : 400).json({ success: result.ok, ...result });
    } catch (err: any) {
      res.status(500).json({ success: false, ok: false, message: err?.message || 'ยกเลิก Webhook ไม่สำเร็จ' });
    }
  };
  app.delete('/api/telegram/webhook', handleDeleteWebhook);
  app.post('/api/telegram/webhook/delete', handleDeleteWebhook);

  const handleWebhookHealthGet = (_req: Request, res: Response) => {
    res.json({
      ok: true,
      mode: 'SUPER_MATCH_CS_ONLY',
      endpoint: '/api/telegram/webhook',
      bangkokTime: getBangkokServerTime().formattedTime,
    });
  };

  const handleWebhookPost = async (req: Request, res: Response) => {
    try {
      const secretCheck = verifyTelegramWebhookSecret(req.headers['x-telegram-bot-api-secret-token']);
      if (!secretCheck.ok) {
        return res.status(401).json({ ok: false, error: secretCheck.reason || 'Unauthorized webhook request' });
      }

      const result = await handleTelegramWebhookUpdate(req.body, {
        waitForCompletion: IS_SERVERLESS,
      });

      res.json({ ok: true, mode: 'SUPER_MATCH_CS_ONLY', ...result });
    } catch (err: any) {
      console.error('[TelegramCSWebhook Error]:', err);
      res.status(200).json({ ok: false, error: err?.message || 'Webhook processing error' });
    }
  };

  app.get('/api/telegram/webhook', handleWebhookHealthGet);
  app.post('/api/telegram/webhook', handleWebhookPost);
  app.get('/api/telegram-webhook', handleWebhookHealthGet);
  app.post('/api/telegram-webhook', handleWebhookPost);

  // Clean JSON 404 & Error handlers for /api/*
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ ok: false, error: 'API route not found' });
  });

  app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api')) {
      return res.status(500).json({ ok: false, error: err?.message || 'Internal Server Error' });
    }
    next(err);
  });

  return app;
}
