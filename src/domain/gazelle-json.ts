import { torrentCompleted, torrentTimestamp } from './torrent-fields';
/**
 * Gazelle JSON API 适配层：对齐 PT-depiler 的 schemas/GazelleJSONAPI.ts 与
 * definitions/{alpharatio,redacted,dicmusic,greatposterwall,gazellegames}.ts。
 *
 * Gazelle 家族有两套完全不同的 JSON 端点，字段名大小写风格都不同：
 *  - 通用：`ajax.php?action=browse` → `{response:{results:[...]}}`，小写字段（WhatCD/Gazelle 官方）；
 *  - GGn ：`api.php?request=search&search_type=torrents` → `{response:{<groupId>: {...}}}`，PascalCase 字段。
 *
 * 认证不要求用户填任何 API Key：`ajax.php?action=index`（GGn 用 `quick_user`）会直接返回
 * 当前登录用户的 authkey / passkey，用它拼 `torrents.php?action=download&id=..&authkey=..&torrent_pass=..`。
 * 这与 Jackett 需要用户手填 passkey/authkey 的做法不同，是浏览器扩展相对服务端程序的天然优势。
 *
 * 本模块只做纯函数（URL 构造 + 响应解析），不发请求；请求与凭据缓存在 gazelle-credentials.ts。
 */

import { findPtdSite } from './pt-depiler';
import { siteOrigin, type StoredSite } from './site-store';
import { formatSize } from './size';
import { gazelleSearchProfile, type GazelleSearchProfile } from './site-read-profile';

/* ------------------------------------------------------------------ *
 * 响应类型（字段名与 PT-depiler 的接口一一对应）
 * ------------------------------------------------------------------ */

export interface GazelleJsonResponse<T> {
  status: 'success' | 'failure' | 'error';
  response: T;
  error?: string;
}

/** @refs PT-depiler sections/ajax/info.php */
export interface GazellePartTorrent {
  torrentId: number;
  fileCount: number;
  size: number;
  snatches: number;
  seeders: number;
  leechers: number;
  isFreeleech: boolean;
  isNeutralLeech: boolean;
  isPersonalFreeleech: boolean;
  canUseToken: boolean;
  hasSnatched: boolean;
  time?: string;
}

/** @refs PT-depiler sections/ajax/browse.php（分组态种子） */
export interface GazelleGroupTorrent extends GazellePartTorrent {
  editionId: number;
  artists: { id: number; name: string; aliasid: number }[];
  remastered: boolean;
  remasterYear: number;
  remasterCatalogueNumber: string;
  remasterTitle: string;
  media: string;
  encoding: string;
  format: string;
  hasLog: boolean;
  logScore: number;
  hasCue: boolean;
  scene: boolean;
  vanityHouse: boolean;
  time: string;
  // GPW 等电影型 GazelleJSONAPI 扩展字段
  fileName?: string;
  filePath?: string;
  releaseName?: string;
  resolution?: string;
  codec?: string;
  source?: string;
  container?: string;
  processing?: string;
  releaseGroup?: string;
  chineseDubbed?: boolean;
  specialSub?: boolean;
  subtitles?: string;
}

export interface GazelleBaseBrowse {
  groupId: number;
  groupName: string;
  groupSubName?: string;
  imdbId?: string;
  doubanId?: string | number;
  tags: string[];
  groupTime: string;
}

/** 分组结果：一个 group 下挂多个版本（torrents 数组） */
export interface GazelleGroupBrowse extends GazelleBaseBrowse {
  artist: string;
  cover: string;
  bookmarked: boolean;
  vanityHouse: boolean;
  groupYear: number;
  releaseType: string | null;
  maxSize: number;
  totalSnatched: number;
  totalSeeders: number;
  totalLeechers: number;
  torrents: GazelleGroupTorrent[];
}

/** 扁平结果：没有 torrents 数组，result 自身就是一粒种子 */
export interface GazelleTorrentBrowse extends GazelleBaseBrowse, GazellePartTorrent {
  category: string;
}

