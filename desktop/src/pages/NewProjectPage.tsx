import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Col,
  Descriptions,
  Form,
  Input,
  Progress,
  Radio,
  Result,
  Row,
  Select,
  Space,
  Steps,
  Switch,
  Tag,
  Typography,
} from 'antd';
import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  CloudUploadOutlined,
  CodeOutlined,
  FolderAddOutlined,
  FolderOpenOutlined,
  LinkOutlined,
  LoadingOutlined,
  PlayCircleOutlined,
  SoundOutlined,
  StopOutlined,
  VideoCameraOutlined,
  WalletOutlined,
} from '@ant-design/icons';
import { apiClient, API_BASE_URL } from '@/lib/api';
import { useAuthStore } from '@/store/useAuthStore';
import { TikTokPublishModal } from '@/components/tiktok/TikTokPublishModal';
import { ZorenVideoPlayer } from '@/components/video/ZorenVideoPlayer';
import { BatchFolderPage } from '@/pages/BatchFolderPage';
import type {
  ProcessProgressPayload,
  SelectedVideoFile,
} from '@/types/electron';

const { Title, Text } = Typography;

const LANG_OPTIONS = [
  { value: 'auto', label: 'Tự động nhận diện' },
  { value: 'vi', label: 'Tiếng Việt' },
  { value: 'en', label: 'Tiếng Anh (English)' },
  { value: 'ja', label: 'Tiếng Nhật (日本語)' },
  { value: 'ko', label: 'Tiếng Hàn (한국어)' },
  { value: 'zh', label: 'Tiếng Trung (中文)' },
];

const TARGET_LANG_OPTIONS = LANG_OPTIONS.filter((o) => o.value !== 'auto');

const PIPELINE_STAGES = [
  'Khởi tạo & Trích xuất âm thanh từ video gốc',
  'Nhận diện lời thoại & khớp mốc thời gian',
  'Dịch thuật ngữ cảnh đa ngôn ngữ bằng AI',
  'Tạo phụ đề & Xuất video thành phẩm trên máy',
  'Quyết toán số dư & Lưu dự án',
];

type SubStepStatus = 'pending' | 'running' | 'done' | 'error';

interface SubStepItem {
  id: string;
  stageIndex: number;
  label: string;
  status: SubStepStatus;
  detail?: string;
  percent?: number;
}

interface ActivityLogItem {
  id: string;
  time: string;
  level: 'info' | 'success' | 'error';
  text: string;
}

function createInitialSubSteps(): SubStepItem[] {
  return [
    { id: '1.1', stageIndex: 0, label: 'Kiểm tra số dư & cấp mã phiên xử lý từ máy chủ', status: 'pending' },
    { id: '1.2', stageIndex: 0, label: 'Tách luồng âm thanh 16kHz Mono bằng FFmpeg cục bộ', status: 'pending' },
    { id: '1.3', stageIndex: 0, label: 'Đóng gói dữ liệu âm thanh nén', status: 'pending' },
    { id: '2.1', stageIndex: 1, label: 'Gửi gói âm thanh lên ZOREN AI Gateway', status: 'pending' },
    { id: '2.2', stageIndex: 1, label: 'Nhận diện lời thoại & bóc tách mốc thời gian (Whisper ASR)', status: 'pending' },
    { id: '3.1', stageIndex: 2, label: 'Dịch lời thoại tự nhiên theo ngữ cảnh sang ngôn ngữ đích', status: 'pending' },
    { id: '3.2', stageIndex: 2, label: 'Đồng bộ mốc thời gian & trả về danh sách câu phụ đề', status: 'pending' },
    { id: '4.1', stageIndex: 3, label: 'Ghi tệp phụ đề chuẩn .SRT vào thư mục đích', status: 'pending' },
    { id: '4.2', stageIndex: 3, label: 'Tổng hợp giọng lồng tiếng AI qua Cloud Neural API (65% giọng Việt / 35% âm gốc)', status: 'pending' },
    { id: '4.3', stageIndex: 3, label: 'Hòa trộn âm thanh & ghép phụ đề lên video MP4 (H.264)', status: 'pending' },
    { id: '5.1', stageIndex: 4, label: 'Quyết toán số dư phút chính thức trên máy chủ', status: 'pending' },
    { id: '5.2', stageIndex: 4, label: 'Đồng bộ số dư mới & lưu dự án vào thư viện máy', status: 'pending' },
  ];
}

