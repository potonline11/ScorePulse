import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Send,
  RefreshCw,
  CheckCircle2,
  XCircle,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Trash2,
  Check,
  ShieldAlert,
  AlertTriangle,
} from 'lucide-react';
import {
  SUPER_MATCH_IRON_RULES,
  SUPER_MATCH_MAJOR_LEAGUES,
  SUPER_MATCH_ZERO_FIXTURES_MESSAGE,
  computeDutchingStakesForBudget,
  type SuperMatchDailySelectionResult,
  type SuperMatchCandidateAnalysis,
  type SuperMatchHistoryEntry,
  type SuperMatchHistoryStats,
} from '../utils/superMatchCsMath';
import { soundManager } from '../utils/audio';

const STAKE_PRESETS = [100, 500, 1000, 5000];

const EMPTY_STATS: SuperMatchHistoryStats = {
  totalPicks: 0,
  settledCount: 0,
  pendingCount: 0,
  wins: 0,
  losses: 0,
  winRatePct: 0,
  totalStakedThb: 0,
  totalReturnThb: 0,
  netProfitThb: 0,
  roiPct: 0,
  avgNetOdds: 0,
  avgEvPct: 0,
};

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

interface AutoSuperMatchCsViewProps {
  onOpenTelegramSettings: () => void;
}

