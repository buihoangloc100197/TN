import React, { useCallback, useEffect, useState } from 'react';
import {
  App as AntdApp,
  Button,
  Card,
  Col,
  Descriptions,
  Form,
  Input,
  Row,
  Space,
  Tag,
  Typography,
} from 'antd';
import {
  CheckCircleOutlined,
  DisconnectOutlined,
  LinkOutlined,
  LockOutlined,
  LogoutOutlined,
  UserOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons';
import { apiClient } from '@/lib/api';
import { useAuthStore } from '@/store/useAuthStore';

const { Title, Text } = Typography;

export const AccountPage: React.FC = () => {
  const { message } = AntdApp.useApp();
  const { user, clearSession } = useAuthStore();
  const [changingPass, setChangingPass] = useState(false);
  const [passForm] = Form.useForm();
  const [tiktokLoading, setTiktokLoading] = useState(false);
  const [tiktokState, setTiktokState] = useState<{
    configured: boolean;
    connected: boolean;
    displayName?: string;
  }>({ configured: true, connected: false });

  const loadTiktokStatus = useCallback(async () => {
    try {
      const res = await apiClient.get('/tiktok/status');
      const d = res.data?.data;
      setTiktokState({
        configured: Boolean(d?.configured),
        connected: Boolean(d?.connected),
        displayName: d?.profile?.displayName || '',
      });
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadTiktokStatus();
    const onConnected = () => loadTiktokStatus();
    window.addEventListener('zoren:tiktok-connected', onConnected);
    return () => window.removeEventListener('zoren:tiktok-connected', onConnected);
  }, [loadTiktokStatus]);

  const handleConnectTikTok = async () => {
    setTiktokLoading(true);
    try {
      const res = await apiClient.post('/tiktok/connect-url');
      const authUrl = res.data?.data?.authUrl;
      if (!authUrl) throw new Error('Không lấy được đường dẫn xác thực TikTok.');
      if (window.zorenDesktop) {
        await window.zorenDesktop.openExternal(authUrl);
      } else {
        window.open(authUrl, '_blank', 'noopener,noreferrer');
      }
      message.info('Đã mở trình duyệt để kết nối kênh TikTok của bạn.');
    } catch (err: any) {
      message.error(
        err?.response?.data?.message || 'Không thể kết nối TikTok.'
      );
    } finally {
      setTiktokLoading(false);
    }
  };

  const handleDisconnectTikTok = async () => {
    setTiktokLoading(true);
    try {
      await apiClient.delete('/tiktok/disconnect');
      setTiktokState((prev) => ({ ...prev, connected: false, displayName: '' }));
      message.success('Đã ngắt kết nối kênh TikTok.');
    } catch {
      message.error('Không thể ngắt kết nối kênh TikTok.');
    } finally {
      setTiktokLoading(false);
    }
  };

  const handleChangePassword = async (values: {
    currentPassword: string;
    newPassword: string;
  }) => {
    setChangingPass(true);
    try {
      const res = await apiClient.put('/auth/change-password', {
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      if (res.data?.success) {
        message.success('Đổi mật khẩu thành công!');
        passForm.resetFields();
      } else {
        message.error(res.data?.message || 'Không thể đổi mật khẩu.');
      }
    } catch (err: any) {
      message.error(
        err?.response?.data?.message || 'Mật khẩu hiện tại không chính xác.'
      );
    } finally {
      setChangingPass(false);
    }
  };

  const handleLogout = async () => {
    await clearSession();
    message.info('Đã đăng xuất khỏi ZOREN Studio.');
  };

  return (
    <div className="space-y-6">
      <div>
        <Title level={4} className="!text-white !mb-0.5">
          Hồ sơ &amp; Bảo mật tài khoản
        </Title>
        <Text type="secondary" className="text-xs">
          Quản lý thông tin tài khoản và bảo mật phiên đăng nhập của bạn.
        </Text>
      </div>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card
            className="zoren-card h-full"
            title={
              <span>
                <UserOutlined className="mr-2 text-cyan-400" />
                Thông tin tài khoản
              </span>
            }
          >
            <Descriptions column={1} bordered size="small">
              <Descriptions.Item label="Họ và tên">
                {user?.ho_ten || '—'}
              </Descriptions.Item>
              <Descriptions.Item label="Tên đăng nhập">
                @{user?.ten_dang_nhap}
              </Descriptions.Item>
              <Descriptions.Item label="Gmail liên kết">
                {user?.email}
              </Descriptions.Item>
              <Descriptions.Item label="Vai trò">
                <Tag color={user?.vai_tro === 'quan_tri_vien' ? 'gold' : 'cyan'}>
                  {user?.vai_tro === 'quan_tri_vien' ? 'Quản trị viên' : 'Thành viên'}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Số dư hiện tại">
                <Text strong className="text-emerald-400">
                  {user?.so_phut_con_lai ?? 0} phút
                </Text>
              </Descriptions.Item>
            </Descriptions>

            <div className="mt-6">
              <Button
                danger
                icon={<LogoutOutlined />}
                onClick={handleLogout}
                block
                size="large"
              >
                Đăng xuất khỏi thiết bị này
              </Button>
            </div>
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card
            className="zoren-card h-full"
            title={
              <span>
                <LockOutlined className="mr-2 text-cyan-400" />
                Đổi mật khẩu
              </span>
            }
          >
            <Form
              form={passForm}
              layout="vertical"
              onFinish={handleChangePassword}
              requiredMark={false}
            >
              <Form.Item
                label="Mật khẩu hiện tại"
                name="currentPassword"
                rules={[{ required: true, message: 'Nhập mật khẩu hiện tại' }]}
              >
                <Input.Password placeholder="••••••••" />
              </Form.Item>
              <Form.Item
                label="Mật khẩu mới"
                name="newPassword"
                rules={[
                  { required: true, message: 'Nhập mật khẩu mới' },
                  { min: 6, message: 'Tối thiểu 6 ký tự' },
                ]}
              >
                <Input.Password placeholder="Tối thiểu 6 ký tự" />
              </Form.Item>
              <Form.Item
                label="Xác nhận mật khẩu mới"
                name="confirmNewPassword"
                dependencies={['newPassword']}
                rules={[
                  { required: true, message: 'Xác nhận mật khẩu mới' },
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      if (!value || getFieldValue('newPassword') === value) {
                        return Promise.resolve();
                      }
                      return Promise.reject(new Error('Mật khẩu không khớp'));
                    },
                  }),
                ]}
              >
                <Input.Password placeholder="Nhập lại mật khẩu mới" />
              </Form.Item>
              <Button
                type="primary"
                htmlType="submit"
                loading={changingPass}
                block
                size="large"
              >
                Cập nhật mật khẩu
              </Button>
            </Form>
          </Card>
        </Col>
      </Row>

      <Card
        className="zoren-card"
        title={
          <span>
            <VideoCameraOutlined className="mr-2 text-cyan-400" />
            Liên kết kênh TikTok (Đăng video trực tiếp)
          </span>
        }
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            {tiktokState.connected ? (
              <Space>
                <CheckCircleOutlined className="text-emerald-400" />
                <Text className="text-white font-semibold">
                  Đã kết nối: {tiktokState.displayName || 'Kênh TikTok'}
                </Text>
                <Tag color="green">Sẵn sàng đăng bài</Tag>
              </Space>
            ) : (
              <Text className="text-slate-300">
                Chưa liên kết kênh TikTok. Kết nối ngay để đăng video trực tiếp hoặc đẩy vào Bản nháp sau khi xuất file.
              </Text>
            )}
          </div>
          <div>
            {tiktokState.connected ? (
              <Button
                danger
                icon={<DisconnectOutlined />}
                loading={tiktokLoading}
                onClick={handleDisconnectTikTok}
              >
                Ngắt kết nối
              </Button>
            ) : (
              <Button
                type="primary"
                icon={<LinkOutlined />}
                loading={tiktokLoading}
                onClick={handleConnectTikTok}
              >
                Kết nối kênh TikTok
              </Button>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
};
