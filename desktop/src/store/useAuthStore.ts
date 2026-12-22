import { create } from 'zustand';
import { apiClient, setApiAccessToken } from '@/lib/api';
import type { LocalExportProject, ZorenUserProfile } from '@/types/electron';

const STORAGE_FALLBACK_KEY = 'zoren_desktop_session_v1';
const LOCAL_PROJECTS_PREFIX = 'zoren_desktop_projects_v2:';
const EXPORT_DIR_PREFIX = 'zoren_desktop_export_dir_v2:';

interface AuthState {
  token: string | null;
  user: ZorenUserProfile | null;
  hydrated: boolean;
  baseExportDir: string;
  defaultExportDir: string;
  localProjects: LocalExportProject[];
  hydrate: () => Promise<void>;
  setSession: (token: string, user: ZorenUserProfile) => Promise<void>;
  refreshProfile: () => Promise<void>;
  updateRemainingMinutes: (minutes: number) => Promise<void>;
  clearSession: () => Promise<void>;
  setDefaultExportDir: (dir: string) => void;
  addLocalProject: (project: LocalExportProject) => void;
  renameLocalProject: (id: string, newTitle: string, newVideoPath?: string) => void;
  removeLocalProject: (id: string) => void;
}

function getUserScopeId(user: ZorenUserProfile | null): string | null {
  if (!user) return null;
  const raw = String(user.ma_nguoi_dung || user.ten_dang_nhap || user.email || '').trim();
  if (!raw) return null;
  return raw.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
}

function getUserFolderSlug(user: ZorenUserProfile | null): string {
  if (!user) return 'default';
  const raw = String(user.ten_dang_nhap || user.email?.split('@')[0] || user.ma_nguoi_dung || 'user').trim();
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'user';
}

function resolveUserExportDir(baseDir: string, user: ZorenUserProfile | null): string {
  const scopeId = getUserScopeId(user);
  if (!scopeId) return baseDir;
  try {
    const saved = localStorage.getItem(`${EXPORT_DIR_PREFIX}${scopeId}`);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // ignore
  }
  const sep = baseDir.includes('/') && !baseDir.includes('\\') ? '/' : '\\';
  const cleanBase = baseDir.replace(/[\\/]+$/, '');
  return `${cleanBase}${sep}${getUserFolderSlug(user)}`;
}

function loadLocalProjectsForUser(user: ZorenUserProfile | null): LocalExportProject[] {
  const scopeId = getUserScopeId(user);
  if (!scopeId) return [];
  try {
    const raw = localStorage.getItem(`${LOCAL_PROJECTS_PREFIX}${scopeId}`);
    return raw ? (JSON.parse(raw) as LocalExportProject[]) : [];
  } catch {
    return [];
  }
}

function saveLocalProjectsForUser(
  user: ZorenUserProfile | null,
  projects: LocalExportProject[]
): void {
  const scopeId = getUserScopeId(user);
  if (!scopeId) return;
  try {
    localStorage.setItem(`${LOCAL_PROJECTS_PREFIX}${scopeId}`, JSON.stringify(projects));
  } catch {
    // ignore storage quota errors
  }
}

