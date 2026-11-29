'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { StudioLayout } from '@/components/layout/StudioLayout';
import { DataTableControls } from '@/components/ui/DataTableControls';
import { apiClient } from '@/lib/api';
import {
  formatPaymentStatus,
  formatQuotaReason,
  getBadgeClasses,
} from '@/lib/formatters';
import { CreditCard, ArrowUpRight, ArrowDownRight, Loader2 } from 'lucide-react';
import { ShimmerButton } from '@/components/ui/shimmer-button';
import { Badge } from '@/components/ui/shadcn';

export default function BillingHistoryPage() {
  const [activeTab, setActiveTab] = useState<'transactions' | 'quota_logs'>('transactions');
  const [items, setItems] = useState<any[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [loading, setLoading] = useState(false);

  const [search, setSearch] = useState('');
  const [filterVal, setFilterVal] = useState('');
  const [sortBy, setSortBy] = useState('ngay_tao');
  const [sortOrder, setSortOrder] = useState<'ASC' | 'DESC'>('DESC');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const endpoint =
        activeTab === 'transactions'
          ? '/payments/transactions'
          : '/payments/quota-logs';
      const res = await apiClient.get(endpoint, {
        params: {
          search,
          status: activeTab === 'transactions' ? filterVal : undefined,
          reason: activeTab === 'quota_logs' ? filterVal : undefined,
          sortBy,
          sortOrder,
          page,
          limit: pageSize,
        },
      });
      if (res.data?.success && res.data?.data) {
        setItems(res.data.data.items || []);
        setTotalRecords(res.data.data.totalRecords || 0);
      }
    } catch {
      // Đã xử lý toàn cục
    } finally {
      setLoading(false);
    }
  }, [activeTab, search, filterVal, sortBy, sortOrder, page, pageSize]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  return (
    <StudioLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">
              Lịch sử giao dịch & Biến động thời lượng
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Tra cứu chi tiết các đơn hàng nạp tiền và nhật ký cộng trừ phút xử lý video.
            </p>
          </div>

          <Link href="/pricing">
            <ShimmerButton className="px-5 py-2.5">
              <CreditCard className="w-4 h-4" />
              <span>Nạp thêm phút</span>
            </ShimmerButton>
          </Link>
        </div>

        {/* Thanh chuyển tab */}
        <div className="inline-flex items-center gap-1 glass-surface rounded-full p-1.5">
          <button
            type="button"
            onClick={() => {
              setActiveTab('transactions');
              setFilterVal('');
              setSortBy('ngay_tao');
              setPage(1);
            }}
            className={`relative px-5 py-2 rounded-full text-sm font-medium transition-colors ${
              activeTab === 'transactions'
                ? 'text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {activeTab === 'transactions' && (
              <motion.span
                layoutId="billing-tab"
                transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                className="absolute inset-0 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 shadow-[0_4px_16px_-4px_rgba(124,58,237,0.7)]"
              />
            )}
            <span className="relative z-10">Giao dịch thanh toán</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('quota_logs');
              setFilterVal('');
              setSortBy('ngay_tao');
              setPage(1);
            }}
            className={`relative px-5 py-2 rounded-full text-sm font-medium transition-colors ${
              activeTab === 'quota_logs'
                ? 'text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {activeTab === 'quota_logs' && (
              <motion.span
                layoutId="billing-tab"
                transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                className="absolute inset-0 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 shadow-[0_4px_16px_-4px_rgba(124,58,237,0.7)]"
              />
            )}
            <span className="relative z-10">Lịch sử biến động phút</span>
          </button>
        </div>

        <DataTableControls
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder={
            activeTab === 'transactions'
              ? 'Tìm theo mã đơn hàng hoặc tên gói cước...'
              : 'Tìm theo mã tham chiếu đơn hàng hoặc dự án...'
          }
          filters={[
            activeTab === 'transactions'
              ? {
                  label: 'Trạng thái',
                  value: filterVal,
                  onChange: setFilterVal,
                  options: [
                    { label: 'Thành công', value: 'DA_THANH_TOAN' },
                    { label: 'Chờ thanh toán', value: 'DANG_CHO' },
                    { label: 'Thất bại', value: 'THAT_BAI' },
                  ],
                }
              : {
                  label: 'Loại biến động',
                  value: filterVal,
                  onChange: setFilterVal,
                  options: [
                    { label: 'Nạp phút qua VietQR', value: 'NAP_TIEN_PAYOS' },
                    { label: 'Sử dụng xử lý video', value: 'KHAU_TRU_XU_LY_VIDEO' },
                    { label: 'Hoàn phút do sự cố', value: 'HOAN_TRA_SU_CO' },
                  ],
                },
          ]}
          sortBy={sortBy}
          onSortByChange={setSortBy}
          sortOptions={
            activeTab === 'transactions'
              ? [
                  { label: 'Thời gian tạo', value: 'ngay_tao' },
                  { label: 'Số tiền thanh toán', value: 'so_tien' },
                  { label: 'Số phút cộng thêm', value: 'so_phut_cong_them' },
                ]
              : [
                  { label: 'Thời điểm ghi nhận', value: 'ngay_tao' },
                  { label: 'Số phút thay đổi', value: 'so_phut_thay_doi' },
                ]
          }
          sortOrder={sortOrder}
          onSortOrderChange={setSortOrder}
          page={page}
          pageSize={pageSize}
          totalRecords={totalRecords}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />

        <div className="glass-surface rounded-3xl overflow-hidden">
          <div className="overflow-x-auto">
            {activeTab === 'transactions' ? (
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-white/[0.08] bg-white/[0.03] text-xs font-semibold text-zinc-400">
                    <th className="py-3.5 px-4">Mã đơn hàng</th>
                    <th className="py-3.5 px-4">Gói dịch vụ</th>
                    <th className="py-3.5 px-4">Số tiền</th>
                    <th className="py-3.5 px-4">Thời lượng cộng</th>
                    <th className="py-3.5 px-4">Trạng thái</th>
                    <th className="py-3.5 px-4">Thời gian</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-sm text-zinc-400">
                        <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-violet-400" />
                        Đang tải lịch sử giao dịch...
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-sm text-zinc-500">
                        Chưa có giao dịch thanh toán nào.
                      </td>
                    </tr>
                  ) : (
                    items.map((gd) => {
                      const st = formatPaymentStatus(gd.trang_thai_thanh_toan);
                      return (
                        <tr key={gd.ma_giao_dich} className="hover:bg-white/[0.02] transition-colors">
                          <td className="py-3.5 px-4 font-semibold text-white">
                            #{gd.ma_don_hang}
                          </td>
                          <td className="py-3.5 px-4 text-zinc-200">{gd.ten_goi}</td>
                          <td className="py-3.5 px-4 font-semibold text-white">
                            {Number(gd.so_tien).toLocaleString('vi-VN')} ₫
                          </td>
                          <td className="py-3.5 px-4 font-semibold text-emerald-400">
                            +{gd.so_phut_cong_them} phút
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`px-2.5 py-1 rounded-full text-xs font-medium ${getBadgeClasses(
                                st.tone
                              )}`}
                            >
                              {st.label}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-zinc-400">
                            {gd.ngay_tao ? new Date(gd.ngay_tao).toLocaleString('vi-VN') : '—'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-white/[0.08] bg-white/[0.03] text-xs font-semibold text-zinc-400">
                    <th className="py-3.5 px-4">Biến động</th>
                    <th className="py-3.5 px-4">Số dư trước → sau</th>
                    <th className="py-3.5 px-4">Nội dung</th>
                    <th className="py-3.5 px-4">Mã tham chiếu</th>
                    <th className="py-3.5 px-4">Thời gian</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {loading ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-sm text-zinc-400">
                        <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-violet-400" />
                        Đang tải lịch sử biến động...
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-sm text-zinc-500">
                        Chưa có bản ghi biến động thời lượng nào.
                      </td>
                    </tr>
                  ) : (
                    items.map((nk) => {
                      const isPositive = Number(nk.so_phut_thay_doi) >= 0;
                      return (
                        <tr key={nk.ma_nhat_ky} className="hover:bg-white/[0.02] transition-colors">
                          <td className="py-3.5 px-4 font-semibold">
                            <span
                              className={`inline-flex items-center gap-1 ${
                                isPositive ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {isPositive ? (
                                <ArrowUpRight className="w-4 h-4" />
                              ) : (
                                <ArrowDownRight className="w-4 h-4" />
                              )}
                              {isPositive ? `+${nk.so_phut_thay_doi}` : nk.so_phut_thay_doi} phút
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-zinc-300">
                            {nk.so_du_truoc_khi_doi} phút →{' '}
                            <strong className="text-white font-semibold">
                              {nk.so_du_sau_khi_doi} phút
                            </strong>
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="px-2.5 py-1 rounded-full bg-violet-500/10 border border-violet-500/20 text-violet-300 text-xs font-medium">
                              {formatQuotaReason(nk.ly_do_thay_doi)}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-zinc-400">
                            {nk.ma_tham_chieu || '—'}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-zinc-400">
                            {nk.ngay_tao ? new Date(nk.ngay_tao).toLocaleString('vi-VN') : '—'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </StudioLayout>
  );
}
