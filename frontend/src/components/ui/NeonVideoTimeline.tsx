'use client';

import React from 'react';
import { motion } from 'framer-motion';

export interface NeonVideoTimelineProps {
  currentTime: number;
  duration: number;
  langBadge: string;
  onSeek: (timeSec: number) => void;
}

function formatTimecode(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00.0';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const d = Math.floor((sec % 1) * 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${d}`;
}

/**
 * Interactive Neon Multi-Track AI Video Editing Timeline synchronized
 * live with the ZOREN Studio preview player (Video + Voice/BGM Stem + Subtitles).
 */
export function NeonVideoTimeline({
  currentTime,
  duration,
  langBadge,
  onSeek,
}: NeonVideoTimelineProps) {
  const safeDuration = duration > 0 ? duration : 15;
  const pct = Math.max(0, Math.min(100, (currentTime / safeDuration) * 100));

  const handleTrackClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(ratio * safeDuration);
  };

  return (
    <div className="border-t border-cyan-400/15 bg-[#060B18]/95 px-4 sm:px-6 py-3 space-y-2 select-none">
      <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
        <div className="flex items-center gap-2 text-cyan-300">
          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_8px_#22d3ee]" />
          <span className="font-semibold">NEON AI MULTI-TRACK TIMELINE</span>
          <span className="hidden sm:inline text-slate-500">•</span>
          <span className="hidden sm:inline text-violet-300">{langBadge}</span>
        </div>
        <div className="text-slate-300">
          <span className="text-cyan-300 font-bold">{formatTimecode(currentTime)}</span>
          <span className="text-slate-500"> / {formatTimecode(safeDuration)}</span>
        </div>
      </div>

      {/* Khu vực 3 Track Neon có thể click tua trực tiếp */}
      <div
        role="slider"
        tabIndex={0}
        aria-label="Thanh thời gian dựng video đa lớp Neon"
        aria-valuemin={0}
        aria-valuemax={Math.round(safeDuration)}
        aria-valuenow={Math.round(currentTime)}
        onClick={handleTrackClick}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') onSeek(Math.min(safeDuration, currentTime + 1));
          if (e.key === 'ArrowLeft') onSeek(Math.max(0, currentTime - 1));
        }}
        className="relative cursor-pointer rounded-xl bg-[#040711] border border-white/[0.08] p-2 space-y-1.5 overflow-hidden"
      >
        {/* Track 1: Video & Lip-Sync */}
        <div className="flex items-center gap-2">
          <span className="w-16 shrink-0 text-[10px] font-mono text-cyan-300/80">V1 VIDEO</span>
          <div className="relative flex-1 h-3.5 rounded bg-cyan-500/10 border border-cyan-400/25 overflow-hidden flex gap-1 p-0.5">
            <div className="h-full flex-[3] rounded-sm bg-gradient-to-r from-cyan-500/45 to-sky-400/35" />
            <div className="h-full flex-[4] rounded-sm bg-gradient-to-r from-sky-500/40 to-indigo-400/45" />
            <div className="h-full flex-[3] rounded-sm bg-gradient-to-r from-indigo-500/45 to-cyan-400/35" />
          </div>
        </div>

        {/* Track 2: Voice AI + BGM Stem */}
        <div className="flex items-center gap-2">
          <span className="w-16 shrink-0 text-[10px] font-mono text-fuchsia-300/80">A1 VOICE</span>
          <div className="relative flex-1 h-3.5 rounded bg-fuchsia-500/10 border border-fuchsia-400/25 overflow-hidden flex items-center gap-0.5 px-1">
            {Array.from({ length: 36 }).map((_, idx) => {
              const hPct = 32 + ((idx * 37) % 62);
              return (
                <span
                  key={idx}
                  className="flex-1 rounded-full bg-gradient-to-t from-violet-500/75 to-pink-400/80"
                  style={{ height: `${hPct}%` }}
                />
              );
            })}
          </div>
        </div>

        {/* Track 3: Subtitle Typewriter */}
        <div className="flex items-center gap-2">
          <span className="w-16 shrink-0 text-[10px] font-mono text-emerald-300/80">S1 SUB</span>
          <div className="relative flex-1 h-3 rounded bg-emerald-500/10 border border-emerald-400/20 overflow-hidden flex gap-1.5 px-1 py-0.5">
            <div className="h-full w-[22%] rounded-sm bg-emerald-400/55" />
            <div className="h-full w-[28%] rounded-sm bg-emerald-400/60" />
            <div className="h-full w-[24%] rounded-sm bg-emerald-400/55" />
            <div className="h-full w-[18%] rounded-sm bg-emerald-400/50" />
          </div>
        </div>

        {/* Playhead phát sáng chạy mượt theo thời gian video */}
        <motion.div
          className="pointer-events-none absolute top-0 bottom-0 left-[76px] right-2"
          aria-hidden="true"
        >
          <div
            className="absolute top-0 bottom-0 w-[2px] bg-cyan-300 shadow-[0_0_12px_2px_rgba(34,211,238,0.9)] transition-[left] duration-100 ease-linear"
            style={{ left: `${pct}%` }}
          >
            <span className="absolute -top-0.5 -left-[4px] w-2.5 h-2 rounded-b-sm bg-cyan-300" />
          </div>
        </motion.div>
      </div>
    </div>
  );
}
