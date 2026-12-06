'use client';

import { create } from 'zustand';
import { apiClient } from '@/lib/api';

export interface UserProfile {
  ma_nguoi_dung: string;
  ten_dang_nhap: string;
  email: string;
  ho_ten: string;
  vai_tro: 'khach_hang' | 'quan_tri_vien';
  trang_thai_hoat_dong?: boolean;
  ma_google_id?: string | null;
  anh_dai_dien?: string | null;
  phuong_thuc_dang_ky?: 'TRUYEN_THONG' | 'GOOGLE_OAUTH';
  tong_so_phut_da_mua: number;
  so_phut_con_lai: number;
  so_phut_da_su_dung: number;
  thoi_gian_dang_nhap_cuoi?: string;
  thong_tin_thiet_bi_cuoi?: string;
  ngay_tao?: string;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  title: string;
  description?: string;
}

export interface LocalVideoPreview {
  videoId: string;
  blobUrl: string;
  title?: string;
}

interface AppState {
  user: UserProfile | null;
  token: string | null;
  isLoadingAuth: boolean;
  toasts: ToastMessage[];
  activeLocalPreview: LocalVideoPreview | null;
  setSession: (token: string, user: UserProfile) => void;
  clearSession: () => void;
  hydrateAuth: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  addToast: (toast: Omit<ToastMessage, 'id'>) => void;
  removeToast: (id: string) => void;
  setActiveLocalPreview: (preview: LocalVideoPreview | null) => void;
  clearActiveLocalPreview: (revoke?: boolean) => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  user: null,
  token: null,
  isLoadingAuth: true,
  toasts: [],
  activeLocalPreview: null,

  setSession: (token, user) => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('zoren_session_token', token);
        localStorage.setItem('zoren_user_profile', JSON.stringify(user));
      } catch {
        // Bỏ qua lỗi Storage bị hạn chế trên trình duyệt ẩn danh / WebView di động
      }
    }
    set({ token, user, isLoadingAuth: false });
  },

  clearSession: () => {
    const prev = get().activeLocalPreview;
    if (prev?.blobUrl && typeof window !== 'undefined') {
      try {
        window.URL.revokeObjectURL(prev.blobUrl);
      } catch {
        // Bỏ qua lỗi giải phóng blob URL
      }
    }
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('zoren_session_token');
        localStorage.removeItem('zoren_user_profile');
      } catch {
        // ignore
      }
    }
    set({ token: null, user: null, isLoadingAuth: false, activeLocalPreview: null });
  },

  hydrateAuth: async () => {
    if (typeof window === 'undefined') return;
    let savedToken: string | null = null;
    let savedUser: string | null = null;
    try {
      savedToken = localStorage.getItem('zoren_session_token');
      savedUser = localStorage.getItem('zoren_user_profile');
    } catch {
      set({ token: null, user: null, isLoadingAuth: false });
      return;
    }

    if (!savedToken) {
      set({ token: null, user: null, isLoadingAuth: false });
      return;
    }

    if (savedUser) {
      try {
        set({ token: savedToken, user: JSON.parse(savedUser), isLoadingAuth: false });
      } catch {
        // ignore JSON parse error
      }
    }

    try {
      const res = await apiClient.get('/auth/me', { timeout: 10000 });
      if (res.data?.success && res.data?.data) {
        const freshUser = res.data.data;
        try {
          localStorage.setItem('zoren_user_profile', JSON.stringify(freshUser));
        } catch {
          // ignore
        }
        set({ token: savedToken, user: freshUser, isLoadingAuth: false });
      } else {
        set({ isLoadingAuth: false });
      }
    } catch {
      set({ isLoadingAuth: false });
    }
  },

  refreshProfile: async () => {
    try {
      const res = await apiClient.get('/auth/me');
      if (res.data?.success && res.data?.data) {
        const freshUser = res.data.data;
        if (typeof window !== 'undefined') {
          localStorage.setItem('zoren_user_profile', JSON.stringify(freshUser));
        }
        set({ user: freshUser });
      }
    } catch {
      // Handled by global 401 interceptor if session expired
    }
  },

  addToast: (toast) => {
    const id = Math.random().toString(36).substring(2, 9);
    set((state) => ({ toasts: [...state.toasts, { ...toast, id }] }));
    setTimeout(() => {
      get().removeToast(id);
    }, 5000);
  },

  removeToast: (id) => {
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
  },

  setActiveLocalPreview: (preview) => {
    const prev = get().activeLocalPreview;
    if (prev?.blobUrl && prev.blobUrl !== preview?.blobUrl && typeof window !== 'undefined') {
      try {
        window.URL.revokeObjectURL(prev.blobUrl);
      } catch {
        // Bỏ qua lỗi giải phóng blob URL
      }
    }
    set({ activeLocalPreview: preview });
  },

  clearActiveLocalPreview: (revoke = true) => {
    const prev = get().activeLocalPreview;
    if (revoke && prev?.blobUrl && typeof window !== 'undefined') {
      try {
        window.URL.revokeObjectURL(prev.blobUrl);
      } catch {
        // Bỏ qua lỗi giải phóng blob URL
      }
    }
    set({ activeLocalPreview: null });
  },
}));
