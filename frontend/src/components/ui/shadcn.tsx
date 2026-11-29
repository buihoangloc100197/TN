'use client';

import React from 'react';
import { cn } from '@/lib/utils';

// ============================================================
// shadcn/ui-style Button Component
// ============================================================
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'destructive' | 'outline' | 'ghost' | 'link' | 'violet' | 'cyan';
  size?: 'default' | 'sm' | 'lg' | 'icon';
  asChild?: boolean;
}

const buttonVariants = {
  default: 'bg-violet-600 text-white hover:bg-violet-500 shadow-[0_6px_20px_-4px_rgba(124,58,237,0.6)]',
  destructive: 'bg-rose-600 text-white hover:bg-rose-500',
  outline: 'border border-white/15 bg-transparent text-zinc-100 hover:bg-white/[0.06] hover:border-white/25',
  ghost: 'bg-transparent text-zinc-300 hover:bg-white/[0.05] hover:text-white',
  link: 'underline-offset-4 hover:underline text-violet-400',
  violet:
    'bg-gradient-to-r from-violet-600 via-violet-500 to-indigo-500 text-white hover:brightness-110 shadow-[0_8px_24px_-6px_rgba(124,58,237,0.75)]',
  cyan: 'bg-gradient-to-r from-cyan-500 to-sky-500 text-white hover:brightness-110 shadow-[0_8px_24px_-6px_rgba(6,182,212,0.6)]',
};

const buttonSizes = {
  default: 'h-10 px-5 py-2 text-sm',
  sm: 'h-8 rounded-lg px-3.5 text-xs',
  lg: 'h-12 rounded-2xl px-8 text-base',
  icon: 'h-10 w-10',
};

export function Button({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: ButtonProps) {
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold ring-offset-background transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50',
        buttonVariants[variant],
        buttonSizes[size],
        className
      )}
      {...props}
    />
  );
}

// ============================================================
// shadcn/ui-style Card Components
// ============================================================
interface CardProps extends React.HTMLAttributes<HTMLDivElement> {}

export function Card({ className, ...props }: CardProps) {
  return (
    <div
      className={cn(
        'rounded-3xl border border-white/[0.09] bg-white/[0.03] backdrop-blur-xl shadow-xl',
        className
      )}
      {...props}
    />
  );
}

export function CardHeader({ className, ...props }: CardProps) {
  return <div className={cn('flex flex-col space-y-1.5 p-6', className)} {...props} />;
}

export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={cn('text-lg font-semibold leading-none tracking-tight text-white', className)}
      {...props}
    />
  );
}

export function CardDescription({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-sm text-zinc-400', className)} {...props} />;
}

export function CardContent({ className, ...props }: CardProps) {
  return <div className={cn('p-6 pt-0', className)} {...props} />;
}

export function CardFooter({ className, ...props }: CardProps) {
  return <div className={cn('flex items-center p-6 pt-0', className)} {...props} />;
}

// ============================================================
// Badge Component
// ============================================================
interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'secondary' | 'success' | 'warning' | 'error' | 'violet' | 'cyan';
}

const badgeVariants = {
  default: 'border-white/15 bg-white/[0.06] text-zinc-200',
  secondary: 'border-zinc-700 bg-zinc-800/70 text-zinc-300',
  success: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  warning: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  error: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  violet: 'border-violet-500/30 bg-violet-500/10 text-violet-300',
  cyan: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300',
};

export function Badge({ className, variant = 'default', ...props }: BadgeProps) {
  return (
    <div
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors',
        badgeVariants[variant],
        className
      )}
      {...props}
    />
  );
}

// ============================================================
// Input Component
// ============================================================
interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {}

export function Input({ className, ...props }: InputProps) {
  return (
    <input
      className={cn(
        'flex h-10 w-full rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-2 text-sm text-zinc-100 ring-offset-background',
        'placeholder:text-zinc-500',
        'focus-visible:outline-none focus-visible:border-violet-500/50 focus-visible:ring-2 focus-visible:ring-violet-500/20',
        'disabled:cursor-not-allowed disabled:opacity-50',
        'transition-all duration-200',
        'backdrop-blur-sm',
        className
      )}
      {...props}
    />
  );
}

// ============================================================
// Select Component
// ============================================================
interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {}

