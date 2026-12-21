import { parseTitleMeta } from '../domain/torrent-detail';
/** 豆瓣影片信息查询网关：限流 + 30 天缓存 + 通过 background 代理请求（规避页面 CORS）。
 *  限流策略参考 DouBan-Info-for-PT：请求间隔 400ms、失败重试 1500ms、缓存 30 天，
 *  避免搜索批量水合时对豆瓣造成压力而被拉黑。 */

import {
  doubanInfoFromApiEntry,
  doubanInfoFromSuggestEntry,
  pickDoubanInfo,
  type DoubanInfo,
} from '../domain/douban';

// v8：分季检索为空时回退基础剧名；缺评分与失败结果使用短缓存。
const DOUBAN_CACHE_KEY = 'pocketEvo.douban.v8';
const CACHE_TTL = 30 * 24 * 60 * 60 * 1000;
const INCOMPLETE_CACHE_TTL = 5 * 60 * 1000;
const REQUEST_INTERVAL = 400;
const RETRY_DELAY = 1500;

/** 请求闸门：保证任意两次豆瓣请求间隔不低于 REQUEST_INTERVAL */
let nextSlot = 0;
async function waitSlot(): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, nextSlot);
  nextSlot = slot + REQUEST_INTERVAL;
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
}

interface CacheFile {
  entries: Record<string, { info: DoubanInfo | null; at: number }>;
}

async function readCache(key: string): Promise<{ info: DoubanInfo | null } | null> {
  const stored = await chrome.storage.local.get(DOUBAN_CACHE_KEY);
  const file = stored[DOUBAN_CACHE_KEY] as CacheFile | undefined;
  const entry = file?.entries?.[key];
  if (!entry) return null;
  if (Date.now() - entry.at > (entry.info?.rating ? CACHE_TTL : INCOMPLETE_CACHE_TTL)) return null;
  return { info: entry.info };
}

async function writeCache(key: string, info: DoubanInfo | null): Promise<void> {
  const stored = await chrome.storage.local.get(DOUBAN_CACHE_KEY);
  const file = (stored[DOUBAN_CACHE_KEY] as CacheFile | undefined) ?? { entries: {} };
  const now = Date.now();
  const entries: CacheFile['entries'] = {};
  for (const [cacheKey, entry] of Object.entries(file.entries ?? {})) {
    if (now - entry.at <= (entry.info?.rating ? CACHE_TTL : INCOMPLETE_CACHE_TTL)) entries[cacheKey] = entry;
  }
  entries[key] = { info, at: now };
  await chrome.storage.local.set({ [DOUBAN_CACHE_KEY]: { entries } satisfies CacheFile });
}

type DoubanMessage = { kind: 'suggest'; q: string } | { kind: 'api'; path: string };

/** 带一次重试的豆瓣请求；最终失败返回 null */
async function callDouban(message: DoubanMessage, attempt = 0): Promise<{ results: unknown[] } | { entry: unknown } | null> {
  await waitSlot();
  try {
    const response = await chrome.runtime.sendMessage({ type: 'pocket-evo-douban', ...message }) as {
      ok?: boolean; results?: unknown; entry?: unknown; error?: string;
    } | undefined;
    if (!response || !response.ok) throw new Error(response?.error || '豆瓣请求失败');
    return message.kind === 'suggest'
      ? { results: Array.isArray(response.results) ? response.results : [] }
      : { entry: response.entry };
  } catch {
    if (attempt >= 1) return null;
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY));
    return callDouban(message, attempt + 1);
  }
}

/**
 * 关键词的豆瓣候选影片列表（subject_suggest）：精准匹配搜索的第一阶段。
 * 用户输入关键词后先在这里看到候选影片（海报 / 片名 / 年份 / 评分），选中某一条
 * 再用「片名 + 年份」精确检索各站，避免直接拿用户输入的关键词去站点里碰运气。
 * 与 doubanLookup 共用同一套限流与重试，不另加缓存（一次用户手势只查一回）。
 */
export async function doubanSuggest(q: string): Promise<DoubanInfo[]> {
  const keyword = q.trim();
  if (!keyword) return [];
  const suggest = await callDouban({ kind: 'suggest', q: keyword });
  if (!suggest || !('results' in suggest)) return [];
  return suggest.results
    .map((entry) => doubanInfoFromSuggestEntry(entry))
    .filter((info): info is DoubanInfo => !!info);
}

export interface DoubanQuery {
  doubanId?: string;
  imdbId?: string;
  title: string;
  year?: string;
  season?: number;
}

/** 从豆瓣响应里取 subject id：/subject/ 直接给数字，/imdb/ 给 URL（…/movie/35190085 或 mobile_link 的 subject/35190085） */
function doubanIdFromEntry(entry: unknown): string | undefined {
  if (!entry || typeof entry !== 'object') return undefined;
  const record = entry as Record<string, unknown>;
  const id = typeof record.id === 'string' ? record.id : '';
  const idMatch = id.match(/\d{5,}/);
  if (idMatch) return idMatch[0];
  const link = typeof record.mobile_link === 'string' ? record.mobile_link : '';
  const linkMatch = link.match(/subject\/(\d{5,})/);
  return linkMatch ? linkMatch[1] : undefined;
}

