import fs from 'node:fs';
import path from 'node:path';
import type { AppSettings, MediaType } from '../shared/types.js';
import type { PhotoDatabase } from './db.js';
import { getPreviewsDir, getThumbnailsDir, getTmpDir } from './config.js';
import { getImportJobStatus } from './importer.js';
import {
  extractMetadata,
  generateCaches,
  generateVideoCaches,
  isJpegFile,
  isRawFile,
  isSupportedPhotoFile,
  isVideoFile,
} from './media.js';

export interface SyncResult {
  removedPhotos: number;
  updatedPaths: number;
  removedCaches: number;
  addedPhotos: number;
  changed: boolean;
}

interface PendingPair {
  mediaType: MediaType;
  baseName: string;
  rawPath: string | null;
  jpegPath: string | null;
  videoPath: string | null;
}

function safeUnlink(filePath: string): boolean {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

function normalizePathKey(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function collectSupportedFilesRecursive(dir: string, out: string[] = []): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSupportedFilesRecursive(fullPath, out);
    } else if (entry.isFile() && isSupportedPhotoFile(fullPath)) {
      out.push(fullPath);
    }
  }
  return out;
}

/**
 * コピー途中（サイズ増加中・ロック中）のファイルを誤って読まないよう、
 * わずかな間隔でサイズが変わらないか軽く確認する。
 */
async function isFileReady(filePath: string): Promise<boolean> {
  try {
    const stat1 = fs.statSync(filePath);
    if (stat1.size === 0) return false;
    // 更新から1秒以内のファイルだけ200ms待ってサイズ安定を確認
    if (Date.now() - stat1.mtimeMs < 1500) {
      await new Promise((r) => setTimeout(r, 250));
      const stat2 = fs.statSync(filePath);
      if (stat2.size !== stat1.size || stat2.size === 0) return false;
    }
    const fd = fs.openSync(filePath, 'r');
    fs.closeSync(fd);
    return true;
  } catch {
    return false;
  }
}

/**
 * DBに登録されている写真のローカル実ファイル（RAW / JPEG / 動画）の存在を検証し、
 * - すべて消えていればDBレコード＋サムネイル/プレビューキャッシュを削除
 * - 片方だけ消えていればその側のパス/サイズをクリア
 * - DBから参照されていない孤立キャッシュファイルも一掃
 */
export function syncLibraryFiles(db: PhotoDatabase, settings: AppSettings): SyncResult {
  // 取り込み実行中は新規キャッシュ作成途中のためスキップ
  if (getImportJobStatus().state === 'running') {
    return {
      removedPhotos: 0,
      updatedPaths: 0,
      removedCaches: 0,
      addedPhotos: 0,
      changed: false,
    };
  }

  const thumbnailsDir = getThumbnailsDir(settings);
  const previewsDir = getPreviewsDir(settings);
  const tmpDir = getTmpDir(settings);

  const photos = db.getAllPhotosForCleanup();
  let removedPhotos = 0;
  let updatedPaths = 0;
  let removedCaches = 0;

  const activeThumbFiles = new Set<string>();
  const activePreviewFiles = new Set<string>();

  for (const p of photos) {
    const rawExists = Boolean(p.rawPath && fs.existsSync(p.rawPath));
    const jpegExists = Boolean(p.jpegPath && fs.existsSync(p.jpegPath));
    const videoExists = Boolean(p.videoPath && fs.existsSync(p.videoPath));

    if (!rawExists && !jpegExists && !videoExists) {
      db.deletePhotoRecord(p.id);
      removedPhotos += 1;
      if (p.thumbFile && safeUnlink(path.join(thumbnailsDir, path.basename(p.thumbFile)))) {
        removedCaches += 1;
      }
      if (p.previewFile && safeUnlink(path.join(previewsDir, path.basename(p.previewFile)))) {
        removedCaches += 1;
      }
      continue;
    }

    if (p.rawPath && !rawExists) {
      db.clearRawPath(p.id);
      updatedPaths += 1;
    }
    if (p.jpegPath && !jpegExists) {
      db.clearJpegPath(p.id);
      updatedPaths += 1;
    }

    if (p.thumbFile) activeThumbFiles.add(path.basename(p.thumbFile));
    if (p.previewFile) activePreviewFiles.add(path.basename(p.previewFile));
  }

  // 孤立キャッシュの掃除
  removedCaches += purgeOrphanFilesInDir(thumbnailsDir, activeThumbFiles);
  removedCaches += purgeOrphanFilesInDir(previewsDir, activePreviewFiles);
  removedCaches += purgeOrphanFilesInDir(tmpDir, new Set<string>());

  return {
    removedPhotos,
    updatedPaths,
    removedCaches,
    addedPhotos: 0,
    changed: removedPhotos > 0 || updatedPaths > 0 || removedCaches > 0,
  };
}

