import fs from 'node:fs';
import path from 'node:path';
import trash from 'trash';
import type {
  AppSettings,
  CleanupOptions,
  CleanupPreview,
  CleanupResult,
} from '../shared/types.js';
import type { PhotoDatabase } from './db.js';
import { getPreviewsDir, getThumbnailsDir } from './config.js';
import { syncLibraryFiles } from './sync.js';

function getExistingSize(filePath: string | null): number {
  if (!filePath) return 0;
  try {
    if (fs.existsSync(filePath)) {
      return fs.statSync(filePath).size;
    }
  } catch {
    // ignore
  }
  return 0;
}

export function getCleanupPreview(db: PhotoDatabase): CleanupPreview {
  const photos = db.getAllPhotosForCleanup();
  let rejectCount = 0;
  let rejectFilesCount = 0;
  let rejectBytes = 0;
  let keepJpegDeleteCount = 0;
  let keepJpegDeleteBytes = 0;
  let keepRawDeleteCount = 0;
  let keepRawDeleteBytes = 0;

  for (const p of photos) {
    if (p.status === 'reject') {
      rejectCount += 1;
      const rSize = getExistingSize(p.rawPath);
      const jSize = getExistingSize(p.jpegPath);
      const vSize = getExistingSize(p.videoPath);
      if (rSize > 0) rejectFilesCount += 1;
      if (jSize > 0) rejectFilesCount += 1;
      if (vSize > 0) rejectFilesCount += 1;
      rejectBytes += rSize + jSize + vSize;
    } else {
      const hasRaw = Boolean(p.rawPath && fs.existsSync(p.rawPath));
      const hasJpeg = Boolean(p.jpegPath && fs.existsSync(p.jpegPath));
      // 安全ガード：RAWとJPEGが両方揃っている写真のみ、片方を削除対象とする
      if (hasRaw && hasJpeg) {
        keepJpegDeleteCount += 1;
        keepJpegDeleteBytes += getExistingSize(p.jpegPath);
        keepRawDeleteCount += 1;
        keepRawDeleteBytes += getExistingSize(p.rawPath);
      }
    }
  }

  return {
    rejectCount,
    rejectFilesCount,
    rejectBytes,
    keepJpegDeleteCount,
    keepJpegDeleteBytes,
    keepRawDeleteCount,
    keepRawDeleteBytes,
  };
}

export async function executeCleanup(
  db: PhotoDatabase,
  settings: AppSettings,
  options: CleanupOptions = { deleteRejected: true, keepMode: 'delete_jpeg' },
): Promise<CleanupResult> {
  const photos = db.getAllPhotosForCleanup();
  const thumbnailsDir = getThumbnailsDir(settings);
  const previewsDir = getPreviewsDir(settings);

  const rejectFilesToTrash: string[] = [];
  const rejectPhotoIds: number[] = [];
  const cacheFilesToUnlink: string[] = [];

  const jpegOnlyFilesToTrash: string[] = [];
  const jpegOnlyPhotoIds: number[] = [];

  const rawOnlyFilesToTrash: string[] = [];
  const rawOnlyPhotoIds: number[] = [];

  let freedBytes = 0;
  const errors: string[] = [];

  for (const p of photos) {
    if (p.status === 'reject') {
      if (!options.deleteRejected) continue;
      rejectPhotoIds.push(p.id);
      if (p.rawPath && fs.existsSync(p.rawPath)) {
        freedBytes += getExistingSize(p.rawPath);
        rejectFilesToTrash.push(p.rawPath);
      }
      if (p.jpegPath && fs.existsSync(p.jpegPath)) {
        freedBytes += getExistingSize(p.jpegPath);
        rejectFilesToTrash.push(p.jpegPath);
      }
      if (p.videoPath && fs.existsSync(p.videoPath)) {
        freedBytes += getExistingSize(p.videoPath);
        rejectFilesToTrash.push(p.videoPath);
      }
      if (p.thumbFile) {
        cacheFilesToUnlink.push(path.join(thumbnailsDir, p.thumbFile));
      }
      if (p.previewFile) {
        cacheFilesToUnlink.push(path.join(previewsDir, p.previewFile));
      }
    } else {
      const hasRaw = Boolean(p.rawPath && fs.existsSync(p.rawPath));
      const hasJpeg = Boolean(p.jpegPath && fs.existsSync(p.jpegPath));
      if (!hasRaw || !hasJpeg) continue;

      if (options.keepMode === 'delete_jpeg' && p.jpegPath) {
        freedBytes += getExistingSize(p.jpegPath);
        jpegOnlyFilesToTrash.push(p.jpegPath);
        jpegOnlyPhotoIds.push(p.id);
      } else if (options.keepMode === 'delete_raw' && p.rawPath) {
        freedBytes += getExistingSize(p.rawPath);
        rawOnlyFilesToTrash.push(p.rawPath);
        rawOnlyPhotoIds.push(p.id);
      }
    }
  }

  const allFilesToTrash = [
    ...rejectFilesToTrash,
    ...jpegOnlyFilesToTrash,
    ...rawOnlyFilesToTrash,
  ];
  if (allFilesToTrash.length > 0) {
    try {
      await trash(allFilesToTrash);
    } catch (err) {
      errors.push(
        err instanceof Error
          ? `ゴミ箱への移動エラー: ${err.message}`
          : 'ゴミ箱への移動に失敗しました',
      );
      return {
        trashedRejectPhotos: 0,
        trashedJpegOnlyCount: 0,
        trashedRawOnlyCount: 0,
        freedBytes: 0,
        errors,
      };
    }
  }

  for (const id of rejectPhotoIds) {
    db.deletePhotoRecord(id);
  }
  for (const cacheFile of cacheFilesToUnlink) {
    try {
      if (fs.existsSync(cacheFile)) fs.unlinkSync(cacheFile);
    } catch {
      // ignore
    }
  }
  for (const id of jpegOnlyPhotoIds) {
    db.clearJpegPath(id);
  }
  for (const id of rawOnlyPhotoIds) {
    db.clearRawPath(id);
  }

  // お掃除後に孤立キャッシュが残らないよう一掃
  syncLibraryFiles(db, settings);

  return {
    trashedRejectPhotos: rejectPhotoIds.length,
    trashedJpegOnlyCount: jpegOnlyPhotoIds.length,
    trashedRawOnlyCount: rawOnlyPhotoIds.length,
    freedBytes,
    errors,
  };
}