/** 合并 /imdb/（旧格式、字段少）与 /subject/（富数据、演员带头像）两份豆瓣结果：
 *  /subject/ 为主，缺的字段才回退 /imdb/；演员以带头像的 /subject/ 优先 */
function mergeDoubanInfo(base: DoubanInfo | null, rich: DoubanInfo): DoubanInfo {
  if (!base) return rich;
  return {
    doubanId: rich.doubanId ?? base.doubanId,
    title: rich.title || base.title,
    originalTitle: rich.originalTitle || base.originalTitle,
    englishTitle: rich.englishTitle || base.englishTitle,
    originalLanguage: rich.originalLanguage || base.originalLanguage,
    languages: rich.languages?.length ? rich.languages : base.languages,
    countries: rich.countries?.length ? rich.countries : base.countries,
    directors: rich.directors?.length ? rich.directors : base.directors,
    writers: rich.writers?.length ? rich.writers : base.writers,
    aliases: rich.aliases?.length ? rich.aliases : base.aliases,
    runtime: rich.runtime || base.runtime,
    releaseDate: rich.releaseDate || base.releaseDate,
    year: rich.year || base.year,
    rating: rich.rating || base.rating,
    votes: rich.votes || base.votes,
    genres: rich.genres || base.genres,
    overview: rich.overview || base.overview,
    posterUrl: rich.posterUrl || base.posterUrl,
    casts: rich.casts?.length ? rich.casts : base.casts,
  };
}

/** 查询豆瓣影片信息：优先按 IMDb 编号直查，否则按片名检索后取详情 */
export async function doubanLookup(query: DoubanQuery): Promise<DoubanInfo | null> {
  const title = query.title.trim();
  if (!query.imdbId && !query.doubanId && !title) return null;
  const cacheKey = query.doubanId ? `id:${query.doubanId}` : query.imdbId ? `imdb:${query.imdbId.toLowerCase()}${query.season != null ? `|s${query.season}` : ''}` : `t:${title.toLowerCase()}|${query.year ?? ''}${query.season != null ? `|s${query.season}` : ''}`;
  const cached = await readCache(cacheKey);
  if (cached) return cached.info;
  let info: DoubanInfo | null = null;
  let doubanId = query.doubanId && /^\d+$/.test(query.doubanId) ? query.doubanId : undefined;
  // 有 IMDb 编号先用 /imdb/ 换豆瓣 subject id（subject_suggest 不接受 tt 编号），顺带拿一份基础信息
  if (!doubanId && query.imdbId && query.season == null) {
    const api = await callDouban({ kind: 'api', path: `/imdb/${query.imdbId}` });
    if (api && 'entry' in api) {
      info = doubanInfoFromApiEntry(api.entry);
      doubanId = doubanIdFromEntry(api.entry);
    }
  }
  // 还没拿到 id 就按片名检索：suggest 命中的 id 即豆瓣 subject id
  if (!doubanId) {
    const seasonQuery = query.season != null ? `${title} ${/[\u3400-\u9fff]/.test(title) ? `第${query.season}季` : `Season ${query.season}`}` : title;
    const choose = (results: unknown[]): DoubanInfo | null => {
      const eligible = query.season == null ? results : results.filter((entry) => {
        const info = doubanInfoFromSuggestEntry(entry);
        if (!info) return false;
        const season = parseTitleMeta(info.title).season ?? parseTitleMeta(info.originalTitle ?? '').season;
        return season === query.season || (query.season === 1 && season == null);
      });
      return pickDoubanInfo(eligible, query.year);
    };
    const suggest = await callDouban({ kind: 'suggest', q: seasonQuery });
    let picked = suggest && 'results' in suggest ? choose(suggest.results) : null;
    // 豆瓣不一定接受英文 Season 1 后缀；基础剧名兜底仍须通过季号校验。
    if (!picked && query.season != null && seasonQuery !== title) {
      const fallback = await callDouban({ kind: 'suggest', q: title });
      if (fallback && 'results' in fallback) picked = choose(fallback.results);
    }
    if (picked) { info = info ?? picked; doubanId = picked.doubanId; }
  }
  // 拿到 subject id 就取 /subject/ 富数据：主要演员（带头像）、原片名、海报、类别都只在这份里。
  // /imdb/ 旧格式没有 casts，之前只用 /imdb/ 结果导致演员行基本读不出来——这里补齐
  if (doubanId) {
    const detail = await callDouban({ kind: 'api', path: `/subject/${doubanId}` });
    if (detail && 'entry' in detail) {
      const rich = doubanInfoFromApiEntry(detail.entry);
      if (rich) info = mergeDoubanInfo(info, rich);
    }
  }
  await writeCache(cacheKey, info);
  return info;
}

export { doubanInfoFromSuggestEntry };
