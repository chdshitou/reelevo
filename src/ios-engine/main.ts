/**
 * iOS SwiftUI 原生端无界面业务引擎入口：
 * 运行在隐藏 WKWebView 中，直接复用 src/domain/* 的全量站点适配、聚合搜索、
 * 下载器通信、媒体信息与日志逻辑，通过 window.__EVO_ENGINE__ 向 Swift 提供 JSON-RPC。
 */

import {
  pushTorrent as pushTorrentToServer,
  testConnection,
  parseServers,
  serializeServers,
  mergeServersById,
  DOWNLOADER_STORAGE_KEY,
  type DownloaderServer,
  type HttpExecutor,
} from '../domain/downloaders';
import {
  decryptDeviceBackup,
  decryptFullBackup,
  encryptFullBackup,
  parseFullBackup,
  serializeFullBackup,
} from '../domain/backup-crypto';
import {
  loadServers,
  saveServers,
  httpExecutor,
} from '../browser/downloader-gateway';
import {
  createNativeDownloaderHttpExecutor,
  createNativeHttpExecutor,
  sendNativeMessage,
} from '../browser/native-gateway';
import {
  SITE_STORAGE_KEY,
  parseStoredSites,
  serializeStoredSites,
  buildBackup,
  parseBackup,
  mergeSitesById,
  createSiteId,
  siteIdentity,
  type StoredSite,
} from '../domain/site-store';
import {
  fetchSiteStats,
  searchSites,
  type SearchHit,
} from '../domain/site-query';
import {
  groupSearchHits,
  groupMediaHit,
  propagateMediaInfo,
} from '../domain/search-groups';
import {
  SEARCH_SITE_PRESETS_KEY,
  normalizeSearchPresets,
  mergeSearchPresets,
  prunePresetsForSites,
  type SearchSitePreset,
} from '../domain/search-presets';
import {
  createAppLogEntry,
  appendAppLog,
  type AppLogEntry,
  type AppLogLevel,
  type AppLogScope,
} from '../domain/app-log';
import { loadAppLogs, saveAppLogs } from '../browser/log-gateway';
import { PTD_SITE_RECORDS } from '../domain/pt-depiler-data';
import { probeSite, candidateFromRecord } from '../domain/site-probe';
import { candidateToSite } from '../domain/site-import';
import type { PtdSiteRecord } from '../domain/pt-depiler';
import { doubanSuggest } from '../browser/douban-gateway';
import { pickTmdbFindResult, pickTmdbResult, enrichTmdbInfo } from '../domain/tmdb';
import {
  rottenTomatoesUrl,
  metacriticUrls,
  parseRottenTomatoesPage,
  parseMetacriticPage,
} from '../domain/ratings';

const CUSTOM_CATALOG_KEY = 'pocketEvo.customCatalog';
const TMDB_KEY_STORAGE = 'pocketEvo.tmdbKey';
const OMDB_KEY_STORAGE = 'pocketEvo.omdbKey';

interface DetailCast {
  name: string;
  role?: string;
  avatar?: string;
}

interface DetailComment {
  id: string;
  author: string;
  avatar?: string;
  rating?: number;
  time?: string;
  comment: string;
  voteCount: number;
}

interface DetailReview {
  id: string;
  title: string;
  author: string;
  avatar?: string;
  rating?: number;
  time?: string;
  abstract: string;
  voteCount: number;
}

async function loadApiKeys(): Promise<{ tmdbKey: string; omdbKey: string }> {
  const stored = await chrome.storage.local.get([TMDB_KEY_STORAGE, OMDB_KEY_STORAGE]);
  return {
    tmdbKey: typeof stored[TMDB_KEY_STORAGE] === 'string' ? stored[TMDB_KEY_STORAGE].trim() : '',
    omdbKey: typeof stored[OMDB_KEY_STORAGE] === 'string' ? stored[OMDB_KEY_STORAGE].trim() : '',
  };
}

function redactUrlForLog(url: string): string {
  return url
    .replace(/(api_key=)[^&]+/gi, '$1***')
    .replace(/(apikey=)[^&]+/gi, '$1***');
}

async function nativeGetJson(url: string, headers: Record<string, string> = {}, timeoutMs = 10000): Promise<Record<string, unknown> | unknown[] | null> {
  const safeUrl = redactUrlForLog(url);
  try {
    const res = await sendNativeMessage({
      action: 'fetch',
      url,
      method: 'GET',
      headers,
      timeout: timeoutMs / 1000,
    });
    if (!res || typeof res !== 'object') {
      pushLog('search', 'warn', `元数据请求无响应`, safeUrl);
      return null;
    }
    const r = res as { ok?: boolean; status?: number; text?: string; error?: string };
    if (!r.ok || !r.text) {
      pushLog('search', 'warn', `元数据请求失败 -> HTTP ${r.status ?? -1}`, `${safeUrl}${r.error ? ` · ${r.error}` : ''}`);
      return null;
    }
    return JSON.parse(r.text) as Record<string, unknown> | unknown[];
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    pushLog('search', 'warn', `元数据请求异常`, `${safeUrl} · ${msg}`);
    return null;
  }
}

async function nativeGetText(url: string, headers: Record<string, string> = {}, timeoutMs = 8000): Promise<string | null> {
  const safeUrl = redactUrlForLog(url);
  try {
    const res = await sendNativeMessage({
      action: 'fetch',
      url,
      method: 'GET',
      headers,
      timeout: timeoutMs / 1000,
    });
    if (!res || typeof res !== 'object') return null;
    const r = res as { ok?: boolean; status?: number; text?: string; error?: string };
    if (!r.ok || !r.text) {
      pushLog('search', 'debug', `外站评分请求失败 -> HTTP ${r.status ?? -1}`, safeUrl);
      return null;
    }
    return r.text;
  } catch {
    return null;
  }
}

async function fetchExternalRatings(
  englishTitle: string,
  year: number | undefined,
  mediaType: 'movie' | 'tv',
): Promise<{ rtCritics?: string; rtAudience?: string; mtcCritic?: string; mtcUser?: string }> {
  const cleanTitle = englishTitle.trim();
  if (!cleanTitle || !/[A-Za-z]/.test(cleanTitle)) return {};
  const expect = { title: cleanTitle, year, mediaType };
  const result: { rtCritics?: string; rtAudience?: string; mtcCritic?: string; mtcUser?: string } = {};

  const rtTask = (async () => {
    const html = await nativeGetText(rottenTomatoesUrl(cleanTitle, mediaType), { Accept: 'text/html' }, 7000);
    if (!html) return;
    const parsed = parseRottenTomatoesPage(html, expect);
    if (parsed?.critics != null) result.rtCritics = `${parsed.critics}%`;
    if (parsed?.audience != null) result.rtAudience = `${parsed.audience}%`;
  })();

  const mtcTask = (async () => {
    for (const url of metacriticUrls(cleanTitle, mediaType, year)) {
      const html = await nativeGetText(url, { Accept: 'text/html' }, 7000);
      if (!html) continue;
      const parsed = parseMetacriticPage(html, expect);
      if (parsed) {
        if (parsed.critic != null) result.mtcCritic = String(parsed.critic);
        if (parsed.user != null) result.mtcUser = parsed.user.toFixed(1);
        return;
      }
    }
  })();

  await Promise.all([rtTask, mtcTask]);
  return result;
}

async function fetchDoubanSuggestByNative(keyword: string): Promise<Array<{ id?: string; title?: string; year?: string; img?: string; sub_title?: string; type?: string }>> {
  const q = keyword.trim();
  if (!q) return [];
  const data = await nativeGetJson(
    `https://movie.douban.com/j/subject_suggest?q=${encodeURIComponent(q)}`,
    { Referer: 'https://movie.douban.com/' },
    8000,
  );
  return Array.isArray(data) ? (data as Array<{ id?: string; title?: string; year?: string; img?: string; sub_title?: string; type?: string }>) : [];
}

