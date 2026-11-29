'use client';

import React, { useEffect, useState } from 'react';
import { motion, useScroll, useSpring, useTransform } from 'framer-motion';

/**
 * Peripheral Sci-Fi HUD overlay synchronized to Framer Motion scroll physics.
 * Positioned safely in wide-screen side gutters so core SaaS cards stay unobstructed.
 */
export function SciFiViewportHud() {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  return <SciFiViewportHudInner />;
}

function SciFiViewportHudInner() {
  const { scrollYProgress } = useScroll();
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 26,
    restDelta: 0.001,
  });

  const thumbTop = useTransform(smoothProgress, [0, 1], ['6%', '88%']);
  const radarRotate = useTransform(smoothProgress, [0, 1], [0, 180]);

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[4] hidden 2xl:block select-none"
      aria-hidden="true"
    >
      {/* Thanh đo độ sâu Z-Depth bên mép trái */}
      <div className="absolute left-5 top-28 bottom-20 w-7 flex flex-col items-center justify-between">
        <span className="text-[9px] font-mono tracking-[0.2em] text-cyan-300/65 [writing-mode:vertical-rl] rotate-180">
          ORBIT // Z-01
        </span>

        <div className="relative flex-1 my-4 w-[1.5px] bg-gradient-to-b from-cyan-400/20 via-violet-400/35 to-cyan-400/20">
          <motion.span
            style={{ top: thumbTop }}
            className="absolute -left-[4px] w-[9px] h-6 rounded-full bg-gradient-to-b from-cyan-300 to-violet-400 shadow-[0_0_16px_rgba(34,211,238,0.85)]"
          />
          <span className="absolute top-[22%] -left-[3px] w-2 h-px bg-white/35" />
          <span className="absolute top-[50%] -left-[5px] w-3 h-px bg-cyan-300/50" />
          <span className="absolute top-[78%] -left-[3px] w-2 h-px bg-white/35" />
        </div>

        <span className="text-[9px] font-mono tracking-[0.2em] text-violet-300/65 [writing-mode:vertical-rl] rotate-180">
          STUDIO // SYNC
        </span>
      </div>

      {/* Vòng Radar xoay đồng bộ thao tác cuộn ở góc phải dưới */}
      <div className="absolute right-6 bottom-12 w-24 h-24 opacity-60">
        <motion.svg
          style={{ rotate: radarRotate }}
          viewBox="0 0 100 100"
          className="w-full h-full"
          fill="none"
        >
          <circle
            cx="50"
            cy="50"
            r="44"
            stroke="rgba(56, 189, 248, 0.35)"
            strokeWidth="1"
            strokeDasharray="6 6"
          />
          <circle
            cx="50"
            cy="50"
            r="30"
            stroke="rgba(167, 139, 250, 0.4)"
            strokeWidth="1"
            strokeDasharray="18 8"
          />
          <path d="M50 2 V12 M50 88 V98 M2 50 H12 M88 50 H98" stroke="rgba(34, 211, 238, 0.7)" strokeWidth="1.2" />
        </motion.svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-[8px] font-mono tracking-widest text-cyan-200/80">3D CORE</span>
        </div>
      </div>

      {/* Khung định vị góc màn hình mảnh nhẹ */}
      <div className="absolute top-20 left-4 w-5 h-5 border-t border-l border-cyan-400/35" />
      <div className="absolute top-20 right-4 w-5 h-5 border-t border-r border-violet-400/35" />
      <div className="absolute bottom-6 left-4 w-5 h-5 border-b border-l border-violet-400/35" />
    </div>
  );
}