export interface GazelleBrowseResponse extends GazelleJsonResponse<{
  currentPage: number;
  pages: number;
  results: (GazelleGroupBrowse | GazelleTorrentBrowse)[];
}> {}

/** `ajax.php?action=index`：登录用户身份 + authkey/passkey + 基础统计 */
export interface GazelleInfoResponse extends GazelleJsonResponse<{
  username: string;
  id: number;
  authkey: string;
  passkey: string;
  notifications: { messages: number; notifications: number; newAnnouncement: boolean; newBlog: boolean; newSubscriptions: boolean };
  userstats: { uploaded: number; downloaded: number; ratio: number; requiredratio: number; class: string };
}> {}

/** `ajax.php?action=user&id=`：扩展统计 */
export interface GazelleUserResponse extends GazelleJsonResponse<{
  username: string;
  avatar: string;
  stats: { joinedDate: string; lastAccess: string; uploaded: number; downloaded: number; ratio: string; requiredRatio: number; bonusPoints: number | null; bonusPointsPerHour: number | null; bonusSeedingPointsPerHour: number | null; seedingSize: number | null };
  ranks: { uploaded: number; downloaded: number; uploads: number; requests: number; bounty: number; posts: number; artists: number; overall: number };
  personal: { class: string; paranoia: number; donor: boolean; warned: boolean; enabled: boolean; passkey: string };
  community: { posts: number; torrentComments: number | null; artistComments: number | null; collageComments: number | null; requestComments: number | null; collagesStarted: number | null; collagesContrib: number | null; requestsFilled: number | null; bountyEarned: number | null; requestsVoted: number | null; bountySpent: number | null; perfectFlacs: number | null; uploaded: number | null; groups: number | null; seeding: number | null; leeching: number | null; snatched: number | null; invited: number | null; artistsAdded: number | null };
}> {}

/** GGn `api.php?request=search`：response 是以 groupId 为键的对象，字段 PascalCase */
export interface GgnTorrent {
  ID: string;
  GroupID: string;
  CategoryID: string;
  Language: string;
  Format: string;
  Encoding: string;
  Region: string;
  Remastered: string;
  RemasterYear: string;
  RemasterTitle: string;
  Scene: string;
  ReleaseTitle: string;
  GameDOXType: string;
  Size: string;
  Time: string;
  TorrentType: string;
  Miscellaneous: string;
  FreeTorrent: string;
  IsSnatched: boolean;
  Seeders: number;
  Leechers: number;
  Snatched: number;
}

export interface GgnGroup {
  Artists: { id: number; name: string }[];
  Year: string;
  Torrents?: Record<string, GgnTorrent>;
}

export interface GgnSearchResponse extends GazelleJsonResponse<Record<string, GgnGroup>> {}

/* ------------------------------------------------------------------ *
 * 站点判定
 * ------------------------------------------------------------------ */

/** Gazelle 家族内部模式：通用 JSON / GGn 专用 JSON / HTML 抓取 / Luminance HTML */
export type GazelleMode = 'json' | 'ggn' | 'html' | 'luminance';

/** 取站点的 PTD schema：meta 优先，扫码/二维码导入没带 meta 时按域名回查目录 */
export function gazelleSchemaOf(site: StoredSite): string {
  const own = (site.meta?.schema ?? '').trim();
  if (own) return own;
  try {
    const record = findPtdSite(new URL(siteOrigin(site)).hostname);
    if (record) return record.schema;
  } catch { /* 地址异常时按无 schema 处理 */ }
  return '';
}

const GAZELLE_SCHEMAS = new Set(['Gazelle', 'GazelleJSONAPI', 'Luminance']);

/** 是否 Gazelle 家族站点 */
export function isGazelleSite(site: StoredSite): boolean {
  return GAZELLE_SCHEMAS.has(gazelleSchemaOf(site));
}

/**
 * 站点的 Gazelle 模式。
 * 注意 PTD 目录里 BrokenStones 虽标 GazelleJSONAPI，其定义实际走 torrents.php HTML；
 * 这里仍判为 json，由调用方「JSON 优先 + HTML 回退」兜住，不需要逐站特判。
 */
