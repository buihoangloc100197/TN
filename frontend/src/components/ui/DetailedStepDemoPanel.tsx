'use client';

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CheckCircle2,
  Download,
  FileText,
  Film,
  Languages,
  Mic,
  ScanLine,
  Sliders,
  Volume2,
} from 'lucide-react';

export interface DetailedStepDemoPanelProps {
  activeStepIndex: number;
}

const DEMO_TYPEWRITER_WORDS = [
  'Vượt',
  'qua',
  'cơn',
  'gió,',
  'ký',
  'ức',
  'cổ',
  'xưa',
  'đang',
  'vươn',
  'cao',
  'lên',
  'bầu',
  'trời.',
];

/**
 * Interactive step-by-step live UI demo simulator showing exact artifacts,
 * waveforms, OCR boxes, bilingual diffs, Praat F0 pitch curves, and Typewriter-Pop
 * subtitle rendering for each of the 5 ZOREN processing stages.
 */
export function DetailedStepDemoPanel({ activeStepIndex }: DetailedStepDemoPanelProps) {
  const [voiceSubOn, setVoiceSubOn] = useState(true);
  const [typewriterIdx, setTypewriterIdx] = useState(0);

  useEffect(() => {
    if (activeStepIndex !== 4) return;
    setTypewriterIdx(1);
    const id = window.setInterval(() => {
      setTypewriterIdx((prev) => (prev >= DEMO_TYPEWRITER_WORDS.length ? 1 : prev + 1));
    }, 320);
    return () => window.clearInterval(id);
  }, [activeStepIndex]);

  return (
    <div className="rounded-3xl bg-[#091024]/95 border border-cyan-400/25 p-5 sm:p-6 shadow-[0_24px_65px_-22px_rgba(34,211,238,0.18)]">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 mb-4 border-b border-white/[0.08]">
        <div className="flex items-center gap-2.5">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
          <span className="text-xs sm:text-sm font-bold text-white">
            Giao diện Demo Mẫu Thực Tế — Bước 0{activeStepIndex + 1} / 05
          </span>
        </div>
        <span className="text-[11px] font-mono text-cyan-300 bg-cyan-500/10 border border-cyan-400/25 px-3 py-1 rounded-full">
          Mô phỏng Dữ liệu Pipeline ZOREN
        </span>
      </div>

      <AnimatePresence mode="wait">
        {/* =============================================================== */}
        {/* DEMO BƯỚC 01: QUÉT KHUNG HÌNH OCR & PHÂN TÍCH NGÔN NGỮ          */}
        {/* =============================================================== */}
        {activeStepIndex === 0 && (
          <motion.div
            key="demo-01"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.25 }}
            className="grid grid-cols-1 lg:grid-cols-12 gap-5"
          >
            <div className="lg:col-span-7 rounded-2xl bg-[#050914] border border-cyan-400/30 p-4 space-y-3 relative overflow-hidden">
              <div className="flex items-center justify-between text-[11px] font-mono text-cyan-300">
                <span className="inline-flex items-center gap-1.5">
                  <ScanLine className="w-3.5 h-3.5" />
                  ROI SUBTITLE SCANNER (PP-OCRv6)
                </span>
                <span>24 FPS • 1920×1080</span>
              </div>

              {/* Khung mô phỏng quét OCR */}
              <div className="relative h-36 rounded-xl bg-gradient-to-br from-slate-900 via-[#0C1730] to-slate-950 border border-white/10 overflow-hidden flex flex-col justify-between p-3">
                <div className="flex justify-between items-start">
                  <span className="px-2 py-0.5 rounded border border-rose-400/40 bg-rose-500/15 text-[10px] font-mono text-rose-200">
                    Bỏ qua Watermark góc (LIVE TV)
                  </span>
                  <span className="px-2 py-0.5 rounded border border-emerald-400/40 bg-emerald-500/15 text-[10px] font-mono text-emerald-200">
                    VAD: Phát hiện giọng nói
                  </span>
                </div>

                {/* Vệt laser quét ngang */}
                <motion.div
                  animate={{ x: ['-10%', '110%'] }}
                  transition={{ duration: 2.4, repeat: Infinity, ease: 'linear' }}
                  className="pointer-events-none absolute inset-y-0 w-10 bg-gradient-to-r from-transparent via-cyan-400/35 to-transparent border-r border-cyan-300"
                />

                <div className="mx-auto px-4 py-1.5 rounded-lg border-2 border-dashed border-cyan-400 bg-cyan-500/10 text-xs font-mono text-white">
                  [OCR ROI #04] &ldquo;Vượt qua cơn gió, ký ức cổ xưa đang vươn cao...&rdquo;
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3.5 space-y-1">
                <p className="text-[11px] text-slate-400">Ngôn ngữ gốc phát hiện</p>
                <p className="text-sm font-bold text-cyan-300">Tiếng Việt (99.4%)</p>
              </div>
              <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3.5 space-y-1">
                <p className="text-[11px] text-slate-400">Thể loại tự phân loại</p>
                <p className="text-sm font-bold text-violet-300">Phim / Anime 3D</p>
              </div>
              <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3.5 space-y-1">
                <p className="text-[11px] text-slate-400">Phụ đề cứng (Hard-Sub)</p>
                <p className="text-sm font-bold text-emerald-300">Có • 14 mốc OCR</p>
              </div>
              <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3.5 space-y-1">
                <p className="text-[11px] text-slate-400">Chế độ đề xuất</p>
                <p className="text-sm font-bold text-amber-300">DUB_AND_SUB (AUTO)</p>
              </div>
            </div>
          </motion.div>
        )}

        {/* =============================================================== */}
        {/* DEMO BƯỚC 02: BÓC TÁCH STEM ÂM THANH & TRÍCH XUẤT SUB GỐC       */}
        {/* =============================================================== */}
        {activeStepIndex === 1 && (
          <motion.div
            key="demo-02"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.25 }}
            className="grid grid-cols-1 lg:grid-cols-12 gap-5"
          >
            <div className="lg:col-span-7 space-y-3">
              <div className="rounded-2xl bg-[#050914] border border-violet-400/35 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-semibold text-violet-300 inline-flex items-center gap-1.5">
                    <Mic className="w-3.5 h-3.5" /> STEM 01: pure_vocals.wav (UVR-MDX-Voc_FT)
                  </span>
                  <span className="font-mono text-[11px] text-emerald-300">Sạch nhiễu -11 dB</span>
                </div>
                <div className="h-10 flex items-center gap-1 px-1">
                  {Array.from({ length: 34 }).map((_, i) => (
                    <motion.span
                      key={i}
                      animate={{ scaleY: [0.35, 0.95, 0.45] }}
                      transition={{ duration: 1.1, repeat: Infinity, delay: i * 0.04 }}
                      className="flex-1 rounded-full bg-gradient-to-t from-violet-600 to-fuchsia-400 origin-center"
                      style={{ height: `${30 + ((i * 29) % 68)}%` }}
                    />
                  ))}
                </div>
              </div>

              <div className="rounded-2xl bg-[#050914] border border-cyan-400/35 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-semibold text-cyan-300 inline-flex items-center gap-1.5">
                    <Volume2 className="w-3.5 h-3.5" /> STEM 02: clean_bgm.wav (Demucs htdemucs)
                  </span>
                  <span className="font-mono text-[11px] text-cyan-200">Giữ 100% Stereo & SFX</span>
                </div>
                <div className="h-10 flex items-center gap-1 px-1">
                  {Array.from({ length: 34 }).map((_, i) => (
                    <motion.span
                      key={i}
                      animate={{ scaleY: [0.45, 0.85, 0.4] }}
                      transition={{ duration: 1.4, repeat: Infinity, delay: i * 0.03 }}
                      className="flex-1 rounded-full bg-gradient-to-t from-cyan-600 to-sky-300 origin-center"
                      style={{ height: `${25 + ((i * 41) % 65)}%` }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl bg-white/[0.03] border border-white/10 p-4 space-y-2.5 text-xs">
              <p className="font-mono text-[11px] text-violet-300 uppercase">
                Đồng thuận 3 mô hình ASR + Từ điển Viet74K
              </p>
              <div className="space-y-2 font-mono text-[11px]">
                <div className="flex justify-between p-2 rounded-lg bg-slate-950/80 border border-white/5">
                  <span className="text-slate-300">00:01.20 → 00:03.85</span>
                  <span className="text-emerald-300">99.2% OK</span>
                </div>
                <p className="text-slate-200 leading-relaxed px-1">
                  &ldquo;Hãy tỉnh giấc... cánh cửa ánh sáng đang mở ra ngay lúc này.&rdquo;
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <span className="px-2 py-0.5 rounded bg-violet-500/20 text-violet-200">PhoWhisper</span>
                  <span className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-200">Zipformer2</span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-200">Viet74K Verified</span>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {/* =============================================================== */}
        {/* DEMO BƯỚC 03: THẨM ĐỊNH GEMINI & PHIÊN DỊCH NGỮ CẢNH SONG NGỮ   */}
        {/* =============================================================== */}
        {activeStepIndex === 2 && (
          <motion.div
            key="demo-03"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.25 }}
            className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs"
          >
            <div className="rounded-2xl bg-[#050914] border border-white/10 p-4 space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                <span>BẢN GỐC TIẾNG VIỆT (AUDIO + OCR FUSION)</span>
                <span className="text-emerald-300">0 từ bị sót</span>
              </div>
              <div className="space-y-2">
                <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/5 text-slate-200">
                  <span className="font-mono text-cyan-300 mr-2">[00:01.2]</span>
                  Hãy tỉnh giấc... cánh cửa ánh sáng đang mở ra ngay lúc này.
                </div>
                <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/5 text-slate-200">
                  <span className="font-mono text-cyan-300 mr-2">[00:04.4]</span>
                  Vượt qua cơn gió, ký ức cổ xưa đang vươn cao lên bầu trời.
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-[#050914] border border-sky-400/35 p-4 space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-mono text-sky-300">
                <span className="inline-flex items-center gap-1.5">
                  <Languages className="w-3.5 h-3.5" /> BẢN DỊCH NGỮ CẢNH (TIẾNG NHẬT • ANIME)
                </span>
                <span className="text-emerald-300">Khớp nhịp 99.4%</span>
              </div>
              <div className="space-y-2">
                <div className="p-2.5 rounded-xl bg-sky-500/10 border border-sky-400/25 text-white font-medium">
                  <span className="font-mono text-sky-300 mr-2">[00:01.2]</span>
                  「目を覚まして…光の扉が今、開かれる。」
                </div>
                <div className="p-2.5 rounded-xl bg-sky-500/10 border border-sky-400/25 text-white font-medium">
                  <span className="font-mono text-sky-300 mr-2">[00:04.4]</span>
                  「風を越えて、古の記憶が空へと舞い上がる。」
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {/* =============================================================== */}
        {/* DEMO BƯỚC 04: VOICE STUDIO & ĐƯỜNG CONG CAO ĐỘ F0 PRAAT PSOLA   */}
        {/* =============================================================== */}
        {activeStepIndex === 3 && (
          <motion.div
            key="demo-04"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.25 }}
            className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center"
          >
            <div className="lg:col-span-7 rounded-2xl bg-[#050914] border border-pink-400/35 p-4 space-y-3">
              <div className="flex items-center justify-between text-[11px] font-mono">
                <span className="text-pink-300 inline-flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5" /> PRAAT TD-PSOLA • ĐƯỜNG CONG CAO ĐỘ F0(t)
                </span>
                <span className="text-amber-300">BGM Ducking: -15%</span>
              </div>
              <svg viewBox="0 0 420 96" className="w-full h-24 overflow-visible">
                <path
                  d="M 0 60 Q 55 20, 110 52 T 220 45 T 330 28 T 420 55"
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="2.5"
                  strokeDasharray="5 4"
                  opacity="0.7"
                />
                <path
                  d="M 0 62 Q 55 22, 110 50 T 220 46 T 330 30 T 420 54"
                  fill="none"
                  stroke="#f472b6"
                  strokeWidth="3"
                />
              </svg>
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                <span className="text-sky-300">--- Cao độ F0 giọng gốc</span>
                <span className="text-pink-300">─── Giọng AI đã đồng bộ ngữ điệu</span>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl bg-white/[0.03] border border-white/10 p-4 space-y-3 text-xs">
              <p className="font-semibold text-white">Tùy chọn Chế độ Âm thanh (Thử bấm)</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setVoiceSubOn(true)}
                  className={`flex-1 py-2 px-3 rounded-xl font-semibold border transition-all ${
                    voiceSubOn
                      ? 'bg-pink-500/25 border-pink-400 text-white'
                      : 'bg-slate-900 border-white/10 text-slate-400'
                  }`}
                >
                  Voice Sub: BẬT
                </button>
                <button
                  type="button"
                  onClick={() => setVoiceSubOn(false)}
                  className={`flex-1 py-2 px-3 rounded-xl font-semibold border transition-all ${
                    !voiceSubOn
                      ? 'bg-cyan-500/25 border-cyan-400 text-white'
                      : 'bg-slate-900 border-white/10 text-slate-400'
                  }`}
                >
                  Giữ Âm Gốc
                </button>
              </div>
              <p className="text-slate-300 leading-relaxed">
                {voiceSubOn
                  ? 'Đang hòa trộn giọng AI bản xứ (Gemini TTS + Edge Neural) cùng 100% nhạc nền stereo gốc.'
                  : 'Giữ nguyên 100% giọng hát/thoại gốc và chỉ gắn phụ đề Typewriter-Pop chạy khớp từng từ.'}
              </p>
            </div>
          </motion.div>
        )}

        {/* =============================================================== */}
        {/* DEMO BƯỚC 05: PHỤ ĐỀ TYPEWRITER-POP TRÁI -> PHẢI & XUẤT 3 FILE  */}
        {/* =============================================================== */}
        {activeStepIndex === 4 && (
          <motion.div
            key="demo-05"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.25 }}
            className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center"
          >
            <div className="lg:col-span-7 rounded-2xl bg-[#050914] border border-emerald-400/35 p-4 space-y-3">
              <div className="flex items-center justify-between text-[11px] font-mono text-emerald-300">
                <span>MÔ PHỎNG PHỤ ĐỀ TYPEWRITER-POP (1 CÂU SÁT LỀ DƯỚI)</span>
                <span>±12ms Sync</span>
              </div>
              <div className="h-28 rounded-xl bg-gradient-to-t from-black via-slate-900 to-[#0B162C] border border-white/10 flex flex-col justify-end items-center p-4">
                <div className="px-4 py-2 rounded-xl bg-black/75 border border-white/10 text-center">
                  {DEMO_TYPEWRITER_WORDS.map((w, i) => {
                    const shown = i < typewriterIdx;
                    const active = i === typewriterIdx - 1;
                    return (
                      <span
                        key={`${w}-${i}`}
                        className={`inline-block mx-1 text-sm sm:text-base font-bold transition-all duration-150 ${
                          !shown
                            ? 'opacity-10 scale-90 text-slate-600'
                            : active
                              ? 'opacity-100 scale-110 text-cyan-300 drop-shadow-[0_0_10px_rgba(34,211,238,0.8)]'
                              : 'opacity-100 scale-100 text-white'
                        }`}
                      >
                        {w}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 space-y-2.5 text-xs">
              {[
                { name: 'output_dub_and_sub.mp4', meta: '1080p H.264 • Lồng tiếng + Sub động', icon: Film, color: 'text-emerald-300' },
                { name: 'output_orig_audio.mp4', meta: '1080p Copy • Giữ 100% âm gốc + Sub', icon: CheckCircle2, color: 'text-cyan-300' },
                { name: 'subtitles_translated.srt', meta: 'UTF-8 • Chuẩn timeline Premiere/CapCut', icon: FileText, color: 'text-violet-300' },
              ].map((file) => {
                const Icon = file.icon;
                return (
                  <div
                    key={file.name}
                    className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.04] border border-white/10 px-3.5 py-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon className={`w-4 h-4 shrink-0 ${file.color}`} />
                      <div className="min-w-0">
                        <p className="font-mono font-semibold text-white truncate">{file.name}</p>
                        <p className="text-[11px] text-slate-400 truncate">{file.meta}</p>
                      </div>
                    </div>
                    <Download className="w-4 h-4 text-slate-400 shrink-0" />
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
