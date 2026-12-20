import React, { useEffect, useState } from 'react';
import { X, CheckCircle2, AlertCircle, RefreshCw, Send, Link2, Unlink } from 'lucide-react';
import { soundManager } from '../utils/audio';

interface TelegramChatInfo {
  chatId: string;
  title: string;
  type: 'group' | 'supergroup' | 'channel' | 'private';
}

interface TelegramConfig {
  enabled: boolean;
  botToken: string;
  chatId: string;
  notifyTime: string;
  verifiedBotName?: string;
  verifiedBotUsername?: string;
  detectedChats?: TelegramChatInfo[];
}

interface WebhookStatus {
  ok: boolean;
  configured: boolean;
  connected: boolean;
  webhookUrl: string;
  expectedWebhookUrl?: string;
  pendingUpdateCount: number;
  lastErrorMessage?: string;
}

interface TelegramNotificationModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const TelegramNotificationModal: React.FC<TelegramNotificationModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [config, setConfig] = useState<TelegramConfig>({
    enabled: true,
    botToken: '',
    chatId: '',
    notifyTime: '16:00',
    detectedChats: [],
  });
  const [webhookStatus, setWebhookStatus] = useState<WebhookStatus | null>(null);
  const [webhookDomain, setWebhookDomain] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.origin : ''
  );
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [settingWebhook, setSettingWebhook] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const loadStatus = async () => {
    try {
      const [cfgRes, whRes] = await Promise.all([
        fetch('/api/telegram/config'),
        fetch('/api/telegram/webhook/status'),
      ]);
      if (cfgRes.ok) {
        const cfg = await cfgRes.json();
        setConfig((prev) => ({ ...prev, ...cfg }));
      }
      if (whRes.ok) {
        const wh = await whRes.json();
        setWebhookStatus(wh);
      }
    } catch {
      // non-fatal
    }
  };

  useEffect(() => {
    if (isOpen) {
      setFeedback(null);
      loadStatus();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = async () => {
    soundManager.playTap();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/telegram/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'บันทึกการตั้งค่าไม่สำเร็จ');
      if (data.config) setConfig((prev) => ({ ...prev, ...data.config }));
      setFeedback({
        ok: Boolean(data.tokenValid !== false),
        text: data.verificationError
          ? `บันทึกแล้ว แต่ Bot Token ไม่ถูกต้อง: ${data.verificationError}`
          : 'บันทึกการตั้งค่า Telegram Bot สำหรับ Super Match CS เรียบร้อยแล้ว',
      });
    } catch (err: any) {
      setFeedback({ ok: false, text: err?.message || 'บันทึกการตั้งค่าไม่สำเร็จ' });
    } finally {
      setSaving(false);
    }
  };

  const handleDetectChats = async () => {
    soundManager.playTap();
    setDetecting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/telegram/detect-chats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botToken: config.botToken }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'สแกนหากลุ่มไม่สำเร็จ');
      setConfig((prev) => ({
        ...prev,
        detectedChats: data.chats || [],
        chatId: data.selectedChatId || prev.chatId,
      }));
      setFeedback({
        ok: true,
        text: `พบห้องแชททั้งหมด ${(data.chats || []).length} ห้อง`,
      });
    } catch (err: any) {
      setFeedback({ ok: false, text: err?.message || 'สแกนหากลุ่มไม่สำเร็จ' });
    } finally {
      setDetecting(false);
    }
  };

  const handleTestSend = async () => {
    soundManager.playTap();
    setTesting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/telegram/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botToken: config.botToken, chatId: config.chatId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'ส่งข้อความทดสอบไม่สำเร็จ');
      if (data.chatId) setConfig((prev) => ({ ...prev, chatId: data.chatId }));
      setFeedback({ ok: true, text: data.message || 'ส่งข้อความทดสอบสำเร็จ!' });
    } catch (err: any) {
      setFeedback({ ok: false, text: err?.message || 'ส่งข้อความทดสอบไม่สำเร็จ' });
    } finally {
      setTesting(false);
    }
  };

  const handleConnectWebhook = async () => {
    soundManager.playTap();
    setSettingWebhook(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/telegram/webhook/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botToken: config.botToken,
          baseUrl: webhookDomain,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) throw new Error(data?.message || 'เชื่อมต่อ Webhook ไม่สำเร็จ');
      setFeedback({ ok: true, text: data.message });
      await loadStatus();
    } catch (err: any) {
      setFeedback({ ok: false, text: err?.message || 'เชื่อมต่อ Webhook ไม่สำเร็จ' });
    } finally {
      setSettingWebhook(false);
    }
  };

  const handleDeleteWebhook = async () => {
    soundManager.playTap();
    setSettingWebhook(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/telegram/webhook/delete', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data?.ok) throw new Error(data?.message || 'ยกเลิก Webhook ไม่สำเร็จ');
      setFeedback({ ok: true, text: data.message });
      await loadStatus();
    } catch (err: any) {
      setFeedback({ ok: false, text: err?.message || 'ยกเลิก Webhook ไม่สำเร็จ' });
    } finally {
      setSettingWebhook(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl bg-[#0f172a] border border-slate-800 p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-800">
          <div>
            <h2 className="text-lg font-bold text-white">ตั้งค่า Telegram Bot (Super Match CS)</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              รับการแจ้งเตือน Super Match CS วันละ 1 คู่ และสั่งงานผ่านคำสั่ง /supermatch, /check, /stats
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {feedback && (
          <div
            className={`rounded-lg px-3.5 py-2.5 text-xs border flex items-center gap-2 ${
              feedback.ok
                ? 'bg-emerald-950/40 border-emerald-800 text-emerald-200'
                : 'bg-rose-950/40 border-rose-800 text-rose-200'
            }`}
          >
            {feedback.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Bot Token & Chat ID */}
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300">
              Telegram Bot Token (จาก @BotFather)
            </label>
            <input
              type="password"
              value={config.botToken}
              onChange={(e) => setConfig({ ...config, botToken: e.target.value })}
              placeholder="123456789:ABCdefGHIjklMNO..."
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono text-white focus:outline-none focus:border-amber-400"
            />
            {config.verifiedBotUsername && (
              <div className="text-[11px] text-emerald-400">
                ยืนยันบอทแล้ว: {config.verifiedBotName} (@{config.verifiedBotUsername})
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-medium text-slate-300">
                Telegram Group / Channel Chat ID
              </label>
              <button
                onClick={handleDetectChats}
                disabled={detecting || !config.botToken}
                className="text-xs text-sky-400 hover:text-sky-300 disabled:opacity-50 cursor-pointer"
              >
                {detecting ? 'กำลังสแกน...' : 'สแกนหากลุ่มอัตโนมัติ'}
              </button>
            </div>
            <input
              type="text"
              value={config.chatId}
              onChange={(e) => setConfig({ ...config, chatId: e.target.value })}
              placeholder="-1001234567890"
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono text-white focus:outline-none focus:border-amber-400"
            />
            {config.detectedChats && config.detectedChats.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {config.detectedChats.map((c) => (
                  <button
                    key={c.chatId}
                    onClick={() => setConfig({ ...config, chatId: c.chatId })}
                    className={`px-2.5 py-1 rounded text-[11px] border cursor-pointer ${
                      config.chatId === c.chatId
                        ? 'bg-amber-400/20 border-amber-400 text-amber-200'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                    }`}
                  >
                    {c.title} ({c.chatId})
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-slate-950 text-xs font-semibold cursor-pointer"
            >
              {saving ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่า'}
            </button>
            <button
              onClick={handleTestSend}
              disabled={testing || !config.botToken || !config.chatId}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-100 text-xs font-medium cursor-pointer"
            >
              <Send className="w-3.5 h-3.5 text-sky-400" />
              <span>{testing ? 'กำลังส่ง...' : 'ทดสอบส่งเข้ากลุ่ม'}</span>
            </button>
          </div>
        </div>

        {/* Two-Way Webhook Section */}
        <div className="pt-5 border-t border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Two-Way Telegram Webhook</h3>
            <span
              className={`text-xs font-medium ${
                webhookStatus?.connected ? 'text-emerald-400' : 'text-slate-400'
              }`}
            >
              {webhookStatus?.connected ? 'เชื่อมต่ออยู่' : 'ยังไม่เชื่อมต่อ'}
            </span>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs text-slate-400">
              โดเมน HTTPS ของแอป (สำหรับรับคำสั่ง /supermatch, /latest, /check, /stats)
            </label>
            <input
              type="url"
              value={webhookDomain}
              onChange={(e) => setWebhookDomain(e.target.value)}
              placeholder="https://your-app.vercel.app"
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono text-white focus:outline-none focus:border-amber-400"
            />
            {webhookStatus?.webhookUrl && (
              <div className="text-[11px] font-mono text-slate-400 truncate">
                Webhook ปัจจุบัน: {webhookStatus.webhookUrl}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleConnectWebhook}
              disabled={settingWebhook || !config.botToken}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
            >
              {settingWebhook ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
              <span>เชื่อมต่อ Webhook</span>
            </button>

            {webhookStatus?.configured && (
              <button
                onClick={handleDeleteWebhook}
                disabled={settingWebhook}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-medium cursor-pointer"
              >
                <Unlink className="w-3.5 h-3.5" />
                <span>ยกเลิก Webhook</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
