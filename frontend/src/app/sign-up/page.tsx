'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiClient } from '@/lib/api';
import { GoogleOAuthWidget } from '@/components/auth/GoogleOAuthWidget';
import { AuthShell } from '@/components/auth/AuthShell';
import { AlertTriangle, CheckCircle2, Sparkles } from 'lucide-react';
import { Badge, Input, Label, Separator } from '@/components/ui/shadcn';
import { ShimmerButton } from '@/components/ui/shimmer-button';

export default function SignUpPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isTriggerLimitError, setIsTriggerLimitError] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsTriggerLimitError(false);
    setSuccessMsg(null);

    if (password !== confirmPassword) {
      setErrorMsg('Mật khẩu xác nhận không khớp. Vui lòng kiểm tra lại.');
      return;
    }

    if (password.length < 6) {
      setErrorMsg('Mật khẩu cần có tối thiểu 6 ký tự.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiClient.post('/auth/register', {
        username: username.trim(),
        email: email.trim(),
        password,
        fullName: fullName.trim() || username.trim(),
      });

      if (res.data?.success) {
        setSuccessMsg('Đăng ký tài khoản thành công! Đang chuyển sang trang đăng nhập...');
        setTimeout(() => {
          router.push('/sign-in');
        }, 1400);
      }
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        'Không thể tạo tài khoản. Vui lòng kiểm tra lại thông tin.';
      const code = err?.response?.data?.errorCode;
      if (
        code === 'MAX_ACCOUNTS_EXCEEDED' ||
        msg.toLowerCase().includes('2 tài khoản') ||
        msg.toLowerCase().includes('rollback')
      ) {
        setIsTriggerLimitError(true);
      }
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell backHref="/" backLabel="Trang chủ">
      <div className="space-y-2">
        <Badge variant="cyan" className="text-[11px]">
          <Sparkles className="w-3 h-3" />
          Khởi tạo Studio
        </Badge>
        <h1 className="text-2xl font-bold text-white tracking-tight">
          Tạo tài khoản mới
        </h1>
        <p className="text-sm text-zinc-400">
          Khởi tạo không gian làm việc chuyển ngữ video của riêng bạn.
        </p>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-rose-950/60 border border-rose-400/35 text-rose-100 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs leading-relaxed">
            <p className="font-semibold text-sm">
              {isTriggerLimitError
                ? 'Đã đạt giới hạn tối đa 2 tài khoản trên địa chỉ Email này'
                : 'Không thể đăng ký'}
            </p>
            <p>{errorMsg}</p>
          </div>
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-2xl bg-emerald-950/60 border border-emerald-400/35 text-emerald-200 flex items-center gap-2.5 text-sm font-medium">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="signup-username">
            Tên đăng nhập <span className="text-rose-400">*</span>
          </Label>
          <Input
            id="signup-username"
            type="text"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="VD: hoangloc2026"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="signup-email">
            Địa chỉ Email <span className="text-rose-400">*</span>
          </Label>
          <Input
            id="signup-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="tenban@email.com"
          />
          <p className="text-xs text-zinc-500">
            Mỗi địa chỉ Email được đăng ký tối đa 2 tài khoản độc lập.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="signup-fullname">Họ và tên hiển thị</Label>
          <Input
            id="signup-fullname"
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="VD: Nguyễn Văn A"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="signup-password">
              Mật khẩu <span className="text-rose-400">*</span>
            </Label>
            <Input
              id="signup-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Tối thiểu 6 ký tự"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="signup-confirm">
              Xác nhận mật khẩu <span className="text-rose-400">*</span>
            </Label>
            <Input
              id="signup-confirm"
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
          disabled={loading}
          className="w-full py-2.5 disabled:opacity-50"
        >
          {loading ? 'Đang tạo tài khoản...' : 'Đăng ký tài khoản'}
        </ShimmerButton>
      </form>

      <GoogleOAuthWidget mode="sign-up" />

      <Separator />

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-zinc-400">
        <span>Đã có tài khoản?</span>
        <div className="flex items-center gap-4">
          <Link href="/sign-in" className="text-violet-400 hover:text-violet-300 font-semibold transition-colors">
            Đăng nhập
          </Link>
          <Link href="/forgot-password" className="text-zinc-400 hover:text-white text-xs transition-colors">
            Quên mật khẩu?
          </Link>
        </div>
      </div>
    </AuthShell>
  );
}
