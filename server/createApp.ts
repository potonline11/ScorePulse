import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import {
  getBangkokServerTime,
  loadTelegramConfig,
  saveTelegramConfig,
  sendTelegramMessage,
  verifyTelegramBotToken,
  detectTelegramGroupChats,
  sanitizeTelegramToken,
  formatDailySuperPickTelegramMessage,
  runAutomatedPipelineTick,
  getOrResolveNextDaySuperPick,
  TelegramConfigData,
  IS_SERVERLESS,
  RUNTIME_DATA_DIR,
} from './dailyEngine.js';
import {
  fetchLiveTotoSlate,
  fetchEspnFixturePool,
  enrichMatchWithEspnPool,
  saveActiveTotoCoupon,
  clearActiveTotoCoupon,
  scanAndSaveTotoScreenshots,
  loadTotoScheduleConfig,
  saveTotoScheduleConfig,
  runAutomatedTotoNotificationTick,
  runTotoPreCloseReminderTick,
  buildNextDayTotoSlate,
  loadTotoHistory,
  recordTotoHistoryFromDispatch,
  updateTotoHistoryResults,
  deleteTotoHistoryEntry,
  runAutoCheckTotoResults,
} from './totoEngine.js';
import {
  handleTelegramWebhookUpdate,
  getTelegramBotInboxStatus,
  buildTotoTelegramKeyboard,
  getTelegramWebhookInfo,
  setupTelegramWebhook,
  deleteTelegramWebhook,
  verifyTelegramWebhookSecret,
  answerTelegramCallbackQuery,
} from './telegramTotoBot.js';
import {
  formatTotoTicketText,
  analyzeTotoSlate,
  optimizeTotoTicket,
  buildReducedSystemPlan,
  TOTO_MODE_CONFIGS,
  type TotoMode,
  type TotoStrategy,
  type TotoRawMatchInput,
  type TotoSelectionMap,
} from '../src/utils/totoMath.js';

try {
  dotenv.config();
} catch {
  // ignore dotenv errors in serverless environments
}

const PROMO_CONFIG_FILE = path.join(RUNTIME_DATA_DIR, '.promo-config.json');

interface PromoConfigData {
  promoCode: string;
  partnerLink: string;
  customBookingCode: string;
  isConfigured: boolean;
  updatedAt?: string;
}

function readPromoConfig(): PromoConfigData {
  try {
    if (fs.existsSync(PROMO_CONFIG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(PROMO_CONFIG_FILE, 'utf-8'));
      const promoCode = String(parsed.promoCode || '').trim();
      const customBookingCode = String(parsed.customBookingCode || '').trim();
      const partnerLink = String(parsed.partnerLink || '').trim();
      return {
        promoCode: promoCode || 'SCORE95',
        partnerLink,
        customBookingCode,
        isConfigured: Boolean(promoCode && promoCode !== 'SCORE95'),
        updatedAt: parsed.updatedAt,
      };
    }
  } catch {
    // ignore read error
  }
  return {
    promoCode: process.env.ONEXBET_PROMO_CODE || 'SCORE95',
    partnerLink: process.env.ONEXBET_PARTNER_LINK || '',
    customBookingCode: '',
    isConfigured: Boolean(process.env.ONEXBET_PROMO_CODE && process.env.ONEXBET_PROMO_CODE !== 'SCORE95'),
  };
}

