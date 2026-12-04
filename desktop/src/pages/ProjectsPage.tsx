import React, { useMemo, useState } from 'react';
import {
  App as AntdApp,
  Button,
  Card,
  Empty,
  Input,
  Modal,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import {
  CloudUploadOutlined,
  FolderOpenOutlined,
  PlayCircleOutlined,
  PlusCircleOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { useAuthStore } from '@/store/useAuthStore';
import { TikTokPublishModal } from '@/components/tiktok/TikTokPublishModal';
import type { LocalExportProject } from '@/types/electron';

const { Title, Text } = Typography;

export const ProjectsPage: React.FC<{
  onNavigate: (tab: string) => void;
}> = ({ onNavigate }) => {
  const { message } = AntdApp.useApp();
  const localProjects = useAuthStore((s) => s.localProjects);
  const [keyword, setKeyword] = useState('');
  const [previewVideo, setPreviewVideo] = useState<{
    title: string;
    videoPath: string;
    exportDir: string;
  } | null>(null);
  const [tiktokTarget, setTiktokTarget] = useState<{
    title: string;
    videoPath: string;
    targetLang: string;
  } | null>(null);

  const resolveProjectVideoPath = async (
    p: LocalExportProject
  ): Promise<string | null> => {
    if (!window.zorenDesktop?.statFile) return p.outputVideoPath || null;
    const candidates: string[] = [];
    if (p.outputVideoPath) candidates.push(p.outputVideoPath);
    const cleanSpace = (p.title || 'zoren_video')
      .replace(/[<>:"/\\|?*]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);
    const cleanUnderscore = (p.title || 'zoren_video')
      .replace(/[<>:"/\\|?*]+/g, '_')
      .replace(/\s+/g, '_')
      .slice(0, 80);
    if (p.exportDir) {
      candidates.push(`${p.exportDir}\\${cleanSpace}.mp4`);
      candidates.push(`${p.exportDir}\\${cleanSpace}_zoren.mp4`);
      candidates.push(`${p.exportDir}\\${cleanUnderscore}_zoren.mp4`);
      candidates.push(`${p.exportDir}\\${cleanUnderscore}.mp4`);
    }
    for (const c of candidates) {
      const st = await window.zorenDesktop.statFile(c);
      if (st?.exists) return c;
    }
    return null;
  };

  const handleOpenPreview = async (p: LocalExportProject) => {
    const resolved = await resolveProjectVideoPath(p);
    if (!resolved) {
      message.warning(
        'Không tìm thấy tệp video MP4 trên máy (có thể tệp đã bị di chuyển hoặc xóa).'
      );
      return;
    }
    setPreviewVideo({
      title: p.title,
      videoPath: resolved,
      exportDir: p.exportDir,
    });
  };

  const handleOpenTikTok = async (p: LocalExportProject) => {
    const resolved = await resolveProjectVideoPath(p);
    if (!resolved) {
      message.warning('Không tìm thấy tệp video MP4 trên máy để đăng lên TikTok.');
      return;
    }
    setTiktokTarget({
      title: p.title,
      videoPath: resolved,
      targetLang: p.targetLang || 'vi',
    });
  };

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return localProjects;
    return localProjects.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.targetLang.toLowerCase().includes(q)
    );
  }, [localProjects, keyword]);

  const handleOpenFolder = async (dir: string) => {
    if (window.zorenDesktop) {
      await window.zorenDesktop.openPath(dir);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <Title level={4} className="!text-white !mb-0.5">
            Dự án của tôi
          </Title>
          <Text type="secondary" className="text-xs">
            Toàn bộ video thành phẩm được lưu trực tiếp trên máy tính của bạn.
          </Text>
        </div>
        <Space>
          <Input
            prefix={<SearchOutlined className="text-slate-400" />}
            placeholder="Tìm theo tên dự án..."
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            allowClear
          />
          <Button
            type="primary"
            icon={<PlusCircleOutlined />}
            onClick={() => onNavigate('new-project')}
          >
            Dự án mới
          </Button>
        </Space>
      </div>

      <Card className="zoren-card">
        {filtered.length === 0 ? (
          <Empty
            description="Không có dự án nào."
            image={Empty.PRESENTED_IMAGE_SIMPLE}
          />
        ) : (
          <Table<LocalExportProject>
            rowKey="id"
            dataSource={filtered}
            pagination={{ pageSize: 8 }}
            columns={[
              {
                title: 'Tên dự án',
                dataIndex: 'title',
                key: 'title',
                render: (t) => <Text strong>{t}</Text>,
              },
              {
                title: 'Chuyển ngữ',
                key: 'lang',
                render: (_, r) => (
                  <Tag color="cyan">
                    {r.sourceLang.toUpperCase()} → {r.targetLang.toUpperCase()}
                  </Tag>
                ),
              },
              {
                title: 'Chế độ',
                dataIndex: 'voiceMode',
                key: 'voiceMode',
                render: (m) =>
                  m === 'dubbing' ? 'Lồng tiếng AI' : 'Phụ đề giữ âm gốc',
              },
              {
                title: 'Số phút',
                dataIndex: 'minutesUsed',
                key: 'minutesUsed',
                render: (m) => `${m} phút`,
              },
              {
                title: 'Thư mục lưu',
                dataIndex: 'exportDir',
                key: 'exportDir',
                ellipsis: true,
              },
              {
                title: 'Thao tác',
                key: 'action',
                render: (_, r) => (
                  <Space size={6}>
                    <Button
                      size="small"
                      type="primary"
                      ghost
                      icon={<PlayCircleOutlined />}
                      onClick={() => handleOpenPreview(r)}
                    >
                      Xem
                    </Button>
                    <Button
                      size="small"
                      icon={<CloudUploadOutlined />}
                      onClick={() => handleOpenTikTok(r)}
                    >
                      TikTok
                    </Button>
                    <Button
                      size="small"
                      icon={<FolderOpenOutlined />}
                      onClick={() => handleOpenFolder(r.outputVideoPath || r.exportDir)}
                    >
                      Mở thư mục
                    </Button>
                  </Space>
                ),
              },
            ]}
          />
        )}
      </Card>

      <Modal
        open={Boolean(previewVideo)}
        onCancel={() => setPreviewVideo(null)}
        title={previewVideo?.title || 'Xem trước video thành phẩm'}
        footer={[
          <Button
            key="open"
            icon={<FolderOpenOutlined />}
            onClick={() =>
              previewVideo &&
              handleOpenFolder(previewVideo.videoPath || previewVideo.exportDir)
            }
          >
            Mở tệp trong thư mục
          </Button>,
          <Button key="close" type="primary" onClick={() => setPreviewVideo(null)}>
            Đóng
          </Button>,
        ]}
        width={840}
        centered
        destroyOnClose
      >
        {previewVideo?.videoPath && (
          <div className="rounded-xl overflow-hidden bg-black border border-slate-700 shadow-2xl">
            <video
              key={previewVideo.videoPath}
              src={`zoren-media://local?path=${encodeURIComponent(previewVideo.videoPath)}`}
              controls
              playsInline
              autoPlay
              className="w-full max-h-[500px] mx-auto bg-black"
            />
          </div>
        )}
      </Modal>

      <TikTokPublishModal
        open={Boolean(tiktokTarget)}
        onClose={() => setTiktokTarget(null)}
        videoFilePath={tiktokTarget?.videoPath || ''}
        defaultTitle={tiktokTarget?.title || ''}
        targetLang={tiktokTarget?.targetLang || 'vi'}
      />
    </div>
  );
};
