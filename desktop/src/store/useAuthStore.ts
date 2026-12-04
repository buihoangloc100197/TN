import { create } from 'zustand';
import { apiClient, setApiAccessToken } from '@/lib/api';
import type { LocalExportProject, ZorenUserProfile } from '@/types/electron';

const STORAGE_FALLBACK_KEY = 'zoren_desktop_session_v1';
const LOCAL_PROJECTS_KEY = 'zoren_desktop_projects_v1';
const EXPORT_DIR_KEY = 'zoren_desktop_export_dir_v1';

interface AuthState {
  token: string | null;
  user: ZorenUserProfile | null;
  hydrated: boolean;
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

function loadLocalProjects(): LocalExportProject[] {
  try {
    const raw = localStorage.getItem(LOCAL_PROJECTS_KEY);
    return raw ? (JSON.parse(raw) as LocalExportProject[]) : [];
  } catch {
    return [];
  }
}

export const useAuthStore = create<AuthState>((set, get) => ({
  token: null,
  user: null,
  hydrated: false,
  defaultExportDir: 'Documents\\ZOREN Studio\\Exports',
  localProjects: [],

  hydrate: async () => {
    try {
      let defaultExportDir = get().defaultExportDir;
      const savedDir = localStorage.getItem(EXPORT_DIR_KEY);
      if (savedDir && savedDir.trim()) {
        defaultExportDir = savedDir.trim();
      } else if (window.zorenDesktop) {
        const info = await window.zorenDesktop.getAppInfo();
        defaultExportDir = info.defaultExportDir;
      }

      let rawSession: string | null = null;
      if (window.zorenDesktop) {
        rawSession = await window.zorenDesktop.loadSession();
      } else {
        rawSession = localStorage.getItem(STORAGE_FALLBACK_KEY);
      }

      const projects = loadLocalProjects();

      if (rawSession) {
        const parsed = JSON.parse(rawSession) as {
          token?: string;
          user?: ZorenUserProfile;
        };
        if (parsed.token && parsed.user) {
          setApiAccessToken(parsed.token);
          set({
            token: parsed.token,
            user: parsed.user,
            defaultExportDir,
            localProjects: projects,
            hydrated: true,
          });
          // Làm mới số dư phút mới nhất từ Server
          get().refreshProfile().catch(() => {});
          return;
        }
      }

      set({ defaultExportDir, localProjects: projects, hydrated: true });
    } catch {
      set({ hydrated: true });
    }
  },

  setSession: async (token, user) => {
    setApiAccessToken(token);
    const payload = JSON.stringify({ token, user });
    if (window.zorenDesktop) {
      await window.zorenDesktop.saveSession(payload);
    } else {
      localStorage.setItem(STORAGE_FALLBACK_KEY, payload);
    }
    set({ token, user });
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
    set({ token: null, user: null });
  },

  setDefaultExportDir: (dir) => {
    try {
      localStorage.setItem(EXPORT_DIR_KEY, dir);
    } catch {
      // ignore
    }
    set({ defaultExportDir: dir });
  },

  addLocalProject: (project) => {
    const next = [project, ...get().localProjects].slice(0, 50);
    try {
      localStorage.setItem(LOCAL_PROJECTS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
    set({ localProjects: next });
  },

  renameLocalProject: (id, newTitle, newVideoPath) => {
    const next = get().localProjects.map((p) =>
      p.id === id
        ? {
            ...p,
            title: newTitle,
            outputVideoPath: newVideoPath || p.outputVideoPath,
          }
        : p
    );
    try {
      localStorage.setItem(LOCAL_PROJECTS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    set({ localProjects: next });
  },

  removeLocalProject: (id) => {
    const next = get().localProjects.filter((p) => p.id !== id);
    try {
      localStorage.setItem(LOCAL_PROJECTS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    set({ localProjects: next });
  },
}));
