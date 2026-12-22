'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiClient } from '@/lib/api';
import { useAppStore } from '@/store/useAppStore';
import { GoogleOAuthWidget } from '@/components/auth/GoogleOAuthWidget';
import { AuthShell } from '@/components/auth/AuthShell';
import { ShieldAlert, Sparkles, Lock, User as UserIcon } from 'lucide-react';
import { Badge, Button, Input, Label, Separator } from '@/components/ui/shadcn';
import { ShimmerButton } from '@/components/ui/shimmer-button';

export default function SignInPage() {
  const router = useRouter();
  const { setSession } = useAppStore();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [kickAlert, setKickAlert] = useState<string | null>(null);
  const [isAdminDomain, setIsAdminDomain] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setIsAdminDomain(window.location.hostname.toLowerCase().startsWith('adzoren.'));
      const msg =
        sessionStorage.getItem('zoren_session_kick_alert') ||
        sessionStorage.getItem('motive_session_kick_alert');
      if (msg) {
        setKickAlert(msg);
        sessionStorage.removeItem('zoren_session_kick_alert');
        sessionStorage.removeItem('motive_session_kick_alert');
      }
    }
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setKickAlert(null);
    setLoading(true);

    try {
      const deviceInfo =
        typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 200) : 'Trình duyệt Web';
      const hostname =
        typeof window !== 'undefined' ? window.location.hostname.toLowerCase() : '';
      const isCustomerDomain = hostname.startsWith('zoren.');
      const clientType = isAdminDomain
        ? 'admin'
        : isCustomerDomain
          ? 'customer'
          : undefined;
      const res = await apiClient.post(
        '/auth/login',
        {
          username: username.trim(),
          password,
          deviceInfo,
          clientType,
        },
        { timeout: 15000 }
      );

      if (res.data?.success && res.data?.data) {
        const { sessionToken, user, redirectTo } = res.data.data;
        if (isAdminDomain && user.vai_tro !== 'quan_tri_vien') {
          try {
            await apiClient.post(
              '/auth/logout',
              {},
              { headers: { Authorization: `Bearer ${sessionToken}` } }
            );
          } catch {
            // Bỏ qua lỗi mạng khi hủy phiên không hợp lệ
          }
          setErrorMsg(
            'Cổng adzoren chỉ dành riêng cho Quản trị viên (Admin). Tài khoản khách hàng vui lòng đăng nhập tại https://zoren.lhutech.click/sign-in.'
          );
          return;
        }
        if (isCustomerDomain && user.vai_tro === 'quan_tri_vien') {
          try {
            await apiClient.post(
              '/auth/logout',
              {},
              { headers: { Authorization: `Bearer ${sessionToken}` } }
            );
          } catch {
            // Bỏ qua lỗi mạng khi hủy phiên không hợp lệ
          }
          setErrorMsg(
            'Tài khoản Quản trị viên chỉ dùng để quản lý hệ thống, không được phép đăng nhập vào cổng Khách hàng. Vui lòng đăng nhập tại https://adzoren.lhutech.click/sign-in.'
          );
          return;
        }
        setSession(sessionToken, user);
        const target =
          user.vai_tro === 'quan_tri_vien'
            ? '/admin/users'
            : redirectTo || '/dashboard';
        // Dùng hard navigation để tránh kẹt RSC prefetch trên Safari/Chrome/WebView di động
        if (typeof window !== 'undefined') {
          window.location.assign(target);
        } else {
          router.push(target);
        }
        return;
      }
      setErrorMsg(res.data?.message || 'Đăng nhập không thành công. Vui lòng thử lại.');
    } catch (err: any) {
      if (err?.code === 'ECONNABORTED') {
        setErrorMsg('Kết nối máy chủ quá chậm (timeout). Vui lòng kiểm tra mạng và thử lại.');
      } else {
        setErrorMsg(
          err?.response?.data?.message || 'Tên đăng nhập hoặc mật khẩu không chính xác.'
        );
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      backHref={isAdminDomain ? 'https://zoren.lhutech.click' : '/'}
      backLabel={isAdminDomain ? 'Về trang khách hàng' : 'Trang chủ'}
    >
      <div className="space-y-2">
        <Badge variant="violet" className="text-[11px]">
          <Sparkles className="w-3 h-3" />
          {isAdminDomain ? 'Cổng Quản Trị Viên (Admin Only)' : 'ZOREN Studio Access'}
        </Badge>
        <h1 className="text-2xl font-bold text-white tracking-tight">
          {isAdminDomain ? 'Đăng nhập Quản trị viên' : 'Đăng nhập tài khoản'}
        </h1>
        <p className="text-sm text-zinc-400">
          {isAdminDomain
            ? 'Khu vực quản trị nội bộ — chỉ tài khoản Quản trị viên mới được phép truy cập.'
            : 'Truy cập vào không gian làm việc chuyển ngữ video của bạn.'}
        </p>
      </div>

      {kickAlert && (
        <div className="p-4 rounded-2xl bg-amber-950/60 border border-amber-400/35 text-amber-100 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="text-xs space-y-1 leading-relaxed">
            <p className="font-semibold text-sm">Phiên đăng nhập trước đã kết thúc</p>
            <p>{kickAlert}</p>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-rose-950/60 border border-rose-400/35 text-rose-200 text-sm">
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleLogin} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="signin-username">Tên đăng nhập</Label>
          <div className="relative">
            <UserIcon className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              id="signin-username"
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Nhập tên đăng nhập"
              className="pl-10"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="signin-password">Mật khẩu</Label>
            <Link
              href="/forgot-password"
              className="text-xs text-violet-400 hover:text-violet-300 font-medium transition-colors"
            >
              Quên mật khẩu?
            </Link>
          </div>
          <div className="relative">
            <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              id="signin-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Nhập mật khẩu"
              className="pl-10"
            />
          </div>
        </div>

        <ShimmerButton
          type="submit"
          disabled={loading}
          className="w-full py-2.5 disabled:opacity-50"
        >
          {loading ? 'Đang đăng nhập...' : 'Đăng nhập'}
        </ShimmerButton>
      </form>

      <GoogleOAuthWidget mode="sign-in" />

      <Separator />

      {isAdminDomain ? (
        <div className="flex items-center justify-between text-xs text-zinc-400">
          <span>Bạn là khách hàng?</span>
          <a
            href="https://zoren.lhutech.click/sign-in"
            className="text-cyan-400 hover:text-cyan-300 font-semibold transition-colors"
          >
            Đăng nhập tại zoren.lhutech.click →
          </a>
        </div>
      ) : (
        <div className="flex items-center justify-between text-sm text-zinc-400">
          <span>Chưa có tài khoản?</span>
          <Link href="/sign-up" className="text-violet-400 hover:text-violet-300 font-semibold transition-colors">
            Đăng ký ngay →
          </Link>
        </div>
      )}
    </AuthShell>
  );
}
