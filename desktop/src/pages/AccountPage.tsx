import React, { useState } from 'react';
import {
  App as AntdApp,
  Button,
  Card,
  Col,
  Descriptions,
  Form,
  Input,
  Row,
  Tag,
  Typography,
} from 'antd';
import { LockOutlined, LogoutOutlined, UserOutlined } from '@ant-design/icons';
import { apiClient } from '@/lib/api';
import { useAuthStore } from '@/store/useAuthStore';

const { Title, Text } = Typography;

export const AccountPage: React.FC = () => {
  const { message } = AntdApp.useApp();
  const { user, clearSession } = useAuthStore();
  const [changingPass, setChangingPass] = useState(false);
  const [passForm] = Form.useForm();

  const handleChangePassword = async (values: {
    currentPassword: string;
    newPassword: string;
  }) => {
    setChangingPass(true);
    try {
      const res = await apiClient.post('/auth/change-password', {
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
    try {
      await apiClient.post('/auth/logout');
    } catch {
      // ignore network errors on logout
    }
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
    </div>
  );
};
