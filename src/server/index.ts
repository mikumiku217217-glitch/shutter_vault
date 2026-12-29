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
  MediaFilter,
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
import { extractMetadata, getVideoMimeType, shutdownExiftool } from './media.js';
import { checkForUpdates } from './updater.js';
import { LibraryWatcher, syncAndIngestLibrary, syncLibraryFiles } from './sync.js';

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

function buildContentDisposition(fileName: string): string {
  const asciiFallback = fileName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  const utf8Encoded = encodeURIComponent(fileName);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${utf8Encoded}`;
}

async function main() {
  let settings: AppSettings = loadSettings();
  let db = new PhotoDatabase(getDbPath(settings));

  // SSE（Server-Sent Events）クライアント管理：変更時に画面移動なしで自動更新を通知
  const sseClients = new Set<import('node:http').ServerResponse>();
  const broadcastChange = (reason: string) => {
    const payload = `event: library-changed\ndata: ${JSON.stringify({ reason, ts: Date.now() })}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(payload);
      } catch {
        sseClients.delete(res);
      }
    }
  };

  // 起動時にローカルファイル削除の同期＋直接投入された未登録ファイルの自動取り込みをバックグラウンド実行
  syncLibraryFiles(db, settings);
  void syncAndIngestLibrary(db, settings, broadcastChange);

  const watcher = new LibraryWatcher(() => {
    void syncAndIngestLibrary(db, settings, broadcastChange).then((res) => {
      if (res.changed && res.addedPhotos === 0) {
        broadcastChange('fs-watch');
      }
    });
  });
  const refreshWatchRoots = () => {
    watcher.updateRoots(db.getWatchedRootDirs(settings.photosDir));
  };
  refreshWatchRoots();

  const app = Fastify({ logger: false });
  await app.register(cors, { origin: true });

  app.get('/api/health', async () => ({ ok: true, port: settings.port }));

  // リアルタイム自動更新ストリーム (SSE)
  app.get('/api/events', async (req, reply) => {
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    sseClients.add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 25000);

    req.raw.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });

  // ローカルファイルとキャッシュの即時双方向同期API（削除検知＋直接投入ファイルの自動読み込み）
  app.post('/api/sync', async () => {
    const result = await syncAndIngestLibrary(db, settings, broadcastChange);
    refreshWatchRoots();
    if (result.changed && result.addedPhotos === 0) {
      broadcastChange('sync');
    }
    return result;
  });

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
    syncLibraryFiles(db, settings);
    refreshWatchRoots();
    broadcastChange('settings');
    void syncAndIngestLibrary(db, settings, broadcastChange);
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
      mediaType: (q.mediaType as MediaFilter) || 'all',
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
    broadcastChange('photo-updated');
    return updated;
  });

  // 1枚の位置情報（手動ピン留め・解除）
  app.patch('/api/photos/:id/location', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = req.body as {
      latitude: number | null;
      longitude: number | null;
      locationName?: string | null;
    };
    const updated = db.updatePhotoLocation(Number(id), {
      latitude: typeof body.latitude === 'number' ? Number(body.latitude.toFixed(6)) : null,
      longitude: typeof body.longitude === 'number' ? Number(body.longitude.toFixed(6)) : null,
      locationName: body.locationName ?? null,
    });
    if (!updated) {
      return reply.code(404).send({ error: '写真が見つかりません' });
    }
    broadcastChange('location-updated');
    return updated;
  });

  // 複数枚まとめて位置情報を手動ピン留め
  app.post('/api/photos/location/batch', async (req, reply) => {
    const body = req.body as {
      ids?: number[];
      latitude: number | null;
      longitude: number | null;
      locationName?: string | null;
    };
    if (!Array.isArray(body.ids) || body.ids.length === 0) {
      return reply.code(400).send({ error: '対象の写真を選択してください' });
    }
    const updated = db.batchUpdatePhotoLocation(body.ids.map(Number), {
      latitude: typeof body.latitude === 'number' ? Number(body.latitude.toFixed(6)) : null,
      longitude: typeof body.longitude === 'number' ? Number(body.longitude.toFixed(6)) : null,
      locationName: body.locationName ?? null,
    });
    broadcastChange('location-updated');
    return { ok: true, updated };
  });

  // 既存の取り込み済み写真・動画から GPS 情報を一括読み取り
  app.post('/api/map/scan-gps', async () => {
    const targets = db.getPhotosMissingGps();
    let scanned = 0;
    let updated = 0;

    for (const p of targets) {
      const candidates = [p.rawPath, p.jpegPath, p.videoPath].filter(
        (fp): fp is string => Boolean(fp && fs.existsSync(fp)),
      );
      if (candidates.length === 0) continue;
      scanned += 1;

      for (const fp of candidates) {
        try {
          const meta = await extractMetadata(fp);
          if (meta.latitude != null && meta.longitude != null) {
            db.updatePhotoLocation(p.id, {
              latitude: meta.latitude,
              longitude: meta.longitude,
              locationName: p.locationName,
            });
            updated += 1;
            break;
          }
        } catch {
          // ignore
        }
      }
    }

    if (updated > 0) {
      broadcastChange('gps-scanned');
    }

    return {
      scanned,
      updated,
      totalWithGps: db.countPhotosWithGps(),
    };
  });

  // 地名検索（OpenStreetMap Nominatim 無料ジオコーディング）
  app.get('/api/map/search', async (req, reply) => {
    const q = ((req.query as { q?: string }).q || '').trim();
    if (!q) return [];

    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=6&accept-language=ja&q=${encodeURIComponent(q)}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'ShutterVault/1.0.3 (Desktop Photo Organizer)',
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) return [];
      const rows = (await res.json()) as Array<{
        display_name: string;
        lat: string;
        lon: string;
      }>;
      return rows
        .map((r) => ({
          displayName: r.display_name,
          lat: Number(r.lat),
          lon: Number(r.lon),
        }))
        .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
    } catch {
      return reply.code(200).send([]);
    }
  });

  app.post('/api/photos/:id/tags/:tagId', async (req, reply) => {
    const { id, tagId } = req.params as { id: string; tagId: string };
    const updated = db.togglePhotoTag(Number(id), Number(tagId));
    if (!updated) {
      return reply.code(404).send({ error: '写真が見つかりません' });
    }
    broadcastChange('photo-tag-toggled');
    return updated;
  });

  app.get('/api/photos/:id/download/raw', async (req, reply) => {
    const { id } = req.params as { id: string };
    const photo = db.getPhotoById(Number(id));
    if (!photo || !photo.rawPath || !fs.existsSync(photo.rawPath)) {
      return reply.code(404).send({ error: 'RAWファイルが見つかりません' });
    }
    const fileName = path.basename(photo.rawPath);
    reply.header('Content-Disposition', buildContentDisposition(fileName));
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
    reply.header('Content-Disposition', buildContentDisposition(fileName));
    reply.header('Content-Type', 'image/jpeg');
    return reply.send(fs.createReadStream(targetPath));
  });

  // 高画質オリジナル動画の HTTP Range (206) 軽量ストリーミング配信
  app.get('/api/photos/:id/video', async (req, reply) => {
    const { id } = req.params as { id: string };
    const photo = db.getPhotoById(Number(id));
    if (!photo || !photo.videoPath || !fs.existsSync(photo.videoPath)) {
      return reply.code(404).send({ error: '動画ファイルが見つかりません' });
    }

    const stat = fs.statSync(photo.videoPath);
    const fileSize = stat.size;
    const mimeType = getVideoMimeType(photo.videoPath);
    const rangeHeader = req.headers.range;

    if (rangeHeader) {
      const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
      if (!match) {
        reply.code(416).header('Content-Range', `bytes */${fileSize}`);
        return reply.send();
      }

      const start = match[1] ? Number.parseInt(match[1], 10) : 0;
      // 終端未指定時は 4MB チャンクで返すことで大容量動画でも読み込みとメモリを軽量化
      const MAX_CHUNK = 4 * 1024 * 1024;
      const requestedEnd = match[2] ? Number.parseInt(match[2], 10) : Math.min(start + MAX_CHUNK - 1, fileSize - 1);
      const end = Math.min(requestedEnd, fileSize - 1);

      if (Number.isNaN(start) || Number.isNaN(end) || start >= fileSize || start > end) {
        reply.code(416).header('Content-Range', `bytes */${fileSize}`);
        return reply.send();
      }

      const chunkSize = end - start + 1;
      reply.code(206);
      reply.header('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      reply.header('Accept-Ranges', 'bytes');
      reply.header('Content-Length', chunkSize);
      reply.header('Content-Type', mimeType);
      reply.header('Cache-Control', 'private, max-age=3600');
      return reply.send(fs.createReadStream(photo.videoPath, { start, end }));
    }

    reply.code(200);
    reply.header('Accept-Ranges', 'bytes');
    reply.header('Content-Length', fileSize);
    reply.header('Content-Type', mimeType);
    reply.header('Cache-Control', 'private, max-age=3600');
    return reply.send(fs.createReadStream(photo.videoPath));
  });

  app.get('/api/photos/:id/download/video', async (req, reply) => {
    const { id } = req.params as { id: string };
    const photo = db.getPhotoById(Number(id));
    if (!photo || !photo.videoPath || !fs.existsSync(photo.videoPath)) {
      return reply.code(404).send({ error: '動画ファイルが見つかりません' });
    }
    const fileName = path.basename(photo.videoPath);
    reply.header('Content-Disposition', buildContentDisposition(fileName));
    reply.header('Content-Type', getVideoMimeType(photo.videoPath));
    return reply.send(fs.createReadStream(photo.videoPath));
  });

  app.get('/api/tags', async () => db.listTags());

  app.post('/api/tags', async (req, reply) => {
    const body = req.body as { name?: string; color?: string };
    try {
      const tag = db.createTag(body.name || '', body.color || '#60a5fa');
      broadcastChange('tag-created');
      return reply.code(201).send(tag);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      const message = rawMsg.includes('UNIQUE')
        ? '同じ名前のタグがすでに存在します'
        : rawMsg || 'タグを作成できませんでした';
      return reply.code(400).send({ error: message });
    }
  });

  app.delete('/api/tags/:id', async (req) => {
    const { id } = req.params as { id: string };
    db.deleteTag(Number(id));
    broadcastChange('tag-deleted');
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
      onFinished: () => {
        refreshWatchRoots();
        broadcastChange('import-done');
      },
    });
  });

  app.post('/api/import/scan', async () => {
    syncLibraryFiles(db, settings);
    refreshWatchRoots();
    broadcastChange('scan-sync');
    return startImportJob({
      sourceDir: settings.photosDir,
      settings,
      db,
      inPlace: true,
      onFinished: () => {
        refreshWatchRoots();
        broadcastChange('scan-done');
      },
    });
  });

  app.get('/api/cleanup/preview', async () => {
    syncLibraryFiles(db, settings);
    return getCleanupPreview(db);
  });

  app.post('/api/cleanup/execute', async (req) => {
    const body = (req.body || {}) as Partial<CleanupOptions>;
    const options: CleanupOptions = {
      deleteRejected: body.deleteRejected ?? true,
      keepMode: body.keepMode ?? 'delete_jpeg',
    };
    const res = await executeCleanup(db, settings, options);
    refreshWatchRoots();
    broadcastChange('cleanup');
    return res;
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

    refreshWatchRoots();
    broadcastChange('folder-renamed');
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
    watcher.close();
    for (const res of sseClients) {
      try {
        res.end();
      } catch {
        // ignore
      }
    }
    sseClients.clear();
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
