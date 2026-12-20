/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { AutoSuperMatchCsView } from './views/AutoSuperMatchCsView';
import { TelegramNotificationModal } from './components/TelegramNotificationModal';
import { soundManager } from './utils/audio';

export default function App() {
  const [isTelegramModalOpen, setIsTelegramModalOpen] = useState<boolean>(false);

  return (
    <div className="min-h-screen bg-[#0b0f19] text-slate-100">
      {/* Clean 3-Zone Top Bar (Brand Wordmark — Text Nav Links — Single Primary Action) */}
      <header className="sticky top-0 z-30 bg-[#0b0f19]/95 backdrop-blur border-b border-slate-800/80">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <a
            href="#today"
            className="text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            ScorePulse CS
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400">
            <a
              href="#today"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Super Match วันนี้
            </a>
            <a
              href="#history"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              สถิติย้อนหลัง &amp; ROI
            </a>
            <a
              href="#rules"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              กฎเหล็ก 3 ข้อ
            </a>
          </nav>

          <button
            onClick={() => {
              soundManager.playTap();
              setIsTelegramModalOpen(true);
            }}
            className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            ตั้งค่า Telegram
          </button>
        </div>
      </header>

      {/* Main Super Match CS Dashboard */}
      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-8">
        <AutoSuperMatchCsView onOpenTelegramSettings={() => setIsTelegramModalOpen(true)} />
      </main>

      {/* Dedicated Telegram Bot & Webhook Setup Modal */}
      <TelegramNotificationModal
        isOpen={isTelegramModalOpen}
        onClose={() => setIsTelegramModalOpen(false)}
      />
    </div>
  );
}
