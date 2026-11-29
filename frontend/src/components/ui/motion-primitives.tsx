'use client';

import React, { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import Tilt from 'react-parallax-tilt';
import { cn } from '@/lib/utils';

export function AuroraOrbBackdrop({ subtle = false }: { subtle?: boolean }) {
  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden z-0" aria-hidden="true">
      <div
        className={cn(
          'absolute -top-36 left-1/4 w-[520px] h-[520px] rounded-full blur-[125px] animate-aura-slow',
          subtle ? 'bg-violet-600/10' : 'bg-violet-600/[0.16]'
        )}
      />
      <div
        className={cn(
          'absolute top-1/3 -right-24 w-[440px] h-[440px] rounded-full blur-[130px] animate-aura-slow',
          subtle ? 'bg-cyan-500/[0.06]' : 'bg-cyan-500/[0.11]'
        )}
        style={{ animationDelay: '-4s' }}
      />
      <div
        className={cn(
          'absolute -bottom-36 left-1/3 w-[480px] h-[480px] rounded-full blur-[135px] animate-aura-slow',
          subtle ? 'bg-amber-500/[0.04]' : 'bg-amber-500/[0.07]'
        )}
        style={{ animationDelay: '-8s' }}
      />
    </div>
  );
}

interface SpotlightGlassCardProps {
  children: React.ReactNode;
  className?: string;
  hoverLift?: boolean;
  glowColor?: string;
  depth?: 'surface' | 'floating' | 'recess';
  prismBorder?: boolean | 'subtle';
}

export function SpotlightGlassCard({
  children,
  className,
  hoverLift = true,
  glowColor = 'rgba(139, 92, 246, 0.16)',
  depth = 'surface',
  prismBorder = false,
}: SpotlightGlassCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState({ x: 0, y: 0, active: false });

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    setCoords({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      active: true,
    });
  };

  const depthClass =
    depth === 'floating'
      ? 'glass-floating'
      : depth === 'recess'
        ? 'glass-recess'
        : 'glass-surface';

  const prismClass =
    prismBorder === true
      ? 'prism-ring'
      : prismBorder === 'subtle'
        ? 'prism-ring-subtle'
        : '';

  return (
    <motion.div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setCoords((prev) => ({ ...prev, active: false }))}
      whileHover={hoverLift ? { y: -3 } : undefined}
      transition={{ type: 'spring', stiffness: 320, damping: 28 }}
      className={cn(
        'relative overflow-hidden rounded-3xl transition-colors duration-300 hover:border-white/[0.18]',
        depthClass,
        prismClass,
        className
      )}
    >
      <div
        className="pointer-events-none absolute -inset-px z-0 transition-opacity duration-300"
        style={{
          opacity: coords.active ? 1 : 0,
          background: `radial-gradient(360px circle at ${coords.x}px ${coords.y}px, ${glowColor}, transparent 75%)`,
        }}
      />
      {children}
    </motion.div>
  );
}

export function BorderBeam({ className }: { className?: string }) {
  return (
    <div
      className={cn('pointer-events-none absolute inset-x-0 top-0 h-[1px] overflow-hidden', className)}
      aria-hidden="true"
    >
      <div className="w-1/2 h-full bg-gradient-to-r from-transparent via-violet-400/80 to-cyan-300/70 animate-border-shimmer" />
    </div>
  );
}

export function MotionReveal({
  children,
  delay = 0,
  className,
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.48, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function MotionPage({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerList({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, margin: '-40px' }}
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: 0.06,
          },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 14 },
        visible: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.42, ease: [0.22, 1, 0.36, 1] },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

const WAVE_HEIGHTS = [0.35, 0.72, 0.5, 0.95, 0.62, 0.85, 0.4, 0.78, 0.55, 0.9, 0.48, 0.68];

export function AudioWaveform({
  active = true,
  className,
}: {
  active?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('inline-flex items-center gap-[3px] h-5', className)} aria-hidden="true">
      {WAVE_HEIGHTS.map((base, idx) => (
        <motion.span
          key={idx}
          className="w-[3px] rounded-full bg-gradient-to-t from-violet-500 via-indigo-400 to-cyan-300"
          animate={
            active
              ? {
                  height: [`${Math.round(base * 45)}%`, `${Math.round(base * 100)}%`, `${Math.round(base * 40)}%`],
                  opacity: [0.65, 1, 0.7],
                }
              : { height: '28%', opacity: 0.4 }
          }
          transition={{
            duration: 1.1 + (idx % 4) * 0.22,
            repeat: Infinity,
            ease: 'easeInOut',
            delay: idx * 0.08,
          }}
        />
      ))}
    </div>
  );
}

interface TiltPrismCardProps {
  children: React.ReactNode;
  className?: string;
  active?: boolean;
  maxTilt?: number;
  glareColor?: string;
  scale?: number;
  borderRadius?: string;
}

export function TiltPrismCard({
  children,
  className,
  active = false,
  maxTilt = 7,
  glareColor = 'rgba(56, 189, 248, 0.22)',
  scale = 1.02,
  borderRadius = '1.25rem',
}: TiltPrismCardProps) {
  return (
    <Tilt
      tiltMaxAngleX={maxTilt}
      tiltMaxAngleY={maxTilt}
      perspective={950}
      scale={scale}
      transitionSpeed={900}
      glareEnable
      glareMaxOpacity={0.28}
      glareColor={glareColor}
      glarePosition="all"
      glareBorderRadius={borderRadius}
      className="h-full"
    >
      <div
        className={cn(
          'relative h-full overflow-hidden transition-all duration-300',
          active
            ? 'glass-floating prism-ring shadow-[0_22px_50px_-14px_rgba(139,92,246,0.55)]'
            : 'glass-recess prism-ring-subtle hover:glass-floating',
          className
        )}
      >
        {children}
      </div>
    </Tilt>
  );
}

export function LaserCornerReticles({
  colorClass = 'border-cyan-400/80',
  active = true,
}: {
  colorClass?: string;
  active?: boolean;
}) {
  return (
    <div className="pointer-events-none absolute inset-0 z-20" aria-hidden="true">
      <motion.span
        animate={active ? { opacity: [0.55, 1, 0.55], scale: [1, 1.04, 1] } : { opacity: 0.4 }}
        transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
        className={cn('absolute top-2.5 left-2.5 w-3.5 h-3.5 border-t-2 border-l-2 rounded-tl-md', colorClass)}
      />
      <motion.span
        animate={active ? { opacity: [0.55, 1, 0.55], scale: [1, 1.04, 1] } : { opacity: 0.4 }}
        transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut', delay: 0.65 }}
        className={cn('absolute top-2.5 right-2.5 w-3.5 h-3.5 border-t-2 border-r-2 rounded-tr-md', colorClass)}
      />
      <motion.span
        animate={active ? { opacity: [0.55, 1, 0.55], scale: [1, 1.04, 1] } : { opacity: 0.4 }}
        transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut', delay: 1.3 }}
        className={cn('absolute bottom-2.5 left-2.5 w-3.5 h-3.5 border-b-2 border-l-2 rounded-bl-md', colorClass)}
      />
      <motion.span
        animate={active ? { opacity: [0.55, 1, 0.55], scale: [1, 1.04, 1] } : { opacity: 0.4 }}
        transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut', delay: 1.95 }}
        className={cn('absolute bottom-2.5 right-2.5 w-3.5 h-3.5 border-b-2 border-r-2 rounded-br-md', colorClass)}
      />
    </div>
  );
}
