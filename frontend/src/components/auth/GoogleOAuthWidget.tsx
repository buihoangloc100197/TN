'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiClient } from '@/lib/api';
import { maskEmail } from '@/lib/formatters';
import { useAppStore } from '@/store/useAppStore';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  LogIn,
  ShieldCheck,
  UserCheck,
  UserPlus,
  X,
  Zap,
} from 'lucide-react';

declare global {
  interface Window {
    google?: any;
  }
}

interface IndependentGoogleAccount {
  ma_nguoi_dung: string;
  ten_dang_nhap: string;
  email: string;
  ho_ten: string;
  vai_tro: 'khach_hang' | 'quan_tri_vien';
  anh_dai_dien?: string | null;
  phuong_thuc_dang_ky?: string;
  so_phut_con_lai: number;
  tong_so_phut_da_mua: number;
}

interface VerifiedGooglePayload {
  googleToken: string;
  email: string;
  googleId: string;
  fullName: string;
  avatar?: string | null;
  accounts: IndependentGoogleAccount[];
}

interface GoogleOAuthWidgetProps {
  mode: 'sign-in' | 'sign-up';
}

export function GoogleOAuthWidget({ mode }: GoogleOAuthWidgetProps) {
  const router = useRouter();
  const { setSession, addToast } = useAppStore();
  const googleBtnContainerRef = useRef<HTMLDivElement>(null);

  const [googleClientId, setGoogleClientId] = useState<string>(
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || ''
  );
  const [loadingVerify, setLoadingVerify] = useState(false);
  const [widgetError, setWidgetError] = useState<string | null>(null);

  const [verifiedData, setVerifiedData] = useState<VerifiedGooglePayload | null>(null);
  const [activeTab, setActiveTab] = useState<'login_existing' | 'register_new'>('login_existing');

  const [selectedUsername, setSelectedUsername] = useState<string>('');
  const [accountPassword, setAccountPassword] = useState<string>('');
  const [requireAccountPassword, setRequireAccountPassword] = useState<boolean>(false);

  const [newUsername, setNewUsername] = useState<string>('');
  const [newFullName, setNewFullName] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [newConfirmPassword, setNewConfirmPassword] = useState<string>('');

  const [submittingModal, setSubmittingModal] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [isTriggerRollbackError, setIsTriggerRollbackError] = useState(false);
  const [inAppBrowserName, setInAppBrowserName] = useState<string | null>(null);
  const [isAndroidDevice, setIsAndroidDevice] = useState(false);

  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    const ua = navigator.userAgent || '';
    setIsAndroidDevice(/Android/i.test(ua));
    if (/Zalo/i.test(ua)) setInAppBrowserName('Zalo');
    else if (/FBAN|FBAV|Messenger/i.test(ua)) setInAppBrowserName('Facebook / Messenger');
    else if (/Instagram/i.test(ua)) setInAppBrowserName('Instagram');
    else if (/TikTok|musical_ly/i.test(ua)) setInAppBrowserName('TikTok');
    else if (/Line\//i.test(ua)) setInAppBrowserName('LINE');
    else if (/; wv\)/i.test(ua)) setInAppBrowserName('trình duyệt nhúng');
  }, []);

  const handleOpenInExternalBrowser = () => {
    if (typeof window === 'undefined') return;
    const url = window.location.href;
    if (isAndroidDevice) {
      const stripped = url.replace(/^https?:\/\//i, '');
      window.location.href = `intent://${stripped}#Intent;scheme=https;package=com.android.chrome;end`;
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(url).catch(() => {});
      addToast({
        type: 'info',
        title: 'Đã sao chép đường dẫn',
        description: 'Hãy dán vào Safari hoặc Chrome để đăng nhập Google.',
      });
    }
  };

  useEffect(() => {
    let mounted = true;
    apiClient
      .get('/auth/google/config')
      .then((res) => {
        if (!mounted) return;
        const cid = res.data?.data?.googleClientId || '';
        if (cid) {
          setGoogleClientId(cid);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!googleClientId || inAppBrowserName || typeof window === 'undefined') return;

    const initializeGsi = () => {
      if (!window.google?.accounts?.id || !googleBtnContainerRef.current) return;
      try {
        window.google.accounts.id.initialize({
          client_id: googleClientId,
          callback: handleGoogleCredentialResponse,
          ux_mode: 'popup',
        });
        const btnWidth = Math.max(
          240,
          Math.min(340, (typeof window !== 'undefined' ? window.innerWidth : 380) - 64)
        );
        window.google.accounts.id.renderButton(googleBtnContainerRef.current, {
          type: 'standard',
          theme: 'filled_black',
          size: 'large',
          text: mode === 'sign-in' ? 'signin_with' : 'signup_with',
          shape: 'pill',
          width: btnWidth,
          locale: 'vi',
        });
      } catch (e) {
        console.error('Google GIS init error:', e);
      }
    };

    const existingScript = document.getElementById('google-gsi-client-script');
    if (existingScript) {
      initializeGsi();
      return;
    }

    const script = document.createElement('script');
    script.id = 'google-gsi-client-script';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = initializeGsi;
    document.body.appendChild(script);
  }, [googleClientId, mode]);

  const handleGoogleCredentialResponse = async (response: any) => {
    const credential = response?.credential;
    if (!credential) {
      setWidgetError('Không nhận được phản hồi xác thực từ Google.');
      return;
    }

    setWidgetError(null);
    setLoadingVerify(true);

    try {
      const res = await apiClient.post('/auth/google/verify', {
        credential,
      });

      if (res.data?.success && res.data?.data) {
        const data: VerifiedGooglePayload = res.data.data;
        setVerifiedData(data);
        setModalError(null);
        setIsTriggerRollbackError(false);
        setNewFullName(data.fullName || '');

        if (data.accounts && data.accounts.length > 0) {
          setSelectedUsername(data.accounts[0].ten_dang_nhap);
          setActiveTab(mode === 'sign-up' && data.accounts.length < 2 ? 'register_new' : 'login_existing');
        } else {
          const suggestedUser = data.email
            .split('@')[0]
            .replace(/[^a-zA-Z0-9_]/g, '')
            .slice(0, 20);
          setNewUsername(suggestedUser);
          setActiveTab('register_new');
        }
      }
    } catch (err: any) {
      setWidgetError(
        err?.response?.data?.message ||
          'Xác thực tài khoản Google chưa thành công. Vui lòng thử lại.'
      );
    } finally {
      setLoadingVerify(false);
    }
  };

  const handleLoginIndependentAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifiedData || !selectedUsername) return;

    setModalError(null);
    setIsTriggerRollbackError(false);
    setSubmittingModal(true);

    try {
      const deviceInfo =
        typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 200) : 'Trình duyệt Web';
      const hostname =
        typeof window !== 'undefined' ? window.location.hostname.toLowerCase() : '';
      const onAdminDomain = hostname.startsWith('adzoren.');
      const onCustomerDomain = hostname.startsWith('zoren.');

      const res = await apiClient.post('/auth/google/login', {
        googleToken: verifiedData.googleToken,
        username: selectedUsername,
        password: requireAccountPassword ? accountPassword : '',
        requirePasswordCheck: requireAccountPassword,
        deviceInfo,
        clientType: onAdminDomain ? 'admin' : onCustomerDomain ? 'customer' : undefined,
      });

      if (res.data?.success && res.data?.data) {
        const { sessionToken, user, redirectTo } = res.data.data;
        if (onAdminDomain && user.vai_tro !== 'quan_tri_vien') {
          try {
            await apiClient.post(
              '/auth/logout',
              {},
              { headers: { Authorization: `Bearer ${sessionToken}` } }
            );
          } catch {
            // Bỏ qua lỗi mạng khi hủy phiên không hợp lệ
          }
          setModalError(
            'Cổng adzoren chỉ dành riêng cho Quản trị viên (Admin). Tài khoản khách hàng vui lòng đăng nhập tại https://zoren.lhutech.click.'
          );
          return;
        }
        if (onCustomerDomain && user.vai_tro === 'quan_tri_vien') {
          try {
            await apiClient.post(
              '/auth/logout',
              {},
              { headers: { Authorization: `Bearer ${sessionToken}` } }
            );
          } catch {
            // Bỏ qua lỗi mạng khi hủy phiên không hợp lệ
          }
          setModalError(
            'Tài khoản Quản trị viên chỉ dùng để quản lý hệ thống, không được phép đăng nhập vào cổng Khách hàng. Vui lòng đăng nhập tại https://adzoren.lhutech.click/sign-in.'
          );
          return;
        }
        setSession(sessionToken, user);
        addToast({
          type: 'success',
          title: 'Đăng nhập thành công',
          description: `Chào mừng ${user.ho_ten || user.ten_dang_nhap} quay trở lại.`,
        });
        setVerifiedData(null);
        const target =
          user.vai_tro === 'quan_tri_vien' ? '/admin/users' : redirectTo || '/dashboard';
        if (typeof window !== 'undefined') {
          window.location.assign(target);
        } else {
          router.push(target);
        }
      }
    } catch (err: any) {
      setModalError(
        err?.response?.data?.message || 'Không thể đăng nhập vào tài khoản đã chọn.'
      );
    } finally {
      setSubmittingModal(false);
    }
  };

  const handleRegisterIndependentAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifiedData) return;

    const onAdminDomain =
      typeof window !== 'undefined' &&
      window.location.hostname.toLowerCase().startsWith('adzoren.');
    if (onAdminDomain) {
      setModalError(
        'Không thể đăng ký tài khoản khách hàng tại cổng Quản trị viên. Vui lòng đăng ký tại https://zoren.lhutech.click/sign-up.'
      );
      return;
    }

    setModalError(null);
    setIsTriggerRollbackError(false);

    if (!newUsername.trim()) {
      setModalError('Vui lòng nhập Tên đăng nhập cho tài khoản mới.');
      return;
    }

    if (newPassword.length < 6) {
      setModalError('Mật khẩu cần có tối thiểu 6 ký tự.');
      return;
    }

    if (newPassword !== newConfirmPassword) {
      setModalError('Mật khẩu xác nhận không khớp.');
      return;
    }

    setSubmittingModal(true);

    try {
      const deviceInfo =
        typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 200) : 'Trình duyệt Web';

      const res = await apiClient.post('/auth/google/register', {
        googleToken: verifiedData.googleToken,
        username: newUsername.trim(),
        password: newPassword,
        fullName: newFullName.trim() || verifiedData.fullName || newUsername.trim(),
        deviceInfo,
      });

      if (res.data?.success && res.data?.data) {
        const { sessionToken, user, redirectTo } = res.data.data;
        setSession(sessionToken, user);
        addToast({
          type: 'success',
          title: 'Tạo tài khoản thành công',
          description: `Tài khoản ${user.ten_dang_nhap} đã sẵn sàng sử dụng.`,
        });
        setVerifiedData(null);
        router.push(redirectTo || '/dashboard');
      }
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        'Không thể tạo tài khoản mới. Vui lòng kiểm tra lại thông tin.';
      const code = err?.response?.data?.errorCode;
      if (
        code === 'MAX_ACCOUNTS_EXCEEDED' ||
        msg.toLowerCase().includes('2 tài khoản') ||
        msg.toLowerCase().includes('rollback')
      ) {
        setIsTriggerRollbackError(true);
      }
      setModalError(msg);
    } finally {
      setSubmittingModal(false);
    }
  };

  if (!googleClientId) {
    return null;
  }

  return (
    <div className="space-y-3 pt-1">
      <div className="relative flex items-center justify-center">
        <div className="border-t border-white/[0.08] w-full" />
        <span className="bg-[#0b0d17]/90 px-3 text-xs text-zinc-400 whitespace-nowrap rounded-full">
          Hoặc tiếp tục với Google
        </span>
        <div className="border-t border-white/[0.08] w-full" />
      </div>

      {widgetError && (
        <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-400/35 text-rose-200 text-xs flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{widgetError}</span>
        </div>
      )}

      {inAppBrowserName ? (
        <div className="rounded-2xl bg-amber-950/50 border border-amber-400/35 p-4 space-y-3 text-xs text-amber-100">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 leading-relaxed">
              <p className="font-semibold text-amber-200">
                Google chặn đăng nhập trong trình duyệt nhúng của {inAppBrowserName}
              </p>
              <p className="text-amber-100/85">
                Để không bị màn hình trắng, hãy bấm nút bên dưới mở bằng{' '}
                <strong>{isAndroidDevice ? 'Chrome' : 'Safari / Chrome'}</strong>{' '}
                (hoặc bấm dấu <strong>⋮</strong> góc trên phải → <strong>Mở bằng trình duyệt</strong>). Bạn vẫn có thể đăng nhập bằng <strong>Tên đăng nhập &amp; Mật khẩu</strong> ngay phía trên.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleOpenInExternalBrowser}
            className="w-full py-2.5 px-4 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs transition-colors"
          >
            {isAndroidDevice
              ? 'Mở bằng Google Chrome ngay'
              : 'Sao chép đường dẫn để mở bằng Safari / Chrome'}
          </button>
        </div>
      ) : (
        <div className="flex flex-col items-center space-y-2">
          <div
            ref={googleBtnContainerRef}
            className="zoren-google-btn-wrap w-full flex justify-center min-h-[44px]"
          />
          {loadingVerify && (
            <p className="text-xs text-violet-300">
              Đang xác thực tài khoản Google...
            </p>
          )}
        </div>
      )}

      {/* Hộp thoại chọn hoặc tạo tài khoản độc lập từ Google */}
      {verifiedData && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-lg glass-surface border border-white/15 rounded-3xl p-6 sm:p-7 space-y-5 shadow-[0_24px_80px_-20px_rgba(0,0,0,0.9)] max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                {verifiedData.avatar ? (
                  <img
                    src={verifiedData.avatar}
                    alt={verifiedData.fullName}
                    className="w-11 h-11 rounded-full border border-violet-500/50"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-violet-600/20 border border-violet-500/40 flex items-center justify-center font-bold text-violet-200">
                    G
                  </div>
                )}
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-emerald-400">
                      Đã xác thực Google
                    </span>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  </div>
                  <p className="text-sm font-bold text-white">{maskEmail(verifiedData.email)}</p>
                  <p className="text-xs text-zinc-400">
                    Tài khoản hiện có: <strong className="text-zinc-200">{verifiedData.accounts.length} / 2</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVerifiedData(null)}
                className="p-2 rounded-full glass-panel-soft hover:border-white/25 text-zinc-400 hover:text-white transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-1.5 rounded-full glass-panel-soft">
              <button
                type="button"
                disabled={verifiedData.accounts.length === 0}
                onClick={() => {
                  setActiveTab('login_existing');
                  setModalError(null);
                }}
                className={`relative py-2 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  activeTab === 'login_existing'
                    ? 'text-white'
                    : 'text-zinc-400 hover:text-white disabled:opacity-40'
                }`}
              >
                {activeTab === 'login_existing' && (
                  <motion.span
                    layoutId="google-oauth-tab"
                    transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                    className="absolute inset-0 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600"
                  />
                )}
                <UserCheck className="w-3.5 h-3.5 relative z-10" />
                <span className="relative z-10">Tài khoản đã có ({verifiedData.accounts.length})</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('register_new');
                  setModalError(null);
                }}
                className={`relative py-2 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  activeTab === 'register_new'
                    ? 'text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {activeTab === 'register_new' && (
                  <motion.span
                    layoutId="google-oauth-tab"
                    transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                    className="absolute inset-0 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600"
                  />
                )}
                <UserPlus className="w-3.5 h-3.5 relative z-10" />
                <span className="relative z-10">Tạo tài khoản mới</span>
              </button>
            </div>

            {modalError && (
              <div className="p-3.5 rounded-xl bg-rose-950/70 border border-rose-500/40 text-rose-100 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div className="text-xs space-y-0.5 leading-relaxed">
                  <p className="font-semibold text-sm">
                    {isTriggerRollbackError
                      ? 'Đã đạt giới hạn 2 tài khoản trên Email này'
                      : 'Thông báo'}
                  </p>
                  <p>{modalError}</p>
                </div>
              </div>
            )}

            {activeTab === 'login_existing' && verifiedData.accounts.length > 0 && (
              <form onSubmit={handleLoginIndependentAccount} className="space-y-4">
                <div className="space-y-2">
                  <label className="block text-sm font-medium text-zinc-200">
                    Chọn tài khoản để truy cập:
                  </label>
                  {verifiedData.accounts.map((acc) => {
                    const isSelected = selectedUsername === acc.ten_dang_nhap;
                    return (
                      <div
                        key={acc.ma_nguoi_dung}
                        onClick={() => setSelectedUsername(acc.ten_dang_nhap)}
                        className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex items-center justify-between ${
                          isSelected
                            ? 'bg-violet-500/15 border-violet-400 shadow-[0_0_24px_-8px_rgba(139,92,246,0.5)]'
                            : 'glass-panel-soft hover:border-violet-400/40'
                        }`}
                      >
                        <div className="space-y-0.5">
                          <p className="text-sm font-semibold text-white">
                            @{acc.ten_dang_nhap}{' '}
                            <span className="text-xs font-normal text-zinc-400">
                              ({acc.ho_ten})
                            </span>
                          </p>
                          <p className="text-xs text-zinc-400 flex items-center gap-1.5">
                            <Zap className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Số dư: <strong className="text-emerald-400">{acc.so_phut_con_lai} phút</strong></span>
                          </p>
                        </div>
                        <div
                          className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                            isSelected ? 'border-violet-400 bg-violet-600' : 'border-zinc-600'
                          }`}
                        >
                          {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="p-3.5 rounded-2xl glass-panel-soft space-y-2.5">
                  <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={requireAccountPassword}
                      onChange={(e) => setRequireAccountPassword(e.target.checked)}
                      className="rounded border-zinc-600 bg-black text-violet-600"
                    />
                    <span>Xác nhận thêm mật khẩu riêng của @{selectedUsername}</span>
                  </label>

                  {requireAccountPassword && (
                    <input
                      type="password"
                      required
                      value={accountPassword}
                      onChange={(e) => setAccountPassword(e.target.value)}
                      placeholder={`Nhập mật khẩu của @${selectedUsername}`}
                      className="input-glass px-3.5 py-2 text-sm text-white outline-none"
                    />
                  )}
                </div>

                <button
                  type="submit"
                  disabled={submittingModal || !selectedUsername}
                  className="w-full py-3 rounded-full bg-gradient-to-r from-violet-600 via-violet-500 to-indigo-500 hover:brightness-110 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-[0_8px_24px_-6px_rgba(124,58,237,0.75)] disabled:opacity-50 transition-all"
                >
                  <LogIn className="w-4 h-4" />
                  <span>
                    {submittingModal
                      ? 'Đang đăng nhập...'
                      : `Tiếp tục với @${selectedUsername}`}
                  </span>
                </button>
              </form>
            )}

            {activeTab === 'register_new' && (
              <form onSubmit={handleRegisterIndependentAccount} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-zinc-400 mb-1.5">
                    Email Google đã xác thực
                  </label>
                  <input
                    type="text"
                    disabled
                    value={maskEmail(verifiedData.email)}
                    className="input-glass px-4 py-2.5 text-sm text-emerald-400 font-medium cursor-not-allowed opacity-85"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-zinc-200 mb-1.5">
                    Tên đăng nhập mới <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="VD: hoangloc_studio"
                    className="input-glass px-4 py-2.5 text-sm text-white outline-none"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-zinc-200 mb-1.5">
                    Họ và tên hiển thị
                  </label>
                  <input
                    type="text"
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                    className="input-glass px-4 py-2.5 text-sm text-white outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-sm font-medium text-zinc-200 mb-1.5">
                      Mật khẩu riêng <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="password"
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Tối thiểu 6 ký tự"
                      className="input-glass px-3.5 py-2.5 text-sm text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-zinc-200 mb-1.5">
                      Xác nhận mật khẩu <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="password"
                      required
                      value={newConfirmPassword}
                      onChange={(e) => setNewConfirmPassword(e.target.value)}
                      placeholder="Nhập lại mật khẩu"
                      className="input-glass px-3.5 py-2.5 text-sm text-white outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submittingModal}
                  className="w-full py-3 rounded-full bg-gradient-to-r from-violet-600 via-violet-500 to-indigo-500 hover:brightness-110 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-[0_8px_24px_-6px_rgba(124,58,237,0.75)] disabled:opacity-50 transition-all"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {submittingModal ? 'Đang khởi tạo...' : 'Tạo tài khoản mới'}
                  </span>
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