async function fetchDoubanRexxarDetail(doubanId: string, mediaHint?: string): Promise<Record<string, unknown> | null> {
  const kinds = mediaHint === 'tv' || mediaHint === '剧集' ? ['tv', 'movie'] : ['movie', 'tv'];
  for (const kind of kinds) {
    const data = await nativeGetJson(
      `https://m.douban.com/rexxar/api/v2/${kind}/${encodeURIComponent(doubanId)}`,
      { Referer: `https://m.douban.com/${kind}/subject/${doubanId}/` },
      9000,
    );
    if (data && !Array.isArray(data) && (data.title || data.intro)) {
      return { ...data, __rexxarKind: kind };
    }
  }
  return null;
}

async function fetchDoubanComments(doubanId: string, mediaHint?: string): Promise<DetailComment[]> {
  const kinds = mediaHint === 'tv' || mediaHint === '剧集' ? ['tv', 'movie'] : ['movie', 'tv'];
  for (const kind of kinds) {
    const data = await nativeGetJson(
      `https://m.douban.com/rexxar/api/v2/${kind}/${encodeURIComponent(doubanId)}/interests?count=12&order_by=hot&status=done`,
      { Referer: `https://m.douban.com/${kind}/subject/${doubanId}/` },
      9000,
    );
    if (data && !Array.isArray(data) && Array.isArray(data.interests) && data.interests.length > 0) {
      const out: DetailComment[] = [];
      for (let idx = 0; idx < data.interests.length; idx += 1) {
        const item = data.interests[idx] as Record<string, unknown>;
        const user = (item.user ?? {}) as Record<string, unknown>;
        const ratingObj = (item.rating ?? {}) as Record<string, unknown>;
        const comment = String(item.comment ?? '').trim();
        if (!comment) continue;
        out.push({
          id: String(item.id ?? `${doubanId}-${idx}`),
          author: String(user.name ?? '豆瓣用户'),
          avatar: typeof user.avatar === 'string' ? user.avatar : undefined,
          rating: typeof ratingObj.value === 'number' ? ratingObj.value : undefined,
          time: typeof item.create_time === 'string' ? item.create_time.slice(0, 10) : undefined,
          comment,
          voteCount: typeof item.vote_count === 'number' ? item.vote_count : 0,
        });
      }
      return out;
    }
  }
  return [];
}

async function fetchDoubanReviews(doubanId: string, mediaHint?: string): Promise<DetailReview[]> {
  const kinds = mediaHint === 'tv' || mediaHint === '剧集' ? ['tv', 'movie'] : ['movie', 'tv'];
  for (const kind of kinds) {
    const data = await nativeGetJson(
      `https://m.douban.com/rexxar/api/v2/${kind}/${encodeURIComponent(doubanId)}/reviews?count=8&order_by=hot`,
      { Referer: `https://m.douban.com/${kind}/subject/${doubanId}/` },
      9000,
    );
    if (data && !Array.isArray(data) && Array.isArray(data.reviews) && data.reviews.length > 0) {
      const out: DetailReview[] = [];
      for (let idx = 0; idx < data.reviews.length; idx += 1) {
        const item = data.reviews[idx] as Record<string, unknown>;
        const user = (item.user ?? {}) as Record<string, unknown>;
        const ratingObj = (item.rating ?? {}) as Record<string, unknown>;
        const reviewTitle = String(item.title ?? '').trim();
        const abstract = String(item.abstract ?? item.summary ?? '').trim();
        if (!reviewTitle && !abstract) continue;
        out.push({
          id: String(item.id ?? `${doubanId}-r-${idx}`),
          title: reviewTitle || '精选影评',
          author: String(user.name ?? '豆瓣用户'),
          avatar: typeof user.avatar === 'string' ? user.avatar : undefined,
          rating: typeof ratingObj.value === 'number' ? ratingObj.value : undefined,
          time: typeof item.create_time === 'string' ? item.create_time.slice(0, 10) : undefined,
          abstract,
          voteCount: typeof item.useful_count === 'number' ? item.useful_count : (typeof item.vote_count === 'number' ? item.vote_count : 0),
        });
      }
      return out;
    }
  }
  return [];
}

function cleanTitleForLookup(raw: string): string {
  return (raw.split(/\s*\/\s*/)[0] ?? raw)
    .replace(/\[[^\]]*\]|\([^)]*\)|【[^】]*】/g, ' ')
    .replace(/\bS\d{1,2}(?:E\d{1,3})?\b.*$/i, '')
    .replace(/\b(19|20)\d{2}\b.*$/i, '')
    .replace(/\b(2160p|1080p|720p|4k|uhd|web-?dl|bluray|remux|hdr|dv|h\.?26[45]|hevc|x26[45]|aac|atmos|complete|season\s*\d+)\b.*$/i, '')
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

let appLogs: AppLogEntry[] = [];

function pushLog(scope: AppLogScope, level: AppLogLevel, message: string, detail?: string): void {
  appLogs = appendAppLog(appLogs, createAppLogEntry(scope, level, message, detail));
  void saveAppLogs(appLogs);
  emitEvent('logUpdated', { logs: appLogs });
}

function createSiteHttp(timeoutMs = 15000): HttpExecutor {
  const nativeExec = createNativeHttpExecutor(timeoutMs);
  return async (url, init) => {
    try {
      return await nativeExec(url, init);
    } catch {
      return httpExecutor(url, init);
    }
  };
}

function createDownloaderHttp(label: string, timeoutMs = 20000): HttpExecutor {
  const nativeExec = createNativeDownloaderHttpExecutor(timeoutMs);
  return async (url, init) => {
    const method = (init.method ?? 'GET').toUpperCase();
    const startedAt = Date.now();
    try {
      const res = await nativeExec(url, init);
      pushLog('downloader', res.ok ? 'info' : 'error', `[${label}] ${method} ${url} -> HTTP ${res.status} (${Date.now() - startedAt}ms)`);
      return res;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      pushLog('downloader', 'error', `[${label}] ${method} ${url} 异常 (${Date.now() - startedAt}ms)`, msg);
      throw error;
    }
  };
}

async function loadSites(): Promise<StoredSite[]> {
  const stored = await chrome.storage.local.get(SITE_STORAGE_KEY);
  return parseStoredSites(stored[SITE_STORAGE_KEY] as string | undefined);
}

async function persistSites(sites: StoredSite[]): Promise<void> {
  await chrome.storage.local.set({ [SITE_STORAGE_KEY]: serializeStoredSites(sites) });
}

async function loadPresets(sites: StoredSite[]): Promise<SearchSitePreset[]> {
  const stored = await chrome.storage.local.get(SEARCH_SITE_PRESETS_KEY);
  const validIds = new Set(sites.map((s) => s.id));
  return normalizeSearchPresets(stored[SEARCH_SITE_PRESETS_KEY], validIds);
}

async function loadCustomCatalog(): Promise<PtdSiteRecord[]> {
  const stored = await chrome.storage.local.get(CUSTOM_CATALOG_KEY);
  return Array.isArray(stored[CUSTOM_CATALOG_KEY]) ? (stored[CUSTOM_CATALOG_KEY] as PtdSiteRecord[]) : [];
}

function emitEvent(event: string, payload: unknown): void {
  try {
    const wk = (window as unknown as {
      webkit?: { messageHandlers?: { pocketEvoEngine?: { postMessage: (msg: unknown) => void } } };
    }).webkit;
    wk?.messageHandlers?.pocketEvoEngine?.postMessage({ event, payload });
  } catch {
    /* ignore */
  }
}

function replyBridge(id: string, ok: boolean, data?: unknown, error?: string): void {
  try {
    const wk = (window as unknown as {
      webkit?: { messageHandlers?: { pocketEvoEngine?: { postMessage: (msg: unknown) => void } } };
    }).webkit;
    wk?.messageHandlers?.pocketEvoEngine?.postMessage({ id, ok, data, error });
  } catch {
    /* ignore */
  }
}