function formatDurationClock(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function estimateProcessingTimeText(
  durationSec: number,
  audioMode: 'dubbing' | 'subtitle_only' = 'dubbing'
): string {
  const sec = Math.max(15, Number(durationSec || 60));
  // Dựa trên thực nghiệm RTF thực tế (~0.16–0.26 cho lồng tiếng, ~0.09–0.15 cho phụ đề)
  const minSec =
    audioMode === 'dubbing'
      ? Math.max(25, Math.round(sec * 0.16 + 18))
      : Math.max(15, Math.round(sec * 0.09 + 12));
  const maxSec =
    audioMode === 'dubbing'
      ? Math.max(minSec + 20, Math.round(sec * 0.26 + 30))
      : Math.max(minSec + 15, Math.round(sec * 0.15 + 22));

  if (maxSec < 60) {
    return `~${minSec} – ${maxSec} giây`;
  }
  const minMin = Math.max(1, Math.floor(minSec / 60));
  const maxMin = Math.max(minMin + 1, Math.ceil(maxSec / 60));
  return `~${minMin} – ${maxMin} phút`;
}

function nowTimeString(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

export const NewProjectPage: React.FC<{
  onNavigate: (tab: string) => void;
  onJobStateChange?: (state: {
    active: boolean;
    label: string;
    percent: number;
  }) => void;
}> = ({ onNavigate, onJobStateChange }) => {
  const { message, modal, notification } = AntdApp.useApp();
  const { user, token, defaultExportDir, setDefaultExportDir, addLocalProject, refreshProfile } =
    useAuthStore();

  const [inputMode, setInputMode] = useState<'single' | 'url' | 'folder'>('single');
  const [videoUrlInput, setVideoUrlInput] = useState('');
  const [downloadingUrl, setDownloadingUrl] = useState(false);
  const [urlDownloadProgress, setUrlDownloadProgress] = useState<{
    percent: number;
    message: string;
  }>({ percent: 0, message: '' });
  const [urlError, setUrlError] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [selectedFile, setSelectedFile] = useState<SelectedVideoFile | null>(
    null
  );
  const [durationSec, setDurationSec] = useState<number>(60);
  const [estimatedMinutes, setEstimatedMinutes] = useState<number>(1);
  const [projectTitle, setProjectTitle] = useState('');
  const [sourceLang, setSourceLang] = useState('auto');
  const [targetLang, setTargetLang] = useState('vi');
  const [voiceGender, setVoiceGender] = useState<'auto' | 'female' | 'male'>('auto');
  const [audioMode, setAudioMode] = useState<'dubbing' | 'subtitle_only'>(
    'dubbing'
  );
  const [resolution, setResolution] = useState<'original' | '720p' | '1080p' | '4k'>(
    'original'
  );
  const [burnSubtitles, setBurnSubtitles] = useState(true);
  const [hideOriginalSub, setHideOriginalSub] = useState(true);
  const [exportDir, setExportDir] = useState(defaultExportDir);

  // Tiến trình bước 3 (theo dõi trực tiếp từng bước nhỏ + telemetry FFmpeg)
  const [progress, setProgress] = useState(0);
  const [stageIndex, setStageIndex] = useState(0);
  const [running, setRunning] = useState(false);
  const [processError, setProcessError] = useState<string | null>(null);
  const [outputFilePath, setOutputFilePath] = useState<string>('');
  const [translatedSample, setTranslatedSample] = useState<string>('');
  const [tiktokModalOpen, setTiktokModalOpen] = useState(false);
  const [subSteps, setSubSteps] = useState<SubStepItem[]>(createInitialSubSteps);
  const [liveTelemetry, setLiveTelemetry] = useState<ProcessProgressPayload | null>(null);
  const [activityLogs, setActivityLogs] = useState<ActivityLogItem[]>([]);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [etaSec, setEtaSec] = useState<number | null>(null);
  const [totalEstimatedSec, setTotalEstimatedSec] = useState<number | null>(null);
  const ttsStartMsRef = useRef<number | null>(null);
  const activeDurationSecRef = useRef<number>(60);
  const activeAudioModeRef = useRef<'dubbing' | 'subtitle_only'>('dubbing');
  const [liveTranslatedPreview, setLiveTranslatedPreview] = useState<
    Array<{ original: string; translated: string }>
  >([]);
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState<number>(Date.now());
  const [currentActionText, setCurrentActionText] = useState('');
  const lastLogEmitRef = useRef<number>(0);
  const logContainerRef = useRef<HTMLDivElement | null>(null);
  const processingLockRef = useRef<boolean>(false);
  const cancelRequestedRef = useRef<boolean>(false);
  const activeAbortControllerRef = useRef<AbortController | null>(null);
  const activeJobRef = useRef<{
    jobToken: string;
    minutesReserved: number;
    apiRatio: number;
  } | null>(null);

  const pushLog = useCallback((text: string, level: 'info' | 'success' | 'error' = 'info') => {
    setLastHeartbeatAt(Date.now());
    setActivityLogs((prev) => [
      ...prev.slice(-80),
      {
        id: `${Date.now()}_${Math.random().toString(16).slice(2)}`,
        time: nowTimeString(),
        level,
        text,
      },
    ]);
  }, []);

  const updateSubStep = useCallback(
    (id: string, patch: Partial<SubStepItem>) => {
      setLastHeartbeatAt(Date.now());
      setSubSteps((prev) =>
        prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
      );
    },
    []
  );

  // Tự cuộn khung nhật ký xuống dòng mới nhất
  useEffect(() => {
    if (logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [activityLogs]);

  // Đồng hồ đếm thời gian thực + đếm ngược ETA mỗi giây khi đang chạy
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
      setEtaSec((prev) => (prev !== null && prev > 1 ? prev - 1 : prev));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  // Lắng nghe tiến độ FFmpeg trực tiếp từ Electron Main Process
  useEffect(() => {
    if (!window.zorenDesktop?.onProcessProgress) return;
    const unsub = window.zorenDesktop.onProcessProgress((payload) => {
      setLiveTelemetry(payload);
      setLastHeartbeatAt(Date.now());
      setCurrentActionText(payload.message);

      // Tính tổng thời gian ĐẾM NGƯỢC CÒN LẠI ĐẾN KHI XONG TOÀN BỘ VIDEO (bao gồm cả các bước kế tiếp)
      const vidDur = Math.max(10, activeDurationSecRef.current || 60);
      const isDub = activeAudioModeRef.current === 'dubbing';
      const estRenderTail = Math.max(5, Math.round(vidDur * 0.08) + 3);
      const estTtsTail = isDub ? Math.max(10, Math.round(vidDur * 0.14) + 5) : 0;
      const estTranslateTail = Math.max(6, Math.round(vidDur * 0.04) + 4);

      if (payload.phase === 'extract-audio') {
        const speedMatch = String(payload.speed || '').match(/([\d.]+)/);
        const speedNum = speedMatch ? parseFloat(speedMatch[1]) : 0;
        const remainExtract =
          speedNum > 0.05
            ? Math.max(0, ((payload.totalDurationSec || vidDur) - (payload.currentTimeSec || 0)) / speedNum)
            : 4;
        setEtaSec(Math.max(1, Math.round(remainExtract + estTranslateTail + estTtsTail + estRenderTail)));
      } else if (payload.phase === 'tts-dubbing' && payload.totalDurationSec > 0) {
        if (!ttsStartMsRef.current) ttsStartMsRef.current = Date.now();
        const doneLines = Math.max(0, payload.currentTimeSec || 0);
        const remainLines = Math.max(0, payload.totalDurationSec - doneLines);
        const elapsedTtsSec = Math.max(1, (Date.now() - ttsStartMsRef.current) / 1000);
        const secPerLine = doneLines >= 4 ? elapsedTtsSec / doneLines : 0.45;
        const remainTts = remainLines * secPerLine;
        setEtaSec(Math.max(1, Math.round(remainTts + estRenderTail)));
      } else if (payload.phase === 'render-video') {
        const speedMatch = String(payload.speed || '').match(/([\d.]+)/);
        const speedNum = speedMatch ? parseFloat(speedMatch[1]) : 0;
        const remainVideo = Math.max(0, (payload.totalDurationSec || vidDur) - (payload.currentTimeSec || 0));
        if (speedNum > 0.05 && remainVideo > 0) {
          setEtaSec(Math.max(1, Math.round(remainVideo / speedNum) + 2));
        }
      }

      if (payload.phase === 'extract-audio') {
        // Chiếm dải 8% -> 28% trên thanh tổng
        const overall = Math.min(28, Math.round(8 + (payload.percent / 100) * 20));
        setProgress(overall);
        updateSubStep('1.2', {
          status: payload.percent >= 100 ? 'done' : 'running',
          percent: payload.percent,
          detail: payload.message,
        });
      } else if (payload.phase === 'tts-dubbing') {
        // Chiếm dải 60% -> 76% trên thanh tổng
        const overall = Math.min(76, Math.round(60 + (payload.percent / 100) * 16));
        setProgress(overall);
        updateSubStep('4.2', {
          status: payload.percent >= 100 ? 'done' : 'running',
          percent: payload.percent,
          detail: payload.message,
        });
      } else if (payload.phase === 'render-video') {
        // Chiếm dải 76% -> 94% trên thanh tổng
        const overall = Math.min(94, Math.round(76 + (payload.percent / 100) * 18));
        setProgress(overall);
        updateSubStep('4.3', {
          status: payload.percent >= 100 ? 'done' : 'running',
          percent: payload.percent,
          detail: payload.message,
        });
      }

      const now = Date.now();
      if (payload.percent >= 100 || now - lastLogEmitRef.current >= 2500) {
        lastLogEmitRef.current = now;
        pushLog(payload.message, payload.percent >= 100 ? 'success' : 'info');
      }
    });
    return unsub;
  }, [pushLog, updateSubStep]);

  const remainingMinutes = user?.so_phut_con_lai ?? 0;
  const hasEnoughMinutes = remainingMinutes >= estimatedMinutes;

  useEffect(() => {
    if (!window.zorenDesktop?.onUrlDownloadProgress) return;
    return window.zorenDesktop.onUrlDownloadProgress((payload) => {
      setUrlDownloadProgress({
        percent: Math.min(100, Math.max(0, Number(payload.percent || 0))),
        message: payload.message || 'Đang tải video về máy...',
      });
    });
  }, []);

  useEffect(() => {
    if (!onJobStateChange) return;
    if (downloadingUrl) {
      onJobStateChange({
        active: true,
        label: urlDownloadProgress.message || 'Đang tải video từ đường link...',
        percent: Math.max(5, urlDownloadProgress.percent),
      });
    } else if (running) {
      onJobStateChange({
        active: true,
        label: projectTitle
          ? `Đang xử lý: ${projectTitle.slice(0, 28)}`
          : 'Đang xử lý video AI...',
        percent: progress,
      });
    } else {
      onJobStateChange({ active: false, label: '', percent: 0 });
    }
  }, [
    onJobStateChange,
    downloadingUrl,
    urlDownloadProgress.percent,
    urlDownloadProgress.message,
    running,
    projectTitle,
    progress,
  ]);

  const formattedFileSize = useMemo(() => {
    if (!selectedFile) return '';
    const mb = selectedFile.sizeBytes / (1024 * 1024);
    return `${mb.toFixed(1)} MB`;
  }, [selectedFile]);

  const handlePickVideo = async () => {
    if (window.zorenDesktop) {
      const picked = await window.zorenDesktop.selectVideoFile();
      if (picked) {
        setSelectedFile(picked);
        const cleanTitle = picked.name.replace(/\.[^.]+$/, '');
        setProjectTitle(cleanTitle);
        try {
          const probed = await window.zorenDesktop.probeVideo(picked.path);
          const sec = Math.max(1, probed.durationSec);
          setDurationSec(sec);
          setEstimatedMinutes(Math.max(1, Math.ceil(sec / 60)));
        } catch {
          const estMin = Math.max(1, Math.round(picked.sizeBytes / (12 * 1024 * 1024)));
          setDurationSec(estMin * 60);
          setEstimatedMinutes(estMin);
        }
      }
    } else {
      setSelectedFile({
        path: 'C:\\Videos\\demo-video.mp4',
        name: 'demo-video.mp4',
        sizeBytes: 18 * 1024 * 1024,
      });
      setProjectTitle('demo-video');
      setDurationSec(120);
      setEstimatedMinutes(2);
    }
  };

  const handleDownloadFromUrl = async () => {
    const raw = videoUrlInput.trim();
    if (!raw) {
      message.warning('Vui lòng dán đường link video (Douyin, TikTok, YouTube hoặc link MP4).');
      return;
    }
    if (!window.zorenDesktop?.downloadVideoFromUrl) {
      message.error('Tính năng tải video từ URL chỉ hỗ trợ trên ứng dụng ZOREN Studio Desktop.');
      return;
    }

    setDownloadingUrl(true);
    setUrlDownloadProgress({ percent: 5, message: 'Đang phân tích đường link...' });
    setUrlError(null);
    try {
      const downloaded = await window.zorenDesktop.downloadVideoFromUrl(raw);
      setSelectedFile({
        path: downloaded.path,
        name: downloaded.name,
        sizeBytes: downloaded.sizeBytes,
      });
      setProjectTitle(downloaded.title || downloaded.name.replace(/\.[^.]+$/, ''));
      const sec = Math.max(1, downloaded.durationSec || 60);
      setDurationSec(sec);
      setEstimatedMinutes(Math.max(1, Math.ceil(sec / 60)));
      const estTime = estimateProcessingTimeText(sec, audioMode);
      notification.success({
        message: 'Tải video từ đường link thành công!',
        description: `Thời lượng video: ${formatDurationClock(sec)} • Dự kiến thời gian xử lý AI: ${estTime}.`,
        duration: 6,
      });
      setStep(1);
    } catch (err: any) {
      const rawMsg = err?.message || 'Không thể tải video từ đường link này.';
      const cleanMsg = rawMsg.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '');
      setUrlError(cleanMsg);
      modal.error({
        title: 'Không thể tải video từ đường link này',
        content: (
          <div className="space-y-2 text-slate-300">
            <p>{cleanMsg}</p>
            <p className="text-xs text-slate-400">
              Gợi ý: Hãy kiểm tra video có đang ở chế độ công khai hay không, hoặc tải tệp .MP4 về máy tính rồi chọn mục <strong>Video từ máy tính</strong>.
            </p>
          </div>
        ),
        okText: 'Đã hiểu',
      });
    } finally {
      setDownloadingUrl(false);
    }
  };

  const handlePickExportDir = async () => {
    if (window.zorenDesktop) {
      const dir = await window.zorenDesktop.selectExportDir();
      if (dir) {
        setExportDir(dir);
        setDefaultExportDir(dir);
      }
    }
  };

  const handleStartProcessing = async () => {
    if (processingLockRef.current) return;
    if (!selectedFile) {
      message.warning('Vui lòng chọn video trước khi tiếp tục.');
      return;
    }
    if (!hasEnoughMinutes) {
      message.error('Số dư phút không đủ. Vui lòng nạp thêm phút để tiếp tục.');
      return;
    }
    if (!window.zorenDesktop) {
      message.error('Vui lòng chạy trực tiếp trên ứng dụng ZOREN Studio Desktop để xuất video.');
      return;
    }

    processingLockRef.current = true;
    cancelRequestedRef.current = false;
    const abortCtrl = new AbortController();
    activeAbortControllerRef.current = abortCtrl;
    activeJobRef.current = null;
    setProcessError(null);
    setSubSteps(createInitialSubSteps());
    setActivityLogs([]);
    setLiveTelemetry(null);
    setElapsedSec(0);
    ttsStartMsRef.current = null;
    activeDurationSecRef.current = durationSec;
    activeAudioModeRef.current = audioMode;
    const initTotalEta =
      audioMode === 'dubbing'
        ? Math.max(20, Math.round(durationSec * 0.24) + 12)
        : Math.max(12, Math.round(durationSec * 0.10) + 8);
    setTotalEstimatedSec(initTotalEta);
    setEtaSec(initTotalEta);
    setLastHeartbeatAt(Date.now());
    setStep(2);
    setRunning(true);
    setStageIndex(0);
    setProgress(3);

    try {
      // ===== BƯỚC 1: KHỞI TẠO & TRÍCH XUẤT ÂM THANH =====
      setCurrentActionText(`Đang khởi tạo phiên xử lý (Dự kiến hoàn tất trong ~${formatDurationClock(initTotalEta)})...`);
      updateSubStep('1.1', { status: 'running', detail: 'Đang kết nối máy chủ ZOREN...' });
      pushLog(
        `Bắt đầu dự án "${projectTitle || selectedFile.name}" (${formatDurationClock(durationSec)} • dự kiến xong trong ~${formatDurationClock(initTotalEta)}).`
      );

      const reserveRes = await apiClient.post('/desktop/jobs/reserve', {
        durationSeconds: durationSec,
        title: projectTitle || selectedFile.name,
        sourceLang,
        targetLang,
      });
      const jobToken: string = reserveRes.data?.data?.jobToken;
      if (!jobToken) {
        throw new Error('Không nhận được mã phiên xử lý từ máy chủ.');
      }
      activeJobRef.current = {
        jobToken,
        minutesReserved: Number(reserveRes.data?.data?.minutesReserved || estimatedMinutes),
        apiRatio: 0, // Chưa gọi AI API -> hủy ở bước tách âm thanh cục bộ = trừ 0 phút!
      };
      updateSubStep('1.1', {
        status: 'done',
        detail: `Đã tạm giữ ${estimatedMinutes} phút (chỉ trừ khi xuất xong)`,
      });
      pushLog(`Đã xác thực số dư & cấp phiên xử lý (${estimatedMinutes} phút).`, 'success');
      setProgress(8);

      // 1.2 Trích xuất âm thanh nén bằng FFmpeg cục bộ (stream % realtime)
      setCurrentActionText('Đang tách âm thanh 16kHz Mono bằng FFmpeg cục bộ...');
      updateSubStep('1.2', { status: 'running', percent: 1, detail: 'Đang khởi chạy FFmpeg...' });
      pushLog('Bắt đầu tách âm thanh nén từ video gốc bằng FFmpeg...');
      const { audioBase64, sizeBytes } = await window.zorenDesktop.extractAudioForAi(
        selectedFile.path,
        durationSec
      );
      updateSubStep('1.2', {
        status: 'done',
        percent: 100,
        detail: 'Đã tách âm thanh hoàn tất',
      });

      const audioSizeKb = Math.max(1, Math.round(sizeBytes / 1024));
      const audioSizeLabel =
        audioSizeKb >= 1024
          ? `${(audioSizeKb / 1024).toFixed(2)} MB`
          : `${audioSizeKb} KB`;
      updateSubStep('1.3', {
        status: 'done',
        detail: `Dung lượng gói âm thanh: ${audioSizeLabel}`,
      });
      pushLog(`Đã đóng gói âm thanh nén (${audioSizeLabel}).`, 'success');
      setProgress(30);

      // ===== BƯỚC 2 & 3: NHẬN DIỆN GIỌNG NÓI + DỊCH NGỮ CẢNH AI =====
      setStageIndex(1);
      setLiveTelemetry(null);
      setCurrentActionText(`Đang tải gói âm thanh (${audioSizeLabel}) lên ZOREN AI Gateway...`);
      updateSubStep('2.1', {
        status: 'running',
        detail: `Đang tải lên ${audioSizeLabel}...`,
      });
      pushLog(`Đang gửi âm thanh (${audioSizeLabel}) lên AI để nhận diện giọng nói (Whisper ASR)...`);

      const aiProgressHint = window.setTimeout(() => {
        updateSubStep('2.1', { status: 'done', detail: `Đã tải lên ${audioSizeLabel}` });
        updateSubStep('2.2', {
          status: 'running',
          detail: 'Whisper ASR đang nhận diện lời thoại & khớp mốc thời gian...',
        });
        setCurrentActionText('AI đang nhận diện lời thoại & tách câu theo mốc thời gian...');
        setProgress(40);
        pushLog('Whisper ASR đang bóc tách lời thoại theo từng giây...');
      }, 1800);

      let asrData: any;
      try {
        if (cancelRequestedRef.current) throw new Error('USER_CANCELLED');
        const asrRes = await apiClient.post(
          '/desktop/ai/transcribe',
          {
            jobToken,
            audioBase64,
            fileName: selectedFile.name,
            sourceLang,
          },
          { timeout: 300000, signal: abortCtrl.signal }
        );
        asrData = asrRes.data?.data;
        if (!asrRes.data?.success || !asrData) {
          throw new Error(asrRes.data?.message || 'Nhận diện lời thoại AI chưa thành công.');
        }
        // Đã hoàn tất Whisper ASR API (~25% khối lượng API)
        if (activeJobRef.current) {
          activeJobRef.current.apiRatio = 0.25;
        }
      } finally {
        window.clearTimeout(aiProgressHint);
      }

      const rawSegments: Array<{ id: number; start: number; end: number; text: string }> =
        Array.isArray(asrData.segments) ? asrData.segments : [];
      const detectedLang = String(asrData.detectedLang || sourceLang).toUpperCase();
      updateSubStep('2.1', { status: 'done', detail: `Đã tải lên ${audioSizeLabel}` });
      updateSubStep('2.2', {
        status: 'done',
        detail: `Nhận diện ngôn ngữ ${detectedLang} (${rawSegments.length} câu thoại)`,
      });

      // Giai đoạn 3: Dịch thuật ngữ cảnh song song 3 cụm cùng lúc (50 câu/cụm) -> nhanh gấp 3x & không timeout
      setStageIndex(2);
      setProgress(48);
      setLiveTranslatedPreview([]);
      const CHUNK_SIZE = 50;
      const TRANSLATE_CONCURRENCY = 3;
      const totalChunks = Math.max(1, Math.ceil(rawSegments.length / CHUNK_SIZE));
      const chunkResults: any[][] = new Array(totalChunks);
      const translateStartMs = Date.now();
      let completedChunks = 0;
      let completedLines = 0;
      let lastProviderUsed = 'AI';

      // Ước tính tổng thời gian còn lại (bao gồm cả bước TTS + Render phía sau)
      const estTtsAfterTrans = audioMode === 'dubbing' ? Math.max(10, Math.round(rawSegments.length * 0.42)) : 0;
      const estRenderAfterTrans = Math.max(5, Math.round(durationSec * 0.08) + 3);
      const initialTranslateEta = Math.max(6, Math.ceil(totalChunks / TRANSLATE_CONCURRENCY) * 10);
      setEtaSec(initialTranslateEta + estTtsAfterTrans + estRenderAfterTrans);

      updateSubStep('3.1', {
        status: 'running',
        percent: 2,
        detail: `Đang dịch song song ${Math.min(TRANSLATE_CONCURRENCY, totalChunks)} cụm đầu tiên (0/${rawSegments.length} câu) — ước tính ~${formatDurationClock(initialTranslateEta)}`,
      });
      setCurrentActionText(
        `AI đang dịch song song ${totalChunks} cụm (${rawSegments.length} câu thoại) sang ${targetLang.toUpperCase()}...`
      );
      pushLog(`Bắt đầu dịch tăng tốc song song ${totalChunks} cụm (${rawSegments.length} câu thoại)...`);

      const translateOneChunk = async (c: number) => {
        if (cancelRequestedRef.current) throw new Error('USER_CANCELLED');
        const chunk = rawSegments.slice(c * CHUNK_SIZE, (c + 1) * CHUNK_SIZE);
        let chunkRes: any = null;
        let lastErr: any = null;
        for (let attempt = 1; attempt <= 3; attempt++) {
          if (cancelRequestedRef.current) throw new Error('USER_CANCELLED');
          try {
            chunkRes = await apiClient.post(
              '/desktop/ai/translate-batch',
              {
                jobToken,
                sourceLang: asrData.detectedLang || sourceLang,
                targetLang,
                segments: chunk,
              },
              { timeout: 120000, signal: abortCtrl.signal }
            );
            if (chunkRes.data?.success && chunkRes.data?.data) {
              lastErr = null;
              break;
            }
            lastErr = new Error(chunkRes.data?.message || 'Dịch cụm câu thoại chưa thành công.');
          } catch (err: any) {
            if (cancelRequestedRef.current || err?.code === 'ERR_CANCELED') {
              throw new Error('USER_CANCELLED');
            }
            lastErr = err;
            if (attempt < 3) {
              pushLog(`Cụm ${c + 1}/${totalChunks} gặp độ trễ mạng, tự động thử lại lần ${attempt + 1}...`);
              await new Promise((r) => setTimeout(r, 1500 * attempt));
            }
          }
        }

        if (lastErr || !chunkRes?.data?.data) {
          throw lastErr || new Error(`Dịch cụm ${c + 1}/${totalChunks} thất bại.`);
        }

        const chunkSegs = Array.isArray(chunkRes.data.data.segments)
          ? chunkRes.data.data.segments
          : [];
        chunkResults[c] = chunkSegs;
        if (chunkRes.data.data.providerUsed) {
          lastProviderUsed = chunkRes.data.data.providerUsed;
        }
        completedChunks += 1;
        completedLines += chunk.length;
        // Cập nhật chính xác tỷ lệ AI API đã tiêu thụ (25% Whisper + tối đa 65% LLM dịch)
        if (activeJobRef.current) {
          activeJobRef.current.apiRatio = Math.min(
            0.9,
            0.25 + 0.65 * (completedChunks / Math.max(1, totalChunks))
          );
        }

        const translatePct = Math.min(100, Math.round((completedChunks / totalChunks) * 100));
        const elapsedTransSec = Math.max(1, (Date.now() - translateStartMs) / 1000);
        const remainingChunks = Math.max(0, totalChunks - completedChunks);
        const estimatedRemainSec =
          remainingChunks > 0
            ? Math.max(2, Math.round((elapsedTransSec / completedChunks) * remainingChunks))
            : 0;
        setEtaSec(Math.max(1, estimatedRemainSec + estTtsAfterTrans + estRenderAfterTrans));

        // Cập nhật 2 câu vừa dịch xong nhất để người dùng thấy trực tiếp AI đang chạy thật
        const freshPreviews = chunkSegs
          .filter((s: any) => s?.translatedText)
          .slice(-2)
          .map((s: any) => ({
            original: String(s?.originalText || s?.text || '').trim(),
            translated: String(s?.translatedText || '').trim(),
          }));
        if (freshPreviews.length > 0) {
          setLiveTranslatedPreview(freshPreviews);
        }

        updateSubStep('3.1', {
          status: 'running',
          percent: translatePct,
          detail: `Đã dịch ${Math.min(completedLines, rawSegments.length)}/${rawSegments.length} câu (${completedChunks}/${totalChunks} cụm)${estimatedRemainSec > 0 ? ` • Còn khoảng ~${formatDurationClock(estimatedRemainSec)}` : ''}`,
        });
        setCurrentActionText(
          `AI đang dịch tăng tốc: xong ${completedChunks}/${totalChunks} cụm (${Math.min(completedLines, rawSegments.length)}/${rawSegments.length} câu)${estimatedRemainSec > 0 ? ` — Còn ~${formatDurationClock(estimatedRemainSec)}` : ''}`
        );
        setProgress(48 + Math.round((completedChunks / totalChunks) * 16));
        pushLog(`Hoàn tất cụm ${c + 1}/${totalChunks} (${translatePct}%)`);
      };

      let nextChunkIdx = 0;
      const workers = Array.from(
        { length: Math.min(TRANSLATE_CONCURRENCY, totalChunks) },
        async () => {
          while (nextChunkIdx < totalChunks) {
            const idx = nextChunkIdx++;
            await translateOneChunk(idx);
          }
        }
      );
      await Promise.all(workers);

      const translatedSegments: any[] = chunkResults.flat();

      const aiData = {
        ...asrData,
        targetLang,
        providerUsed: lastProviderUsed,
        segments: translatedSegments,
      };

      const segmentCount = translatedSegments.length;
      const sampleLines = translatedSegments
        .slice(0, 18)
        .map((s: any) => String(s?.translatedText || '').trim())
        .filter(Boolean)
        .join('\n');
      setTranslatedSample(sampleLines);
      updateSubStep('2.1', { status: 'done', detail: `Đã tải lên ${audioSizeLabel}` });
      updateSubStep('2.2', {
        status: 'done',
        detail: `Nhận diện ngôn ngữ ${detectedLang} (${segmentCount} câu thoại)`,
      });
      setStageIndex(2);
      updateSubStep('3.1', {
        status: 'done',
        detail: `Hoàn tất dịch thuật (${aiData.providerUsed || 'AI Gateway'})`,
      });
      updateSubStep('3.2', {
        status: 'done',
        detail: `Đã đồng bộ ${segmentCount} câu phụ đề khớp mốc thời gian`,
      });
      pushLog(
        `AI hoàn tất nhận diện (${detectedLang}) & dịch ${segmentCount} câu phụ đề sang ${targetLang.toUpperCase()}.`,
        'success'
      );
      setProgress(60);

      // ===== BƯỚC 4: TẠO FILE .SRT & RENDER VIDEO MP4 BẰNG FFMPEG =====
      setStageIndex(3);
      updateSubStep('4.1', {
        status: 'running',
        detail: `Đang tạo tệp phụ đề .SRT (${segmentCount} câu)...`,
      });
      setCurrentActionText('Đang ghi tệp phụ đề .SRT và khởi động FFmpeg mã hóa video MP4...');
      pushLog(
        burnSubtitles
          ? `Đang ghi phụ đề .SRT và gắn phụ đề trực tiếp lên video MP4 bằng FFmpeg (H.264)...`
          : `Đang ghi phụ đề .SRT và sao chép luồng video MP4...`
      );
      updateSubStep('4.1', {
        status: 'done',
        detail: `Đã xuất ${segmentCount} câu vào tệp .SRT`,
      });
      if (audioMode === 'dubbing') {
        updateSubStep('4.2', {
          status: 'running',
          percent: 1,
          detail: `Đang gọi Cloud Neural TTS API (${voiceGender === 'male' ? 'Giọng Nam' : 'Giọng Nữ'})...`,
        });
      } else {
        updateSubStep('4.2', {
          status: 'done',
          detail: 'Bỏ qua (chế độ Chỉ ghép phụ đề)',
        });
      }
      updateSubStep('4.3', {
        status: audioMode === 'dubbing' ? 'pending' : 'running',
        percent: audioMode === 'dubbing' ? undefined : 1,
        detail:
          audioMode === 'dubbing'
            ? 'Chờ hoàn tất giọng lồng tiếng để hòa trộn 65% / 35%...'
            : 'Đang khởi tạo bộ mã hóa video FFmpeg...',
      });
      setProgress(62);

      const rendered = await window.zorenDesktop.renderFinalVideo({
        videoPath: selectedFile.path,
        exportDir,
        projectTitle: projectTitle || selectedFile.name,
        burnSubtitles,
        audioMode,
        voiceGender,
        targetLang,
        resolution,
        durationSec: aiData.actualDurationSec || durationSec,
        apiBaseUrl: API_BASE_URL,
        authToken: token || undefined,
        jobToken,
        segments: aiData.segments || [],
      });
      setOutputFilePath(rendered.outputVideoPath);
      updateSubStep('4.2', { status: 'done', percent: 100 });
      updateSubStep('4.3', {
        status: 'done',
        percent: 100,
        detail: `Đã xuất xong: ${rendered.outputVideoPath}`,
      });
      pushLog(`Xuất video MP4 thành công: ${rendered.outputVideoPath}`, 'success');
      setProgress(95);

      // ===== BƯỚC 5: QUYẾT TOÁN SỐ DƯ & LƯU DỰ ÁN =====
      setStageIndex(4);
      setLiveTelemetry(null);
      setCurrentActionText('Đang quyết toán số dư phút & đồng bộ tài khoản...');
      updateSubStep('5.1', {
        status: 'running',
        detail: `Đang quyết toán ${aiData.actualMinutes || estimatedMinutes} phút...`,
      });
      if (cancelRequestedRef.current) throw new Error('USER_CANCELLED');
      activeJobRef.current = null;
      await apiClient.post('/desktop/jobs/commit', {
        jobToken,
        actualMinutes: aiData.actualMinutes || estimatedMinutes,
        title: projectTitle || selectedFile.name,
        sourceLang: aiData.detectedLang || sourceLang,
        targetLang,
        durationSec: aiData.actualDurationSec || durationSec,
      });
      updateSubStep('5.1', {
        status: 'done',
        detail: `Đã quyết toán -${aiData.actualMinutes || estimatedMinutes} phút`,
      });

      updateSubStep('5.2', {
        status: 'running',
        detail: 'Đang cập nhật số dư mới nhất...',
      });
      await refreshProfile().catch(() => {});
      updateSubStep('5.2', {
        status: 'done',
        detail: 'Đã lưu vào Dự án của tôi',
      });
      pushLog('Hoàn tất toàn bộ quy trình! Thành phẩm đã sẵn sàng trên máy tính.', 'success');

      setProgress(100);
      setEtaSec(0);
      setRunning(false);
      addLocalProject({
        id: aiData.jobId || `proj_${Date.now()}`,
        title: projectTitle || selectedFile.name,
        sourceFile: selectedFile.path,
        exportDir,
        outputVideoPath: rendered.outputVideoPath,
        sourceLang: aiData.detectedLang || sourceLang,
        targetLang,
        voiceMode: audioMode,
        durationSec: aiData.actualDurationSec || durationSec,
        minutesUsed: aiData.actualMinutes || estimatedMinutes,
        status: 'HOAN_THANH',
        createdAt: new Date().toISOString(),
      });
      setStep(3);
      message.success('Xuất video hoàn tất! Thành phẩm đã lưu vào máy tính của bạn.');
    } catch (err: any) {
      setRunning(false);
      // Nếu người dùng chủ động bấm "Hủy xử lý" -> handleCancelProcessing đã hoàn phút & đưa về trang Tạo dự án mới
      if (cancelRequestedRef.current || err?.message === 'USER_CANCELLED' || err?.code === 'ERR_CANCELED') {
        return;
      }
      const errMsg =
        err?.response?.data?.message ||
        err?.message ||
        'Quá trình xử lý gặp sự cố. Số dư phút của bạn không bị trừ.';
      setProcessError(errMsg);
      setCurrentActionText(errMsg);
      setSubSteps((prev) =>
        prev.map((item) =>
          item.status === 'running'
            ? { ...item, status: 'error', detail: errMsg }
            : item
        )
      );
      pushLog(`Lỗi: ${errMsg}`, 'error');
      notification.error({
        message: 'Xử lý video chưa hoàn tất',
        description: `${errMsg} (Số dư phút của bạn không bị trừ). Bạn có thể quay lại cấu hình hoặc thoát về trang gốc.`,
        placement: 'topRight',
        duration: 8,
      });
    } finally {
      processingLockRef.current = false;
      activeAbortControllerRef.current = null;
    }
  };

  const handleCancelProcessing = async () => {
    if (cancelRequestedRef.current) return;
    cancelRequestedRef.current = true;

    // 1. Dừng tức thì mọi request AI API đang chạy & tiến trình FFmpeg/TTS cục bộ
    try {
      activeAbortControllerRef.current?.abort();
    } catch {
      // ignore
    }
    if (window.zorenDesktop?.cancelProcessing) {
      await window.zorenDesktop.cancelProcessing().catch(() => {});
    }

    // 2. Quyết toán theo tỷ lệ API đã gọi (chỉ thu phần API đã xài, trả lại toàn bộ phần chưa dùng)
    const jobSnapshot = activeJobRef.current;
    activeJobRef.current = null;
    let deducted = 0;
    let refunded = jobSnapshot?.minutesReserved ?? estimatedMinutes;

    if (jobSnapshot?.jobToken) {
      try {
        const settleRes = await apiClient.post('/desktop/jobs/cancel-settle', {
          jobToken: jobSnapshot.jobToken,
          apiRatio: jobSnapshot.apiRatio,
        });
        const settleData = settleRes.data?.data;
        if (settleData) {
          deducted = Number(settleData.minutesDeducted ?? 0);
          refunded = Number(settleData.minutesRefunded ?? refunded);
        }
      } catch {
        // Nếu lỗi mạng khi cancel-settle -> không trừ phút
      }
      await refreshProfile().catch(() => {});
    }

    // 3. Reset sạch hoàn toàn về mục "Tạo dự án mới" (xem như chưa từng xử lý)
    setRunning(false);
    processingLockRef.current = false;
    setStep(0);
    setSelectedFile(null);
    setVideoUrlInput('');
    setProjectTitle('');
    setProcessError(null);
    setProgress(0);
    setStageIndex(0);
    setSubSteps(createInitialSubSteps());
    setActivityLogs([]);
    setLiveTelemetry(null);
    setLiveTranslatedPreview([]);
    setEtaSec(null);
    setOutputFilePath('');
    setTranslatedSample('');

    notification.info({
      message: 'Đã hủy xử lý & quay về Tạo dự án mới',
      description:
        deducted > 0
          ? `Hệ thống chỉ thu ${deducted} phút tương ứng phần AI API đã chạy và hoàn trả ${refunded} phút chưa sử dụng vào tài khoản của bạn.`
          : `Chưa phát sinh chi phí AI API — bảo toàn và hoàn trả 100% (${refunded} phút) cho tài khoản của bạn.`,
      placement: 'topRight',
      duration: 7,
    });
  };

  const handleOpenExportFolder = async () => {
    const target = outputFilePath || exportDir;
    if (window.zorenDesktop) {
      await window.zorenDesktop.openPath(target);
    } else {
      message.info(`Tệp thành phẩm: ${target}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <Title level={4} className="!text-white !mb-0.5">
            Tạo dự án chuyển ngữ video mới
          </Title>
          <Text type="secondary" className="text-xs">
            Hoàn tất 4 bước đơn giản để nhận video lồng tiếng &amp; phụ đề ngay trên máy tính.
          </Text>
        </div>
        <Tag color={hasEnoughMinutes ? 'green' : 'red'} className="self-start sm:self-auto px-3 py-1">
          Số dư hiện tại: {remainingMinutes} phút
        </Tag>
      </div>

      {/* Chọn chế độ nguồn: Video lẻ, Từ đường link (URL) hoặc Thư mục nhiều video */}
      {step === 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => setInputMode('single')}
            className={`text-left p-4 rounded-2xl border transition-all flex items-center gap-3.5 ${
              inputMode === 'single'
                ? 'bg-cyan-500/15 border-cyan-400 text-white shadow-lg shadow-cyan-500/10'
                : 'bg-[#101626] border-slate-800 text-slate-400 hover:border-slate-600'
            }`}
          >
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center shrink-0">
              <VideoCameraOutlined className="text-lg text-cyan-400" />
            </div>
            <div>
              <div className="font-semibold text-sm">Video từ máy tính</div>
              <div className="text-xs text-slate-400 mt-0.5">
                Chọn 1 tệp video có sẵn trên máy để xử lý chi tiết
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setInputMode('url');
              setUrlError(null);
            }}
            className={`text-left p-4 rounded-2xl border transition-all flex items-center gap-3.5 ${
              inputMode === 'url'
                ? 'bg-emerald-500/15 border-emerald-400 text-white shadow-lg shadow-emerald-500/10'
                : 'bg-[#101626] border-slate-800 text-slate-400 hover:border-slate-600'
            }`}
          >
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center shrink-0">
              <LinkOutlined className="text-lg text-emerald-400" />
            </div>
            <div>
              <div className="font-semibold text-sm flex items-center gap-1.5">
                Nhập từ đường link (URL)
                <Tag color="cyan" className="!m-0 !text-[10px] !leading-tight">Mới</Tag>
              </div>
              <div className="text-xs text-slate-400 mt-0.5">
                Dán link Douyin, TikTok, YouTube, Bilibili hoặc MP4 trực tiếp
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setInputMode('folder')}
            className={`text-left p-4 rounded-2xl border transition-all flex items-center gap-3.5 ${
              inputMode === 'folder'
                ? 'bg-cyan-500/15 border-cyan-400 text-white shadow-lg shadow-cyan-500/10'
                : 'bg-[#101626] border-slate-800 text-slate-400 hover:border-slate-600'
            }`}
          >
            <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center shrink-0">
              <FolderAddOutlined className="text-lg text-indigo-300" />
            </div>
            <div>
              <div className="font-semibold text-sm">Thư mục (Nhiều video)</div>
              <div className="text-xs text-slate-400 mt-0.5">
                Chọn 1 thư mục phim — tự động xử lý lần lượt theo thứ tự
              </div>
            </div>
          </button>
        </div>
      )}

      {inputMode === 'folder' && step === 0 ? (
        <BatchFolderPage onNavigate={onNavigate} embedded />
      ) : (
        <>
          <Card className="zoren-card">
            <Steps
              current={step}
              items={[
                { title: 'Chọn video' },
                { title: 'Cấu hình chuyển ngữ' },
                { title: 'Đang xử lý' },
                { title: 'Hoàn tất & Lưu file' },
              ]}
            />
          </Card>

      {/* BƯỚC 1: CHỌN VIDEO */}
      {step === 0 && (
        <Card className="zoren-card">
          <div className="max-w-2xl mx-auto space-y-5 py-4">
            {inputMode === 'url' ? (
              <div className="rounded-2xl border border-emerald-500/30 bg-[#0d1424] p-6 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center shrink-0">
                    <LinkOutlined className="text-xl text-emerald-400" />
                  </div>
                  <div>
                    <div className="text-base font-semibold text-white">
                      Tải &amp; Nạp video trực tiếp từ đường link (URL)
                    </div>
                    <Text type="secondary" className="text-xs">
                      Hỗ trợ dán trực tiếp link hoặc nguyên đoạn chia sẻ từ Douyin (v.douyin.com), TikTok, YouTube, Bilibili hoặc link tệp .MP4. Video được tải trực tiếp về máy cá nhân của bạn.
                    </Text>
                  </div>
                </div>

                <Input.TextArea
                  rows={3}
                  value={videoUrlInput}
                  onChange={(e) => {
                    setVideoUrlInput(e.target.value);
                    if (urlError) setUrlError(null);
                  }}
                  disabled={downloadingUrl}
                  placeholder="Ví dụ: https://v.douyin.com/xxxxx/ hoặc dán nguyên văn bản chia sẻ từ ứng dụng Douyin / TikTok / YouTube..."
                  className="!bg-[#090d16] !border-slate-700 !text-slate-100 rounded-xl"
                />

                {downloadingUrl && (
                  <div className="rounded-xl bg-[#090f1d] border border-cyan-500/30 p-4 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-cyan-300 font-medium">
                        {urlDownloadProgress.message || 'Đang tải video về máy...'}
                      </span>
                      <span className="text-cyan-200 font-bold">
                        {urlDownloadProgress.percent}%
                      </span>
                    </div>
                    <Progress
                      percent={urlDownloadProgress.percent}
                      status="active"
                      showInfo={false}
                      strokeColor={{ from: '#10b981', to: '#22d3ee' }}
                    />
                  </div>
                )}

                {urlError && (
                  <Alert
                    type="error"
                    showIcon
                    message="Không thể tải video từ đường link này"
                    description={urlError}
                  />
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <Text type="secondary" className="text-[11px] leading-relaxed">
                    Lưu ý bản quyền: Chỉ sử dụng cho nội dung thuộc quyền sở hữu hoặc bạn có quyền hợp pháp sử dụng.
                  </Text>
                  <Button
                    type="primary"
                    size="large"
                    icon={downloadingUrl ? <LoadingOutlined /> : <CloudUploadOutlined />}
                    loading={downloadingUrl}
                    disabled={!videoUrlInput.trim()}
                    onClick={handleDownloadFromUrl}
                    className="shrink-0"
                  >
                    {downloadingUrl
                      ? `Đang tải (${urlDownloadProgress.percent}%)...`
                      : 'Tải & Nạp video'}
                  </Button>
                </div>
              </div>
            ) : (
              <div
                onClick={handlePickVideo}
                className="cursor-pointer rounded-2xl border-2 border-dashed border-cyan-500/40 hover:border-cyan-400 bg-[#0d1424] hover:bg-[#10192e] transition-all p-10 text-center space-y-3"
              >
                <CloudUploadOutlined className="text-4xl text-cyan-400" />
                <div className="text-base font-semibold text-white">
                  {selectedFile ? selectedFile.name : 'Nhấn để chọn tệp video từ máy tính'}
                </div>
                <Text type="secondary" className="block text-xs">
                  Hỗ trợ MP4, MOV, MKV, WEBM, AVI • Không giới hạn dung lượng trên máy cá nhân
                </Text>
              </div>
            )}

            {selectedFile && (
              <div className="space-y-4">
                <Descriptions
                  bordered
                  size="small"
                  column={1}
                  className="rounded-xl overflow-hidden"
                >
                  <Descriptions.Item label="Tên tệp gốc">{selectedFile.name}</Descriptions.Item>
                  <Descriptions.Item label="Đường dẫn gốc">{selectedFile.path}</Descriptions.Item>
                  <Descriptions.Item label="Dung lượng">{formattedFileSize}</Descriptions.Item>
                  <Descriptions.Item label="Dự kiến sử dụng">
                    <Tag color="cyan">{estimatedMinutes} phút</Tag>
                  </Descriptions.Item>
                  <Descriptions.Item label="Dự kiến thời gian xử lý">
                    <Tag color="blue" icon={<ClockCircleOutlined />}>
                      {estimateProcessingTimeText(durationSec, audioMode)}
                    </Tag>
                  </Descriptions.Item>
                </Descriptions>

                <div className="rounded-2xl bg-[#0c111f] border border-slate-800 p-4 space-y-3">
                  <div>
                    <Text className="text-xs text-slate-300 font-medium block mb-1.5">
                      Tiêu đề video &amp; Tên tệp xuất ra (bạn có thể sửa tùy ý)
                    </Text>
                    <Input
                      value={projectTitle}
                      onChange={(e) => setProjectTitle(e.target.value)}
                      placeholder="VD: Tap 7 - Dich Tieng Viet"
                      allowClear
                    />
                    <Text className="text-[11px] text-cyan-400/90 block mt-1 font-mono truncate">
                      Sẽ xuất thành: {(projectTitle.trim() || 'zoren_video').replace(/[<>:"/\\|?*]+/g, ' ')}.mp4 &amp; .srt
                    </Text>
                  </div>

                  <div>
                    <Text className="text-xs text-slate-300 font-medium block mb-1.5">
                      Đường dẫn thư mục lưu video sau khi xử lý
                    </Text>
                    <Space.Compact className="w-full">
                      <Input value={exportDir} readOnly />
                      <Button
                        type="primary"
                        ghost
                        icon={<FolderOpenOutlined />}
                        onClick={handlePickExportDir}
                      >
                        Chọn đường dẫn
                      </Button>
                    </Space.Compact>
                  </div>
                </div>
              </div>
            )}

            {selectedFile && !hasEnoughMinutes && (
              <Alert
                type="warning"
                showIcon
                message="Số dư phút hiện tại chưa đủ cho video này"
                description="Vui lòng nạp thêm phút để tiếp tục chuyển ngữ."
                action={
                  <Button
                    size="small"
                    type="primary"
                    icon={<WalletOutlined />}
                    onClick={() => onNavigate('billing')}
                  >
                    Nạp phút ngay
                  </Button>
                }
              />
            )}

            <div className="flex justify-end">
              <Button
                type="primary"
                size="large"
                disabled={!selectedFile}
                icon={<ArrowRightOutlined />}
                onClick={() => setStep(1)}
              >
                Tiếp tục cấu hình
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* BƯỚC 2: CẤU HÌNH CHUYỂN NGỮ (Tối giản, chỉ giữ thông số cốt lõi, bố cục 2 cột gọn gàng) */}
      {step === 1 && (
        <Row gutter={[20, 20]}>
          {/* Cột trái (14 cột): Cấu hình ngôn ngữ & giọng đọc */}
          <Col xs={24} lg={14}>
            <Card className="zoren-card h-full" title="Thiết lập chuyển ngữ & giọng đọc">
              <Form layout="vertical" size="large">
                <Form.Item
                  label="Tiêu đề video & Tên tệp xuất ra"
                  extra={
                    <span className="text-[11px] text-cyan-400/90 font-mono">
                      Tệp xuất: {exportDir}\{(projectTitle.trim() || 'zoren_video').replace(/[<>:"/\\|?*]+/g, ' ')}.mp4
                    </span>
                  }
                >
                  <Input
                    value={projectTitle}
                    onChange={(e) => setProjectTitle(e.target.value)}
                    placeholder="Nhập tiêu đề / tên tệp video muốn lưu..."
                    allowClear
                  />
                </Form.Item>

                <Row gutter={12}>
                  <Col xs={24} sm={12}>
                    <Form.Item label="Ngôn ngữ gốc">
                      <Select
                        value={sourceLang}
                        onChange={setSourceLang}
                        options={LANG_OPTIONS}
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={24} sm={12}>
                    <Form.Item label="Chuyển sang ngôn ngữ">
                      <Select
                        value={targetLang}
                        onChange={setTargetLang}
                        options={TARGET_LANG_OPTIONS}
                      />
                    </Form.Item>
                  </Col>
                </Row>

                <Form.Item label="Chế độ đầu ra">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setAudioMode('dubbing')}
                      className={`text-left p-4 rounded-2xl border transition-all ${
                        audioMode === 'dubbing'
                          ? 'bg-cyan-500/15 border-cyan-400 text-white'
                          : 'bg-[#0c111f] border-slate-800 text-slate-400 hover:border-slate-600'
                      }`}
                    >
                      <div className="font-semibold text-sm flex items-center gap-2">
                        <SoundOutlined className="text-cyan-400" />
                        <span>Lồng tiếng AI</span>
                      </div>
                      <div className="text-xs text-slate-400 mt-1">
                        Thay lời thoại mới &amp; giữ nhạc nền gốc
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setAudioMode('subtitle_only')}
                      className={`text-left p-4 rounded-2xl border transition-all ${
                        audioMode === 'subtitle_only'
                          ? 'bg-cyan-500/15 border-cyan-400 text-white'
                          : 'bg-[#0c111f] border-slate-800 text-slate-400 hover:border-slate-600'
                      }`}
                    >
                      <div className="font-semibold text-sm">Chỉ ghép phụ đề</div>
                      <div className="text-xs text-slate-400 mt-1">
                        Giữ nguyên giọng gốc &amp; thêm phụ đề dịch
                      </div>
                    </button>
                  </div>
                </Form.Item>

                {audioMode === 'dubbing' && (
                  <Form.Item
                    label="Giọng đọc & Phân vai cảm xúc"
                    extra="Chế độ Tự động phân vai giúp AI tự đổi giọng Nam / Nữ / Già / Trẻ & ngữ điệu cảm xúc theo từng câu thoại."
                    className="!mb-0"
                  >
                    <Radio.Group
                      value={voiceGender}
                      onChange={(e) => setVoiceGender(e.target.value)}
                      optionType="button"
                      buttonStyle="solid"
                      className="w-full"
                    >
                      <Radio.Button value="auto" className="w-1/3 text-center">
                        Tự động phân vai
                      </Radio.Button>
                      <Radio.Button value="female" className="w-1/3 text-center">
                        Giọng Nữ
                      </Radio.Button>
                      <Radio.Button value="male" className="w-1/3 text-center">
                        Giọng Nam
                      </Radio.Button>
                    </Radio.Group>
                  </Form.Item>
                )}
              </Form>
            </Card>
          </Col>

          {/* Cột phải (10 cột): Phụ đề, Nơi lưu & Khởi chạy */}
          <Col xs={24} lg={10}>
            <Card className="zoren-card h-full flex flex-col justify-between" title="Tùy chọn xuất bản">
              <div className="space-y-5">
                <div className="space-y-3 rounded-2xl bg-[#0c111f] border border-slate-800 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-white">Gắn phụ đề lên video</div>
                      <div className="text-xs text-slate-400">Tự động xuất kèm tệp .SRT</div>
                    </div>
                    <Switch checked={burnSubtitles} onChange={setBurnSubtitles} />
                  </div>

                  <div className="border-t border-slate-800 pt-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-white">Che phụ đề gốc</div>
                      <div className="text-xs text-slate-400">Tránh chồng chữ khi video có sub sẵn</div>
                    </div>
                    <Switch checked={hideOriginalSub} onChange={setHideOriginalSub} />
                  </div>

                  <div className="border-t border-slate-800 pt-3">
                    <div className="text-sm font-medium text-white mb-1.5">
                      Độ phân giải xuất bản
                    </div>
                    <Select
                      value={resolution}
                      onChange={setResolution}
                      className="w-full"
                      options={[
                        { value: 'original', label: 'Giữ nguyên độ phân giải gốc (Nhanh nhất)' },
                        { value: '720p', label: 'HD 720p (1280×720)' },
                        { value: '1080p', label: 'Full HD 1080p (1920×1080)' },
                        { value: '4k', label: '4K Ultra HD (3840×2160)' },
                      ]}
                    />
                  </div>
                </div>

                <div>
                  <Text className="text-xs text-slate-300 font-medium block mb-1.5">
                    Đường dẫn thư mục lưu thành phẩm
                  </Text>
                  <Space.Compact className="w-full">
                    <Input value={exportDir} readOnly size="middle" />
                    <Button
                      type="primary"
                      ghost
                      icon={<FolderOpenOutlined />}
                      onClick={handlePickExportDir}
                    >
                      Chọn đường dẫn
                    </Button>
                  </Space.Compact>
                </div>

                <div className="rounded-2xl bg-cyan-500/[0.07] border border-cyan-500/25 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs text-slate-400">Ước tính sử dụng</div>
                      <div className="text-lg font-bold text-cyan-300">{estimatedMinutes} phút</div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-slate-400">Số dư hiện có</div>
                      <div className="text-sm font-semibold text-emerald-400">{remainingMinutes} phút</div>
                    </div>
                  </div>
                  <div className="border-t border-cyan-500/20 pt-2.5 flex items-center justify-between text-xs">
                    <span className="text-slate-300 flex items-center gap-1.5">
                      <ClockCircleOutlined className="text-cyan-400" />
                      Dự kiến thời gian xử lý
                    </span>
                    <span className="font-semibold text-cyan-200">
                      {estimateProcessingTimeText(durationSec, audioMode)}
                    </span>
                  </div>
                </div>

                <Space direction="vertical" className="w-full pt-2">
                  <Button
                    type="primary"
                    size="large"
                    block
                    icon={<PlayCircleOutlined />}
                    disabled={!hasEnoughMinutes}
                    onClick={handleStartProcessing}
                  >
                    Bắt đầu xử lý ngay
                  </Button>
                  <Button
                    size="middle"
                    block
                    icon={<ArrowLeftOutlined />}
                    onClick={() => setStep(0)}
                  >
                    Chọn lại video khác
                  </Button>
                </Space>
              </div>
            </Card>
          </Col>
        </Row>
      )}

      {/* BƯỚC 3: TIẾN TRÌNH XỬ LÝ REALTIME CHI TIẾT TỪNG BƯỚC NHỎ */}
      {step === 2 && (() => {
        const silentSec = running ? Math.max(0, Math.floor((Date.now() - lastHeartbeatAt) / 1000)) : 0;
        const isSlowHeartbeat = running && silentSec >= 45;
        return (
          <Card className="zoren-card">
            <div className="max-w-4xl mx-auto py-2 space-y-5">
              {/* Header: Tên dự án + Đồng hồ thời gian thực + Trạng thái nhịp hoạt động + Nút Hủy */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="min-w-0">
                  <Title level={4} className="!text-white !mb-1 break-words">
                    Đang xử lý: {projectTitle}
                  </Title>
                  <Text className="text-cyan-300 text-xs sm:text-sm block">
                    {currentActionText || PIPELINE_STAGES[stageIndex]}
                  </Text>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Tag icon={<ClockCircleOutlined />} color="blue" className="m-0 px-2.5 py-1 text-xs">
                    Đã chạy: {formatDurationClock(elapsedSec)}
                  </Tag>
                  {totalEstimatedSec !== null && running && (
                    <Tag color="cyan" className="m-0 px-2.5 py-1 text-xs">
                      Dự kiến tổng: ~{formatDurationClock(totalEstimatedSec)}
                    </Tag>
                  )}
                  {etaSec !== null && (
                    <Tag
                      color={etaSec === 0 ? 'success' : 'purple'}
                      className="m-0 px-2.5 py-1 text-xs font-semibold"
                    >
                      {etaSec === 0
                        ? 'Đếm ngược: 00:00 (Đã xong!)'
                        : `Đếm ngược: ${formatDurationClock(etaSec)}`}
                    </Tag>
                  )}
                  {running && (
                    <Tag
                      color={isSlowHeartbeat ? 'warning' : 'success'}
                      className="m-0 px-2.5 py-1 text-xs"
                    >
                      {isSlowHeartbeat
                        ? `Đang chờ phản hồi (${silentSec}s)...`
                        : `Đang hoạt động (${silentSec}s trước)`}
                    </Tag>
                  )}
                  {running && (
                    <Button
                      danger
                      size="small"
                      icon={<StopOutlined />}
                      onClick={handleCancelProcessing}
                    >
                      Hủy xử lý
                    </Button>
                  )}
                </div>
              </div>

              {/* Thanh tiến độ tổng */}
              <div>
                <Progress
                  percent={progress}
                  status={processError ? 'exception' : running ? 'active' : 'success'}
                  strokeColor={{ '0%': '#22d3ee', '100%': '#6366f1' }}
                  size={['100%', 14]}
                />
              </div>

              {/* Hộp hiển thị công việc đang chạy trực tiếp (luôn hiện ở mọi bước, kể cả Whisper & Dịch AI) */}
              {running && (
                <div className="rounded-2xl bg-gradient-to-r from-cyan-500/[0.1] via-indigo-500/[0.08] to-slate-900/90 border border-cyan-400/35 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <LoadingOutlined className="text-cyan-400 text-base shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[11px] uppercase tracking-wider font-semibold text-cyan-300">
                          Đang thực hiện ({PIPELINE_STAGES[stageIndex]})
                        </div>
                        <div className="text-sm font-semibold text-white break-words">
                          {currentActionText || PIPELINE_STAGES[stageIndex]}
                        </div>
                      </div>
                    </div>
                    <Tag color="cyan" className="m-0 font-mono text-xs shrink-0">
                      {progress}%
                    </Tag>
                  </div>
                  {stageIndex === 2 && liveTranslatedPreview.length > 0 && (
                    <div className="rounded-xl bg-indigo-950/60 border border-indigo-400/30 px-3 py-2 space-y-1.5">
                      <div className="text-[10px] uppercase tracking-wider font-semibold text-indigo-300">
                        Câu thoại AI vừa dịch xong trực tiếp:
                      </div>
                      {liveTranslatedPreview.map((item, i) => (
                        <div key={i} className="text-xs leading-snug">
                          {item.original && (
                            <div className="text-slate-400 truncate">Gốc: {item.original}</div>
                          )}
                          <div className="text-emerald-300 font-medium truncate">
                            → {targetLang.toUpperCase()}: {item.translated}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {activityLogs.length > 0 && (
                    <div className="rounded-xl bg-slate-950/75 border border-slate-800/90 px-3 py-2 space-y-1">
                      {activityLogs.slice(-3).reverse().map((log) => (
                        <div key={log.id} className="text-[11px] font-mono text-slate-300 truncate">
                          <span className="text-slate-500 mr-2">[{log.time}]</span>
                          <span
                            className={
                              log.level === 'error'
                                ? 'text-rose-400'
                                : log.level === 'success'
                                  ? 'text-emerald-400'
                                  : 'text-cyan-200'
                            }
                          >
                            {log.text}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Thanh thông số FFmpeg trực tiếp (Frame / FPS / Tốc độ / Thời gian video) */}
              {running && liveTelemetry && (
                <div className="rounded-2xl bg-[#0c1324] border border-cyan-500/30 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-cyan-300 font-semibold">
                      {liveTelemetry.phase === 'extract-audio'
                        ? '⚡ FFmpeg đang tách âm thanh trực tiếp'
                        : liveTelemetry.phase === 'tts-dubbing'
                          ? '🎙️ Cloud Neural TTS API đang tổng hợp giọng lồng tiếng AI'
                          : '🎬 FFmpeg đang hòa trộn âm thanh & ghép phụ đề trực tiếp'}
                    </span>
                    <span className="font-mono text-slate-200">
                      {liveTelemetry.phase === 'tts-dubbing'
                        ? `${liveTelemetry.currentTimeSec} / ${liveTelemetry.totalDurationSec} câu (${liveTelemetry.percent}%)`
                        : `${formatDurationClock(liveTelemetry.currentTimeSec)} / ${formatDurationClock(liveTelemetry.totalDurationSec)} (${liveTelemetry.percent}%)`}
                    </span>
                  </div>
                  <Progress
                    percent={liveTelemetry.percent}
                    size="small"
                    strokeColor="#34d399"
                    showInfo={false}
                  />
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="rounded-lg bg-slate-900/80 px-2.5 py-1.5 border border-slate-800">
                      <div className="text-slate-400">Frame</div>
                      <div className="font-mono font-semibold text-white">
                        {liveTelemetry.frame !== undefined ? liveTelemetry.frame.toLocaleString('vi-VN') : '—'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-900/80 px-2.5 py-1.5 border border-slate-800">
                      <div className="text-slate-400">Tốc độ khung hình</div>
                      <div className="font-mono font-semibold text-cyan-300">
                        {liveTelemetry.fps !== undefined && liveTelemetry.fps > 0 ? `${liveTelemetry.fps} fps` : '—'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-900/80 px-2.5 py-1.5 border border-slate-800">
                      <div className="text-slate-400">Tốc độ xử lý</div>
                      <div className="font-mono font-semibold text-emerald-400">
                        {liveTelemetry.speed || '—'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-900/80 px-2.5 py-1.5 border border-slate-800">
                      <div className="text-slate-400">Dung lượng đã ghi</div>
                      <div className="font-mono font-semibold text-amber-300">
                        {liveTelemetry.sizeText || '—'}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {processError && (
                <Alert
                  type="error"
                  showIcon
                  message="Xử lý chưa hoàn tất (Số dư phút không bị trừ)"
                  description={processError}
                  action={
                    <Space wrap>
                      <Button size="small" onClick={() => setStep(1)}>
                        Quay lại cấu hình
                      </Button>
                      <Button
                        size="small"
                        type="primary"
                        danger
                        onClick={() => {
                          setProcessError(null);
                          setStep(0);
                          onNavigate('dashboard');
                        }}
                      >
                        Thoát về trang gốc
                      </Button>
                    </Space>
                  }
                />
              )}

              {/* Danh sách 5 bước lớn kèm toàn bộ bước nhỏ bên trong */}
              <div className="space-y-3">
                {PIPELINE_STAGES.map((label, idx) => {
                  const stageSubs = subSteps.filter((s) => s.stageIndex === idx);
                  const hasError = stageSubs.some((s) => s.status === 'error');
                  const allDone =
                    stageSubs.length > 0 && stageSubs.every((s) => s.status === 'done');
                  const isRunning =
                    !allDone &&
                    !hasError &&
                    (stageSubs.some((s) => s.status === 'running') ||
                      (idx === stageIndex && running));

                  return (
                    <div
                      key={label}
                      className={`rounded-2xl border p-3.5 transition-all ${
                        hasError
                          ? 'bg-red-500/10 border-red-500/40'
                          : allDone
                            ? 'bg-emerald-500/[0.08] border-emerald-500/30'
                            : isRunning
                              ? 'bg-cyan-500/[0.08] border-cyan-400/45'
                              : 'bg-slate-900/50 border-slate-800/90'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-sm font-semibold ${
                            hasError
                              ? 'text-red-300'
                              : allDone
                                ? 'text-emerald-300'
                                : isRunning
                                  ? 'text-cyan-200'
                                  : 'text-slate-400'
                          }`}
                        >
                          0{idx + 1}. {label}
                        </span>
                        {hasError ? (
                          <Tag color="error" className="m-0">Lỗi</Tag>
                        ) : allDone ? (
                          <Tag color="success" icon={<CheckCircleOutlined />} className="m-0">
                            Hoàn tất
                          </Tag>
                        ) : isRunning ? (
                          <Tag color="processing" icon={<LoadingOutlined spin />} className="m-0">
                            Đang chạy
                          </Tag>
                        ) : (
                          <Tag className="m-0">Chờ</Tag>
                        )}
                      </div>

                      {/* Các bước nhỏ (sub-steps) của từng bước lớn */}
                      <div className="mt-2.5 pl-3 border-l border-slate-700/70 space-y-2">
                        {stageSubs.map((sub) => (
                          <div key={sub.id} className="space-y-1">
                            <div className="flex items-start justify-between gap-2 text-xs">
                              <div className="flex items-start gap-2 min-w-0">
                                {sub.status === 'done' ? (
                                  <CheckCircleOutlined className="text-emerald-400 mt-0.5 shrink-0" />
                                ) : sub.status === 'running' ? (
                                  <LoadingOutlined spin className="text-cyan-400 mt-0.5 shrink-0" />
                                ) : sub.status === 'error' ? (
                                  <CloseCircleOutlined className="text-red-400 mt-0.5 shrink-0" />
                                ) : (
                                  <span className="inline-block w-3 h-3 rounded-full border border-slate-600 mt-0.5 shrink-0" />
                                )}
                                <div className="min-w-0">
                                  <span
                                    className={
                                      sub.status === 'done'
                                        ? 'text-slate-200'
                                        : sub.status === 'running'
                                          ? 'text-white font-medium'
                                          : sub.status === 'error'
                                            ? 'text-red-300 font-medium'
                                            : 'text-slate-500'
                                    }
                                  >
                                    <span className="font-mono text-slate-400 mr-1.5">{sub.id}</span>
                                    {sub.label}
                                  </span>
                                  {sub.detail && (
                                    <div
                                      className={`text-[11px] mt-0.5 break-all ${
                                        sub.status === 'error'
                                          ? 'text-red-300'
                                          : sub.status === 'running'
                                            ? 'text-cyan-300'
                                            : 'text-slate-400'
                                      }`}
                                    >
                                      {sub.detail}
                                    </div>
                                  )}
                                </div>
                              </div>
                              {typeof sub.percent === 'number' && sub.status === 'running' && (
                                <span className="font-mono text-cyan-300 shrink-0">
                                  {sub.percent}%
                                </span>
                              )}
                            </div>

                            {typeof sub.percent === 'number' && sub.status === 'running' && (
                              <div className="pl-5">
                                <Progress
                                  percent={sub.percent}
                                  size="small"
                                  showInfo={false}
                                  strokeColor="#22d3ee"
                                />
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Khung Nhật ký tiến trình trực tiếp */}
              <div className="rounded-2xl bg-[#080d18] border border-slate-800 overflow-hidden">
                <div className="px-3.5 py-2 border-b border-slate-800 flex items-center justify-between text-xs text-slate-400">
                  <span className="flex items-center gap-1.5 font-medium text-slate-300">
                    <CodeOutlined className="text-cyan-400" />
                    Nhật ký tiến trình trực tiếp ({activityLogs.length} sự kiện)
                  </span>
                  <span>Tự động cập nhật theo thời gian thực</span>
                </div>
                <div
                  ref={logContainerRef}
                  className="max-h-44 overflow-y-auto p-3 font-mono text-[11px] space-y-1"
                >
                  {activityLogs.length === 0 ? (
                    <div className="text-slate-500">Đang chờ tín hiệu từ hệ thống...</div>
                  ) : (
                    activityLogs.map((log) => (
                      <div
                        key={log.id}
                        className={
                          log.level === 'error'
                            ? 'text-red-400'
                            : log.level === 'success'
                              ? 'text-emerald-400'
                              : 'text-slate-300'
                        }
                      >
                        <span className="text-slate-500 mr-2">[{log.time}]</span>
                        <span>{log.text}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </Card>
        );
      })()}

      {/* BƯỚC 4: HOÀN TẤT, XEM TRƯỚC VIDEO & ĐĂNG TIKTOK */}
      {step === 3 && (
        <Card className="zoren-card">
          <div className="max-w-4xl mx-auto space-y-6 py-2">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-2 text-emerald-400 text-xs font-semibold uppercase tracking-wider mb-1">
                  <CheckCircleOutlined />
                  <span>Xuất bản video chuyển ngữ thành công</span>
                </div>
                <Title level={4} className="!text-white !mb-1 break-words">
                  {projectTitle}
                </Title>
                <Text type="secondary" className="text-xs font-mono break-all">
                  {outputFilePath || exportDir}
                </Text>
              </div>

              <Space wrap>
                <Button
                  type="primary"
                  size="large"
                  icon={<CloudUploadOutlined />}
                  onClick={() => setTiktokModalOpen(true)}
                >
                  Đăng lên TikTok
                </Button>
                <Button
                  size="large"
                  icon={<FolderOpenOutlined />}
                  onClick={handleOpenExportFolder}
                >
                  Mở tệp trong thư mục
                </Button>
                <Button
                  size="large"
                  onClick={() => {
                    setSelectedFile(null);
                    setProjectTitle('');
                    setProgress(0);
                    setStep(0);
                  }}
                >
                  Tạo dự án mới
                </Button>
              </Space>
            </div>

            {outputFilePath && (
              <ZorenVideoPlayer
                filePath={outputFilePath}
                maxHeightClass="max-h-[460px]"
              />
            )}
          </div>
        </Card>
      )}

      <TikTokPublishModal
        open={tiktokModalOpen}
        onClose={() => setTiktokModalOpen(false)}
        videoFilePath={outputFilePath}
        defaultTitle={projectTitle}
        transcriptSample={translatedSample}
        targetLang={targetLang}
      />
        </>
      )}
    </div>
  );
};
