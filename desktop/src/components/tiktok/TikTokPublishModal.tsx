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
  const [privacyLevel, setPrivacyLevel] = useState('PUBLIC_TO_EVERYONE');
  const [disableComment, setDisableComment] = useState(false);
  const [disableDuet, setDisableDuet] = useState(false);
  const [disableStitch, setDisableStitch] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [generatingCaption, setGeneratingCaption] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [uploadStageText, setUploadStageText] = useState('');
  const [publishedSuccess, setPublishedSuccess] = useState(false);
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
          setPrivacyLevel(hasPublic ? 'PUBLIC_TO_EVERYONE' : apiOpts[0]);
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
      setUploading(false);
      setUploadPercent(0);
      setUploadStageText('');
      setErrorMsg(null);
      loadTikTokState();
      handleGenerateAiCaption();
    }
  }, [open, defaultTitle, loadTikTokState, handleGenerateAiCaption]);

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
    setUploadPercent(5);
    setUploadStageText('Đang kiểm tra tệp video MP4 trên máy...');

    try {
      const stat = await window.zorenDesktop.statFile(videoFilePath);
      if (!stat.exists || stat.sizeBytes <= 0) {
        throw new Error('Tệp video MP4 không tồn tại hoặc đã bị di chuyển.');
      }

      setUploadPercent(12);
      setUploadStageText('Đang khởi tạo phiên đăng bài trên TikTok API...');
      const initRes = await apiClient.post('/tiktok/publish/init', {
        mode,
        fileSizeBytes: stat.sizeBytes,
        title: caption.trim(),
        privacyLevel,
        disableComment,
        disableDuet,
        disableStitch,
      });

      const initData = initRes.data?.data;
      if (!initRes.data?.success || !initData?.uploadUrl || !initData?.publishId) {
        throw new Error(
          initRes.data?.message || 'Không nhận được phiên tải lên từ TikTok.'
        );
      }

      setUploadPercent(15);
      setUploadStageText('Đang tải tệp MP4 trực tiếp từ máy bạn lên máy chủ TikTok...');
      await window.zorenDesktop.uploadFileToTiktok({
        filePath: videoFilePath,
        uploadUrl: initData.uploadUrl,
        chunkSize: initData.chunkSize,
        totalChunkCount: initData.totalChunkCount,
      });

      setUploadPercent(90);
      setUploadStageText('TikTok đã nhận video — đang chờ TikTok xử lý xuất bản...');

      // Đối soát trạng thái với TikTok (tối đa 12 lần * 2.5s = 30s)
      let finalOk = false;
      for (let attempt = 0; attempt < 12; attempt++) {
        await new Promise((r) => setTimeout(r, 2500));
        const stRes = await apiClient.post('/tiktok/publish/status', {
          publishId: initData.publishId,
        });
        const status = stRes.data?.data?.status;
        const failReason = stRes.data?.data?.failReason;

        if (status === 'PUBLISH_COMPLETE' || status === 'SEND_TO_USER_INBOX') {
          finalOk = true;
          break;
        }
        if (status === 'FAILED') {
          throw new Error(
            failReason || 'TikTok báo xử lý video thất bại. Vui lòng thử lại.'
          );
        }
      }

      setUploadPercent(100);
      setUploading(false);
      setPublishedSuccess(true);
      message.success(
        mode === 'draft'
          ? 'Đã đẩy video vào Hộp thư Bản nháp TikTok thành công!'
          : finalOk
            ? 'Đã đăng video trực tiếp lên kênh TikTok thành công!'
            : 'TikTok đã nhận video và đang hoàn tất hiển thị trên kênh của bạn!'
      );
    } catch (err: any) {
      setUploading(false);
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Không thể tải video lên TikTok.';
      setErrorMsg(msg);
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
              mode === 'draft'
                ? 'Đã đẩy video vào Bản nháp TikTok!'
                : 'Đã đăng video lên kênh TikTok!'
            }
            subTitle={
              mode === 'draft'
                ? 'Mở ứng dụng TikTok trên điện thoại → mục Hộp thư / Thông báo để kiểm tra và bấm Đăng.'
                : `Video đã được gửi trực tiếp lên kênh ${channelName || 'TikTok của bạn'}.`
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
                    label="Quyền riêng tư"
                    extra={
                      !creatorSupportedPublic && privacyLevel === 'PUBLIC_TO_EVERYONE' ? (
                        <span className="text-[11px] text-amber-300">
                          Lưu ý: Nếu kênh TikTok đang bật chế độ Tài khoản riêng tư hoặc App đang ở Sandbox chưa duyệt Production, TikTok có thể từ chối Công khai — hãy tắt Tài khoản riêng tư trên TikTok hoặc chọn Chỉ mình tôi khi test Sandbox.
                        </span>
                      ) : undefined
                    }
                  >
                    <Select
                      value={privacyLevel}
                      onChange={setPrivacyLevel}
                      disabled={uploading}
                      options={privacyOptions.map((opt) => ({
                        value: opt,
                        label: PRIVACY_LABELS[opt] || opt,
                      }))}
                    />
                  </Form.Item>

                  <div className="rounded-xl bg-[#0c111f] border border-slate-800 p-3 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-300">Tắt bình luận (Comment)</span>
                      <Switch
                        size="small"
                        checked={disableComment}
                        onChange={setDisableComment}
                        disabled={uploading}
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-300">Tắt Duet</span>
                      <Switch
                        size="small"
                        checked={disableDuet}
                        onChange={setDisableDuet}
                        disabled={uploading}
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-300">Tắt Stitch</span>
                      <Switch
                        size="small"
                        checked={disableStitch}
                        onChange={setDisableStitch}
                        disabled={uploading}
                      />
                    </div>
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