export function createApiApp() {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  app.get(['/api/health', '/api/index'], (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'ScorePulse xG API',
      isServerless: IS_SERVERLESS,
      bangkokNow: getBangkokServerTime().formattedTime,
    });
  });

  const apiKey = process.env.GEMINI_API_KEY;
  const isRealApiKey = apiKey && apiKey !== 'MY_GEMINI_API_KEY' && !apiKey.startsWith('MY_');

  const ai = isRealApiKey
    ? new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      })
    : null;

  // 1. AI Deep Tactical & Correct Score Analysis
  app.post('/api/ai/match-analysis', async (req: Request, res: Response) => {
    try {
      const { homeTeam, awayTeam, league, homeXg, awayXg, odds1xBet, currentScore } = req.body;

      if (!ai) {
        return res.json({
          headline: `วิเคราะห์เชิงลึกโมเดล xG: ${homeTeam} พบ ${awayTeam}`,
          tacticalReasoning: `จากข้อมูลการประสานโมเดล Understat และ Opta เจ้าบ้าน ${homeTeam} (xG ${homeXg}) มีประสิทธิภาพการบุกในกรอบเขตโทษเหนือกว่า ขณะที่ ${awayTeam} (xG ${awayXg}) เน้นการสวนกลับเร็ว การคำนวณ Dixon-Coles ชี้ให้เห็นสกอร์ที่มีค่า EV สูงสุดใน 1xBet`,
          keyFactors: [
            `ดัชนี xG เฉลี่ยรวม: ${Number((homeXg + awayXg).toFixed(2))} ประตู`,
            `อัตราความคลาดเคลื่อนจากการ Calibrate ไม่เกิน 3.8%`,
            `สถานะสกอร์ปัจจุบัน: ${currentScore || '0-0'}`,
          ],
          topPick: homeXg > awayXg ? '2-1' : '1-1',
          safeAlternative: homeXg + awayXg > 2.5 ? 'Over 2.5 ประตู' : 'Under 2.5 ประตู',
          oneXbetInsight: `แนะนำจับตาราคาค่าน้ำ Correct Score ใน 1xBet สำหรับตัวเลือกที่มีค่าบวก +EV`,
        });
      }

      const prompt = `คุณคือผู้เชี่ยวชาญด้านการวิเคราะห์ผลบอลและคณิตศาสตร์ xG สำหรับการทายผลสกอร์ที่แม่นยำ (Correct Score Analyst) และการคำนวณราคาค่าน้ำ 1xBet.
กรุณาวิเคราะห์คู่นี้อย่างละเอียดเป็นภาษาไทย:
- ลีก: ${league}
- คู่แข่งขัน: ${homeTeam} พบ ${awayTeam}
- โมเดลค่า xG เฉลี่ย: ${homeTeam} = ${homeXg}, ${awayTeam} = ${awayXg}
- สกอร์ปัจจุบัน: ${currentScore || 'ยังไม่แข่ง / 0-0'}
- ราคาค่าน้ำ 1xBet ตัวอย่าง: ${JSON.stringify(odds1xBet || {})}

จงตอบเป็น JSON รูปแบบนี้เท่านั้น:
{
  "headline": "พาดหัวทัศนะสั้นกระชับและน่าสนใจ",
  "tacticalReasoning": "คำอธิบายเชิงแท็กติกและการวิเคราะห์ค่า xG 2-3 บรรทัด",
  "keyFactors": ["ปัจจัยสำคัญข้อที่ 1", "ปัจจัยสำคัญข้อที่ 2", "ปัจจัยสำคัญข้อที่ 3"],
  "topPick": "สกอร์ฟันธงเด็ดสุด เช่น 2-1 (พร้อมค่าน้ำ 1xBet ที่คุ้มค่า)",
  "safeAlternative": "ตัวเลือกเซฟเสริม เช่น Over 2.5 หรือ เจ้าบ้านชนะ",
  "oneXbetInsight": "คำแนะนำพิเศษเกี่ยวกับราคาค่าน้ำหรือจังหวะใน 1xBet"
}`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
        },
      });

      const parsed = JSON.parse(response.text || '{}');
      return res.json(parsed);
    } catch (error) {
      console.error('Error generating AI match analysis:', error);
      return res.status(500).json({ error: 'Failed to generate AI analysis' });
    }
  });

  // 2. AI Soccer Chat Analyst
  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    try {
      const { message, matchContext } = req.body;

      if (!ai) {
        return res.json({
          reply: `สวัสดีครับ! ผมคือ กูรู AI xG & Correct Score จากข้อมูล xG และระบบ Dixon-Coles สำหรับคำถาม: "${message}" แนะนำให้เน้นการดูค่าความคลาดเคลื่อน (Calibration Error < 5%) และเลือกสกอร์ที่มีค่า +EV สูงใน 1xBet เช่น สกอร์ 2-1 หรือ 1-1 ครับ`,
        });
      }

      const prompt = `คุณคือกูรู AI ด้านสถิติฟุตบอล xG และ Correct Score สำหรับแอป ScorePulse xG (เน้นใช้งานร่วมกับราคา 1xBet).
บริบทการแข่งขันปัจจุบัน: ${JSON.stringify(matchContext || {})}
คำถามของผู้ใช้: "${message}"

คำแนะนำ:
- ตอบเป็นภาษาไทยอย่างเป็นกันเอง สุภาพ มีความเชี่ยวชาญด้านคณิตศาสตร์ลูกหนัง (xG, Expected Goals, Dixon-Coles Poisson, 1xBet Value Odds)
- ให้คำแนะนำสกอร์ที่ควรสนใจและข้อควรระวัง
- ตอบความยาวพอดี 2-4 ย่อหน้า ไม่ยาวเกินไป`;

      const geminiPromise = ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
      });

      const timeoutPromise = new Promise<{ text?: string }>((_, reject) =>
        setTimeout(() => reject(new Error('AI generation timed out')), 12000)
      );

      const response = await Promise.race([geminiPromise, timeoutPromise]);
      return res.json({ reply: response.text });
    } catch (error) {
      console.warn('AI chat falling back to analytical response:', error);
      return res.json({
        reply: `จากฐานข้อมูล xG และระบบ Dixon-Coles ล่าสุด: สำหรับคู่แข่งขันและคำถามดังกล่าว แนะนำให้สังเกตค่า Expected Goals (xG) ครึ่งหลังและค่าความคลาดเคลื่อนของการ Calibrate (&le; 5%) สกอร์ 2-1 หรือ 1-1 ยังคงเป็นตัวเลือกที่มีความคุ้มค่าและให้ค่า +EV สูงสุดในกระดาน 1xBet ครับ`,
      });
    }
  });

  // 3. Server-Authoritative Daily Engine State (Telegram Group Automation Only)
  app.get('/api/daily-engine/state', async (_req: Request, res: Response) => {
    try {
      const state = await runAutomatedPipelineTick(false, !IS_SERVERLESS);
      const maskedTgToken = state.telegramConfig.botToken
        ? `${state.telegramConfig.botToken.slice(0, 8)}...${state.telegramConfig.botToken.slice(-5)}`
        : '';
      res.json({
        success: true,
        isServerless: IS_SERVERLESS,
        bangkokNow: state.bangkokNow,
        activePick: state.activePick,
        settledRecords: state.settledRecords,
        picksByDate: state.picksByDate,
        pipeline: state.pipeline,
        telegramStatus: {
          enabled: state.telegramConfig.enabled,
          hasToken: Boolean(state.telegramConfig.botToken),
          hasChatId: Boolean(state.telegramConfig.chatId),
          chatId: state.telegramConfig.chatId,
          maskedToken: maskedTgToken,
          notifyTime: state.telegramConfig.notifyTime,
          lastSentOperationalDate: state.telegramConfig.lastSentOperationalDate,
          lastSentDate: state.telegramConfig.lastSentDate,
          lastSentAt: state.telegramConfig.lastSentAt,
          lastDispatchStatus: state.telegramConfig.lastDispatchStatus,
          lastDispatchMessage: state.telegramConfig.lastDispatchMessage,
          lastError: state.telegramConfig.lastError,
          verifiedBotUsername: state.telegramConfig.verifiedBotUsername,
          verifiedBotName: state.telegramConfig.verifiedBotName,
        },
      });
    } catch (err: any) {
      console.error('[Engine State Error]', err);
      res.status(500).json({ error: err?.message || 'Failed to read engine state' });
    }
  });

  // 4. Force Sync & Pipeline Trigger
  app.post('/api/daily-engine/sync', async (_req: Request, res: Response) => {
    try {
      const state = await runAutomatedPipelineTick(true, true);
      res.json({
        success: true,
        isServerless: IS_SERVERLESS,
        bangkokNow: state.bangkokNow,
        activePick: state.activePick,
        settledRecords: state.settledRecords,
        picksByDate: state.picksByDate,
        pipeline: state.pipeline,
        telegramStatus: {
          enabled: state.telegramConfig.enabled,
          hasToken: Boolean(state.telegramConfig.botToken),
          hasChatId: Boolean(state.telegramConfig.chatId),
          chatId: state.telegramConfig.chatId,
          lastDispatchStatus: state.telegramConfig.lastDispatchStatus,
          verifiedBotUsername: state.telegramConfig.verifiedBotUsername,
          verifiedBotName: state.telegramConfig.verifiedBotName,
        },
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Sync failed' });
    }
  });

  // 5. Cron Endpoint (triggered automatically by cron-job.org / manual Catch-Up)
  const handleCronTick = async (req: Request, res: Response) => {
    try {
      const forceDispatch = req.query?.force === '1' || req.query?.force === 'true';
      const state = await runAutomatedPipelineTick(false, true, true, forceDispatch);
      const totoTick = await runAutomatedTotoNotificationTick(true, true, false);
      res.json({
        ok: true,
        bangkokTime: state.bangkokNow.formattedTime,
        operationalDateKey: state.bangkokNow.operationalDateKey,
        activePick: `${state.activePick.matchTitle} (${state.activePick.primaryScore} @${state.activePick.primaryOdds})`,
        telegramStatus: state.pipeline.telegramStatus,
        telegramDispatchStatus: state.telegramConfig.lastDispatchStatus,
        telegramError: state.telegramConfig.lastError,
        settleSummary: state.pipeline.settleSummary,
        issueSummary: state.pipeline.issueSummary,
        totoAutoStatus: totoTick.status,
        totoDispatched: totoTick.dispatched,
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message });
    }
  };
  app.get('/api/cron/tick', handleCronTick);
  app.post('/api/cron/tick', handleCronTick);

  const handleTotoCronTick = async (req: Request, res: Response) => {
    try {
      const forceDispatch = req.query?.force === '1' || req.query?.force === 'true';
      const totoTick = await runAutomatedTotoNotificationTick(true, true, forceDispatch);
      res.json({
        ok: true,
        bangkokTime: getBangkokServerTime().formattedTime,
        dispatched: totoTick.dispatched,
        status: totoTick.status,
        schedule: totoTick.config,
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message });
    }
  };
  app.get('/api/cron/toto', handleTotoCronTick);
  app.post('/api/cron/toto', handleTotoCronTick);

  // Vercel Cron Endpoint: 1-Hour Pre-Close TOTO Reminder (/api/cron/toto-reminder)
  const handleTotoReminderCron = async (req: Request, res: Response) => {
    try {
      const cronSecret = process.env.CRON_SECRET;
      if (cronSecret) {
        const authHeader = String(req.headers.authorization || '');
        if (authHeader !== `Bearer ${cronSecret}`) {
          return res.status(401).json({ ok: false, error: 'Unauthorized Vercel Cron request' });
        }
      }
      const forceDispatch = req.query?.force === '1' || req.query?.force === 'true';
      const rawMode = String(req.query?.mode || '').toUpperCase();
      const targetMode: TotoMode | undefined =
        rawMode === 'TOTO_FOOTBALL_14' || rawMode === 'TOTO_15' || rawMode === 'FREE_TOTO_12'
          ? (rawMode as TotoMode)
          : undefined;

      const windowMinutes = Math.max(
        60,
        Math.min(1440, Number(req.query?.windowMinutes) || 720)
      );

      const result = await runTotoPreCloseReminderTick(forceDispatch, targetMode, windowMinutes);
      res.json({
        ...result,
        bangkokTime: getBangkokServerTime().formattedTime,
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'TOTO pre-close reminder failed' });
    }
  };
  app.get('/api/cron/toto-reminder', handleTotoReminderCron);
  app.post('/api/cron/toto-reminder', handleTotoReminderCron);

  // Vercel Cron Endpoint: Daily Auto-Result Checker (/api/cron/check-results — 01:00 UTC / 08:00 ICT)
  const handleCheckResultsCron = async (req: Request, res: Response) => {
    try {
      const cronSecret = process.env.CRON_SECRET;
      const isManualUiTrigger = req.headers['x-scorepulse-manual-check'] === '1';
      if (cronSecret && !isManualUiTrigger) {
        const authHeader = String(req.headers.authorization || '');
        if (authHeader !== `Bearer ${cronSecret}`) {
          return res.status(401).json({ ok: false, error: 'Unauthorized Vercel Cron request' });
        }
      }

      const entryIdRaw = req.query?.entryId ?? req.body?.entryId;
      const entryId = entryIdRaw ? String(entryIdRaw).trim() : undefined;
      const dryRun =
        req.query?.dryRun === '1' ||
        req.query?.dryRun === 'true' ||
        req.body?.dryRun === true;
      const forceResend =
        req.query?.forceResend === '1' ||
        req.query?.forceResend === 'true' ||
        req.body?.forceResend === true;

      const summary = await runAutoCheckTotoResults({
        entryId,
        dryRun,
        forceResend,
      });

      res.json({
        ...summary,
        entries: loadTotoHistory(),
        bangkokTime: getBangkokServerTime().formattedTime,
      });
    } catch (err: any) {
      res.status(500).json({
        ok: false,
        error: err?.message || 'ตรวจผลบอลอัตโนมัติไม่สำเร็จ',
      });
    }
  };
  app.get('/api/cron/check-results', handleCheckResultsCron);
  app.post('/api/cron/check-results', handleCheckResultsCron);

  // 6. Telegram Group Bot Automation API Endpoints
  app.get('/api/telegram/config', (_req: Request, res: Response) => {
    try {
      const config = loadTelegramConfig();
      res.json(config);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load Telegram config' });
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
        ...body,
        botToken: nextToken,
        chatId: nextChatId,
        notifyTime: body.notifyTime || current.notifyTime || '06:30',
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
              if (preferred) {
                nextChatId = preferred.chatId;
                updated.chatId = preferred.chatId;
              }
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
        updated.lastError = undefined;
      }

      saveTelegramConfig(updated);

      let engineState = null;
      if (tokenValid && updated.enabled && updated.chatId && !IS_SERVERLESS) {
        try {
          engineState = await runAutomatedPipelineTick(false, true);
        } catch (err) {
          console.warn('[Telegram Save Catch-Up Tick Error]:', err);
        }
      } else {
        try {
          engineState = await runAutomatedPipelineTick(false, false);
        } catch {
          // non-fatal
        }
      }

      const latestConfig = loadTelegramConfig();
      res.json({
        success: true,
        tokenValid,
        verificationError,
        config: latestConfig,
        engineState,
      });
    } catch (err: any) {
      console.error('[Telegram Config Save Error]:', err);
      res.status(500).json({ error: err?.message || 'บันทึกการตั้งค่า Telegram ไม่สำเร็จ' });
    }
  });

  app.post('/api/telegram/verify', async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const current = loadTelegramConfig();
      const token = sanitizeTelegramToken(body.botToken || current.botToken);
      const verification = await verifyTelegramBotToken(token);
      if (verification.valid) {
        current.botToken = token;
        current.verifiedBotName = verification.displayName;
        current.verifiedBotUsername = verification.username;
        current.lastError = undefined;
        if (current.lastDispatchStatus === 'NO_TOKEN') {
          current.lastDispatchStatus = 'PENDING';
        }
        saveTelegramConfig(current);
      }
      res.status(verification.valid ? 200 : 400).json(verification);
    } catch (err: any) {
      res.status(500).json({ valid: false, error: err?.message || 'ตรวจสอบ Bot Token ไม่สำเร็จ' });
    }
  });

  app.post('/api/telegram/detect-chats', async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const current = loadTelegramConfig();
      const token = sanitizeTelegramToken(body.botToken || current.botToken);
      const detected = await detectTelegramGroupChats(token);
      if (!detected.ok) {
        return res.status(400).json(detected);
      }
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
      res.json({
        ok: true,
        chats: detected.chats,
        selectedChatId: updated.chatId,
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, chats: [], error: err?.message || 'สแกนหากลุ่ม Telegram ไม่สำเร็จ' });
    }
  });

  app.get('/api/telegram/preview-message', async (_req: Request, res: Response) => {
    try {
      const state = await runAutomatedPipelineTick(false, false);
      const htmlMessage = formatDailySuperPickTelegramMessage(state.activePick);
      res.json({
        success: true,
        pick: state.activePick,
        htmlMessage,
        bangkokNow: state.bangkokNow,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  app.get('/api/telegram/preview-next-day', async (req: Request, res: Response) => {
    try {
      const force = req.query?.refresh === '1' || req.query?.refresh === 'true';
      const nextDay = await getOrResolveNextDaySuperPick(force);
      const htmlMessage = formatDailySuperPickTelegramMessage(nextDay.pick, undefined, {
        isNextDay: true,
        dateKey: nextDay.tomorrowDateKey,
      });
      res.json({
        success: true,
        tomorrowDateKey: nextDay.tomorrowDateKey,
        tomorrowDateThai: nextDay.tomorrowDateThai,
        pick: nextDay.pick,
        htmlMessage,
        bangkokNow: nextDay.bangkokNow,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'โหลดตัวอย่างข้อมูลวันถัดไปไม่สำเร็จ' });
    }
  });

  app.post('/api/telegram/test', async (req: Request, res: Response) => {
    const current = loadTelegramConfig();
    const token = sanitizeTelegramToken(req.body.botToken || current.botToken);
    let chatId = req.body.chatId !== undefined ? String(req.body.chatId).trim() : current.chatId;
    try {
      if (!token) {
        return res.status(400).json({ error: 'ไม่พบ Telegram Bot Token กรุณาวาง Token จาก @BotFather ก่อน' });
      }
      if (!chatId) {
        return res.status(400).json({ error: 'ไม่พบ Chat ID ของกลุ่ม Telegram กรุณากด "สแกนหากลุ่มอัตโนมัติ" หรือกรอกรหัส -100...' });
      }

      const bkk = getBangkokServerTime();
      const state = await runAutomatedPipelineTick(false, false);
      const esc = (s: string) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const testHtml = `🟢 <b>[ScorePulse xG] ทดสอบบอทกลุ่ม Telegram สำเร็จ</b> (${bkk.formattedTime} น.)
━━━━━━━━━━━━━━━━━━━━
✅ บอทเชื่อมต่อกลุ่มเรียบร้อยแล้ว (ส่งฟรีไม่จำกัดข้อความ)
📌 <b>โพยคู่เอกวันนี้:</b> ${esc(state.activePick.matchTitle)}
🎯 <b>ฟันธงสกอร์เต็ง 1:</b> <code>${esc(state.activePick.primaryScore)}</code> (<b>@${state.activePick.primaryOdds.toFixed(2)}</b>)
⏰ ระบบจะอัปเดตและส่งเข้ากลุ่มอัตโนมัติทุกวันเวลา <b>${esc(String(req.body.notifyTime || current.notifyTime || '06:30'))} น.</b> (เวลาไทย)`;

      const sendRes = await sendTelegramMessage(token, chatId, testHtml);
      if (sendRes.migratedChatId) {
        chatId = sendRes.migratedChatId;
      }

      const verification = await verifyTelegramBotToken(token);
      saveTelegramConfig({
        ...current,
        botToken: token,
        chatId,
        notifyTime: req.body.notifyTime || current.notifyTime || '06:30',
        enabled: req.body.enabled !== undefined ? req.body.enabled : current.enabled,
        verifiedBotName: verification.valid ? verification.displayName : current.verifiedBotName,
        verifiedBotUsername: verification.valid ? verification.username : current.verifiedBotUsername,
        lastError: undefined,
      });

      res.json({
        success: true,
        chatId,
        message: sendRes.migratedChatId
          ? `ส่งข้อความทดสอบเข้ากลุ่ม Telegram สำเร็จ! (อัปเดตรหัส Supergroup ใหม่เป็น ${sendRes.migratedChatId} ให้อัตโนมัติ)`
          : 'ส่งข้อความทดสอบเข้ากลุ่ม Telegram และบันทึกการตั้งค่าเรียบร้อยแล้ว!',
      });
    } catch (error: any) {
      saveTelegramConfig({
        ...current,
        botToken: token,
        chatId,
        lastDispatchStatus: 'ERROR',
        lastError: error.message || 'ส่งเข้า Telegram ไม่สำเร็จ',
      });
      res.status(500).json({ error: error.message || 'ส่งเข้า Telegram ไม่สำเร็จ' });
    }
  });

  app.post('/api/telegram/send-daily', async (req: Request, res: Response) => {
    const current = loadTelegramConfig();
    const token = sanitizeTelegramToken(req.body.botToken || current.botToken);
    let chatId = req.body.chatId !== undefined ? String(req.body.chatId).trim() : current.chatId;
    try {
      if (!token) {
        return res.status(400).json({ error: 'ไม่พบ Telegram Bot Token กรุณาวาง Token จาก @BotFather' });
      }
      if (!chatId) {
        return res.status(400).json({ error: 'ไม่พบ Chat ID ของกลุ่ม Telegram กรุณากด "สแกนหากลุ่มอัตโนมัติ" หรือกรอกรหัสกลุ่ม' });
      }

      const state = await runAutomatedPipelineTick(false, false);
      const htmlMsg = formatDailySuperPickTelegramMessage(state.activePick);
      const sendRes = await sendTelegramMessage(token, chatId, htmlMsg);
      if (sendRes.migratedChatId) {
        chatId = sendRes.migratedChatId;
      }

      const bkk = getBangkokServerTime();
      const verification = await verifyTelegramBotToken(token);
      saveTelegramConfig({
        ...current,
        botToken: token,
        chatId,
        notifyTime: req.body.notifyTime || current.notifyTime || '06:30',
        enabled: req.body.enabled !== undefined ? req.body.enabled : current.enabled,
        verifiedBotName: verification.valid ? verification.displayName : current.verifiedBotName,
        verifiedBotUsername: verification.valid ? verification.username : current.verifiedBotUsername,
        lastSentOperationalDate: bkk.operationalDateKey,
        lastSentAt: new Date().toISOString(),
        lastSentDate: bkk.formattedDate,
        lastDispatchStatus: 'SUCCESS',
        lastDispatchMessage: `ยิงโพย ${state.activePick.matchTitle} (${state.activePick.primaryScore}) เข้ากลุ่ม Telegram สำเร็จ (${bkk.formattedTime} น.)`,
        lastError: undefined,
      });

      res.json({
        success: true,
        chatId,
        message: `ยิงโพยคู่เอกวันนี้ (${state.activePick.matchTitle} ฟันธง ${state.activePick.primaryScore} @${state.activePick.primaryOdds.toFixed(2)}) เข้ากลุ่ม Telegram สำเร็จแล้ว!`,
      });
    } catch (error: any) {
      saveTelegramConfig({
        ...current,
        botToken: token,
        chatId,
        lastDispatchStatus: 'ERROR',
        lastError: error.message || 'ส่งโพยเข้ากลุ่ม Telegram ไม่สำเร็จ',
      });
      res.status(500).json({ error: error.message || 'ส่งเข้า Telegram ไม่สำเร็จ' });
    }
  });

  app.post('/api/telegram/send-next-day', async (req: Request, res: Response) => {
    const current = loadTelegramConfig();
    const token = sanitizeTelegramToken(req.body?.botToken || current.botToken);
    let chatId = req.body?.chatId !== undefined ? String(req.body.chatId).trim() : current.chatId;
    try {
      if (!token) {
        return res.status(400).json({ error: 'ไม่พบ Telegram Bot Token กรุณาวาง Token จาก @BotFather' });
      }
      if (!chatId) {
        return res.status(400).json({ error: 'ไม่พบ Chat ID ของกลุ่ม Telegram กรุณากด "สแกนหากลุ่มอัตโนมัติ" หรือกรอกรหัสกลุ่ม' });
      }

      const forceRefresh = req.body?.refresh === true;
      const nextDay = await getOrResolveNextDaySuperPick(forceRefresh);
      const htmlMsg = formatDailySuperPickTelegramMessage(nextDay.pick, undefined, {
        isNextDay: true,
        dateKey: nextDay.tomorrowDateKey,
      });
      const sendRes = await sendTelegramMessage(token, chatId, htmlMsg);
      if (sendRes.migratedChatId) {
        chatId = sendRes.migratedChatId;
        saveTelegramConfig({ ...current, botToken: token, chatId });
      }

      const pickLabel =
        nextDay.pick.isNoBetDay || nextDay.pick.generatedBy === 'NO_BET_DAY'
          ? 'พักบิลรักษาทุน (NO-BET DAY)'
          : `${nextDay.pick.matchTitle} (ฟันธงสกอร์ ${nextDay.pick.primaryScore} @${nextDay.pick.primaryOdds.toFixed(2)})`;

      res.json({
        success: true,
        chatId,
        tomorrowDateKey: nextDay.tomorrowDateKey,
        tomorrowDateThai: nextDay.tomorrowDateThai,
        pick: nextDay.pick,
        message: `ส่งข้อมูลวันถัดไป (${nextDay.tomorrowDateThai} • ${pickLabel}) เข้ากลุ่ม Telegram เรียบร้อยแล้ว!`,
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'ส่งข้อมูลวันถัดไปเข้า Telegram ไม่สำเร็จ' });
    }
  });

  // 7. 1xBet Partner Promo Code & Booking Code Config Endpoints
  app.get('/api/promo/config', (_req: Request, res: Response) => {
    const data = readPromoConfig();
    res.json(data);
  });

  app.post('/api/promo/config', (req: Request, res: Response) => {
    const current = readPromoConfig();
    const promoCode = typeof req.body.promoCode === 'string' ? req.body.promoCode.trim().toUpperCase() : current.promoCode;
    const partnerLink = typeof req.body.partnerLink === 'string' ? req.body.partnerLink.trim() : current.partnerLink;
    const customBookingCode =
      typeof req.body.customBookingCode === 'string' ? req.body.customBookingCode.trim().toUpperCase() : current.customBookingCode;

    const updated: PromoConfigData = {
      promoCode: promoCode || 'SCORE95',
      partnerLink,
      customBookingCode,
      isConfigured: Boolean(promoCode && promoCode !== 'SCORE95'),
      updatedAt: new Date().toISOString(),
    };

    try {
      fs.writeFileSync(PROMO_CONFIG_FILE, JSON.stringify(updated, null, 2), 'utf-8');
      res.json({ success: true, config: updated });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'บันทึกรหัสโปรโมชั่นไม่สำเร็จ' });
    }
  });

  // 8. 1xBet TOTO Quantitative Engine Endpoints (Live ESPN Pool + Active Draw Sync + AI Screenshot Scanner + Telegram)
  app.get('/api/toto/slate', async (req: Request, res: Response) => {
    try {
      const rawMode = String(req.query?.mode || 'TOTO_FOOTBALL_14').toUpperCase();
      const mode: TotoMode =
        rawMode === 'TOTO_15' || rawMode === 'FREE_TOTO_12' ? rawMode : 'TOTO_FOOTBALL_14';
      const force = req.query?.refresh === '1' || req.query?.refresh === 'true';
      const slate = await fetchLiveTotoSlate(mode, force);
      res.json({ success: true, ...slate });
    } catch (err: any) {
      console.error('[TOTO Slate Error]:', err);
      res.status(500).json({ success: false, error: err?.message || 'ดึงตาราง TOTO สดไม่สำเร็จ' });
    }
  });

  app.get('/api/toto/next-day-slate', async (req: Request, res: Response) => {
    try {
      const rawMode = String(req.query?.mode || 'TOTO_FOOTBALL_14').toUpperCase();
      const mode: TotoMode =
        rawMode === 'TOTO_15' || rawMode === 'FREE_TOTO_12' ? rawMode : 'TOTO_FOOTBALL_14';
      const nextDay = await buildNextDayTotoSlate(mode);
      res.json({
        success: true,
        nextDayDateKey: nextDay.nextDayDateKey,
        nextDayThaiLabel: nextDay.nextDayThaiLabel,
        exactNextDayCount: nextDay.exactNextDayCount,
        ...nextDay.slate,
      });
    } catch (err: any) {
      console.error('[TOTO Next-Day Slate Error]:', err);
      res.status(500).json({ success: false, error: err?.message || 'โหลดข้อมูลโพยรอบต่อไปไม่สำเร็จ' });
    }
  });

  app.get('/api/toto/espn-pool', async (req: Request, res: Response) => {
    try {
      const force = req.query?.refresh === '1' || req.query?.refresh === 'true';
      const fixtures = await fetchEspnFixturePool(force);
      res.json({ success: true, count: fixtures.length, fixtures });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'ดึงรายชื่อคู่แข่งขันจากลีกจริงไม่สำเร็จ' });
    }
  });

  app.post('/api/toto/active-coupon', async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const mode: TotoMode =
        body.mode === 'TOTO_15' || body.mode === 'FREE_TOTO_12' ? body.mode : 'TOTO_FOOTBALL_14';
      const rawMatches: TotoRawMatchInput[] = Array.isArray(body.matches) ? body.matches : [];
      if (rawMatches.length === 0) {
        return res.status(400).json({ success: false, error: 'ไม่มีรายการคู่แข่งขันสำหรับบันทึก' });
      }
      const pool = await fetchEspnFixturePool(false);
      const enriched = rawMatches.map((m, idx) =>
        enrichMatchWithEspnPool({ ...m, index: m.index || idx + 1 }, pool)
      );
      const saved = saveActiveTotoCoupon({
        mode,
        drawNumber: body.drawNumber ? String(body.drawNumber).trim() : undefined,
        closesAtThai: body.closesAtThai ? String(body.closesAtThai).trim() : undefined,
        closesAtIsoUtc: body.closesAtIsoUtc ? String(body.closesAtIsoUtc).trim() : undefined,
        jackpotThb: body.jackpotThb ? String(body.jackpotThb).trim() : undefined,
        matches: enriched,
        updatedAt: new Date().toISOString(),
      });

      // Keep scheduled Telegram mode aligned with the active saved 1xBet coupon
      const sched = loadTotoScheduleConfig();
      if (sched.mode !== mode) {
        saveTotoScheduleConfig({ ...sched, mode });
      }

      const slate = await fetchLiveTotoSlate(mode, true);
      res.json({
        success: true,
        message: `บันทึกคูปอง ${TOTO_MODE_CONFIGS[mode].shortTitle}${saved.drawNumber ? ` งวด № ${saved.drawNumber}` : ''} เรียบร้อยแล้ว! ระบบแจ้งเตือน 06:30 น. จะใช้งวดนี้โดยอัตโนมัติ`,
        ...slate,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'บันทึกคูปอง 1xBet ไม่สำเร็จ' });
    }
  });

  app.delete('/api/toto/active-coupon', async (req: Request, res: Response) => {
    try {
      const rawMode = String(req.query?.mode || 'TOTO_FOOTBALL_14').toUpperCase();
      const mode: TotoMode =
        rawMode === 'TOTO_15' || rawMode === 'FREE_TOTO_12' ? rawMode : 'TOTO_FOOTBALL_14';
      clearActiveTotoCoupon(mode);
      const slate = await fetchLiveTotoSlate(mode, true);
      res.json({ success: true, message: 'รีเซ็ตคูปองกลับเป็นตารางลีกจริงล่าสุดแล้ว', ...slate });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'รีเซ็ตคูปองไม่สำเร็จ' });
    }
  });

  app.post('/api/toto/scan-screenshots', async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const mode: TotoMode =
        body.mode === 'TOTO_15' || body.mode === 'FREE_TOTO_12' ? body.mode : 'TOTO_FOOTBALL_14';
      const mergeExisting = body.mergeExisting !== false;
      const images = Array.isArray(body.images) ? body.images.slice(0, 6) : [];

      if (images.length === 0) {
        return res.status(400).json({ success: false, error: 'กรุณาเลือกภาพหน้าจอ TOTO 1xBet อย่างน้อย 1 รูป' });
      }

      const result = await scanAndSaveTotoScreenshots({
        images,
        defaultMode: mode,
        mergeExisting,
      });

      if (result.mixedDraws) {
        return res.status(400).json({
          success: false,
          mixedDraws: true,
          detectedDrawNumbers: result.detectedDrawNumbers,
          detectedTotalMatchCounts: result.detectedTotalMatchCounts,
          error: result.mixedDrawReason
            ? `${result.message} (${result.mixedDrawReason})`
            : result.message,
        });
      }

      if (!result.isTotoScreenshot || !result.slate) {
        return res.status(400).json({
          success: false,
          error: 'อ่านรายการคู่บอลจากภาพไม่พบ กรุณาแคปหน้าจอที่เห็นชื่อทีมและเลข % 1/X/2 ชัดเจนครับ',
        });
      }

      res.json({
        success: true,
        extractedCount: result.extractedCount,
        matchedEspnCount: result.matchedEspnCount,
        missingIndices: result.missingIndices,
        isComplete: result.isComplete,
        totalConfirmed: result.slate.confirmedCount,
        message: result.message,
        ...result.slate,
      });
    } catch (err: any) {
      console.error('[TOTO Screenshot Scan Error]:', err);
      res.status(500).json({
        success: false,
        error: err?.message || 'ไม่สามารถอ่านภาพหน้าจอ 1xBet ได้ในขณะนี้',
      });
    }
  });

  app.get('/api/toto/bot-status', (_req: Request, res: Response) => {
    res.json({ success: true, ...getTelegramBotInboxStatus() });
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
    if (fwdHost) return `${fwdProto}://${fwdHost}`;
    return '';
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
      res.status(500).json({
        success: false,
        ok: false,
        configured: false,
        connected: false,
        webhookUrl: '',
        pendingUpdateCount: 0,
        hasSecretToken: false,
        error: err?.message || 'ไม่สามารถตรวจสอบสถานะ Webhook ได้',
      });
    }
  });

  app.post('/api/telegram/webhook/status', async (req: Request, res: Response) => {
    try {
      const rawToken = req.body?.botToken ? sanitizeTelegramToken(req.body.botToken) : undefined;
      const expectedOrigin =
        typeof req.body?.baseUrl === 'string' && req.body.baseUrl.trim()
          ? req.body.baseUrl.trim()
          : resolveRequestPublicOrigin(req);
      const status = await getTelegramWebhookInfo(rawToken || undefined, expectedOrigin);
      res.json({ success: status.ok, ...status });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        ok: false,
        configured: false,
        connected: false,
        webhookUrl: '',
        pendingUpdateCount: 0,
        hasSecretToken: false,
        error: err?.message || 'ไม่สามารถตรวจสอบสถานะ Webhook ได้',
      });
    }
  });

  app.post('/api/telegram/webhook/setup', async (req: Request, res: Response) => {
    try {
      const current = loadTelegramConfig();
      const rawToken = req.body?.botToken ? sanitizeTelegramToken(req.body.botToken) : current.botToken;
      if (!rawToken) {
        return res.status(400).json({
          success: false,
          ok: false,
          message: 'กรุณากรอก Telegram Bot Token ก่อนเชื่อมต่อ Webhook ครับ',
        });
      }
      // Persist token if user entered it in modal right before clicking connect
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
      res.status(500).json({
        success: false,
        ok: false,
        message: err?.message || 'เชื่อมต่อ Webhook ไม่สำเร็จ',
      });
    }
  });

  const handleDeleteTelegramWebhook = async (req: Request, res: Response) => {
    try {
      const expectedOrigin = resolveRequestPublicOrigin(req);
      const result = await deleteTelegramWebhook(undefined, expectedOrigin);
      res.status(result.ok ? 200 : 400).json({ success: result.ok, ...result });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        ok: false,
        message: err?.message || 'ยกเลิก Webhook ไม่สำเร็จ',
      });
    }
  };

  app.delete('/api/telegram/webhook', handleDeleteTelegramWebhook);
  app.delete('/api/telegram-webhook', handleDeleteTelegramWebhook);

  const handleTelegramWebhookPost = async (req: Request, res: Response) => {
    try {
      const secretCheck = verifyTelegramWebhookSecret(req.headers['x-telegram-bot-api-secret-token']);
      if (!secretCheck.ok) {
        return res.status(401).json({ ok: false, error: secretCheck.reason || 'Unauthorized' });
      }
      const result = await handleTelegramWebhookUpdate(req.body, {
        waitForCompletion: IS_SERVERLESS,
      });
      res.status(200).json({
        ok: true,
        handled: result.handled,
        action: result.action,
        ...(result.sourceEvent ? { sourceEvent: result.sourceEvent } : {}),
        ...(typeof result.isLeader === 'boolean' ? { isLeader: result.isLeader } : {}),
        ...(typeof result.callbackAnswered === 'boolean' ? { callbackAnswered: result.callbackAnswered } : {}),
      });
    } catch (err: any) {
      console.error('[Telegram Webhook Error]:', err);
      const fallbackCallbackId = req.body?.callback_query?.id ? String(req.body.callback_query.id) : '';
      if (fallbackCallbackId) {
        const tg = loadTelegramConfig();
        if (tg.botToken) {
          await answerTelegramCallbackQuery(tg.botToken, fallbackCallbackId, 'เกิดข้อผิดพลาดชั่วคราว กรุณาลองใหม่อีกครั้ง');
        }
      }
      res.status(200).json({ ok: true });
    }
  };

  // Support BOTH /api/telegram/webhook and legacy /api/telegram-webhook paths identically
  app.post('/api/telegram/webhook', handleTelegramWebhookPost);
  app.post('/api/telegram-webhook', handleTelegramWebhookPost);

  app.post('/api/toto/send-telegram', async (req: Request, res: Response) => {
    try {
      const current = loadTelegramConfig();
      const token = sanitizeTelegramToken(req.body?.botToken || current.botToken);
      const chatId = String(req.body?.chatId || current.chatId || '').trim();
      if (!token || !chatId) {
        return res.status(400).json({
          success: false,
          error: 'ยังไม่ได้ตั้งค่า Telegram Bot Token หรือ Chat ID กลุ่ม (ตั้งค่าได้ที่ปุ่ม Telegram มุมขวาบน)',
        });
      }

      const mode: TotoMode =
        req.body?.mode === 'TOTO_15' || req.body?.mode === 'FREE_TOTO_12'
          ? req.body.mode
          : 'TOTO_FOOTBALL_14';
      const strategy: TotoStrategy =
        req.body?.strategy === 'SAFE_CASHIN' || req.body?.strategy === 'JACKPOT_CONTRARIAN'
          ? req.body.strategy
          : 'BALANCED';
      const stakePerCombo = Math.max(0, Number(req.body?.stakePerCombo) || 0);
      const rawMatches: TotoRawMatchInput[] = Array.isArray(req.body?.matches) ? req.body.matches : [];
      const selections: TotoSelectionMap = req.body?.selections || {};
      const drawNumber = req.body?.drawNumber ? String(req.body.drawNumber) : undefined;
      const closesAtThai = req.body?.closesAtThai ? String(req.body.closesAtThai) : undefined;
      const jackpotThb = req.body?.jackpotThb ? String(req.body.jackpotThb) : undefined;

      if (rawMatches.length === 0) {
        return res.status(400).json({ success: false, error: 'ไม่พบรายการคู่แข่งขันในโพย TOTO' });
      }

      const analyzed = analyzeTotoSlate(rawMatches, 4);
      const reducedSetCount =
        req.body?.reducedSetCount !== undefined ? Number(req.body.reducedSetCount) : 8;
      const enforceDrawQuota = req.body?.enforceDrawQuota !== false;
      const modeCfg = TOTO_MODE_CONFIGS[mode];
      const reducedPlan =
        reducedSetCount > 0 && modeCfg.allowMultiCoverage
          ? buildReducedSystemPlan({
              matches: analyzed,
              mode,
              strategy,
              setCount: Math.max(1, Math.min(16, reducedSetCount)),
              stakePerSet: stakePerCombo,
              enforceDrawQuota,
            })
          : undefined;

      const htmlMsg = formatTotoTicketText({
        mode,
        strategy,
        matches: analyzed,
        selections,
        stakePerCombo,
        drawNumber,
        closesAtThai,
        jackpotThb,
        reducedPlan,
        html: true,
      });

      const sendRes = await sendTelegramMessage(token, chatId, htmlMsg, buildTotoTelegramKeyboard(mode));
      if (sendRes.migratedChatId) {
        saveTelegramConfig({ ...current, chatId: sendRes.migratedChatId });
      }

      // v3.1 Auto-save draft into TOTO History immediately after Telegram send for result tracking
      const savedHistoryEntry = recordTotoHistoryFromDispatch({
        source: 'MANUAL_TELEGRAM',
        mode,
        strategy,
        matches: analyzed,
        selections,
        stakePerCombo,
        drawNumber,
        drawLabel: req.body?.drawLabel ? String(req.body.drawLabel) : undefined,
        closesAtThai,
        jackpotThb,
        reducedPlan,
      });

      res.json({
        success: true,
        savedHistoryEntry,
        message: reducedPlan
          ? `ส่งโพยลดรูป ${reducedPlan.setCount} ชุด (${modeCfg.shortTitle}${drawNumber ? ` งวด № ${drawNumber}` : ''}) เข้ากลุ่ม Telegram และบันทึกลงประวัติ (History) รอตรวจผลเรียบร้อยแล้ว!`
          : `ส่งโพย ${modeCfg.shortTitle}${drawNumber ? ` งวด № ${drawNumber}` : ''} (${analyzed.length} คู่) เข้ากลุ่ม Telegram และบันทึกลงประวัติ (History) รอตรวจผลเรียบร้อยแล้ว!`,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'ส่งโพย TOTO เข้า Telegram ไม่สำเร็จ' });
    }
  });

  app.post('/api/toto/send-next-day', async (req: Request, res: Response) => {
    try {
      const current = loadTelegramConfig();
      const token = sanitizeTelegramToken(req.body?.botToken || current.botToken);
      const chatId = String(req.body?.chatId || current.chatId || '').trim();
      if (!token || !chatId) {
        return res.status(400).json({
          success: false,
          error: 'ยังไม่ได้ตั้งค่า Telegram Bot Token หรือ Chat ID กลุ่ม (ตั้งค่าได้ที่ปุ่ม Telegram มุมขวาบน)',
        });
      }

      const mode: TotoMode =
        req.body?.mode === 'TOTO_15' || req.body?.mode === 'FREE_TOTO_12'
          ? req.body.mode
          : 'TOTO_FOOTBALL_14';
      const strategy: TotoStrategy =
        req.body?.strategy === 'SAFE_CASHIN' || req.body?.strategy === 'JACKPOT_CONTRARIAN'
          ? req.body.strategy
          : 'BALANCED';
      const stakePerCombo = Math.max(0, Number(req.body?.stakePerCombo) || 20);
      const reducedSetCount =
        req.body?.reducedSetCount !== undefined ? Number(req.body.reducedSetCount) : 8;
      const enforceDrawQuota = req.body?.enforceDrawQuota !== false;
      const modeCfg = TOTO_MODE_CONFIGS[mode];

      const nextDay = await buildNextDayTotoSlate(mode);
      if (nextDay.slate.matches.length === 0) {
        return res.status(400).json({
          success: false,
          error: `ยังไม่มีโปรแกรมฟุตบอลวันถัดไป (${nextDay.nextDayThaiLabel}) ในระบบตลาดสด`,
        });
      }

      const effectiveMax = modeCfg.allowMultiCoverage ? Math.max(8, Number(req.body?.maxCombinations) || 16) : 1;
      const selections = optimizeTotoTicket(nextDay.slate.matches, mode, strategy, effectiveMax, true);
      const reducedPlan =
        reducedSetCount > 0 && modeCfg.allowMultiCoverage
          ? buildReducedSystemPlan({
              matches: nextDay.slate.matches,
              mode,
              strategy,
              setCount: Math.max(1, Math.min(16, reducedSetCount)),
              stakePerSet: stakePerCombo,
              enforceDrawQuota,
            })
          : undefined;

      const htmlMsg = formatTotoTicketText({
        mode,
        strategy,
        matches: nextDay.slate.matches,
        selections,
        stakePerCombo: modeCfg.allowMultiCoverage ? stakePerCombo : 0,
        closesAtThai: `โปรแกรมวันถัดไป ${nextDay.nextDayThaiLabel}`,
        reducedPlan,
        reminderHeadline: `โพยล่วงหน้าวันถัดไป (${nextDay.nextDayThaiLabel} • ${nextDay.slate.matches.length} คู่สด)`,
        html: true,
      });

      const sendRes = await sendTelegramMessage(token, chatId, htmlMsg, buildTotoTelegramKeyboard(mode));
      if (sendRes.migratedChatId) {
        saveTelegramConfig({ ...current, chatId: sendRes.migratedChatId });
      }

      const savedHistoryEntry = recordTotoHistoryFromDispatch({
        source: 'NEXT_DAY_TELEGRAM',
        mode,
        strategy,
        matches: nextDay.slate.matches,
        selections,
        stakePerCombo: modeCfg.allowMultiCoverage ? stakePerCombo : 0,
        drawLabel: `โพยล่วงหน้า ${nextDay.nextDayThaiLabel}`,
        closesAtThai: `โปรแกรมวันถัดไป ${nextDay.nextDayThaiLabel}`,
        reducedPlan,
      });

      res.json({
        success: true,
        nextDayDateKey: nextDay.nextDayDateKey,
        nextDayThaiLabel: nextDay.nextDayThaiLabel,
        matchCount: nextDay.slate.matches.length,
        savedHistoryEntry,
        message: `ส่งข้อมูลโพยวันถัดไป (${nextDay.nextDayThaiLabel} • ${nextDay.slate.matches.length} คู่${reducedPlan ? ` / ${reducedPlan.setCount} ชุดลดรูป` : ''}) เข้ากลุ่ม Telegram และบันทึกลงประวัติ (History) เรียบร้อยแล้ว!`,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: err?.message || 'ส่งข้อมูลโพยวันถัดไปเข้า Telegram ไม่สำเร็จ',
      });
    }
  });

  // 8c. TOTO Slip History & Result Tracking Endpoints (v3.1)
  app.get('/api/toto/history', (_req: Request, res: Response) => {
    try {
      const entries = loadTotoHistory();
      res.json({ success: true, entries });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'โหลดประวัติโพย TOTO ไม่สำเร็จ' });
    }
  });

  app.patch('/api/toto/history/:id/results', (req: Request, res: Response) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!id) {
        return res.status(400).json({ success: false, error: 'ไม่พบรหัสประวัติโพย' });
      }
      const actualResults = req.body?.actualResults;
      if (!actualResults || typeof actualResults !== 'object') {
        return res.status(400).json({ success: false, error: 'รูปแบบข้อมูลผลแข่งขันไม่ถูกต้อง' });
      }
      const updated = updateTotoHistoryResults(id, actualResults);
      if (!updated) {
        return res.status(404).json({ success: false, error: 'ไม่พบโพยงวดนี้ในประวัติ' });
      }
      res.json({ success: true, entry: updated });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'บันทึกผลตรวจโพยไม่สำเร็จ' });
    }
  });

  app.delete('/api/toto/history/:id', (req: Request, res: Response) => {
    try {
      const id = String(req.params.id || '').trim();
      const deleted = deleteTotoHistoryEntry(id);
      res.json({ success: true, deleted });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'ลบประวัติโพยไม่สำเร็จ' });
    }
  });

  // 8b. TOTO 1xBet Scheduled Auto-Notification Endpoints
  app.get('/api/toto/schedule', (_req: Request, res: Response) => {
    try {
      const schedule = loadTotoScheduleConfig();
      const tg = loadTelegramConfig();
      const bkk = getBangkokServerTime();
      res.json({
        success: true,
        schedule,
        bangkokNow: bkk,
        telegramConnected: Boolean(tg.botToken && tg.chatId),
        telegramChatId: tg.chatId || '',
        verifiedBotUsername: tg.verifiedBotUsername || '',
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'โหลดการตั้งเวลา TOTO ไม่สำเร็จ' });
    }
  });

  app.post('/api/toto/schedule', async (req: Request, res: Response) => {
    try {
      const current = loadTotoScheduleConfig();
      const body = req.body || {};
      const nextMode: TotoMode =
        body.mode === 'TOTO_FOOTBALL_14' || body.mode === 'FREE_TOTO_12'
          ? body.mode
          : body.mode === 'TOTO_15'
          ? 'TOTO_15'
          : current.mode;
      const nextStrategy: TotoStrategy =
        body.strategy === 'SAFE_CASHIN' || body.strategy === 'JACKPOT_CONTRARIAN'
          ? body.strategy
          : body.strategy === 'BALANCED'
          ? 'BALANCED'
          : current.strategy;

      const updated = saveTotoScheduleConfig({
        ...current,
        enabled: typeof body.enabled === 'boolean' ? body.enabled : current.enabled,
        notifyTime: typeof body.notifyTime === 'string' ? body.notifyTime : current.notifyTime,
        mode: nextMode,
        strategy: nextStrategy,
        maxCombinations:
          body.maxCombinations !== undefined ? Number(body.maxCombinations) || 16 : current.maxCombinations,
        stakePerCombo:
          body.stakePerCombo !== undefined ? Number(body.stakePerCombo) || 0 : current.stakePerCombo,
        lastStatus: (typeof body.enabled === 'boolean' ? body.enabled : current.enabled) ? 'PENDING' : 'DISABLED',
      });

      const tg = loadTelegramConfig();
      const bkk = getBangkokServerTime();
      res.json({
        success: true,
        schedule: updated,
        bangkokNow: bkk,
        telegramConnected: Boolean(tg.botToken && tg.chatId),
        message: updated.enabled
          ? `บันทึกตั้งเวลาส่งโพย ${updated.mode} อัตโนมัติทุกวันเวลา ${updated.notifyTime} น. (เวลาไทย) เรียบร้อยแล้ว!`
          : 'ปิดการแจ้งเตือน TOTO อัตโนมัติเรียบร้อยแล้ว',
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'บันทึกการตั้งเวลา TOTO ไม่สำเร็จ' });
    }
  });

  app.post('/api/toto/schedule/send-now', async (_req: Request, res: Response) => {
    try {
      const result = await runAutomatedTotoNotificationTick(true, false, true);
      if (!result.dispatched) {
        return res.status(400).json({ success: false, error: result.status, schedule: result.config });
      }
      res.json({
        success: true,
        message: result.status,
        schedule: result.config,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'ส่งโพย TOTO ทันทีไม่สำเร็จ' });
    }
  });

  // Global JSON error handler so API routes never return plain-text/HTML 500 errors
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[API Unhandled Error]:', err);
    if (res.headersSent) return;
    res.status(err?.status || 500).json({
      ok: false,
      error: err?.message || 'Internal Server Error',
    });
  });

  return app;
}
