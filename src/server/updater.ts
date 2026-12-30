import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { UpdateCheckResult } from '../shared/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const GITHUB_OWNER = 'mikumiku217217-glitch';
const GITHUB_REPO = 'shutter_vault';
const RELEASES_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;
const LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;

export function getCurrentAppVersion(): string {
  try {
    const pkgPath = path.resolve(__dirname, '..', '..', 'package.json');
    const raw = fs.readFileSync(pkgPath, 'utf-8');
    const pkg = JSON.parse(raw) as { version?: string };
    return pkg.version || '1.0.0';
  } catch {
    return '1.0.0';
  }
}

export function getPlatformLabel(): string {
  if (process.platform === 'win32') return `Windows (${process.arch})`;
  if (process.platform === 'darwin') {
    return process.arch === 'arm64' ? 'Mac (Apple Silicon)' : 'Mac (Intel)';
  }
  return `${process.platform} (${process.arch})`;
}

function parseSemver(version: string): [number, number, number] {
  const cleaned = version.trim().replace(/^v/i, '').split('-')[0];
  const parts = cleaned.split('.').map((n) => Number.parseInt(n, 10) || 0);
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

export function isNewerVersion(current: string, latest: string): boolean {
  const c = parseSemver(current);
  const l = parseSemver(latest);
  for (let i = 0; i < 3; i++) {
    if (l[i] > c[i]) return true;
    if (l[i] < c[i]) return false;
  }
  return false;
}

interface GithubAsset {
  name: string;
  browser_download_url: string;
}

interface GithubReleaseResponse {
  tag_name?: string;
  html_url?: string;
  assets?: GithubAsset[];
}

function pickBestAsset(assets: GithubAsset[]): GithubAsset | null {
  if (!assets || assets.length === 0) return null;

  if (process.platform === 'win32') {
    return (
      assets.find((a) => a.name.toLowerCase().endsWith('.exe')) ||
      assets.find((a) => a.name.toLowerCase().includes('win')) ||
      null
    );
  }

  if (process.platform === 'darwin') {
    const macAssets = assets.filter((a) => {
      const n = a.name.toLowerCase();
      return n.endsWith('.dmg') || (n.endsWith('.zip') && n.includes('mac'));
    });
    const dmgs = macAssets.filter((a) => a.name.toLowerCase().endsWith('.dmg'));
    const pool = dmgs.length > 0 ? dmgs : macAssets;
    if (process.arch === 'arm64') {
      return (
        pool.find((a) => a.name.toLowerCase().includes('arm64')) ||
        pool.find((a) => a.name.toLowerCase().includes('silicon')) ||
        pool[0] ||
        null
      );
    }
    return (
      pool.find((a) => a.name.toLowerCase().includes('x64')) ||
      pool.find((a) => a.name.toLowerCase().includes('intel')) ||
      pool[0] ||
      null
    );
  }

  return null;
}

export async function checkForUpdates(): Promise<UpdateCheckResult> {
  const currentVersion = getCurrentAppVersion();
  const platformLabel = getPlatformLabel();
  const checkedAt = new Date().toISOString();

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(LATEST_RELEASE_API, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `ShutterVault/${currentVersion}`,
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      return {
        currentVersion,
        latestVersion: null,
        hasUpdate: false,
        releaseUrl: RELEASES_PAGE_URL,
        downloadUrl: null,
        assetName: null,
        platformLabel,
        checkedAt,
      };
    }

    const data = (await res.json()) as GithubReleaseResponse;
    const latestRaw = (data.tag_name || '').replace(/^v/i, '');
    const latestVersion = latestRaw || null;
    const hasUpdate = latestVersion ? isNewerVersion(currentVersion, latestVersion) : false;
    const bestAsset = pickBestAsset(data.assets || []);

    return {
      currentVersion,
      latestVersion,
      hasUpdate,
      releaseUrl: data.html_url || RELEASES_PAGE_URL,
      downloadUrl: bestAsset?.browser_download_url || data.html_url || RELEASES_PAGE_URL,
      assetName: bestAsset?.name || null,
      platformLabel,
      checkedAt,
    };
  } catch {
    return {
      currentVersion,
      latestVersion: null,
      hasUpdate: false,
      releaseUrl: RELEASES_PAGE_URL,
      downloadUrl: null,
      assetName: null,
      platformLabel,
      checkedAt,
    };
  }
}
