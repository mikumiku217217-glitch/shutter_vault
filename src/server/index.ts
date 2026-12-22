import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import type {
  AppSettings,
  CleanupOptions,
  NetworkEndpoint,
  NetworkInfo,
  PhotoStatus,
  SortOption,
  StatusFilter,
} from '../shared/types.js';
import {
  getDbPath,
  getPreviewsDir,
  getThumbnailsDir,
  loadSettings,
  saveSettings,
} from './config.js';
import { PhotoDatabase } from './db.js';
import {
  detectSdCards,
  getImportJobStatus,
  previewImportSource,
  startImportJob,
} from './importer.js';
import { executeCleanup, getCleanupPreview } from './cleanup.js';
import { shutdownExiftool } from './media.js';
import { checkForUpdates } from './updater.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function isTailscaleIp(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  return parts.length === 4 && parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

function isPrivateLanIp(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4) return false;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 10) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  return false;
}

function getNetworkInfo(port: number): NetworkInfo {
  const interfaces = os.networkInterfaces();
  const wifiUrls: NetworkEndpoint[] = [];
  const tailscaleUrls: NetworkEndpoint[] = [];

  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      const ip = addr.address;
      const url = `http://${ip}:${port}`;
      if (isTailscaleIp(ip) || name.toLowerCase().includes('tailscale')) {
        tailscaleUrls.push({ label: name, ip, url });
      } else if (isPrivateLanIp(ip)) {
        wifiUrls.push({ label: name, ip, url });
      }
    }
  }

  return {
    port,
    localUrl: `http://127.0.0.1:${port}`,
    wifiUrls,
    tailscaleUrls,
  };
}

