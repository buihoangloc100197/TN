import React, { useState } from 'react';
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Divider,
  Form,
  Input,
  Space,
  Steps,
  Tabs,
  Typography,
} from 'antd';
import {
  CheckCircleOutlined,
  GoogleOutlined,
  KeyOutlined,
  LockOutlined,
  MailOutlined,
  SafetyCertificateOutlined,
  SoundOutlined,
  UserOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons';
import { apiClient, API_BASE_URL } from '@/lib/api';
import { useAuthStore } from '@/store/useAuthStore';
import type { ZorenUserProfile } from '@/types/electron';

const { Title, Text, Paragraph } = Typography;

type AuthMode = 'login' | 'register' | 'forgot';

export const AuthGate: React.FC = () => {
  const { message } = AntdApp.useApp();
  const setSession = useAuthStore((s) => s.setSession);

  const [mode, setMode] = useState<AuthMode>('login');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Quên mật khẩu 2 bước (0 = nhập email, 1 = nhập OTP + mật khẩu mới)
  const [forgotStep, setForgotStep] = useState<0 | 1>(0);
  const [forgotEmail, setForgotEmail] = useState('');

  const [loginForm] = Form.useForm();
  const [registerForm] = Form.useForm();
  const [forgotRequestForm] = Form.useForm();
  const [forgotResetForm] = Form.useForm();

  const handleLogin = async (values: {
    identifier: string;
    password: string;
  }) => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await apiClient.post('/auth/login', {
        username: values.identifier.trim(),
        password: values.password,
        deviceInfo: 'ZOREN Studio Desktop (Windows)',
        clientType: 'desktop',
      });
      const payload = res.data?.data;
      if (res.data?.success && payload?.sessionToken && payload?.user) {
        if (payload.user.vai_tro === 'quan_tri_vien') {
          setErrorMsg(
            'Tài khoản Quản trị viên chỉ dùng để quản lý hệ thống tại Cổng Quản trị (https://adzoren.lhutech.click), không được phép đăng nhập vào ứng dụng xử lý video ZOREN Studio Desktop.'
          );
          return;
        }
        await setSession(payload.sessionToken, payload.user as ZorenUserProfile);
        message.success(
          `Chào mừng ${payload.user.ho_ten || payload.user.ten_dang_nhap} quay trở lại!`
        );
      } else {
        setErrorMsg(res.data?.message || 'Đăng nhập không thành công.');
      }
    } catch (err: any) {
      setErrorMsg(
        err?.response?.data?.message ||
          'Không thể kết nối máy chủ hoặc thông tin đăng nhập không chính xác.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (values: {
    fullName: string;
    username: string;
    email: string;
    password: string;
  }) => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await apiClient.post('/auth/register', {
        fullName: values.fullName.trim(),
        username: values.username.trim(),
        email: values.email.trim().toLowerCase(),
        password: values.password,
      });

      if (res.data?.success) {
        message.success('Tạo tài khoản thành công! Vui lòng đăng nhập.');
        loginForm.setFieldsValue({ identifier: values.username.trim() });
        registerForm.resetFields();
        setMode('login');
      } else {
        setErrorMsg(res.data?.message || 'Không thể tạo tài khoản.');
      }
    } catch (err: any) {
      setErrorMsg(
        err?.response?.data?.message ||
          'Không thể đăng ký. Lưu ý mỗi địa chỉ Gmail chỉ được tạo duy nhất 1 tài khoản.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleRequestOtp = async (values: { email: string }) => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const email = values.email.trim().toLowerCase();
      const res = await apiClient.post('/auth/forgot-password', { email });
      if (res.data?.success) {
        setForgotEmail(email);
        setForgotStep(1);
        message.success('Đã gửi mã OTP 6 chữ số tới Gmail của bạn (hiệu lực 5 phút).');
      } else {
        setErrorMsg(res.data?.message || 'Không thể gửi mã OTP.');
      }
    } catch (err: any) {
      setErrorMsg(
        err?.response?.data?.message ||
          'Không tìm thấy tài khoản gắn với email này.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (values: {
    otpCode: string;
    newPassword: string;
  }) => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await apiClient.post('/auth/reset-password-otp', {
        email: forgotEmail,
        otpCode: values.otpCode.trim(),
        newPassword: values.newPassword,
      });
      if (res.data?.success) {
        message.success('Đặt lại mật khẩu thành công! Hãy đăng nhập bằng mật khẩu mới.');
        setForgotStep(0);
        forgotRequestForm.resetFields();
        forgotResetForm.resetFields();
        setMode('login');
      } else {
        setErrorMsg(res.data?.message || 'Mã OTP không hợp lệ hoặc đã hết hạn.');
      }
    } catch (err: any) {
      setErrorMsg(
        err?.response?.data?.message ||
          'Mã OTP không hợp lệ hoặc đã hết hạn.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleDesktopAuth = async () => {
    setErrorMsg(null);
    const webAuthUrl = `${API_BASE_URL.replace(/\/api\/v1\/?$/, '')}/api/v1/auth/google/desktop-start`;
    if (window.zorenDesktop) {
      await window.zorenDesktop.openExternal(webAuthUrl);
      message.info(
        'Đã mở trình duyệt mặc định để xác thực Google. Hoàn tất đăng nhập trên trình duyệt để tự động quay lại ZOREN Studio.'
      );
    } else {
      window.open(webAuthUrl, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#0b0f19] flex items-center justify-center p-6 relative overflow-hidden">
      {/* Ambient subtle glows */}
      <div className="pointer-events-none absolute -top-32 -left-24 w-[460px] h-[460px] rounded-full bg-cyan-500/10 blur-[130px]" />
      <div className="pointer-events-none absolute -bottom-32 -right-24 w-[460px] h-[460px] rounded-full bg-indigo-500/15 blur-[130px]" />

      <div className="relative z-10 w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Cột trái: Giới thiệu thương hiệu ZOREN Studio */}
        <div className="lg:col-span-6 space-y-6 pr-0 lg:pr-6">
          <div className="inline-flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-400 to-indigo-500 flex items-center justify-center shadow-lg shadow-cyan-500/25">
              <VideoCameraOutlined className="text-xl text-slate-950" />
            </div>
            <div>
              <div className="text-2xl font-extrabold tracking-tight text-white leading-none">
                ZOREN <span className="text-cyan-400">Studio</span>
              </div>
              <Text type="secondary" className="text-xs">
                Ứng dụng Chuyển ngữ &amp; Lồng tiếng Video AI
              </Text>
            </div>
          </div>

          <div>
            <Title level={2} className="!text-white !mb-3 !leading-snug">
              Chuyển ngữ video đa ngôn ngữ, giữ trọn cảm xúc gốc ngay trên máy tính.
            </Title>
            <Paragraph className="!text-slate-400 !text-sm !leading-relaxed">
              Đăng nhập tài khoản ZOREN để bắt đầu dịch lời thoại, lồng tiếng tự nhiên,
              tạo phụ đề đồng bộ và xuất bản video chất lượng cao trực tiếp về máy tính của bạn.
            </Paragraph>
          </div>

          <Space direction="vertical" size={14} className="w-full">
            {[
              {
                icon: <SoundOutlined className="text-cyan-400 text-base" />,
                title: 'Lồng tiếng đa ngôn ngữ tự nhiên',
                desc: 'Hỗ trợ Tiếng Việt, Anh, Nhật, Hàn, Trung và giữ nguyên nhạc nền gốc.',
              },
              {
                icon: <CheckCircleOutlined className="text-emerald-400 text-base" />,
                title: 'Lưu thành phẩm ngay trên máy tính',
                desc: 'Xuất file MP4 sắc nét kèm phụ đề .SRT nhanh chóng, không giới hạn dung lượng.',
              },
              {
                icon: <SafetyCertificateOutlined className="text-violet-400 text-base" />,
                title: 'Bảo mật tài khoản đồng bộ',
                desc: 'Mỗi địa chỉ Gmail hợp lệ liên kết duy nhất 1 tài khoản an toàn.',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="flex items-start gap-3.5 p-3.5 rounded-2xl bg-[#121827]/90 border border-slate-800/80"
              >
                <div className="w-9 h-9 rounded-xl bg-slate-900 border border-slate-700/70 flex items-center justify-center shrink-0">
                  {item.icon}
                </div>
                <div>
                  <div className="text-sm font-semibold text-slate-100">{item.title}</div>
                  <div className="text-xs text-slate-400 mt-0.5">{item.desc}</div>
                </div>
              </div>
            ))}
          </Space>
        </div>

        {/* Cột phải: Ant Design Auth Card */}
        <div className="lg:col-span-6">
          <Card className="zoren-card shadow-2xl" bodyStyle={{ padding: '28px 30px' }}>
            <Tabs
              activeKey={mode}
              onChange={(key) => {
                setMode(key as AuthMode);
                setErrorMsg(null);
              }}
              centered
              items={[
                { key: 'login', label: 'Đăng nhập' },
                { key: 'register', label: 'Tạo tài khoản' },
                { key: 'forgot', label: 'Quên mật khẩu' },
              ]}
            />

            {errorMsg && (
              <Alert
                type="error"
                showIcon
                closable
                onClose={() => setErrorMsg(null)}
                message={errorMsg}
                className="mb-4"
              />
            )}

            {/* TAB 1: ĐĂNG NHẬP */}
            {mode === 'login' && (
              <div>
                <Form
                  form={loginForm}
                  layout="vertical"
                  size="large"
                  onFinish={handleLogin}
                  requiredMark={false}
                >
                  <Form.Item
                    label="Tên đăng nhập hoặc Gmail"
                    name="identifier"
                    rules={[
                      { required: true, message: 'Vui lòng nhập tên đăng nhập hoặc email' },
                    ]}
                  >
                    <Input
                      prefix={<UserOutlined className="text-slate-400" />}
                      placeholder="Nhập tên đăng nhập..."
                    />
                  </Form.Item>

                  <Form.Item
                    label="Mật khẩu"
                    name="password"
                    rules={[{ required: true, message: 'Vui lòng nhập mật khẩu' }]}
                  >
                    <Input.Password
                      prefix={<LockOutlined className="text-slate-400" />}
                      placeholder="Nhập mật khẩu..."
                    />
                  </Form.Item>

                  <div className="flex justify-end -mt-2 mb-4">
                    <Button
                      type="link"
                      size="small"
                      className="!p-0"
                      onClick={() => {
                        setMode('forgot');
                        setErrorMsg(null);
                      }}
                    >
                      Quên mật khẩu?
                    </Button>
                  </div>

                  <Button
                    type="primary"
                    htmlType="submit"
                    block
                    loading={loading}
                    size="large"
                  >
                    Đăng nhập vào ZOREN Studio
                  </Button>
                </Form>

                <Divider plain className="!text-xs !text-slate-500">
                  Hoặc tiếp tục với
                </Divider>

                <Button
                  icon={<GoogleOutlined />}
                  size="large"
                  block
                  onClick={handleGoogleDesktopAuth}
                >
                  Đăng nhập bằng tài khoản Google
                </Button>
              </div>
            )}

            {/* TAB 2: TẠO TÀI KHOẢN */}
            {mode === 'register' && (
              <Form
                form={registerForm}
                layout="vertical"
                size="large"
                onFinish={handleRegister}
                requiredMark={false}
              >
                <Form.Item
                  label="Họ và tên"
                  name="fullName"
                  rules={[{ required: true, message: 'Vui lòng nhập họ và tên' }]}
                >
                  <Input
                    prefix={<UserOutlined className="text-slate-400" />}
                    placeholder="Nguyễn Văn A"
                  />
                </Form.Item>

                <Form.Item
                  label="Tên đăng nhập"
                  name="username"
                  rules={[
                    { required: true, message: 'Vui lòng nhập tên đăng nhập' },
                    {
                      pattern: /^[a-zA-Z0-9_]{3,24}$/,
                      message: '3–24 ký tự gồm chữ, số và dấu gạch dưới',
                    },
                  ]}
                >
                  <Input
                    prefix={<UserOutlined className="text-slate-400" />}
                    placeholder="vd: zoren_creator"
                  />
                </Form.Item>

                <Form.Item
                  label="Địa chỉ Gmail hợp lệ"
                  name="email"
                  extra="Mỗi địa chỉ Gmail chỉ liên kết duy nhất 1 tài khoản."
                  rules={[
                    { required: true, message: 'Vui lòng nhập địa chỉ Gmail' },
                    { type: 'email', message: 'Địa chỉ email không hợp lệ' },
                  ]}
                >
                  <Input
                    prefix={<MailOutlined className="text-slate-400" />}
                    placeholder="tenban@gmail.com"
                  />
                </Form.Item>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Form.Item
                    label="Mật khẩu"
                    name="password"
                    rules={[
                      { required: true, message: 'Nhập mật khẩu' },
                      { min: 6, message: 'Tối thiểu 6 ký tự' },
                    ]}
                  >
                    <Input.Password
                      prefix={<LockOutlined className="text-slate-400" />}
                      placeholder="Tối thiểu 6 ký tự"
                    />
                  </Form.Item>

                  <Form.Item
                    label="Xác nhận mật khẩu"
                    name="confirmPassword"
                    dependencies={['password']}
                    rules={[
                      { required: true, message: 'Nhập lại mật khẩu' },
                      ({ getFieldValue }) => ({
                        validator(_, value) {
                          if (!value || getFieldValue('password') === value) {
                            return Promise.resolve();
                          }
                          return Promise.reject(new Error('Mật khẩu không khớp'));
                        },
                      }),
                    ]}
                  >
                    <Input.Password
                      prefix={<LockOutlined className="text-slate-400" />}
                      placeholder="Nhập lại mật khẩu"
                    />
                  </Form.Item>
                </div>

                <Button
                  type="primary"
                  htmlType="submit"
                  block
                  loading={loading}
                  size="large"
                >
                  Tạo tài khoản mới
                </Button>
              </Form>
            )}

            {/* TAB 3: QUÊN MẬT KHẨU (OTP) */}
            {mode === 'forgot' && (
              <div className="space-y-4">
                <Steps
                  size="small"
                  current={forgotStep}
                  items={[
                    { title: 'Nhận mã OTP' },
                    { title: 'Đặt mật khẩu mới' },
                  ]}
                />

                {forgotStep === 0 ? (
                  <Form
                    form={forgotRequestForm}
                    layout="vertical"
                    size="large"
                    onFinish={handleRequestOtp}
                    requiredMark={false}
                  >
                    <Form.Item
                      label="Gmail đã đăng ký tài khoản"
                      name="email"
                      rules={[
                        { required: true, message: 'Vui lòng nhập email' },
                        { type: 'email', message: 'Email không hợp lệ' },
                      ]}
                    >
                      <Input
                        prefix={<MailOutlined className="text-slate-400" />}
                        placeholder="tenban@gmail.com"
                      />
                    </Form.Item>
                    <Button
                      type="primary"
                      htmlType="submit"
                      block
                      loading={loading}
                      size="large"
                    >
                      Gửi mã xác thực OTP qua Gmail
                    </Button>
                  </Form>
                ) : (
                  <Form
                    form={forgotResetForm}
                    layout="vertical"
                    size="large"
                    onFinish={handleResetPassword}
                    requiredMark={false}
                  >
                    <Alert
                      type="info"
                      showIcon
                      message={`Mã OTP đã được gửi tới ${forgotEmail}`}
                      className="mb-4"
                    />
                    <Form.Item
                      label="Mã OTP (6 chữ số)"
                      name="otpCode"
                      rules={[
                        { required: true, message: 'Nhập mã OTP từ Gmail' },
                        { len: 6, message: 'Mã OTP gồm đúng 6 chữ số' },
                      ]}
                    >
                      <Input
                        prefix={<KeyOutlined className="text-slate-400" />}
                        placeholder="123456"
                        maxLength={6}
                      />
                    </Form.Item>
                    <Form.Item
                      label="Mật khẩu mới"
                      name="newPassword"
                      rules={[
                        { required: true, message: 'Nhập mật khẩu mới' },
                        { min: 6, message: 'Tối thiểu 6 ký tự' },
                      ]}
                    >
                      <Input.Password
                        prefix={<LockOutlined className="text-slate-400" />}
                        placeholder="Tối thiểu 6 ký tự"
                      />
                    </Form.Item>
                    <Space className="w-full" direction="vertical">
                      <Button
                        type="primary"
                        htmlType="submit"
                        block
                        loading={loading}
                        size="large"
                      >
                        Xác nhận đổi mật khẩu
                      </Button>
                      <Button
                        type="text"
                        block
                        onClick={() => setForgotStep(0)}
                      >
                        Quay lại nhập email khác
                      </Button>
                    </Space>
                  </Form>
                )}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
};
