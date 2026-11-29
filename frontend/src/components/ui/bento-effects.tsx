'use client';

import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';

// ============================================================
// Aceternity UI — BackgroundBeams (SVG animated light beams)
// ============================================================
export function BackgroundBeams({ className }: { className?: string }) {
  const paths = [
    'M-380 -189C-380 -189 -312 216 152 343C616 470 684 875 684 875',
    'M-373 -197C-373 -197 -305 208 159 335C623 462 691 867 691 867',
    'M-366 -205C-366 -205 -298 200 166 327C630 454 698 859 698 859',
    'M-359 -213C-359 -213 -291 192 173 319C637 446 705 851 705 851',
    'M-352 -221C-352 -221 -284 184 180 311C644 438 712 843 712 843',
  ];

  return (
    <div
      className={cn(
        'pointer-events-none absolute inset-0 flex h-full w-full items-center justify-center overflow-hidden [mask-repeat:no-repeat] [mask-size:40px]',
        className
      )}
    >
      <svg
        className="pointer-events-none absolute z-0 h-full w-full opacity-55"
        width="100%"
        height="100%"
        viewBox="0 0 696 316"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {paths.map((path, index) => (
          <motion.path
            key={`beam-${index}`}
            d={path}
            stroke={`url(#linearGradient-${index})`}
            strokeOpacity="0.45"
            strokeWidth="0.75"
            initial={{ pathLength: 0, opacity: 0 }}
            animate={{ pathLength: 1, opacity: [0.2, 0.7, 0.2] }}
            transition={{
              duration: 5 + index * 1.2,
              repeat: Infinity,
              ease: 'easeInOut',
              delay: index * 0.6,
            }}
          />
        ))}
        <defs>
          {paths.map((_, index) => (
            <linearGradient
              id={`linearGradient-${index}`}
              key={`grad-${index}`}
              x1="0%"
              y1="0%"
              x2="100%"
              y2="100%"
            >
              <stop offset="0%" stopColor="#7c3aed" stopOpacity="0" />
              <stop offset="50%" stopColor="#8b5cf6" stopOpacity="1" />
              <stop offset="100%" stopColor="#22d3ee" stopOpacity="0" />
            </linearGradient>
          ))}
        </defs>
      </svg>
    </div>
  );
}

// ============================================================
// Magic UI — NumberTicker (smooth animated counter)
// ============================================================
export function NumberTicker({
  value,
  className,
}: {
  value: number;
  className?: string;
}) {
  const [display, setDisplay] = useState(0);
  const prevRef = useRef(0);

  useEffect(() => {
    const start = prevRef.current;
    const end = Number.isFinite(value) ? value : 0;
    if (start === end) {
      setDisplay(end);
      return;
    }
    const duration = 550;
    const startTime = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const elapsed = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - elapsed, 3);
      const current = Math.round(start + (end - start) * eased);
      setDisplay(current);
      if (elapsed < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        prevRef.current = end;
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return <span className={cn('tabular-nums', className)}>{display.toLocaleString('vi-VN')}</span>;
}

// ============================================================
// Magic UI — AnimatedShinyText
// ============================================================
export function AnimatedShinyText({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-block bg-gradient-to-r from-zinc-200 via-white to-zinc-300 bg-[length:200%_100%] bg-clip-text text-transparent animate-gradient',
        className
      )}
    >
      {children}
    </span>
  );
}
