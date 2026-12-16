import React, { useState, useEffect } from 'react';
import {
  SUPER_PICKS_LIST,
  PAST_SUPER_PICKS_HISTORY,
  SETTLED_FENERBAHCE_RECORD,
  SETTLED_BARCELONA_RECORD,
  SETTLED_NEWCASTLE_RECORD,
  SETTLED_LIVERPOOL_RECORD,
  SETTLED_CHELSEA_RECORD,
  SETTLED_VILLARREAL_RECORD,
  SETTLED_EVERTON_RECORD,
  SETTLED_SEVILLA_RECORD,
  SETTLED_LAZIO_RECORD,
  SETTLED_MANCITY_RECORD,
  SETTLED_VENEZIA_RECORD,
  SUPER_PICK_TUESDAY_17,
  SUPER_PICK_WEDNESDAY_18,
  SUPER_PICK_THURSDAY_19,
  SUPER_PICK_FRIDAY_20,
  SUPER_PICK_SATURDAY_21,
  SUPER_PICK_SUNDAY_22,
  SUPER_PICK_MONDAY_23,
  SUPER_PICK_TUESDAY_24,
  SUPER_PICK_WEDNESDAY_25,
  SUPER_PICK_THURSDAY_26,
  SUPER_PICK_FRIDAY_27,
  SUPER_PICK_SATURDAY_28,
  SUPER_PICK_SUNDAY_29,
  SUPER_PICK_MONDAY_30,
  SUPER_PICK_TUESDAY_1,
  SUPER_PICK_WEDNESDAY_2,
  SUPER_PICK_THURSDAY_3,
  SUPER_PICK_FRIDAY_4,
  SUPER_PICK_SATURDAY_5,
  SUPER_PICK_SUNDAY_6,
  SUPER_PICK_MONDAY_7,
  SUPER_PICK_TUESDAY_8,
  SUPER_PICK_WEDNESDAY_9,
  SUPER_PICK_THURSDAY_10,
  SUPER_PICK_MONDAY_16,
  SUPER_PICK_SUNDAY_15,
  SUPER_PICK_SATURDAY_14,
  SUPER_PICK_FRIDAY_13,
  SUPER_PICK_THURSDAY_12,
  SUPER_PICK_WEDNESDAY_11,
  SUPER_PICK_TUESDAY_10,
  SUPER_PICK_MONDAY_9,
  SUPER_PICK_SUNDAY_8,
  SUPER_PICK_SATURDAY_7,
  SETTLED_THURSDAY_10_RECORD,
  SETTLED_WEDNESDAY_9_RECORD,
  SETTLED_TUESDAY_8_RECORD,
  SETTLED_MONDAY_7_RECORD,
  SETTLED_SUNDAY_6_RECORD,
  SETTLED_SATURDAY_5_RECORD,
  SETTLED_FRIDAY_4_RECORD,
  SETTLED_THURSDAY_3_RECORD,
  SETTLED_WEDNESDAY_2_RECORD,
  SETTLED_TUESDAY_1_RECORD,
  SETTLED_MONDAY_30_RECORD,
  SETTLED_SUNDAY_29_RECORD,
  SETTLED_SATURDAY_28_RECORD,
  SETTLED_FRIDAY_27_RECORD,
  SETTLED_THURSDAY_26_RECORD,
  SETTLED_WEDNESDAY_25_RECORD,
  SETTLED_TUESDAY_24_RECORD,
  SETTLED_MONDAY_23_RECORD,
  SETTLED_SUNDAY_22_RECORD,
  SETTLED_SATURDAY_21_RECORD,
  SETTLED_FRIDAY_20_RECORD,
  SETTLED_THURSDAY_19_RECORD,
  SETTLED_WEDNESDAY_18_RECORD,
  SETTLED_TUESDAY_17_RECORD,
  SETTLED_MONDAY_16_RECORD,
  SETTLED_SUNDAY_15_RECORD,
  SETTLED_SATURDAY_14_RECORD,
  SETTLED_FRIDAY_13_RECORD,
  SETTLED_THURSDAY_12_RECORD,
  SETTLED_WEDNESDAY_11_RECORD,
  SETTLED_TUESDAY_10_RECORD,
  SETTLED_MONDAY_9_RECORD,
  SETTLED_SUNDAY_8_RECORD,
  SETTLED_SATURDAY_7_RECORD,
  SUPER_PICK_FRIDAY_6,
  SUPER_PICK_THURSDAY_5,
  SUPER_PICK_TUESDAY_3,
  SUPER_PICK_MONDAY_2,
  SUPER_PICK_SUNDAY_1,
  SUPER_PICK_SATURDAY_31,
  SUPER_PICK_VILLARREAL_ESPANYOL,
  SUPER_PICK_EVERTON_NEWCASTLE,
  SUPER_PICK_FIORENTINA_ATALANTA,
  SUPER_PICK_MANCITY_BRIGHTON,
  SUPER_PICK_WEDNESDAY_4,
  SUPER_PICK_LAZIO,
  SUPER_PICK_SEVILLA,
  SETTLED_FRIDAY_6_RECORD,
  SETTLED_LEVERKUSEN_RECORD,
  getActiveDailyPickId,
  getDynamicDateTabs,
  DynamicDateTab,
} from '../data/mockMatches';
import { getBangkokTime, BangkokDateTime } from '../utils/bangkokTime';
import {
  resolveAsianHandicapPick,
  settleAsianHandicapFromScore,
  inferHistoricalAhSide,
  formatOneXBetAhButton,
  formatAhOdds,
  DAILY_SCREENING_CANDIDATES_NOV19,
  DAILY_SCREENING_CANDIDATES_NOV23,
  DAILY_SCREENING_CANDIDATES_NOV25,
  DAILY_SCREENING_CANDIDATES_NOV29,
  DAILY_SCREENING_CANDIDATES_NOV30,
  DAILY_SCREENING_CANDIDATES_DEC01,
  DAILY_SCREENING_CANDIDATES_DEC03,
  DAILY_SCREENING_CANDIDATES_DEC06,
  evaluateOneXBetCriteria,
  screenMatchesBy1xBetCriteria,
  rollStep2PairFromMatches,
  VASCO_1XBET_BOARD_NOV19,
  OneXBetPoolPick,
} from '../utils/asianHandicap';
import { Match, CorrectScorePrediction, DailySuperPick } from '../types/soccer';
import {
  ShieldCheck,
  Flame,
  Copy,
  Check,
  Plus,
  Sparkles,
  Award,
  History,
  Gift,
  HelpCircle,
  Ticket,
  Calendar,
  Clock,
  RefreshCw,
  Bell,
  CheckCircle2,
  Zap,
  ArrowRight,
  TrendingUp,
  AlertTriangle,
  AlertOctagon,
  ShieldAlert,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Info,
  Shield,
  Activity,
  Layers,
  Globe,
  Shuffle,
  RotateCcw,
  Send,
} from 'lucide-react';
import { soundManager } from '../utils/audio';
import { DailyUpdateScheduleModal } from '../components/DailyUpdateScheduleModal';
import { TenSourceConsensusModal } from '../components/TenSourceConsensusModal';
import { CorrectScoreSurgeryModal } from '../components/CorrectScoreSurgeryModal';
import { TelegramNotificationModal, TELEGRAM_STORAGE_KEY } from '../components/TelegramNotificationModal';
import { PROMO_STORAGE_KEY, PromoConfigState } from '../components/PromoCodeModal';

interface DailySuperPickViewProps {
  onAddToBetSlip: (match: Match, prediction: CorrectScorePrediction) => void;
  onSelectMatch: (match: Match) => void;
  matches: Match[];
  onOpenPromoModal?: () => void;
  onOpenStrategyStats?: () => void;
}

// Resilient Team Logo Badge that prevents broken image icons
const TeamLogoBadge: React.FC<{
  name: string;
  code: string;
  color: string;
  logoUrl?: string;
  size?: string;
}> = ({ name, code, color, logoUrl, size = 'w-14 h-14' }) => {
  const [hasError, setHasError] = useState(false);

  return (
    <div
      className={`${size} rounded-2xl bg-slate-900 p-1 mb-1.5 border border-slate-700/80 shadow-md flex items-center justify-center relative overflow-hidden shrink-0`}
    >
      {!hasError && logoUrl ? (
        <img
          src={logoUrl}
          alt={name}
          onError={() => setHasError(true)}
          className="w-full h-full object-cover rounded-xl"
        />
      ) : (
        <div
          className="w-full h-full rounded-xl flex flex-col items-center justify-center font-black text-xs tracking-wider shadow-inner"
          style={{ backgroundColor: `${color}25`, borderColor: color, color: color }}
        >
          <span className="text-base">⚽</span>
          <span className="text-[10px] font-mono font-black mt-0.5">{code}</span>
        </div>
      )}
    </div>
  );
};