let autoIngestRunning = false;
let autoIngestPending = false;

/**
 * ローカル保存先フォルダに直接コピー・配置された未登録の写真/動画を高速検出し、
 * コピー移動なしでその場のパスのままDB登録＆キャッシュ生成を行う。
 */
export async function syncAndIngestLibrary(
  db: PhotoDatabase,
  settings: AppSettings,
  onProgressNotify?: (reason: string) => void,
): Promise<SyncResult> {
  const baseResult = syncLibraryFiles(db, settings);

  if (getImportJobStatus().state === 'running') {
    return baseResult;
  }

  if (autoIngestRunning) {
    autoIngestPending = true;
    return baseResult;
  }

  autoIngestRunning = true;
  let addedPhotos = 0;

  try {
    const roots = db.getWatchedRootDirs(settings.photosDir);
    const registeredPaths = db.getRegisteredFilePathSet();

    // 監視ルート配下のすべての対応ファイルを収集し、未登録ファイルだけ抽出
    const seenFiles = new Set<string>();
    const unregisteredFiles: string[] = [];

    for (const root of roots) {
      if (!root || !fs.existsSync(root)) continue;
      const allFiles = collectSupportedFilesRecursive(root);
      for (const f of allFiles) {
        const key = normalizePathKey(f);
        if (seenFiles.has(key)) continue;
        seenFiles.add(key);
        if (!registeredPaths.has(key)) {
          unregisteredFiles.push(f);
        }
      }
    }

    if (unregisteredFiles.length === 0) {
      return baseResult;
    }

    // 未登録ファイルを RAW+JPEG ペア / 動画にまとめる
    const pairMap = new Map<string, PendingPair>();
    for (const filePath of unregisteredFiles) {
      const dir = path.dirname(filePath);
      const ext = path.extname(filePath);
      const baseName = path.basename(filePath, ext);

      if (isVideoFile(filePath)) {
        const k = `video::${dir.toLowerCase()}::${path.basename(filePath).toLowerCase()}`;
        pairMap.set(k, {
          mediaType: 'video',
          baseName,
          rawPath: null,
          jpegPath: null,
          videoPath: filePath,
        });
      } else {
        const k = `photo::${dir.toLowerCase()}::${baseName.toLowerCase()}`;
        let pair = pairMap.get(k);
        if (!pair) {
          pair = { mediaType: 'photo', baseName, rawPath: null, jpegPath: null, videoPath: null };
          pairMap.set(k, pair);
        }
        if (isRawFile(filePath)) pair.rawPath = filePath;
        else if (isJpegFile(filePath)) pair.jpegPath = filePath;
      }
    }

    const thumbnailsDir = getThumbnailsDir(settings);
    const previewsDir = getPreviewsDir(settings);
    const tmpDir = getTmpDir(settings);

    for (const pair of pairMap.values()) {
      if (getImportJobStatus().state === 'running') break;
      const primary = pair.videoPath || pair.rawPath || pair.jpegPath;
      if (!primary) continue;

      if (!(await isFileReady(primary))) {
        continue;
      }

      try {
        const primaryStat = fs.statSync(primary);
        const meta = await extractMetadata(primary);
        const sigPrefix = pair.mediaType === 'video' ? 'VID__' : '';
        const signature = `${sigPrefix}${pair.baseName.toUpperCase()}__${meta.takenAt}__${primaryStat.size}`;

        // 親フォルダが YYYY-MM-DD で始まっていればそのフォルダ名（イベント名含む）をそのまま使う
        const parentName = path.basename(path.dirname(primary));
        const dateFolder = /^\d{4}-\d{2}-\d{2}/.test(parentName)
          ? parentName
          : `${meta.year}-${meta.month}-${meta.day}`;

        const rawSize =
          pair.rawPath && fs.existsSync(pair.rawPath) ? fs.statSync(pair.rawPath).size : 0;
        const jpegSize =
          pair.jpegPath && fs.existsSync(pair.jpegPath) ? fs.statSync(pair.jpegPath).size : 0;
        const videoSize =
          pair.videoPath && fs.existsSync(pair.videoPath) ? fs.statSync(pair.videoPath).size : 0;

        const caches =
          pair.mediaType === 'video' && pair.videoPath
            ? await generateVideoCaches({
                cacheKey: signature,
                videoPath: pair.videoPath,
                durationSec: meta.durationSec,
                thumbnailsDir,
                previewsDir,
                tmpDir,
              })
            : await generateCaches({
                cacheKey: signature,
                rawPath: pair.rawPath,
                jpegPath: pair.jpegPath,
                thumbnailsDir,
                previewsDir,
                tmpDir,
              });

        db.upsertPhoto({
          mediaType: pair.mediaType,
          baseName: pair.baseName,
          rawPath: pair.rawPath,
          rawExt: pair.rawPath ? path.extname(pair.rawPath).toUpperCase() : null,
          jpegPath: pair.jpegPath,
          videoPath: pair.videoPath,
          videoExt: pair.videoPath ? path.extname(pair.videoPath).toUpperCase() : null,
          thumbFile: caches.thumbFile,
          previewFile: caches.previewFile,
          takenAt: meta.takenAt,
          year: meta.year,
          month: meta.month,
          dateFolder,
          cameraMake: meta.cameraMake,
          cameraModel: meta.cameraModel,
          lensModel: meta.lensModel,
          focalLength: meta.focalLength,
          aperture: meta.aperture,
          shutterSpeed: meta.shutterSpeed,
          iso: meta.iso,
          width: caches.width ?? meta.width,
          height: caches.height ?? meta.height,
          durationSec: meta.durationSec,
          latitude: meta.latitude,
          longitude: meta.longitude,
          rawSize,
          jpegSize,
          videoSize,
          fileSignature: signature,
        });

        addedPhotos += 1;
        // 複数枚まとめてドロップされたときも画面がリアルタイムに増えるよう適度に通知
        if (addedPhotos % 5 === 0) {
          onProgressNotify?.('fs-auto-ingest');
        }
      } catch (err) {
        console.error('[auto-ingest] failed:', primary, err);
      }
    }
  } finally {
    autoIngestRunning = false;
  }

  if (addedPhotos > 0) {
    onProgressNotify?.('fs-auto-ingest');
  }

  // 処理中に別のファイル変更が来ていた場合は1回だけ追従チェック
  if (autoIngestPending) {
    autoIngestPending = false;
    void syncAndIngestLibrary(db, settings, onProgressNotify);
  }

  return {
    ...baseResult,
    addedPhotos,
    changed: baseResult.changed || addedPhotos > 0,
  };
}

