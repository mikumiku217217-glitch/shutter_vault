import { contextBridge, ipcRenderer } from 'electron';

export interface DesktopUpdateProgress {
  phase: 'downloading' | 'installing' | 'ready' | 'error';
  percent: number;
  message: string;
}

contextBridge.exposeInMainWorld('shutterVaultDesktop', {
  isDesktop: true,
  platform: process.platform,
  selectFolder: (defaultPath?: string): Promise<string | null> =>
    ipcRenderer.invoke('dialog:selectFolder', defaultPath),
  downloadUpdate: (
    downloadUrl: string,
    assetName?: string,
  ): Promise<{ ok: boolean; filePath?: string; error?: string }> =>
    ipcRenderer.invoke('update:download', { downloadUrl, assetName }),
  applyUpdateAndRestart: (filePath: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('update:apply', { filePath }),
  onUpdateProgress: (cb: (ev: DesktopUpdateProgress) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: DesktopUpdateProgress) => cb(data);
    ipcRenderer.on('update:progress', handler);
    return () => ipcRenderer.removeListener('update:progress', handler);
  },
});
