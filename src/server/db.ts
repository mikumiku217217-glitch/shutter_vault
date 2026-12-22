import { DatabaseSync } from 'node:sqlite';
import type {
  DateTreeYear,
  PhotoItem,
  PhotoStatus,
  SortOption,
  StatusCounts,
  StatusFilter,
  TagItem,
} from '../shared/types.js';

export interface PhotoInsertInput {
  baseName: string;
  rawPath: string | null;
  rawExt: string | null;
  jpegPath: string | null;
  thumbFile: string | null;
  previewFile: string | null;
  takenAt: string;
  year: string;
  month: string;
  dateFolder: string;
  cameraMake: string | null;
  cameraModel: string | null;
  lensModel: string | null;
  focalLength: string | null;
  aperture: string | null;
  shutterSpeed: string | null;
  iso: number | null;
  width: number | null;
  height: number | null;
  rawSize: number;
  jpegSize: number;
  fileSignature: string;
}

export interface PhotoQueryParams {
  year?: string;
  month?: string;
  dateFolder?: string;
  statusFilter?: StatusFilter;
  tagId?: number;
  minRating?: number;
  sort?: SortOption;
  search?: string;
}

const DEFAULT_TAGS: Array<{ name: string; color: string }> = [
  { name: '車', color: '#38bdf8' },
  { name: '旅行', color: '#f59e0b' },
  { name: '景色', color: '#34d399' },
];

export class PhotoDatabase {
  private db: DatabaseSync;

  constructor(dbPath: string) {
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS photos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        base_name TEXT NOT NULL,
        raw_path TEXT,
        raw_ext TEXT,
        jpeg_path TEXT,
        thumb_file TEXT,
        preview_file TEXT,
        taken_at TEXT NOT NULL,
        year TEXT NOT NULL,
        month TEXT NOT NULL,
        date_folder TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'unreviewed',
        rating INTEGER NOT NULL DEFAULT 0,
        camera_make TEXT,
        camera_model TEXT,
        lens_model TEXT,
        focal_length TEXT,
        aperture TEXT,
        shutter_speed TEXT,
        iso INTEGER,
        width INTEGER,
        height INTEGER,
        raw_size INTEGER NOT NULL DEFAULT 0,
        jpeg_size INTEGER NOT NULL DEFAULT 0,
        file_signature TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
      );

      CREATE INDEX IF NOT EXISTS idx_photos_date ON photos(year, month, date_folder);
      CREATE INDEX IF NOT EXISTS idx_photos_taken_at ON photos(taken_at);
      CREATE INDEX IF NOT EXISTS idx_photos_status ON photos(status);

      CREATE TABLE IF NOT EXISTS tags (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        color TEXT NOT NULL DEFAULT '#60a5fa'
      );

