import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { exiftool, ExifDateTime } from 'exiftool-vendored';

export const RAW_EXTENSIONS = new Set([
  '.cr3',
  '.cr2',
  '.arw',
  '.nef',
  '.raf',
  '.dng',
  '.orf',
  '.rw2',
]);

export const JPEG_EXTENSIONS = new Set(['.jpg', '.jpeg']);

export function isRawFile(filePath: string): boolean {
  return RAW_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

export function isJpegFile(filePath: string): boolean {
  return JPEG_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

export function isSupportedPhotoFile(filePath: string): boolean {
  return isRawFile(filePath) || isJpegFile(filePath);
}

export interface ExtractedExif {
  takenAt: string;
  year: string;
  month: string;
  day: string;
  cameraMake: string | null;
  cameraModel: string | null;
  lensModel: string | null;
  focalLength: string | null;
  aperture: string | null;
  shutterSpeed: string | null;
  iso: number | null;
  width: number | null;
  height: number | null;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatShutterSpeed(val: unknown): string | null {
  if (val == null) return null;
  if (typeof val === 'string') return val;
  if (typeof val === 'number' && val > 0) {
    if (val >= 1) return `${Number(val.toFixed(1))}s`;
    const denom = Math.round(1 / val);
    return `1/${denom}`;
  }
  return String(val);
}

function formatAperture(val: unknown): string | null {
  if (val == null) return null;
  if (typeof val === 'number') {
    if (val <= 0) return null;
    return `f/${Number(val.toFixed(1))}`;
  }
  const str = String(val).trim();
  if (!str || str === '0' || str === '0.0' || str === 'f/0') return null;
  return str.startsWith('f/') ? str : `f/${str}`;
}

function formatFocalLength(val: unknown): string | null {
  if (val == null) return null;
  if (typeof val === 'number') return `${Math.round(val)}mm`;
  const str = String(val).replace(/\s+/g, '');
  return str.endsWith('mm') ? str : `${str}mm`;
}

export async function extractMetadata(filePath: string): Promise<ExtractedExif> {
  let date = new Date();
  try {
    const stat = fs.statSync(filePath);
    date = stat.mtime;
  } catch {
    // ignore
  }

  let cameraMake: string | null = null;
  let cameraModel: string | null = null;
  let lensModel: string | null = null;
  let focalLength: string | null = null;
  let aperture: string | null = null;
  let shutterSpeed: string | null = null;
  let iso: number | null = null;
  let width: number | null = null;
  let height: number | null = null;

  try {
    const tags = await exiftool.read(filePath);
    const dt = tags.DateTimeOriginal || tags.CreateDate || tags.ModifyDate;
    if (dt instanceof ExifDateTime) {
      date = dt.toDate();
    } else if (typeof dt === 'string') {
      const parsed = new Date(dt.replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3'));
      if (!Number.isNaN(parsed.getTime())) {
        date = parsed;
      }
    }

    cameraMake = tags.Make ? String(tags.Make).trim() : null;
    cameraModel = tags.Model ? String(tags.Model).trim() : null;
    lensModel = tags.LensModel
      ? String(tags.LensModel).trim()
      : tags.LensID
        ? String(tags.LensID).trim()
        : null;
    focalLength = formatFocalLength(tags.FocalLength);
    aperture = formatAperture(tags.FNumber ?? tags.ApertureValue);
    shutterSpeed = formatShutterSpeed(tags.ExposureTime ?? tags.ShutterSpeedValue);
    iso = typeof tags.ISO === 'number' ? Math.round(tags.ISO) : null;
    width = typeof tags.ImageWidth === 'number' ? tags.ImageWidth : null;
    height = typeof tags.ImageHeight === 'number' ? tags.ImageHeight : null;
  } catch {
    // fallback to file mtime
  }

  const year = String(date.getFullYear());
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  const hours = pad2(date.getHours());
  const mins = pad2(date.getMinutes());
  const secs = pad2(date.getSeconds());
  const takenAt = `${year}-${month}-${day} ${hours}:${mins}:${secs}`;

  return {
    takenAt,
    year,
    month,
    day,
    cameraMake,
    cameraModel,
    lensModel,
    focalLength,
    aperture,
    shutterSpeed,
    iso,
    width,
    height,
  };
}

export async function generateCaches(options: {
  cacheKey: string;
  rawPath: string | null;
  jpegPath: string | null;
  thumbnailsDir: string;
  previewsDir: string;
  tmpDir: string;
}): Promise<{ thumbFile: string | null; previewFile: string | null; width?: number; height?: number }> {
  const { cacheKey, rawPath, jpegPath, thumbnailsDir, previewsDir, tmpDir } = options;
  const safeHash = crypto.createHash('sha1').update(cacheKey).digest('hex').slice(0, 16);
  const thumbFile = `${safeHash}.webp`;
  const previewFile = `${safeHash}.jpg`;
  const thumbDest = path.join(thumbnailsDir, thumbFile);
  const previewDest = path.join(previewsDir, previewFile);

  let sourceImagePath: string | null = jpegPath && fs.existsSync(jpegPath) ? jpegPath : null;
  let tempExtractedPath: string | null = null;

  if (!sourceImagePath && rawPath && fs.existsSync(rawPath)) {
    const tmpCandidate = path.join(tmpDir, `${safeHash}_${Date.now()}.jpg`);
    try {
      await exiftool.extractPreview(rawPath, tmpCandidate);
      if (fs.existsSync(tmpCandidate) && fs.statSync(tmpCandidate).size > 0) {
        sourceImagePath = tmpCandidate;
        tempExtractedPath = tmpCandidate;
      }
    } catch {
      try {
        await exiftool.extractJpgFromRaw(rawPath, tmpCandidate);
        if (fs.existsSync(tmpCandidate) && fs.statSync(tmpCandidate).size > 0) {
          sourceImagePath = tmpCandidate;
          tempExtractedPath = tmpCandidate;
        }
      } catch {
        try {
          await exiftool.extractThumbnail(rawPath, tmpCandidate);
          if (fs.existsSync(tmpCandidate) && fs.statSync(tmpCandidate).size > 0) {
            sourceImagePath = tmpCandidate;
            tempExtractedPath = tmpCandidate;
          }
        } catch {
          // Unable to extract embedded preview
        }
      }
    }
  }

  if (!sourceImagePath) {
    return { thumbFile: null, previewFile: null };
  }

  try {
    const pipeline = sharp(sourceImagePath, { failOn: 'none' }).rotate();
    const meta = await pipeline.metadata();

    await sharp(sourceImagePath, { failOn: 'none' })
      .rotate()
      .resize({ width: 520, height: 520, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(thumbDest);

    await sharp(sourceImagePath, { failOn: 'none' })
      .rotate()
      .resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 86, mozjpeg: true })
      .toFile(previewDest);

    return {
      thumbFile,
      previewFile,
      width: meta.width,
      height: meta.height,
    };
  } finally {
    if (tempExtractedPath && fs.existsSync(tempExtractedPath)) {
      try {
        fs.unlinkSync(tempExtractedPath);
      } catch {
        // ignore cleanup error
      }
    }
  }
}

export async function shutdownExiftool(): Promise<void> {
  try {
    await exiftool.end();
  } catch {
    // ignore
  }
}
