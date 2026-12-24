/**
 * Tier 1 高安全级别大站官方 JSON API 适配器（严禁 Cookie / 严禁 HTML 抓取）。
 *
 * - PTP（passthepopcorn.me）：GET /torrents.php?action=advanced&json=noredirect（ApiUser + ApiKey）
 * - BTN（broadcasthe.net）：POST https://api.broadcasthe.net/ JSON-RPC（getTorrents / userInfo）
 * - HDB（hdbits.org）：POST /api/torrents（username + passkey）
 */

import type { HttpExecutor } from './downloaders';
import { siteOrigin, type SiteStats, type StoredSite } from './site-store';
import { SiteGuardError } from './site-guard';
import { formatSize, parseSize } from './size';
import type { SearchHit } from './site-query';

export interface Tier1ApiOutcome {
  hits: SearchHit[];
  error?: string;
}

function numStr(val: unknown): string {
  const n = Number(val ?? 0);
  return Number.isFinite(n) && n >= 0 ? String(Math.floor(n)) : '0';
}

function extractImdbId(keyword: string): string | null {
  const m = keyword.trim().match(/\b(tt\d{5,})\b/i);
  return m?.[1]?.toLowerCase() ?? null;
}

function splitColonCreds(raw: string | null | undefined): { user: string; key: string } | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed.includes(':')) return null;
  const idx = trimmed.indexOf(':');
  const user = trimmed.slice(0, idx).trim();
  const key = trimmed.slice(idx + 1).trim();
  return user && key ? { user, key } : null;
}

/** PTP 官方 JSON API 搜索 */
export async function ptpApiSearch(site: StoredSite, keyword: string, http: HttpExecutor): Promise<Tier1ApiOutcome> {
  const pair = splitColonCreds(site.token) ?? splitColonCreds(site.webToken);
  if (!pair) {
    return { hits: [], error: 'PassThePopcorn (PTP) 官方 API 需将「Token / API Key」按 ApiUser:ApiKey 格式填写' };
  }

  const origin = siteOrigin(site);
  const url = new URL(`${origin}/torrents.php`);
  url.searchParams.set('action', 'advanced');
  url.searchParams.set('json', 'noredirect');
  url.searchParams.set('searchstr', keyword.trim());

  try {
    const response = await http(url.href, {
      method: 'GET',
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        ApiUser: pair.user,
        ApiKey: pair.key,
      },
    });
    if (!response.ok) return { hits: [], error: `PTP API HTTP ${response.status}` };

    const payload = JSON.parse(response.text) as { Movies?: Array<Record<string, unknown>> };
    if (!Array.isArray(payload?.Movies)) return { hits: [] };

    const hits: SearchHit[] = [];
    for (const movie of payload.Movies) {
      const movieTitle = typeof movie.Title === 'string' ? movie.Title.trim() : '';
      const groupId = movie.GroupId != null ? String(movie.GroupId) : '';
      const torrents = Array.isArray(movie.Torrents) ? (movie.Torrents as Array<Record<string, unknown>>) : [];
      for (const t of torrents) {
        const releaseName = typeof t.ReleaseName === 'string' ? t.ReleaseName.trim() : '';
        const title = releaseName || movieTitle;
        if (!title) continue;
        const sizeBytes = Number(t.Size ?? 0) || 0;
        const tid = t.Id != null ? String(t.Id) : '';
        hits.push({
          siteId: site.id,
          siteName: site.name,
          title,
          groupTitle: movieTitle || undefined,
          size: sizeBytes > 0 ? formatSize(sizeBytes) : '—',
          seeders: numStr(t.Seeders),
          leechers: numStr(t.Leechers),
          completed: numStr(t.Snatched),
          link: groupId && tid
            ? `${origin}/torrents.php?id=${encodeURIComponent(groupId)}&torrentid=${encodeURIComponent(tid)}`
            : `${origin}/torrents.php?id=${encodeURIComponent(groupId)}`,
          publishedAt: typeof t.UploadTime === 'string' ? t.UploadTime.trim() : undefined,
        });
      }
    }
    return { hits };
  } catch (err) {
    if (err instanceof SiteGuardError) return { hits: [], error: err.message };
    return { hits: [], error: err instanceof Error ? err.message : 'PTP API 请求失败' };
  }
}