      CREATE TABLE IF NOT EXISTS photo_tags (
        photo_id INTEGER NOT NULL,
        tag_id INTEGER NOT NULL,
        PRIMARY KEY (photo_id, tag_id),
        FOREIGN KEY (photo_id) REFERENCES photos(id) ON DELETE CASCADE,
        FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
      );
    `);

    const countRow = this.db.prepare('SELECT COUNT(*) as c FROM tags').get() as { c: number };
    if (countRow.c === 0) {
      const insertTag = this.db.prepare('INSERT OR IGNORE INTO tags (name, color) VALUES (?, ?)');
      for (const tag of DEFAULT_TAGS) {
        insertTag.run(tag.name, tag.color);
      }
    }
  }

  close(): void {
    this.db.close();
  }

  hasSignature(signature: string): boolean {
    const row = this.db
      .prepare('SELECT id FROM photos WHERE file_signature = ?')
      .get(signature) as { id: number } | undefined;
    return Boolean(row);
  }

  getExistingBaseSizeKeys(): Set<string> {
    const rows = this.db
      .prepare('SELECT base_name, raw_size, jpeg_size FROM photos')
      .all() as Array<{ base_name: string; raw_size: number; jpeg_size: number }>;
    const set = new Set<string>();
    for (const r of rows) {
      const base = r.base_name.toUpperCase();
      if (r.raw_size > 0) set.add(`${base}__${r.raw_size}`);
      if (r.jpeg_size > 0) set.add(`${base}__${r.jpeg_size}`);
    }
    return set;
  }

  findByRawOrJpegPath(filePath: string): PhotoItem | null {
    const row = this.db
      .prepare('SELECT * FROM photos WHERE raw_path = ? OR jpeg_path = ?')
      .get(filePath, filePath) as Record<string, unknown> | undefined;
    return row ? this.hydratePhoto(row) : null;
  }

  upsertPhoto(input: PhotoInsertInput): number {
    const existing = this.db
      .prepare('SELECT id FROM photos WHERE file_signature = ?')
      .get(input.fileSignature) as { id: number } | undefined;

    if (existing) {
      this.db
        .prepare(
          `UPDATE photos SET
            raw_path = COALESCE(?, raw_path),
            raw_ext = COALESCE(?, raw_ext),
            jpeg_path = COALESCE(?, jpeg_path),
            thumb_file = COALESCE(?, thumb_file),
            preview_file = COALESCE(?, preview_file),
            raw_size = CASE WHEN ? > 0 THEN ? ELSE raw_size END,
            jpeg_size = CASE WHEN ? > 0 THEN ? ELSE jpeg_size END
          WHERE id = ?`,
        )
        .run(
          input.rawPath,
          input.rawExt,
          input.jpegPath,
          input.thumbFile,
          input.previewFile,
          input.rawSize,
          input.rawSize,
          input.jpegSize,
          input.jpegSize,
          existing.id,
        );
      return existing.id;
    }

    const result = this.db
      .prepare(
        `INSERT INTO photos (
          base_name, raw_path, raw_ext, jpeg_path, thumb_file, preview_file,
          taken_at, year, month, date_folder,
          camera_make, camera_model, lens_model, focal_length, aperture, shutter_speed, iso,
          width, height, raw_size, jpeg_size, file_signature
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.baseName,
        input.rawPath,
        input.rawExt,
        input.jpegPath,
        input.thumbFile,
        input.previewFile,
        input.takenAt,
        input.year,
        input.month,
        input.dateFolder,
        input.cameraMake,
        input.cameraModel,
        input.lensModel,
        input.focalLength,
        input.aperture,
        input.shutterSpeed,
        input.iso,
        input.width,
        input.height,
        input.rawSize,
        input.jpegSize,
        input.fileSignature,
      );

