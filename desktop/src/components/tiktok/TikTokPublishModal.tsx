import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  App as AntdApp,
  Button,
  Form,
  Input,
  Modal,
  Progress,
  Radio,
  Result,
  Select,
  Space,
  Spin,
  Switch,
  Tag,
  Typography,
} from 'antd';
import {
  CheckCircleOutlined,
  CloudUploadOutlined,
  LinkOutlined,
  ThunderboltOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons';
import { apiClient } from '@/lib/api';

const { Text } = Typography;

const PRIVACY_LABELS: Record<string, string> = {
  PUBLIC_TO_EVERYONE: 'Công khai (Mọi người)',
  FOLLOWER_OF_CREATOR: 'Người theo dõi kênh',
  MUTUAL_FOLLOW_FRIENDS: 'Bạn bè (Follow lẫn nhau)',
  SELF_ONLY: 'Chỉ mình tôi (Riêng tư)',
};

function buildTrendingCaption(rawTitle: string): string {
  const cleanTitle = (rawTitle || '').trim();
  // Công thức 3 tầng chuẩn thuật toán TikTok (đúng 5 hashtag: 2 ngách + 2 khám phá + 1 xu hướng, không spam)
  const lower = cleanTitle.toLowerCase();
  const isAnime = /漫剧|动漫|anime|hoạt hình|tu tiên|hệ thống|huyền huyễn/.test(lower);
  const nicheTags = isAnime
    ? ['#hoathinh3d', '#truyenai']
    : ['#phimngantrungquoc', '#reviewphim'];
  const midTags = ['#vietsub', '#longtieng'];
  const broadTag = '#xuhuong';
  const tags = [...nicheTags, ...midTags, broadTag].join(' ');
  if (!cleanTitle) return tags;
  return `${cleanTitle}\n\n${tags}`.trim();
}

interface TikTokPublishModalProps {
  open: boolean;
  onClose: () => void;
  videoFilePath: string;
  defaultTitle?: string;
  transcriptSample?: string;
  targetLang?: string;
}

export const TikTokPublishModal: React.FC<TikTokPublishModalProps> = ({
  open,
  onClose,
  videoFilePath,
  defaultTitle = '',
  transcriptSample = '',
  targetLang = 'vi',
}) => {
  const { message } = AntdApp.useApp();
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [connected, setConnected] = useState(false);
  const [channelName, setChannelName] = useState('');
  const [privacyOptions, setPrivacyOptions] = useState<string[]>([
    'PUBLIC_TO_EVERYONE',
    'FOLLOWER_OF_CREATOR',
    'MUTUAL_FOLLOW_FRIENDS',
    'SELF_ONLY',
  ]);
  const [creatorSupportedPublic, setCreatorSupportedPublic] = useState(true);

  const [mode, setMode] = useState<'direct' | 'draft'>('direct');
  const [caption, setCaption] = useState(() => buildTrendingCaption(defaultTitle));
  // Chuẩn TikTok Direct Post UX Guidelines: KHÔNG chọn sẵn quyền riêng tư, người dùng bắt buộc tự chọn
  const [privacyLevel, setPrivacyLevel] = useState('');
  // Chuẩn TikTok Direct Post UX Guidelines: các quyền tương tác (Comment/Duet/Stitch) mặc định TẮT (unchecked)
  const [disableComment, setDisableComment] = useState(true);
  const [disableDuet, setDisableDuet] = useState(true);
  const [disableStitch, setDisableStitch] = useState(true);
  // Khai báo nội dung thương mại (Commercial Content Disclosure — bắt buộc theo TikTok Direct Post Audit)
  const [commercialDisclosure, setCommercialDisclosure] = useState(false);
  const [yourBrand, setYourBrand] = useState(false);
  const [brandedContent, setBrandedContent] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [generatingCaption, setGeneratingCaption] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [uploadStageText, setUploadStageText] = useState('');
  const [publishedSuccess, setPublishedSuccess] = useState(false);
  const [publishedPartCount, setPublishedPartCount] = useState(1);
  const [videoDurationSec, setVideoDurationSec] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadTikTokState = useCallback(async () => {
    setLoadingStatus(true);
    setErrorMsg(null);
    try {
      const res = await apiClient.get('/tiktok/status');
      const d = res.data?.data;
      setConfigured(Boolean(d?.configured));
      setConnected(Boolean(d?.connected));
      setChannelName(d?.profile?.displayName || '');

      if (d?.connected) {
        const infoRes = await apiClient.get('/tiktok/creator-info').catch(() => null);
        const info = infoRes?.data?.data;
        if (info?.creatorNickname) {
          setChannelName(info.creatorNickname);
        }
        if (Array.isArray(info?.privacyLevelOptions) && info.privacyLevelOptions.length > 0) {
          const apiOpts: string[] = info.privacyLevelOptions;
          const hasPublic = apiOpts.includes('PUBLIC_TO_EVERYONE');
          setCreatorSupportedPublic(hasPublic);
          const mergedOpts = Array.from(
            new Set(['PUBLIC_TO_EVERYONE', ...apiOpts, 'SELF_ONLY'])
          );
          setPrivacyOptions(mergedOpts);
          // Không tự chọn sẵn quyền riêng tư theo đúng quy chuẩn TikTok Direct Post Audit
          setPrivacyLevel('');
        }
      }
    } catch (err: any) {
      setErrorMsg(
        err?.response?.data?.message || 'Không thể kiểm tra trạng thái kết nối TikTok.'
      );
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  const handleGenerateAiCaption = useCallback(async () => {
    setGeneratingCaption(true);
    try {
      const res = await apiClient.post('/tiktok/generate-caption', {
        title: defaultTitle,
        transcriptSample,
        targetLang,
      });
      const aiCaption = res.data?.data?.caption;
      if (aiCaption) {
        setCaption(aiCaption);
      }
    } catch {
      setCaption(buildTrendingCaption(defaultTitle));
    } finally {
      setGeneratingCaption(false);
    }
  }, [defaultTitle, transcriptSample, targetLang]);

  useEffect(() => {
    if (open) {
      setCaption(buildTrendingCaption(defaultTitle));
      setPublishedSuccess(false);
      setPublishedPartCount(1);
      setUploading(false);
      setUploadPercent(0);
      setUploadStageText('');
      setErrorMsg(null);
      loadTikTokState();
      handleGenerateAiCaption();
      if (videoFilePath && window.zorenDesktop?.probeVideo) {
        window.zorenDesktop
          .probeVideo(videoFilePath)
          .then((res) => setVideoDurationSec(Number(res?.durationSec || 0)))
          .catch(() => setVideoDurationSec(0));
      } else {
        setVideoDurationSec(0);
      }
    }
  }, [open, defaultTitle, videoFilePath, loadTikTokState, handleGenerateAiCaption]);

  useEffect(() => {
    const onConnected = () => {
      if (open) loadTikTokState();
    };
    window.addEventListener('zoren:tiktok-connected', onConnected);
    return () => window.removeEventListener('zoren:tiktok-connected', onConnected);
  }, [open, loadTikTokState]);

  useEffect(() => {
    if (!window.zorenDesktop?.onTiktokUploadProgress) return;
    return window.zorenDesktop.onTiktokUploadProgress((p) => {
      const scaled = Math.min(85, Math.round(15 + (p.percent / 100) * 70));
      setUploadPercent(scaled);
      setUploadStageText(
        `Đang tải tệp MP4 lên TikTok (${p.percent}% — phần ${p.chunkIndex}/${p.totalChunks})...`
      );
    });
  }, []);

  const handleConnectTikTok = async () => {
    setErrorMsg(null);
    try {
      const res = await apiClient.post('/tiktok/connect-url');
      const authUrl = res.data?.data?.authUrl;
      if (!authUrl) {
        throw new Error('Không nhận được đường dẫn xác thực TikTok.');
      }
      if (window.zorenDesktop) {
        await window.zorenDesktop.openExternal(authUrl);
      } else {
        window.open(authUrl, '_blank', 'noopener,noreferrer');
      }
      message.info(
        'Đã mở trình duyệt để cấp quyền TikTok. Hoàn tất trên trình duyệt để tự động quay lại ZOREN Studio.'
      );
    } catch (err: any) {
      setErrorMsg(
        err?.response?.data?.message ||
          err?.message ||
          'Không thể khởi tạo kết nối TikTok.'
      );
    }
  };

  const handleStartPublish = async () => {
    if (!window.zorenDesktop) {
      setErrorMsg('Tính năng upload trực tiếp chỉ hỗ trợ trên ứng dụng ZOREN Studio Desktop.');
      return;
    }
    if (!videoFilePath) {
      setErrorMsg('Không tìm thấy đường dẫn tệp video MP4 cần đăng.');
      return;
    }

    setErrorMsg(null);
    setUploading(true);
    setUploadPercent(3);
    setUploadStageText('Đang kiểm tra thời lượng & chuẩn bị tệp video cho TikTok...');

    const tempFilesToClean: string[] = [];
    try {
      const stat = await window.zorenDesktop.statFile(videoFilePath);
      if (!stat.exists || stat.sizeBytes <= 0) {
        throw new Error('Tệp video MP4 không tồn tại hoặc đã bị di chuyển.');
      }

      // Tự động cắt thành các phần <= 9 phút (540s) nếu video dài hơn giới hạn 10 phút của TikTok API
      const splitRes = await window.zorenDesktop.splitVideoForTiktok(videoFilePath, 540);
      const parts = splitRes?.parts || [];
      if (parts.length === 0) {
        throw new Error('Không thể chuẩn bị tệp video để tải lên TikTok.');
      }
      for (const p of parts) {
        if (p.isTemp) tempFilesToClean.push(p.filePath);
      }

      setPublishedPartCount(parts.length);

      for (const part of parts) {
        const partLabel =
          parts.length > 1 ? `Phần ${part.index}/${part.total}` : 'video';
        const baseProgress = Math.round(((part.index - 1) / parts.length) * 100);
        setUploadPercent(Math.max(5, baseProgress + 3));
        setUploadStageText(
          `Đang khởi tạo phiên đăng ${partLabel} trên TikTok API...`
        );

        const partCaption =
          parts.length > 1
            ? `[Phần ${part.index}/${part.total}] ${caption.trim()}`
            : caption.trim();

        const initRes = await apiClient.post('/tiktok/publish/init', {
          mode,
          fileSizeBytes: part.sizeBytes,
          title: partCaption,
          privacyLevel,
          disableComment,
          disableDuet,
          disableStitch,
          brandContentToggle: brandedContent,
          brandOrganicToggle: yourBrand,
        });

        const initData = initRes.data?.data;
        if (!initRes.data?.success || !initData?.uploadUrl || !initData?.publishId) {
          throw new Error(
            initRes.data?.message || `Không nhận được phiên tải lên cho ${partLabel}.`
          );
        }

        setUploadStageText(`Đang tải ${partLabel} trực tiếp từ máy bạn lên TikTok...`);
        await window.zorenDesktop.uploadFileToTiktok({
          filePath: part.filePath,
          uploadUrl: initData.uploadUrl,
          chunkSize: initData.chunkSize,
          totalChunkCount: initData.totalChunkCount,
        });

        setUploadStageText(`TikTok đang kiểm duyệt & hoàn tất ${partLabel}...`);
        for (let attempt = 0; attempt < 16; attempt++) {
          await new Promise((r) => setTimeout(r, 2500));
          const stRes = await apiClient.post('/tiktok/publish/status', {
            publishId: initData.publishId,
          });
          const status = stRes.data?.data?.status;
          const failReason = stRes.data?.data?.failReason;

          if (status === 'PUBLISH_COMPLETE' || status === 'SEND_TO_USER_INBOX') {
            break;
          }
          if (status === 'FAILED') {
            throw new Error(
              failReason || `TikTok báo xử lý ${partLabel} thất bại.`
            );
          }
        }

        const doneProgress = Math.round((part.index / parts.length) * 100);
        setUploadPercent(Math.min(99, doneProgress));
      }

      setUploadPercent(100);
      setUploading(false);
      setPublishedSuccess(true);
      message.success(
        parts.length > 1
          ? `Đã tự động cắt và gửi trọn bộ ${parts.length} phần lên TikTok thành công!`
          : mode === 'draft'
            ? 'Đã đẩy video vào Hộp thư TikTok (Thông báo hệ thống) thành công!'
            : 'Đã đăng video trực tiếp lên kênh TikTok thành công!'
      );
    } catch (err: any) {
      setUploading(false);
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Không thể tải video lên TikTok.';
      setErrorMsg(msg);
    } finally {
      if (tempFilesToClean.length > 0 && window.zorenDesktop?.cleanupTempFiles) {
        window.zorenDesktop.cleanupTempFiles(tempFilesToClean).catch(() => {});
      }
    }
  };

  return (
    <Modal
      open={open}
      onCancel={uploading ? undefined : onClose}
      closable={!uploading}
      maskClosable={!uploading}
      title={
        <Space>
          <VideoCameraOutlined className="text-cyan-400" />
          <span>Đăng video lên kênh TikTok</span>
        </Space>
      }
      footer={
        publishedSuccess
          ? [
              <Button key="done" type="primary" onClick={onClose}>
                Đóng
              </Button>,
            ]
          : connected
            ? [
                <Button key="cancel" disabled={uploading} onClick={onClose}>
                  Đóng
                </Button>,
                <Button
                  key="publish"
                  type="primary"
                  icon={<CloudUploadOutlined />}
                  loading={uploading}
                  disabled={
                    mode === 'direct' &&
                    (!privacyLevel ||
                      (commercialDisclosure && !yourBrand && !brandedContent))
                  }
                  onClick={handleStartPublish}
                >
                  {mode === 'draft' ? 'Đẩy vào Bản nháp TikTok' : 'Đăng trực tiếp lên TikTok'}
                </Button>,
              ]
            : [
                <Button key="close" onClick={onClose}>
                  Đóng
                </Button>,
              ]
      }
      centered
      width={560}
    >
      <Spin spinning={loadingStatus}>
        {publishedSuccess ? (
          <Result
            status="success"
            title={
              publishedPartCount > 1
                ? `Đã gửi trọn bộ ${publishedPartCount} phần lên TikTok thành công!`
                : mode === 'draft'
                  ? 'Đã đẩy video vào Hộp thư TikTok!'
                  : 'Đã đăng video lên kênh TikTok!'
            }
            subTitle={
              mode === 'draft'
                ? 'Mở app TikTok điện thoại → tab Hộp thư (Inbox) → mục Thông báo hệ thống để mở từng phần và bấm Đăng.'
                : `Video đã được gửi trực tiếp lên kênh ${channelName || 'TikTok của bạn'} (kiểm tra tab Ổ khóa 🔒 nếu chọn Chỉ mình tôi).`
            }
          />
        ) : !configured ? (
          <Alert
            type="warning"
            showIcon
            message="Máy chủ chưa cấu hình khóa TikTok API"
            description="Vui lòng cấu hình TIKTOK_CLIENT_KEY và TIKTOK_CLIENT_SECRET trong biến môi trường máy chủ Backend để kích hoạt tính năng đăng TikTok."
          />
        ) : !connected ? (
          <div className="py-5 text-center space-y-4">
            <div className="text-slate-200 text-sm">
              Bạn chưa kết nối kênh TikTok với tài khoản ZOREN Studio.
            </div>
            <Text type="secondary" className="block text-xs">
              Chỉ cần kết nối 1 lần duy nhất để đăng trực tiếp video hoặc đẩy vào Bản nháp TikTok.
            </Text>
            {errorMsg && <Alert type="error" showIcon message={errorMsg} />}
            <Button
              type="primary"
              size="large"
              icon={<LinkOutlined />}
              onClick={handleConnectTikTok}
            >
              Kết nối kênh TikTok ngay
            </Button>
          </div>
        ) : (
          <div className="space-y-4 py-1">
            <div className="rounded-xl bg-[#0c1324] border border-emerald-500/30 px-3.5 py-2.5 flex items-center justify-between text-xs">
              <Space>
                <CheckCircleOutlined className="text-emerald-400" />
                <span className="text-slate-300">Kênh đã kết nối:</span>
                <strong className="text-white">{channelName || 'Kênh TikTok'}</strong>
              </Space>
              <Tag color="green" className="m-0">
                Sẵn sàng
              </Tag>
            </div>

            {videoDurationSec > 540 && (
              <Alert
                type="info"
                showIcon
                message={`Tự động chia thành ${Math.ceil(videoDurationSec / 540)} phần (≤ 9 phút/phần)`}
                description={`Video dài ${Math.floor(videoDurationSec / 60)}:${String(videoDurationSec % 60).padStart(2, '0')} (vượt giới hạn 10 phút của TikTok API). ZOREN Studio sẽ tự cắt siêu tốc không giảm chất lượng, gắn [Phần 1/${Math.ceil(videoDurationSec / 540)}] và đăng lần lượt lên TikTok.`}
              />
            )}

            {errorMsg && (
              <Alert
                type="error"
                showIcon
                closable
                onClose={() => setErrorMsg(null)}
                message={errorMsg}
              />
            )}

            <Form layout="vertical" size="middle">
              <Form.Item label="Chế độ đăng tải">
                <Radio.Group
                  value={mode}
                  onChange={(e) => setMode(e.target.value)}
                  disabled={uploading}
                  optionType="button"
                  buttonStyle="solid"
                  className="w-full"
                >
                  <Radio.Button value="direct" className="w-1/2 text-center">
                    Đăng trực tiếp lên kênh
                  </Radio.Button>
                  <Radio.Button value="draft" className="w-1/2 text-center">
                    Đẩy vào Bản nháp (Inbox)
                  </Radio.Button>
                </Radio.Group>
              </Form.Item>

              {mode === 'direct' && (
                <>
                  <Form.Item
                    label={
                      <div className="w-full flex items-center justify-between gap-2">
                        <span>Mô tả &amp; Hashtag chuẩn thuật toán TikTok (3 tầng)</span>
                        <Button
                          type="link"
                          size="small"
                          icon={<ThunderboltOutlined />}
                          loading={generatingCaption}
                          disabled={uploading}
                          onClick={handleGenerateAiCaption}
                          className="!p-0 text-xs"
                        >
                          AI viết lại hashtag
                        </Button>
                      </div>
                    }
                  >
                    <Input.TextArea
                      rows={4}
                      maxLength={2200}
                      showCount
                      disabled={uploading || generatingCaption}
                      value={caption}
                      onChange={(e) => setCaption(e.target.value)}
                      placeholder="AI đang phân tích nội dung video để tạo câu mở đầu thu hút & 5 hashtag chuẩn thuật toán TikTok..."
                    />
                  </Form.Item>

                  <Form.Item
                    label="Quyền riêng tư (Bắt buộc chọn)"
                    required
                    extra={
                      !creatorSupportedPublic && privacyLevel === 'PUBLIC_TO_EVERYONE' ? (
                        <span className="text-[11px] text-amber-300">
                          Lưu ý: Nếu kênh TikTok đang bật chế độ Tài khoản riêng tư hoặc App đang ở Sandbox chưa duyệt Production, TikTok có thể từ chối Công khai — hãy tắt Tài khoản riêng tư trên TikTok hoặc chọn Chỉ mình tôi khi test Sandbox.
                        </span>
                      ) : undefined
                    }
                  >
                    <Select
                      value={privacyLevel || undefined}
                      placeholder="Chọn chế độ hiển thị video (bắt buộc)"
                      onChange={setPrivacyLevel}
                      disabled={uploading}
                      options={privacyOptions.map((opt) => ({
                        value: opt,
                        label: PRIVACY_LABELS[opt] || opt,
                        disabled: brandedContent && opt === 'SELF_ONLY',
                      }))}
                    />
                  </Form.Item>

                  <div className="rounded-xl bg-[#0c111f] border border-slate-800 p-3 space-y-2.5 text-xs">
                    <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                      Quyền tương tác người xem (Mặc định tắt — Chọn để bật)
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-300">Cho phép bình luận (Allow Comment)</span>
                      <Switch
                        size="small"
                        checked={!disableComment}
                        onChange={(checked) => setDisableComment(!checked)}
                        disabled={uploading}
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-300">Cho phép Duet (Allow Duet)</span>
                      <Switch
                        size="small"
                        checked={!disableDuet}
                        onChange={(checked) => setDisableDuet(!checked)}
                        disabled={uploading}
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-300">Cho phép Stitch (Allow Stitch)</span>
                      <Switch
                        size="small"
                        checked={!disableStitch}
                        onChange={(checked) => setDisableStitch(!checked)}
                        disabled={uploading}
                      />
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#0c111f] border border-slate-800 p-3 space-y-2 text-xs mt-3">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-200 font-medium">
                        Khai báo nội dung thương mại (Commercial Content Disclosure)
                      </span>
                      <Switch
                        size="small"
                        checked={commercialDisclosure}
                        onChange={(checked) => {
                          setCommercialDisclosure(checked);
                          if (!checked) {
                            setYourBrand(false);
                            setBrandedContent(false);
                          }
                        }}
                        disabled={uploading}
                      />
                    </div>
                    {commercialDisclosure && (
                      <div className="pl-2 pt-1 space-y-2 border-l border-cyan-500/30">
                        <div className="flex items-center justify-between">
                          <span className="text-slate-300">
                            Thương hiệu của bạn (Your Brand — quảng bá sản phẩm/dịch vụ riêng)
                          </span>
                          <Switch
                            size="small"
                            checked={yourBrand}
                            onChange={setYourBrand}
                            disabled={uploading}
                          />
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-300">
                            Nội dung có thương hiệu (Branded Content — hợp tác nhãn hàng)
                          </span>
                          <Switch
                            size="small"
                            checked={brandedContent}
                            onChange={(checked) => {
                              setBrandedContent(checked);
                              if (checked && privacyLevel === 'SELF_ONLY') {
                                setPrivacyLevel('PUBLIC_TO_EVERYONE');
                              }
                            }}
                            disabled={uploading}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="mt-3 rounded-lg bg-slate-900/70 border border-slate-800 px-3 py-2 text-[11px] text-slate-400 leading-relaxed">
                    Bằng việc bấm đăng tải, bạn đồng ý với{' '}
                    {brandedContent ? (
                      <>
                        <span className="text-cyan-300">
                          Chính sách Nội dung Thương hiệu (Branded Content Policy)
                        </span>{' '}
                        và{' '}
                      </>
                    ) : null}
                    <span className="text-cyan-300">
                      Xác nhận Sử dụng Âm nhạc của TikTok (TikTok&apos;s Music Usage Confirmation)
                    </span>
                    . Video có thể mất vài phút để xử lý và hiển thị trên kênh TikTok của bạn.
                  </div>
                </>
              )}
            </Form>

            {uploading && (
              <div className="rounded-xl bg-cyan-500/10 border border-cyan-500/30 p-3 space-y-2">
                <div className="text-xs text-cyan-200">{uploadStageText}</div>
                <Progress
                  percent={uploadPercent}
                  status="active"
                  strokeColor="#22d3ee"
                  size="small"
                />
              </div>
            )}
          </div>
        )}
      </Spin>
    </Modal>
  );
};
