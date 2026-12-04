'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { StudioLayout } from '@/components/layout/StudioLayout';
import { BorderBeam, SpotlightGlassCard } from '@/components/ui/motion-primitives';
import { apiClient } from '@/lib/api';
import { useAppStore } from '@/store/useAppStore';
import {
  formatLanguage,
  formatOriginalSubStatus,
  formatPipelineStage,
  formatSyncMode,
  getBadgeClasses,
  isMusicSyncMode,
} from '@/lib/formatters';
import {
  Download,
  Columns,
  CheckCircle2,
  LifeBuoy,
  Sparkles,
  Subtitles,
  FileText,
  Music2,
  Globe2,
  Plus,
  Loader2,
  Upload,
  Volume2,
  Cpu,
  Mic2,
} from 'lucide-react';

interface SubtitleSegmentItem {
  index: number;
  start: number;
  end: number;
  sourceText: string;
  translatedText: string;
  wordTimings?: Array<{ word: string; start: number; end: number }>;
}

function formatTimeMMSS(sec: number): string {
  const safe = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function ResultContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialVideoId = searchParams.get('videoId') || searchParams.get('id') || '';
  const { addToast, refreshProfile } = useAppStore();

  const outputPlayerRef = useRef<HTMLVideoElement | null>(null);
  const sourcePlayerRef = useRef<HTMLVideoElement | null>(null);
  const pendingSeekTimeRef = useRef<number | null>(null);
  const pendingAutoPlayRef = useRef(false);

  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [videoId, setVideoId] = useState(initialVideoId);
  const [video, setVideo] = useState<any>(null);
  const [logs, setLogs] = useState<any[]>([]);
  const [allVideos, setAllVideos] = useState<any[]>([]);
  const [sideBySide, setSideBySide] = useState(false);
  const [showOriginalText, setShowOriginalText] = useState(false);
  const [currentPlayTime, setCurrentPlayTime] = useState(0);
  const [downloadingVideo, setDownloadingVideo] = useState(false);
  const [switchingVoiceSub, setSwitchingVoiceSub] = useState(false);
  const [preparingOrigVariant, setPreparingOrigVariant] = useState(false);
  const [voiceSubPreviewWant, setVoiceSubPreviewWant] = useState<'ON' | 'OFF' | null>(null);

  useEffect(() => {
    if (initialVideoId && initialVideoId !== videoId) {
      setVideoId(initialVideoId);
    }
  }, [initialVideoId, videoId]);

  useEffect(() => {
    let active = true;
    setLoadingList(true);
    apiClient
      .get('/videos', { params: { page: 1, limit: 20 } })
      .then((res) => {
        if (!active) return;
        const rawList = res.data?.data?.items || [];
        const validList = rawList.filter(
          (v: any) =>
            v.trang_thai_xu_ly !== 'CHO_TAI_LEN' &&
            (Boolean(v.khoa_luu_tru_video_goc) ||
              v.trang_thai_xu_ly === 'HOAN_TAT' ||
              v.giai_doan_hien_tai === 'XUAT_DESKTOP_HOAN_TAT')
        );
        setAllVideos(validList);
        if (!initialVideoId && validList.length > 0) {
          const completed = validList.filter((v: any) => v.trang_thai_xu_ly === 'HOAN_TAT');
          const sortByLatestUpdate = (a: any, b: any) =>
            Math.max(Date.parse(b?.ngay_cap_nhat || '') || 0, Date.parse(b?.ngay_tao || '') || 0) -
            Math.max(Date.parse(a?.ngay_cap_nhat || '') || 0, Date.parse(a?.ngay_tao || '') || 0);
          const firstCompleted =
            (completed.length > 0 ? [...completed].sort(sortByLatestUpdate)[0] : [...validList].sort(sortByLatestUpdate)[0]);
          setVideoId(firstCompleted.ma_video);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingList(false);
      });
    return () => {
      active = false;
    };
  }, [initialVideoId]);

  const fetchDetail = useCallback(async (id: string) => {
    if (!id) return;
    setLoadingDetail(true);
    try {
      const res = await apiClient.get(`/videos/${id}`);
      if (res.data?.success && res.data?.data) {
        const detail = res.data.data;
        setVideo(detail);
        setLogs(detail.pipelineLogs || []);

        // Nếu vừa điều hướng sang khi tiến trình sát nút hoàn tất, tự động làm mới sau 1.2s để nạp ngay video thành phẩm
        if (detail.trang_thai_xu_ly === 'DANG_XU_LY' || !detail.outputVideoStreamUrl) {
          if (detail.trang_thai_xu_ly === 'DANG_XU_LY') {
            setTimeout(() => fetchDetail(id), 1500);
          }
        }
      }
    } catch {
      // Bỏ qua lỗi tạm thời
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    if (videoId) {
      setVoiceSubPreviewWant(null);
      fetchDetail(videoId);
    }
  }, [videoId, fetchDetail]);

  const handleApplyVoiceSubMode = async (enableVoiceSub: boolean) => {
    if (!videoId || !video || switchingVoiceSub) return;
    setSwitchingVoiceSub(true);
    try {
      const targetLanguage =
        video.ngon_ngu_dich === 'en' ? 'en-GB' : video.ngon_ngu_dich || 'vi';
      const reqMin = Math.max(1, Math.ceil((Number(video.thoi_luong_giay) || 60) / 60));
      const audioMode = enableVoiceSub ? 'DUB_AND_SUB' : 'SUB_ONLY_KEEP_ORIGINAL';
      await apiClient.post(`/videos/${videoId}/dispatch-job`, {
        sourceLanguage: 'auto',
        targetLanguage,
        syncMode: video.che_do_dong_bo || 'TU_DONG',
        audioMode,
        requiredMinutes: reqMin,
      });
      refreshProfile();
      addToast({
        type: 'success',
        title: enableVoiceSub
          ? 'Đang tạo lại video có Voice Sub'
          : 'Đang xuất lại video Chỉ Voice Gốc',
        description: 'Đang mở màn hình theo dõi tiến trình 5 bước...',
      });
      router.push(
        `/pipeline/progress?videoId=${encodeURIComponent(videoId)}&audioMode=${audioMode}`
      );
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Không thể chuyển chế độ Voice Sub',
        description:
          err?.response?.data?.message ||
          'Vui lòng bấm "Chạy lại bằng Skill mới" để cấu hình thủ công.',
      });
      setSwitchingVoiceSub(false);
    }
  };

  const subtitleSegments: SubtitleSegmentItem[] = useMemo(() => {
    if (!video?.du_lieu_phu_de_json) return [];
    try {
      const parsed =
        typeof video.du_lieu_phu_de_json === 'string'
          ? JSON.parse(video.du_lieu_phu_de_json)
          : video.du_lieu_phu_de_json;
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }, [video?.du_lieu_phu_de_json]);

  const activeLiveSegment = useMemo(() => {
    if (!subtitleSegments.length) return null;
    return (
      subtitleSegments.find(
        (seg) => currentPlayTime >= seg.start - 0.05 && currentPlayTime <= seg.end + 0.15
      ) || null
    );
  }, [subtitleSegments, currentPlayTime]);

  const activeSubtitleListRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!activeLiveSegment || !activeSubtitleListRef.current) return;
    const container = activeSubtitleListRef.current;
    const activeEl = container.querySelector<HTMLElement>(
      `[data-seg-idx="${activeLiveSegment.index}"]`
    );
    if (activeEl) {
      const cTop = container.scrollTop;
      const cBot = cTop + container.clientHeight;
      const eTop = activeEl.offsetTop - container.offsetTop;
      const eBot = eTop + activeEl.offsetHeight;
      if (eTop < cTop || eBot > cBot) {
        container.scrollTo({
          top: Math.max(0, eTop - container.clientHeight * 0.32),
          behavior: 'smooth',
        });
      }
    }
  }, [activeLiveSegment?.index]);

  const handleSwitchVoiceSubView = (enableVoiceSub: boolean) => {
    const player = outputPlayerRef.current;
    if (player && Number.isFinite(player.currentTime)) {
      pendingSeekTimeRef.current = player.currentTime;
      pendingAutoPlayRef.current = !player.paused;
    }
    setVoiceSubPreviewWant(enableVoiceSub ? 'ON' : 'OFF');
  };

  const handlePrepareOriginalVariant = async () => {
    if (!videoId || preparingOrigVariant) return;
    setPreparingOrigVariant(true);
    try {
      const res = await apiClient.post(`/videos/${videoId}/prepare-original-variant`);
      const newOrigUrl = res.data?.data?.originalAudioOutputStreamUrl;
      if (newOrigUrl) {
        setVideo((prev: any) =>
          prev
            ? {
                ...prev,
                originalAudioOutputStreamUrl: newOrigUrl,
                hasOriginalAudioOutput: true,
              }
            : prev
        );
        handleSwitchVoiceSubView(false);
        addToast({
          type: 'success',
          title: 'Đã tạo xong bản Âm Thanh Gốc',
          description: 'Trình phát đã chuyển sang bản giữ nguyên 100% âm thanh gốc + phụ đề.',
        });
      }
      await fetchDetail(videoId);
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Chưa thể tách bản Âm Thanh Gốc',
        description:
          err?.response?.data?.message ||
          'Bạn có thể bấm "Chạy lại bằng Skill mới" hoặc kiểm tra dung lượng trống trên ổ đĩa.',
      });
    } finally {
      setPreparingOrigVariant(false);
    }
  };

  const handleDownloadResult = async (useVoiceSubVariant: boolean) => {
    if (!videoId) return;
    setDownloadingVideo(true);
    try {
      const variantParam = useVoiceSubVariant ? 'dub' : 'orig';
      const res = await apiClient.get(`/videos/${videoId}/download-url`, {
        params: { variant: variantParam },
      });
      const downloadUrl = res.data?.data?.downloadUrl;
      const actualVariant = res.data?.data?.variant || variantParam;

      if (!downloadUrl) {
        throw new Error('Chưa có tệp thành phẩm để tải xuống.');
      }

      const suffix = actualVariant === 'dub' ? 'voice_sub' : 'am_goc';
      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = `${video?.tieu_de_video || 'video-chuyen-ngu'}_${suffix}.mp4`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      addToast({
        type: 'success',
        title:
          actualVariant === 'dub'
            ? 'Đang tải bản Voice Sub (.MP4)'
            : 'Đang tải bản Âm Thanh Gốc (.MP4)',
        description:
          actualVariant === 'dub'
            ? 'Tệp .MP4 có giọng chuyển ngữ Voice Sub & phụ đề động đang được tải về.'
            : 'Tệp .MP4 giữ nguyên âm thanh gốc đã gắn phụ đề đang được tải về.',
      });
    } catch (err: any) {
      addToast({
        type: 'error',
        title: 'Không thể tải video',
        description: err?.response?.data?.message || 'Vui lòng hoàn tất xử lý video trước khi tải.',
      });
    } finally {
      setDownloadingVideo(false);
    }
  };

  const handleDownloadSrt = async (isOriginal = false) => {
    if (!videoId) return;
    try {
      const res = await apiClient.get(`/videos/${videoId}/download-url`);
      const srtUrl = isOriginal
        ? res.data?.data?.originalSubtitleSrtDownloadUrl ||
          video?.originalSubtitleSrtDownloadUrl
        : res.data?.data?.subtitleSrtDownloadUrl ||
          video?.translatedSubtitleSrtDownloadUrl;

      if (!srtUrl) {
        addToast({
          type: 'warning',
          title: 'Chưa có tệp phụ đề',
          description: 'Dự án này chưa có tệp .SRT tương ứng.',
        });
        return;
      }

      const a = document.createElement('a');
      a.href = srtUrl;
      a.download = `${video?.tieu_de_video || 'phu-de'}_${isOriginal ? 'orig' : 'dich'}.srt`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      addToast({
        type: 'error',
        title: 'Không thể tải phụ đề',
        description: 'Vui lòng thử lại sau.',
      });
    }
  };

  const handleJumpToSegment = (startTime: number) => {
    if (outputPlayerRef.current) {
      outputPlayerRef.current.currentTime = startTime;
      outputPlayerRef.current.play().catch(() => {});
    }
    if (sideBySide && sourcePlayerRef.current) {
      sourcePlayerRef.current.currentTime = startTime;
    }
  };

  const handleVideoLoadedData = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const el = e.currentTarget;
    if (el === outputPlayerRef.current && pendingSeekTimeRef.current !== null) {
      const targetTime = pendingSeekTimeRef.current;
      const shouldPlay = pendingAutoPlayRef.current;
      pendingSeekTimeRef.current = null;
      pendingAutoPlayRef.current = false;
      try {
        if (Number.isFinite(el.duration) && el.duration > 0) {
          el.currentTime = Math.min(Math.max(0, targetTime), Math.max(0, el.duration - 0.1));
        } else {
          el.currentTime = Math.max(0, targetTime);
        }
        if (shouldPlay) {
          el.play().catch(() => {});
        }
      } catch {
        // Bỏ qua
      }
      return;
    }
    if (el.paused && el.currentTime === 0 && el.duration > 0.4) {
      try {
        el.currentTime = Math.min(0.25, el.duration * 0.03);
      } catch {
        // Bỏ qua
      }
    }
  };

  if (!loadingList && !videoId && allVideos.length === 0) {
    return (
      <StudioLayout>
        <div className="max-w-2xl mx-auto py-16 text-center space-y-4 bg-[#121420] border border-[#1f2336] rounded-2xl p-8">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto">
            <Sparkles className="w-6 h-6 text-emerald-400" />
          </div>
          <h1 className="text-xl font-bold text-white">
            Kho thành phẩm hiện đang trống
          </h1>
          <p className="text-sm text-zinc-400 leading-relaxed">
            Các dự án mẫu giả lập đã được dọn sạch. Khi bạn tải video lên và chạy xong 5 bước xử lý, video thành phẩm sẽ tự động hiển thị tại đây để xem và tải xuống.
          </p>
          <Link
            href="/upload"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-gradient-to-r from-violet-600 via-violet-500 to-indigo-500 hover:brightness-110 text-white text-sm font-semibold shadow-[0_8px_24px_-6px_rgba(124,58,237,0.75)] transition-all"
          >
            <Upload className="w-4 h-4" />
            <span>Tải video mới để bắt đầu</span>
          </Link>
        </div>
      </StudioLayout>
    );
  }

  const sourceSrc: string | null = video?.sourceVideoStreamUrl || null;
  const isMusicVideo = isMusicSyncMode(video?.che_do_dong_bo);
  const voiceSubOutputSrc: string | null = video?.voiceSubOutputStreamUrl || null;
  const origOutputSrc: string | null =
    video?.originalAudioOutputStreamUrl ||
    (!voiceSubOutputSrc ? video?.outputVideoStreamUrl || null : null);
  const hasBothVariants = Boolean(origOutputSrc && voiceSubOutputSrc);
  const actualVoiceSubOn = Boolean(
    video?.voiceSubEnabled ?? Boolean(voiceSubOutputSrc)
  );
  const desiredVoiceSubOn =
    voiceSubPreviewWant === 'ON'
      ? true
      : voiceSubPreviewWant === 'OFF'
      ? false
      : actualVoiceSubOn;
  const hasDesiredStream = desiredVoiceSubOn
    ? Boolean(voiceSubOutputSrc)
    : Boolean(origOutputSrc);
  const outputSrc: string | null =
    (desiredVoiceSubOn ? voiceSubOutputSrc : origOutputSrc) ||
    video?.outputVideoStreamUrl ||
    null;
  const playingVoiceSubNow = Boolean(
    voiceSubOutputSrc && outputSrc === voiceSubOutputSrc
  );
  const canFastPrepareOrig = Boolean(
    !desiredVoiceSubOn &&
      !origOutputSrc &&
      video?.hasDubbedOutput &&
      video?.khoa_luu_tru_video_goc &&
      video?.khoa_luu_tru_video_thanh_pham
  );
  const subMeta = formatOriginalSubStatus(video?.co_phu_de_goc, video?.loai_phu_de_goc);
  const syncMeta = formatSyncMode(video?.che_do_dong_bo);

  return (
    <StudioLayout>
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Đầu trang: Tiêu đề + Bộ chọn dự án + So sánh song song + Tải video & Tải sub */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">
              Xem trước & Tải xuống Video sau xử lý
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              {video?.tieu_de_video
                ? `Dự án: ${video.tieu_de_video}`
                : isMusicVideo
                ? 'Video thành phẩm giữ nguyên 100% âm thanh gốc và gắn phụ đề động đồng bộ từng từ.'
                : 'Video thành phẩm đã được ghép giọng chuyển ngữ, phụ đề đồng bộ và canh chỉnh khớp nhịp/ngữ điệu.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {allVideos.length > 0 && (
              <select
                value={videoId}
                onChange={(e) => setVideoId(e.target.value)}
                aria-label="Chọn dự án video"
                className="input-glass px-4 py-2 text-sm text-white outline-none max-w-[240px]"
              >
                {allVideos.map((v) => (
                  <option key={v.ma_video} value={v.ma_video}>
                    {v.tieu_de_video}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setSideBySide(!sideBySide)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full glass-surface hover:border-violet-400/40 text-sm font-medium text-zinc-200 transition-all"
            >
              <Columns className="w-4 h-4 text-violet-400" />
              <span>{sideBySide ? 'Chế độ xem đơn' : 'So sánh với bản gốc'}</span>
            </button>

            {videoId && (
              <Link
                href={`/pipeline/progress?videoId=${encodeURIComponent(videoId)}`}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full glass-surface hover:border-amber-400/40 text-xs font-medium text-amber-200 transition-all"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>Chạy lại bằng Skill mới</span>
              </Link>
            )}

            {video?.originalSubtitleSrtDownloadUrl && (
              <button
                type="button"
                onClick={() => handleDownloadSrt(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full glass-surface hover:border-sky-400/40 text-xs font-medium text-zinc-300 transition-all"
              >
                <FileText className="w-3.5 h-3.5 text-sky-400" />
                <span>Sub gốc (.SRT)</span>
              </button>
            )}

            {video?.translatedSubtitleSrtDownloadUrl && (
              <button
                type="button"
                onClick={() => handleDownloadSrt(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full glass-surface hover:border-violet-400/40 text-sm font-medium text-violet-200 transition-all"
              >
                <FileText className="w-4 h-4 text-violet-400" />
                <span>Tải Sub dịch (.SRT)</span>
              </button>
            )}

            <button
              type="button"
              disabled={downloadingVideo || !outputSrc}
              onClick={() => handleDownloadResult(desiredVoiceSubOn)}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 hover:brightness-110 text-white text-sm font-semibold shadow-[0_8px_24px_-6px_rgba(16,185,129,0.7)] transition-all disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>
                {downloadingVideo
                  ? 'Đang tải...'
                  : desiredVoiceSubOn
                  ? 'Tải bản Voice Sub (.MP4)'
                  : 'Tải bản Âm Gốc (.MP4)'}
              </span>
            </button>
          </div>
        </div>

        {/* Thanh thông số nhận diện & đồng bộ của dự án */}
        <div className="glass-surface rounded-3xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div className="space-y-1">
            <span className="text-zinc-400 block">Ngôn ngữ gốc phát hiện:</span>
            <span className="font-semibold text-white inline-flex items-center gap-1.5">
              <Globe2 className="w-3.5 h-3.5 text-sky-400" />
              {formatLanguage(video?.ngon_ngu_nguon || 'auto')}
            </span>
          </div>

          <div className="space-y-1">
            <span className="text-zinc-400 block">Trạng thái phụ đề gốc:</span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium ${getBadgeClasses(
                subMeta.tone
              )}`}
            >
              <Subtitles className="w-3 h-3" />
              {subMeta.label}
            </span>
          </div>

          <div className="space-y-1">
            <span className="text-zinc-400 block">Bản chuyển ngữ đích:</span>
            <span className="font-semibold text-emerald-300 inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
              {formatLanguage(video?.ngon_ngu_dich || 'vi')}
            </span>
          </div>

          <div className="space-y-1">
            <span className="text-zinc-400 block">Chế độ canh chỉnh:</span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium ${getBadgeClasses(
                syncMeta.tone
              )}`}
            >
              <Music2 className="w-3 h-3" />
              {syncMeta.label}
            </span>
          </div>
        </div>

        {/* Công tắc Bật / Tắt Voice Sub trực tiếp cho dự án đang xem */}
        {video && (
          <div
            className={`rounded-3xl border p-4 sm:px-6 flex flex-wrap items-center justify-between gap-4 transition-all ${
              desiredVoiceSubOn
                ? 'bg-emerald-950/20 border-emerald-500/35'
                : 'bg-amber-950/20 border-amber-500/35'
            }`}
          >
            <div className="flex items-start gap-3">
              <div
                className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 border ${
                  desiredVoiceSubOn
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                    : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                }`}
              >
                {desiredVoiceSubOn ? (
                  <Mic2 className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </div>
              <div className="space-y-0.5">
                <div className="text-sm font-semibold text-white flex flex-wrap items-center gap-2">
                  <span>Bật / Tắt Voice Sub cho video này</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                      playingVoiceSubNow
                        ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                        : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                    }`}
                  >
                    {playingVoiceSubNow
                      ? 'Đang phát: Bản Voice Sub'
                      : 'Đang phát: Bản Âm Thanh Gốc + Sub'}
                  </span>
                  {hasBothVariants && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-white/[0.06] border border-white/15 text-zinc-300">
                      Chuyển đổi &amp; tải tức thì
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-400">
                  {desiredVoiceSubOn
                    ? hasDesiredStream
                      ? 'Đang MỞ Voice Sub: Video phát giọng lồng tiếng chuyển ngữ + phụ đề, nút Tải về sẽ tải bản Voice Sub (.MP4).'
                      : 'Video này hiện mới có bản Âm Thanh Gốc + Sub. Bấm "Tạo thêm bản Voice Sub" để dựng thêm track lồng tiếng.'
                    : hasDesiredStream
                    ? 'Đang TẮT Voice Sub: Video phát 100% âm thanh gốc + phụ đề đã xử lý, nút Tải về sẽ tải bản Âm Gốc (.MP4).'
                    : 'Video cũ này chỉ lưu bản Voice Sub. Bấm "Tạo nhanh bản Âm Gốc" (không render lại) hoặc "Chạy lại bằng Skill mới".'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={switchingVoiceSub || preparingOrigVariant}
                onClick={() => handleSwitchVoiceSubView(false)}
                className={`px-3.5 py-2 rounded-xl border text-xs font-semibold transition-all disabled:opacity-50 ${
                  !desiredVoiceSubOn
                    ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                    : 'bg-white/[0.03] border-white/10 text-zinc-400 hover:border-white/25'
                }`}
              >
                Tắt (Âm thanh gốc)
              </button>
              <button
                type="button"
                disabled={switchingVoiceSub || preparingOrigVariant}
                onClick={() => handleSwitchVoiceSubView(true)}
                className={`px-3.5 py-2 rounded-xl border text-xs font-semibold transition-all disabled:opacity-50 ${
                  desiredVoiceSubOn
                    ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                    : 'bg-white/[0.03] border-white/10 text-zinc-400 hover:border-white/25'
                }`}
              >
                Mở Voice Sub
              </button>

              {canFastPrepareOrig && (
                <button
                  type="button"
                  disabled={preparingOrigVariant || switchingVoiceSub}
                  onClick={handlePrepareOriginalVariant}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:brightness-110 text-white text-xs font-semibold shadow-lg transition-all disabled:opacity-50"
                >
                  {preparingOrigVariant ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {preparingOrigVariant
                      ? 'Đang ghép âm gốc (-c:v copy)...'
                      : 'Tạo nhanh bản Âm Gốc ngay'}
                  </span>
                </button>
              )}

              {!hasDesiredStream && (
                <button
                  type="button"
                  disabled={switchingVoiceSub || preparingOrigVariant}
                  onClick={() => handleApplyVoiceSubMode(desiredVoiceSubOn)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:brightness-110 text-white text-xs font-semibold shadow-lg transition-all disabled:opacity-50"
                >
                  {switchingVoiceSub ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {desiredVoiceSubOn
                      ? 'Tạo thêm bản Voice Sub'
                      : 'Chạy lại bằng Skill mới'}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Trình phát video thành phẩm thực tế (và video gốc nếu bật So sánh song song) */}
        <div
          className={`grid gap-6 ${
            sideBySide ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {sideBySide && (
            <SpotlightGlassCard hoverLift={false} className="overflow-hidden">
              <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between text-sm">
                <span className="font-semibold text-zinc-200">
                  Video gốc tải lên ({formatLanguage(video?.ngon_ngu_nguon || 'vi')})
                </span>
                <span className="text-xs text-zinc-400">Âm thanh & hình ảnh ban đầu</span>
              </div>
              {sourceSrc ? (
                <video
                  ref={sourcePlayerRef}
                  key={`res-src-${videoId}`}
                  src={sourceSrc}
                  controls
                  muted
                  playsInline
                  preload="auto"
                  onLoadedData={handleVideoLoadedData}
                  className="w-full aspect-video bg-black object-contain"
                />
              ) : (
                <div className="w-full aspect-video bg-black flex items-center justify-center text-xs text-zinc-500">
                  Đang nạp luồng video gốc...
                </div>
              )}
            </SpotlightGlassCard>
          )}

          <SpotlightGlassCard
            hoverLift={false}
            glowColor="rgba(16, 185, 129, 0.16)"
            className="border-emerald-400/35 overflow-hidden shadow-[0_24px_80px_-24px_rgba(16,185,129,0.35)]"
          >
            <BorderBeam />
            <div className="px-5 py-3.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-semibold text-emerald-300 flex items-center gap-2">
                <Sparkles className="w-4 h-4" />
                <span>
                  Video thành phẩm sau xử lý ({formatLanguage(video?.ngon_ngu_dich || 'vi')})
                </span>
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${
                  outputSrc
                    ? playingVoiceSubNow
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-amber-500/15 text-amber-300'
                    : 'bg-emerald-500/15 text-emerald-300'
                }`}
              >
                {outputSrc
                  ? playingVoiceSubNow
                    ? 'Đang phát: Voice Sub + Phụ đề'
                    : 'Đang phát: Âm thanh gốc + Phụ đề'
                  : 'Chưa hoàn tất xử lý'}
              </span>
            </div>

            {outputSrc ? (
              <video
                ref={outputPlayerRef}
                key={`res-out-${videoId}-${playingVoiceSubNow ? 'dub' : 'orig'}-${Boolean(origOutputSrc)}-${Boolean(voiceSubOutputSrc)}`}
                src={outputSrc}
                controls
                playsInline
                preload="auto"
                onLoadedData={handleVideoLoadedData}
                onTimeUpdate={(e) => setCurrentPlayTime(e.currentTarget.currentTime)}
                className="w-full aspect-video bg-black object-contain"
              />
            ) : (
              <div className="w-full aspect-video bg-[#090a0f] flex flex-col items-center justify-center p-6 text-center space-y-3">
                {loadingDetail || video?.trang_thai_xu_ly === 'DANG_XU_LY' ? (
                  <div className="flex flex-col items-center justify-center space-y-4 max-w-md w-full px-4">
                    <Loader2 className="w-8 h-8 animate-spin text-emerald-400" />
                    <div className="space-y-1 text-center w-full">
                      <p className="text-sm font-semibold text-emerald-400">
                        {video?.giai_doan_hien_tai === 'GHEP_AM_THANH_VA_SUB'
                          ? isMusicVideo
                            ? 'Đang giữ 100% âm thanh gốc & khóa mốc phụ đề từng từ...'
                            : 'Đang tổng hợp giọng chuyển ngữ Studio & khóa nhịp gốc...'
                          : video?.giai_doan_hien_tai === 'CANH_CHINH_KHOP_GIONG_CHU_NHIP'
                          ? 'Đang kết xuất phụ đề & video thành phẩm...'
                          : 'Đang xử lý dự án qua 5 bước AI...'}
                      </p>
                      <p className="text-xs text-zinc-400">
                        Tiến độ hiện tại: <span className="font-bold text-white">{video?.phan_tram_tien_do || 70}%</span>
                      </p>
                    </div>
                    <div className="w-full bg-zinc-800 rounded-full h-2 overflow-hidden border border-zinc-700">
                      <div
                        className="bg-gradient-to-r from-emerald-500 to-teal-400 h-2 rounded-full transition-all duration-500"
                        style={{ width: `${Math.max(5, video?.phan_tram_tien_do || 70)}%` }}
                      />
                    </div>
                    <Link
                      href={`/pipeline/progress?videoId=${encodeURIComponent(videoId)}`}
                      className="inline-flex items-center gap-1.5 text-xs text-violet-400 hover:text-violet-300 underline underline-offset-4 font-medium pt-1 transition-colors"
                    >
                      <span>Xem chi tiết luồng xử lý 5 bước & nhật ký AI</span>
                    </Link>
                  </div>
                ) : (
                  <>
                    <Cpu className="w-7 h-7 text-violet-400" />
                    <p className="text-sm text-zinc-200 font-medium">
                      Dự án này chưa chạy xử lý chuyển ngữ
                    </p>
                    <Link
                      href={`/pipeline/progress?videoId=${encodeURIComponent(videoId)}`}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 hover:brightness-110 text-white text-xs font-semibold transition-all shadow-lg shadow-violet-950/50"
                    >
                      <span>Mở trang Bắt đầu xử lý 5 bước</span>
                    </Link>
                  </>
                )}
              </div>
            )}
          </SpotlightGlassCard>
        </div>

        {/* Các luồng âm thanh đã bóc tách & tổng hợp (Bước 2 & Bước 4) */}
        {(video?.extractedVocalStreamUrl ||
          video?.extractedBgmStreamUrl ||
          video?.dubbedVoiceStreamUrl) && (
          <div className="glass-surface rounded-3xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-sky-400" />
              <span>Các luồng âm thanh bóc tách & chuyển ngữ trung gian</span>
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {video?.extractedVocalStreamUrl && (
                <div className="glass-panel-soft rounded-2xl p-4 space-y-2">
                  <span className="text-xs font-medium text-zinc-300 block">
                    1. Giọng gốc đã tách riêng (Bước 2)
                  </span>
                  <audio
                    controls
                    preload="metadata"
                    src={video.extractedVocalStreamUrl}
                    className="w-full h-8"
                  />
                </div>
              )}
              {video?.extractedBgmStreamUrl && (
                <div className="glass-panel-soft rounded-2xl p-4 space-y-2">
                  <span className="text-xs font-medium text-zinc-300 block">
                    2. Nhạc nền Stereo BGM giữ nhịp (Bước 2)
                  </span>
                  <audio
                    controls
                    preload="metadata"
                    src={video.extractedBgmStreamUrl}
                    className="w-full h-8"
                  />
                </div>
              )}
              {video?.dubbedVoiceStreamUrl && (
                <div className="glass-panel-soft rounded-2xl p-4 space-y-2">
                  <span className="text-xs font-medium text-emerald-300 block">
                    3. Giọng chuyển ngữ mới đồng bộ (Bước 4 & 5)
                  </span>
                  <audio
                    controls
                    preload="metadata"
                    src={video.dubbedVoiceStreamUrl}
                    className="w-full h-8"
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {/* Bảng Phụ đề đã xử lý tương tác theo mốc thời gian (mặc định ẩn văn bản gốc) */}
        {subtitleSegments.length > 0 && (
          <div className="glass-surface rounded-3xl p-6 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                <Subtitles className="w-4 h-4 text-emerald-400" />
                <span>Phụ đề đã xử lý & đồng bộ theo giai điệu / ngữ điệu</span>
              </h2>
              <div className="flex items-center gap-3">
                <span className="text-xs text-zinc-400 hidden sm:inline">
                  Nhấp vào câu để tua nhanh video đến đúng thời điểm đó
                </span>
              </div>
            </div>

            <div
              ref={activeSubtitleListRef}
              className="max-h-64 overflow-y-auto space-y-2 pr-1 relative"
            >
              {subtitleSegments.map((seg, idx) => {
                const isActive =
                  activeLiveSegment?.index === seg.index ||
                  (currentPlayTime >= seg.start && currentPlayTime <= seg.end + 0.15);
                return (
                  <button
                    key={idx}
                    data-seg-idx={seg.index}
                    type="button"
                    onClick={() => handleJumpToSegment(seg.start)}
                    className={`w-full text-left p-3.5 rounded-2xl border transition-all grid grid-cols-1 md:grid-cols-12 gap-2 items-center ${
                      isActive
                        ? 'bg-emerald-500/15 border-emerald-400/60 shadow-[0_8px_24px_-12px_rgba(16,185,129,0.5)]'
                        : 'glass-panel-soft hover:border-emerald-400/35'
                    }`}
                  >
                    <div className="md:col-span-2 text-xs font-mono text-violet-300">
                      {formatTimeMMSS(seg.start)} → {formatTimeMMSS(seg.end)}
                    </div>
                    <div
                      translate="no"
                      className="md:col-span-10 text-sm font-medium text-emerald-200"
                    >
                      {seg.translatedText}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Nhật ký thực thi thực tế 5 giai đoạn từ CSDL */}
        {logs.length > 0 && (
          <div className="glass-surface rounded-3xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-white">
                Nhật ký thực thi 5 bước xử lý
              </h2>
              <div className="flex items-center gap-4">
                <Link
                  href="/upload"
                  className="inline-flex items-center gap-1.5 text-xs text-violet-400 hover:text-violet-300 font-medium transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Xử lý thêm video mới</span>
                </Link>
                <Link
                  href={`/support?ref=${videoId}`}
                  className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-amber-300 font-medium transition-colors"
                >
                  <LifeBuoy className="w-3.5 h-3.5" />
                  <span>Báo cáo chất lượng →</span>
                </Link>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
              {logs.map((log, i) => (
                <div
                  key={i}
                  className="p-4 rounded-2xl glass-panel-soft space-y-2"
                >
                  <div className="flex items-center justify-between gap-1 text-xs">
                    <span className="font-semibold text-emerald-400 flex items-center gap-1 truncate">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{formatPipelineStage(log.ten_giai_doan)}</span>
                    </span>
                    <span className="text-zinc-500 shrink-0">
                      {log.thoi_gian_thuc_thi_giay || 1}s
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 leading-relaxed">{log.chi_tiet_nhat_ky}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </StudioLayout>
  );
}

export default function ResultPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#06070d]" />}>
      <ResultContent />
    </Suspense>
  );
}
