'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { apiClient } from '@/lib/api';
import { AuthShell } from '@/components/auth/AuthShell';
import {
  Clock,
  CheckCircle2,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { Badge, Input, Label, Separator } from '@/components/ui/shadcn';
import { ShimmerButton } from '@/components/ui/shimmer-button';

function VerifyOtpContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState(searchParams.get('email') || '');
  const [username, setUsername] = useState(searchParams.get('username') || '');
  const [otpCode, setOtpCode] = useState(searchParams.get('otp') || '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(300);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [remainingAttempts, setRemainingAttempts] = useState<number | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const formatCountdown = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleResendOtp = async () => {
    if (!email.trim()) {
      setErrorMsg('Vui lòng nhập địa chỉ Email để gửi lại mã xác thực.');
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    setResending(true);
    try {
      const res = await apiClient.post('/auth/forgot-password', {
        email: email.trim(),
        username: username.trim() || undefined,
      });
      if (res.data?.success) {
        setSecondsLeft(300);
        setRemainingAttempts(5);
        const preview = res.data?.data?.otpPreview;
        if (preview) {
          setOtpCode(preview);
        }
        setSuccessMsg(
          res.data.message || 'Đã gửi lại mã xác thực 6 chữ số mới tới Email của bạn.'
        );
      }
    } catch (err: any) {
      setErrorMsg(
        err?.response?.data?.message || 'Không thể gửi lại mã xác thực. Vui lòng thử lại sau.'
      );
    } finally {
      setResending(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (newPassword.length < 6) {
      setErrorMsg('Mật khẩu mới cần có tối thiểu 6 ký tự.');
      return;
    }

    if (confirmPassword && newPassword !== confirmPassword) {
      setErrorMsg('Mật khẩu xác nhận không khớp.');
      return;
    }

    setLoading(true);

    try {
      const res = await apiClient.post('/auth/reset-password-otp', {
        email: email.trim(),
        username: username.trim() || undefined,
        otpCode: otpCode.trim(),
        newPassword,
      });

      if (res.data?.success) {
        setSuccessMsg(
          res.data.message || 'Đặt lại mật khẩu thành công! Đang chuyển sang trang đăng nhập...'
        );
        setTimeout(() => {
          router.push('/sign-in');
        }, 1500);
      }
    } catch (err: any) {
      const data = err?.response?.data;
      if (data?.remainingAttempts !== undefined) {
        setRemainingAttempts(Number(data.remainingAttempts));
      }
      setErrorMsg(
        data?.message || 'Mã xác thực không chính xác hoặc đã hết hạn.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell backHref="/forgot-password" backLabel="Quay lại bước trước">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <Badge variant="violet" className="text-[11px]">Bước 2 / 2</Badge>
          <h1 className="text-2xl font-bold text-white tracking-tight">
            Xác thực & Đặt lại mật khẩu
          </h1>
        </div>
        <Badge variant={secondsLeft > 60 ? 'warning' : 'error'} className="shrink-0 py-1 px-3">
          <Clock className="w-3.5 h-3.5" />
          {formatCountdown(secondsLeft)}
        </Badge>
      </div>

      <p className="text-sm text-zinc-400 -mt-3 leading-relaxed">
        Nhập mã 6 chữ số đã gửi tới hộp thư của bạn và thiết lập mật khẩu mới.
      </p>

      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-rose-950/60 border border-rose-400/35 text-rose-200 text-sm space-y-1">
          <div className="flex items-start gap-2 font-medium">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
          {remainingAttempts !== null && (
            <p className="text-xs text-rose-300 pl-6">
              Còn lại <strong>{remainingAttempts}/5</strong> lần thử trước khi tạm khóa 15 phút.
            </p>
          )}
        </div>
      )}

      {successMsg && (
        <div className="p-3.5 rounded-2xl bg-emerald-950/60 border border-emerald-400/35 text-emerald-200 text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <form onSubmit={handleResetPassword} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="otp-email">
              Địa chỉ Email <span className="text-rose-400">*</span>
            </Label>
            <Input
              id="otp-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="otp-username">Tên đăng nhập</Label>
            <Input
              id="otp-username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Tùy chọn"
              className="text-violet-300 font-medium"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="otp-code">
              Mã xác thực 6 chữ số <span className="text-rose-400">*</span>
            </Label>
            <button
              type="button"
              onClick={handleResendOtp}
              disabled={resending}
              className="text-xs text-violet-400 hover:text-violet-300 font-medium flex items-center gap-1 transition-colors"
            >
              <RefreshCw className={`w-3 h-3 ${resending ? 'animate-spin' : ''}`} />
              <span>{resending ? 'Đang gửi...' : 'Gửi lại mã'}</span>
            </button>
          </div>
          <Input
            id="otp-code"
            type="text"
            required
            maxLength={10}
            value={otpCode}
            onChange={(e) => setOtpCode(e.target.value)}
            placeholder="000000"
            className="border-violet-400/35 text-center tracking-[0.35em] font-bold text-lg text-violet-200 h-11"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="otp-new-pw">
              Mật khẩu mới <span className="text-rose-400">*</span>
            </Label>
            <Input
              id="otp-new-pw"
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Tối thiểu 6 ký tự"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="otp-confirm-pw">
              Xác nhận mật khẩu <span className="text-rose-400">*</span>
            </Label>
            <Input
              id="otp-confirm-pw"
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Nhập lại mật khẩu"
            />
          </div>
        </div>

        <ShimmerButton
          type="submit"
          disabled={loading || secondsLeft === 0}
          className="w-full py-2.5 disabled:opacity-50"
        >
          {loading
            ? 'Đang cập nhật mật khẩu...'
            : `Đặt lại mật khẩu ${username ? `(@${username})` : ''}`}
        </ShimmerButton>
      </form>

      <Separator />

      <div className="flex items-center justify-between text-sm text-zinc-400">
        <Link href="/sign-in" className="text-violet-400 hover:text-violet-300 font-medium transition-colors">
          Đăng nhập
        </Link>
        <Link href="/sign-up" className="hover:text-white text-xs transition-colors">
          Đăng ký tài khoản mới
        </Link>
      </div>
    </AuthShell>
  );
}

export default function VerifyOtpPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#090a0f]" />}>
      <VerifyOtpContent />
    </Suspense>
  );
}