export function gazelleMode(site: StoredSite): GazelleMode | null {
  const schema = gazelleSchemaOf(site);
  if (schema === 'Gazelle') return 'html';
  if (schema === 'Luminance') return 'luminance';
  if (schema === 'GazelleJSONAPI') {
    return gazelleSearchProfile(site).path?.startsWith('/api.php') ? 'ggn' : 'json';
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * URL 构造
 * ------------------------------------------------------------------ */

/** 拼绝对 URL：cover 可能是相对路径、绝对路径或完整 URL */
function resolveUrl(origin: string, path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return origin + (path.startsWith('/') ? path : `/${path}`);
}

/**
 * 构造 Gazelle 搜索 URL。
 * JSON 模式走 ajax.php?action=browse；HTML/Luminance 走 torrents.php（参数按站点档案）。
 * 关键字里的点号统一换成空格——Gazelle 的 searchstr 不识别点号，
 * 用户搜 "All.Wishes.Come.True.2026" 时否则会零结果（PT-depiler / Jackett 同款处理）。
 */
export function gazelleSearchUrl(site: StoredSite, keyword: string): string | null {
  // 只按 architecture 判定为 gazelle（没带 PTD 档案）时按通用 HTML 处理，保持既有行为
  const mode: GazelleMode = gazelleMode(site) ?? 'html';
  const origin = siteOrigin(site);
  const profile = gazelleSearchProfile(site);
  const term = keyword.trim().replace(/\./g, ' ');
  if (!term) return null;

  if (mode === 'json') {
    const url = new URL(origin + '/ajax.php');
    url.searchParams.set('action', 'browse');
    for (const [key, value] of Object.entries(profile.jsonParams ?? {})) url.searchParams.set(key, value);
    url.searchParams.set('searchstr', term);
    return url.toString();
  }
  if (mode === 'ggn') {
    const url = new URL(origin + (profile.path ?? '/api.php'));
    url.searchParams.set('request', 'search');
    url.searchParams.set('search_type', 'torrents');
    url.searchParams.set('order_by', 'time');
    url.searchParams.set('order_way', 'desc');
    for (const [key, value] of Object.entries(profile.params ?? {})) url.searchParams.set(key, value);
    url.searchParams.set('searchstr', term);
    return url.toString();
  }
  const url = new URL(origin + (profile.path ?? '/torrents.php'));
  for (const [key, value] of Object.entries(profile.params ?? {})) url.searchParams.set(key, value);
  url.searchParams.set(profile.keywordParam ?? 'searchstr', term);
  return url.toString();
}

/** Gazelle HTML 搜索 URL（torrents.php）：JSON 路径失败时的回退目标。
 *  注意不能直接用 gazelleSearchUrl——对 gazelle-json 站点它返回的是 ajax.php 地址，
 *  回退时再请求一次同一个 JSON 端点毫无意义。 */
export function gazelleHtmlSearchUrl(site: StoredSite, keyword: string, bare = false): string | null {
  const origin = siteOrigin(site);
  // GGn 的档案指向 api.php（JSON 专用），HTML 回退仍走 torrents.php 常规浏览页；
  // bare 形态连站点档案参数也去掉，只留 searchstr——顶栏快速搜索框的提交方式，
  // 用于带参表单检索零结果时的兜底（AlphaRatio 这类分支行为不一的站）
  const profile: GazelleSearchProfile = bare || gazelleMode(site) === 'ggn' ? {} : gazelleSearchProfile(site);
  const term = keyword.trim().replace(/\./g, ' ');
  if (!term) return null;
  const url = new URL(origin + (profile.path ?? '/torrents.php'));
  for (const [key, value] of Object.entries(profile.params ?? {})) url.searchParams.set(key, value);
  url.searchParams.set(profile.keywordParam ?? 'searchstr', term);
  return url.toString();
}

/** `ajax.php?action=<action>`：用户信息与凭据端点 */
export function gazelleApiUrl(site: StoredSite, action: string, params: Record<string, string | number> = {}): string | null {
  const mode = gazelleMode(site);
  if (!mode) return null;
  const origin = siteOrigin(site);
  // GGn 的 quick_user 与通用 index 等价，但路径仍是 ajax.php
  const url = new URL(origin + '/ajax.php');
  url.searchParams.set('action', action);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  return url.toString();
}

/** 用户信息 URL：先 index（拿 id 与基础统计），再 user&id= 补扩展统计 */
export function gazelleUserInfoUrl(site: StoredSite, userId?: string | number | null): string | null {
  return gazelleApiUrl(site, userId ? 'user' : 'index', userId ? { id: userId } : {});
}

/**
 * 用户统计端点对。GGn 的 ajax.php 不保证有 index/user 动作，PTD 的 GazelleGames 定义走
 * `api.php?request=quick_user|user`（带 X-API-Key）；用户没填 token 时退回 ajax.php，
 * 再不行由调用方回退 user.php HTML 页面。
 */
export function gazelleStatsUrls(site: StoredSite): { base: string; ext: (userId: string | number) => string; apiKey?: string } | null {
  const origin = siteOrigin(site);
  const token = site.token?.trim();
  if (gazelleMode(site) === 'ggn' && token) {
    return {
      base: `${origin}/api.php?request=quick_user`,
      ext: (userId) => `${origin}/api.php?request=user&id=${userId}`,
      apiKey: token,
    };
  }
  const base = gazelleApiUrl(site, 'index');
  if (!base) return null;
  return { base, ext: (userId) => gazelleApiUrl(site, 'user', { id: userId }) ?? base };
}

/** 凭据端点：GGn 用 quick_user（其 index 不返回 authkey） */
export function gazelleCredentialUrl(site: StoredSite): string | null {
  const action = gazelleMode(site) === 'ggn' ? 'quick_user' : 'index';
  return gazelleApiUrl(site, action);
}

/** 结构化下载直链：带 authkey/torrent_pass，不必先打开站点页面 */
export function gazelleDownloadUrl(site: StoredSite, torrentId: string | number, authkey: string, passkey: string): string {
  const origin = siteOrigin(site);
  const url = new URL(origin + '/torrents.php');
  url.searchParams.set('action', 'download');
  url.searchParams.set('id', String(torrentId));
  url.searchParams.set('authkey', authkey);
  url.searchParams.set('torrent_pass', passkey);
  return url.toString();
}

/** 种子详情页 URL：PTD 同款同时带 groupId 与 torrentid，直接定位到具体版本 */
export function gazelleDetailUrl(site: StoredSite, groupId: string | number, torrentId: string | number): string {
  const origin = siteOrigin(site);
  const url = new URL(origin + '/torrents.php');
  url.searchParams.set('id', String(groupId));
  url.searchParams.set('torrentid', String(torrentId));
  return url.toString();
}

/* ------------------------------------------------------------------ *
 * 解析：搜索
 * ------------------------------------------------------------------ */

/** 从标签里抠 IMDb 编号（AlphaRatio 等站把 imdb 写进 tags） */
function imdbFromTags(tags: string[] | undefined): string | undefined {
  if (!tags?.length) return undefined;
  for (const tag of tags) {
    const hit = tag.match(/\b(tt\d{7,8})\b/i);
    if (hit) return hit[1]!.toLowerCase();
  }
  return undefined;
}

function num(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return undefined;
}

function str(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value == null) return '';
  return String(value);
}

/** 文本里的首个数字（兼容 "1,234" 这类带千位分隔的字符串） */
function numText(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const hit = value.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  return hit ? Number(hit[0]) : undefined;
}

/** HTML 实体还原：Gazelle 的 groupName 可能带 &amp; 之类 */
function decode(text: string): string {
  return text.replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;/g, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&nbsp;/gi, ' ');
}

