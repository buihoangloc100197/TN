'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  ChevronDown,
  CreditCard,
  Download,
  HelpCircle,
  LayoutGrid,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  Upload,
  User,
  Zap,
} from 'lucide-react';
import { DESKTOP_RELEASE } from '@/lib/desktopRelease';
import { useAppStore } from '@/store/useAppStore';
import { apiClient } from '@/lib/api';
import { formatRoleLabel, maskEmail } from '@/lib/formatters';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export function PublicNavbar({ transparent = false }: { transparent?: boolean }) {
  const router = useRouter();
  const { user: storeUser, hydrateAuth, clearSession, addToast } = useAppStore();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    hydrateAuth();
  }, [hydrateAuth]);

  const user = mounted ? storeUser : null;

  const handleLogout = async () => {
    try {
      await apiClient.post('/auth/logout');
    } catch {
      // Bỏ qua lỗi mạng khi dọn phiên cục bộ
    }
    clearSession();
    addToast({ type: 'info', title: 'Đã đăng xuất khỏi tài khoản ZOREN' });
    router.push('/');
  };

  const displayName = user?.ho_ten?.trim() || user?.ten_dang_nhap || 'Tài khoản';
  const avatarInitial = displayName.charAt(0).toUpperCase();

  const mainSiteUrl =
    process.env.NEXT_PUBLIC_MAIN_SITE_URL || 'https://zoren.lhutech.click/';
  const isAdminDomain =
    mounted &&
    typeof window !== 'undefined' &&
    window.location.hostname.toLowerCase().startsWith('adzoren.');

  return (
    <motion.header
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className={`sticky top-0 z-40 transition-colors ${
        transparent
          ? 'bg-[#0B1120]/95 backdrop-blur-2xl border-b border-white/[0.08]'
          : 'bg-[#0B1120]/95 backdrop-blur-2xl border-b border-white/[0.1]'
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 shrink-0">
          <div className="rounded-xl bg-white px-2.5 py-1 shadow-[0_4px_18px_-4px_rgba(255,255,255,0.35)] border border-white/80">
            <img
              src="/images/Logo_LHU_Vi.png"
              alt="Logo Trường Đại học Lạc Hồng"
              className="h-7 w-auto object-contain brightness-105 contrast-105"
            />
          </div>
          <span className="h-5 w-px bg-white/15 hidden sm:inline-block" />
          {isAdminDomain ? (
            <a href={mainSiteUrl} className="flex items-center gap-2.5 group shrink-0">
              <div className="relative">
                <div className="absolute -inset-1 rounded-xl bg-gradient-to-tr from-violet-500/35 to-cyan-400/25 blur-sm opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                <img
                  src="/images/logo.png"
                  alt="Logo ZOREN"
                  className="relative w-8 h-8 rounded-xl object-contain bg-[#101320] border border-white/15 p-0.5 shadow-sm"
                />
              </div>
              <span className="font-semibold text-[15px] tracking-tight text-white">ZOREN</span>
            </a>
          ) : (
            <Link href="/" className="flex items-center gap-2.5 group shrink-0">
              <div className="relative">
                <div className="absolute -inset-1 rounded-xl bg-gradient-to-tr from-violet-500/35 to-cyan-400/25 blur-sm opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                <img
                  src="/images/logo.png"
                  alt="Logo ZOREN"
                  className="relative w-8 h-8 rounded-xl object-contain bg-[#101320] border border-white/15 p-0.5 shadow-sm"
                />
              </div>
              <span className="font-semibold text-[15px] tracking-tight text-white">ZOREN</span>
            </Link>
          )}
        </div>

        <nav className="hidden md:flex items-center gap-1 rounded-full bg-white/[0.03] border border-white/[0.07] p-1 text-sm font-medium text-zinc-300">
          <Link
            href="/#quy-trinh"
            className="px-4 py-1.5 rounded-full hover:text-white hover:bg-white/[0.06] transition-all"
          >
            Quy trình
          </Link>
          <Link
            href="/#tinh-nang"
            className="px-4 py-1.5 rounded-full hover:text-white hover:bg-white/[0.06] transition-all"
          >
            Tính năng
          </Link>
          <Link
            href="/pricing"
            className="px-4 py-1.5 rounded-full hover:text-white hover:bg-white/[0.06] transition-all"
          >
            Bảng giá
          </Link>
          <Link
            href="/#tai-ung-dung"
            className="px-4 py-1.5 rounded-full text-cyan-300 hover:text-cyan-200 hover:bg-cyan-500/10 transition-all"
          >
            Tải App
          </Link>
        </nav>

        <div className="flex items-center gap-2.5">
          {user ? (
            <>
              <Link
                href="/pricing"
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.09] text-xs font-medium text-zinc-200 transition-all"
                title="Số dư phút xử lý còn lại"
              >
                <Zap className="w-3.5 h-3.5 text-emerald-400" />
                <span>
                  <strong className="text-white font-semibold">{user.so_phut_con_lai ?? 0}</strong> phút
                </span>
              </Link>

              <Link
                href="/dashboard"
                className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-violet-600 to-indigo-500 hover:from-violet-500 hover:to-indigo-400 text-white text-sm font-medium transition-all shadow-[0_6px_22px_-6px_rgba(124,58,237,0.75)]"
              >
                <LayoutGrid className="w-4 h-4" />
                <span>Không gian làm việc</span>
              </Link>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Menu tài khoản"
                    className="inline-flex items-center gap-2 pl-1.5 pr-3 py-1.5 rounded-full bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.1] text-sm font-medium text-zinc-100 transition-all outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40"
                  >
                    <span className="relative w-6 h-6 rounded-full bg-gradient-to-tr from-violet-600 to-cyan-500 flex items-center justify-center text-xs font-semibold text-white shrink-0">
                      {avatarInitial}
                      <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-[#06070d]" />
                    </span>
                    <span className="max-w-[130px] sm:max-w-[165px] truncate font-medium text-white">
                      {displayName}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  </button>
                </DropdownMenuTrigger>

                <DropdownMenuContent align="end" className="w-68">
                  <div className="px-3 py-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-white truncate">{displayName}</p>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-white/[0.07] text-zinc-200 border border-white/[0.1] shrink-0">
                        {formatRoleLabel(user.vai_tro)}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 truncate">
                      @{user.ten_dang_nhap} • {maskEmail(user.email)}
                    </p>
                    <div className="pt-1.5 flex items-center justify-between text-xs">
                      <span className="text-zinc-500">Số dư còn lại</span>
                      <span className="font-semibold text-emerald-400">
                        {user.so_phut_con_lai ?? 0} phút
                      </span>
                    </div>
                  </div>

                  <DropdownMenuSeparator />

                  <DropdownMenuLabel>Điều hướng nhanh</DropdownMenuLabel>
                  <DropdownMenuItem onSelect={() => router.push('/dashboard')}>
                    <LayoutGrid className="w-4 h-4 text-zinc-400" />
                    <span>Không gian làm việc</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => router.push('/upload')}>
                    <Upload className="w-4 h-4 text-zinc-400" />
                    <span>Tải video mới</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => router.push('/profile')}>
                    <User className="w-4 h-4 text-zinc-400" />
                    <span>Hồ sơ tài khoản</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => router.push('/billing/history')}>
                    <CreditCard className="w-4 h-4 text-zinc-400" />
                    <span>Nạp phút & Giao dịch</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => router.push('/settings/security')}>
                    <ShieldAlert className="w-4 h-4 text-zinc-400" />
                    <span>Bảo mật</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => router.push('/support')}>
                    <HelpCircle className="w-4 h-4 text-zinc-400" />
                    <span>Hỗ trợ</span>
                  </DropdownMenuItem>

                  {user.vai_tro === 'quan_tri_vien' && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onSelect={() => router.push('/admin/users')}
                        className="text-amber-300 focus:text-amber-200"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        <span>Quản trị hệ thống</span>
                      </DropdownMenuItem>
                    </>
                  )}

                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={handleLogout}
                    className="text-rose-400 focus:text-rose-300 focus:bg-rose-500/10"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Đăng xuất</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <>
              <Link
                href="/sign-in"
                className="inline-flex items-center px-3.5 sm:px-4 py-2 rounded-full border border-white/20 bg-white/[0.06] hover:bg-white/[0.12] text-xs sm:text-sm font-semibold text-white transition-all whitespace-nowrap"
              >
                Đăng nhập
              </Link>
              <a
                href={DESKTOP_RELEASE.downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-full bg-gradient-to-r from-cyan-400 to-indigo-500 hover:from-cyan-300 hover:to-indigo-400 text-slate-950 text-xs sm:text-sm font-bold transition-all shadow-[0_6px_22px_-6px_rgba(34,211,238,0.65)] whitespace-nowrap"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Tải App (.exe)</span>
                <span className="sm:hidden">Tải App</span>
              </a>
            </>
          )}
        </div>
      </div>
    </motion.header>
  );
}
