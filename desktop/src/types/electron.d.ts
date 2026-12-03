export interface SelectedVideoFile {
  path: string;
  name: string;
  sizeBytes: number;
}

export interface DesktopAppInfo {
  version: string;
  platform: string;
  defaultExportDir: string;
}

export interface ZorenDesktopBridge {
  getAppInfo: () => Promise<DesktopAppInfo>;
  selectVideoFile: () => Promise<SelectedVideoFile | null>;
  selectExportDir: () => Promise<string | null>;
  openPath: (targetPath: string) => Promise<boolean>;
  openExternal: (url: string) => Promise<boolean>;
  saveSession: (payloadJson: string) => Promise<boolean>;
  loadSession: () => Promise<string | null>;
  onDeepLink: (callback: (url: string) => void) => () => void;
  probeVideo: (videoPath: string) => Promise<{ durationSec: number }>;
  extractAudioForAi: (
    videoPath: string
  ) => Promise<{ audioBase64: string; sizeBytes: number }>;
  renderFinalVideo: (args: {
    videoPath: string;
    exportDir: string;
    projectTitle: string;
    burnSubtitles: boolean;
    segments: Array<{
      id: number;
      start: number;
      end: number;
      translatedText: string;
    }>;
  }) => Promise<{ outputVideoPath: string; srtPath: string }>;
  checkForUpdates: () => Promise<{ status: string; message?: string }>;
  installUpdateNow: () => Promise<boolean>;
  onUpdateStatus: (
    callback: (payload: {
      status: 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error';
      version?: string;
      percent?: number;
      message?: string;
    }) => void
  ) => () => void;
}

export interface ZorenUserProfile {
  ma_nguoi_dung: string;
  ten_dang_nhap: string;
  email: string;
  ho_ten: string;
  vai_tro: 'khach_hang' | 'quan_tri_vien';
  anh_dai_dien?: string | null;
  so_phut_con_lai: number;
  tong_so_phut_da_mua?: number;
}

export interface LocalExportProject {
  id: string;
  title: string;
  sourceFile: string;
  exportDir: string;
  sourceLang: string;
  targetLang: string;
  voiceMode: 'dubbing' | 'subtitle_only';
  durationSec: number;
  minutesUsed: number;
  status: 'HOAN_THANH' | 'DANG_XU_LY' | 'LOI';
  createdAt: string;
}

declare global {
  interface Window {
    zorenDesktop?: ZorenDesktopBridge;
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: Record<string, unknown>) => void;
          renderButton: (el: HTMLElement, cfg: Record<string, unknown>) => void;
        };
      };
    };
  }
}
