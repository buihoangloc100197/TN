import axios, { InternalAxiosRequestConfig } from 'axios';

const rawEnvApi = (import.meta.env.VITE_API_URL || '').trim();
export const API_BASE_URL =
  rawEnvApi && !(import.meta.env.PROD && rawEnvApi.includes('localhost'))
    ? rawEnvApi
    : 'https://api-zoren.lhutech.click/api/v1';

let activeToken: string | null = null;
let onUnauthorizedCallback: ((reason: string) => void) | null = null;

export function setApiAccessToken(token: string | null): void {
  activeToken = token;
}

export function registerUnauthorizedHandler(
  handler: (reason: string) => void
): void {
  onUnauthorizedCallback = handler;
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
    'X-Zoren-Client': 'desktop',
  },
});

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (config.headers) {
    config.headers['X-Zoren-Client'] = 'desktop';
  }
  if (activeToken && config.headers) {
    config.headers.Authorization = `Bearer ${activeToken}`;
  }
  const method = (config.method || 'get').toLowerCase();
  if (
    config.headers &&
    !config.headers['Idempotency-Key'] &&
    ['post', 'put', 'delete'].includes(method)
  ) {
    config.headers['Idempotency-Key'] = generateIdempotencyKey();
  }
  return config;
});

apiClient.interceptors.response.use(
  (res) => res,
  (error) => {
    const status = error?.response?.status;
    const errorCode = error?.response?.data?.errorCode;
    if (
      activeToken &&
      onUnauthorizedCallback &&
      (status === 401 || (status === 403 && errorCode === 'ADMIN_DESKTOP_FORBIDDEN'))
    ) {
      const msg =
        error?.response?.data?.message ||
        'Phiên đăng nhập đã hết hạn hoặc tài khoản được đăng nhập ở thiết bị khác.';
      onUnauthorizedCallback(msg);
    }
    return Promise.reject(error);
  }
);