/** 旗标（Freeleech / Neutral）拼进副标题，与 HTML 路径的展示保持一致 */
function promotionText(free: boolean, neutral: boolean, personalFree: boolean): string {
  if (neutral) return 'Neutral Leech';
  if (free || personalFree) return 'Freeleech';
  return '';
}

/** 版本属性拼成副标题：PTD 同款顺序 format / encoding / media + log / cue / remaster / scene */
function normalizeMovieSource(raw: string): string {
  const text = raw.trim();
  if (/^web[.-]?rip$/i.test(text)) return 'WEB-RIP';
  if (/^(?:web|web[.-]?dl)$/i.test(text)) return 'WEB-DL';
  if (/^blu-?ray$/i.test(text)) return 'BLURAY';
  return text;
}

function editionText(torrent: Partial<GazelleGroupTorrent>): string {
  const parts: string[] = [];
  // 电影型 Gazelle（如 GPW）：优先用 resolution / codec / source / container / processing
  const isMovieTorrent = !!(torrent.resolution || torrent.codec || torrent.source || torrent.container || torrent.processing);
  if (isMovieTorrent) {
    if (torrent.resolution) parts.push(str(torrent.resolution));
    if (torrent.codec) parts.push(str(torrent.codec));
    if (torrent.source) parts.push(normalizeMovieSource(str(torrent.source)));
    if (torrent.container) parts.push(str(torrent.container));
    if (torrent.processing && torrent.processing !== '---' && torrent.processing !== 'Encode') {
      parts.push(str(torrent.processing));
    }
    if (torrent.remasterTitle) {
      const rem = decode(str(torrent.remasterTitle))
        .replace(/dolby_atmos/gi, 'Dolby Atmos')
        .replace(/dolby_vision/gi, 'Dolby Vision')
        .replace(/hdr10plus/gi, 'HDR10+')
        .replace(/hdr10/gi, 'HDR10')
        .replace(/\s*\/\s*/g, ' / ');
      if (rem) parts.push(rem);
    }
    if (torrent.chineseDubbed) parts.push('国语');
    if (torrent.specialSub || (torrent.subtitles && /chinese|chi|chs|cht|中/i.test(torrent.subtitles))) {
      parts.push('中字');
    }
    if (torrent.releaseGroup) parts.push(str(torrent.releaseGroup));
    return parts.join(' / ');
  }
  if (torrent.format) parts.push(torrent.format);
  if (torrent.encoding) parts.push(torrent.encoding);
  if (torrent.media) parts.push(torrent.media);
  if (torrent.hasLog) parts.push(`Log(${num(torrent.logScore) ?? 0}%)`);
  if (torrent.hasCue) parts.push('Cue');
  if (torrent.remastered) {
    const year = num(torrent.remasterYear);
    if (year && year !== 0) parts.push(String(year));
    if (torrent.remasterTitle) parts.push(decode(torrent.remasterTitle));
  }
  if (torrent.scene) parts.push('Scene');
  return parts.join(' / ');
}

