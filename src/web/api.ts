import type {
  AppSettings,
  CleanupOptions,
  CleanupPreview,
  CleanupResult,
  DateTreeYear,
  GpsScanResult,
  ImportJobStatus,
  ImportPreviewResult,
  MapSearchResult,
  MediaFilter,
  NetworkInfo,
  PhotoItem,
  PhotoStatus,
  SdCardInfo,
  SortOption,
  StatusCounts,
  StatusFilter,
  TagItem,
  UpdateCheckResult,
} from '../shared/types';

export interface DesktopUpdateProgress {
  phase: 'downloading' | 'installing' | 'ready' | 'error';
  percent: number;
  message: string;
}

declare global {
  interface Window {
    shutterVaultDesktop?: {
      isDesktop: boolean;
      platform?: string;
      selectFolder: (defaultPath?: string) => Promise<string | null>;
      downloadUpdate?: (
        downloadUrl: string,
        assetName?: string,
      ) => Promise<{ ok: boolean; filePath?: string; error?: string }>;
      applyUpdateAndRestart?: (filePath: string) => Promise<{ ok: boolean; error?: string }>;
      onUpdateProgress?: (cb: (ev: DesktopUpdateProgress) => void) => () => void;
    };
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, {
    ...init,
    headers: { ...headers, ...(init?.headers || {}) },
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getTree: () => request<{ tree: DateTreeYear[]; counts: StatusCounts }>('/api/tree'),

  listPhotos: (params: {
    year?: string;
    month?: string;
    dateFolder?: string;
    mediaType?: MediaFilter;
    statusFilter?: StatusFilter;
    tagId?: number;
    minRating?: number;
    sort?: SortOption;
    search?: string;
  }) => {
    const sp = new URLSearchParams();
    if (params.year) sp.set('year', params.year);
    if (params.month) sp.set('month', params.month);
    if (params.dateFolder) sp.set('dateFolder', params.dateFolder);
    if (params.mediaType && params.mediaType !== 'all') sp.set('mediaType', params.mediaType);
    if (params.statusFilter) sp.set('statusFilter', params.statusFilter);
    if (params.tagId) sp.set('tagId', String(params.tagId));
    if (params.minRating) sp.set('minRating', String(params.minRating));
    if (params.sort) sp.set('sort', params.sort);
    if (params.search) sp.set('search', params.search);
    return request<PhotoItem[]>(`/api/photos?${sp.toString()}`);
  },

  updatePhoto: (id: number, body: { status?: PhotoStatus; rating?: number }) =>
    request<PhotoItem>(`/api/photos/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  togglePhotoTag: (photoId: number, tagId: number) =>
    request<PhotoItem>(`/api/photos/${photoId}/tags/${tagId}`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  listTags: () => request<TagItem[]>('/api/tags'),

  createTag: (name: string, color: string) =>
    request<TagItem>('/api/tags', {
      method: 'POST',
      body: JSON.stringify({ name, color }),
    }),

  deleteTag: (id: number) =>
    request<{ ok: boolean }>(`/api/tags/${id}`, {
      method: 'DELETE',
    }),

  detectSdCards: () => request<SdCardInfo[]>('/api/import/sdcards'),

  getImportStatus: () => request<ImportJobStatus>('/api/import/status'),

  previewImport: (sourceDir: string) =>
    request<ImportPreviewResult>('/api/import/preview', {
      method: 'POST',
      body: JSON.stringify({ sourceDir }),
    }),

  startImport: (params: {
    sourceDir: string;
    destDir?: string;
    saveDestAsDefault?: boolean;
    eventName?: string;
    selectedDates?: string[];
  }) =>
    request<ImportJobStatus>('/api/import/start', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  scanLibrary: () =>
    request<ImportJobStatus>('/api/import/scan', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  getCleanupPreview: () => request<CleanupPreview>('/api/cleanup/preview'),

  executeCleanup: (options: CleanupOptions) =>
    request<CleanupResult>('/api/cleanup/execute', {
      method: 'POST',
      body: JSON.stringify(options),
    }),

  renameDateFolder: (body: {
    year: string;
    month: string;
    oldDateFolder: string;
    eventName: string;
  }) =>
    request<{ ok: boolean; newDateFolder: string; updatedCount: number }>('/api/folders/rename', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getNetworkInfo: () => request<NetworkInfo>('/api/network'),

  getSettings: () => request<AppSettings>('/api/settings'),

  saveSettings: (settings: Partial<AppSettings>) =>
    request<AppSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),

  checkUpdate: () => request<UpdateCheckResult>('/api/update-check'),

  syncLibrary: () =>
    request<{
      removedPhotos: number;
      updatedPaths: number;
      removedCaches: number;
      addedPhotos: number;
      changed: boolean;
    }>('/api/sync', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  updatePhotoLocation: (
    id: number,
    body: { latitude: number | null; longitude: number | null; locationName?: string | null },
  ) =>
    request<PhotoItem>(`/api/photos/${id}/location`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  batchUpdatePhotoLocation: (body: {
    ids: number[];
    latitude: number | null;
    longitude: number | null;
    locationName?: string | null;
  }) =>
    request<{ ok: boolean; updated: number }>('/api/photos/location/batch', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  scanExistingGps: () =>
    request<GpsScanResult>('/api/map/scan-gps', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  searchMapPlaces: (q: string) =>
    request<MapSearchResult[]>(`/api/map/search?q=${encodeURIComponent(q)}`),
};

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i >= 2 ? 1 : 0)} ${units[i]}`;
}

export function getThumbUrl(photo: PhotoItem): string {
  if (photo.thumbFile) return `/media/thumb/${encodeURIComponent(photo.thumbFile)}`;
  if (photo.previewFile) return `/media/preview/${encodeURIComponent(photo.previewFile)}`;
  return '';
}

export function getPreviewUrl(photo: PhotoItem): string {
  if (photo.previewFile) return `/media/preview/${encodeURIComponent(photo.previewFile)}`;
  if (photo.thumbFile) return `/media/thumb/${encodeURIComponent(photo.thumbFile)}`;
  return '';
}

export function getVideoStreamUrl(photo: PhotoItem): string {
  return `/api/photos/${photo.id}/video`;
}

export function formatDuration(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return '';
  const rounded = Math.round(sec);
  const h = Math.floor(rounded / 3600);
  const m = Math.floor((rounded % 3600) / 60);
  const s = rounded % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}