export function Select({ className, ...props }: SelectProps) {
  return (
    <select
      className={cn(
        'flex h-10 w-full appearance-none rounded-2xl border border-white/[0.08] bg-[#0e1120] px-4 py-2 text-sm text-zinc-100',
        'focus-visible:outline-none focus-visible:border-violet-500/50 focus-visible:ring-2 focus-visible:ring-violet-500/20',
        'disabled:cursor-not-allowed disabled:opacity-50',
        'transition-all duration-200 cursor-pointer',
        className
      )}
      {...props}
    />
  );
}

// ============================================================
// Progress Component
// ============================================================
interface ProgressProps extends React.HTMLAttributes<HTMLDivElement> {
  value?: number;
  max?: number;
  variant?: 'default' | 'success' | 'warning';
}

export function Progress({ className, value = 0, max = 100, variant = 'default', ...props }: ProgressProps) {
  const pct = Math.min(100, Math.max(0, (value / max) * 100));
  const trackVariants = {
    default: 'from-violet-500 to-indigo-400',
    success: 'from-emerald-500 to-teal-400',
    warning: 'from-amber-500 to-orange-400',
  };
  return (
    <div
      className={cn('relative h-2 w-full overflow-hidden rounded-full bg-white/[0.06]', className)}
      {...props}
    >
      <div
        className={cn(
          'h-full rounded-full bg-gradient-to-r transition-all duration-700 ease-out',
          trackVariants[variant]
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

// ============================================================
// Separator Component
// ============================================================
interface SeparatorProps extends React.HTMLAttributes<HTMLHRElement> {
  orientation?: 'horizontal' | 'vertical';
}

export function Separator({ className, orientation = 'horizontal', ...props }: SeparatorProps) {
  return (
    <hr
      className={cn(
        'shrink-0 border-white/[0.07]',
        orientation === 'horizontal' ? 'h-[1px] w-full border-t' : 'h-full w-[1px] border-l',
        className
      )}
      {...props}
    />
  );
}

// ============================================================
// Avatar Component  
// ============================================================
interface AvatarProps {
  name?: string;
  src?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  online?: boolean;
}

export function Avatar({ name, src, size = 'md', className, online }: AvatarProps) {
  const sizes = { sm: 'w-7 h-7 text-xs', md: 'w-9 h-9 text-sm', lg: 'w-12 h-12 text-base' };
  const initial = (name || 'U').charAt(0).toUpperCase();
  return (
    <div className={cn('relative shrink-0', className)}>
      {src ? (
        <img
          src={src}
          alt={name || 'Avatar'}
          className={cn('rounded-xl object-cover ring-1 ring-white/15', sizes[size])}
        />
      ) : (
        <div
          className={cn(
            'rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 flex items-center justify-center font-bold text-white ring-1 ring-violet-500/40',
            sizes[size]
          )}
        >
          {initial}
        </div>
      )}
      {online && (
        <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#06070d]" />
      )}
    </div>
  );
}

// ============================================================
// Label Component
// ============================================================
export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn(
        'text-sm font-medium text-zinc-200 leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70',
        className
      )}
      {...props}
    />
  );
}

// ============================================================
// Stat Card — MagicCard style
// ============================================================
interface StatCardProps {
  label: string;
  value: React.ReactNode;
  icon: React.ReactNode;
  iconColor?: string;
  action?: React.ReactNode;
  className?: string;
}

export function StatCard({ label, value, icon, iconColor = 'violet', action, className }: StatCardProps) {
  const colors: Record<string, string> = {
    violet: 'bg-violet-500/10 border-violet-500/20 text-violet-400',
    emerald: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400',
    sky: 'bg-sky-500/10 border-sky-500/20 text-sky-400',
    amber: 'bg-amber-500/10 border-amber-500/20 text-amber-400',
    cyan: 'bg-cyan-500/10 border-cyan-500/20 text-cyan-400',
  };

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-3xl border border-white/[0.09]',
        'bg-gradient-to-br from-white/[0.055] to-white/[0.015]',
        'backdrop-blur-xl p-5 flex items-start justify-between',
        'transition-all duration-300 hover:border-white/[0.14] hover:shadow-xl group',
        className
      )}
    >
      {/* glow on hover */}
      <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none bg-gradient-to-br from-violet-600/5 to-transparent rounded-3xl" />
      <div className="relative z-10">
        <p className="text-sm text-zinc-400 font-medium">{label}</p>
        <div className="flex items-baseline gap-3 mt-2">{value}</div>
        {action && <div className="mt-1">{action}</div>}
      </div>
      <div
        className={cn(
          'relative z-10 w-10 h-10 rounded-xl border flex items-center justify-center shrink-0',
          colors[iconColor] || colors.violet
        )}
      >
        {icon}
      </div>
    </div>
  );
}
