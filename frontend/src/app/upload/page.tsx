'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import { StudioLayout } from '@/components/layout/StudioLayout';
import { AudioWaveform, BorderBeam } from '@/components/ui/motion-primitives';
import { API_BASE_URL, apiClient } from '@/lib/api';
import { useAppStore } from '@/store/useAppStore';
import {
  AudioOutputMode,
  DEFAULT_DUBBING_CONFIG,
  DubbingStudioConfig,
  isMusicSyncMode,
  SUPPORTED_TARGET_LANGUAGES,
} from '@/lib/formatters';
import { AudioOutputModeControl } from '@/components/pipeline/AudioOutputModeControl';
import {
  UploadCloud,
  Loader2,
  Eye,
  FileVideo,
  Globe2,
  X,
  Info,
  Play,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Zap,
} from 'lucide-react';
import { Badge, Button, Input, Label, Progress, Select } from '@/components/ui/shadcn';
import { ShimmerButton } from '@/components/ui/shimmer-button';

const SUPPORTED_EXTS = ['MP4', 'MOV', 'MKV', 'WEBM'] as const;
type SupportedVideoFormat = (typeof SUPPORTED_EXTS)[number];
type BgUploadStatus = 'IDLE' | 'UPLOADING' | 'READY' | 'ERROR';

const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024; // 2GB

function formatUploadSpeed(bytesPerSec: number): string {
  if (!bytesPerSec || bytesPerSec <= 0) return '';
  const mbps = bytesPerSec / (1024 * 1024);
  if (mbps >= 1) return `${mbps.toFixed(1)} MB/s`;
  return `${Math.max(1, Math.round(bytesPerSec / 1024))} KB/s`;
}

