import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

let mainWindow: BrowserWindow | null = null;
let serverProcess: ChildProcess | null = null;
let isQuitting = false;
const SERVER_PORT = Number(process.env.SHUTTER_VAULT_PORT || 3847);
const SERVER_URL = `http://127.0.0.1:${SERVER_PORT}`;

// 二重起動を防止し、すでに起動中ならそのウィンドウを前面に出す
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

async function waitForServer(url: string, timeoutMs = 20000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('バックエンドサーバーの起動がタイムアウトしました');
}

function startBackendServer(): void {
  const appRoot = path.resolve(__dirname, '..', '..');
  const serverEntry = path.resolve(__dirname, '..', 'server', 'index.js');

  // Electron本体内蔵のNode.js（ELECTRON_RUN_AS_NODE=1）でサーバーを起動するため、
  // システムにNode.jsが入っていなくても .exe 単体で完結動作する
  serverProcess = spawn(process.execPath, [serverEntry], {
    cwd: appRoot,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      SHUTTER_VAULT_PORT: String(SERVER_PORT),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  serverProcess.stdout?.on('data', (chunk: Buffer) => {
    process.stdout.write(chunk);
  });

  serverProcess.stderr?.on('data', (chunk: Buffer) => {
    process.stderr.write(chunk);
  });

  serverProcess.on('exit', (code) => {
    console.log(`[Electron] Backend server exited with code ${code}`);
    serverProcess = null;
  });
}

function stopBackendServer(): Promise<void> {
  return new Promise((resolve) => {
    if (!serverProcess || serverProcess.killed || serverProcess.exitCode !== null) {
      serverProcess = null;
      resolve();
      return;
    }
    const proc = serverProcess;
    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {
        // ignore
      }
      serverProcess = null;
      resolve();
    }, 2500);

    proc.once('exit', () => {
      clearTimeout(timer);
      serverProcess = null;
      resolve();
    });

    try {
      proc.kill('SIGTERM');
    } catch {
      clearTimeout(timer);
      serverProcess = null;
      resolve();
    }
  });
}

function resolveWindowIcon(): string | undefined {
  const candidates = [
    path.resolve(__dirname, '..', '..', 'build', 'icon.ico'),
    path.resolve(__dirname, '..', '..', 'build', 'icon.png'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

async function createWindow(): Promise<void> {
  const isMac = process.platform === 'darwin';
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#050507',
    title: 'ShutterVault',
    icon: resolveWindowIcon(),
    autoHideMenuBar: true,
    ...(isMac
      ? {
          titleBarStyle: 'hiddenInset' as const,
          trafficLightPosition: { x: 14, y: 12 },
        }
      : {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: {
            color: '#08080b',
            symbolColor: '#e4e4e7',
            height: 36,
          },
        }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  await mainWindow.loadURL(SERVER_URL);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('dialog:selectFolder', async (_event, defaultPath?: string) => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    defaultPath: defaultPath || undefined,
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

if (gotTheLock) {
  app.whenReady().then(async () => {
    startBackendServer();
    try {
      await waitForServer(SERVER_URL);
      await createWindow();
    } catch (err) {
      console.error(err);
      dialog.showErrorBox(
        'ShutterVault 起動エラー',
        err instanceof Error ? err.message : 'サーバーを起動できませんでした',
      );
      stopBackendServer();
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow();
    }
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('before-quit', (e) => {
    if (isQuitting) return;
    if (serverProcess && !serverProcess.killed && serverProcess.exitCode === null) {
      e.preventDefault();
      isQuitting = true;
      void stopBackendServer().finally(() => {
        app.quit();
      });
    }
  });
}
