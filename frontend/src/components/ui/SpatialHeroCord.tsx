'use client';

import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { Play } from 'lucide-react';

export interface CordSampleItem {
  readonly id: string;
  readonly label: string;
  readonly langBadge: string;
  readonly tag: string;
  readonly src: string;
}

interface SpatialHeroCordProps {
  items: readonly CordSampleItem[];
  activeId: string;
  onSelect: (id: string) => void;
}

const CLIP_ACCENTS = [
  'bg-cyan-400 shadow-[0_0_12px_rgba(34,211,238,0.85)]',
  'bg-violet-400 shadow-[0_0_12px_rgba(167,139,250,0.85)]',
  'bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.85)]',
  'bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.85)]',
  'bg-fuchsia-400 shadow-[0_0_12px_rgba(232,121,249,0.85)]',
];

const INITIAL_ROTATIONS = [-3.4, 2.2, -1.8, 2.8, -2.6];
const INITIAL_DROP = [0, 7, 11, 8, 2];

/**
 * Suspended holographic optical fiber cord with live gently swaying video slides.
 * Uses GSAP wind pendulum physics anchored at top clamps without layout shift.
 */
export function SpatialHeroCord({
  items,
  activeId,
  onSelect,
}: SpatialHeroCordProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const ctx = gsap.context(() => {
      const slides = gsap.utils.toArray<HTMLElement>('.zoren-cord-slide');
      slides.forEach((el, idx) => {
        const baseRot = INITIAL_ROTATIONS[idx % INITIAL_ROTATIONS.length];
        gsap.fromTo(
          el,
          { rotation: baseRot - 1.1 },
          {
            rotation: baseRot + 1.35,
            duration: 2.6 + (idx % 3) * 0.65,
            repeat: -1,
            yoyo: true,
            ease: 'sine.inOut',
            delay: idx * 0.28,
            transformOrigin: '50% -6px',
          }
        );
      });
    }, root);

    return () => ctx.revert();
  }, []);

  return (
    <div
      ref={rootRef}
      className="relative w-full max-w-5xl mx-auto pt-3 pb-4 px-2 sm:px-6 select-none"
    >
      {/* Dây cáp quang cong catenary phát sáng */}
      <svg
        className="pointer-events-none absolute top-1 inset-x-0 w-full h-14 overflow-visible"
        viewBox="0 0 1000 56"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="zorenFiberCordGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0" />
            <stop offset="16%" stopColor="#22d3ee" stopOpacity="0.68" />
            <stop offset="50%" stopColor="#a78bfa" stopOpacity="0.92" />
            <stop offset="84%" stopColor="#38bdf8" stopOpacity="0.68" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path
          d="M 10 10 Q 500 46 990 10"
          fill="none"
          stroke="url(#zorenFiberCordGrad)"
          strokeWidth="1.8"
          strokeDasharray="6 4"
        />
      </svg>

      {/* 5 Khung video treo đung đưa dọc theo dây cáp */}
      <div className="relative z-10 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4 items-start">
        {items.map((sample, idx) => {
          const isActive = sample.id === activeId;
          const dropY = INITIAL_DROP[idx % INITIAL_DROP.length];
          return (
            <div
              key={sample.id}
              style={{ marginTop: `${dropY}px` }}
              className="flex flex-col items-center"
            >
              {/* Kẹp quang học giữ thẻ vào dây */}
              <span
                className={`relative z-20 w-2.5 h-5 -mb-2 rounded-full border border-white/50 ${
                  CLIP_ACCENTS[idx % CLIP_ACCENTS.length]
                }`}
                aria-hidden="true"
              />

              <button
                type="button"
                onClick={() => onSelect(sample.id)}
                className={`zoren-cord-slide group relative w-full text-left rounded-2xl p-1.5 transition-all duration-300 hover:!rotate-0 hover:scale-[1.06] ${
                  isActive
                    ? 'glass-floating prism-ring shadow-[0_18px_38px_-10px_rgba(34,211,238,0.5)]'
                    : 'glass-recess prism-ring-subtle opacity-88 hover:opacity-100 hover:glass-floating'
                }`}
              >
                <div className="relative rounded-xl overflow-hidden aspect-video bg-black/90 border border-white/[0.14]">
                  <video
                    src={sample.src}
                    autoPlay
                    muted
                    loop
                    playsInline
                    preload="metadata"
                    className="w-full h-full object-cover opacity-90 group-hover:scale-105 transition-transform duration-300"
                  />
                  <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 border border-white/15 text-[9px] font-mono font-bold text-cyan-200 flex items-center gap-1">
                    <Play className="w-2 h-2 fill-current text-cyan-300" />
                    {sample.langBadge}
                  </span>
                </div>

                <div className="pt-1.5 pb-0.5 px-1 flex items-center justify-between gap-1">
                  <p className="text-[11px] font-semibold text-white truncate">{sample.label}</p>
                  {isActive && (
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-300 animate-pulse shrink-0" />
                  )}
                </div>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