export default function UploadVideoPage() {
  const router = useRouter();
  const { user, refreshProfile, addToast, setActiveLocalPreview } = useAppStore();

  const objectUrlRef = useRef<string | null>(null);
  const handedOffRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const uploadAbortRef = useRef<AbortController | null>(null);
  const draftVideoIdRef = useRef<string | null>(null);
  const uploadStatusRef = useRef<BgUploadStatus>('IDLE');
  const uploadCompletedRef = useRef(false);
  const dispatchedRef = useRef(false);
  const activeUploadPromiseRef = useRef<Promise<{ videoId: string; durationSeconds: number } | null> | null>(null);
  const resolvedDurationRef = useRef<number>(0);
  const browserCanPlayRef = useRef<boolean | null>(null);
  const uploadSessionTokenRef = useRef<number>(0);

  const [title, setTitle] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [videoResolution, setVideoResolution] = useState<string>('');
  const [codecNeedsServerNormalize, setCodecNeedsServerNormalize] = useState(false);
  const [fileFormat, setFileFormat] = useState<SupportedVideoFormat>('MP4');
  const [targetLang, setTargetLang] = useState<string>('vi');
  const [syncMode, setSyncMode] = useState<string>('TU_DONG');
  const [audioMode, setAudioMode] = useState<AudioOutputMode>('AUTO');
  const [dubbingConfig, setDubbingConfig] = useState<DubbingStudioConfig>(DEFAULT_DUBBING_CONFIG);
  const [dragActive, setDragActive] = useState(false);

  const [bgUploadStatus, setBgUploadStatus] = useState<BgUploadStatus>('IDLE');
  const [uploadPercent, setUploadPercent] = useState(0);
  const [uploadSpeedText, setUploadSpeedText] = useState('');
  const [uploadErrorText, setUploadErrorText] = useState('');
  const [startingPipeline, setStartingPipeline] = useState(false);
  const [showQuotaModal, setShowQuotaModal] = useState(false);

  const deleteDraftById = useCallback((videoId: string, useKeepalive = false) => {
    if (!videoId) return;
    if (useKeepalive && typeof window !== 'undefined') {
      const token = localStorage.getItem('zoren_session_token');
      if (token) {
        fetch(`${API_BASE_URL}/videos/${encodeURIComponent(videoId)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
          keepalive: true,
        }).catch(() => {});
      }
      return;
    }
    apiClient.delete(`/videos/${encodeURIComponent(videoId)}`).catch(() => {});
  }, []);

  const cancelOngoingDraft = useCallback(
    (deleteEvenIfReady: boolean) => {
      uploadSessionTokenRef.current += 1;
      if (uploadAbortRef.current) {
        uploadAbortRef.current.abort();
        uploadAbortRef.current = null;
      }
      const prevId = draftVideoIdRef.current;
      const wasCompleted = uploadCompletedRef.current;
      draftVideoIdRef.current = null;
      uploadCompletedRef.current = false;
      activeUploadPromiseRef.current = null;
      uploadStatusRef.current = 'IDLE';

      if (prevId && !dispatchedRef.current && (deleteEvenIfReady || !wasCompleted)) {
        deleteDraftById(prevId, !deleteEvenIfReady);
      }
    },
    [deleteDraftById]
  );

  useEffect(() => {
    return () => {
      if (!handedOffRef.current && objectUrlRef.current) {
        window.URL.revokeObjectURL(objectUrlRef.current);
      }
      if (!dispatchedRef.current) {
        uploadSessionTokenRef.current += 1;
        if (uploadAbortRef.current) {
          uploadAbortRef.current.abort();
        }
        // Nếu người dùng rời trang khi chưa tải xong tệp nháp CHO_TAI_LEN thì dọn sạch ngay
        if (draftVideoIdRef.current && !uploadCompletedRef.current) {
          deleteDraftById(draftVideoIdRef.current, true);
        }
      }
    };
  }, [deleteDraftById]);

  const startBackgroundUpload = useCallback(
    (file: File, initialTitle: string, ext: SupportedVideoFormat) => {
      const sessionSeq = ++uploadSessionTokenRef.current;
      const controller = new AbortController();
      uploadAbortRef.current = controller;
      uploadCompletedRef.current = false;
      uploadStatusRef.current = 'UPLOADING';

      setBgUploadStatus('UPLOADING');
      setUploadPercent(3);
      setUploadSpeedText('');
      setUploadErrorText('');

      const promise = (async (): Promise<{ videoId: string; durationSeconds: number } | null> => {
        let createdVideoId: string | null = null;
        try {
          const presignRes = await apiClient.post(
            '/videos/presigned-upload-url',
            {
              title: initialTitle,
              fileExtension: ext.toLowerCase(),
              fileSizeBytes: file.size,
            },
            { signal: controller.signal }
          );

          if (uploadSessionTokenRef.current !== sessionSeq) return null;

          const { videoId, storageKey, uploadUrl } = presignRes.data.data;
          createdVideoId = videoId;
          draftVideoIdRef.current = videoId;

          const startedAt = performance.now();
          let lastSampleAt = startedAt;
          let lastSampleBytes = 0;

          await axios.put(uploadUrl, file, {
            signal: controller.signal,
            headers: {
              'Content-Type': file.type || 'application/octet-stream',
            },
            maxBodyLength: Infinity,
            maxContentLength: Infinity,
            timeout: 600000,
            onUploadProgress: (progressEvent) => {
              if (uploadSessionTokenRef.current !== sessionSeq) return;
              if (progressEvent.total && progressEvent.total > 0) {
                const pct = Math.min(
                  96,
                  Math.max(5, Math.round((progressEvent.loaded / progressEvent.total) * 96))
                );
                setUploadPercent(pct);

                const now = performance.now();
                const dtSec = (now - lastSampleAt) / 1000;
                if (dtSec >= 0.35) {
                  const deltaBytes = progressEvent.loaded - lastSampleBytes;
                  if (deltaBytes > 0) {
                    setUploadSpeedText(formatUploadSpeed(deltaBytes / dtSec));
                  }
                  lastSampleAt = now;
                  lastSampleBytes = progressEvent.loaded;
                }
              }
            },
          });

          if (uploadSessionTokenRef.current !== sessionSeq) return null;

          // Chờ tối đa 400ms nếu trình duyệt đang đọc metadata thời lượng video
          if (resolvedDurationRef.current <= 0) {
            await new Promise((r) => setTimeout(r, 400));
          }

          setUploadPercent(98);
          const completeRes = await apiClient.post(
            `/videos/${videoId}/upload-complete`,
            {
              storageKey,
              durationSeconds: resolvedDurationRef.current || 60,
              fileSizeBytes: file.size,
              browserCanPlay: browserCanPlayRef.current !== false,
            },
            { signal: controller.signal, timeout: 60000 }
          );

          if (uploadSessionTokenRef.current !== sessionSeq) return null;

          const serverDur = Number(completeRes.data?.data?.durationSeconds) || resolvedDurationRef.current || 60;
          if (serverDur > 0 && resolvedDurationRef.current <= 0) {
            resolvedDurationRef.current = serverDur;
            setDurationSeconds(serverDur);
          }

          uploadCompletedRef.current = true;
          uploadStatusRef.current = 'READY';
          setBgUploadStatus('READY');
          setUploadPercent(100);
          setUploadSpeedText('');

          return { videoId, durationSeconds: serverDur };
        } catch (err: any) {
          if (
            axios.isCancel(err) ||
            err?.name === 'CanceledError' ||
            err?.code === 'ERR_CANCELED' ||
            uploadSessionTokenRef.current !== sessionSeq
          ) {
            return null;
          }
          if (createdVideoId && !uploadCompletedRef.current) {
            deleteDraftById(createdVideoId);
            if (draftVideoIdRef.current === createdVideoId) {
              draftVideoIdRef.current = null;
            }
          }
          uploadStatusRef.current = 'ERROR';
          setBgUploadStatus('ERROR');
          setUploadSpeedText('');
          setUploadErrorText(
            err?.response?.data?.message || 'Tải tệp lên máy chủ thất bại. Bấm Bắt đầu xử lý để thử lại.'
          );
          return null;
        }
      })();

      activeUploadPromiseRef.current = promise;
      return promise;
    },
    [deleteDraftById]
  );

  const applySelectedLocalFile = (file: File) => {
    const ext = (file.name.split('.').pop() || '').toUpperCase();
    if (!SUPPORTED_EXTS.includes(ext as SupportedVideoFormat)) {
      addToast({
        type: 'error',
        title: 'Định dạng chưa hỗ trợ',
        description: 'Vui lòng chọn tệp video .MP4, .MOV, .MKV hoặc .WEBM từ máy tính.',
      });
      return;
    }

    if (file.size > MAX_FILE_BYTES) {
      addToast({
        type: 'error',
        title: 'Tệp vượt quá giới hạn 2GB',
        description: 'Vui lòng chọn tệp video có dung lượng tối đa 2GB.',
      });
      return;
    }

    // Hủy tải lên cũ nếu đổi sang tệp mới
    cancelOngoingDraft(true);
    dispatchedRef.current = false;
    handedOffRef.current = false;

    if (objectUrlRef.current) {
      window.URL.revokeObjectURL(objectUrlRef.current);
    }

    const previewBlobUrl = window.URL.createObjectURL(file);
    objectUrlRef.current = previewBlobUrl;

    const defaultTitle = file.name.replace(/\.[^/.]+$/, '');
    resolvedDurationRef.current = 0;
    browserCanPlayRef.current = null;

    setSelectedFile(file);
    setLocalPreviewUrl(previewBlobUrl);
    setCodecNeedsServerNormalize(false);
    setVideoResolution('');
    setDurationSeconds(0);
    setFileFormat(ext as SupportedVideoFormat);
    setTitle(defaultTitle);

    // Đọc thời lượng và độ phân giải thực tế của tệp video tải lên
    const probeVideo = document.createElement('video');
    probeVideo.preload = 'metadata';
    probeVideo.onloadedmetadata = () => {
      const sec = Math.max(1, Math.round(probeVideo.duration || 60));
      resolvedDurationRef.current = sec;
      setDurationSeconds(sec);
      if (probeVideo.videoWidth && probeVideo.videoHeight) {
        setVideoResolution(`${probeVideo.videoWidth}×${probeVideo.videoHeight}`);
        setCodecNeedsServerNormalize(false);
        browserCanPlayRef.current = true;
      } else {
        setCodecNeedsServerNormalize(true);
        browserCanPlayRef.current = false;
      }
    };
    probeVideo.onerror = () => {
      setCodecNeedsServerNormalize(true);
      browserCanPlayRef.current = false;
    };
    probeVideo.src = previewBlobUrl;

    // Tải lên ngay lập tức ở chế độ nền để khi bấm "Bắt đầu xử lý" là chạy quy trình 5 bước luôn!
    startBackgroundUpload(file, defaultTitle, ext as SupportedVideoFormat);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      applySelectedLocalFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      applySelectedLocalFile(file);
    }
  };

  const handleClearLocalFile = () => {
    cancelOngoingDraft(true);
    if (objectUrlRef.current) {
      window.URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    resolvedDurationRef.current = 0;
    browserCanPlayRef.current = null;
    setSelectedFile(null);
    setLocalPreviewUrl(null);
    setVideoResolution('');
    setDurationSeconds(0);
    setCodecNeedsServerNormalize(false);
    setTitle('');
    setBgUploadStatus('IDLE');
    setUploadPercent(0);
    setUploadSpeedText('');
    setUploadErrorText('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handlePreviewLoadedData = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const el = e.currentTarget;
    if (el.videoWidth === 0) {
      setCodecNeedsServerNormalize(true);
      browserCanPlayRef.current = false;
      return;
    }
    browserCanPlayRef.current = true;
    setVideoResolution(`${el.videoWidth}×${el.videoHeight}`);
    if (el.duration > 0) {
      const sec = Math.max(1, Math.round(el.duration));
      resolvedDurationRef.current = sec;
      setDurationSeconds(sec);
    }
    // Dịch nhẹ qua khung hình 0.00s để hiển thị rõ hình ngay lập tức
    if (el.paused && el.currentTime === 0 && el.duration > 0.4) {
      try {
        el.currentTime = Math.min(0.35, el.duration * 0.04);
      } catch {
        // Bỏ qua nếu trình duyệt chưa cho tua
      }
    }
  };

  const handleStartProcessing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      addToast({
        type: 'warning',
        title: 'Chưa chọn tệp video',
        description: 'Vui lòng chọn một tệp video từ máy tính của bạn để xử lý.',
      });
      return;
    }

    const projectTitle = title.trim() || selectedFile.name.replace(/\.[^/.]+$/, '');
    const estimatedMins = Math.max(1, Math.ceil((resolvedDurationRef.current || durationSeconds || 60) / 60));

    if ((user?.so_phut_con_lai ?? 0) < estimatedMins) {
      setShowQuotaModal(true);
      return;
    }

    setStartingPipeline(true);

    try {
      let readyVideoId = draftVideoIdRef.current;
      let readyDuration = resolvedDurationRef.current || durationSeconds || 60;

      // Nếu tệp đã tải lên xong từ nền -> bỏ qua hoàn toàn bước tải lên, chạy quy trình 5 bước ngay lập tức!
      if (uploadStatusRef.current === 'READY' && uploadCompletedRef.current && readyVideoId) {
        // Không cần chờ gì thêm
      } else if (uploadStatusRef.current === 'UPLOADING' && activeUploadPromiseRef.current) {
        const res = await activeUploadPromiseRef.current;
        if (!res) {
          throw new Error(uploadErrorText || 'Quá trình đồng bộ tệp lên máy chủ chưa hoàn tất.');
        }
        readyVideoId = res.videoId;
        readyDuration = res.durationSeconds;
      } else {
        const res = await startBackgroundUpload(selectedFile, projectTitle, fileFormat);
        if (!res) {
          throw new Error(uploadErrorText || 'Không thể tải tệp video lên máy chủ.');
        }
        readyVideoId = res.videoId;
        readyDuration = res.durationSeconds;
      }

      if (!readyVideoId) {
        throw new Error('Không xác định được mã dự án video.');
      }

      const reqMin = Math.max(1, Math.ceil((readyDuration || 60) / 60));
      await apiClient.post(`/videos/${readyVideoId}/dispatch-job`, {
        title: projectTitle,
        sourceLanguage: 'auto',
        targetLanguage: targetLang,
        syncMode,
        audioMode,
        dubbingConfig,
        requiredMinutes: reqMin,
      });

      dispatchedRef.current = true;
      if (localPreviewUrl) {
        handedOffRef.current = true;
        setActiveLocalPreview({
          videoId: readyVideoId,
          blobUrl: localPreviewUrl,
          title: projectTitle,
        });
      }

      refreshProfile();
      addToast({
        type: 'success',
        title: 'Đã bắt đầu quy trình 5 bước ngay lập tức',
        description: 'Đang mở màn hình theo dõi tiến trình chuyển ngữ tự động...',
      });

      router.push(`/pipeline/progress?videoId=${encodeURIComponent(readyVideoId)}`);
    } catch (err: any) {
      if (
        err?.response?.status === 402 ||
        err?.response?.data?.errorCode === 'INSUFFICIENT_QUOTA'
      ) {
        setShowQuotaModal(true);
      } else {
        addToast({
          type: 'error',
          title: 'Không thể bắt đầu xử lý',
          description:
            err?.response?.data?.message || err?.message || 'Vui lòng kiểm tra tệp video và thử lại.',
        });
      }
      setStartingPipeline(false);
    }
  };

  const estimatedMinutes = durationSeconds > 0 ? Math.max(1, Math.ceil(durationSeconds / 60)) : 1;
  const fileSizeMb = selectedFile ? (selectedFile.size / (1024 * 1024)).toFixed(2) : null;

  return (
    <StudioLayout>
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">
              Tải video nguồn &amp; Cấu hình AI
            </h1>
            <p className="text-sm text-zinc-400 mt-0.5">
              Chọn video để xem trước &amp; tải nền tức thì — cấu hình ngôn ngữ bên phải và bấm <strong className="text-zinc-200">Bắt đầu xử lý</strong>.
            </p>
          </div>
          <Badge variant="violet" className="px-3 py-1.5">
            <Zap className="w-3.5 h-3.5 text-emerald-400" />
            <span>Khả dụng: <strong className="text-white">{user?.so_phut_con_lai ?? 0} phút</strong></span>
          </Badge>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* CỘT TRÁI (5 cột): Sân khấu Tải lên + Xem trước Video hợp nhất (tinh gọn, không dư thừa) */}
          <div className="lg:col-span-5 relative overflow-hidden rounded-3xl border border-white/[0.09] bg-white/[0.025] backdrop-blur-xl p-5 space-y-4">
            {selectedFile && <BorderBeam />}

            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Eye className="w-4 h-4 text-emerald-400" />
                <span>Video nguồn</span>
              </h2>
              <Badge
                variant={
                  !selectedFile
                    ? 'secondary'
                    : bgUploadStatus === 'READY'
                    ? 'success'
                    : bgUploadStatus === 'ERROR'
                    ? 'error'
                    : 'violet'
                }
              >
                {!selectedFile
                  ? 'Chưa chọn tệp'
                  : bgUploadStatus === 'READY'
                  ? 'Sẵn sàng 100%'
                  : bgUploadStatus === 'ERROR'
                  ? 'Lỗi tải lên'
                  : `Đang tải ${uploadPercent}%`}
              </Badge>
            </div>

            {localPreviewUrl && selectedFile ? (
              <div className="space-y-3">
                <div className="rounded-2xl overflow-hidden bg-black border border-emerald-500/35 shadow-lg">
                  <video
                    key={localPreviewUrl}
                    src={localPreviewUrl}
                    controls
                    playsInline
                    preload="auto"
                    onLoadedData={handlePreviewLoadedData}
                    className="w-full aspect-video object-contain bg-black"
                  />
                </div>

                {/* Thanh thông tin tệp tinh gọn */}
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-white/[0.04] border border-white/[0.08] text-xs">
                  <div className="flex items-center gap-2 text-emerald-300 min-w-0">
                    <FileVideo className="w-4 h-4 shrink-0" />
                    <span className="truncate font-medium">{selectedFile.name}</span>
                  </div>
                  <button
                    type="button"
                    disabled={startingPipeline}
                    onClick={handleClearLocalFile}
                    className="inline-flex items-center gap-1 text-zinc-400 hover:text-rose-300 shrink-0 disabled:opacity-40 font-medium"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Đổi tệp</span>
                  </button>
                </div>

                {/* Thông số kỹ thuật tóm tắt 1 dòng */}
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] py-2 px-2">
                    <p className="text-[10px] text-zinc-500">Định dạng</p>
                    <p className="text-xs font-semibold text-zinc-200">{fileFormat}</p>
                  </div>
                  <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] py-2 px-2">
                    <p className="text-[10px] text-zinc-500">Dung lượng</p>
                    <p className="text-xs font-semibold text-zinc-200">{fileSizeMb} MB</p>
                  </div>
                  <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] py-2 px-2">
                    <p className="text-[10px] text-zinc-500">Thời lượng</p>
                    <p className="text-xs font-semibold text-violet-300">
                      {durationSeconds ? `${durationSeconds}s (~${estimatedMinutes}p)` : 'Đang đọc...'}
                    </p>
                  </div>
                </div>

                {bgUploadStatus === 'UPLOADING' && (
                  <div className="p-3 rounded-2xl bg-violet-950/25 border border-violet-400/30 space-y-2">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium text-violet-300 flex items-center gap-2">
                        <AudioWaveform active className="h-3.5" />
                        <span>Đang đồng bộ{uploadSpeedText ? ` (${uploadSpeedText})` : ''}...</span>
                      </span>
                      <span className="font-semibold text-white">{uploadPercent}%</span>
                    </div>
                    <Progress value={uploadPercent} className="h-1.5" />
                  </div>
                )}

                {bgUploadStatus === 'ERROR' && (
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
                    <span className="flex items-center gap-2 truncate">
                      <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                      <span className="truncate">{uploadErrorText || 'Tải lên bị gián đoạn.'}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        selectedFile &&
                        startBackgroundUpload(
                          selectedFile,
                          title.trim() || selectedFile.name.replace(/\.[^/.]+$/, ''),
                          fileFormat
                        )
                      }
                      className="text-violet-300 hover:text-white underline shrink-0 font-medium"
                    >
                      Thử lại
                    </button>
                  </div>
                )}

                {codecNeedsServerNormalize && (
                  <div className="flex items-start gap-2 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200">
                    <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      Định dạng HEVC/MKV — AI sẽ tự động giải mã &amp; xuất thành phẩm MP4 H.264 đầy đủ hình ảnh.
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                className={`aspect-video flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center cursor-pointer transition-all ${
                  dragActive
                    ? 'border-violet-400 bg-violet-500/15 shadow-[0_0_30px_-8px_rgba(139,92,246,0.5)]'
                    : 'border-white/15 hover:border-violet-500/60 bg-[#090b13]/80'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".mp4,.mov,.mkv,.webm,video/mp4,video/quicktime,video/x-matroska,video/webm"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <div className="w-12 h-12 rounded-2xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center mb-3">
                  <UploadCloud className="w-6 h-6 text-violet-300" />
                </div>
                <p className="text-sm font-semibold text-white">
                  Chọn video hoặc kéo-thả vào đây
                </p>
                <p className="text-xs text-zinc-400 mt-1.5 max-w-xs leading-relaxed">
                  Hỗ trợ .MP4, .MOV, .MKV, .WEBM (tối đa 2GB). Tự động xem trước &amp; tải nền ngay lập tức.
                </p>
              </label>
            )}
          </div>

          {/* CỘT PHẢI (7 cột): Form Cấu hình Ngôn ngữ & Chế độ AI */}
          <form
            onSubmit={handleStartProcessing}
            className="lg:col-span-7 relative overflow-hidden rounded-3xl border border-white/[0.09] bg-white/[0.025] backdrop-blur-xl p-5 sm:p-6 space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="upload-title">
                Tiêu đề dự án <span className="text-rose-400">*</span>
              </Label>
              <Input
                id="upload-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Tự động điền theo tên tệp video bạn tải lên..."
              />
            </div>

            <div className="grid grid-cols-1 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="upload-target-lang" className="flex items-center gap-1.5">
                  <Globe2 className="w-3.5 h-3.5 text-violet-400" />
                  <span>Ngôn ngữ cần chuyển sang</span>
                </Label>
                <Select
                  id="upload-target-lang"
                  value={targetLang}
                  onChange={(e) => setTargetLang(e.target.value)}
                >
                  {SUPPORTED_TARGET_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.label}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="upload-sync-mode">
                  Chế độ canh chỉnh giọng &amp; nhịp
                </Label>
                <Select
                  id="upload-sync-mode"
                  value={syncMode}
                  onChange={(e) => {
                    const nextMode = e.target.value;
                    setSyncMode(nextMode);
                    if (audioMode !== 'SUB_ONLY_KEEP_ORIGINAL') {
                      setAudioMode(nextMode === 'TU_DONG' ? 'AUTO' : 'DUB_AND_SUB');
                    }
                  }}
                >
                  <option value="TU_DONG">
                    Tự động phân tích thể loại (Bài hát, Phim, Vlog, Truyện)
                  </option>
                  <option value="BAI_HAT_AM_NHAC">
                    Bài hát / Ca khúc (TTS lồng tiếng theo giai điệu + Xuất kèm Âm gốc)
                  </option>
                  <option value="PHIM_DIEN_ANH">
                    Phim điện ảnh / Drama (Thoại kịch tính, giữ tiếng thở &amp; cười)
                  </option>
                  <option value="VLOG_DOI_SONG">
                    Vlog đời sống (Ngữ điệu tự nhiên, giữ âm cảnh)
                  </option>
                  <option value="KE_CHUYEN_TRUYEN">
                    Kể chuyện / Truyện (Ngữ điệu truyền cảm, lôi cuốn)
                  </option>
                </Select>
              </div>
            </div>

            <AudioOutputModeControl
              syncMode={syncMode}
              audioMode={audioMode}
              onChange={setAudioMode}
              targetLang={targetLang}
              onTargetLangChange={setTargetLang}
              dubbingConfig={dubbingConfig}
              onDubbingConfigChange={setDubbingConfig}
              projectTitle={title || selectedFile?.name || 'Dự án mới'}
            />

            <ShimmerButton
              type="submit"
              disabled={startingPipeline || !selectedFile}
              className="w-full py-3.5 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {startingPipeline ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>
                    {bgUploadStatus === 'UPLOADING'
                      ? `Đang hoàn tất tải lên (${uploadPercent}%) & bắt đầu ngay...`
                      : 'Đang bắt đầu quy trình 5 bước...'}
                  </span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-white shrink-0" />
                  <span>
                    {bgUploadStatus === 'READY'
                      ? `Bắt đầu xử lý ngay (~${estimatedMinutes} phút)`
                      : bgUploadStatus === 'UPLOADING'
                      ? `Bắt đầu xử lý (Đang tải nền ${uploadPercent}%)`
                      : 'Bắt đầu xử lý'}
                  </span>
                </>
              )}
            </ShimmerButton>
          </form>
        </div>
      </div>

      {showQuotaModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="glass-surface border border-amber-400/40 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-[0_24px_80px_-20px_rgba(0,0,0,0.9)]">
            <div className="flex items-center gap-3 text-amber-400">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="text-lg font-bold text-white">Không đủ thời lượng khả dụng</h3>
            </div>
            <p className="text-sm text-zinc-300 leading-relaxed">
              Video này cần <strong>{estimatedMinutes} phút</strong> xử lý, nhưng tài khoản của bạn hiện còn{' '}
              <strong className="text-amber-300">{user?.so_phut_con_lai ?? 0} phút</strong>. Vui lòng nạp thêm thời lượng để bắt đầu quy trình 5 bước.
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowQuotaModal(false)}
                className="px-4 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-zinc-200 text-sm font-medium transition-colors"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={() => router.push('/pricing')}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 hover:brightness-110 text-white text-sm font-semibold transition-all shadow-lg shadow-violet-950/50"
              >
                <Zap className="w-4 h-4" />
                <span>Nạp thêm phút</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </StudioLayout>
  );
}
