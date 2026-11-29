'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { StudioLayout } from '@/components/layout/StudioLayout';
import { useAppStore } from '@/store/useAppStore';
import { apiClient } from '@/lib/api';
import {
  formatLanguage,
  formatRoleLabel,
  formatVideoStatus,
  getBadgeClasses,
  maskEmail,
} from '@/lib/formatters';
import {
  User,
  ShieldCheck,
  History,
  LifeBuoy,
  Save,
  Zap,
  CheckCircle2,
  FileVideo,
  CreditCard,
  TicketCheck,
  PlayCircle,
  Clock,
  ArrowRight,
  Loader2,
  Sparkles,
  RefreshCw,
  Cpu,
} from 'lucide-react';
import { Avatar, Badge, Button, Card } from '@/components/ui/shadcn';
import { MagicCard } from '@/components/ui/magic-card';

export default function ProfilePage() {
  const { user, refreshProfile, addToast } = useAppStore();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [editingEmail, setEditingEmail] = useState(false);
  const [saving, setSaving] = useState(false);

  // Phân hệ tab dữ liệu liên quan của user
  const [activeTab, setActiveTab] = useState<'info' | 'videos' | 'transactions' | 'tickets'>('info');
  const [videos, setVideos] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);
  const [loadingRelated, setLoadingRelated] = useState(true);

  useEffect(() => {
    if (user) {
      setFullName(user.ho_ten || '');
      setEmail(user.email || '');
    }
  }, [user]);

  const fetchRelatedData = async () => {
    setLoadingRelated(true);
    try {
      const [vRes, tRes, sRes] = await Promise.allSettled([
        apiClient.get('/videos?limit=20'),
        apiClient.get('/payments/transactions?limit=20'),
        apiClient.get('/support/tickets?limit=20'),
      ]);

      if (vRes.status === 'fulfilled' && vRes.value?.data?.data?.items) {
        setVideos(vRes.value.data.data.items);
      }
      if (tRes.status === 'fulfilled' && tRes.value?.data?.data?.items) {
        setTransactions(tRes.value.data.data.items);
      }
      if (sRes.status === 'fulfilled' && sRes.value?.data?.data?.items) {
        setTickets(sRes.value.data.data.items);
      }
    } catch {
      // Bỏ qua lỗi ngầm
    } finally {
      setLoadingRelated(false);
    }
  };

  useEffect(() => {
    fetchRelatedData();
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiClient.put('/auth/profile', {
        fullName: fullName.trim(),
        email: email.trim(),
      });
      if (res.data?.success) {
        await refreshProfile();
        addToast({
          type: 'success',
          title: 'Đã lưu thông tin hồ sơ',
          description: res.data.message,
        });
      }
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Không thể cập nhật hồ sơ',
        description: err?.response?.data?.message || 'Vui lòng kiểm tra lại thông tin.',
      });
    } finally {
      setSaving(false);
    }
  };

  const completedVideosCount = videos.filter((v) => v.trang_thai_xu_ly === 'HOAN_TAT').length;

  return (
    <StudioLayout>
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Tiêu đề & Điều hướng nhanh */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1f2336] pb-4">
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight flex items-center gap-2.5">
              <User className="w-6 h-6 text-violet-400" />
              <span>Hồ sơ người dùng & Dữ liệu liên quan</span>
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Xem toàn bộ thông tin định danh, hạn mức và tất cả dữ liệu video, giao dịch, ticket hỗ trợ của bạn.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={fetchRelatedData}
              disabled={loadingRelated}
              className="rounded-xl bg-[#121420] border-[#23283d] text-zinc-300"
              title="Làm mới dữ liệu liên quan"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingRelated ? 'animate-spin text-violet-400' : ''}`} />
              <span>Làm mới dữ liệu</span>
            </Button>
            <Link href="/settings/security">
              <Button variant="outline" size="sm" className="rounded-xl bg-[#121420] border-[#23283d] text-zinc-200">
                <ShieldCheck className="w-4 h-4 text-violet-400" />
                <span>Đổi mật khẩu</span>
              </Button>
            </Link>
            <Link href="/billing/history">
              <Button variant="outline" size="sm" className="rounded-xl bg-[#121420] border-[#23283d] text-zinc-200">
                <History className="w-4 h-4 text-amber-400" />
                <span>Giao dịch</span>
              </Button>
            </Link>
          </div>
        </div>

        {/* THẺ TỔNG QUAN HỒ SƠ NGƯỜI DÙNG */}
        <MagicCard gradientColor="#7c3aed" gradientOpacity={0.14} className="p-6 sm:p-7">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div className="flex items-center gap-4 sm:gap-5">
              <Avatar name={user?.ho_ten || user?.ten_dang_nhap || 'Z'} size="lg" online className="scale-125 mx-1" />

              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                    {user?.ho_ten || user?.ten_dang_nhap || 'Chưa cập nhật tên'}
                  </h2>
                  <Badge variant="default">
                    {formatRoleLabel(user?.vai_tro)}
                  </Badge>
                  <Badge variant="success" className="gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    Đang hoạt động
                  </Badge>
                </div>

                <p className="text-sm text-zinc-400 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span>@{user?.ten_dang_nhap}</span>
                  <span className="text-zinc-600">•</span>
                  <span>{maskEmail(user?.email)}</span>
                </p>
              </div>
            </div>

            {/* Thông tin phụ: Ngày tham gia & Thiết bị */}
            <div className="sm:text-right border-t sm:border-t-0 pt-4 sm:pt-0 border-[#1f2336] text-xs text-zinc-400 space-y-1.5 shrink-0">
              {user?.ngay_tao && (
                <p>
                  Ngày tham gia:{' '}
                  <strong className="text-zinc-200">
                    {new Date(user.ngay_tao).toLocaleDateString('vi-VN')}
                  </strong>
                </p>
              )}
              {user?.thoi_gian_dang_nhap_cuoi && (
                <p>
                  Đăng nhập lần cuối:{' '}
                  <strong className="text-zinc-200">
                    {new Date(user.thoi_gian_dang_nhap_cuoi).toLocaleString('vi-VN')}
                  </strong>
                </p>
              )}
              <p>
                Phương thức xác thực:{' '}
                <strong className="text-violet-300">
                  {user?.phuong_thuc_dang_ky === 'GOOGLE_OAUTH'
                    ? 'Google OAuth 2.0'
                    : 'Tài khoản & Mật khẩu'}
                </strong>
              </p>
            </div>
          </div>
        </MagicCard>

        {/* 4 THẺ THỐNG KÊ HOẠT ĐỘNG */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#0e1018] border border-white/[0.07] rounded-2xl p-4 sm:p-5 space-y-1">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span className="font-medium">Thời lượng khả dụng</span>
              <Zap className="w-4 h-4 text-emerald-400" />
            </div>
            <p className="text-2xl sm:text-3xl font-bold text-white">
              {user?.so_phut_con_lai ?? 0}
              <span className="text-xs font-normal text-zinc-400 ml-1">phút</span>
            </p>
            <p className="text-[11px] text-zinc-500">Sẵn sàng chuyển ngữ video</p>
          </div>

          <div className="bg-[#0e1018] border border-white/[0.07] rounded-2xl p-4 sm:p-5 space-y-1">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span className="font-medium">Tổng nạp tích lũy</span>
              <CreditCard className="w-4 h-4 text-violet-400" />
            </div>
            <p className="text-2xl sm:text-3xl font-bold text-white">
              {user?.tong_so_phut_da_mua ?? 0}
              <span className="text-xs font-normal text-zinc-400 ml-1">phút</span>
            </p>
            <p className="text-[11px] text-zinc-500">Đã dùng {user?.so_phut_da_su_dung ?? 0} phút</p>
          </div>

          <div className="bg-[#0e1018] border border-white/[0.07] rounded-2xl p-4 sm:p-5 space-y-1">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span className="font-medium">Dự án video của tôi</span>
              <FileVideo className="w-4 h-4 text-zinc-400" />
            </div>
            <p className="text-2xl sm:text-3xl font-bold text-white">
              {videos.length}
              <span className="text-xs font-normal text-zinc-400 ml-1">dự án</span>
            </p>
            <p className="text-[11px] text-emerald-400">Đã hoàn tất {completedVideosCount} video</p>
          </div>

          <div className="bg-[#0e1018] border border-white/[0.07] rounded-2xl p-4 sm:p-5 space-y-1">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span className="font-medium">Giao dịch & Đơn hàng</span>
              <History className="w-4 h-4 text-zinc-400" />
            </div>
            <p className="text-2xl sm:text-3xl font-bold text-white">
              {transactions.length}
              <span className="text-xs font-normal text-zinc-400 ml-1">đơn</span>
            </p>
            <p className="text-[11px] text-zinc-500">Giao dịch nạp gói PayOS</p>
          </div>
        </div>

        {/* ĐIỀU HƯỚNG TAB TỐI GIẢN */}
        <div className="inline-flex items-center gap-1 rounded-xl bg-[#0e1018] border border-white/[0.08] p-1 overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setActiveTab('info')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors shrink-0 ${
              activeTab === 'info'
                ? 'bg-[#191d2d] text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <User className="w-4 h-4" />
            <span>Thông tin tài khoản</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('videos')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors shrink-0 ${
              activeTab === 'videos'
                ? 'bg-[#191d2d] text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <FileVideo className="w-4 h-4" />
            <span>Video ({videos.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('transactions')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors shrink-0 ${
              activeTab === 'transactions'
                ? 'bg-[#191d2d] text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <CreditCard className="w-4 h-4" />
            <span>Giao dịch ({transactions.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('tickets')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors shrink-0 ${
              activeTab === 'tickets'
                ? 'bg-[#191d2d] text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <TicketCheck className="w-4 h-4" />
            <span>Hỗ trợ ({tickets.length})</span>
          </button>
        </div>

        {/* NỘI DUNG TỪNG TAB DỮ LIỆU */}
        {activeTab === 'info' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Biểu mẫu cập nhật hồ sơ */}
            <div className="lg:col-span-7 glass-surface rounded-3xl p-6 space-y-5">
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                <User className="w-4 h-4 text-violet-400" />
                <span>Cập nhật thông tin định danh</span>
              </h2>
              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-zinc-400 mb-1.5">
                      Tên đăng nhập
                    </label>
                    <input
                      type="text"
                      disabled
                      value={user?.ten_dang_nhap || ''}
                      className="w-full bg-[#090a0f] border border-[#1f2336] rounded-xl px-4 py-2.5 text-sm text-zinc-400 cursor-not-allowed"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-zinc-400 mb-1.5">
                      Vai trò tài khoản
                    </label>
                    <input
                      type="text"
                      disabled
                      value={formatRoleLabel(user?.vai_tro)}
                      className="w-full bg-[#090a0f] border border-white/[0.07] rounded-xl px-4 py-2.5 text-sm text-zinc-300 font-medium cursor-not-allowed"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-zinc-200 mb-1.5">
                    Họ và tên hiển thị
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full bg-[#090a0f] border border-white/[0.08] focus:border-violet-500 rounded-xl px-4 py-2.5 text-sm text-white outline-none transition-colors"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-sm font-medium text-zinc-200">
                      Địa chỉ thư điện tử (Email)
                    </label>
                    <button
                      type="button"
                      onClick={() => setEditingEmail((v) => !v)}
                      className="text-xs font-medium text-violet-400 hover:text-violet-300 transition-colors"
                    >
                      {editingEmail ? 'Ẩn địa chỉ đầy đủ' : 'Thay đổi email'}
                    </button>
                  </div>
                  {editingEmail ? (
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full bg-[#090a0f] border border-white/[0.08] focus:border-violet-500 rounded-xl px-4 py-2.5 text-sm text-white outline-none transition-colors"
                    />
                  ) : (
                    <div className="w-full bg-[#090a0f] border border-white/[0.07] rounded-xl px-4 py-2.5 text-sm text-zinc-400">
                      {maskEmail(email || user?.email)}
                    </div>
                  )}
                  <p className="text-xs text-zinc-500 mt-1">
                    Email được ẩn một phần để bảo vệ quyền riêng tư trên màn hình.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold disabled:opacity-50 transition-colors shadow-lg shadow-violet-900/30"
                >
                  <Save className="w-4 h-4" />
                  <span>{saving ? 'Đang lưu thay đổi...' : 'Lưu thay đổi'}</span>
                </button>
              </form>
            </div>

            {/* Chi tiết hạn mức và trạng thái bảo mật */}
            <div className="lg:col-span-5 space-y-5">
              <div className="glass-surface rounded-3xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">
                    Chi tiết hạn mức thời lượng
                  </span>
                  <Zap className="w-4 h-4 text-violet-400" />
                </div>
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="bg-[#090a0f] border border-[#1f2336] rounded-xl p-3">
                    <p className="text-lg font-bold text-emerald-400">
                      {user?.so_phut_con_lai ?? 0}p
                    </p>
                    <p className="text-xs text-zinc-400 mt-0.5">Khả dụng</p>
                  </div>
                  <div className="bg-[#090a0f] border border-[#1f2336] rounded-xl p-3">
                    <p className="text-lg font-bold text-violet-300">
                      {user?.tong_so_phut_da_mua ?? 0}p
                    </p>
                    <p className="text-xs text-zinc-400 mt-0.5">Đã nạp</p>
                  </div>
                  <div className="bg-[#090a0f] border border-[#1f2336] rounded-xl p-3">
                    <p className="text-lg font-bold text-amber-300">
                      {user?.so_phut_da_su_dung ?? 0}p
                    </p>
                    <p className="text-xs text-zinc-400 mt-0.5">Đã dùng</p>
                  </div>
                </div>
                <Link
                  href="/pricing"
                  className="block w-full text-center py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-sm font-semibold text-white transition-colors shadow-md"
                >
                  Nạp thêm phút xử lý video →
                </Link>
              </div>

              <div className="glass-surface rounded-3xl p-6 space-y-3 text-sm text-zinc-400">
                <p className="font-semibold text-zinc-200 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  Bảo vệ phiên đơn (Single Session Guard)
                </p>
                <p className="text-xs leading-relaxed">
                  Tài khoản được bảo vệ tự động bằng cơ chế phiên đăng nhập duy nhất. Khi bạn đăng nhập trên thiết bị mới, thiết bị cũ sẽ tự động đăng xuất an toàn.
                </p>
                <div className="pt-3 border-t border-[#1f2336] space-y-1.5 text-xs">
                  <p>
                    Liên kết Google OAuth:{' '}
                    <strong className="text-emerald-400 font-medium">
                      {user?.ma_google_id ? 'Đã liên kết' : 'Sẵn sàng liên kết'}
                    </strong>
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: DỮ LIỆU VIDEO CỦA USER */}
        {activeTab === 'videos' && (
          <div className="glass-surface rounded-3xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-white flex items-center gap-2">
                  <FileVideo className="w-4 h-4 text-sky-400" />
                  <span>Dữ liệu dự án video của bạn</span>
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Toàn bộ các video bạn đã tải lên, kèm phụ đề (.SRT) và video thành phẩm.
                </p>
              </div>
              <Link
                href="/upload"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 hover:brightness-110 text-white text-xs font-semibold transition-all shadow-md shadow-violet-950/50"
              >
                <span>Tải video mới</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            {loadingRelated ? (
              <div className="py-12 flex flex-col items-center justify-center text-zinc-400 space-y-2">
                <Loader2 className="w-6 h-6 animate-spin text-violet-400" />
                <p className="text-sm">Đang tải danh sách dự án video...</p>
              </div>
            ) : videos.length === 0 ? (
              <div className="py-12 border border-dashed border-white/15 glass-panel-soft rounded-3xl text-center space-y-3">
                <FileVideo className="w-10 h-10 text-zinc-500 mx-auto" />
                <p className="text-sm font-medium text-zinc-300">Bạn chưa có dự án video nào</p>
                <p className="text-xs text-zinc-500 max-w-sm mx-auto">
                  Hãy tải video lên để hệ thống tự động bóc tách âm thanh, bắt chữ phụ đề tiếng Việt và chuyển ngữ đa ngôn ngữ.
                </p>
                <Link
                  href="/upload"
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 hover:brightness-110 text-white text-xs font-semibold transition-all"
                >
                  <span>Tải video đầu tiên</span>
                </Link>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                      <th className="py-3 px-3">Tên dự án</th>
                      <th className="py-3 px-3">Thời lượng</th>
                      <th className="py-3 px-3">Chuyển ngữ & Sub</th>
                      <th className="py-3 px-3">Trạng thái</th>
                      <th className="py-3 px-3">Ngày tạo</th>
                      <th className="py-3 px-3 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {videos.map((vid) => {
                      const statusMeta = formatVideoStatus(vid.trang_thai_xu_ly);
                      const badgeClass = getBadgeClasses(statusMeta.tone);
                      return (
                        <tr key={vid.ma_video} className="hover:bg-white/[0.02] transition-colors">
                          <td className="py-3 px-3 font-medium text-white max-w-[200px] truncate">
                            <div className="flex items-center gap-2">
                              <FileVideo className="w-4 h-4 text-violet-400 shrink-0" />
                              <span className="truncate" title={vid.tieu_de_video}>
                                {vid.tieu_de_video}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-xs text-zinc-300">
                            {vid.thoi_luong_giay ? `${Math.round(vid.thoi_luong_giay)}s` : 'Chưa đo'}
                          </td>
                          <td className="py-3 px-3 text-xs">
                            <span className="inline-flex items-center gap-1 text-emerald-300 font-medium bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                              <Sparkles className="w-3 h-3 text-emerald-400" />
                              {formatLanguage(vid.ngon_ngu_dich || 'vi')}
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            <span className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold ${badgeClass}`}>
                              {statusMeta.label}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-xs text-zinc-400">
                            {vid.ngay_tao ? new Date(vid.ngay_tao).toLocaleDateString('vi-VN') : '—'}
                          </td>
                          <td className="py-3 px-3 text-right">
                            {vid.trang_thai_xu_ly === 'HOAN_TAT' ? (
                              <Link
                                href={`/result?videoId=${vid.ma_video}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-200 text-xs font-medium transition-colors"
                              >
                                <PlayCircle className="w-3.5 h-3.5" />
                                <span>Xem kết quả & Sub</span>
                              </Link>
                            ) : (
                              <Link
                                href={`/pipeline/progress?videoId=${vid.ma_video}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-600/15 hover:bg-violet-600/25 border border-violet-500/30 text-violet-200 text-xs font-medium transition-colors"
                              >
                                <Cpu className="w-3.5 h-3.5" />
                                <span>Tiến trình ({vid.phan_tram_tien_do ?? 0}%)</span>
                              </Link>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: DỮ LIỆU GIAO DỊCH & NẠP PHÚT */}
        {activeTab === 'transactions' && (
          <div className="glass-surface rounded-3xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-white flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-amber-400" />
                  <span>Dữ liệu giao dịch nạp thời lượng</span>
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Lịch sử thanh toán gói phút xử lý video qua cổng PayOS và VietQR.
                </p>
              </div>
              <Link
                href="/pricing"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 hover:brightness-110 text-white text-xs font-semibold transition-all shadow-md shadow-violet-950/50"
              >
                <span>Nạp thêm phút</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            {loadingRelated ? (
              <div className="py-12 flex flex-col items-center justify-center text-zinc-400 space-y-2">
                <Loader2 className="w-6 h-6 animate-spin text-violet-400" />
                <p className="text-sm">Đang tải lịch sử giao dịch...</p>
              </div>
            ) : transactions.length === 0 ? (
              <div className="py-12 border border-dashed border-white/15 glass-panel-soft rounded-3xl text-center space-y-3">
                <CreditCard className="w-10 h-10 text-zinc-500 mx-auto" />
                <p className="text-sm font-medium text-zinc-300">Chưa có giao dịch nạp nào</p>
                <p className="text-xs text-zinc-500 max-w-sm mx-auto">
                  Bạn có thể chọn gói cước phù hợp để nâng cấp thời lượng chuyển ngữ video chất lượng cao.
                </p>
                <Link
                  href="/pricing"
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 hover:brightness-110 text-white text-xs font-semibold transition-all"
                >
                  <span>Xem bảng giá gói cước</span>
                </Link>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                      <th className="py-3 px-3">Mã đơn hàng</th>
                      <th className="py-3 px-3">Gói dịch vụ</th>
                      <th className="py-3 px-3">Số tiền</th>
                      <th className="py-3 px-3">Số phút cộng</th>
                      <th className="py-3 px-3">Trạng thái</th>
                      <th className="py-3 px-3 text-right">Thời gian</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {transactions.map((tx) => (
                      <tr key={tx.ma_giao_dich || tx.ma_don_hang} className="hover:bg-white/[0.02] transition-colors">
                        <td className="py-3 px-3 font-medium text-xs text-zinc-300">
                          {tx.ma_don_hang ? `#${tx.ma_don_hang}` : 'Giao dịch VietQR'}
                        </td>
                        <td className="py-3 px-3 font-medium text-white">
                          {tx.ten_goi || 'Nạp thời lượng'}
                        </td>
                        <td className="py-3 px-3 font-semibold text-zinc-100">
                          {Number(tx.so_tien || 0).toLocaleString('vi-VN')} đ
                        </td>
                        <td className="py-3 px-3 text-emerald-400 font-bold">
                          +{tx.so_phut_mua || tx.so_phut || 0} phút
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold ${
                              tx.trang_thai === 'THANH_CONG' || tx.trang_thai === 'PAID'
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                            }`}
                          >
                            {tx.trang_thai === 'THANH_CONG' || tx.trang_thai === 'PAID'
                              ? 'Thành công'
                              : 'Chờ thanh toán'}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-xs text-zinc-400 text-right">
                          {tx.ngay_tao ? new Date(tx.ngay_tao).toLocaleString('vi-VN') : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: DỮ LIỆU YÊU CẦU HỖ TRỢ (TICKETS) */}
        {activeTab === 'tickets' && (
          <div className="glass-surface rounded-3xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-white flex items-center gap-2">
                  <TicketCheck className="w-4 h-4 text-emerald-400" />
                  <span>Dữ liệu yêu cầu hỗ trợ kỹ thuật của bạn</span>
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Theo dõi trạng thái các ticket hỗ trợ bạn đã gửi đến đội ngũ kỹ thuật ZOREN.
                </p>
              </div>
              <Link
                href="/support"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition-colors"
              >
                <span>Gửi yêu cầu hỗ trợ mới</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            {loadingRelated ? (
              <div className="py-12 flex flex-col items-center justify-center text-zinc-400 space-y-2">
                <Loader2 className="w-6 h-6 animate-spin text-violet-400" />
                <p className="text-sm">Đang tải danh sách yêu cầu hỗ trợ...</p>
              </div>
            ) : tickets.length === 0 ? (
              <div className="py-12 border border-dashed border-[#23283d] rounded-2xl text-center space-y-3">
                <TicketCheck className="w-10 h-10 text-zinc-600 mx-auto" />
                <p className="text-sm font-medium text-zinc-300">Không có yêu cầu hỗ trợ nào đang xử lý</p>
                <p className="text-xs text-zinc-500 max-w-sm mx-auto">
                  Nếu bạn gặp khó khăn trong quá trình xử lý video, tải phụ đề hoặc thanh toán, hãy tạo ticket để chúng tôi hỗ trợ ngay.
                </p>
                <Link
                  href="/support"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition-colors"
                >
                  <span>Gửi ticket hỗ trợ</span>
                </Link>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#1f2336] text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                      <th className="py-3 px-3">Mã Ticket</th>
                      <th className="py-3 px-3">Tiêu đề yêu cầu</th>
                      <th className="py-3 px-3">Phân loại</th>
                      <th className="py-3 px-3">Mức độ ưu tiên</th>
                      <th className="py-3 px-3">Trạng thái</th>
                      <th className="py-3 px-3 text-right">Ngày gửi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#181c2d]">
                    {tickets.map((t) => (
                      <tr key={t.ma_ticket} className="hover:bg-white/[0.02] transition-colors">
                        <td className="py-3 px-3 text-xs font-medium text-zinc-300">
                          {t.ma_hien_thi_ticket || 'Phiếu hỗ trợ'}
                        </td>
                        <td className="py-3 px-3 font-medium text-white max-w-[240px] truncate">
                          {t.tieu_de}
                        </td>
                        <td className="py-3 px-3 text-xs text-zinc-300">
                          {t.danh_muc || 'Hỗ trợ kỹ thuật'}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded text-[11px] font-semibold ${
                              t.muc_do_uu_tien === 'CAO' || t.muc_do_uu_tien === 'KHAN_CAP'
                                ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                                : 'bg-zinc-500/15 text-zinc-300 border border-zinc-500/30'
                            }`}
                          >
                            {t.muc_do_uu_tien || 'Bình thường'}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold ${
                              t.trang_thai === 'DA_DONG' || t.trang_thai === 'DA_GIAI_QUYET'
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                            }`}
                          >
                            {t.trang_thai === 'DA_DONG' || t.trang_thai === 'DA_GIAI_QUYET'
                              ? 'Đã giải quyết'
                              : 'Đang xử lý'}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-xs text-zinc-400 text-right">
                          {t.ngay_tao ? new Date(t.ngay_tao).toLocaleDateString('vi-VN') : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </StudioLayout>
  );
}
