'use client';

import React from 'react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';

interface MovingBorderProps {
  children: React.ReactNode;
  duration?: number;
  className?: string;
  containerClassName?: string;
  borderClassName?: string;
  as?: React.ElementType;
  borderRadius?: string;
}

export function MovingBorder({
  children,
  duration = 2000,
  className,
  containerClassName,
  borderRadius = '1rem',
  as: Component = 'button',
  ...otherProps
}: MovingBorderProps & Record<string, unknown>) {
  return (
    <Component
      className={cn(
        'relative overflow-hidden p-[1px] group',
        containerClassName
      )}
      style={{ borderRadius }}
      {...otherProps}
    >
      <div
        className="absolute inset-0"
        style={{ borderRadius: `calc(${borderRadius} * 0.96)` }}
      >
        <motion.div
          className="absolute inset-0 h-[200%] w-[200%]"
          style={{
            background:
              'conic-gradient(from 0deg, transparent 0%, #7c3aed 15%, #06b6d4 30%, transparent 45%)',
            top: '-50%',
            left: '-50%',
          }}
          animate={{ rotate: 360 }}
          transition={{
            duration: duration / 1000,
            ease: 'linear',
            repeat: Infinity,
          }}
        />
      </div>
      <div
        className={cn('relative bg-[#0a0c16] text-white', className)}
        style={{ borderRadius: `calc(${borderRadius} * 0.96)` }}
      >
        {children}
      </div>
    </Component>
  );
}

// Badge component dùng Moving Border
export function MovingBorderBadge({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <MovingBorder
      as="div"
      borderRadius="9999px"
      duration={3000}
      containerClassName="cursor-default"
      className={cn('px-4 py-1.5 text-xs font-semibold', className)}
    >
      {children}
    </MovingBorder>
  );
}
