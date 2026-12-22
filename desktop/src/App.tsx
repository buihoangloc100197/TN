import React, { useEffect, useState } from 'react';
import { App as AntdApp, Button, Progress, Spin } from 'antd';
import { CloudDownloadOutlined, ReloadOutlined } from '@ant-design/icons';
import { apiClient, registerUnauthorizedHandler } from '@/lib/api';
import { useAuthStore } from '@/store/useAuthStore';
import { AuthGate } from '@/components/auth/AuthGate';
import { StudioShell } from '@/pages/StudioShell';
import type { ZorenUserProfile } from '@/types/electron';

interface UpdateBannerState {
  status: 'idle' | 'available' | 'downloading' | 'downloaded';
  version?: string;
  percent?: number;
}

export const App: React.FC = () => {
  const { message } = AntdApp.useApp();
  const { token, user, hydrated, hydrate, setSession, clearSession } =
    useAuthStore();
  const [updateBanner, setUpdateBanner] = useState<UpdateBannerState>({
    status: 'idle',
  });

  useEffect(() => {
    hydrate();
    registerUnauthorizedHandler((reason) => {
      clearSession();
      message.warning(reason);
    });

    const cleanups: Array<() => void> = [];

    if (window.zorenDesktop) {
      // 1. Nhận Deep Link: Google OAuth (zoren://auth-callback) & TikTok OAuth (zoren://tiktok-callback)
      const unsubDeepLink = window.zorenDesktop.onDeepLink(async (rawUrl) => {
        try {
          const parsed = new URL(rawUrl);

          if (parsed.hostname === 'tiktok-callback') {
            const status = parsed.searchParams.get('status');
            const channelName = parsed.searchParams.get('name');
            const errMsg = parsed.searchParams.get('message');
            if (status === 'ok') {
              message.success(
                `Đã kết nối kênh TikTok${channelName ? ` "${channelName}"` : ''} thành công!`
              );
              window.dispatchEvent(new Event('zoren:tiktok-connected'));
            } else {
              message.error(errMsg || 'Kết nối kênh TikTok chưa thành công.');
            }
            return;
          }

          const code = parsed.searchParams.get('code');
          if (!code) return;
          const res = await apiClient.post('/auth/google/desktop-exchange', {
            code,
          });
          const data = res.data?.data;
          if (res.data?.success && data?.sessionToken && data?.user) {
            if (data.user.vai_tro === 'quan_tri_vien') {
              message.error(
                'Tài khoản Quản trị viên chỉ dùng để quản lý hệ thống tại Cổng Quản trị (https://adzoren.lhutech.click), không được phép đăng nhập vào ZOREN Studio Desktop.'
              );
              return;
            }
            await setSession(data.sessionToken, data.user as ZorenUserProfile);
            message.success(
              `Đăng nhập Google thành công! Chào mừng ${data.user.ho_ten || data.user.ten_dang_nhap}.`
            );
          }
        } catch (err: any) {
          message.error(
            err?.response?.data?.message ||
              'Không thể hoàn tất xác thực. Vui lòng thử lại.'
          );
        }
      });
      cleanups.push(unsubDeepLink);

      // 2. Nhận trạng thái Auto-Update trực tiếp trong App
      const unsubUpdate = window.zorenDesktop.onUpdateStatus((payload) => {
        if (payload.status === 'available') {
          setUpdateBanner({ status: 'available', version: payload.version });
        } else if (payload.status === 'downloading') {
          setUpdateBanner((prev) => ({
            status: 'downloading',
            version: payload.version || prev.version,
            percent: payload.percent ?? 0,
          }));
        } else if (payload.status === 'downloaded') {
          setUpdateBanner({
            status: 'downloaded',
            version: payload.version,
            percent: 100,
          });
        } else if (payload.status === 'error') {
          setUpdateBanner((prev) =>
            prev.status === 'available' || prev.status === 'downloading'
              ? {
                  status: 'idle',
                }
              : prev
          );
        }
      });
      cleanups.push(unsubUpdate);
    }

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [hydrate, setSession, clearSession, message]);

  if (!hydrated) {
    return (
      <div className="min-h-screen bg-[#0b0f19] flex items-center justify-center">
        <Spin size="large" tip="Đang khởi động ZOREN Studio..." />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#0b0f19]">
      {/* Thanh thông báo cập nhật tự động trực tiếp trong App */}
      {updateBanner.status !== 'idle' && (
        <div className="bg-gradient-to-r from-cyan-950 via-indigo-950 to-slate-950 border-b border-cyan-500/35 px-5 py-2.5 flex flex-wrap items-center justify-between gap-3 z-50">
          <div className="flex items-center gap-3 text-xs sm:text-sm text-cyan-100">
            <CloudDownloadOutlined className="text-cyan-400 text-base" />
            {updateBanner.status === 'available' && (
              <span>
                Phát hiện phiên bản mới <strong>v{updateBanner.version}</strong> — đang tự động tải về...
              </span>
            )}
            {updateBanner.status === 'downloading' && (
              <div className="flex items-center gap-3">
                <span>
                  Đang tải bản cập nhật{' '}
                  {updateBanner.version ? <strong>v{updateBanner.version}</strong> : ''}...
                </span>
                <div className="w-32">
                  <Progress
                    percent={updateBanner.percent ?? 0}
                    size="small"
                    strokeColor="#22d3ee"
                  />
                </div>
              </div>
            )}
            {updateBanner.status === 'downloaded' && (
              <span>
                Bản cập nhật mới{' '}
                {updateBanner.version ? <strong>v{updateBanner.version}</strong> : ''} đã tải xong và sẵn sàng cài đặt!
              </span>
            )}
          </div>

          {updateBanner.status === 'downloaded' && (
            <Button
              type="primary"
              size="small"
              icon={<ReloadOutlined />}
              onClick={() => window.zorenDesktop?.installUpdateNow()}
            >
              Cập nhật &amp; Khởi động lại ngay
            </Button>
          )}
        </div>
      )}

      <div className="flex-1">
        {token && user ? <StudioShell /> : <AuthGate />}
      </div>
    </div>
  );
};
