'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StudioLayout } from '@/components/layout/StudioLayout';
import { DataTableControls } from '@/components/ui/DataTableControls';
import { apiClient } from '@/lib/api';
import { maskEmail } from '@/lib/formatters';
import { useAppStore } from '@/store/useAppStore';
import { Badge } from '@/components/ui/shadcn';
import {
  BarChart3,
  Calendar,
  Coins,
  Loader2,
  Receipt,
  TrendingUp,
  Zap,
} from 'lucide-react';

interface RevenueRow {
  ma_giao_dich: string;
  ma_don_hang: string | number;
  so_tien: number;
  so_phut_cong_them: number;
  phuong_thuc_thanh_toan: string;
  trang_thai_thanh_toan: string;
  thoi_gian_giao_dich: string;
  ten_dang_nhap: string;
  ho_ten: string;
  email: string;
  ten_goi: string;
}

interface ChartPoint {
  label: string;
  amount: number;
  orders: number;
}

export default function AdminRevenuePage() {
  const { addToast } = useAppStore();
  const now = new Date();

  const [period, setPeriod] = useState<'day' | 'quarter' | 'year'>('day');
  const [year, setYear] = useState(now.getFullYear());
  const [quarter, setQuarter] = useState(Math.ceil((now.getMonth() + 1) / 3));
  const [dateFilter, setDateFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<RevenueRow[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [chartSeries, setChartSeries] = useState<ChartPoint[]>([]);
  const [summary, setSummary] = useState({
    totalRevenueVnd: 0,
    totalOrders: 0,
    totalMinutesSold: 0,
    avgOrderVnd: 0,
  });

  const fetchRevenue = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get('/admin/revenue', {
        params: {
          period,
          year,
          quarter,
          date: period === 'day' ? dateFilter : '',
          search,
          page,
          limit: pageSize,
        },
      });
      if (res.data?.success && res.data?.data) {
        setItems(res.data.data.items || []);
        setTotalRecords(res.data.data.totalRecords || 0);
        setChartSeries(res.data.data.chartSeries || []);
        if (res.data.data.summary) setSummary(res.data.data.summary);
      }
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Không thể tải báo cáo doanh thu',
        description: err?.response?.data?.message || 'Vui lòng thử lại.',
      });
    } finally {
      setLoading(false);
    }
  }, [period, year, quarter, dateFilter, search, page, pageSize, addToast]);

  useEffect(() => {
    fetchRevenue();
  }, [fetchRevenue]);

  const maxChartAmount = useMemo(
    () => Math.max(1, ...chartSeries.map((c) => c.amount)),
    [chartSeries]
  );

  const years = [now.getFullYear(), now.getFullYear() - 1, now.getFullYear() - 2];

  return (
    <StudioLayout requireAdmin>
      <div className="space-y-6">
        {/* Header + Bộ chọn Ngày / Quý / Năm */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">
              Quản lý Doanh thu &amp; Số tiền đã nạp
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Thống kê chi tiết toàn bộ giao dịch nạp tiền của tất cả tài khoản theo Ngày, Quý và Năm.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-white/[0.04] border border-white/[0.08]">
              {[
                { key: 'day', label: 'Theo Ngày' },
                { key: 'quarter', label: 'Theo Quý' },
                { key: 'year', label: 'Theo Năm' },
              ].map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => {
                    setPeriod(p.key as 'day' | 'quarter' | 'year');
                    setPage(1);
                  }}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    period === p.key
                      ? 'bg-gradient-to-r from-cyan-400 to-indigo-500 text-slate-950 shadow-sm'
                      : 'text-zinc-300 hover:text-white hover:bg-white/[0.05]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {period === 'day' && (
              <input
                type="date"
                value={dateFilter}
                onChange={(e) => {
                  setDateFilter(e.target.value);
                  setPage(1);
                }}
                className="h-9 px-3 rounded-xl bg-white/[0.05] border border-white/[0.12] text-xs text-white outline-none focus:border-cyan-400"
              />
            )}

            {period === 'quarter' && (
              <select
                value={quarter}
                onChange={(e) => {
                  setQuarter(Number(e.target.value));
                  setPage(1);
                }}
                className="h-9 px-3 rounded-xl bg-[#0f1526] border border-white/[0.12] text-xs text-white outline-none focus:border-cyan-400"
              >
                <option value={1}>Quý 1 (T1 – T3)</option>
                <option value={2}>Quý 2 (T4 – T6)</option>
                <option value={3}>Quý 3 (T7 – T9)</option>
                <option value={4}>Quý 4 (T10 – T12)</option>
              </select>
            )}

            <select
              value={year}
              onChange={(e) => {
                setYear(Number(e.target.value));
                setPage(1);
              }}
              className="h-9 px-3 rounded-xl bg-[#0f1526] border border-white/[0.12] text-xs text-white outline-none focus:border-cyan-400"
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  Năm {y}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 4 KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-emerald-200/80">Tổng tiền đã nạp</p>
              <p className="text-2xl font-extrabold text-emerald-300 mt-1">
                {summary.totalRevenueVnd.toLocaleString('vi-VN')}₫
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 flex items-center justify-center">
              <Coins className="w-5 h-5 text-emerald-300" />
            </div>
          </div>

          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-zinc-400">Giao dịch thành công</p>
              <p className="text-2xl font-bold text-white mt-1">{summary.totalOrders}</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 flex items-center justify-center">
              <Receipt className="w-5 h-5 text-cyan-300" />
            </div>
          </div>

          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-zinc-400">Tổng phút đã nạp</p>
              <p className="text-2xl font-bold text-cyan-300 mt-1">
                {summary.totalMinutesSold.toLocaleString('vi-VN')} phút
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-violet-500/15 flex items-center justify-center">
              <Zap className="w-5 h-5 text-violet-300" />
            </div>
          </div>

          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-zinc-400">Giá trị TB / đơn</p>
              <p className="text-2xl font-bold text-amber-300 mt-1">
                {summary.avgOrderVnd.toLocaleString('vi-VN')}₫
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 flex items-center justify-center">
              <TrendingUp className="w-5 h-5 text-amber-300" />
            </div>
          </div>
        </div>

        {/* Biểu đồ doanh thu trực quan */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#0b0f1b]/90 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-cyan-400" />
              <span>
                Biểu đồ doanh thu{' '}
                {period === 'day'
                  ? 'theo Ngày gần nhất'
                  : period === 'quarter'
                    ? `theo 4 Quý năm ${year}`
                    : 'theo các Năm'}
              </span>
            </h2>
            <span className="text-xs text-zinc-500 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" />
              Đơn vị: VNĐ
            </span>
          </div>

          {chartSeries.length === 0 ? (
            <p className="text-xs text-zinc-500 py-8 text-center">
              Chưa có giao dịch thành công trong mốc thời gian này.
            </p>
          ) : (
            <div className="flex items-end gap-3 h-44 pt-4 overflow-x-auto">
              {chartSeries.map((pt) => {
                const heightPct = Math.max(8, Math.round((pt.amount / maxChartAmount) * 100));
                return (
                  <div
                    key={pt.label}
                    className="flex-1 min-w-[64px] flex flex-col items-center gap-2 group"
                  >
                    <span className="text-[10px] font-semibold text-cyan-300 whitespace-nowrap">
                      {pt.amount.toLocaleString('vi-VN')}₫
                    </span>
                    <div className="w-full max-w-[48px] h-28 bg-white/[0.04] rounded-xl flex items-end overflow-hidden border border-white/[0.06]">
                      <div
                        className="w-full bg-gradient-to-t from-indigo-500 to-cyan-400 rounded-t-xl transition-all duration-300 group-hover:brightness-110"
                        style={{ height: `${heightPct}%` }}
                        title={`${pt.label}: ${pt.amount.toLocaleString('vi-VN')}₫ (${pt.orders} đơn)`}
                      />
                    </div>
                    <span className="text-[11px] text-zinc-400 font-medium whitespace-nowrap">
                      {pt.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <DataTableControls
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Tìm nhanh theo mã đơn hàng, username, email..."
          page={page}
          pageSize={pageSize}
          totalRecords={totalRecords}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />

        {/* Bảng chi tiết giao dịch */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#0b0f1b]/90 overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-white/[0.03] text-xs uppercase text-zinc-400 border-b border-white/[0.07]">
                <tr>
                  <th className="px-4 py-3.5">Mã đơn</th>
                  <th className="px-4 py-3.5">Tài khoản</th>
                  <th className="px-4 py-3.5">Gói dịch vụ</th>
                  <th className="px-4 py-3.5">Số tiền</th>
                  <th className="px-4 py-3.5">Số phút cộng</th>
                  <th className="px-4 py-3.5">Trạng thái</th>
                  <th className="px-4 py-3.5">Thời gian</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-zinc-400">
                      <Loader2 className="w-5 h-5 animate-spin inline mr-2" />
                      Đang tải dữ liệu doanh thu...
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-zinc-500">
                      Không có giao dịch nào trong khoảng thời gian đã chọn.
                    </td>
                  </tr>
                ) : (
                  items.map((tx) => (
                    <tr key={tx.ma_giao_dich} className="hover:bg-white/[0.025] transition-colors">
                      <td className="px-4 py-3.5 font-mono text-xs text-cyan-300">
                        #{tx.ma_don_hang}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-white">@{tx.ten_dang_nhap}</p>
                        <p className="text-xs text-zinc-500">{maskEmail(tx.email)}</p>
                      </td>
                      <td className="px-4 py-3.5 text-zinc-200">{tx.ten_goi}</td>
                      <td className="px-4 py-3.5 font-bold text-emerald-300">
                        {Number(tx.so_tien || 0).toLocaleString('vi-VN')}₫
                      </td>
                      <td className="px-4 py-3.5 text-zinc-200">+{tx.so_phut_cong_them} phút</td>
                      <td className="px-4 py-3.5">
                        <Badge
                          variant={
                            tx.trang_thai_thanh_toan === 'DA_THANH_TOAN' ||
                            tx.trang_thai_thanh_toan === 'THANH_CONG' ||
                            tx.trang_thai_thanh_toan === 'PAID'
                              ? 'success'
                              : 'warning'
                          }
                        >
                          {tx.trang_thai_thanh_toan}
                        </Badge>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-zinc-400">
                        {tx.thoi_gian_giao_dich
                          ? new Date(tx.thoi_gian_giao_dich).toLocaleString('vi-VN')
                          : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </StudioLayout>
  );
}
