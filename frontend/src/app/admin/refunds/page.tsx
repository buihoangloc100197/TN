'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { StudioLayout } from '@/components/layout/StudioLayout';
import { DataTableControls } from '@/components/ui/DataTableControls';
import { apiClient } from '@/lib/api';
import { maskEmail } from '@/lib/formatters';
import { useAppStore } from '@/store/useAppStore';
import { Badge, Button } from '@/components/ui/shadcn';
import {
  AlertTriangle,
  Calendar,
  Loader2,
  Plus,
  RotateCcw,
  X,
  Zap,
} from 'lucide-react';

interface RefundRow {
  ma_nhat_ky: string;
  ma_nguoi_dung: string;
  so_phut_thay_doi: number;
  so_du_truoc_khi_doi: number;
  so_du_sau_khi_doi: number;
  ly_do_thay_doi: string;
  ma_tham_chieu?: string | null;
  ngay_tao: string;
  ten_dang_nhap: string;
  ho_ten: string;
  email: string;
}

interface SimpleUserOption {
  ma_nguoi_dung: string;
  ten_dang_nhap: string;
  ho_ten: string;
  email: string;
  vai_tro: string;
}

export default function AdminRefundsPage() {
  const { addToast } = useAppStore();
  const [items, setItems] = useState<RefundRow[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [summary, setSummary] = useState({
    totalRefundCount: 0,
    totalMinutesRefunded: 0,
    refundsThisMonth: 0,
  });
  const [loading, setLoading] = useState(false);

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Modal tạo hoàn trả credit
  const [showModal, setShowModal] = useState(false);
  const [userOptions, setUserOptions] = useState<SimpleUserOption[]>([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [refundMinutes, setRefundMinutes] = useState(5);
  const [refundReason, setRefundReason] = useState('');
  const [referenceCode, setReferenceCode] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const fetchRefunds = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get('/admin/refunds', {
        params: { search, page, limit: pageSize },
      });
      if (res.data?.success && res.data?.data) {
        setItems(res.data.data.items || []);
        setTotalRecords(res.data.data.totalRecords || 0);
        if (res.data.data.summary) setSummary(res.data.data.summary);
      }
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Không thể tải danh sách hoàn trả Credit',
        description: err?.response?.data?.message || 'Vui lòng thử lại.',
      });
    } finally {
      setLoading(false);
    }
  }, [search, page, pageSize, addToast]);

  useEffect(() => {
    fetchRefunds();
  }, [fetchRefunds]);

  const openRefundModal = async () => {
    setShowModal(true);
    if (userOptions.length === 0) {
      try {
        const res = await apiClient.get('/admin/users', { params: { limit: 0 } });
        const list: SimpleUserOption[] = (res.data?.data?.items || []).filter(
          (u: SimpleUserOption) => u.vai_tro !== 'quan_tri_vien'
        );
        setUserOptions(list);
        if (list.length > 0) setSelectedUserId(list[0].ma_nguoi_dung);
      } catch {
        // ignore
      }
    }
  };

  const handleSubmitRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserId || !refundReason.trim() || refundMinutes <= 0) return;
    setSubmitting(true);
    try {
      const res = await apiClient.post('/admin/refunds', {
        userId: selectedUserId,
        minutes: Number(refundMinutes),
        reason: refundReason.trim(),
        referenceCode: referenceCode.trim(),
      });
      if (res.data?.success) {
        addToast({
          type: 'success',
          title: 'Hoàn trả Credit thành công',
          description: res.data.message,
        });
        setShowModal(false);
        setRefundMinutes(5);
        setRefundReason('');
        setReferenceCode('');
        fetchRefunds();
      }
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Không thể hoàn trả Credit',
        description: err?.response?.data?.message || 'Đã xảy ra lỗi.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <StudioLayout requireAdmin>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">
              Quản lý Hoàn trả Credit do Sự cố
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Theo dõi và cấp bù lại số lượng Credit (phút) cho người dùng khi gặp sự cố xử lý video hoặc gián đoạn hệ thống.
            </p>
          </div>

          <Button
            type="button"
            onClick={openRefundModal}
            className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-400 to-indigo-500 text-slate-950 font-bold px-5 py-2.5 shadow-lg"
          >
            <Plus className="w-4 h-4" />
            <span>Hoàn trả Credit sự cố</span>
          </Button>
        </div>

        {/* 3 KPI Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.06] p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-amber-200/80">Tổng Credit đã hoàn trả</p>
              <p className="text-2xl font-extrabold text-amber-300 mt-1">
                +{summary.totalMinutesRefunded.toLocaleString('vi-VN')} phút
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 flex items-center justify-center">
              <Zap className="w-5 h-5 text-amber-300" />
            </div>
          </div>

          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-zinc-400">Tổng lượt hoàn trả</p>
              <p className="text-2xl font-bold text-white mt-1">{summary.totalRefundCount}</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 flex items-center justify-center">
              <RotateCcw className="w-5 h-5 text-cyan-300" />
            </div>
          </div>

          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-zinc-400">Lượt hoàn trả tháng này</p>
              <p className="text-2xl font-bold text-rose-300 mt-1">{summary.refundsThisMonth}</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-rose-500/15 flex items-center justify-center">
              <Calendar className="w-5 h-5 text-rose-300" />
            </div>
          </div>
        </div>

        <DataTableControls
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Tìm nhanh theo username, email, lý do sự cố..."
          page={page}
          pageSize={pageSize}
          totalRecords={totalRecords}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />

        {/* Table */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#0b0f1b]/90 overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-white/[0.03] text-xs uppercase text-zinc-400 border-b border-white/[0.07]">
                <tr>
                  <th className="px-4 py-3.5">Tài khoản nhận</th>
                  <th className="px-4 py-3.5">Credit hoàn trả</th>
                  <th className="px-4 py-3.5">Biến động số dư</th>
                  <th className="px-4 py-3.5">Lý do sự cố</th>
                  <th className="px-4 py-3.5">Mã tham chiếu</th>
                  <th className="px-4 py-3.5">Thời gian</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-zinc-400">
                      <Loader2 className="w-5 h-5 animate-spin inline mr-2" />
                      Đang tải lịch sử hoàn trả...
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-zinc-500">
                      Chưa có lượt hoàn trả Credit sự cố nào.
                    </td>
                  </tr>
                ) : (
                  items.map((r) => (
                    <tr key={r.ma_nhat_ky} className="hover:bg-white/[0.025] transition-colors">
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-white">@{r.ten_dang_nhap}</p>
                        <p className="text-xs text-zinc-500">{maskEmail(r.email)}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <Badge variant="success">+{r.so_phut_thay_doi} phút</Badge>
                      </td>
                      <td className="px-4 py-3.5 text-xs font-mono text-zinc-300">
                        {r.so_du_truoc_khi_doi} → <strong className="text-emerald-300">{r.so_du_sau_khi_doi} phút</strong>
                      </td>
                      <td className="px-4 py-3.5 text-zinc-200 max-w-xs">
                        {r.ly_do_thay_doi}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-zinc-400">
                        {r.ma_tham_chieu || '—'}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-zinc-400">
                        {r.ngay_tao ? new Date(r.ngay_tao).toLocaleString('vi-VN') : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Modal Hoàn trả Credit sự cố */}
        {showModal && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-lg rounded-3xl bg-[#101526] border border-white/15 p-6 space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5 text-amber-400" />
                  <h3 className="text-lg font-bold text-white">Cấp hoàn trả Credit do sự cố</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSubmitRefund} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Chọn tài khoản người dùng
                  </label>
                  <select
                    required
                    value={selectedUserId}
                    onChange={(e) => setSelectedUserId(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-[#090d1a] border border-white/15 text-sm text-white outline-none focus:border-cyan-400"
                  >
                    {userOptions.map((u) => (
                      <option key={u.ma_nguoi_dung} value={u.ma_nguoi_dung}>
                        @{u.ten_dang_nhap} ({u.ho_ten || u.email})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                      Số Credit hoàn trả (phút)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      required
                      value={refundMinutes}
                      onChange={(e) => setRefundMinutes(Number(e.target.value))}
                      className="w-full h-10 px-3 rounded-xl bg-[#090d1a] border border-white/15 text-sm text-white outline-none focus:border-cyan-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                      Mã sự cố / Ticket (tùy chọn)
                    </label>
                    <input
                      type="text"
                      value={referenceCode}
                      onChange={(e) => setReferenceCode(e.target.value)}
                      placeholder="VD: TICKET-102"
                      className="w-full h-10 px-3 rounded-xl bg-[#090d1a] border border-white/15 text-sm text-white outline-none focus:border-cyan-400"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Lý do hoàn trả sự cố
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={refundReason}
                    onChange={(e) => setRefundReason(e.target.value)}
                    placeholder="Mô tả ngắn gọn sự cố (ví dụ: Lỗi mạng khi dịch video, treo tiến trình...)"
                    className="w-full p-3 rounded-xl bg-[#090d1a] border border-white/15 text-sm text-white outline-none focus:border-cyan-400"
                  />
                </div>

                <div className="flex justify-end gap-2.5 pt-2">
                  <Button type="button" variant="outline" onClick={() => setShowModal(false)}>
                    Hủy
                  </Button>
                  <Button type="submit" disabled={submitting}>
                    {submitting ? 'Đang xử lý...' : `Xác nhận hoàn +${refundMinutes} phút`}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </StudioLayout>
  );
}