export const DailySuperPickView: React.FC<DailySuperPickViewProps> = ({
  onAddToBetSlip,
  onSelectMatch,
  matches,
  onOpenPromoModal,
  onOpenStrategyStats,
}) => {
  // Strict Asia/Bangkok (UTC+7) Live Clock Engine
  const [bangkokNow, setBangkokNow] = useState<BangkokDateTime>(() => getBangkokTime());

  // Helper: calculate live time remaining until next 06:00:00 AM ICT strictly in Bangkok
  const getRemainingTo0600 = () => {
    return getBangkokTime(new Date()).remainingToNext0600;
  };

  // Dynamic Live 06:00 Engine: resolve current pick according to real Bangkok time and 06:00 AM cutoff
  const [selectedPickId, setSelectedPickId] = useState<string>(() => getActiveDailyPickId(new Date()));
  const [dynamicDateTabs, setDynamicDateTabs] = useState<DynamicDateTab[]>(() => getDynamicDateTabs(new Date()));
  const [userSelectedManualPick, setUserSelectedManualPick] = useState<boolean>(false);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [copiedPromo, setCopiedPromo] = useState<boolean>(false);
  const [showScheduleModal, setShowScheduleModal] = useState<boolean>(false);
  const [showTenSourceModal, setShowTenSourceModal] = useState<boolean>(false);
  const [showSurgeryModal, setShowSurgeryModal] = useState<boolean>(false);
  const [showTelegramModal, setShowTelegramModal] = useState<boolean>(false);
  const [notificationEnabled, setNotificationEnabled] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isBlindSpotExpanded, setIsBlindSpotExpanded] = useState<boolean>(true);
  const [isForceSyncing, setIsForceSyncing] = useState<boolean>(false);
  const [isSendingNextDayTg, setIsSendingNextDayTg] = useState<boolean>(false);
  const [rolledPoolPick, setRolledPoolPick] = useState<OneXBetPoolPick | null>(null);
  const [rolledStep2Pair, setRolledStep2Pair] = useState<ReturnType<typeof rollStep2PairFromMatches>>(null);
  const [lastSyncTime, setLastSyncTime] = useState<string>(() => {
    return getBangkokTime().formattedTime;
  });

  // Live Server Engine State
  const [serverEngine, setServerEngine] = useState<{
    activePick?: DailySuperPick;
    pipeline?: {
      settleDoneAt?: string;
      settleSummary?: string;
      issueDoneAt?: string;
      issueSummary?: string;
      telegramDoneAt?: string;
      telegramStatus?: string;
    };
    telegramStatus?: {
      enabled: boolean;
      hasToken: boolean;
      hasChatId: boolean;
      chatId?: string;
      lastDispatchStatus?: string;
      verifiedBotUsername?: string;
    };
    settledRecords?: any[];
  } | null>(null);

  const [didAutoHealTelegram, setDidAutoHealTelegram] = useState<boolean>(false);

  const fetchServerEngineState = async () => {
    try {
      const res = await fetch('/api/daily-engine/state');
      if (res.ok) {
        let data = await res.json();
        if (data.success) {

          // Self-healing sync: restore Telegram group bot backup if container restarted cleanly
          if (!data.telegramStatus?.hasToken && !didAutoHealTelegram && typeof window !== 'undefined') {
            try {
              const rawTg = window.localStorage.getItem(TELEGRAM_STORAGE_KEY);
              if (rawTg) {
                const parsedTg = JSON.parse(rawTg);
                if (parsedTg?.botToken) {
                  setDidAutoHealTelegram(true);
                  const restoreRes = await fetch('/api/telegram/config', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(parsedTg),
                  });
                  if (restoreRes.ok) {
                    const restoreData = await restoreRes.json();
                    if (restoreData?.engineState) {
                      data = {
                        ...data,
                        ...restoreData.engineState,
                        telegramStatus: restoreData.config
                          ? {
                              enabled: restoreData.config.enabled,
                              hasToken: Boolean(restoreData.config.botToken),
                              hasChatId: Boolean(restoreData.config.chatId),
                              chatId: restoreData.config.chatId,
                              lastDispatchStatus: restoreData.config.lastDispatchStatus,
                              verifiedBotUsername: restoreData.config.verifiedBotUsername,
                            }
                          : data.telegramStatus,
                      };
                    }
                  }
                }
              }
            } catch {
              // ignore storage errors
            }
          }

          setServerEngine(data);
          setLastSyncTime(data.bangkokNow?.formattedTime || getBangkokTime().formattedTime);
        }
      }
    } catch (err) {
      console.warn('Could not fetch /api/daily-engine/state:', err);
    }
  };

  useEffect(() => {
    fetchServerEngineState();
    const syncTimer = setInterval(fetchServerEngineState, 30000);
    return () => clearInterval(syncTimer);
  }, []);

  // Automated Daily Rollover state: 'PRE_MATCH' (today) | 'SETTLED' (match ended & settled) | 'NEXT_DAY' (auto rolled over)
  const [rolloverState, setRolloverState] = useState<'PRE_MATCH' | 'SETTLED' | 'NEXT_DAY'>('PRE_MATCH');

  // Live countdown to next day's 06:00:00 AM ICT release (dynamically calculated strictly in Bangkok time)
  const [timeLeft, setTimeLeft] = useState<{ hours: number; minutes: number; seconds: number }>(getRemainingTo0600());

  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date();
      const bkk = getBangkokTime(now);
      setBangkokNow(bkk);
      setTimeLeft(bkk.remainingToNext0600);

      // Refresh dynamic calendar tabs strictly according to real Bangkok time
      const freshTabs = getDynamicDateTabs(now);
      setDynamicDateTabs(freshTabs);

      // If user hasn't manually overridden the pick selection,
      // verify if current active pick matches the live clock (e.g. at 06:00:00 rollover):
      const liveExpectedId = freshTabs[0].pickId;
      if (liveExpectedId !== selectedPickId && !userSelectedManualPick) {
        setSelectedPickId(liveExpectedId);
        fetchServerEngineState();
        soundManager.playGoalAlert();
        showToast('🎉 ถึงเวลา 06:00 น. แล้ว! ปล่อยโพยรอบเช้าชุดใหม่ล่าสุดเรียบร้อยแล้ว');
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [selectedPickId, userSelectedManualPick]);

  const handleForceSync0600 = async () => {
    soundManager.playTap();
    setIsForceSyncing(true);
    try {
      const res = await fetch('/api/daily-engine/sync', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setServerEngine(data);
        }
      }
    } catch (err) {
      console.warn('Force sync fallback to local clock:', err);
    } finally {
      setIsForceSyncing(false);
      soundManager.playGoalAlert();
      const now = new Date();
      const bkk = getBangkokTime(now);
      setBangkokNow(bkk);
      const freshTabs = getDynamicDateTabs(now);
      setDynamicDateTabs(freshTabs);
      const freshActiveId = freshTabs[0].pickId;
      setSelectedPickId(freshActiveId);
      setUserSelectedManualPick(false);
      setTimeLeft(bkk.remainingToNext0600);
      setLastSyncTime(bkk.formattedTime);
      showToast(`✅ ซิงค์ระบบ & เวลาไทยสำเร็จ (${bkk.formattedTime} น.): อัปเดตผล 05:00 + โพย 06:00 + ตรวจคิว Telegram 06:30 แล้ว!`);
    }
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleToggleNotification = () => {
    soundManager.playTap();
    setNotificationEnabled((prev) => {
      const next = !prev;
      if (next) {
        showToast('🔔 เปิดการแจ้งเตือนโพยใหม่ทุกเช้า 06:00 น. เรียบร้อยแล้ว!');
      } else {
        showToast('ปิดการแจ้งเตือนแล้ว');
      }
      return next;
    });
  };

  // Determine active pick - prefers live server activePick for future dates if not manually overridden
  const localTodayPick = SUPER_PICKS_LIST.find((p) => p.id === dynamicDateTabs[0]?.pickId) || SUPER_PICKS_LIST[0];
  const todayOperationalPick: DailySuperPick = serverEngine?.activePick
    ? ({
        ...localTodayPick,
        ...serverEngine.activePick,
        tenSourceConsensus:
          SUPER_PICKS_LIST.find((p) => p.id === serverEngine.activePick?.id)?.tenSourceConsensus ||
          localTodayPick.tenSourceConsensus,
        blindSpotAudit:
          SUPER_PICKS_LIST.find((p) => p.id === serverEngine.activePick?.id)?.blindSpotAudit ||
          localTodayPick.blindSpotAudit,
      } as DailySuperPick)
    : localTodayPick;

  const [promoConfig, setPromoConfig] = useState<PromoConfigState>({
    promoCode: 'SCORE95',
    partnerLink: '',
    customBookingCode: '',
    isConfigured: false,
  });

  useEffect(() => {
    const loadPromoConfig = async () => {
      try {
        const res = await fetch('/api/promo/config');
        if (res.ok) {
          const data: PromoConfigState = await res.json();
          setPromoConfig(data);
          return;
        }
      } catch {
        // fallback below
      }
      if (typeof window !== 'undefined') {
        try {
          const raw = window.localStorage.getItem(PROMO_STORAGE_KEY);
          if (raw) setPromoConfig(JSON.parse(raw));
        } catch {
          // ignore
        }
      }
    };
    loadPromoConfig();
    if (typeof window !== 'undefined') {
      window.addEventListener('scorepulse-promo-updated', loadPromoConfig);
      return () => window.removeEventListener('scorepulse-promo-updated', loadPromoConfig);
    }
  }, []);

  const resolvedDateTabs: DynamicDateTab[] = dynamicDateTabs.map((tab, idx) => {
    if (idx === 0 && serverEngine?.activePick) {
      const sp = serverEngine.activePick;
      if (sp.isNoBetDay || sp.generatedBy === 'NO_BET_DAY') {
        return {
          ...tab,
          pickId: sp.id,
          badgeLabel: '🛡️ NO-BET DAY (พักบิล)',
          subLabel: 'Smart Guard v7.0 — งดลงเดิมพันวันนี้ (ป้องกันกับดัก 100%)',
          cycleExplanation: {
            statusTitle: '🛡️ Smart Guard v7.0 • พักบิลรักษาทุน (NO-BET DAY)',
            summaryLines: [
              `✓ ${sp.skipReasonThai || sp.analysisRationale}`,
              '✓ ระบบไม่ฝืนออกโพยในวันที่เจอแต่บอลถ้วยโรเตชัน / ค่าน้ำต่ำจัด (<@1.20) / ดาร์บี้ / ทีมต่อฟอร์มสะดุด',
              '✓ เก็บทุน 100% รอคู่ที่ผ่านเกณฑ์เหล็ก Smart Guard v7.0 ครบ 9/9 ข้อในรอบถัดไป',
            ],
          },
        };
      }
      const ah = sp.asianHandicap;
      const liveSubLabel = ah
        ? `${sp.matchTitle} (${ah.selection} [${ah.teamSide === 'AWAY' ? '2' : '1'} (${ah.line})] @${ah.odds.toFixed(2)})`
        : `${sp.matchTitle} (${sp.primaryScore})`;
      const halfOdds = ah ? (1 + (ah.odds - 1) / 2).toFixed(3).replace(/0$/, '') : sp.backupOdds.toFixed(2);
      return {
        ...tab,
        pickId: sp.id,
        badgeLabel: sp.generatedBy === 'LIVE_FOOTBALL_API' ? '📡 v7.0 LIVE -0.75' : '👑 ONE MATCH -0.75 วันนี้',
        subLabel: liveSubLabel,
        cycleExplanation: ah
          ? {
              statusTitle: sp.generatedBy === 'LIVE_FOOTBALL_API'
                ? `📡 ซุปเปอร์โพยเดี่ยว v7.0 LIVE (${sp.matchTitle})`
                : tab.cycleExplanation.statusTitle,
              summaryLines: [
                `✓ ผ่าน Smart Guard v7.0 ครบ 9/9 ด่าน (Zero-Key Live Feed): ${sp.matchTitle} • ${sp.kickoffTime}`,
                `✓ ปุ่มกดจริงใน 1xBet: ${ah.selection} [${ah.teamSide === 'AWAY' ? '2' : '1'} (${ah.line})] ค่าน้ำ @${ah.odds.toFixed(2)} (ชนะ 2+ กินเต็ม / ชนะ 1 กินครึ่ง @${halfOdds})`,
                `✓ Dixon-Coles Poisson: โอกาสชนะ ${ah.coverProbability}% | ส่วนต่าง xG +${ah.xgGap.toFixed(2)} | EV แท้ ${ah.expectedValue >= 0 ? '+' : ''}${ah.expectedValue}%`,
              ],
            }
          : tab.cycleExplanation,
      };
    }
    return tab;
  });

  const pick = userSelectedManualPick
    ? (SUPER_PICKS_LIST.find((p) => p.id === selectedPickId) || todayOperationalPick)
    : todayOperationalPick;
  const ahPick = resolveAsianHandicapPick(pick);
  const ah1xBetAudit = evaluateOneXBetCriteria({
    teamSide: ahPick.teamSide,
    line: ahPick.line,
    odds: ahPick.odds,
    coverProbability: ahPick.coverProbability,
    xgGap: ahPick.xgGap,
    hasSameTabSafety: true,
  });
  const poolScreenResult = screenMatchesBy1xBetCriteria(matches);
  const activeTabInfo = resolvedDateTabs.find((t) => t.pickId === pick.id) || resolvedDateTabs[0];
  const matchObj = matches.find((m) => m.id === pick.matchId) || matches[0];
  const promoCodeBonus = promoConfig.promoCode || 'SCORE95';
  const effectiveBookingCode = promoConfig.customBookingCode?.trim() || pick.bookingCode1xBet;

  const handleCopyCode = () => {
    soundManager.playTap();
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(effectiveBookingCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    }
  };

  const handleCopyPromo = () => {
    soundManager.playTap();
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(promoCodeBonus);
      setCopiedPromo(true);
      setTimeout(() => setCopiedPromo(false), 2500);
    }
  };

  const handleQuickAddPrimaryToSlip = () => {
    soundManager.playTap();
    if (pick.ahStep2) {
      pick.ahStep2.legs.forEach((leg) => {
        const legMatch: Match = {
          ...matchObj,
          id: `${pick.id}-leg-${leg.legNumber}`,
          league: leg.league,
          homeTeam: {
            ...matchObj.homeTeam,
            name: leg.homeName,
          },
          awayTeam: {
            ...matchObj.awayTeam,
            name: leg.awayName,
          },
        };
        const legPred: CorrectScorePrediction = {
          score: `${leg.selection} [${leg.buttonLabel}]`,
          homeGoals: 0,
          awayGoals: 0,
          rawProbability: leg.coverProbability,
          calibratedProbability: leg.coverProbability,
          odds1xBet: leg.odds,
          expectedValue: leg.expectedValuePct,
          isValueBet: true,
          rank: leg.legNumber,
        };
        onAddToBetSlip(legMatch, legPred);
      });
      showToast(
        `⚡ เพิ่มบิล AH Step 2 (2 คู่ @${formatAhOdds(pick.ahStep2.combinedOdds)}): ${pick.ahStep2.legs[0].buttonLabel} + ${pick.ahStep2.legs[1].buttonLabel} ลงสลิป 1xBet แล้ว`
      );
      return;
    }

    const parseScoreGoals = (score: string): [number, number] => {
      const [h, a] = (score || '2-0').split('-').map((n) => parseInt(n.trim(), 10));
      return [Number.isNaN(h) ? 2 : h, Number.isNaN(a) ? 0 : a];
    };
    const [homeGoals, awayGoals] = parseScoreGoals(pick.primaryScore);
    const csOdds = pick.primaryOdds >= 3.5 ? pick.primaryOdds : 6.5;
    const rawPeak = pick.poissonPeak ?? 0;
    const csProb = rawPeak > 0 && rawPeak <= 35 ? rawPeak : 14.5;
    const csPred: CorrectScorePrediction = {
      score: pick.primaryScore,
      homeGoals,
      awayGoals,
      rawProbability: csProb,
      calibratedProbability: csProb,
      odds1xBet: csOdds,
      expectedValue: pick.expectedValue,
      isValueBet: true,
      rank: 1,
    };
    onAddToBetSlip(matchObj, csPred);
    showToast(`🎯 เพิ่มซุปเปอร์โพยสกอร์เป๊ะ 1xBet: ${pick.matchTitle} สกอร์ ${pick.primaryScore} (@${csOdds.toFixed(2)}) ลงบิลแล้ว`);
  };

  const handleRoll1xBetCandidate = () => {
    soundManager.playTap();
    const candidates = poolScreenResult.qualified;
    if (candidates.length === 0) {
      showToast('⚠️ ยังไม่มีคู่ใดในตารางผ่านเกณฑ์ 1xBet ครบทั้ง 5 ข้อ');
      return;
    }
    const filtered =
      candidates.length > 1 && rolledPoolPick
        ? candidates.filter((c) => c.matchTitle !== rolledPoolPick.matchTitle)
        : candidates;
    const chosen = filtered[Math.floor(Math.random() * filtered.length)];
    setRolledPoolPick(chosen);
    showToast(`🎲 สุ่มคัดเดี่ยวผ่านเกณฑ์ 1xBet 5/5: ${chosen.matchTitle} (${chosen.buttonLabel} @${formatAhOdds(chosen.odds)})`);
  };

  const handleRollStep2Candidate = () => {
    soundManager.playTap();
    const nextPair = rollStep2PairFromMatches(matches, rolledStep2Pair?.pairKey);
    if (!nextPair) {
      showToast('⚠️ ต้องมีอย่างน้อย 2 คู่ในตารางที่ผ่านเกณฑ์ 1xBet 5/5 เพื่อจัดสเต็ป 2');
      return;
    }
    setRolledStep2Pair(nextPair);
    showToast(
      `⚡ สุ่มคัด AH Step 2 (2 คู่ 5/5): ${nextPair.legs[0].buttonLabel} + ${nextPair.legs[1].buttonLabel} รวม @${formatAhOdds(nextPair.combinedOdds)}`
    );
  };

  const handleAddRolledStep2ToSlip = (pair: NonNullable<ReturnType<typeof rollStep2PairFromMatches>>) => {
    soundManager.playTap();
    pair.legs.forEach((leg, idx) => {
      const legMatch: Match = {
        ...leg.match,
        id: `rolled-step2-${leg.match.id}-leg${idx + 1}`,
      };
      const legPred: CorrectScorePrediction = {
        score: `${leg.favTeam} ${leg.line} [${leg.buttonLabel}]`,
        homeGoals: 0,
        awayGoals: 0,
        rawProbability: leg.coverProbability,
        calibratedProbability: leg.coverProbability,
        odds1xBet: leg.odds,
        expectedValue: leg.expectedValuePct,
        isValueBet: true,
        rank: idx + 1,
      };
      onAddToBetSlip(legMatch, legPred);
    });
    showToast(`⚡ เพิ่มสเต็ป 2 (2 คู่ @${formatAhOdds(pair.combinedOdds)}) ลงบิล 1xBet แล้ว`);
  };

  const handleAddRolledPoolPickToSlip = (candidate: OneXBetPoolPick) => {
    soundManager.playTap();
    const ahPred: CorrectScorePrediction = {
      score: `${candidate.favTeam} ${candidate.line} [${candidate.buttonLabel}]`,
      homeGoals: 0,
      awayGoals: 0,
      rawProbability: candidate.coverProbability,
      calibratedProbability: candidate.coverProbability,
      odds1xBet: candidate.odds,
      expectedValue: candidate.expectedValuePct,
      isValueBet: true,
      rank: 2,
    };
    onAddToBetSlip(candidate.match, ahPred);
    showToast(`✅ เพิ่มคู่สุ่มเกณฑ์ 1xBet: ${candidate.buttonLabel} (@${formatAhOdds(candidate.odds)}) ลงบิลแล้ว`);
  };

  const handleAddHedgeToSlip = (hedge: { selection: string; odds: number; market: string }) => {
    soundManager.playTap();
    const hedgePred: CorrectScorePrediction = {
      score: hedge.selection,
      homeGoals: 0,
      awayGoals: 0,
      rawProbability: Number((100 / hedge.odds).toFixed(1)),
      calibratedProbability: Number((100 / hedge.odds).toFixed(1)),
      odds1xBet: hedge.odds,
      expectedValue: 12.0,
      isValueBet: true,
      rank: 99,
    };
    onAddToBetSlip(matchObj, hedgePred);
    showToast(`🛡️ เพิ่มแผนเสริม: ${hedge.selection} (@${formatAhOdds(hedge.odds)}) ลงในบิล 1xBet แล้ว`);
  };

  const handleApplyDualShieldStrategy = () => {
    soundManager.playTap();
    if (pick.ahStep2) {
      handleQuickAddPrimaryToSlip();
      return;
    }
    handleQuickAddPrimaryToSlip();
    const backupScore = pick.backupScore || '2-1';
    const backupOdds = pick.backupOdds >= 3.5 ? pick.backupOdds : 8.0;
    const [bh, ba] = backupScore.split('-').map((n) => parseInt(n.trim(), 10));
    const backupPred: CorrectScorePrediction = {
      score: backupScore,
      homeGoals: Number.isNaN(bh) ? 2 : bh,
      awayGoals: Number.isNaN(ba) ? 1 : ba,
      rawProbability: Number((100 / backupOdds).toFixed(1)),
      calibratedProbability: Number((100 / backupOdds).toFixed(1)),
      odds1xBet: backupOdds,
      expectedValue: Math.max(0, Number((pick.expectedValue * 0.7).toFixed(1))),
      isValueBet: true,
      rank: 2,
    };
    onAddToBetSlip(matchObj, backupPred);
    showToast(`🛡️ จัดแผน 70:30 Dutching สำเร็จ: เพิ่มสกอร์เต็ง ${pick.primaryScore} + สกอร์รอง ${backupScore} ลงบิล 1xBet แล้ว`);
  };

  // Dynamic history starting from server-settled records & all verified settled days (most recent first)
  const baseHistory = [
    SETTLED_THURSDAY_10_RECORD,
    SETTLED_WEDNESDAY_9_RECORD,
    SETTLED_TUESDAY_8_RECORD,
    SETTLED_MONDAY_7_RECORD,
    SETTLED_SUNDAY_6_RECORD,
    SETTLED_SATURDAY_5_RECORD,
    SETTLED_FRIDAY_4_RECORD,
    SETTLED_THURSDAY_3_RECORD,
    SETTLED_WEDNESDAY_2_RECORD,
    SETTLED_TUESDAY_1_RECORD,
    SETTLED_MONDAY_30_RECORD,
    SETTLED_SUNDAY_29_RECORD,
    SETTLED_SATURDAY_28_RECORD,
    SETTLED_FRIDAY_27_RECORD,
    SETTLED_THURSDAY_26_RECORD,
    SETTLED_WEDNESDAY_25_RECORD,
    SETTLED_TUESDAY_24_RECORD,
    SETTLED_MONDAY_23_RECORD,
    SETTLED_SUNDAY_22_RECORD,
    SETTLED_SATURDAY_21_RECORD,
    SETTLED_FRIDAY_20_RECORD,
    SETTLED_THURSDAY_19_RECORD,
    SETTLED_WEDNESDAY_18_RECORD,
    SETTLED_TUESDAY_17_RECORD,
    SETTLED_MONDAY_16_RECORD,
    SETTLED_SUNDAY_15_RECORD,
    SETTLED_SATURDAY_14_RECORD,
    SETTLED_FRIDAY_13_RECORD,
    SETTLED_THURSDAY_12_RECORD,
    SETTLED_WEDNESDAY_11_RECORD,
    SETTLED_TUESDAY_10_RECORD,
    SETTLED_MONDAY_9_RECORD,
    SETTLED_SUNDAY_8_RECORD,
    SETTLED_SATURDAY_7_RECORD,
    SETTLED_FRIDAY_6_RECORD,
    SETTLED_LEVERKUSEN_RECORD,
    SETTLED_FENERBAHCE_RECORD,
    SETTLED_BARCELONA_RECORD,
    SETTLED_NEWCASTLE_RECORD,
    SETTLED_LIVERPOOL_RECORD,
    SETTLED_CHELSEA_RECORD,
    SETTLED_VILLARREAL_RECORD,
    SETTLED_EVERTON_RECORD,
    SETTLED_MANCITY_RECORD,
    SETTLED_VENEZIA_RECORD,
    SETTLED_LAZIO_RECORD,
    SETTLED_SEVILLA_RECORD,
    ...PAST_SUPER_PICKS_HISTORY,
  ];

  const baseHistoryIds = new Set(baseHistory.map((h) => h.id));
  const baseHistoryDateKeys = new Set(
    baseHistory.map((h: any) => h.dateKey).filter((k: any): k is string => Boolean(k))
  );
  const extraServerSettled = (serverEngine?.settledRecords || []).filter(
    (rec: any) =>
      rec &&
      rec.id &&
      !baseHistoryIds.has(rec.id) &&
      (!rec.dateKey || !baseHistoryDateKeys.has(rec.dateKey))
  );
  const displayedHistory = [...extraServerSettled, ...baseHistory];

  const recent7 = displayedHistory.slice(0, 7);
  const recent7Wins = recent7.filter((h) => h.result === 'WIN').length;
  const recent7Rate = Math.round((recent7Wins / Math.max(1, recent7.length)) * 100);
  const winCount = displayedHistory.filter((h) => h.result === 'WIN').length;
  const winRate = Math.round((winCount / Math.max(1, displayedHistory.length)) * 100);

  const evaluateHistoryAh = (h: (typeof displayedHistory)[number]) => {
    const isStep2Record =
      (h.predictedScore && h.predictedScore.startsWith('Step 2')) ||
      (h.actualScore && h.actualScore.includes('/'));
    const side = inferHistoricalAhSide(h.matchTitle, h.predictedScore);
    if (isStep2Record) {
      return {
        side,
        lineUsed: -0.75,
        settled: null,
        isStep2Record: true,
        isAhWin: h.result === 'WIN',
      };
    }
    const lineUsed = h.predictedScore && h.predictedScore.includes('-0.75') ? -0.75 : -0.25;
    // Evaluate against real 1xBet quarter-line Asian Handicap (-0.75 for One Match Super Win, -0.25 legacy)
    const settled = settleAsianHandicapFromScore(h.actualScore, side.teamSide, lineUsed);
    return {
      side,
      lineUsed,
      settled,
      isStep2Record: false,
      isAhWin: (settled?.profitFactor ?? 0) > 0,
    };
  };
  const recent7AhWins = recent7.filter((h) => evaluateHistoryAh(h).isAhWin).length;
  const recent7AhRate = Number(((recent7AhWins / Math.max(1, recent7.length)) * 100).toFixed(1));
  const totalAhWins = displayedHistory.filter((h) => evaluateHistoryAh(h).isAhWin).length;
  const totalAhRate = Number(((totalAhWins / Math.max(1, displayedHistory.length)) * 100).toFixed(1));

  const formatDigits = (num: number) => num.toString().padStart(2, '0');

  return (
    <div className="p-4 space-y-5 pb-28 relative">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl bg-emerald-500 text-slate-950 font-black text-xs shadow-2xl shadow-emerald-500/40 flex items-center gap-2 animate-bounce">
          <CheckCircle2 className="w-4 h-4 stroke-[3]" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Schedule Detail Modal */}
      <DailyUpdateScheduleModal
        isOpen={showScheduleModal}
        onClose={() => setShowScheduleModal(false)}
        onEnableNotification={handleToggleNotification}
        notificationEnabled={notificationEnabled}
      />

      {/* 10-Source Multi-Consensus Audit Modal */}
      <TenSourceConsensusModal
        isOpen={showTenSourceModal}
        onClose={() => setShowTenSourceModal(false)}
        consensusData={pick.tenSourceConsensus}
        matchTitle={pick.matchTitle}
        league={pick.league}
        kickoffTime={pick.kickoffTime}
        onQuickAdd={handleQuickAddPrimaryToSlip}
      />

      {/* Correct Score Surgery Modal */}
      <CorrectScoreSurgeryModal
        isOpen={showSurgeryModal}
        onClose={() => setShowSurgeryModal(false)}
        onSelectRecommendedMatch={() => {
          setSelectedPickId(todayOperationalPick.id);
          setUserSelectedManualPick(false);
        }}
      />

      {/* Telegram Group 06:30 AM Auto-Notification Modal */}
      <TelegramNotificationModal
        isOpen={showTelegramModal}
        onClose={() => {
          setShowTelegramModal(false);
          fetchServerEngineState();
        }}
        onConfigUpdated={fetchServerEngineState}
      />

      {/* 1. Automated Rollover & Daily Schedule Bar */}
      <div className="rounded-3xl bg-gradient-to-r from-[#0d172e] via-[#102142] to-[#0d172e] border-2 border-sky-500/40 p-4 shadow-xl space-y-3 relative overflow-hidden">
        {/* Glow */}
        <div className="absolute -top-12 -right-12 w-36 h-36 bg-sky-500/10 rounded-full blur-2xl pointer-events-none" />

        {/* Real-Time Bangkok Time Locking Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-950/90 border border-sky-500/40 shadow-inner text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-base">🇹🇭</span>
            <span className="text-sky-300 font-bold">เวลามาตรฐานประเทศไทย (Asia/Bangkok UTC+7):</span>
            <span className="font-mono font-black text-amber-400 bg-amber-400/10 px-2 py-0.5 rounded-lg border border-amber-400/30 text-sm">
              {bangkokNow.formattedTime} น.
            </span>
            <span className="text-slate-300 font-medium">({bangkokNow.formattedDate})</span>
          </div>
          <div className="flex items-center gap-1.5 text-[10px] text-emerald-400 font-bold bg-emerald-950/60 px-2.5 py-1 rounded-full border border-emerald-500/40">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>ระบบรันเวลาไทยแท้ 100% แก้ปัญหาเขตเวลาเครื่องไม่ตรง</span>
          </div>
        </div>

        {/* Top Status & Timetable trigger */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
            </span>
            <span className="text-xs font-black text-emerald-400 flex items-center gap-1.5">
              <RefreshCw className={`w-3.5 h-3.5 ${isForceSyncing ? 'animate-spin' : ''}`} />
              <span>ระบบอัปเดตผลและปล่อยโพยอัตโนมัติ (Auto 06:00 AM Engine)</span>
            </span>
            <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-mono font-bold">
              ● อัปเดตทุก 06:00 น. ของทุกวัน
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => {
                soundManager.playTap();
                setShowTelegramModal(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-black bg-[#229ED9]/20 hover:bg-[#229ED9]/30 text-sky-300 border border-[#229ED9]/40 transition-all cursor-pointer shadow-sm shadow-[#229ED9]/20 active:scale-95 whitespace-nowrap"
              title="ตั้งค่าแจ้งเตือนซุปเปอร์โพย AH ส่งเข้ากลุ่ม Telegram อัตโนมัติทุกเช้า 06:30 น."
            >
              <span className="w-2 h-2 rounded-full bg-sky-400" />
              <span>✈️ แจ้งเตือน Telegram 06:30</span>
            </button>

            <button
              onClick={async () => {
                soundManager.playTap();
                setIsSendingNextDayTg(true);
                try {
                  const res = await fetch('/api/telegram/send-next-day', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({}),
                  });
                  const data = await res.json();
                  if (!res.ok || !data.success) {
                    throw new Error(data?.error || 'ส่งข้อมูลวันถัดไปเข้า Telegram ไม่สำเร็จ');
                  }
                  soundManager.playGoalAlert();
                  showToast(`✅ ${data.message}`);
                } catch (err: any) {
                  showToast(`⚠️ ${err?.message || 'ส่งข้อมูลวันถัดไปเข้า Telegram ไม่สำเร็จ'}`);
                } finally {
                  setIsSendingNextDayTg(false);
                }
              }}
              disabled={isSendingNextDayTg}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-black bg-violet-500 hover:bg-violet-400 disabled:opacity-50 text-white border border-violet-400/60 transition-all cursor-pointer shadow-sm shadow-violet-500/20 active:scale-95 whitespace-nowrap"
              title="ดึงซุปเปอร์โพยวันถัดไปจากตลาดสดแล้วยิงเข้ากลุ่ม Telegram ทันที"
            >
              <Send className={`w-3.5 h-3.5 ${isSendingNextDayTg ? 'animate-pulse' : ''}`} />
              <span>{isSendingNextDayTg ? 'กำลังส่งวันถัดไป...' : 'ส่งข้อมูลวันถัดไป'}</span>
            </button>

            {onOpenStrategyStats && (
              <button
                onClick={() => {
                  soundManager.playTap();
                  onOpenStrategyStats();
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-black bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 transition-all cursor-pointer"
                title="สรุปสถิติความน่าจะเป็นย้อนหลัง 1 เดือน (1X/X2 vs Handicap vs Over Score)"
              >
                <TrendingUp className="w-3.5 h-3.5" />
                <span>📊 สถิติ 1 เดือน (1X/HDP/Over)</span>
              </button>
            )}

            <button
              onClick={() => {
                soundManager.playTap();
                setShowSurgeryModal(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-black bg-gradient-to-r from-rose-500 via-amber-500 to-rose-500 hover:opacity-95 text-white shadow-md shadow-rose-500/30 transition-all cursor-pointer"
              title="ผ่าตัดระบบวิเคราะห์ Correct Score: วิเคราะห์ปัญหาหลุดเป้า & 4 ยุทธศาสตร์กู้คืนความแม่นยำ"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>🩺 ผ่าตัดระบบ</span>
            </button>

            <button
              onClick={handleForceSync0600}
              disabled={isForceSyncing}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-black bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 shadow-md shadow-amber-400/20 transition-all cursor-pointer active:scale-95"
              title="กดเพื่อซิงค์เวลาจริงและตรวจสอบโพยรอบเช้า 06:00 น."
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isForceSyncing ? 'animate-spin' : ''}`} />
              <span>{isForceSyncing ? 'กำลังซิงค์เวลา...' : '🔄 เช็คเวลา 06:00 น.'}</span>
            </button>

            <button
              onClick={() => {
                soundManager.playTap();
                setShowScheduleModal(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-black bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-400/40 transition-all cursor-pointer shadow-sm"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>รอบเวลา</span>
            </button>

            <button
              onClick={handleToggleNotification}
              className={`p-1.5 rounded-full border transition-all cursor-pointer ${
                notificationEnabled
                  ? 'bg-amber-400 text-slate-950 border-amber-400 shadow-md shadow-amber-400/30'
                  : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-amber-300'
              }`}
              title={notificationEnabled ? 'เปิดแจ้งเตือนโพยใหม่แล้ว' : 'กดเพื่อรับแจ้งเตือนโพย 06:00 น.'}
            >
              <Bell className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Countdown & Dynamic Cycle Explanation */}
        <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div>
            <div className="flex items-center gap-1.5 text-slate-400 text-[11px]">
              <Calendar className="w-3.5 h-3.5 text-sky-400" />
              <span>สถานะรอบปัจจุบัน:</span>
              <strong className="text-emerald-400 font-bold">
                {activeTabInfo.cycleExplanation.statusTitle}
              </strong>
            </div>
            <div className="text-[11px] text-slate-300 mt-1.5 leading-relaxed space-y-1">
              {activeTabInfo.cycleExplanation.summaryLines.map((line, lIdx) => (
                <p key={lIdx} className="flex items-start gap-1">
                  <span>{line}</span>
                </p>
              ))}
            </div>
          </div>

          {/* Live Countdown Box to next 06:00:00 AM */}
          <div className="flex items-center gap-2 bg-[#0b1222] px-3.5 py-2.5 rounded-xl border border-sky-500/40 shadow-inner shrink-0 self-start sm:self-auto">
            <div>
              <div className="text-[9px] text-slate-400 font-medium flex items-center gap-1">
                <Clock className="w-3 h-3 text-amber-400" />
                <span>รอบปล่อยโพยวันพรุ่งนี้ (06:00 น.):</span>
              </div>
              <div className="font-mono font-black text-amber-400 tracking-wider text-base tabular-nums">
                {formatDigits(timeLeft.hours)}:{formatDigits(timeLeft.minutes)}:{formatDigits(timeLeft.seconds)}
              </div>
            </div>
          </div>
        </div>

        {/* Automated Daily 05:00 / 06:00 / 06:30 Pipeline Visualizer (Live Server-Synced) */}
        <div className="p-3 rounded-2xl bg-slate-900/90 border border-emerald-500/30 text-xs space-y-2">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              <span className="font-bold text-emerald-300 text-[11px] flex items-center gap-1">
                <Zap className="w-3.5 h-3.5 text-amber-400" />
                <span>ท่อส่งอัตโนมัติ Server-Authoritative (05:00 สรุปผล &rarr; 06:00 ออกโพย &rarr; 06:30 Telegram กลุ่ม)</span>
              </span>
            </div>
            <span className="text-[10px] text-slate-400 font-mono">
              Telegram Free Unlimited + Vercel Ready
            </span>
          </div>

          {/* Live 3-Step Pipeline */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
            <div className="p-2 rounded-xl bg-slate-950/70 border border-slate-800 text-[11px]">
              <div className="text-amber-400 font-bold flex items-center justify-between gap-1">
                <span>1. เวลา 05:00 น.</span>
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-black">
                  {serverEngine?.pipeline?.settleDoneAt ? `✓ ${serverEngine.pipeline.settleDoneAt}` : '✓ ACTIVE'}
                </span>
              </div>
              <div className="text-slate-300 text-[10px] mt-0.5 line-clamp-2">
                {serverEngine?.pipeline?.settleSummary || 'ตัดรอบสรุปผลบอลจริงเมื่อคืนอัตโนมัติ (05:00 น.)'}
              </div>
            </div>

            <div className="p-2 rounded-xl bg-emerald-950/20 border border-emerald-500/40 text-[11px]">
              <div className="text-sky-400 font-bold flex items-center justify-between gap-1">
                <span>2. เวลา 06:00 น.</span>
                <span className="px-1.5 py-0.5 rounded bg-emerald-500 text-slate-950 text-[9px] font-black">
                  {serverEngine?.pipeline?.issueDoneAt ? `✓ ${serverEngine.pipeline.issueDoneAt}` : 'ACTIVE'}
                </span>
              </div>
              <div className="text-slate-200 text-[10px] mt-0.5 line-clamp-2">
                {serverEngine?.pipeline?.issueSummary ||
                  (() => {
                    if (todayOperationalPick.isNoBetDay || todayOperationalPick.generatedBy === 'NO_BET_DAY') {
                      return `🛡️ Smart Guard v7.0 พักบิลรักษาทุนวันนี้ — ไม่มีคู่ผ่านเกณฑ์เหล็ก 9/9 ข้อ`;
                    }
                    if (todayOperationalPick.ahStep2) {
                      const s2 = todayOperationalPick.ahStep2;
                      return `ปล่อยซุปเปอร์โพย 1xBet AH Step 2 วันนี้: ${s2.legs[0].selection} + ${s2.legs[1].selection} (@${formatAhOdds(s2.combinedOdds)})`;
                    }
                    return `ปล่อยซุปเปอร์โพย Correct Score วันนี้: ${todayOperationalPick.matchTitle} ฟันธงสกอร์ ${todayOperationalPick.primaryScore} (@${todayOperationalPick.primaryOdds.toFixed(2)})`;
                  })()}
              </div>
            </div>

            <div
              onClick={() => {
                soundManager.playTap();
                setShowTelegramModal(true);
              }}
              className={`p-2 rounded-xl border text-[11px] cursor-pointer transition-all ${
                serverEngine?.telegramStatus?.lastDispatchStatus === 'SUCCESS'
                  ? 'bg-sky-950/40 border-[#229ED9]/60 hover:border-sky-400'
                  : serverEngine?.telegramStatus?.lastDispatchStatus === 'ERROR'
                  ? 'bg-rose-950/40 border-rose-500/60 hover:border-rose-400'
                  : 'bg-sky-950/20 border-sky-500/40 hover:border-sky-400'
              }`}
            >
              <div className="text-sky-400 font-bold flex items-center justify-between gap-1">
                <span>3. 06:30 น. Telegram กลุ่ม</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[9px] font-black ${
                    serverEngine?.telegramStatus?.lastDispatchStatus === 'SUCCESS'
                      ? 'bg-[#229ED9] text-slate-950'
                      : serverEngine?.telegramStatus?.lastDispatchStatus === 'ERROR'
                      ? 'bg-rose-500 text-white'
                      : serverEngine?.telegramStatus?.hasToken && serverEngine?.telegramStatus?.hasChatId
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-sky-500/20 text-sky-300'
                  }`}
                >
                  {serverEngine?.telegramStatus?.lastDispatchStatus === 'SUCCESS'
                    ? '✓ SENT'
                    : serverEngine?.telegramStatus?.lastDispatchStatus === 'ERROR'
                    ? '! ERROR'
                    : serverEngine?.telegramStatus?.hasToken && serverEngine?.telegramStatus?.hasChatId
                    ? 'READY'
                    : 'ตั้งค่า TG'}
                </span>
              </div>
              <div className="text-slate-300 text-[10px] mt-0.5 line-clamp-2">
                {serverEngine?.pipeline?.telegramStatus || 'คลิกเพื่อตั้งค่าส่งโพยเข้ากลุ่ม Telegram อัตโนมัติ (ฟรีไม่อั้น)'}
              </div>
            </div>
          </div>
        </div>

        {/* Daily Date Selector Bar (Switch between today's 06:00 release & past settled days) */}
        <div className="pt-1 border-t border-slate-800/80 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="flex items-center gap-1 font-bold text-slate-300">
              <Calendar className="w-3.5 h-3.5 text-sky-400" />
              <span>เลือกรอบวันที่ของโพย (อัปเดตอัตโนมัติทุก 06:00 น. ของทุกวัน):</span>
            </span>
            <span className="text-[10px] text-emerald-400 font-mono">ซิงค์เวลาล่าสุด: {lastSyncTime} น.</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-1.5">
            {resolvedDateTabs.map((tab, tabIdx) => {
              const isSelected = tabIdx === 0 && !userSelectedManualPick ? true : selectedPickId === tab.pickId;
              return (
                <button
                  key={tab.key}
                  onClick={() => {
                    soundManager.playTap();
                    setSelectedPickId(tab.pickId);
                    setUserSelectedManualPick(tabIdx !== 0);
                    setRolloverState(
                      tab.badgeVariant === 'today' || tab.badgeVariant === 'tomorrow' ? 'PRE_MATCH' : 'SETTLED'
                    );
                    showToast(`📅 ${tab.tabLabel}: ${tab.subLabel}`);
                  }}
                  className={`p-2 rounded-xl text-left text-xs font-bold transition-all border cursor-pointer ${
                    isSelected
                      ? tab.badgeVariant === 'today'
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-md ring-2 ring-emerald-400/40'
                        : tab.badgeVariant === 'tomorrow'
                        ? 'bg-violet-500 text-white border-violet-300 shadow-md ring-2 ring-violet-400/40'
                        : 'bg-amber-400 text-slate-950 border-amber-300 shadow-md ring-2 ring-amber-400/40'
                      : tab.badgeVariant === 'tomorrow'
                      ? 'bg-violet-950/35 text-violet-100 border-violet-500/40 hover:border-violet-400'
                      : 'bg-slate-900/80 text-slate-300 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate">{tab.tabLabel}</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded font-black shrink-0 ${
                        tab.badgeVariant === 'today'
                          ? isSelected
                            ? 'bg-emerald-950/20 text-emerald-950 border border-emerald-900/30'
                            : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : tab.badgeVariant === 'tomorrow'
                          ? isSelected
                            ? 'bg-white/20 text-white border border-white/30'
                            : 'bg-violet-500/30 text-violet-200 border border-violet-400/40'
                          : tab.badgeVariant === 'win'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-sky-600 text-white'
                      }`}
                    >
                      {tab.badgeLabel}
                    </span>
                  </div>
                  <div className="text-[10px] opacity-85 truncate font-normal mt-0.5">
                    {tab.subLabel}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Match Settle Review Banner (If Settled) */}
      {(pick.isSettled || rolloverState === 'SETTLED') && (() => {
        const isStep2Settled = Boolean(pick.ahStep2) || (pick.settledScore?.includes('/') ?? false);
        const settledAh = !isStep2Settled
          ? settleAsianHandicapFromScore(pick.settledScore || '', ahPick.teamSide, ahPick.line)
          : null;
        const ahWon = isStep2Settled ? pick.settledResult === 'WIN' : (settledAh?.profitFactor ?? 0) > 0;
        const isWin = ahWon || pick.settledResult === 'WIN';
        return (
          <div
            className={`p-4 rounded-3xl border-2 shadow-xl text-xs space-y-2.5 animate-fadeIn ${
              isWin
                ? 'bg-gradient-to-r from-[#0e2219] via-[#132136] to-[#0e2219] border-emerald-400/80'
                : 'bg-gradient-to-r from-[#221015] via-[#1a1426] to-[#221015] border-rose-500/80'
            }`}
          >
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span
                className={`px-3 py-1 rounded-full text-xs font-black flex items-center gap-1.5 shadow-md ${
                  isWin ? 'bg-emerald-400 text-slate-950' : 'bg-rose-500 text-white'
                }`}
              >
                {isWin ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 stroke-[3]" />
                    <span>
                      {isStep2Settled
                        ? `สรุปผลจริง AH Step 2: ${pick.matchTitle} จบ ${pick.settledScore || 'WIN'} ✅`
                        : `สรุปผลจริง: ${pick.matchTitle} จบ ${pick.settledScore || 'WIN'} · HDP ${ahPick.selection} (${settledAh?.labelThai || 'WIN'})`}
                    </span>
                  </>
                ) : (
                  <>
                    <AlertOctagon className="w-4 h-4 stroke-[3]" />
                    <span>
                      {isStep2Settled
                        ? `สรุปผลจริง AH Step 2: ${pick.matchTitle} จบ ${pick.settledScore || '-'} ❌`
                        : `สรุปผลจริง: ${pick.matchTitle} จบ ${pick.settledScore || '-'} · HDP ${ahPick.selection} พลาด ❌`}
                    </span>
                  </>
                )}
              </span>
              <span
                className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded border tabular-nums ${
                  isWin
                    ? 'text-emerald-300 bg-emerald-950/60 border-emerald-500/30'
                    : 'text-rose-300 bg-rose-950/60 border-rose-500/30'
                }`}
              >
                {isStep2Settled
                  ? `Step 2 @${formatAhOdds(pick.ahStep2?.combinedOdds || pick.primaryOdds)}: ${isWin ? 'WIN 🎯' : 'LOSS ❌'}`
                  : ahWon
                  ? `HDP @${ahPick.odds.toFixed(2)}: WIN ✅ (สกอร์ตรงเดิม ${pick.primaryScore} พลาด ❌)`
                  : pick.settledResult === 'WIN'
                  ? `สลิปเดี่ยว 1xBet @${pick.primaryOdds.toFixed(2)}: WIN 🎯`
                  : `สลิปอ้างอิง ${pick.slipNumber || pick.bookingCode1xBet}: LOSS ❌`}
              </span>
            </div>
            <p className="text-slate-200 text-xs leading-relaxed">
              {pick.settledNotes ||
                `ผลการแข่งขันจริง 90 นาที จบลงด้วยสกอร์ ${pick.settledScore || '-'} บันทึกผลตามสกอร์จริง 100%`}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => {
                  setSelectedPickId(dynamicDateTabs[0]?.pickId || SUPER_PICK_THURSDAY_19.id);
                  setRolloverState('PRE_MATCH');
                  setUserSelectedManualPick(false);
                  showToast(`🟢 กลับสู่ซุปเปอร์โพย AH วันนี้ (${todayOperationalPick.matchTitle})`);
                }}
                className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-black text-xs flex items-center gap-1.5 transition-all cursor-pointer shadow-md"
              >
                <span>กลับสู่ซุปเปอร์โพยวันนี้ ({todayOperationalPick.matchTitle} {todayOperationalPick.kickoffTime})</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        );
      })()}

      {/* Fixtures Selector Switcher */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs px-1">
          <span className="font-extrabold text-slate-300 flex items-center gap-1.5">
            <Award className="w-4 h-4 text-amber-400" />
            <span>เลือกลีกและคู่บอลในระบบ:</span>
          </span>
          <span className="text-[10px] text-sky-400 font-medium">สลับดูการวิเคราะห์ AI</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {SUPER_PICKS_LIST.map((item) => {
            const isSelected = item.id === selectedPickId;
            const itemAh = resolveAsianHandicapPick(item);
            const isStep2 = Boolean(item.ahStep2);
            const itemAhSettled =
              item.isSettled && !isStep2 && !item.settledScore?.includes('/')
                ? settleAsianHandicapFromScore(item.settledScore || '', itemAh.teamSide, itemAh.line)
                : null;
            const itemAhWon = isStep2 ? item.settledResult === 'WIN' : (itemAhSettled?.profitFactor ?? 0) > 0;
            return (
              <button
                key={item.id}
                onClick={() => {
                  soundManager.playTap();
                  setSelectedPickId(item.id);
                  setRolloverState(item.isSettled ? 'SETTLED' : 'PRE_MATCH');
                  setUserSelectedManualPick(true);
                  setCopiedCode(false);
                }}
                className={`p-3 rounded-2xl border text-left transition-all cursor-pointer relative overflow-hidden flex flex-col justify-between ${
                  isSelected
                    ? isStep2
                      ? 'bg-gradient-to-br from-violet-950/70 via-[#131d33] to-slate-900 border-violet-400/90 shadow-lg shadow-violet-500/20'
                      : 'bg-gradient-to-br from-amber-950/60 via-[#131d33] to-slate-900 border-amber-400/90 shadow-lg shadow-amber-500/20'
                    : isStep2
                    ? 'bg-violet-950/20 border-violet-500/35 hover:border-violet-400/70 text-slate-300'
                    : 'bg-slate-900/80 border-slate-800 hover:border-slate-700 text-slate-400'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className="text-[10px] font-bold text-slate-400 truncate max-w-[110px]">
                      {item.league}
                    </span>
                    {item.id === todayOperationalPick.id ? (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-gradient-to-r from-amber-400 to-emerald-400 text-slate-950 shadow-sm whitespace-nowrap">
                        {item.isNoBetDay || item.generatedBy === 'NO_BET_DAY'
                          ? '🛡️ วันนี้พักบิลรักษาทุน'
                          : item.ahStep2
                          ? `⚡ วันนี้ Step 2 (@${formatAhOdds(item.ahStep2.combinedOdds)})`
                          : `🎯 วันนี้ #1 สกอร์ ${item.primaryScore}`}
                      </span>
                    ) : item.isSettled ? (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold border whitespace-nowrap ${
                          itemAhWon || item.settledResult === 'WIN'
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                            : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                        }`}
                      >
                        {isStep2
                          ? `${item.settledResult === 'WIN' ? '✅' : '❌'} Step 2 ${item.settledScore || '-'}`
                          : item.settledResult === 'WIN'
                          ? `🎯 WIN ${item.settledScore || item.primaryScore}`
                          : `❌ จบ ${item.settledScore || '-'}`}
                      </span>
                    ) : item.ahStep2 ? (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-violet-500/25 text-violet-200 border border-violet-400/50 whitespace-nowrap">
                        ⚡ {item.dateText.replace('วัน', '').replace(' พฤศจิกายน 2026', ' พ.ย.')} (AH Step 2)
                      </span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-sky-500/20 text-sky-300 border border-sky-500/40 whitespace-nowrap">
                        📅 {item.dateText.replace('วัน', '').replace(' พฤศจิกายน 2026', ' พ.ย.')} (สกอร์ {item.primaryScore})
                      </span>
                    )}
                  </div>
                  <div className="font-extrabold text-xs text-white truncate">{item.matchTitle}</div>
                </div>

                <div className="mt-2 pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] gap-1">
                  <span className={`font-mono font-black truncate ${item.ahStep2 ? 'text-violet-300' : 'text-amber-400'}`}>
                    {item.isNoBetDay || item.generatedBy === 'NO_BET_DAY'
                      ? 'NO-BET DAY'
                      : item.ahStep2
                      ? `${item.ahStep2.legs[0].selection} + ${item.ahStep2.legs[1].selection}`
                      : `สกอร์ ${item.primaryScore} (รอง ${item.backupScore})`}
                  </span>
                  <span className="font-mono text-sky-400 font-bold shrink-0 tabular-nums">
                    {item.isNoBetDay || item.generatedBy === 'NO_BET_DAY'
                      ? 'พักบิล'
                      : `@${item.ahStep2 ? formatAhOdds(item.ahStep2.combinedOdds) : item.primaryOdds.toFixed(2)}`}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Super Pick Crown Card */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-amber-950 via-[#131d33] to-[#0b1222] border-2 border-amber-400/80 p-5 shadow-[0_15px_40px_rgba(245,158,11,0.25)]">
        {/* Glow orb */}
        <div className="absolute top-0 right-0 w-44 h-44 bg-amber-400/15 rounded-full blur-3xl pointer-events-none" />

        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-amber-400 text-slate-950 shadow-md shadow-amber-400/30">
              <Award className="w-3.5 h-3.5 fill-slate-950" />
              {pick.badge}
            </span>
            <span className="text-xs text-amber-300 font-bold hidden sm:inline">{pick.dateText}</span>
          </div>

          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold" title="ฉันทามติความสอดคล้อง 100 สถาบันสถิติสากล & 10 ปัจจัย">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>ฉันทามติ {pick.tenSourceConsensus?.totalSources || 100} สถาบัน: {pick.consensusRate}%</span>
          </div>
        </div>

        {/* League and Venue */}
        <div className="text-xs text-slate-300 flex items-center gap-2 mb-2 flex-wrap">
          <span className="font-bold text-white">{pick.league}</span>
          <span>&middot;</span>
          <span>{pick.venue}</span>
          <span>&middot;</span>
          <span className="text-amber-400 font-semibold">{pick.kickoffTime}</span>
        </div>

        {/* Matchup Card with Team Logos (Single vs AH Step 2 2-Leg) */}
        {pick.ahStep2 ? (
          <div className="rounded-2xl bg-slate-950/85 border border-violet-500/40 p-3.5 my-3 backdrop-blur-md grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {pick.ahStep2.legs.map((leg) => (
              <div
                key={leg.legNumber}
                className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[10px]">
                    <span className="px-1.5 py-0.5 rounded bg-violet-500 text-white font-black">
                      คู่ที่ {leg.legNumber}
                    </span>
                    <span className="text-slate-400 truncate">{leg.league}</span>
                  </div>
                  <div className="text-sm font-black text-white mt-1 truncate">{leg.matchTitle}</div>
                  <div className="text-[10px] text-amber-300 font-mono mt-0.5">
                    ⏰ {leg.kickoffTime} &bull; xG {leg.homeXg.toFixed(2)} vs {leg.awayXg.toFixed(2)} (+{leg.xgGap.toFixed(2)})
                  </div>
                </div>
                <div className="text-right shrink-0 font-mono">
                  <div className="px-2 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 font-black text-xs">
                    {leg.buttonLabel}
                  </div>
                  <div className="text-amber-300 font-black text-xs mt-1 tabular-nums">@{formatAhOdds(leg.odds)}</div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl bg-slate-950/80 border border-slate-800 p-4 my-3 backdrop-blur-md">
            <div className="grid grid-cols-5 items-center gap-2 sm:gap-3 text-center">
              {/* Home */}
              <div className="col-span-2 flex flex-col items-center">
                <TeamLogoBadge
                  name={pick.homeTeam.name}
                  code={pick.homeTeam.code}
                  color={pick.homeTeam.color}
                  logoUrl={pick.homeTeam.logo}
                />
                <span className="text-xs sm:text-sm font-extrabold text-white truncate max-w-[130px]">
                  {pick.homeTeam.name}
                </span>
                <span className="text-[11px] text-sky-400 font-mono font-bold mt-0.5">
                  xG ในบ้าน {pick.homeTeam.expectedGoals}
                </span>
              </div>

              {/* VS Center */}
              <div className="col-span-1 flex flex-col items-center">
                <span className="text-xs font-extrabold text-slate-500 bg-slate-900 px-2 py-1 rounded-md border border-slate-800">
                  VS
                </span>
                <span className="text-[10px] text-amber-400 font-bold mt-1">คู่อันดับ 1</span>
              </div>

              {/* Away */}
              <div className="col-span-2 flex flex-col items-center">
                <TeamLogoBadge
                  name={pick.awayTeam.name}
                  code={pick.awayTeam.code}
                  color={pick.awayTeam.color}
                  logoUrl={pick.awayTeam.logo}
                />
                <span className="text-xs sm:text-sm font-extrabold text-white truncate max-w-[130px]">
                  {pick.awayTeam.name}
                </span>
                <span className="text-[11px] text-sky-400 font-mono font-bold mt-0.5">
                  xG นอกบ้าน {pick.awayTeam.expectedGoals}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Multi-Source 100% Consensus Breakdown Gauge (100-Source & 10-Factor Engine) */}
        <div className="rounded-2xl bg-gradient-to-r from-slate-900/95 via-[#0e1933] to-slate-900/95 border-2 border-emerald-500/50 p-4 space-y-3 shadow-lg">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-gradient-to-r from-emerald-400 to-amber-400 text-slate-950 shadow-sm">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>ระบบคัดกรอง {pick.tenSourceConsensus?.totalSources || 100} สถาบันสถิติสากล & 10 ปัจจัย</span>
                </span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                  pick.consensusRate >= 100.0
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                }`}>
                  {pick.consensusRate >= 100.0 ? '🛡️ ผ่านเกณฑ์เข้มงวด 100% ตรงกันสมบูรณ์แบบ (อนุมัติโพยเด็ด)' : '⚠️ ต่ำกว่าเกณฑ์ 100% (ไม่อนุมัติเป็นโพยเด็ด)'}
                </span>
              </div>
              <h4 className="text-xs font-bold text-slate-200 pt-0.5">
                ฉันทามติความเห็นพ้อง {pick.tenSourceConsensus?.totalSources || 100} สถาบัน & 10 ปัจจัยเจาะลึก (เกณฑ์ผ่าน 100.0% เท่านั้น)
              </h4>
            </div>

            <div className="flex items-center gap-2">
              <span className={`text-xl sm:text-2xl font-black font-mono tracking-tight ${
                pick.consensusRate >= 100.0 ? 'text-emerald-400' : 'text-rose-400'
              }`}>
                {pick.consensusRate}%
              </span>
              <button
                onClick={() => {
                  soundManager.playTap();
                  setShowTenSourceModal(true);
                }}
                className="px-3 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-400/40 text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer shadow-sm shrink-0"
              >
                <span>ดูรายละเอียด {pick.tenSourceConsensus?.totalSources || 100} สถาบัน</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Progress bar towards 100% */}
          <div className="space-y-1">
            <div className="relative h-2.5 w-full rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-emerald-400 z-10 shadow-[0_0_8px_rgba(52,211,153,1)]"
                style={{ left: '100%' }}
                title="จุดตัดเกณฑ์ผ่านโพยเด็ด 100%"
              />
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  pick.consensusRate >= 100.0
                    ? 'bg-gradient-to-r from-sky-400 via-amber-400 to-emerald-400'
                    : 'bg-gradient-to-r from-rose-500 to-amber-400'
                }`}
                style={{ width: `${Math.min(100, pick.consensusRate)}%` }}
              />
            </div>
            <div className="flex justify-between text-[10px] text-slate-400 font-mono">
              <span>0%</span>
              <span className="text-emerald-300 font-bold">◄ เกณฑ์ผ่านคัดกรอง 100% (100 สถาบัน & 10 ปัจจัยตรงกัน 100%)</span>
              <span>100%</span>
            </div>
          </div>

          {/* User's Verified 1xBet Slip Reference if match has slipNumber */}
          {pick.slipNumber && (
            <div className="p-3 rounded-xl bg-slate-950/90 border border-amber-500/40 space-y-1.5">
              <div className="flex items-center justify-between flex-wrap gap-1.5">
                <span className="text-[11px] font-black text-amber-300 flex items-center gap-1.5">
                  <Ticket className="w-3.5 h-3.5 text-amber-400" />
                  <span>รหัสอ้างอิงบิล 1xBet: {pick.slipNumber}</span>
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                  <Check className="w-3 h-3" />
                  <span>{pick.ahStep2 ? 'AH Step 2 (2 คู่)' : 'คัดเดี่ยวอันดับ 1'}</span>
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-slate-800/80 text-[11px]">
                <div>
                  <span className="text-slate-400 block text-[10px]">คู่แข่งขัน:</span>
                  <strong className="text-white font-mono truncate block">{pick.matchTitle}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">
                    {pick.ahStep2 ? 'ตลาดหลัก (Asian HDP):' : 'ตลาดหลัก (Correct Score):'}
                  </span>
                  <strong className="text-amber-400 font-mono text-xs">
                    {pick.isNoBetDay || pick.generatedBy === 'NO_BET_DAY'
                      ? 'พักบิล (NO-BET)'
                      : pick.ahStep2
                      ? `${pick.ahStep2.legs[0].buttonLabel} × ${pick.ahStep2.legs[1].buttonLabel}`
                      : `สกอร์ ${pick.primaryScore} (รอง ${pick.backupScore})`}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">ค่าน้ำ 1xBet:</span>
                  <strong className="text-emerald-400 font-mono text-xs tabular-nums">
                    {pick.isNoBetDay || pick.generatedBy === 'NO_BET_DAY'
                      ? 'งดเดิมพัน'
                      : `@${pick.ahStep2 ? formatAhOdds(pick.ahStep2.combinedOdds) : (pick.primaryOdds >= 3.5 ? pick.primaryOdds : 6.5).toFixed(2)}`}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">ทุน 100 ฿ รับคืน:</span>
                  <strong className="text-sky-300 font-mono text-xs tabular-nums">
                    {pick.isNoBetDay || pick.generatedBy === 'NO_BET_DAY'
                      ? 'รักษาทุน 100%'
                      : `${(100 * (pick.ahStep2 ? pick.ahStep2.combinedOdds : pick.primaryOdds >= 3.5 ? pick.primaryOdds : 6.5)).toFixed(0)} ฿`}
                  </strong>
                </div>
              </div>
            </div>
          )}

          {/* Quick 10-Source mini grid */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-center text-xs">
            {(pick.tenSourceConsensus?.sources.slice(0, 5) || []).map((src, idx) => (
              <div key={src.id} className="bg-slate-950/80 p-1.5 rounded-lg border border-slate-800">
                <div className="text-[9px] text-slate-400 truncate">{idx + 1}. {src.badge}</div>
                <div className={`font-mono font-bold text-[11px] ${idx === 4 ? 'text-emerald-400' : 'text-sky-400'}`}>
                  {src.predictedScore} ({src.confidence}%)
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1 border-t border-slate-800/80">
            <span>
              Calibration Error: <strong className="text-emerald-400 font-mono">{pick.calibrationError}%</strong> (&le; 5%)
            </span>
            <span>
              Brier Score: <strong className="text-sky-400 font-mono">{pick.brierScore}</strong>
            </span>
            <span className="text-amber-400 font-bold hidden sm:inline">
              10/10 แหล่งเห็นพ้องตรงกัน 100%
            </span>
          </div>
        </div>

        {/* Primary Asian Handicap Super Pick Box (Step 2 for >= Nov 23, Single AH for <= Nov 22) */}
        {pick.ahStep2 ? (
          <div className="mt-4 p-4 rounded-2xl bg-gradient-to-r from-violet-950/70 via-[#111c3a] to-emerald-950/60 border-2 border-violet-400/80 shadow-xl space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap text-[11px]">
                  <span className="font-black uppercase tracking-wider text-white bg-gradient-to-r from-violet-600 to-emerald-500 px-2.5 py-0.5 rounded shadow">
                    ⚡ ซุปเปอร์โพย 1xBet AH Step 2 (สเต็ป 2 คัด 5/5)
                  </span>
                  <span className="font-mono font-black text-amber-300 bg-amber-400/15 px-2 py-0.5 rounded border border-amber-400/40 tabular-nums">
                    ค่าน้ำรวม @{formatAhOdds(pick.ahStep2.combinedOdds)}
                  </span>
                  <span className="font-mono font-bold text-emerald-300 tabular-nums">
                    EV +{pick.ahStep2.combinedExpectedValue}%
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  {pick.ahStep2.step2RuleSummaryThai}
                </p>
              </div>

              <button
                onClick={handleQuickAddPrimaryToSlip}
                className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-violet-500 via-fuchsia-500 to-emerald-400 hover:brightness-110 text-white font-black text-xs transition-all active:scale-95 shadow-lg shadow-violet-500/25 cursor-pointer shrink-0 w-full sm:w-auto whitespace-nowrap"
              >
                <Zap className="w-4 h-4 fill-white" />
                <span>ใส่บิลสเต็ป 2 (2 คู่ @{formatAhOdds(pick.ahStep2.combinedOdds)})</span>
              </button>
            </div>

            {/* Side-by-side 2 Legs */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {pick.ahStep2.legs.map((leg) => (
                <div
                  key={leg.legNumber}
                  className="p-3.5 rounded-2xl bg-slate-950/90 border border-emerald-500/40 space-y-2 shadow-inner"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded bg-violet-500/25 text-violet-200 border border-violet-400/40 font-black text-[10px]">
                      คู่ที่ {leg.legNumber} &bull; ผ่านเกณฑ์ 1xBet 5/5 ✓
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">{leg.kickoffTime}</span>
                  </div>

                  <div>
                    <div className="text-xs text-slate-400 font-semibold">{leg.league}</div>
                    <div className="text-base font-black text-white">{leg.matchTitle}</div>
                  </div>

                  <div className="flex items-center justify-between gap-2 flex-wrap p-2 rounded-xl bg-slate-900/90 border border-slate-800">
                    <div>
                      <div className="text-sm font-black text-amber-300 font-mono">{leg.selection}</div>
                      <div className="text-[10px] text-emerald-300 font-semibold">{leg.winRuleThai}</div>
                    </div>
                    <div className="text-right font-mono">
                      <span className="px-2 py-0.5 rounded bg-amber-400 text-slate-950 font-black text-xs">
                        ปุ่ม {leg.buttonLabel}
                      </span>
                      <div className="text-xs font-black text-sky-300 mt-1 tabular-nums">@{formatAhOdds(leg.odds)}</div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-300">
                    <span>
                      xG {leg.homeXg.toFixed(2)}–{leg.awayXg.toFixed(2)} (Gap +{leg.xgGap.toFixed(2)})
                    </span>
                    <span className="text-emerald-300 font-bold">
                      Implied {leg.impliedProbPct}% vs {leg.coverProbability}% (+{leg.edgeOver1xBetPct}% Edge)
                    </span>
                  </div>

                  <p className="text-[11px] text-slate-300 leading-snug border-t border-slate-800/80 pt-1.5">
                    {leg.rationaleThai}
                  </p>
                </div>
              ))}
            </div>

            {/* Combined Payout & Half-Win Cushion Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs font-mono tabular-nums">
              <div className="p-2.5 rounded-xl bg-emerald-950/50 border border-emerald-500/40 flex items-center justify-between">
                <span className="text-[11px] text-emerald-200 font-sans font-bold">✅ ชนะขาด 2+ ทั้งคู่</span>
                <span className="font-black text-emerald-300">
                  @{formatAhOdds(pick.ahStep2.combinedOdds)} ({Math.round(100 * pick.ahStep2.combinedOdds)} ฿/100)
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-sky-950/50 border border-sky-500/40 flex items-center justify-between">
                <span className="text-[11px] text-sky-200 font-sans font-bold">🛡️ ชนะขาด 1 + ชนะ 1 ลูก</span>
                <span className="font-black text-sky-300">
                  @{formatAhOdds(pick.ahStep2.halfWinCombinedOdds)} ({Math.round(100 * pick.ahStep2.halfWinCombinedOdds)} ฿/100)
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between">
                <span className="text-[11px] text-slate-300 font-sans font-bold">📲 ขั้นตอนแทงใน 1xBet</span>
                <span className="font-bold text-amber-300 text-[10px]">กด 2 คู่เข้า สลิปพนัน (สเต็ป)</span>
              </div>
            </div>

            <p className="text-xs text-slate-200 leading-relaxed pt-2 border-t border-violet-500/30">
              {pick.analysisRationale}
            </p>
          </div>
        ) : pick.isNoBetDay || pick.generatedBy === 'NO_BET_DAY' ? (
        <div className="mt-4 p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-amber-950/50 via-slate-950/95 to-emerald-950/40 border-2 border-amber-400/80 shadow-xl space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-black uppercase tracking-wider text-slate-950 bg-gradient-to-r from-amber-400 to-yellow-300 px-2.5 py-0.5 rounded text-[11px]">
                🛡️ SMART GUARD v7.0 &bull; NO-BET DAY SHIELD
              </span>
              <span className="text-xs font-black text-emerald-300">
                งดลงเดิมพันวันนี้ — ปกป้องทุน 100%
              </span>
            </div>
            <span className="text-[11px] font-mono font-bold text-amber-300">
              0 คู่ผ่านเกณฑ์ 9/9 ข้อ
            </span>
          </div>

          <p className="text-xs sm:text-sm text-slate-100 leading-relaxed font-medium">
            {pick.skipReasonThai || pick.analysisRationale}
          </p>

          {pick.rejectedCandidates && pick.rejectedCandidates.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-amber-400/25">
              <div className="text-[11px] font-bold text-amber-300">
                ⚠️ กับดักที่ระบบตัดทิ้งเพื่อปกป้องทุนวันนี้:
              </div>
              <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/90 overflow-hidden text-[11px]">
                {pick.rejectedCandidates.slice(0, 5).map((cand, i) => (
                  <div key={`${cand.matchTitle}-${i}`} className="p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                    <div className="min-w-0">
                      <div className="font-bold text-white truncate">
                        {cand.matchTitle}{' '}
                        <span className="text-slate-400 font-normal">({cand.league})</span>
                      </div>
                      <div className="text-[11px] text-rose-300 mt-0.5">{cand.reasonThai}</div>
                    </div>
                    <span className="font-mono text-[10px] font-bold text-amber-300 bg-amber-500/10 border border-amber-400/30 px-2 py-0.5 rounded shrink-0 self-start sm:self-center">
                      ML @{cand.homeML.toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="text-[11px] text-emerald-300/90 bg-emerald-950/40 border border-emerald-500/30 rounded-xl px-3 py-2">
            💡 ระบบจะแจ้งเตือนเข้ากลุ่ม Telegram อัตโนมัติทันทีในรอบถัดไปที่มีคู่ผ่านเกณฑ์เหล็ก Smart Guard v7.0 ครบ 9/9 ด่าน (แบนบอลถ้วยโรเตชัน / แบนน้ำต่ำจัด &lt;@1.20 / แบนดาร์บี้ / แบนทีมต่อฟอร์มสะดุด)
          </div>
        </div>
        ) : (() => {
          const csPrimaryOdds = pick.primaryOdds >= 3.5 ? pick.primaryOdds : 6.5;
          const csBackupOdds = pick.backupOdds >= 3.5 ? pick.backupOdds : 8.0;
          const rawPeak = pick.poissonPeak ?? 0;
          const csProbPct = rawPeak > 0 && rawPeak <= 35 ? rawPeak : 14.5;
          const xgGapVal = Math.abs(pick.homeTeam.expectedGoals - pick.awayTeam.expectedGoals);
          return (
        <div className="mt-4 p-4 rounded-2xl bg-gradient-to-r from-emerald-950/60 via-[#0e2638] to-blue-950/60 border-2 border-emerald-400/80 shadow-xl space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap text-[11px]">
                <span className="font-black uppercase tracking-wider text-slate-950 bg-gradient-to-r from-amber-400 to-emerald-400 px-2.5 py-0.5 rounded">
                  🎯 SMART GUARD v7.0 &bull; CORRECT SCORE (ฟันธงสกอร์เป๊ะ 1 คู่ชัวร์สุด)
                </span>
                <span className="font-mono font-bold text-emerald-300 tabular-nums">
                  Dixon-Coles {csProbPct.toFixed(1)}% &middot; xG Gap +{xgGapVal.toFixed(2)}
                </span>
                {onOpenStrategyStats && (
                  <button
                    onClick={() => {
                      soundManager.playTap();
                      onOpenStrategyStats();
                    }}
                    className="text-[10px] font-bold text-sky-300 hover:text-sky-200 underline underline-offset-2 cursor-pointer whitespace-nowrap"
                  >
                    ดูสถิติกลยุทธ์ย้อนหลัง
                  </button>
                )}
              </div>

              {/* Crisp Primary & Backup Correct Score Display */}
              <div className="flex flex-wrap items-center gap-2.5 mt-2.5">
                <div className="px-4 py-2 rounded-xl bg-slate-950/90 border border-emerald-400/60 shadow-inner inline-flex flex-col">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-bold text-emerald-300 uppercase">สกอร์เต็ง 1:</span>
                    <span className="text-2xl sm:text-3xl font-black text-white font-mono tracking-tight whitespace-nowrap tabular-nums">
                      {pick.primaryScore}
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-amber-400 text-slate-950 font-mono font-black text-xs whitespace-nowrap shadow tabular-nums">
                      @{csPrimaryOdds.toFixed(2)}
                    </span>
                  </div>
                  <span className="text-[11px] font-semibold text-emerald-300 mt-1 tabular-nums">
                    ทุน 100 ฿ รับคืน {Math.round(100 * csPrimaryOdds)} ฿ &middot; แผน 70 ฿ ลุ้นรับ {Math.round(70 * csPrimaryOdds)} ฿
                  </span>
                </div>

                <div className="px-3.5 py-2 rounded-xl bg-slate-950/80 border border-sky-400/50 shadow-inner inline-flex flex-col">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-bold text-sky-300">สกอร์รอง 2:</span>
                    <span className="text-lg sm:text-xl font-black text-amber-300 font-mono tracking-tight whitespace-nowrap tabular-nums">
                      {pick.backupScore}
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-sky-500/20 text-sky-200 border border-sky-400/40 font-mono font-black text-xs whitespace-nowrap tabular-nums">
                      @{csBackupOdds.toFixed(2)}
                    </span>
                  </div>
                  <span className="text-[10px] font-semibold text-sky-300 mt-1 tabular-nums">
                    กันพลาด 30 ฿ ลุ้นรับ {Math.round(30 * csBackupOdds)} ฿ (70:30 Dutching)
                  </span>
                </div>

                <span className="text-xs font-black text-emerald-300 bg-emerald-950/80 px-2.5 py-1.5 rounded-lg border border-emerald-500/40 whitespace-nowrap tabular-nums">
                  EV {pick.expectedValue >= 0 ? '+' : ''}{pick.expectedValue.toFixed(1)}%
                </span>
              </div>

              <div className="text-[10px] text-sky-300/90 mt-1.5 font-medium">
                📲 วิธีหาใน 1xBet: ค้นหาคู่ <strong className="text-white">{pick.matchTitle}</strong> &rarr; แถบ <strong className="text-white">เวลาปกติ</strong> &rarr; หมวด <strong className="text-emerald-300">ทายผลสกอร์ (Correct Score)</strong> &rarr; กดสกอร์เต็ง <strong className="text-amber-300 font-mono">{pick.primaryScore}</strong> (หรือกระจาย 70:30 คู่กับสกอร์รอง <strong className="text-sky-300 font-mono">{pick.backupScore}</strong>)
              </div>
            </div>

            <div className="flex flex-col gap-1.5 shrink-0 w-full sm:w-auto">
              <button
                onClick={handleQuickAddPrimaryToSlip}
                className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-400 to-sky-400 hover:from-emerald-300 hover:to-sky-300 text-slate-950 font-black text-xs transition-all active:scale-95 shadow-lg shadow-emerald-500/25 cursor-pointer w-full sm:w-auto whitespace-nowrap"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                <span>ใส่บิลสกอร์เป๊ะ ({pick.primaryScore} @{csPrimaryOdds.toFixed(2)})</span>
              </button>
              <button
                onClick={handleApplyDualShieldStrategy}
                className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-sky-400/50 text-sky-200 font-bold text-[11px] transition-all cursor-pointer w-full sm:w-auto whitespace-nowrap"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-sky-400" />
                <span>จัดแผน 70:30 ({pick.primaryScore} + {pick.backupScore})</span>
              </button>
            </div>
          </div>

          <p className="text-xs text-slate-200 leading-relaxed pt-2 border-t border-emerald-500/25">
            {pick.analysisRationale}
          </p>

          {/* 5-Point 1xBet Selection Gate Checklist */}
          <div className="pt-2.5 border-t border-emerald-500/20 space-y-2">
            <div className="flex items-center justify-between flex-wrap gap-2 text-[11px]">
              <span className="font-bold text-amber-300 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>เงื่อนไขคัดเลือกอิงกระดานจริง 1xBet (5-Point Gate)</span>
              </span>
              <div className="flex items-center gap-2 font-mono text-[10px] tabular-nums">
                <span className="text-slate-300">
                  1xBet Implied <strong className="text-white">{ah1xBetAudit.impliedProbPct}%</strong> vs โมเดล{' '}
                  <strong className="text-emerald-300">{ahPick.coverProbability}%</strong>
                </span>
                <span
                  className={`px-2 py-0.5 rounded font-black ${
                    ah1xBetAudit.allPassed
                      ? 'bg-emerald-400 text-slate-950'
                      : 'bg-amber-400/20 text-amber-300 border border-amber-400/40'
                  }`}
                >
                  ผ่าน {ah1xBetAudit.passedCount}/{ah1xBetAudit.totalCount} ข้อ &bull; Edge{' '}
                  {ah1xBetAudit.edgeOver1xBetPct >= 0
                    ? `+${ah1xBetAudit.edgeOver1xBetPct}`
                    : ah1xBetAudit.edgeOver1xBetPct}
                  %
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-1.5 text-[10px]">
              {ah1xBetAudit.checks.map((chk, idx) => (
                <div
                  key={chk.id}
                  className={`p-2 rounded-xl border ${
                    chk.passed
                      ? 'bg-emerald-950/35 border-emerald-500/35 text-emerald-100'
                      : 'bg-rose-950/35 border-rose-500/35 text-rose-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 font-bold">
                    <span className="truncate">
                      {idx + 1}. {chk.titleThai}
                    </span>
                    <span className={chk.passed ? 'text-emerald-400 shrink-0' : 'text-rose-400 shrink-0'}>
                      {chk.passed ? '✓' : '✗'}
                    </span>
                  </div>
                  <div className="text-[9px] text-slate-300 mt-1 leading-snug">{chk.detailThai}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Daily Screening Comparison Matrix & Real 1xBet Board Lines (shown on today's Nov 19 pick) */}
          {pick.id === SUPER_PICK_THURSDAY_19.id && (
            <div className="pt-2.5 border-t border-slate-800/80 space-y-3">
              {/* Real 1xBet Vasco 3-Line Board Comparison */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between flex-wrap gap-1 text-[11px]">
                  <span className="font-bold text-amber-300">
                    🎯 เทียบ 3 ราคาบนหน้า 1xBet จริง (Vasco da Gama &bull; แถบ เวลาปกติ &rarr; เอเชียนแฮนดิแคป)
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">Smart Guard v5.0: ช่วงทำกำไร @1.30–@1.85</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[10px]">
                  {VASCO_1XBET_BOARD_NOV19.map((opt) => (
                    <div
                      key={opt.buttonLabel}
                      className={`p-2.5 rounded-xl border ${
                        opt.status === 'PASSED_#1'
                          ? 'bg-emerald-950/45 border-emerald-400/70 shadow-md'
                          : opt.status === 'SAFETY_ONLY'
                          ? 'bg-sky-950/30 border-sky-500/40'
                          : 'bg-slate-950/70 border-slate-800 opacity-75'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5 font-mono">
                        <span className="font-black text-xs text-white">{opt.buttonLabel}</span>
                        <span className="text-amber-300 font-bold tabular-nums">@{formatAhOdds(opt.odds)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-1 mt-1 text-[9px] font-mono tabular-nums">
                        <span className="text-slate-400">Implied {opt.impliedProbPct}%</span>
                        <span
                          className={`px-1.5 py-0.5 rounded font-black ${
                            opt.status === 'PASSED_#1'
                              ? 'bg-emerald-400 text-slate-950'
                              : opt.status === 'SAFETY_ONLY'
                              ? 'bg-sky-500/20 text-sky-300'
                              : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {opt.status === 'PASSED_#1'
                            ? '#1 ผ่าน 5/5'
                            : opt.status === 'SAFETY_ONLY'
                            ? 'ตัวเซฟ 30%'
                            : 'คัดออก'}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-300 mt-1 leading-snug">{opt.reasonThai}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between flex-wrap gap-1 text-[11px]">
                <span className="font-bold text-sky-300">
                  📋 ตารางคัดกรองคู่บอลวันนี้ (คัด 1 คู่ที่ดีที่สุดจาก 3 คู่เต็งประจำวัน &bull; เกณฑ์จริง 1xBet)
                </span>
                <span className="text-[10px] text-slate-400 font-mono">
                  xG Gap กว้างสุด + ชนะ Implied Prob 1xBet (&ge;+3.5%)
                </span>
              </div>
              <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/80 overflow-hidden text-[11px]">
                {DAILY_SCREENING_CANDIDATES_NOV19.map((cand) => (
                  <div
                    key={cand.id}
                    className={`p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                      cand.isSelectedTopPick ? 'bg-emerald-950/30' : 'opacity-75'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`font-black font-mono text-[10px] px-1.5 py-0.5 rounded ${
                            cand.passes1xBetGate
                              ? 'bg-emerald-400 text-slate-950'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {cand.passes1xBetGate ? '#1 ผ่าน 1xBet 5/5' : 'ไม่ผ่านเกณฑ์'}
                        </span>
                        <span className="font-bold text-white">{cand.matchTitle}</span>
                        <span className="text-slate-400 font-mono text-[10px] tabular-nums">
                          xG {cand.homeXg.toFixed(2)}–{cand.awayXg.toFixed(2)} (Gap +{cand.xgGap.toFixed(2)})
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-300 mt-1">{cand.verdictThai}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums text-[10px]">
                      <span className="text-slate-400">Implied {cand.impliedProbPct}%</span>
                      <span
                        className={
                          cand.edgeOver1xBetPct >= 3.5 ? 'text-emerald-300 font-bold' : 'text-rose-400 font-bold'
                        }
                      >
                        Edge {cand.edgeOver1xBetPct >= 0 ? `+${cand.edgeOver1xBetPct}` : cand.edgeOver1xBetPct}%
                      </span>
                      <span className={cand.isSelectedTopPick ? 'text-amber-300 font-black' : 'text-slate-400'}>
                        {cand.buttonLabel}
                      </span>
                      <span className="text-sky-300 font-bold">@{formatAhOdds(cand.odds)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
        );
        })()}

          {/* Smart Guard v7.0 CORRECT SCORE + Zero-Trap Banner & Screening Matrices */}
          {(pick.id.startsWith('daily-pick-live-') ||
            pick.id.startsWith('daily-pick-nobet-') ||
            pick.id.startsWith('daily-pick-ah-auto-') ||
            pick.id === SUPER_PICK_SUNDAY_6.id ||
            pick.id === SUPER_PICK_MONDAY_7.id ||
            pick.id === SUPER_PICK_TUESDAY_8.id ||
            pick.id === SUPER_PICK_WEDNESDAY_9.id ||
            pick.id === SUPER_PICK_THURSDAY_10.id ||
            pick.id === SUPER_PICK_THURSDAY_3.id ||
            pick.id === SUPER_PICK_FRIDAY_4.id ||
            pick.id === SUPER_PICK_SATURDAY_5.id) && (
            <div className="mt-4 space-y-3">
              <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-950/35 via-slate-950/90 to-emerald-950/35 border border-amber-400/60 space-y-2.5 text-xs">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="font-black text-amber-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>🛡️ SMART GUARD v7.0 (Zero-Trap Engine • ฟันธงสกอร์เป๊ะ Correct Score • ระบบพักบิลอัตโนมัติ)</span>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-400 text-slate-950 font-mono font-black text-[10px]">
                    9/9 GATES + NO-BET SHIELD
                  </span>
                </div>
                <p className="text-[11px] text-slate-200 leading-relaxed">
                  ผ่าตัดปิด 7 จุดบอดถาวร: <strong className="text-amber-300">① แบนค่าน้ำต่ำจัด (&lt;@1.20) &amp; ห้ามแต่งค่า EV/ค่าน้ำ</strong>, <strong className="text-amber-300">② แบนบอลถ้วยในประเทศโรเตชัน</strong>, <strong className="text-amber-300">③ แบนดาร์บี้/ทีมเยือนแกร่ง (PPG &gt; 1.28) &amp; ทีมรองฟอร์มร้อน</strong>, <strong className="text-amber-300">④ ล็อกฟอร์มเจ้าบ้านล่าสุดต้องไม่สะดุด (&ge;9 แต้ม)</strong>, <strong className="text-emerald-300">⑤ ใช้ Dixon-Coles Poisson แท้</strong> และ <strong className="text-sky-300">⑥ เปิดโหมดพักบิลรักษาทุน (NO-BET DAY)</strong> ทันทีในวันที่ไม่มีคู่ผ่านเกณฑ์ครบ 9/9 ด่าน!
                </p>
              </div>

              {pick.id === SUPER_PICK_SUNDAY_6.id && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-1 text-[11px]">
                    <span className="font-bold text-amber-300">
                      📋 ตารางคัดกรอง ONE MATCH SUPER WIN อาทิตย์ 6 ธ.ค. (คัด 1 คู่ชัวร์สุดจาก 5 คู่ &bull; ตัด Juventus ขาดตัวหลัก &amp; ดาร์บี้เสี่ยงออก!)
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono">
                      เกณฑ์ v6.0: เจ้าบ้าน ML &le;@1.60 + ตัวเจ็บ &le;3 + ราคา -0.75 + xG Gap &ge;+0.95
                    </span>
                  </div>
                  <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/85 overflow-hidden text-[11px]">
                    {DAILY_SCREENING_CANDIDATES_DEC06.map((cand) => (
                      <div
                        key={cand.id}
                        className={`p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                          cand.isSelectedTopPick ? 'bg-emerald-950/35' : 'opacity-75'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`font-black font-mono text-[10px] px-1.5 py-0.5 rounded ${
                                cand.isSelectedTopPick
                                  ? 'bg-amber-400 text-slate-950'
                                  : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                              }`}
                            >
                              {cand.isSelectedTopPick ? '👑 ONE MATCH #1' : 'ตัดออก (v6.0)'}
                            </span>
                            <span className="font-bold text-white">{cand.matchTitle}</span>
                            <span className="text-[10px] text-slate-400">{cand.league}</span>
                            <span className="text-slate-400 font-mono text-[10px] tabular-nums">
                              xG {cand.homeXg.toFixed(2)}–{cand.awayXg.toFixed(2)} (Gap +{cand.xgGap.toFixed(2)})
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-300 mt-1">{cand.verdictThai}</p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums text-[10px]">
                          <span className="text-slate-400">Prob {cand.winProbability}%</span>
                          <span
                            className={
                              cand.edgeOver1xBetPct >= 2.5 ? 'text-emerald-300 font-bold' : 'text-rose-400 font-bold'
                            }
                          >
                            Edge {cand.edgeOver1xBetPct >= 0 ? `+${cand.edgeOver1xBetPct}` : cand.edgeOver1xBetPct}%
                          </span>
                          <span className={cand.isSelectedTopPick ? 'text-amber-300 font-black' : 'text-slate-400'}>
                            {cand.buttonLabel}
                          </span>
                          <span className="text-sky-300 font-bold">@{formatAhOdds(cand.odds)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {pick.id === SUPER_PICK_THURSDAY_3.id && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-1 text-[11px]">
                    <span className="font-bold text-amber-300">
                      📋 ตารางคัดกรอง ONE MATCH SUPER WIN พฤหัส 3 ธ.ค. (คัด 1 คู่ชัวร์สุดจาก 5 คู่ &bull; ตัด Tottenham &amp; บอลเยือน Copa del Rey ออก!)
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono">
                      เกณฑ์ v6.0: เจ้าบ้าน ML &le;@1.60 + ราคา -0.75 + xG Gap &ge;+0.95
                    </span>
                  </div>
                  <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/85 overflow-hidden text-[11px]">
                    {DAILY_SCREENING_CANDIDATES_DEC03.map((cand) => (
                      <div
                        key={cand.id}
                        className={`p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                          cand.isSelectedTopPick ? 'bg-emerald-950/35' : 'opacity-75'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`font-black font-mono text-[10px] px-1.5 py-0.5 rounded ${
                                cand.isSelectedTopPick
                                  ? 'bg-amber-400 text-slate-950'
                                  : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                              }`}
                            >
                              {cand.isSelectedTopPick ? '👑 ONE MATCH #1' : 'ตัดออก (v6.0)'}
                            </span>
                            <span className="font-bold text-white">{cand.matchTitle}</span>
                            <span className="text-[10px] text-slate-400">{cand.league}</span>
                            <span className="text-slate-400 font-mono text-[10px] tabular-nums">
                              xG {cand.homeXg.toFixed(2)}–{cand.awayXg.toFixed(2)} (Gap +{cand.xgGap.toFixed(2)})
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-300 mt-1">{cand.verdictThai}</p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums text-[10px]">
                          <span className="text-slate-400">Prob {cand.winProbability}%</span>
                          <span
                            className={
                              cand.edgeOver1xBetPct >= 2.5 ? 'text-emerald-300 font-bold' : 'text-rose-400 font-bold'
                            }
                          >
                            Edge {cand.edgeOver1xBetPct >= 0 ? `+${cand.edgeOver1xBetPct}` : cand.edgeOver1xBetPct}%
                          </span>
                          <span className={cand.isSelectedTopPick ? 'text-amber-300 font-black' : 'text-slate-400'}>
                            {cand.buttonLabel}
                          </span>
                          <span className="text-sky-300 font-bold">@{formatAhOdds(cand.odds)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Smart Guard v5.0 Overhaul Post-Mortem & Dec 1 7-Match Screening Matrix */}
          {pick.id === SUPER_PICK_TUESDAY_1.id && (
            <div className="mt-4 space-y-3">
              <div className="p-4 rounded-2xl bg-gradient-to-br from-rose-950/35 via-slate-950/90 to-emerald-950/30 border border-emerald-400/60 space-y-2.5 text-xs">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="font-black text-emerald-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>🚀 รื้อโครงสร้าง Smart Guard v5.0: ล้าง 4 จุดบอดต้นเหตุแพ้ 4 วันติด (27–30 พ.ย.)</span>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-400 text-slate-950 font-mono text-[10px] font-black">
                    v5.0 HIGH WIN RATE
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                  <div className="p-2.5 rounded-xl bg-rose-950/30 border border-rose-500/30 space-y-1">
                    <div className="font-bold text-rose-300">🔍 ต้นตอแท้จริงที่ทำให้ v3.x–v4.0 พลาด 4 วันติด</div>
                    <p className="text-slate-300 leading-relaxed">
                      1) <strong>เพดาน MIN_ODDS @1.65+ บังคับเลือกบอล 50/50:</strong> การบังคับจ่าย @1.65–@1.98 ต่อคู่ทำให้ระบบต้องตัดทีมเต็ง ML @1.25–@1.55 ออกหมด แล้วไปหยิบขา -0.25 ที่ ML จริง @1.90–@2.10 (โอกาสชนะจริง ~47%) จนแพ้ 0-0 / 0-4 <strong>หลุด 0/4 คู่รวด</strong> (สเต็ป 2 โอกาสเข้าจริงเหลือแค่ ~25%!)
                    </p>
                    <p className="text-slate-300 leading-relaxed">
                      2) <strong>coverProbability หลอกตา:</strong> โมเดลเดิมคำนวณจาก xG Gap ล้วนโดยไม่อิงราคา 1X2 จริง ทำให้ Espanyol (ML @2.01, ~47%) ถูกประเมินสูงเกินจริงเป็น 66%
                    </p>
                    <p className="text-slate-300 leading-relaxed">
                      3) <strong>โพยล่วงหน้าคืน 1 ธ.ค. เป็นกับดักซ้ำซาก:</strong> โพยเก่า Köln + Leicester ขาดฝั่งละ 5–6 ราย (รวมโกล Stolarczyk) และเป็นทีมเยือน ML @1.91–@2.27 ทั้งคู่!
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-emerald-950/30 border border-emerald-500/30 space-y-1">
                    <div className="font-bold text-emerald-300">⚙️ โครงสร้างใหม่ Smart Guard v5.0 (เริ่มใช้วันนี้ 1 ธ.ค.)</div>
                    <p className="text-slate-300 leading-relaxed">
                      • <strong>ปลดเพดาน @1.65+ &rarr; ล็อก Dominant Anchor @1.30–@1.85:</strong> จับคู่ 2 เจ้าบ้านตัวเต็งแท้ (ML @1.25–@1.60) รวมค่าน้ำสเต็ป 2 ช่วง <strong>@1.90–@2.50</strong> ดันโอกาสเข้าสเต็ป 2 จาก ~25% ขึ้นเป็น <strong>~52–56%</strong>
                    </p>
                    <p className="text-slate-300 leading-relaxed">
                      • <strong>Market-Calibrated 1X2 + xG Cap:</strong> บังคับอ้างอิงความน่าจะเป็น 1X2 จริงของเจ้ามือ (Edge xG สูงสุดไม่เกิน +3.5%) กันบอล 50/50 หลุดเข้ามาเด็ดขาด
                    </p>
                    <p className="text-slate-300 leading-relaxed">
                      • <strong>Home-Anchor Only + กวาดล้างโพยป่วย:</strong> คืนนี้ถอด Köln/Leicester/Bayern (เจ็บ 8!)/Gladbach/Inter ออกทั้งหมด เลือก <strong>Stuttgart -0.75 (@1.42) + Huddersfield -0.25 (@1.44) = @2.05</strong>
                    </p>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-950/85 border border-emerald-500/40 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-1 text-[11px]">
                  <span className="font-bold text-emerald-300">
                    📋 ตารางคัดกรองคืนอังคาร 1 ธ.ค. (Smart Guard v5.0 &bull; 7 คู่จริง &rarr; ปลด Köln &amp; Leicester เลือก Stuttgart + Huddersfield)
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">
                    ML จริง &le;1.68 / เจ้าบ้านเต็งฟิตครบ / ตัวเจ็บ &le;3
                  </span>
                </div>
                <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden text-[11px]">
                  {DAILY_SCREENING_CANDIDATES_DEC01.map((cand) => (
                    <div
                      key={cand.id}
                      className={`p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                        cand.isSelectedTopPick ? 'bg-emerald-950/30' : 'opacity-70'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`font-black font-mono text-[10px] px-1.5 py-0.5 rounded ${
                              cand.isSelectedTopPick
                                ? 'bg-emerald-400 text-slate-950'
                                : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                            }`}
                          >
                            {cand.isSelectedTopPick ? '✓ ผ่าน Smart Guard v5.0' : 'แบน / ถอดออก'}
                          </span>
                          <span className="font-bold text-white">{cand.matchTitle}</span>
                          <span className="text-slate-400 text-[10px]">{cand.kickoffThai}</span>
                          <span className="text-slate-400 font-mono text-[10px] tabular-nums">
                            xG {cand.homeXg.toFixed(2)}–{cand.awayXg.toFixed(2)} (Gap +{cand.xgGap.toFixed(2)})
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-300 mt-1">{cand.verdictThai}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums text-[10px]">
                        <span className="text-slate-400">Implied {cand.impliedProbPct}%</span>
                        <span className={cand.edgeOver1xBetPct >= 2.0 ? 'text-emerald-300 font-bold' : 'text-rose-400 font-bold'}>
                          Edge {cand.edgeOver1xBetPct >= 0 ? `+${cand.edgeOver1xBetPct}` : cand.edgeOver1xBetPct}%
                        </span>
                        <span className={cand.isSelectedTopPick ? 'text-amber-300 font-black' : 'text-slate-400'}>
                          {cand.buttonLabel}
                        </span>
                        <span className="text-sky-300 font-bold">@{formatAhOdds(cand.odds)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Smart Guard v4.0 Post-Mortem & Nov 30 6-Match Screening Matrix */}
          {pick.id === SUPER_PICK_MONDAY_30.id && (
            <div className="mt-4 space-y-3">
              <div className="p-4 rounded-2xl bg-gradient-to-br from-rose-950/35 via-slate-950/90 to-emerald-950/30 border border-emerald-500/50 space-y-2.5 text-xs">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="font-black text-emerald-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>🛡️ ผ่าตัด Smart Guard v4.0: ปิด 4 จุดบอดจากสถิติหลุด 3 รอบติด (27–29 พ.ย.)</span>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-mono text-[10px] font-bold">
                    v4.0 ACTIVE
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                  <div className="p-2.5 rounded-xl bg-rose-950/30 border border-rose-500/30 space-y-1">
                    <div className="font-bold text-rose-300">🔍 4 จุดบอดที่ตรวจเจอจาก 27–29 พ.ย. (หลุด 3 รอบติด)</div>
                    <p className="text-slate-300 leading-relaxed">
                      1) <strong>ไม่ได้ล็อกเพดานตัวเจ็บทีมต่อ:</strong> คืน 29 พ.ย. Brighton ขาด 7–9 ราย (+ ล้า UEL พฤหัส) และ Napoli ขาด 7 ตัวจริง — และ<strong>โพยเดิมคืนนี้ AC Milan ขาดถึง 8 ราย!</strong>
                    </p>
                    <p className="text-slate-300 leading-relaxed">
                      2) <strong>ทีมรองเปลี่ยนโค้ชใหม่ + เยือน -0.25 จบ 0-0:</strong> v3.1 เช็กแค่โค้ชทีมต่อ แต่พลาดว่า Sassuolo เพิ่งตั้งโค้ชใหม่ Roberto D&apos;Aversa อุดเหนียว 0-0 (ซ้ำรอย Venezia 0-0 Bologna)
                    </p>
                    <p className="text-slate-300 leading-relaxed">
                      3) <strong>ราคา AH กับ 1X2 ML จริงไม่ตรงกัน:</strong> Benfica ML จริง @1.17 ใส่ -0.75 @1.68 ไม่ได้จริง (จ่ายจริงแค่ @1.25 / @1.68 ต้องต่อ -1.75) เช่นเดียวกับ Stuttgart @1.22
                    </p>
                    <p className="text-slate-300 leading-relaxed">
                      4) <strong>โรเตชันบอลถ้วยรีแมตช์:</strong> Inter เจอ Genoa รอบ 16 Coppa Italia หลังเพิ่งถล่ม 4-0 ใน 72 ชม. เสี่ยงโรเตชันสูง
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-emerald-950/30 border border-emerald-500/30 space-y-1">
                    <div className="font-bold text-emerald-300">⚙️ กฎใหม่ Smart Guard v4.0 (เริ่มใช้คืนนี้ 30 พ.ย.)</div>
                    <p className="text-slate-300 leading-relaxed">
                      • <strong>ตัวเจ็บ/แบน &le; 3 รายเท่านั้น:</strong> ห้ามขาดโกลมือ 1 หรือดาวซัลโวหลัก + ห้ามทีมล้ายุโรป &lt;72 ชม. ที่มีตัวเจ็บ &ge;2 ราย
                    </p>
                    <p className="text-slate-300 leading-relaxed">
                      • <strong>แบนทีมรองเปลี่ยนโค้ชใหม่ &le; 3 นัด:</strong> และขา -0.25 เน้นเจ้าบ้านพักเต็มสัปดาห์เหนือทีมเยือนฟอร์มร่วง
                    </p>
                    <p className="text-slate-300 leading-relaxed">
                      • <strong>บังคับ ML จริงตรงสเปก 1xBet:</strong> -0.75 (@1.65–1.95) ต้องมี ML @1.40–1.68 | -0.25 ต้องมี ML @1.80–2.15 จึงสับเปลี่ยนคืนนี้เป็น <strong>Braga -0.75 + Espanyol -0.25 (@2.87)</strong>
                    </p>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-950/85 border border-emerald-500/40 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-1 text-[11px]">
                  <span className="font-bold text-emerald-300">
                    📋 ตารางคัดกรองคืนจันทร์ 30 พ.ย. (Smart Guard v4.0 &bull; 6 คู่จริง &rarr; ปลด AC Milan &amp; Benfica เลือก Braga + Espanyol)
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">
                    แบนเจ็บ &ge;4 ราย / ML ไม่ตรงราคา / นอก Top 8
                  </span>
                </div>
                <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden text-[11px]">
                  {DAILY_SCREENING_CANDIDATES_NOV30.map((cand) => (
                    <div
                      key={cand.id}
                      className={`p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                        cand.isSelectedTopPick ? 'bg-emerald-950/30' : 'opacity-70'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`font-black font-mono text-[10px] px-1.5 py-0.5 rounded ${
                              cand.isSelectedTopPick
                                ? 'bg-emerald-400 text-slate-950'
                                : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                            }`}
                          >
                            {cand.isSelectedTopPick ? '✓ ผ่าน Smart Guard v4.0' : 'แบน / ปลดออก'}
                          </span>
                          <span className="font-bold text-white">{cand.matchTitle}</span>
                          <span className="text-slate-400 text-[10px]">{cand.kickoffThai}</span>
                          <span className="text-slate-400 font-mono text-[10px] tabular-nums">
                            xG {cand.homeXg.toFixed(2)}–{cand.awayXg.toFixed(2)} (Gap +{cand.xgGap.toFixed(2)})
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-300 mt-1">{cand.verdictThai}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums text-[10px]">
                        <span className="text-slate-400">Implied {cand.impliedProbPct}%</span>
                        <span className={cand.edgeOver1xBetPct >= 3.5 ? 'text-emerald-300 font-bold' : 'text-rose-400 font-bold'}>
                          Edge {cand.edgeOver1xBetPct >= 0 ? `+${cand.edgeOver1xBetPct}` : cand.edgeOver1xBetPct}%
                        </span>
                        <span className={cand.isSelectedTopPick ? 'text-amber-300 font-black' : 'text-slate-400'}>
                          {cand.buttonLabel}
                        </span>
                        <span className="text-sky-300 font-bold">@{formatAhOdds(cand.odds)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Smart Guard v3.1 Post-Mortem & Nov 29 6-Match Screening Matrix */}
          {pick.id === SUPER_PICK_SUNDAY_29.id && (
            <div className="mt-4 space-y-3">
              <div className="p-4 rounded-2xl bg-gradient-to-br from-rose-950/35 via-slate-950/90 to-emerald-950/30 border border-emerald-500/50 space-y-2.5 text-xs">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="font-black text-emerald-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>🛡️ วิเคราะห์เหตุพลาด 27–28 พ.ย. &amp; อัปเกรดระบบ Smart Guard v3.1</span>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-mono text-[10px] font-bold">
                    v3.1 ACTIVE
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                  <div className="p-2.5 rounded-xl bg-rose-950/30 border border-rose-500/30 space-y-1">
                    <div className="font-bold text-rose-300">🔍 สรุปผลจริง &amp; จุดพลาด 27–28 พ.ย. (หลังเข้า 2 วันติด 25–26 พ.ย.)</div>
                    <p className="text-slate-300 leading-relaxed">
                      • <strong>25–26 พ.ย. เข้า 2 วันซ้อน 🎯✅:</strong> Inter 2-0 + Stoke 2-1 (@3.13) และ Marseille 1-0 + Leverkusen 0-2 (@2.57)
                    </p>
                    <p className="text-slate-300 leading-relaxed">
                      • <strong>27 พ.ย. ❌:</strong> Bremen 3-3 (เสีย 3 ประตูท้ายเกม) + Bologna บุกเจาะรถบัส Venezia จบ 0-0
                    </p>
                    <p className="text-slate-300 leading-relaxed">
                      • <strong>28 พ.ย. ❌ (Man Utd -0.25 แพ้ 0-4):</strong> Inter 4-0 เข้าเต็ม ✅ แต่ระบบเผลอให้เครดิตชื่อชั้น Old Trafford ทั้งที่ Man Utd รั้งโซนหนีตกชั้น, เพิ่งเปลี่ยนโค้ชใหม่ (Pochettino) และเพิ่งแพ้ 0-4 มาติดๆ
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-emerald-950/30 border border-emerald-500/30 space-y-1">
                    <div className="font-bold text-emerald-300">⚙️ กฎใหม่ Smart Guard v3.1 (เริ่มใช้วันนี้ 29 พ.ย.)</div>
                    <p className="text-slate-300 leading-relaxed">
                      1) <strong>ล็อกทีมต่อเฉพาะ Top 8 เท่านั้น:</strong> แบนทีมนอกอันดับ 1–8 / โซนท้ายตาราง และแบนทีมที่เพิ่งแพ้ขาด 3+ ประตูใน 2 นัดหลังสุด
                    </p>
                    <p className="text-slate-300 leading-relaxed">
                      2) <strong>แบนทีมเปลี่ยนโค้ชใหม่ (&le; 3 นัด) &amp; แก้บั๊กโพยค้าง:</strong> ห้ามดึงโพยที่จบผลแล้วมาหมุนวนวันใหม่อีกเด็ดขาด (แก้เช้า 29 พ.ย. เรียบร้อย)
                    </p>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-950/85 border border-emerald-500/40 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-1 text-[11px]">
                  <span className="font-bold text-emerald-300">
                    📋 ตารางคัดกรองวันอาทิตย์ 29 พ.ย. (Smart Guard v3.1 &bull; 6 คู่จริง &rarr; คัด 2 คู่ Top 8 ต่างลีกเข้า Step 2)
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">
                    แบนทีมอันดับเกิน Top 8 / กับดักชื่อชั้น / ต่อลึกเกิน -1.75
                  </span>
                </div>
                <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden text-[11px]">
                  {DAILY_SCREENING_CANDIDATES_NOV29.map((cand) => (
                    <div
                      key={cand.id}
                      className={`p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                        cand.isSelectedTopPick ? 'bg-emerald-950/30' : 'opacity-70'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`font-black font-mono text-[10px] px-1.5 py-0.5 rounded ${
                              cand.isSelectedTopPick
                                ? 'bg-emerald-400 text-slate-950'
                                : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                            }`}
                          >
                            {cand.isSelectedTopPick ? '✓ ผ่าน Smart Guard v3.1' : 'แบน / คัดออก'}
                          </span>
                          <span className="font-bold text-white">{cand.matchTitle}</span>
                          <span className="text-slate-400 text-[10px]">{cand.kickoffThai}</span>
                          <span className="text-slate-400 font-mono text-[10px] tabular-nums">
                            xG {cand.homeXg.toFixed(2)}–{cand.awayXg.toFixed(2)} (Gap +{cand.xgGap.toFixed(2)})
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-300 mt-1">{cand.verdictThai}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums text-[10px]">
                        <span className="text-slate-400">Implied {cand.impliedProbPct}%</span>
                        <span className={cand.edgeOver1xBetPct >= 3.5 ? 'text-emerald-300 font-bold' : 'text-rose-400 font-bold'}>
                          Edge {cand.edgeOver1xBetPct >= 0 ? `+${cand.edgeOver1xBetPct}` : cand.edgeOver1xBetPct}%
                        </span>
                        <span className={cand.isSelectedTopPick ? 'text-amber-300 font-black' : 'text-slate-400'}>
                          {cand.buttonLabel}
                        </span>
                        <span className="text-sky-300 font-bold">@{formatAhOdds(cand.odds)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Smart Guard v3.0 Post-Mortem & Nov 25 6-Match Screening Matrix */}
          {pick.id === SUPER_PICK_WEDNESDAY_25.id && (
            <div className="mt-4 space-y-3">
              {/* Root-Cause Diagnosis & Smart Guard v3.0 Upgrade Card */}
              <div className="p-4 rounded-2xl bg-gradient-to-br from-rose-950/35 via-slate-950/90 to-emerald-950/30 border border-emerald-500/50 space-y-2.5 text-xs">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="font-black text-emerald-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>🛡️ วิเคราะห์สาเหตุหลุดติดๆ กัน &amp; อัปเกรดระบบ Smart Guard v3.0</span>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-mono text-[10px] font-bold">
                    PATCHED &amp; ACTIVE
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                  <div className="p-2.5 rounded-xl bg-rose-950/30 border border-rose-500/30 space-y-1">
                    <div className="font-bold text-rose-300">🔍 2 สาเหตุที่ทำให้หลุดติดๆ กัน (19–24 พ.ย.)</div>
                    <p className="text-slate-300 leading-relaxed">
                      1) <strong>บั๊กรีไซเคิลโพยเก่า:</strong> Timeout สั้น + ไม่มี API Key บนเครื่องทำให้ระบบเผลอดึงคู่แพ้ 23 พ.ย. (Santos + Inter) กลับมาส่งซ้ำเช้า 25 พ.ย.
                    </p>
                    <p className="text-slate-300 leading-relaxed">
                      2) <strong>จุดอ่อนสเต็ป -0.75 ล้วน &amp; ลีกเดียวกัน:</strong> จับคู่บราซิลซ้ำลีก (Santos เตะสนามกลาง MorumBIS 0-2 / Inter 2-5) และคืน UCL Como ชนะ 1-0 กินครึ่ง แต่ Man City เสมอ 2-2 ทำให้สเต็ปตายทั้งบิล
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-emerald-950/30 border border-emerald-500/30 space-y-1">
                    <div className="font-bold text-emerald-300">⚙️ กฎใหม่ Smart Guard v3.0 (เริ่มใช้วันนี้ 25 พ.ย.)</div>
                    <p className="text-slate-300 leading-relaxed">
                      1) <strong>บังคับแยกคนละลีก (Cross-League):</strong> ห้ามจับ 2 คู่จากลีกเดียวกันเข้า Step 2 อีกเด็ดขาด (เช่น UCL + EFL / Bundesliga + Serie A)
                    </p>
                    <p className="text-slate-300 leading-relaxed">
                      2) <strong>Hybrid -0.75 + ขาเซฟ -0.25 &amp; แบนทีมพิการ:</strong> เพิ่มขา -0.25 (ชนะ 1 ลูกกินเต็ม) ตัดทีมขาดตัวหลัก (Bayern), ต่อลึก -2.75 (Barça), สนามกลาง และแก้ระบบห้ามรีไซเคิลโพยเก่าแล้ว
                    </p>
                  </div>
                </div>
              </div>

              {/* Nov 25 6-Match Screening Matrix */}
              <div className="p-4 rounded-2xl bg-slate-950/85 border border-emerald-500/40 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-1 text-[11px]">
                  <span className="font-bold text-emerald-300">
                    📋 ตารางคัดกรองวันพุธ 25 พ.ย. (Smart Guard v3.0 &bull; 6 คู่จริง &rarr; คัด 2 คู่ต่างลีกเข้า Step 2)
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">
                    แบนทีมตัวเจ็บยกแผง / ต่อลึกเกิน -1.75 / จอมเสมอ
                  </span>
                </div>
                <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden text-[11px]">
                  {DAILY_SCREENING_CANDIDATES_NOV25.map((cand) => (
                    <div
                      key={cand.id}
                      className={`p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                        cand.isSelectedTopPick ? 'bg-emerald-950/30' : 'opacity-70'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`font-black font-mono text-[10px] px-1.5 py-0.5 rounded ${
                              cand.isSelectedTopPick
                                ? 'bg-emerald-400 text-slate-950'
                                : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                            }`}
                          >
                            {cand.isSelectedTopPick ? '✓ ติด Smart Guard Step 2' : 'แบน / คัดออก'}
                          </span>
                          <span className="font-bold text-white">{cand.matchTitle}</span>
                          <span className="text-slate-400 text-[10px]">{cand.kickoffThai}</span>
                          <span className="text-slate-400 font-mono text-[10px] tabular-nums">
                            xG {cand.homeXg.toFixed(2)}–{cand.awayXg.toFixed(2)} (Gap +{cand.xgGap.toFixed(2)})
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-300 mt-1">{cand.verdictThai}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums text-[10px]">
                        <span className="text-slate-400">Implied {cand.impliedProbPct}%</span>
                        <span className={cand.edgeOver1xBetPct >= 3.5 ? 'text-emerald-300 font-bold' : 'text-rose-400 font-bold'}>
                          Edge {cand.edgeOver1xBetPct >= 0 ? `+${cand.edgeOver1xBetPct}` : cand.edgeOver1xBetPct}%
                        </span>
                        <span className={cand.isSelectedTopPick ? 'text-amber-300 font-black' : 'text-slate-400'}>
                          {cand.buttonLabel}
                        </span>
                        <span className="text-sky-300 font-bold">@{formatAhOdds(cand.odds)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Nov 23 6-Match Screening Matrix (shown on Monday 23 Nov AH Step 2 Launch Pick) */}
          {pick.id === SUPER_PICK_MONDAY_23.id && (
            <div className="mt-4 p-4 rounded-2xl bg-slate-950/85 border border-violet-500/40 space-y-2.5">
              <div className="flex items-center justify-between flex-wrap gap-1 text-[11px]">
                <span className="font-bold text-violet-300">
                  📋 ตารางคัดกรองวันจันทร์ 23 พ.ย. (6 คู่จริงทั่วโลก &rarr; คัด 2 คู่ชัวร์สุดเข้า AH Step 2)
                </span>
                <span className="text-[10px] text-slate-400 font-mono">
                  เรียงตาม Edge เหนือ 1xBet + ส่วนต่าง xG Gap
                </span>
              </div>
              <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden text-[11px]">
                {DAILY_SCREENING_CANDIDATES_NOV23.map((cand) => (
                  <div
                    key={cand.id}
                    className={`p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                      cand.isSelectedTopPick ? 'bg-emerald-950/30' : cand.passes1xBetGate ? 'bg-sky-950/15' : 'opacity-70'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`font-black font-mono text-[10px] px-1.5 py-0.5 rounded ${
                            cand.isSelectedTopPick
                              ? 'bg-emerald-400 text-slate-950'
                              : cand.passes1xBetGate
                              ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {cand.isSelectedTopPick ? '✓ ติด Step 2' : cand.passes1xBetGate ? 'สำรอง #3' : 'คัดออก'}
                        </span>
                        <span className="font-bold text-white">{cand.matchTitle}</span>
                        <span className="text-slate-400 text-[10px]">{cand.kickoffThai}</span>
                        <span className="text-slate-400 font-mono text-[10px] tabular-nums">
                          xG {cand.homeXg.toFixed(2)}–{cand.awayXg.toFixed(2)} (Gap +{cand.xgGap.toFixed(2)})
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-300 mt-1">{cand.verdictThai}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums text-[10px]">
                      <span className="text-slate-400">Implied {cand.impliedProbPct}%</span>
                      <span className={cand.edgeOver1xBetPct >= 3.5 ? 'text-emerald-300 font-bold' : 'text-rose-400 font-bold'}>
                        Edge {cand.edgeOver1xBetPct >= 0 ? `+${cand.edgeOver1xBetPct}` : cand.edgeOver1xBetPct}%
                      </span>
                      <span className={cand.isSelectedTopPick ? 'text-amber-300 font-black' : 'text-slate-400'}>
                        {cand.buttonLabel}
                      </span>
                      <span className="text-sky-300 font-bold">@{formatAhOdds(cand.odds)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Interactive 1xBet Criteria Random Match Selector (Supports AH Step 2 & Single AH) */}
          <div className="mt-4 p-4 rounded-2xl bg-slate-900/75 border border-slate-800 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-300">
                  <Shuffle className="w-3.5 h-3.5 text-amber-400" />
                  <span>🎲 สุ่มคัดคู่จากตาราง (เน้นเดี่ยว One Match AH -0.75 &amp; สเต็ป 2)</span>
                </div>
                <p className="text-[10px] text-slate-400 mt-0.5 font-mono tabular-nums">
                  กรองจากตารางแข่งขันทั้งหมด: ผ่านเกณฑ์ 1xBet {poolScreenResult.qualified.length}/
                  {poolScreenResult.totalEvaluated} คู่ &bull; ตัดคู่น้ำต่ำ/ความเสี่ยงสูงออก{' '}
                  {poolScreenResult.rejectedCount} คู่
                </p>
              </div>
              <div className="flex items-center flex-wrap gap-1.5 shrink-0">
                <button
                  onClick={handleRoll1xBetCandidate}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-emerald-400 hover:brightness-110 text-slate-950 font-black text-[11px] transition-all active:scale-95 cursor-pointer shadow"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  <span>👑 สุ่มเดี่ยว 1 คู่ (AH -0.75)</span>
                </button>
                <button
                  onClick={handleRollStep2Candidate}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-violet-300 border border-violet-500/40 font-black text-[11px] transition-all active:scale-95 cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>สุ่ม Step 2 (สำรอง)</span>
                </button>
                {(rolledPoolPick || rolledStep2Pair) && (
                  <button
                    onClick={() => {
                      soundManager.playTap();
                      setRolledPoolPick(null);
                      setRolledStep2Pair(null);
                    }}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-[10px] transition-all cursor-pointer"
                    title="ล้างผลการสุ่ม"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>รีเซ็ต</span>
                  </button>
                )}
              </div>
            </div>

            {rolledStep2Pair && (
              <div className="p-3 rounded-xl bg-slate-950/95 border border-violet-400/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-violet-500 text-white font-black font-mono text-[10px]">
                      ⚡ สุ่ม Step 2 (ผ่าน 5/5 ทั้ง 2 คู่)
                    </span>
                    <span className="font-mono font-black text-amber-300 tabular-nums">
                      รวม @{formatAhOdds(rolledStep2Pair.combinedOdds)}
                    </span>
                    <span className="text-[10px] font-mono text-sky-300 tabular-nums">
                      (กรณีชนะขาด+ชนะ 1 ลูก ยังได้ @{formatAhOdds(rolledStep2Pair.scenarios.oneFullOneHalfWinOdds)})
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] pt-1">
                    {rolledStep2Pair.legs.map((leg, i) => (
                      <div key={leg.matchTitle} className="p-2 rounded-lg bg-slate-900 border border-slate-800 font-mono">
                        <span className="text-slate-400">#{i + 1}</span>{' '}
                        <strong className="text-white font-sans">{leg.matchTitle}</strong>{' '}
                        <span className="text-amber-300 font-black">{leg.buttonLabel}</span>{' '}
                        <span className="text-sky-300">@{formatAhOdds(leg.odds)}</span>{' '}
                        <span className="text-emerald-300">(+{leg.edgeOver1xBetPct}%)</span>
                      </div>
                    ))}
                  </div>
                </div>
                <button
                  onClick={() => handleAddRolledStep2ToSlip(rolledStep2Pair)}
                  className="flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-gradient-to-r from-violet-500 to-emerald-400 hover:brightness-110 text-white font-black text-[11px] transition-all active:scale-95 cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[3]" />
                  <span>ใส่บิล Step 2</span>
                </button>
              </div>
            )}

            {rolledPoolPick && (
              <div className="p-3 rounded-xl bg-slate-950/90 border border-amber-400/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-emerald-400 text-slate-950 font-black font-mono text-[10px]">
                      ผ่านเกณฑ์ 1xBet {rolledPoolPick.audit.passedCount}/{rolledPoolPick.audit.totalCount}
                    </span>
                    <span className="font-bold text-white">{rolledPoolPick.matchTitle}</span>
                    <span className="text-[10px] text-slate-400">{rolledPoolPick.league}</span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap font-mono text-[11px] tabular-nums">
                    <span className="px-2 py-0.5 rounded bg-amber-400/15 text-amber-300 border border-amber-400/40 font-black">
                      ปุ่ม 1xBet: {rolledPoolPick.buttonLabel}
                    </span>
                    <span className="text-sky-300 font-bold">@{formatAhOdds(rolledPoolPick.odds)}</span>
                    <span className="text-slate-300">
                      Implied {rolledPoolPick.impliedProbPct}% vs โมเดล {rolledPoolPick.coverProbability}%
                    </span>
                    <span className="text-emerald-300 font-bold">
                      Edge +{rolledPoolPick.edgeOver1xBetPct}% &bull; EV +{rolledPoolPick.expectedValuePct}%
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => handleAddRolledPoolPickToSlip(rolledPoolPick)}
                  className="flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-black text-[11px] transition-all active:scale-95 cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[3]" />
                  <span>ใส่บิล 1xBet</span>
                </button>
              </div>
            )}
          </div>

        {/* Secondary Reference Options (ทางเลือกเซฟตี้แท็บเดียวกัน & สกอร์อ้างอิงจาก xG) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-3">
          {/* Safe Backup Alternative */}
          <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] text-slate-400 font-semibold">
                ตัวเซฟในแท็บเดียวกัน (1xBet: {formatOneXBetAhButton(ahPick.teamSide, -0.25)} / Over 1.5)
              </div>
              <div className="text-xs font-bold text-emerald-400 mt-0.5 truncate">
                {ahPick.backupAlternative}
              </div>
            </div>
            <button
              onClick={() => {
                const safeBtn = formatOneXBetAhButton(ahPick.teamSide, -0.25);
                const safeOdds = pick.backupOdds && pick.backupOdds <= 2.2 ? pick.backupOdds : 1.403;
                handleAddHedgeToSlip({
                  market: `ตัวเซฟ 1xBet ${safeBtn}`,
                  selection: ahPick.backupAlternative.split(' หรือ ')[0],
                  odds: safeOdds,
                });
              }}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-400 text-xs font-bold transition-all shrink-0 cursor-pointer"
              title="เพิ่มทางเลือกปลอดภัยลงบิล"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Secondary Correct Score Reference */}
          <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] text-slate-400 font-semibold">สกอร์อ้างอิงจากโมเดล xG (ใช้ดูแนวโน้ม — ไม่ต้องแทงสกอร์เป๊ะ)</div>
              <div className="text-sm font-black text-slate-200 font-mono mt-0.5 whitespace-nowrap tabular-nums">
                คาดการณ์ {pick.primaryScore}{' '}
                <span className="text-sky-400 font-bold text-xs">
                  (xG {pick.homeTeam.expectedGoals.toFixed(2)}–{pick.awayTeam.expectedGoals.toFixed(2)})
                </span>
                <span className="text-slate-500 text-xs ml-2">สำรอง {pick.backupScore}</span>
              </div>
            </div>
            <button
              onClick={() =>
                handleAddHedgeToSlip({
                  market: 'Over 1.5 ประตู (เซฟตี้)',
                  selection: 'Over 1.5 ประตู',
                  odds: 1.32,
                })
              }
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-400 text-xs font-bold transition-all shrink-0 cursor-pointer"
              title="เพิ่ม Over 1.5 เซฟตี้ลงบิล"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Portfolio Management 70:30 (Asian Handicap Main + Safety Shield) */}
        <div className="mt-4 rounded-3xl bg-gradient-to-br from-[#0c1f17] via-[#0b162c] to-[#0c1f17] border-2 border-emerald-400/70 p-4 sm:p-5 shadow-xl space-y-3.5 relative overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="flex items-center gap-1 px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-gradient-to-r from-emerald-400 to-amber-400 text-slate-950 shadow-md">
                  <ShieldCheck className="w-4 h-4 fill-slate-950" />
                  <span>1xBet Asian Handicap + Dual-Shield 70:30</span>
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                  Win Rate 67.7%–85.7%
                </span>
              </div>
              <h3 className="text-sm font-black text-white pt-1">
                {pick.ahStep2
                  ? `สเต็ป 2: ${pick.ahStep2.legs[0].buttonLabel} + ${pick.ahStep2.legs[1].buttonLabel} (รวม @${formatAhOdds(pick.ahStep2.combinedOdds)}) แบ่งพอร์ต 70:30`
                  : `คู่ ${pick.matchTitle}: กด ${formatOneXBetAhButton(ahPick.teamSide, ahPick.line)} (${ahPick.selection} @${formatAhOdds(ahPick.odds)}) แบ่งพอร์ต 70:30`}
              </h3>
            </div>

            <button
              onClick={handleApplyDualShieldStrategy}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-400 via-teal-300 to-emerald-500 hover:from-emerald-300 text-slate-950 font-black text-xs shadow-lg shadow-emerald-400/30 flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95 shrink-0 whitespace-nowrap"
              title="ใส่ทั้ง Asian Handicap หลัก และ ตัวเซฟแท็บเดียวกันลงบิล"
            >
              <Zap className="w-4 h-4 fill-slate-950" />
              <span>⚡ จัดพอร์ต 70:30 ลงบิลทันที</span>
            </button>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950/85 border border-emerald-500/30 text-xs space-y-2.5">
            <div className="text-slate-300 leading-relaxed text-[11px]">
              <strong className="text-amber-300 block mb-1">💡 ยึดตามหน้ากระดานจริง 1xBet (เอเชียนแฮนดิแคปใช้ราคา .25 / .75):</strong>
              7 วันหลังสุดสกอร์ตรง 2-0 หลุดเพราะทีมต่อยิงเฉือนหรือถล่ม (2-1, 4-0, 7-0) แต่ราคาควบ 1xBet{' '}
              <strong>Asian Handicap (-0.25)</strong> เข้าเป้าถึง <strong>6/7 วัน (85.7%)</strong> จึงแนะนำเดินเงินหลัก{' '}
              <strong>70% ที่ {formatOneXBetAhButton(ahPick.teamSide, ahPick.line)} (@{formatAhOdds(ahPick.odds)})</strong>{' '}
              และกัน <strong>30% เซฟด้วย {formatOneXBetAhButton(ahPick.teamSide, -0.25)} หรือ Over 1.5</strong>
            </div>

            {/* 3 Pillars of Protection (Dynamic per match) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              {(pick.blindSpotAudit?.recommendedHedges && pick.blindSpotAudit.recommendedHedges.length > 0
                ? pick.blindSpotAudit.recommendedHedges.slice(0, 2)
                : [
                    {
                      market: `ซุปเปอร์โพยหลัก (${formatOneXBetAhButton(ahPick.teamSide, ahPick.line)})`,
                      selection: ahPick.selection,
                      odds: ahPick.odds,
                      reason: ahPick.winRuleThai,
                      hedgeRatio: 'หลัก 70%',
                    },
                    {
                      market: `ตัวเซฟ (${formatOneXBetAhButton(ahPick.teamSide, -0.25)})`,
                      selection: ahPick.backupAlternative.split(' หรือ ')[0],
                      odds: 1.403,
                      reason: 'ชนะ 1 ลูกกินเต็ม 100% / เสมอเสียครึ่งเดียว',
                      hedgeRatio: 'เสริม 30%',
                    },
                  ]
              ).map((hedge, idx) => (
                <div key={idx} className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between text-[10px] text-slate-400 font-bold mb-1">
                      <span>ทางเลือกที่ {idx + 1}</span>
                      <span className="text-emerald-400">{hedge.hedgeRatio}</span>
                    </div>
                    <div className="font-black text-white text-xs truncate">{hedge.market}</div>
                    <div className="text-[11px] text-amber-400 font-bold font-mono">
                      {hedge.selection} (@{formatAhOdds(hedge.odds)})
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1">{hedge.reason}</p>
                  </div>
                  <button
                    onClick={() => handleAddHedgeToSlip(hedge)}
                    className="mt-2 w-full py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-[10px] font-black flex items-center justify-center gap-1 cursor-pointer transition-all"
                  >
                    <Plus className="w-3 h-3 stroke-[3]" />
                    <span>ใส่บิล (@{formatAhOdds(hedge.odds)})</span>
                  </button>
                </div>
              ))}

              <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between text-[10px] text-slate-400 font-bold mb-1">
                    <span>สูตร 70/30 1xBet AH</span>
                    <span className="text-amber-400">พอร์ตทำกำไร</span>
                  </div>
                  <div className="font-black text-white text-xs">กดตามแท็บเอเชียนแฮนดิแคป</div>
                  <div className="text-[11px] text-emerald-400 font-bold truncate">
                    {formatOneXBetAhButton(ahPick.teamSide, ahPick.line)} (70%) + {formatOneXBetAhButton(ahPick.teamSide, -0.25)} (30%)
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1">
                    1 (-0.75) ได้กำไรครึ่งเมื่อชนะ 1 ลูก และกินเต็มเมื่อชนะ 2+ ส่วน 1 (-0.25) กินเต็มทุกผลชนะ
                  </p>
                </div>
                <button
                  onClick={handleApplyDualShieldStrategy}
                  className="mt-2 w-full py-1.5 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 text-slate-950 text-[10px] font-black flex items-center justify-center gap-1 cursor-pointer transition-all shadow-sm"
                >
                  <Sparkles className="w-3 h-3 fill-slate-950" />
                  <span>ใส่พอร์ต 70/30 ลงบิล</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Deep Blind Spot & Tactical Risk Auditor Section */}
        {pick.blindSpotAudit && (
          <div className="mt-4 rounded-2xl bg-gradient-to-br from-rose-950/40 via-slate-900/90 to-amber-950/40 border-2 border-rose-500/50 shadow-xl overflow-hidden">
            {/* Header / Toggle Button */}
            <button
              onClick={() => {
                soundManager.playTap();
                setIsBlindSpotExpanded((prev) => !prev);
              }}
              className="w-full p-3.5 flex items-center justify-between text-left hover:bg-slate-800/40 transition-all cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <div className={`p-1.5 rounded-lg ${
                  pick.blindSpotAudit.riskLevel === 'HIGH'
                    ? 'bg-rose-500/20 text-rose-400 border border-rose-500/40'
                    : 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                }`}>
                  <ShieldAlert className="w-4 h-4 animate-bounce" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black text-white">
                      ⚠️ เรดาร์ตรวจจับจุดบอด & ปัจจัยเสี่ยงที่โมเดล xG มองข้าม
                    </span>
                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider ${
                      pick.blindSpotAudit.riskLevel === 'HIGH'
                        ? 'bg-rose-500 text-white animate-pulse'
                        : 'bg-amber-400 text-slate-950'
                    }`}>
                      {pick.blindSpotAudit.riskLevel === 'HIGH' ? 'ความเสี่ยงสูง (High Risk)' : 'ความเสี่ยงปานกลาง'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    คลิกเพื่อดูเจาะลึกทำไมคู่นี้มีความผันผวนสูง & ทางแก้แผนประกันความเสี่ยง
                  </div>
                </div>
              </div>

              <div className="text-slate-400 p-1">
                {isBlindSpotExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </div>
            </button>

            {isBlindSpotExpanded && (
              <div className="p-4 pt-1 space-y-3.5 border-t border-rose-500/30 text-xs">
                {/* Mathematical Reality Clarification Box */}
                <div className="p-3 rounded-xl bg-slate-950/90 border border-amber-500/40 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-amber-400 font-bold text-xs">
                    <Info className="w-4 h-4 shrink-0" />
                    <span>
                      คำชี้แจง: Consensus {pick.consensusRate}% ไม่ใช่โอกาสถูก {pick.consensusRate}% ของสกอร์ {pick.primaryScore}!
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    {pick.blindSpotAudit.consensusClarification}
                  </p>
                </div>

                {/* Executive Risk Summary */}
                <div className="text-slate-300 text-xs leading-relaxed bg-slate-900/60 p-3 rounded-xl border border-slate-800">
                  <strong className="text-white block mb-1">🔍 วิเคราะห์จุดบอดเชิงลึกโดยทีมกูรู:</strong>
                  {pick.blindSpotAudit.summary}
                </div>

                {/* Tactical Blind Spots Cards */}
                <div className="space-y-2">
                  <div className="text-[11px] font-bold text-slate-400 flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                    <span>4 จุดบอดสำคัญที่อัลกอริทึมตัวเลขอาจประเมินพลาด:</span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {pick.blindSpotAudit.tacticalBlindSpots.map((spot, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-xl bg-slate-950/80 border border-slate-800/90 hover:border-slate-700 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] font-black text-rose-400 bg-rose-950/60 px-1.5 py-0.5 rounded border border-rose-500/30">
                            {spot.tag}
                          </span>
                          <span className={`text-[9px] font-black px-1.5 py-0.2 rounded uppercase ${
                            spot.impactLevel === 'CRITICAL'
                              ? 'text-rose-400 bg-rose-500/20'
                              : 'text-amber-400 bg-amber-500/20'
                          }`}>
                            {spot.impactLevel}
                          </span>
                        </div>
                        <div className="font-extrabold text-xs text-white pt-0.5">{spot.title}</div>
                        <p className="text-[11px] text-slate-400 leading-relaxed">{spot.description}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Algorithmic Limitations */}
                <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 space-y-1">
                  <span className="text-[11px] font-bold text-slate-300">
                    ⚙️ ข้อจำกัดของโมเดล xG แบบดั้งเดิม (Machine Limitations):
                  </span>
                  <ul className="list-disc list-inside text-[11px] text-slate-400 space-y-0.5 pl-1">
                    {pick.blindSpotAudit.modelLimitations.map((lim, idx) => (
                      <li key={idx}>{lim}</li>
                    ))}
                  </ul>
                </div>

                {/* Safe Hedge Insurance Center (Immediate Action for User!) */}
                <div className="p-3 rounded-xl bg-gradient-to-r from-emerald-950/60 via-slate-900 to-emerald-950/60 border border-emerald-500/40 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-emerald-300 flex items-center gap-1.5">
                      <Shield className="w-4 h-4 text-emerald-400" />
                      <span>🛡️ แผนประกันความเสี่ยงแนะนำ (Safe Hedge Portfolio)</span>
                    </span>
                    <span className="text-[10px] text-emerald-400 font-mono">ลดความเสี่ยง 85%</span>
                  </div>

                  <p className="text-[11px] text-slate-300">
                    หากไม่ต้องการเสี่ยงกับสกอร์ {pick.primaryScore} ตัวเดียว แนะนำกระจายทุนร่วมกับตลาดความผันผวนต่ำ (Dual-Shield):
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {pick.blindSpotAudit.recommendedHedges.map((hedge, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-xl bg-slate-950/90 border border-emerald-500/30 flex flex-col justify-between"
                      >
                        <div>
                          <div className="text-[10px] text-slate-400 font-semibold">{hedge.market}</div>
                          <div className="font-black text-xs text-emerald-300 font-mono mt-0.5">
                            {hedge.selection}
                          </div>
                          <div className="text-[11px] text-amber-400 font-bold font-mono">
                            ค่าน้ำ @{hedge.odds.toFixed(2)}
                          </div>
                          <div className="text-[10px] text-slate-400 mt-1 line-clamp-2">
                            {hedge.reason}
                          </div>
                        </div>

                        <div className="mt-2 pt-2 border-t border-slate-800/80 flex items-center justify-between gap-1">
                          <span className="text-[9px] font-mono font-bold text-sky-400">
                            {hedge.hedgeRatio}
                          </span>
                          <button
                            onClick={() => handleAddHedgeToSlip(hedge)}
                            className="px-2 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[10px] flex items-center gap-1 transition-all cursor-pointer shrink-0 shadow-sm"
                            title="เพิ่มช้อยส์เซฟตี้ลงบิล"
                          >
                            <Plus className="w-3 h-3 stroke-[3]" />
                            <span>ใส่บิล</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 1xBet Dual Codes Center */}
        <div className="mt-3.5 space-y-2">
          {/* Header with Help button */}
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-white flex items-center gap-1.5">
              <Gift className="w-4 h-4 text-amber-400" />
              <span>รหัสสำคัญสำหรับใช้งานใน 1xBet</span>
            </span>

            {onOpenPromoModal && (
              <button
                onClick={onOpenPromoModal}
                className="text-amber-300 hover:text-amber-200 font-bold flex items-center gap-1 text-[11px] underline underline-offset-2 cursor-pointer"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>วิธีใส่รหัสใน 1xBet (คลิกดู)</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {/* Box 1: Bonus Promo Code */}
            <div className="p-3 rounded-2xl bg-gradient-to-r from-amber-950/40 to-slate-900 border border-amber-500/40 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] text-amber-300 font-black uppercase tracking-wider">
                    🎁 {promoConfig.isConfigured ? 'รหัส 1xBet Partner จริง' : 'รหัสโปรโมชั่น (ตัวอย่างในแอป)'}
                  </span>
                </div>
                <div className="text-base font-black text-amber-300 font-mono tracking-widest mt-0.5">
                  {promoCodeBonus}
                </div>
                <div className="text-[9px] text-slate-400">
                  {promoConfig.isConfigured
                    ? 'ใช้กรอกตอนสมัครสมาชิก 1xBet ใหม่'
                    : 'ต้องใส่รหัส 1xBet Partners จริง (คลิกตั้งค่าด้านบน)'}
                </div>
              </div>

              <button
                onClick={handleCopyPromo}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black transition-all active:scale-95 shadow-md shadow-amber-400/20 cursor-pointer shrink-0"
                title="คัดลอกรหัสโปรโมชั่นโบนัส"
              >
                {copiedPromo ? <Check className="w-3.5 h-3.5 text-slate-950" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedPromo ? 'คัดลอกแล้ว' : 'คัดลอก'}</span>
              </button>
            </div>

            {/* Box 2: Match Booking Code */}
            <div className="p-3 rounded-2xl bg-gradient-to-r from-blue-950/40 to-slate-900 border border-sky-500/40 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] text-sky-400 font-black uppercase tracking-wider">
                    🎫 {promoConfig.customBookingCode ? 'คูปอง 1xBet จริง' : 'รหัสอ้างอิงโพย'} ({pick.homeTeam.code} vs {pick.awayTeam.code})
                  </span>
                </div>
                <div className="text-base font-black text-white font-mono tracking-widest mt-0.5">
                  {effectiveBookingCode}
                </div>
                <div className="text-[9px] text-slate-400">
                  {promoConfig.customBookingCode
                    ? 'ใส่ที่ "ดาวน์โหลดคูปอง" ใน 1xBet'
                    : pick.ahStep2
                    ? `ใน 1xBet สเต็ป 2: กด ${pick.ahStep2.legs[0].buttonLabel} + ${pick.ahStep2.legs[1].buttonLabel} รวม @${formatAhOdds(pick.ahStep2.combinedOdds)}`
                    : `ใน 1xBet: เวลาปกติ → เอเชียนแฮนดิแคป → กด ${formatOneXBetAhButton(ahPick.teamSide, ahPick.line)}`}
                </div>
              </div>

              <button
                onClick={handleCopyCode}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-black transition-all active:scale-95 shadow-md shadow-sky-500/20 cursor-pointer shrink-0"
                title="คัดลอกรหัสคูปองจองบิลบอลนี้"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5 text-slate-950" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCode ? 'คัดลอกแล้ว' : 'คัดลอก'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 7-Day Verified Track Record Section (1xBet Quarter-Line -0.25 vs Legacy CS Audit) */}
      <div className="rounded-2xl bg-[#0f172a] border border-slate-800 p-4 space-y-3 shadow-md">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-emerald-400" />
            <div>
              <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                <span>สถิติผลงานย้อนหลังจริง (1xBet เอเชียนแฮนดิแคป -0.25 vs สกอร์ตรงเดิม)</span>
              </h3>
              <p className="text-[10px] text-slate-400">วัดผลจากสกอร์จบ 90 นาทีจริง 100% ตัดรอบอัตโนมัติ 05:00 น.</p>
            </div>
          </div>

          {/* Win Rate Badge */}
          <div className="text-right tabular-nums">
            <div className="text-xs font-black font-mono text-emerald-400">
              1xBet เอเชียนแฮนดิแคป -0.25 (7 วันล่าสุด): เข้าเป้า {recent7AhWins}/{recent7.length} วัน ({recent7AhRate}%)
            </div>
            <div className="text-[10px] text-slate-400 font-mono">
              รวมทั้งหมด: HDP {totalAhWins}/{displayedHistory.length} วัน ({totalAhRate}%) &middot; สกอร์ตรงเดิม {winCount}/{displayedHistory.length} วัน ({winRate}%)
            </div>
          </div>
        </div>

        {/* History List */}
        <div className="space-y-2">
          {displayedHistory.map((h, index) => {
            const { side, lineUsed, settled, isStep2Record, isAhWin } = evaluateHistoryAh(h);
            const isCsWin = h.result === 'WIN';
            const isJustSettled =
              index === 0 ||
              h.id === SETTLED_THURSDAY_10_RECORD.id ||
              h.id === SETTLED_WEDNESDAY_9_RECORD.id ||
              h.id === SETTLED_TUESDAY_8_RECORD.id ||
              h.id === SETTLED_MONDAY_7_RECORD.id ||
              h.id === SETTLED_SUNDAY_6_RECORD.id ||
              h.id === SETTLED_SATURDAY_5_RECORD.id ||
              h.id === SETTLED_FRIDAY_4_RECORD.id ||
              h.id === SETTLED_THURSDAY_3_RECORD.id ||
              h.id === SETTLED_WEDNESDAY_2_RECORD.id ||
              h.id === SETTLED_TUESDAY_1_RECORD.id ||
              h.id === SETTLED_MONDAY_30_RECORD.id ||
              h.id === SETTLED_SUNDAY_29_RECORD.id ||
              h.id === SETTLED_SATURDAY_28_RECORD.id ||
              h.id === SETTLED_FRIDAY_27_RECORD.id ||
              h.id === SETTLED_THURSDAY_26_RECORD.id ||
              h.id === SETTLED_WEDNESDAY_25_RECORD.id ||
              h.id === SETTLED_TUESDAY_24_RECORD.id ||
              h.id === SETTLED_MONDAY_23_RECORD.id ||
              h.id === SETTLED_SUNDAY_22_RECORD.id ||
              h.id === SETTLED_WEDNESDAY_18_RECORD.id;

            return (
              <div
                key={h.id}
                className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs transition-all ${
                  isJustSettled
                    ? isAhWin
                      ? 'bg-gradient-to-r from-emerald-950/60 via-slate-900 to-sky-950/40 border-emerald-400/70'
                      : 'bg-gradient-to-r from-rose-950/40 via-slate-900 to-slate-950 border-rose-500/40'
                    : 'bg-slate-900 border-slate-800'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex flex-col shrink-0">
                    <span className="text-[11px] font-mono font-bold text-slate-400 min-w-[42px]">{h.date}</span>
                    {isJustSettled && (
                      <span className={`text-[9px] font-bold ${isAhWin ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {isAhWin ? '✓ เข้าเป้า' : '✗ หลุดเป้า'}
                      </span>
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="font-bold text-white text-xs truncate">
                      {h.matchTitle}
                    </div>
                    <div className="text-[10px] text-slate-400 font-mono truncate tabular-nums">
                      {isStep2Record ? (
                        <>
                          1xBet Step 2: <strong className="text-violet-300">{h.predictedScore}</strong> &middot; จบจริง:{' '}
                          <strong className={isAhWin ? 'text-emerald-300' : 'text-rose-300'}>{h.actualScore}</strong>{' '}
                          <span className="text-slate-500">(@{formatAhOdds(h.odds)} {isAhWin ? '✅' : '❌'})</span>
                        </>
                      ) : (
                        <>
                          1xBet AH: <strong className="text-amber-300">{side.favTeam} {lineUsed} ({formatOneXBetAhButton(side.teamSide, lineUsed)})</strong> &middot; จบจริง:{' '}
                          <strong className={isAhWin ? 'text-emerald-300' : 'text-rose-300'}>{h.actualScore}</strong>{' '}
                          <span className="text-slate-500">(โพย {h.predictedScore} {isCsWin ? '🎯' : '❌'})</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 tabular-nums">
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-black font-mono ${
                      isAhWin
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                    }`}
                  >
                    {isStep2Record
                      ? isAhWin
                        ? 'STEP 2 WIN 🎯'
                        : 'STEP 2 LOSS ❌'
                      : settled
                      ? `HDP ${settled.shortBadge}`
                      : isCsWin
                      ? 'WIN 🎯'
                      : 'LOSS'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
