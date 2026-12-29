import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { exiftool, ExifDateTime } from 'exiftool-vendored';
import ffmpegStatic from 'ffmpeg-static';

const execFileAsync = promisify(execFile);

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

export const VIDEO_EXTENSIONS = new Set([
  '.mp4',
  '.mov',
  '.m4v',
  '.webm',
  '.mkv',
  '.avi',
  '.mts',
  '.m2ts',
]);

export function isRawFile(filePath: string): boolean {
  return RAW_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

export function isJpegFile(filePath: string): boolean {
  return JPEG_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

export function isVideoFile(filePath: string): boolean {
  return VIDEO_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

export function isSupportedPhotoFile(filePath: string): boolean {
  return isRawFile(filePath) || isJpegFile(filePath) || isVideoFile(filePath);
}

export function getVideoMimeType(filePath: string): string {
  switch (path.extname(filePath).toLowerCase()) {
    case '.mp4':
    case '.m4v':
      return 'video/mp4';
    case '.mov':
      return 'video/quicktime';
    case '.webm':
      return 'video/webm';
    case '.mkv':
      return 'video/x-matroska';
    case '.avi':
      return 'video/x-msvideo';
    case '.mts':
    case '.m2ts':
      return 'video/mp2t';
    default:
      return 'video/mp4';
  }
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
  durationSec: number | null;
  latitude: number | null;
  longitude: number | null;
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

function parseDurationSec(val: unknown): number | null {
  if (val == null) return null;
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    return Number(val.toFixed(2));
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    const secMatch = trimmed.match(/^([\d.]+)\s*s$/i);
    if (secMatch) {
      const n = Number(secMatch[1]);
      return Number.isFinite(n) && n > 0 ? Number(n.toFixed(2)) : null;
    }
    const hmsMatch = trimmed.match(/^(\d+):(\d+):([\d.]+)$/);
    if (hmsMatch) {
      const total = Number(hmsMatch[1]) * 3600 + Number(hmsMatch[2]) * 60 + Number(hmsMatch[3]);
      return Number.isFinite(total) && total > 0 ? Number(total.toFixed(2)) : null;
    }
    const num = Number(trimmed);
    if (Number.isFinite(num) && num > 0) return Number(num.toFixed(2));
  }
  return null;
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
  let durationSec: number | null = null;
  let latitude: number | null = null;
  let longitude: number | null = null;

  try {
    const tags = (await exiftool.read(filePath)) as Record<string, unknown>;
    const dt =
      tags.DateTimeOriginal ||
      tags.MediaCreateDate ||
      tags.CreateDate ||
      tags.TrackCreateDate ||
      tags.ModifyDate;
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
    durationSec = parseDurationSec(tags.Duration ?? tags.MediaDuration ?? tags.TrackDuration);

    const rawLat = typeof tags.GPSLatitude === 'number' ? tags.GPSLatitude : Number(tags.GPSLatitude);
    const rawLon = typeof tags.GPSLongitude === 'number' ? tags.GPSLongitude : Number(tags.GPSLongitude);
    if (
      Number.isFinite(rawLat) &&
      Number.isFinite(rawLon) &&
      Math.abs(rawLat) <= 90 &&
      Math.abs(rawLon) <= 180 &&
      !(rawLat === 0 && rawLon === 0)
    ) {
      latitude = Number(rawLat.toFixed(6));
      longitude = Number(rawLon.toFixed(6));
    }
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
    durationSec,
    latitude,
    longitude,
  };
}

function resolveFfmpegPath(): string | null {
  if (typeof ffmpegStatic === 'string' && fs.existsSync(ffmpegStatic)) {
    return ffmpegStatic;
  }
  return null;
}

async function extractVideoPosterFrame(
  videoPath: string,
  outJpgPath: string,
  durationSec: number | null,
): Promise<boolean> {
  const ffmpegBin = resolveFfmpegPath();
  if (!ffmpegBin) return false;

  const seekSec = durationSec && durationSec > 1.5 ? '0.5' : '0';
  const attempts = seekSec === '0' ? ['0'] : [seekSec, '0'];

  for (const ss of attempts) {
    try {
      await execFileAsync(
        ffmpegBin,
        [
          '-y',
          '-ss',
          ss,
          '-i',
          videoPath,
          '-frames:v',
          '1',
          '-q:v',
          '2',
          outJpgPath,
        ],
        { timeout: 20000, windowsHide: true },
      );
      if (fs.existsSync(outJpgPath) && fs.statSync(outJpgPath).size > 0) {
        return true;
      }
    } catch {
      // try fallback seek time
    }
  }
  return false;
}

export async function generateVideoCaches(options: {
  cacheKey: string;
  videoPath: string;
  durationSec: number | null;
  thumbnailsDir: string;
  previewsDir: string;
  tmpDir: string;
}): Promise<{ thumbFile: string | null; previewFile: string | null; width?: number; height?: number }> {
  const { cacheKey, videoPath, durationSec, thumbnailsDir, previewsDir, tmpDir } = options;
  const safeHash = crypto.createHash('sha1').update(cacheKey).digest('hex').slice(0, 16);
  const thumbFile = `${safeHash}.webp`;
  const previewFile = `${safeHash}.jpg`;
  const thumbDest = path.join(thumbnailsDir, thumbFile);
  const previewDest = path.join(previewsDir, previewFile);
  const tmpFrame = path.join(tmpDir, `${safeHash}_${Date.now()}.jpg`);

  try {
    const extracted = await extractVideoPosterFrame(videoPath, tmpFrame, durationSec);
    if (!extracted) {
      return { thumbFile: null, previewFile: null };
    }

    const meta = await sharp(tmpFrame, { failOn: 'none' }).rotate().metadata();

    await sharp(tmpFrame, { failOn: 'none' })
      .rotate()
      .resize({ width: 520, height: 520, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toFile(thumbDest);

    await sharp(tmpFrame, { failOn: 'none' })
      .rotate()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 86, mozjpeg: true })
      .toFile(previewDest);

    return {
      thumbFile,
      previewFile,
      width: meta.width,
      height: meta.height,
    };
  } finally {
    if (fs.existsSync(tmpFrame)) {
      try {
        fs.unlinkSync(tmpFrame);
      } catch {
        // ignore
      }
    }
  }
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