function purgeOrphanFilesInDir(dir: string, keepNames: Set<string>): number {
  let removed = 0;
  try {
    if (!fs.existsSync(dir)) return 0;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (!keepNames.has(entry.name)) {
        if (safeUnlink(path.join(dir, entry.name))) {
          removed += 1;
        }
      }
    }
  } catch {
    // ignore
  }
  return removed;
}

/**
 * 写真保存フォルダの変更をリアルタイム監視し、
 * ローカルでの追加・削除・変更を検知したら自動で同期＆コールバック通知する。
 */
export class LibraryWatcher {
  private watchers = new Map<string, fs.FSWatcher>();
  private debounceTimer: NodeJS.Timeout | null = null;
  private onChange: () => void;

  constructor(onChange: () => void) {
    this.onChange = onChange;
  }

  updateRoots(roots: string[]): void {
    const normalizedNext = new Set<string>();
    for (const r of roots) {
      if (!r) continue;
      try {
        if (fs.existsSync(r) && fs.statSync(r).isDirectory()) {
          normalizedNext.add(path.resolve(r));
        }
      } catch {
        // ignore
      }
    }

    for (const [dir, watcher] of this.watchers.entries()) {
      if (!normalizedNext.has(dir)) {
        try {
          watcher.close();
        } catch {
          // ignore
        }
        this.watchers.delete(dir);
      }
    }

    for (const dir of normalizedNext) {
      if (this.watchers.has(dir)) continue;
      try {
        const watcher = fs.watch(dir, { recursive: true }, () => {
          this.scheduleTrigger();
        });
        watcher.on('error', () => {
          try {
            watcher.close();
          } catch {
            // ignore
          }
          this.watchers.delete(dir);
        });
        this.watchers.set(dir, watcher);
      } catch {
        // recursive watch 非対応環境ではスキップ（フォーカス時同期でカバー）
      }
    }
  }

  private scheduleTrigger(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.onChange();
    }, 900);
  }

  close(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    for (const watcher of this.watchers.values()) {
      try {
        watcher.close();
      } catch {
        // ignore
      }
    }
    this.watchers.clear();
  }
}