export const useAuthStore = create<AuthState>((set, get) => ({
  token: null,
  user: null,
  hydrated: false,
  baseExportDir: 'Documents\\ZOREN Studio\\Exports',
  defaultExportDir: 'Documents\\ZOREN Studio\\Exports',
  localProjects: [],

  hydrate: async () => {
    try {
      let baseExportDir = get().baseExportDir;
      if (window.zorenDesktop) {
        const info = await window.zorenDesktop.getAppInfo();
        baseExportDir = info.defaultExportDir;
      }

      let rawSession: string | null = null;
      if (window.zorenDesktop) {
        rawSession = await window.zorenDesktop.loadSession();
      } else {
        rawSession = localStorage.getItem(STORAGE_FALLBACK_KEY);
      }

      if (rawSession) {
        const parsed = JSON.parse(rawSession) as {
          token?: string;
          user?: ZorenUserProfile;
        };
        if (parsed.token && parsed.user) {
          if (parsed.user.vai_tro === 'quan_tri_vien') {
            await get().clearSession();
            set({ hydrated: true });
            return;
          }
          setApiAccessToken(parsed.token);
          const userProjects = loadLocalProjectsForUser(parsed.user);
          const userExportDir = resolveUserExportDir(baseExportDir, parsed.user);
          set({
            token: parsed.token,
            user: parsed.user,
            baseExportDir,
            defaultExportDir: userExportDir,
            localProjects: userProjects,
            hydrated: true,
          });
          // Làm mới số dư phút mới nhất từ Server
          get().refreshProfile().catch(() => {});
          return;
        }
      }

      set({
        baseExportDir,
        defaultExportDir: baseExportDir,
        localProjects: [],
        hydrated: true,
      });
    } catch {
      set({ hydrated: true });
    }
  },

  setSession: async (token, user) => {
    if (user?.vai_tro === 'quan_tri_vien') {
      await get().clearSession();
      throw new Error(
        'Tài khoản Quản trị viên chỉ dùng để quản lý hệ thống tại Cổng Quản trị, không được phép đăng nhập vào ứng dụng xử lý video Desktop.'
      );
    }
    setApiAccessToken(token);
    const payload = JSON.stringify({ token, user });
    if (window.zorenDesktop) {
      await window.zorenDesktop.saveSession(payload);
    } else {
      localStorage.setItem(STORAGE_FALLBACK_KEY, payload);
    }
    const { baseExportDir } = get();
    const userProjects = loadLocalProjectsForUser(user);
    const userExportDir = resolveUserExportDir(baseExportDir, user);
    set({
      token,
      user,
      defaultExportDir: userExportDir,
      localProjects: userProjects,
    });
  },

  refreshProfile: async () => {
    const { token } = get();
    if (!token) return;
    const res = await apiClient.get('/auth/me');
    const latestUser = res.data?.data as ZorenUserProfile | undefined;
    if (latestUser) {
      await get().setSession(token, latestUser);
    }
  },

  updateRemainingMinutes: async (minutes: number) => {
    const { token, user } = get();
    if (!token || !user || !Number.isFinite(minutes)) return;
    await get().setSession(token, {
      ...user,
      so_phut_con_lai: minutes,
    });
  },

  clearSession: async () => {
    setApiAccessToken(null);
    if (window.zorenDesktop) {
      await window.zorenDesktop.saveSession('');
    } else {
      localStorage.removeItem(STORAGE_FALLBACK_KEY);
    }
    set({
      token: null,
      user: null,
      localProjects: [],
      defaultExportDir: get().baseExportDir,
    });
  },

  setDefaultExportDir: (dir) => {
    const scopeId = getUserScopeId(get().user);
    if (scopeId) {
      try {
        localStorage.setItem(`${EXPORT_DIR_PREFIX}${scopeId}`, dir);
      } catch {
        // ignore
      }
    }
    set({ defaultExportDir: dir });
  },

  addLocalProject: (project) => {
    const { user, localProjects } = get();
    const next = [project, ...localProjects].slice(0, 50);
    saveLocalProjectsForUser(user, next);
    set({ localProjects: next });
  },

  renameLocalProject: (id, newTitle, newVideoPath) => {
    const { user, localProjects } = get();
    const next = localProjects.map((p) =>
      p.id === id
        ? {
            ...p,
            title: newTitle,
            outputVideoPath: newVideoPath || p.outputVideoPath,
          }
        : p
    );
    saveLocalProjectsForUser(user, next);
    set({ localProjects: next });
  },

  removeLocalProject: (id) => {
    const { user, localProjects } = get();
    const next = localProjects.filter((p) => p.id !== id);
    saveLocalProjectsForUser(user, next);
    set({ localProjects: next });
  },
}));