type RpcHandler = (params: Record<string, unknown>) => Promise<unknown>;

const handlers: Record<string, RpcHandler> = {
  async bootstrap() {
    appLogs = await loadAppLogs();
    const [sites, servers, customCatalog] = await Promise.all([
      loadSites(),
      loadServers(),
      loadCustomCatalog(),
    ]);
    const presets = await loadPresets(sites);
    return {
      sites,
      presets,
      servers,
      logs: appLogs,
      customCatalog,
      catalogTotal: PTD_SITE_RECORDS.filter((r) => !r.dead).length + customCatalog.length,
    };
  },

  async search(params) {
    const keyword = String(params.keyword ?? '').trim();
    const siteIds = Array.isArray(params.siteIds) ? new Set(params.siteIds.map(String)) : null;
    if (!keyword) return { groups: [], hits: [], errors: [] };

    const sites = (await loadSites()).filter((s) => s.enabled && (!siteIds || siteIds.has(s.id)));
    const http = createSiteHttp(18000);
    const batch = await searchSites(sites, keyword, http, keyword, {
      onProgress: (progress) => {
        emitEvent('searchProgress', { done: progress.done, total: progress.total });
      },
    });
    const allHits: SearchHit[] = batch.hits;
    const siteNameById = new Map(sites.map((s) => [s.id, s.name]));
    const channelSummary = batch.outcomes
      .map((o) => {
        const name = siteNameById.get(o.siteId) ?? o.siteId;
        const tag = o.channel === 'api' ? '[API]' : '[HTML]';
        return `${name} ${tag} ${o.error ? `失败(${o.error})` : `${o.hits}条`}`;
      })
      .join(' · ');
    const errors = batch.errors.map((e) => ({
      siteId: e.siteId,
      siteName: siteNameById.get(e.siteId) ?? e.siteId,
      message: e.message,
    }));
    pushLog(
      'search',
      errors.length > 0 ? (allHits.length > 0 ? 'warn' : 'error') : 'info',
      `搜索「${keyword}」完成：${allHits.length} 条结果${errors.length > 0 ? `，${errors.length} 站失败` : `（${sites.length} 站）`}`,
      channelSummary,
    );

    propagateMediaInfo(allHits);
    const rawGroups = groupSearchHits(allHits);
    const { tmdbKey, omdbKey } = await loadApiKeys();

    const groups = await Promise.all(rawGroups.map(async (g, idx) => {
      const media = groupMediaHit(g);
      let title = g.primary.title;
      let originalTitle: string | null = null;
      let year: string | null = media.year ?? null;
      let poster: string | null = media.posterUrl ?? null;
      let backdrop: string | null = null;
      let mediaType: string | null = media.mediaType ?? null;
      let rating: string | null = media.doubanRating ?? media.imdbRating ?? null;
      let doubanRating: string | null = media.doubanRating ?? null;
      let imdbRating: string | null = media.imdbRating ?? null;
      let tmdbRating: string | null = null;
      let rtCritics: string | null = null;
      let rtAudience: string | null = null;
      let mtcCritic: string | null = null;
      let mtcUser: string | null = null;
      let genres: string[] = Array.isArray(media.genres)
        ? media.genres.map(String).filter(Boolean)
        : (typeof media.genres === 'string' ? media.genres.split(/\s*\/\s*/).filter(Boolean) : []);
      let overview: string | null = media.overview ?? null;
      let doubanId: string | null = media.doubanId ?? null;
      let imdbId: string | null = media.imdbId ?? null;

      // 仅对前 6 组缺信息的影片做轻量自动补全（保证搜索速度）
      if (idx < 6 && (!poster || !overview || !doubanRating || !imdbRating || genres.length === 0)) {
        const lookupTitle = cleanTitleForLookup(title) || keyword;
        const tasks: Array<Promise<void>> = [];

        tasks.push((async () => {
          if (!doubanId) {
            let list = await fetchDoubanSuggestByNative(lookupTitle);
            if (list.length === 0 && keyword && keyword.toLowerCase() !== lookupTitle.toLowerCase()) {
              list = await fetchDoubanSuggestByNative(keyword);
            }
            const hit = (year ? list.find((it) => it.year === year) : undefined) ?? list[0];
            if (hit) {
              if (hit.id) doubanId = hit.id;
              if (!poster && hit.img) poster = hit.img.replace('/s_ratio_poster/', '/l_ratio_poster/');
              if (!year && hit.year) year = hit.year;
              if (!mediaType && hit.type) mediaType = hit.type === 'tv' ? '剧集' : '电影';
              if (hit.title && /^[\x00-\x7F\s:.'-]+$/.test(title) && /[\u4e00-\u9fa5]/.test(hit.title)) {
                if (!originalTitle) originalTitle = lookupTitle;
                title = hit.title;
              }
            }
          }
          if (doubanId) {
            const detail = await fetchDoubanRexxarDetail(doubanId, mediaType ?? undefined);
            if (detail) {
              if (!originalTitle && typeof detail.original_title === 'string') originalTitle = detail.original_title;
              const rt = detail.rating as { value?: number } | undefined;
              if (typeof rt?.value === 'number' && rt.value > 0) {
                doubanRating = rt.value.toFixed(1);
                if (!rating) rating = doubanRating;
              }
              if (!overview && typeof detail.intro === 'string' && detail.intro.trim()) {
                overview = detail.intro.trim();
              }
              if (genres.length === 0 && Array.isArray(detail.genres)) {
                genres = detail.genres.map(String).filter(Boolean);
              }
              const pic = detail.pic as { large?: string; normal?: string } | undefined;
              if (!poster && (pic?.large || pic?.normal)) {
                poster = pic.large || pic.normal || null;
              }
            }
          }
        })());

        if (tmdbKey) {
          tasks.push((async () => {
            let tmdb: ReturnType<typeof pickTmdbResult> = null;
            if (imdbId) {
              const found = await nativeGetJson(`https://api.themoviedb.org/3/find/${encodeURIComponent(imdbId)}?api_key=${encodeURIComponent(tmdbKey)}&external_source=imdb_id&language=zh-CN`);
              if (found && !Array.isArray(found)) tmdb = pickTmdbFindResult(found);
            }
            if (!tmdb) {
              const yearParam = year ? `&year=${encodeURIComponent(year)}` : '';
              const res = await nativeGetJson(`https://api.themoviedb.org/3/search/multi?api_key=${encodeURIComponent(tmdbKey)}&query=${encodeURIComponent(lookupTitle)}${yearParam}&language=zh-CN`);
              if (res && !Array.isArray(res) && Array.isArray(res.results)) {
                tmdb = pickTmdbResult(res.results);
              }
            }
            if (!tmdb && keyword && keyword.toLowerCase() !== lookupTitle.toLowerCase()) {
              const res = await nativeGetJson(`https://api.themoviedb.org/3/search/multi?api_key=${encodeURIComponent(tmdbKey)}&query=${encodeURIComponent(keyword)}&language=zh-CN`);
              if (res && !Array.isArray(res) && Array.isArray(res.results)) {
                tmdb = pickTmdbResult(res.results);
              }
            }
            if (tmdb) {
              if (tmdb.originalTitle && !originalTitle) originalTitle = tmdb.originalTitle;
              if (tmdb.title) title = tmdb.title;
              if (!year && tmdb.year) year = String(tmdb.year);
              if (!poster && tmdb.posterUrl) poster = tmdb.posterUrl;
              if (tmdb.backdropUrl) backdrop = tmdb.backdropUrl;
              if (!mediaType) mediaType = tmdb.mediaType === 'tv' ? '剧集' : '电影';
              if (typeof tmdb.rating === 'number' && tmdb.rating > 0) {
                tmdbRating = tmdb.rating.toFixed(1);
                if (!rating) rating = tmdbRating;
              }
              if (!overview && tmdb.overview) overview = tmdb.overview;
              if (genres.length === 0 && tmdb.genres) {
                genres = tmdb.genres.split(/\s*\/\s*/).filter(Boolean);
              }
              const tmdbId = tmdb.tmdbUrl?.match(/\/(?:movie|tv)\/(\d+)$/)?.[1];
              if (!imdbId && tmdbId) {
                const ext = await nativeGetJson(`https://api.themoviedb.org/3/${tmdb.mediaType}/${tmdbId}/external_ids?api_key=${encodeURIComponent(tmdbKey)}`, {}, 6000);
                if (ext && !Array.isArray(ext) && typeof ext.imdb_id === 'string' && ext.imdb_id) {
                  imdbId = ext.imdb_id;
                }
              }
            }
          })());
        }

        await Promise.all(tasks);

        // 对前 3 组顺带补全 OMDb（IMDb/RT/MTC）及 RT 观众/MTC 用户分
        if (idx < 3) {
          const engTitle = originalTitle || (/[A-Za-z]/.test(keyword) ? keyword : cleanTitleForLookup(g.primary.title));
          const yearNum = year && /^\d{4}$/.test(year) ? Number(year) : undefined;
          const kind: 'movie' | 'tv' = mediaType === '剧集' || mediaType === 'tv' ? 'tv' : 'movie';
          const extTasks: Array<Promise<void>> = [];

          if (omdbKey) {
            extTasks.push((async () => {
              const omdbUrl = imdbId
                ? `https://www.omdbapi.com/?apikey=${encodeURIComponent(omdbKey)}&i=${encodeURIComponent(imdbId)}`
                : (engTitle ? `https://www.omdbapi.com/?apikey=${encodeURIComponent(omdbKey)}&t=${encodeURIComponent(engTitle)}${yearNum ? `&y=${yearNum}` : ''}` : '');
              if (!omdbUrl) return;
              const omdb = await nativeGetJson(omdbUrl, {}, 7000);
              if (omdb && !Array.isArray(omdb) && omdb.Response !== 'False') {
                if (!imdbId && typeof omdb.imdbID === 'string') imdbId = omdb.imdbID;
                if (!imdbRating && typeof omdb.imdbRating === 'string' && omdb.imdbRating !== 'N/A') {
                  imdbRating = omdb.imdbRating;
                }
                if (Array.isArray(omdb.Ratings)) {
                  for (const r of omdb.Ratings as Array<{ Source?: string; Value?: string }>) {
                    if (r.Source === 'Rotten Tomatoes' && r.Value && !rtCritics) rtCritics = r.Value;
                    if (r.Source === 'Metacritic' && r.Value && !mtcCritic) mtcCritic = r.Value.split('/')[0] ?? null;
                  }
                }
              }
            })());
          }

          if (engTitle && /[A-Za-z]/.test(engTitle)) {
            extTasks.push((async () => {
              const ext = await fetchExternalRatings(engTitle, yearNum, kind);
              if (!rtCritics && ext.rtCritics) rtCritics = ext.rtCritics;
              if (!rtAudience && ext.rtAudience) rtAudience = ext.rtAudience;
              if (!mtcCritic && ext.mtcCritic) mtcCritic = ext.mtcCritic;
              if (!mtcUser && ext.mtcUser) mtcUser = ext.mtcUser;
            })());
          }

          await Promise.all(extTasks);
        }
      }

      return {
        key: g.key,
        title,
        year,
        poster,
        backdrop,
        mediaType,
        rating,
        doubanRating,
        imdbRating,
        tmdbRating,
        rtCritics,
        rtAudience,
        mtcCritic,
        mtcUser,
        doubanId,
        imdbId,
        genres,
        overview,
        hits: g.hits,
      };
    }));

    // 二次聚合（并查集多键关联）：补全元数据后，任意命中同 doubanId / imdbId / 归一化片名+年份 的分组强制合并为同一张卡片
    const parent = groups.map((_, i) => i);
    const find = (x: number): number => {
      let r = x;
      while (parent[r] !== r) r = parent[r]!;
      let cur = x;
      while (parent[cur] !== r) {
        const next = parent[cur]!;
        parent[cur] = r;
        cur = next;
      }
      return r;
    };
    const union = (a: number, b: number): void => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[rb] = ra;
    };

    const keyOwner = new Map<string, number>();
    const bindKey = (idx: number, key: string): void => {
      const prev = keyOwner.get(key);
      if (prev === undefined) {
        keyOwner.set(key, idx);
      } else {
        union(prev, idx);
      }
    };

    for (let i = 0; i < groups.length; i += 1) {
      const grp = groups[i]!;
      if (grp.doubanId) bindKey(i, `douban:${grp.doubanId}`);
      if (grp.imdbId) bindKey(i, `imdb:${grp.imdbId.toLowerCase()}`);
      const normTitle = cleanTitleForLookup(grp.title).toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]/g, '');
      if (normTitle) {
        bindKey(i, `title:${normTitle}|${grp.year ?? ''}`);
      }
    }

    const bucketMap = new Map<number, (typeof groups)[number]>();
    for (let i = 0; i < groups.length; i += 1) {
      const root = find(i);
      const grp = groups[i]!;
      const existing = bucketMap.get(root);
      if (!existing) {
        bucketMap.set(root, { ...grp, hits: [...grp.hits] });
      } else {
        const seen = new Set(existing.hits.map((h) => `${h.siteId}|${h.downloadUrl ?? h.link}|${h.title}`));
        for (const h of grp.hits) {
          const hk = `${h.siteId}|${h.downloadUrl ?? h.link}|${h.title}`;
          if (!seen.has(hk)) {
            seen.add(hk);
            existing.hits.push(h);
          }
        }
        if (!existing.poster && grp.poster) existing.poster = grp.poster;
        if (!existing.backdrop && grp.backdrop) existing.backdrop = grp.backdrop;
        if (!existing.year && grp.year) existing.year = grp.year;
        if (!existing.mediaType && grp.mediaType) existing.mediaType = grp.mediaType;
        if (!existing.doubanRating && grp.doubanRating) existing.doubanRating = grp.doubanRating;
        if (!existing.imdbRating && grp.imdbRating) existing.imdbRating = grp.imdbRating;
        if (!existing.tmdbRating && grp.tmdbRating) existing.tmdbRating = grp.tmdbRating;
        if (!existing.rtCritics && grp.rtCritics) existing.rtCritics = grp.rtCritics;
        if (!existing.rtAudience && grp.rtAudience) existing.rtAudience = grp.rtAudience;
        if (!existing.mtcCritic && grp.mtcCritic) existing.mtcCritic = grp.mtcCritic;
        if (!existing.mtcUser && grp.mtcUser) existing.mtcUser = grp.mtcUser;
        if (!existing.rating && grp.rating) existing.rating = grp.rating;
        if (!existing.doubanId && grp.doubanId) existing.doubanId = grp.doubanId;
        if (!existing.imdbId && grp.imdbId) existing.imdbId = grp.imdbId;
        if (!existing.overview && grp.overview) existing.overview = grp.overview;
        if (existing.genres.length === 0 && grp.genres.length > 0) existing.genres = grp.genres;
      }
    }
    const mergedGroups = [...bucketMap.values()].sort((a, b) => b.hits.length - a.hits.length);
    pushLog('search', 'info', `聚合搜索「${keyword}」完成：${allHits.length} 条资源，${mergedGroups.length} 组影片`);
    return { groups: mergedGroups, hits: allHits, errors };
  },

  async getApiKeys() {
    return loadApiKeys();
  },

  async saveApiKeys(params) {
    const tmdbKey = typeof params.tmdbKey === 'string' ? params.tmdbKey.trim() : '';
    const omdbKey = typeof params.omdbKey === 'string' ? params.omdbKey.trim() : '';
    await chrome.storage.local.set({
      [TMDB_KEY_STORAGE]: tmdbKey,
      [OMDB_KEY_STORAGE]: omdbKey,
    });
    pushLog('system', 'info', `已更新 API 密钥（TMDB: ${tmdbKey ? '已配置' : '未配置'}，OMDb: ${omdbKey ? '已配置' : '未配置'}）`);
    return { ok: true, tmdbKey, omdbKey };
  },

  async fetchMediaDetail(params) {
    const rawTitle = String(params.title ?? '').trim();
    const year = params.year ? String(params.year).trim() : '';
    const mediaHint = params.mediaType ? String(params.mediaType).trim() : '';
    let doubanId = params.doubanId ? String(params.doubanId).trim() : '';
    let imdbId = params.imdbId ? String(params.imdbId).trim() : '';
    const lookupTitle = cleanTitleForLookup(rawTitle) || rawTitle;
    const { tmdbKey, omdbKey } = await loadApiKeys();

    let title = rawTitle;
    let originalTitle: string | undefined;
    let tagline: string | undefined;
    let outYear = year || undefined;
    let releaseDate: string | undefined;
    let countries: string[] = [];
    let mediaType = mediaHint || undefined;
    let runtime: string | undefined;
    let certification: string | undefined;
    let poster: string | undefined;
    let backdrop: string | undefined;
    let logoUrl: string | undefined;
    let overview: string | undefined;
    let genres: string[] = [];
    let tmdbRating: string | undefined;
    let imdbRating: string | undefined;
    let doubanRating: string | undefined;
    let doubanVotes: string | undefined;
    let rtCritics: string | undefined;
    let rtAudience: string | undefined;
    let mtcCritic: string | undefined;
    let mtcUser: string | undefined;
    let tmdbUrl: string | undefined;
    let rtUrl: string | undefined;
    let mtcUrl: string | undefined;
    let casts: DetailCast[] = [];
    let comments: DetailComment[] = [];
    let reviews: DetailReview[] = [];

    // 1. 豆瓣主体信息 + 短评 + 精选长评（无需 API Key）
    const doubanTask = (async () => {
      if (!doubanId && lookupTitle) {
        const list = await fetchDoubanSuggestByNative(lookupTitle);
        const hit = (year ? list.find((it) => it.year === year) : undefined) ?? list[0];
        if (hit?.id) doubanId = hit.id;
        if (!poster && hit?.img) poster = hit.img.replace('/s_ratio_poster/', '/l_ratio_poster/');
      }
      if (!doubanId) return;
      const [detail, commentList, reviewList] = await Promise.all([
        fetchDoubanRexxarDetail(doubanId, mediaHint),
        fetchDoubanComments(doubanId, mediaHint),
        fetchDoubanReviews(doubanId, mediaHint),
      ]);
      comments = commentList;
      reviews = reviewList;
      if (detail) {
        if (!title && typeof detail.title === 'string') title = detail.title;
        if (!originalTitle && typeof detail.original_title === 'string') originalTitle = detail.original_title;
        if (!outYear && detail.year) outYear = String(detail.year);
        if (!mediaType) mediaType = detail.__rexxarKind === 'tv' ? '剧集' : '电影';
        if (typeof detail.intro === 'string' && detail.intro.trim()) overview = detail.intro.trim();
        if (Array.isArray(detail.genres) && detail.genres.length > 0) genres = detail.genres.map(String).filter(Boolean);
        if (Array.isArray(detail.durations) && detail.durations.length > 0 && !runtime) {
          runtime = String(detail.durations[0]);
        }
        const rt = detail.rating as { value?: number; count?: number } | undefined;
        if (typeof rt?.value === 'number' && rt.value > 0) doubanRating = rt.value.toFixed(1);
        if (typeof rt?.count === 'number' && rt.count > 0) doubanVotes = rt.count.toLocaleString('en-US');
        const pic = detail.pic as { large?: string; normal?: string } | undefined;
        if (!poster && (pic?.large || pic?.normal)) poster = pic.large || pic.normal;
        if (casts.length === 0 && Array.isArray(detail.actors)) {
          casts = (detail.actors as Array<Record<string, unknown>>).slice(0, 12).map((a) => {
            const av = a.avatar as { large?: string; normal?: string } | undefined;
            return {
              name: String(a.name ?? ''),
              role: Array.isArray(a.roles) && a.roles[0] ? String(a.roles[0]) : undefined,
              avatar: av?.large || av?.normal,
            };
          }).filter((c) => Boolean(c.name));
        }
      }
    })();

    // 2. TMDB 详情（如已配置 tmdbKey）
    const tmdbTask = (async () => {
      if (!tmdbKey) return;
      let basic: ReturnType<typeof pickTmdbResult> = null;
      if (imdbId) {
        const found = await nativeGetJson(`https://api.themoviedb.org/3/find/${encodeURIComponent(imdbId)}?api_key=${encodeURIComponent(tmdbKey)}&external_source=imdb_id&language=zh-CN`);
        if (found && !Array.isArray(found)) basic = pickTmdbFindResult(found);
      }
      if (!basic && lookupTitle) {
        const yearParam = year ? `&year=${encodeURIComponent(year)}` : '';
        const res = await nativeGetJson(`https://api.themoviedb.org/3/search/multi?api_key=${encodeURIComponent(tmdbKey)}&query=${encodeURIComponent(lookupTitle)}${yearParam}&language=zh-CN`);
        if (res && !Array.isArray(res) && Array.isArray(res.results)) {
          basic = pickTmdbResult(res.results);
        }
      }
      const id = basic?.tmdbUrl?.match(/\/(?:movie|tv)\/(\d+)$/)?.[1];
      if (!basic || !id) return;
      tmdbUrl = basic.tmdbUrl;
      const append = basic.mediaType === 'tv' ? 'credits,translations,images,content_ratings' : 'credits,translations,images,release_dates';
      const detail = await nativeGetJson(`https://api.themoviedb.org/3/${basic.mediaType}/${id}?api_key=${encodeURIComponent(tmdbKey)}&language=zh-CN&include_image_language=zh,en,null&append_to_response=${append}`);
      if (!detail || Array.isArray(detail)) return;
      const enriched = enrichTmdbInfo(basic, detail);
      title = enriched.title || title;
      originalTitle = enriched.originalTitle || originalTitle;
      if (typeof detail.tagline === 'string' && detail.tagline.trim()) tagline = detail.tagline.trim();
      if (enriched.year) outYear = String(enriched.year);
      if (enriched.releaseDate) releaseDate = enriched.releaseDate;
      if (enriched.countries && enriched.countries.length > 0) countries = enriched.countries;
      mediaType = enriched.mediaType === 'tv' ? '剧集' : '电影';
      if (enriched.runtime) runtime = enriched.runtime;
      if (enriched.posterUrl) poster = enriched.posterUrl;
      if (enriched.backdropUrl) backdrop = enriched.backdropUrl;
      const logos = (detail.images as { logos?: Array<{ file_path?: string; iso_639_1?: string | null; vote_average?: number }> } | undefined)?.logos ?? [];
      if (logos.length > 0) {
        const langRank = (l: string | null | undefined) => (l === 'zh' ? 0 : l === 'cn' ? 1 : l === 'en' ? 2 : l == null ? 3 : 4);
        const sorted = [...logos]
          .filter((l) => Boolean(l.file_path))
          .sort((a, b) => langRank(a.iso_639_1) - langRank(b.iso_639_1) || (b.vote_average ?? 0) - (a.vote_average ?? 0));
        if (sorted[0]?.file_path) {
          logoUrl = `https://image.tmdb.org/t/p/w500${sorted[0].file_path}`;
        }
      }
      if (enriched.overview) overview = enriched.overview;
      if (typeof enriched.rating === 'number' && enriched.rating > 0) tmdbRating = enriched.rating.toFixed(1);
      if (enriched.genres) genres = enriched.genres.split(/\s*\/\s*/).filter(Boolean);
      if (!imdbId && typeof detail.imdb_id === 'string') imdbId = detail.imdb_id;
      if (basic.mediaType === 'movie') {
        const rd = (detail.release_dates as { results?: Array<{ iso_3166_1?: string; release_dates?: Array<{ certification?: string }> }> } | undefined)?.results ?? [];
        const us = rd.find((x) => x.iso_3166_1 === 'US') ?? rd[0];
        const cert = us?.release_dates?.find((x) => x.certification)?.certification;
        if (cert) certification = cert;
      } else {
        const cr = (detail.content_ratings as { results?: Array<{ iso_3166_1?: string; rating?: string }> } | undefined)?.results ?? [];
        const us = cr.find((x) => x.iso_3166_1 === 'US') ?? cr[0];
        if (us?.rating) certification = us.rating;
      }
      if (enriched.casts && enriched.casts.length > 0) {
        casts = enriched.casts.map((c) => ({ name: c.name, role: c.role, avatar: c.avatar }));
      }
    })();

    await Promise.all([doubanTask, tmdbTask]);

    // 3. OMDb + RT / MTC 评分
    const engTitle = originalTitle || (/[A-Za-z]/.test(rawTitle) ? lookupTitle : '');
    const yearNum = outYear && /^\d{4}$/.test(outYear) ? Number(outYear) : undefined;
    const kind: 'movie' | 'tv' = mediaType === '剧集' || mediaType === 'tv' ? 'tv' : 'movie';
    const extraRatingTasks: Array<Promise<void>> = [];

    if (omdbKey) {
      extraRatingTasks.push((async () => {
        const omdbUrl = imdbId
          ? `https://www.omdbapi.com/?apikey=${encodeURIComponent(omdbKey)}&i=${encodeURIComponent(imdbId)}`
          : (engTitle ? `https://www.omdbapi.com/?apikey=${encodeURIComponent(omdbKey)}&t=${encodeURIComponent(engTitle)}${yearNum ? `&y=${yearNum}` : ''}` : '');
        if (!omdbUrl) return;
        const omdb = await nativeGetJson(omdbUrl);
        if (omdb && !Array.isArray(omdb) && omdb.Response !== 'False') {
          if (!imdbId && typeof omdb.imdbID === 'string') imdbId = omdb.imdbID;
          if (typeof omdb.imdbRating === 'string' && omdb.imdbRating !== 'N/A') {
            imdbRating = omdb.imdbRating;
          }
          if (Array.isArray(omdb.Ratings)) {
            for (const r of omdb.Ratings as Array<{ Source?: string; Value?: string }>) {
              if (r.Source === 'Rotten Tomatoes' && r.Value && !rtCritics) rtCritics = r.Value;
              if (r.Source === 'Metacritic' && r.Value && !mtcCritic) mtcCritic = r.Value.split('/')[0];
            }
          }
        }
      })());
    }

    if (engTitle && /[A-Za-z]/.test(engTitle)) {
      rtUrl = rottenTomatoesUrl(engTitle, kind);
      mtcUrl = metacriticUrls(engTitle, kind, yearNum)[0];
      extraRatingTasks.push((async () => {
        const ext = await fetchExternalRatings(engTitle, yearNum, kind);
        if (ext.rtCritics) rtCritics = ext.rtCritics;
        if (ext.rtAudience) rtAudience = ext.rtAudience;
        if (ext.mtcCritic) mtcCritic = ext.mtcCritic;
        if (ext.mtcUser) mtcUser = ext.mtcUser;
      })());
    }

    await Promise.all(extraRatingTasks);

    const doubanUrl = doubanId ? `https://movie.douban.com/subject/${encodeURIComponent(doubanId)}/` : null;
    const imdbUrl = imdbId ? `https://www.imdb.com/title/${encodeURIComponent(imdbId)}/` : null;

    return {
      title,
      originalTitle: originalTitle ?? null,
      tagline: tagline ?? null,
      year: outYear ?? null,
      releaseDate: releaseDate ?? null,
      countries,
      mediaType: mediaType ?? null,
      runtime: runtime ?? null,
      certification: certification ?? null,
      poster: poster ?? null,
      backdrop: backdrop ?? null,
      logoUrl: logoUrl ?? null,
      overview: overview ?? null,
      genres,
      imdbRating: imdbRating ?? null,
      tmdbRating: tmdbRating ?? null,
      doubanRating: doubanRating ?? null,
      doubanVotes: doubanVotes ?? null,
      rtCritics: rtCritics ?? null,
      rtAudience: rtAudience ?? null,
      mtcCritic: mtcCritic ?? null,
      mtcUser: mtcUser ?? null,
      doubanUrl,
      imdbUrl,
      tmdbUrl: tmdbUrl ?? null,
      rtUrl: rtUrl ?? null,
      mtcUrl: mtcUrl ?? null,
      doubanId: doubanId || null,
      imdbId: imdbId || null,
      casts,
      comments,
      reviews,
    };
  },

  async fetchDoubanReviewFull(params) {
    const id = String(params.id ?? '').trim();
    if (!id) return null;
    const data = await nativeGetJson(
      `https://m.douban.com/rexxar/api/v2/review/${encodeURIComponent(id)}`,
      { Referer: `https://m.douban.com/review/${encodeURIComponent(id)}/` },
      10000,
    );
    if (!data || Array.isArray(data)) return null;
    const rawHtml = typeof data.content === 'string' ? data.content : (typeof data.abstract === 'string' ? data.abstract : '');
    const content = rawHtml
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    const user = (data.user ?? {}) as Record<string, unknown>;
    const ratingObj = (data.rating ?? {}) as Record<string, unknown>;
    return {
      id,
      title: typeof data.title === 'string' ? data.title : '精选影评',
      author: typeof user.name === 'string' ? user.name : '豆瓣用户',
      avatar: typeof user.avatar === 'string' ? user.avatar : null,
      rating: typeof ratingObj.value === 'number' ? ratingObj.value : null,
      time: typeof data.create_time === 'string' ? data.create_time.slice(0, 10) : null,
      content,
      voteCount: typeof data.useful_count === 'number' ? data.useful_count : (typeof data.vote_count === 'number' ? data.vote_count : 0),
      url: `https://movie.douban.com/review/${encodeURIComponent(id)}/`,
    };
  },

  async fetchSplashPosters() {
    const out: string[] = [];
    const seen = new Set<string>();
    const add = (url: unknown) => {
      if (typeof url !== 'string') return;
      const trimmed = url.trim();
      if (!trimmed || seen.has(trimmed)) return;
      seen.add(trimmed);
      out.push(trimmed);
    };

    const { tmdbKey } = await loadApiKeys();
    const tasks: Array<Promise<void>> = [];

    // 1. 豆瓣热映 + 热门电影 + 热门剧集 + Top250 多页（凑足 200+ 不重复海报）
    const doubanSources = [
      'movie_showing/items?start=0&count=50',
      'movie_hot_gaia/items?start=0&count=50',
      'tv_hot/items?start=0&count=50',
      'movie_top250/items?start=0&count=50',
      'movie_top250/items?start=50&count=50',
      'movie_top250/items?start=100&count=50',
    ];
    for (const path of doubanSources) {
      tasks.push((async () => {
        const data = await nativeGetJson(
          `https://m.douban.com/rexxar/api/v2/subject_collection/${path}`,
          { Referer: 'https://m.douban.com/movie/' },
          8000,
        );
        if (data && !Array.isArray(data) && Array.isArray(data.subject_collection_items)) {
          for (const item of data.subject_collection_items as Array<Record<string, unknown>>) {
            const pic = item.pic as { normal?: string; large?: string } | undefined;
            const cover = item.cover as { url?: string } | undefined;
            add(pic?.normal || pic?.large || cover?.url);
          }
        }
      })());
    }

    // 2. TMDB 每周热门（多页，如已配置 tmdbKey）
    if (tmdbKey) {
      for (const page of [1, 2, 3]) {
        tasks.push((async () => {
          const data = await nativeGetJson(
            `https://api.themoviedb.org/3/trending/all/week?api_key=${encodeURIComponent(tmdbKey)}&language=zh-CN&page=${page}`,
            {},
            8000,
          );
          if (data && !Array.isArray(data) && Array.isArray(data.results)) {
            for (const item of data.results as Array<{ poster_path?: string }>) {
              if (item.poster_path) {
                add(`https://image.tmdb.org/t/p/w342${item.poster_path}`);
              }
            }
          }
        })());
      }
    }

    await Promise.all(tasks);
    return out.slice(0, 60);
  },

  async searchDoubanCandidates(params) {
    const keyword = String(params.keyword ?? '').trim();
    if (!keyword) return [];
    return doubanSuggest(keyword);
  },

  async readSite(params) {
    const siteId = String(params.siteId ?? '');
    const sites = await loadSites();
    const site = sites.find((s) => s.id === siteId);
    if (!site) throw new Error('站点不存在');
    const http = createSiteHttp(15000);
    const startedAt = Date.now();
    try {
      const stats = await fetchSiteStats(site, http);
      const apiOnly = stats.level === '仅 API 搜索' && !stats.uploaded && !stats.downloaded && !stats.ratio;
      site.stats = stats;
      site.lastRead = { ok: true, message: apiOnly ? '已就绪（仅 API 搜索）' : '读取成功', at: Date.now() };
      await persistSites(sites);
      pushLog('site', 'debug', `[${site.name}] 站点读取成功 (${Date.now() - startedAt}ms)`);
      return { site, ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : '读取失败';
      site.lastRead = { ok: false, message, at: Date.now() };
      await persistSites(sites);
      pushLog('site', 'error', `[${site.name}] 站点读取异常 (${Date.now() - startedAt}ms)`, `${site.address} · ${message}`);
      return { site, ok: false, error: message };
    }
  },

  async readAllSites(params) {
    const onlyStale = Boolean(params.onlyStale);
    const sites = await loadSites();
    const now = Date.now();
    const targets = sites.filter((s) => {
      if (!s.enabled) return false;
      if (!onlyStale) return true;
      return !s.lastRead?.ok || (now - (s.lastRead.at ?? 0)) > 12 * 60 * 60 * 1000;
    });
    const http = createSiteHttp(15000);
    let done = 0;
    let okCount = 0;
    const queue = [...targets];
    const worker = async () => {
      for (;;) {
        const site = queue.shift();
        if (!site) return;
        try {
          const stats = await fetchSiteStats(site, http);
          const apiOnly = stats.level === '仅 API 搜索' && !stats.uploaded && !stats.downloaded && !stats.ratio;
          site.stats = stats;
          site.lastRead = { ok: true, message: apiOnly ? '已就绪（仅 API 搜索）' : '读取成功', at: Date.now() };
          okCount += 1;
        } catch (err) {
          site.lastRead = { ok: false, message: err instanceof Error ? err.message : '读取失败', at: Date.now() };
        }
        done += 1;
        emitEvent('readProgress', { done, total: targets.length });
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, Math.max(1, targets.length)) }, worker));
    await persistSites(sites);
    pushLog('site', okCount === targets.length ? 'info' : 'warn', `批量读取完成：成功 ${okCount}/${targets.length}`);
    return { sites, okCount, total: targets.length };
  },

  async toggleSite(params) {
    const siteId = String(params.siteId ?? '');
    const enabled = Boolean(params.enabled);
    const sites = await loadSites();
    const next = sites.map((s) => (s.id === siteId ? { ...s, enabled } : s));
    await persistSites(next);
    return next;
  },

  async deleteSite(params) {
    const siteId = String(params.siteId ?? '');
    const sites = (await loadSites()).filter((s) => s.id !== siteId);
    await persistSites(sites);
    return sites;
  },

  async saveSite(params) {
    const incoming = params.site as Partial<StoredSite> | undefined;
    if (!incoming?.name || !incoming?.address) throw new Error('站点名称与地址不能为空');
    const sites = await loadSites();
    const id = incoming.id || createSiteId();
    const idx = sites.findIndex((s) => s.id === id);
    const nextSite: StoredSite = {
      id,
      name: incoming.name.trim(),
      address: incoming.address.trim().replace(/\/$/, ''),
      architecture: incoming.architecture ?? 'nexusphp',
      cookie: incoming.cookie ?? '',
      passkey: incoming.passkey ?? null,
      token: incoming.token ?? null,
      webToken: incoming.webToken ?? null,
      webDeviceId: incoming.webDeviceId ?? null,
      webVisitorId: incoming.webVisitorId ?? null,
      userAgent: incoming.userAgent ?? null,
      tags: Array.isArray(incoming.tags) ? incoming.tags : [],
      downloadTags: incoming.downloadTags ?? null,
      pages: incoming.pages ?? [{ name: '综合', path: '/torrents.php', tags: null, selected: true }],
      enabled: incoming.enabled ?? true,
      createdAt: incoming.createdAt ?? Date.now(),
      stats: incoming.stats,
      lastRead: incoming.lastRead,
    };
    const next = idx >= 0
      ? sites.map((s, i) => (i === idx ? nextSite : s))
      : [...sites, nextSite];
    await persistSites(next);
    return next;
  },

  async savePresets(params) {
    const presets = Array.isArray(params.presets) ? (params.presets as SearchSitePreset[]) : [];
    await chrome.storage.local.set({ [SEARCH_SITE_PRESETS_KEY]: presets });
    return presets;
  },

  async pushTorrent(params) {
    const serverId = String(params.serverId ?? '');
    const savePath = String(params.savePath ?? '');
    const url = String(params.url ?? '');
    const siteId = String(params.siteId ?? '');
    const title = String(params.title ?? 'torrent');

    const [servers, sites] = await Promise.all([loadServers(), loadSites()]);
    const server = servers.find((s) => s.id === serverId) ?? servers.find((s) => s.isDefault) ?? servers[0];
    if (!server) throw new Error('请先在「下载」页面添加下载器');
    const site = sites.find((s) => s.id === siteId);
    const headers: Record<string, string> = {};
    if (site?.cookie) headers.Cookie = site.cookie;
    if (site?.userAgent) headers['User-Agent'] = site.userAgent;

    const dlHttp = createDownloaderHttp(server.name);
    const fetched = await sendNativeMessage<{ ok: boolean; status: number; base64?: string; error?: string }>({
      action: 'fetch-torrent',
      url,
      headers,
      timeout: 25,
    });
    if (!fetched?.ok || !fetched.base64) {
      throw new Error(fetched?.error || `下载种子失败 (HTTP ${fetched?.status ?? -1})`);
    }
    const result = await pushTorrentToServer(server, {
      base64: fetched.base64,
      filename: `${title.replace(/[\\/:*?"<>|]/g, '_')}.torrent`,
      savePath: savePath || undefined,
    }, dlHttp);
    if (!result.ok) throw new Error(result.message);
    pushLog('downloader', 'info', `[${server.name}] 推送种子成功: ${title}`);
    return { ok: true };
  },

  async saveServers(params) {
    const servers = Array.isArray(params.servers) ? (params.servers as DownloaderServer[]) : [];
    await saveServers(servers);
    return servers;
  },

  async testDownloader(params) {
    const server = params.server as DownloaderServer;
    const dlHttp = createDownloaderHttp(server.name);
    return testConnection(server, dlHttp);
  },

  async listCatalog(params) {
    const query = String(params.query ?? '').trim().toLowerCase();
    const custom = await loadCustomCatalog();
    const all = [...custom, ...PTD_SITE_RECORDS].filter((r) => !r.dead);
    const filtered = query
      ? all.filter((r) => r.name.toLowerCase().includes(query) || r.hosts.some((h) => h.toLowerCase().includes(query)))
      : all;
    return filtered.slice(0, 80);
  },

  async addCustomCatalog(params) {
    const name = String(params.name ?? '').trim();
    const host = String(params.host ?? '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
    const schema = String(params.schema ?? 'NexusPHP');
    const rawTags = String(params.tags ?? '').trim();
    if (!name || !host) throw new Error('请填写站点名称和域名');
    const custom = await loadCustomCatalog();
    const id = `custom-${host.replace(/[^a-z0-9]/g, '-')}`;
    const buckets = rawTags ? rawTags.split(/[,|，]/).map((s) => s.trim()).filter(Boolean) : [];
    const next: PtdSiteRecord[] = [
      { id, name, aka: [], hosts: [host], buckets, schema, dead: false, categories: [], categoryKey: 'cat', searchPath: '/torrents.php' },
      ...custom.filter((r) => r.id !== id),
    ];
    await chrome.storage.local.set({ [CUSTOM_CATALOG_KEY]: next });
    return next;
  },

  async probeAndImport(params) {
    const ids = new Set(Array.isArray(params.ids) ? params.ids.map(String) : []);
    const [custom, existingSites] = await Promise.all([loadCustomCatalog(), loadSites()]);
    const existingHosts = new Set(existingSites.map((s) => siteIdentity(s.address)));
    const targets = [...custom, ...PTD_SITE_RECORDS].filter((r) => !r.dead && ids.has(r.id));
    const http = createSiteHttp(12000);
    let nextSites = [...existingSites];
    let imported = 0;
    for (const record of targets) {
      if (record.hosts.some((h) => existingHosts.has(siteIdentity(h)))) continue;
      const verdict = await probeSite(record, http);
      if (verdict.accessible) {
        const site = candidateToSite(candidateFromRecord(record));
        if (verdict.stats?.userId) site.passkey = verdict.stats.userId;
        nextSites = [...nextSites, site];
        existingHosts.add(siteIdentity(site.address));
        imported += 1;
      }
    }
    await persistSites(nextSites);
    return { sites: nextSites, imported };
  },

  async clearLogs() {
    appLogs = [];
    await saveAppLogs([]);
    return [];
  },

  async exportBackup(params) {
    const stored = await chrome.storage.local.get(null);
    const storage = Object.fromEntries(
      Object.entries(stored).filter(([k]) => k.startsWith('pocketEvo.') && k !== 'pocketEvo.returnHint'),
    );
    const password = typeof params?.password === 'string' ? params.password.trim() : '';
    return password ? encryptFullBackup(storage, password) : serializeFullBackup(storage);
  },

  async importBackup(params) {
    const raw = String(params.raw ?? '').trim();
    const password = typeof params.password === 'string' ? params.password : '';
    if (!raw) throw new Error('备份文件内容为空');

    const applyStorage = async (storage: Record<string, unknown>, secrets: Record<string, unknown> = {}) => {
      const restore = Object.fromEntries(
        Object.entries(storage).filter(([k]) => k.startsWith('pocketEvo.') && k !== 'pocketEvo.returnHint'),
      );
      const siteSecrets = secrets.sites && typeof secrets.sites === 'object' ? secrets.sites as Record<string, Record<string, unknown>> : {};
      const dlSecrets = secrets.downloaders && typeof secrets.downloaders === 'object' ? secrets.downloaders as Record<string, Record<string, unknown>> : {};
      const sensitiveSettings = secrets.storage && typeof secrets.storage === 'object' ? secrets.storage as Record<string, unknown> : {};
      Object.assign(restore, sensitiveSettings);

      const existingSites = await loadSites();
      const [existingServers, existingPresets] = await Promise.all([
        loadServers(),
        loadPresets(existingSites),
      ]);
      const incomingSites = parseStoredSites(typeof restore[SITE_STORAGE_KEY] === 'string' ? restore[SITE_STORAGE_KEY] as string : '')
        .map((s) => ({ ...s, ...(siteSecrets[s.id] ?? {}) }));
      const incomingServers = parseServers(typeof restore[DOWNLOADER_STORAGE_KEY] === 'string' ? restore[DOWNLOADER_STORAGE_KEY] as string : '')
        .map((srv) => ({ ...srv, ...(dlSecrets[srv.id] ?? {}) }));
      const sitesMerged = mergeSitesById(existingSites, incomingSites);
      const serversMerged = mergeServersById(existingServers, incomingServers);
      const incomingPresets = normalizeSearchPresets(restore[SEARCH_SITE_PRESETS_KEY], new Set(sitesMerged.sites.map((s) => s.id)));
      const mergedPresets = prunePresetsForSites(mergeSearchPresets(existingPresets, incomingPresets), sitesMerged.sites);
      restore[SITE_STORAGE_KEY] = serializeStoredSites(sitesMerged.sites);
      restore[DOWNLOADER_STORAGE_KEY] = serializeServers(serversMerged.servers);
      restore[SEARCH_SITE_PRESETS_KEY] = mergedPresets;
      await chrome.storage.local.set(restore);
      pushLog('system', 'info', `备份恢复完成：新增站点 ${sitesMerged.added}，更新凭据 ${sitesMerged.updated}（共 ${sitesMerged.sites.length}），下载器 ${serversMerged.servers.length}，分组 ${mergedPresets.length}`);
      return {
        sites: sitesMerged.sites,
        servers: serversMerged.servers,
        presets: mergedPresets,
        added: sitesMerged.added,
      };
    };

    const device = await decryptDeviceBackup(raw).catch(() => null);
    if (device) {
      return applyStorage(device.storage, device.secrets);
    }

    const isEncrypted = (() => {
      try {
        return (JSON.parse(raw) as { format?: string }).format === 'pocket-evo-encrypted-backup';
      } catch {
        return false;
      }
    })();
    if (isEncrypted && !password) {
      return { needsPassword: true };
    }
    const full = isEncrypted ? await decryptFullBackup(raw, password) : parseFullBackup(raw);
    if (full) {
      return applyStorage(full.storage);
    }
    const parsed = parseBackup(raw);
    if (!parsed) throw new Error('备份文件格式无效');
    const [existingSites, existingServers] = await Promise.all([loadSites(), loadServers()]);
    const sitesMerged = mergeSitesById(existingSites, parsed.sites);
    const serversMerged = mergeServersById(existingServers, parsed.downloaders ?? []);
    await persistSites(sitesMerged.sites);
    await saveServers(serversMerged.servers);
    pushLog('system', 'info', `旧版备份恢复完成：新增站点 ${sitesMerged.added}，更新凭据 ${sitesMerged.updated}（共 ${sitesMerged.sites.length}）`);
    return {
      sites: sitesMerged.sites,
      servers: serversMerged.servers,
      added: sitesMerged.added,
    };
  },
};

(window as unknown as {
  __EVO_ENGINE__: {
    call: (id: string, method: string, paramsJson?: string) => void;
  };
}).__EVO_ENGINE__ = {
  call(id: string, method: string, paramsJson = '{}') {
    const fn = handlers[method];
    if (!fn) {
      replyBridge(id, false, undefined, `Unknown method: ${method}`);
      return;
    }
    let params: Record<string, unknown> = {};
    try {
      params = JSON.parse(paramsJson) as Record<string, unknown>;
    } catch {
      /* ignore */
    }
    fn(params)
      .then((data) => replyBridge(id, true, data))
      .catch((err) => replyBridge(id, false, undefined, err instanceof Error ? err.message : String(err)));
  },
};

emitEvent('engineReady', { ok: true });
