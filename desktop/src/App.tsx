import React, { useEffect } from 'react';
import { App as AntdApp, Spin } from 'antd';
import { apiClient, registerUnauthorizedHandler } from '@/lib/api';
import { useAuthStore } from '@/store/useAuthStore';
import { AuthGate } from '@/components/auth/AuthGate';
import { StudioShell } from '@/pages/StudioShell';
import type { ZorenUserProfile } from '@/types/electron';

export const App: React.FC = () => {
  const { message } = AntdApp.useApp();
  const { token, user, hydrated, hydrate, setSession, clearSession } =
    useAuthStore();

  useEffect(() => {
    hydrate();
    registerUnauthorizedHandler((reason) => {
      clearSession();
      message.warning(reason);
    });

    // Nhận Google OAuth Deep Link: zoren://auth-callback?code=...
    if (window.zorenDesktop) {
      const unsub = window.zorenDesktop.onDeepLink(async (rawUrl) => {
        try {
          const parsed = new URL(rawUrl);
          const code = parsed.searchParams.get('code');
          if (!code) return;
          const res = await apiClient.post('/auth/google/desktop-exchange', {
            code,
          });
          const data = res.data?.data;
          if (res.data?.success && data?.sessionToken && data?.user) {
            await setSession(data.sessionToken, data.user as ZorenUserProfile);
            message.success(
              `Đăng nhập Google thành công! Chào mừng ${data.user.ho_ten || data.user.ten_dang_nhap}.`
            );
          }
        } catch (err: any) {
          message.error(
            err?.response?.data?.message ||
              'Không thể hoàn tất đăng nhập Google. Vui lòng thử lại.'
          );
        }
      });
      return () => unsub();
    }
  }, [hydrate, setSession, clearSession, message]);

  if (!hydrated) {
    return (
      <div className="min-h-screen bg-[#0b0f19] flex items-center justify-center">
        <Spin size="large" tip="Đang khởi động ZOREN Studio..." />
      </div>
    );
  }

  return token && user ? <StudioShell /> : <AuthGate />;
};
