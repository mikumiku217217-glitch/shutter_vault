import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  AppSettings,
  ImportDateGroup,
  ImportJobStatus,
  ImportPreviewResult,
  MediaType,
  SdCardInfo,
} from '../shared/types.js';
import type { PhotoDatabase } from './db.js';
import { getPreviewsDir, getThumbnailsDir, getTmpDir } from './config.js';
import {
  extractMetadata,
  generateCaches,
  generateVideoCaches,
  isJpegFile,
  isRawFile,
  isSupportedPhotoFile,
  isVideoFile,
} from './media.js';

interface FilePair {
  mediaType: MediaType;
  baseName: string;
  rawPath: string | null;
  jpegPath: string | null;
  videoPath: string | null;
}

let currentJob: ImportJobStatus = {
  id: '',
  state: 'idle',
  total: 0,
  processed: 0,
  imported: 0,
  skipped: 0,
  failed: 0,
  currentFile: '',
};

export function getImportJobStatus(): ImportJobStatus {
  return { ...currentJob };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * ファイル先頭のEXIF文字列（YYYY:MM:DD HH:MM:SS）を高速抽出し、
 * 取得できない場合はファイルの更新日時(mtime)から YYYY-MM-DD を返す。
 */
function getFastDateKey(pair: FilePair): string {
  if (pair.mediaType === 'photo') {
    const candidates = [pair.jpegPath, pair.rawPath].filter((p): p is string => Boolean(p));

    for (const filePath of candidates) {
      try {
        const fd = fs.openSync(filePath, 'r');
        try {
          const buf = Buffer.alloc(65536);
          const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
          if (bytesRead > 0) {
            const text = buf.subarray(0, bytesRead).toString('latin1');
            const matches = text.match(
              /\b(19\d{2}|20\d{2}):(0[1-9]|1[0-2]):(0[1-9]|[12]\d|3[01]) \d{2}:\d{2}:\d{2}\b/g,
            );
            if (matches && matches.length > 0) {
              const chosen = matches.length >= 2 ? matches[1] : matches[0];
              return chosen.slice(0, 10).replace(/:/g, '-');
            }
          }
        } finally {
          fs.closeSync(fd);
        }
      } catch {
        // fallback to mtime
      }
    }
  }

  const primary = pair.videoPath || pair.rawPath || pair.jpegPath;
  if (primary) {
    try {
      const d = fs.statSync(primary).mtime;
      return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    } catch {
      // ignore
    }
  }

  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

function collectPhotoFiles(dir: string, out: string[] = []): string[] {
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
      collectPhotoFiles(fullPath, out);
    } else if (entry.isFile() && isSupportedPhotoFile(fullPath)) {
      out.push(fullPath);
    }
  }
  return out;
}

function groupIntoPairs(files: string[]): FilePair[] {
  const map = new Map<string, FilePair>();

  for (const filePath of files) {
    const dir = path.dirname(filePath);
    const ext = path.extname(filePath);
    const baseName = path.basename(filePath, ext);

    if (isVideoFile(filePath)) {
      const key = `video::${dir.toLowerCase()}::${path.basename(filePath).toLowerCase()}`;
      map.set(key, {
        mediaType: 'video',
        baseName,
        rawPath: null,
        jpegPath: null,
        videoPath: filePath,
      });
      continue;
    }

    const key = `photo::${dir.toLowerCase()}::${baseName.toLowerCase()}`;
    let pair = map.get(key);
    if (!pair) {
      pair = { mediaType: 'photo', baseName, rawPath: null, jpegPath: null, videoPath: null };
      map.set(key, pair);
    }

    if (isRawFile(filePath)) {
      pair.rawPath = filePath;
    } else if (isJpegFile(filePath)) {
      pair.jpegPath = filePath;
    }
  }

  return Array.from(map.values()).sort((a, b) => a.baseName.localeCompare(b.baseName));
}

export function previewImportSource(sourceDir: string, db: PhotoDatabase): ImportPreviewResult {
  const files = collectPhotoFiles(sourceDir);
  const pairs = groupIntoPairs(files);
  const existingKeys = db.getExistingBaseSizeKeys();

  const byDate = new Map<string, ImportDateGroup>();

  for (const pair of pairs) {
    const date = getFastDateKey(pair);
    let group = byDate.get(date);
    if (!group) {
      group = {
        date,
        totalPairs: 0,
        newPairs: 0,
        existingPairs: 0,
        rawCount: 0,
        jpegCount: 0,
        videoCount: 0,
      };
      byDate.set(date, group);
    }

    group.totalPairs += 1;
    if (pair.rawPath) group.rawCount += 1;
    if (pair.jpegPath) group.jpegCount += 1;
    if (pair.videoPath) group.videoCount += 1;

    const primary = pair.videoPath || pair.rawPath || pair.jpegPath;
    let isExisting = false;
    if (primary) {
      try {
        const size = fs.statSync(primary).size;
        isExisting = existingKeys.has(`${pair.baseName.toUpperCase()}__${size}`);
      } catch {
        // ignore
      }
    }

    if (isExisting) {
      group.existingPairs += 1;
    } else {
      group.newPairs += 1;
    }
  }

  const dates = Array.from(byDate.values()).sort((a, b) => b.date.localeCompare(a.date));

  return {
    sourceDir,
    totalPairs: pairs.length,
    dates,
  };
}

