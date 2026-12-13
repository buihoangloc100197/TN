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

export interface ProcessProgressPayload {
  phase: 'extract-audio' | 'tts-dubbing' | 'render-video';
  percent: number;
  currentTimeSec: number;
  totalDurationSec: number;
  frame?: number;
  fps?: number;
  speed?: string;
  sizeText?: string;
  message: string;
}

export interface TiktokUploadProgressPayload {
  percent: number;
  uploadedBytes: number;
  totalBytes: number;
  chunkIndex: number;
  totalChunks: number;
}

export interface ScannedFolderVideo {
  path: string;
  name: string;
  title: string;
  sizeBytes: number;
  durationSec: number;
  estimatedMinutes: number;
}

export interface ZorenDesktopBridge {
  getAppInfo: () => Promise<DesktopAppInfo>;
  getMediaUrl: (filePath: string) => Promise<string>;
  selectVideoFile: () => Promise<SelectedVideoFile | null>;
  downloadVideoFromUrl: (rawUrl: string) => Promise<{
    path: string;
    name: string;
    title: string;
    sizeBytes: number;
    durationSec: number;
  }>;
  onUrlDownloadProgress: (
    callback: (payload: {
      percent: number;
      message: string;
      downloadedMb?: number;
      totalMb?: number;
    }) => void
  ) => () => void;
  selectVideoFolder: () => Promise<{
    folderPath: string;
    folderName: string;
    files: ScannedFolderVideo[];
  } | null>;
  selectExportDir: () => Promise<string | null>;
  openPath: (targetPath: string) => Promise<boolean>;
  openExternal: (url: string) => Promise<boolean>;
  saveSession: (payloadJson: string) => Promise<boolean>;
  loadSession: () => Promise<string | null>;
  onDeepLink: (callback: (url: string) => void) => () => void;
  probeVideo: (videoPath: string) => Promise<{ durationSec: number }>;
  extractAudioForAi: (
    videoPath: string,
    durationSec?: number
  ) => Promise<{ audioBase64: string; sizeBytes: number }>;
  renderFinalVideo: (args: {
    videoPath: string;
    exportDir: string;
    projectTitle: string;
    burnSubtitles: boolean;
    audioMode?: 'dubbing' | 'subtitle_only';
    voiceGender?: 'auto' | 'female' | 'male';
    targetLang?: string;
    resolution?: 'original' | '720p' | '1080p' | '4k';
    durationSec?: number;
    apiBaseUrl?: string;
    authToken?: string;
    jobToken?: string;
    segments: Array<{
      id: number;
      start: number;
      end: number;
      translatedText: string;
      speaker?: string;
      emotion?: string;
    }>;
  }) => Promise<{ outputVideoPath: string; srtPath: string }>;
  cancelProcessing: () => Promise<boolean>;
  onProcessProgress: (
    callback: (payload: ProcessProgressPayload) => void
  ) => () => void;
  statFile: (
    filePath: string
  ) => Promise<{ exists: boolean; sizeBytes: number }>;
  renameProjectFile: (args: {
    oldVideoPath?: string;
    newTitle: string;
  }) => Promise<{ renamed: boolean; newVideoPath?: string; error?: string }>;
  deleteProjectFile: (args: {
    videoPath?: string;
  }) => Promise<{ deleted: boolean; error?: string }>;
  splitVideoForTiktok: (
    filePath: string,
    maxPartSec?: number
  ) => Promise<{
    totalDurationSec: number;
    parts: Array<{
      index: number;
      total: number;
      filePath: string;
      sizeBytes: number;
      durationSec: number;
      isTemp: boolean;
    }>;
  }>;
  cleanupTempFiles: (paths: string[]) => Promise<boolean>;
  uploadFileToTiktok: (args: {
    filePath: string;
    uploadUrl: string;
    chunkSize: number;
    totalChunkCount: number;
  }) => Promise<{ uploaded: boolean; totalBytes: number }>;
  onTiktokUploadProgress: (
    callback: (payload: TiktokUploadProgressPayload) => void
  ) => () => void;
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
  outputVideoPath?: string;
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
