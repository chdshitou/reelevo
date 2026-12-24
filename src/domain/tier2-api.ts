/**
 * Tier 2 标准官方 JSON API 适配器（API 优先，失败或未配凭据时由调用方回退既有 HTML + site-guard）。
 *
 * - Unit3D（BLU / ACM 等）：GET /api/torrents/filter（api_token / Bearer），支持 IMDb ID 直搜
 * - FileList（FL）：GET /api.php?action=search-torrents（username + passkey），支持 IMDb 直搜
 */

import type { HttpExecutor } from './downloaders';
import { siteOrigin, type StoredSite } from './site-store';
import { SiteGuardError } from './site-guard';
import { formatSize } from './size';
import type { SearchHit } from './site-query';

export interface Tier2ApiOutcome {
  hits: SearchHit[];
  usedApi: boolean;
  error?: string;
}

function normalizedHost(site: Pick<StoredSite, 'address'>): string {
  try {
    return new URL(site.address).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function isFileListSite(site: Pick<StoredSite, 'address'>): boolean {
  const host = normalizedHost(site);
  return host === 'filelist.io' || host.endsWith('.filelist.io');
}

function extractImdbId(keyword: string): string | null {
  const m = keyword.trim().match(/\b(tt\d{5,})\b/i);
  return m?.[1]?.toLowerCase() ?? null;
}

function extractUnit3dToken(site: StoredSite): string | null {
  const raw = (site.token?.trim() || site.webToken?.trim() || '').trim();
  return raw || null;
}

function extractFileListCreds(site: StoredSite): { username: string; passkey: string } | null {
  const rawToken = (site.token?.trim() || site.webToken?.trim() || '').trim();
  if (rawToken.includes(':')) {
    const [u, p] = rawToken.split(':', 2).map((s) => s.trim());
    if (u && p) return { username: u, passkey: p };
  }
  const passkey = (site.passkey?.trim() || rawToken).trim();
  const username = (site.stats?.username?.trim() || '').trim();
  if (username && passkey) return { username, passkey };
  return null;
}

function numStr(val: unknown): string {
  const n = Number(val ?? 0);
  return Number.isFinite(n) && n >= 0 ? String(Math.floor(n)) : '0';
}

/** Unit3D 官方 JSON API 搜索（BLU / ACM 等） */
export async function unit3dApiSearch(site: StoredSite, keyword: string, http: HttpExecutor): Promise<Tier2ApiOutcome> {
  const token = extractUnit3dToken(site);
  if (!token) return { hits: [], usedApi: false };

  const origin = siteOrigin(site);
  const imdbId = extractImdbId(keyword);
  const url = new URL(`${origin}/api/torrents/filter`);
  url.searchParams.set('api_token', token);
  if (imdbId) {
    url.searchParams.set('imdbId', imdbId.replace(/^tt/i, ''));
  } else {
    url.searchParams.set('name', keyword.trim());
  }

  try {
    const response = await http(url.href, {
      method: 'GET',
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });
    if (!response.ok) return { hits: [], usedApi: true };

    const payload = JSON.parse(response.text) as { data?: Array<{ id?: number | string; attributes?: Record<string, unknown> }> };
    if (!Array.isArray(payload?.data)) return { hits: [], usedApi: true };

    const hits: SearchHit[] = [];
    for (const item of payload.data) {
      const attr = item.attributes ?? (item as Record<string, unknown>);
      const title = typeof attr.name === 'string' ? attr.name.trim() : '';
      if (!title) continue;
      const sizeBytes = typeof attr.size === 'number' ? attr.size : Number(attr.size ?? 0) || 0;
      const idStr = item.id != null ? String(item.id) : '';
      const detailsLink = typeof attr.details_link === 'string' && attr.details_link
        ? attr.details_link
        : (idStr ? `${origin}/torrents/${encodeURIComponent(idStr)}` : origin);
      const downloadLink = typeof attr.download_link === 'string' && attr.download_link
        ? attr.download_link
        : undefined;
      const createdAt = typeof attr.created_at === 'string' ? attr.created_at.trim() : undefined;

      hits.push({
        siteId: site.id,
        siteName: site.name,
        title,
        size: sizeBytes > 0 ? formatSize(sizeBytes) : '—',
        seeders: numStr(attr.seeders),
        leechers: numStr(attr.leechers),
        completed: numStr(attr.times_completed),
        link: detailsLink,
        downloadUrl: downloadLink,
        publishedAt: createdAt || undefined,
      });
    }
    return { hits, usedApi: true };
  } catch (err) {
    if (err instanceof SiteGuardError) return { hits: [], usedApi: true, error: err.message };
    return { hits: [], usedApi: true };
  }
}

/** FileList 官方 JSON API 搜索（FL） */
export async function filelistApiSearch(site: StoredSite, keyword: string, http: HttpExecutor): Promise<Tier2ApiOutcome> {
  const creds = extractFileListCreds(site);
  if (!creds) return { hits: [], usedApi: false };

  const origin = siteOrigin(site);
  const imdbId = extractImdbId(keyword);
  const url = new URL(`${origin}/api.php`);
  url.searchParams.set('action', 'search-torrents');
  url.searchParams.set('username', creds.username);
  url.searchParams.set('passkey', creds.passkey);
  if (imdbId) {
    url.searchParams.set('type', 'imdb');
    url.searchParams.set('query', imdbId);
  } else {
    url.searchParams.set('type', 'name');
    url.searchParams.set('query', keyword.trim());
  }

  try {
    const response = await http(url.href, {
      method: 'GET',
      credentials: 'omit',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return { hits: [], usedApi: true };

    const payload = JSON.parse(response.text) as unknown;
    if (!Array.isArray(payload)) return { hits: [], usedApi: true };

    const hits: SearchHit[] = [];
    for (const raw of payload as Array<Record<string, unknown>>) {
      const title = typeof raw.name === 'string' ? raw.name.trim() : '';
      if (!title) continue;
      const sizeBytes = typeof raw.size === 'number' ? raw.size : Number(raw.size ?? 0) || 0;
      const idStr = raw.id != null ? String(raw.id) : '';
      const uploadDate = typeof raw.upload_date === 'string' ? raw.upload_date.trim() : undefined;
      const downloadLink = typeof raw.download_link === 'string' && raw.download_link
        ? raw.download_link
        : undefined;

      hits.push({
        siteId: site.id,
        siteName: site.name,
        title,
        size: sizeBytes > 0 ? formatSize(sizeBytes) : '—',
        seeders: numStr(raw.seeders),
        leechers: numStr(raw.leechers),
        completed: numStr(raw.times_completed),
        link: idStr ? `${origin}/details.php?id=${encodeURIComponent(idStr)}` : origin,
        downloadUrl: downloadLink,
        publishedAt: uploadDate || undefined,
      });
    }
    return { hits, usedApi: true };
  } catch (err) {
    if (err instanceof SiteGuardError) return { hits: [], usedApi: true, error: err.message };
    return { hits: [], usedApi: true };
  }
}