    return Number(result.lastInsertRowid);
  }

  getPhotoById(id: number): PhotoItem | null {
    const row = this.db.prepare('SELECT * FROM photos WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.hydratePhoto(row) : null;
  }

  listPhotos(params: PhotoQueryParams = {}): PhotoItem[] {
    const where: string[] = [];
    const args: Array<string | number> = [];

    if (params.year) {
      where.push('p.year = ?');
      args.push(params.year);
    }
    if (params.month) {
      where.push('p.month = ?');
      args.push(params.month);
    }
    if (params.dateFolder) {
      where.push('p.date_folder = ?');
      args.push(params.dateFolder);
    }

    switch (params.statusFilter) {
      case 'hide_rejected':
        where.push("p.status != 'reject'");
        break;
      case 'pick':
        where.push("p.status = 'pick'");
        break;
      case 'reject':
        where.push("p.status = 'reject'");
        break;
      case 'unreviewed':
        where.push("p.status = 'unreviewed'");
        break;
      default:
        break;
    }

    if (typeof params.tagId === 'number' && params.tagId > 0) {
      where.push('EXISTS (SELECT 1 FROM photo_tags pt WHERE pt.photo_id = p.id AND pt.tag_id = ?)');
      args.push(params.tagId);
    }

    if (typeof params.minRating === 'number' && params.minRating > 0) {
      where.push('p.rating >= ?');
      args.push(params.minRating);
    }

    if (params.search && params.search.trim()) {
      const q = `%${params.search.trim()}%`;
      where.push(
        '(p.base_name LIKE ? OR p.date_folder LIKE ? OR p.camera_model LIKE ? OR p.lens_model LIKE ?)',
      );
      args.push(q, q, q, q);
    }

    let orderBy = 'p.taken_at DESC, p.base_name ASC';
    switch (params.sort) {
      case 'taken_asc':
        orderBy = 'p.taken_at ASC, p.base_name ASC';
        break;
      case 'rating_desc':
        orderBy = 'p.rating DESC, p.taken_at DESC';
        break;
      case 'name_asc':
        orderBy = 'p.base_name ASC, p.taken_at DESC';
        break;
      default:
        break;
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const rows = this.db
      .prepare(`SELECT p.* FROM photos p ${whereClause} ORDER BY ${orderBy}`)
      .all(...args) as Array<Record<string, unknown>>;

    return this.hydratePhotosBatch(rows);
  }

  updatePhoto(id: number, updates: { status?: PhotoStatus; rating?: number }): PhotoItem | null {
    const fields: string[] = [];
    const args: Array<string | number> = [];

    if (updates.status && ['unreviewed', 'pick', 'reject'].includes(updates.status)) {
      fields.push('status = ?');
      args.push(updates.status);
    }
    if (typeof updates.rating === 'number') {
      const clamped = Math.max(0, Math.min(5, Math.round(updates.rating)));
      fields.push('rating = ?');
      args.push(clamped);
    }

    if (fields.length > 0) {
      args.push(id);
      this.db.prepare(`UPDATE photos SET ${fields.join(', ')} WHERE id = ?`).run(...args);
    }

    return this.getPhotoById(id);
  }

  deletePhotoRecord(id: number): void {
    this.db.prepare('DELETE FROM photos WHERE id = ?').run(id);
  }

  clearJpegPath(id: number): void {
    this.db.prepare('UPDATE photos SET jpeg_path = NULL, jpeg_size = 0 WHERE id = ?').run(id);
  }

  clearRawPath(id: number): void {
    this.db
      .prepare('UPDATE photos SET raw_path = NULL, raw_ext = NULL, raw_size = 0 WHERE id = ?')
      .run(id);
  }

  getSamplePhotoPathInFolder(year: string, month: string, dateFolder: string): string | null {
    const row = this.db
      .prepare(
        'SELECT raw_path, jpeg_path FROM photos WHERE year = ? AND month = ? AND date_folder = ? LIMIT 1',
      )
      .get(year, month, dateFolder) as
      | { raw_path: string | null; jpeg_path: string | null }
      | undefined;
    if (!row) return null;
    return row.raw_path || row.jpeg_path || null;
  }

  renameDateFolder(
    year: string,
    month: string,
    oldDateFolder: string,
    newDateFolder: string,
    oldDirPath: string,
    newDirPath: string,
  ): number {
    const rows = this.db
      .prepare('SELECT id, raw_path, jpeg_path FROM photos WHERE year = ? AND month = ? AND date_folder = ?')
      .all(year, month, oldDateFolder) as Array<{
      id: number;
      raw_path: string | null;
      jpeg_path: string | null;
    }>;

    const updateStmt = this.db.prepare(
      'UPDATE photos SET date_folder = ?, raw_path = ?, jpeg_path = ? WHERE id = ?',
    );

    const replacePrefix = (p: string | null): string | null => {
      if (!p) return null;
      if (p.toLowerCase().startsWith(oldDirPath.toLowerCase())) {
        return newDirPath + p.slice(oldDirPath.length);
      }
      return p;
    };

    for (const r of rows) {
      updateStmt.run(
        newDateFolder,
        replacePrefix(r.raw_path),
        replacePrefix(r.jpeg_path),
        r.id,
      );
    }
    return rows.length;
  }

  getAllPhotosForCleanup(): PhotoItem[] {
    const rows = this.db.prepare('SELECT * FROM photos').all() as Array<Record<string, unknown>>;
    return this.hydratePhotosBatch(rows);
  }

  getDateTree(): DateTreeYear[] {
    const rows = this.db
      .prepare(
        `SELECT year, month, date_folder, COUNT(*) as count
         FROM photos
         GROUP BY year, month, date_folder
         ORDER BY year DESC, month DESC, date_folder DESC`,
      )
      .all() as Array<{ year: string; month: string; date_folder: string; count: number }>;

    const yearMap = new Map<string, DateTreeYear>();

    for (const r of rows) {
      let yearNode = yearMap.get(r.year);
      if (!yearNode) {
        yearNode = { year: r.year, count: 0, months: [] };
        yearMap.set(r.year, yearNode);
      }
      yearNode.count += r.count;

      let monthNode = yearNode.months.find((m) => m.month === r.month);
      if (!monthNode) {
        monthNode = { month: r.month, count: 0, folders: [] };
        yearNode.months.push(monthNode);
      }
      monthNode.count += r.count;
      monthNode.folders.push({ dateFolder: r.date_folder, count: r.count });
    }

    return Array.from(yearMap.values());
  }

  getStatusCounts(): StatusCounts {
    const rows = this.db
      .prepare('SELECT status, COUNT(*) as count FROM photos GROUP BY status')
      .all() as Array<{ status: PhotoStatus; count: number }>;

    const counts: StatusCounts = {
      all: 0,
      hide_rejected: 0,
      pick: 0,
      reject: 0,
      unreviewed: 0,
    };

    for (const r of rows) {
      counts.all += r.count;
      if (r.status === 'pick') counts.pick = r.count;
      if (r.status === 'reject') counts.reject = r.count;
      if (r.status === 'unreviewed') counts.unreviewed = r.count;
    }
    counts.hide_rejected = counts.all - counts.reject;
    return counts;
  }

  listTags(): TagItem[] {
    const rows = this.db
      .prepare(
        `SELECT t.id, t.name, t.color, COUNT(pt.photo_id) as count
         FROM tags t
         LEFT JOIN photo_tags pt ON pt.tag_id = t.id
         GROUP BY t.id
         ORDER BY t.id ASC`,
      )
      .all() as Array<{ id: number; name: string; color: string; count: number }>;
    return rows;
  }

  createTag(name: string, color = '#60a5fa'): TagItem {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error('タグ名を入力してください');
    }
    const result = this.db
      .prepare('INSERT INTO tags (name, color) VALUES (?, ?)')
      .run(trimmed, color);
    return {
      id: Number(result.lastInsertRowid),
      name: trimmed,
      color,
      count: 0,
    };
  }

  deleteTag(id: number): void {
    this.db.prepare('DELETE FROM tags WHERE id = ?').run(id);
  }

  togglePhotoTag(photoId: number, tagId: number): PhotoItem | null {
    const exists = this.db
      .prepare('SELECT 1 FROM photo_tags WHERE photo_id = ? AND tag_id = ?')
      .get(photoId, tagId);
    if (exists) {
      this.db
        .prepare('DELETE FROM photo_tags WHERE photo_id = ? AND tag_id = ?')
        .run(photoId, tagId);
    } else {
      this.db
        .prepare('INSERT OR IGNORE INTO photo_tags (photo_id, tag_id) VALUES (?, ?)')
        .run(photoId, tagId);
    }
    return this.getPhotoById(photoId);
  }

  private hydratePhoto(row: Record<string, unknown>): PhotoItem {
    return this.hydratePhotosBatch([row])[0];
  }

  private hydratePhotosBatch(rows: Array<Record<string, unknown>>): PhotoItem[] {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => Number(r.id));
    const placeholders = ids.map(() => '?').join(',');
    const tagRows = this.db
      .prepare(
        `SELECT pt.photo_id, t.id, t.name, t.color
         FROM photo_tags pt
         JOIN tags t ON t.id = pt.tag_id
         WHERE pt.photo_id IN (${placeholders})
         ORDER BY t.id ASC`,
      )
      .all(...ids) as Array<{ photo_id: number; id: number; name: string; color: string }>;

    const tagMap = new Map<number, TagItem[]>();
    for (const tr of tagRows) {
      const list = tagMap.get(tr.photo_id) || [];
      list.push({ id: tr.id, name: tr.name, color: tr.color });
      tagMap.set(tr.photo_id, list);
    }

    return rows.map((r) => {
      const id = Number(r.id);
      return {
        id,
        baseName: String(r.base_name),
        rawPath: r.raw_path ? String(r.raw_path) : null,
        rawExt: r.raw_ext ? String(r.raw_ext) : null,
        jpegPath: r.jpeg_path ? String(r.jpeg_path) : null,
        thumbFile: r.thumb_file ? String(r.thumb_file) : null,
        previewFile: r.preview_file ? String(r.preview_file) : null,
        takenAt: String(r.taken_at),
        year: String(r.year),
        month: String(r.month),
        dateFolder: String(r.date_folder),
        status: String(r.status) as PhotoStatus,
        rating: Number(r.rating ?? 0),
        cameraMake: r.camera_make ? String(r.camera_make) : null,
        cameraModel: r.camera_model ? String(r.camera_model) : null,
        lensModel: r.lens_model ? String(r.lens_model) : null,
        focalLength: r.focal_length ? String(r.focal_length) : null,
        aperture: r.aperture ? String(r.aperture) : null,
        shutterSpeed: r.shutter_speed ? String(r.shutter_speed) : null,
        iso: r.iso != null ? Number(r.iso) : null,
        width: r.width != null ? Number(r.width) : null,
        height: r.height != null ? Number(r.height) : null,
        rawSize: Number(r.raw_size ?? 0),
        jpegSize: Number(r.jpeg_size ?? 0),
        tags: tagMap.get(id) || [],
        createdAt: String(r.created_at),
      };
    });
  }
}
