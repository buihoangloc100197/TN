import React, { useEffect, useRef, useState } from 'react';
import {
  App as AntdApp,
  Avatar,
  Button,
  Dropdown,
  Layout,
  Menu,
  Space,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import {
  AppstoreOutlined,
  CloudDownloadOutlined,
  FolderOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  PlusCircleOutlined,
  ThunderboltOutlined,
  UserOutlined,
  VideoCameraOutlined,
  WalletOutlined,
} from '@ant-design/icons';
import { useAuthStore } from '@/store/useAuthStore';
import { DashboardPage } from '@/pages/DashboardPage';
import { NewProjectPage } from '@/pages/NewProjectPage';
import { ProjectsPage } from '@/pages/ProjectsPage';
import { BillingPage } from '@/pages/BillingPage';
import { AccountPage } from '@/pages/AccountPage';

const { Sider, Header, Content } = Layout;
const { Text } = Typography;

export const StudioShell: React.FC = () => {
  const { message } = AntdApp.useApp();
  const { user, clearSession, refreshProfile } = useAuthStore();
  const [collapsed, setCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [appVersion, setAppVersion] = useState('');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [activeJob, setActiveJob] = useState<{
    active: boolean;
    label: string;
    percent: number;
  }>({ active: false, label: '', percent: 0 });
  const manualCheckRef = useRef(false);

  useEffect(() => {
    window.zorenDesktop?.getAppInfo().then((info) => {
      if (info?.version) setAppVersion(info.version);
    }).catch(() => {});

    if (!window.zorenDesktop?.onUpdateStatus) return;
    return window.zorenDesktop.onUpdateStatus((payload) => {
      if (!manualCheckRef.current) return;
      if (payload.status === 'not-available') {
        manualCheckRef.current = false;
        setCheckingUpdate(false);
        message.success({
          key: 'zoren-update-check',
          content: 'Đây đã là phiên bản mới nhất!',
        });
      } else if (payload.status === 'available') {
        manualCheckRef.current = false;
        setCheckingUpdate(false);
        message.info({
          key: 'zoren-update-check',
          content: `Phát hiện phiên bản mới v${payload.version || ''} — đang tự động tải về...`,
        });
      } else if (payload.status === 'error') {
        manualCheckRef.current = false;
        setCheckingUpdate(false);
        message.warning({
          key: 'zoren-update-check',
          content: payload.message || 'Không thể kiểm tra bản cập nhật.',
        });
      }
    });
  }, [message]);

  const handleManualCheckUpdate = async () => {
    if (!window.zorenDesktop?.checkForUpdates) return;
    setCheckingUpdate(true);
    manualCheckRef.current = true;
    try {
      const res = await window.zorenDesktop.checkForUpdates();
      if (res?.status === 'dev-mode') {
        manualCheckRef.current = false;
        setCheckingUpdate(false);
        message.info({
          key: 'zoren-update-check',
          content: 'Đây là phiên bản phát triển cục bộ.',
        });
      } else if (res?.status === 'error') {
        manualCheckRef.current = false;
        setCheckingUpdate(false);
        message.warning({
          key: 'zoren-update-check',
          content: res.message || 'Không thể kiểm tra bản cập nhật.',
        });
      } else {
        // Fallback nếu sau 8 giây không có sự kiện trả về
        setTimeout(() => {
          if (manualCheckRef.current) {
            manualCheckRef.current = false;
            setCheckingUpdate(false);
            message.success({
              key: 'zoren-update-check',
              content: 'Đây đã là phiên bản mới nhất!',
            });
          }
        }, 8000);
      }
    } catch {
      manualCheckRef.current = false;
      setCheckingUpdate(false);
    }
  };

  // Tự động đồng bộ số dư phút mới nhất khi chuyển tab hoặc quay lại cửa sổ ứng dụng
  useEffect(() => {
    refreshProfile().catch(() => {});
  }, [activeTab, refreshProfile]);

  useEffect(() => {
    const onFocus = () => {
      refreshProfile().catch(() => {});
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshProfile]);

  const displayName = user?.ho_ten?.trim() || user?.ten_dang_nhap || 'Người dùng';

  const menuItems = [
    { key: 'dashboard', icon: <AppstoreOutlined />, label: 'Tổng quan' },
    {
      key: 'new-project',
      icon: <PlusCircleOutlined />,
      label: (
        <span className="flex items-center justify-between gap-2">
          <span>Tạo dự án mới</span>
          {activeJob.active && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-300 bg-cyan-500/20 border border-cyan-400/40 rounded-full px-1.5 py-0.5 leading-none">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
              {activeJob.percent}%
            </span>
          )}
        </span>
      ),
    },
    { key: 'projects', icon: <FolderOutlined />, label: 'Dự án của tôi' },
    { key: 'billing', icon: <WalletOutlined />, label: 'Nạp phút & Gói cước' },
    { key: 'account', icon: <UserOutlined />, label: 'Hồ sơ & Bảo mật' },
  ];

  return (
    <Layout className="min-h-screen">
      <Sider
        collapsible
        collapsed={collapsed}
        onCollapse={setCollapsed}
        breakpoint="lg"
        onBreakpoint={(broken) => setCollapsed(broken)}
        trigger={null}
        width={232}
        collapsedWidth={68}
        className="border-r border-slate-800/80 shrink-0"
      >
        <div className="h-16 flex items-center gap-2.5 px-5 border-b border-slate-800/80">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-400 to-indigo-500 flex items-center justify-center shrink-0">
            <VideoCameraOutlined className="text-slate-950 text-base" />
          </div>
          {!collapsed && (
            <span className="font-extrabold text-base tracking-tight text-white truncate">
              ZOREN <span className="text-cyan-400">Studio</span>
            </span>
          )}
        </div>

        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={[activeTab]}
          onClick={({ key }) => setActiveTab(key)}
          items={menuItems}
          className="mt-3 px-2"
        />
      </Sider>

      <Layout className="min-w-0">
        <Header className="!px-4 sm:!px-6 border-b border-slate-800/80 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              type="text"
              icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
              onClick={() => setCollapsed(!collapsed)}
              className="text-slate-300 shrink-0"
            />
            {activeJob.active && activeTab !== 'new-project' && (
              <button
                type="button"
                onClick={() => setActiveTab('new-project')}
                className="flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 text-xs font-medium transition-all truncate max-w-[360px]"
              >
                <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse shrink-0" />
                <span className="truncate">{activeJob.label}</span>
                <span className="font-bold text-cyan-300 shrink-0">
                  {activeJob.percent}%
                </span>
                <span className="text-[11px] text-cyan-400 underline shrink-0 hidden md:inline">
                  Xem tiến trình
                </span>
              </button>
            )}
          </div>

          <Space size={12}>
            <Tooltip title="Kiểm tra & tải bản cập nhật mới ngay">
              <Button
                size="small"
                type="text"
                icon={<CloudDownloadOutlined />}
                loading={checkingUpdate}
                onClick={handleManualCheckUpdate}
                className="text-slate-400 hover:!text-cyan-300 text-xs"
              >
                {appVersion ? `v${appVersion}` : 'Cập nhật'}
              </Button>
            </Tooltip>

            <Tag
              color="green"
              className="cursor-pointer px-3 py-1 text-xs font-semibold m-0"
              icon={<ThunderboltOutlined />}
              onClick={() => setActiveTab('billing')}
            >
              {user?.so_phut_con_lai ?? 0} phút
            </Tag>

            <Dropdown
              menu={{
                items: [
                  {
                    key: 'account',
                    icon: <UserOutlined />,
                    label: 'Hồ sơ & Bảo mật',
                    onClick: () => setActiveTab('account'),
                  },
                  { type: 'divider' },
                  {
                    key: 'logout',
                    icon: <LogoutOutlined />,
                    label: 'Đăng xuất',
                    danger: true,
                    onClick: () => clearSession(),
                  },
                ],
              }}
              placement="bottomRight"
            >
              <Space className="cursor-pointer">
                <Avatar
                  size="small"
                  style={{ backgroundColor: '#22d3ee', color: '#06101c' }}
                >
                  {displayName.charAt(0).toUpperCase()}
                </Avatar>
                <Text className="text-slate-200 text-sm font-medium hidden sm:inline">
                  {displayName}
                </Text>
              </Space>
            </Dropdown>
          </Space>
        </Header>

        <Content className="p-4 sm:p-6 overflow-y-auto overflow-x-hidden">
          <div className="w-full max-w-[1440px] mx-auto">
            {activeTab === 'dashboard' && (
              <DashboardPage onNavigate={setActiveTab} />
            )}
            {/* Giữ NewProjectPage luôn mount để tiến trình xử lý video / tải URL / thư mục phim KHÔNG BAO GIỜ bị mất khi chuyển tab */}
            <div className={activeTab === 'new-project' ? 'block' : 'hidden'}>
              <NewProjectPage
                onNavigate={setActiveTab}
                onJobStateChange={setActiveJob}
              />
            </div>
            {activeTab === 'projects' && (
              <ProjectsPage onNavigate={setActiveTab} />
            )}
            {activeTab === 'billing' && <BillingPage />}
            {activeTab === 'account' && <AccountPage />}
          </div>
        </Content>
      </Layout>
    </Layout>
  );
};
