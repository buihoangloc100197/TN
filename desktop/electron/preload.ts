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

  selectVideoFile: (): Promise<SelectedVideoFile | null> =>
    ipcRenderer.invoke('zoren:select-video-file'),

  selectExportDir: (): Promise<string | null> =>
    ipcRenderer.invoke('zoren:select-export-dir'),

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
    videoPath: string
  ): Promise<{ audioBase64: string; sizeBytes: number }> =>
    ipcRenderer.invoke('zoren:extract-audio', videoPath),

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
  }): Promise<{ outputVideoPath: string; srtPath: string }> =>
    ipcRenderer.invoke('zoren:render-video', args),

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
