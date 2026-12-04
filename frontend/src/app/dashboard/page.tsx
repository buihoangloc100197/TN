'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { RingProgress, SegmentedControl, Stepper, Table } from '@mantine/core';
import { StudioLayout } from '@/components/layout/StudioLayout';
import { DataTableControls } from '@/components/ui/DataTableControls';
import { apiClient } from '@/lib/api';
import { useAppStore } from '@/store/useAppStore';
import {
  formatLanguage,
  formatVideoStatus,
  getVietnameseGreeting,
} from '@/lib/formatters';
import {
  Plus,
  Upload,
  Cpu,
  PlayCircle,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowRight,
  FileVideo,
  Zap,
  Trash2,
  Sparkles,
  Layers,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { MagicCard } from '@/components/ui/magic-card';
import { ShimmerButton } from '@/components/ui/shimmer-button';
import { Badge, Button, Progress } from '@/components/ui/shadcn';
import { BorderBeam } from '@/components/ui/motion-primitives';
import { AnimatedShinyText, BackgroundBeams, NumberTicker } from '@/components/ui/bento-effects';

export interface VideoProjectItem {
  ma_video: string;
  tieu_de_video: string;
  khoa_luu_tru_video_goc: string;
  thoi_luong_giay: number;
  dinh_dang_tep: string;
  ngon_ngu_nguon: string;
  ngon_ngu_dich: string;
  trang_thai_xu_ly: string;
  giai_doan_hien_tai: string;
  phan_tram_tien_do: number;
  khoa_luu_tru_video_thanh_pham: string;
  sourceVideoStreamUrl?: string | null;
  outputVideoStreamUrl?: string | null;
  ngay_tao: string;
}

const containerVariants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.08 } },
};

const itemVariants = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { type: 'spring', stiffness: 320, damping: 28 } },
};