export const AutoSuperMatchCsView: React.FC<AutoSuperMatchCsViewProps> = ({
  onOpenTelegramSettings,
}) => {
  const [result, setResult] = useState<SuperMatchDailySelectionResult | null>(null);
  const [history, setHistory] = useState<SuperMatchHistoryEntry[]>([]);
  const [stats, setStats] = useState<SuperMatchHistoryStats>(EMPTY_STATS);
  const [loadingInitial, setLoadingInitial] = useState<boolean>(true);
  const [scanning, setScanning] = useState<boolean>(false);
  const [sendingTelegram, setSendingTelegram] = useState<boolean>(false);
  const [checkingResults, setCheckingResults] = useState<boolean>(false);

  // Default 100 THB Auto-Dutching Stake per spec
  const [totalStakeThb, setTotalStakeThb] = useState<number>(100);
  const [showAllMatches, setShowAllMatches] = useState<boolean>(false);
  const [showMatrix, setShowMatrix] = useState<boolean>(false);
  const [historyFilter, setHistoryFilter] = useState<'ALL' | 'WON' | 'LOST' | 'PENDING'>('ALL');
  const [settlingId, setSettlingId] = useState<string | null>(null);
  const [manualHomeGoals, setManualHomeGoals] = useState<string>('1');
  const [manualAwayGoals, setManualAwayGoals] = useState<string>('0');

  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const loadInitial = async () => {
      try {
        const res = await fetch('/api/super-match/latest');
        const data = await res.json();
        if (active && data?.ok) {
          if (data.result) setResult(data.result);
          if (Array.isArray(data.history)) setHistory(data.history);
          if (data.stats) setStats(data.stats);
        }
      } catch {
        // non-fatal initial load
      } finally {
        if (active) setLoadingInitial(false);
      }
    };
    loadInitial();
    return () => {
      active = false;
    };
  }, []);

  const handleScanNow = async () => {
    soundManager.playTap();
    setScanning(true);
    setStatusMessage({
      type: 'info',
      text: 'กำลังดึงโปรแกรมและราคาตลาดสด 5 ลีกหลัก + UCL จาก ESPN API (พร้อมเสริมราคาด้วย Gemini Search)...',
    });
    try {
      const res = await fetch('/api/cron/super-match', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-scorepulse-manual-trigger': '1',
        },
        body: JSON.stringify({ forceRefresh: true, sendTelegram: false }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok || !data?.result) {
        throw new Error(data?.error || 'ค้นหา Super Match CS วันนี้ไม่สำเร็จ');
      }
      setResult(data.result);
      if (Array.isArray(data.history)) setHistory(data.history);
      if (data.stats) setStats(data.stats);
      setStatusMessage(
        data.result.status === 'SEARCH_UNAVAILABLE'
          ? {
              type: 'error',
              text: data.result.headlineThai || SUPER_MATCH_ZERO_FIXTURES_MESSAGE,
            }
          : {
              type: 'success',
              text:
                data.result.status === 'SUPER_MATCH_FOUND'
                  ? `คัดกรองสำเร็จจาก ${data.result.scannedFixtureCount} คู่ลีกหลัก — พบ 1 คู่ที่ผ่านกฎเหล็กครบทั้ง 3 ข้อ`
                  : `สแกนครบ ${data.result.scannedFixtureCount} คู่ลีกหลักแล้ว — วันนี้ไม่มีคู่ที่ผ่านกฎเหล็กทั้ง 3 ข้อ (งดลงทุนเพื่อรักษาทุน)`,
            }
      );
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'ไม่สามารถเชื่อมต่อระบบค้นหาข้อมูลได้ในขณะนี้',
      });
    } finally {
      setScanning(false);
    }
  };

  const handleSendTelegram = async () => {
    soundManager.playTap();
    setSendingTelegram(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/super-match/send-telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forceRefresh: false }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'ส่งเข้ากลุ่ม Telegram ไม่สำเร็จ');
      }
      if (data.result) setResult(data.result);
      setStatusMessage({
        type: 'success',
        text: data.message || 'ส่ง Super Match CS เข้า Telegram เรียบร้อยแล้ว',
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'ยังไม่ได้ตั้งค่า Telegram Bot Token หรือ Chat ID',
      });
    } finally {
      setSendingTelegram(false);
    }
  };

  const handleCheckResults = async () => {
    soundManager.playTap();
    setCheckingResults(true);
    setStatusMessage({
      type: 'info',
      text: 'กำลังตรวจสอบผลบอลจริง 90 นาทีสำหรับรายการ Super Match CS ที่รอผล...',
    });
    try {
      const res = await fetch('/api/super-match/check-results', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-scorepulse-manual-trigger': '1',
        },
        body: JSON.stringify({ sendTelegram: false }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'ตรวจผลบอลไม่สำเร็จ');
      }
      if (Array.isArray(data.entries)) setHistory(data.entries);
      if (data.stats) setStats(data.stats);
      setStatusMessage({
        type: 'success',
        text:
          data.newlySettledCount > 0
            ? `อัปเดตผลแข่งขันเรียบร้อย ${data.newlySettledCount} คู่และคำนวณ ROI ใหม่แล้ว`
            : data.checkedCount === 0
            ? 'ไม่มีรายการ Super Match CS ที่รอผลแข่งขันในขณะนี้'
            : `ตรวจสอบแล้ว ${data.checkedCount} คู่ — ยังไม่จบการแข่งขัน 90 นาที`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'ตรวจผลบอลอัตโนมัติไม่สำเร็จ',
      });
    } finally {
      setCheckingResults(false);
    }
  };

  const handleManualSettle = async (entryId: string) => {
    const hg = Number(manualHomeGoals);
    const ag = Number(manualAwayGoals);
    if (!Number.isInteger(hg) || !Number.isInteger(ag) || hg < 0 || ag < 0) return;

    try {
      const res = await fetch(`/api/super-match/history/${encodeURIComponent(entryId)}/settle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ homeGoals: hg, awayGoals: ag }),
      });
      const data = await res.json();
      if (res.ok && data?.ok) {
        if (Array.isArray(data.entries)) setHistory(data.entries);
        if (data.stats) setStats(data.stats);
        setSettlingId(null);
      }
    } catch {
      // non-fatal
    }
  };

  const handleDeleteHistory = async (entryId: string) => {
    try {
      const res = await fetch(`/api/super-match/history/${encodeURIComponent(entryId)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (res.ok && data?.ok) {
        if (Array.isArray(data.entries)) setHistory(data.entries);
        if (data.stats) setStats(data.stats);
      }
    } catch {
      // non-fatal
    }
  };

  const superMatch = result?.superMatch || null;

  const dutchingRows = useMemo(() => {
    if (!superMatch) return [];
    return computeDutchingStakesForBudget(superMatch.bestCluster.scores, totalStakeThb);
  }, [superMatch, totalStakeThb]);

  const totalAllocatedStake = useMemo(
    () => dutchingRows.reduce((sum, r) => sum + r.stakeThb, 0),
    [dutchingRows]
  );

  const selectedScoreSet = useMemo(() => {
    if (!superMatch) return new Set<string>();
    return new Set(superMatch.bestCluster.scores.map((s) => s.score));
  }, [superMatch]);

  const matrixLookup = useMemo(() => {
    const map = new Map<string, { probPct: number; marketOdds: number }>();
    if (!superMatch) return map;
    for (const cell of superMatch.scoreMatrix) {
      map.set(cell.score, { probPct: cell.probPct, marketOdds: cell.marketOdds });
    }
    return map;
  }, [superMatch]);

  const filteredHistory = useMemo(() => {
    if (historyFilter === 'ALL') return history;
    return history.filter((h) => h.status === historyFilter);
  }, [history, historyFilter]);

  const safeSources = useMemo(
    () => (result?.sources || []).filter((s) => s?.url && isSafeHttpUrl(s.url)),
    [result]
  );

  return (
    <div className="space-y-8 pb-16">
      {/* Section 1: Today's Super Match CS Command Header */}
      <section id="today" className="space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 pb-6 border-b border-slate-800/80">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span>Correct Score Value &amp; Dutching</span>
              <span aria-hidden="true">·</span>
              <span>Poisson + Dixon-Coles (0-0 ถึง 4-4)</span>
              <span aria-hidden="true">·</span>
              <span>คัดเน้นวันละ 1 คู่ที่ดีที่สุด</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white [text-wrap:balance]">
              Super Match CS ประจำวัน
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              ดึงโปรแกรมและราคาตลาดสด 5 ลีกหลักยุโรป + UCL จาก ESPN API เป็นแหล่งหลัก พร้อมเสริมราคาด้วย Gemini Search เพื่อคัดเฉพาะคู่เดียวที่ผ่านเกณฑ์เหล็กทั้ง 3 ข้อ
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              onClick={handleScanNow}
              disabled={scanning}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-slate-950 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {scanning ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Search className="w-4 h-4" />
              )}
              <span>{scanning ? 'กำลังค้นหา Super Match CS...' : 'ค้นหา Super Match CS วันนี้'}</span>
            </button>

            <button
              onClick={handleSendTelegram}
              disabled={sendingTelegram || scanning}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 disabled:opacity-50 text-slate-100 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4 text-sky-400" />
              <span>{sendingTelegram ? 'กำลังส่ง...' : 'ส่ง Super Match เข้า Telegram'}</span>
            </button>
          </div>
        </div>

        {/* Inline Feedback Banner */}
        {statusMessage && (
          <div
            role="status"
            className={`rounded-lg px-4 py-3 text-sm border flex items-center justify-between gap-3 ${
              statusMessage.type === 'success'
                ? 'bg-emerald-950/40 border-emerald-800/70 text-emerald-200'
                : statusMessage.type === 'error'
                ? 'bg-rose-950/40 border-rose-800/70 text-rose-200'
                : 'bg-slate-900 border-slate-700 text-slate-200'
            }`}
          >
            <div className="flex items-center gap-2.5">
              {statusMessage.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : statusMessage.type === 'error' ? (
                <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
              ) : (
                <RefreshCw className="w-4 h-4 text-sky-400 shrink-0 animate-spin" />
              )}
              <span>{statusMessage.text}</span>
            </div>
            {statusMessage.type === 'error' && statusMessage.text.includes('Telegram') && (
              <button
                onClick={onOpenTelegramSettings}
                className="text-xs font-semibold text-amber-300 hover:text-amber-200 underline whitespace-nowrap cursor-pointer"
              >
                ตั้งค่า Telegram
              </button>
            )}
          </div>
        )}

        {/* Loading Skeleton */}
        {loadingInitial && (
          <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-8 space-y-4">
            <div className="h-5 w-48 bg-slate-800 rounded" />
            <div className="h-8 w-80 bg-slate-800 rounded" />
            <div className="grid grid-cols-3 gap-4 pt-4">
              <div className="h-16 bg-slate-800/70 rounded-lg" />
              <div className="h-16 bg-slate-800/70 rounded-lg" />
              <div className="h-16 bg-slate-800/70 rounded-lg" />
            </div>
          </div>
        )}

        {/* Empty State (First Visit Before Scan) */}
        {!loadingInitial && !result && (
          <div className="rounded-xl bg-slate-900/50 border border-slate-800 p-10 text-center space-y-4">
            <h2 className="text-lg font-semibold text-white">ยังไม่ได้ค้นหา Super Match CS ประจำวันนี้</h2>
            <p className="text-sm text-slate-400 max-w-lg mx-auto leading-relaxed">
              กดปุ่ม <strong className="text-slate-200">ค้นหา Super Match CS วันนี้</strong> เพื่อดึงโปรแกรมฟุตบอลลีกหลัก ({SUPER_MATCH_MAJOR_LEAGUES.join(', ')}) และคัดเลือกคู่เดียวที่ผ่านเกณฑ์เหล็กทั้ง 3 ข้ออัตโนมัติ
            </p>
            <div className="pt-1">
              <button
                onClick={handleScanNow}
                disabled={scanning}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-sm font-semibold transition-colors cursor-pointer"
              >
                <Search className="w-4 h-4" />
                <span>เริ่มค้นหา Super Match CS วันนี้</span>
              </button>
            </div>
          </div>
        )}

        {/* STATE 0: SEARCH UNAVAILABLE (0 Fixtures Returned — NOT a No Super Match decision) */}
        {!loadingInitial && result && result.status === 'SEARCH_UNAVAILABLE' && (
          <div className="rounded-xl bg-amber-950/30 border border-amber-700/70 p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-xs text-amber-300 font-medium">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>แจ้งเตือนแหล่งค้นหา (0 คู่ · 0 ลีกหลัก)</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{result.dateWindowThai || result.dateBangkok}</span>
                </div>
                <h2 className="text-lg sm:text-xl font-bold text-white leading-snug">
                  {result.headlineThai || SUPER_MATCH_ZERO_FIXTURES_MESSAGE}
                </h2>
                <p className="text-sm text-slate-300 leading-relaxed max-w-2xl">
                  ระบบได้ค้นหาครอบคลุมทั้งวันปัจจุบันและช่วงเช้ามืดวันถัดไป ({SUPER_MATCH_MAJOR_LEAGUES.join(', ')})
                  {result.retryAttempted ? ' พร้อมลองค้นหาซ้ำอัตโนมัติด้วยคำค้นหาที่กว้างขึ้นแล้ว 1 ครั้ง' : ''} แต่ยังไม่ได้รับข้อมูลโปรแกรมบอลจากแหล่งค้นหา จึงยังไม่ตัดสินเป็นสถานะ NO SUPER MATCH TODAY
                </p>
              </div>
              <div className="text-xs text-slate-400 font-mono tabular-nums shrink-0">
                อัปเดต {result.generatedAtThai}
              </div>
            </div>

            <div className="pt-1">
              <button
                onClick={handleScanNow}
                disabled={scanning}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-slate-950 text-sm font-semibold transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${scanning ? 'animate-spin' : ''}`} />
                <span>{scanning ? 'กำลังค้นหาใหม่...' : 'ค้นหาโปรแกรมบอลใหม่อีกครั้ง'}</span>
              </button>
            </div>
          </div>
        )}

        {/* STATE A: NO SUPER MATCH TODAY (Strict Bankroll Protection) */}
        {!loadingInitial && result && result.status === 'NO_SUPER_MATCH' && (
          <div className="rounded-xl bg-slate-900/70 border border-rose-900/70 p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-xs text-rose-300 font-medium">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>สถานะวันนี้: งดลงทุน (งบ 0 ฿)</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{result.dateBangkok}</span>
                </div>
                <h2 className="text-xl font-bold text-white">
                  🚫 NO SUPER MATCH TODAY (งดลงทุนเพื่อรักษาทุน)
                </h2>
                <p className="text-sm text-slate-300 leading-relaxed max-w-2xl">
                  สแกนโปรแกรมลีกหลักวันนี้ทั้งหมด{' '}
                  <span className="font-mono tabular-nums font-semibold text-white">
                    {result.scannedFixtureCount}
                  </span>{' '}
                  คู่ ({result.scannedLeagueCount} ลีก) แล้ว แต่ไม่มีคู่ใดผ่านเกณฑ์เหล็กครบทั้ง 3 ข้อ ระบบจึงแนะนำให้งดวางเดิมพันเพื่อรักษาทุน
                </p>
              </div>
              <div className="text-xs text-slate-400 font-mono tabular-nums shrink-0">
                อัปเดต {result.generatedAtThai}
              </div>
            </div>

            {result.closestRunnerUp && (
              <div className="pt-5 border-t border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                  <span>คู่ที่ใกล้เคียงเกณฑ์ที่สุด (ถูกตัดออก)</span>
                  <span>
                    {result.closestRunnerUp.fixture.league} · {result.closestRunnerUp.fixture.kickoffThai}
                  </span>
                </div>
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="text-base font-semibold text-white">
                      {result.closestRunnerUp.fixture.homeTeamThai || result.closestRunnerUp.fixture.homeTeam}{' '}
                      vs{' '}
                      {result.closestRunnerUp.fixture.awayTeamThai || result.closestRunnerUp.fixture.awayTeam}
                    </div>
                    <div className="text-xs text-slate-200 font-mono tabular-nums">
                      กลุ่มสกอร์ ({result.closestRunnerUp.bestCluster.scoreCount} สกอร์ · งบอ้างอิง 100 ฿):{' '}
                      <span className="text-amber-300 font-semibold">
                        {result.closestRunnerUp.bestCluster.scores.map((s) => s.score).join(', ')}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-slate-400">
                      {result.closestRunnerUp.bestCluster.scores.map((s) => (
                        <span key={s.score}>
                          {s.score} @{s.odds.toFixed(2)} ({s.probPct.toFixed(1)}%) → วาง {s.stakeFor100Thb} ฿
                        </span>
                      ))}
                    </div>
                    <div className="text-xs text-rose-300 pt-0.5">
                      ไม่ผ่านเกณฑ์: {result.closestRunnerUp.failReasonsThai.join(' · ')}
                    </div>
                  </div>
                  <div className="flex items-center gap-6 font-mono tabular-nums text-sm shrink-0">
                    <div>
                      <div className="text-[11px] text-slate-400 font-sans">Net Odds</div>
                      <div
                        className={
                          result.closestRunnerUp.bestCluster.passesNetOdds
                            ? 'font-semibold text-emerald-400'
                            : 'font-semibold text-rose-400'
                        }
                      >
                        {result.closestRunnerUp.bestCluster.netDutchingOdds.toFixed(2)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400 font-sans">Combined Prob</div>
                      <div
                        className={
                          result.closestRunnerUp.bestCluster.passesHitProb
                            ? 'font-semibold text-emerald-400'
                            : 'font-semibold text-rose-400'
                        }
                      >
                        {result.closestRunnerUp.bestCluster.combinedHitProbPct.toFixed(1)}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400 font-sans">EV</div>
                      <div
                        className={
                          result.closestRunnerUp.bestCluster.passesEv
                            ? 'font-semibold text-emerald-400'
                            : 'font-semibold text-rose-400'
                        }
                      >
                        {result.closestRunnerUp.bestCluster.evPct >= 0 ? '+' : ''}
                        {result.closestRunnerUp.bestCluster.evPct.toFixed(1)}%
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* STATE B: SUPER MATCH FOUND (1 Best Qualifying Match) */}
        {!loadingInitial && result && result.status === 'SUPER_MATCH_FOUND' && superMatch && (
          <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-6 space-y-6">
            {/* Match Top Row */}
            <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4 pb-5 border-b border-slate-800">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                  <span className="text-emerald-400 font-semibold">ผ่านเกณฑ์เหล็กครบ 3 ข้อ</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-200 font-medium">{superMatch.fixture.league}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{superMatch.fixture.kickoffThai}</span>
                </div>
                <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                  {superMatch.fixture.homeTeamThai || superMatch.fixture.homeTeam}
                  <span className="mx-2.5 text-slate-500 font-normal text-base">vs</span>
                  {superMatch.fixture.awayTeamThai || superMatch.fixture.awayTeam}
                </h2>
                {(superMatch.fixture.homeTeamThai || superMatch.fixture.awayTeamThai) && (
                  <div className="text-xs text-slate-400">
                    {superMatch.fixture.homeTeam} vs {superMatch.fixture.awayTeam}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-6 text-xs font-mono tabular-nums">
                <div>
                  <div className="text-slate-400 font-sans">1X2 Market</div>
                  <div className="text-slate-100 font-semibold mt-0.5">
                    {superMatch.fixture.homeOdds.toFixed(2)} / {superMatch.fixture.drawOdds.toFixed(2)} /{' '}
                    {superMatch.fixture.awayOdds.toFixed(2)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400 font-sans">O/U 2.5</div>
                  <div className="text-slate-100 font-semibold mt-0.5">
                    {superMatch.fixture.over25Odds.toFixed(2)} / {superMatch.fixture.under25Odds.toFixed(2)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400 font-sans">Model xG (λ)</div>
                  <div className="text-sky-300 font-semibold mt-0.5">
                    {superMatch.adjustedLambdaHome.toFixed(2)} — {superMatch.adjustedLambdaAway.toFixed(2)}
                  </div>
                </div>
              </div>
            </div>

            {/* 3 Iron Rules KPI Row */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pb-5 border-b border-slate-800">
              <div className="space-y-1">
                <div className="text-xs text-slate-400">
                  Net Dutching Odds (≥ {SUPER_MATCH_IRON_RULES.MIN_NET_DUTCHING_ODDS.toFixed(2)})
                </div>
                <div className="text-2xl font-bold font-mono tabular-nums text-amber-300">
                  {superMatch.bestCluster.netDutchingOdds.toFixed(2)}
                </div>
                <div className="text-xs text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>ผ่านเกณฑ์ข้อ 1</span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-xs text-slate-400">
                  Combined Prob (≥ {SUPER_MATCH_IRON_RULES.MIN_COMBINED_HIT_PROB_PCT.toFixed(1)}%)
                </div>
                <div className="text-2xl font-bold font-mono tabular-nums text-sky-300">
                  {superMatch.bestCluster.combinedHitProbPct.toFixed(1)}%
                </div>
                <div className="text-xs text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>ผ่านเกณฑ์ข้อ 2</span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-xs text-slate-400">
                  Expected Value (≥ +{SUPER_MATCH_IRON_RULES.MIN_EV_PCT.toFixed(1)}%)
                </div>
                <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400">
                  +{superMatch.bestCluster.evPct.toFixed(1)}%
                </div>
                <div className="text-xs text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>ผ่านเกณฑ์ข้อ 3</span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-xs text-slate-400">กลุ่มสกอร์ที่คัดเลือก</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-white">
                  {superMatch.bestCluster.scores.map((s) => s.score).join(', ')}
                </div>
                <div className="text-xs text-slate-400">
                  อันดับ 1 จาก {result.scannedFixtureCount} คู่ลีกหลัก
                </div>
              </div>
            </div>

            {/* Auto-Dutching Stake Table (Default 100 THB) */}
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-white">
                    ตารางแบ่งเงินวางเดิมพัน Auto-Dutching ({superMatch.bestCluster.scoreCount} สกอร์)
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    คำนวณสัดส่วนเงินวางเดิมพันให้อัตราผลตอบแทนเท่ากันไม่ว่าจะออกสกอร์ใดในกลุ่มที่คัดเลือก
                  </p>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs text-slate-400 mr-1">งบรวม:</span>
                  {STAKE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      onClick={() => setTotalStakeThb(preset)}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-mono tabular-nums font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        totalStakeThb === preset
                          ? 'bg-amber-400 text-slate-950 font-semibold'
                          : 'bg-slate-800/80 text-slate-300 hover:text-white'
                      }`}
                    >
                      {preset.toLocaleString()} ฿
                    </button>
                  ))}
                  <input
                    type="number"
                    min={10}
                    step={10}
                    value={totalStakeThb}
                    onChange={(e) => setTotalStakeThb(Math.max(10, Number(e.target.value) || 100))}
                    aria-label="งบวางเดิมพันรวม (บาท)"
                    className="w-24 px-2.5 py-1.5 rounded-md bg-slate-950 border border-slate-700 text-xs font-mono tabular-nums font-semibold text-white text-right focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-800 rounded-lg">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-950/80 text-xs text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">สกอร์ (Correct Score)</th>
                      <th className="py-2.5 px-4 font-medium text-right">โอกาสเกิด</th>
                      <th className="py-2.5 px-4 font-medium text-right">ค่าน้ำ</th>
                      <th className="py-2.5 px-4 font-medium text-right">สัดส่วนทุน</th>
                      <th className="py-2.5 px-4 font-medium text-right">เงินวางเดิมพัน</th>
                      <th className="py-2.5 px-4 font-medium text-right">รับคืนถ้าเข้า</th>
                      <th className="py-2.5 px-4 font-medium text-right">กำไรสุทธิ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 font-mono tabular-nums">
                    {dutchingRows.map((row) => (
                      <tr key={row.score} className="hover:bg-slate-800/30 transition-colors">
                        <td className="py-3 px-4 font-bold text-white text-base">{row.score}</td>
                        <td className="py-3 px-4 text-right text-sky-300">{row.probPct.toFixed(1)}%</td>
                        <td className="py-3 px-4 text-right text-amber-300 font-semibold">
                          @{row.odds.toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-right text-slate-300">
                          {row.stakeSharePct.toFixed(1)}%
                        </td>
                        <td className="py-3 px-4 text-right text-white font-bold">
                          {row.stakeThb.toLocaleString()} ฿
                        </td>
                        <td className="py-3 px-4 text-right text-emerald-300 font-semibold">
                          {row.payoutThb.toFixed(0)} ฿
                        </td>
                        <td className="py-3 px-4 text-right text-emerald-400 font-semibold">
                          +{row.netProfitThb.toFixed(0)} ฿
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-950/60 border-t border-slate-800 font-mono tabular-nums text-xs">
                    <tr>
                      <td className="py-2.5 px-4 font-sans font-semibold text-slate-300">รวมทั้งหมด</td>
                      <td className="py-2.5 px-4 text-right font-semibold text-sky-300">
                        {superMatch.bestCluster.combinedHitProbPct.toFixed(1)}%
                      </td>
                      <td className="py-2.5 px-4 text-right font-semibold text-amber-300">
                        Net @{superMatch.bestCluster.netDutchingOdds.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-4 text-right text-slate-300">100.0%</td>
                      <td className="py-2.5 px-4 text-right font-bold text-white">
                        {totalAllocatedStake.toLocaleString()} ฿
                      </td>
                      <td className="py-2.5 px-4 text-right font-semibold text-emerald-300" colSpan={2}>
                        คาดหวัง EV +{superMatch.bestCluster.evPct.toFixed(1)}%
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Latest Team News & Expandable 5x5 Matrix */}
            {superMatch.fixture.newsSummaryThai && (
              <div className="pt-4 border-t border-slate-800 text-sm">
                <span className="text-xs font-semibold text-sky-300">ข่าวความพร้อมล่าสุด: </span>
                <span className="text-slate-300">{superMatch.fixture.newsSummaryThai}</span>
              </div>
            )}

            <div className="pt-4 border-t border-slate-800">
              <button
                onClick={() => setShowMatrix((v) => !v)}
                className="flex items-center justify-between w-full text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
              >
                <span>ดูเมทริกซ์ความน่าจะเป็น 0-0 ถึง 4-4 (Poisson + Dixon-Coles)</span>
                {showMatrix ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>

              {showMatrix && (
                <div className="overflow-x-auto mt-3">
                  <table className="w-full text-center border-separate border-spacing-1 text-xs font-mono tabular-nums">
                    <thead>
                      <tr className="text-slate-400">
                        <th className="p-1.5 font-sans font-medium">เหย้า \ เยือน</th>
                        {[0, 1, 2, 3, 4].map((a) => (
                          <th key={a} className="p-1.5 font-medium">
                            {a}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {[0, 1, 2, 3, 4].map((h) => (
                        <tr key={h}>
                          <td className="p-1.5 text-slate-400 font-semibold">{h}</td>
                          {[0, 1, 2, 3, 4].map((a) => {
                            const key = `${h}-${a}`;
                            const cell = matrixLookup.get(key);
                            const isPicked = selectedScoreSet.has(key);
                            return (
                              <td
                                key={key}
                                className={`p-2 rounded border ${
                                  isPicked
                                    ? 'bg-amber-400/20 border-amber-400 text-amber-200 font-bold'
                                    : 'bg-slate-950/70 border-slate-800/80 text-slate-400'
                                }`}
                              >
                                <div>{cell ? `${cell.probPct.toFixed(1)}%` : '-'}</div>
                                {cell && (
                                  <div className="text-[10px] text-slate-500">@{cell.marketOdds.toFixed(1)}</div>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Scanned Major League Matches Diagnostic List */}
        {result && result.allEvaluated.length > 0 && (
          <div className="border-t border-slate-800/80 pt-4">
            <button
              onClick={() => setShowAllMatches((v) => !v)}
              className="flex items-center justify-between w-full text-xs font-medium text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              <span>
                ดูรายการลีกหลักที่สแกนทั้งหมดวันนี้ ({result.allEvaluated.length} คู่ · ผ่านกฎเหล็ก {result.qualifiedCount} คู่)
              </span>
              {showAllMatches ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {showAllMatches && (
              <div className="mt-3 overflow-x-auto border border-slate-800 rounded-lg">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-950/80 text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">คู่แข่งขัน</th>
                      <th className="py-2.5 px-3 font-medium">กลุ่มสกอร์ดีสุด</th>
                      <th className="py-2.5 px-3 font-medium text-right">Net Odds</th>
                      <th className="py-2.5 px-3 font-medium text-right">Prob</th>
                      <th className="py-2.5 px-3 font-medium text-right">EV</th>
                      <th className="py-2.5 px-3 font-medium">ผลการคัดกรอง</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {result.allEvaluated.map((item: SuperMatchCandidateAnalysis) => {
                      const isWinner = result.superMatch?.fixture.id === item.fixture.id;
                      return (
                        <tr key={item.fixture.id} className="hover:bg-slate-900/50">
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-white">
                              {item.fixture.homeTeamThai || item.fixture.homeTeam} vs{' '}
                              {item.fixture.awayTeamThai || item.fixture.awayTeam}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {item.fixture.league} · {item.fixture.kickoffThai}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-200">
                            {item.bestCluster.scores.map((s) => s.score).join(', ')}
                          </td>
                          <td
                            className={`py-2.5 px-3 font-mono tabular-nums text-right ${
                              item.bestCluster.passesNetOdds ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {item.bestCluster.netDutchingOdds.toFixed(2)}
                          </td>
                          <td
                            className={`py-2.5 px-3 font-mono tabular-nums text-right ${
                              item.bestCluster.passesHitProb ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {item.bestCluster.combinedHitProbPct.toFixed(1)}%
                          </td>
                          <td
                            className={`py-2.5 px-3 font-mono tabular-nums text-right ${
                              item.bestCluster.passesEv ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {item.bestCluster.evPct >= 0 ? '+' : ''}
                            {item.bestCluster.evPct.toFixed(1)}%
                          </td>
                          <td className="py-2.5 px-3 text-[11px]">
                            {isWinner ? (
                              <span className="text-amber-300 font-semibold">คัดเลือกอันดับ 1</span>
                            ) : item.passesAllIronRules ? (
                              <span className="text-emerald-400">ผ่านเกณฑ์ (อันดับรอง)</span>
                            ) : (
                              <span className="text-slate-400">{item.failReasonsThai.join(' · ')}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Grounded Citation Links */}
        {safeSources.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-400 pt-1">
            <span>แหล่งข้อมูลอ้างอิง:</span>
            {safeSources.map((src) => (
              <a
                key={src.url}
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 underline-offset-2 hover:underline"
              >
                <span className="max-w-[220px] truncate">{src.title || src.url}</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            ))}
          </div>
        )}
      </section>

      {/* Section 2: Super Match CS Win/Loss History & ROI */}
      <section id="history" className="space-y-5 pt-6 border-t border-slate-800/90">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl font-bold text-white tracking-tight">
              สถิติย้อนหลัง Super Match CS (Win/Loss &amp; ROI)
            </h2>
            <p className="text-xs text-slate-400">
              บันทึกเฉพาะคู่ที่ผ่านกฎเหล็กทั้ง 3 ข้อและคำนวณกำไร/ขาดทุนตามแผน Auto-Dutching หน่วยละ 100 ฿
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg">
              {(['ALL', 'WON', 'LOST', 'PENDING'] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setHistoryFilter(tab)}
                  className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    historyFilter === tab
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab === 'ALL'
                    ? 'ทั้งหมด'
                    : tab === 'WON'
                    ? 'ชนะ'
                    : tab === 'LOST'
                    ? 'แพ้'
                    : 'รอผล'}
                </button>
              ))}
            </div>

            <button
              onClick={handleCheckResults}
              disabled={checkingResults}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-emerald-400 ${checkingResults ? 'animate-spin' : ''}`} />
              <span>{checkingResults ? 'กำลังตรวจผล...' : 'ตรวจผลบอลอัตโนมัติ'}</span>
            </button>
          </div>
        </div>

        {/* 4-Column ROI KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 py-4 px-5 rounded-xl bg-slate-900/60 border border-slate-800">
          <div className="space-y-0.5">
            <div className="text-xs text-slate-400">Win Rate</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-white">
              {stats.winRatePct.toFixed(1)}%
            </div>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              {stats.wins} ชนะ · {stats.losses} แพ้ · {stats.pendingCount} รอผล
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-xs text-slate-400">กำไรสุทธิสะสม (หน่วย 100 ฿)</div>
            <div
              className={`text-2xl font-bold font-mono tabular-nums ${
                stats.netProfitThb > 0
                  ? 'text-emerald-400'
                  : stats.netProfitThb < 0
                  ? 'text-rose-400'
                  : 'text-slate-200'
              }`}
            >
              {stats.netProfitThb >= 0 ? '+' : ''}
              {stats.netProfitThb.toFixed(0)} ฿
            </div>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              ลงทุน {stats.totalStakedThb.toLocaleString()} ฿ → รับคืน {stats.totalReturnThb.toFixed(0)} ฿
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-xs text-slate-400">ROI (Return on Investment)</div>
            <div
              className={`text-2xl font-bold font-mono tabular-nums ${
                stats.roiPct > 0
                  ? 'text-emerald-400'
                  : stats.roiPct < 0
                  ? 'text-rose-400'
                  : 'text-slate-200'
              }`}
            >
              {stats.roiPct >= 0 ? '+' : ''}
              {stats.roiPct.toFixed(1)}%
            </div>
            <div className="text-xs text-slate-500">เฉพาะคู่ที่จบ 90 นาทีแล้ว</div>
          </div>

          <div className="space-y-0.5">
            <div className="text-xs text-slate-400">ค่าเฉลี่ยคู่ที่คัดผ่าน</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-amber-300">
              @{stats.avgNetOdds.toFixed(2)}
            </div>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              EV เฉลี่ย +{stats.avgEvPct.toFixed(1)}% ({stats.totalPicks} คู่)
            </div>
          </div>
        </div>

        {/* History Table */}
        {filteredHistory.length === 0 ? (
          <div className="rounded-xl bg-slate-900/40 border border-slate-800 p-8 text-center text-sm text-slate-400">
            {history.length === 0
              ? 'ยังไม่มีประวัติ Super Match CS ที่บันทึกไว้ — เมื่อระบบพบคู่ที่ผ่านกฎเหล็กทั้ง 3 ข้อ รายการจะถูกเก็บสถิติ Win/Loss และ ROI ที่นี่โดยอัตโนมัติ'
              : 'ไม่มีรายการในสถานะที่เลือก'}
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-800 rounded-xl">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950/80 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-3 px-4 font-medium">วันที่</th>
                  <th className="py-3 px-4 font-medium">คู่แข่งขัน</th>
                  <th className="py-3 px-4 font-medium">สกอร์ Dutching</th>
                  <th className="py-3 px-4 font-medium text-right">Net Odds</th>
                  <th className="py-3 px-4 font-medium text-right">ผลจริง 90 น.</th>
                  <th className="py-3 px-4 font-medium">สถานะ</th>
                  <th className="py-3 px-4 font-medium text-right">กำไร/ขาดทุน</th>
                  <th className="py-3 px-4 font-medium text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filteredHistory.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-900/50">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {item.dateBangkok}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-white">
                        {item.homeTeamThai || item.homeTeam} vs {item.awayTeamThai || item.awayTeam}
                      </div>
                      <div className="text-[11px] text-slate-500">{item.league}</div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-200 whitespace-nowrap">
                      {item.scores.map((s) => s.score).join(' / ')}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-amber-300">
                      @{item.netDutchingOdds.toFixed(2)}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-white">
                      {settlingId === item.id ? (
                        <div className="inline-flex items-center gap-1">
                          <input
                            type="number"
                            min={0}
                            max={15}
                            value={manualHomeGoals}
                            onChange={(e) => setManualHomeGoals(e.target.value)}
                            className="w-10 px-1 py-0.5 rounded bg-slate-950 border border-slate-700 text-center text-white"
                          />
                          <span>-</span>
                          <input
                            type="number"
                            min={0}
                            max={15}
                            value={manualAwayGoals}
                            onChange={(e) => setManualAwayGoals(e.target.value)}
                            className="w-10 px-1 py-0.5 rounded bg-slate-950 border border-slate-700 text-center text-white"
                          />
                          <button
                            onClick={() => handleManualSettle(item.id)}
                            className="p-1 rounded bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
                            title="บันทึกผล"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        item.actualScore || '—'
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-medium">
                      {item.status === 'WON' ? (
                        <span className="text-emerald-400">ชนะ ({item.matchedScore})</span>
                      ) : item.status === 'LOST' ? (
                        <span className="text-rose-400">แพ้</span>
                      ) : (
                        <span className="text-slate-400">รอผลแข่งขัน</span>
                      )}
                    </td>
                    <td
                      className={`py-3 px-4 font-mono tabular-nums text-right font-semibold whitespace-nowrap ${
                        item.status === 'WON'
                          ? 'text-emerald-400'
                          : item.status === 'LOST'
                          ? 'text-rose-400'
                          : 'text-slate-500'
                      }`}
                    >
                      {item.status === 'PENDING'
                        ? '—'
                        : `${item.netProfitThb >= 0 ? '+' : ''}${item.netProfitThb.toFixed(0)} ฿`}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {item.status === 'PENDING' && settlingId !== item.id && (
                          <button
                            onClick={() => {
                              setSettlingId(item.id);
                              setManualHomeGoals('1');
                              setManualAwayGoals('0');
                            }}
                            className="text-sky-400 hover:text-sky-300 underline cursor-pointer"
                          >
                            ใส่ผล
                          </button>
                        )}
                        <button
                          onClick={() => handleDeleteHistory(item.id)}
                          className="text-slate-500 hover:text-rose-400 transition-colors cursor-pointer"
                          title="ลบรายการ"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Section 3: Strict 3 Iron Rules Reference Footer */}
      <section id="rules" className="pt-6 border-t border-slate-800/80 grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
        <div className="space-y-1">
          <div className="font-semibold text-white">01. กฎเหล็ก 3 ข้อของ Super Match CS</div>
          <p className="text-slate-400 leading-relaxed">
            ทุกคู่ต้องผ่าน Net Dutching Odds ≥ {SUPER_MATCH_IRON_RULES.MIN_NET_DUTCHING_ODDS.toFixed(2)}, Combined Prob ≥{' '}
            {SUPER_MATCH_IRON_RULES.MIN_COMBINED_HIT_PROB_PCT.toFixed(1)}% และ EV ≥ +
            {SUPER_MATCH_IRON_RULES.MIN_EV_PCT.toFixed(1)}% เท่านั้น มิฉะนั้นระบบจะสั่งงดลงทุนทันที
          </p>
        </div>
        <div className="space-y-1">
          <div className="font-semibold text-white">02. โฟกัส 6 ลีกหลักยุโรป</div>
          <p className="text-slate-400 leading-relaxed">
            คัดกรองเฉพาะ {SUPER_MATCH_MAJOR_LEAGUES.join(', ')} เพื่อความแม่นยำของราคาตลาดและข่าวความพร้อมทีม
          </p>
        </div>
        <div className="space-y-1">
          <div className="font-semibold text-white">03. แจ้งเตือนและตรวจผลอัตโนมัติ</div>
          <p className="text-slate-400 leading-relaxed">
            Cron Job สแกนและส่ง Telegram ทุกวันเวลา 16:00 น. และตรวจผลบอลย้อนหลังเวลา 08:00 น. หรือเรียกผ่านคำสั่ง /supermatch, /check, /stats
          </p>
        </div>
      </section>
    </div>
  );
};
