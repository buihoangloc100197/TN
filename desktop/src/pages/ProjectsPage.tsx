import React, { useMemo, useState } from 'react';
import {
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
  const localProjects = useAuthStore((s) => s.localProjects);
  const [keyword, setKeyword] = useState('');
  const [previewProject, setPreviewProject] = useState<LocalExportProject | null>(null);
  const [tiktokProject, setTiktokProject] = useState<LocalExportProject | null>(null);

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
                    {r.outputVideoPath && (
                      <Button
                        size="small"
                        type="primary"
                        ghost
                        icon={<PlayCircleOutlined />}
                        onClick={() => setPreviewProject(r)}
                      >
                        Xem
                      </Button>
                    )}
                    {r.outputVideoPath && (
                      <Button
                        size="small"
                        icon={<CloudUploadOutlined />}
                        onClick={() => setTiktokProject(r)}
                      >
                        TikTok
                      </Button>
                    )}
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
        open={Boolean(previewProject)}
        onCancel={() => setPreviewProject(null)}
        title={previewProject?.title || 'Xem trước video thành phẩm'}
        footer={[
          <Button
            key="open"
            icon={<FolderOpenOutlined />}
            onClick={() =>
              previewProject &&
              handleOpenFolder(previewProject.outputVideoPath || previewProject.exportDir)
            }
          >
            Mở tệp trong thư mục
          </Button>,
          <Button key="close" type="primary" onClick={() => setPreviewProject(null)}>
            Đóng
          </Button>,
        ]}
        width={820}
        centered
        destroyOnClose
      >
        {previewProject?.outputVideoPath && (
          <div className="rounded-xl overflow-hidden bg-black border border-slate-700">
            <video
              key={previewProject.outputVideoPath}
              src={`zoren-media://local?path=${encodeURIComponent(previewProject.outputVideoPath)}`}
              controls
              playsInline
              autoPlay
              className="w-full max-h-[480px] mx-auto bg-black"
            />
          </div>
        )}
      </Modal>

      <TikTokPublishModal
        open={Boolean(tiktokProject)}
        onClose={() => setTiktokProject(null)}
        videoFilePath={tiktokProject?.outputVideoPath || ''}
        defaultTitle={tiktokProject?.title || ''}
        targetLang={tiktokProject?.targetLang || 'vi'}
      />
    </div>
  );
};