export function detectSdCards(): SdCardInfo[] {
  const results: SdCardInfo[] = [];

  if (process.platform === 'win32') {
    const letters = 'DEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    for (const letter of letters) {
      const rootPath = `${letter}:\\`;
      const dcimPath = `${letter}:\\DCIM`;
      const sonyClipPath = `${letter}:\\PRIVATE\\M4ROOT\\CLIP`;
      try {
        const hasDcim = fs.existsSync(dcimPath) && fs.statSync(dcimPath).isDirectory();
        const hasSonyClip = fs.existsSync(sonyClipPath) && fs.statSync(sonyClipPath).isDirectory();
        if (hasDcim || hasSonyClip) {
          // Sony 動画フォルダもある場合はドライブ全体（DCIM + PRIVATE）を取り込めるようルートを返す
          const scanRoot = hasSonyClip ? rootPath : dcimPath;
          const files = [
            ...(hasDcim ? collectPhotoFiles(dcimPath) : []),
            ...(hasSonyClip ? collectPhotoFiles(sonyClipPath) : []),
          ];
          results.push({
            driveLetter: `${letter}:`,
            label: `SDカード / リムーバブル (${letter}:)`,
            dcimPath: scanRoot,
            fileCount: files.length,
          });
        }
      } catch {
        // ignore inaccessible drives
      }
    }
    return results;
  }

  if (process.platform === 'darwin') {
    const volumesDir = '/Volumes';
    try {
      const entries = fs.readdirSync(volumesDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        const volPath = path.join(volumesDir, entry.name);
        const dcimPath = path.join(volPath, 'DCIM');
        const sonyClipPath = path.join(volPath, 'PRIVATE', 'M4ROOT', 'CLIP');
        try {
          const hasDcim = fs.existsSync(dcimPath) && fs.statSync(dcimPath).isDirectory();
          const hasSonyClip =
            fs.existsSync(sonyClipPath) && fs.statSync(sonyClipPath).isDirectory();
          if (hasDcim || hasSonyClip) {
            const scanRoot = hasSonyClip ? volPath : dcimPath;
            const files = [
              ...(hasDcim ? collectPhotoFiles(dcimPath) : []),
              ...(hasSonyClip ? collectPhotoFiles(sonyClipPath) : []),
            ];
            results.push({
              driveLetter: entry.name,
              label: `SDカード / リムーバブル (${entry.name})`,
              dcimPath: scanRoot,
              fileCount: files.length,
            });
          }
        } catch {
          // ignore inaccessible volumes
        }
      }
    } catch {
      // ignore
    }
  }

  return results;
}

function sanitizeEventName(eventName?: string): string {
  if (!eventName) return '';
  return eventName
    .trim()
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, '_');
}

function copyIfNeeded(src: string, dest: string): void {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (fs.existsSync(dest)) {
    const srcStat = fs.statSync(src);
    const destStat = fs.statSync(dest);
    if (srcStat.size === destStat.size) {
      return;
    }
  }
  fs.copyFileSync(src, dest);
}

