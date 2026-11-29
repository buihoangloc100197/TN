'use client';

import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { AnimatePresence, motion } from 'framer-motion';

export interface GlidingSectionHeaderProps {
  indexLabel: string;
  eyebrow: string;
  title: string;
  subtitle?: string;
  accentGradient?: string;
  align?: 'left' | 'center';
}

/**
 * Library-animated (Framer Motion word wave + GSAP neon beam) body section header.
 * Enforces crisp single-line desktop presentation (lg:whitespace-nowrap + fluid clamp)
 * with reliable IntersectionObserver triggering so headings never stay hidden.
 */
export function GlidingSectionHeader({
  indexLabel,
  eyebrow,
  title,
  subtitle,
  accentGradient = 'from-cyan-400 via-indigo-400 to-violet-400',
  align = 'left',
}: GlidingSectionHeaderProps) {
  const isCenter = align === 'center';
  const headerRef = useRef<HTMLDivElement | null>(null);
  const beamRef = useRef<HTMLDivElement | null>(null);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;

    const checkRect = () => {
      const r = el.getBoundingClientRect();
      if (r.top <= window.innerHeight * 0.96) {
        setEntered(true);
      }
    };
    checkRect();

    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setEntered(true);
          io.disconnect();
        }
      },
      { rootMargin: '120px 0px -8% 0px', threshold: 0.01 }
    );
    io.observe(el);
    window.addEventListener('scroll', checkRect, { passive: true });
    return () => {
      io.disconnect();
      window.removeEventListener('scroll', checkRect);
    };
  }, []);

  useEffect(() => {
    if (!entered || !beamRef.current) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const tween = gsap.fromTo(
      beamRef.current,
      { scaleX: 0.15, opacity: 0.4 },
      { scaleX: 1, opacity: 1, duration: 0.85, ease: 'power3.out' }
    );
    return () => {
      tween.kill();
    };
  }, [entered]);

  const words = title.split(' ');

  return (
    <div
      ref={headerRef}
      className={`w-full space-y-3 ${isCenter ? 'text-center mx-auto' : ''}`}
    >
      <motion.div
        initial={{ opacity: 0.85, x: isCenter ? 0 : -12 }}
        animate={entered ? { opacity: 1, x: 0 } : { opacity: 0.85, x: isCenter ? 0 : -12 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className={`inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-white/[0.04] border border-cyan-400/30 text-xs font-mono text-cyan-300 ${
          isCenter ? 'justify-center' : ''
        }`}
      >
        <span className="font-bold text-white">{indexLabel}</span>
        <span className="w-1 h-1 rounded-full bg-cyan-400" />
        <span>{eyebrow}</span>
      </motion.div>

      <div className="relative">
        <h2 className="text-[clamp(1.25rem,2.15vw,2.15rem)] font-bold tracking-tight text-white lg:whitespace-nowrap">
          {words.map((word, idx) => (
            <motion.span
              key={`${word}-${idx}`}
              initial={{ opacity: 0.45, y: 12 }}
              animate={entered ? { opacity: 1, y: 0 } : { opacity: 0.45, y: 12 }}
              transition={{
                duration: 0.48,
                delay: Math.min(idx * 0.035, 0.35),
                ease: [0.22, 1, 0.36, 1],
              }}
              className="inline-block mr-[0.28em] last:mr-0"
            >
              {word}
            </motion.span>
          ))}
        </h2>

        <div
          ref={beamRef}
          className={`origin-left h-[2.5px] w-36 sm:w-48 mt-2.5 rounded-full bg-gradient-to-r ${accentGradient} ${
            isCenter ? 'mx-auto origin-center' : ''
          }`}
        />
      </div>

      {subtitle && (
        <motion.p
          initial={{ opacity: 0.8, y: 8 }}
          animate={entered ? { opacity: 1, y: 0 } : { opacity: 0.8, y: 8 }}
          transition={{ duration: 0.5, delay: 0.16, ease: [0.22, 1, 0.36, 1] }}
          className={`text-sm sm:text-base text-slate-300 leading-relaxed max-w-3xl ${
            isCenter ? 'mx-auto' : ''
          }`}
        >
          {subtitle}
        </motion.p>
      )}
    </div>
  );
}

export interface PipelineStepTitleItem {
  readonly step: string;
  readonly shortTitle: string;
  readonly title: string;
  readonly tag: string;
  readonly hexColor: string;
}

interface PipelineTitleGliderProps {
  steps: readonly PipelineStepTitleItem[];
  activeStepIndex: number;
  direction: number;
  onSelectStep: (idx: number) => void;
}

/**
 * Interactive Horizontal Step Title Glider using Framer Motion spring layoutId
 * plus directional sliding single-line active step headline.
 */
export function PipelineTitleGlider({
  steps,
  activeStepIndex,
  direction,
  onSelectStep,
}: PipelineTitleGliderProps) {
  const activeStep = steps[activeStepIndex] || steps[0];

  return (
    <div className="space-y-4">
      <div className="relative flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl bg-[#070C1B]/90 border border-slate-700/60 backdrop-blur-xl shadow-inner">
        {steps.map((st, idx) => {
          const active = idx === activeStepIndex;
          return (
            <button
              key={st.step}
              type="button"
              onClick={() => onSelectStep(idx)}
              className={`relative flex-1 min-w-[138px] px-3.5 py-2.5 rounded-xl text-left transition-colors ${
                active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="pipelineTitleHighlightPill"
                  transition={{ type: 'spring', stiffness: 340, damping: 30 }}
                  className="absolute inset-0 rounded-xl bg-gradient-to-r from-indigo-600/45 via-cyan-500/25 to-violet-600/40 border border-cyan-400/50 shadow-[0_0_24px_-6px_rgba(34,211,238,0.5)]"
                />
              )}

              <div className="relative z-10 flex items-center gap-2">
                <span
                  className="text-[11px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-950/60 border border-white/10"
                  style={{ color: active ? st.hexColor : '#94a3b8' }}
                >
                  {st.step}
                </span>
                <span className="text-xs sm:text-sm font-semibold truncate">
                  {st.shortTitle}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      <div className="relative overflow-hidden min-h-[54px] flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-white/[0.03] border border-white/[0.08]">
        <AnimatePresence mode="wait" custom={direction}>
          <motion.div
            key={activeStep.step}
            custom={direction}
            initial={{ opacity: 0, x: direction >= 0 ? 36 : -36 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: direction >= 0 ? -36 : 36 }}
            transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
            className="flex flex-wrap items-center gap-3"
          >
            <span
              className="px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-slate-950/80 border"
              style={{ borderColor: `${activeStep.hexColor}66`, color: activeStep.hexColor }}
            >
              BƯỚC {activeStep.step} / 05
            </span>
            <h3 className="text-base sm:text-lg lg:text-xl font-bold text-white tracking-tight lg:whitespace-nowrap">
              {activeStep.title}
            </h3>
          </motion.div>
        </AnimatePresence>

        <span className="text-[11px] font-mono text-cyan-200 bg-cyan-500/10 border border-cyan-400/25 px-3 py-1 rounded-full shrink-0">
          {activeStep.tag}
        </span>
      </div>
    </div>
  );
}

export interface NavSectionAnchor {
  readonly id: string;
  readonly num: string;
  readonly label: string;
}

const SECTION_ANCHORS: readonly NavSectionAnchor[] = [
  { id: 'hero-brand', num: '01', label: 'Thương hiệu ZOREN' },
  { id: 'gioi-thieu', num: '02', label: 'Giới thiệu ZOREN' },
  { id: 'quy-trinh', num: '03', label: 'Quy trình & Demo 5 Bước' },
  { id: 'studio-demo', num: '04', label: 'Video Thành phẩm' },
  { id: 'tinh-nang', num: '05', label: 'Kiến trúc & Giá' },
];

/**
 * Sticky sub-navigation ribbon docked cleanly beneath the top header bar
 * so section titles glide effortlessly with zero card overlap.
 */
export function FloatingSectionTitleBar() {
  const [activeId, setActiveId] = useState<string>('hero-brand');

  useEffect(() => {
    const els = SECTION_ANCHORS.map((s) => document.getElementById(s.id)).filter(
      Boolean
    ) as HTMLElement[];
    if (!els.length) return;

    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target?.id) {
          setActiveId(visible[0].target.id);
        }
      },
      { rootMargin: '-25% 0px -45% 0px', threshold: [0.08, 0.25, 0.5] }
    );

    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  const handleJump = (id: string) => {
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setActiveId(id);
    }
  };

  return (
    <nav
      aria-label="Thanh lướt tiêu đề trang"
      className="hidden md:block sticky top-16 z-30 border-y border-white/[0.07] bg-[#060B18]/88 backdrop-blur-xl"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-11 flex items-center justify-center gap-1.5">
        {SECTION_ANCHORS.map((sec) => {
          const active = sec.id === activeId;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => handleJump(sec.id)}
              className={`relative px-4 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                active ? 'text-white' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="floatingNavTitleGlide"
                  transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                  className="absolute inset-0 rounded-full bg-gradient-to-r from-indigo-600/65 to-cyan-500/55 border border-cyan-300/45 shadow-[0_0_18px_-4px_rgba(34,211,238,0.45)]"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <span className="font-mono text-[10px] text-cyan-200/90">{sec.num}</span>
                <span>{sec.label}</span>
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
