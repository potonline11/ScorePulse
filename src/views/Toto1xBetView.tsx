import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  RefreshCw,
  Copy,
  Check,
  Send,
  SlidersHorizontal,
  Edit3,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Upload,
  RotateCcw,
  AlertCircle,
  Bell,
  Clock,
} from 'lucide-react';
import {
  TotoMode,
  TotoStrategy,
  TotoOutcome,
  TotoRawMatchInput,
  TotoSelectionMap,
  TOTO_MODE_CONFIGS,
  analyzeTotoMatch,
  computeTicketDistribution,
  optimizeTotoTicket,
  formatOutcomeCode,
  formatTotoTicketText,
  sortOutcomesCanonical,
} from '../utils/totoMath';
import { soundManager } from '../utils/audio';

const COMBO_PRESETS = [1, 4, 8, 16, 32, 64, 128];
const TIME_PRESETS = ['06:30', '09:00', '10:00', '12:00', '15:00', '18:00'];
const TOTO_SCHEDULE_STORAGE_KEY = 'scorepulse_toto_schedule_v1';

interface TotoScheduleState {
  enabled: boolean;
  notifyTime: string;
  mode: TotoMode;
  strategy: TotoStrategy;
  maxCombinations: number;
  stakePerCombo: number;
  lastSentCalendarDate?: string;
  lastStatus?: string;
  lastMessage?: string;
}

const STRATEGY_OPTIONS: Array<{
  id: TotoStrategy;
  label: string;
  desc: string;
}> = [
  {
    id: 'BALANCED',
    label: 'สมดุล Quant',
    desc: 'เพิ่มโอกาสเข้ากรอบ 9–13 คู่สูงสุดต่อต้นทุน',
  },
  {
    id: 'SAFE_CASHIN',
    label: 'เน้นเข้ากรอบ 9+',
    desc: 'โฟกัสทำเปอร์เซ็นต์ติดรางวัลขั้นต่ำสูงสุด',
  },
  {
    id: 'JACKPOT_CONTRARIAN',
    label: 'ล่าแจ็กพอตสวนพูล',
    desc: 'ดักหน้าคุ้มพูล (Value Index สูง) หลบคู่คนแทงล้น',
  },
];

