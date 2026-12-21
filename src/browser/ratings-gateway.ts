/**
 * 外部影评聚合站评分网关：烂番茄 / Metacritic / Letterboxd 三家并行抓取。
 * 三家页面在扩展窗口里直连会被 CORS / 地区限制挡下，统一走 background 的
 * pocket-evo-page 页面代理（background fetch 命中 host_permissions）。
 * 策略对齐豆瓣 / TMDB / IMDb 网关：请求间隔 300ms（三家共用一道闸门串行发）、
 * 失败重试一次、单源 12s 超时、缓存 30 天（负结果也缓存，避免同一影片每次
 * 水合都重复请求）。三家共用同一把缓存键，一次读一次写，不为单家重复读写。
 */

import {
  letterboxdUrls,
  metacriticUrls,
  parseLetterboxdPage,
  parseMetacriticPage,
  parseRottenTomatoesPage,
  rottenTomatoesUrl,
  type ExternalRatings,
  type LbxScores,
  type MtcScores,
  type RtScores,
} from '../domain/ratings';

const CACHE_KEY = 'pocketEvo.ratings.v2';
const CACHE_TTL = 30 * 24 * 60 * 60 * 1000;
const REQUEST_INTERVAL = 300;
const RETRY_DELAY = 1200;
/** 单源超时：Metacritic 连接偶尔挂住，超时后走重试，别把水合流程堵死 */
const PAGE_TIMEOUT = 12000;

export interface RatingsQuery {
  /** 期望片名：优先 OMDb 归一后的英文片名，回落发布名解析 */
  title: string;
  year?: number;
  mediaType?: 'movie' | 'tv';
}

/** 请求闸门：保证任意两次页面请求间隔不低于 REQUEST_INTERVAL（三家共用） */
let nextSlot = 0;
async function waitSlot(): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, nextSlot);
  nextSlot = slot + REQUEST_INTERVAL;
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
}

/** 缓存条目：value 为 null 即负结果（抓过但没分），同样缓存避免反复请求 */
async function readEntries(): Promise<Record<string, unknown>> {
  const stored = await chrome.storage.local.get(CACHE_KEY);
  const file = stored[CACHE_KEY] as { entries?: Record<string, { value: unknown; at: number }> } | undefined;
  const now = Date.now();
  const entries: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(file?.entries ?? {})) {
    if (now - entry.at <= CACHE_TTL) entries[key] = entry.value;
  }
  return entries;
}

/** 一次写回一批源的结果（顺带清掉过期条目） */
async function writeEntries(values: Record<string, unknown>): Promise<void> {
  const stored = await chrome.storage.local.get(CACHE_KEY);
  const file = stored[CACHE_KEY] as { entries?: Record<string, { value: unknown; at: number }> } | undefined;
  const now = Date.now();
  const entries: Record<string, { value: unknown; at: number }> = {};
  for (const [key, entry] of Object.entries(file?.entries ?? {})) {
    if (now - entry.at <= CACHE_TTL) entries[key] = entry;
  }
  for (const [key, value] of Object.entries(values)) entries[key] = { value, at: now };
  await chrome.storage.local.set({ [CACHE_KEY]: { entries } });
}

interface PageResponse {
  ok?: boolean;
  status?: number;
  url?: string;
  html?: string;
}

/** 抓一个页面：走 background 代理，带一次重试与超时；最终失败返回 null */
async function fetchPage(url: string, attempt = 0): Promise<{ html: string; url: string } | null> {
  await waitSlot();
  try {
    const response = await Promise.race([
      chrome.runtime.sendMessage({ type: 'pocket-evo-page', url }) as Promise<PageResponse>,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('页面请求超时')), PAGE_TIMEOUT)),
    ]);
    if (!response || !response.ok || typeof response.html !== 'string') return null;
    return { html: response.html, url: response.url || url };
  } catch {
    if (attempt >= 1) return null;
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY));
    return fetchPage(url, attempt + 1);
  }
}

/** 依次尝试候选地址，第一个能解析出评分的即用（跟随重定向后的规范地址） */
async function fetchFirstValid<T>(
  urls: string[],
  parse: (html: string) => Omit<T, 'url'> | null,
): Promise<T | null> {
  for (const url of urls) {
    const page = await fetchPage(url);
    if (!page) continue;
    const parsed = parse(page.html);
    if (parsed) return { ...parsed, url: page.url } as T;
  }
  return null;
}

async function fetchRottenTomatoes(query: RatingsQuery): Promise<RtScores | null> {
  return fetchFirstValid<RtScores>(
    [rottenTomatoesUrl(query.title, query.mediaType)],
    (html) => parseRottenTomatoesPage(html, query),
  );
}

async function fetchMetacritic(query: RatingsQuery): Promise<MtcScores | null> {
  // 候选 [无年份, 带年份]：重名片（dune-2021）第一个候选会落到 404，换带年份的再试
  return fetchFirstValid<MtcScores>(
    metacriticUrls(query.title, query.mediaType, query.year),
    (html) => parseMetacriticPage(html, query),
  );
}

async function fetchLetterboxd(query: RatingsQuery): Promise<LbxScores | null> {
  return fetchFirstValid<LbxScores>(
    letterboxdUrls(query.title, query.year),
    (html) => parseLetterboxdPage(html, query),
  );
}

/**
 * 查询三家外部影评分（烂番茄 / Metacritic / Letterboxd）；三家并行，单家失败不影响其余。
 * 片名应传 OMDb 归一后的英文片名（slug 更准）；Letterboxd 只有电影条目，剧集跳过。
 * 全部失败返回 null（不抛出），单源负结果同样缓存。
 */
export async function fetchExternalRatings(query: RatingsQuery): Promise<ExternalRatings | null> {
  const title = query.title.trim();
  if (!title) return null;
  const normalized: RatingsQuery = { ...query, title };
  const keyOf = (source: string): string =>
    `${source}:${title.toLowerCase()}|${query.year ?? ''}|${query.mediaType ?? ''}`;
  const keys = { rt: keyOf('rt'), mtc: keyOf('mtc'), lbx: keyOf('lbx') };
  const wantLbx = normalized.mediaType !== 'tv';

  const cached = await readEntries();
  // 缓存命中（含负结果）直接用，未命中才发请求；三家并行，共用请求闸门
  const [rt, mtc, lbx] = await Promise.all([
    keys.rt in cached ? (cached[keys.rt] as RtScores | null) : fetchRottenTomatoes(normalized),
    keys.mtc in cached ? (cached[keys.mtc] as MtcScores | null) : fetchMetacritic(normalized),
    !wantLbx ? null : keys.lbx in cached ? (cached[keys.lbx] as LbxScores | null) : fetchLetterboxd(normalized),
  ]);
  const updates: Record<string, unknown> = { [keys.rt]: rt, [keys.mtc]: mtc };
  if (wantLbx) updates[keys.lbx] = lbx;
  await writeEntries(updates);

  if (!rt && !mtc && !lbx) return null;
  return { ...(rt ? { rt } : {}), ...(mtc ? { mtc } : {}), ...(lbx ? { lbx } : {}) };
}