async function main() {
  let settings: AppSettings = loadSettings();
  let db = new PhotoDatabase(getDbPath(settings));

  const app = Fastify({ logger: false });
  await app.register(cors, { origin: true });

  app.get('/api/health', async () => ({ ok: true, port: settings.port }));

  app.get('/api/update-check', async () => checkForUpdates());

  app.get('/api/network', async () => getNetworkInfo(settings.port));

  app.get('/api/settings', async () => settings);

  app.put('/api/settings', async (req) => {
    const body = req.body as Partial<AppSettings>;
    const prevDbPath = getDbPath(settings);
    settings = saveSettings(body);
    const nextDbPath = getDbPath(settings);
    if (prevDbPath !== nextDbPath) {
      db.close();
      db = new PhotoDatabase(nextDbPath);
    }
    return settings;
  });

  app.get('/api/tree', async () => ({
    tree: db.getDateTree(),
    counts: db.getStatusCounts(),
  }));

  app.get('/api/photos', async (req) => {
    const q = req.query as Record<string, string | undefined>;
    return db.listPhotos({
      year: q.year || undefined,
      month: q.month || undefined,
      dateFolder: q.dateFolder || undefined,
      statusFilter: (q.statusFilter as StatusFilter) || 'all',
      tagId: q.tagId ? Number(q.tagId) : undefined,
      minRating: q.minRating ? Number(q.minRating) : undefined,
      sort: (q.sort as SortOption) || 'taken_desc',
      search: q.search || undefined,
    });
  });

  app.patch('/api/photos/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = req.body as { status?: PhotoStatus; rating?: number };
    const updated = db.updatePhoto(Number(id), body);
    if (!updated) {
      return reply.code(404).send({ error: '写真が見つかりません' });
    }
    return updated;
  });

  app.post('/api/photos/:id/tags/:tagId', async (req, reply) => {
    const { id, tagId } = req.params as { id: string; tagId: string };
    const updated = db.togglePhotoTag(Number(id), Number(tagId));
    if (!updated) {
      return reply.code(404).send({ error: '写真が見つかりません' });
    }
    return updated;
  });

  app.get('/api/photos/:id/download/raw', async (req, reply) => {
    const { id } = req.params as { id: string };
    const photo = db.getPhotoById(Number(id));
    if (!photo || !photo.rawPath || !fs.existsSync(photo.rawPath)) {
      return reply.code(404).send({ error: 'RAWファイルが見つかりません' });
    }
    const fileName = path.basename(photo.rawPath);
    reply.header('Content-Disposition', `attachment; filename="${encodeURIComponent(fileName)}"`);
    reply.header('Content-Type', 'application/octet-stream');
    return reply.send(fs.createReadStream(photo.rawPath));
  });

  app.get('/api/photos/:id/download/jpeg', async (req, reply) => {
    const { id } = req.params as { id: string };
    const photo = db.getPhotoById(Number(id));
    if (!photo) {
      return reply.code(404).send({ error: '写真が見つかりません' });
    }

    let targetPath: string | null = null;
    if (photo.jpegPath && fs.existsSync(photo.jpegPath)) {
      targetPath = photo.jpegPath;
    } else if (photo.previewFile) {
      const candidate = path.join(getPreviewsDir(settings), photo.previewFile);
      if (fs.existsSync(candidate)) {
        targetPath = candidate;
      }
    }

    if (!targetPath) {
      return reply.code(404).send({ error: 'JPEGファイルが見つかりません' });
    }

    const fileName = `${photo.baseName}.jpg`;
    reply.header('Content-Disposition', `attachment; filename="${encodeURIComponent(fileName)}"`);
    reply.header('Content-Type', 'image/jpeg');
    return reply.send(fs.createReadStream(targetPath));
  });

  app.get('/api/tags', async () => db.listTags());

  app.post('/api/tags', async (req, reply) => {
    const body = req.body as { name?: string; color?: string };
    try {
      const tag = db.createTag(body.name || '', body.color || '#60a5fa');
      return reply.code(201).send(tag);
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : 'タグを作成できませんでした',
      });
    }
  });

  app.delete('/api/tags/:id', async (req) => {
    const { id } = req.params as { id: string };
    db.deleteTag(Number(id));
    return { ok: true };
  });

  app.get('/api/import/sdcards', async () => detectSdCards());

  app.get('/api/import/status', async () => getImportJobStatus());

  app.post('/api/import/preview', async (req, reply) => {
    const body = req.body as { sourceDir?: string };
    if (!body.sourceDir || !fs.existsSync(body.sourceDir)) {
      return reply.code(400).send({ error: '取り込み元のフォルダが見つかりません' });
    }
    return previewImportSource(body.sourceDir, db);
  });

  app.post('/api/import/start', async (req, reply) => {
    const body = req.body as {
      sourceDir?: string;
      destDir?: string;
      saveDestAsDefault?: boolean;
      eventName?: string;
      selectedDates?: string[];
    };
    if (!body.sourceDir || !fs.existsSync(body.sourceDir)) {
      return reply.code(400).send({ error: '取り込み元のフォルダが見つかりません' });
    }
    const targetDestDir = body.destDir?.trim() || settings.photosDir;
    try {
      fs.mkdirSync(targetDestDir, { recursive: true });
    } catch (err) {
      return reply.code(400).send({
        error:
          err instanceof Error
            ? `保存先フォルダを作成できませんでした: ${err.message}`
            : '保存先フォルダを作成できませんでした',
      });
    }
    if (body.saveDestAsDefault && targetDestDir !== settings.photosDir) {
      settings = saveSettings({ photosDir: targetDestDir });
    }
    return startImportJob({
      sourceDir: body.sourceDir,
      destDir: targetDestDir,
      eventName: body.eventName,
      selectedDates: body.selectedDates,
      settings,
      db,
      inPlace: false,
    });
  });

  app.post('/api/import/scan', async () => {
    return startImportJob({
      sourceDir: settings.photosDir,
      settings,
      db,
      inPlace: true,
    });
  });

  app.get('/api/cleanup/preview', async () => getCleanupPreview(db));

  app.post('/api/cleanup/execute', async (req) => {
    const body = (req.body || {}) as Partial<CleanupOptions>;
    const options: CleanupOptions = {
      deleteRejected: body.deleteRejected ?? true,
      keepMode: body.keepMode ?? 'delete_jpeg',
    };
    return executeCleanup(db, settings, options);
  });

  app.post('/api/folders/rename', async (req, reply) => {
    const body = req.body as {
      year?: string;
      month?: string;
      oldDateFolder?: string;
      eventName?: string;
    };
    const { year, month, oldDateFolder, eventName = '' } = body;
    if (!year || !month || !oldDateFolder) {
      return reply.code(400).send({ error: '変更対象のフォルダ情報が不足しています' });
    }

    // 先頭の日付部分（YYYY-MM-DD）を保持し、後ろに任意のイベント名を付ける
    const match = oldDateFolder.match(/^(\d{4}-\d{2}-\d{2})/);
    const baseDate = match ? match[1] : oldDateFolder;
    const safeEvent = eventName
      .trim()
      .replace(/[<>:"/\\|?*]/g, '_')
      .replace(/\s+/g, '_');
    const newDateFolder = safeEvent ? `${baseDate}_${safeEvent}` : baseDate;

    if (newDateFolder === oldDateFolder) {
      return { ok: true, newDateFolder, updatedCount: 0 };
    }

    const samplePath = db.getSamplePhotoPathInFolder(year, month, oldDateFolder);
    const oldDirPath = samplePath
      ? path.dirname(samplePath)
      : path.join(settings.photosDir, year, month, oldDateFolder);
    const newDirPath = path.join(path.dirname(oldDirPath), newDateFolder);

    if (fs.existsSync(newDirPath)) {
      return reply
        .code(409)
        .send({ error: `同じ名前のフォルダ「${newDateFolder}」が既に存在します` });
    }

    if (fs.existsSync(oldDirPath)) {
      try {
        fs.renameSync(oldDirPath, newDirPath);
      } catch (err) {
        return reply.code(500).send({
          error:
            err instanceof Error
              ? `フォルダ名を変更できませんでした: ${err.message}`
              : 'フォルダ名を変更できませんでした',
        });
      }
    }

    const updatedCount = db.renameDateFolder(
      year,
      month,
      oldDateFolder,
      newDateFolder,
      oldDirPath,
      newDirPath,
    );

    return { ok: true, newDateFolder, updatedCount };
  });

  // サムネイル・プレビューの配信
  app.get('/media/thumb/:file', async (req, reply) => {
    const { file } = req.params as { file: string };
    const safeName = path.basename(file);
    const fullPath = path.join(getThumbnailsDir(settings), safeName);
    if (!fs.existsSync(fullPath)) {
      return reply.code(404).send({ error: 'Not found' });
    }
    reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    reply.header('Content-Type', 'image/webp');
    return reply.send(fs.createReadStream(fullPath));
  });

  app.get('/media/preview/:file', async (req, reply) => {
    const { file } = req.params as { file: string };
    const safeName = path.basename(file);
    const fullPath = path.join(getPreviewsDir(settings), safeName);
    if (!fs.existsSync(fullPath)) {
      return reply.code(404).send({ error: 'Not found' });
    }
    reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    reply.header('Content-Type', 'image/jpeg');
    return reply.send(fs.createReadStream(fullPath));
  });

  // ビルド済みフロントエンド配信
  const webDistDir = path.resolve(__dirname, '..', 'web');
  if (fs.existsSync(webDistDir)) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/',
    });

    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/media/')) {
        return reply.code(404).send({ error: 'Not found' });
      }
      return reply.sendFile('index.html');
    });
  }

  const port = Number(process.env.SHUTTER_VAULT_PORT || settings.port || 3847);
  await app.listen({ host: '0.0.0.0', port });
  console.log(`[ShutterVault] Server listening on http://0.0.0.0:${port}`);

  const cleanupAndExit = async () => {
    await app.close();
    await shutdownExiftool();
    db.close();
    process.exit(0);
  };

  process.on('SIGINT', cleanupAndExit);
  process.on('SIGTERM', cleanupAndExit);
}

main().catch((err) => {
  console.error('[ShutterVault] Fatal error:', err);
  process.exit(1);
});
