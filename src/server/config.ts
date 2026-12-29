import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_KEY_BINDINGS, type AppSettings, type KeyBindings } from '../shared/types.js';

function getDefaultPaths(): { photosDir: string; dataDir: string; configFile: string } {
  // Windows の既存 D:\Antigravity 環境がある場合はそのまま引き継ぐ
  const legacyRoot = 'D:\\Antigravity';
  if (
    process.platform === 'win32' &&
    !process.env.SHUTTER_VAULT_FORCE_USER_HOME &&
    (fs.existsSync(path.join(legacyRoot, 'Data')) ||
      fs.existsSync(path.join(legacyRoot, 'Photos')))
  ) {
    const dataDir = path.join(legacyRoot, 'Data');
    return {
      photosDir: path.join(legacyRoot, 'Photos'),
      dataDir,
      configFile: path.join(dataDir, 'config.json'),
    };
  }

  const home = os.homedir();

  // macOS（Apple Silicon / Intel 共通）の標準フォルダ
  if (process.platform === 'darwin') {
    const appBase = path.join(home, 'Library', 'Application Support', 'ShutterVault');
    return {
      photosDir: path.join(home, 'Pictures', 'ShutterVault'),
      dataDir: path.join(appBase, 'Data'),
      configFile: path.join(appBase, 'config.json'),
    };
  }

  // その他の Windows PC（Dドライブが無いPC含む）では標準のユーザーフォルダを使用
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const appBase = path.join(localAppData, 'ShutterVault');
  return {
    photosDir: path.join(home, 'Pictures', 'ShutterVault'),
    dataDir: path.join(appBase, 'Data'),
    configFile: path.join(appBase, 'config.json'),
  };
}

function pickKey(val: string | undefined, fallback: string): string {
  if (typeof val !== 'string' || val.length === 0) return fallback;
  return val === ' ' ? ' ' : val.trim() || fallback;
}

function normalizeKeyBindings(input?: Partial<KeyBindings>): KeyBindings {
  return {
    pick: pickKey(input?.pick, DEFAULT_KEY_BINDINGS.pick),
    reject: pickKey(input?.reject, DEFAULT_KEY_BINDINGS.reject),
    clear: pickKey(input?.clear, DEFAULT_KEY_BINDINGS.clear),
    prev: pickKey(input?.prev, DEFAULT_KEY_BINDINGS.prev),
    next: pickKey(input?.next, DEFAULT_KEY_BINDINGS.next),
    toggleInfo: pickKey(input?.toggleInfo, DEFAULT_KEY_BINDINGS.toggleInfo),
  };
}

function createDefaultSettings(): AppSettings {
  const { photosDir, dataDir } = getDefaultPaths();
  return {
    photosDir,
    dataDir,
    port: 3847,
    keyBindings: { ...DEFAULT_KEY_BINDINGS },
  };
}

function getConfigFilePath(): string {
  return getDefaultPaths().configFile;
}

export function ensureDirectories(settings: AppSettings): void {
  const dirs = [
    settings.photosDir,
    settings.dataDir,
    path.join(settings.dataDir, 'thumbnails'),
    path.join(settings.dataDir, 'previews'),
    path.join(settings.dataDir, 'tmp'),
  ];
  for (const dir of dirs) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function loadSettings(): AppSettings {
  const defaults = createDefaultSettings();
  const configFile = getConfigFilePath();
  try {
    if (fs.existsSync(configFile)) {
      const raw = fs.readFileSync(configFile, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      const merged: AppSettings = {
        photosDir: parsed.photosDir || defaults.photosDir,
        dataDir: parsed.dataDir || defaults.dataDir,
        port: typeof parsed.port === 'number' && parsed.port > 0 ? parsed.port : defaults.port,
        keyBindings: normalizeKeyBindings(parsed.keyBindings),
      };
      ensureDirectories(merged);
      return merged;
    }
  } catch {
    // 読込やディレクトリ作成に失敗した場合は標準フォルダへ安全にフォールバック
  }
  ensureDirectories(defaults);
  return { ...defaults };
}

export function saveSettings(next: Partial<AppSettings>): AppSettings {
  const current = loadSettings();
  const configFile = getConfigFilePath();
  const merged: AppSettings = {
    photosDir: next.photosDir?.trim() || current.photosDir,
    dataDir: next.dataDir?.trim() || current.dataDir,
    port: typeof next.port === 'number' && next.port > 0 ? next.port : current.port,
    keyBindings: normalizeKeyBindings({
      ...current.keyBindings,
      ...(next.keyBindings || {}),
    }),
  };
  ensureDirectories(merged);
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  fs.writeFileSync(configFile, JSON.stringify(merged, null, 2), 'utf-8');
  return merged;
}

export function getThumbnailsDir(settings: AppSettings): string {
  return path.join(settings.dataDir, 'thumbnails');
}

export function getPreviewsDir(settings: AppSettings): string {
  return path.join(settings.dataDir, 'previews');
}

export function getTmpDir(settings: AppSettings): string {
  return path.join(settings.dataDir, 'tmp');
}

export function getDbPath(settings: AppSettings): string {
  return path.join(settings.dataDir, 'shutter-vault.db');
}
