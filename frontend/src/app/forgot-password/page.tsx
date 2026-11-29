'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiClient } from '@/lib/api';
import { AuthShell } from '@/components/auth/AuthShell';
import {
  Send,
  CheckCircle2,
  UserCheck,
  Search,
  AlertTriangle,
  Zap,
} from 'lucide-react';
import { Badge, Button, Input, Label, Separator } from '@/components/ui/shadcn';
import { ShimmerButton } from '@/components/ui/shimmer-button';

interface EmailAccountItem {
  ma_nguoi_dung: string;
  ten_dang_nhap: string;
  email: string;
  ho_ten: string;
  vai_tro: string;
  so_phut_con_lai: number;
}

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [accounts, setAccounts] = useState<EmailAccountItem[]>([]);
  const [checkedEmail, setCheckedEmail] = useState(false);
  const [checkingAccounts, setCheckingAccounts] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [otpResult, setOtpResult] = useState<{
    otpPreview?: string;
    smtpSent?: boolean;
    targetUsername?: string;
    message?: string;
  } | null>(null);

  const handleLookupAccounts = async () => {
    if (!email.trim()) {
      setErrorMsg('Vui lòng nhập địa chỉ Email trước khi tra cứu tài khoản.');
      return;
    }
    setErrorMsg(null);
    setCheckingAccounts(true);
    try {
      const res = await apiClient.post('/auth/accounts-by-email', {
        email: email.trim(),
      });
      const list: EmailAccountItem[] = res.data?.data?.accounts || [];
      setAccounts(list);
      setCheckedEmail(true);
      if (list.length === 1) {
        setUsername(list[0].ten_dang_nhap);
      } else if (list.length > 1 && !username) {
        setUsername(list[0].ten_dang_nhap);
      }
      if (list.length === 0) {
        setErrorMsg('Không tìm thấy tài khoản nào được đăng ký với địa chỉ Email này.');
      }
    } catch (err: any) {
      setErrorMsg(
        err?.response?.data?.message || 'Không thể tra cứu tài khoản theo Email.'
      );
    } finally {
      setCheckingAccounts(false);
    }
  };

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setOtpResult(null);
    setLoading(true);

    try {
      const res = await apiClient.post('/auth/forgot-password', {
        email: email.trim(),
        username: username.trim() || undefined,
      });

      if (res.data?.requireAccountSelection && res.data?.data?.accounts) {
        const list: EmailAccountItem[] = res.data.data.accounts;
        setAccounts(list);
        setCheckedEmail(true);
        if (list.length > 0) {
          setUsername(list[0].ten_dang_nhap);
        }
        setErrorMsg(
          res.data.message ||
            'Địa chỉ Email này đang liên kết với 2 tài khoản. Vui lòng chọn đúng tài khoản bạn muốn đặt lại mật khẩu.'
        );
        setLoading(false);
        return;
      }

      if (res.data?.success) {
        const data = res.data?.data || {};
        const targetUser = data.username || username.trim();
        setOtpResult({
          otpPreview: data.otpPreview,
          smtpSent: Boolean(data.smtpSent),
          targetUsername: targetUser,
          message: res.data.message,
        });

        setTimeout(() => {
          const params = new URLSearchParams();
          params.set('email', email.trim());
          if (targetUser) params.set('username', targetUser);
          if (data.otpPreview) params.set('otp', data.otpPreview);
          router.push(`/verify-otp?${params.toString()}`);
        }, 1500);
      }
    } catch (err: any) {
      setErrorMsg(
        err?.response?.data?.message || 'Không thể gửi mã xác thực. Vui lòng kiểm tra lại Email.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell backHref="/sign-in" backLabel="Quay lại đăng nhập">
      <div className="space-y-2">
        <Badge variant="violet" className="text-[11px]">Bước 1 / 2</Badge>
        <h1 className="text-2xl font-bold text-white tracking-tight">
          Khôi phục mật khẩu
        </h1>
        <p className="text-sm text-zinc-400 leading-relaxed">
          Nhập địa chỉ Email đã đăng ký để nhận mã xác thực 6 chữ số (có hiệu lực trong 5 phút).
        </p>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-rose-950/60 border border-rose-400/35 text-rose-200 text-sm flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {otpResult && (
        <div className="p-4 rounded-2xl bg-emerald-950/60 border border-emerald-400/35 text-emerald-200 text-sm space-y-1.5">
          <p className="font-semibold flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{otpResult.message || 'Đã gửi mã xác thực thành công!'}</span>
          </p>
          {otpResult.targetUsername && (
            <p className="text-xs">
              Tài khoản áp dụng:{' '}
              <strong className="text-white">@{otpResult.targetUsername}</strong>
            </p>
          )}
          {otpResult.otpPreview && (
            <p className="pt-1.5 border-t border-emerald-500/25 text-xs">
              Mã xác thực kiểm thử:{' '}
              <strong className="text-white text-sm tracking-widest">
                {otpResult.otpPreview}
              </strong>
            </p>
          )}
        </div>
      )}

      <form onSubmit={handleRequestOtp} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="forgot-email">
            Địa chỉ Email đã đăng ký <span className="text-rose-400">*</span>
          </Label>
          <div className="flex gap-2">
            <Input
              id="forgot-email"
              type="email"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setCheckedEmail(false);
              }}
              placeholder="tenban@email.com"
              className="flex-1"
            />
            <Button
              type="button"
              variant="outline"
              onClick={handleLookupAccounts}
              disabled={checkingAccounts}
              className="rounded-2xl bg-white/[0.04] border-white/[0.09] shrink-0"
            >
              <Search className="w-3.5 h-3.5 text-violet-400" />
              <span>{checkingAccounts ? 'Đang tìm...' : 'Tra cứu'}</span>
            </Button>
          </div>
        </div>

        {checkedEmail && accounts.length > 0 && (
          <div className="p-4 rounded-2xl bg-white/[0.02] border border-violet-400/25 space-y-2.5">
            <label className="block text-xs font-medium text-violet-300">
              Chọn tài khoản cần đặt lại mật khẩu ({accounts.length} tài khoản):
            </label>
            <div className="space-y-2">
              {accounts.map((acc) => {
                const selected = username === acc.ten_dang_nhap;
                return (
                  <div
                    key={acc.ma_nguoi_dung}
                    onClick={() => setUsername(acc.ten_dang_nhap)}
                    className={`p-3 rounded-2xl border cursor-pointer transition-colors flex items-center justify-between ${
                      selected
                        ? 'bg-violet-950/35 border-violet-400/60'
                        : 'bg-white/[0.03] border-white/[0.07] hover:border-violet-400/40'
                    }`}
                  >
                    <div className="text-xs space-y-0.5">
                      <p className="font-semibold text-white text-sm">
                        @{acc.ten_dang_nhap}{' '}
                        <span className="text-zinc-400 font-normal text-xs">
                          ({acc.ho_ten})
                        </span>
                      </p>
                      <p className="text-zinc-400 flex items-center gap-1">
                        <Zap className="w-3 h-3 text-emerald-400" />
                        Số dư: {acc.so_phut_con_lai} phút
                      </p>
                    </div>
                    <UserCheck
                      className={`w-4 h-4 ${
                        selected ? 'text-violet-400' : 'text-zinc-600'
                      }`}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="forgot-username">
            Tên đăng nhập (không bắt buộc nếu Email chỉ có 1 tài khoản)
          </Label>
          <Input
            id="forgot-username"
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Nhập tên đăng nhập cần khôi phục"
          />
        </div>

        <ShimmerButton
          type="submit"
          disabled={loading}
          className="w-full py-2.5 disabled:opacity-50"
        >
          <Send className="w-4 h-4" />
          <span>{loading ? 'Đang gửi mã xác thực...' : 'Nhận mã xác thực qua Email'}</span>
        </ShimmerButton>
      </form>

      <Separator />

      <div className="flex items-center justify-between text-sm text-zinc-400">
        <Link href="/verify-otp" className="text-violet-400 hover:text-violet-300 font-medium transition-colors">
          Đã có mã xác thực? Nhập mã →
        </Link>
        <Link href="/sign-up" className="hover:text-white text-xs transition-colors">
          Đăng ký mới
        </Link>
      </div>
    </AuthShell>
  );
}