/** 组装标题：`artist - groupName [year] [releaseType]`（PTD 同款） */
function buildTitle(artist: string, groupName: string, year: unknown, releaseType: unknown): string {
  let title = (artist ? `${artist} - ` : '') + groupName;
  const y = num(year);
  if (y && y !== 0) title += ` [${y}]`;
  const type = str(releaseType).trim();
  if (type && type !== 'Unknown') title += ` [${type}]`;
  return title;
}

/** 搜索结果条目（与 site-query 的 SearchHit 对齐，避免循环依赖在此重复声明字段） */
export interface GazelleHit {
  title: string;
  groupTitle?: string;
  link: string;
  torrentId: number;
  groupId: number;
  size?: string;
  seeders?: string;
  leechers?: string;
  subtitleText?: string;
  posterUrl?: string;
  imdbId?: string;
  doubanId?: string;
  promotion?: string;
  completed?: string;
  publishedAt?: string;
  group?: string;
  resolution?: string;
  source?: string;
}

/** 解析 `ajax.php?action=browse` 响应 */
export function parseGazelleBrowse(site: StoredSite, payload: unknown): GazelleHit[] {
  const origin = siteOrigin(site);
  const doc = payload as GazelleBrowseResponse | null;
  if (!doc || doc.status !== 'success' || !doc.response) return [];
  const results = doc.response.results;
  if (!Array.isArray(results)) return [];

  const hits: GazelleHit[] = [];
  for (const group of results) {
    if (!group || typeof group !== 'object') continue;
    const base = group as GazelleBaseBrowse;
    const groupName = decode(str(base.groupName)).trim();
    const groupSubName = decode(str(base.groupSubName)).trim();
    if (!groupName) continue;
    const imdbRaw = str(base.imdbId).trim();
    const imdbId = (/^tt\d{6,9}$/i.test(imdbRaw) ? imdbRaw.toLowerCase() : undefined) ?? imdbFromTags(base.tags);
    const doubanId = base.doubanId && /^\d+$/.test(String(base.doubanId)) ? String(base.doubanId) : undefined;
    const cover = 'cover' in group ? str((group as GazelleGroupBrowse).cover) : '';
    const posterUrl = cover ? resolveUrl(origin, cover) : undefined;

    if (Array.isArray((group as GazelleGroupBrowse).torrents)) {
      const grouped = group as GazelleGroupBrowse;
      const yearNum = num(grouped.groupYear);
      const groupTitle = [groupName, yearNum ? `(${yearNum})` : '', groupSubName && groupSubName !== groupName ? groupSubName : ''].filter(Boolean).join(' ');
      for (const torrent of grouped.torrents) {
        if (!torrent || num(torrent.torrentId) == null) continue;
        const promotion = promotionText(!!torrent.isFreeleech, !!torrent.isNeutralLeech, !!torrent.isPersonalFreeleech);
        const edition = editionText(torrent);
        const fileName = decode(str(torrent.fileName || torrent.releaseName || torrent.filePath)).trim();
        const defaultTitle = buildTitle(str(grouped.artist), groupName, grouped.groupYear, grouped.releaseType);
        const title = fileName || (groupSubName && !defaultTitle.toLowerCase().includes(groupSubName.toLowerCase()) ? `${defaultTitle} ${groupSubName}` : defaultTitle);
        const rawSource = torrent.source ? normalizeMovieSource(str(torrent.source)) : undefined;
        hits.push({
          title,
          groupTitle,
          link: gazelleDetailUrl(site, grouped.groupId, torrent.torrentId),
          torrentId: torrent.torrentId,
          groupId: grouped.groupId,
          size: formatSize(num(torrent.size) ?? 0),
          seeders: String(num(torrent.seeders) ?? 0),
          leechers: String(num(torrent.leechers) ?? 0),
          completed: torrentCompleted(torrent.snatches),
          publishedAt: torrentTimestamp(
            torrent.time
              ?? (torrent as unknown as Record<string, unknown>).added
              ?? (torrent as unknown as Record<string, unknown>).created_at
              ?? (torrent as unknown as Record<string, unknown>).uploadTime
              ?? (torrent as unknown as Record<string, unknown>).uploaded_at,
          ),
          subtitleText: [edition, promotion].filter(Boolean).join(' / ') || undefined,
          posterUrl,
          imdbId,
          doubanId,
          promotion,
          group: torrent.releaseGroup ? str(torrent.releaseGroup).trim() || undefined : undefined,
          resolution: torrent.resolution ? str(torrent.resolution).toUpperCase() : undefined,
          source: rawSource,
        });
      }
      continue;
    }

    // 扁平结果：result 自身即种子
    const flat = group as GazelleTorrentBrowse;
    if (num(flat.torrentId) == null) continue;
    const promotion = promotionText(!!flat.isFreeleech, !!flat.isNeutralLeech, !!flat.isPersonalFreeleech);
    const tags = Array.isArray(flat.tags) ? flat.tags.map(str).filter(Boolean) : [];
    const subtitle = [tags.join(', '), promotion].filter(Boolean).join(' / ');
    hits.push({
      title: groupName,
      link: gazelleDetailUrl(site, flat.groupId, flat.torrentId),
      torrentId: flat.torrentId,
      groupId: flat.groupId,
      size: formatSize(num(flat.size) ?? 0),
      seeders: String(num(flat.seeders) ?? 0),
      leechers: String(num(flat.leechers) ?? 0),
      completed: torrentCompleted(flat.snatches),
      publishedAt: torrentTimestamp(
        flat.time
          ?? (flat as unknown as Record<string, unknown>).added
          ?? (flat as unknown as Record<string, unknown>).created_at
          ?? (flat as unknown as Record<string, unknown>).uploadTime
          ?? (flat as unknown as Record<string, unknown>).uploaded_at,
      ),
      subtitleText: subtitle || undefined,
      posterUrl,
      imdbId,
      promotion,
    });
  }
  return hits;
}