export function startImportJob(options: {
  sourceDir: string;
  destDir?: string;
  eventName?: string;
  selectedDates?: string[];
  settings: AppSettings;
  db: PhotoDatabase;
  inPlace?: boolean;
  onFinished?: () => void;
}): ImportJobStatus {
  if (currentJob.state === 'running') {
    return getImportJobStatus();
  }

  const {
    sourceDir,
    destDir,
    eventName,
    selectedDates,
    settings,
    db,
    inPlace = false,
    onFinished,
  } = options;
  const targetPhotosRoot = destDir?.trim() || settings.photosDir;
  const files = collectPhotoFiles(sourceDir);
  let pairs = groupIntoPairs(files);

  if (selectedDates && selectedDates.length > 0) {
    const allowed = new Set(selectedDates);
    pairs = pairs.filter((pair) => allowed.has(getFastDateKey(pair)));
  }

  const jobId = crypto.randomUUID();

  currentJob = {
    id: jobId,
    state: 'running',
    total: pairs.length,
    processed: 0,
    imported: 0,
    skipped: 0,
    failed: 0,
    currentFile: '',
    message: pairs.length === 0 ? '対象の写真・動画ファイルが見つかりませんでした。' : undefined,
  };

  void (async () => {
    const thumbnailsDir = getThumbnailsDir(settings);
    const previewsDir = getPreviewsDir(settings);
    const tmpDir = getTmpDir(settings);
    const safeEvent = sanitizeEventName(eventName);

    try {
      for (const pair of pairs) {
        const primarySrc = pair.videoPath || pair.rawPath || pair.jpegPath;
        if (!primarySrc) {
          currentJob.processed += 1;
          continue;
        }

        currentJob.currentFile = path.basename(primarySrc);

        try {
          const primaryStat = fs.statSync(primarySrc);
          const meta = await extractMetadata(primarySrc);
          const sigPrefix = pair.mediaType === 'video' ? 'VID__' : '';
          const signature = `${sigPrefix}${pair.baseName.toUpperCase()}__${meta.takenAt}__${primaryStat.size}`;

          if (db.hasSignature(signature)) {
            currentJob.skipped += 1;
            currentJob.processed += 1;
            continue;
          }

          let destRawPath: string | null = null;
          let destJpegPath: string | null = null;
          let destVideoPath: string | null = null;
          let dateFolder = `${meta.year}-${meta.month}-${meta.day}`;

          if (inPlace) {
            destRawPath = pair.rawPath;
            destJpegPath = pair.jpegPath;
            destVideoPath = pair.videoPath;
            const parentFolderName = path.basename(path.dirname(primarySrc));
            if (/^\d{4}-\d{2}-\d{2}/.test(parentFolderName)) {
              dateFolder = parentFolderName;
            }
          } else {
            if (safeEvent) {
              dateFolder = `${dateFolder}_${safeEvent}`;
            }
            const targetDir = path.join(targetPhotosRoot, meta.year, meta.month, dateFolder);
            if (pair.rawPath) {
              destRawPath = path.join(targetDir, path.basename(pair.rawPath));
              copyIfNeeded(pair.rawPath, destRawPath);
            }
            if (pair.jpegPath) {
              destJpegPath = path.join(targetDir, path.basename(pair.jpegPath));
              copyIfNeeded(pair.jpegPath, destJpegPath);
            }
            if (pair.videoPath) {
              destVideoPath = path.join(targetDir, path.basename(pair.videoPath));
              copyIfNeeded(pair.videoPath, destVideoPath);
            }
          }

          const rawSize =
            destRawPath && fs.existsSync(destRawPath) ? fs.statSync(destRawPath).size : 0;
          const jpegSize =
            destJpegPath && fs.existsSync(destJpegPath) ? fs.statSync(destJpegPath).size : 0;
          const videoSize =
            destVideoPath && fs.existsSync(destVideoPath) ? fs.statSync(destVideoPath).size : 0;

          const caches =
            pair.mediaType === 'video' && destVideoPath
              ? await generateVideoCaches({
                  cacheKey: signature,
                  videoPath: destVideoPath,
                  durationSec: meta.durationSec,
                  thumbnailsDir,
                  previewsDir,
                  tmpDir,
                })
              : await generateCaches({
                  cacheKey: signature,
                  rawPath: destRawPath,
                  jpegPath: destJpegPath,
                  thumbnailsDir,
                  previewsDir,
                  tmpDir,
                });

          db.upsertPhoto({
            mediaType: pair.mediaType,
            baseName: pair.baseName,
            rawPath: destRawPath,
            rawExt: destRawPath ? path.extname(destRawPath).toUpperCase() : null,
            jpegPath: destJpegPath,
            videoPath: destVideoPath,
            videoExt: destVideoPath ? path.extname(destVideoPath).toUpperCase() : null,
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

          currentJob.imported += 1;
        } catch (err) {
          console.error('[import] failed:', primarySrc, err);
          currentJob.failed += 1;
        }

        currentJob.processed += 1;
      }

      currentJob.state = 'done';
      currentJob.currentFile = '';
      currentJob.message = `取り込み完了（新規 ${currentJob.imported} 件 / スキップ ${currentJob.skipped} 件${
        currentJob.failed > 0 ? ` / 失敗 ${currentJob.failed} 件` : ''
      }）`;
      onFinished?.();
    } catch (err) {
      currentJob.state = 'error';
      currentJob.message = err instanceof Error ? err.message : '取り込み中にエラーが発生しました';
      onFinished?.();
    }
  })();

  return getImportJobStatus();
}
