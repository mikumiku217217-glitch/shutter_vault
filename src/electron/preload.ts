import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('shutterVaultDesktop', {
  isDesktop: true,
  platform: process.platform,
  selectFolder: (defaultPath?: string): Promise<string | null> =>
    ipcRenderer.invoke('dialog:selectFolder', defaultPath),
});
