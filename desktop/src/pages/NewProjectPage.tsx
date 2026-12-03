import React, { useMemo, useState } from 'react';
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
  CloudUploadOutlined,
  FolderOpenOutlined,
  PlayCircleOutlined,
  SoundOutlined,
  WalletOutlined,
} from '@ant-design/icons';
import { apiClient } from '@/lib/api';
import { useAuthStore } from '@/store/useAuthStore';
import type { SelectedVideoFile } from '@/types/electron';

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
  'Trích xuất & chuẩn hóa âm thanh từ video gốc',
  'Nhận diện lời thoại & khớp mốc thời gian',
  'Dịch thuật ngữ cảnh đa ngôn ngữ bằng AI',
  'Tổng hợp giọng lồng tiếng & giữ nhạc nền gốc',
  'Ghép phụ đề & xuất video thành phẩm vào máy tính',
];

export const NewProjectPage: React.FC<{
  onNavigate: (tab: string) => void;
}> = ({ onNavigate }) => {
  const { message } = AntdApp.useApp();
  const { user, defaultExportDir, setDefaultExportDir, addLocalProject, refreshProfile } =
    useAuthStore();

  const [step, setStep] = useState(0);
  const [selectedFile, setSelectedFile] = useState<SelectedVideoFile | null>(
    null
  );
  const [durationSec, setDurationSec] = useState<number>(60);
  const [estimatedMinutes, setEstimatedMinutes] = useState<number>(1);
  const [projectTitle, setProjectTitle] = useState('');
  const [sourceLang, setSourceLang] = useState('auto');
  const [targetLang, setTargetLang] = useState('en');
  const [voiceGender, setVoiceGender] = useState<'female' | 'male'>('female');
  const [audioMode, setAudioMode] = useState<'dubbing' | 'subtitle_only'>(
    'dubbing'
  );
  const [burnSubtitles, setBurnSubtitles] = useState(true);
  const [hideOriginalSub, setHideOriginalSub] = useState(true);
  const [exportDir, setExportDir] = useState(defaultExportDir);

  // Tiến trình bước 3
  const [progress, setProgress] = useState(0);
  const [stageIndex, setStageIndex] = useState(0);
  const [running, setRunning] = useState(false);
  const [processError, setProcessError] = useState<string | null>(null);
  const [outputFilePath, setOutputFilePath] = useState<string>('');

  const remainingMinutes = user?.so_phut_con_lai ?? 0;
  const hasEnoughMinutes = remainingMinutes >= estimatedMinutes;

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

    setProcessError(null);
    setStep(2);
    setRunning(true);
    setStageIndex(0);
    setProgress(10);

    try {
      // 1. Xin tạm giữ số dư phút từ Backend Server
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

      // 2. Trích xuất âm thanh nén nhẹ ngay trên máy bằng FFmpeg
      setStageIndex(0);
      setProgress(25);
      const { audioBase64 } = await window.zorenDesktop.extractAudioForAi(
        selectedFile.path
      );

      // 3. Gửi âm thanh nén lên Backend AI Gateway (Nhận diện giọng nói + Dịch đa ngôn ngữ)
      setStageIndex(1);
      setProgress(48);
      const aiRes = await apiClient.post(
        '/desktop/ai/process-audio',
        {
          jobToken,
          audioBase64,
          fileName: selectedFile.name,
          sourceLang,
          targetLang,
        },
        { timeout: 180000 }
      );
      const aiData = aiRes.data?.data;
      if (!aiRes.data?.success || !aiData) {
        throw new Error(aiRes.data?.message || 'Dịch lời thoại AI chưa thành công.');
      }

      // 4. Chuẩn bị xuất video & phụ đề trực tiếp trên máy người dùng bằng FFmpeg
      setStageIndex(3);
      setProgress(75);
      const rendered = await window.zorenDesktop.renderFinalVideo({
        videoPath: selectedFile.path,
        exportDir,
        projectTitle: projectTitle || selectedFile.name,
        burnSubtitles,
        segments: aiData.segments || [],
      });
      setOutputFilePath(rendered.outputVideoPath);

      // 5. Quyết toán trừ phút chính thức trên Backend Server & làm mới số dư
      setStageIndex(4);
      setProgress(95);
      await apiClient.post('/desktop/jobs/commit', {
        jobToken,
        actualMinutes: aiData.actualMinutes || estimatedMinutes,
        title: projectTitle || selectedFile.name,
      });
      await refreshProfile().catch(() => {});

      setProgress(100);
      setRunning(false);
      addLocalProject({
        id: aiData.jobId || `proj_${Date.now()}`,
        title: projectTitle || selectedFile.name,
        sourceFile: selectedFile.path,
        exportDir,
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
      const errMsg =
        err?.response?.data?.message ||
        err?.message ||
        'Quá trình xử lý gặp sự cố. Số dư phút của bạn không bị trừ.';
      setProcessError(errMsg);
      message.error(errMsg);
    }
  };

  const handleOpenExportFolder = async () => {
    if (window.zorenDesktop) {
      await window.zorenDesktop.openPath(exportDir);
    } else {
      message.info(`Thư mục lưu file: ${exportDir}`);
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

            {selectedFile && (
              <Descriptions
                bordered
                size="small"
                column={1}
                className="rounded-xl overflow-hidden"
              >
                <Descriptions.Item label="Tên tệp">{selectedFile.name}</Descriptions.Item>
                <Descriptions.Item label="Đường dẫn">{selectedFile.path}</Descriptions.Item>
                <Descriptions.Item label="Dung lượng">{formattedFileSize}</Descriptions.Item>
                <Descriptions.Item label="Dự kiến sử dụng">
                  <Tag color="cyan">{estimatedMinutes} phút</Tag>
                </Descriptions.Item>
              </Descriptions>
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
                <Form.Item label="Tên dự án">
                  <Input
                    value={projectTitle}
                    onChange={(e) => setProjectTitle(e.target.value)}
                    placeholder="Nhập tên dự án video..."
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
                  <Form.Item label="Giọng đọc lồng tiếng" className="!mb-0">
                    <Radio.Group
                      value={voiceGender}
                      onChange={(e) => setVoiceGender(e.target.value)}
                      optionType="button"
                      buttonStyle="solid"
                      className="w-full"
                    >
                      <Radio.Button value="female" className="w-1/2 text-center">
                        Giọng Nữ tự nhiên
                      </Radio.Button>
                      <Radio.Button value="male" className="w-1/2 text-center">
                        Giọng Nam trầm ấm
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
                </div>

                <div>
                  <Text className="text-xs text-slate-400 block mb-1.5">
                    Thư mục lưu thành phẩm trên máy
                  </Text>
                  <Space.Compact className="w-full">
                    <Input value={exportDir} readOnly size="middle" />
                    <Button
                      icon={<FolderOpenOutlined />}
                      onClick={handlePickExportDir}
                    >
                      Đổi
                    </Button>
                  </Space.Compact>
                </div>

                <div className="rounded-2xl bg-cyan-500/[0.07] border border-cyan-500/25 p-4 flex items-center justify-between">
                  <div>
                    <div className="text-xs text-slate-400">Ước tính sử dụng</div>
                    <div className="text-lg font-bold text-cyan-300">{estimatedMinutes} phút</div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-slate-400">Số dư hiện có</div>
                    <div className="text-sm font-semibold text-emerald-400">{remainingMinutes} phút</div>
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

      {/* BƯỚC 3: TIẾN TRÌNH XỬ LÝ REALTIME */}
      {step === 2 && (
        <Card className="zoren-card">
          <div className="max-w-2xl mx-auto py-6 space-y-6">
            <div className="text-center space-y-2">
              <Title level={4} className="!text-white !mb-0">
                Đang xử lý: {projectTitle}
              </Title>
              <Text type="secondary">
                {PIPELINE_STAGES[stageIndex]}
              </Text>
            </div>

            <Progress
              percent={progress}
              status={processError ? 'exception' : running ? 'active' : 'success'}
              strokeColor={{ '0%': '#22d3ee', '100%': '#6366f1' }}
              size={['100%', 14]}
            />

            {processError && (
              <Alert
                type="error"
                showIcon
                message="Xử lý chưa hoàn tất"
                description={processError}
                action={
                  <Button size="small" onClick={() => setStep(1)}>
                    Quay lại cấu hình
                  </Button>
                }
              />
            )}

            <div className="space-y-2.5">
              {PIPELINE_STAGES.map((label, idx) => {
                const done = idx < stageIndex || progress === 100;
                const active = idx === stageIndex && progress < 100;
                return (
                  <div
                    key={label}
                    className={`flex items-center justify-between px-4 py-3 rounded-xl border ${
                      done
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : active
                          ? 'bg-cyan-500/10 border-cyan-400/40 text-cyan-200'
                          : 'bg-slate-900/60 border-slate-800 text-slate-500'
                    }`}
                  >
                    <span className="text-sm font-medium">
                      0{idx + 1}. {label}
                    </span>
                    {done ? (
                      <CheckCircleOutlined className="text-emerald-400" />
                    ) : active ? (
                      <Tag color="processing">Đang chạy</Tag>
                    ) : (
                      <Tag>Chờ</Tag>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </Card>
      )}

      {/* BƯỚC 4: HOÀN TẤT & MỞ THƯ MỤC LƯU */}
      {step === 3 && (
        <Card className="zoren-card">
          <Result
            status="success"
            title="Xuất bản video chuyển ngữ thành công!"
            subTitle={`Thành phẩm MP4 và phụ đề .SRT của dự án "${projectTitle}" đã được lưu trực tiếp vào máy tính của bạn: ${outputFilePath || exportDir}`}
            extra={[
              <Button
                key="open"
                type="primary"
                size="large"
                icon={<FolderOpenOutlined />}
                onClick={handleOpenExportFolder}
              >
                Mở thư mục chứa file
              </Button>,
              <Button
                key="new"
                size="large"
                onClick={() => {
                  setSelectedFile(null);
                  setProjectTitle('');
                  setProgress(0);
                  setStep(0);
                }}
              >
                Tạo dự án mới
              </Button>,
            ]}
          />
        </Card>
      )}
    </div>
  );
};
