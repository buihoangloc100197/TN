'use client';

import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { MotionPathPlugin } from 'gsap/MotionPathPlugin';
import { AnimatePresence, motion } from 'framer-motion';
import { Pause, Play, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { LaserCornerReticles, TiltPrismCard } from '@/components/ui/motion-primitives';

export interface SpatialStepItem {
  readonly step: string;
  readonly title: string;
  readonly tag: string;
  readonly desc: string;
  readonly io: string;
  readonly videoSrc: string;
  readonly icon: LucideIcon;
}

interface SpatialPipelineArchipelagoProps {
  steps: readonly SpatialStepItem[];
  activeStepIndex: number;
  autoStepPlay: boolean;
  onSelectStep: (idx: number) => void;
  onToggleAuto: () => void;
}

// Độ cao lệch tầng tự nhiên dạng sóng đại dương cho 5 nút quy trình
const ARCHIPELAGO_Y = [0, 30, -8, 36, 10];
const ARCHIPELAGO_SPEED = [-14, 18, -22, 16, -12];

/**
 * Spatial wave archipelago workflow showcasing the 5 ZOREN localization steps.
 * Breaks away from boxed grids using staggered elevation nodes linked by a
 * GSAP MotionPathPlugin spline tether and a semi-submerged hologram stage.
 */
export function SpatialPipelineArchipelago({
  steps,
  activeStepIndex,
  autoStepPlay,
  onSelectStep,
  onToggleAuto,
}: SpatialPipelineArchipelagoProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const currentStep = steps[activeStepIndex] || steps[0];

  useEffect(() => {
    const root = sectionRef.current;
    if (!root) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    gsap.registerPlugin(ScrollTrigger, MotionPathPlugin);

    const ctx = gsap.context(() => {
      // Hạt ánh sáng chạy dọc đường cong năng lượng nối 5 bước
      gsap.to('.zoren-spline-orb', {
        motionPath: {
          path: '#zorenWaveSpline',
          align: '#zorenWaveSpline',
          alignOrigin: [0.5, 0.5],
        },
        ease: 'none',
        duration: 7.5,
        repeat: -1,
      });

      // Chuyển động parallax lệch nhịp cho các cụm nổi khi cuộn trang
      const nodes = gsap.utils.toArray<HTMLElement>('.zoren-archipelago-node');
      nodes.forEach((node, idx) => {
        gsap.fromTo(
          node,
          { y: 12 },
          {
            y: ARCHIPELAGO_SPEED[idx % ARCHIPELAGO_SPEED.length],
            ease: 'none',
            scrollTrigger: {
              trigger: root,
              start: 'top bottom',
              end: 'bottom top',
              scrub: 1.1,
            },
          }
        );
      });
    }, root);

    return () => ctx.revert();
  }, []);

  return (
    <section id="quy-trinh" ref={sectionRef} className="relative py-20 lg:py-28">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-12">
        {/* Tiêu đề mở không đóng khung cứng + nút tự động trình chiếu */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-2xl space-y-3 border-l-2 border-cyan-400/55 pl-5 bg-gradient-to-r from-[#081026]/55 via-[#070d1e]/25 to-transparent py-2 rounded-r-3xl">
            <span className="inline-flex items-center gap-2 text-xs font-mono tracking-wider uppercase text-cyan-300">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-cyan-400" />
              </span>
              Luồng xử lý không gian 5 công đoạn
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-white">
              Trực quan từng công đoạn nổi trên tầng dữ liệu
            </h2>
            <p className="text-sm sm:text-base text-zinc-200 leading-relaxed">
              Chạm vào bất kỳ nút nổi nào dọc đường truyền sóng để mở luồng video AI phân tích theo thời gian thực.
            </p>
          </div>

          <button
            type="button"
            onClick={onToggleAuto}
            className={`self-start lg:self-end inline-flex items-center gap-2.5 px-4 py-2.5 rounded-full text-xs font-semibold transition-all ${
              autoStepPlay
                ? 'glass-floating prism-ring-subtle text-cyan-200'
                : 'glass-recess text-zinc-300 hover:text-white'
            }`}
          >
            {autoStepPlay ? (
              <>
                <Pause className="w-3.5 h-3.5 text-cyan-300" />
                <span>Tự động trình chiếu: Đang bật</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 text-violet-300 fill-current" />
                <span>Chạy tự động 5 bước</span>
              </>
            )}
          </button>
        </div>

        {/* Sân khấu Bất đối xứng Nửa Chìm (Cột thông số hòa nước bên phải) + Nửa Nổi (Màn hình Video nghiêng nhẹ bên trái) */}
        <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Cột Trái (7 cột): Màn hình Video Hologram nổi trên vòng sóng năng lượng tím-cyan */}
          <div className="lg:col-span-7 relative">
            {/* Vòng sóng năng lượng nửa chìm dưới chân khối video */}
            <div
              className="pointer-events-none absolute -bottom-8 inset-x-6 h-16 rounded-[100%] bg-[radial-gradient(ellipse_at_center,rgba(232,121,249,0.42)_0%,rgba(34,211,238,0.28)_45%,transparent_75%)] blur-lg"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute -bottom-5 left-12 right-12 h-8 rounded-[100%] border border-fuchsia-400/45 shadow-[0_0_28px_rgba(34,211,238,0.5)]"
              aria-hidden="true"
            />

            <div className="relative z-20 rounded-3xl glass-floating prism-ring p-3.5 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1 mb-3">
                <div className="flex items-center gap-2.5">
                  <span className="px-3 py-1 rounded-full bg-gradient-to-r from-violet-600/50 to-cyan-500/40 border border-cyan-300/45 text-[11px] font-mono font-bold text-white">
                    BƯỚC {currentStep.step} / 05
                  </span>
                  <h3 className="text-sm sm:text-base font-semibold text-white">
                    {currentStep.title}
                  </h3>
                </div>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-cyan-200 px-2.5 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-400/25">
                  <Zap className="w-3 h-3 text-cyan-300" />
                  {currentStep.tag}
                </span>
              </div>

              <div className="relative rounded-2xl overflow-hidden bg-black/90 border border-white/[0.16] aspect-video shadow-[0_22px_55px_-14px_rgba(0,0,0,0.92)]">
                <LaserCornerReticles />
                <AnimatePresence mode="wait">
                  <motion.div
                    key={currentStep.videoSrc}
                    initial={{ opacity: 0.3, scale: 0.985 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0.3, scale: 0.985 }}
                    transition={{ duration: 0.28 }}
                    className="w-full h-full"
                  >
                    <video
                      src={currentStep.videoSrc}
                      autoPlay
                      muted
                      loop
                      controls
                      playsInline
                      preload="auto"
                      className="w-full h-full object-contain"
                    />
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </div>

          {/* Cột Phải (5 cột): Trụ kính thông số thẳng đứng không đóng khung đáy (hòa vào sóng nền) */}
          <div className="lg:col-span-5 relative flex flex-col justify-between gap-5 pl-5 sm:pl-6 pr-4 py-5 border-l-2 border-cyan-400/45 bg-gradient-to-b from-[#070e26]/76 via-[#060c20]/52 to-transparent backdrop-blur-md rounded-tr-3xl">
            {/* Con số bước nửa chìm phía sau trụ kính */}
            <span
              className="pointer-events-none select-none absolute -top-6 right-2 text-[110px] font-black leading-none bg-gradient-to-b from-cyan-300/25 via-violet-400/10 to-transparent bg-clip-text text-transparent"
              aria-hidden="true"
            >
              {currentStep.step}
            </span>

            <AnimatePresence mode="wait">
              <motion.div
                key={`detail-${currentStep.step}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.14 }}
                className="relative z-10 space-y-4"
              >
                <span className="text-[11px] font-mono uppercase tracking-[0.2em] text-cyan-300">
                  Thông số công đoạn hiện tại
                </span>
                <h4 className="text-xl font-bold text-white">{currentStep.title}</h4>
                <p className="text-sm text-zinc-200 leading-relaxed">{currentStep.desc}</p>
                <div className="rounded-2xl bg-cyan-500/10 border border-cyan-400/25 px-4 py-3 text-xs font-mono text-emerald-300">
                  {currentStep.io}
                </div>
              </motion.div>
            </AnimatePresence>

            {/* Bộ điều hướng nhanh dạng hạt quỹ đạo */}
            <div className="relative z-10 flex flex-wrap items-center gap-2 pt-2">
              {steps.map((item, idx) => {
                const active = idx === activeStepIndex;
                return (
                  <button
                    key={item.step}
                    type="button"
                    onClick={() => onSelectStep(idx)}
                    className={`relative px-3.5 py-1.5 rounded-full text-xs font-mono font-semibold transition-all ${
                      active
                        ? 'text-white bg-gradient-to-r from-violet-600/80 to-cyan-500/70 border border-cyan-300/50 shadow-[0_0_20px_-4px_rgba(34,211,238,0.7)]'
                        : 'text-zinc-300 glass-recess hover:text-white'
                    }`}
                  >
                    B{item.step}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Quần đảo 5 nút nổi so le nối bằng đường cong GSAP MotionPathPlugin */}
        <div className="relative pt-6 pb-8">
          {/* Đường cong SVG liên kết 5 cụm nổi + Hạt năng lượng GSAP chạy xuyên suốt */}
          <svg
            className="pointer-events-none hidden lg:block absolute inset-x-0 top-12 w-full h-32 overflow-visible z-0"
            viewBox="0 0 1100 120"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="zorenArchSplineGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.2" />
                <stop offset="50%" stopColor="#e879f9" stopOpacity="0.78" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.25" />
              </linearGradient>
            </defs>
            <path
              id="zorenWaveSpline"
              d="M 55 45 Q 190 95, 315 65 T 575 35 T 835 80 T 1045 48"
              fill="none"
              stroke="url(#zorenArchSplineGrad)"
              strokeWidth="2"
              strokeDasharray="6 6"
            />
            <circle
              className="zoren-spline-orb"
              r="5.5"
              fill="#67e8f9"
              style={{ filter: 'drop-shadow(0 0 10px rgba(34,211,238,0.95))' }}
            />
          </svg>

          <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-5 items-start">
            {steps.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === activeStepIndex;
              const offsetY = ARCHIPELAGO_Y[idx % ARCHIPELAGO_Y.length];
              return (
                <div
                  key={item.step}
                  style={{ marginTop: `${offsetY}px` }}
                  className="zoren-archipelago-node"
                >
                  <TiltPrismCard
                    active={active}
                    maxTilt={8}
                    borderRadius="1.4rem"
                    className={`rounded-3xl p-3 ${active ? '-translate-y-2' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectStep(idx)}
                      className="group w-full text-left flex flex-col gap-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`w-8 h-8 rounded-full flex items-center justify-center border ${
                            active
                              ? 'bg-gradient-to-br from-violet-500/50 to-cyan-400/40 border-cyan-300/60 text-white'
                              : 'bg-white/[0.06] border-white/[0.14] text-cyan-200'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </span>
                        <span className="text-[10px] font-mono font-bold text-cyan-300">
                          {active ? '● LIVE' : `BƯỚC ${item.step}`}
                        </span>
                      </div>

                      <div className="relative rounded-xl overflow-hidden aspect-video bg-black/90 border border-white/[0.12]">
                        <video
                          src={item.videoSrc}
                          autoPlay
                          muted
                          loop
                          playsInline
                          preload="metadata"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                        <LaserCornerReticles
                          active={active}
                          colorClass={active ? 'border-cyan-300' : 'border-white/30'}
                        />
                      </div>

                      <div>
                        <h4 className="text-xs font-semibold text-white truncate">
                          {item.step}. {item.title}
                        </h4>
                        <p className="text-[11px] text-zinc-300 truncate">{item.tag}</p>
                      </div>

                      {active && autoStepPlay && (
                        <motion.span
                          key={`arch-bar-${item.step}`}
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: 1 }}
                          transition={{ duration: 6.2, ease: 'linear' }}
                          className="origin-left h-[2px] w-full rounded-full bg-gradient-to-r from-cyan-300 via-fuchsia-400 to-violet-400"
                        />
                      )}
                    </button>
                  </TiltPrismCard>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