/** BTN 官方 JSON-RPC API 搜索 */
export async function btnApiSearch(site: StoredSite, keyword: string, http: HttpExecutor): Promise<Tier1ApiOutcome> {
  const apiKey = (site.token?.trim() || site.webToken?.trim() || '').trim();
  if (!apiKey) {
    return { hits: [], error: 'BroadcastTheNet (BTN) 官方 API 请填写「Token / API Key」' };
  }

  const origin = siteOrigin(site);
  const imdbId = extractImdbId(keyword);
  const filter = imdbId ? { imdb: imdbId.replace(/^tt/i, '') } : { search: keyword.trim() };

  try {
    const response = await http('https://api.broadcasthe.net/', {
      method: 'POST',
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        method: 'getTorrents',
        params: [apiKey, filter, 50, 0],
        id: 1,
      }),
    });
    if (!response.ok) return { hits: [], error: `BTN API HTTP ${response.status}` };

    const payload = JSON.parse(response.text) as {
      result?: { torrents?: Record<string, Record<string, unknown>> };
      error?: { message?: string };
    };
    if (payload?.error?.message) return { hits: [], error: `BTN API：${payload.error.message}` };
    const box = payload?.result?.torrents;
    if (!box || typeof box !== 'object') return { hits: [] };

    const hits: SearchHit[] = [];
    for (const [key, t] of Object.entries(box)) {
      const releaseName = typeof t.ReleaseName === 'string' ? t.ReleaseName.trim() : '';
      const series = typeof t.Series === 'string' ? t.Series.trim() : '';
      const title = releaseName || series;
      if (!title) continue;
      const sizeBytes = Number(t.Size ?? 0) || 0;
      const groupId = t.GroupID != null ? String(t.GroupID) : '';
      const tid = t.TorrentID != null ? String(t.TorrentID) : key;
      hits.push({
        siteId: site.id,
        siteName: site.name,
        title,
        groupTitle: series || undefined,
        size: sizeBytes > 0 ? formatSize(sizeBytes) : '—',
        seeders: numStr(t.Seeders),
        leechers: numStr(t.Leechers),
        completed: numStr(t.Snatched),
        link: groupId
          ? `${origin}/torrents.php?id=${encodeURIComponent(groupId)}&torrentid=${encodeURIComponent(tid)}`
          : origin,
        downloadUrl: typeof t.DownloadURL === 'string' && t.DownloadURL ? t.DownloadURL : undefined,
        publishedAt: typeof t.Time === 'string' ? t.Time.trim() : undefined,
      });
    }
    return { hits };
  } catch (err) {
    if (err instanceof SiteGuardError) return { hits: [], error: err.message };
    return { hits: [], error: err instanceof Error ? err.message : 'BTN API 请求失败' };
  }
}

function parseBtnBytes(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const t = val.trim();
    if (!t) return 0;
    if (/^\d+(?:\.\d+)?$/.test(t)) return Number(t);
    return parseSize(t) || 0;
  }
  return 0;
}

