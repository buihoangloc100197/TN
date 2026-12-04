import React, { useMemo, useState } from 'react';
import {
  App as AntdApp,
  Button,
  Card,
  Checkbox,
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
  DeleteOutlined,
  EditOutlined,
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
  const { localProjects, renameLocalProject, removeLocalProject } = useAuthStore();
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
  const [renamingProject, setRenamingProject] = useState<LocalExportProject | null>(null);
  const [renameInput, setRenameInput] = useState('');
  const [deletingProject, setDeletingProject] = useState<LocalExportProject | null>(null);
  const [deleteDiskFile, setDeleteDiskFile] = useState(false);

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

  const handleConfirmRename = async () => {
    if (!renamingProject) return;
    const clean = renameInput.trim();
    if (!clean) {
      message.warning('Vui lòng nhập tên video mới.');
      return;
    }
    const oldPath = await resolveProjectVideoPath(renamingProject);
    let nextPath = oldPath || renamingProject.outputVideoPath;
    if (oldPath && window.zorenDesktop?.renameProjectFile) {
      const res = await window.zorenDesktop.renameProjectFile({
        oldVideoPath: oldPath,
        newTitle: clean,
      });
      if (res?.renamed && res.newVideoPath) {
        nextPath = res.newVideoPath;
      }
    }
    renameLocalProject(renamingProject.id, clean, nextPath);
    setRenamingProject(null);
    message.success('Đã đổi tên video thành công!');
  };

  const handleConfirmDelete = async () => {
    if (!deletingProject) return;
    if (deleteDiskFile && window.zorenDesktop?.deleteProjectFile) {
      const targetPath = await resolveProjectVideoPath(deletingProject);
      if (targetPath) {
        await window.zorenDesktop.deleteProjectFile({ videoPath: targetPath });
      }
    }
    removeLocalProject(deletingProject.id);
    setDeletingProject(null);
    setDeleteDiskFile(false);
    message.success('Đã xóa dự án video.');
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
            scroll={{ x: 'max-content' }}
            pagination={{ pageSize: 8 }}
            columns={[
              {
                title: 'Tên dự án',
                dataIndex: 'title',
                key: 'title',
                width: 280,
                render: (t) => (
                  <Text strong className="block max-w-[260px] break-words">
                    {t}
                  </Text>
                ),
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
                  <Space size={6} wrap>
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
                      icon={<EditOutlined />}
                      onClick={() => {
                        setRenamingProject(r);
                        setRenameInput(r.title);
                      }}
                    >
                      Sửa tên
                    </Button>
                    <Button
                      size="small"
                      icon={<FolderOpenOutlined />}
                      onClick={() => handleOpenFolder(r.outputVideoPath || r.exportDir)}
                    >
                      Thư mục
                    </Button>
                    <Button
                      size="small"
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() => {
                        setDeletingProject(r);
                        setDeleteDiskFile(false);
                      }}
                    >
                      Xóa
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

      <Modal
        open={Boolean(renamingProject)}
        onCancel={() => setRenamingProject(null)}
        onOk={handleConfirmRename}
        okText="Lưu tên mới"
        cancelText="Hủy"
        title="Sửa tên video"
        centered
      >
        <div className="space-y-2 py-2">
          <Text type="secondary" className="text-xs block">
            Đổi cả tên hiển thị trong ứng dụng và tên tệp .mp4 / .srt trên máy tính.
          </Text>
          <Input
            value={renameInput}
            onChange={(e) => setRenameInput(e.target.value)}
            onPressEnter={handleConfirmRename}
            placeholder="Nhập tên video mới..."
            autoFocus
          />
        </div>
      </Modal>

      <Modal
        open={Boolean(deletingProject)}
        onCancel={() => setDeletingProject(null)}
        onOk={handleConfirmDelete}
        okText="Xóa video"
        okButtonProps={{ danger: true }}
        cancelText="Hủy"
        title="Xác nhận xóa video"
        centered
      >
        <div className="space-y-3 py-2">
          <p className="text-slate-300 text-sm m-0">
            Bạn có chắc muốn xóa dự án{' '}
            <strong className="text-white">{deletingProject?.title}</strong> khỏi danh sách?
          </p>
          <Checkbox
            checked={deleteDiskFile}
            onChange={(e) => setDeleteDiskFile(e.target.checked)}
          >
            <span className="text-xs text-rose-300">
              Xóa luôn tệp .mp4 và .srt trên ổ cứng máy tính
            </span>
          </Checkbox>
        </div>
      </Modal>
    </div>
  );
};
