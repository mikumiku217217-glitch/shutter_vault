import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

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

function sendUpdateProgress(
  phase: 'downloading' | 'installing' | 'ready' | 'error',
  percent: number,
  message: string,
): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('update:progress', { phase, percent, message });
  }
}

ipcMain.handle(
  'update:download',
  async (_event, params: { downloadUrl: string; assetName?: string }) => {
    try {
      const { downloadUrl, assetName } = params;
      if (!downloadUrl || !downloadUrl.startsWith('https://')) {
        return { ok: false, error: 'ダウンロードURLが不正です' };
      }

      const updateDir = path.join(os.tmpdir(), 'shuttervault-update');
      fs.mkdirSync(updateDir, { recursive: true });
      const safeName = (
        assetName ||
        path.basename(new URL(downloadUrl).pathname) ||
        (process.platform === 'win32' ? 'ShutterVault-Setup.exe' : 'ShutterVault-mac.zip')
      ).replace(/[^a-zA-Z0-9._-]/g, '_');
      const targetFile = path.join(updateDir, safeName);

      sendUpdateProgress('downloading', 0, '最新版をダウンロード中...');

      const res = await fetch(downloadUrl, {
        redirect: 'follow',
        headers: { 'User-Agent': 'ShutterVault-AutoUpdater' },
      });
      if (!res.ok || !res.body) {
        throw new Error(`ダウンロードに失敗しました (HTTP ${res.status})`);
      }

      const totalBytes = Number(res.headers.get('content-length') || 0);
      let receivedBytes = 0;
      let lastReported = -1;

      const ws = fs.createWriteStream(targetFile);
      const reader = res.body.getReader();

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            receivedBytes += value.byteLength;
            ws.write(Buffer.from(value));
            if (totalBytes > 0) {
              const pct = Math.min(99, Math.round((receivedBytes / totalBytes) * 100));
              if (pct !== lastReported) {
                lastReported = pct;
                sendUpdateProgress('downloading', pct, `最新版をダウンロード中... ${pct}%`);
              }
            }
          }
        }
      } finally {
        await new Promise<void>((resolve, reject) => {
          ws.on('finish', resolve);
          ws.on('error', reject);
          ws.end();
        });
      }

      sendUpdateProgress('ready', 100, 'ダウンロード完了！アップデートを適用できます');
      return { ok: true, filePath: targetFile };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ダウンロードに失敗しました';
      sendUpdateProgress('error', 0, msg);
      return { ok: false, error: msg };
    }
  },
);

ipcMain.handle('update:apply', async (_event, params: { filePath: string }) => {
  try {
    const { filePath } = params;
    if (!filePath || !fs.existsSync(filePath)) {
      return { ok: false, error: 'ダウンロード済みファイルが見つかりません' };
    }

    if (!app.isPackaged) {
      void shell.showItemInFolder(filePath);
      return {
        ok: false,
        error: '開発モードでは自動上書きできません（インストール版で自動更新されます）',
      };
    }

    sendUpdateProgress('installing', 100, 'アップデートを適用して再起動します...');

    if (process.platform === 'win32') {
      const exePath = process.execPath;
      const installDir = path.dirname(exePath);
      const scriptPath = path.join(os.tmpdir(), 'shuttervault-update', 'apply-update.cmd');
      const bat = [
        '@echo off',
        'chcp 65001 >nul',
        'timeout /t 2 /nobreak >nul',
        `"${filePath}" /S /D=${installDir}`,
        'timeout /t 2 /nobreak >nul',
        `start "" "${exePath}"`,
        'del "%~f0"',
      ].join('\r\n');
      fs.writeFileSync(scriptPath, bat, 'utf-8');

      await stopBackendServer();
      const child = spawn('cmd.exe', ['/c', scriptPath], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      child.unref();
      isQuitting = true;
      app.quit();
      return { ok: true };
    }

    if (process.platform === 'darwin') {
      // .../ShutterVault.app/Contents/MacOS/ShutterVault -> .../ShutterVault.app
      const currentAppBundle = path.resolve(process.execPath, '..', '..', '..');
      if (!currentAppBundle.endsWith('.app')) {
        void shell.showItemInFolder(filePath);
        return { ok: false, error: 'アプリバンドルの位置を特定できませんでした' };
      }

      if (filePath.toLowerCase().endsWith('.zip')) {
        const extractDir = path.join(os.tmpdir(), 'shuttervault-update', `extract-${Date.now()}`);
        fs.mkdirSync(extractDir, { recursive: true });
        await execFileAsync('ditto', ['-xk', filePath, extractDir]);

        const entries = fs.readdirSync(extractDir);
        const appName = entries.find((e) => e.endsWith('.app'));
        if (!appName) {
          throw new Error('解凍したアーカイブ内に .app が見つかりませんでした');
        }
        const extractedApp = path.join(extractDir, appName);
        const scriptPath = path.join(os.tmpdir(), 'shuttervault-update', 'apply-update.sh');
        const q = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
        const sh = [
          '#!/bin/sh',
          'sleep 2',
          `rm -rf ${q(currentAppBundle)}`,
          `mv ${q(extractedApp)} ${q(currentAppBundle)}`,
          `xattr -dr com.apple.quarantine ${q(currentAppBundle)} 2>/dev/null || true`,
          `open -n ${q(currentAppBundle)}`,
          `rm -rf ${q(extractDir)}`,
          'rm -f "$0"',
        ].join('\n');
        fs.writeFileSync(scriptPath, sh, { encoding: 'utf-8', mode: 0o755 });

        await stopBackendServer();
        const child = spawn('/bin/sh', [scriptPath], {
          detached: true,
          stdio: 'ignore',
        });
        child.unref();
        isQuitting = true;
        app.quit();
        return { ok: true };
      }

      // .dmg の場合は Finder で開く
      await shell.openPath(filePath);
      return { ok: true };
    }

    void shell.showItemInFolder(filePath);
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'アップデートの適用に失敗しました';
    sendUpdateProgress('error', 0, msg);
    return { ok: false, error: msg };
  }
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