/** BTN 官方 JSON-RPC userInfo */
export async function btnApiUserInfo(site: StoredSite, http: HttpExecutor): Promise<SiteStats> {
  const apiKey = (site.token?.trim() || site.webToken?.trim() || '').trim();
  if (!apiKey) {
    throw new Error('BroadcastTheNet (BTN) 属高安全级别大站，已禁止 Cookie / HTML 读取，请先填写官方 API Key');
  }
  const response = await http('https://api.broadcasthe.net/', {
    method: 'POST',
    credentials: 'omit',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      method: 'userInfo',
      params: [apiKey],
      id: 1,
    }),
  });
  if (!response.ok) throw new Error(`BTN API HTTP ${response.status}`);
  const payload = JSON.parse(response.text) as {
    result?: Record<string, unknown>;
    error?: { message?: string };
  };
  if (payload?.error?.message) throw new Error(`BTN API：${payload.error.message}`);
  const r = payload?.result ?? {};
  const uploadBytes = parseBtnBytes(r.Upload ?? r.upload);
  const downloadBytes = parseBtnBytes(r.Download ?? r.download);
  const ratio = downloadBytes > 0 ? (uploadBytes / downloadBytes).toFixed(2) : (uploadBytes > 0 ? '∞' : '0.00');
  const rawUid = r.UserID ?? r.userId ?? r.id;
  const rawUser = r.Username ?? r.username;
  const rawClass = r.Class ?? r.class ?? r.userclass;
  const rawBonus = r.Bonus ?? r.bonus;
  const rawInvites = r.Invites ?? r.invites;
  const rawSeeding = r.ActiveSeeding ?? r.Seeding ?? r.seeding;
  return {
    updatedAt: Date.now(),
    userId: rawUid != null ? String(rawUid) : null,
    username: typeof rawUser === 'string' && rawUser.trim() ? rawUser.trim() : undefined,
    uploaded: uploadBytes > 0 ? formatSize(uploadBytes) : undefined,
    downloaded: downloadBytes > 0 ? formatSize(downloadBytes) : undefined,
    ratio,
    bonus: rawBonus != null ? String(rawBonus) : undefined,
    level: typeof rawClass === 'string' && rawClass.trim() ? rawClass.trim() : undefined,
    invites: rawInvites != null ? String(rawInvites) : undefined,
    seedingCount: rawSeeding != null && Number.isFinite(Number(rawSeeding)) ? Number(rawSeeding) : undefined,
  };
}

/** HDBits 官方 JSON API 搜索 */
export async function hdbApiSearch(site: StoredSite, keyword: string, http: HttpExecutor): Promise<Tier1ApiOutcome> {
  const pair = splitColonCreds(site.token) ?? splitColonCreds(site.webToken);
  const username = pair?.user || site.stats?.username?.trim() || '';
  const passkey = pair?.key || site.passkey?.trim() || site.token?.trim() || '';
  if (!username || !passkey) {
    return { hits: [], error: 'HDBits (HDB) 官方 API 需提供 username 和 passkey（可将 Token 填为 username:passkey）' };
  }

  const origin = siteOrigin(site);
  const imdbId = extractImdbId(keyword);
  const body: Record<string, unknown> = { username, passkey };
  if (imdbId) {
    body.imdb = { id: Number(imdbId.replace(/^tt/i, '')) };
  } else {
    body.search = keyword.trim();
  }

  try {
    const response = await http(`${origin}/api/torrents`, {
      method: 'POST',
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) return { hits: [], error: `HDB API HTTP ${response.status}` };

    const payload = JSON.parse(response.text) as { status?: number; message?: string; data?: Array<Record<string, unknown>> };
    if (typeof payload?.status === 'number' && payload.status !== 0) {
      return { hits: [], error: `HDB API：${payload.message || `status=${payload.status}`}` };
    }
    if (!Array.isArray(payload?.data)) return { hits: [] };

    const hits: SearchHit[] = [];
    for (const t of payload.data) {
      const title = typeof t.name === 'string' ? t.name.trim() : '';
      if (!title) continue;
      const sizeBytes = Number(t.size ?? 0) || 0;
      const tid = t.id != null ? String(t.id) : '';
      hits.push({
        siteId: site.id,
        siteName: site.name,
        title,
        size: sizeBytes > 0 ? formatSize(sizeBytes) : '—',
        seeders: numStr(t.seeders),
        leechers: numStr(t.leechers),
        completed: numStr(t.times_completed),
        link: tid ? `${origin}/details.php?id=${encodeURIComponent(tid)}` : origin,
        downloadUrl: tid ? `${origin}/download.php?id=${encodeURIComponent(tid)}&passkey=${encodeURIComponent(passkey)}` : undefined,
        publishedAt: typeof t.added === 'string' ? t.added.trim() : undefined,
      });
    }
    return { hits };
  } catch (err) {
    if (err instanceof SiteGuardError) return { hits: [], error: err.message };
    return { hits: [], error: err instanceof Error ? err.message : 'HDB API 请求失败' };
  }
}
