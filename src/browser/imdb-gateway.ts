/** IMDb（OMDb）查询网关：key 持久化 + 限流 + 30 天缓存 + 通过 background 代理 fetch（规避页面 CORS）。
 *  限流与缓存策略对齐豆瓣 / TMDB 网关：请求间隔 200ms、失败重试 1500ms、缓存 30 天，
 *  避免批量水合搜索结果时把请求打满。 */

import { pickImdbInfo, type ImdbInfo } from '../domain/imdb';

const OMDB_KEY_STORAGE = 'pocketEvo.omdbKey';
const OMDB_CACHE_KEY = 'pocketEvo.imdb.v1';
const CACHE_TTL = 30 * 24 * 60 * 60 * 1000;
const REQUEST_INTERVAL = 200;
const RETRY_DELAY = 1500;
/** 内置共享 Key：与 douban-rating-master-lite 使用的公开 demo Key 相同，
 *  未在设置里填写个人 Key 时兜底，保证开箱即可用；额度用尽时可在设置里换成自己的免费 Key */
const DEFAULT_OMDB_KEY = 'thewdb';

/** 读取用户配置的 OMDb Key；未配置返回空串（调用方用内置共享 Key 兜底） */
export async function loadOmdbKey(): Promise<string> {
  const stored = await chrome.storage.local.get(OMDB_KEY_STORAGE);
  return typeof stored[OMDB_KEY_STORAGE] === 'string' ? stored[OMDB_KEY_STORAGE].trim() : '';
}

export async function saveOmdbKey(key: string): Promise<void> {
  await chrome.storage.local.set({ [OMDB_KEY_STORAGE]: key.trim() });
}

/** 请求闸门：保证任意两次 OMDb 请求间隔不低于 REQUEST_INTERVAL */
let nextSlot = 0;
async function waitSlot(): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, nextSlot);
  nextSlot = slot + REQUEST_INTERVAL;
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
}

interface CacheFile {
  entries: Record<string, { info: ImdbInfo | null; at: number }>;
}

async function readCache(key: string): Promise<{ info: ImdbInfo | null } | null> {
  const stored = await chrome.storage.local.get(OMDB_CACHE_KEY);
  const file = stored[OMDB_CACHE_KEY] as CacheFile | undefined;
  const entry = file?.entries?.[key];
  if (!entry) return null;
  if (Date.now() - entry.at > CACHE_TTL) return null;
  return { info: entry.info };
}

async function writeCache(key: string, info: ImdbInfo | null): Promise<void> {
  const stored = await chrome.storage.local.get(OMDB_CACHE_KEY);
  const file = (stored[OMDB_CACHE_KEY] as CacheFile | undefined) ?? { entries: {} };
  const now = Date.now();
  const entries: CacheFile['entries'] = {};
  for (const [cacheKey, entry] of Object.entries(file.entries ?? {})) {
    if (now - entry.at <= CACHE_TTL) entries[cacheKey] = entry;
  }
  entries[key] = { info, at: now };
  await chrome.storage.local.set({ [OMDB_CACHE_KEY]: { entries } satisfies CacheFile });
}

/** 带一次重试的 OMDb 查询；最终失败返回 null */
async function callOmdb(message: Record<string, string>, attempt = 0): Promise<unknown> {
  await waitSlot();
  try {
    const response = await chrome.runtime.sendMessage({ ...message, type: 'pocket-evo-imdb' }) as {
      ok?: boolean; payload?: unknown; error?: string;
    } | undefined;
    if (!response || !response.ok) throw new Error(response?.error || 'IMDb 请求失败');
    return response.payload;
  } catch {
    if (attempt >= 1) return null;
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY));
    return callOmdb(message, attempt + 1);
  }
}

export interface ImdbQuery {
  /** 站点详情页拿到的 IMDb 编号（优先按编号直查） */
  imdbId?: string;
  /** 资源发布名解析出的片名（无编号时按片名 + 年份检索） */
  title: string;
  year?: number;
  mediaType?: 'movie' | 'tv';
}

/**
 * 查询 IMDb 影片信息：有 IMDb 编号按编号直查，否则按「片名 + 年份 + 类型」检索。
 * 返回结果已按期望特征校验，查无此片 / 匹配不符 / 失败均返回 null（负结果同样缓存，
 * 避免同一影片每次水合都重复请求）。
 */
export async function imdbLookup(query: ImdbQuery): Promise<ImdbInfo | null> {
  const title = query.title.trim();
  const imdbId = query.imdbId && /^tt\d{6,9}$/i.test(query.imdbId) ? query.imdbId.toLowerCase() : undefined;
  if (!imdbId && !title) return null;
  const key = (await loadOmdbKey()) || DEFAULT_OMDB_KEY;
  const cacheKey = imdbId ? `i:${imdbId}` : `t:${title.toLowerCase()}|${query.year ?? ''}|${query.mediaType ?? ''}`;
  const cached = await readCache(cacheKey);
  if (cached) return cached.info;
  const message: Record<string, string> = { key };
  if (imdbId) message.imdbId = imdbId;
  else {
    message.title = title;
    message.mediaType = query.mediaType === 'tv' ? 'series' : 'movie';
    if (query.year != null) message.year = String(query.year);
  }
  const payload = await callOmdb(message);
  const info = payload ? pickImdbInfo(payload, { title, year: query.year, mediaType: query.mediaType }) : null;
  await writeCache(cacheKey, info);
  return info;
}