/** 解析 GGn `api.php?request=search` 响应（PascalCase 字段 + 以 groupId 为键的对象） */
export function parseGgnBrowse(site: StoredSite, payload: unknown): GazelleHit[] {
  const doc = payload as GgnSearchResponse | null;
  if (!doc || doc.status !== 'success' || !doc.response || typeof doc.response !== 'object') return [];

  const hits: GazelleHit[] = [];
  for (const group of Object.values(doc.response)) {
    if (!group?.Torrents) continue;
    const year = str(group.Year);
    for (const torrent of Object.values(group.Torrents)) {
      const id = num(torrent.ID);
      if (id == null) continue;
      const free = torrent.FreeTorrent === '1';
      const neutral = torrent.FreeTorrent === '2';
      const props: string[] = [];
      // GameDOX 没有年份概念，其余取 RemasterYear → group.Year
      const relYear = torrent.Miscellaneous === 'GameDOX'
        ? ''
        : (torrent.RemasterYear !== '0' && torrent.RemasterYear) || (year !== '0' && year) || '';
      const edition = torrent.Miscellaneous === 'GameDOX' ? torrent.GameDOXType : torrent.RemasterTitle;
      // '-' 是 Gazelle 表示「不适用」的占位符，拼进副标题只是噪声，过滤掉
      for (const prop of [relYear, edition, torrent.Language, torrent.Region, torrent.Format, torrent.Encoding, torrent.Miscellaneous]) {
        if (prop && prop !== '-') props.push(str(prop));
      }
      if (parseInt(torrent.Scene, 10)) props.push('Scene');
      // GGn 一个平台对应一个 Artist，平台信息对筛选有用，放在副标题最前
      const platform = group.Artists?.length ? str(group.Artists[0]!.name) : '';
      if (platform) props.unshift(platform);
      const promotion = promotionText(free, neutral, false);
      if (promotion) props.push(promotion);
      hits.push({
        title: decode(str(torrent.ReleaseTitle)).trim(),
        link: gazelleDetailUrl(site, str(torrent.GroupID), id),
        torrentId: id,
        groupId: num(torrent.GroupID) ?? 0,
        size: formatSize(parseInt(torrent.Size, 10) || 0),
        seeders: String(num(torrent.Seeders) ?? 0),
        leechers: String(num(torrent.Leechers) ?? 0),
        completed: torrentCompleted(torrent.Snatched),
        publishedAt: torrentTimestamp(torrent.Time),
        subtitleText: props.join(' / ') || undefined,
        promotion,
      });
    }
  }
  return hits;
}

