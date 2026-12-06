import axios, { InternalAxiosRequestConfig } from 'axios';

// SKILL 10 & SKILL 11: Chỉ giao tiếp qua HTTP RESTful API tới Backend, tuyệt đối không lộ secret hay chạy SQL ở Frontend
function resolveApiBaseUrl(): string {
  const envUrl = (process.env.NEXT_PUBLIC_API_URL || '').trim();
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    const isLocalHost = host === 'localhost' || host === '127.0.0.1';
    if (!isLocalHost && (!envUrl || envUrl.includes('localhost') || envUrl.includes('127.0.0.1'))) {
      return 'https://api-zoren.lhutech.click/api/v1';
    }
  }
  return envUrl || 'https://api-zoren.lhutech.click/api/v1';
}

export const API_BASE_URL = resolveApiBaseUrl();
export const WS_BASE_URL = API_BASE_URL.replace(/\/api\/v1\/?$/, '');

// Hàm sinh UUIDv4 phục vụ SKILL 15 (Idempotency-Key chống gửi trùng request)
export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request Interceptor: Đính kèm Session Token & Idempotency-Key tự động
apiClient.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    if (typeof window !== 'undefined') {
      let token: string | null = null;
      try {
        token = localStorage.getItem('zoren_session_token');
      } catch {
        token = null;
      }
      if (token && config.headers) {
        config.headers.Authorization = `Bearer ${token}`;
      }
      const method = (config.method || 'get').toLowerCase();
      if (method === 'get') {
        if (config.headers) {
          config.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
          config.headers['Pragma'] = 'no-cache';
        }
        config.params = { ...(config.params || {}), _ts: Date.now() };
      }
      if (config.headers && !config.headers['Idempotency-Key'] && ['post', 'put', 'delete'].includes(method)) {
        config.headers['Idempotency-Key'] = generateIdempotencyKey();
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// SKILL 1: Global Response Interceptor bắt lỗi 401 Unauthorized (Single Active Session)
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (typeof window !== 'undefined' && error?.response?.status === 401) {
      const currentPath = window.location.pathname;
      const isAuthPage = ['/sign-in', '/sign-up', '/forgot-password', '/verify-otp'].includes(currentPath);

      if (!isAuthPage) {
        const errMessage =
          error?.response?.data?.message ||
          'Tài khoản đã được đăng nhập ở thiết bị khác! Phiên làm việc hiện tại đã bị chấm dứt.';

        localStorage.removeItem('zoren_session_token');
        localStorage.removeItem('zoren_user_profile');
        sessionStorage.setItem('zoren_session_kick_alert', errMessage);
        window.location.href = '/sign-in?kicked=1';
      }
    }
    return Promise.reject(error);
  }
);
