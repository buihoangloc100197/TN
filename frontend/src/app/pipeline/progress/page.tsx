'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { StudioLayout } from '@/components/layout/StudioLayout';
import { AudioWaveform, BorderBeam } from '@/components/ui/motion-primitives';
import { apiClient, WS_BASE_URL } from '@/lib/api';
import { useAppStore } from '@/store/useAppStore';
import {
  AudioOutputMode,
  DEFAULT_DUBBING_CONFIG,
  DubbingStudioConfig,
  SUPPORTED_TARGET_LANGUAGES,
  formatLanguage,
  formatOriginalSubStatus,
  formatSyncMode,
  formatVideoStatus,
  getBadgeClasses,
  isMusicSyncMode,
} from '@/lib/formatters';
import { AudioOutputModeControl } from '@/components/pipeline/AudioOutputModeControl';
import { io } from 'socket.io-client';
import {
  CheckCircle2,
  Loader2,
  Clock,
  AlertTriangle,
  Play,
  ArrowRight,
  Zap,
  Globe2,
  Search,
  Scissors,
  Layers,
  Music2,
  Subtitles,
  Eye,
  Upload,
  Volume2,
  FileVideo,
  PlayCircle,
  Terminal,
  Activity,
} from 'lucide-react';

interface LiveLogEntry {
  time: string;
  stageKey: string;
  stageNumber: number;
  percent: number;
  message: string;
  doneCount?: number;
  totalCount?: number;
  unitLabel?: string;
}

interface StepActivityMeta {
  message: string;
  doneCount?: number;
  totalCount?: number;
  unitLabel?: string;
  updatedAt?: string;
}

// 5 bước xử lý đồng bộ nằm cùng trên 1 hàng ngang trong 1 form duy nhất
const PIPELINE_STEPS = [
  {
    key: 'KIEM_TRA_NGON_NGU_VA_SUB',
    stepNumber: 1,
    title: '1. Nhận diện tiếng & Sub',
    subtitle: 'Xem đang nói tiếng gì, đã có sub chưa & phân loại thoại/nhạc',
    range: [1, 20],
    icon: Search,
  },
  {
    key: 'BOC_TACH_AM_THANH_VA_SUB',
    stepNumber: 2,
    title: '2. Bóc tách Âm & Sub gốc',
    subtitle: 'Tách riêng giọng gốc, nhạc nền stereo và trích xuất sub gốc',
    range: [21, 40],
    icon: Scissors,
  },
  {
    key: 'PHIEN_DICH_AM_THANH_VA_SUB',
    stepNumber: 3,
    title: '3. Phiên dịch AI Gemini',
    subtitle: 'AI Gemini nghe giọng gốc để sửa sót & dịch chuẩn ngôn ngữ chỉ định',
    range: [41, 60],
    icon: Globe2,
  },
  {
    key: 'GHEP_AM_THANH_VA_SUB',
    stepNumber: 4,
    title: '4. Giữ âm gốc / Voice Studio',
    subtitle: 'Nhạc giữ nguyên âm gốc • Vlog/Phim ghép giọng chuyển ngữ & căn từng chữ',
    range: [61, 80],
    icon: Layers,
  },
  {
    key: 'CANH_CHINH_KHOP_GIONG_CHU_NHIP',
    stepNumber: 5,
    title: '5. Khớp Voice & Sub Động',
    subtitle: 'Hiển thị từng câu, từng từ bật sáng từ trái sang phải sát lề dưới',
    range: [81, 100],
    icon: Music2,
  },
];

function PipelineProgressContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialVideoId = searchParams.get('videoId') || searchParams.get('id') || '';
  const initialTargetLang = searchParams.get('targetLang') || 'vi';
  const initialAudioModeParam = searchParams.get('audioMode') || '';

  const { user, refreshProfile, addToast, activeLocalPreview } = useAppStore();

  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(Boolean(initialVideoId));
  const [sourceUnavailable, setSourceUnavailable] = useState(false);
  const [showPastProjectsPicker, setShowPastProjectsPicker] = useState(false);

  const [videoId, setVideoId] = useState(initialVideoId);
  const [allVideos, setAllVideos] = useState<any[]>([]);
  const [videoDetail, setVideoDetail] = useState<any>(null);

  // Giữ ổn định URL trình phát để quá trình polling 1.5s không bao giờ làm nhấp nháy hay remount <video>
  const [stableSourceUrl, setStableSourceUrl] = useState<string | null>(() =>
    initialVideoId && activeLocalPreview?.videoId === initialVideoId
      ? activeLocalPreview.blobUrl
      : null
  );
  const lastBoundSourceKeyRef = useRef<string>(
    initialVideoId && activeLocalPreview?.videoId === initialVideoId
      ? `local-blob:${initialVideoId}`
      : ''
  );

  // Dữ liệu trung gian hiển thị trực tiếp khi từng giai đoạn hoàn tất
  const [extractedVocalUrl, setExtractedVocalUrl] = useState<string | null>(null);
  const [extractedBgmUrl, setExtractedBgmUrl] = useState<string | null>(null);
  const [dubbedVoiceUrl, setDubbedVoiceUrl] = useState<string | null>(null);
  const [liveSegments, setLiveSegments] = useState<any[]>([]);
  const [liveLogs, setLiveLogs] = useState<LiveLogEntry[]>([]);
  const [stepDetails, setStepDetails] = useState<Record<string, StepActivityMeta>>({});
  const [tokenUsage, setTokenUsage] = useState<{
    promptTokens: number;
    outputTokens: number;
    thoughtTokens?: number;
    totalTokens: number;
    apiCalls: number;
    models?: string[];
  } | null>(null);
  const [queueInfo, setQueueInfo] = useState<{ position: number; length: number } | null>(null);
  const logScrollRef = useRef<HTMLDivElement | null>(null);

  const appendLiveLog = useCallback((entry: LiveLogEntry) => {
    setLiveLogs((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.message === entry.message) {
        return prev;
      }
      const next = [...prev, entry];
      return next.length > 220 ? next.slice(next.length - 220) : next;
    });
    if (entry.stageKey) {
      setStepDetails((prev) => ({
        ...prev,
        [entry.stageKey]: {
          message: entry.message,
          doneCount: entry.doneCount,
          totalCount: entry.totalCount,
          unitLabel: entry.unitLabel,
          updatedAt: entry.time,
        },
      }));
    }
  }, []);

  useEffect(() => {
    if (logScrollRef.current) {
      logScrollRef.current.scrollTop = logScrollRef.current.scrollHeight;
    }
  }, [liveLogs]);

  const [targetLang, setTargetLang] = useState<string>(
    SUPPORTED_TARGET_LANGUAGES.some((l) => l.code === initialTargetLang)
      ? initialTargetLang
      : 'vi'
  );
  const [syncMode, setSyncMode] = useState<string>('TU_DONG');
  const [audioMode, setAudioMode] = useState<AudioOutputMode>(() =>
    initialAudioModeParam === 'SUB_ONLY_KEEP_ORIGINAL' || initialAudioModeParam === 'DUB_AND_SUB'
      ? initialAudioModeParam
      : 'AUTO'
  );
  const [dubbingConfig, setDubbingConfig] = useState<DubbingStudioConfig>(DEFAULT_DUBBING_CONFIG);
  const [dispatching, setDispatching] = useState(false);

  const [overallPercent, setOverallPercent] = useState(0);
  const [currentStageKey, setCurrentStageKey] = useState<string>('');
  const [statusText, setStatusText] = useState('SAN_SANG_XU_LY');
  const [stageMessage, setStageMessage] = useState(
    'Sẵn sàng bấm "Bắt đầu xử lý" để thực hiện tự động 5 bước chuyển ngữ.'
  );

  // Thông tin phân tích thực tế trả về từ Bước 1
  const [detectedSourceLang, setDetectedSourceLang] = useState<string>('auto');
  const [hasOriginalSub, setHasOriginalSub] = useState<boolean | null>(null);
  const [originalSubType, setOriginalSubType] = useState<string | null>(null);
  const [resolvedSyncMode, setResolvedSyncMode] = useState<string>('TU_DONG');

  const [showInsufficientQuotaModal, setShowInsufficientQuotaModal] = useState(false);
  const [requiredMinutes, setRequiredMinutes] = useState(1);

  const activeProcessingVideoRef = useRef<string | null>(null);
  const hasAutoRedirectedRef = useRef<string | null>(null);

  const triggerAutoRedirectToResult = useCallback(
    (completedVideoId: string) => {
      if (!completedVideoId || hasAutoRedirectedRef.current === completedVideoId) {
        return;
      }
      hasAutoRedirectedRef.current = completedVideoId;
      addToast({
        type: 'success',
        title: 'Hoàn tất 5 bước chuyển ngữ!',
        description: 'Đang tự động mở form kết quả chứa video thành phẩm để xem và tải xuống...',
      });
      setTimeout(() => {
        router.push(`/result?videoId=${encodeURIComponent(completedVideoId)}`);
      }, 650);
    },
    [addToast, router]
  );

  const loadVideoDetail = useCallback(
    async (id: string, isInitialSelect = false) => {
      if (!id) return;
      try {
        const res = await apiClient.get(`/videos/${id}`);
        if (res.data?.success && res.data?.data) {
          const v = res.data.data;
          setVideoDetail(v);
          setOverallPercent(v.phan_tram_tien_do || 0);
          setCurrentStageKey(v.giai_doan_hien_tai || '');
          setStatusText(v.trang_thai_xu_ly || 'SAN_SANG_XU_LY');

          if (v.liveProgress) {
            const lp = v.liveProgress;
            if (lp.message) {
              setStageMessage(lp.message);
            }
            if (Array.isArray(lp.logs) && lp.logs.length > 0) {
              setLiveLogs(lp.logs);
              const detailMap: Record<string, StepActivityMeta> = {};
              for (const lg of lp.logs) {
                if (lg.stageKey) {
                  detailMap[lg.stageKey] = {
                    message: lg.message,
                    doneCount: lg.doneCount,
                    totalCount: lg.totalCount,
                    unitLabel: lg.unitLabel,
                    updatedAt: lg.time,
                  };
                }
              }
              setStepDetails((prev) => ({ ...prev, ...detailMap }));
            }
          } else if (Array.isArray(v.pipelineLogs) && v.pipelineLogs.length > 0) {
            const dbDetailMap: Record<string, StepActivityMeta> = {};
            const dbLogs: LiveLogEntry[] = [];
            for (const row of v.pipelineLogs) {
              const stKey = String(row.ten_giai_doan || '');
              const stepObj = PIPELINE_STEPS.find((s) => s.key === stKey);
              const detailTxt = String(row.chi_tiet_nhat_ky || 'Đã hoàn tất bước xử lý.');
              const timeFormatted = row.thoi_gian_ghi_nhan
                ? new Date(row.thoi_gian_ghi_nhan).toLocaleTimeString('vi-VN', { hour12: false })
                : 'Hoàn tất';
              dbDetailMap[stKey] = {
                message: detailTxt,
                updatedAt: `${row.thoi_gian_thuc_thi_giay || 1}s`,
              };
              dbLogs.push({
                time: timeFormatted,
                stageKey: stKey,
                stageNumber: stepObj?.stepNumber || 1,
                percent: stepObj ? stepObj.range[1] : 100,
                message: `${stepObj?.title || stKey}: ${detailTxt} (${row.thoi_gian_thuc_thi_giay || 1}s)`,
              });
            }
            setStepDetails((prev) => ({ ...dbDetailMap, ...prev }));
            setLiveLogs((prev) => (prev.length > 0 ? prev : dbLogs));
          }

          if (v.trang_thai_xu_ly === 'THAT_BAI' && v.thong_bao_loi) {
            setStageMessage(v.thong_bao_loi);
          } else if (
            !v.liveProgress?.message &&
            isInitialSelect &&
            (v.trang_thai_xu_ly === 'DANG_XU_LY' || v.trang_thai_xu_ly === 'DANG_CHO_HANG_DOI')
          ) {
            const matchedStep = PIPELINE_STEPS.find((s) => s.key === v.giai_doan_hien_tai);
            if (matchedStep) {
              setStageMessage(`${matchedStep.title}: ${matchedStep.subtitle}...`);
            }
          }

          // Giữ bản xem trước blob siêu tốc từ trang Upload nếu cùng videoId, chỉ dùng stream URL khi cần
          const localBlobKey = `local-blob:${v.ma_video}`;
          const bindKey = `${v.ma_video}:${v.khoa_luu_tru_video_goc || ''}`;
          if (lastBoundSourceKeyRef.current !== localBlobKey) {
            if (v.sourceVideoStreamUrl && lastBoundSourceKeyRef.current !== bindKey) {
              lastBoundSourceKeyRef.current = bindKey;
              setStableSourceUrl(v.sourceVideoStreamUrl);
              setSourceUnavailable(false);
            } else if (!v.sourceVideoStreamUrl && !stableSourceUrl) {
              setSourceUnavailable(true);
            }
          }

          if (v.liveProgress?.tokenUsage) {
            setTokenUsage(v.liveProgress.tokenUsage);
          }
          if (v.liveProgress?.queuePosition && v.liveProgress?.queueLength) {
            setQueueInfo({
              position: Number(v.liveProgress.queuePosition),
              length: Number(v.liveProgress.queueLength),
            });
          }
          if (v.extractedVocalStreamUrl) setExtractedVocalUrl(v.extractedVocalStreamUrl);
          if (v.extractedBgmStreamUrl) setExtractedBgmUrl(v.extractedBgmStreamUrl);
          if (v.dubbedVoiceStreamUrl) setDubbedVoiceUrl(v.dubbedVoiceStreamUrl);

          if (v.du_lieu_phu_de_json) {
            try {
              const parsed =
                typeof v.du_lieu_phu_de_json === 'string'
                  ? JSON.parse(v.du_lieu_phu_de_json)
                  : v.du_lieu_phu_de_json;
              if (Array.isArray(parsed)) {
                setLiveSegments(parsed);
              }
            } catch {
              // Bỏ qua lỗi parse JSON phụ đề
            }
          } else if (isInitialSelect) {
            setLiveSegments([]);
          }

          if (v.ngon_ngu_nguon) {
            setDetectedSourceLang(v.ngon_ngu_nguon);
          } else if (isInitialSelect) {
            setDetectedSourceLang('auto');
          }

          if (isInitialSelect && v.ngon_ngu_dich && !searchParams.get('targetLang')) {
            const mappedTarget = v.ngon_ngu_dich === 'en' ? 'en-GB' : v.ngon_ngu_dich;
            if (SUPPORTED_TARGET_LANGUAGES.some((l) => l.code === mappedTarget)) {
              setTargetLang(mappedTarget);
            }
          }

          if (v.co_phu_de_goc !== undefined && v.co_phu_de_goc !== null) {
            setHasOriginalSub(Boolean(v.co_phu_de_goc));
          }
          if (v.loai_phu_de_goc) {
            setOriginalSubType(v.loai_phu_de_goc);
          }
          if (v.che_do_dong_bo) {
            setResolvedSyncMode(v.che_do_dong_bo);
            if (isInitialSelect) {
              setSyncMode(v.che_do_dong_bo);
              if (!initialAudioModeParam) {
                if (v.dubbedVoiceStreamUrl) {
                  setAudioMode('DUB_AND_SUB');
                } else if (v.trang_thai_xu_ly === 'HOAN_TAT' && isMusicSyncMode(v.che_do_dong_bo)) {
                  setAudioMode('SUB_ONLY_KEEP_ORIGINAL');
                } else if (v.che_do_dong_bo === 'TU_DONG') {
                  setAudioMode('AUTO');
                } else {
                  setAudioMode('DUB_AND_SUB');
                }
              }
            }
          }

          const reqMin = Math.max(1, Math.ceil((v.thoi_luong_giay || 60) / 60));
          setRequiredMinutes(reqMin);

          if (
            v.trang_thai_xu_ly === 'DANG_XU_LY' ||
            v.trang_thai_xu_ly === 'DANG_CHO_HANG_DOI'
          ) {
            activeProcessingVideoRef.current = id;
          }

          if (
            v.trang_thai_xu_ly === 'HOAN_TAT' &&
            activeProcessingVideoRef.current === id
          ) {
            refreshProfile();
            triggerAutoRedirectToResult(id);
          }
        }
      } catch {
        if (isInitialSelect) {
          setSourceUnavailable(true);
        }
      } finally {
        if (isInitialSelect) {
          setLoadingDetail(false);
        }
      }
    },
    [initialAudioModeParam, refreshProfile, searchParams, stableSourceUrl, triggerAutoRedirectToResult]
  );

  // Nạp danh sách video hợp lệ (loại bỏ các bản ghi nháp CHO_TAI_LEN chưa hoàn tất)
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
            Boolean(v.khoa_luu_tru_video_goc) &&
            Boolean(v.sourceVideoStreamUrl)
        );
        setAllVideos(validList);

        // Nếu không truyền ?videoId= trên URL: chỉ tự chọn khi đang có video cần xử lý / đang chạy
        if (!initialVideoId) {
          const activeQueueVideo =
            validList.find(
              (v: any) =>
                v.trang_thai_xu_ly === 'DANG_XU_LY' || v.trang_thai_xu_ly === 'DANG_CHO_HANG_DOI'
            ) || validList.find((v: any) => v.trang_thai_xu_ly === 'SAN_SANG_XU_LY');
          if (activeQueueVideo) {
            setVideoId(activeQueueVideo.ma_video);
          }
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

  useEffect(() => {
    if (videoId) {
      setLoadingDetail(true);
      setSourceUnavailable(false);
      setExtractedVocalUrl(null);
      setExtractedBgmUrl(null);
      setDubbedVoiceUrl(null);
      setLiveSegments([]);
      setTokenUsage(null);
      setQueueInfo(null);

      if (activeLocalPreview?.videoId === videoId) {
        lastBoundSourceKeyRef.current = `local-blob:${videoId}`;
        setStableSourceUrl(activeLocalPreview.blobUrl);
      }
      loadVideoDetail(videoId, true);
    }
  }, [videoId, activeLocalPreview, loadVideoDetail]);

  useEffect(() => {
    if (!videoId) return;

    const socket = io(WS_BASE_URL, {
      transports: ['websocket', 'polling'],
    });

    socket.on('connect', () => {
      socket.emit('joinVideoRoom', { videoId });
    });

    socket.on('PIPELINE_PROGRESS_UPDATE', (payload: any) => {
      if (payload?.videoId === videoId) {
        const pct = payload.progressPercent ?? 0;
        const stgKey =
          payload.currentStage === 'HOAN_TAT_TOAN_BO'
            ? 'CANH_CHINH_KHOP_GIONG_CHU_NHIP'
            : payload.currentStage ?? '';
        setOverallPercent(pct);
        setCurrentStageKey(payload.currentStage ?? '');
        setStatusText(payload.status ?? 'DANG_XU_LY');
        if (payload.message) {
          setStageMessage(payload.message);
          const nowStr =
            payload.timestamp ||
            new Date().toLocaleTimeString('vi-VN', { hour12: false });
          appendLiveLog({
            time: nowStr,
            stageKey: stgKey,
            stageNumber: Number(payload.stageNumber) || 1,
            percent: pct,
            message: payload.message,
            doneCount: payload.doneCount,
            totalCount: payload.totalCount,
            unitLabel: payload.unitLabel,
          });
        }

        if (payload.detectedSourceLang) setDetectedSourceLang(payload.detectedSourceLang);
        if (payload.hasOriginalSub !== undefined) setHasOriginalSub(Boolean(payload.hasOriginalSub));
        if (payload.originalSubType) setOriginalSubType(payload.originalSubType);
        if (payload.syncMode) setResolvedSyncMode(payload.syncMode);

        if (payload.extractedVocalStreamUrl) setExtractedVocalUrl(payload.extractedVocalStreamUrl);
        if (payload.extractedBgmStreamUrl) setExtractedBgmUrl(payload.extractedBgmStreamUrl);
        if (payload.dubbedVoiceStreamUrl) setDubbedVoiceUrl(payload.dubbedVoiceStreamUrl);
        if (Array.isArray(payload.segments)) setLiveSegments(payload.segments);
        if (payload.tokenUsage) setTokenUsage(payload.tokenUsage);
        if (payload.queuePosition && payload.queueLength) {
          setQueueInfo({
            position: Number(payload.queuePosition),
            length: Number(payload.queueLength),
          });
        }

        if (payload.status === 'DANG_XU_LY') {
          activeProcessingVideoRef.current = videoId;
        }

        if (payload.progressPercent === 100 || payload.status === 'HOAN_TAT') {
          refreshProfile();
          if (activeProcessingVideoRef.current === videoId) {
            triggerAutoRedirectToResult(videoId);
          }
        }
      }
    });

    const pollInterval = setInterval(() => {
      loadVideoDetail(videoId, false);
    }, 1500);

    return () => {
      socket.disconnect();
      clearInterval(pollInterval);
    };
  }, [videoId, loadVideoDetail, refreshProfile, triggerAutoRedirectToResult]);

  const handleDispatchPipeline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!videoId) {
      addToast({
        type: 'warning',
        title: 'Chưa có dự án video',
        description: 'Vui lòng tải video từ máy tính lên trước khi bắt đầu xử lý.',
      });
      return;
    }

    const currentQuota = user?.so_phut_con_lai ?? 0;
    if (currentQuota < requiredMinutes) {
      setShowInsufficientQuotaModal(true);
      return;
    }

    const prevStatus = statusText;
    const prevPercent = overallPercent;
    const prevStage = currentStageKey;
    const prevMessage = stageMessage;

    // Chuyển trạng thái sang đang chạy quy trình 5 bước ngay lập tức khi bấm nút (không chờ load)
    setDispatching(true);
    hasAutoRedirectedRef.current = null;
    activeProcessingVideoRef.current = videoId;
    setExtractedVocalUrl(null);
    setExtractedBgmUrl(null);
    setDubbedVoiceUrl(null);
    setLiveSegments([]);
    setLiveLogs([]);
    setStepDetails({});
    setStatusText('DANG_XU_LY');
    setOverallPercent(5);
    setCurrentStageKey('KIEM_TRA_NGON_NGU_VA_SUB');
    setDetectedSourceLang('auto');
    setHasOriginalSub(null);
    setOriginalSubType(null);
    const startMsg =
      'Bước 1/5: Đang bắt đầu ngay quy trình kiểm tra ngôn ngữ, phụ đề và nhịp âm thanh...';
    setStageMessage(startMsg);
    appendLiveLog({
      time: new Date().toLocaleTimeString('vi-VN', { hour12: false }),
      stageKey: 'KIEM_TRA_NGON_NGU_VA_SUB',
      stageNumber: 1,
      percent: 5,
      message: startMsg,
    });

    try {
      const res = await apiClient.post(`/videos/${videoId}/dispatch-job`, {
        sourceLanguage: 'auto',
        targetLanguage: targetLang,
        syncMode,
        audioMode,
        dubbingConfig,
        requiredMinutes,
      });

      if (res.data?.success) {
        refreshProfile();
        addToast({
          type: 'success',
          title: 'Đã bắt đầu xử lý tự động 5 bước',
          description: 'Khi hoàn tất 100%, hệ thống sẽ tự động chuyển sang form xem và tải thành phẩm.',
        });
      }
    } catch (err: any) {
      activeProcessingVideoRef.current = null;
      setStatusText(prevStatus);
      setOverallPercent(prevPercent);
      setCurrentStageKey(prevStage);
      setStageMessage(prevMessage);
      if (
        err?.response?.status === 402 ||
        err?.response?.data?.errorCode === 'INSUFFICIENT_QUOTA'
      ) {
        setShowInsufficientQuotaModal(true);
      } else {
        addToast({
          type: 'error',
          title: 'Không thể bắt đầu xử lý',
          description: err?.response?.data?.message || 'Vui lòng thử lại sau ít phút.',
        });
      }
    } finally {
      setDispatching(false);
    }
  };

  const getStepVisualState = (stepIndex: number, stepKey: string, range: number[]) => {
    const [minP, maxP] = range;
    if (statusText === 'HOAN_TAT' || overallPercent >= 100) {
      return { state: 'DONE' as const, stepPercent: 100 };
    }

    const activeOrder = PIPELINE_STEPS.findIndex((s) => s.key === currentStageKey);

    if (activeOrder !== -1) {
      if (stepIndex < activeOrder) {
        return { state: 'DONE' as const, stepPercent: 100 };
      }
      if (
        stepIndex === activeOrder &&
        (statusText === 'DANG_XU_LY' || statusText === 'DANG_CHO_HANG_DOI')
      ) {
        const span = Math.max(1, maxP - minP);
        const clampedOverall = Math.max(minP, Math.min(maxP, overallPercent));
        const localPct = Math.min(
          99,
          Math.max(8, Math.round(((clampedOverall - minP + 2) / span) * 100))
        );
        return { state: 'RUNNING' as const, stepPercent: localPct };
      }
      return { state: 'PENDING' as const, stepPercent: 0 };
    }

    if (overallPercent >= maxP) {
      return { state: 'DONE' as const, stepPercent: 100 };
    }

    if (
      (statusText === 'DANG_XU_LY' || statusText === 'DANG_CHO_HANG_DOI') &&
      overallPercent >= minP &&
      overallPercent < maxP
    ) {
      const span = Math.max(1, maxP - minP);
      const localPct = Math.min(
        99,
        Math.max(8, Math.round(((overallPercent - minP + 2) / span) * 100))
      );
      return { state: 'RUNNING' as const, stepPercent: localPct };
    }

    return { state: 'PENDING' as const, stepPercent: 0 };
  };

  const handleSourceVideoLoaded = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const el = e.currentTarget;
    if (el.paused && el.currentTime === 0 && el.duration > 0.4) {
      try {
        el.currentTime = Math.min(0.3, el.duration * 0.04);
      } catch {
        // Bỏ qua
      }
    }
  };

  const statusMeta = formatVideoStatus(statusText);
  const subMeta = formatOriginalSubStatus(hasOriginalSub, originalSubType);
  const syncMeta = formatSyncMode(resolvedSyncMode);

  const completedCount = allVideos.filter((v) => v.trang_thai_xu_ly === 'HOAN_TAT').length;

  if (loadingList && !videoId) {
    return (
      <StudioLayout>
        <div className="max-w-2xl mx-auto py-16 text-center space-y-3 glass-surface rounded-3xl p-8">
          <Loader2 className="w-7 h-7 animate-spin text-violet-400 mx-auto" />
          <p className="text-sm text-zinc-300">Đang kiểm tra video đang xử lý...</p>
        </div>
      </StudioLayout>
    );
  }

  if (!loadingList && !videoId) {
    return (
      <StudioLayout>
        <div className="max-w-2xl mx-auto py-14 text-center space-y-5 glass-surface rounded-3xl p-8">
          <div className="w-14 h-14 rounded-2xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center mx-auto">
            <FileVideo className="w-7 h-7 text-violet-400" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-white">
              Chưa có video nào đang xử lý
            </h1>
            <p className="text-sm text-zinc-400 leading-relaxed max-w-lg mx-auto">
              Hiện tại không có video nào đang chờ hoặc đang chạy quy trình chuyển ngữ. Hãy tải video từ máy tính lên để hệ thống xử lý 5 bước ngay lập tức.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <Link
              href="/upload"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-gradient-to-r from-violet-600 via-violet-500 to-indigo-500 hover:brightness-110 text-white text-sm font-semibold shadow-[0_8px_24px_-6px_rgba(124,58,237,0.75)] transition-all"
            >
              <Upload className="w-4 h-4" />
              <span>Tải video mới lên ngay</span>
            </Link>

            {completedCount > 0 && (
              <Link
                href="/result"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-full glass-panel-soft hover:border-emerald-400/40 text-emerald-300 text-sm font-medium transition-all"
              >
                <PlayCircle className="w-4 h-4" />
                <span>Xem kho thành phẩm ({completedCount})</span>
              </Link>
            )}
          </div>

          {allVideos.length > 0 && (
            <div className="pt-4 border-t border-white/[0.08] space-y-3">
              <button
                type="button"
                onClick={() => setShowPastProjectsPicker((prev) => !prev)}
                className="text-xs text-zinc-400 hover:text-violet-300 underline underline-offset-4 transition-colors"
              >
                {showPastProjectsPicker
                  ? 'Ẩn danh sách dự án cũ'
                  : `Hoặc chọn lại từ ${allVideos.length} dự án trước đây để xử lý ngôn ngữ khác`}
              </button>

              {showPastProjectsPicker && (
                <div className="max-w-md mx-auto">
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      if (!e.target.value) return;
                      lastBoundSourceKeyRef.current = '';
                      setStableSourceUrl(null);
                      setVideoId(e.target.value);
                    }}
                    className="input-glass px-4 py-2.5 text-sm text-white outline-none w-full"
                  >
                    <option value="">-- Chọn dự án muốn xử lý lại --</option>
                    {allVideos.map((v) => {
                      const st = formatVideoStatus(v.trang_thai_xu_ly);
                      return (
                        <option key={v.ma_video} value={v.ma_video}>
                          {v.tieu_de_video} ({st.label})
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}
            </div>
          )}
        </div>
      </StudioLayout>
    );
  }

  return (
    <StudioLayout>
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">
              Cấu hình Ngôn ngữ & Xử lý Chuyển ngữ 5 Bước
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Xem trực tiếp video gốc bạn đã tải lên, chọn 1 trong 4 ngôn ngữ đích (Anh UK, Hàn, Nhật, Trung Quốc) và bấm Bắt đầu xử lý.
            </p>
          </div>

          {statusText === 'HOAN_TAT' && (
            <Link
              href={`/result?videoId=${encodeURIComponent(videoId)}`}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors"
            >
              <span>Mở Form Xem & Tải Video Thành Phẩm</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          )}
        </div>

        {/* Biểu mẫu duy nhất chứa xem trước video gốc, cấu hình 4 ngôn ngữ đích, 5 bước xử lý ngang hàng và kết quả trung gian */}
        <form
          onSubmit={handleDispatchPipeline}
          className="relative overflow-hidden glass-surface rounded-3xl p-6 lg:p-7 space-y-6"
        >
          {statusText === 'DANG_XU_LY' && <BorderBeam />}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Trình phát Video nguồn đã tải lên (không bao giờ bị remount khi polling) */}
            <div className="lg:col-span-5 glass-panel-soft rounded-2xl overflow-hidden">
              <div className="px-4 py-2.5 border-b border-white/[0.08] flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Video gốc bạn đã tải lên</span>
                </span>
                <span className="text-zinc-400 truncate max-w-[200px]">
                  {videoDetail?.tieu_de_video || 'Đang nạp video...'}
                </span>
              </div>

              {stableSourceUrl ? (
                <video
                  key={`src-player-${videoId}`}
                  src={stableSourceUrl}
                  controls
                  playsInline
                  preload="auto"
                  onLoadedData={handleSourceVideoLoaded}
                  onError={() => {
                    if (
                      lastBoundSourceKeyRef.current.startsWith('local-blob:') &&
                      videoDetail?.sourceVideoStreamUrl
                    ) {
                      lastBoundSourceKeyRef.current = `${videoId}:stream-fallback`;
                      setStableSourceUrl(videoDetail.sourceVideoStreamUrl);
                    } else {
                      setSourceUnavailable(true);
                    }
                  }}
                  className="w-full aspect-video bg-black object-contain"
                />
              ) : sourceUnavailable || (!loadingDetail && videoDetail) ? (
                <div className="w-full aspect-video bg-[#090a0f] flex flex-col items-center justify-center gap-3 p-5 text-center text-xs text-zinc-400">
                  <FileVideo className="w-6 h-6 text-zinc-500" />
                  <span>Chưa có tệp video gốc hợp lệ (quá trình tải lên trước đó chưa hoàn tất).</span>
                  <Link
                    href="/upload"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Tải video lên ngay</span>
                  </Link>
                </div>
              ) : (
                <div className="w-full aspect-video bg-black flex flex-col items-center justify-center gap-2 text-xs text-zinc-400">
                  <Loader2 className="w-5 h-5 animate-spin text-violet-400" />
                  <span>Đang nạp luồng phát video...</span>
                </div>
              )}
            </div>

            {/* Cột phải: Thiết lập dự án, chọn 4 ngôn ngữ đích, kết quả nhận diện Bước 1 và nút Bắt đầu xử lý */}
            <div className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-zinc-200 mb-1.5">
                    Dự án video đã tải lên
                  </label>
                  <select
                    value={videoId}
                    onChange={(e) => {
                      hasAutoRedirectedRef.current = null;
                      activeProcessingVideoRef.current = null;
                      lastBoundSourceKeyRef.current = '';
                      setStableSourceUrl(null);
                      setSourceUnavailable(false);
                      setVideoId(e.target.value);
                    }}
                    className="input-glass px-4 py-2.5 text-sm text-white outline-none"
                  >
                    {videoDetail && !allVideos.some((v) => v.ma_video === videoDetail.ma_video) && (
                      <option value={videoDetail.ma_video}>
                        {videoDetail.tieu_de_video} ({formatVideoStatus(videoDetail.trang_thai_xu_ly).label} • {videoDetail.phan_tram_tien_do || 0}%)
                      </option>
                    )}
                    {allVideos.map((v) => {
                      const st = formatVideoStatus(v.trang_thai_xu_ly);
                      return (
                        <option key={v.ma_video} value={v.ma_video}>
                          {v.tieu_de_video} ({st.label} • {v.phan_tram_tien_do}%)
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-zinc-200 mb-1.5">
                    Ngôn ngữ cần chuyển sang
                  </label>
                  <select
                    value={targetLang}
                    disabled={statusText === 'DANG_XU_LY'}
                    onChange={(e) => setTargetLang(e.target.value)}
                    className="input-glass px-3.5 py-2.5 text-sm text-white outline-none disabled:opacity-60"
                  >
                    {SUPPORTED_TARGET_LANGUAGES.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-zinc-200 mb-1.5">
                    Chế độ canh chỉnh giọng & nhịp
                  </label>
                  <select
                    value={syncMode}
                    disabled={statusText === 'DANG_XU_LY'}
                    onChange={(e) => {
                      const nextMode = e.target.value;
                      setSyncMode(nextMode);
                      if (audioMode !== 'SUB_ONLY_KEEP_ORIGINAL') {
                        setAudioMode(nextMode === 'TU_DONG' ? 'AUTO' : 'DUB_AND_SUB');
                      }
                    }}
                    className="input-glass px-3.5 py-2.5 text-sm text-white outline-none disabled:opacity-60"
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
                      Vlog đời sống (Ngữ điệu tự nhiên, giữ âm cảnh môi trường)
                    </option>
                    <option value="KE_CHUYEN_TRUYEN">
                      Kể chuyện / Truyện (Ngữ điệu truyền cảm, lôi cuốn)
                    </option>
                    <option value="THOAI_KHAU_HINH">
                      Hội thoại có khẩu hình (Khớp khẩu hình &amp; sắc thái)
                    </option>
                    <option value="THUAN_NHAC_NHIP_DIEU">
                      Thuần nhạc / Giai điệu (Giữ nhạc gốc &amp; Sub động từng từ)
                    </option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <AudioOutputModeControl
                    syncMode={syncMode}
                    audioMode={audioMode}
                    disabled={statusText === 'DANG_XU_LY' || statusText === 'DANG_CHO_HANG_DOI'}
                    onChange={setAudioMode}
                    targetLang={targetLang}
                    onTargetLangChange={setTargetLang}
                    dubbingConfig={dubbingConfig}
                    onDubbingConfigChange={setDubbingConfig}
                    projectTitle={videoDetail?.tieu_de_video || 'Dự án mới'}
                  />
                </div>
              </div>

              {/* Kết quả kiểm tra tự động Bước 1 */}
              <div className="glass-panel-soft rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="space-y-1">
                  <span className="text-zinc-400 block">Ngôn ngữ gốc đang nói:</span>
                  <span className="font-semibold text-white inline-flex items-center gap-1.5">
                    <Globe2 className="w-3.5 h-3.5 text-violet-400" />
                    {detectedSourceLang === 'auto'
                      ? 'Sẽ nhận diện ở Bước 1'
                      : formatLanguage(detectedSourceLang)}
                  </span>
                </div>

                <div className="space-y-1">
                  <span className="text-zinc-400 block">Kiểm tra phụ đề gốc:</span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium ${getBadgeClasses(
                      hasOriginalSub === null ? 'zinc' : subMeta.tone
                    )}`}
                  >
                    <Subtitles className="w-3 h-3" />
                    {hasOriginalSub === null ? 'Chờ kiểm tra Bước 1' : subMeta.label}
                  </span>
                </div>

                <div className="space-y-1">
                  <span className="text-zinc-400 block">Chế độ đồng bộ:</span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium ${getBadgeClasses(
                      syncMeta.tone
                    )}`}
                  >
                    {syncMeta.label}
                  </span>
                </div>

                {/* Hiển thị số Token AI thực tế đang sử dụng cho video này */}
                <div className="sm:col-span-3 pt-2 mt-1 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-2 text-zinc-300">
                    <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="text-zinc-400">Token AI đã dùng cho video này:</span>
                    <strong className="text-amber-300 font-semibold tabular-nums">
                      {tokenUsage
                        ? `${tokenUsage.totalTokens.toLocaleString('vi-VN')} token`
                        : statusText === 'DANG_XU_LY'
                        ? '0 token (AI nội bộ)'
                        : 'Chờ chạy'}
                    </strong>
                    {tokenUsage && tokenUsage.apiCalls > 0 && (
                      <span className="text-[11px] text-zinc-400 tabular-nums">
                        (In: {tokenUsage.promptTokens.toLocaleString('vi-VN')} • Out:{' '}
                        {tokenUsage.outputTokens.toLocaleString('vi-VN')} • {tokenUsage.apiCalls} lượt gọi)
                      </span>
                    )}
                  </div>
                  {queueInfo && queueInfo.length > 1 && statusText === 'DANG_CHO_HANG_DOI' && (
                    <span className="px-2.5 py-0.5 rounded-full bg-violet-500/20 border border-violet-400/35 text-violet-200 text-[11px] font-medium">
                      Hàng đợi thư mục: vị trí #{queueInfo.position}/{queueInfo.length}
                    </span>
                  )}
                </div>
              </div>

              {/* Thanh Quota & Nút Bắt đầu xử lý */}
              <div className="flex flex-wrap items-center justify-between gap-4 glass-panel-soft rounded-2xl p-4">
                <div className="flex flex-wrap items-center gap-5 text-sm">
                  <div>
                    <span className="text-zinc-400">Thời lượng cần:</span>{' '}
                    <strong className="text-white font-semibold">
                      {requiredMinutes} phút
                    </strong>
                  </div>
                  <div>
                    <span className="text-zinc-400">Số dư hiện có:</span>{' '}
                    <strong className="text-emerald-400 font-semibold">
                      {user?.so_phut_con_lai ?? 0} phút
                    </strong>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${getBadgeClasses(
                      statusMeta.tone
                    )}`}
                  >
                    {statusMeta.label}
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={
                    dispatching ||
                    statusText === 'DANG_XU_LY' ||
                    statusText === 'DANG_CHO_HANG_DOI' ||
                    !videoId ||
                    sourceUnavailable
                  }
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-gradient-to-r from-violet-600 via-violet-500 to-indigo-500 hover:brightness-110 text-white text-sm font-semibold shadow-[0_8px_24px_-6px_rgba(124,58,237,0.75)] disabled:opacity-50 transition-all"
                >
                  {statusText === 'DANG_XU_LY' || statusText === 'DANG_CHO_HANG_DOI' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Play className="w-4 h-4 fill-white" />
                  )}
                  <span>
                    {statusText === 'DANG_XU_LY' || statusText === 'DANG_CHO_HANG_DOI'
                      ? `Đang xử lý (${overallPercent}%)...`
                      : 'Bắt đầu xử lý'}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Thanh tổng tiến độ */}
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between gap-4 text-sm">
              <span className="font-medium text-zinc-200 inline-flex items-center gap-2.5">
                {statusText === 'DANG_XU_LY' && <AudioWaveform active className="h-4" />}
                <span>{stageMessage}</span>
              </span>
              <span className="font-semibold text-violet-300 shrink-0">
                Tổng tiến độ: {overallPercent}%
              </span>
            </div>
            <div className="w-full h-2.5 bg-white/[0.06] border border-white/10 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-300 rounded-full ${
                  statusText === 'HOAN_TAT'
                    ? 'bg-gradient-to-r from-emerald-400 to-teal-400'
                    : 'bg-gradient-to-r from-violet-500 via-cyan-400 to-emerald-400'
                }`}
                style={{ width: `${overallPercent}%` }}
              />
            </div>
          </div>

          {/* 5 bước xử lý nằm cùng trên 1 hàng ngang duy nhất - hiển thị rõ đang làm gì & làm được bao nhiêu */}
          <div className="overflow-x-auto pb-1">
            <div className="grid grid-cols-5 gap-3.5 min-w-[1040px]">
              {PIPELINE_STEPS.map((step, idx) => {
                const { state, stepPercent } = getStepVisualState(
                  idx,
                  step.key,
                  step.range
                );
                const actMeta = stepDetails[step.key];
                const cleanActivityMsg = actMeta?.message
                  ? actMeta.message.replace(/^Bước\s*\d+\/5:\s*/i, '').replace(/^Hoàn tất Bước\s*\d+:\s*/i, '')
                  : '';

                return (
                  <div
                    key={step.key}
                    className={`rounded-2xl p-4 border backdrop-blur-md transition-all duration-300 flex flex-col justify-between space-y-3 ${
                      state === 'DONE'
                        ? 'bg-emerald-950/25 border-emerald-400/40 shadow-[0_12px_30px_-14px_rgba(16,185,129,0.35)]'
                        : state === 'RUNNING'
                        ? 'bg-violet-950/45 border-violet-400/80 ring-2 ring-violet-400/35 shadow-[0_14px_38px_-14px_rgba(139,92,246,0.65)]'
                        : 'bg-white/[0.025] border-white/[0.08] opacity-75'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {state === 'DONE' ? (
                          <div className="w-6 h-6 rounded-full bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center shrink-0">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                          </div>
                        ) : state === 'RUNNING' ? (
                          <div className="w-6 h-6 rounded-full bg-violet-500/25 border border-violet-300 flex items-center justify-center shrink-0">
                            <Loader2 className="w-3.5 h-3.5 text-violet-200 animate-spin" />
                          </div>
                        ) : (
                          <div className="w-6 h-6 rounded-full bg-zinc-800/80 border border-zinc-700 flex items-center justify-center shrink-0">
                            <Clock className="w-3 h-3 text-zinc-400" />
                          </div>
                        )}
                        <span className="text-xs font-semibold text-white truncate">
                          {step.title}
                        </span>
                      </div>

                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                          state === 'DONE'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : state === 'RUNNING'
                            ? 'bg-violet-500/30 text-violet-100'
                            : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {stepPercent}%
                      </span>
                    </div>

                    {/* Hộp hiển thị chi tiết công việc thực tế đang chạy & số lượng đã làm được */}
                    <div
                      className={`rounded-xl p-2.5 text-[11px] leading-relaxed border min-h-[68px] flex flex-col justify-between ${
                        state === 'RUNNING'
                          ? 'bg-violet-950/60 border-violet-400/40 text-violet-100'
                          : state === 'DONE'
                          ? 'bg-emerald-950/35 border-emerald-500/25 text-emerald-100/90'
                          : 'bg-black/25 border-white/[0.05] text-zinc-400'
                      }`}
                    >
                      <p className="line-clamp-3 font-medium">
                        {cleanActivityMsg || step.subtitle}
                      </p>

                      {actMeta?.doneCount !== undefined && actMeta?.totalCount ? (
                        <div className="mt-1.5 pt-1.5 border-t border-white/10 flex items-center justify-between text-[10px] font-mono">
                          <span className="text-cyan-300 font-semibold">
                            Đã xử lý: {actMeta.doneCount}/{actMeta.totalCount} {actMeta.unitLabel || 'mục'}
                          </span>
                          {actMeta.updatedAt && (
                            <span className="text-zinc-400">{actMeta.updatedAt}</span>
                          )}
                        </div>
                      ) : actMeta?.updatedAt ? (
                        <div className="mt-1.5 pt-1 border-t border-white/10 flex items-center justify-between text-[10px] text-zinc-400">
                          <span>{state === 'DONE' ? 'Thời gian thực thi' : 'Cập nhật lúc'}</span>
                          <span className="font-mono text-zinc-300">{actMeta.updatedAt}</span>
                        </div>
                      ) : null}
                    </div>

                    <div className="w-full h-1.5 bg-black/50 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          state === 'DONE'
                            ? 'bg-emerald-400'
                            : state === 'RUNNING'
                            ? 'bg-gradient-to-r from-violet-400 to-cyan-300'
                            : 'bg-zinc-700'
                        }`}
                        style={{ width: `${stepPercent}%` }}
                      />
                    </div>

                    <div className="text-xs font-medium flex items-center justify-between gap-1">
                      {state === 'DONE' ? (
                        <span className="text-emerald-400">✓ Đã hoàn tất 100%</span>
                      ) : state === 'RUNNING' ? (
                        <span className="text-violet-200 flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping" />
                          <span>Đang thực thi ({stepPercent}%)...</span>
                        </span>
                      ) : (
                        <span className="text-zinc-500">Đang chờ lượt...</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Bảng Nhật ký xử lý (Log) thời gian thực kiểu SubAI — thấy rõ từng giây hệ thống đang làm gì, không lo bị treo */}
          <div className="rounded-2xl border border-white/[0.1] bg-[#070911]/95 overflow-hidden shadow-inner">
            <div className="px-4 py-2.5 bg-white/[0.03] border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-cyan-400" />
                <span className="text-xs font-bold text-white tracking-wide">
                  Nhật ký xử lý trực tiếp (Real-time Activity Log)
                </span>
                {statusText === 'DANG_XU_LY' && (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[10px] font-semibold text-emerald-300">
                    <Activity className="w-3 h-3 animate-pulse" />
                    <span>Đang chạy ổn định • không treo</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3 flex-1 max-w-xs">
                <div className="w-full h-2 bg-white/[0.07] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-cyan-400 via-violet-400 to-emerald-400 transition-all duration-300"
                    style={{ width: `${overallPercent}%` }}
                  />
                </div>
                <span className="text-xs font-mono font-bold text-cyan-300 shrink-0">
                  {overallPercent}%
                </span>
              </div>
            </div>

            <div
              ref={logScrollRef}
              className="p-3.5 max-h-48 overflow-y-auto font-mono text-xs space-y-1.5 bg-[#05060b]"
            >
              {liveLogs.length > 0 ? (
                liveLogs.map((lg, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-2.5 text-zinc-300 leading-relaxed hover:bg-white/[0.02] px-1.5 py-0.5 rounded"
                  >
                    <span className="text-zinc-500 shrink-0">[{lg.time}]</span>
                    <span className="text-cyan-400 font-semibold shrink-0">
                      [Bước {lg.stageNumber}/5 • {lg.percent}%]
                    </span>
                    <span className="text-zinc-200 break-words flex-1">{lg.message}</span>
                    {lg.doneCount !== undefined && lg.totalCount ? (
                      <span className="text-emerald-300 font-semibold shrink-0 bg-emerald-500/10 border border-emerald-500/25 px-1.5 rounded text-[11px]">
                        {lg.doneCount}/{lg.totalCount} {lg.unitLabel || ''}
                      </span>
                    ) : null}
                  </div>
                ))
              ) : (
                <div className="text-zinc-500 py-2">
                  [{new Date().toLocaleTimeString('vi-VN', { hour12: false })}] Hệ thống đã sẵn sàng. Khi bấm &quot;Bắt đầu xử lý&quot;, từng câu thoại được tách, dịch, tạo giọng và ghép video sẽ hiện chi tiết từng dòng tại đây.
                </div>
              )}
            </div>
          </div>

          {/* Hiển thị trực tiếp Âm thanh & Phụ đề bóc tách / phiên dịch ngay khi Bước 2 & Bước 3 hoàn thành */}
          {(extractedVocalUrl || extractedBgmUrl || liveSegments.length > 0) && (
            <div className="pt-3 border-t border-white/[0.08] space-y-4">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-emerald-400" />
                <span>Dữ liệu Âm thanh & Phụ đề vừa bóc tách / phiên dịch trực tiếp</span>
              </h3>

              {(extractedVocalUrl || extractedBgmUrl || dubbedVoiceUrl) && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  {extractedVocalUrl && (
                    <div className="glass-panel-soft rounded-2xl p-3.5 space-y-2">
                      <span className="text-xs font-medium text-zinc-300 block">
                        Giọng gốc đã bóc tách (Bước 2)
                      </span>
                      <audio controls preload="metadata" src={extractedVocalUrl} className="w-full h-8" />
                    </div>
                  )}
                  {extractedBgmUrl && (
                    <div className="glass-panel-soft rounded-2xl p-3.5 space-y-2">
                      <span className="text-xs font-medium text-zinc-300 block">
                        Nhạc nền Stereo BGM giữ nhịp (Bước 2)
                      </span>
                      <audio controls preload="metadata" src={extractedBgmUrl} className="w-full h-8" />
                    </div>
                  )}
                  {dubbedVoiceUrl && (
                    <div className="glass-panel-soft rounded-2xl p-3.5 space-y-2">
                      <span className="text-xs font-medium text-emerald-300 block">
                        Giọng chuyển ngữ mới (Bước 4)
                      </span>
                      <audio controls preload="metadata" src={dubbedVoiceUrl} className="w-full h-8" />
                    </div>
                  )}
                </div>
              )}

              {liveSegments.length > 0 && (
                <div className="glass-panel-soft rounded-2xl p-3.5 max-h-48 overflow-y-auto space-y-2">
                  {liveSegments.map((seg, i) => (
                    <div
                      key={i}
                      className="grid grid-cols-1 md:grid-cols-12 gap-2 text-xs py-1.5 border-b border-[#181c2c] last:border-0"
                    >
                      <span className="md:col-span-2 font-mono text-violet-300">
                        {seg.start}s → {seg.end}s
                      </span>
                      <span className="md:col-span-5 text-zinc-300">{seg.sourceText}</span>
                      <span className="md:col-span-5 text-emerald-300 font-medium">
                        {seg.translatedText || 'Đang phiên dịch...'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </form>

        {showInsufficientQuotaModal && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
            <div className="glass-surface border border-amber-400/40 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-[0_24px_80px_-20px_rgba(0,0,0,0.9)]">
              <div className="flex items-center gap-3 text-amber-400">
                <AlertTriangle className="w-6 h-6 shrink-0" />
                <h3 className="text-lg font-bold text-white">
                  Không đủ thời lượng khả dụng
                </h3>
              </div>
              <p className="text-sm text-zinc-300 leading-relaxed">
                Dự án video này cần <strong>{requiredMinutes} phút</strong> xử lý, nhưng tài khoản của bạn hiện còn{' '}
                <strong className="text-amber-300">
                  {user?.so_phut_con_lai ?? 0} phút
                </strong>
                . Vui lòng nạp thêm thời lượng để tiếp tục.
              </p>
              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowInsufficientQuotaModal(false)}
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
      </div>
    </StudioLayout>
  );
}

export default function PipelineProgressPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#06070d]" />}>
      <PipelineProgressContent />
    </Suspense>
  );
}
