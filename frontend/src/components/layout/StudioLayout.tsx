'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { RingProgress, Tooltip } from '@mantine/core';
import {
  LayoutGrid,
  Upload,
  Cpu,
  PlayCircle,
  CreditCard,
  History,
  LifeBuoy,
  UserCog,
  Users,
  Activity,
  LogOut,
  Zap,
  TicketCheck,
  Menu,
  X,
  ChevronRight,
  User,
  ChevronDown,
  ShieldCheck,
  Sparkles,
  Film,
  TrendingUp,
  RotateCcw,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { formatRoleLabel, maskEmail } from '@/lib/formatters';
import { AuroraOrbBackdrop, MotionPage } from '@/components/ui/motion-primitives';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Avatar, Badge, Progress, Separator } from '@/components/ui/shadcn';
import { cn } from '@/lib/utils';

interface StudioLayoutProps {
  children: React.ReactNode;
  requireAdmin?: boolean;
}

const PAGE_TITLES: Record<string, { group: string; title: string }> = {
  '/dashboard': { group: 'Không gian làm việc', title: 'Tổng quan dự án' },
  '/upload': { group: 'Không gian làm việc', title: 'Tải video lên' },
  '/pipeline/progress': { group: 'Không gian làm việc', title: 'Tiến trình xử lý' },
  '/result': { group: 'Không gian làm việc', title: 'Kho thành phẩm' },
  '/pricing': { group: 'Dịch vụ & Tài khoản', title: 'Gói cước & Nạp phút' },
  '/checkout': { group: 'Dịch vụ & Tài khoản', title: 'Thanh toán đơn hàng' },
  '/billing/history': { group: 'Dịch vụ & Tài khoản', title: 'Lịch sử giao dịch' },
  '/support': { group: 'Dịch vụ & Tài khoản', title: 'Hỗ trợ kỹ thuật' },
  '/profile': { group: 'Dịch vụ & Tài khoản', title: 'Hồ sơ cá nhân' },
  '/settings/security': { group: 'Dịch vụ & Tài khoản', title: 'Bảo mật & Mật khẩu' },
  '/admin/users': { group: 'Quản trị hệ thống', title: 'Quản lý người dùng' },
  '/admin/videos': { group: 'Quản trị hệ thống', title: 'Quản lý video đã tạo' },
  '/admin/revenue': { group: 'Quản trị hệ thống', title: 'Doanh thu & Nạp tiền' },
  '/admin/refunds': { group: 'Quản trị hệ thống', title: 'Hoàn trả Credit sự cố' },
  '/admin/tickets': { group: 'Quản trị hệ thống', title: 'Xử lý yêu cầu hỗ trợ' },
  '/admin/logs': { group: 'Quản trị hệ thống', title: 'Nhật ký hệ thống' },
};

