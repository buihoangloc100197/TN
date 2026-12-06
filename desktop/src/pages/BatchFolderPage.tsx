import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Checkbox,
  Col,
  Empty,
  Input,
  Modal,
  Progress,
  Radio,
  Row,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
} from 'antd';
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  CloudUploadOutlined,
  FolderAddOutlined,
  FolderOpenOutlined,
  LoadingOutlined,
  PlayCircleOutlined,
  StopOutlined,
  WalletOutlined,
} from '@ant-design/icons';
import { apiClient, API_BASE_URL } from '@/lib/api';
import { useAuthStore } from '@/store/useAuthStore';
import { TikTokPublishModal } from '@/components/tiktok/TikTokPublishModal';
import { ZorenVideoPlayer } from '@/components/video/ZorenVideoPlayer';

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

interface BatchItem {
  id: string;
  selected: boolean;
  path: string;
  name: string;
  title: string;
  sizeBytes: number;
  durationSec: number;
  estimatedMinutes: number;
  status: 'pending' | 'running' | 'done' | 'error';
  progress: number;
  stageText?: string;
  errorText?: string;
  outputVideoPath?: string;
  translatedSample?: string;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const BatchFolderPage: React.FC<{
  onNavigate: (tab: string) => void;
  embedded?: boolean;
}> = ({ onNavigate, embedded = false }) => {
  const { message } = AntdApp.useApp();
  const { user, token, defaultExportDir, setDefaultExportDir, addLocalProject, refreshProfile } =
    useAuthStore();

  const [folderPath, setFolderPath] = useState('');
  const [folderName, setFolderName] = useState('');
  const [scanning, setScanning] = useState(false);
  const [items, setItems] = useState<BatchItem[]>([]);

  // Cấu hình chung cho cả thư mục
  const [sourceLang, setSourceLang] = useState('auto');
  const [targetLang, setTargetLang] = useState('vi');
  const [audioMode, setAudioMode] = useState<'dubbing' | 'subtitle_only'>('dubbing');
  const [voiceGender, setVoiceGender] = useState<'auto' | 'female' | 'male'>('auto');
  const [resolution, setResolution] = useState<'original' | '720p' | '1080p' | '4k'>('original');
  const [burnSubtitles, setBurnSubtitles] = useState(true);
  const [exportDir, setExportDir] = useState(defaultExportDir);

  // Trạng thái hàng đợi
  const [running, setRunning] = useState(false);
  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  const cancelRequestedRef = useRef(false);
  const activeItemIdRef = useRef<string | null>(null);

  // Modal Xem video & Đăng TikTok ngay trên từng tập đã xong
  const [previewItem, setPreviewItem] = useState<BatchItem | null>(null);
  const [tiktokItem, setTiktokItem] = useState<BatchItem | null>(null);

  useEffect(() => {
    setExportDir(defaultExportDir);
  }, [defaultExportDir]);

  useEffect(() => {
    activeItemIdRef.current = activeItemId;
  }, [activeItemId]);

  // Nhận tiến độ FFmpeg / Cloud Neural TTS trực tiếp cho tập đang chạy
  useEffect(() => {
    if (!window.zorenDesktop?.onProcessProgress) return;
    return window.zorenDesktop.onProcessProgress((payload) => {
      const curId = activeItemIdRef.current;
      if (!curId) return;
      setItems((prev) =>
        prev.map((it) => {
          if (it.id !== curId) return it;
          let pct = it.progress;
          if (payload.phase === 'extract-audio') {
            pct = Math.min(28, Math.round(8 + (payload.percent / 100) * 20));
          } else if (payload.phase === 'tts-dubbing') {
            pct = Math.min(76, Math.round(60 + (payload.percent / 100) * 16));
          } else if (payload.phase === 'render-video') {
            pct = Math.min(94, Math.round(76 + (payload.percent / 100) * 18));
          }
          return { ...it, progress: pct, stageText: payload.message };
        })
      );
    });
  }, []);

  const selectedItems = useMemo(
    () => items.filter((i) => i.selected && i.status !== 'done'),
    [items]
  );
  const totalEstimatedMinutes = useMemo(
    () => selectedItems.reduce((sum, i) => sum + i.estimatedMinutes, 0),
    [selectedItems]
  );
  const completedCount = useMemo(
    () => items.filter((i) => i.status === 'done').length,
    [items]
  );
  const remainingMinutes = user?.so_phut_con_lai ?? 0;
  const hasEnoughMinutes = remainingMinutes >= totalEstimatedMinutes;

  const handlePickFolder = async () => {
    if (!window.zorenDesktop?.selectVideoFolder) {
      message.warning('Tính năng quét thư mục chỉ hỗ trợ trên ZOREN Studio Desktop.');
      return;
    }
    setScanning(true);
    try {
      const res = await window.zorenDesktop.selectVideoFolder();
      if (!res) return;
      setFolderPath(res.folderPath);
      setFolderName(res.folderName);
      if (res.files.length === 0) {
        setItems([]);
        message.warning('Không tìm thấy tệp video (MP4/MOV/MKV/WEBM/AVI) nào trong thư mục này.');
        return;
      }
      setItems(
        res.files.map((f, idx) => ({
          id: `batch_${Date.now()}_${idx}`,
          selected: true,
          path: f.path,
          name: f.name,
          title: f.title,
          sizeBytes: f.sizeBytes,
          durationSec: f.durationSec,
          estimatedMinutes: f.estimatedMinutes,
          status: 'pending',
          progress: 0,
        }))
      );
      message.success(`Đã tìm thấy ${res.files.length} đoạn phim trong thư mục "${res.folderName}".`);
    } catch (err: any) {
      message.error(err?.message || 'Không thể quét thư mục phim.');
    } finally {
      setScanning(false);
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

  const updateItem = (id: string, patch: Partial<BatchItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const handleStartBatch = async () => {
    if (!window.zorenDesktop) return;
    const queue = items.filter((i) => i.selected && i.status !== 'done');
    if (queue.length === 0) {
      message.info('Không có đoạn phim nào được chọn để xử lý.');
      return;
    }
    if (!hasEnoughMinutes) {
      message.error('Số dư phút hiện tại không đủ cho toàn bộ các đoạn phim đã chọn.');
      return;
    }

    cancelRequestedRef.current = false;
    setRunning(true);

    let successCount = 0;
    for (const item of queue) {
      if (cancelRequestedRef.current) break;

      setActiveItemId(item.id);
      activeItemIdRef.current = item.id;
      updateItem(item.id, {
        status: 'running',
        progress: 4,
        stageText: 'Đang xác thực số dư & khởi tạo phiên xử lý...',
        errorText: undefined,
      });

      try {
        // 1. Reserve quota
        const reserveRes = await apiClient.post('/desktop/jobs/reserve', {
          durationSeconds: item.durationSec,
          title: item.title || item.name,
          sourceLang,
          targetLang,
        });
        const jobToken: string = reserveRes.data?.data?.jobToken;
        if (!jobToken) {
          throw new Error('Không nhận được mã phiên xử lý từ máy chủ.');
        }

        if (cancelRequestedRef.current) throw new Error('Người dùng đã dừng hàng đợi.');

        // 2. Extract audio locally
        updateItem(item.id, {
          progress: 10,
          stageText: 'Đang tách âm thanh 16kHz Mono bằng FFmpeg...',
        });
        const { audioBase64 } = await window.zorenDesktop.extractAudioForAi(
          item.path,
          item.durationSec
        );

        if (cancelRequestedRef.current) throw new Error('Người dùng đã dừng hàng đợi.');

        // 3. AI ASR (tách riêng) + Dịch thuật theo từng cụm 50 câu (chống timeout cho phim dài)
        updateItem(item.id, {
          progress: 25,
          stageText: 'Whisper ASR đang nhận diện lời thoại...',
        });
        const asrRes = await apiClient.post(
          '/desktop/ai/transcribe',
          {
            jobToken,
            audioBase64,
            fileName: item.name,
            sourceLang,
          },
          { timeout: 300000 }
        );
        const asrData = asrRes.data?.data;
        if (!asrRes.data?.success || !asrData) {
          throw new Error(asrRes.data?.message || 'Nhận diện lời thoại AI chưa thành công.');
        }

        if (cancelRequestedRef.current) throw new Error('Người dùng đã dừng hàng đợi.');

        const rawSegments: any[] = Array.isArray(asrData.segments) ? asrData.segments : [];
        const CHUNK_SIZE = 50;
        const totalChunks = Math.max(1, Math.ceil(rawSegments.length / CHUNK_SIZE));
        const translatedSegments: any[] = [];

        for (let c = 0; c < totalChunks; c++) {
          if (cancelRequestedRef.current) throw new Error('Người dùng đã dừng hàng đợi.');
          const chunk = rawSegments.slice(c * CHUNK_SIZE, (c + 1) * CHUNK_SIZE);
          updateItem(item.id, {
            progress: 35 + Math.round(((c + 0.5) / totalChunks) * 20),
            stageText: `Đang dịch AI cụm ${c + 1}/${totalChunks} (${c * CHUNK_SIZE}/${rawSegments.length} câu)...`,
          });

          let chunkRes: any = null;
          let lastErr: any = null;
          for (let attempt = 1; attempt <= 3; attempt++) {
            try {
              chunkRes = await apiClient.post(
                '/desktop/ai/translate-batch',
                {
                  jobToken,
                  sourceLang: asrData.detectedLang || sourceLang,
                  targetLang,
                  segments: chunk,
                },
                { timeout: 120000 }
              );
              if (chunkRes.data?.success && chunkRes.data?.data) {
                lastErr = null;
                break;
              }
              lastErr = new Error(chunkRes.data?.message || 'Dịch cụm câu thoại chưa thành công.');
            } catch (err: any) {
              lastErr = err;
              if (attempt < 3) {
                await new Promise((r) => setTimeout(r, 1500 * attempt));
              }
            }
          }
          if (lastErr || !chunkRes?.data?.data) {
            throw lastErr || new Error(`Dịch cụm ${c + 1}/${totalChunks} thất bại.`);
          }
          if (Array.isArray(chunkRes.data.data.segments)) {
            translatedSegments.push(...chunkRes.data.data.segments);
          }
        }

        const aiData = {
          ...asrData,
          targetLang,
          segments: translatedSegments,
        };

        if (cancelRequestedRef.current) throw new Error('Người dùng đã dừng hàng đợi.');

        const sampleLines = Array.isArray(aiData.segments)
          ? aiData.segments
              .slice(0, 18)
              .map((s: any) => String(s?.translatedText || '').trim())
              .filter(Boolean)
              .join('\n')
          : '';

        // 4. Cloud Neural TTS (65/35) + FFmpeg render (MarginV=48 + Resolution)
        updateItem(item.id, {
          progress: 60,
          stageText:
            audioMode === 'dubbing'
              ? 'Đang gọi Cloud Neural TTS API & hòa trộn 65% giọng Việt / 35% âm gốc...'
              : 'Đang ghép phụ đề & xuất video MP4...',
        });
        const rendered = await window.zorenDesktop.renderFinalVideo({
          videoPath: item.path,
          exportDir,
          projectTitle: item.title || item.name,
          burnSubtitles,
          audioMode,
          voiceGender,
          targetLang,
          resolution,
          durationSec: aiData.actualDurationSec || item.durationSec,
          apiBaseUrl: API_BASE_URL,
          authToken: token || undefined,
          jobToken,
          segments: aiData.segments || [],
        });

        // 5. Commit quota & sync to Admin dbo.du_an_video
        updateItem(item.id, {
          progress: 96,
          stageText: 'Đang quyết toán số dư & đồng bộ dữ liệu hệ thống...',
        });
        const actualMin = aiData.actualMinutes || item.estimatedMinutes;
        await apiClient.post('/desktop/jobs/commit', {
          jobToken,
          actualMinutes: actualMin,
          title: item.title || item.name,
          sourceLang: aiData.detectedLang || sourceLang,
          targetLang,
          durationSec: aiData.actualDurationSec || item.durationSec,
        });
        await refreshProfile().catch(() => {});

        // Cập nhật ngay vào Dự án của tôi (y hệt chạy từng cái)
        addLocalProject({
          id: aiData.jobId || `proj_${Date.now()}_${item.id}`,
          title: item.title || item.name,
          sourceFile: item.path,
          exportDir,
          outputVideoPath: rendered.outputVideoPath,
          sourceLang: aiData.detectedLang || sourceLang,
          targetLang,
          voiceMode: audioMode,
          durationSec: aiData.actualDurationSec || item.durationSec,
          minutesUsed: actualMin,
          status: 'HOAN_THANH',
          createdAt: new Date().toISOString(),
        });

        updateItem(item.id, {
          status: 'done',
          progress: 100,
          stageText: 'Hoàn tất & đã đồng bộ',
          outputVideoPath: rendered.outputVideoPath,
          translatedSample: sampleLines,
        });
        successCount++;
      } catch (err: any) {
        const errMsg =
          err?.response?.data?.message ||
          err?.message ||
          'Xử lý tập này gặp sự cố (không bị trừ phút).';
        updateItem(item.id, {
          status: 'error',
          stageText: undefined,
          errorText: errMsg,
        });
      }
    }

    setActiveItemId(null);
    activeItemIdRef.current = null;
    setRunning(false);
    if (successCount > 0) {
      message.success(`Đã xử lý xong ${successCount} đoạn phim và cập nhật đầy đủ vào Dự án của tôi!`);
    }
  };

  const handleStopBatch = async () => {
    cancelRequestedRef.current = true;
    if (window.zorenDesktop?.cancelProcessing) {
      await window.zorenDesktop.cancelProcessing();
    }
    message.warning('Đang dừng hàng đợi xử lý thư mục phim...');
  };

  return (
    <div className="space-y-5">
      {!embedded && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <Title level={4} className="!text-white !mb-0.5">
              Thư mục phim (Xử lý hàng loạt)
            </Title>
            <Text type="secondary" className="text-xs">
              Chọn 1 thư mục chứa nhiều tập phim — xem trước tổng số tập, sửa tiêu đề từng tập và tự động xử lý lần lượt, hoàn thành tập nào cập nhật ngay tập đó.
            </Text>
          </div>
          <Space wrap>
            <Tag color={hasEnoughMinutes ? 'green' : 'red'} className="px-3 py-1 m-0">
              Số dư: {remainingMinutes} phút
            </Tag>
            <Button
              type="primary"
              icon={<FolderAddOutlined />}
              loading={scanning}
              disabled={running}
              onClick={handlePickFolder}
            >
              {folderPath ? 'Chọn thư mục khác' : 'Chọn thư mục chứa phim'}
            </Button>
          </Space>
        </div>
      )}

      {embedded && folderPath && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Text type="secondary" className="text-xs">
            Quét toàn bộ video trong thư mục và tự động xử lý lần lượt theo thứ tự chỉ với 1 lần bấm.
          </Text>
          <Button
            type="primary"
            ghost
            icon={<FolderAddOutlined />}
            loading={scanning}
            disabled={running}
            onClick={handlePickFolder}
          >
            Chọn thư mục khác
          </Button>
        </div>
      )}

      {/* Khu vực cấu hình chung khi đã chọn thư mục */}
      {items.length > 0 && (
        <Card className="zoren-card">
          <Row gutter={[16, 16]} align="middle">
            <Col xs={24} lg={15}>
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Tag color="cyan" className="m-0">
                    Thư mục: {folderName}
                  </Tag>
                  <Tag color="blue" className="m-0">
                    Tổng: {items.length} đoạn phim
                  </Tag>
                  <Tag color="purple" className="m-0">
                    Đã chọn chạy: {selectedItems.length} tập (~{totalEstimatedMinutes} phút)
                  </Tag>
                  {completedCount > 0 && (
                    <Tag color="success" className="m-0">
                      Đã xong: {completedCount}/{items.length}
                    </Tag>
                  )}
                </div>

                <Row gutter={[10, 10]}>
                  <Col xs={12} sm={6}>
                    <Text className="text-[11px] text-slate-400 block mb-1">Ngôn ngữ gốc</Text>
                    <Select
                      size="middle"
                      className="w-full"
                      disabled={running}
                      value={sourceLang}
                      onChange={setSourceLang}
                      options={LANG_OPTIONS}
                    />
                  </Col>
                  <Col xs={12} sm={6}>
                    <Text className="text-[11px] text-slate-400 block mb-1">Dịch sang</Text>
                    <Select
                      size="middle"
                      className="w-full"
                      disabled={running}
                      value={targetLang}
                      onChange={setTargetLang}
                      options={TARGET_LANG_OPTIONS}
                    />
                  </Col>
                  <Col xs={12} sm={6}>
                    <Text className="text-[11px] text-slate-400 block mb-1">Độ phân giải</Text>
                    <Select
                      size="middle"
                      className="w-full"
                      disabled={running}
                      value={resolution}
                      onChange={setResolution}
                      options={[
                        { value: 'original', label: 'Giữ gốc' },
                        { value: '720p', label: 'HD 720p' },
                        { value: '1080p', label: 'Full HD 1080p' },
                        { value: '4k', label: '4K UHD' },
                      ]}
                    />
                  </Col>
                  <Col xs={12} sm={6}>
                    <Text className="text-[11px] text-slate-400 block mb-1">Gắn phụ đề</Text>
                    <div className="h-8 flex items-center gap-2">
                      <Switch
                        checked={burnSubtitles}
                        disabled={running}
                        onChange={setBurnSubtitles}
                      />
                      <span className="text-xs text-slate-300">
                        {burnSubtitles ? 'Có (.MP4 + .SRT)' : 'Chỉ .SRT'}
                      </span>
                    </div>
                  </Col>
                </Row>

                <Row gutter={[10, 10]} align="middle">
                  <Col xs={24} sm={12}>
                    <Radio.Group
                      size="small"
                      disabled={running}
                      value={audioMode}
                      onChange={(e) => setAudioMode(e.target.value)}
                      optionType="button"
                      buttonStyle="solid"
                      className="w-full"
                    >
                      <Radio.Button value="dubbing" className="w-1/2 text-center">
                        Lồng tiếng AI (65/35)
                      </Radio.Button>
                      <Radio.Button value="subtitle_only" className="w-1/2 text-center">
                        Chỉ phụ đề
                      </Radio.Button>
                    </Radio.Group>
                  </Col>
                  {audioMode === 'dubbing' && (
                    <Col xs={24} sm={12}>
                      <Radio.Group
                        size="small"
                        disabled={running}
                        value={voiceGender}
                        onChange={(e) => setVoiceGender(e.target.value)}
                        optionType="button"
                        buttonStyle="solid"
                        className="w-full"
                      >
                        <Radio.Button value="auto" className="w-1/3 text-center">
                          Phân vai AI
                        </Radio.Button>
                        <Radio.Button value="female" className="w-1/3 text-center">
                          Nữ
                        </Radio.Button>
                        <Radio.Button value="male" className="w-1/3 text-center">
                          Nam
                        </Radio.Button>
                      </Radio.Group>
                    </Col>
                  )}
                </Row>
              </div>
            </Col>

            <Col xs={24} lg={9}>
              <div className="rounded-2xl bg-[#0c111f] border border-slate-800 p-4 space-y-3">
                <div>
                  <Text className="text-xs text-slate-400 block mb-1">
                    Thư mục lưu tất cả phim sau khi xử lý
                  </Text>
                  <Space.Compact className="w-full">
                    <Input value={exportDir} readOnly size="small" />
                    <Button
                      size="small"
                      disabled={running}
                      icon={<FolderOpenOutlined />}
                      onClick={handlePickExportDir}
                    >
                      Đổi
                    </Button>
                  </Space.Compact>
                </div>

                {!hasEnoughMinutes && selectedItems.length > 0 && (
                  <Alert
                    type="warning"
                    showIcon
                    message={`Cần ~${totalEstimatedMinutes} phút (hiện còn ${remainingMinutes} phút)`}
                    action={
                      <Button
                        size="small"
                        type="primary"
                        icon={<WalletOutlined />}
                        onClick={() => onNavigate('billing')}
                      >
                        Nạp phút
                      </Button>
                    }
                  />
                )}

                {running ? (
                  <Button
                    danger
                    block
                    size="large"
                    icon={<StopOutlined />}
                    onClick={handleStopBatch}
                  >
                    Dừng hàng đợi
                  </Button>
                ) : (
                  <Button
                    type="primary"
                    block
                    size="large"
                    icon={<PlayCircleOutlined />}
                    disabled={selectedItems.length === 0 || !hasEnoughMinutes}
                    onClick={handleStartBatch}
                  >
                    Bắt đầu xử lý {selectedItems.length} đoạn phim
                  </Button>
                )}
              </div>
            </Col>
          </Row>
        </Card>
      )}

      {/* Bảng danh sách từng đoạn phim trong thư mục */}
      <Card className="zoren-card">
        {items.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="Chưa chọn thư mục phim nào. Bấm nút bên dưới để chọn thư mục chứa các tập phim trên máy tính."
          >
            <Button
              type="primary"
              size="large"
              icon={<FolderAddOutlined />}
              loading={scanning}
              onClick={handlePickFolder}
            >
              Chọn thư mục chứa phim
            </Button>
          </Empty>
        ) : (
          <Table<BatchItem>
            rowKey="id"
            dataSource={items}
            scroll={{ x: 'max-content' }}
            pagination={{ pageSize: 12 }}
            columns={[
              {
                title: '#',
                width: 48,
                render: (_, r, idx) => (
                  <Checkbox
                    checked={r.selected}
                    disabled={running || r.status === 'done'}
                    onChange={(e) => updateItem(r.id, { selected: e.target.checked })}
                  >
                    <span className="text-xs text-slate-400">{idx + 1}</span>
                  </Checkbox>
                ),
              },
              {
                title: 'Tiêu đề phim (có thể sửa trước khi chạy)',
                key: 'title',
                width: 300,
                render: (_, r) => (
                  <div className="space-y-1">
                    <Input
                      size="small"
                      value={r.title}
                      disabled={running || r.status === 'done'}
                      onChange={(e) => updateItem(r.id, { title: e.target.value })}
                    />
                    <div className="text-[11px] text-slate-500 font-mono truncate max-w-[280px]">
                      {r.name}
                    </div>
                  </div>
                ),
              },
              {
                title: 'Thời lượng',
                key: 'duration',
                width: 115,
                render: (_, r) => (
                  <div>
                    <div className="text-xs text-slate-200 font-mono">
                      {formatClock(r.durationSec)}
                    </div>
                    <Tag color="cyan" className="text-[11px] m-0 mt-0.5">
                      ~{r.estimatedMinutes} phút
                    </Tag>
                  </div>
                ),
              },
              {
                title: 'Tiến trình & Trạng thái',
                key: 'status',
                width: 260,
                render: (_, r) => (
                  <div className="space-y-1">
                    {r.status === 'done' ? (
                      <Tag color="success" icon={<CheckCircleOutlined />}>
                        Hoàn thành (100%)
                      </Tag>
                    ) : r.status === 'running' ? (
                      <>
                        <Tag color="processing" icon={<LoadingOutlined spin />}>
                          Đang chạy ({r.progress}%)
                        </Tag>
                        <Progress
                          percent={r.progress}
                          size="small"
                          showInfo={false}
                          strokeColor="#22d3ee"
                        />
                        {r.stageText && (
                          <div className="text-[11px] text-cyan-300 truncate max-w-[240px]">
                            {r.stageText}
                          </div>
                        )}
                      </>
                    ) : r.status === 'error' ? (
                      <div>
                        <Tag color="error" icon={<CloseCircleOutlined />}>
                          Lỗi
                        </Tag>
                        {r.errorText && (
                          <div className="text-[11px] text-rose-300 max-w-[240px] break-words">
                            {r.errorText}
                          </div>
                        )}
                      </div>
                    ) : (
                      <Tag>Chờ xử lý</Tag>
                    )}
                  </div>
                ),
              },
              {
                title: 'Thao tác',
                key: 'action',
                render: (_, r) =>
                  r.status === 'done' && r.outputVideoPath ? (
                    <Space size={6} wrap>
                      <Button
                        size="small"
                        type="primary"
                        ghost
                        icon={<PlayCircleOutlined />}
                        onClick={() => setPreviewItem(r)}
                      >
                        Xem
                      </Button>
                      <Button
                        size="small"
                        icon={<CloudUploadOutlined />}
                        onClick={() => setTiktokItem(r)}
                      >
                        TikTok
                      </Button>
                      <Button
                        size="small"
                        icon={<FolderOpenOutlined />}
                        onClick={() =>
                          window.zorenDesktop?.openPath(r.outputVideoPath || exportDir)
                        }
                      >
                        Thư mục
                      </Button>
                    </Space>
                  ) : (
                    <Text type="secondary" className="text-xs">
                      —
                    </Text>
                  ),
              },
            ]}
          />
        )}
      </Card>

      <Modal
        open={Boolean(previewItem)}
        onCancel={() => setPreviewItem(null)}
        title={previewItem?.title || 'Xem trước phim thành phẩm'}
        footer={[
          <Button key="close" type="primary" onClick={() => setPreviewItem(null)}>
            Đóng
          </Button>,
        ]}
        width={840}
        centered
        destroyOnClose
      >
        {previewItem?.outputVideoPath && (
          <ZorenVideoPlayer
            filePath={previewItem.outputVideoPath}
            autoPlay
            maxHeightClass="max-h-[500px]"
          />
        )}
      </Modal>

      <TikTokPublishModal
        open={Boolean(tiktokItem)}
        onClose={() => setTiktokItem(null)}
        videoFilePath={tiktokItem?.outputVideoPath || ''}
        defaultTitle={tiktokItem?.title || ''}
        transcriptSample={tiktokItem?.translatedSample || ''}
        targetLang={targetLang}
      />
    </div>
  );
};
