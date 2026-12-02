'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { AuroraOrbBackdrop, BorderBeam, MotionPage } from '@/components/ui/motion-primitives';
import { Spotlight } from '@/components/ui/spotlight';
import { motion } from 'framer-motion';

interface AuthShellProps {
  children: React.ReactNode;
  backHref?: string;
  backLabel?: string;
}

export function AuthShell({
  children,
  backHref = '/',
  backLabel = 'Trang chủ',
}: AuthShellProps) {
  return (
    <div className="relative min-h-screen bg-[#06070d] text-zinc-100 flex flex-col justify-center items-center p-5 sm:p-8 overflow-x-hidden">
      <AuroraOrbBackdrop />
      
      {/* Spotlight effect */}
      <Spotlight
        className="-top-40 left-0 md:left-60 md:-top-20"
        fill="#7c3aed"
      />

      {/* Grid pattern */}
      <div
        className="pointer-events-none fixed inset-0 bg-grid-pattern [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_75%)] z-0 opacity-40"
        aria-hidden="true"
      />

      {/* Animated orb blobs */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        <motion.div
          className="absolute w-[500px] h-[500px] rounded-full blur-[120px] opacity-[0.08]"
          style={{ background: 'radial-gradient(circle, #7c3aed, #4f46e5)', top: '-10%', left: '-10%' }}
          animate={{ x: [0, 30, 0], y: [0, -20, 0] }}
          transition={{ duration: 12, repeat: Infinity, ease: 'easeInOut' }}
        />
        <motion.div
          className="absolute w-[400px] h-[400px] rounded-full blur-[100px] opacity-[0.06]"
          style={{ background: 'radial-gradient(circle, #06b6d4, #0ea5e9)', bottom: '-5%', right: '-5%' }}
          animate={{ x: [0, -25, 0], y: [0, 15, 0] }}
          transition={{ duration: 15, repeat: Infinity, ease: 'easeInOut', delay: 3 }}
        />
      </div>

      <MotionPage className="relative z-10 w-full max-w-md space-y-6">
        {/* Top bar */}
        <div className="flex items-center justify-between px-1">
          {backHref === '/' &&
          typeof window !== 'undefined' &&
          window.location.hostname.toLowerCase().startsWith('adzoren.') ? (
            <a
              href={process.env.NEXT_PUBLIC_MAIN_SITE_URL || 'https://zoren.lhutech.click/'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-zinc-300 hover:text-white transition-all duration-200"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{backLabel}</span>
            </a>
          ) : (
            <Link
              href={backHref}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-zinc-300 hover:text-white transition-all duration-200"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{backLabel}</span>
            </Link>
          )}

          {typeof window !== 'undefined' &&
          window.location.hostname.toLowerCase().startsWith('adzoren.') ? (
            <a
              href={process.env.NEXT_PUBLIC_MAIN_SITE_URL || 'https://zoren.lhutech.click/'}
              className="flex items-center gap-2.5 group"
            >
              <div className="relative">
                <img
                  src="/images/logo.png"
                  alt="Logo ZOREN"
                  className="w-9 h-9 rounded-xl object-contain bg-[#101320] border border-white/15 p-0.5 shadow-sm transition-transform group-hover:scale-105"
                />
                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-violet-500 ring-2 ring-[#06070d]" />
              </div>
              <div>
                <span className="text-sm font-bold tracking-wider text-white block leading-none">ZOREN</span>
                <span className="text-[9px] text-cyan-300 block mt-0.5 font-medium">Về trang chủ ↗</span>
              </div>
            </a>
          ) : (
            <Link href="/" className="flex items-center gap-2.5 group">
              <div className="relative">
                <img
                  src="/images/logo.png"
                  alt="Logo ZOREN"
                  className="w-9 h-9 rounded-xl object-contain bg-[#101320] border border-white/15 p-0.5 shadow-sm transition-transform group-hover:scale-105"
                />
                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-violet-500 ring-2 ring-[#06070d]" />
              </div>
              <div>
                <span className="text-sm font-bold tracking-wider text-white block leading-none">ZOREN</span>
                <span className="text-[9px] text-zinc-500 block mt-0.5 font-medium">AI Studio</span>
              </div>
            </Link>
          )}
        </div>

        {/* Auth card — glass surface with BorderBeam + Moving Border glow */}
        <div className="relative overflow-hidden rounded-3xl">
          {/* Outer glow ring */}
          <div className="absolute inset-0 rounded-3xl bg-gradient-to-br from-violet-600/15 via-transparent to-cyan-600/8 blur-sm pointer-events-none" />
          
          {/* Card body */}
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-white/[0.07] via-white/[0.03] to-white/[0.01] border border-white/[0.1] backdrop-blur-2xl shadow-2xl p-7 sm:p-8 space-y-6">
            <BorderBeam />
            
            {/* Inner top glow */}
            <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-violet-500/50 to-transparent" />
            
            {children}
          </div>
        </div>
        
        {/* Bottom legal text */}
        <p className="text-center text-[11px] text-zinc-600 px-4">
          Bằng cách đăng nhập, bạn đồng ý với{' '}
          <span className="text-zinc-500 hover:text-violet-400 cursor-pointer transition-colors">Điều khoản dịch vụ</span>
          {' '}&{' '}
          <span className="text-zinc-500 hover:text-violet-400 cursor-pointer transition-colors">Chính sách bảo mật</span>
          {' '}của ZOREN AI
        </p>
      </MotionPage>

      {/* Logo Trường Đại học Lạc Hồng (LHU) sáng rõ ở góc cao bên trên */}
      <div className="fixed top-4 left-4 z-30 rounded-2xl bg-white px-3.5 py-2 shadow-[0_8px_28px_-6px_rgba(255,255,255,0.3)] border border-white/80">
        <img
          src="/images/Logo_LHU_Vi.png"
          alt="Logo Trường Đại học Lạc Hồng"
          className="h-9 sm:h-10 w-auto object-contain brightness-105 contrast-105"
        />
      </div>
    </div>
  );
}