export function StudioLayout({ children, requireAdmin = false }: StudioLayoutProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { user, isLoadingAuth, hydrateAuth, clearSession, toasts, removeToast } = useAppStore();

  useEffect(() => { hydrateAuth(); }, [hydrateAuth]);
  useEffect(() => { setMobileMenuOpen(false); }, [pathname]);
  const isAdminAccount = user?.vai_tro === 'quan_tri_vien';

  useEffect(() => {
    if (!isLoadingAuth && !user) {
      router.push('/sign-in');
    } else if (!isLoadingAuth && user && requireAdmin && user.vai_tro !== 'quan_tri_vien') {
      router.push('/dashboard');
    } else if (!isLoadingAuth && user && user.vai_tro === 'quan_tri_vien') {
      const restrictedForAdmin = [
        '/dashboard',
        '/upload',
        '/pipeline',
        '/result',
        '/pricing',
        '/checkout',
        '/billing',
      ];
      if (restrictedForAdmin.some((p) => pathname === p || pathname.startsWith(p + '/'))) {
        router.replace('/admin/users');
      }
    }
  }, [isLoadingAuth, user, requireAdmin, pathname, router]);

  const handleLogout = () => { clearSession(); router.push('/sign-in'); };

  const quotaRemain = user?.so_phut_con_lai ?? 0;
  const quotaTotal = Math.max(user?.tong_so_phut_da_mua ?? 60, quotaRemain, 1);
  const quotaPercent = Math.min(100, Math.round((quotaRemain / quotaTotal) * 100));
  const quotaVariant = quotaPercent > 50 ? 'success' : quotaPercent > 20 ? 'warning' : 'default';

  const workspaceNav = [
    { href: '/dashboard', label: 'Tổng quan', icon: LayoutGrid },
    { href: '/upload', label: 'Tải video lên', icon: Upload },
    { href: '/pipeline/progress', label: 'Tiến trình xử lý', icon: Cpu },
    { href: '/result', label: 'Kho thành phẩm', icon: PlayCircle },
  ];

  const accountNav = [
    { href: '/pricing', label: 'Gói cước & Nạp phút', icon: CreditCard },
    { href: '/billing/history', label: 'Lịch sử giao dịch', icon: History },
    { href: '/support', label: 'Hỗ trợ kỹ thuật', icon: LifeBuoy },
    { href: '/profile', label: 'Hồ sơ & Bảo mật', icon: UserCog, matchPrefixes: ['/profile', '/settings/security'] },
  ];

  const adminNav = [
    { href: '/admin/users', label: 'Quản lý người dùng', icon: Users },
    { href: '/admin/videos', label: 'Quản lý video', icon: Film },
    { href: '/admin/revenue', label: 'Doanh thu & Nạp tiền', icon: TrendingUp },
    { href: '/admin/refunds', label: 'Hoàn trả Credit sự cố', icon: RotateCcw },
    { href: '/admin/tickets', label: 'Yêu cầu hỗ trợ', icon: TicketCheck },
    { href: '/admin/logs', label: 'Nhật ký hệ thống', icon: Activity },
  ];

  const currentMeta = PAGE_TITLES[pathname] || { group: 'Không gian làm việc', title: 'ZOREN' };

  const isNavActive = (href: string, matchPrefixes?: string[]) => {
    const cleanPath = (pathname || '').replace(/\/+$/, '') || '/';
    if (matchPrefixes?.some((p) => cleanPath === p || cleanPath.startsWith(p + '/'))) return true;
    if (href === '/pricing' && cleanPath.startsWith('/checkout')) return true;
    if (href === '/pipeline/progress') {
      return cleanPath === '/pipeline/progress' || cleanPath.startsWith('/pipeline/');
    }
    return cleanPath === href;
  };

  const NavItem = ({
    href,
    label,
    icon: Icon,
    active,
    isAdmin = false,
  }: {
    href: string;
    label: string;
    icon: React.ElementType;
    active: boolean;
    isAdmin?: boolean;
  }) => (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'relative flex items-center gap-3 px-3 py-2.5 rounded-2xl text-sm font-medium transition-colors duration-150 group',
        active
          ? isAdmin
            ? 'text-amber-100'
            : 'text-white'
          : isAdmin
          ? 'text-zinc-400 hover:text-amber-200 hover:bg-amber-500/[0.06]'
          : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
      )}
    >
      {active && (
        <span
          className={cn(
            'absolute inset-0 rounded-2xl',
            isAdmin
              ? 'bg-gradient-to-r from-amber-500/20 to-orange-500/10 border border-amber-400/35'
              : 'bg-gradient-to-r from-violet-600/25 via-indigo-500/12 to-cyan-500/10 border border-violet-400/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
          )}
        />
      )}
      {active && (
        <span
          className={cn(
            'absolute left-0 top-2 bottom-2 w-1 rounded-r-full z-20',
            isAdmin ? 'bg-amber-400' : 'bg-gradient-to-b from-violet-400 to-cyan-400'
          )}
        />
      )}
      <span
        className={cn(
          'relative z-10 w-7 h-7 rounded-xl flex items-center justify-center shrink-0 transition-colors',
          active
            ? isAdmin
              ? 'bg-amber-500/20 text-amber-300'
              : 'bg-violet-500/20 text-violet-300'
            : 'bg-white/[0.03] text-zinc-500 group-hover:text-zinc-300'
        )}
      >
        <Icon className="w-3.5 h-3.5" />
      </span>
      <span className="relative z-10 truncate">{label}</span>
    </Link>
  );

  const mainSiteUrl =
    process.env.NEXT_PUBLIC_MAIN_SITE_URL || 'https://zoren.lhutech.click/';
  const isAdminDomain =
    typeof window !== 'undefined' &&
    window.location.hostname.toLowerCase().startsWith('adzoren.');

  const sidebarContent = (
    <div className="flex flex-col h-full py-4">
      {/* Brand */}
      <div className="flex items-center justify-between px-4 pb-4 border-b border-white/[0.06]">
        {isAdminDomain ? (
          <a href={mainSiteUrl} className="flex items-center gap-2.5 group">
            <div className="relative">
              <img
                src="/images/logo.png"
                alt="Logo ZOREN"
                className="w-9 h-9 rounded-xl object-cover border border-white/15 shadow-sm shrink-0"
              />
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#090b14]" />
            </div>
            <div>
              <span className="text-[15px] font-bold tracking-wider text-white block leading-none">ZOREN</span>
              <span className="text-[10px] text-cyan-300/90 block mt-1 leading-none font-semibold">Về trang chủ ZOREN ↗</span>
            </div>
          </a>
        ) : (
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="relative">
              <img
                src="/images/logo.png"
                alt="Logo ZOREN"
                className="w-9 h-9 rounded-xl object-cover border border-white/15 shadow-sm shrink-0"
              />
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#090b14]" />
            </div>
            <div>
              <span className="text-[15px] font-bold tracking-wider text-white block leading-none">ZOREN</span>
              <span className="text-[10px] text-violet-300/80 block mt-1 leading-none font-semibold">Studio AI</span>
            </div>
          </Link>
        )}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-white/5 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Nav groups */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {isAdminAccount ? (
          <>
            <div className="space-y-1">
              <p className="text-[10px] font-semibold text-amber-500/80 uppercase tracking-widest px-3 mb-2">
                Quản trị hệ thống
              </p>
              {adminNav.map((item) => (
                <NavItem
                  key={item.href}
                  href={item.href}
                  label={item.label}
                  icon={item.icon}
                  active={isNavActive(item.href)}
                  isAdmin
                />
              ))}
            </div>

            <Separator />

            <div className="space-y-1">
              <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-widest px-3 mb-2">
                Tài khoản quản trị
              </p>
              <NavItem
                href="/profile"
                label="Hồ sơ & Bảo mật"
                icon={UserCog}
                active={isNavActive('/profile', ['/profile', '/settings/security'])}
              />
            </div>
          </>
        ) : (
          <>
            <div className="space-y-1">
              <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-widest px-3 mb-2">
                Không gian làm việc
              </p>
              {workspaceNav.map((item) => (
                <NavItem
                  key={item.href}
                  href={item.href}
                  label={item.label}
                  icon={item.icon}
                  active={isNavActive(item.href)}
                />
              ))}
            </div>

            <Separator />

            <div className="space-y-1">
              <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-widest px-3 mb-2">
                Dịch vụ & Tài khoản
              </p>
              {accountNav.map((item) => (
                <NavItem
                  key={item.href}
                  href={item.href}
                  label={item.label}
                  icon={item.icon}
                  active={isNavActive(item.href, item.matchPrefixes)}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {/* Footer — Mantine RingProgress Quota (chỉ hiển thị cho khách hàng) + User */}
      <div className="px-3 pt-3 border-t border-white/[0.06] space-y-3">
        {!isAdminAccount && (
          <div className="rounded-2xl bg-gradient-to-br from-violet-600/12 via-indigo-600/5 to-cyan-600/8 border border-violet-500/20 p-3 space-y-2.5">
            <div className="flex items-center gap-3">
              <RingProgress
                size={52}
                thickness={5}
                roundCaps
                sections={[{ value: quotaPercent, color: quotaPercent > 50 ? 'teal' : 'violet' }]}
                label={
                  <span className="block text-center text-[10px] font-bold text-white">
                    {quotaPercent}%
                  </span>
                }
              />
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-medium text-zinc-400 flex items-center gap-1">
                  <Zap className="w-3 h-3 text-violet-400" />
                  Thời lượng còn
                </p>
                <p className="text-sm font-bold text-white truncate">{quotaRemain} phút</p>
              </div>
            </div>
            <Link
              href="/pricing"
              className="block w-full text-center py-1.5 rounded-xl bg-violet-600/25 hover:bg-violet-600/40 border border-violet-400/30 text-[11px] font-semibold text-violet-100 transition-all"
            >
              Nạp thêm phút →
            </Link>
          </div>
        )}

        <div className="flex items-center gap-2.5 px-1 py-1">
          <Avatar name={user?.ho_ten || user?.ten_dang_nhap} size="sm" online className="shrink-0" />
          <Link href="/profile" className="flex-1 min-w-0 group">
            <p className="text-sm font-semibold text-zinc-100 group-hover:text-white truncate leading-tight transition-colors">
              {user?.ho_ten || user?.ten_dang_nhap || 'Đang tải...'}
            </p>
            <p className="text-[10px] text-zinc-500 truncate leading-tight mt-0.5">
              {formatRoleLabel(user?.vai_tro)}
            </p>
          </Link>
          <Tooltip label="Đăng xuất" position="top" withArrow>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Đăng xuất"
              className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-all shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </Tooltip>
        </div>
      </div>
    </div>
  );

  return (
    <div className="relative min-h-screen bg-[#06070d] text-zinc-100 grid grid-cols-1 lg:grid-cols-[264px_1fr]">
      <AuroraOrbBackdrop subtle />
      <div
        className="pointer-events-none fixed inset-0 bg-grid-pattern opacity-35 z-0"
        aria-hidden="true"
      />

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex flex-col relative z-10 bg-[#090b14]/85 backdrop-blur-2xl border-r border-white/[0.07] lg:sticky lg:top-0 lg:h-screen overflow-hidden">
        <div className="relative z-10 flex flex-col h-full">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/75 backdrop-blur-sm"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 340, damping: 32 }}
              className="relative z-10 w-72 max-w-[88vw] bg-[#0a0b15]/98 backdrop-blur-2xl border-r border-white/[0.09] h-full overflow-y-auto"
            >
              {sidebarContent}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main content */}
      <div className="relative z-10 flex flex-col min-w-0">
        {/* Sleek Studio Command Header */}
        <header className="h-16 border-b border-white/[0.07] bg-[#07080f]/75 backdrop-blur-2xl px-5 lg:px-8 flex items-center justify-between sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 -ml-1 rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 transition-all"
            >
              <Menu className="w-5 h-5" />
            </button>
            <nav className="flex items-center gap-2 text-sm truncate">
              <span className="text-zinc-500 hidden sm:inline text-xs">{currentMeta.group}</span>
              <ChevronRight className="w-3.5 h-3.5 text-zinc-700 hidden sm:inline shrink-0" />
              <span className="font-semibold text-white truncate">{currentMeta.title}</span>
            </nav>
          </div>

          {/* Quick Studio Actions Bar (chỉ hiển thị cho khách hàng, Admin chỉ chuyên quản trị) */}
          {!isAdminAccount && (
            <div className="hidden xl:flex items-center gap-1.5 rounded-full bg-white/[0.03] border border-white/[0.07] p-1">
              <Link
                href="/upload"
                className={cn(
                  'px-3 py-1 rounded-full text-xs font-medium transition-colors flex items-center gap-1.5',
                  pathname === '/upload' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-white'
                )}
              >
                <Upload className="w-3 h-3" />
                <span>Tải video</span>
              </Link>
              <Link
                href="/pipeline/progress"
                className={cn(
                  'px-3 py-1 rounded-full text-xs font-medium transition-colors flex items-center gap-1.5',
                  pathname.startsWith('/pipeline') ? 'bg-cyan-600 text-white' : 'text-zinc-400 hover:text-white'
                )}
              >
                <Cpu className="w-3 h-3" />
                <span>5 Bước AI</span>
              </Link>
              <Link
                href="/result"
                className={cn(
                  'px-3 py-1 rounded-full text-xs font-medium transition-colors flex items-center gap-1.5',
                  pathname === '/result' ? 'bg-emerald-600 text-white' : 'text-zinc-400 hover:text-white'
                )}
              >
                <PlayCircle className="w-3 h-3" />
                <span>Thành phẩm</span>
              </Link>
            </div>
          )}

          <div className="flex items-center gap-2.5 shrink-0">
            {isAdminAccount ? (
              <span className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-amber-500/15 border border-amber-400/30 text-xs font-semibold text-amber-200">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
                <span>Chế độ Quản trị</span>
              </span>
            ) : (
              <Link
                href="/pricing"
                className="hidden sm:flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-gradient-to-r from-violet-600/15 to-cyan-600/10 hover:from-violet-600/25 hover:to-cyan-600/20 border border-violet-500/25 text-xs font-medium text-zinc-200 transition-all"
              >
                <Sparkles className="w-3.5 h-3.5 text-violet-400" />
                <span>
                  Số dư: <strong className="text-white">{quotaRemain} phút</strong>
                </span>
              </Link>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="flex items-center gap-2 h-9 pl-2 pr-3 rounded-xl bg-[#111320] hover:bg-[#161828] border border-white/[0.08] hover:border-violet-500/30 text-xs font-medium text-zinc-200 transition-all outline-none"
                >
                  <Avatar name={user?.ho_ten || user?.ten_dang_nhap} size="sm" online />
                  <div className="hidden sm:flex flex-col text-left leading-none">
                    <span className="font-semibold text-white truncate max-w-[110px] text-[12px]">
                      {user?.ho_ten || user?.ten_dang_nhap || 'Tài khoản'}
                    </span>
                    <span className="text-[10px] text-zinc-500 mt-0.5">{formatRoleLabel(user?.vai_tro)}</span>
                  </div>
                  <ChevronDown className="w-3 h-3 text-zinc-500" />
                </button>
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" className="w-72 p-2">
                <div className="flex items-center gap-3 px-2 py-2.5">
                  <Avatar name={user?.ho_ten || user?.ten_dang_nhap} size="lg" online />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-white text-sm truncate">
                        {user?.ho_ten || user?.ten_dang_nhap || 'Người dùng'}
                      </p>
                      <Badge variant="violet" className="text-[9px] px-1.5 py-0.5 shrink-0">
                        {formatRoleLabel(user?.vai_tro)}
                      </Badge>
                    </div>
                    <p className="text-xs text-zinc-500 truncate mt-0.5">
                      @{user?.ten_dang_nhap} · {maskEmail(user?.email)}
                    </p>
                  </div>
                </div>

                <div className="mx-1 mb-2 rounded-2xl bg-[#090a10]/90 border border-white/[0.06] p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-400 flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-violet-400" />
                      Thời lượng còn lại
                    </span>
                    <span className="font-bold text-emerald-400">{quotaRemain} phút</span>
                  </div>
                  <Progress value={quotaRemain} max={quotaTotal} variant={quotaVariant} className="h-1" />
                  <div className="flex justify-between text-[10px] text-zinc-600">
                    <span>Đã nạp: {user?.tong_so_phut_da_mua ?? 0} phút</span>
                    <span>Đã dùng: {user?.so_phut_da_su_dung ?? 0} phút</span>
                  </div>
                </div>

                <DropdownMenuItem onSelect={() => router.push('/profile')}>
                  <User className="w-4 h-4 text-zinc-400" />
                  <span>Hồ sơ tài khoản</span>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => router.push('/result')}>
                  <PlayCircle className="w-4 h-4 text-zinc-400" />
                  <span>Kho thành phẩm</span>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => router.push('/billing/history')}>
                  <History className="w-4 h-4 text-zinc-400" />
                  <span>Lịch sử nạp phút & Giao dịch</span>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => router.push('/settings/security')}>
                  <ShieldCheck className="w-4 h-4 text-zinc-400" />
                  <span>Bảo mật & Mật khẩu</span>
                </DropdownMenuItem>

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
          </div>
        </header>

        {/* Toast notifications */}
        <div className="fixed bottom-5 right-5 z-50 space-y-2.5 max-w-sm w-full px-4 sm:px-0 pointer-events-none">
          <AnimatePresence>
            {toasts.map((t) => (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, y: 18, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, x: 36, scale: 0.95 }}
                transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                onClick={() => removeToast(t.id)}
                className={cn(
                  'pointer-events-auto p-4 rounded-2xl border shadow-2xl cursor-pointer backdrop-blur-2xl',
                  t.type === 'error'
                    ? 'bg-rose-950/90 border-rose-500/35 text-rose-100'
                    : t.type === 'warning'
                    ? 'bg-amber-950/90 border-amber-500/35 text-amber-100'
                    : 'bg-[#0d1024]/90 border-violet-500/35 text-zinc-100'
                )}
              >
                <p className="text-sm font-semibold">{t.title}</p>
                {t.description && <p className="text-xs text-zinc-300 mt-1 leading-relaxed">{t.description}</p>}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>

        <main className="p-5 sm:p-6 lg:p-8 flex-1 max-w-7xl w-full mx-auto">
          <MotionPage key={pathname}>{children}</MotionPage>
        </main>
      </div>
    </div>
  );
}
