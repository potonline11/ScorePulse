import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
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
  AlertTriangle,
  Bell,
  Clock,
  Camera,
  Save,
  Search,
  CalendarPlus,
  Download,
  History,
  Trash2,
  Trophy,
} from 'lucide-react';
import {
  TotoMode,
  TotoStrategy,
  TotoOutcome,
  TotoRawMatchInput,
  TotoSelectionMap,
  TotoHistoryEntry,
  TOTO_MODE_CONFIGS,
  analyzeTotoSlate,
  buildReducedSystemPlan,
  computeTicketDistribution,
  evaluateTotoHistoryEntry,
  optimizeTotoTicket,
  formatOutcomeCode,
  formatTotoTicketText,
  sortOutcomesCanonical,
} from '../utils/totoMath';
import { soundManager } from '../utils/audio';

const COMBO_PRESETS = [1, 4, 8, 16, 32, 64, 128];
const REDUCED_SET_PRESETS = [1, 8, 12, 16];
const TIME_PRESETS = ['06:30', '09:00', '10:00', '12:00', '15:00', '18:00'];
const TOTO_SCHEDULE_STORAGE_KEY = 'scorepulse_toto_schedule_v1';
const TOTO_HISTORY_STORAGE_KEY = 'scorepulse_toto_history_v1';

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

