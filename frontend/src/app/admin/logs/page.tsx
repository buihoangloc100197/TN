'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { StudioLayout } from '@/components/layout/StudioLayout';
import { DataTableControls } from '@/components/ui/DataTableControls';
import { apiClient } from '@/lib/api';
import { formatAuditResult, getBadgeClasses, maskIp, summarizeDevice } from '@/lib/formatters';
import { ShieldCheck, AlertOctagon, Loader2 } from 'lucide-react';

export default function AdminLogsPage() {
  const [tab, setTab] = useState<'audit' | 'system'>('audit');
  const [items, setItems] = useState<any[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [loading, setLoading] = useState(false);
  const [expandedErrIds, setExpandedErrIds] = useState<Record<string, boolean>>({});

  const [search, setSearch] = useState('');
  const [filterVal, setFilterVal] = useState('');
  const [sortBy, setSortBy] = useState('ngay_tao');
  const [sortOrder, setSortOrder] = useState<'ASC' | 'DESC'>('DESC');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const endpoint =
        tab === 'audit' ? '/admin/logs/audit' : '/admin/logs/system';
      const res = await apiClient.get(endpoint, {
        params: {
          search,
          filter: filterVal,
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
  }, [tab, search, filterVal, sortBy, sortOrder, page, pageSize]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const formatLogLevel = (level?: string) => {
    switch (level) {
      case 'CRITICAL':
        return { label: 'Nghiêm trọng', tone: 'rose' as const };
      case 'ERROR':
        return { label: 'Lỗi', tone: 'rose' as const };
      case 'WARN':
        return { label: 'Cảnh báo', tone: 'amber' as const };
      default:
        return { label: 'Thông tin', tone: 'sky' as const };
    }
  };

  return (
    <StudioLayout requireAdmin={true}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">
              Nhật ký hoạt động & Cảnh báo hệ thống
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Theo dõi lịch sử thao tác quản trị, bảo mật đăng nhập và trạng thái vận hành máy chủ.
            </p>
          </div>

          <div className="inline-flex items-center gap-1 glass-surface rounded-full p-1.5">
            <button
              type="button"
              onClick={() => {
                setTab('audit');
                setFilterVal('');
                setPage(1);
              }}
              className={`relative inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium transition-colors ${
                tab === 'audit'
                  ? 'text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {tab === 'audit' && (
                <motion.span
                  layoutId="admin-log-tab"
                  transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                  className="absolute inset-0 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 shadow-[0_4px_16px_-4px_rgba(124,58,237,0.7)]"
                />
              )}
              <ShieldCheck className="w-4 h-4 relative z-10" />
              <span className="relative z-10">Nhật ký hoạt động</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('system');
                setFilterVal('');
                setPage(1);
              }}
              className={`relative inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium transition-colors ${
                tab === 'system'
                  ? 'text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {tab === 'system' && (
                <motion.span
                  layoutId="admin-log-tab"
                  transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                  className="absolute inset-0 rounded-full bg-gradient-to-r from-rose-600 to-amber-600 shadow-[0_4px_16px_-4px_rgba(244,63,94,0.65)]"
                />
              )}
              <AlertOctagon className="w-4 h-4 relative z-10" />
              <span className="relative z-10">Cảnh báo hệ thống</span>
            </button>
          </div>
        </div>

        <DataTableControls
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder={
            tab === 'audit'
              ? 'Tìm theo thao tác, địa chỉ IP hoặc tên đăng nhập...'
              : 'Tìm theo phân hệ phát sinh hoặc nội dung thông báo...'
          }
          filters={[
            tab === 'audit'
              ? {
                  label: 'Kết quả',
                  value: filterVal,
                  onChange: setFilterVal,
                  options: [
                    { label: 'Thành công', value: 'THANH_CONG' },
                    { label: 'Thất bại', value: 'THAT_BAI' },
                  ],
                }
              : {
                  label: 'Mức độ',
                  value: filterVal,
                  onChange: setFilterVal,
                  options: [
                    { label: 'Nghiêm trọng', value: 'CRITICAL' },
                    { label: 'Lỗi', value: 'ERROR' },
                    { label: 'Cảnh báo', value: 'WARN' },
                    { label: 'Thông tin', value: 'INFO' },
                  ],
                },
          ]}
          sortBy={sortBy}
          onSortByChange={setSortBy}
          sortOptions={[
            { label: 'Thời điểm ghi nhận', value: 'ngay_tao' },
            {
              label: tab === 'audit' ? 'Loại thao tác' : 'Mức độ cảnh báo',
              value: tab === 'audit' ? 'hanh_dong' : 'muc_do_loi',
            },
          ]}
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
            {tab === 'audit' ? (
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-white/[0.08] bg-white/[0.03] text-xs font-semibold text-zinc-400">
                    <th className="py-3.5 px-4">Tài khoản</th>
                    <th className="py-3.5 px-4">Thao tác & Chi tiết</th>
                    <th className="py-3.5 px-4">Địa chỉ IP & Thiết bị</th>
                    <th className="py-3.5 px-4">Kết quả</th>
                    <th className="py-3.5 px-4">Thời gian</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {loading ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-sm text-zinc-400">
                        <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-violet-400" />
                        Đang tải nhật ký hoạt động...
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-sm text-zinc-500">
                        Chưa có bản ghi hoạt động nào.
                      </td>
                    </tr>
                  ) : (
                    items.map((row) => {
                      const resMeta = formatAuditResult(row.ket_qua);
                      return (
                        <tr key={row.ma_kiem_toan} className="hover:bg-white/[0.02] transition-colors">
                          <td className="py-3.5 px-4 font-semibold text-white">
                            {row.ten_dang_nhap || 'Hệ thống'}
                          </td>
                          <td className="py-3.5 px-4">
                            <p className="font-medium text-violet-300">{row.hanh_dong}</p>
                            <p className="text-xs text-zinc-400 mt-0.5">
                              {row.chi_tiet || row.doi_tuong_tac_dong}
                            </p>
                          </td>
                          <td className="py-3.5 px-4">
                            <p className="text-xs text-zinc-300">{maskIp(row.dia_chi_ip)}</p>
                            <p className="text-xs text-zinc-500 truncate max-w-[220px] mt-0.5">
                              {summarizeDevice(row.thong_tin_trinh_duyet)}
                            </p>
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${getBadgeClasses(
                                resMeta.tone
                              )}`}
                            >
                              {resMeta.label}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-zinc-400">
                            {row.ngay_tao ? new Date(row.ngay_tao).toLocaleString('vi-VN') : '—'}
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
                    <th className="py-3.5 px-4">Mức độ</th>
                    <th className="py-3.5 px-4">Phân hệ</th>
                    <th className="py-3.5 px-4">Nội dung cảnh báo</th>
                    <th className="py-3.5 px-4">Thời gian</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {loading ? (
                    <tr>
                      <td colSpan={4} className="py-12 text-center text-sm text-zinc-400">
                        <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-violet-400" />
                        Đang tải nhật ký hệ thống...
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-12 text-center text-sm text-emerald-400 font-medium">
                        ✓ Hệ thống vận hành ổn định, không có cảnh báo lỗi phát sinh.
                      </td>
                    </tr>
                  ) : (
                    items.map((err) => {
                      const lvl = formatLogLevel(err.muc_do_loi);
                      return (
                        <tr key={err.ma_log_he_thong} className="hover:bg-white/[0.02] transition-colors">
                          <td className="py-3.5 px-4">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${getBadgeClasses(
                                lvl.tone
                              )}`}
                            >
                              {lvl.label}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-xs font-medium text-amber-300">
                            {err.nguon_phat_sinh}
                          </td>
                          <td className="py-3.5 px-4 text-zinc-200">
                            <p className="font-medium">{err.thong_diep_loi}</p>
                            {err.stack_trace && (
                              <div className="mt-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedErrIds((prev) => ({
                                      ...prev,
                                      [err.ma_log_he_thong]: !prev[err.ma_log_he_thong],
                                    }))
                                  }
                                  className="text-xs text-zinc-400 hover:text-zinc-200 underline-offset-2 hover:underline transition-colors"
                                >
                                  {expandedErrIds[err.ma_log_he_thong]
                                    ? 'Ẩn chi tiết kỹ thuật'
                                    : 'Xem chi tiết kỹ thuật'}
                                </button>
                                {expandedErrIds[err.ma_log_he_thong] && (
                                  <pre className="text-xs text-zinc-500 mt-1.5 overflow-x-auto max-w-xl p-2 rounded-lg bg-[#090a0f] border border-white/[0.06]">
                                    {err.stack_trace}
                                  </pre>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-zinc-400">
                            {err.ngay_tao ? new Date(err.ngay_tao).toLocaleString('vi-VN') : '—'}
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
