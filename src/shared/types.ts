export type PhotoStatus = 'unreviewed' | 'pick' | 'reject';

export type MediaType = 'photo' | 'video';

export type MediaFilter = 'all' | 'photo' | 'video';

export type StatusFilter = 'all' | 'hide_rejected' | 'pick' | 'reject' | 'unreviewed';

export type SortOption = 'taken_desc' | 'taken_asc' | 'rating_desc' | 'name_asc';

export interface TagItem {
  id: number;
  name: string;
  color: string;
  count?: number;
}

export interface PhotoItem {
  id: number;
  mediaType: MediaType;
  baseName: string;
  rawPath: string | null;
  rawExt: string | null;
  jpegPath: string | null;
  videoPath: string | null;
  videoExt: string | null;
  thumbFile: string | null;
  previewFile: string | null;
  takenAt: string;
  year: string;
  month: string;
  dateFolder: string;
  status: PhotoStatus;
  rating: number;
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
  locationName: string | null;
  rawSize: number;
  jpegSize: number;
  videoSize: number;
  tags: TagItem[];
  createdAt: string;
}

export interface DateTreeFolder {
  dateFolder: string;
  count: number;
}

export interface DateTreeMonth {
  month: string;
  count: number;
  folders: DateTreeFolder[];
}

export interface DateTreeYear {
  year: string;
  count: number;
  months: DateTreeMonth[];
}

export interface StatusCounts {
  all: number;
  hide_rejected: number;
  pick: number;
  reject: number;
  unreviewed: number;
}

export interface SdCardInfo {
  driveLetter: string;
  label: string;
  dcimPath: string;
  fileCount: number;
}

export interface ImportDateGroup {
  date: string;
  totalPairs: number;
  newPairs: number;
  existingPairs: number;
  rawCount: number;
  jpegCount: number;
  videoCount: number;
}

export interface ImportPreviewResult {
  sourceDir: string;
  totalPairs: number;
  dates: ImportDateGroup[];
}

export interface ImportJobStatus {
  id: string;
  state: 'idle' | 'running' | 'done' | 'error';
  total: number;
  processed: number;
  imported: number;
  skipped: number;
  failed: number;
  currentFile: string;
  message?: string;
}

export type KeepCleanupMode = 'none' | 'delete_jpeg' | 'delete_raw';

export interface CleanupOptions {
  deleteRejected: boolean;
  keepMode: KeepCleanupMode;
}

export interface CleanupPreview {
  rejectCount: number;
  rejectFilesCount: number;
  rejectBytes: number;
  keepJpegDeleteCount: number;
  keepJpegDeleteBytes: number;
  keepRawDeleteCount: number;
  keepRawDeleteBytes: number;
}

export interface CleanupResult {
  trashedRejectPhotos: number;
  trashedJpegOnlyCount: number;
  trashedRawOnlyCount: number;
  freedBytes: number;
  errors: string[];
}

export interface NetworkEndpoint {
  label: string;
  ip: string;
  url: string;
}

export interface NetworkInfo {
  port: number;
  localUrl: string;
  wifiUrls: NetworkEndpoint[];
  tailscaleUrls: NetworkEndpoint[];
}

export interface KeyBindings {
  pick: string;
  reject: string;
  clear: string;
  prev: string;
  next: string;
  toggleInfo: string;
}

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  pick: 'p',
  reject: 'x',
  clear: '0',
  prev: 'ArrowLeft',
  next: 'ArrowRight',
  toggleInfo: 'i',
};

export interface AppSettings {
  photosDir: string;
  dataDir: string;
  port: number;
  keyBindings: KeyBindings;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  hasUpdate: boolean;
  releaseUrl: string;
  downloadUrl: string | null;
  assetName: string | null;
  platformLabel: string;
  checkedAt: string;
}

export interface MapSearchResult {
  displayName: string;
  lat: number;
  lon: number;
}

export interface GpsScanResult {
  scanned: number;
  updated: number;
  totalWithGps: number;
}