export default function DashboardPage() {
  const router = useRouter();
  const { user, addToast } = useAppStore();
  const [videos, setVideos] = useState<VideoProjectItem[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [loading, setLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [langFilter, setLangFilter] = useState('');
  const [sortBy, setSortBy] = useState('ngay_tao');
  const [sortOrder, setSortOrder] = useState<'ASC' | 'DESC'>('DESC');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const fetchVideos = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get('/videos', {
        params: { search, status: statusFilter, targetLang: langFilter, sortBy, sortOrder, page, limit: pageSize },
      });
      if (res.data?.success && res.data?.data) {
        setVideos(res.data.data.items || []);
        setTotalRecords(res.data.data.totalRecords || 0);
      }
    } catch { /* handled globally */ } finally { setLoading(false); }
  }, [search, statusFilter, langFilter, sortBy, sortOrder, page, pageSize]);

  useEffect(() => { fetchVideos(); }, [fetchVideos]);

  const handleDeleteProject = async (videoId: string, projectTitle: string) => {
    if (!window.confirm(`Bạn có chắc chắn muốn xóa dự án "${projectTitle}" không?`)) return;
    setDeletingId(videoId);
    try {
      await apiClient.delete(`/videos/${videoId}`);
      addToast({ type: 'success', title: 'Đã xóa dự án', description: `Dự án "${projectTitle}" đã được xóa.` });
      fetchVideos();
    } catch (err: any) {
      addToast({ type: 'error', title: 'Không thể xóa dự án', description: err?.response?.data?.message || 'Vui lòng thử lại sau.' });
    } finally { setDeletingId(null); }
  };

  const greeting = getVietnameseGreeting();
  const displayName = user?.ho_ten || user?.ten_dang_nhap || 'Nhà sáng tạo';
  const quotaRemain = user?.so_phut_con_lai ?? 0;
  const quotaUsed = user?.so_phut_da_su_dung ?? 0;
  const quotaTotal = Math.max(quotaRemain + quotaUsed, 1);
  const quotaPercent = Math.min(100, Math.round((quotaRemain / quotaTotal) * 100));

  const statusBadgeVariant = (status: string): 'success' | 'error' | 'warning' | 'default' | 'violet' => {
    if (status === 'HOAN_TAT') return 'success';
    if (status === 'THAT_BAI') return 'error';
    if (status === 'DANG_XU_LY') return 'violet';
    if (status === 'DANG_CHO_HANG_DOI') return 'warning';
    return 'default';
  };

  const completedCount = videos.filter((v) => v.trang_thai_xu_ly === 'HOAN_TAT').length;
  const processingCount = videos.filter((v) => v.trang_thai_xu_ly === 'DANG_XU_LY').length;

  return (
    <StudioLayout>
      <motion.div
        className="space-y-6"
        variants={containerVariants}
        initial="hidden"
        animate="show"
      >
        {/* 1. HERO COMMAND BANNER — Aceternity BackgroundBeams + Magic UI BorderBeam + Mantine RingProgress */}
        <motion.div
          variants={itemVariants}
          className="relative overflow-hidden rounded-3xl border border-white/[0.1] bg-gradient-to-br from-[#121428]/90 via-[#0b0d1b]/95 to-[#080a14] p-6 sm:p-8 shadow-2xl"
        >
          <BackgroundBeams />
          <BorderBeam />

          <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-8 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="violet" className="px-3 py-1 bg-violet-500/15 border-violet-400/30">
                  <Sparkles className="w-3 h-3" />
                  <span>ZOREN Neural Studio v4.2</span>
                </Badge>
                <Badge variant="cyan" className="px-3 py-1 bg-cyan-500/10 border-cyan-400/25">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span>5-Stage AI Pipeline Sẵn sàng</span>
                </Badge>
              </div>

              <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  {greeting},{' '}
                  <AnimatedShinyText className="from-violet-200 via-cyan-200 to-violet-300">
                    {displayName}
                  </AnimatedShinyText>
                </h1>
                <p className="text-sm text-zinc-400 mt-1.5 max-w-2xl leading-relaxed">
                  Bản địa hóa video đa ngôn ngữ khép kín: bóc tách giọng &amp; nhạc nền stereo, dịch ngữ cảnh Gemini Multimodal, tổng hợp giọng bản xứ và xuất phụ đề động.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <ShimmerButton onClick={() => router.push('/upload')} className="px-6 py-2.5">
                  <Plus className="w-4 h-4" />
                  <span>Tải video mới lên</span>
                </ShimmerButton>
                <Button
                  variant="outline"
                  onClick={() => router.push('/pipeline/progress')}
                  className="rounded-full bg-white/[0.04] border-white/[0.12] hover:bg-white/[0.09] text-zinc-200"
                >
                  <Cpu className="w-4 h-4 text-cyan-400" />
                  <span>Theo dõi tiến trình</span>
                </Button>
              </div>
            </div>

            {/* Right: Mantine RingProgress Telemetry */}
            <div className="lg:col-span-4 flex items-center justify-between lg:justify-end gap-5 rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 sm:p-5 backdrop-blur-xl">
              <RingProgress
                size={96}
                thickness={8}
                roundCaps
                sections={[
                  { value: quotaPercent, color: 'violet' },
                  { value: 100 - quotaPercent, color: 'cyan' },
                ]}
                label={
                  <div className="text-center">
                    <span className="text-sm font-bold text-white block leading-none">{quotaPercent}%</span>
                    <span className="text-[9px] text-zinc-400">Khả dụng</span>
                  </div>
                }
              />
              <div className="space-y-1.5 min-w-0">
                <p className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Thời lượng khả dụng</span>
                </p>
                <p className="text-2xl font-bold text-white leading-none">
                  <NumberTicker value={quotaRemain} />{' '}
                  <span className="text-xs font-normal text-zinc-400">phút</span>
                </p>
                <p className="text-[11px] text-zinc-500">
                  Đã sử dụng: <strong className="text-zinc-300">{quotaUsed} phút</strong>
                </p>
                <div className="flex items-center gap-3 pt-0.5">
                  <Link
                    href="/pricing"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-violet-300 hover:text-violet-200 transition-colors"
                  >
                    <span>Nạp thêm phút</span>
                    <ArrowRight className="w-3 h-3" />
                  </Link>
                  <Link
                    href="/billing"
                    className="inline-flex items-center gap-1 text-xs font-medium text-zinc-400 hover:text-white transition-colors"
                  >
                    <span>Lịch sử nạp</span>
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </motion.div>

        {/* 2. ASYMMETRIC BENTO GRID — MagicCard + Mantine Stepper (không còn double-border!) */}
        <motion.div variants={itemVariants} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Bento Left (4 cols): Project Metrics */}
          <MagicCard gradientColor="#7c3aed" gradientOpacity={0.14} className="lg:col-span-4 p-6 flex flex-col justify-between">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Tổng quan kho dự án</p>
                <div className="flex items-baseline gap-2 mt-2">
                  <span className="text-4xl font-bold text-white">
                    <NumberTicker value={totalRecords} />
                  </span>
                  <span className="text-sm text-zinc-400">video đã tạo</span>
                </div>
              </div>
              <div className="w-11 h-11 rounded-2xl bg-violet-500/15 border border-violet-500/25 flex items-center justify-center text-violet-300">
                <FileVideo className="w-5 h-5" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 mt-5 pt-4 border-t border-white/[0.06]">
              <Link
                href="/result"
                className="rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/20 px-3 py-2 transition-colors block"
              >
                <p className="text-[11px] text-emerald-300/80">Hoàn tất →</p>
                <p className="text-base font-bold text-emerald-300">{completedCount}</p>
              </Link>
              <Link
                href="/pipeline/progress"
                className="rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/20 px-3 py-2 transition-colors block"
              >
                <p className="text-[11px] text-cyan-300/80">Đang xử lý →</p>
                <p className="text-base font-bold text-cyan-300">{processingCount}</p>
              </Link>
            </div>
          </MagicCard>

          {/* Bento Right (8 cols): Interactive Mantine Stepper Workflow Launcher */}
          <MagicCard gradientColor="#06b6d4" gradientOpacity={0.12} className="lg:col-span-8 p-6 flex flex-col justify-between">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-cyan-400" />
                <h2 className="text-sm font-semibold text-white">Quy trình chuyển ngữ 3 chặng khép kín</h2>
              </div>
              <span className="text-[11px] text-zinc-400">Nhấp vào từng bước để mở nhanh</span>
            </div>

            <Stepper
              active={processingCount > 0 ? 1 : completedCount > 0 ? 2 : 0}
              color="violet"
              size="sm"
              classNames={{
                stepBody: 'cursor-pointer',
                stepLabel: 'text-zinc-100 font-semibold text-sm',
                stepDescription: 'text-zinc-400 text-xs',
                separator: 'bg-white/10',
              }}
            >
              <Stepper.Step
                icon={<Upload className="w-4 h-4" />}
                label="1. Tải video nguồn"
                description="Xem trước MP4/MKV/MOV"
                onClick={() => router.push('/upload')}
              />
              <Stepper.Step
                icon={<Cpu className="w-4 h-4" />}
                label="2. Xử lý 5 bước AI"
                description="Tách âm • Dịch • Lồng tiếng"
                onClick={() => router.push('/pipeline/progress')}
              />
              <Stepper.Step
                icon={<PlayCircle className="w-4 h-4" />}
                label="3. Kho thành phẩm"
                description="Tải MP4 & Phụ đề .SRT"
                onClick={() => router.push('/result')}
              />
            </Stepper>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mt-5 pt-4 border-t border-white/[0.06]">
              <Link
                href="/upload"
                className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-white/[0.03] hover:bg-violet-500/15 border border-white/[0.06] hover:border-violet-400/30 text-xs font-medium text-zinc-300 hover:text-white transition-all"
              >
                <span>Mở trình tải lên</span>
                <ArrowRight className="w-3.5 h-3.5 text-violet-400" />
              </Link>
              <Link
                href="/pipeline/progress"
                className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-white/[0.03] hover:bg-cyan-500/15 border border-white/[0.06] hover:border-cyan-400/30 text-xs font-medium text-zinc-300 hover:text-white transition-all"
              >
                <span>Xem tiến trình 5 bước</span>
                <ArrowRight className="w-3.5 h-3.5 text-cyan-400" />
              </Link>
              <Link
                href="/result"
                className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-white/[0.03] hover:bg-emerald-500/15 border border-white/[0.06] hover:border-emerald-400/30 text-xs font-medium text-zinc-300 hover:text-white transition-all"
              >
                <span>Mở kho thành phẩm</span>
                <ArrowRight className="w-3.5 h-3.5 text-emerald-400" />
              </Link>
            </div>
          </MagicCard>
        </motion.div>

        {/* 3. PROJECTS WORKSPACE — Mantine SegmentedControl + Mantine Table */}
        <motion.div variants={itemVariants} className="space-y-4 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <h2 className="text-lg font-semibold text-white">Danh sách dự án của bạn</h2>
              <Badge variant="violet">{totalRecords} dự án</Badge>
            </div>

            <SegmentedControl
              size="xs"
              radius="xl"
              color="violet"
              value={statusFilter}
              onChange={(val) => {
                setStatusFilter(val);
                setPage(1);
              }}
              data={[
                { label: 'Tất cả', value: '' },
                { label: 'Đang xử lý', value: 'DANG_XU_LY' },
                { label: 'Hoàn tất', value: 'HOAN_TAT' },
                { label: 'Thất bại', value: 'THAT_BAI' },
              ]}
              styles={{
                root: {
                  backgroundColor: 'rgba(255,255,255,0.04)',
                  border: '1px solid rgba(255,255,255,0.08)',
                },
              }}
            />
          </div>

          <DataTableControls
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Tìm kiếm theo tiêu đề dự án..."
            filters={[
              {
                label: 'Trạng thái',
                value: statusFilter,
                onChange: setStatusFilter,
                options: [
                  { label: 'Chờ tải lên', value: 'CHO_TAI_LEN' },
                  { label: 'Sẵn sàng xử lý', value: 'SAN_SANG_XU_LY' },
                  { label: 'Đang xếp hàng', value: 'DANG_CHO_HANG_DOI' },
                  { label: 'Đang xử lý', value: 'DANG_XU_LY' },
                  { label: 'Hoàn tất', value: 'HOAN_TAT' },
                  { label: 'Thất bại', value: 'THAT_BAI' },
                ],
              },
              {
                label: 'Ngôn ngữ đích',
                value: langFilter,
                onChange: setLangFilter,
                options: [
                  { label: 'Tiếng Anh (UK)', value: 'en-GB' },
                  { label: 'Tiếng Hàn (Korea)', value: 'ko' },
                  { label: 'Tiếng Nhật (Japan)', value: 'ja' },
                  { label: 'Tiếng Trung Quốc (China)', value: 'zh' },
                ],
              },
            ]}
            sortBy={sortBy}
            onSortByChange={setSortBy}
            sortOptions={[
              { label: 'Ngày tạo dự án', value: 'ngay_tao' },
              { label: 'Tiêu đề video', value: 'tieu_de_video' },
              { label: 'Thời lượng', value: 'thoi_luong_giay' },
              { label: 'Tiến độ xử lý', value: 'phan_tram_tien_do' },
            ]}
            sortOrder={sortOrder}
            onSortOrderChange={setSortOrder}
            page={page}
            pageSize={pageSize}
            totalRecords={totalRecords}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />

          <div className="rounded-3xl border border-white/[0.08] bg-white/[0.02] backdrop-blur-xl overflow-hidden">
            <div className="overflow-x-auto">
              <Table highlightOnHover verticalSpacing="md" horizontalSpacing="lg" className="text-sm">
                <Table.Thead className="bg-white/[0.025] border-b border-white/[0.07]">
                  <Table.Tr>
                    <Table.Th className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">Dự án & Khung hình</Table.Th>
                    <Table.Th className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">Thời lượng</Table.Th>
                    <Table.Th className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">Chuyển ngữ</Table.Th>
                    <Table.Th className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">Trạng thái</Table.Th>
                    <Table.Th className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">Tiến độ</Table.Th>
                    <Table.Th className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider text-right">Thao tác</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {loading ? (
                    <Table.Tr>
                      <Table.Td colSpan={6} className="py-14 text-center text-sm text-zinc-400">
                        <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2.5 text-violet-400" />
                        Đang tải danh sách dự án...
                      </Table.Td>
                    </Table.Tr>
                  ) : videos.length === 0 ? (
                    <Table.Tr>
                      <Table.Td colSpan={6} className="py-16 px-4 text-center">
                        <div className="max-w-xs mx-auto space-y-4">
                          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-violet-500/20 to-cyan-500/10 border border-violet-500/25 flex items-center justify-center mx-auto">
                            <FileVideo className="w-6 h-6 text-violet-300" />
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-zinc-200">Chưa có dự án video nào</p>
                            <p className="text-xs text-zinc-500 mt-1.5 leading-relaxed">
                              Hãy tải video từ máy tính của bạn lên để bắt đầu hành trình chuyển ngữ AI.
                            </p>
                          </div>
                          <ShimmerButton onClick={() => router.push('/upload')} className="mx-auto px-5 py-2 text-xs">
                            <Plus className="w-3.5 h-3.5" />
                            <span>Tải video đầu tiên</span>
                          </ShimmerButton>
                        </div>
                      </Table.Td>
                    </Table.Tr>
                  ) : (
                    videos.map((v) => {
                      const statusMeta = formatVideoStatus(v.trang_thai_xu_ly);
                      const thumbUrl = v.outputVideoStreamUrl || v.sourceVideoStreamUrl;
                      return (
                        <Table.Tr key={v.ma_video} className="border-b border-white/[0.05] last:border-0 hover:bg-white/[0.025]">
                          <Table.Td>
                            <div className="flex items-center gap-3">
                              {thumbUrl ? (
                                <video
                                  src={thumbUrl}
                                  muted
                                  playsInline
                                  preload="metadata"
                                  className="w-20 h-12 rounded-xl object-cover bg-black border border-white/[0.08] shrink-0"
                                />
                              ) : (
                                <div className="w-20 h-12 rounded-xl bg-[#0d0f1a] border border-white/[0.07] flex items-center justify-center shrink-0">
                                  <FileVideo className="w-4 h-4 text-zinc-600" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="font-medium text-zinc-100 truncate max-w-[240px]">
                                  {v.tieu_de_video}
                                </p>
                                {v.ngay_tao && (
                                  <p className="text-[11px] text-zinc-500 mt-0.5">
                                    {new Date(v.ngay_tao).toLocaleDateString('vi-VN')}
                                  </p>
                                )}
                              </div>
                            </div>
                          </Table.Td>
                          <Table.Td>
                            <div className="flex flex-col gap-1">
                              <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-zinc-800/70 text-[11px] font-semibold text-zinc-400 w-fit">
                                {v.dinh_dang_tep}
                              </span>
                              <span className="inline-flex items-center text-[11px] text-zinc-500 gap-1">
                                <Clock className="w-3 h-3" />
                                {v.thoi_luong_giay}s · {Math.max(1, Math.ceil((v.thoi_luong_giay || 60) / 60))} phút
                              </span>
                            </div>
                          </Table.Td>
                          <Table.Td>
                            <span className="text-zinc-400 text-xs">{formatLanguage(v.ngon_ngu_nguon || 'auto')}</span>
                            <span className="text-zinc-600 mx-1.5">→</span>
                            <span className="font-semibold text-violet-300 text-xs">
                              {v.ngon_ngu_dich ? formatLanguage(v.ngon_ngu_dich) : 'Chờ chọn'}
                            </span>
                          </Table.Td>
                          <Table.Td>
                            <Badge variant={statusBadgeVariant(v.trang_thai_xu_ly)} className="gap-1.5">
                              {v.trang_thai_xu_ly === 'HOAN_TAT' ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : v.trang_thai_xu_ly === 'THAT_BAI' ? (
                                <AlertCircle className="w-3 h-3" />
                              ) : v.trang_thai_xu_ly === 'DANG_XU_LY' ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : null}
                              {statusMeta.label}
                            </Badge>
                          </Table.Td>
                          <Table.Td>
                            <div className="space-y-1.5 w-28">
                              <Progress
                                value={v.phan_tram_tien_do}
                                variant={v.trang_thai_xu_ly === 'HOAN_TAT' ? 'success' : 'default'}
                                className="h-1.5"
                              />
                              <span className="text-[11px] font-semibold text-zinc-400">
                                {v.phan_tram_tien_do}%
                              </span>
                            </div>
                          </Table.Td>
                          <Table.Td className="text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {v.trang_thai_xu_ly === 'CHO_TAI_LEN' && !v.sourceVideoStreamUrl ? (
                                <Link
                                  href="/upload"
                                  className="px-3 py-1.5 rounded-xl bg-amber-500/12 hover:bg-amber-500/22 border border-amber-500/25 text-[11px] font-semibold text-amber-300 transition-all"
                                >
                                  Tải lại
                                </Link>
                              ) : (
                                <Link
                                  href={`/pipeline/progress?videoId=${v.ma_video}`}
                                  className="px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] font-semibold text-zinc-300 transition-all"
                                >
                                  Xử lý
                                </Link>
                              )}
                              {v.trang_thai_xu_ly === 'HOAN_TAT' && (
                                <Link
                                  href={`/result?videoId=${v.ma_video}`}
                                  className="px-3 py-1.5 rounded-xl bg-emerald-600/12 hover:bg-emerald-600/22 border border-emerald-500/25 text-[11px] font-semibold text-emerald-300 transition-all"
                                >
                                  Xem kết quả
                                </Link>
                              )}
                              <button
                                type="button"
                                disabled={deletingId === v.ma_video}
                                onClick={() => handleDeleteProject(v.ma_video, v.tieu_de_video)}
                                className="p-1.5 rounded-xl bg-white/[0.04] hover:bg-rose-950/60 border border-white/[0.07] hover:border-rose-500/35 text-zinc-500 hover:text-rose-400 transition-all disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </Table.Td>
                        </Table.Tr>
                      );
                    })
                  )}
                </Table.Tbody>
              </Table>
            </div>
          </div>
        </motion.div>
      </motion.div>
    </StudioLayout>
  );
}