export const Toto1xBetView: React.FC = () => {
  const [mode, setMode] = useState<TotoMode>('TOTO_15');
  const [strategy, setStrategy] = useState<TotoStrategy>('BALANCED');
  const [maxCombinations, setMaxCombinations] = useState<number>(16);
  const [stakePerCombo, setStakePerCombo] = useState<number>(20);

  const [rawMatches, setRawMatches] = useState<TotoRawMatchInput[]>([]);
  const [selections, setSelections] = useState<TotoSelectionMap>({});
  const [drawLabel, setDrawLabel] = useState<string>('กำลังโหลดโปรแกรมแข่งจริง...');
  const [syncedAtBkk, setSyncedAtBkk] = useState<string>('');
  const [totalScanned, setTotalScanned] = useState<number>(0);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [showBulkPaste, setShowBulkPaste] = useState<boolean>(false);
  const [bulkPasteText, setBulkPasteText] = useState<string>('');
  const [bulkPasteError, setBulkPasteError] = useState<string | null>(null);

  const [copiedTicket, setCopiedTicket] = useState<boolean>(false);
  const [tgSending, setTgSending] = useState<boolean>(false);
  const [tgFeedback, setTgFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Automated TOTO Telegram Notification Schedule State
  const [showSchedulePanel, setShowSchedulePanel] = useState<boolean>(false);
  const [schedule, setSchedule] = useState<TotoScheduleState>({
    enabled: true,
    notifyTime: '06:30',
    mode: 'TOTO_15',
    strategy: 'BALANCED',
    maxCombinations: 16,
    stakePerCombo: 20,
  });
  const [telegramConnected, setTelegramConnected] = useState<boolean>(false);
  const [verifiedBotUsername, setVerifiedBotUsername] = useState<string>('');
  const [scheduleSaving, setScheduleSaving] = useState<boolean>(false);
  const [scheduleFeedback, setScheduleFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const cfg = TOTO_MODE_CONFIGS[mode];

  // Re-analyze matches instantaneously whenever user edits odds/teams or loads a live slate
  const analyzedMatches = useMemo(() => {
    return rawMatches.map((m, idx) => analyzeTotoMatch({ ...m, index: idx + 1 }));
  }, [rawMatches]);

  // Exact Poisson-Binomial DP stats for current selections
  const distStats = useMemo(() => {
    return computeTicketDistribution(analyzedMatches, selections, mode);
  }, [analyzedMatches, selections, mode]);

  const applyOptimization = useCallback(
    (
      matchesInput: TotoRawMatchInput[],
      nextMode: TotoMode,
      nextStrategy: TotoStrategy,
      nextMaxCombos: number
    ) => {
      const analyzed = matchesInput.map((m, idx) => analyzeTotoMatch({ ...m, index: idx + 1 }));
      const effectiveMax = TOTO_MODE_CONFIGS[nextMode].allowMultiCoverage ? nextMaxCombos : 1;
      const opt = optimizeTotoTicket(analyzed, nextMode, nextStrategy, effectiveMax);
      setSelections(opt);
    },
    []
  );

  const loadLiveSlate = useCallback(
    async (targetMode: TotoMode, forceRefresh = false) => {
      setIsLoading(true);
      setErrorMsg(null);
      setTgFeedback(null);
      try {
        const res = await fetch(
          `/api/toto/slate?mode=${encodeURIComponent(targetMode)}${forceRefresh ? '&refresh=1' : ''}`
        );
        const data = await res.json();
        if (!res.ok || !data.success || !Array.isArray(data.matches)) {
          throw new Error(data?.error || 'ไม่สามารถโหลดตาราง TOTO สดได้');
        }
        const loadedRaw: TotoRawMatchInput[] = data.matches.map((m: any, idx: number) => ({
          id: m.id || `toto-${idx + 1}`,
          index: idx + 1,
          league: m.league || 'European League',
          leagueSlug: m.leagueSlug,
          kickoffIsoUtc: m.kickoffIsoUtc,
          kickoffThai: m.kickoffThai || 'รอบถัดไป',
          homeTeam: m.homeTeam,
          awayTeam: m.awayTeam,
          homeCode: m.homeCode,
          awayCode: m.awayCode,
          homeRecord: m.homeRecord || '',
          awayRecord: m.awayRecord || '',
          homeFormRecentFirst: m.homeFormRecentFirst || '',
          awayFormRecentFirst: m.awayFormRecentFirst || '',
          homeML: Number(m.homeML) || 2.1,
          drawML: Number(m.drawML) || 3.4,
          awayML: Number(m.awayML) || 3.5,
          overUnder: Number(m.overUnder) || 2.5,
          isLiveSynced: true,
        }));
        setRawMatches(loadedRaw);
        setDrawLabel(data.drawLabel || 'รอบสด Live Pool');
        setSyncedAtBkk(data.syncedAtBkk || '');
        setTotalScanned(Number(data.totalFixturesScanned) || loadedRaw.length);
        setEditingRowId(null);
        setExpandedRowId(null);

        const nextStake = TOTO_MODE_CONFIGS[targetMode].defaultStakePerCombo;
        setStakePerCombo(nextStake);
        applyOptimization(loadedRaw, targetMode, strategy, maxCombinations);
      } catch (err: any) {
        setErrorMsg(err?.message || 'โหลดข้อมูลตาราง TOTO ไม่สำเร็จ');
      } finally {
        setIsLoading(false);
      }
    },
    [applyOptimization, maxCombinations, strategy]
  );

  useEffect(() => {
    loadLiveSlate(mode, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // Load saved TOTO auto-notification schedule from server (with localStorage self-heal)
  useEffect(() => {
    let active = true;
    const loadSchedule = async () => {
      try {
        const res = await fetch('/api/toto/schedule');
        if (!res.ok) return;
        const data = await res.json();
        if (!active || !data.success) return;
        setTelegramConnected(Boolean(data.telegramConnected));
        setVerifiedBotUsername(data.verifiedBotUsername || '');
        if (data.schedule) {
          // If server has default disabled state but user saved an enabled schedule in localStorage, restore it
          if (!data.schedule.enabled && typeof window !== 'undefined') {
            try {
              const rawLocal = window.localStorage.getItem(TOTO_SCHEDULE_STORAGE_KEY);
              if (rawLocal) {
                const localSched = JSON.parse(rawLocal);
                if (localSched?.enabled) {
                  setSchedule(localSched);
                  await fetch('/api/toto/schedule', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(localSched),
                  });
                  return;
                }
              }
            } catch {
              // ignore storage errors
            }
          }
          setSchedule(data.schedule);
        }
      } catch {
        // ignore network errors
      }
    };
    loadSchedule();
    return () => {
      active = false;
    };
  }, []);

  const handleSaveSchedule = async (override?: Partial<TotoScheduleState>) => {
    soundManager.playTap();
    setScheduleSaving(true);
    setScheduleFeedback(null);
    const payload: TotoScheduleState = {
      ...schedule,
      ...override,
    };
    try {
      const res = await fetch('/api/toto/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data?.error || 'บันทึกเวลาแจ้งเตือน TOTO ไม่สำเร็จ');
      }
      setSchedule(data.schedule);
      setTelegramConnected(Boolean(data.telegramConnected));
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(TOTO_SCHEDULE_STORAGE_KEY, JSON.stringify(data.schedule));
        } catch {
          // ignore
        }
      }
      setScheduleFeedback({ ok: true, text: data.message });
    } catch (err: any) {
      setScheduleFeedback({ ok: false, text: err?.message || 'บันทึกไม่สำเร็จ' });
    } finally {
      setScheduleSaving(false);
    }
  };

  const handleStrategyChange = (nextStrategy: TotoStrategy) => {
    soundManager.playTap();
    setStrategy(nextStrategy);
    applyOptimization(rawMatches, mode, nextStrategy, maxCombinations);
  };

  const handleComboCapChange = (cap: number) => {
    soundManager.playTap();
    setMaxCombinations(cap);
    applyOptimization(rawMatches, mode, strategy, cap);
  };

  const handleToggleOutcome = (matchId: string, outcome: TotoOutcome) => {
    soundManager.playTap();
    setSelections((prev) => {
      const current = prev[matchId] || ['1'];
      if (!cfg.allowMultiCoverage) {
        return { ...prev, [matchId]: [outcome] };
      }
      const exists = current.includes(outcome);
      if (exists) {
        if (current.length <= 1) return prev; // Always keep at least 1 outcome per match
        return { ...prev, [matchId]: sortOutcomesCanonical(current.filter((o) => o !== outcome)) };
      }
      return { ...prev, [matchId]: sortOutcomesCanonical([...current, outcome]) };
    });
  };

  const handleUpdateMatchField = (
    matchId: string,
    field: 'homeTeam' | 'awayTeam' | 'league' | 'homeML' | 'drawML' | 'awayML',
    value: string
  ) => {
    setRawMatches((prev) =>
      prev.map((m) => {
        if (m.id !== matchId) return m;
        if (field === 'homeML' || field === 'drawML' || field === 'awayML') {
          const parsed = parseFloat(value);
          return { ...m, [field]: Number.isFinite(parsed) && parsed >= 1.02 ? parsed : m[field] };
        }
        return { ...m, [field]: value };
      })
    );
  };

  const handleApplyBulkPaste = () => {
    setBulkPasteError(null);
    const lines = bulkPasteText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 3) {
      setBulkPasteError('กรุณาวางรายการอย่างน้อย 3 คู่ รูปแบบ: ทีมเหย้า vs ทีมเยือน, ราคา1, ราคาX, ราคา2');
      return;
    }

    const parsed: TotoRawMatchInput[] = [];
    for (let i = 0; i < Math.min(lines.length, cfg.matchCount); i++) {
      const line = lines[i];
      const parts = line.split(/[,|\t;]+/).map((p) => p.trim());
      const titlePart = parts[0] || '';
      const teams = titlePart.split(/\s+(?:vs\.?|v|-|–)\s+/i);
      const homeTeam = (teams[0] || `Team ${i + 1}A`).trim();
      const awayTeam = (teams[1] || `Team ${i + 1}B`).trim();
      const homeML = parseFloat(parts[1]) || 2.15;
      const drawML = parseFloat(parts[2]) || 3.35;
      const awayML = parseFloat(parts[3]) || 3.4;

      parsed.push({
        id: `toto-custom-${i + 1}-${Date.now()}`,
        index: i + 1,
        league: parts[4] || '1xBet TOTO Coupon',
        kickoffThai: 'คูปอง 1xBet ที่นำเข้า',
        homeTeam,
        awayTeam,
        homeML: Math.max(1.05, homeML),
        drawML: Math.max(1.05, drawML),
        awayML: Math.max(1.05, awayML),
        overUnder: 2.5,
        isLiveSynced: false,
      });
    }

    soundManager.playTap();
    setRawMatches(parsed);
    setDrawLabel(`คูปองกำหนดเอง (${parsed.length} คู่จาก 1xBet)`);
    setShowBulkPaste(false);
    setBulkPasteText('');
    applyOptimization(parsed, mode, strategy, maxCombinations);
  };

  const handleCopyTicket = () => {
    soundManager.playTap();
    const text = formatTotoTicketText({
      mode,
      strategy,
      matches: analyzedMatches,
      selections,
      stakePerCombo,
      html: false,
    });
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text);
      setCopiedTicket(true);
      setTimeout(() => setCopiedTicket(false), 2400);
    }
  };

  const handleSendTelegram = async () => {
    soundManager.playTap();
    setTgSending(true);
    setTgFeedback(null);
    try {
      const res = await fetch('/api/toto/send-telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          strategy,
          stakePerCombo,
          matches: rawMatches,
          selections,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data?.error || 'ส่งโพยเข้า Telegram ไม่สำเร็จ');
      }
      setTgFeedback({ ok: true, text: data.message });
    } catch (err: any) {
      setTgFeedback({ ok: false, text: err?.message || 'ส่งโพยเข้า Telegram ไม่สำเร็จ' });
    } finally {
      setTgSending(false);
    }
  };

  const totalTicketCost = distStats.combinations * stakePerCombo;

  // Slice Poisson-Binomial distribution bars to the meaningful range (from max(4, minPrize-4) to matchCount)
  const distBarRange = useMemo(() => {
    const startK = Math.max(4, distStats.minPrizeHits - 3);
    const items: Array<{ k: number; probPct: number; isPrize: boolean }> = [];
    for (let k = startK; k <= distStats.matchCount; k++) {
      items.push({
        k,
        probPct: Number(((distStats.exactProbs[k] || 0) * 100).toFixed(1)),
        isPrize: k >= distStats.minPrizeHits,
      });
    }
    const maxP = Math.max(1, ...items.map((x) => x.probPct));
    return { items, maxP };
  }, [distStats]);

  return (
    <div className="px-4 pb-28 pt-2 space-y-5 text-slate-100">
      {/* Header & Mode Switcher */}
      <section className="rounded-xl bg-[#0f172a] border border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-white">
              TOTO 1xBet Quantitative Optimizer
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
              <span>{drawLabel}</span>
              <span aria-hidden="true">&middot;</span>
              <span>Power De-Vig + Shannon Entropy + Exact Poisson-Binomial DP</span>
              {syncedAtBkk && (
                <>
                  <span aria-hidden="true">&middot;</span>
                  <span className="font-mono tabular-nums text-slate-300">
                    สแกน {totalScanned} คู่สด ({syncedAtBkk})
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={() => {
                soundManager.playTap();
                loadLiveSlate(mode, true);
              }}
              disabled={isLoading}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>รีเฟรชคู่สด</span>
            </button>

            <button
              onClick={() => {
                soundManager.playTap();
                setShowBulkPaste((v) => !v);
              }}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>นำเข้าคูปอง 1xBet</span>
            </button>

            <button
              onClick={handleCopyTicket}
              disabled={analyzedMatches.length === 0}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              {copiedTicket ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-300">คัดลอกแล้ว</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>คัดลอกโพย</span>
                </>
              )}
            </button>

            <button
              onClick={() => {
                soundManager.playTap();
                setShowSchedulePanel((v) => !v);
              }}
              className={`px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap border ${
                schedule.enabled
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300 hover:bg-emerald-500/25'
                  : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
              }`}
            >
              <Bell className="w-3.5 h-3.5" />
              <span>
                {schedule.enabled ? `ตั้งเวลา ${schedule.notifyTime} น.` : 'ตั้งเวลาแจ้งเตือน'}
              </span>
            </button>

            <button
              onClick={handleSendTelegram}
              disabled={tgSending || analyzedMatches.length === 0}
              className="px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{tgSending ? 'กำลังส่ง...' : 'ส่ง Telegram'}</span>
            </button>
          </div>
        </div>

        {/* Mode Segmented Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800/90">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-950 border border-slate-800">
            {(['TOTO_15', 'TOTO_FOOTBALL_14', 'FREE_TOTO_12'] as TotoMode[]).map((mId) => {
              const active = mode === mId;
              return (
                <button
                  key={mId}
                  onClick={() => {
                    soundManager.playTap();
                    setMode(mId);
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {TOTO_MODE_CONFIGS[mId].shortTitle}
                </button>
              );
            })}
          </div>

          <p className="text-xs text-slate-400">{cfg.prizeNoteThai}</p>
        </div>

        {tgFeedback && (
          <div
            className={`px-3.5 py-2.5 rounded-lg text-xs font-medium border ${
              tgFeedback.ok
                ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
                : 'bg-rose-950/50 border-rose-500/40 text-rose-300'
            }`}
          >
            {tgFeedback.text}
          </div>
        )}

        {/* Automated TOTO Telegram Notification Schedule Panel */}
        {showSchedulePanel && (
          <div className="pt-3.5 border-t border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-sky-400" />
                <span className="text-xs font-bold text-white">
                  ตั้งเวลาส่งโพย TOTO อัตโนมัติเข้ากลุ่ม Telegram ทุกวัน (เวลาไทย ICT)
                </span>
              </div>
              <span className="text-[11px] text-slate-400">
                {telegramConnected
                  ? `เชื่อมต่อบอท ${verifiedBotUsername || 'Telegram Group'} แล้ว`
                  : 'ยังไม่ได้ตั้งค่าบอท Telegram (ตั้งค่าได้ที่ปุ่ม Telegram มุมขวาบน)'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              {/* Enable / Disable Toggle */}
              <div className="md:col-span-3 space-y-1">
                <label className="block text-[11px] text-slate-400">สถานะแจ้งเตือนอัตโนมัติ</label>
                <button
                  onClick={() =>
                    setSchedule((prev) => ({ ...prev, enabled: !prev.enabled }))
                  }
                  className={`w-full px-3 py-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                    schedule.enabled
                      ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                      : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-slate-500'
                  }`}
                >
                  {schedule.enabled ? 'เปิดส่งอัตโนมัติทุกวัน' : 'ปิดอยู่ (กดเพื่อเปิด)'}
                </button>
              </div>

              {/* Time Picker */}
              <div className="md:col-span-4 space-y-1">
                <label className="block text-[11px] text-slate-400">เวลาส่ง (ICT) &middot; เลือกด่วน</label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <input
                    type="time"
                    value={schedule.notifyTime}
                    onChange={(e) =>
                      setSchedule((prev) => ({ ...prev, notifyTime: e.target.value || '10:00' }))
                    }
                    className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs font-mono tabular-nums text-white focus:outline-none focus:border-sky-500"
                  />
                  {TIME_PRESETS.map((t) => (
                    <button
                      key={t}
                      onClick={() => setSchedule((prev) => ({ ...prev, notifyTime: t }))}
                      className={`px-2 py-1.5 rounded-md text-[11px] font-mono tabular-nums cursor-pointer border ${
                        schedule.notifyTime === t
                          ? 'bg-sky-500 text-slate-950 border-sky-400 font-bold'
                          : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-100'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              {/* Sync current TOTO settings + Save CTA */}
              <div className="md:col-span-5 flex flex-wrap items-center justify-end gap-2">
                <button
                  onClick={() =>
                    setSchedule((prev) => ({
                      ...prev,
                      mode,
                      strategy,
                      maxCombinations,
                      stakePerCombo,
                    }))
                  }
                  className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  ใช้ค่าหน้าจอนี้ ({TOTO_MODE_CONFIGS[mode].shortTitle} / {maxCombinations}x)
                </button>
                <button
                  onClick={() => handleSaveSchedule()}
                  disabled={scheduleSaving}
                  className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  {scheduleSaving ? 'กำลังบันทึก...' : 'บันทึกเวลาแจ้งเตือน'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-1">
              <span>
                ชุดที่จะส่งอัตโนมัติ: <strong className="text-slate-200">{TOTO_MODE_CONFIGS[schedule.mode].shortTitle}</strong> &middot;{' '}
                สูตร <strong className="text-slate-200">{STRATEGY_OPTIONS.find((s) => s.id === schedule.strategy)?.label}</strong> &middot;{' '}
                งบ <strong className="font-mono text-slate-200">{schedule.mode === 'FREE_TOTO_12' ? '1x (ฟรี)' : `${schedule.maxCombinations}x`}</strong>
              </span>
              {schedule.lastMessage && (
                <span className="font-mono text-slate-300">ล่าสุด: {schedule.lastMessage}</span>
              )}
            </div>

            {scheduleFeedback && (
              <div
                className={`px-3 py-2 rounded-lg text-xs border ${
                  scheduleFeedback.ok
                    ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
                    : 'bg-rose-950/50 border-rose-500/40 text-rose-300'
                }`}
              >
                {scheduleFeedback.text}
              </div>
            )}

            <p className="text-[11px] text-slate-500">
              หากใช้งานผ่าน Vercel + cron-job.org ระบบผูกเข้ากับลิงก์ <span className="font-mono text-slate-300">/api/cron/tick</span> เดิมให้แล้ว (หรือเรียกเฉพาะ TOTO ที่ <span className="font-mono text-slate-300">/api/cron/toto</span>) โดยใช้บอทกลุ่ม Telegram เดียวกับซุปเปอร์โพยรายวันครับ
            </p>
          </div>
        )}

        {/* Optional Bulk Paste Importer */}
        {showBulkPaste && (
          <div className="pt-3 border-t border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">
                วางรายการคู่แข่งขันและราคา 1 / X / 2 จากหน้า TOTO 1xBet ของคุณ (บรรทัดละ 1 คู่)
              </span>
              <button
                onClick={() => setShowBulkPaste(false)}
                className="text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                ปิด
              </button>
            </div>
            <textarea
              value={bulkPasteText}
              onChange={(e) => setBulkPasteText(e.target.value)}
              rows={5}
              placeholder={`ตัวอย่างรูปแบบ:\nArsenal vs Everton, 1.42, 4.50, 7.60, Premier League\nInter Milan vs Como, 1.38, 4.80, 8.20, Serie A\nReal Betis vs Sevilla, 2.35, 3.20, 3.10, La Liga`}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 p-3 text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
            />
            {bulkPasteError && <p className="text-xs text-rose-400">{bulkPasteError}</p>}
            <div className="flex items-center gap-2">
              <button
                onClick={handleApplyBulkPaste}
                className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                คำนวณคูปองนี้ทันที
              </button>
              <button
                onClick={() => {
                  setBulkPasteText('');
                  setBulkPasteError(null);
                }}
                className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium cursor-pointer"
              >
                ล้างข้อความ
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Strategy & Combination Budget Optimizer */}
      <section className="rounded-xl bg-[#0f172a] border border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Strategy Selector */}
          <div className="lg:col-span-5 space-y-2">
            <div className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" />
              <span>แนววิเคราะห์ (Quantitative Model)</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {STRATEGY_OPTIONS.map((opt) => {
                const active = strategy === opt.id;
                return (
                  <button
                    key={opt.id}
                    onClick={() => handleStrategyChange(opt.id)}
                    className={`px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer border ${
                      active
                        ? 'bg-sky-500/15 border-sky-400 text-white'
                        : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-bold whitespace-nowrap truncate">{opt.label}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5 line-clamp-2 leading-tight">
                      {opt.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Budget / Combinations Cap */}
          <div className="lg:col-span-5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-300">
                งบกระจายชุด (Doubles / Triples Cap)
              </span>
              <span className="font-mono text-slate-400 tabular-nums">
                {cfg.allowMultiCoverage ? `สูงสุด ${maxCombinations} ชุด` : 'ล็อก 1 ชุด (โหมดฟรี)'}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {COMBO_PRESETS.map((cap) => {
                const active = cfg.allowMultiCoverage ? maxCombinations === cap : cap === 1;
                const disabled = !cfg.allowMultiCoverage && cap > 1;
                return (
                  <button
                    key={cap}
                    disabled={disabled}
                    onClick={() => handleComboCapChange(cap)}
                    className={`px-2.5 py-1.5 rounded-lg font-mono text-xs font-bold tabular-nums transition-colors cursor-pointer border whitespace-nowrap ${
                      active
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                        : disabled
                        ? 'bg-slate-950/40 text-slate-600 border-slate-800/50 cursor-not-allowed'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    {cap}x
                  </button>
                );
              })}
            </div>
          </div>

          {/* Stake per combo + Auto-Optimize CTA */}
          <div className="lg:col-span-2 space-y-2">
            <label className="block text-xs font-semibold text-slate-300">
              {cfg.allowMultiCoverage ? 'เบทต่อชุด (฿)' : 'ค่าเข้าร่วม'}
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={0}
                step={10}
                disabled={!cfg.allowMultiCoverage}
                value={stakePerCombo}
                onChange={(e) => setStakePerCombo(Math.max(0, Number(e.target.value) || 0))}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs font-mono tabular-nums text-white focus:outline-none focus:border-sky-500 disabled:opacity-50"
              />
              <button
                onClick={() => {
                  soundManager.playTap();
                  applyOptimization(rawMatches, mode, strategy, maxCombinations);
                }}
                title="จัดชุดอัตโนมัติตามโมเดล DP"
                className="px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>จัดชุด</span>
              </button>
            </div>
          </div>
        </div>

        {/* 4-Column Quantitative KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-slate-800/90">
          <div className="space-y-1">
            <div className="text-[11px] text-slate-400">คาดหวังเข้าเป้า (Expected Hits)</div>
            <div className="text-xl font-bold font-mono tabular-nums text-white">
              {distStats.expectedHits.toFixed(2)}{' '}
              <span className="text-xs font-normal text-slate-400">/ {distStats.matchCount} คู่</span>
            </div>
            <div className="text-[11px] text-slate-400">
              เต็งเดี่ยว {distStats.bankerCount} &middot; กัน 2 หน้า {distStats.doubleCount} &middot; กัน 3 หน้า {distStats.tripleCount}
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-[11px] text-slate-400">
              โอกาสเข้ากรอบรางวัล (&ge; {distStats.minPrizeHits}/{distStats.matchCount})
            </div>
            <div className="text-xl font-bold font-mono tabular-nums text-emerald-400">
              {distStats.minPrizeProbPct.toFixed(1)}%
            </div>
            <div className="text-[11px] text-slate-400">
              คำนวณตรงจาก Exact Poisson-Binomial DP
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-[11px] text-slate-400">
              โอกาสแตะระดับสูง (&ge; {mode === 'FREE_TOTO_12' ? 10 : 11}/{distStats.matchCount})
            </div>
            <div className="text-xl font-bold font-mono tabular-nums text-sky-400">
              {distStats.midTierProbPct.toFixed(1)}%
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-400">
              แจ็กพอตเต็ม ({distStats.matchCount}/{distStats.matchCount}): {distStats.jackpotProbPct.toFixed(3)}%
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-[11px] text-slate-400">จำนวนชุด &amp; ความคุ้มพูล (Value Index)</div>
            <div className="text-xl font-bold font-mono tabular-nums text-amber-300">
              {distStats.combinations.toLocaleString()} ชุด
              {cfg.allowMultiCoverage && (
                <span className="text-xs font-normal text-slate-300">
                  {' '}
                  &middot; {totalTicketCost.toLocaleString()} ฿
                </span>
              )}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-400">
              Pool Value Index เฉลี่ย: {distStats.avgValueIndex.toFixed(2)}x
            </div>
          </div>
        </div>

        {/* Exact Poisson-Binomial Probability Distribution Chart */}
        {distBarRange.items.length > 0 && (
          <div className="pt-3 border-t border-slate-800/90 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>กราฟการกระจายโอกาสถูกแต่ละจำนวนคู่ (Exact Poisson-Binomial Distribution)</span>
              <span>สีเขียว = โซนรับเงินรางวัล/พอยต์ (&ge; {distStats.minPrizeHits} คู่)</span>
            </div>
            <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5 items-end h-20 pt-2">
              {distBarRange.items.map((item) => {
                const heightPct = Math.max(6, Math.round((item.probPct / distBarRange.maxP) * 100));
                return (
                  <div key={item.k} className="flex flex-col items-center gap-1 h-full justify-end">
                    <span className="text-[10px] font-mono tabular-nums text-slate-300">
                      {item.probPct >= 0.5 ? `${item.probPct.toFixed(0)}%` : item.probPct > 0 ? '<1%' : '0%'}
                    </span>
                    <div className="w-full flex items-end justify-center h-10">
                      <div
                        style={{ height: `${heightPct}%` }}
                        className={`w-full max-w-[30px] rounded-t transition-all duration-200 ${
                          item.isPrize ? 'bg-emerald-500/85' : 'bg-slate-700/80'
                        }`}
                      />
                    </div>
                    <span
                      className={`text-[10px] font-mono tabular-nums font-semibold ${
                        item.isPrize ? 'text-emerald-400' : 'text-slate-500'
                      }`}
                    >
                      {item.k}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Main 12/14/15-Match TOTO Analysis Table */}
      <section className="rounded-xl bg-[#0f172a] border border-slate-800 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">
              ตารางวิเคราะห์โพย {cfg.title}
            </h2>
            <p className="text-xs text-slate-400">
              กดปุ่ม <span className="font-mono text-slate-200">1 / X / 2</span> เพื่อปรับหน้าเองได้ทันที หรือกด{' '}
              <span className="text-slate-200">แก้ไข</span> เพื่อกรอกคู่และราคาตามหน้า 1xBet จริง
            </p>
          </div>
          <button
            onClick={() => {
              soundManager.playTap();
              applyOptimization(rawMatches, mode, strategy, maxCombinations);
            }}
            className="text-xs text-sky-400 hover:text-sky-300 font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>คืนค่าที่โมเดลคำนวณ</span>
          </button>
        </div>

        {isLoading ? (
          <div className="divide-y divide-slate-800/80">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="px-4 py-3.5 flex items-center justify-between gap-4 animate-pulse">
                <div className="space-y-1.5 flex-1">
                  <div className="h-3.5 w-48 bg-slate-800 rounded" />
                  <div className="h-2.5 w-32 bg-slate-800/70 rounded" />
                </div>
                <div className="h-8 w-36 bg-slate-800 rounded-lg" />
              </div>
            ))}
          </div>
        ) : errorMsg ? (
          <div className="p-8 text-center space-y-3">
            <AlertCircle className="w-7 h-7 text-rose-400 mx-auto" />
            <p className="text-sm text-rose-300">{errorMsg}</p>
            <button
              onClick={() => loadLiveSlate(mode, true)}
              className="px-4 py-2 rounded-lg bg-sky-500 text-slate-950 text-xs font-bold cursor-pointer"
            >
              ลองโหลดใหม่อีกครั้ง
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {analyzedMatches.map((m) => {
              const picked = sortOutcomesCanonical(selections[m.id] || [m.recommendedSingle]);
              const coverPct = (picked.reduce((acc, o) => acc + m.probs[o], 0) * 100).toFixed(1);
              const isExpanded = expandedRowId === m.id;
              const isEditing = editingRowId === m.id;
              const roleTone =
                m.role === 'BANKER'
                  ? 'text-emerald-400'
                  : m.role === 'DOUBLE_ZONE'
                  ? 'text-sky-400'
                  : 'text-amber-400';

              return (
                <div key={m.id} className="px-4 py-3 hover:bg-slate-900/50 transition-colors">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    {/* Left: Match Index, Teams & Clean Unboxed Metadata */}
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <span className="font-mono text-xs font-bold text-slate-500 tabular-nums pt-0.5 w-5 shrink-0">
                        {String(m.index).padStart(2, '0')}
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="text-sm font-semibold text-white">
                            {m.homeTeam}{' '}
                            <span className="text-slate-500 font-normal">vs</span>{' '}
                            {m.awayTeam}
                          </span>
                          <span className={`text-[11px] font-semibold ${roleTone}`}>
                            {m.roleLabelThai}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                          <span>{m.league}</span>
                          <span aria-hidden="true">&middot;</span>
                          <span className="font-mono tabular-nums">{m.kickoffThai}</span>
                          {m.homeRecord && m.awayRecord && (
                            <>
                              <span aria-hidden="true">&middot;</span>
                              <span className="font-mono tabular-nums text-slate-300">
                                {m.homeRecord} vs {m.awayRecord}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">&middot;</span>
                          <span className="font-mono tabular-nums">
                            H={m.entropy.toFixed(2)}
                          </span>
                          <span aria-hidden="true">&middot;</span>
                          <span className="font-mono tabular-nums text-slate-300">
                            xG {m.homeXg.toFixed(2)}–{m.awayXg.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Right: Interactive 1 / X / 2 Buttons with True % + Market Odds */}
                    <div className="flex items-center justify-between md:justify-end gap-2.5 shrink-0 pl-8 md:pl-0">
                      <div className="grid grid-cols-3 gap-1.5">
                        {(['1', 'X', '2'] as TotoOutcome[]).map((outcome) => {
                          const isSelected = picked.includes(outcome);
                          const truePct = (m.probs[outcome] * 100).toFixed(0);
                          const oddsVal =
                            outcome === '1' ? m.homeML : outcome === 'X' ? m.drawML : m.awayML;
                          const isValueGem = m.valueIndex[outcome] >= 1.12 && m.probs[outcome] >= 0.2;
                          return (
                            <button
                              key={outcome}
                              onClick={() => handleToggleOutcome(m.id, outcome)}
                              className={`min-w-[62px] sm:min-w-[68px] px-2 py-1.5 rounded-lg border text-center transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-sky-500 text-slate-950 border-sky-400 font-bold'
                                  : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-600'
                              }`}
                            >
                              <div className="flex items-center justify-center gap-1 text-xs font-mono tabular-nums leading-none">
                                <span className="font-bold">{outcome}</span>
                                <span
                                  className={
                                    isSelected
                                      ? 'text-slate-900'
                                      : isValueGem
                                      ? 'text-emerald-400 font-semibold'
                                      : 'text-slate-400'
                                  }
                                >
                                  {truePct}%
                                </span>
                              </div>
                              <div
                                className={`text-[10px] font-mono tabular-nums mt-0.5 leading-none ${
                                  isSelected ? 'text-slate-900/80' : 'text-slate-500'
                                }`}
                              >
                                @{oddsVal.toFixed(2)}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {/* Coverage summary + Edit / Expand affordances */}
                      <div className="flex items-center gap-1 shrink-0">
                        <div className="w-12 text-right font-mono tabular-nums">
                          <div className="text-xs font-bold text-white">
                            {formatOutcomeCode(picked)}
                          </div>
                          <div className="text-[10px] text-emerald-400">{coverPct}%</div>
                        </div>

                        <button
                          onClick={() => {
                            soundManager.playTap();
                            setEditingRowId(isEditing ? null : m.id);
                          }}
                          title="แก้ไขชื่อทีมหรือราคา 1X2 ตามหน้า 1xBet"
                          className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                            isEditing
                              ? 'bg-amber-400/20 text-amber-300'
                              : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
                          }`}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          onClick={() => {
                            soundManager.playTap();
                            setExpandedRowId(isExpanded ? null : m.id);
                          }}
                          title="ดูรายละเอียด Value Index และบทวิเคราะห์"
                          className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer"
                        >
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Inline Editor for Custom 1xBet Coupon Odds */}
                  {isEditing && (
                    <div className="mt-3 ml-0 md:ml-8 pt-3 border-t border-slate-800/80 grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
                      <div className="col-span-2 sm:col-span-2">
                        <label className="block text-[10px] text-slate-400 mb-1">ทีมเหย้า</label>
                        <input
                          type="text"
                          value={m.homeTeam}
                          onChange={(e) => handleUpdateMatchField(m.id, 'homeTeam', e.target.value)}
                          className="w-full rounded-md bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-sky-500"
                        />
                      </div>
                      <div className="col-span-2 sm:col-span-2">
                        <label className="block text-[10px] text-slate-400 mb-1">ทีมเยือน</label>
                        <input
                          type="text"
                          value={m.awayTeam}
                          onChange={(e) => handleUpdateMatchField(m.id, 'awayTeam', e.target.value)}
                          className="w-full rounded-md bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-sky-500"
                        />
                      </div>
                      <div className="col-span-2 sm:col-span-2 grid grid-cols-3 gap-1.5">
                        <div>
                          <label className="block text-[10px] text-slate-400 mb-1">ราคา 1</label>
                          <input
                            type="number"
                            step="0.05"
                            min="1.05"
                            value={m.homeML}
                            onChange={(e) => handleUpdateMatchField(m.id, 'homeML', e.target.value)}
                            className="w-full rounded-md bg-slate-950 border border-slate-700 px-2 py-1.5 text-xs font-mono tabular-nums text-white focus:outline-none focus:border-sky-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-400 mb-1">ราคา X</label>
                          <input
                            type="number"
                            step="0.05"
                            min="1.05"
                            value={m.drawML}
                            onChange={(e) => handleUpdateMatchField(m.id, 'drawML', e.target.value)}
                            className="w-full rounded-md bg-slate-950 border border-slate-700 px-2 py-1.5 text-xs font-mono tabular-nums text-white focus:outline-none focus:border-sky-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-400 mb-1">ราคา 2</label>
                          <input
                            type="number"
                            step="0.05"
                            min="1.05"
                            value={m.awayML}
                            onChange={(e) => handleUpdateMatchField(m.id, 'awayML', e.target.value)}
                            className="w-full rounded-md bg-slate-950 border border-slate-700 px-2 py-1.5 text-xs font-mono tabular-nums text-white focus:outline-none focus:border-sky-500"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Expandable Quant Deep-Dive (True Prob vs Public Pool + Value Index) */}
                  {isExpanded && (
                    <div className="mt-3 ml-0 md:ml-8 pt-3 border-t border-slate-800/80 space-y-2.5 text-xs">
                      <p className="text-slate-300 leading-relaxed">{m.rationaleThai}</p>
                      <div className="grid grid-cols-3 gap-2 font-mono tabular-nums text-[11px]">
                        {(['1', 'X', '2'] as TotoOutcome[]).map((o) => {
                          const vi = m.valueIndex[o];
                          const viColor =
                            vi >= 1.1
                              ? 'text-emerald-400'
                              : vi <= 0.9
                              ? 'text-amber-400'
                              : 'text-slate-300';
                          return (
                            <div
                              key={o}
                              className="rounded-lg bg-slate-950/90 border border-slate-800 px-2.5 py-2 space-y-0.5"
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-white">หน้า {o}</span>
                                <span className={`font-bold ${viColor}`}>VI {vi.toFixed(2)}x</span>
                              </div>
                              <div className="text-slate-400">
                                แท้ {(m.probs[o] * 100).toFixed(1)}% &middot; พูลคนแทง {(m.publicPool[o] * 100).toFixed(1)}%
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      {(m.homeFormRecentFirst || m.awayFormRecentFirst) && (
                        <div className="text-[11px] text-slate-400 font-mono">
                          ฟอร์มล่าสุด (ซ้าย=นัดล่าสุด): {m.homeTeam} [{m.homeFormRecentFirst || '-'}] vs{' '}
                          {m.awayTeam} [{m.awayFormRecentFirst || '-'}]
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Concise Methodology Breakdown */}
      <section className="rounded-xl bg-[#0f172a] border border-slate-800 p-4 sm:p-5">
        <h3 className="text-xs font-bold text-slate-200 mb-3">
          โครงสร้างคณิตศาสตร์ของระบบ TOTO 1xBet
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-400 leading-relaxed">
          <div className="space-y-1">
            <div className="font-semibold text-slate-200">1. Power De-Vig + Bayesian Form</div>
            <p>
              ตัดค่าน้ำเจ้ามือด้วยสมการยกกำลัง (แก้ Favorite-Longshot Bias) ผสานกับคะแนนเฉลี่ยต่อนัดและฟอร์ม 5 นัดล่าสุดแบบถ่วงน้ำหนักนัดล่าสุดสูงสุด
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-semibold text-slate-200">2. Shannon Entropy &amp; Exact DP</div>
            <p>
              แยกคู่เต็งเดี่ยว (Banker) ออกจากคู่สูสีด้วยค่า Entropy แล้วใช้ Dynamic Programming กระจายปุ่มกัน 2–3 หน้าไปยังคู่ที่เพิ่มโอกาสถูก &ge; {distStats.minPrizeHits} คู่คุ้มค่าที่สุดต่อต้นทุน
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-semibold text-slate-200">3. Pari-Mutuel Pool Value Index</div>
            <p>
              คำนวณสัดส่วนความคุ้มพูล (โอกาสแท้ / สัดส่วนคนแทงในพูล) เพื่อเลี่ยงคู่ที่คนแห่แทงล้นและดักหน้าเสมอ/ทีมรองที่ทำเงินรางวัลหารต่อหัวสูงกว่า
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
