/** TMDB 查询网关：key 持久化 + 限流 + 30 天缓存 + 通过 background 代理 fetch（规避页面 CORS）。
 *  限流策略参考 DouBan-Info-for-PT：请求间隔 100ms、失败重试 1500ms、缓存 30 天。 */

import { enrichTmdbInfo, parseTitleYear, pickTmdbFindResult, pickTmdbResult, type TmdbInfo } from '../domain/tmdb';

const TMDB_KEY_STORAGE = 'pocketEvo.tmdbKey';
const TMDB_CACHE_KEY = 'pocketEvo.tmdb.v5';
const CACHE_TTL = 30 * 24 * 60 * 60 * 1000;
const REQUEST_INTERVAL = 100;
const RETRY_DELAY = 1500;

export async function loadTmdbKey(): Promise<string> {
  const stored = await chrome.storage.local.get(TMDB_KEY_STORAGE);
  return typeof stored[TMDB_KEY_STORAGE] === 'string' ? stored[TMDB_KEY_STORAGE] : '';
}

export async function saveTmdbKey(key: string): Promise<void> {
  await chrome.storage.local.set({ [TMDB_KEY_STORAGE]: key.trim() });
}

/** 请求闸门：保证任意两次 TMDB 请求间隔不低于 REQUEST_INTERVAL */
let nextSlot = 0;
async function waitSlot(): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, nextSlot);
  nextSlot = slot + REQUEST_INTERVAL;
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
}

interface CacheFile {
  entries: Record<string, { info: TmdbInfo | null; at: number }>;
}

async function readCache(key: string): Promise<{ info: TmdbInfo | null } | null> {
  const stored = await chrome.storage.local.get(TMDB_CACHE_KEY);
  const file = stored[TMDB_CACHE_KEY] as CacheFile | undefined;
  const entry = file?.entries?.[key];
  if (!entry) return null;
  if (Date.now() - entry.at > CACHE_TTL) return null;
  return { info: entry.info };
}

async function writeCache(key: string, info: TmdbInfo | null): Promise<void> {
  const stored = await chrome.storage.local.get(TMDB_CACHE_KEY);
  const file = (stored[TMDB_CACHE_KEY] as CacheFile | undefined) ?? { entries: {} };
  const now = Date.now();
  const entries: CacheFile['entries'] = {};
  for (const [cacheKey, entry] of Object.entries(file.entries ?? {})) {
    if (now - entry.at <= CACHE_TTL) entries[cacheKey] = entry;
  }
  entries[key] = { info, at: now };
  await chrome.storage.local.set({ [TMDB_CACHE_KEY]: { entries } satisfies CacheFile });
}

/** 带一次重试的 TMDB 查询；最终失败返回 null */
async function callTmdb(key: string, name: string, year: string | undefined, attempt = 0): Promise<unknown[] | null> {
  await waitSlot();
  try {
    const response = await chrome.runtime.sendMessage({ type: 'pocket-evo-tmdb', key, query: name, year }) as {
      ok?: boolean; results?: unknown; error?: string;
    } | undefined;
    if (!response || !response.ok || !Array.isArray(response.results)) throw new Error(response?.error || 'TMDB 请求失败');
    return response.results;
  } catch {
    if (attempt >= 1) return null;
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY));
    return callTmdb(key, name, year, attempt + 1);
  }
}

/** /find 的一次请求（带一次重试）；查无此片或失败返回 null */
async function callTmdbFind(key: string, imdbId: string, attempt = 0): Promise<TmdbInfo | null> {
  await waitSlot();
  try {
    const response = await chrome.runtime.sendMessage({ type: 'pocket-evo-tmdb', key, externalId: imdbId }) as {
      ok?: boolean; payload?: unknown; error?: string;
    } | undefined;
    if (!response || !response.ok) throw new Error(response?.error || 'TMDB 请求失败');
    return pickTmdbFindResult(response.payload);
  } catch {
    if (attempt >= 1) return null;
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY));
    return callTmdbFind(key, imdbId, attempt + 1);
  }
}

async function withDetails(key: string, info: TmdbInfo | null): Promise<TmdbInfo | null> {
  const id = info?.tmdbUrl?.match(/\/(?:movie|tv)\/(\d+)$/)?.[1];
  if (!info || !id) return info;
  await waitSlot();
  try {
    const response = await chrome.runtime.sendMessage({ type: 'pocket-evo-tmdb', key, tmdbId: id, mediaType: info.mediaType }) as {
      ok?: boolean; payload?: unknown;
    };
    return response?.ok ? enrichTmdbInfo(info, response.payload) : info;
  } catch {
    return info;
  }
}

/**
 * 按 IMDb 编号查 TMDB /find，返回影片信息（供把 tt 编号换成「片名 年份」再检索）。
 * 与 tmdbLookup 共用限流与 30 天缓存；无 key / 编号格式不对 / 查无此片 / 失败均返回 null。
 */
export async function tmdbFindByImdb(key: string, imdbId: string): Promise<TmdbInfo | null> {
  if (!key || !/^tt\d{6,9}$/i.test(imdbId)) return null;
  const cacheKey = `f:${imdbId.toLowerCase()}`;
  const cached = await readCache(cacheKey);
  if (cached) return cached.info;
  const info = await withDetails(key, await callTmdbFind(key, imdbId));
  await writeCache(cacheKey, info);
  return info;
}

/** 据资源标题查询 TMDB，返回挑中的影片信息；无 key / 无结果 / 失败均返回 null */
export async function tmdbLookup(key: string, rawTitle: string): Promise<TmdbInfo | null> {
  const { name, year } = parseTitleYear(rawTitle);
  if (!key || !name) return null;
  const cacheKey = `t:${name.toLowerCase()}|${year ?? ''}`;
  const cached = await readCache(cacheKey);
  if (cached) return cached.info;
  const results = await callTmdb(key, name, year ? String(year) : undefined);
  const info = await withDetails(key, results ? pickTmdbResult(results as Parameters<typeof pickTmdbResult>[0], year) : null);
  await writeCache(cacheKey, info);
  return info;
}

export { imdbKeywordToTitleKeyword } from '../domain/tmdb';
