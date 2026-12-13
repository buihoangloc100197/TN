import { contextBridge, ipcRenderer } from 'electron';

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

contextBridge.exposeInMainWorld('zorenDesktop', {
  getAppInfo: (): Promise<DesktopAppInfo> =>
    ipcRenderer.invoke('zoren:get-app-info'),

  getMediaUrl: (filePath: string): Promise<string> =>
    ipcRenderer.invoke('zoren:get-media-url', filePath),

  selectVideoFile: (): Promise<SelectedVideoFile | null> =>
    ipcRenderer.invoke('zoren:select-video-file'),

  downloadVideoFromUrl: (
    rawUrl: string
  ): Promise<{
    path: string;
    name: string;
    title: string;
    sizeBytes: number;
    durationSec: number;
  }> => ipcRenderer.invoke('zoren:download-video-url', rawUrl),

  onUrlDownloadProgress: (
    callback: (payload: {
      percent: number;
      message: string;
      downloadedMb?: number;
      totalMb?: number;
    }) => void
  ): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: any) =>
      callback(payload);
    ipcRenderer.on('zoren:url-download-progress', handler);
    return () =>
      ipcRenderer.removeListener('zoren:url-download-progress', handler);
  },

  selectExportDir: (): Promise<string | null> =>
    ipcRenderer.invoke('zoren:select-export-dir'),

  selectVideoFolder: (): Promise<{
    folderPath: string;
    folderName: string;
    files: Array<{
      path: string;
      name: string;
      title: string;
      sizeBytes: number;
      durationSec: number;
      estimatedMinutes: number;
    }>;
  } | null> => ipcRenderer.invoke('zoren:select-video-folder'),

  openPath: (targetPath: string): Promise<boolean> =>
    ipcRenderer.invoke('zoren:open-path', targetPath),

  openExternal: (url: string): Promise<boolean> =>
    ipcRenderer.invoke('zoren:open-external', url),

  saveSession: (payloadJson: string): Promise<boolean> =>
    ipcRenderer.invoke('zoren:save-session', payloadJson),

  loadSession: (): Promise<string | null> =>
    ipcRenderer.invoke('zoren:load-session'),

  onDeepLink: (callback: (url: string) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, url: string) =>
      callback(url);
    ipcRenderer.on('zoren:deep-link', handler);
    return () => ipcRenderer.removeListener('zoren:deep-link', handler);
  },

  probeVideo: (videoPath: string): Promise<{ durationSec: number }> =>
    ipcRenderer.invoke('zoren:probe-video', videoPath),

  extractAudioForAi: (
    videoPath: string,
    durationSec?: number
  ): Promise<{ audioBase64: string; sizeBytes: number }> =>
    ipcRenderer.invoke('zoren:extract-audio', videoPath, durationSec),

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
  }): Promise<{ outputVideoPath: string; srtPath: string }> =>
    ipcRenderer.invoke('zoren:render-video', args),

  cancelProcessing: (): Promise<boolean> =>
    ipcRenderer.invoke('zoren:cancel-processing'),

  onProcessProgress: (
    callback: (payload: {
      phase: 'extract-audio' | 'tts-dubbing' | 'render-video';
      percent: number;
      currentTimeSec: number;
      totalDurationSec: number;
      frame?: number;
      fps?: number;
      speed?: string;
      sizeText?: string;
      message: string;
    }) => void
  ): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: any) =>
      callback(payload);
    ipcRenderer.on('zoren:process-progress', handler);
    return () => ipcRenderer.removeListener('zoren:process-progress', handler);
  },

  statFile: (
    filePath: string
  ): Promise<{ exists: boolean; sizeBytes: number }> =>
    ipcRenderer.invoke('zoren:stat-file', filePath),

  renameProjectFile: (args: {
    oldVideoPath?: string;
    newTitle: string;
  }): Promise<{ renamed: boolean; newVideoPath?: string; error?: string }> =>
    ipcRenderer.invoke('zoren:rename-project-file', args),

  deleteProjectFile: (args: {
    videoPath?: string;
  }): Promise<{ deleted: boolean; error?: string }> =>
    ipcRenderer.invoke('zoren:delete-project-file', args),

  splitVideoForTiktok: (
    filePath: string,
    maxPartSec?: number
  ): Promise<{
    totalDurationSec: number;
    parts: Array<{
      index: number;
      total: number;
      filePath: string;
      sizeBytes: number;
      durationSec: number;
      isTemp: boolean;
    }>;
  }> => ipcRenderer.invoke('zoren:split-video-for-tiktok', filePath, maxPartSec),

  cleanupTempFiles: (paths: string[]): Promise<boolean> =>
    ipcRenderer.invoke('zoren:cleanup-temp-files', paths),

  uploadFileToTiktok: (args: {
    filePath: string;
    uploadUrl: string;
    chunkSize: number;
    totalChunkCount: number;
  }): Promise<{ uploaded: boolean; totalBytes: number }> =>
    ipcRenderer.invoke('zoren:upload-tiktok', args),

  onTiktokUploadProgress: (
    callback: (payload: {
      percent: number;
      uploadedBytes: number;
      totalBytes: number;
      chunkIndex: number;
      totalChunks: number;
    }) => void
  ): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: any) =>
      callback(payload);
    ipcRenderer.on('zoren:tiktok-upload-progress', handler);
    return () =>
      ipcRenderer.removeListener('zoren:tiktok-upload-progress', handler);
  },

  checkForUpdates: (): Promise<{ status: string; message?: string }> =>
    ipcRenderer.invoke('zoren:check-updates'),

  installUpdateNow: (): Promise<boolean> =>
    ipcRenderer.invoke('zoren:install-update'),

  onUpdateStatus: (
    callback: (payload: {
      status: 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error';
      version?: string;
      percent?: number;
      message?: string;
    }) => void
  ): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: any) =>
      callback(payload);
    ipcRenderer.on('zoren:update-status', handler);
    return () => ipcRenderer.removeListener('zoren:update-status', handler);
  },
});
