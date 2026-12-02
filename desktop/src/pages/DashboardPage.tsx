import React from 'react';
import {
  Button,
  Card,
  Col,
  Empty,
  Row,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
} from 'antd';
import {
  ClockCircleOutlined,
  FolderOpenOutlined,
  PlusCircleOutlined,
  ThunderboltOutlined,
  VideoCameraOutlined,
  WalletOutlined,
} from '@ant-design/icons';
import { useAuthStore } from '@/store/useAuthStore';
import type { LocalExportProject } from '@/types/electron';

const { Title, Text } = Typography;

export const DashboardPage: React.FC<{
  onNavigate: (tab: string) => void;
}> = ({ onNavigate }) => {
  const { user, localProjects, defaultExportDir } = useAuthStore();

  const handleOpenFolder = async (dir: string) => {
    if (window.zorenDesktop) {
      await window.zorenDesktop.openPath(dir);
    }
  };

  return (
    <div className="space-y-6">
      {/* Banner chào mừng + Nút hành động chính */}
      <Card
        className="zoren-card overflow-hidden"
        style={{
          background:
            'linear-gradient(135deg, rgba(14, 24, 46, 0.98) 0%, rgba(20, 32, 62, 0.95) 60%, rgba(15, 29, 54, 0.98) 100%)',
        }}
      >
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <Text className="text-cyan-400 text-xs font-semibold uppercase tracking-wider">
              Không gian làm việc ZOREN Studio
            </Text>
            <Title level={3} className="!text-white !mt-1 !mb-1">
              Xin chào, {user?.ho_ten || user?.ten_dang_nhap}
            </Title>
            <Text type="secondary">
              Chọn một video từ máy tính của bạn để bắt đầu dịch lời thoại, lồng tiếng đa ngôn ngữ và xuất file ngay trên máy.
            </Text>
          </div>
          <Space wrap>
            <Button
              type="primary"
              size="large"
              icon={<PlusCircleOutlined />}
              onClick={() => onNavigate('new-project')}
            >
              Tạo dự án video mới
            </Button>
            <Button
              size="large"
              icon={<WalletOutlined />}
              onClick={() => onNavigate('billing')}
            >
              Nạp thêm phút
            </Button>
          </Space>
        </div>
      </Card>

      {/* 3 thẻ thống kê chính */}
      <Row gutter={[16, 16]}>
        <Col xs={24} md={8}>
          <Card className="zoren-card">
            <Statistic
              title="Số dư phút khả dụng"
              value={user?.so_phut_con_lai ?? 0}
              suffix="phút"
              prefix={<ThunderboltOutlined className="text-emerald-400" />}
              valueStyle={{ color: '#34d399', fontWeight: 700 }}
            />
          </Card>
        </Col>
        <Col xs={24} md={8}>
          <Card className="zoren-card">
            <Statistic
              title="Dự án đã xuất trên máy"
              value={localProjects.length}
              suffix="video"
              prefix={<VideoCameraOutlined className="text-cyan-400" />}
              valueStyle={{ color: '#38bdf8', fontWeight: 700 }}
            />
          </Card>
        </Col>
        <Col xs={24} md={8}>
          <Card className="zoren-card">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <Text type="secondary" className="text-xs block mb-1">
                  Thư mục lưu thành phẩm mặc định
                </Text>
                <Text
                  className="text-slate-200 text-xs font-mono block truncate"
                  title={defaultExportDir}
                >
                  {defaultExportDir}
                </Text>
              </div>
              <Button
                size="small"
                icon={<FolderOpenOutlined />}
                onClick={() => handleOpenFolder(defaultExportDir)}
              >
                Mở
              </Button>
            </div>
          </Card>
        </Col>
      </Row>

      {/* Danh sách dự án gần đây */}
      <Card
        className="zoren-card"
        title={
          <Space>
            <ClockCircleOutlined className="text-cyan-400" />
            <span>Dự án xử lý gần đây</span>
          </Space>
        }
        extra={
          <Button type="link" onClick={() => onNavigate('projects')}>
            Xem tất cả
          </Button>
        }
      >
        {localProjects.length === 0 ? (
          <Empty
            description="Chưa có video nào được xuất trên máy tính này."
            image={Empty.PRESENTED_IMAGE_SIMPLE}
          >
            <Button
              type="primary"
              icon={<PlusCircleOutlined />}
              onClick={() => onNavigate('new-project')}
            >
              Tạo dự án đầu tiên
            </Button>
          </Empty>
        ) : (
          <Table<LocalExportProject>
            rowKey="id"
            pagination={false}
            dataSource={localProjects.slice(0, 5)}
            columns={[
              {
                title: 'Tên dự án',
                dataIndex: 'title',
                key: 'title',
                render: (text) => <Text strong>{text}</Text>,
              },
              {
                title: 'Ngôn ngữ',
                key: 'lang',
                render: (_, r) => (
                  <Tag color="cyan">
                    {r.sourceLang.toUpperCase()} → {r.targetLang.toUpperCase()}
                  </Tag>
                ),
              },
              {
                title: 'Thời lượng',
                dataIndex: 'minutesUsed',
                key: 'minutesUsed',
                render: (m) => `${m} phút`,
              },
              {
                title: 'Trạng thái',
                dataIndex: 'status',
                key: 'status',
                render: (status) =>
                  status === 'HOAN_THANH' ? (
                    <Tag color="success">Hoàn thành</Tag>
                  ) : (
                    <Tag color="processing">Đang xử lý</Tag>
                  ),
              },
              {
                title: 'Thao tác',
                key: 'action',
                render: (_, r) => (
                  <Button
                    size="small"
                    icon={<FolderOpenOutlined />}
                    onClick={() => handleOpenFolder(r.exportDir)}
                  >
                    Mở thư mục
                  </Button>
                ),
              },
            ]}
          />
        )}
      </Card>
    </div>
  );
};
