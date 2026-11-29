'use client';

import React from 'react';
import { cn } from '@/lib/utils';

interface ShimmerButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  shimmerColor?: string;
  shimmerSize?: string;
  borderRadius?: string;
  shimmerDuration?: string;
  background?: string;
  className?: string;
  children?: React.ReactNode;
  asChild?: boolean;
}

export function ShimmerButton({
  shimmerColor = '#7c3aed',
  shimmerSize = '0.08em',
  shimmerDuration = '2.5s',
  borderRadius = '9999px',
  background = 'linear-gradient(135deg, #7c3aed 0%, #4f46e5 50%, #06b6d4 100%)',
  className,
  children,
  ...props
}: ShimmerButtonProps) {
  return (
    <button
      style={
        {
          '--spread': '90deg',
          '--shimmer-color': shimmerColor,
          '--radius': borderRadius,
          '--speed': shimmerDuration,
          '--cut': shimmerSize,
          '--bg': background,
        } as React.CSSProperties
      }
      className={cn(
        'group relative z-0 flex cursor-pointer items-center justify-center gap-2 overflow-hidden whitespace-nowrap border border-white/10 px-5 py-2.5 text-white',
        'transform-gpu transition-transform duration-300 ease-in-out active:scale-95',
        'rounded-[var(--radius)]',
        '[background:var(--bg)] text-sm font-semibold',
        // shimmer overlay
        'before:absolute before:inset-0 before:z-[-1] before:overflow-hidden before:rounded-[var(--radius)]',
        'before:[background:conic-gradient(from_calc(270deg-calc(var(--spread)*0.5)),transparent_0,var(--shimmer-color)_var(--spread),transparent_var(--spread))]',
        'before:animate-shimmer-spin',
        // masked shimmer
        'after:absolute after:inset-[var(--cut)] after:z-[-1] after:rounded-[calc(var(--radius)-var(--cut))]',
        'after:[background:var(--bg)]',
        'shadow-[0_8px_32px_-6px_rgba(124,58,237,0.65)] hover:shadow-[0_12px_40px_-6px_rgba(124,58,237,0.85)]',
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}