/* ------------------------------------------------------------------ *
 * 解析：用户信息与凭据
 * ------------------------------------------------------------------ */

export interface GazelleIdentity {
  userId: string;
  username?: string;
  authkey: string;
  passkey: string;
}

/** `action=index` / `quick_user` → 登录身份与下载凭据；未登录或结构不符返回 null */
export function parseGazelleInfo(payload: unknown): GazelleIdentity | null {
  const doc = payload as GazelleInfoResponse | null;
  const response = doc?.response;
  if (!doc || doc.status !== 'success' || !response) return null;
  const authkey = str(response.authkey);
  const passkey = str(response.passkey);
  const userId = num(response.id);
  if (!authkey || !passkey || userId == null) return null;
  return { userId: String(userId), username: str(response.username) || undefined, authkey, passkey };
}

export interface GazelleStats {
  userId?: string;
  username?: string;
  uploaded?: string;
  downloaded?: string;
  ratio?: string;
  level?: string;
  bonus?: string;
  bonusPerHour?: string;
  invites?: string;
  seedingCount?: number;
  seedingVolume?: string;
}

/**
 * 统计值取值：站点风格不统一——有的返回字节数（1073741824），有的直接给「1.23 TB」，
 * 也有带千位分隔的字符串。三种都认，避免把已格式化的体积当解析失败丢掉。
 */
