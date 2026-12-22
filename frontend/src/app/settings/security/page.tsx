'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { StudioLayout } from '@/components/layout/StudioLayout';
import { apiClient } from '@/lib/api';
import { useAppStore } from '@/store/useAppStore';
import { maskEmail, summarizeDevice } from '@/lib/formatters';
import { ShieldCheck, User, History, LifeBuoy, KeyRound, Lock } from 'lucide-react';
import { Button, Card, Input, Label, Separator } from '@/components/ui/shadcn';
import { MagicCard } from '@/components/ui/magic-card';
import { ShimmerButton } from '@/components/ui/shimmer-button';

export default function SecuritySettingsPage() {
  const { user, addToast } = useAppStore();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmNewPassword) {
      addToast({
        type: 'error',
        title: 'Mật khẩu xác nhận không khớp',
        description: 'Vui lòng nhập mật khẩu mới và xác nhận giống nhau.',
      });
      return;
    }

    setLoading(true);
    try {
      const res = await apiClient.put('/auth/change-password', {
        currentPassword,
        newPassword,
      });
      if (res.data?.success) {
        setCurrentPassword('');
        setNewPassword('');
        setConfirmNewPassword('');
        addToast({
          type: 'success',
          title: 'Đổi mật khẩu thành công',
          description: res.data.message,
        });
      }
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Không thể đổi mật khẩu',
        description: err?.response?.data?.message || 'Mật khẩu hiện tại không chính xác.',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <StudioLayout>
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Điều hướng liên kết chặt chẽ giữa các phân hệ tài khoản */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">
              Bảo mật & Đổi mật khẩu
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Cập nhật mật khẩu định kỳ để giữ an toàn cho tài khoản và các dự án của bạn.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/profile">
              <Button variant="outline" size="sm" className="rounded-full h-9 px-4 bg-white/[0.03] border-white/[0.09]">
                <User className="w-4 h-4 text-violet-400" />
                <span>Hồ sơ cá nhân</span>
              </Button>
            </Link>
            <Link href="/settings/security">
              <Button variant="violet" size="sm" className="rounded-full h-9 px-4">
                <ShieldCheck className="w-4 h-4" />
                <span>Đổi mật khẩu</span>
              </Button>
            </Link>
            {user?.vai_tro !== 'quan_tri_vien' && (
              <>
                <Link href="/billing/history">
                  <Button variant="outline" size="sm" className="rounded-full h-9 px-4 bg-white/[0.03] border-white/[0.09]">
                    <History className="w-4 h-4 text-amber-400" />
                    <span>Giao dịch</span>
                  </Button>
                </Link>
                <Link href="/support">
                  <Button variant="outline" size="sm" className="rounded-full h-9 px-4 bg-white/[0.03] border-white/[0.09]">
                    <LifeBuoy className="w-4 h-4 text-emerald-400" />
                    <span>Hỗ trợ</span>
                  </Button>
                </Link>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <MagicCard gradientColor="#7c3aed" gradientOpacity={0.12} className="lg:col-span-7 p-6 sm:p-7 space-y-5">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-violet-400" />
              Thay đổi mật khẩu đăng nhập
            </h2>
            <Separator />
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="sec-cur-pw">
                  Mật khẩu hiện tại <span className="text-rose-400">*</span>
                </Label>
                <Input
                  id="sec-cur-pw"
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Nhập mật khẩu đang sử dụng"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sec-new-pw">
                  Mật khẩu mới <span className="text-rose-400">*</span>
                </Label>
                <Input
                  id="sec-new-pw"
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Tối thiểu 6 ký tự"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sec-confirm-pw">
                  Xác nhận mật khẩu mới <span className="text-rose-400">*</span>
                </Label>
                <Input
                  id="sec-confirm-pw"
                  type="password"
                  required
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="Nhập lại mật khẩu mới"
                />
              </div>

              <ShimmerButton
                type="submit"
                disabled={loading}
                className="px-6 py-2.5 disabled:opacity-50"
              >
                <Lock className="w-4 h-4" />
                <span>{loading ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}</span>
              </ShimmerButton>
            </form>
          </MagicCard>

          <Card className="lg:col-span-5 p-6 space-y-4 h-fit">
            <h3 className="text-base font-semibold text-white">Phiên đăng nhập hiện tại</h3>
            <div className="space-y-3 text-sm">
              <div className="p-3.5 rounded-2xl bg-[#090a0f]/80 border border-white/[0.07] space-y-1">
                <p className="text-xs text-zinc-400">Tài khoản đang hoạt động</p>
                <p className="text-zinc-200 font-medium">
                  @{user?.ten_dang_nhap} • {maskEmail(user?.email)}
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#090a0f]/80 border border-white/[0.07] space-y-1">
                <p className="text-xs text-zinc-400">Thiết bị truy cập gần nhất</p>
                <p className="text-zinc-200 text-xs truncate">
                  {summarizeDevice(user?.thong_tin_thiet_bi_cuoi)}
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#090a0f]/80 border border-white/[0.07] space-y-1">
                <p className="text-xs text-zinc-400">Bạn quên mật khẩu hiện tại?</p>
                <Link
                  href="/forgot-password"
                  className="text-violet-400 hover:text-violet-300 text-xs font-medium inline-block mt-0.5 transition-colors"
                >
                  Khôi phục mật khẩu qua mã xác thực Email →
                </Link>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </StudioLayout>
  );
}