/** Resize uploaded 1xBet mobile screenshots client-side so 1–6 images upload fast & cleanly */
async function compressImageFileToBase64(file: File): Promise<{ mimeType: string; data: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('อ่านไฟล์ภาพไม่สำเร็จ'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => {
        // Fallback: send original DataURL
        resolve({ mimeType: file.type || 'image/jpeg', data: String(reader.result || '') });
      };
      img.onload = () => {
        const maxW = 1200;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ mimeType: file.type || 'image/jpeg', data: String(reader.result || '') });
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
        resolve({ mimeType: 'image/jpeg', data: dataUrl });
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const Toto1xBetView: React.FC = () => {
  const [mode, setMode] = useState<TotoMode>('TOTO_FOOTBALL_14');
  const [strategy, setStrategy] = useState<TotoStrategy>('BALANCED');
  const [maxCombinations, setMaxCombinations] = useState<number>(16);
  const [stakePerCombo, setStakePerCombo] = useState<number>(20);

  const [rawMatches, setRawMatches] = useState<TotoRawMatchInput[]>([]);
  const [selections, setSelections] = useState<TotoSelectionMap>({});
  const [drawLabel, setDrawLabel] = useState<string>('กำลังโหลดโปรแกรม TOTO 1xBet...');
  const [drawNumber, setDrawNumber] = useState<string>('');
  const [closesAtThai, setClosesAtThai] = useState<string>('');
  const [jackpotThb, setJackpotThb] = useState<string>('');
  const [syncedAtBkk, setSyncedAtBkk] = useState<string>('');
  const [totalScanned, setTotalScanned] = useState<number>(0);
  const [hasUnsavedCouponChanges, setHasUnsavedCouponChanges] = useState<boolean>(false);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [showBulkPaste, setShowBulkPaste] = useState<boolean>(false);
  const [bulkPasteText, setBulkPasteText] = useState<string>('');
  const [bulkPasteError, setBulkPasteError] = useState<string | null>(null);

  // Screenshot AI Scanner state (supports multi-file select + drag-and-drop)
  const screenshotInputRef = useRef<HTMLInputElement | null>(null);
  const [scanningScreenshots, setScanningScreenshots] = useState<boolean>(false);
  const [isDraggingScreenshots, setIsDraggingScreenshots] = useState<boolean>(false);
  const [scanMergeMode, setScanMergeMode] = useState<boolean>(true);
  const [savingCoupon, setSavingCoupon] = useState<boolean>(false);
  const [statusBanner, setStatusBanner] = useState<{ ok: boolean; text: string } | null>(null);

  // Draw Quota Rule (3-4 Draws X per ticket) & Ready-to-Bet Reduced System sets (8 / 12 / 16)
  const [drawQuotaEnabled, setDrawQuotaEnabled] = useState<boolean>(true);
  const [reducedSetCount, setReducedSetCount] = useState<number>(8);
  const [copiedSetNum, setCopiedSetNum] = useState<number | null>(null);
  const [copiedAllReduced, setCopiedAllReduced] = useState<boolean>(false);

  // Live ESPN Weekend Match Picker state (for 1-click row swap)
  const [espnPool, setEspnPool] = useState<TotoRawMatchInput[]>([]);
  const [espnPoolLoading, setEspnPoolLoading] = useState<boolean>(false);
  const [pickerQuery, setPickerQuery] = useState<string>('');

  const [copiedTicket, setCopiedTicket] = useState<boolean>(false);
  const [tgSending, setTgSending] = useState<boolean>(false);
  const [tgSendingNextDay, setTgSendingNextDay] = useState<boolean>(false);
  const [loadingNextRound, setLoadingNextRound] = useState<boolean>(false);

  // Automated TOTO Telegram Notification Schedule State
  const [showSchedulePanel, setShowSchedulePanel] = useState<boolean>(false);
  const [schedule, setSchedule] = useState<TotoScheduleState>({
    enabled: true,
    notifyTime: '06:30',
    mode: 'TOTO_FOOTBALL_14',
    strategy: 'BALANCED',
    maxCombinations: 16,
    stakePerCombo: 20,
  });
  const [telegramConnected, setTelegramConnected] = useState<boolean>(false);
  const [verifiedBotUsername, setVerifiedBotUsername] = useState<string>('');
  const [scheduleSaving, setScheduleSaving] = useState<boolean>(false);
  const [scheduleFeedback, setScheduleFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // v3.1 TOTO Slip History & Result Tracking State (auto-saved on Telegram send)
  const [historyEntries, setHistoryEntries] = useState<TotoHistoryEntry[]>(() => {
    try {
      const raw = localStorage.getItem(TOTO_HISTORY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.map((e) => evaluateTotoHistoryEntry(e as TotoHistoryEntry));
        }
      }
    } catch {
      // ignore localStorage read errors
    }
    return [];
  });
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [copiedHistoryKey, setCopiedHistoryKey] = useState<string | null>(null);
  const [autoCheckingResults, setAutoCheckingResults] = useState<boolean>(false);
  const [autoCheckBanner, setAutoCheckBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const cfg = TOTO_MODE_CONFIGS[mode];

  // Dynamic Banker Selection across the full 12/14/15-match slate (Top 4 ranked dynamically)
  const analyzedMatches = useMemo(() => {
    return analyzeTotoSlate(rawMatches, 4);
  }, [rawMatches]);

  const confirmedCount = useMemo(
    () => analyzedMatches.filter((m) => m.confirmedOn1xBet).length,
    [analyzedMatches]
  );

  const dynamicBankers = useMemo(
    () =>
      analyzedMatches
        .filter((m) => m.isDynamicBanker)
        .sort((a, b) => a.bankerRank - b.bankerRank),
    [analyzedMatches]
  );

  const coreMatches = useMemo(
    () =>
      analyzedMatches
        .filter((m) => m.isCoreMatch)
        .sort((a, b) => a.coreRank - b.coreRank),
    [analyzedMatches]
  );

  const excludedBankerCount = useMemo(
    () => analyzedMatches.filter((m) => !m.bankerEligible).length,
    [analyzedMatches]
  );

  const valuePickCount = useMemo(
    () => analyzedMatches.filter((m) => m.valuePickOutcome !== null).length,
    [analyzedMatches]
  );

  // Exact Poisson-Binomial DP stats for current selections
  const distStats = useMemo(() => {
    return computeTicketDistribution(analyzedMatches, selections, mode);
  }, [analyzedMatches, selections, mode]);

  // Ready-to-bet Reduced Wheeling System plan (8 / 12 / 16 sets locking Top 4 Dynamic Bankers + Draw Quota 3-4 X)
  const reducedPlan = useMemo(() => {
    if (analyzedMatches.length === 0) return null;
    return buildReducedSystemPlan({
      matches: analyzedMatches,
      mode,
      strategy,
      setCount: cfg.allowMultiCoverage ? reducedSetCount : 1,
      stakePerSet: cfg.allowMultiCoverage ? stakePerCombo : 0,
      enforceDrawQuota: drawQuotaEnabled,
    });
  }, [analyzedMatches, mode, strategy, cfg.allowMultiCoverage, reducedSetCount, stakePerCombo, drawQuotaEnabled]);

  const applyOptimization = useCallback(
    (
      matchesInput: TotoRawMatchInput[],
      nextMode: TotoMode,
      nextStrategy: TotoStrategy,
      nextMaxCombos: number,
      nextDrawQuota = true
    ) => {
      const analyzed = analyzeTotoSlate(matchesInput, 4);
      const effectiveMax = TOTO_MODE_CONFIGS[nextMode].allowMultiCoverage ? nextMaxCombos : 1;
      const opt = optimizeTotoTicket(analyzed, nextMode, nextStrategy, effectiveMax, nextDrawQuota);
      setSelections(opt);
    },
    []
  );

  const hydrateSlateData = useCallback(
    (data: any, targetMode: TotoMode) => {
      const loadedRaw: TotoRawMatchInput[] = (data.matches || []).map((m: any, idx: number) => ({
        id: m.id || `toto-${idx + 1}`,
        index: idx + 1,
        league: m.league || 'European League',
        leagueSlug: m.leagueSlug,
        kickoffIsoUtc: m.kickoffIsoUtc,
        kickoffThai: m.kickoffThai || 'รอบถัดไป',
        homeTeam: m.homeTeam,
        awayTeam: m.awayTeam,
        homeTeamThai: m.homeTeamThai,
        awayTeamThai: m.awayTeamThai,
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
        poolPct1X2: m.poolPct1X2,
        isLiveSynced: Boolean(m.isLiveSynced),
        confirmedOn1xBet: Boolean(m.confirmedOn1xBet),
      }));
      setRawMatches(loadedRaw);
      setDrawLabel(data.drawLabel || 'รอบสด Live Pool');
      setDrawNumber(data.drawNumber || '');
      setClosesAtThai(data.closesAtThai || '');
      setJackpotThb(data.jackpotThb || '');
      setSyncedAtBkk(data.syncedAtBkk || '');
      setTotalScanned(Number(data.totalFixturesScanned) || loadedRaw.length);
      setHasUnsavedCouponChanges(false);
      setEditingRowId(null);
      setExpandedRowId(null);

      const nextStake = TOTO_MODE_CONFIGS[targetMode].defaultStakePerCombo;
      setStakePerCombo(nextStake);
      applyOptimization(loadedRaw, targetMode, strategy, maxCombinations, drawQuotaEnabled);
    },
    [applyOptimization, maxCombinations, strategy, drawQuotaEnabled]
  );

  const loadLiveSlate = useCallback(
    async (targetMode: TotoMode, forceRefresh = false) => {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetch(
          `/api/toto/slate?mode=${encodeURIComponent(targetMode)}${forceRefresh ? '&refresh=1' : ''}`
        );
        const data = await res.json();
        if (!res.ok || !data.success || !Array.isArray(data.matches)) {
          throw new Error(data?.error || 'ไม่สามารถโหลดตาราง TOTO สดได้');
        }
        hydrateSlateData(data, targetMode);
      } catch (err: any) {
        setErrorMsg(err?.message || 'โหลดข้อมูลตาราง TOTO ไม่สำเร็จ');
      } finally {
        setIsLoading(false);
      }
    },
    [hydrateSlateData]
  );

  useEffect(() => {
    loadLiveSlate(mode, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // Load ESPN weekend fixture pool on-demand when opening row editor
  const ensureEspnPoolLoaded = useCallback(async () => {
    if (espnPool.length > 0 || espnPoolLoading) return;
    setEspnPoolLoading(true);
    try {
      const res = await fetch('/api/toto/espn-pool');
      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.fixtures)) {
        setEspnPool(data.fixtures);
      }
    } catch {
      // ignore non-fatal pool load error
    } finally {
      setEspnPoolLoading(false);
    }
  }, [espnPool.length, espnPoolLoading]);

  // Load saved TOTO auto-notification schedule from server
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

  // Load saved TOTO slip history from server and merge with localStorage fallback
  useEffect(() => {
    let active = true;
    const loadHistory = async () => {
      try {
        const res = await fetch('/api/toto/history');
        if (!res.ok) return;
        const data = await res.json();
        if (!active || !data.success || !Array.isArray(data.entries)) return;
        setHistoryEntries((prev) => {
          const byId = new Map<string, TotoHistoryEntry>();
          for (const item of data.entries as TotoHistoryEntry[]) {
            byId.set(item.id, evaluateTotoHistoryEntry(item));
          }
          for (const localItem of prev) {
            if (!byId.has(localItem.id)) {
              byId.set(localItem.id, evaluateTotoHistoryEntry(localItem));
            }
          }
          const merged = Array.from(byId.values())
            .sort((a, b) => (b.createdAtIso || '').localeCompare(a.createdAtIso || ''))
            .slice(0, 40);
          try {
            localStorage.setItem(TOTO_HISTORY_STORAGE_KEY, JSON.stringify(merged));
          } catch {
            // ignore storage quota errors
          }
          return merged;
        });
      } catch {
        // ignore network errors
      }
    };
    loadHistory();
    return () => {
      active = false;
    };
  }, []);

  const persistHistoryLocal = useCallback((entries: TotoHistoryEntry[]) => {
    try {
      localStorage.setItem(TOTO_HISTORY_STORAGE_KEY, JSON.stringify(entries.slice(0, 40)));
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const prependHistoryEntry = useCallback(
    (entry: TotoHistoryEntry | undefined) => {
      if (!entry) return;
      const evaluated = evaluateTotoHistoryEntry(entry);
      setHistoryEntries((prev) => {
        const next = [evaluated, ...prev.filter((item) => item.id !== evaluated.id)].slice(0, 40);
        persistHistoryLocal(next);
        return next;
      });
    },
    [persistHistoryLocal]
  );

  const handleSetHistoryMatchResult = async (
    entryId: string,
    matchIndex: number,
    outcome: TotoOutcome
  ) => {
    soundManager.playTap();
    let nextResultsPayload: Record<number, TotoOutcome | null> = {};
    setHistoryEntries((prev) => {
      const next = prev.map((entry) => {
        if (entry.id !== entryId) return entry;
        const curr = entry.actualResults?.[matchIndex] ?? null;
        const toggled: TotoOutcome | null = curr === outcome ? null : outcome;
        nextResultsPayload = {
          ...(entry.actualResults || {}),
          [matchIndex]: toggled,
        };
        return evaluateTotoHistoryEntry({
          ...entry,
          actualResults: nextResultsPayload,
        });
      });
      persistHistoryLocal(next);
      return next;
    });

    try {
      await fetch(`/api/toto/history/${encodeURIComponent(entryId)}/results`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actualResults: nextResultsPayload }),
      });
    } catch {
      // already persisted locally
    }
  };

  const handleDeleteHistoryEntry = async (entryId: string) => {
    soundManager.playTap();
    setHistoryEntries((prev) => {
      const next = prev.filter((e) => e.id !== entryId);
      persistHistoryLocal(next);
      return next;
    });
    if (expandedHistoryId === entryId) {
      setExpandedHistoryId(null);
    }
    try {
      await fetch(`/api/toto/history/${encodeURIComponent(entryId)}`, {
        method: 'DELETE',
      });
    } catch {
      // ignore
    }
  };

  const handleRunAutoResultCheck = async (targetEntryId?: string) => {
    soundManager.playTap();
    setAutoCheckingResults(true);
    setAutoCheckBanner(null);
    try {
      const res = await fetch('/api/cron/check-results', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-scorepulse-manual-check': '1',
        },
        body: JSON.stringify(targetEntryId ? { entryId: targetEntryId } : {}),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data?.error || 'ตรวจผลบอลอัตโนมัติไม่สำเร็จ');
      }
      if (Array.isArray(data.entries)) {
        const refreshed = (data.entries as TotoHistoryEntry[]).map((e) => evaluateTotoHistoryEntry(e));
        setHistoryEntries(refreshed);
        persistHistoryLocal(refreshed);
      }
      setAutoCheckBanner({
        ok: true,
        text: data.message || 'ตรวจผลบอลอัตโนมัติเรียบร้อยแล้ว',
      });
    } catch (err: any) {
      setAutoCheckBanner({
        ok: false,
        text: err?.message || 'ตรวจผลบอลอัตโนมัติไม่สำเร็จ',
      });
    } finally {
      setAutoCheckingResults(false);
    }
  };

  const processScreenshotFiles = async (rawFiles: File[]) => {
    const files = rawFiles.filter((f) => f.type.startsWith('image/')).slice(0, 6);
    if (files.length === 0) return;

    soundManager.playTap();
    setScanningScreenshots(true);
    setStatusBanner(null);
    try {
      const encoded = await Promise.all(files.map((f) => compressImageFileToBase64(f)));
      const res = await fetch('/api/toto/scan-screenshots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          mergeExisting: scanMergeMode,
          images: encoded,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data?.error || 'อ่านภาพหน้าจอ 1xBet ไม่สำเร็จ');
      }
      const nextMode: TotoMode = data.mode || mode;
      if (nextMode !== mode) {
        setMode(nextMode);
      }
      hydrateSlateData(data, nextMode);
      setStatusBanner({ ok: true, text: data.message });
    } catch (err: any) {
      setStatusBanner({ ok: false, text: err?.message || 'ไม่สามารถอ่านภาพหน้าจอ 1xBet ได้' });
    } finally {
      setScanningScreenshots(false);
    }
  };

  const handleScreenshotFilesChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    await processScreenshotFiles(files);
  };

  const handleScreenshotDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingScreenshots(false);
    if (scanningScreenshots) return;
    const files = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
    await processScreenshotFiles(files);
  };

  const handleSaveActiveCoupon = async () => {
    soundManager.playTap();
    setSavingCoupon(true);
    setStatusBanner(null);
    try {
      const res = await fetch('/api/toto/active-coupon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          drawNumber: drawNumber || undefined,
          closesAtThai: closesAtThai || undefined,
          jackpotThb: jackpotThb || undefined,
          matches: rawMatches,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data?.error || 'บันทึกคูปองไม่สำเร็จ');
      }
      hydrateSlateData(data, mode);
      setStatusBanner({ ok: true, text: data.message });
    } catch (err: any) {
      setStatusBanner({ ok: false, text: err?.message || 'บันทึกคูปองไม่สำเร็จ' });
    } finally {
      setSavingCoupon(false);
    }
  };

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
    applyOptimization(rawMatches, mode, nextStrategy, maxCombinations, drawQuotaEnabled);
  };

  const handleComboCapChange = (cap: number) => {
    soundManager.playTap();
    setMaxCombinations(cap);
    applyOptimization(rawMatches, mode, strategy, cap, drawQuotaEnabled);
  };

  const handleToggleDrawQuota = () => {
    soundManager.playTap();
    const next = !drawQuotaEnabled;
    setDrawQuotaEnabled(next);
    applyOptimization(rawMatches, mode, strategy, maxCombinations, next);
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
        if (current.length <= 1) return prev;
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
    setHasUnsavedCouponChanges(true);
    setRawMatches((prev) =>
      prev.map((m) => {
        if (m.id !== matchId) return m;
        if (field === 'homeML' || field === 'drawML' || field === 'awayML') {
          const parsed = parseFloat(value);
          return {
            ...m,
            [field]: Number.isFinite(parsed) && parsed >= 1.02 ? parsed : m[field],
            confirmedOn1xBet: true,
          };
        }
        return { ...m, [field]: value, confirmedOn1xBet: true };
      })
    );
  };

  const handleUpdatePoolPct = (matchId: string, outcome: TotoOutcome, value: string) => {
    const parsed = Math.max(1, Math.min(98, Math.round(Number(value) || 0)));
    if (!parsed) return;
    setHasUnsavedCouponChanges(true);
    setRawMatches((prev) =>
      prev.map((m) => {
        if (m.id !== matchId) return m;
        const curr = m.poolPct1X2 || { '1': 40, X: 30, '2': 30 };
        return {
          ...m,
          poolPct1X2: { ...curr, [outcome]: parsed },
          confirmedOn1xBet: true,
        };
      })
    );
  };

  const handlePickEspnFixtureForRow = (matchId: string, fixture: TotoRawMatchInput) => {
    soundManager.playTap();
    setHasUnsavedCouponChanges(true);
    setRawMatches((prev) =>
      prev.map((m) => {
        if (m.id !== matchId) return m;
        return {
          ...fixture,
          id: m.id,
          index: m.index,
          poolPct1X2: m.poolPct1X2,
          confirmedOn1xBet: true,
          isLiveSynced: true,
        };
      })
    );
    setPickerQuery('');
  };

  const handleApplyBulkPaste = () => {
    setBulkPasteError(null);
    const lines = bulkPasteText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 1) {
      setBulkPasteError('กรุณาวางอย่างน้อย 1 คู่ รูปแบบ: ทีมเหย้า vs ทีมเยือน, 51%, 25%, 24% หรือราคา 1X2');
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

      const n1 = parseFloat((parts[1] || '').replace('%', ''));
      const nX = parseFloat((parts[2] || '').replace('%', ''));
      const n2 = parseFloat((parts[3] || '').replace('%', ''));

      // Auto-detect whether user pasted 1xBet % (e.g. 51, 25, 24) OR decimal odds (e.g. 2.10, 3.30, 3.40)
      const isPercentInput =
        Number.isFinite(n1) &&
        Number.isFinite(nX) &&
        Number.isFinite(n2) &&
        n1 + nX + n2 >= 80 &&
        n1 + nX + n2 <= 120;

      parsed.push({
        id: `toto-custom-${i + 1}-${Date.now()}`,
        index: i + 1,
        league: parts[4] || '1xBet TOTO Coupon',
        kickoffThai: 'คูปอง 1xBet ที่นำเข้า',
        homeTeam,
        awayTeam,
        homeML: isPercentInput ? 0 : Math.max(1.05, n1 || 2.15),
        drawML: isPercentInput ? 0 : Math.max(1.05, nX || 3.35),
        awayML: isPercentInput ? 0 : Math.max(1.05, n2 || 3.4),
        poolPct1X2: isPercentInput ? { '1': n1, X: nX, '2': n2 } : undefined,
        overUnder: 2.5,
        isLiveSynced: false,
        confirmedOn1xBet: true,
      });
    }

    soundManager.playTap();
    setRawMatches(parsed);
    setHasUnsavedCouponChanges(true);
    setDrawLabel(`คูปอง 1xBet ที่นำเข้า (${parsed.length} คู่)`);
    setShowBulkPaste(false);
    setBulkPasteText('');
    applyOptimization(parsed, mode, strategy, maxCombinations, drawQuotaEnabled);
  };

  const handleCopyTicket = () => {
    soundManager.playTap();
    const text = formatTotoTicketText({
      mode,
      strategy,
      matches: analyzedMatches,
      selections,
      stakePerCombo,
      drawNumber: drawNumber || undefined,
      closesAtThai: closesAtThai || undefined,
      jackpotThb: jackpotThb || undefined,
      reducedPlan: cfg.allowMultiCoverage ? reducedPlan || undefined : undefined,
      html: false,
    });
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text);
      setCopiedTicket(true);
      setTimeout(() => setCopiedTicket(false), 2400);
    }
  };

  const handleCopySingleReducedSet = (setNum: number, codeString: string, drawCount: number) => {
    soundManager.playTap();
    const line = `โพย ${cfg.shortTitle}${drawNumber ? ` งวด № ${drawNumber}` : ''} ชุดที่ ${String(setNum).padStart(2, '0')}: ${codeString} (เสมอ ${drawCount} คู่)`;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(line);
      setCopiedSetNum(setNum);
      setTimeout(() => setCopiedSetNum(null), 1800);
    }
  };

  const handleCopyAllReducedSets = () => {
    if (!reducedPlan) return;
    soundManager.playTap();
    const text = formatTotoTicketText({
      mode,
      strategy,
      matches: analyzedMatches,
      selections,
      stakePerCombo,
      drawNumber: drawNumber || undefined,
      closesAtThai: closesAtThai || undefined,
      jackpotThb: jackpotThb || undefined,
      reducedPlan,
      html: false,
    });
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text);
      setCopiedAllReduced(true);
      setTimeout(() => setCopiedAllReduced(false), 2400);
    }
  };

  const handleSendTelegram = async (includeReducedSets = true) => {
    soundManager.playTap();
    setTgSending(true);
    setStatusBanner(null);
    try {
      const res = await fetch('/api/toto/send-telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          strategy,
          stakePerCombo,
          drawNumber: drawNumber || undefined,
          drawLabel: drawLabel || undefined,
          closesAtThai: closesAtThai || undefined,
          jackpotThb: jackpotThb || undefined,
          matches: rawMatches,
          selections,
          reducedSetCount: includeReducedSets && cfg.allowMultiCoverage ? reducedSetCount : 0,
          enforceDrawQuota: drawQuotaEnabled,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data?.error || 'ส่งโพยเข้า Telegram ไม่สำเร็จ');
      }
      if (data.savedHistoryEntry) {
        prependHistoryEntry(data.savedHistoryEntry);
      }
      setStatusBanner({ ok: true, text: data.message });
    } catch (err: any) {
      setStatusBanner({ ok: false, text: err?.message || 'ส่งโพยเข้า Telegram ไม่สำเร็จ' });
    } finally {
      setTgSending(false);
    }
  };

  const handleSendNextDayTelegram = async () => {
    soundManager.playTap();
    setTgSendingNextDay(true);
    setStatusBanner(null);
    try {
      const res = await fetch('/api/toto/send-next-day', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          strategy,
          maxCombinations,
          stakePerCombo,
          reducedSetCount: cfg.allowMultiCoverage ? reducedSetCount : 0,
          enforceDrawQuota: drawQuotaEnabled,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data?.error || 'ส่งข้อมูลวันถัดไปเข้า Telegram ไม่สำเร็จ');
      }
      if (data.savedHistoryEntry) {
        prependHistoryEntry(data.savedHistoryEntry);
      }
      setStatusBanner({ ok: true, text: data.message });
    } catch (err: any) {
      setStatusBanner({ ok: false, text: err?.message || 'ส่งข้อมูลวันถัดไปเข้า Telegram ไม่สำเร็จ' });
    } finally {
      setTgSendingNextDay(false);
    }
  };

  const handleLoadNextRoundSlate = async () => {
    soundManager.playTap();
    setLoadingNextRound(true);
    setStatusBanner(null);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/toto/next-day-slate?mode=${encodeURIComponent(mode)}`);
      const data = await res.json();
      if (!res.ok || !data.success || !Array.isArray(data.matches) || data.matches.length === 0) {
        throw new Error(data?.error || 'ยังไม่พบโปรแกรมฟุตบอลรอบถัดไปในระบบ');
      }
      const mappedRaw: TotoRawMatchInput[] = data.matches.map((m: any, idx: number) => ({
        id: m.id || `nextday-${idx + 1}`,
        index: m.index || idx + 1,
        league: m.league || 'Live League',
        leagueSlug: m.leagueSlug,
        kickoffIsoUtc: m.kickoffIsoUtc,
        kickoffThai: m.kickoffThai || data.nextDayThaiLabel || 'รอบถัดไป',
        homeTeam: m.homeTeam,
        awayTeam: m.awayTeam,
        homeTeamThai: m.homeTeamThai,
        awayTeamThai: m.awayTeamThai,
        homeCode: m.homeCode,
        awayCode: m.awayCode,
        homeRecord: m.homeRecord,
        awayRecord: m.awayRecord,
        homeFormRecentFirst: m.homeFormRecentFirst,
        awayFormRecentFirst: m.awayFormRecentFirst,
        homeML: m.homeML,
        drawML: m.drawML,
        awayML: m.awayML,
        poolPct1X2: m.poolPct1X2,
        overUnder: m.overUnder,
        isLiveSynced: m.isLiveSynced,
        confirmedOn1xBet: false,
      }));
      setRawMatches(mappedRaw);
      setDrawLabel(data.drawLabel || `โปรแกรมรอบต่อไป (${data.nextDayThaiLabel})`);
      setDrawNumber('');
      setClosesAtThai(`โปรแกรมวันถัดไป ${data.nextDayThaiLabel || ''}`.trim());
      setJackpotThb('');
      setSyncedAtBkk(data.syncedAtBkk || '');
      setTotalScanned(Number(data.totalFixturesScanned) || mappedRaw.length);
      setHasUnsavedCouponChanges(false);
      applyOptimization(mappedRaw, mode, strategy, maxCombinations, drawQuotaEnabled);
      setStatusBanner({
        ok: true,
        text: `โหลดข้อมูลรอบต่อไป (${data.nextDayThaiLabel} • ${mappedRaw.length} คู่สดจากตลาดจริง) ขึ้นหน้าจอเรียบร้อยแล้ว!`,
      });
    } catch (err: any) {
      setStatusBanner({ ok: false, text: err?.message || 'โหลดข้อมูลรอบต่อไปไม่สำเร็จ' });
    } finally {
      setLoadingNextRound(false);
    }
  };

  const handleDownloadTicket = () => {
    if (analyzedMatches.length === 0) return;
    soundManager.playTap();
    const text = formatTotoTicketText({
      mode,
      strategy,
      matches: analyzedMatches,
      selections,
      stakePerCombo,
      drawNumber: drawNumber || undefined,
      closesAtThai: closesAtThai || undefined,
      jackpotThb: jackpotThb || undefined,
      reducedPlan: cfg.allowMultiCoverage ? reducedPlan || undefined : undefined,
      html: false,
    });
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeTag = drawNumber ? `draw-${drawNumber}` : 'next-round';
    a.href = url;
    a.download = `scorepulse-toto-${safeTag}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setStatusBanner({
      ok: true,
      text: `ดาวน์โหลดไฟล์โพย scorepulse-toto-${safeTag}.txt เรียบร้อยแล้ว!`,
    });
  };

  const filteredEspnPool = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    if (!q) return espnPool.slice(0, 18);
    return espnPool
      .filter(
        (f) =>
          f.homeTeam.toLowerCase().includes(q) ||
          f.awayTeam.toLowerCase().includes(q) ||
          f.league.toLowerCase().includes(q)
      )
      .slice(0, 18);
  }, [espnPool, pickerQuery]);

  const totalTicketCost = distStats.combinations * stakePerCombo;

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
      {/* Hidden Multi-Screenshot Input for 1xBet TOTO OCR */}
      <input
        ref={screenshotInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleScreenshotFilesChange}
        className="hidden"
      />

      {/* Header & Mode Switcher */}
      <section className="rounded-xl bg-[#0f172a] border border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-white">
              TOTO 1xBet Quantitative Optimizer
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
              <span className="text-slate-200 font-medium">{drawLabel}</span>
              {jackpotThb && (
                <>
                  <span aria-hidden="true">&middot;</span>
                  <span className="font-mono tabular-nums text-amber-300">
                    แจ็กพอต {jackpotThb}
                  </span>
                </>
              )}
              <span aria-hidden="true">&middot;</span>
              <span
                className={`font-mono tabular-nums font-semibold ${
                  confirmedCount === cfg.matchCount ? 'text-emerald-400' : 'text-amber-300'
                }`}
              >
                ตรงงวด 1xBet {confirmedCount}/{cfg.matchCount} คู่
              </span>
              {syncedAtBkk && (
                <>
                  <span aria-hidden="true">&middot;</span>
                  <span className="font-mono tabular-nums text-slate-400">
                    สแกน {totalScanned} คู่ลีกจริง ({syncedAtBkk})
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={() => {
                soundManager.playTap();
                screenshotInputRef.current?.click();
              }}
              disabled={scanningScreenshots}
              className="px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{scanningScreenshots ? 'กำลังอ่านภาพ 1xBet...' : 'สแกนรูปคูปอง 1xBet'}</span>
            </button>

            {hasUnsavedCouponChanges && (
              <button
                onClick={handleSaveActiveCoupon}
                disabled={savingCoupon}
                className="px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingCoupon ? 'กำลังบันทึก...' : 'บันทึกคูปองงวดนี้'}</span>
              </button>
            )}

            <button
              onClick={() => {
                soundManager.playTap();
                setShowBulkPaste((v) => !v);
              }}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>วางข้อความ</span>
            </button>

            <button
              onClick={() => {
                soundManager.playTap();
                loadLiveSlate(mode, true);
              }}
              disabled={isLoading}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>อัปเดตราคาสด</span>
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
                {schedule.enabled ? `แจ้งเตือน ${schedule.notifyTime} น.` : 'ตั้งเวลาแจ้งเตือน'}
              </span>
            </button>

            <button
              onClick={handleLoadNextRoundSlate}
              disabled={loadingNextRound || isLoading}
              className="px-3 py-2 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/50 text-indigo-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
              title="โหลดโปรแกรมฟุตบอลรอบถัดไป (วันพรุ่งนี้) ขึ้นหน้าจอทันทีเพื่อดู วิเคราะห์ หรือดาวน์โหลด"
            >
              <CalendarPlus className={`w-3.5 h-3.5 ${loadingNextRound ? 'animate-pulse' : ''}`} />
              <span>{loadingNextRound ? 'กำลังโหลดรอบต่อไป...' : 'โหลดรอบต่อไป'}</span>
            </button>

            <button
              onClick={handleDownloadTicket}
              disabled={analyzedMatches.length === 0}
              className="px-3 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
              title="ดาวน์โหลดโพยวิเคราะห์และชุดลดรูปทั้งหมดเป็นไฟล์ .txt"
            >
              <Download className="w-3.5 h-3.5" />
              <span>ดาวน์โหลดโพย</span>
            </button>

            <button
              onClick={() => handleSendTelegram(true)}
              disabled={tgSending || tgSendingNextDay || analyzedMatches.length === 0}
              className="px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{tgSending ? 'กำลังส่ง...' : 'ส่งโพยเข้า Telegram'}</span>
            </button>

            <button
              onClick={handleSendNextDayTelegram}
              disabled={tgSendingNextDay || tgSending}
              className="px-3.5 py-2 rounded-lg bg-violet-500 hover:bg-violet-400 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
              title="ดึงโปรแกรมบอลวันถัดไปจากตลาดสด วิเคราะห์ตัวยืน 4 คู่ + ชุดลดรูป แล้วส่งเข้ากลุ่ม Telegram ทันที"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{tgSendingNextDay ? 'กำลังส่งวันถัดไป...' : 'ส่งข้อมูลวันถัดไป'}</span>
            </button>
          </div>
        </div>

        {/* Mode Segmented Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800/90">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-950 border border-slate-800">
            {(['TOTO_FOOTBALL_14', 'TOTO_15', 'FREE_TOTO_12'] as TotoMode[]).map((mId) => {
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

        {/* Multi-Screenshot OCR Drag & Drop Strip (Supports 1–6 images for 14-match & 15-match draws) */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingScreenshots(true);
          }}
          onDragLeave={() => setIsDraggingScreenshots(false)}
          onDrop={handleScreenshotDrop}
          className={`px-3.5 py-3 rounded-lg border border-dashed transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
            isDraggingScreenshots
              ? 'bg-amber-500/10 border-amber-400 text-amber-200'
              : 'bg-slate-950/70 border-slate-700/90 text-slate-300'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <Camera className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              <div className="font-semibold text-slate-100">
                ลากรูปหน้าจอ 1xBet TOTO หลายรูปพร้อมกัน (1–6 รูป) มาวางที่นี่ หรือกดเลือกไฟล์ — รองรับทั้ง 14 คู่ และ 15 คู่
              </div>
              <div className="text-[11px] text-slate-400">
                ระบบ OCR จะอ่านชื่อทีม + % พูล 1/X/2 อัตโนมัติ เทียบกับความน่าจะเป็นจริง (xG) คัดตัวยืน 4 คู่ และจัดชุดลดรูปโควตาเสมอ 3–4 คู่ทันที
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => {
                soundManager.playTap();
                setScanMergeMode((v) => !v);
              }}
              className="px-2.5 py-1.5 rounded-md bg-slate-900 border border-slate-700 hover:border-slate-500 text-[11px] text-slate-300 cursor-pointer whitespace-nowrap"
              title="สลับระหว่างรวมต่อจากงวดเดิม หรือเริ่มงวดใหม่ทั้งหมด"
            >
              {scanMergeMode ? 'โหมด: รวมต่อจากงวดเดิม' : 'โหมด: สแกนเริ่มงวดใหม่'}
            </button>
            <button
              onClick={() => {
                soundManager.playTap();
                screenshotInputRef.current?.click();
              }}
              disabled={scanningScreenshots}
              className="px-3 py-1.5 rounded-md bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {scanningScreenshots ? 'กำลังสแกน...' : 'เลือกหลายรูปพร้อมกัน'}
            </button>
          </div>
        </div>

        {statusBanner && (
          <div
            className={`px-3.5 py-2.5 rounded-lg text-xs font-medium border ${
              statusBanner.ok
                ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
                : 'bg-rose-950/50 border-rose-500/40 text-rose-300'
            }`}
          >
            {statusBanner.text}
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

              <div className="md:col-span-4 space-y-1">
                <label className="block text-[11px] text-slate-400">เวลาส่ง (ICT) &middot; เลือกด่วน</label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <input
                    type="time"
                    value={schedule.notifyTime}
                    onChange={(e) =>
                      setSchedule((prev) => ({ ...prev, notifyTime: e.target.value || '06:30' }))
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
            <p className="text-[11px] text-slate-400">
              แจ้งเตือนย้ำก่อนปิดรับแทงอัตโนมัติทุกวันเวลา 18:00 น. (Vercel Cron <span className="font-mono text-slate-300">/api/cron/toto-reminder</span>) สำหรับงวดที่ปิดรับในคืนนั้น
            </p>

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
          </div>
        )}

        {/* Optional Bulk Paste Importer (supports BOTH 1xBet % AND Decimal Odds!) */}
        {showBulkPaste && (
          <div className="pt-3 border-t border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">
                วางรายการคู่แข่งพร้อม % พูล 1xBet (เช่น 51%, 25%, 24%) หรือราคาค่าน้ำ 1 / X / 2 (บรรทัดละ 1 คู่)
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
              placeholder={`ตัวอย่าง (ใส่ % ตามหน้า 1xBet ได้เลย):\nSunderland vs Crystal Palace, 51%, 25%, 24%, Premier League\nNottingham Forest vs Everton, 52%, 25%, 23%, Premier League\nFreiburg vs Stuttgart, 50%, 21%, 29%, Bundesliga`}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 p-3 text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
            />
            {bulkPasteError && <p className="text-xs text-rose-400">{bulkPasteError}</p>}
            <div className="flex items-center gap-2">
              <button
                onClick={handleApplyBulkPaste}
                className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                นำเข้าและคำนวณทันที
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
                  applyOptimization(rawMatches, mode, strategy, maxCombinations, drawQuotaEnabled);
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

        {/* Strict Banker + Core 9 + Draw Quota Rule Inline Control Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800/90 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <span className="text-slate-300">
              <span className="text-emerald-400 font-semibold">ตัวยืน Top-4 ฟุตบอลลีก (Strict Banker):</span>{' '}
              <span className="font-mono tabular-nums text-white font-semibold">
                {dynamicBankers.length > 0
                  ? dynamicBankers.map((b) => `#${b.index}(${b.recommendedSingle})`).join(' · ')
                  : 'ไม่พบคู่ลีกที่ผ่านเกณฑ์'}
              </span>
            </span>
            {coreMatches.length > 0 && (
              <span className="text-slate-400">
                แกนหลัก Core {coreMatches.length}:{' '}
                <strong className="font-mono tabular-nums text-sky-300">
                  {coreMatches.map((c) => `#${c.index}`).join(', ')}
                </strong>
              </span>
            )}
            <span className="text-slate-400">
              Value Pick:{' '}
              <strong className="font-mono tabular-nums text-emerald-400">{valuePickCount} คู่</strong>
            </span>
            {excludedBankerCount > 0 && (
              <span className="text-amber-300 font-medium">
                🚫 ตัดบอลถ้วย/ฮอกกี้พ้นตัวยืน: <strong className="font-mono">{excludedBankerCount} คู่</strong>
              </span>
            )}
          </div>

          <button
            onClick={handleToggleDrawQuota}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
              drawQuotaEnabled
                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300 hover:bg-emerald-500/25'
                : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
          >
            กฎโควตาหน้าเสมอ (3–4 คู่/โพย): {drawQuotaEnabled ? 'เปิดใช้งาน' : 'ปิดอยู่'}
          </button>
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
              ยืนเดี่ยว {distStats.bankerCount} &middot; กัน 2 หน้า {distStats.doubleCount} &middot; มีเสมอ {distStats.drawPickCount} คู่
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
              {reducedPlan && cfg.allowMultiCoverage
                ? `ชุดลดรูป ${reducedPlan.setCount} ชุด: รวม ${reducedPlan.unionMinPrizeProbPct.toFixed(1)}%`
                : 'คำนวณตรงจาก Exact Poisson-Binomial DP'}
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
              ตารางเทียบ 1 / X / 2 — โอกาสแท้ (xG) vs พูล 1xBet ({cfg.shortTitle}{drawNumber ? ` งวด № ${drawNumber}` : ''})
            </h2>
            <p className="text-xs text-slate-400">
              บรรทัดบน = ความน่าจะเป็นจริง (True %) &middot; บรรทัดล่าง = % พูล 1xBet &middot;{' '}
              <span className="text-emerald-400 font-semibold">+VP</span> = Value Pick (โอกาสแท้สูงกว่าพูล) &middot;{' '}
              <span className="text-emerald-300 font-semibold">★ ตัวยืน #1–#4</span> = ล็อก 1 หน้า
            </p>
          </div>
          <button
            onClick={() => {
              soundManager.playTap();
              applyOptimization(rawMatches, mode, strategy, maxCombinations, drawQuotaEnabled);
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
                            {m.homeTeamThai && m.awayTeamThai
                              ? `${m.homeTeamThai} vs ${m.awayTeamThai}`
                              : `${m.homeTeam} vs ${m.awayTeam}`}
                          </span>
                          {m.homeTeamThai && m.awayTeamThai && (
                            <span className="text-[11px] text-slate-500">
                              ({m.homeTeam} vs {m.awayTeam})
                            </span>
                          )}
                          <span className={`text-[11px] font-semibold ${roleTone}`}>
                            {m.isDynamicBanker ? `★ ${m.roleLabelThai}` : m.roleLabelThai}
                          </span>
                          {m.isCoreMatch && !m.isDynamicBanker && (
                            <span className="text-[11px] font-mono font-semibold text-sky-300">
                              ◆ Core #{m.coreRank}
                            </span>
                          )}
                          {!m.bankerEligible && (
                            <span
                              title={m.bankerExcludedReason || 'ห้ามใช้เป็นตัวยืนหลัก'}
                              className="text-[11px] font-semibold text-amber-300"
                            >
                              🚫 ห้ามยืน ({m.isHockeyPeriod ? 'ฮอกกี้ P1–P3' : 'บอลถ้วย'})
                            </span>
                          )}
                          {m.valuePickOutcome && (
                            <span className="text-[11px] font-mono font-semibold text-emerald-400">
                              • Value Pick [{m.valuePickOutcome}] +{m.edgePct[m.valuePickOutcome].toFixed(1)}%
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                          <span>{m.league}</span>
                          <span aria-hidden="true">&middot;</span>
                          <span className="font-mono tabular-nums">{m.kickoffThai}</span>
                          <span aria-hidden="true">&middot;</span>
                          <span className="font-mono tabular-nums text-slate-300">
                            xG {m.homeXg.toFixed(1)}–{m.awayXg.toFixed(1)}
                          </span>
                          {m.homeRecord && m.awayRecord && (
                            <>
                              <span aria-hidden="true">&middot;</span>
                              <span className="font-mono tabular-nums text-slate-300">
                                {m.homeRecord} vs {m.awayRecord}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">&middot;</span>
                          <span
                            className={`font-medium ${
                              m.confirmedOn1xBet ? 'text-emerald-400/90' : 'text-amber-300/80'
                            }`}
                          >
                            {m.confirmedOn1xBet ? 'ตรงงวด 1xBet' : 'รอเทียบคู่ 1xBet'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Right: Interactive 1 / X / 2 Buttons with True % vs Pool % & Value Pick Highlight */}
                    <div className="flex items-center justify-between md:justify-end gap-2.5 shrink-0 pl-8 md:pl-0">
                      <div className="grid grid-cols-3 gap-1.5">
                        {(['1', 'X', '2'] as TotoOutcome[]).map((outcome) => {
                          const isSelected = picked.includes(outcome);
                          const truePct = (m.probs[outcome] * 100).toFixed(0);
                          const poolPct = Math.round(m.publicPool[outcome] * 100);
                          const isValuePick = m.valuePickOutcome === outcome;
                          const edgeVal = m.edgePct[outcome];
                          return (
                            <button
                              key={outcome}
                              onClick={() => handleToggleOutcome(m.id, outcome)}
                              title={`หน้า ${outcome}: โอกาสแท้ ${(m.probs[outcome] * 100).toFixed(1)}% vs ${m.isPoolExact ? 'พูล 1xBet' : 'พูลคาดการณ์'} ${poolPct}% (ส่วนต่าง ${edgeVal >= 0 ? '+' : ''}${edgeVal.toFixed(1)}%, VI ${m.valueIndex[outcome].toFixed(2)}x)`}
                              className={`min-w-[74px] sm:min-w-[82px] px-2 py-1.5 rounded-lg border text-center transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-sky-500 text-slate-950 border-sky-400 font-bold'
                                  : isValuePick
                                  ? 'bg-emerald-950/40 text-slate-100 border-emerald-500/60 hover:border-emerald-400'
                                  : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-600'
                              }`}
                            >
                              <div className="flex items-center justify-center gap-1 text-xs font-mono tabular-nums leading-none">
                                <span className="font-bold">{outcome}</span>
                                <span
                                  className={
                                    isSelected
                                      ? 'text-slate-900'
                                      : isValuePick
                                      ? 'text-emerald-400 font-semibold'
                                      : 'text-slate-200'
                                  }
                                >
                                  {truePct}%
                                </span>
                                {isValuePick && (
                                  <span
                                    className={`text-[9px] font-bold ${
                                      isSelected ? 'text-slate-950' : 'text-emerald-300'
                                    }`}
                                  >
                                    +VP
                                  </span>
                                )}
                              </div>
                              <div
                                className={`text-[10px] font-mono tabular-nums mt-0.5 leading-none ${
                                  isSelected ? 'text-slate-900/80' : 'text-slate-400'
                                }`}
                              >
                                พูล {poolPct}%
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
                            const opening = !isEditing;
                            setEditingRowId(opening ? m.id : null);
                            if (opening) {
                              setPickerQuery('');
                              ensureEspnPoolLoaded();
                            }
                          }}
                          title="เปลี่ยนคู่จากตารางลีกจริง หรือกรอก % พูล 1xBet"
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

                  {/* Inline Editor: 1-Click Live Weekend Match Picker + 1xBet Pool % + Odds */}
                  {isEditing && (
                    <div className="mt-3 ml-0 md:ml-8 pt-3 border-t border-slate-800/80 space-y-3 text-xs">
                      {/* 1-Click Live ESPN Weekend Match Picker */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[11px] font-semibold text-sky-300 flex items-center gap-1.5">
                            <Search className="w-3.5 h-3.5" />
                            <span>เลือกคู่แข่งจริงจากตารางลีกสัปดาห์นี้ (เติมราคาตลาดและฟอร์มอัตโนมัติ)</span>
                          </label>
                          {espnPoolLoading && (
                            <span className="text-[10px] text-slate-400">กำลังโหลดโปรแกรมลีก...</span>
                          )}
                        </div>
                        <input
                          type="text"
                          value={pickerQuery}
                          onChange={(e) => setPickerQuery(e.target.value)}
                          placeholder="พิมพ์ชื่อทีมหรือลีก เช่น Torino, Milan, Brentford, Serie A, Premier League..."
                          className="w-full rounded-md bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                        />
                        {filteredEspnPool.length > 0 && (
                          <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
                            {filteredEspnPool.map((fx) => (
                              <button
                                key={fx.id}
                                onClick={() => handlePickEspnFixtureForRow(m.id, fx)}
                                className="text-left px-2.5 py-1.5 rounded-md bg-slate-950 hover:bg-slate-800 border border-slate-800 hover:border-sky-500/50 transition-colors cursor-pointer flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <div className="text-[11px] font-semibold text-slate-100 truncate">
                                    {fx.homeTeam} vs {fx.awayTeam}
                                  </div>
                                  <div className="text-[10px] text-slate-400 truncate">
                                    {fx.league} &middot; {fx.kickoffThai}
                                  </div>
                                </div>
                                <span className="text-[10px] font-mono tabular-nums text-sky-300 shrink-0">
                                  {fx.homeML.toFixed(2)}/{fx.drawML.toFixed(2)}/{fx.awayML.toFixed(2)}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Manual Team + Real 1xBet Pool % + Market Odds */}
                      <div className="grid grid-cols-2 sm:grid-cols-12 gap-2 pt-2 border-t border-slate-800/70">
                        <div className="col-span-1 sm:col-span-3">
                          <label className="block text-[10px] text-slate-400 mb-1">ทีมเหย้า</label>
                          <input
                            type="text"
                            value={m.homeTeam}
                            onChange={(e) => handleUpdateMatchField(m.id, 'homeTeam', e.target.value)}
                            className="w-full rounded-md bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-sky-500"
                          />
                        </div>
                        <div className="col-span-1 sm:col-span-3">
                          <label className="block text-[10px] text-slate-400 mb-1">ทีมเยือน</label>
                          <input
                            type="text"
                            value={m.awayTeam}
                            onChange={(e) => handleUpdateMatchField(m.id, 'awayTeam', e.target.value)}
                            className="w-full rounded-md bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-sky-500"
                          />
                        </div>
                        <div className="col-span-2 sm:col-span-3 grid grid-cols-3 gap-1">
                          <div>
                            <label className="block text-[10px] text-amber-300/90 mb-1">พูล 1%</label>
                            <input
                              type="number"
                              min="1"
                              max="98"
                              value={m.poolPct1X2?.['1'] ?? Math.round(m.publicPool['1'] * 100)}
                              onChange={(e) => handleUpdatePoolPct(m.id, '1', e.target.value)}
                              className="w-full rounded-md bg-slate-950 border border-slate-700 px-2 py-1.5 text-xs font-mono tabular-nums text-amber-200 focus:outline-none focus:border-amber-400"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-amber-300/90 mb-1">พูล X%</label>
                            <input
                              type="number"
                              min="1"
                              max="98"
                              value={m.poolPct1X2?.X ?? Math.round(m.publicPool.X * 100)}
                              onChange={(e) => handleUpdatePoolPct(m.id, 'X', e.target.value)}
                              className="w-full rounded-md bg-slate-950 border border-slate-700 px-2 py-1.5 text-xs font-mono tabular-nums text-amber-200 focus:outline-none focus:border-amber-400"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-amber-300/90 mb-1">พูล 2%</label>
                            <input
                              type="number"
                              min="1"
                              max="98"
                              value={m.poolPct1X2?.['2'] ?? Math.round(m.publicPool['2'] * 100)}
                              onChange={(e) => handleUpdatePoolPct(m.id, '2', e.target.value)}
                              className="w-full rounded-md bg-slate-950 border border-slate-700 px-2 py-1.5 text-xs font-mono tabular-nums text-amber-200 focus:outline-none focus:border-amber-400"
                            />
                          </div>
                        </div>
                        <div className="col-span-2 sm:col-span-3 grid grid-cols-3 gap-1">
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
                    </div>
                  )}

                  {/* Expandable Quant Deep-Dive (True Prob vs Real 1xBet Public Pool + Value Index) */}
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
                                แท้ {(m.probs[o] * 100).toFixed(1)}% &middot;{' '}
                                {m.isPoolExact ? 'พูล 1xBet' : 'พูลคาดการณ์'}{' '}
                                {(m.publicPool[o] * 100).toFixed(0)}%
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

      {/* Ready-to-Bet Core-Heavy Reduced System Sets Panel (1 / 8 / 12 / 16 Sets — Strict League Bankers + Core 9 >=75% + Smart Skip) */}
      {!isLoading && reducedPlan && reducedPlan.sets.length > 0 && (
        <section className="rounded-xl bg-[#0f172a] border border-slate-800 overflow-hidden">
          {/* Smart Skip High-Risk Banner when Monte Carlo 9+ < 45% */}
          {reducedPlan.isHighRiskRound && (
            <div className="px-4 py-3 bg-amber-950/50 border-b border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5 text-xs">
                  <div className="font-bold text-amber-300">
                    {reducedPlan.smartSkipWarningThai || '⚠️ งวดความเสี่ยงสูง (ไม่แนะนำให้ลงเต็มงบ)'}
                  </div>
                  <p className="text-amber-100/90">
                    {reducedPlan.smartSkipAdviceThai ||
                      `โอกาสติดรางวัล ${distStats.minPrizeHits}+ คู่จาก Monte Carlo อยู่ที่ ${reducedPlan.unionMinPrizeProbPct.toFixed(1)}% (ต่ำกว่าเกณฑ์ ${reducedPlan.smartSkipThresholdPct}%) แนะนำให้ลดงบเหลือ 1 ชุด`}
                  </p>
                </div>
              </div>
              {cfg.allowMultiCoverage && reducedSetCount !== 1 && (
                <button
                  onClick={() => {
                    soundManager.playTap();
                    setReducedSetCount(1);
                    setMaxCombinations(1);
                    applyOptimization(rawMatches, mode, strategy, 1, drawQuotaEnabled);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold shrink-0 cursor-pointer whitespace-nowrap"
                >
                  ลดงบเหลือ 1 ชุดทันที
                </button>
              )}
            </div>
          )}

          <div className="px-4 py-3.5 border-b border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-white">
                ชุดโพยลดรูปเกาะกลุ่มพร้อมกดตามทันที (Core-Heavy Wheeling — {reducedPlan.setCount} ชุดสำเร็จรูป)
              </h2>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-400">
                <span>
                  ล็อกตัวยืนลีก {reducedPlan.bankerIndices.length} คู่:{' '}
                  <strong className="font-mono text-emerald-400">
                    {reducedPlan.bankerIndices.length > 0
                      ? `ข้อ ${reducedPlan.bankerIndices.join(', ')}`
                      : 'ไม่มีคู่ลีกผ่านเกณฑ์'}
                  </strong>
                </span>
                <span aria-hidden="true">&middot;</span>
                <span>
                  แกนหลัก Core {reducedPlan.coreIndices.length} (เกาะกลุ่ม &ge;75%):{' '}
                  <strong className="font-mono text-sky-400">
                    ข้อ {reducedPlan.coreIndices.join(', ')}
                  </strong>
                </span>
                <span aria-hidden="true">&middot;</span>
                <span>
                  โควตาเสมอ:{' '}
                  <strong className="font-mono text-amber-300">
                    {reducedPlan.drawQuotaEnforced ? 'บังคับ 3–4 คู่ (X) ทุกชุด' : 'อิสระ'}
                  </strong>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {cfg.allowMultiCoverage && (
                <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-950 border border-slate-800">
                  {REDUCED_SET_PRESETS.map((cnt) => {
                    const active = reducedSetCount === cnt;
                    return (
                      <button
                        key={cnt}
                        onClick={() => {
                          soundManager.playTap();
                          setReducedSetCount(cnt);
                        }}
                        className={`px-2.5 py-1 rounded-md text-xs font-mono font-bold tabular-nums cursor-pointer whitespace-nowrap transition-colors ${
                          active
                            ? cnt === 1
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-emerald-500 text-slate-950'
                            : 'text-slate-400 hover:text-slate-100'
                        }`}
                      >
                        {cnt} ชุด
                      </button>
                    );
                  })}
                </div>
              )}

              <button
                onClick={handleCopyAllReducedSets}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                {copiedAllReduced ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">คัดลอกครบ {reducedPlan.setCount} ชุดแล้ว</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>คัดลอกทั้งหมด ({reducedPlan.setCount} ชุด)</span>
                  </>
                )}
              </button>

              <button
                onClick={handleDownloadTicket}
                className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>ดาวน์โหลดโพย (.txt)</span>
              </button>

              <button
                onClick={() => handleSendTelegram(true)}
                disabled={tgSending || tgSendingNextDay}
                className="px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{tgSending ? 'กำลังส่ง...' : 'ส่งโพยเข้า Telegram'}</span>
              </button>

              <button
                onClick={handleSendNextDayTelegram}
                disabled={tgSendingNextDay || tgSending}
                className="px-3.5 py-1.5 rounded-lg bg-violet-500 hover:bg-violet-400 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <CalendarPlus className="w-3.5 h-3.5" />
                <span>{tgSendingNextDay ? 'กำลังส่งวันถัดไป...' : 'ส่งข้อมูลวันถัดไป'}</span>
              </button>
            </div>
          </div>

          {statusBanner && (
            <div
              className={`px-4 py-2 text-xs font-medium border-b ${
                statusBanner.ok
                  ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-950/40 border-rose-500/30 text-rose-300'
              }`}
            >
              {statusBanner.text}
            </div>
          )}

          {/* Combined Reduced System Summary Metrics */}
          <div className="px-4 py-2.5 bg-slate-950/60 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
              <span className="text-slate-300">
                ต้นทุนรวม:{' '}
                <strong className="text-amber-300">
                  {cfg.allowMultiCoverage
                    ? `${reducedPlan.totalCost.toLocaleString()} ฿ (${reducedPlan.setCount} × ${reducedPlan.stakePerSet} ฿)`
                    : 'ฟรี (1 ชุด)'}
                </strong>
              </span>
              <span className="text-slate-300">
                Monte Carlo ติด &ge;{distStats.minPrizeHits} คู่:{' '}
                <strong className={reducedPlan.isHighRiskRound ? 'text-amber-300' : 'text-emerald-400'}>
                  {reducedPlan.unionMinPrizeProbPct.toFixed(1)}%
                </strong>
              </span>
              <span className="text-slate-300">
                แตะ &ge;{mode === 'FREE_TOTO_12' ? 10 : 11} คู่:{' '}
                <strong className="text-sky-400">{reducedPlan.unionMidTierProbPct.toFixed(1)}%</strong>
              </span>
              <span className="text-slate-300">
                เกาะกลุ่ม Core {reducedPlan.coreIndices.length}:{' '}
                <strong className="text-sky-300">
                  ขั้นต่ำ {reducedPlan.coreMinAgreementPct.toFixed(0)}% / เฉลี่ย{' '}
                  {reducedPlan.coreAvgAgreementPct.toFixed(0)}%
                </strong>
              </span>
            </div>
            <span className="text-[11px] text-slate-400 font-sans">
              ★ เขียว = ตัวยืนลีก &middot; ◆ ฟ้า = แกนหลัก Core 9 &middot; เหลือง = หน้าเสมอ (X)
            </span>
          </div>

          {/* Matrix Table of Every Ready-to-Bet Ticket Set */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs font-mono tabular-nums border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 bg-slate-950/40">
                  <th className="py-2 pl-4 pr-2 text-left font-sans font-semibold whitespace-nowrap">ชุดที่</th>
                  {analyzedMatches.map((m) => (
                    <th
                      key={m.id}
                      title={`${m.index}. ${m.homeTeamThai || m.homeTeam} vs ${m.awayTeamThai || m.awayTeam} (${m.league})`}
                      className={`py-2 px-1 text-center font-bold whitespace-nowrap ${
                        m.isDynamicBanker
                          ? 'text-emerald-400 bg-emerald-950/25'
                          : m.isCoreMatch
                          ? 'text-sky-300 bg-sky-950/20'
                          : 'text-slate-400'
                      }`}
                    >
                      {String(m.index).padStart(2, '0')}
                      {m.isDynamicBanker ? '★' : m.isCoreMatch ? '◆' : ''}
                    </th>
                  ))}
                  <th className="py-2 px-2 text-center font-sans font-semibold whitespace-nowrap">Core</th>
                  <th className="py-2 px-2 text-center font-sans font-semibold whitespace-nowrap">เสมอ</th>
                  <th className="py-2 px-2 text-right font-sans font-semibold whitespace-nowrap">คาดถูก</th>
                  <th className="py-2 pl-2 pr-4 text-right font-sans font-semibold whitespace-nowrap">คัดลอก</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {reducedPlan.sets.map((setRow) => (
                  <tr key={setRow.setNumber} className="hover:bg-slate-900/60 transition-colors">
                    <td className="py-2 pl-4 pr-2 font-bold text-slate-200 whitespace-nowrap">
                      ชุด {String(setRow.setNumber).padStart(2, '0')}
                    </td>
                    {setRow.picks.map((pick, idx) => {
                      const matchMeta = analyzedMatches[idx];
                      const isBankerCol = Boolean(matchMeta?.isDynamicBanker);
                      const isCoreCol = Boolean(matchMeta?.isCoreMatch && !isBankerCol);
                      const isDraw = pick === 'X';
                      return (
                        <td
                          key={idx}
                          className={`py-2 px-1 text-center font-bold ${
                            isBankerCol
                              ? 'bg-emerald-950/20 text-emerald-300'
                              : isCoreCol
                              ? isDraw
                                ? 'bg-sky-950/15 text-amber-300'
                                : 'bg-sky-950/15 text-sky-100'
                              : isDraw
                              ? 'text-amber-300'
                              : 'text-slate-200'
                          }`}
                        >
                          {pick}
                        </td>
                      );
                    })}
                    <td className="py-2 px-2 text-center whitespace-nowrap">
                      <span
                        className={`font-bold ${
                          setRow.coreAgreementPct >= 75 ? 'text-sky-300' : 'text-amber-300'
                        }`}
                      >
                        {setRow.coreAgreementPct.toFixed(0)}%
                      </span>
                    </td>
                    <td className="py-2 px-2 text-center whitespace-nowrap">
                      <span
                        className={`font-bold ${
                          setRow.drawCount >= 3 && setRow.drawCount <= 4
                            ? 'text-emerald-400'
                            : 'text-slate-300'
                        }`}
                      >
                        {setRow.drawCount}X
                      </span>
                    </td>
                    <td className="py-2 px-2 text-right text-slate-300 whitespace-nowrap">
                      {setRow.expectedHits.toFixed(1)}
                    </td>
                    <td className="py-2 pl-2 pr-4 text-right whitespace-nowrap">
                      <button
                        onClick={() =>
                          handleCopySingleReducedSet(setRow.setNumber, setRow.codeString, setRow.drawCount)
                        }
                        className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-sans cursor-pointer inline-flex items-center gap-1"
                      >
                        {copiedSetNum === setRow.setNumber ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            <span className="text-emerald-300">แล้ว</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>คัดลอก</span>
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* v3.1 Auto-Saved TOTO Slip History & Auto-Result Checker (Vercel Cron 08:00 น. ICT) */}
      <section className="rounded-xl bg-[#0f172a] border border-slate-800 overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-sky-400 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-white">
                ประวัติโพยที่ส่งเข้า Telegram &amp; ตรวจผลอัตโนมัติ (History — {historyEntries.length} งวด)
              </h2>
              <p className="text-xs text-slate-400">
                บันทึกอัตโนมัติทุกครั้งที่ส่ง Telegram • Vercel Cron ตรวจผล 90 นาทีอัตโนมัติทุกวัน 08:00 น. (01:00 UTC)
              </p>
            </div>
          </div>
          {historyEntries.length > 0 && (
            <button
              type="button"
              disabled={autoCheckingResults}
              onClick={() => handleRunAutoResultCheck()}
              className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${autoCheckingResults ? 'animate-spin' : ''}`} />
              <span>{autoCheckingResults ? 'กำลังตรวจผล 90 นาที...' : 'ตรวจผลอัตโนมัติตอนนี้'}</span>
            </button>
          )}
        </div>

        {autoCheckBanner && (
          <div
            className={`px-4 py-2 text-xs font-medium border-b ${
              autoCheckBanner.ok
                ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300'
                : 'bg-rose-950/40 border-rose-500/30 text-rose-300'
            }`}
          >
            {autoCheckBanner.text}
          </div>
        )}

        {historyEntries.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-slate-400">
            ยังไม่มีโพยในประวัติ — เมื่อกดปุ่ม <strong className="text-sky-300">&quot;ส่งโพยเข้า Telegram&quot;</strong> ระบบจะบันทึกชุดโพยของงวดนั้นเก็บไว้ที่นี่โดยอัตโนมัติ และตรวจผล 90 นาทีให้อัตโนมัติทุกวันเวลา 08:00 น. ครับ
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {historyEntries.map((entry) => {
              const isOpen = expandedHistoryId === entry.id;
              const statusLabel =
                entry.status === 'SETTLED'
                  ? `ตรวจครบ ${entry.matchCount}/${entry.matchCount}${entry.resultTelegramSent ? ' • ส่งสรุปแล้ว' : ''}`
                  : entry.status === 'PARTIAL'
                  ? `ตรวจแล้ว ${entry.settledMatchCount}/${entry.matchCount}`
                  : 'รอตรวจผล';
              const statusTone =
                entry.prizeWinningSets > 0
                  ? 'text-emerald-300 bg-emerald-950/60 border-emerald-500/40'
                  : entry.status === 'SETTLED'
                  ? 'text-slate-300 bg-slate-800/80 border-slate-700'
                  : 'text-amber-300 bg-amber-950/40 border-amber-500/35';

              return (
                <div key={entry.id} className="bg-[#0f172a]">
                  <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-900/50 transition-colors">
                    <button
                      type="button"
                      onClick={() => {
                        soundManager.playTap();
                        setExpandedHistoryId(isOpen ? null : entry.id);
                      }}
                      className="flex-1 text-left flex flex-wrap items-center gap-x-3 gap-y-1 cursor-pointer min-w-0"
                    >
                      <span className="text-xs font-bold text-white">
                        {entry.drawLabel || TOTO_MODE_CONFIGS[entry.mode].shortTitle}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">{entry.createdAtThai}</span>
                      <span className="text-[11px] font-mono text-slate-300">
                        {entry.setCount} ชุด ({entry.totalCost.toLocaleString()} ฿)
                      </span>
                      <span className="text-[11px] font-mono text-sky-300">
                        MC &ge;{entry.minPrizeHits}: {entry.unionMinPrizeProbPct.toFixed(1)}%
                      </span>
                      <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${statusTone}`}>
                        {statusLabel}
                      </span>
                      {entry.settledMatchCount > 0 && (
                        <>
                          <span className="text-[11px] font-mono font-bold text-emerald-400 inline-flex items-center gap-1">
                            <Trophy className="w-3 h-3" />
                            สูงสุด {entry.bestSetHits}/{entry.matchCount}
                            {entry.prizeWinningSets > 0 ? ` (ติดรางวัล ${entry.prizeWinningSets} ชุด!)` : ''}
                          </span>
                          <span className="text-[11px] font-mono text-sky-300">
                            ชุดแกนหลัก 01: {entry.coreSetHits ?? 0}/{entry.matchCount}
                          </span>
                        </>
                      )}
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={autoCheckingResults}
                        onClick={() => handleRunAutoResultCheck(entry.id)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${autoCheckingResults ? 'animate-spin' : ''}`} />
                        <span>เช็กผล</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          soundManager.playTap();
                          setExpandedHistoryId(isOpen ? null : entry.id);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        <span>{isOpen ? 'ซ่อน' : 'ตรวจผล'}</span>
                      </button>
                      <button
                        type="button"
                        title="ลบประวัติงวดนี้"
                        onClick={() => handleDeleteHistoryEntry(entry.id)}
                        className="p-1.5 rounded-lg bg-slate-900 hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 border border-slate-800 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="px-4 pb-4 pt-2 border-t border-slate-800/80 bg-slate-950/40 space-y-4">
                      {/* Interactive Match Result Entry */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-200">
                            1. ผลแข่งขันจริง 90 นาที (1 / X / 2) — ระบบดึงผลอัตโนมัติหรือติ๊กปรับเองได้
                          </span>
                          <span className="text-[11px] text-slate-400">
                            กดซ้ำที่ปุ่มเดิมเพื่อล้างผลคู่นั้น
                          </span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                          {entry.matches.map((m) => {
                            const actual = entry.actualResults?.[m.index] ?? null;
                            const score = entry.actualScores?.[m.index];
                            const pairLabel =
                              m.homeTeamThai && m.awayTeamThai
                                ? `${m.homeTeamThai} vs ${m.awayTeamThai}`
                                : `${m.homeTeam} vs ${m.awayTeam}`;
                            return (
                              <div
                                key={`${entry.id}-m-${m.index}`}
                                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900/70 border border-slate-800/90 text-xs"
                              >
                                <div className="min-w-0 flex items-center gap-2">
                                  <span className="font-mono text-[11px] font-bold text-slate-500 w-5 shrink-0">
                                    {String(m.index).padStart(2, '0')}
                                  </span>
                                  <span className="truncate text-slate-200" title={pairLabel}>
                                    {pairLabel}
                                  </span>
                                  {score && (
                                    <span className="font-mono text-[11px] font-bold text-emerald-300 shrink-0">
                                      ({score})
                                    </span>
                                  )}
                                  {m.isDynamicBanker && (
                                    <span className="text-[10px] text-emerald-400 shrink-0">★</span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {(['1', 'X', '2'] as TotoOutcome[]).map((o) => {
                                    const active = actual === o;
                                    return (
                                      <button
                                        key={o}
                                        type="button"
                                        onClick={() => handleSetHistoryMatchResult(entry.id, m.index, o)}
                                        className={`w-7 h-6 rounded text-[11px] font-mono font-bold cursor-pointer transition-colors ${
                                          active
                                            ? 'bg-emerald-500 text-slate-950'
                                            : 'bg-slate-800 text-slate-400 hover:text-white'
                                        }`}
                                      >
                                        {o}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        {entry.resultSources && entry.resultSources.length > 0 && (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px] text-slate-400">
                            <span>แหล่งอ้างอิงผลตรวจ:</span>
                            {entry.resultSources.slice(0, 4).map((src, sIdx) => (
                              <a
                                key={sIdx}
                                href={src.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-sky-400 hover:text-sky-300 underline truncate max-w-[200px]"
                              >
                                {src.title || src.url}
                              </a>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Saved Quick-Tap Slip Sets Scorecard */}
                      <div className="space-y-2">
                        <div className="text-xs font-semibold text-slate-200">
                          2. รหัสกดโพยด่วนที่บันทึกไว้ ({entry.sets.length} ชุด)
                        </div>
                        <div className="space-y-1.5">
                          {entry.sets.map((s) => {
                            let setHits = 0;
                            for (let i = 0; i < entry.matches.length; i++) {
                              const actual = entry.actualResults?.[entry.matches[i].index];
                              if (actual && s.picks[i] === actual) setHits++;
                            }
                            const isWinner = entry.settledMatchCount > 0 && setHits >= entry.minPrizeHits;
                            const copyKey = `${entry.id}-${s.setNumber}`;
                            return (
                              <div
                                key={copyKey}
                                className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs font-mono ${
                                  isWinner
                                    ? 'bg-emerald-950/35 border-emerald-500/50'
                                    : 'bg-slate-900/60 border-slate-800/80'
                                }`}
                              >
                                <div className="flex flex-wrap items-center gap-2 min-w-0">
                                  <span className="font-bold text-slate-300">
                                    ชุด {String(s.setNumber).padStart(2, '0')}:
                                  </span>
                                  <div className="flex flex-wrap items-center gap-0.5">
                                    {s.picks.map((p, idx) => {
                                      const actual = entry.actualResults?.[entry.matches[idx]?.index];
                                      const hit = actual && p === actual;
                                      const miss = actual && p !== actual;
                                      return (
                                        <span
                                          key={idx}
                                          className={`px-1 rounded text-[11px] font-bold ${
                                            hit
                                              ? 'bg-emerald-500/25 text-emerald-300'
                                              : miss
                                              ? 'bg-rose-500/20 text-rose-300 line-through'
                                              : 'text-slate-200'
                                          }`}
                                        >
                                          {p}
                                        </span>
                                      );
                                    })}
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  {entry.settledMatchCount > 0 && (
                                    <span
                                      className={`text-[11px] font-bold ${
                                        isWinner ? 'text-emerald-300' : 'text-slate-300'
                                      }`}
                                    >
                                      เข้า {setHits}/{entry.settledMatchCount}
                                      {isWinner ? ' 🏆 ติดรางวัล!' : ''}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (typeof navigator !== 'undefined' && navigator.clipboard) {
                                        navigator.clipboard.writeText(
                                          `ชุด ${String(s.setNumber).padStart(2, '0')}: ${s.codeString}`
                                        );
                                        setCopiedHistoryKey(copyKey);
                                        setTimeout(() => setCopiedHistoryKey(null), 1600);
                                      }
                                    }}
                                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-sans cursor-pointer"
                                  >
                                    {copiedHistoryKey === copyKey ? 'คัดลอกแล้ว' : 'คัดลอก'}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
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
          โครงสร้างคณิตศาสตร์ของระบบ TOTO 1xBet v3.1 (Market-Anchored ±7% &amp; Core-Heavy)
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs text-slate-400 leading-relaxed">
          <div className="space-y-1">
            <div className="font-semibold text-slate-200">1. Market-Anchored Probability (&plusmn;7%)</div>
            <p>
              ยึดเปอร์เซ็นต์ 1 / X / 2 จากภาพคูปองตลาดเป็นค่าตั้งต้น แล้วนำ xG, ฟอร์มล่าสุด และสภาพทีมมาปรับบวกลบได้ไม่เกิน &plusmn;7% ทำให้ Monte Carlo แม่นยำไม่ต่ำเกินจริง
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-semibold text-slate-200">2. Strict League Banker &amp; Core 9 (&ge;75%)</div>
            <p>
              แบนคู่ฮอกกี้แยกพีเรียด (P1–P3) และบอลถ้วยออกจากตัวยืน 100% พร้อมบังคับทุกชุดโพยเกาะกลุ่มแกนหลัก Core 9 เหมือนกันอย่างน้อย 75% และคุมเสมอ 3–4 คู่/ชุด
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-semibold text-slate-200">3. Smart Skip (&lt;45%) &amp; Quick-Tap Slip</div>
            <p>
              หาก Monte Carlo 9+ ต่ำกว่า 45% ระบบขึ้นเตือนงวดความเสี่ยงสูงด้านบนสุด พร้อมแนบสรุปรหัสกดโพยด่วน (1-1-1-X-...) ไว้ล่างสุดให้แตะคัดลอกแทงบนมือถือทันที
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-semibold text-slate-200">4. Auto-Save History &amp; Result Tracking</div>
            <p>
              ทุกครั้งที่กดส่งโพยเข้า Telegram ระบบจะบันทึกชุดโพยงวดนั้นลงในประวัติ (History) อัตโนมัติ พร้อมหน้าติ๊กตรวจผล 1 / X / 2 เพื่อนับคะแนนทุกชุดหลังจบเกม
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