export function gazelleSizeValue(value: unknown): string | undefined {
  const bytes = num(typeof value === 'string' ? value.replace(/,/g, '') : value);
  if (bytes != null) return formatSize(bytes);
  const text = str(value).trim();
  return /^[\d.]+ ?[ZEPTGMK]i?B$/i.test(text) ? text.replace(/\s+/g, ' ') : undefined;
}

/** `action=index` 的 userstats → 站点统计。userstats 缺失时仍返回身份（userId/username），
 *  供调用方回退 user.php HTML 页面取数 */
export function parseGazelleIndexStats(payload: unknown): GazelleStats | null {
  const doc = payload as GazelleInfoResponse | null;
  const response = doc?.response;
  if (!doc || doc.status !== 'success' || !response) return null;
  const stats = response.userstats;
  const rawUp = num(stats?.uploaded);
  const rawDown = num(stats?.downloaded);
  const uploaded = gazelleSizeValue(stats?.uploaded);
  const downloaded = gazelleSizeValue(stats?.downloaded);
  let ratio = str(stats?.ratio).trim();
  const parsedRatio = Number(ratio);
  if (rawUp != null && rawDown != null && rawDown > 0) {
    ratio = (rawUp / rawDown).toFixed(2);
  } else if (Number.isFinite(parsedRatio) && parsedRatio < 0) {
    ratio = '∞';
  }
  const userId = num(response.id) != null ? String(response.id) : undefined;
  if (uploaded == null && downloaded == null && !ratio && !userId) return null;
  return {
    userId,
    username: str(response.username) || undefined,
    uploaded,
    downloaded,
    ratio: ratio || undefined,
    level: str(stats?.class) || undefined,
  };
}

/** `action=user&id=` → 扩展统计（做种数/邀请/魔力/做种体积） */
export function parseGazelleUserStats(payload: unknown): GazelleStats | null {
  const doc = payload as GazelleUserResponse | null;
  const response = doc?.response;
  if (!doc || doc.status !== 'success' || !response) return null;
  const community = response.community ?? {};
  const stats = response.stats ?? {};
  const personal = response.personal ?? {};
  const bonus = num(stats.bonusPoints) ?? numText(stats.bonusPoints)
    ?? num((response as { stats?: { gold?: number } }).stats?.gold)
    ?? numText((response as { stats?: { gold?: unknown } }).stats?.gold);
  const perHour = num(stats.bonusPointsPerHour) ?? num(stats.bonusSeedingPointsPerHour)
    ?? num((response as { community?: { hourlyGold?: number } }).community?.hourlyGold);
  const seedingSize = gazelleSizeValue(stats.seedingSize)
    ?? gazelleSizeValue((response as { community?: { seedSize?: unknown } }).community?.seedSize);
  const hasAny = num(community.seeding) != null || num(community.invited) != null || bonus != null;
  if (!hasAny) return null;
  return {
    seedingCount: num(community.seeding) ?? undefined,
    invites: num(community.invited) != null ? String(community.invited) : undefined,
    bonus: bonus != null ? String(bonus) : undefined,
    bonusPerHour: perHour != null ? String(perHour) : undefined,
    seedingVolume: seedingSize,
    level: str(personal.class) || undefined,
    username: str(response.username) || undefined,
  };
}

/** 响应是否为「未登录/失败」：Gazelle 的 JSON 失败带 error 字段，HTML 站点则整页重定向到登录页 */
export function gazelleJsonError(payload: unknown): string | null {
  const doc = payload as GazelleJsonResponse<unknown> | null;
  if (!doc || typeof doc !== 'object') return null;
  if (doc.status === 'success') return null;
  const error = str(doc.error).trim();
  if (error) return error;
  if (doc.status === 'failure') return '站点返回失败（可能未登录或权限不足）';
  return null;
}
