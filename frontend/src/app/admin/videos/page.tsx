'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { StudioLayout } from '@/components/layout/StudioLayout';
import { DataTableControls } from '@/components/ui/DataTableControls';
import { apiClient } from '@/lib/api';
import { maskEmail } from '@/lib/formatters';
import { useAppStore } from '@/store/useAppStore';
import { Badge, Button } from '@/components/ui/shadcn';
import {
  CheckCircle2,
  Clock,
  Film,
  Loader2,
  Play,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';

interface AdminVideoRow {
  ma_video: string;
  tieu_de_video: string;
  thoi_luong_giay: number;
  dinh_dang_tep: string;
  ngon_ngu_nguon: string;
  ngon_ngu_dich: string;
  trang_thai_xu_ly: string;
  phan_tram_tien_do: number;
  thong_bao_loi?: string | null;
  ngay_tao: string;
  ten_dang_nhap: string;
  ho_ten: string;
  email: string;
}

export default function AdminVideosPage() {
  const { addToast } = useAppStore();
  const [items, setItems] = useState<AdminVideoRow[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [summary, setSummary] = useState({
    totalVideos: 0,
    completedVideos: 0,
    failedVideos: 0,
    totalDurationSec: 0,
  });
  const [loading, setLoading] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [deletingVideo, setDeletingVideo] = useState<AdminVideoRow | null>(null);
  const [previewVideo, setPreviewVideo] = useState<{
    row: AdminVideoRow;
    streamUrl?: string | null;
    loading: boolean;
  } | null>(null);

  const handleOpenPreview = async (row: AdminVideoRow) => {
    setPreviewVideo({ row, streamUrl: null, loading: true });
    try {
      const res = await apiClient.get(`/videos/${row.ma_video}`);
      const d = res.data?.data;
      setPreviewVideo({
        row,
        streamUrl: d?.outputVideoStreamUrl || d?.sourceVideoStreamUrl || null,
        loading: false,
      });
    } catch {
      setPreviewVideo({ row, streamUrl: null, loading: false });
    }
  };

  const fetchVideos = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get('/admin/videos', {
        params: { search, status: statusFilter, page, limit: pageSize },
      });
      if (res.data?.success && res.data?.data) {
        setItems(res.data.data.items || []);
        setTotalRecords(res.data.data.totalRecords || 0);
        if (res.data.data.summary) setSummary(res.data.data.summary);
      }
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Không thể tải danh sách video',
        description: err?.response?.data?.message || 'Vui lòng thử lại.',
      });
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, page, pageSize, addToast]);

  useEffect(() => {
    fetchVideos();
  }, [fetchVideos]);

  const handleDelete = async () => {
    if (!deletingVideo) return;
    try {
      const res = await apiClient.delete(`/admin/videos/${deletingVideo.ma_video}`);
      if (res.data?.success) {
        addToast({ type: 'success', title: 'Đã xóa video khỏi hệ thống' });
        setDeletingVideo(null);
        fetchVideos();
      }
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Không thể xóa video',
        description: err?.response?.data?.message || 'Đã xảy ra lỗi.',
      });
    }
  };

  return (
    <StudioLayout requireAdmin>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Quản lý Video đã tạo</h1>
          <p className="text-sm text-zinc-400 mt-1">
            Theo dõi toàn bộ dự án video được khởi tạo trên hệ thống, trạng thái xử lý và kiểm duyệt nội dung.
          </p>
        </div>

        {/* KPI Cards (bấm trực tiếp để lọc bảng tương ứng) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={() => {
              setStatusFilter('');
              setPage(1);
            }}
            className="text-left rounded-2xl border border-white/[0.08] hover:border-cyan-400/40 bg-white/[0.03] hover:bg-white/[0.05] p-4 flex items-center justify-between transition-colors"
          >
            <div>
              <p className="text-xs text-zinc-400">Tổng số video</p>
              <p className="text-2xl font-bold text-white mt-1">{summary.totalVideos}</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center">
              <Film className="w-5 h-5 text-cyan-300" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter('HOAN_TAT');
              setPage(1);
            }}
            className="text-left rounded-2xl border border-white/[0.08] hover:border-emerald-400/40 bg-white/[0.03] hover:bg-white/[0.05] p-4 flex items-center justify-between transition-colors"
          >
            <div>
              <p className="text-xs text-zinc-400">Hoàn thành</p>
              <p className="text-2xl font-bold text-emerald-400 mt-1">{summary.completedVideos}</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5 text-emerald-400" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter('THAT_BAI');
              setPage(1);
            }}
            className="text-left rounded-2xl border border-white/[0.08] hover:border-rose-400/40 bg-white/[0.03] hover:bg-white/[0.05] p-4 flex items-center justify-between transition-colors"
          >
            <div>
              <p className="text-xs text-zinc-400">Gặp lỗi / Thất bại</p>
              <p className="text-2xl font-bold text-rose-400 mt-1">{summary.failedVideos}</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-400/30 flex items-center justify-center">
              <XCircle className="w-5 h-5 text-rose-400" />
            </div>
          </button>

          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-zinc-400">Tổng thời lượng</p>
              <p className="text-2xl font-bold text-violet-300 mt-1">
                {Math.ceil(summary.totalDurationSec / 60)} phút
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-violet-500/15 border border-violet-400/30 flex items-center justify-center">
              <Clock className="w-5 h-5 text-violet-300" />
            </div>
          </div>
        </div>

        <DataTableControls
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Tìm nhanh theo tên video, username, email..."
          filters={[
            {
              label: 'Trạng thái',
              value: statusFilter,
              onChange: setStatusFilter,
              options: [
                { label: 'Hoàn thành', value: 'HOAN_TAT' },
                { label: 'Đang xử lý', value: 'DANG_XU_LY' },
                { label: 'Chờ tải lên', value: 'CHO_TAI_LEN' },
                { label: 'Thất bại', value: 'THAT_BAI' },
              ],
            },
          ]}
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
                  <th className="px-4 py-3.5">Tiêu đề Video</th>
                  <th className="px-4 py-3.5">Người tạo</th>
                  <th className="px-4 py-3.5">Ngôn ngữ</th>
                  <th className="px-4 py-3.5">Thời lượng</th>
                  <th className="px-4 py-3.5">Trạng thái</th>
                  <th className="px-4 py-3.5">Ngày tạo</th>
                  <th className="px-4 py-3.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-zinc-400">
                      <Loader2 className="w-5 h-5 animate-spin inline mr-2" />
                      Đang tải dữ liệu video...
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-zinc-500">
                      Chưa có video nào khớp bộ lọc.
                    </td>
                  </tr>
                ) : (
                  items.map((v) => (
                    <tr key={v.ma_video} className="hover:bg-white/[0.025] transition-colors">
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-white max-w-[240px] truncate">
                          {v.tieu_de_video}
                        </p>
                        <p className="text-[11px] text-zinc-500 font-mono">
                          {v.dinh_dang_tep || 'MP4'}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-zinc-200">@{v.ten_dang_nhap}</p>
                        <p className="text-xs text-zinc-500">{maskEmail(v.email)}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <Badge variant="violet">
                          {(v.ngon_ngu_nguon || 'auto').toUpperCase()} → {(v.ngon_ngu_dich || 'en').toUpperCase()}
                        </Badge>
                      </td>
                      <td className="px-4 py-3.5 text-zinc-300">
                        {v.thoi_luong_giay ? `${Math.ceil(v.thoi_luong_giay / 60)} phút` : '—'}
                      </td>
                      <td className="px-4 py-3.5">
                        <Badge
                          variant={
                            v.trang_thai_xu_ly === 'HOAN_TAT' ||
                            v.trang_thai_xu_ly === 'HOAN_THANH'
                              ? 'success'
                              : v.trang_thai_xu_ly === 'THAT_BAI'
                                ? 'error'
                                : 'warning'
                          }
                        >
                          {v.trang_thai_xu_ly === 'HOAN_TAT' ||
                          v.trang_thai_xu_ly === 'HOAN_THANH'
                            ? 'Hoàn thành'
                            : v.trang_thai_xu_ly}{' '}
                          ({v.phan_tram_tien_do ?? 0}%)
                        </Badge>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-zinc-400">
                        {v.ngay_tao ? new Date(v.ngay_tao).toLocaleString('vi-VN') : '—'}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleOpenPreview(v)}
                            title="Xem video"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 text-xs font-semibold transition-colors"
                          >
                            <Play className="w-3.5 h-3.5" />
                            Xem
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingVideo(v)}
                            title="Xóa video"
                            className="p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-300 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Centered Video Preview Modal */}
        {previewVideo && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-3xl rounded-3xl bg-[#101526] border border-white/15 p-6 space-y-4 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-lg font-bold text-white truncate">
                    {previewVideo.row.tieu_de_video}
                  </h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    @{previewVideo.row.ten_dang_nhap} •{' '}
                    {(previewVideo.row.ngon_ngu_nguon || 'auto').toUpperCase()} →{' '}
                    {(previewVideo.row.ngon_ngu_dich || 'vi').toUpperCase()} •{' '}
                    {Math.ceil((previewVideo.row.thoi_luong_giay || 60) / 60)} phút
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewVideo(null)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {previewVideo.loading ? (
                <div className="h-64 rounded-2xl bg-black/60 border border-white/10 flex items-center justify-center text-zinc-400 text-sm">
                  <Loader2 className="w-5 h-5 animate-spin mr-2" />
                  Đang nạp trình phát video...
                </div>
              ) : previewVideo.streamUrl ? (
                <div className="rounded-2xl overflow-hidden bg-black border border-white/10">
                  <video
                    key={previewVideo.streamUrl}
                    src={previewVideo.streamUrl}
                    controls
                    playsInline
                    autoPlay
                    className="w-full max-h-[460px] mx-auto bg-black"
                  />
                </div>
              ) : (
                <div className="rounded-2xl bg-[#0a0f1d] border border-cyan-500/25 p-8 text-center space-y-2">
                  <Film className="w-10 h-10 text-cyan-400 mx-auto" />
                  <p className="text-sm font-semibold text-white">
                    Video thành phẩm được xuất và lưu trực tiếp trên máy tính người dùng (ZOREN Studio Desktop)
                  </p>
                  <p className="text-xs text-zinc-400 max-w-md mx-auto">
                    Hệ thống lưu trữ thông tin dự án &amp; thời lượng trên máy chủ để đảm bảo quyền riêng tư và không chiếm dung lượng đám mây.
                  </p>
                </div>
              )}

              <div className="flex justify-end pt-1">
                <Button variant="outline" onClick={() => setPreviewVideo(null)}>
                  Đóng
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Confirm Delete Modal */}
        {deletingVideo && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-3xl bg-[#101526] border border-white/15 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-white">Xác nhận xóa video</h3>
                <button
                  type="button"
                  onClick={() => setDeletingVideo(null)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-zinc-300">
                Bạn có chắc chắn muốn xóa dự án{' '}
                <strong className="text-white">{deletingVideo.tieu_de_video}</strong> của{' '}
                <strong className="text-cyan-300">@{deletingVideo.ten_dang_nhap}</strong>?
              </p>
              <div className="flex justify-end gap-2.5 pt-2">
                <Button variant="outline" onClick={() => setDeletingVideo(null)}>
                  Hủy
                </Button>
                <Button
                  type="button"
                  onClick={handleDelete}
                  className="bg-rose-600 hover:bg-rose-500 text-white"
                >
                  Xóa vĩnh viễn
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </StudioLayout>
  );
}
