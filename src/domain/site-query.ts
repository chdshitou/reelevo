import { torrentCompleted } from './torrent-fields';
import type { MediaInfo } from './media-info';
import { torrentPublishedAt } from './torrent-published';
import type { MediaFacts } from './media-facts';
/**
 * 多站聚合搜索 + 用户信息抓取/解析领域层。
 *
 * 说明：解析规则按主流架构（NexusPHP / Unit3D / Gazelle）做通用启发式，
 * 各站模板差异较大，需在真机用真实页面样本调校；此处保证结构与可测性。
 *
 * 已按真实登录页面（~/Desktop/page 样本 + test/fixtures）逐站校准的点：
 * - HDChina：搜索表 table.torrent_list，表头 th 带 img title（大小/种子数/下载数），
 *   数据列用 td class（t_size/t_torrents/t_leech）；标题嵌在 table.tbname 嵌套表里；
 *   行内有上传者 userdetails 链接，取行统计时必须排除（torrentHrefId）。
 * - 用户信息兜底限定在顶栏作用域（#info_block / .userinfo / 「欢迎」起 800 字符），
 *   否则整页正则会抓到做种积分、流量排名、脚本里的 ratio（parseInfoBar / infoBarScopeText）。
 */

import type { ExternalRatings } from './ratings';
import type { ArchitectureId } from './types';
import { siteOrigin, type SiteStats, type StoredSite } from './site-store';
import type { HttpExecutor, HttpResponse } from './downloaders';
import { siteReadProfile } from './site-read-profile';
import { fetchWithCookie } from './site-fetch';
import { formatSize, parseSize } from './size';
import { piggoApiPost, piggoApiUrl } from './piggo-api';
import { hdareaApiRequest, hdareaApiUrl, hdaAreaPayloadData } from './hdarea-api';
import {
  DEFAULT_MIN_INTERVAL_MS,
  SiteGuardError,
  matchTier1Rule,
  siteGuardKey,
  tier1MissingApiMessage,
  withSiteGuard,
} from './site-guard';
import { filelistApiSearch, isFileListSite, unit3dApiSearch } from './tier2-api';
import { btnApiSearch, btnApiUserInfo, hdbApiSearch, ptpApiSearch } from './tier1-api';

export { formatSize, parseSize };
import {
  gazelleHtmlSearchUrl,
  gazelleJsonError,
  gazelleMode,
  gazelleSearchUrl,
  gazelleStatsUrls,
  gazelleUserInfoUrl,
  parseGazelleBrowse,
  parseGazelleIndexStats,
  parseGazelleUserStats,
  parseGgnBrowse,
  type GazelleHit,
  type GazelleStats,
} from './gazelle-json';
import { fetchGazelleCommunitySeeding, gazelleSelfUserId, parseGazelleUserPage } from './gazelle-html';
import { isTorrentleechSite, parseTorrentleechSearch, torrentleechPayloadLooksWrong, torrentleechSearchUrl } from './torrentleech-json';
import type { CastMember } from './douban';
import {
  discoverSelfId,
  extendedApiHeaders,
  extendedBeyondhdProfileUrl,
  extendedFamilyOf,
  extendedSearchUrl,
  extendedSeedingApiUrl,
  extendedSeedingUrl,
  extendedTorrentLink,
  extendedUserApiUrl,
  extendedUserInfoUrl,
  isPublicIndexer,
  parseExtendedJsonSearch,
  parseTorrentRows,
  parseLabeledStats,
  parseBeyondhdBonusPage,
  parseBeyondhdHomeUser,
  parseBeyondhdProfileUser,
  parseAudiencesTopBar,
  parseMTeamPeerStats,
  parseMTeamProfile,
  parseSiteTopBar,
  parseSunnyptProfile,
  parsePiggoUserInfo,
  parsePiggoSeeding,
  parseTnodeUserInfo,
  parseUnit3dRatioBar,
  parseUnit3dSeeding,
  parseUnit3dUserJson,
  ptdSearchPath,
  requiresApiToken,
  sunnyptApiHeaders,
  tnodeCsrfToken,
  tnodeTags,
  extendedPromotionLabel,
  type ExtendedHit,
  type LabeledStats,
} from './site-adapters';
import { hitMatchesQuery, parseSearchQuery } from './search-match';
import { extractPtpPageData, type PtpPageData } from './gazelle-pagedata';
import { parseBibliotikProfile, parseCinemageddonProfile, parsePtdAccountHome, ptdAccountHome, ptdAccountSelf, ptdAccountSite, ptdAccountUserUrl } from './ptd-account';

export { fetchWithCookie };

/** 带 Cookie + User-Agent + 同站 Referer 发一次请求；POST 时带 JSON body（站点 WAF 常校验来源页） */
function siteRequest(site: StoredSite, url: string, http: HttpExecutor, headers: Record<string, string>, method: 'GET' | 'POST' = 'GET', body?: string): Promise<HttpResponse> {
  const final: Record<string, string> = { ...headers };
  if (site.cookie) final.Cookie = site.cookie;
  if (site.userAgent) final['User-Agent'] = site.userAgent;
  if (!final.Referer) {
    try { final.Referer = `${new URL(url).origin}/`; } catch { /* 相对 URL 等异常场景不补 */ }
  }
  return http(url, { method, credentials: 'include', headers: final, body });
}

import { searchDownloadLinks } from './search-download';

export interface SearchHit extends MediaFacts {
  /** 整剧卡片的第一季资料，独立于当前种子的分季资料。 */
  seriesInfo?: MediaInfo;
  seriesInfoChecked?: boolean;
  siteId: string;
  siteName: string;
  title: string;
  link: string;
  downloadUrl?: string;
  /** 影片组标题（Gazelle 组行 / GPW MovieInfo）：音乐站的「艺人 - 专辑」、
   *  软件站的软件名、电影站的片名。资源行只带发布名（格式串 / 版本号），
   *  组标题是卡片主标题与关键字复核的共同来源 */
  groupTitle?: string;
  size?: string;
  seeders?: string;
  leechers?: string;
  /** 站点给出的完成/ snatched 数（KaraGarga 的 Got 列、HDBits 的 Snatched） */
  completed?: string;
  publishedAt?: string;
  official?: boolean;
  promotionEndsAt?: string;
  resolution?: string;
  group?: string;
  /** 字幕类别（中文字幕 / 中英字幕 / 特效字幕 …），用于筛选与标签 */
  subtitle?: string;
  /** 从结果行提取的副标题原文 */
  subtitleText?: string;
  source?: string;
  /** 网站海报（按卡片布局调节尺寸使用，不用 TMDB 海报替换） */
  posterUrl?: string;
  /** TMDB 横版背景图，用于搜索完成后的插件主界面背景 */
  backdropUrl?: string;
  /** 海报加载失败时的备用地址（豆瓣海报） */
  posterFallbackUrl?: string;
  imdbId?: string;
  /** IMDb 评分与票数（站点详情页优先，OMDb 检索兜底；格式如 6.8 / 141,895） */
  imdbRating?: string;
  imdbVotes?: string;
  /** 站点详情页是否已抓过一次（含失败）：缺评分时据此决定是否补抓，
   *  同时避免重开面板后对同一影片反复抓详情页 */
  detailChecked?: boolean;
  /** 是否已试过 OMDb 补 IMDb 评分（含失败）：避免同一影片每次水合都重复请求 */
  imdbChecked?: boolean;
  /** 烂番茄 / Metacritic / Letterboxd 三家外部评分（水合补齐，见 domain/ratings.ts） */
  externalRatings?: ExternalRatings;
  /** 是否已试过抓外部影评站评分（含失败）：避免同一影片每次水合都重复请求 */
  externalChecked?: boolean;
  /** 站点给出的促销旗标（2xUp / Free / 50% / 完结…），朱雀、BeyondHD、SunnyPT 才有 */
  promotion?: string;
  doubanId?: string;
  /** 豆瓣评分与票数（站点详情页优先，豆瓣接口兜底） */
  doubanRating?: string;
  doubanVotes?: string;
  /** 归一后的中文片名 */
  titleZh?: string;
  titleSource?: 'douban' | 'tmdb' | 'site';
  tmdbUrl?: string;
  /** 原片名（豆瓣 original_title > TMDB original_title > 站点副标题英文段），
   *  卡片里放在中文片名下方，参考 GPW 详情页的 MovieInfo-subTitle */
  titleOriginal?: string;
  titleEnglish?: string;
  /** 拼装后的中文副标题：片名 + 季集 + 年份 */
  subtitleZh?: string;
  year?: string;
  mediaType?: 'movie' | 'tv';
  season?: number;
  episode?: number;
  episodeCount?: number;
  /** 影片类别（豆瓣 > TMDB > 网站优先级合并结果） */
  genres?: string;
  genresSource?: 'douban' | 'tmdb' | 'site';
  /** 影片简介（网站中文 > 豆瓣 > TMDB > 网站原始） */
  overview?: string;
  overviewSource?: 'site' | 'douban' | 'tmdb';
  /** 主要演员（豆瓣 casts：照片 + 中英文名 + 角色），供卡片里的演员行展示 */
  casts?: CastMember[];
}

export interface Facets {
  resolution?: string;
  group?: string;
  subtitle?: string;
  source?: string;
}

export interface UserStats {
  userId: string | null;
  username?: string;
  uploaded?: string;
  downloaded?: string;
  ratio?: string;
  bonus?: string;
  level?: string;
  invites?: string;
  /** 做种体积（个别站点在 userdetails 有「做种大小」行，如 PTerClub） */
  seedingSize?: string;
  /** 做种数（Gazelle 社区盒「Seeding: 42」/ Luminance 顶栏 nav_seeding_r） */
  seedingCount?: number;
  /** 上传种子数 / 完成数（HDBits 的 heading 行、BeyondHD 资料页方块） */
  uploads?: number;
  snatches?: number;
  /** 每小时魔力（HDBits「Bonus per hour」、BeyondHD /bp） */
  bonusPerHour?: string;
  /** 加入时间（JSON 用户接口直接给时间戳或日期串） */
  joinTime?: string;
}

/** 种子站家族：优先用 PT-depiler 的 schema（更权威），缺失时回退到导入判定的 architecture。
 *  用于给通用 URL 构造与详情链接识别分流（启发式，按主流模板）。
 *  private/mtorrent/beyondhd/exoticaz/sunnypt/tnode/public 来自 site-adapters 的扩展层。 */
type TrackerFamily = 'nexusphp' | 'unit3d' | 'gazelle' | 'gazelle-json' | 'browsephp' | 'tbsource' | 'xbtit'
  | 'private' | 'mtorrent' | 'beyondhd' | 'exoticaz' | 'sunnypt' | 'tnode' | 'piggo' | 'hdarea' | 'public' | 'torrentleech';

export function trackerFamily(site: StoredSite): TrackerFamily | null {
  if (isKeepfrds(site)) return 'nexusphp';
  if (extendedFamilyOf(site) === 'hdarea') return 'hdarea';
  if (site.architecture === 'piggo' && extendedFamilyOf(site) === 'piggo') return 'piggo';
  // TorrentLeech 优先按主机名判定：它的 PTD schema 是 AbstractPrivateSite（与 KaraGarga
  // 等同族），但全站 SPA + 专用 JSON 端点，必须走 torrentleech 家族而不是 private
  if (isTorrentleechSite(site)) return 'torrentleech';
  const schema = (site.meta?.schema ?? '').toLowerCase();
  switch (schema) {
    case 'nexusphp': return 'nexusphp';
    case 'unit3d': return 'unit3d';
    case 'gazelle':
    case 'luminance': return 'gazelle';
    case 'gazellejsonapi': return 'gazelle-json';
    case 'filelist':
    case 'cinemageddon': return 'browsephp';
    case 'tbsource': return 'tbsource';
    case 'xbtit': return 'xbtit';
    case 'abstractprivatesite':
    case 'privatesite':
    case 'discuz': return 'private';
    case 'mtorrent': return 'mtorrent';
    case 'f3nix': return 'beyondhd';
    case 'avistaznetwork': return 'exoticaz';
    case 'sunnypt': return 'sunnypt';
    case 'tnode': return 'tnode';
    default: break;
  }
  switch (site.architecture) {
    case 'nexusphp': return 'nexusphp';
    case 'piggo': return 'piggo';
    case 'unit3d': return 'unit3d';
    case 'gazelle': return 'gazelle';
    case 'filelist':
    case 'cinemageddon': return 'browsephp';
    case 'btitracker': return 'xbtit';
    default: break;
  }
  // meta 缺失（扫码/二维码导入未带 PTD 档案）时，按域名回查目录补判 Gazelle 变体
  const gazelle = gazelleMode(site);
  if (gazelle === 'json' || gazelle === 'ggn') return 'gazelle-json';
  if (gazelle === 'html' || gazelle === 'luminance') return 'gazelle';
  // 再按域名回查 PTD 目录，补判扩展架构（Unit3D / XBTIT / mTorrent / F3NIX / 私站 …）
  // FileList 的 schema 走 browsephp 家族（NexusPHP 血统，用户页/做种页同构），这里归一
  const extended = extendedFamilyOf(site);
  return extended === 'filelist' ? 'browsephp' : extended;
}

function isKeepfrds(site: StoredSite): boolean {
  return /(?:^|\.)keepfrds\.com$/.test(new URL(siteOrigin(site)).hostname);
}

export function unsupportedQueryReason(site: StoredSite): string {
  const schema = site.meta?.schema || site.architecture;
  return `尚未接入 ${schema} 的统计读取与聚合搜索适配器；站点目录和扫码导入规则不包含这些功能的请求、认证与解析实现`;
}

function pageAccessError(html: string): string | null {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (doc.querySelector('form input[type="password"]')) return '返回登录页，请先登录站点并更新登录凭据';
  const title = doc.title.trim();
  const pageText = doc.body.textContent ?? '';
  const titleChallenge = /^(?:just a moment|checking your browser|verify you are human|attention required!?|人机验证|安全验证|访问验证)/i.test(title);
  const cloudflareChallenge = !!doc.querySelector(
    '#challenge-running, #challenge-stage, #challenge-form, #cf-challenge-running, .cf-browser-verification, form[action*="/cdn-cgi/challenge-platform/"]',
  ) || (/cloudflare/i.test(`${title}\n${pageText}`) && /(?:verify you are human|checking your browser|performing security verification)/i.test(pageText));
  if (titleChallenge || cloudflareChallenge) {
    if (cloudflareChallenge || /cloudflare/i.test(title)) {
      return '站点的 Cloudflare 人机验证拦截了自动搜索。请在 Safari 中打开站点并手动完成验证，再重试；插件不能自动完成或绕过验证。';
    }
    return /雷池|人机验证|安全验证|访问验证/i.test(title)
      ? '站点返回人机验证页面，请先在浏览器中完成验证后重试'
      : '站点返回浏览器安全验证页面，请先在浏览器中完成验证后重试';
  }
  // HDChina 的未登录/拦截页（标题 + 正文双重兜底）
  if (/阻断页面/.test(doc.title) || /该网站暂时无法进行访问/.test(html)) {
    return '站点返回阻断页面（未登录或访问被限制），请先在浏览器登录该站';
  }
  return null;
}

/** 构造搜索 URL */
export function searchUrl(site: StoredSite, keyword: string): string | null {
  const origin = siteOrigin(site);
  const q = encodeURIComponent(keyword);
  switch (trackerFamily(site)) {
    case 'nexusphp': return `${origin}${siteReadProfile(site).searchPath ?? '/torrents.php'}?search=${q}${isKeepfrds(site) ? '&notnewword=1&search_area=0&search_mode=0&incldead=1&spstate=0&inclbookmarked=0&option-torrents=0' : ''}`;
    // Unit3D 的检索参数是 name，不是 search：Blutopia / AsianCinema 顶栏快速搜索的
    // 回车跳转就是 `/torrents?name=${encodeURIComponent(text)}`（页面内联 JS 实证）。
    // 旧版 Unit3D 用 search，两个都带上——只读其中一个的版本会忽略另一个，不会串条件
    case 'unit3d': return `${origin}/torrents?name=${q}&search=${q}`;
    case 'gazelle':
    case 'gazelle-json': return gazelleSearchUrl(site, keyword);
    case 'browsephp': return `${origin}/browse.php?search=${q}`;
    case 'tbsource': return `${origin}/browse.php?search_field=${q}&c=M`;
    // XBTIT 各站检索路径不同（HD-Space 是 /index.php，HD-Torrents 是 /torrents.php）：
    // 优先用 PTD 目录声明；/index.php 是站点首页，必须补 page=torrents 才是种子列表
    case 'xbtit': {
      const path = ptdSearchPath(site, ['XBTIT']).path;
      if (!path || /^\/index\.php$/i.test(path)) return `${origin}/index.php?page=torrents&search=${q}`;
      return `${origin}${path}${path.includes('?') ? '&' : '?'}search=${q}`;
    }
    // TorrentLeech：SPA 站，检索 URL 即前端 XHR 的 JSON 端点（关键字在路径尾）
    case 'torrentleech': return torrentleechSearchUrl(site, keyword);
    case 'piggo': return piggoApiUrl(site, 'torrents');
    case 'hdarea': return extendedSearchUrl(site, keyword)?.url ?? null;
    // 扩展架构（私站 / mTorrent / F3NIX / Avistaz / Sunny / TNode / 公开索引站）：
    // 路径与关键字参数全部来自 PTD 站点目录，见 site-adapters.extendedSearchUrl
    default: return extendedSearchUrl(site, keyword)?.url ?? null;
  }
}

/** 需要 POST JSON 的搜索请求（mTorrent / F3NIX）：GET 形态只作为 HTML 回退 */
/**
 * 朱雀的 x-csrf-token 缓存：令牌只在 /api/plugins/ptppUserInfo 的响应里给（PTD zhuque.ts），
 * 抓一次就够用于本次会话的后续 /api/* 请求，没必要每个请求都先打一轮用户信息接口。
 */
const tnodeCsrfCache = new Map<string, string>();

export function jsonSearchRequest(site: StoredSite, keyword: string): { url: string; body: Record<string, unknown> } | null {
  if (trackerFamily(site) === 'piggo') {
    const query = new URLSearchParams({ q: keyword.trim(), page: '1', per_page: '50' });
    return { url: piggoApiUrl(site, `torrents?${query.toString()}`), body: {} };
  }
  const target = extendedSearchUrl(site, keyword);
  return target?.jsonPost ? { url: target.url, body: target.jsonPost.body } : null;
}

/** 构造用户资料 URL（NexusPHP 需要 uid，可显式传入发现到的 userId） */
export function userInfoUrl(site: StoredSite, userId?: string | null): string | null {
  const origin = siteOrigin(site);
  const uid = userId ?? (site.passkey && /^\d+$/.test(site.passkey) ? site.passkey : null);
  switch (trackerFamily(site)) {
    case 'nexusphp':
    case 'browsephp':
    case 'tbsource':
      return uid ? `${origin}/userdetails.php?id=${uid}` : `${origin}/userdetails.php`;
    case 'gazelle-json': return gazelleUserInfoUrl(site, userId);
    case 'gazelle': return `${origin}/user.php${userId ? `?id=${userId}` : ''}`;
    case 'xbtit': return `${origin}/index.php?page=userdetails&id=${userId ?? ''}`;
    // Unit3D 的用户页是 /users/<用户名>（复数），用户名只能从首页顶栏自链接发现；
    // 把站点名当用户名是明确的错（/users/<站点名> 会 404 或跳到别人的页面）
    case 'unit3d': return userId ? `${origin}/users/${encodeURIComponent(String(userId))}` : `${origin}/`;
    // 扩展架构：私站 / mTorrent / F3NIX / Avistaz / Sunny / TNode 各有自己的用户页路径
    default: return extendedUserInfoUrl(site, userId);
  }
}

function absolute(href: string, origin: string): string {
  try { return new URL(href, origin).toString(); } catch { return href; }
}

function firstMatch(text: string, patterns: RegExp[]): string | undefined {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) return match[1].trim();
  }
  return undefined;
}

const SIZE_RE = /[\d.]+\s*[KMGT]?i?B/i;
/** 兜底用的严格体积样式：必须带 K/M/G/T 单位，避免把标题里的 "2026 B" 当体积 */
const STRICT_SIZE_RE = /[\d.,]+\s*[KMGT]i?B(?![A-Za-z])/i;

/** 仅匹配真正的视频分辨率（不含 DV / DoVi / HDR 等动态范围标识，避免被误归类为独立分辨率筛选） */
const RESOLUTION_RE = /(?<![A-Za-z0-9])(4320p|2160p|1080p|1080i|720p|576p|480p|8K|4K|UHD)(?![A-Za-z0-9])/i;
const SOURCE_RE = /\b(DVD(?:-?R(?:ip)?|-?Scr)?|WEB[.-]?DL|WEB[.-]?Rip|Blu-?Ray|BDRip|BRRip|HDTV|REMUX|HDRip|WEB(?=[.\s/_-]|$))/i;

/** 归一化分辨率：过滤 DV / DoVi / HDR / Other 等非分辨率标记，将 4K / UHD 统一并入 2160P */
export function normalizeResolution(raw?: string): string | undefined {
  if (!raw) return undefined;
  const match = raw.trim().match(RESOLUTION_RE);
  if (!match) return undefined;
  const value = match[1]!.toUpperCase();
  if (value === 'UHD' || value === '4K') return '2160P';
  if (value === '1080I') return '1080i';
  return value;
}

/** 归一化资源来源：WEB / WEBDL → WEB-DL；WEBRIP / WEB-RIP → WEB-RIP；Blu-Ray → BLURAY；DVD* → DVD */
export function normalizeSource(raw: string): string {
  const value = raw.trim().toUpperCase();
  if (value.startsWith('DVD')) return 'DVD';
  if (/^BLU-?RAY$/.test(value)) return 'BLURAY';
  if (/^WEB[.-]?RIP$/.test(value)) return 'WEB-RIP';
  if (/^(?:WEB|WEB[.-]?DL)$/.test(value)) return 'WEB-DL';
  return value;
}
/** 具体字幕类别识别（字幕筛选用） */
export function detectSubtitle(text: string): string | undefined {
  if (!text) return undefined;
  if (/特效/.test(text)) return '特效字幕';
  if (/中英|中英文|双语|简英|繁英|国英|CHS\s*[&+＋/]\s*CHT|CHT\s*[&+＋/]\s*CHS/i.test(text)) return '中英字幕';
  if (/中文字幕|简体中|简体|中字|CHS|国粤|国语中|普通话/i.test(text)) return '中文字幕';
  if (/繁体中|繁体|繁體|CHT/i.test(text)) return '繁体中字';
  if (/粤语/.test(text)) return '粤语字幕';
  // \bSubs\b 是 Gazelle 格式串（「720p / WEB / H264 / Subs / MKV」）里字幕的缩写
  if (/内封|内嵌|外挂|字幕组|字幕|subtitle|\bsubs\b/i.test(text)) return '有字幕';
  return undefined;
}
const GROUP_RE = /-([A-Za-z0-9]{2,20})(?:\.[a-z0-9]{1,4})?$/i;

/** 从标题/副标题提取制作组 */
export function extractGroup(text: string): string | undefined {
  const cleaned = text.replace(/\.[a-z0-9]{2,4}$/i, '').trim();
  const match = cleaned.match(GROUP_RE);
  return match ? match[1] : undefined;
}

/** 从副标题里移除与标题重复的发布名（转义后按整段删除） */
export function stripTitleFromSubtitle(subtitle: string, title: string): string {
  const t = title.replace(/\s+/g, ' ').trim();
  if (!t || t.length < 3) return subtitle;
  const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return subtitle.replace(new RegExp(escaped, 'gi'), ' ');
}

/** 斜杠分段去重：删除发布名后可能出现 "Global Freeleech! / Global Freeleech! …"，合并保留信息更全的一段 */
function dedupeSubtitleSegments(text: string): string {
  const segs = text.split(/\s*\/\s*/).map((part) => part.trim()).filter(Boolean);
  if (segs.length < 2) return text;
  const merged: string[] = [];
  for (const seg of segs) {
    const idx = merged.findIndex((kept) => kept === seg || seg.startsWith(kept) || kept.startsWith(seg));
    const kept = idx === -1 ? undefined : merged[idx];
    if (kept === undefined) merged.push(seg);
    else if (seg.length > kept.length) merged[idx] = seg;
  }
  return merged.join(' / ');
}

/** 清洗副标题：去旗标方括号、做种/下载箭头、IMDb 编号、重复的发布名、Freeleech! 后多余标点、重复片段 */
export function cleanSubtitle(text: string): string {
  let out = text;
  // TTG 把 @ 写成 {@} 规避垃圾信息过滤，还原后才能认出「DDP 5.1 Atmos」这类音轨
  out = out.replace(/\{@\}/g, '@');
  out = out.replace(/\[\s*(?:DL|Q|RP|UL|TR|FL|NV|FE|FREE|SUB|REMUX|DISCNT|GB)(?:\s*[|/]\s*(?:DL|Q|RP|UL|TR|FL|NV|FE|FREE|SUB|REMUX|DISCNT|GB))*\s*\]/gi, ' '); // [ DL | Q | RP ] / [ Q / FL ]
  out = out.replace(/\[\s*[|\s]*\]/g, ' '); // [ | | ] / [ | ] / [ ] / [||] 等仅竖线空格
  out = out.replace(/[▲▼⬆⬇↑↓⇧⇩]\s*\d+/g, ' '); // 做种/下载箭头计数 ▲6 ▼0
  out = out.replace(/[\s,，、|/\\\-]+tt\d{5,}\b/gi, ' '); // IMDb tt 编号（tt35538033）
  // 资源发布名：含「.年份.」的点分长 token（副标题里与标题重复，属噪声）
  out = out.replace(/[^\s/,|，、]*\.(?:19|20)\d{2}\.[^\s/,|，、]*/g, ' ');
  out = out.replace(/(Freeleech!?)\s*[,，、.;:?、\s]+/gi, '$1 '); // Freeleech! 后多余标点（保留 ! 本身）
  out = out.replace(/[,，、;；]{2,}/g, ' '); // 连续逗号/顿号/分号
  out = out.replace(/\s*\/\s*\/+\s*/g, ' / '); // 连续斜杠
  out = out.replace(/\s{2,}/g, ' ');
  out = out.replace(/^[\s,，、.|/\\\-]+/, '').replace(/[\s,，、.|/\\\-]+$/, '');
  out = dedupeSubtitleSegments(out); // 合并 "Global Freeleech! / Global Freeleech! …" 之类重复
  return out.trim();
}

/** 从种子标题提取筛选维度 */
export function extractFacets(title: string): Facets {
  const facets: Facets = {};
  const resolution = normalizeResolution(title);
  if (resolution) {
    facets.resolution = resolution;
  }
  const source = title.match(SOURCE_RE);
  if (source) {
    facets.source = normalizeSource(source[1]!);
  }
  const subtitle = detectSubtitle(title);
  if (subtitle) facets.subtitle = subtitle;
  const group = extractGroup(title);
  if (group) facets.group = group;
  return facets;
}

/** 扩展架构的种子详情链接形态（HDBits / TorrentLeech / IPTorrents / Bibliotik / 星空 / Sunny /
 *  M-Team / BeyondHD）。只认带数字 id 的路径，避免把分类页 /tag/xxx 当详情 */
const EXTENDED_DETAIL_RE = /\/(?:torrent|torrents|detail|torrent-details)\/(\d+)(?:[/?#]|$)/i;

/**
 * 各架构的种子详情链接 → id。除通用形态外还有三种「不按 /<数字> 结尾」的：
 *  - XBTIT（HD-Space / HD-Torrents）：details.php?id=<40 位 hex>、
 *    index.php?page=torrent-details&id=<hex>，纯数字 id 的正则一个都匹配不到；
 *  - BeyondHD（F3NIX）：/torrents/<slug>.<id>，id 在路径末尾；
 *  - 星空（StarSpace）：video_detail.php?tid=<id>，参数名是 tid 不是 id。
 * 顺序不能乱：hex 规则要排在 page=torrent-details 之前，否则 &id= 取不到。
 */
function detailHrefId(href: string): string | null {
  const hex = href.match(/[?&]id=([0-9a-f]{16,})/i);
  if (hex) return hex[1]!.toLowerCase();
  const tid = href.match(/(?:^|\/)(?:video_)?detail\.php\?(?:[^#]*[&?])?tid=(\d+)/i);
  if (tid) return tid[1]!;
  const slug = href.match(/\/(?:torrents?|detail)\/[^/?#]*[.-](\d{3,})(?:[/?#]|$)/i);
  if (slug) return slug[1]!;
  // KaraGarga 的下载直链是 /down.php/<id>/<发布名>.torrent?passkey=…，站点没有 /torrent/<id>
  // 这种详情路径，只能从下载链反推 id
  const down = href.match(/\/down\.php\/(\d{3,})(?:\/|$)/i);
  if (down) return down[1]!;
  const plain = href.match(EXTENDED_DETAIL_RE) ?? href.match(/\/t\/(\d+)\/?(?:[?#]|$)/i);
  if (plain) return plain[1]!;
  return href.match(/(?:^|[^a-z])(?:details|torrents)\.php\?[^#]*?\bid=(\d+)/i)?.[1] ?? null;
}

/** 明显的非种子链接（用户资料/账户/登录等），避免把用户栏当成搜索结果 */
const NON_TORRENT_RE = /userdetails|usercp|logoff|logout|takelogin|login|register|mybonus|bonus|friends|invite|message|staffpm|misc\.php|index\.php|usernotice|confirmreg|action=download/i;
/** 种子详情链接里的种子 id（跨架构）。
 *  注意排除 userdetails.php?id= 等同后缀链接：结果行里同时有上传者链接，
 *  子串匹配会把一行误判成「跨多条种子」，真正的数据行反而被跳过（HDChina 实测） */
function torrentHrefId(href: string): string | null {
  return href.match(/torrentid=(\d+)/i)?.[1] ?? detailHrefId(href);
}

/** 是否含中文（TTG 的 span 副标题是中文片名/类别，日期 span 不算） */
function hasChinese(text: string): boolean {
  return /[\u4e00-\u9fa5]/.test(text);
}

/** 是否含可用信息（字母/数字/汉字）：纯符号串（Anthelion 行里的「❤ »」）算噪声 */
function hasWordChar(text: string): boolean {
  return /[0-9a-z\u4e00-\u9fa5]/i.test(text);
}

/** 链接 title 属性是否可作为标题：非空且不是「View Torrent」这类通用提示语。
 *  Gazelle 各站的种子链接 tooltip 文案并不统一：Anthelion 放发布名、BTN 是「View Torrent」、
 *  AlphaRatio 全是「View Auto Torrent」（还有「View User Torrent」）。逐条枚举跟不上站点变种，
 *  按「view ... torrent」形态一律判为操作提示，标题回落到链接文本——AlphaRatio 的链接文本
 *  就是完整发布名，不拦会让整页结果标题都变成「View Auto Torrent」。 */
function usableAttrTitle(anchor: Element): string {
  // GPW 新版把完整发布文件名放在 data-tooltip（title 属性为空），兼容读取
  const attrTitle = (anchor.getAttribute('title') || anchor.getAttribute('data-tooltip') || '').trim();
  if (!attrTitle) return '';
  const lower = attrTitle.toLowerCase();
  if (GENERIC_LINK_TITLES.has(lower)) return '';
  if (/^view\b[\w\s'\u2019.-]{0,40}\btorrents?$/.test(lower)) return '';
  // HDBits 把优惠旗标写在详情链接的 title 上（"50% Free Leech: only half the download
  // is counted."），与发布名长短接近时会被当成标题，必须剔掉
  if (/(?:\d+\s*%\s*)?free\s*leech|neither\s+up\s+nor\s+down|half ?down/i.test(lower)) return '';
  return attrTitle;
}

/** 从标题所在单元格提取副标题原文（去掉标题链接/图标后的剩余文字）。
 *  单元格里除标题链接外只剩符号时（Anthelion 的「❤ »」），退回到链接文本本身——
 *  Gazelle 的链接文本是「720p / WEB / H264 / EAC3 / Subs / MKV / BYNDR」这种格式串，
 *  画质/音轨/字幕/封装信息都在里面，比空副标题有用 */
function extractRowSubtitle(anchor: Element, title: string, preferAnchorText: boolean): string | undefined {
  const cell = anchor.closest('td');
  let text = '';
  if (cell) {
    const clone = cell.cloneNode(true) as HTMLElement;
    clone.querySelectorAll(
      'a, img, input, button, select, .vote_controls, .stats-content, .add_bookmark, .tags, .team_name, .TableTorrent-titleActions, .TableTorrent-titleCheck',
    ).forEach((node) => node.remove());
    text = (clone.textContent ?? '').replace(/\s+/g, ' ').trim();
  }
  const anchorText = (anchor.textContent ?? '')
    .replace(/\s*\(Outline\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!hasWordChar(text) && preferAnchorText && hasWordChar(anchorText) && anchorText !== title) {
    text = anchorText;
  }
  const cleaned = cleanSubtitle(text)
    // 「标签: <链接值>」结构去掉链接后只剩「└Collections:」这种空壳标签，不是副标题
    .replace(/^[\s\u251c\u2514\u2502\u250c\u2510\u2518\u2524\u252c\u2534\u253c]*[\w\u4e00-\u9fa5][\w\s\u4e00-\u9fa5]{0,20}:\s*$/, '')
    .trim();
  return cleaned.length >= 2 ? cleaned.slice(0, 160) : undefined;
}

/** 结果行列角色（据表头 colhead 的 img alt/title 或文本识别） */
type RowColumnRole = 'size' | 'seeders' | 'leechers' | 'completed' | 'other';

/** 体积展示归一：CHDBits 把大小写成「20.72<br>GB」，拼回文本后补空格，与其它站「25.28 GB」一致 */
function normalizeSize(text: string): string {
  return text.replace(/([\d.,])([KMGT]i?B\b)/i, '$1 $2');
}

/** 体积格取值：优先严格单位（带 B）；个别站（星空）写作「54.95 G」无 B，
 *  仅当整格就是「数字 + 单字母单位」时才认，防止把标题里的字母误当单位 */
function sizeIn(text: string): string | undefined {
  const strict = text.match(STRICT_SIZE_RE);
  if (strict) return normalizeSize(strict[0]);
  const bare = text.trim().match(/^(\d[\d.,]*)\s*([KMGT]i?B|[KMGT])$/i);
  return bare ? normalizeSize(bare[0]) : undefined;
}

/** 表头单元格的文案来源，按优先级排列。前两项与历史行为一致（img/svg 的 title/alt 优先
 *  于单元格文本），后两项是 Unit3D 的两种表头形态：做种/下载列只有图标没有文字，文字挂在
 *  `<th title="做种">` 上；表头 class 也带语义后缀（`__size-header` / `__seeders-header`）。
 *  顺序不能乱——先文本再 title，否则「文本写体积、图标是下载箭头」的表头会被图标带偏 */
function headerLabels(head: Element): string[] {
  const labels: string[] = [];
  const marker = head.querySelector('img, svg');
  if (marker) labels.push(marker.getAttribute('title') ?? '', marker.getAttribute('alt') ?? '');
  labels.push(head.textContent ?? '');
  labels.push(head.getAttribute('title') ?? '');
  if (typeof head.className === 'string') labels.push(head.className);
  // ExoticaZ / KaraGarga 把列名放在排序链接的 title 上（"Order by Seeds"、
  // "click to sort by number of leeches"），单元格文本只有 S / L / Sd / Lch 这种缩写。
  // 放在最后：单元格自身文案优先，避免排序提示语盖掉真实列名
  for (const node of Array.from(head.querySelectorAll('[title]'))) {
    labels.push(node.getAttribute('title') ?? '');
  }
  return labels;
}

/** 表头单元格 → 列角色（NexusPHP 用 img 的 alt/title，如「大小」「种子数」「下载数」；
 *  Anthelion 等站把列名放在 svg 的 title/alt 上，同样要认） */
function columnRoleOf(head: Element): RowColumnRole {
  for (const label of headerLabels(head)) {
    const text = label.trim();
    if (!text) continue;
    if (/完成|完成人|snatch|completed|downloads completed|^(?:c|got)$/i.test(text)) return 'completed';
    if (/大小|体积|size|taille/i.test(text)) return 'size';
    if (/种子|做种|seeder|seed/i.test(text)) return 'seeders';
    if (/下载|吸血|leecher|leech/i.test(text)) return 'leechers';
    // 缩写列名：XBTIT 的 S/L/C、KaraGarga 的 Sd/Lch、ExoticaZ 的 S/L。
    // 表头没有 title 属性时文本就一个字母，不认这一条做种/下载整列拿不到
    if (/^(?:s|sd|seeds?|seeders?)$/i.test(text)) return 'seeders';
    if (/^(?:l|lch|leech(?:es|ers?)?)$/i.test(text)) return 'leechers';
  }
  return 'other';
}

/** 数据列 class → 列角色：HDChina 用 t_size / t_torrents(做种) / t_leech(下载) 标识，
 *  Unit3D 用 `torrent-search--list__size` / `__seeders` / `__leechers` 标识，
 *  表头缺失或表头文案对不上时按 class 取数 */
function classRoleOf(cell: Element): RowColumnRole | null {
  const cls = typeof cell.className === 'string' ? cell.className : '';
  if (/t_completed|col-(?:completed|snatched)|__completed|__times-completed|(?:^|\s)(?:completed|snatched)(?:\s|$)/i.test(cls)) return 'completed';
  if (/t_size|col-size|(?:^|\s)size(?:\s|$)|__size(?!-)/i.test(cls)) return 'size';
  if (/t_torrents|col-seeders|\bseed/i.test(cls)) return 'seeders';
  if (/t_leech|col-leechers|\bleech/i.test(cls)) return 'leechers';
  return null;
}

/** 结果行容器：表格行之外，FileList（NexusPHP 血统）用 div.torrentrow 承载一条种子，
 *  列是同级的 div.torrenttable。没有这一条 FileList 的搜索结果只能拿到体积 */
function rowContainerOf(anchor: Element): Element | null {
  const row = anchor.closest('tr');
  if (row) return row;
  return anchor.closest('.torrentrow, .torrent-row');
}

/** 结果行所在表格的直接子行（不含嵌套表格的行，如 CHDBits 标题里的 table.torrentname） */
function directRows(table: Element): Element[] {
  const rows: Element[] = [];
  for (const child of Array.from(table.children)) {
    if (child.tagName === 'TR') rows.push(child);
    else if (child.tagName === 'THEAD' || child.tagName === 'TBODY' || child.tagName === 'TFOOT') {
      rows.push(...Array.from(child.children).filter((cell) => cell.tagName === 'TR'));
    }
  }
  return rows;
}

/** 行的「列」：表格行是 td/th；div 布局行（FileList 的 .torrentrow）取直接子元素 */
function rowCells(row: Element): Element[] {
  const cells = Array.from(row.children).filter((cell) => cell.tagName === 'TD' || cell.tagName === 'TH');
  if (cells.length > 0) return cells;
  if (/torrentrow|torrent-row/i.test(row.className)) return Array.from(row.children);
  return [];
}

/** 行内每个单元格的起始列号：计入 colspan 与上方行 rowspan 的占位。
 *  Anthelion 用「海报格 rowspan=2 + 信息格 colspan=3」拼表格，数据行单元格个数与表头对不上，
 *  按序号取列会把体积/做种/下载整体挪位，必须按列号对齐 */
function cellStartColumns(row: Element): number[] {
  const table = row.closest('table');
  if (!table) return [];
  const rows = directRows(table);
  const at = rows.indexOf(row);
  if (at < 0) return [];
  // 列号 -> 该列还被上方 rowspan 占用的行数
  const carry = new Map<number, number>();
  let starts: number[] = [];
  for (let r = 0; r <= at; r += 1) {
    const cells = rowCells(rows[r]!);
    let col = 0;
    const current: number[] = [];
    for (const cell of cells) {
      while ((carry.get(col) ?? 0) > 0) col += 1;
      const span = Math.max(1, Number(cell.getAttribute('colspan') ?? 1) || 1);
      current.push(col);
      const rowSpan = Math.max(1, Number(cell.getAttribute('rowspan') ?? 1) || 1);
      if (rowSpan > 1) for (let c = col; c < col + span; c += 1) carry.set(c, rowSpan);
      col += span;
    }
    if (r === at) starts = current;
    for (const [column, left] of [...carry]) carry.set(column, left - 1);
  }
  return starts;
}

/** 表头列角色按「列号」索引；无表头返回 null（调用方回退到启发式）。
 *  colspan 覆盖的每一列都记同一角色，数据行从任意一列起都能对上 */
function headerColumnRoles(row: Element): Map<number, RowColumnRole> | null {
  const table = row.closest('table');
  if (!table) return siblingHeaderRoles(row);
  const rows = directRows(table);
  const head = rows.find((tr) => {
    const cells = rowCells(tr);
    if (cells.length < 3) return false;
    if (cells.some((cell) => /colhead/i.test(cell.className) || cell.tagName === 'TH')) return true;
    // XBTIT（HD-Space / HD-Torrents）的表头是 td.header / td.mainblockcontent，
    // 既没有 colhead 也没有 th。认「本行没有任何链接 + 至少两列能识别出统计列」
    return !cells.some((cell) => cell.querySelector('a[href]'))
      && cells.filter((cell) => columnRoleOf(cell) !== 'other').length >= 2;
  });
  if (!head) return null;
  const cells = rowCells(head);
  const starts = cellStartColumns(head);
  const roles = new Map<number, RowColumnRole>();
  cells.forEach((cell, index) => {
    const span = Math.max(1, Number(cell.getAttribute('colspan') ?? 1) || 1);
    const start = starts[index] ?? index;
    for (let c = start; c < start + span; c += 1) roles.set(c, columnRoleOf(cell));
  });
  return roles;
}

/**
 * div 布局的表头列角色（FileList：NexusPHP 血统但没有 <table>）。
 * 结构是 `div.visitedlinks` 下一串 `div.colhead`（Type/Name/Size/Seeders/Leechers…）
 * 与结果行 `div.torrentrow` 并列，中间夹 `div.clearfix`。
 * 从结果行往上找最近一串连续 colhead，按出现顺序映射列号。
 */
function siblingHeaderRoles(row: Element): Map<number, RowColumnRole> | null {
  const parent = row.parentElement;
  if (!parent) return null;
  const kids = Array.from(parent.children);
  const at = kids.indexOf(row);
  if (at <= 0) return null;
  const cells: Element[] = [];
  for (let index = at - 1; index >= 0; index -= 1) {
    const node = kids[index]!;
    if (/colhead/i.test(node.className)) {
      cells.unshift(node);
      continue;
    }
    // clearfix 之类的占位节点：没有子元素也没有文本，跳过继续往上找
    if (node.children.length === 0 && !(node.textContent ?? '').trim()) continue;
    break;
  }
  if (cells.length < 3) return null;
  const roles = new Map<number, RowColumnRole>();
  cells.forEach((cell, index) => roles.set(index, columnRoleOf(cell)));
  return roles;
}

/** 完成数必须来自明确的列语义，不能用末列数字或“已下载”布尔状态代替。 */
function rowCompleted(row: Element | null): string | undefined {
  if (!row) return undefined;
  const explicit = row.querySelector('a[href*="viewsnatches"], a[href*="snatches"], .t_completed, td.completed, .TableTorrent-cellStatSnatches, [data-completed]');
  const direct = torrentCompleted(explicit?.getAttribute('data-completed')) ?? torrentCompleted(explicit?.textContent);
  if (direct !== undefined) return direct;
  const roles = headerColumnRoles(row);
  const starts = cellStartColumns(row);
  const cells = rowCells(row);
  for (const [index, cell] of cells.entries()) {
    if (classRoleOf(cell) === 'completed' || (roles && rowColumnExtent(row) === roles.size && roles.get(starts[index] ?? index) === 'completed')) {
      const count = torrentCompleted(cell.textContent);
      if (count !== undefined) return count;
    }
  }
  // 经典 Gazelle（如 HD-F）的种子行固定列序为 [体积, 完成(Snatches), 做种, 下载]，
  // 表头有时无文本或 colspan 不对齐时，取体积列后的第一个纯数字列
  if (row.matches('.group_torrent, .TableTorrent-rowTitle')) {
    const sizeIdx = cells.findIndex((cell) => !!sizeIn((cell.textContent ?? '').trim()));
    if (sizeIdx >= 0 && sizeIdx + 3 < cells.length) {
      const count = torrentCompleted(cells[sizeIdx + 1]!.textContent);
      if (count !== undefined) return count;
    }
  }
  return undefined;
}

/** 数据行占据的列数（末列起始 + colspan），用于和表头列数核对是否真能按列号对齐 */
function rowColumnExtent(row: Element): number {
  const cells = rowCells(row);
  const starts = cellStartColumns(row);
  let extent = 0;
  cells.forEach((cell, index) => {
    const span = Math.max(1, Number(cell.getAttribute('colspan') ?? 1) || 1);
    extent = Math.max(extent, (starts[index] ?? index) + span);
  });
  return extent;
}

/** 行内单元格文本（<br> 拆开的「20.72<br>GB」会被 textContent 拼回） */
function cellText(cell: Element): string {
  return (cell.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** 行内 IMDb 编号：Gazelle 家族把 IMDb 编号当标签发布（torrents.php?taglist=tt4278346），
 *  JSON 路径已经拿到，HTML 回退路径原先丢了它——没有编号就只能靠片名去猜 IMDb 条目，
 *  AlphaRatio 这类电影站会因此补不到 IMDb 评分 */
function rowImdbId(row: Element | null): string | undefined {
  if (!row) return undefined;
  for (const anchor of Array.from(row.querySelectorAll('a[href*="taglist="]'))) {
    const match = (anchor.getAttribute('href') ?? '').match(/taglist=(tt\d{5,})/i);
    if (match) return match[1]!.toLowerCase();
  }
  // HDBits 的 IMDb 链接带 data-imdb-link（绝对地址），href 是站内的 /film/info?id=
  const imdbLink = row.querySelector('a[data-imdb-link]');
  const fromData = (imdbLink?.getAttribute('data-imdb-link') ?? '').match(/tt\d{5,}/i);
  return fromData ? fromData[0].toLowerCase() : undefined;
}

/** HDBits 名称格里的影片级信息。该格剔掉链接后只剩「new (, , )」——
 *  new 标签加上流派链接剩下的括号逗号，当副标题就是脏数据，所以整格重写：
 *  海报取自 imdb_poster_cache，IMDb 链接/评分取自 data-imdb-link 与链接文本，
 *  副标题改用详情链接 title 里的优惠旗标（50% Free Leech 之类）。 */
interface NameCellExtras {
  posterUrl?: string;
  imdbId?: string;
  imdbRating?: string;
  imdbVotes?: string;
  subtitleText?: string;
}

function hdbitsNameCellExtras(anchor: Element): NameCellExtras | null {
  const cell = anchor.closest('td');
  if (!cell) return null;
  const imdbLink = cell.querySelector('a[data-imdb-link]');
  if (!imdbLink) return null;
  const poster = cell.querySelector('img[src*="imdb_poster_cache"]');
  // 链接文本形如「IMDB: 6.5」或「IMDB: 6.5 / 141,895」
  const ratingText = (imdbLink.textContent ?? '').replace(/\s+/g, ' ').trim();
  const rating = ratingText.match(/([\d.]+)\s*\/\s*([\d,]+)/)
    ?? ratingText.match(/([\d.]+)\s*$/);
  const promo = (anchor.getAttribute('title') ?? '').trim();
  const promoLabel = /^(\d+\s*%\s*Free\s*Leech|Free\s*Leech)/i.exec(promo)?.[1];
  return {
    posterUrl: poster?.getAttribute('src') ?? undefined,
    imdbId: (imdbLink.getAttribute('data-imdb-link') ?? '').match(/tt\d{5,}/i)?.[0]?.toLowerCase(),
    imdbRating: rating?.[1],
    imdbVotes: rating?.[2],
    subtitleText: promoLabel ?? undefined,
  };
}

/** 从结果行取体积/做种/下载：优先按表头列映射（CHDBits 嵌套标题表、<br> 拆体积都能吃下），
 *  表头不可靠时回退「首个体积样式 + 末两个纯数字单元格」启发式（兼容无表头站点） */
function rowStats(row: Element): { size?: string; seeders?: string; leechers?: string } | null {
  const cells = rowCells(row);
  if (cells.length === 0) return null;
  let size: string | undefined;
  let seeders: string | undefined;
  let leechers: string | undefined;
  const roles = headerColumnRoles(row);
  // 行列跨度与表头列数一致才按列号取数：对不上说明表格结构没吃透，交给下面的兜底，别硬猜
  if (roles && rowColumnExtent(row) === roles.size) {
    const starts = cellStartColumns(row);
    cells.forEach((cell, index) => {
      const text = cellText(cell);
      const role = roles.get(starts[index] ?? -1);
      if (role === 'size') {
        const hit = sizeIn(text);
        if (hit && !size) size = hit;
      } else if (role === 'seeders' || role === 'leechers') {
        const numeric = text.match(/^(\d[\d.,]*)$/);
        if (numeric) {
          if (role === 'seeders' && !seeders) seeders = numeric[1];
          if (role === 'leechers' && !leechers) leechers = numeric[1];
        }
      }
    });
  }
  // 表头没拿全的字段按数据列 class 补：不能等三项全空才补——体积先命中会让做种/下载
  // 永远拿不到（Unit3D 的表头把体积写在文本里、做种下载只有图标，映射出来就这效果）
  if (!size || !seeders || !leechers) {
    // 表头不可用时按数据列 class 取（HDChina 的 t_size / t_torrents / t_leech）
    cells.forEach((cell) => {
      if (cell.tagName === 'TH') return;
      const role = classRoleOf(cell);
      if (!role) return;
      const text = cellText(cell);
      if (role === 'size') {
        const hit = sizeIn(text);
        if (hit && !size) size = hit;
      } else {
        const numeric = text.match(/^(\d[\d.,]*)$/);
        if (numeric) {
          if (role === 'seeders' && !seeders) seeders = numeric[1];
          if (role === 'leechers' && !leechers) leechers = numeric[1];
        }
      }
    });
  }
  // 「做种/下载」合成一格写（TTG：29/1），表头与 class 都对不上时按这个拆
  if (!seeders || !leechers) {
    for (const cell of cells) {
      const pair = cellText(cell).match(/^(\d[\d.,]*)\s*\/\s*(\d[\d.,]*)$/);
      if (!pair) continue;
      if (!seeders) seeders = pair[1];
      if (!leechers) leechers = pair[2];
      break;
    }
  }
  if (!size && !seeders && !leechers) {
    // 体积必须带 K/M/G/T 单位且只取匹配片段：否则标题里的 "10bit"（10b）会命中，
    // 整个标题单元格被当成体积返回（卡片 meta 行显示成标题）
    const sizeHit = cells.map(cellText).map(sizeIn).find(Boolean);
    if (sizeHit) size = sizeHit;
    // 数字单元格容忍千分位；部分站点种子数列写作 "1,024"
    const numeric = cells.map(cellText).filter((text) => /^[\d,]+$/.test(text));
    if (numeric.length >= 2) {
      seeders = numeric.at(-2);
      leechers = numeric.at(-1);
    }
  }
  // 单格行把下载数写在标题尾部（inTheShadow「Torrents Needing Seeds」区：Name... (1 leechers)），
  // 表格列用不上，按文字兜底——否则整行会被当噪声丢掉
  if (!seeders && !leechers && !size) {
    for (const cell of cells) {
      const leeched = cellText(cell).match(/(\d[\d.,]*)\s*leech(?:ers?)?\s*\)?\s*$/i);
      if (leeched) { leechers = leeched[1]; break; }
    }
  }
  if (!size && !seeders && !leechers) return null;
  return { size, seeders, leechers };
}

/** 定位真正的结果行：标题可能在嵌套表里（CHDBits 的 table.torrentname），
 *  从标题所在行向上找第一个带体积/统计数字的行；跨越多条种子的行跳过避免张冠李戴 */
function resultRowOf(anchor: Element): Element | null {
  let row = rowContainerOf(anchor);
  for (let depth = 0; depth < 6 && row; depth += 1) {
    const ids = new Set(Array.from(row.querySelectorAll('a[href]'))
      .map((a) => torrentHrefId(a.getAttribute('href') ?? ''))
      .filter(Boolean));
    if (ids.size <= 1 && rowStats(row)) return row;
    row = row.parentElement?.closest('tr') ?? row.parentElement?.closest('.torrentrow, .torrent-row') ?? null;
  }
  return rowContainerOf(anchor);
}

/** 解析搜索结果（按架构识别种子详情链接，排除用户资料等噪声） */
/**
 * 链接 title 属性里的通用提示语。Gazelle 家族（PTP / BTN / HD-F / HDF…）把 title 当
 * 按钮说明用，真实标题在链接文本里；NexusPHP 反过来，title 属性才是完整标题。
 * 不区分的话「优先取更长的那个」会选中「Voir le groupe de torrents」这种废话。
 */
const GENERIC_LINK_TITLES = new Set([
  'view', 'view torrent', 'view torrents', 'view series', 'view group',
  'voir', 'voir le torrent', 'voir les torrents', 'voir la série', 'voir le groupe de torrents',
  'download', 'télécharger', 'telecharger',
  '查看', '查看种子', '种子详情', '下载',
]);

/** 行内发布名与副标题：两种已知结构
 *  - BTN：发布名放在 `div.nobr` 的 `span[title]` 里（PTD 的 span[style='float:none;'] 同款）；
 *  - TTG（TBSource）：发布名与中文副标题同在标题链接的 `<strong>` 里，副标题再包一层 `<span>`。
 *  只在标题链接自己的子树里找，避免捞到同行上传者链接里的 `<b>用户名</b>`（HDChina 实测）。 */
function keepfrdsRowNames(anchor: Element): { title: string; subtitle?: string } | null {
  const cell = anchor.closest('td.browse_td_name_cell');
  if (!cell || anchor.parentElement !== cell) return null;
  let sibling = anchor.nextElementSibling;
  while (sibling) {
    if (sibling.tagName === 'SPAN') {
      const clone = sibling.cloneNode(true) as Element;
      clone.querySelectorAll('b, .tag, .recommended, .famfamfam-silk').forEach((node) => node.remove());
      const title = (clone.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (title) return { title, subtitle: cleanSubtitle(anchor.getAttribute('title') || anchor.textContent || '') || undefined };
    }
    sibling = sibling.nextElementSibling;
  }
  return null;
}

function rowNames(anchor: Element, row: Element | null): { title?: string; subtitle?: string } {
  if (row) {
    for (const span of Array.from(row.querySelectorAll('span[title]'))) {
      const value = (span.getAttribute('title') ?? '').trim();
      // 旗标/图标 tooltip 太短，且必须挂在「Release Name」标签旁边才算发布名
      if (value.length < 8) continue;
      const label = (span.parentElement?.textContent ?? '').replace(/\s+/g, ' ');
      if (/release\s*name|nom\s+de\s+la\s+release/i.test(label)) return { title: value };
    }
  }
  const strong = anchor.querySelector('strong, b');
  const span = strong?.querySelector('span');
  // 必须同时有「加粗发布名 + 嵌套 span 副标题」才是 TTG 那种结构；span 里是日期时不算副标题
  if (!strong || !span) return {};
  const spanText = (span.textContent ?? '').replace(/\s+/g, ' ').trim();
  const subtitle = hasChinese(spanText) ? cleanSubtitle(spanText) : '';
  const clone = strong.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('span').forEach((node) => node.remove());
  // 标题尾部挂的中文信息（「[野兽之心 / 狂野雄心(港) | 类型: 剧情 / 动作 / 冒险]」）是元数据，剔掉
  const title = cleanSubtitle((clone.textContent ?? '').replace(/\s+/g, ' ').trim())
    .replace(/\s*\[[^\[\]]*[\u4e00-\u9fa5][^\[\]]*\]\s*$/, '')
    .trim();
  return { title: title || undefined, subtitle: subtitle || undefined };
}

/** 通用链接文本（工具提示类），不能当组标题 */
const GENERIC_LINK_TEXTS = new Set([
  'view torrent', 'view torrent group', 'view group', 'torrent', 'dl', 'download',
  '查看种子', '查看分组', '种子', '下载', '详情',
]);

/** 页面里「组 id → 组标题」映射：Gazelle 组行（tr.group）里的 torrents.php?id=<组> 链接
 *  文本即影片/艺人/软件名（RED 实测：组行锚文本 "Steel And Trees"，种子行只有
 *  "FLAC / 24bit Lossless" 格式串）。没有组标题时资源行标题对不上用户关键字，
 *  本地复核会把整站结果全部滤掉——用户看到「搜不到」而站点明明有结果。
 *  GPW 的组标题还带年份与原片名（.TableTorrent-movieInfoYear / Subtitle），一并拼上。 */
function harvestGroupTitles(doc: Document): Map<string, string> {
  const titles = new Map<string, string>();
  for (const anchor of Array.from(doc.querySelectorAll('a[href]'))) {
    const href = anchor.getAttribute('href') ?? '';
    // 只认组行链接：带 torrentid= 的是种子行（发布名），不是组标题
    if (/torrentid=/i.test(href)) continue;
    // 兼容三种组行链接形态：torrents.php?id=<组>（直连）、torrents.php?x=1&id=<组>、
    // 以及 GPW 的 "\\torrents.php?id=<组>"（href 带反斜杠前缀的怪写法）
    const id = href.match(/torrents\.php\?[^#]*?(?:[?&]|\b)id=(\d+)/i)?.[1];
    if (!id || titles.has(id)) continue;
    const text = (anchor.textContent ?? '').replace(/\s+/g, ' ').trim();
    const attrTitle = (anchor.getAttribute('title') ?? '').trim();
    const candidate = text && !GENERIC_LINK_TEXTS.has(text.toLowerCase())
      ? text
      : (!GENERIC_LINK_TEXTS.has(attrTitle.toLowerCase()) ? attrTitle : '');
    if (candidate.length < 2 || candidate.length > 120) continue;
    // 组标题容器（组行 / 影片信息块）里的年份与原片名：同容器查找，跨不到别的组
    const container = anchor.closest('tr') ?? anchor.parentElement ?? anchor;
    let year = (container.querySelector('.MovieInfo-year, .TableTorrent-movieInfoYear')?.textContent ?? '')
      .replace(/[()\s]/g, '').trim();
    if (!year) {
      // HD-F 等经典 Gazelle 把年份直接写在组标题链接后面："Clayface [2026]"
      const siblingText = (anchor.nextSibling?.textContent ?? '').trim();
      year = siblingText.match(/^[\[（(]\s*((?:19|20)\d{2})\s*[\]）)]/)?.[1] ?? '';
    }
    const original = (container.querySelector('.MovieInfo-subTitle, .TableTorrent-movieInfoSubtitle')?.textContent ?? '')
      .replace(/\s+/g, ' ').trim();
    const parts = [candidate, year ? `(${year})` : '', original].filter(Boolean);
    titles.set(id, parts.join(' '));
  }
  return titles;
}

interface GazelleGroupMeta {
  imdbId?: string;
  imdbRating?: string;
  doubanId?: string;
  doubanRating?: string;
  posterUrl?: string;
  year?: string;
  categoryTag?: string;
}

/** 提取 Gazelle / GPW 组行上的影片元数据（IMDb / 豆瓣 / 海报 / 年份 / 分类），供同组种子行继承。 */
function harvestGroupMeta(doc: Document, origin: string): Map<string, GazelleGroupMeta> {
  const map = new Map<string, GazelleGroupMeta>();
  const rows = Array.from(doc.querySelectorAll('tr.TableTorrent-rowMovieInfo[group-id], tr.group'));
  for (const row of rows) {
    let groupId = row.getAttribute('group-id') ?? '';
    const groupLink = row.querySelector('a[href*="torrents.php?id="]');
    if (!groupId) {
      groupId = (groupLink?.getAttribute('href') ?? '').match(/[?&]id=(\d+)/i)?.[1] ?? '';
    }
    if (!groupId || map.has(groupId)) continue;
    const meta: GazelleGroupMeta = {};
    const yearNode = row.querySelector('.MovieInfo-year, .TableTorrent-movieInfoYear');
    const yearFromNode = (yearNode?.textContent ?? '').match(/(19|20)\d{2}/)?.[0];
    const yearFromSibling = (groupLink?.nextSibling?.textContent ?? '').match(/[\[（(]\s*((?:19|20)\d{2})\s*[\]）)]/)?.[1];
    if (yearFromNode || yearFromSibling) meta.year = yearFromNode ?? yearFromSibling;
    const catMatch = (row.querySelector('.group_info')?.textContent ?? '').match(/\[(Film(?:\s+d'animation)?|Série(?:\s+d'animation)?|Documentaire|Spectacle|Concert)\]/i);
    if (catMatch) meta.categoryTag = catMatch[1]!.trim();
    const imdbLink = row.querySelector('a[href*="imdb.com/title/tt"], [data-imdb-id]');
    const imdbRaw = imdbLink?.getAttribute('data-imdb-id') ?? imdbLink?.getAttribute('href') ?? '';
    const imdbMatch = imdbRaw.match(/\b(tt\d{6,9})\b/i);
    if (imdbMatch) {
      meta.imdbId = imdbMatch[1]!.toLowerCase();
      const rating = (imdbLink?.textContent ?? '').match(/\b(\d\.\d)\b/)?.[1];
      if (rating) meta.imdbRating = rating;
    }
    const doubanLink = row.querySelector('a[href*="movie.douban.com/subject/"]');
    const doubanMatch = (doubanLink?.getAttribute('href') ?? '').match(/subject\/(\d+)/);
    if (doubanMatch) {
      meta.doubanId = doubanMatch[1];
      const rating = (doubanLink?.textContent ?? '').match(/\b(\d\.\d)\b/)?.[1];
      if (rating) meta.doubanRating = rating;
    }
    const img = row.querySelector<HTMLImageElement>('.TableTorrent-cellMovieInfoPoster img[src], .group_image img[src]');
    const src = img?.getAttribute('src')?.trim();
    if (src && !/no-?image|placeholder/i.test(src)) {
      meta.posterUrl = absolute(src, origin);
    }
    if (meta.imdbId || meta.doubanId || meta.posterUrl || meta.year || meta.categoryTag) map.set(groupId, meta);
  }
  return map;
}

const HDF_LANG_TOKEN_RE = /^(?:VFF|VFQ|VFI|VOF|VOQ|VF2|VO|MULTI|TRUEFRENCH|FRENCH|StFR|VOSTFR|SUBFRENCH|Cust)$/i;
const HDF_CODEC_RE = /^(?:H\.?26[45]|x26[45]|AVC|HEVC|AV1|VP9|MPEG-?2|VC-?1)$/i;
const HDF_RES_RE = /^(?:2160p|1080p|1080i|720p|576p|480p|4K|UHD)$/i;

const HDF_HOST_RE = /(?:^|\.)hdf\.world$/i;

/** 清理 HD-F 未分组行（或带杂项的副标题）：剔除投票统计、标签逗号与纯法语音轨块，保留 [年份] [分类] [来源/编码/分辨率] 与流媒体/HDR/DV 规格 */
function cleanHdfFlatSubtitle(raw: string): string {
  return raw
    .replace(/\b\d+\s*👍[\s\S]*?(?:Positif|Négatif)\b/gi, ' ')
    .replace(/\[(?:VFF|VFQ|VFI|VOF|VOQ|VF2|VO|MULTI|TRUEFRENCH|FRENCH|StFR|VOSTFR|SUBFRENCH)(?:\s*\/\s*(?:VFF|VFQ|VFI|VOF|VOQ|VF2|VO|MULTI|TRUEFRENCH|FRENCH|StFR|VOSTFR|SUBFRENCH))*\]/gi, ' ')
    .replace(/(?:^|\s),\s*,+/g, ' ')
    .replace(/\]\s*(?=[A-Z0-9])/g, '] ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 参考 PTP 格式整理 HD-F 种子行：
 * - title 拼成标准点分发布名（如 Clayface.2026.2160p.ATVP.WEB-DL.HDR10+.DV.H265-HAROLD）
 * - subtitleText 仅保留干净的规格摘要（如 [2026] [Film] [WEB-DL / H265 / 2160p] ATVP / HDR10+ / DV）
 */
function formatHdfTorrent(
  groupTitle: string | undefined,
  meta: GazelleGroupMeta | undefined,
  mediaTag: string | undefined,
  rawSpec: string,
  teamName: string | undefined,
): { title: string; subtitleText: string } {
  const tokens = rawSpec.split(/\s*\/\s*/).map((item) => item.trim()).filter(Boolean);
  const codec = tokens.find((t) => HDF_CODEC_RE.test(t));
  const resolution = tokens.find((t) => HDF_RES_RE.test(t));
  const extras = tokens.filter((t) => t !== codec && t !== resolution && !HDF_LANG_TOKEN_RE.test(t));
  const cleanName = (groupTitle ?? '')
    .replace(/\s*\((?:19|20)\d{2}\)\s*$/, '')
    .replace(/\s+/g, '.')
    .trim();
  const releaseParts = [
    cleanName,
    meta?.year,
    resolution,
    ...extras.filter((t) => /^(?:ATVP|AMZN|NF|DSNP|HMAX|MAX|iT|MA|PMTP|PCOK|HULU|CR)$/i.test(t)),
    mediaTag,
    ...extras.filter((t) => !/^(?:ATVP|AMZN|NF|DSNP|HMAX|MAX|iT|MA|PMTP|PCOK|HULU|CR)$/i.test(t)),
    codec,
  ].filter(Boolean);
  const baseTitle = releaseParts.join('.') || rawSpec;
  const title = teamName ? `${baseTitle}-${teamName}` : baseTitle;

  const bracketSpec = [mediaTag, codec, resolution].filter(Boolean).join(' / ');
  const subtitleParts = [
    meta?.year ? `[${meta.year}]` : '',
    meta?.categoryTag ? `[${meta.categoryTag}]` : '',
    bracketSpec ? `[${bracketSpec}]` : '',
    extras.join(' / '),
  ].filter(Boolean);
  return { title, subtitleText: subtitleParts.join(' ') };
}

/** GPW 影片组标题：详情页是 .MovieInfo-title（+ .MovieInfo-year + .MovieInfo-subTitle 原片名），
 *  搜索结果页是 .TableTorrent-movieInfoTitle（+ Year + Subtitle，组锚点 href 还带反斜杠前缀）。
 *  向上找最近的影片信息块——搜索结果页里每个组各自带一块，取到即止不会张冠李戴。 */
function movieInfoGroupTitle(node: Element | null): string | undefined {
  let current: Element | null = node;
  for (let depth = 0; depth < 10 && current; depth += 1, current = current.parentElement) {
    const title = current.querySelector?.('.MovieInfo-title, .TableTorrent-movieInfoTitle');
    if (!title) continue;
    // 标题块里嵌的组锚点文本才是片名（direct 形态取 a 的文本，整块文本会带上图标 tooltip）
    const anchor = title.querySelector('a[href*="torrents.php"]');
    const name = ((anchor?.textContent ?? title.textContent ?? '')).replace(/\s+/g, ' ').trim();
    if (!name) continue;
    const year = (current.querySelector('.MovieInfo-year, .TableTorrent-movieInfoYear')?.textContent ?? '')
      .replace(/[()\s]/g, '').trim();
    const original = (current.querySelector('.MovieInfo-subTitle, .TableTorrent-movieInfoSubtitle')?.textContent ?? '')
      .replace(/\s+/g, ' ').trim();
    const parts = [name, year ? `(${year})` : '', original].filter(Boolean);
    return parts.join(' ');
  }
  return undefined;
}

export function parseSearchResults(site: StoredSite, html: string): SearchHit[] {
  // PTP 新版：结果是内嵌 JS 变量 PageData，HTML 里没有结果行，先走专用解析
  const pageData = extractPtpPageData(html);
  if (pageData) return ptpPageDataHits(site, pageData);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const origin = siteOrigin(site);
  // KaraGarga 的表格列序固定但形态特殊（导演/年份/国家/流派/字幕分散在多个单元格，
  // 下载直链带 passkey），通用锚点遍历拿不到 IMDb 编号与字幕，按 PTD 列号单独解析
  if (site.architecture === 'karagarga') {
    return karagargaRows(doc, origin).map((hit) => ({ ...hit, siteId: site.id, siteName: site.name }));
  }
  const hits: SearchHit[] = [];
  const seen = new Set<string>();
  const anchors = Array.from(doc.querySelectorAll('a[href]'));
  // 组标题映射（Gazelle 组行 / GPW MovieInfo）：资源行标题只是发布名，
  // 组标题既是卡片主标题，也是关键字复核时对得上用户输入的那一半
  const groupTitles = harvestGroupTitles(doc);
  const groupMeta = harvestGroupMeta(doc, origin);
  // 预扫描：同页哪些影片组带有种子行。折叠视图（GPW / PTP）里组行只是标题行，
  // 体积/做种全在种子行上，组行本身没有任何统计
  const groupsWithTorrentRows = new Set<string>();
  for (const anchor of anchors) {
    const href = anchor.getAttribute('href') ?? '';
    const pair = href.match(/torrents\.php\?[^#]*?id=(\d+)[^#]*?torrentid=(\d+)/i);
    if (!pair) continue;
    // 只认「带统计的种子行」：Anthelion 的组行也有统计，但那是全组汇总（体积取 Max、做种取合计），
    // 与种子行重复出现会让人以为数字错位
    const row = resultRowOf(anchor);
    if (row && rowStats(row)) groupsWithTorrentRows.add(pair[1]!);
  }
  for (const anchor of anchors) {
    const href = anchor.getAttribute('href') ?? '';
    const isNexus = /details\.php\?id=\d+/i.test(href);
    const isGazelle = /torrents\.php\?id=\d+/i.test(href);
    const isUnit3d = /\/torrents\/\d+([?#]|$)/i.test(href);
    // XBTIT（HD-Space / HD-Torrents）的详情 id 是 40 位 hex，不是数字
    const isXbtit = /page=torrent-details&id=/i.test(href) || /details\.php\?id=[0-9a-f]{16,}/i.test(href);
    // TTG（TBSource）用 /t/<id>/ 短链指向种子详情
    const isTtSource = /\/t\/\d+\/?(?:[?#]|$)/i.test(href);
    // 扩展架构的种子详情链接：/torrent/<id>（HDBits / TorrentLeech / IPTorrents / Bibliotik /
    // StarSpace / ExoticaZ）、/detail/<id>（M-Team）、/torrents/<slug>.<id>（BeyondHD）、
    // /torrent-details&id=<hex>（XBTIT）、video_detail.php?tid=<id>（星空）
    const detailId = detailHrefId(href);
    // 新增形态只作为「额外认领」，不替代上面的形态判断：Gazelle 的下载链
    // torrents.php?action=download&id=<种子 id> 也能被 detailHrefId 解出 id，
    // 放进门就会顶掉真正的标题链，卡片标题变成「DL」（AlphaRatio 实测）
    const isExtended = EXTENDED_DETAIL_RE.test(href)
      || /\/torrents\/[^/?#]*[.-]\d{3,}(?:[/?#]|$)/i.test(href)
      || /(?:^|\/)(?:video_)?detail\.php\?(?:[^#]*[&?])?tid=\d+/i.test(href);
    // Gazelle 种子链接：title 属性承载发布名（见下方取标题的说明）
    const isGazelleTorrent = /torrents\.php\?[^#]*torrentid=\d+/i.test(href);
    if (!isNexus && !isGazelle && !isUnit3d && !isXbtit && !isTtSource && !isExtended) continue;
    // KaraGarga 的下载直链也带 passkey，会被 NON_TORRENT_RE 当凭据链接剔掉，先放行
    if (NON_TORRENT_RE.test(href) && !isXbtit && !/\/down\.php\//i.test(href)) continue;
    // 去重键优先用 torrentid：同组多个种子的链接都是 torrents.php?id=<组>&torrentid=<种子>，
    // 用组 id 会把同组种子折叠成一条，而且留下的第一条往往是没体积/做种的组行（GPW、PTP 都这样）
    const id = href.match(/torrentid=(\d+)/)?.[1] ?? href.match(/[?&]id=(\d+)/)?.[1] ?? detailId;
    if (!id) continue;
    if (seen.has(id)) continue;
    const attrTitle = (anchor.getAttribute('title') ?? '').trim();
    // 尾部装饰先剥掉再比长度：站点把可见文本截断成「Name...」、把下载数挂在「Name... (1 leechers)」，
    // 带着这些尾巴，截断文本反而比完整名长，「优先取更长的」会选中截断的那一个
    const textTitle = (anchor.textContent ?? '').trim()
      .replace(/\s*\((?:\d[\d.,]*\s*(?:leech(?:ers?)?|seed(?:ers?)?))\)\s*$/i, '')
      .replace(/\.{3,}$|…$/, '').trim();
    // inTheShadow 等 NexusPHP 变体把完整发布名放在自定义 output 属性里，可见文本被「...」截断
    const outputTitle = (anchor.getAttribute('output') ?? '').trim();
    // 「[隐藏列表]」这类方括号 UI 开关不是种子标题（TTG 详情页做种者/下载者列表的折叠链接），
    // 链接形态又是标准 details.php?id=，不拦会混进搜索结果
    if (!attrTitle && /^\[[^\[\]]{1,16}\]$/.test(textTitle)) continue;
    // 优先用更长的那个：NexusPHP 常把完整标题放在 title 属性，文本可能被截断。
    // 但 Gazelle 的 title 属性是通用提示语，要先剔掉，否则标题会变成「View Torrent」
    const usableAttr = usableAttrTitle(anchor);
    const row = resultRowOf(anchor);
    // 侧栏推荐位（Cinemageddon 的 Random 链接）所在行只有一个格子、没有任何统计，
    // 混进来会出一条没有体积/做种的废结果
    if (row && rowCells(row).length < 2 && !rowStats(row)) continue;
    const names = (isKeepfrds(site) ? keepfrdsRowNames(anchor) : null) ?? rowNames(anchor, row);
    // Gazelle 种子链接（?id=&torrentid=）的 title 属性就是发布名，链接文本是给人看的
    // 「720p / WEB / H264 / …」格式串：拿文本当标题会丢掉制作组与画质细节（Anthelion 实测）
    // 完整名候选：title 属性（NexusPHP）与 output 属性（inTheShadow 变体），取更长的那个，
    // 都比可见文本长时才用它，避免拿截断文本当标题
    const attrFull = outputTitle.length > usableAttr.length ? outputTitle : usableAttr;
    let title = names.title
      ?? (isGazelleTorrent && usableAttr ? usableAttr
        : (attrFull.length >= textTitle.length ? attrFull : textTitle))
      ?? attrTitle;
    if (!title || title.length < 2) continue;
    seen.add(id);
    // 组标题与组元数据（GPW / HD-F 等 Gazelle 家族）
    const rowGroupId = row?.getAttribute('group-id')
      ?? href.match(/torrents\.php\?[^#]*?(?:[?&]|\b)id=(\d+)/i)?.[1];
    const groupTitle = (rowGroupId ? groupTitles.get(rowGroupId) : undefined)
      ?? movieInfoGroupTitle(row ?? anchor);
    // HD-F 等 Gazelle 站点：种子行链接文本只有 "H264 / 1080p / VFF / VO / StFR / ATVP"，
    // 片源在同单元格的 a[href*="media="]（如 WEB-DL），制作组在 .team_name（如 HAROLD），
    // 没有完整发布名属性时一并拼出完整标题，确保分辨率/来源/制作组与片名完整解析
    const rowTeamName = isGazelleTorrent || HDF_HOST_RE.test(new URL(origin).hostname)
      ? (row?.querySelector('.team_name')?.textContent ?? '').replace(/\s+/g, ' ').trim() || undefined
      : undefined;
    const rowMediaTag = isGazelleTorrent || HDF_HOST_RE.test(new URL(origin).hostname)
      ? (row?.querySelector('.torrent_info a[href*="media="], a[href*="media="]')?.textContent ?? '').replace(/\s+/g, ' ').trim() || undefined
      : undefined;
    const gMeta = rowGroupId ? groupMeta.get(rowGroupId) : undefined;
    const isHdfSite = HDF_HOST_RE.test(new URL(origin).hostname);
    let hdfSubtitle: string | undefined;
    const isHdfGroupedSpec = isGazelleTorrent && !usableAttr && (rowTeamName || rowMediaTag)
      && (row?.classList.contains('group_torrent') || title.includes('/'));
    if (isHdfGroupedSpec) {
      const formatted = formatHdfTorrent(groupTitle, gMeta, rowMediaTag, title, rowTeamName);
      title = formatted.title;
      hdfSubtitle = formatted.subtitleText;
    } else if (isHdfSite && row) {
      // HD-F 未分组扁平行：链接文本是片名（如 Clayface），技术规格在同单元格其余文本里
      const cell = anchor.closest('td');
      if (cell) {
        const clone = cell.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('.vote_controls, .stats-content, .add_bookmark, .tags, .team_name, .db-links-container, img, input, button, select').forEach((node) => node.remove());
        // 只删掉标题链和 [T | FL | S | P] 操作链，保留规格文本
        clone.querySelectorAll('a[href]').forEach((a) => {
          const h = a.getAttribute('href') ?? '';
          const txt = (a.textContent ?? '').trim();
          if (/action=download|reportsv2|torrentid=\d+$/.test(h) || txt === title || /^[TFSP]$|^(?:DL|FL)$/i.test(txt)) {
            a.remove();
          }
        });
        const cleaned = cleanHdfFlatSubtitle((clone.textContent ?? '').replace(/\[\s*\|\s*(?:\|\s*)*\]/g, ' '));
        if (cleaned) {
          hdfSubtitle = cleaned;
          const subFacets = extractFacets(cleaned);
          const year = cleaned.match(/\[((?:19|20)\d{2})\]/)?.[1];
          const codec = cleaned.match(/\b(H\.?26[45]|x26[45]|AVC|HEVC)\b/i)?.[1];
          const extras = (cleaned.match(/(?:HDR10\+|\b(?:ATVP|AMZN|NF|DSNP|HMAX|HDR10|HDR|DV|DoVi|Atmos|TrueHD|IMAX)\b)/gi) ?? [])
            .filter((v, i, arr) => arr.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i);
          const releaseParts = [
            title.replace(/\s+/g, '.'),
            year,
            subFacets.resolution?.toLowerCase(),
            ...extras.filter((t) => /^(?:ATVP|AMZN|NF|DSNP|HMAX)$/i.test(t)),
            subFacets.source,
            ...extras.filter((t) => !/^(?:ATVP|AMZN|NF|DSNP|HMAX)$/i.test(t)),
            codec,
          ].filter(Boolean);
          if (releaseParts.length > 1) {
            title = rowTeamName ? `${releaseParts.join('.')}-${rowTeamName}` : releaseParts.join('.');
          }
        }
      }
    }
    // GPW HTML 行内自带 .TorrentTitle 规格条（含 Dolby Atmos / Dolby Vision / HDR10+ / 中字）
    const gpwSubtitle = row?.classList.contains('TableTorrent-rowTitle')
      ? (anchor.querySelector('.TorrentTitle')?.textContent ?? '')
          .replace(/\s*\(Outline\)/gi, '')
          .replace(/\bWEB\b/g, 'WEB-DL')
          .replace(/\s*\/\s*/g, ' / ')
          .replace(/\s+/g, ' ')
          .trim() || undefined
      : undefined;
    // 行内结构自带副标题时（TTG 的中文片名/类别 span），优先于从单元格残文里刮
    const rowSubtitle = hdfSubtitle ?? gpwSubtitle ?? names.subtitle;
    const stats = row ? rowStats(row) : null;
    let imdbId = rowImdbId(row) ?? gMeta?.imdbId;
    let posterUrl: string | undefined = gMeta?.posterUrl;
    let imdbRating: string | undefined = gMeta?.imdbRating;
    let imdbVotes: string | undefined;
    const doubanId = gMeta?.doubanId;
    const doubanRating = gMeta?.doubanRating;
    let size = stats?.size;
    let seeders = stats?.seeders;
    let leechers = stats?.leechers;
    // 行级没拿到体积/做种/下载时（div 布局、统计列在更外层容器）：向上找最近的结果容器兜底
    if (!size || !seeders || !leechers) {
      let node: Element | null = row ?? anchor.parentElement;
      for (let depth = 0; depth < 6 && node; depth += 1, node = node.parentElement) {
        // 容器里出现多条不同种子：已跨到相邻结果，停止兜底避免张冠李戴
        // （同一粒子的海报链接/标题链接 id 相同，不算跨结果）
        const ids = new Set(Array.from(node.querySelectorAll('a[href]'))
          .map((a) => torrentHrefId(a.getAttribute('href') ?? ''))
          .filter(Boolean));
        if (ids.size > 1) break;
        // 只扫叶子节点：避免相邻文本节点直接拼接出「202410.00 GB」这种假体积
        const leaves = Array.from(node.querySelectorAll('*')).filter((el) => el.children.length === 0);
        for (const leaf of leaves) {
          const text = (leaf.textContent ?? '').replace(/\s+/g, ' ').trim();
          if (!text) continue;
          if (!size) size = sizeIn(text);
          if (!seeders || !leechers) {
            // 中文站写「12 做种」，英文站（Unit3D 等）写「12 Seeders」/「3 Leechers」
            const seeded = text.match(/(\d[\d.,]*)\s*(?:个)?(?:做种|种子|seeds?|seeders?)/i);
            const leeched = text.match(/(\d[\d.,]*)\s*(?:个)?(?:下载|吸血|leech(?:ers?)?|peers?)/i);
            if (seeded && !seeders) seeders = seeded[1];
            if (leeched && !leechers) leechers = leeched[1];
          }
          if (size && seeders && leechers) break;
        }
        if (size && seeders && leechers) break;
      }
    }
    // 纯组行（链接只有 id= 没有 torrentid=）且同组已有带统计的种子行时跳过：组行只是影片
    // 标题行或全组汇总行，真实数据在同组的种子行里（GPW 的组行没统计、Anthelion 的组行是
    // Max/合计，两种情况留着都会出一条与种子行重复、数字还虚高的废结果）
    if (!/torrentid=/.test(href)) {
      const groupId = href.match(/[?&]id=(\d+)/)?.[1];
      if (groupId && groupsWithTorrentRows.has(groupId)) continue;
    }
    let subtitleText = rowSubtitle || extractRowSubtitle(anchor, title, isGazelleTorrent);
    // 副标题里若重复出现标题（发布名），去掉：兼容无年份的发布名（cleanSubtitle 的年份规则覆盖不到）
    if (subtitleText) subtitleText = cleanSubtitle(stripTitleFromSubtitle(subtitleText, title)).slice(0, 160) || undefined;
    // HDBits 的名称格剔掉链接后只剩「new (, , )」这种脏副标题，同时海报 / IMDb 评分 / 优惠旗标
    // 都写在同一个格里，整格按站点结构重写
    const nameExtras = site.architecture === 'hdbits' ? hdbitsNameCellExtras(anchor) : null;
    if (nameExtras) {
      subtitleText = nameExtras.subtitleText;
      imdbId = nameExtras.imdbId ?? imdbId;
      posterUrl = nameExtras.posterUrl;
      imdbRating = nameExtras.imdbRating;
      imdbVotes = nameExtras.imdbVotes;
    }
    const facets = extractFacets(title);
    // 字幕/分辨率/来源常写在副标题而非主标题，主标题没识别到时回退到副标题
    if (subtitleText) {
      if (!facets.resolution || !facets.source) {
        const subFacets = extractFacets(subtitleText);
        if (!facets.resolution && subFacets.resolution) facets.resolution = subFacets.resolution;
        if (!facets.source && subFacets.source) facets.source = subFacets.source;
      }
      if (!facets.subtitle) facets.subtitle = detectSubtitle(subtitleText);
    }
    if (!facets.group && rowTeamName) facets.group = rowTeamName;
    if (!facets.group && subtitleText) facets.group = extractGroup(subtitleText);
    hits.push({
      siteId: site.id,
      siteName: site.name,
      title,
      link: absolute(href, origin),
      downloadUrl: row ? (() => {
        const links = searchDownloadLinks(row.outerHTML, absolute(href, origin));
        return links.length === 1 ? links[0] : undefined;
      })() : undefined,
      groupTitle,
      publishedAt: torrentPublishedAt(row, extendedFamilyOf(site) === 'xbtit'),
      completed: rowCompleted(row),
      official: row?.querySelector('[title="官方"], [title="官组"], .official') ? true : undefined,
      promotion: row?.querySelector('.free, .freeleech, .twoupfree') ? '免费' : undefined,
      size,
      seeders,
      leechers,
      resolution: facets.resolution,
      group: facets.group,
      subtitle: facets.subtitle,
      subtitleText,
      source: facets.source,
      posterUrl,
      imdbId,
      imdbRating,
      imdbVotes,
      doubanId,
      doubanRating,
    });
    if (hits.length >= 30) break;
  }
  return hits;
}

/**
 * KaraGarga（AbstractPrivateSite 血统）结果行：PTD karagarga.ts 直接给了列号，
 * 比通用「首个体积 + 末两个数字」启发式可靠。该站表头固定为
 *   1 分类图 | 2 Title | 3 Dir/Artist | 4 Yr | 5 Genres | 6 Flag | 7 Comm | 8 Upper |
 *   9 Added | 10 Files | 11 Size | 12 Got | 13 Sd | 14 Lch | 15 操作
 * 副标题按 PTD 的 getRowSubTitle 组：导演 / 年份 / 国家 / 流派 / 字幕。
 */
function karagargaRows(doc: Document, origin: string): SearchHit[] {
  const hits: SearchHit[] = [];
  const seen = new Set<string>();
  for (const row of Array.from(doc.querySelectorAll('tr'))) {
    // 页面里还有公告表 / 左侧导航表也带 details.php 链接，只有列数够 13 且第 11 列是体积的
    // 才是真正的种子行（表头列序见函数注释）
    if (row.children.length < 13) continue;
    const cell = (index: number): string => {
      const node = row.children[index - 1];
      return node ? (node.textContent ?? '').replace(/\s+/g, ' ').trim() : '';
    };
    const anchor = row.querySelector('a[href^="details.php?id="]');
    if (!anchor) continue;
    const id = (anchor.getAttribute('href') ?? '').match(/details\.php\?id=(\d+)/i)?.[1];
    if (!id || seen.has(id)) continue;
    // 第 11 列必须是体积：公告表 / 导航表也带 details.php 链接，靠这条排掉
    if (!sizeIn(cell(11))) continue;
    seen.add(id);
    const title = (anchor.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!title) continue;
    // 副标题五段（PTD karagarga.ts getRowSubTitle）：导演 td3、年份 td4、
    // 国家 td6 的国旗 img title、流派 td5、标题格里的字幕 span
    const titleCell = row.children[1];
    // 流派格里多个流派用 <br> 分隔，取链接文本逐个拼（直接取单元格文本会粘成一个词）
    const genres = Array.from(row.children[4]?.querySelectorAll('a[href^="browse.php?genre="]') ?? [])
      .map((node) => (node.textContent ?? '').trim())
      .filter(Boolean)
      .join(' / ');
    const country = row.children[5]?.querySelector('a[href^="browse.php?country="] img')?.getAttribute('title') ?? '';
    // 字幕写在 <span style="color:#555;font-size:95%">Subs: En, It</span>，不是标题那个 span
    const subs = Array.from(titleCell?.querySelectorAll('span') ?? [])
      .map((node) => (node.textContent ?? '').replace(/\s+/g, ' ').trim())
      .find((text) => /^subs:/i.test(text)) ?? '';
    const parts = [cell(3), cell(4), country, genres, subs].filter(Boolean);
    const subtitleText = parts.join(' / ') || undefined;
    // 分类取流派图的 title（"Movie: 27" → Movie），是卡片筛选信息的唯一来源。
    // 注意只认第一列的分类图：标题格里也有 imdb 链接的 img（title="link"），会顶掉真正的分类
    const category = row.children[0]?.querySelector('a[href^="browse.php?genre="] img')
      ?.getAttribute('title')?.split(':')[0]?.trim();
    const tags = karagargaRowTags(row);
    const facets = extractFacets(title);
    if (!facets.subtitle && subtitleText) facets.subtitle = detectSubtitle(subtitleText);
    hits.push({
      siteId: '', siteName: '',
      title,
      link: absolute(anchor.getAttribute('href') ?? '', origin),
      size: sizeIn(cell(11)),
      seeders: cell(13).replace(/[^\d]/g, '') || undefined,
      leechers: cell(14).replace(/[^\d]/g, '') || undefined,
      completed: torrentCompleted(cell(12)),
      publishedAt: torrentPublishedAt(row),
      resolution: facets.resolution,
      group: facets.group,
      subtitle: facets.subtitle,
      subtitleText,
      source: facets.source,
      promotion: tags.length ? tags.join(' / ') : undefined,
      imdbId: karagargaImdbId(row),
      genres: category,
    });
    if (hits.length >= 30) break;
  }
  return hits;
}

/** KaraGarga 行的 IMDb 编号：详情格里的 imdb.com/title/tt… 链接 */
function karagargaImdbId(row: Element): string | undefined {
  const anchor = row.querySelector('a[href*="imdb.com/title/tt"]');
  const href = anchor?.getAttribute('href') ?? '';
  return href.match(/tt\d{5,}/i)?.[0]?.toLowerCase();
}

/** KaraGarga 旗标：PTD karagarga.ts 的 tags 选择器 + freeleechrow / featuredrow 行类 */
function karagargaRowTags(row: Element): string[] {
  const tags: string[] = [];
  if (/\bfreeleechrow\b/.test(row.className)) tags.push('Free');
  if (/\bfeaturedrow\b/.test(row.className)) tags.push('Featured');
  if (row.querySelector("span:not([title])") && /\bNEW!\b/.test(row.textContent ?? '')) tags.push('New');
  if (row.querySelector("span[title*='dead torrent back to life']")) tags.push('Bumped');
  if (row.querySelector("img[title^='CURRENT']")) tags.push('MoM');
  if (/\bdeadrow\b/.test(row.className)) tags.push('Dead');
  return tags;
}

/**
 * PTP PageData → SearchHit。站点直接把海报、IMDb 评分/票数、年份给了，
 * 比抓详情页再解析省一轮请求；画质描述原文作为副标题，供字幕/制作组识别。
 */
function ptpPageDataHits(site: StoredSite, data: PtpPageData): SearchHit[] {
  const origin = siteOrigin(site);
  const hits: SearchHit[] = [];
  for (const movie of data.movies) {
    for (const torrent of movie.torrents) {
      const title = torrent.releaseName || movie.title;
      if (!title) continue;
      const facets = extractFacets(title);
      const subtitleText = torrent.quality || undefined;
      // 画质描述里常带字幕信息（「With Commentary」之外的部分），主标题没识别到时回退
      if (!facets.subtitle && subtitleText) facets.subtitle = detectSubtitle(subtitleText);
      hits.push({
        siteId: site.id,
        siteName: site.name,
        title,
        link: absolute(torrent.href, origin),
        size: torrent.size,
        seeders: torrent.seeders,
        leechers: torrent.leechers,
        completed: torrent.snatched,
        publishedAt: torrent.publishedAt,
        resolution: facets.resolution,
        group: facets.group,
        subtitle: facets.subtitle,
        subtitleText,
        source: facets.source,
        posterUrl: movie.cover,
        imdbId: movie.imdbId,
        imdbRating: movie.imdbRating,
        imdbVotes: movie.imdbVotes,
        year: movie.year,
      });
      if (hits.length >= 30) return hits;
    }
  }
  return hits;
}

/** 顶栏用户信息字段：userdetails 行式解析缺失时的兜底来源 */
export interface InfoBarStats {
  uploaded?: string;
  downloaded?: string;
  ratio?: string;
  invites?: string;
  bonus?: string;
  level?: string;
  username?: string;
  /** 顶栏直接给出的做种数（Unit3D 的 ratio-bar__seeding） */
  seedingCount?: number;
}

/** 元素可见文本：剔除 script/style，避免 JS 字符串混进作用域 */
function visibleText(root: Element | null): string {
  if (!root) return '';
  const clone = root.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('script, style').forEach((node) => node.remove());
  return (clone.textContent ?? '').replace(/\s+/g, ' ');
}

/** 顶栏用户信息特征：欢迎语或任一统计标签（用于判断容器是不是顶栏） */
const BAR_HINT_RE = /欢[迎迎]|Welcome back|分享率|上[传傳]量|下[载載]量|邀请|魔力|积分|猫粮|貓糧|茉莉|Karma|Bonus|Level/i;

/** 顶栏用户信息作用域：已知容器（NexusPHP 的 #info_block、HDChina 主题的 .userinfo）优先，
 *  否则取正文「欢迎」标记起 800 字符；都没有返回 null（调用方回退整页正则）。
 *  顶栏之后就是搜索表单（类型/地区/数字标签），整页正则会抢到做种积分、流量排名、
 *  脚本里的 ratio 等噪声，兜底取数必须限定在这个作用域内 */
function infoBarScopeText(doc: Document): string | null {
  for (const selector of ['#info_block', '.userinfo', '.userbar']) {
    const block = doc.querySelector(selector);
    if (!block) continue;
    const text = visibleText(block);
    // 只有自链接、没有统计内容的容器不算顶栏（合成页面/局部片段）
    if (text && BAR_HINT_RE.test(text)) return text.slice(0, 800);
  }
  const body = visibleText(doc.body);
  const welcome = body.match(/欢[迎迎][回来]?|Welcome back/i);
  return welcome ? body.slice(welcome.index ?? 0, (welcome.index ?? 0) + 800) : null;
}

/** 顶栏字段正则：标签与数字之间只容忍有限非数字字符，防止跨到别的数字上 */
const UPLOADED_BAR_RE = /[上傳][传傳]量?[^\d]{0,14}([\d.,]+\s*[KMGT]?i?B)/i;
const DOWNLOADED_BAR_RE = /[下載][载載]量?[^\d]{0,14}([\d.,]+\s*[KMGT]?i?B)/i;
const RATIO_BAR_RE = /分享率[^\d]{0,14}(\d[\d.]*|∞|Inf)/i;
const INVITES_BAR_RE = /邀请[^\d]{0,14}(\d+)/i;
const LEVEL_BAR_RE = /等[级級][：:]?\s*\[?([^\]\s]{1,20})/i;
/** 魔力/积分叫法各异（魔力值/猫粮/茉莉/Karma…），顶栏还同时有「做种积分」：
 *  具体叫法前置，裸「积分」放最后且排除做种积分 */
const BONUS_BAR_RES = [
  /魔[力励][值念]?[^\d]{0,14}(\d[\d.,]*)/i,
  /(?:猫粮|貓糧)[^\d]{0,16}(\d[\d.,]*)/i,
  /茉莉[^\d]{0,10}(\d[\d.,]*)/i,
  /Karma Points?[^\d]{0,10}(\d[\d.,]*)/i,
  /Bonus[^\d]{0,10}(\d[\d.,]*)/i,
  /[^种做]积分[^\d]{0,10}(\d[\d.,]*)/i,
];

/** 解析顶栏用户信息（上传/下载/分享率/邀请/魔力/等级） */
export function parseInfoBar(html: string): InfoBarStats {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // Audiences 顶栏是语义 class 且统计卡片「值在前、标签在后」：先走专用解析，
  // 否则通用正则会从「上传量 1.142 TB 下载量」里把下载量当成上传量
  const audiences = parseAudiencesTopBar(html);
  if (audiences.uploaded || audiences.ratio) {
    return {
      uploaded: audiences.uploaded,
      downloaded: audiences.downloaded,
      ratio: audiences.ratio,
      invites: audiences.invites,
      bonus: audiences.bonus,
      level: audiences.level,
      seedingCount: audiences.seeding != null ? Number(audiences.seeding) : undefined,
    };
  }
  // BlueBird 等站点的右上角弹出个人资料卡 (#pr-me)
  const prMe = doc.querySelector('#pr-me');
  if (prMe) {
    const normRuSize = (raw: string): string => raw
      .replace(/\u00a0/g, ' ')
      .replace(/(\d),(\d)/g, '$1.$2')
      .replace(/ТБ/gi, 'TB')
      .replace(/ГБ/gi, 'GB')
      .replace(/МБ/gi, 'MB')
      .replace(/КБ/gi, 'KB')
      .replace(/\bБ\b/gi, 'B')
      .replace(/\s+/g, ' ')
      .trim();
    const barItems = Array.from(prMe.querySelectorAll('.me-bars > div'));
    const upEl = barItems.find((el) => el.querySelector('i.up')) ?? barItems[0];
    const dnEl = barItems.find((el) => el.querySelector('i.down')) ?? barItems[1];
    const upRaw = (upEl?.querySelector('.bl b')?.textContent ?? '').trim();
    const dnRaw = (dnEl?.querySelector('.bl b')?.textContent ?? '').trim();
    const upVal = upRaw ? normRuSize(upRaw) : undefined;
    const dnVal = dnRaw ? normRuSize(dnRaw) : undefined;
    const level = (prMe.querySelector('.me-cls .me-pill span')?.textContent ?? '').trim() || undefined;
    if (upVal || dnVal || level) {
      return { uploaded: upVal, downloaded: dnVal, level };
    }
  }
  const scope = infoBarScopeText(doc);
  if (!scope) return {};
  return {
    uploaded: firstMatch(scope, [UPLOADED_BAR_RE, /Uploaded[^\d]{0,14}([\d.,]+\s*[KMGT]?i?B)/i]),
    downloaded: firstMatch(scope, [DOWNLOADED_BAR_RE, /Downloaded[^\d]{0,14}([\d.,]+\s*[KMGT]?i?B)/i]),
    ratio: firstMatch(scope, [RATIO_BAR_RE, /Ratio[^\d]{0,14}(\d[\d.]*|∞|Inf)/i]),
    invites: firstMatch(scope, [INVITES_BAR_RE, /Invites?[^\d]{0,14}(\d+)/i]),
    bonus: firstMatch(scope, BONUS_BAR_RES),
    level: firstMatch(scope, [LEVEL_BAR_RE, /Level[：:]?\s*\[?([^\]\s]{1,20})/i]),
  };
}

/** 解析用户资料（NexusPHP 优先）
 *  主体用 PT-depiler 同款行式解析：td.rowhead 行名单元格 + 右侧值单元格，
 *  比全文正则抗噪（页面别处的数字不会抢匹配）；行式无结果时回退全文正则。
 *  「传输」行一个值单元格里同时含上传量/下载量/分享率；北洋园等站上传量独立成行。 */
/**
 * KaraGarga（PTD karagarga.ts userInfo.process）两步：
 *  1) /                       → a[title='click to see your details page'] 拿 id / name
 *  2) /userdetails.php?id=<id> → td.rowhead 右侧值单元格拿上传/下载/分享率/等级/加入时间
 *  3) /current.php?id=<id>    → table#browse 里带 details.php?id= 的行数即做种数
 * 顶栏只写「Ratio: Inf. (↑35.44GB w/7.57GB bonus ↓0.00B)」，通用整页正则会从括号里
 * 刮出 35.44 当分享率、0.00 当魔力，所以这两项必须按 rowhead 取。
 */
export function parseKaragargaUserInfo(html: string): UserStats | null {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: UserStats = { userId: null };
  /** rowhead 右侧的值单元格；KG 把标签写成 "Join&nbsp;date" 这种带 nbsp 的形式 */
  const rowCell = (label: RegExp): string | null => {
    for (const head of Array.from(doc.querySelectorAll('td.rowhead'))) {
      const text = (head.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (!label.test(text)) continue;
      const value = head.nextElementSibling;
      const cell = (value?.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (cell) return cell;
    }
    return null;
  };
  const uploaded = rowCell(/^Uploaded$/);
  if (uploaded) out.uploaded = sizeIn(uploaded) ?? uploaded;
  const downloaded = rowCell(/^Downloaded$/);
  if (downloaded) out.downloaded = sizeIn(downloaded) ?? downloaded;
  // 分享率：资料页没有 Share ratio 行，只在顶栏写「Ratio: Inf. (↑35.44GB w/7.57GB bonus ↓0.00B)」
  const ratio = rowCell(/^Share ratio$/) ?? (doc.body?.textContent ?? '').match(/Ratio:\s*(∞|Inf\.?\d*|[\d.]+)/i)?.[0].replace(/^Ratio:\s*/i, '');
  if (ratio) out.ratio = firstRatioIn(ratio);
  const bonus = rowCell(/^Bonus$/);
  if (bonus) out.bonus = sizeIn(bonus) ?? bonus;
  const level = rowCell(/^Class$/);
  if (level) out.level = level;
  const join = rowCell(/^Join date$/);
  if (join) out.joinTime = join.split(' (')[0]!.trim();
  const invites = rowCell(/^Invitations$/);
  if (invites) {
    // 「0 (Max. 0)」：可用邀请数取 Max 后的数字，已发的取括号前那个
    const available = invites.match(/Max\.?\s*(\d+)/i);
    out.invites = available ? available[1]! : invites.match(/\d+/)?.[0];
  }
  // 顶栏的「Hi <name>」自链接：jsdom 不认 :last 伪类，取集合最后一个
  const selfLinks = Array.from(doc.querySelectorAll("a[title='click to see your details page']"));
  const selfLink = selfLinks[selfLinks.length - 1];
  const id = (selfLink?.getAttribute('href') ?? '').match(/[?&]id=(\d+)/)?.[1];
  if (id) out.userId = id;
  if (selfLink && !out.username) out.username = (selfLink.textContent ?? '').trim() || undefined;
  return Object.keys(out).length ? out : null;
}

/** KaraGarga 做种页 /current.php?id=<id>：table#browse 里每个带详情链接的行就是一粒在做种 */
export function parseKaragargaSeeding(html: string): { count: number; volume: string } {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const table = doc.querySelector('table#browse');
  if (!table) return { count: 0, volume: formatSize(0) };
  const rows = Array.from(table.querySelectorAll('tr')).filter((row) => row.querySelector('a[href^="details.php?id="]'));
  // 体积列与搜索结果同一套列序：第 11 列
  const volume = rows.reduce((total, row) => {
    const node = row.children[10];
    return total + (node ? (parseSize((node.textContent ?? '').replace(/\s+/g, ' ').trim()) ?? 0) : 0);
  }, 0);
  return { count: rows.length, volume: formatSize(volume) };
}

/**
 * HDBits（PTD hdbits.ts userInfo.process）：/index.php 拿 id/name，
 * /userdetails.php?id=<id> 的 rowhead / heading 两类行拿其余字段。
 * 该站把「Uploaded torrents / Currently seeding / Bonus per hour」放在 td.heading 行里，
 * 只认 td.rowhead 会整块漏掉；Bonus 是「3,636,260.572 (4,170,860.572 ever)」，
 * 取括号前的原值而不是四舍五入后的整数。
 */
export function parseHdbitsUserInfo(html: string): UserStats | null {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: UserStats = { userId: null };
  /** rowhead 与 heading 两种标签行都认：站点把统计项分成了这两类 */
  const rowCell = (label: RegExp): string | null => {
    for (const head of Array.from(doc.querySelectorAll('td.rowhead, td.heading'))) {
      const text = (head.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (!label.test(text)) continue;
      const value = head.nextElementSibling;
      const cell = (value?.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (cell) return cell;
    }
    return null;
  };
  const uploaded = rowCell(/^Uploaded$/);
  if (uploaded) out.uploaded = sizeIn(uploaded.split('(')[0]!) ?? uploaded;
  const downloaded = rowCell(/^Downloaded$/);
  if (downloaded) out.downloaded = sizeIn(downloaded.split('(')[0]!) ?? downloaded;
  const ratio = rowCell(/^Share ratio$/);
  if (ratio) out.ratio = firstRatioIn(ratio);
  // Bonus 保留小数：站点显示 3,636,260.572，取整就丢了精度
  const bonus = rowCell(/^Bonus$/);
  if (bonus) out.bonus = bonus.split('(')[0]!.replace(/,/g, '').trim() || bonus;
  const level = rowCell(/^Class$/);
  if (level) out.level = level;
  const join = rowCell(/^JOIN date$/);
  if (join) out.joinTime = join.split(' (')[0]!.trim();
  const seedingSize = rowCell(/^Seeding size \(total\)$/);
  if (seedingSize) out.seedingSize = sizeIn(seedingSize) ?? seedingSize;
  // 这些格子里可能有多组数字（「Completed torrents - 1500 [Show not seeding] - 1500」），只取第一组
  const firstCount = (text: string | null): number | undefined => {
    if (text == null) return undefined;
    return Number(text.replace(/,/g, '').match(/\d+/)?.[0] ?? '') || 0;
  };
  const seeding = rowCell(/^Currently seeding$/);
  if (seeding != null) out.seedingCount = firstCount(seeding);
  const uploads = rowCell(/^Uploaded torrents$/);
  if (uploads != null) out.uploads = firstCount(uploads);
  const snatches = rowCell(/^Completed torrents$/);
  if (snatches != null) out.snatches = firstCount(snatches);
  const bonusPerHour = rowCell(/^Bonus per hour$/);
  if (bonusPerHour) out.bonusPerHour = bonusPerHour.replace(/[^\d.]/g, '') || undefined;
  // 邀请：页脚写「[Given] - 0 : [Available] - 4」，可用数比已发数有意义
  const inviteRow = rowCell(/^Invites$/);
  if (inviteRow) {
    const available = inviteRow.match(/\[Available\][^\d]*(\d+)/i);
    out.invites = available ? available[1]! : inviteRow.match(/\d+/)?.[0];
  }
  const selfLink = doc.querySelector("a[href*='userdetails.php']");
  const id = (selfLink?.getAttribute('href') ?? '').match(/[?&]id=(\d+)/)?.[1];
  if (id) out.userId = id;
  if (selfLink && !out.username) out.username = (selfLink.textContent ?? '').trim() || undefined;
  return Object.keys(out).length ? out : null;
}

/** 分享率片段：站点可能写 Inf. / ∞ / 258.899，也可能把上传量跟在后面，只取第一段 */
function firstRatioIn(text: string): string {
  const hit = text.match(/(?:∞|Inf\.?\d*|\d[\d.]*)/i);
  return hit ? hit[0]!.replace(/\.$/, '') : text;
}

/**
 * inTheShadow（shadowthein.net）：NexusPHP 变体，用户资料表是 td.row2 标签 + td.row3 值
 *（PTD 目录没有该站，结构来自离线页面核对）：
 *  - 字段只有 Total traffic（=上传量）/ Karma（=积分）/ Tracker Class（=等级）/ Join Date /
 *    Invites / Snatched Torrents，没有 Downloaded 与 Ratio——站点本身不显示这两项；
 *  - 做种数在顶栏：img[alt='Torrents seeding'] 右侧 span.smallfont 的数字，
 *    没有 getusertorrentlist.php 链接，通用 parseTopBarSeeding 取不到；
 *  - 行式解析（标签格右侧值格）比全文正则抗噪，与 KG / HDB 专用解析同思路。
 */
export function parseIntheshadowUserInfo(html: string): UserStats | null {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: UserStats = { userId: null };
  /** row2 标签格右侧的 row3 值格 */
  const rowCell = (label: RegExp): string | null => {
    for (const head of Array.from(doc.querySelectorAll('td.row2'))) {
      const text = (head.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (!label.test(text)) continue;
      const value = head.nextElementSibling;
      const cell = (value?.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (cell) return cell;
    }
    return null;
  };
  // 「Total traffic」行就是上传量（站点不显示下载量与分享率）
  const traffic = rowCell(/^Total traffic$/);
  if (traffic) out.uploaded = sizeIn(traffic) ?? traffic;
  // Karma 保留小数：站点显示 3257325.4，取整就丢了精度
  const bonus = rowCell(/^Karma$/);
  if (bonus) out.bonus = bonus.replace(/,/g, '').trim() || undefined;
  const level = rowCell(/^Tracker Class$/);
  if (level) out.level = level;
  const join = rowCell(/^Join Date$/);
  if (join) out.joinTime = join.split(' (')[0]!.trim();
  // 邀请：「[Invited users] - 0 | [Available] - 0」，可用数比已发数有意义
  const invites = rowCell(/^Invites$/);
  if (invites) {
    const available = invites.match(/\[Available\][^\d]*(\d+)/i);
    out.invites = available ? available[1]! : invites.match(/\d+/)?.[0];
  }
  // 完成数：「1539 - You need javascript to see the list」，只取第一组数字
  const snatched = rowCell(/^Snatched Torrents$/);
  if (snatched != null) {
    out.snatches = Number(snatched.replace(/,/g, '').match(/\d+/)?.[0] ?? '') || 0;
  }
  // 顶栏做种数：img[alt='Torrents seeding'] 右侧的 span.smallfont
  const seedingImg = doc.querySelector("img[alt='Torrents seeding']");
  const seedingHit = (seedingImg?.nextElementSibling?.textContent ?? '').replace(/,/g, '').match(/\d+/);
  if (seedingHit) out.seedingCount = Number(seedingHit[0]);
  // 自链接：顶栏「Welcome back, <a href='/userdetails.php?id=5340'>用户名</a>」
  const selfLink = doc.querySelector("a[href*='userdetails.php?id=']");
  const id = (selfLink?.getAttribute('href') ?? '').match(/[?&]id=(\d+)/)?.[1];
  if (id) out.userId = id;
  if (selfLink && !out.username) out.username = (selfLink.textContent ?? '').trim() || undefined;
  return Object.keys(out).length ? out : null;
}

/**
 * Audiences（audiences.me，NexusPHP）用户资料页：站点整套换成「ud-」主题，统计卡片全是
 * 「值在前、标签在后」，且没有 td.rowhead 行式表格——通用「标签 → 后面第一个数字」的正则
 * 在这版版式下必然抓错（离线页面实测）：
 *   上传量 1.142 TB 下载量 4.869 分享率 263454.9 爆米花
 *     → 上传量拿到 1.142 TB（其实是下载量）、分享率拿到 263454.9（其实是爆米花）。
 * 三个可信数据源，按信息详细程度依次取：
 *   1) .ud-card 里的 .ud-row__label + .ud-row__value（「传输与时间」卡，字段最全）
 *   2) .ud-stats 里的 .ud-stat__value + .ud-stat__label（hero 统计卡，同样是值在前）
 *   3) 顶栏 .site-userbar__compact-metric--{ratio,uploaded,downloaded,bonus,active}（任意页面都有）
 * 另有一份 data-uploader-stats 的 JSON（上传量/下载量/爆米花/做种积分，没有分享率），
 * 由 parseAudiencesTopBar 一并解析，作为第 4 来源。
 * 坑：「做种积分」不是魔力值，bonus 只认「爆米花」；「种子合规积分」也不是。
 */
export function parseAudiencesUserInfo(html: string): UserStats | null {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, noscript, template').forEach((node) => node.remove());
  const out: UserStats = { userId: null };
  const text = (node: Element | null | undefined): string =>
    (node?.textContent ?? '').replace(/[\u00a0]/g, ' ').replace(/\s+/g, ' ').trim();
  /** 去千分位后取第一段体积；「1,234.5 GB」不能被逗号截成 1 */
  const sizeIn = (value: string): string | undefined =>
    value.replace(/,/g, '').match(/(\d[\d.]* ?[ZEPTGMK]?i?B)/i)?.[1]?.replace(/\s+/g, ' ');
  const numberIn = (value: string): string | undefined => value.replace(/,/g, '').match(/\d[\d.]*/)?.[0];

  // 1) .ud-row：标签格 + 值格，NexusPHP 行式结构的 div 版（「传输与时间」「账号信息」两张卡）
  const rowValue = (pattern: RegExp, exclude?: RegExp): string | null => {
    for (const head of Array.from(doc.querySelectorAll('.ud-row__label'))) {
      const label = text(head);
      if (!pattern.test(label) || exclude?.test(label)) continue;
      const cell = text(head.closest('.ud-row')?.querySelector('.ud-row__value'));
      if (cell) return cell;
    }
    return null;
  };
  const uploaded = sizeIn(rowValue(/上[传傳]量/) ?? '');
  if (uploaded) out.uploaded = uploaded;
  const downloaded = sizeIn(rowValue(/下[载載]量/) ?? '');
  if (downloaded) out.downloaded = downloaded;
  const ratio = firstRatioIn(rowValue(/分享率|分享|比率|Ratio/i) ?? '');
  if (ratio && ratio !== 'Inf') out.ratio = ratio;
  // 魔力值站内叫「爆米花」；同一张卡里还有「做种积分」「种子合规积分」，都不是魔力值
  const bonus = numberIn(rowValue(/爆米花|魔力|积分|Karma|Bonus/i, /做种|做種|Seeding|合规/) ?? '');
  if (bonus) out.bonus = bonus;
  const invites = numberIn(rowValue(/邀请|Invites/i) ?? '');
  if (invites) out.invites = invites;

  // 2) .ud-stat：hero 统计卡，值在前标签在后（ud-row 缺失时的第二来源）
  const statValue = (pattern: RegExp, exclude?: RegExp): string | null => {
    for (const card of Array.from(doc.querySelectorAll('.ud-stat'))) {
      const label = text(card.querySelector('.ud-stat__label'));
      if (!pattern.test(label) || exclude?.test(label)) continue;
      const value = text(card.querySelector('.ud-stat__value'));
      if (value) return value;
    }
    return null;
  };
  out.uploaded ??= sizeIn(statValue(/上[传傳]量/) ?? '');
  out.downloaded ??= sizeIn(statValue(/下[载載]量/) ?? '');
  out.ratio ??= firstRatioIn(statValue(/分享率|分享|比率|Ratio/i) ?? '');
  out.bonus ??= numberIn(statValue(/爆米花|魔力|积分|Karma|Bonus/i, /做种|做種|Seeding/) ?? '');
  out.invites ??= numberIn(statValue(/邀请|Invites/i) ?? '');

  // 3) 顶栏语义 class（含 data-uploader-stats JSON）：任意页面都有，最后兜底
  const bar = parseAudiencesTopBar(html);
  out.uploaded ??= bar.uploaded;
  out.downloaded ??= bar.downloaded;
  out.ratio ??= bar.ratio;
  out.bonus ??= bar.bonus;
  out.invites ??= bar.invites;
  out.level ??= bar.level;
  if (out.seedingCount == null && bar.seeding != null) out.seedingCount = Number(bar.seeding);

  // 等级在 hero 徽章里：「(杰出公民)Veteran User」
  const cls = text(doc.querySelector('.ud-hero__badges .ud-class'));
  if (cls && !out.level) out.level = cls.slice(0, 24);
  // 加入日期：hero meta 的「加入日期：2021-12-16 10:24:38 (4年11月前)」，只取时间戳
  const join = text(doc.querySelector('.ud-hero__meta'));
  const joinHit = join.match(/加入日期：([\d-]+ [\d:]+)/);
  if (joinHit && !out.joinTime) out.joinTime = joinHit[1]!;
  // 自链接：hero 名字与顶栏头像都指向 userdetails.php?id=<uid>
  const selfLink = doc.querySelector('a[href*="userdetails.php?id="]');
  const idMatch = selfLink?.getAttribute('href')?.match(/userdetails\.php\?id=(\d+)/);
  if (idMatch && !out.userId) out.userId = idMatch[1]!;
  if (selfLink && !out.username) {
    const name = text(selfLink.querySelector('b')) || text(selfLink);
    if (name) out.username = name;
  }
  return Object.keys(out).length ? out : null;
}

export function parseUserInfo(site: StoredSite, html: string): UserStats | null {
  // KaraGarga / HDBits 的标签行结构固定（PTD 给了精确选择器），专用解析比通用正则可靠
  if (site.architecture === 'karagarga') return parseKaragargaUserInfo(html);
  if (site.architecture === 'hdbits') return parseHdbitsUserInfo(html);
  // inTheShadow（shadowthein.net）：row2/row3 资料表 + 固定字段集，通用规则拿不到，走专用解析
  if (siteReadProfile(site).userInfo === 'intheshadow') return parseIntheshadowUserInfo(html);
  // Audiences（audiences.me）：ud- 主题资料页，统计是「值在前、标签在后」的卡片，走专用解析
  if (siteReadProfile(site).userInfo === 'audiences') return parseAudiencesUserInfo(html);
  const profile = siteReadProfile(site);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // 必须用可见文本：body.textContent 会把内联 <script> 里的 JSON 也算进来，
  // 里面的 \u0022（转义引号）会被下面的统计正则当成数字，产出 ratio="0022" 这种噪声
  const text = visibleText(doc.body);
  if (!text) return null;
  // Unit3D 顶栏统计条：class 名即语义，优先于下面的通用规则。
  // 这些站没有 #info_block / td.rowhead，通用正则只能在整页文本里刮，必然抓到噪声
  const unit3d = extendedFamilyOf(site) === 'unit3d' ? parseUnit3dRatioBar(html) : {};
  // 私站顶栏统计条（XBTIT / TorrentLeech / 星空 / ExoticaZ / IPTorrents）：
  // 这些站没有 td.rowhead 行式结构，顶栏是唯一可信来源，与 unit3d 同优先级
  const topBar = parseSiteTopBar(site, html);
  // 兜底正则的作用域：有顶栏时只取顶栏片段，否则整页文本会抢到做种积分/流量排名等噪声
  const fallbackText = infoBarScopeText(doc) ?? text;

  /** 行名单元格（rowhead）右侧的值单元格：NexusPHP 用户资料表格的标准结构 */
  const rowCell = (labels: string[], exclude?: RegExp): HTMLElement | null => {
    if (!labels.length) return null;
    for (const head of Array.from(doc.querySelectorAll('td.rowhead'))) {
      const label = (head.textContent ?? '').trim();
      if (exclude?.test(label)) continue;
      if (!labels.some((item) => label.includes(item))) continue;
      if (head.nextElementSibling instanceof HTMLElement) return head.nextElementSibling;
    }
    return null;
  };
  const cellText = (cell: HTMLElement | null): string | null =>
    cell ? ((cell.textContent ?? '').replace(/\s+/g, ' ').trim() || null) : null;
  /** 在值单元格文本里按标签取后面的体积，如「上传量：1.23 TB」→ 1.23 TB */
  const sizeAfter = (value: string | null, label: string): string | undefined => {
    if (!value) return undefined;
    const hit = value.replace(/,/g, '').match(new RegExp(`(?:${label}).+?([\\d.]+ ?[ZEPTGMK]?i?B)`, 'i'));
    return hit?.[1];
  };
  const firstSize = (value: string | null): string | undefined => {
    if (!value) return undefined;
    return value.replace(/,/g, '').match(/(\d[\d.]* ?[ZEPTGMK]?i?B)/i)?.[1];
  };
  const numberIn = (value: string | null): string | undefined => {
    if (!value) return undefined;
    return value.replace(/,/g, '').match(/\d[\d.]*/)?.[0];
  };

  // Gazelle / Luminance 用户页：统计盒（div 标题 + ul.stats，PTP 新版是 panel__body > ul.list）。
  // 必须按盒取——Community 盒里也有「Uploaded: 45」（上传个数），全文正则会抓错
  const gz = parseGazelleUserPage(html);

  // 「传输」行：上传量/下载量/分享率在同一个值单元格里
  const transfer = cellText(rowCell(profile.transferLabels ?? ['传输', '傳送', 'Transfers']));
  const uploaded = topBar.uploaded ?? unit3d.uploaded
    ?? sizeAfter(transfer, '上[传傳]量|Uploaded')
    ?? firstSize(cellText(rowCell(profile.uploadedLabels ?? [])))
    ?? gz?.uploaded
    ?? firstMatch(fallbackText, [UPLOADED_BAR_RE, /Uploaded[^\d]{0,14}([\d.,]+\s*[KMGT]?i?B)/i]);
  const downloaded = topBar.downloaded ?? unit3d.downloaded
    ?? sizeAfter(transfer, '下[载載]量|Downloaded')
    ?? gz?.downloaded
    ?? firstMatch(fallbackText, [DOWNLOADED_BAR_RE, /Downloaded[^\d]{0,14}([\d.,]+\s*[KMGT]?i?B)/i]);
  const ratio = topBar.ratio ?? unit3d.ratio
    ?? (transfer?.match(/分享率[^\d]*(\d[\d.]*|∞|Inf)/i) ?? transfer?.match(/Ratio[^\d]*(\d[\d.]*|∞|Inf)/i))?.[1]
    ?? gz?.ratio
    ?? firstMatch(fallbackText, [RATIO_BAR_RE, /Ratio[^\d]{0,14}(\d[\d.]*|∞|Inf)/i]);
  // 魔力/积分：站点叫法各异（魔力值 / 猫粮 / 积分 / Karma Points…），取行内第一个数字；
  // 「做种积分」行不是魔力值，rowCell 要排除
  const bonus = topBar.bonus ?? unit3d.bonus
    ?? numberIn(cellText(rowCell(profile.bonusLabels ?? ['魔力值', 'Karma Points', '魔力', '积分', '魅力值', '沙粒', '星焱'], /做种|做種|Seeding/)))
    ?? gz?.bonus
    ?? firstMatch(fallbackText, BONUS_BAR_RES);
  const invites = topBar.invites ?? unit3d.invites
    ?? numberIn(cellText(rowCell(['邀请', 'Invites'])))
    ?? gz?.invites
    ?? firstMatch(fallbackText, [INVITES_BAR_RE, /Invites?[^\d]{0,14}(\d+)/i]);
  // 等级：优先 img 的 title 属性（NexusPHP 把等级名放在等级图标上），退化取整格文本
  const levelCell = rowCell(['等级', '等級', 'Class']);
  const level = topBar.level || unit3d.level
    || levelCell?.querySelector('img[title]')?.getAttribute('title')?.trim()
    || (levelCell ? (levelCell.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 20) : '')
    || gz?.level
    || firstMatch(fallbackText, [LEVEL_BAR_RE, /Level[：:]?\s*\[?([^\]\s]{1,20})/i]);
  const seedingSize = firstSize(cellText(rowCell(profile.seedingSizeLabels ?? ['做种大小', '做種大小', 'Seeding Size'])))
    ?? gz?.seedingVolume
    ?? topBar.seedingVolume;
  const username = topBar.username ?? unit3d.username ?? firstMatch(fallbackText, [/用户[名名][：:]\s*([^\s]{1,30})/i]) ?? gz?.username;
  // 用户 id 优先取顶栏里的自链接，避免匹配到页面别处（上传者/邻居）的资料链接
  const selfLink = doc.querySelector('#info_block a[href*="userdetails.php?id="], .userinfo a[href*="userdetails.php?id="], .userbar a[href*="userdetails.php?id="]');
  const idMatch = selfLink?.getAttribute('href')?.match(/userdetails\.php\?id=(\d+)/)
    ?? html.match(/userdetails\.php\?id=(\d+)/) ?? html.match(/user\.php\?id=(\d+)/);
  // 扩展架构（私站 / Avistaz / Sunny / TNode / FileList…）模板千差万别，上面的行式与顶栏规则
  // 都可能不命中：用通用「标签 → 值」提取器兜底（dl 的 dt/dd、rowhead、li、纯文本四种结构）
  const labeled = extendedFamilyOf(site) ? parseLabeledStats(html) : {};
  const hasAny = uploaded || downloaded || ratio || bonus || invites || level
    || labeled.uploaded || labeled.downloaded || labeled.ratio
    || topBar.uploaded || topBar.downloaded || topBar.ratio;
  if (!hasAny) return null;
  return {
    userId: gz?.userId ?? topBar.userId ?? idMatch?.[1] ?? null,
    username: username ?? labeled.username,
    uploaded: uploaded ?? labeled.uploaded,
    downloaded: downloaded ?? labeled.downloaded,
    ratio: ratio ?? labeled.ratio,
    bonus: bonus ?? labeled.bonus,
    invites: invites ?? labeled.invites,
    level: level ?? labeled.level,
    seedingSize: seedingSize ?? labeled.seedingVolume,
    seedingCount: topBar.seeding != null ? Number(topBar.seeding)
      : unit3d.seeding != null ? Number(unit3d.seeding)
        : gz?.seedingCount ?? (labeled.seeding != null ? Number(labeled.seeding) : undefined),
  };
}

/** Gazelle JSON 搜索结果 → SearchHit：复用 HTML 路径的 facets/字幕识别，保持卡片字段一致 */
function gazelleHitToSearchHit(site: StoredSite, item: GazelleHit): SearchHit {
  const subtitleText = item.subtitleText
    ? cleanSubtitle(stripTitleFromSubtitle(item.subtitleText, item.title)).slice(0, 160) || undefined
    : undefined;
  const facets = extractFacets(item.title);
  const subFacets = subtitleText ? extractFacets(subtitleText) : {};
  const resolution = facets.resolution ?? subFacets.resolution ?? normalizeResolution(item.resolution);
  const source = facets.source ?? subFacets.source ?? (item.source ? normalizeSource(item.source) : undefined);
  const group = facets.group ?? item.group ?? subFacets.group;
  const subtitle = facets.subtitle ?? (subtitleText ? detectSubtitle(subtitleText) : undefined);
  return {
    siteId: site.id,
    siteName: site.name,
    title: item.title,
    groupTitle: item.groupTitle,
    link: item.link,
    size: item.size,
    seeders: item.seeders,
    leechers: item.leechers,
    completed: item.completed,
    publishedAt: item.publishedAt,
    resolution,
    group,
    subtitle,
    subtitleText,
    source,
    posterUrl: item.posterUrl,
    imdbId: item.imdbId,
    doubanId: item.doubanId,
    promotion: item.promotion,
  };
}

interface GazelleJsonOutcome {
  hits: SearchHit[];
  /** 站点明确返回「没有结果」：此时不必再跑一遍 HTML，避免一次搜索发两次请求。
   *  只对「GET 形态是前端空壳」的扩展站（mTorrent / F3NIX / 朱雀 / SunnyPT）有意义；
   *  Gazelle 家族一律回退 HTML 浏览页，不走这个短路（见 searchSites 里的说明）。 */
  definitive?: boolean;
  /** 需要用户补 API Key 之类的可操作原因（JSON 端点 401/403 时给出） */
  error?: string;
}

/** Gazelle JSON API 搜索：ajax.php?action=browse（GGn 为 api.php）。任何失败都返回空，由调用方回退 HTML */
async function gazelleJsonSearch(site: StoredSite, keyword: string, http: HttpExecutor): Promise<GazelleJsonOutcome> {
  const isAntWithToken = /anthelion\.me$/i.test(siteGuardKey(site)) && Boolean(site.token?.trim() || site.webToken?.trim());
  const url = isAntWithToken
    ? `${siteOrigin(site)}/ajax.php?action=browse&searchstr=${encodeURIComponent(keyword.trim())}`
    : gazelleSearchUrl(site, keyword);
  if (!url) return { hits: [] };
  try {
    const apiToken = site.token?.trim() || site.webToken?.trim() || '';
    const headers: Record<string, string> | undefined = apiToken
      ? (gazelleMode(site) === 'ggn' ? { 'X-API-Key': apiToken } : { Authorization: apiToken })
      : undefined;
    const response = await fetchWithCookie(site, url, http, headers);
    if (!response.ok) return { hits: [] };
    if (pageAccessError(response.text)) return { hits: [] };
    let payload: unknown;
    try {
      payload = JSON.parse(response.text);
    } catch {
      // 站点返回的是 HTML（Cookie 失效被重定向到登录页等），交给 HTML 路径产出可读报错
      return { hits: [] };
    }
    if (gazelleJsonError(payload)) return { hits: [] };
    const raw = gazelleMode(site) === 'ggn' ? parseGgnBrowse(site, payload) : parseGazelleBrowse(site, payload);
    return { hits: raw.map((item) => gazelleHitToSearchHit(site, item)) };
  } catch (err) {
    if (err instanceof SiteGuardError) return { hits: [], error: err.message };
    return { hits: [] };
  }
}

/**
 * JSON 检索结果是否真的与关键字相关。
 * 个别 Gazelle 站（AlphaRatio 实测）的 ajax.php?action=browse 会把 searchstr 当耳边风，
 * 直接返回全量浏览列表：条目都能解析、却一条都不命中关键字。照单全收会被汇总处的
 * 本地复核全部滤掉，用户看到「搜不到」，而 HTML 表单检索本来是有结果的——
 * 所以 JSON 一条都不命中时同样回退 HTML，别把「站点没在搜」当「站点没有」。
 */
function jsonHitsOnTopic(hits: SearchHit[], keyword: string): boolean {
  const query = parseSearchQuery(keyword);
  // 纯 IMDb 编号等无从比对标题的检索：不拦，交给复核规则处理
  if (!query.imdbId && query.words.length === 0 && query.phrases.length === 0) return true;
  return hits.some((hit) => hitMatchesQuery(query, hit));
}

/**
 * JSON 响应是否明确表示「没有结果」。
 * mTorrent 是 {data:{total:0,…}}、F3NIX 是 {data:[]}，两种情况都算「确认无结果」，
 * 不必再请求 HTML 空壳页面；字段名对不上（数组非空却解析不出东西）时必须回退。
 */
function extendedJsonSaysNoResult(payload: unknown): boolean {
  const box = (payload as { data?: unknown } | null)?.data;
  if (!box || typeof box !== 'object') return false;
  if (Array.isArray(box)) return box.length === 0;
  const total = (box as { total?: unknown }).total;
  if (typeof total === 'number') return total === 0;
  return Object.keys(box as Record<string, unknown>).length === 0;
}

/**
 * 扩展架构 JSON 搜索（mTorrent / F3NIX / 朱雀 / SunnyPT）。
 * 这些站点 GET 只会拿到前端路由空壳，必须走 JSON 端点；响应是种子数组而不是 HTML 表格。
 */
async function extendedJsonSearch(site: StoredSite, keyword: string, http: HttpExecutor): Promise<GazelleJsonOutcome> {
  // SunnyPT 的检索端点不在站点域（api.sunnypt.top），鉴权头也只有 X-API-Key，单独一条路径
  if (trackerFamily(site) === 'sunnypt') return sunnyptApiSearch(site, keyword, http);
  if (trackerFamily(site) === 'mtorrent') return mTeamJsonSearch(site, keyword, http);
  const request = jsonSearchRequest(site, keyword);
  if (!request) return { hits: [], definitive: false };
  // 站点 JSON API 的鉴权方式不统一（见 extendedApiHeaders）：按站点家族只发它认的那一份
  const base: Record<string, string> = { ...extendedApiHeaders(site), 'Content-Type': 'application/json' };
  if (site.cookie) base.Cookie = site.cookie;
  if (site.userAgent) base['User-Agent'] = site.userAgent;
  // 站点把 401/403 说成「需要 API Key」比裸 HTTP 码可操作：用户知道该去填 Key 而不是以为站点挂了
  const apiTokenMissing = requiresApiToken(site) && !site.token?.trim() && !site.webToken?.trim();
  let extra: Record<string, string> | undefined;
  // 朱雀的 /api/* 一律带 x-csrf-token（PTD zhuque.ts 的 request() 覆写）。令牌只由
  // /api/plugins/ptppUserInfo 的 data.csrfToken 提供，缓存里没有就先打那一接口取，
  // 取不到才退回首页 <meta name="x-csrf-token">（老版本 SPA 的写法）
  if (trackerFamily(site) === 'tnode' && !tnodeCsrfCache.has(site.id)) {
    const token = await fetchTnodeCsrfFromUserInfo(site, http);
    if (token) tnodeCsrfCache.set(site.id, token);
  }
  for (let round = 0; round < 2; round++) {
    const headers: Record<string, string> = { ...base };
    // 朱雀的每个 /api/* 都带 x-csrf-token（PTD zhuque.ts 的 request() 覆写，缺令牌时发空串）
    if (trackerFamily(site) === 'tnode') {
      headers['x-csrf-token'] = extra?.['x-csrf-token'] ?? tnodeCsrfCache.get(site.id) ?? '';
      headers.Referer = `${siteOrigin(site)}/`;
    }
    if (extra) Object.assign(headers, extra);
    const response = await http(request.url, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(request.body),
    });
    if (response.ok) {
      if (pageAccessError(response.text)) return { hits: [], definitive: false };
      let payload: unknown;
      try {
        payload = JSON.parse(response.text);
      } catch {
        // 站点把 POST 重定向到了登录页：交给 HTML 路径产出「返回登录页」的可读报错
        return { hits: [], definitive: false };
      }
      const hits = parseExtendedJsonSearch(site, payload).map((item) => extendedHitToSearchHit(site, item));
      return { hits, definitive: hits.length === 0 && extendedJsonSaysNoResult(payload) };
    }
    if (apiTokenMissing && (response.status === 401 || response.status === 403)) {
      return { hits: [], definitive: false, error: '该站检索需要 API Key（当前未填写或已失效），请在站点编辑里填写「Token / API Key」后重试' };
    }
    if (round === 0 && trackerFamily(site) === 'tnode' && [400, 401, 403, 419].includes(response.status)) {
      const token = await fetchTnodeCsrf(site, http);
      if (token) {
        tnodeCsrfCache.set(site.id, token);
        extra = { 'x-csrf-token': token, Referer: `${siteOrigin(site)}/` };
        continue;
      }
    }
    return { hits: [], definitive: false };
  }
  return { hits: [], definitive: false };
}

/** 从 /api/plugins/ptppUserInfo 取 CSRF 令牌（PTD zhuque.ts 的唯一来源） */
async function fetchTnodeCsrfFromUserInfo(site: StoredSite, http: HttpExecutor): Promise<string | null> {
  const url = extendedUserApiUrl(site);
  if (!url) return null;
  try {
    const response = await fetchWithCookie(site, url, http, { ...extendedApiHeaders(site), 'x-csrf-token': '' });
    if (!response.ok) return null;
    const body = response.text.trim();
    if (!body.startsWith('{')) return null;
    const parsed = parseTnodeUserInfo(JSON.parse(response.text) as unknown);
    return parsed.csrfToken ?? null;
  } catch {
    return null;
  }
}

/** 抓朱雀首页拿 `<meta name="x-csrf-token">`：老版本 SPA 的写法，用户信息接口拿不到时兜底 */
async function fetchTnodeCsrf(site: StoredSite, http: HttpExecutor): Promise<string | null> {
  try {
    const response = await fetchWithCookie(site, `${siteOrigin(site)}/`, http, { Accept: 'text/html' });
    if (!response.ok) return null;
    return tnodeCsrfToken(response.text);
  } catch {
    return null;
  }
}

/**
 * SunnyPT 检索：GET https://api.sunnypt.top/api/v1/mp/torrents（PTD sunnypt.ts）。
 * 与站点域的 Next.js RSC 探测完全不同源，鉴权只有 X-API-Key，没有 Cookie 也能用。
 * 响应是 {code:0, data:{items:[…]}}，code 非 0 时把 msg 原话带给用户。
 */
async function sunnyptApiSearch(site: StoredSite, keyword: string, http: HttpExecutor): Promise<GazelleJsonOutcome> {
  const target = extendedSearchUrl(site, keyword);
  if (!target?.jsonGet) return { hits: [], definitive: false };
  try {
    const response = await http(target.url, { method: 'GET', credentials: 'include', headers: target.jsonGet.headers });
    if (!response.ok) {
      return { hits: [], definitive: false, error: `SunnyPT 检索接口 HTTP ${response.status}：请检查「Token / API Key」是否填写正确、是否包含检索权限` };
    }
    const body = response.text.trim();
    if (!body.startsWith('{')) return { hits: [], definitive: false };
    let payload: { code?: unknown; msg?: unknown; data?: { items?: unknown } };
    try {
      payload = JSON.parse(response.text) as typeof payload;
    } catch {
      return { hits: [], definitive: false };
    }
    // 站点用 {code:0,data} 表示成功（PTD sunnypt.ts 的 loggedCheck），code 非 0 即业务错误
    if (Number(payload.code) !== 0) {
      const message = typeof payload.msg === 'string' && payload.msg.trim() ? payload.msg.trim() : '未知错误';
      return { hits: [], definitive: true, error: `SunnyPT 检索接口返回业务错误（code=${String(payload.code)}）：${message}` };
    }
    const items = Array.isArray(payload.data?.items) ? payload.data!.items! : [];
    const hits = parseExtendedJsonSearch(site, items).map((item) => extendedHitToSearchHit(site, item));
    return { hits, definitive: hits.length === 0 && items.length === 0 };
  } catch (error) {
    return { hits: [], definitive: false, error: error instanceof Error ? error.message : 'SunnyPT 检索接口请求失败' };
  }
}

/** ExtendedHit → SearchHit：字段名归一后，复用 extractFacets / detectSubtitle 补筛选信息 */
function extendedHitToSearchHit(site: StoredSite, item: ExtendedHit): SearchHit {
  const facets = extractFacets(item.title);
  const subtitleText = item.subtitleText;
  // 字幕/制作组常写在站点的副标题字段而非发布名，主标题没识别到时回退
  if (!facets.subtitle && subtitleText) facets.subtitle = detectSubtitle(subtitleText);
  if (!facets.group && subtitleText) facets.group = extractGroup(subtitleText);
  // JSON 里的详情地址可能是相对路径（SunnyPT 的 details_url 就是 /torrents/<id>），
  // PTD 用 fixLink 按站点域拼，这里同样要先补全再交给前端
  const origin = siteOrigin(site);
  const link = item.link
    ? (item.link.startsWith('/') ? origin + item.link : item.link)
    : extendedTorrentLink(site, item.id);
  return {
    siteId: site.id,
    siteName: site.name,
    title: item.title,
    link,
    size: item.size,
    seeders: item.seeders || undefined,
    leechers: item.leechers || undefined,
    promotion: item.promotion,
    completed: item.completed,
    publishedAt: item.publishedAt,
    official: item.official,
    imdbId: item.imdbId,
    resolution: facets.resolution,
    group: facets.group,
    subtitle: facets.subtitle,
    subtitleText,
    source: facets.source,
  };
}

/** 聚合搜索：并发查询多个站点，合并结果 */
/** 前端渲染空壳：Next.js / Vue SPA 的 GET 响应只有挂载点与打包资源，没有任何种子行。
 *  命中即说明该站必须走 API，HTML 抓不到数据——给可读原因而不是静默空结果 */
function isSpaShell(html: string): boolean {
  if (/<div[^>]+id=["'](?:app|root|__next)["']/i.test(html)) return true;
  if (/self\.__next_f\.push/.test(html)) return true;
  if (/<script[^>]+src=["'][^"']*\/_next\//i.test(html)) return true;
  return false;
}

/** 聚合检索的可选限流参数；不传即「不限并发、不设超时」的既有行为 */
export interface SearchSitesOptions {
  /** 同时请求的站点数（默认不限制） */
  concurrency?: number;
  /** 单个站点请求的超时时间（ms，默认不限制） */
  timeoutMs?: number;
  /** 同一站点两次请求的最小间隔（ms，默认 5000ms） */
  minIntervalMs?: number;
  /** 每个站点完成时回调一次，用于渐进更新进度与已完成站点的预览结果 */
  onProgress?: (progress: SearchProgressUpdate) => void;
}

export interface SearchProgressUpdate {
  done: number;
  total: number;
  siteId: string;
  hits: SearchHit[];
  error: string | null;
  channel?: 'api' | 'html';
}

/** 给 HTTP 执行器加超时：超时即拒绝，不等慢站把整场搜索拖住。
 *  用 Promise 竞速而不是只发 AbortSignal——native appex 代发请求时不保证响应
 *  abort，竞速至少能让调用方按时拿到结论；底层请求结果被静默丢弃，不会成为
 *  未处理的 rejection */
export function withRequestTimeout(http: HttpExecutor, timeoutMs?: number): HttpExecutor {
  if (!timeoutMs || !Number.isFinite(timeoutMs) || timeoutMs <= 0) return http;
  return (url, init) => new Promise<HttpResponse>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`请求超时（${Math.round(timeoutMs / 1000)} 秒）`)), timeoutMs);
    http(url, init).then(
      (response) => { clearTimeout(timer); resolve(response); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

/** 并发执行器：worker 池按 concurrency 逐个领取任务，保持既有「同站串行、跨站并行」的
 *  语义（同一站点只会被一个 worker 领到），站点多时不会一次性把所有请求都打出去 */
async function mapWithConcurrency<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>, onSettled?: (result: R, index: number) => void): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      const result = await task(items[index]!);
      results[index] = result;
      try { onSettled?.(result, index); } catch { /* 进度展示失败不应中断站点搜索 */ }
    }
  };
  const size = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: size }, worker));
  return results;
}

/**
 * 聚合检索。keyword 原样下发各站；recheckKeyword 只用于本地 AND 复核——
 * IMDb 编号检索时两者不同：下发的是 TMDB 解析出的「片名 年份」，复核用原始
 * 关键字（含 tt 编号），既按标题词过滤杂项，又保留 IMDb 冲突排除。
 *
 * options 控制限流：concurrency 决定同时打几个站，timeoutMs 决定单个站点请求
 * 等多久（见 SearchPerf）。两者缺省时行为与旧版一致（全并发、不超时）。
 */
export async function searchSites(
  sites: StoredSite[],
  keyword: string,
  http: HttpExecutor,
  recheckKeyword: string = keyword,
  options: SearchSitesOptions = {},
): Promise<{ hits: SearchHit[]; errors: Array<{ siteId: string; message: string }>; outcomes: SearchOutcome[] }> {
  const targets = sites.filter((site) => site.enabled);
  const limited = withRequestTimeout(http, options.timeoutMs);
  const query = parseSearchQuery(recheckKeyword);
  let completed = 0;
  const settled = await mapWithConcurrency(targets, options.concurrency ?? targets.length, async (site) => {
    // Tier 1 高安全大站（PTP / BTN / HDB / BHD）硬性要求官方 API，严禁无凭据回退 Cookie / HTML
    const tier1Error = tier1MissingApiMessage(site);
    if (tier1Error) return { site, hits: [] as SearchHit[], error: tier1Error };
    const tier1Rule = matchTier1Rule(site);
    const siteHttp = withSiteGuard(limited, siteGuardKey(site), {
      minIntervalMs: options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS,
    });

    // Tier 1 高安全大站（PTP / BTN / HDB）：直接走官方 API，严禁 Cookie / HTML
    if (tier1Rule?.id === 'ptp') {
      const api = await ptpApiSearch(site, keyword, siteHttp);
      return { site, hits: api.hits, error: api.error ?? null, channel: 'api' as const };
    }
    if (tier1Rule?.id === 'btn') {
      const api = await btnApiSearch(site, keyword, siteHttp);
      return { site, hits: api.hits, error: api.error ?? null, channel: 'api' as const };
    }
    if (tier1Rule?.id === 'hdb') {
      const api = await hdbApiSearch(site, keyword, siteHttp);
      return { site, hits: api.hits, error: api.error ?? null, channel: 'api' as const };
    }

    let url = searchUrl(site, keyword);
    if (!url) return { site, hits: [] as SearchHit[], error: unsupportedQueryReason(site) };
    const family = trackerFamily(site);
    // Tier 2 官方 JSON API 优先（BLU / ACM Unit3D），失败或未配 Token 时回退既有 HTML + site-guard
    if (family === 'unit3d') {
      const api = await unit3dApiSearch(site, keyword, siteHttp);
      if (api.error) return { site, hits: [] as SearchHit[], error: api.error, channel: 'api' as const };
      if (api.hits.length > 0) return { site, hits: api.hits, error: null as string | null, channel: 'api' as const };
    }
    // Tier 2 官方 JSON API 优先（FileList FL），失败或未配凭据时回退既有 HTML + site-guard
    if (isFileListSite(site)) {
      const api = await filelistApiSearch(site, keyword, siteHttp);
      if (api.error) return { site, hits: [] as SearchHit[], error: api.error, channel: 'api' as const };
      if (api.hits.length > 0) return { site, hits: api.hits, error: null as string | null, channel: 'api' as const };
    }
    // Gazelle JSON API 优先：体积/做种/下载/海报/优惠旗标一次拿全，且不受 HTML 表格结构差异影响；
    // JSON 不通（旧版 Gazelle 未开 ajax、Cookie 失效等）时回退既有 HTML 抓取，保证不会比现状差。
    if (family === 'gazelle-json' || (family === 'gazelle' && Boolean(site.token?.trim()) && /anthelion\.me$/i.test(siteGuardKey(site)))) {
      const json = await gazelleJsonSearch(site, keyword, siteHttp);
      if (json.error) return { site, hits: [] as SearchHit[], error: json.error, channel: 'api' as const };
      // GPW 等电影型 Gazelle 站若 JSON 端点剥掉了全部画质/来源/规格信息，回退 HTML 表格获取完整发布名与中字/杜比徽章
      const jsonHasUsefulSpecs = json.hits.some((hit) => !!(hit.resolution || hit.source || hit.subtitleText));
      const preferHtmlOnEmptySpecs = /greatposterwall\.com$/i.test(new URL(siteOrigin(site)).hostname) && !jsonHasUsefulSpecs;
      if (json.hits.length > 0 && jsonHitsOnTopic(json.hits, keyword) && !preferHtmlOnEmptySpecs) {
        return { site, hits: json.hits, error: null as string | null, channel: 'api' as const };
      }
      // JSON 零结果一律回退 HTML 浏览页：Gazelle 各分支的 ajax.php 行为并不统一
      // （AlphaRatio 的 ajax 检索与 torrents.php 表单检索不是一回事，JSON 空手而
      // HTML 有结果是常态），把「JSON 说没有」当终判会让这类站静默零结果。
      // HTML 浏览页才是 Gazelle 家族的通用检索入口，多打一次请求换确定性。
      // 回退必须走 torrents.php 的 HTML 浏览页：gazelle-json 站点的 searchUrl 是 ajax.php 地址，
      // 再请求一次同一端点没有意义（PTD 里 BrokenStones 就是 JSONAPI schema 但实际用 HTML 的站）
      url = gazelleHtmlSearchUrl(site, keyword) ?? url;
    }
    // TorrentLeech：SPA 站，页面只有 <div id="search-app"> 空壳，检索数据全在 JSON 端点里
    // （端点即 /torrents/browse/list/query/<kw>，见 torrentleech-json.ts 说明）
    if (family === 'torrentleech') {
      try {
        const response = await fetchWithCookie(site, url, siteHttp, {
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        });
        if (!response.ok) return { site, hits: [] as SearchHit[], error: `HTTP ${response.status}` };
        const accessError = pageAccessError(response.text);
        if (accessError) return { site, hits: [] as SearchHit[], error: accessError };
        let payload: unknown = null;
        try {
          payload = JSON.parse(response.text);
        } catch {
          payload = null;
        }
        if (payload && !torrentleechPayloadLooksWrong(payload)) {
          const hits = parseTorrentleechSearch(site, payload);
          return { site, hits, error: null as string | null, channel: 'api' as const };
        }
        return {
          site,
          hits: [] as SearchHit[],
          error: 'TorrentLeech 检索接口未返回预期数据（多为登录态失效或接口调整），请在浏览器里登录该站后重试',
        };
      } catch (error) {
        return { site, hits: [] as SearchHit[], error: error instanceof Error ? error.message : '查询失败' };
      }
    }
    // Piggo lab API uses its dedicated api.piggo.me host. Query fields belong
    // in the URL and every endpoint is POST with a JSON body, including {}.
    // Never fall back to the retired NexusPHP pages.
    if (family === 'piggo') {
      try {
        const request = jsonSearchRequest(site, keyword);
        if (!request) throw new Error('猪猪搜索请求无法构造');
        const apiUrl = new URL(request.url);
        const endpoint = `${apiUrl.pathname.replace(/^\/v1\/api\//, '')}${apiUrl.search}`;
        const result = await piggoApiPost(site, endpoint, request.body, siteHttp);
        const items = parseExtendedJsonSearch(site, result.envelope).map((item) => extendedHitToSearchHit(site, item));
        return { site, hits: items, error: null as string | null, channel: 'api' as const };
      } catch (error) {
        return { site, hits: [] as SearchHit[], error: error instanceof Error ? error.message : '猪猪搜索接口请求失败' };
      }
    }
    if (family === 'hdarea') {
      try {
        const target = extendedSearchUrl(site, keyword);
        if (!target) throw new Error('HDArea 搜索请求无法构造');
        const { payload } = await hdareaApiRequest(site, target.url, siteHttp);
        const items = parseExtendedJsonSearch(site, payload).map((item) => extendedHitToSearchHit(site, item));
        if (!items.length && !extendedJsonSaysNoResult(payload)) {
          return { site, hits: [], error: 'HDArea 搜索接口成功返回，但未识别到种子列表字段' };
        }
        return { site, hits: items, error: null as string | null, channel: 'api' as const };
      } catch (error) {
        return { site, hits: [] as SearchHit[], error: error instanceof Error ? error.message : 'HDArea 搜索接口请求失败' };
      }
    }
    // mTorrent / F3NIX / 朱雀 / SunnyPT 只提供 JSON 检索接口，GET 形态是前端路由的空壳页面；
    // 先走 JSON，拿到结果就不必再请求 HTML
    if (family === 'mtorrent' || family === 'beyondhd' || family === 'tnode' || family === 'sunnypt') {
      let json: GazelleJsonOutcome;
      try {
        json = await extendedJsonSearch(site, keyword, siteHttp);
      } catch (err) {
        return { site, hits: [] as SearchHit[], error: err instanceof Error ? err.message : '查询失败' };
      }
      if (json.hits.length > 0) return { site, hits: json.hits, error: null as string | null, channel: 'api' as const };
      // definitive 表示「站点明确没有结果」，此时不必再请求 HTML；但站点可能同时给出
      // 业务错误原因（如 SunnyPT 的 {code:401, msg:'…'}），要一并带给用户
      if (json.definitive) return { site, hits: [] as SearchHit[], error: json.error ?? null, channel: 'api' as const };
      if (json.error) return { site, hits: [], error: json.error, channel: 'api' as const };
      // Tier 1 BHD 严格禁止回退 HTML
      if (tier1Rule?.id === 'bhd') {
        return { site, hits: [], error: 'BeyondHD (BHD) 属高安全级别大站，已禁止回退 Cookie / HTML 抓取，请检查 API Key 是否有效或是否触发风控', channel: 'api' as const };
      }
      // JSON 不通且站点强依赖 API Key：继续请求 HTML 只会拿到空壳，直接给可操作原因
      if (requiresApiToken(site) && !site.token?.trim() && !site.webToken?.trim()) {
        return { site, hits: [] as SearchHit[], error: '该站检索需要 API Key，请在站点编辑里填写「Token / API Key」后重试' };
      }
      // 填了 Key 还是 401/403：Key 本身失效或被吊销，别让用户以为是自己没填
      if (requiresApiToken(site) && (site.token?.trim() || site.webToken?.trim())) {
        return { site, hits: [] as SearchHit[], error: '该站检索需要 API Key，但当前填写的「Token / API Key」未通过鉴权（HTTP 401/403），请检查 Key 是否过期或权限不足' };
      }
    }
    // Tier 1 PTP / BTN / HDB 即使已填写凭据，也禁止进入通用 Cookie / HTML 抓取路径
    if (tier1Rule) {
      return {
        site,
        hits: [] as SearchHit[],
        error: `${tier1Rule.name} 已收紧为仅 API 模式，已拦截 Cookie / HTML 抓取；请使用官方 API 客户端检索`,
      };
    }
    try {
      let response = await fetchWithCookie(site, url, siteHttp);
      if (!response.ok) return { site, hits: [] as SearchHit[], error: `HTTP ${response.status}` };
      const accessError = pageAccessError(response.text);
      if (accessError) return { site, hits: [] as SearchHit[], error: accessError };
      let hits = parseSearchResults(site, response.text);
      if (isKeepfrds(site) && hits.length === 0 && /\s/.test(keyword.trim())) {
        const exact = new URL(url);
        exact.searchParams.set('search_mode', '2');
        response = await fetchWithCookie(site, exact.href, siteHttp);
        if (!response.ok) return { site, hits, error: `FRDS 准确模式重试失败（HTTP ${response.status}）` };
        const retryAccessError = pageAccessError(response.text);
        if (retryAccessError) return { site, hits, error: retryAccessError };
        hits = parseSearchResults(site, response.text);
      }
      // NexusPHP 变体（inTheShadow 实测）检索入口是 browse.php 而不是 torrents.php：
      // torrents.php 零结果时按 browse.php?search= 再试一次，只在零结果时多打一次请求。
      // 档案里已声明 browse.php 入口的站（searchPath）不重复尝试
      if (hits.length === 0 && family === 'nexusphp' && !isKeepfrds(site) && /\/torrents\.php(?:\?|$)/i.test(url)) {
        const browse = `${siteOrigin(site)}/browse.php?search=${encodeURIComponent(keyword)}`;
        try {
          const retry = await fetchWithCookie(site, browse, siteHttp);
          if (retry.ok && !pageAccessError(retry.text)) {
            const retryHits = parseSearchResults(site, retry.text);
            if (retryHits.length > 0) hits = retryHits;
          }
        } catch { /* 兜底形态失败：保留主形态的结论 */ }
      }
      // Gazelle 家族兜底形态：带站点参数的表单检索零结果时，再试一次只带 searchstr 的
      // 裸检索（顶栏快速搜索框的提交方式）。AlphaRatio 各分支对参数的接受程度不一，
      // 多一种形态多一分命中；只在零结果时多打一次请求，不影响有结果的路。
      if (hits.length === 0 && (family === 'gazelle' || family === 'gazelle-json')) {
        const bare = gazelleHtmlSearchUrl(site, keyword, true);
        if (bare && bare !== url) {
          try {
            const retry = await fetchWithCookie(site, bare, limited);
            if (retry.ok && !pageAccessError(retry.text) && !isSpaShell(retry.text)) {
              const retryHits = parseSearchResults(site, retry.text);
              if (retryHits.length > 0) hits = retryHits;
            }
          } catch { /* 兜底形态失败：保留主形态的结论 */ }
        }
      }
      // SunnyPT / 朱雀 这类前端渲染站点：GET 只返回空壳，解析出 0 条时明确告知原因。
      // 已经走过 JSON 检索链的（family 命中 tnode/sunnypt），说明端点也没通，
      // 多半是登录态失效，别再拿「需要 API 适配」这种过时说法糊弄用户
      if (hits.length === 0 && isSpaShell(response.text)) {
        return {
          site,
          hits: [] as SearchHit[],
          error: family === 'tnode' || family === 'sunnypt'
            ? '站点为前端渲染页面，JSON 检索端点也未返回数据（多为登录态失效或接口调整），请在浏览器里登录该站后重试'
            : '站点为前端渲染页面，HTML 无种子数据，需要 API 适配',
        };
      }
      if (isKeepfrds(site) && hits.length === 0) {
        const doc = new DOMParser().parseFromString(response.text, 'text/html');
        const empty = /没有种子|沒有種子|没有找到|沒有找到|沒有符合|没有符合|未找到|无搜索结果|nothing found|no torrents|no results/i.test(doc.body.textContent ?? '');
        if (!empty) return { site, hits, error: 'FRDS 返回页面但未识别到资源列表，也未检测到无结果提示；请确认站点 Cookie 已更新，并提供本次站内搜索页（无需提供 Cookie）' };
      }
      return { site, hits, error: null as string | null };
    } catch (error) {
      return { site, hits: [] as SearchHit[], error: error instanceof Error ? error.message : '查询失败' };
    }
  }, (item) => {
    const strict = item.hits.filter((hit) => hitMatchesQuery(query, hit));
    const hits = strict.length > 0 || item.hits.length === 0 ? strict
      : item.hits.filter((hit) => hitMatchesQuery(query, hit, true));
    const error = isKeepfrds(item.site) && item.hits.length > 0 && hits.length === 0
      ? `FRDS 返回 ${item.hits.length} 条资源，但标题复核无匹配；请提供该关键词对应的站内搜索页（无需提供 Cookie）` : item.error;
    completed += 1;
    options.onProgress?.({ done: completed, total: targets.length, siteId: item.site.id, hits, error });
  });
  // 本地结果复核：各站检索多为 OR/全文匹配，还会混入推荐位与只命中个别词的结果。
  // 参考 PTD 的 useAdvanceFilter，在汇总处按「标题 + 副标题」做 AND 全词复核，滤掉杂项。
  // 某站严格复核一条不剩、而站点确实返回了结果时（CG 搜 'the devil command' 实测：
  // 结果标题是 The Devil's Commandment / The Devil Commands，整词 command 匹配不上），
  // 按前缀匹配再放行一次——用户看到站点结果好过看到静默的「搜不到」。
  const reviewed = settled.map((item) => {
    const strict = item.hits.filter((hit) => hitMatchesQuery(query, hit));
    const hits = strict.length > 0 || item.hits.length === 0 ? strict
      : item.hits.filter((hit) => hitMatchesQuery(query, hit, true));
    const error = isKeepfrds(item.site) && item.hits.length > 0 && hits.length === 0
      ? `FRDS 返回 ${item.hits.length} 条资源，但标题复核无匹配；请提供该关键词对应的站内搜索页（无需提供 Cookie）` : item.error;
    return { ...item, hits, error };
  });
  const hits = reviewed.flatMap((item) => item.hits);
  const errors = reviewed.filter((item) => item.error).map((item) => ({ siteId: item.site.id, message: item.error! }));
  // 每站执行概况：命中数 / 失败原因，供前端逐站展示（某站零结果时用户能看出是「没有」
  // 还是「失败」，而不是整站从结果里悄悄消失）
  const outcomes: SearchOutcome[] = reviewed.map((item) => ({
    siteId: item.site.id,
    hits: item.hits.length,
    error: item.error,
    channel: ('channel' in item && item.channel === 'api') ? 'api' : 'html',
  }));
  return { hits, errors, outcomes };
}

/** 单站检索执行概况：前端查询概况条逐站展示 */
export interface SearchOutcome {
  siteId: string;
  /** 该站解析出的原始命中数（本地复核前） */
  hits: number;
  error: string | null;
  /** 实际检索通道：api（官方/JSON 接口）或 html（网页抓取） */
  channel?: 'api' | 'html';
}

/**
 * Gazelle JSON 统计：index（GGn 带 token 时 quick_user）拿基础量与 userId，
 * action=user 补做种/邀请/魔力/做种体积。
 * JSON 没给上传/下载，或 ajax.php 压根不可用（GGn 未填 token）时，回退 user.php HTML 页面——
 * Gazelle 全家族都有这个页面，PTD 的 Gazelle schema 本来就只走它。
 */
async function fetchGazelleJsonStats(site: StoredSite, http: HttpExecutor): Promise<SiteStats | null> {
  const urls = gazelleStatsUrls(site);
  if (!urls) return null;
  const headers: Record<string, string> = {};
  if (urls.apiKey) headers['X-API-Key'] = urls.apiKey;
  const stats: SiteStats = { updatedAt: Date.now() };
  let userId: string | null = null;
  try {
    const response = await fetchWithCookie(site, urls.base, http, headers);
    if (response.ok && !pageAccessError(response.text)) {
      const base = parseGazelleIndexStats(JSON.parse(response.text) as unknown);
      if (base) {
        stats.uploaded = base.uploaded;
        stats.downloaded = base.downloaded;
        stats.ratio = base.ratio;
        stats.level = base.level;
        stats.bonus = base.bonus;
        stats.invites = base.invites;
        stats.username = base.username;
        userId = base.userId ?? null;
        stats.userId = userId;
      }
    }
  } catch { /* 端点不可用/未登录：交给下面的 HTML 回退与调用方判定 */ }

  if (userId) {
    try {
      const response = await fetchWithCookie(site, urls.ext(userId), http, headers);
      if (response.ok && !pageAccessError(response.text)) {
        const ext = parseGazelleUserStats(JSON.parse(response.text) as unknown);
        if (ext) {
          stats.seedingCount = ext.seedingCount;
          stats.seedingVolume = ext.seedingVolume;
          stats.invites ??= ext.invites;
          stats.bonus ??= ext.bonus;
          stats.level ??= ext.level;
        }
      }
    } catch { /* 扩展统计缺失不阻塞基础统计 */ }
  }

  // JSON 路径没拿到上传/下载：回退 user.php?id= 统计盒（登录态错误在这里吞掉，
  // 由 fetchSiteStats 的外层回退统一决定报哪个错）
  if (!stats.uploaded && !stats.downloaded) {
    let page: SiteStats | null = null;
    try {
      page = await fetchGazelleHtmlStats(site, http, userId);
    } catch { /* 登录态错误：外层回退会再试一次并透出 */ }
    if (page) {
      stats.uploaded ??= page.uploaded;
      stats.downloaded ??= page.downloaded;
      stats.ratio ??= page.ratio;
      stats.level ??= page.level;
      stats.bonus ??= page.bonus;
      stats.invites ??= page.invites;
      stats.seedingCount ??= page.seedingCount;
      stats.seedingVolume ??= page.seedingVolume;
      stats.userId ??= page.userId ?? null;
      stats.username ??= page.username;
    }
  }
  const empty = !stats.uploaded && !stats.downloaded && !stats.ratio && !stats.bonus
    && stats.seedingCount == null && !stats.level && !stats.invites;
  return empty ? null : stats;
}

/**
 * Gazelle 家族 HTML 统计：首页拿 userId → user.php?id= 统计盒 → community_stats / 做种列表补做种数。
 * 供 gazelle-json 站点在 JSON 端点不可用时回退，也被 fetchSiteStats 的 HTML 路径复用。
 */
async function fetchGazelleHtmlStats(site: StoredSite, http: HttpExecutor, knownUserId?: string | null): Promise<SiteStats | null> {
  const home = await fetchHomepage(site, http);
  const userId = home.userId ?? knownUserId ?? null;
  // 注意：userInfoUrl 对 gazelle-json 站返回的是 ajax.php 地址，这里要的是 HTML 用户页
  const infoUrl = trackerFamily(site) === 'gazelle-json'
    ? `${siteOrigin(site)}/user.php${userId ? `?id=${userId}` : ''}`
    : userInfoUrl(site, userId);
  const stats: SiteStats = { updatedAt: Date.now() };
  let ok = false;
  if (infoUrl) {
    try {
      const response = await fetchWithCookie(site, infoUrl, http, siteReadProfile(site).headers);
      if (!response.ok) throw new Error(`用户信息请求失败：HTTP ${response.status}`);
      const accessError = pageAccessError(response.text);
      if (accessError) throw new Error(accessError);
      const info = parseUserInfo(site, response.text);
      if (!info || 'error' in info) throw new Error('未能解析用户信息');
      ok = true;
      stats.uploaded = info.uploaded;
      stats.downloaded = info.downloaded;
      stats.ratio = info.ratio;
      stats.bonus = info.bonus;
      stats.level = info.level;
      stats.invites = info.invites;
      stats.seedingVolume = info.seedingSize;
      stats.seedingCount = info.seedingCount;
      stats.userId = info.userId ?? userId;
      if (info.username) stats.username = info.username;
    } catch (error) {
      // 登录态/访问被拦的问题直接抛出：比笼统的「未能解析」可操作；页面结构不匹配才静默回退
      if (error instanceof Error && /HTTP|登录|人机|阻断/.test(error.message)) throw error;
    }
  }
  const uid = stats.userId ?? userId;
  // 做种数：Anthelion / HDF 有轻量的 community_stats JSON，其余抓做种列表（顺带拿做种体积）
  if (stats.seedingCount == null && uid) {
    const community = await fetchGazelleCommunitySeeding(site, http);
    if (community != null) stats.seedingCount = community;
  }
  if (stats.seedingCount == null && stats.seedingVolume == null && uid) {
    const detail = await fetchSeeding(site, uid, http);
    if (detail) {
      stats.seedingCount = detail.count;
      stats.seedingVolume = detail.volume || undefined;
    }
  }
  if (!ok && stats.seedingCount == null) return null;
  return stats;
}

/**
 * 扩展架构的 JSON 用户统计：Unit3D /api/user/<id>、mTorrent /api/member/profile、
 * 朱雀 /api/plugins/ptppUserInfo、SunnyPT api.sunnypt.top/api/v1/mp/profile。
 * JSON 只给基础量，做种数另行按站点档案的 JSON 做种端点补齐；两边都空时返回 null 让调用方回退 HTML。
 *
 * BeyondHD 不走这里：PTD beyondhd.ts 的用户统计是 HTML 三步（/ → /users/<name>.<id> → /bp），
 * 没有 JSON 用户端点，见 fetchBeyondhdHtmlStats。
 */
/** home 传调用方已抓过的首页：Unit3D 要靠它发现自链接，重复抓一次要多等一轮请求 + 整页解析 */
async function fetchExtendedJsonStats(site: StoredSite, http: HttpExecutor, home?: HomepageInfo): Promise<{ stats: SiteStats | null; error: string | null; csrfToken?: string }> {
  const family = trackerFamily(site);
  if (family !== 'unit3d' && family !== 'mtorrent' && family !== 'tnode' && family !== 'sunnypt') return { stats: null, error: null };
  // Unit3D 的 /api/user/<user> 路由绑定用用户名，数字 id 同样认；
  // 标识只能从首页顶栏自链接发现（/users/<用户名>），不能拿站点名顶替
  let userId = site.passkey && /^\d+$/.test(site.passkey) ? site.passkey : null;
  if (family === 'unit3d' && !userId) {
    userId = (home ?? await fetchHomepage(site, http)).userId ?? null;
  }
  if (family === 'mtorrent') return fetchMTeamStats(site, http);
  const infoUrl = extendedUserApiUrl(site, userId);
  const stats: SiteStats = { updatedAt: Date.now() };
  let ok = false;
  let error: string | null = null;
  let csrfToken: string | undefined;
  if (infoUrl) {
    // 鉴权头按站点家族统一发（见 extendedApiHeaders）：Bearer / X-API-Key / x-api-key 三种写法
    const headers = extendedApiHeaders(site);
    // 朱雀的 /api/* 一律带 x-csrf-token（PTD zhuque.ts 的 request() 覆写，缺令牌时发空串）
    if (family === 'tnode') headers['x-csrf-token'] = tnodeCsrfCache.get(site.id) ?? '';
    try {
      const response = await fetchWithCookie(site, infoUrl, http, headers);
      // 只可能是 JSON：先看首字符，不是 { / [ 就直接当不可用。
      // 否则未登录时会把整个 HTML 登录页喂给 pageAccessError（一次整页 DOM 解析）
      const body = response.text.trim();
      if (!response.ok) error = `${infoUrl} → HTTP ${response.status}`;
      else if (!body.startsWith('{') && !body.startsWith('[')) error = `${infoUrl} 返回的不是 JSON`;
      else {
        let payload: unknown;
        try {
          payload = JSON.parse(response.text);
        } catch {
          payload = null;
        }
        const parsed: LabeledStats = payload == null ? {}
          : family === 'tnode' ? parseTnodeUserInfo(payload)
            : family === 'sunnypt' ? parseSunnyptProfile(payload)
              : parseUnit3dUserJson(payload);
        // 朱雀把 CSRF 令牌放在同一个响应里，先缓存再判断成败：业务错误时拿不到也正常
        const token = (parsed as { csrfToken?: string }).csrfToken;
        if (family === 'tnode' && token) {
          csrfToken = token;
          tnodeCsrfCache.set(site.id, token);
        }
        if (parsed.uploaded || parsed.downloaded || parsed.ratio || parsed.seeding != null) {
          ok = true;
          stats.uploaded = parsed.uploaded;
          stats.downloaded = parsed.downloaded;
          stats.ratio = parsed.ratio;
          stats.bonus = parsed.bonus;
          stats.invites = parsed.invites;
          stats.level = parsed.level;
          stats.userId = parsed.userId ?? userId;
          if (parsed.uploads != null) stats.uploads = Number(parsed.uploads);
          if (parsed.seeding != null) stats.seedingCount = Number(parsed.seeding);
          if (parsed.seedingVolume) stats.seedingVolume = parsed.seedingVolume;
          if (parsed.bonusPerHour) stats.bonusPerHour = parsed.bonusPerHour;
        } else {
          // 站点把业务错误放在 JSON 体里（如 {code:'UNAUTHORIZED', message:'…'}），比 HTTP 码可操作
          error = apiErrorMessage(payload) ?? `${infoUrl} 未返回上传/下载/分享率字段`;
        }
      }
    } catch (requestError) {
      // JSON 端点不可用：记下原因，交由调用方决定回退 HTML 还是直接报错
      error = requestError instanceof Error ? requestError.message : '用户信息接口请求失败';
    }
  } else {
    error = '该站没有可用的用户信息接口';
  }
  const seedingUrl = extendedSeedingApiUrl(site);
  if (seedingUrl && stats.seedingCount == null) {
    try {
      const response = await fetchWithCookie(site, seedingUrl, http, extendedApiHeaders(site));
      const seedingBody = response.text.trim();
      if (response.ok && (seedingBody.startsWith('{') || seedingBody.startsWith('['))) {
        let payload: unknown;
        try {
          payload = JSON.parse(response.text);
        } catch {
          payload = null;
        }
        if (payload != null) {
          const seeding = parseUnit3dSeeding(payload);
          if (seeding.count > 0) {
            stats.seedingCount = seeding.count;
            stats.seedingVolume = seeding.volume;
          } else if (!error) {
            error = apiErrorMessage(payload) ?? '做种接口未返回做种数';
          }
        }
      } else if (!error) {
        error = response.ok ? '做种接口返回的不是 JSON' : `${seedingUrl} → HTTP ${response.status}`;
      }
    } catch {
      // 做种端点失败不阻塞基础统计
    }
  }
  return { stats: ok || stats.seedingCount != null ? stats : null, error, csrfToken };
}

/**
 * BeyondHD（F3NIX）用户统计：PTD beyondhd.ts 的 HTML 三步。
 *  1) GET /                    拿 secret-id / 用户名 / ul#beta-stats 六项
 *  2) GET /users/<name>.<id>   拿等级、上传数、做种体积、真实分享率
 *  3) GET /bp                 拿每小时魔力
 * 任一步失败都不作废其它步；全空才返回 null 让调用方回退通用 HTML 流程。
 */
async function fetchBeyondhdHtmlStats(site: StoredSite, http: HttpExecutor): Promise<{ stats: SiteStats | null; error: string | null }> {
  const origin = siteOrigin(site);
  const stats: SiteStats = { updatedAt: Date.now() };
  const profile = siteReadProfile(site);
  let error: string | null = null;
  const read = async (url: string, parser: (html: string) => LabeledStats): Promise<void> => {
    try {
      const response = await fetchWithCookie(site, url, http, profile.headers);
      if (!response.ok) {
        error ??= `${new URL(url).pathname}：HTTP ${response.status}`;
        return;
      }
      const accessError = pageAccessError(response.text);
      if (accessError) {
        error ??= accessError;
        return;
      }
      Object.assign(stats, labeledToSiteStats(parser(response.text), stats));
    } catch (requestError) {
      error ??= requestError instanceof Error ? requestError.message : '用户信息请求失败';
    }
  };
  await read(`${origin}/`, parseBeyondhdHomeUser);
  const profileUrl = stats.userId && stats.username
    ? extendedBeyondhdProfileUrl(site, stats.username, stats.userId)
    : null;
  if (profileUrl) await read(profileUrl, parseBeyondhdProfileUser);
  await read(`${origin}/bp`, parseBeyondhdBonusPage);
  const empty = !stats.uploaded && !stats.downloaded && !stats.ratio && !stats.bonus
    && stats.seedingCount == null && !stats.level;
  return { stats: empty ? null : stats, error };
}

/** LabeledStats → SiteStats 合并（只覆盖已有值里为空的字段，先拿到的步骤优先） */
function labeledToSiteStats(labeled: LabeledStats, base: SiteStats): Partial<SiteStats> {
  const out: Partial<SiteStats> = {};
  const pick = (key: keyof LabeledStats, target: keyof SiteStats): void => {
    const value = labeled[key];
    if (value == null || value === '') return;
    if (base[target] != null && base[target] !== '') return;
    (out as Record<string, unknown>)[target] = value;
  };
  pick('uploaded', 'uploaded');
  pick('downloaded', 'downloaded');
  pick('ratio', 'ratio');
  pick('bonus', 'bonus');
  pick('invites', 'invites');
  pick('level', 'level');
  pick('seedingVolume', 'seedingVolume');
  pick('bonusPerHour', 'bonusPerHour');
  pick('userId', 'userId');
  pick('username', 'username');
  pick('joinTime', 'joinTime');
  if (labeled.seeding != null && base.seedingCount == null) out.seedingCount = Number(labeled.seeding);
  if (labeled.uploads != null && base.uploads == null) out.uploads = Number(labeled.uploads);
  if (labeled.snatches != null && base.snatches == null) out.snatches = Number(labeled.snatches);
  return out;
}

async function requestMTeamJson(site: StoredSite, http: HttpExecutor, url: string | null, body?: Record<string, unknown>): Promise<{ payload?: unknown; error?: string }> {
  if (!site.token?.trim()) return { error: '请在站点编辑的「Token / API Key」填写 M-Team 控制台 → 实验室的 API Key；Web Token 和 Cookie 不能代替这个字段' };
  if (!url) return { error: '没有可用的 M-Team API 地址' };
  const endpoint = new URL(url).pathname;
  try {
    const headers = extendedApiHeaders(site);
    if (body) headers['Content-Type'] = 'application/json';
    const response = await siteRequest(site, url, http, headers, 'POST', body ? JSON.stringify(body) : undefined);
    if (!response.ok) {
      const authentication = response.status === 401 || response.status === 403
        ? '，请核对 API Key 或站点访问限制'
        : '';
      return { error: endpoint + '：HTTP ' + response.status + authentication };
    }
    let payload: unknown;
    try {
      payload = JSON.parse(response.text);
    } catch {
      return { error: endpoint + ' 返回的不是 JSON，请检查是否返回登录页或拦截页' };
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { error: endpoint + ' 返回的 JSON 结构不符合 M-Team 协议' };
    }
    const envelope = payload as { code?: unknown; message?: unknown };
    const successful = (envelope.code == null || String(envelope.code) === '0')
      && (envelope.message != null ? envelope.message === 'SUCCESS' : String(envelope.code) === '0');
    if (!successful) {
      const code = typeof envelope.code === 'string' || typeof envelope.code === 'number' ? '（code=' + envelope.code + '）' : '';
      return { error: endpoint + '：' + (apiErrorMessage(payload) ?? '接口返回业务错误') + code };
    }
    return { payload };
  } catch {
    return { error: endpoint + ' 请求失败，请检查原生请求通道与网络连接' };
  }
}

async function fetchMTeamStats(site: StoredSite, http: HttpExecutor): Promise<{ stats: SiteStats | null; error: string | null }> {
  const profile = await requestMTeamJson(site, http, extendedUserApiUrl(site, null));
  if (profile.error) return { stats: null, error: profile.error };
  const parsed = parseMTeamProfile(profile.payload);
  if (parsed.uploaded == null && parsed.downloaded == null) {
    return { stats: null, error: '/api/member/profile 成功返回，但缺少 data.memberCount.uploaded/downloaded 字段' };
  }
  const peer = await requestMTeamJson(site, http, extendedSeedingApiUrl(site));
  if (peer.error) return { stats: null, error: peer.error };
  const peerData = (peer.payload as { data?: { seederCount?: unknown } })?.data;
  if (peerData?.seederCount == null || !Number.isFinite(Number(peerData.seederCount)) || Number(peerData.seederCount) < 0) {
    return { stats: null, error: '/api/tracker/myPeerStatistics 成功返回，但缺少有效的 data.seederCount 字段' };
  }
  const seeding = parseMTeamPeerStats(peer.payload);
  return {
    stats: {
      updatedAt: Date.now(),
      userId: parsed.userId ?? null,
      uploaded: parsed.uploaded,
      downloaded: parsed.downloaded,
      ratio: parsed.ratio,
      bonus: parsed.bonus,
      invites: parsed.invites,
      level: parsed.level,
      seedingCount: seeding.count,
      seedingVolume: seeding.volume,
    },
    error: null,
  };
}

function hdaAreaRecords(value: unknown, depth = 0, out: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (depth > 5 || value == null) return out;
  if (Array.isArray(value)) {
    for (const item of value) hdaAreaRecords(item, depth + 1, out);
  } else if (typeof value === 'object') {
    const row = value as Record<string, unknown>;
    out.push(row);
    for (const child of Object.values(row)) {
      if (child && typeof child === 'object') hdaAreaRecords(child, depth + 1, out);
    }
  }
  return out;
}

function hdaAreaValue(records: Record<string, unknown>[], keys: string[]): unknown {
  const wanted = new Set(keys.map((key) => key.toLowerCase()));
  for (const row of records) {
    for (const [key, value] of Object.entries(row)) {
      if (wanted.has(key.toLowerCase()) && value != null && value !== '') return value;
    }
  }
  return undefined;
}

function hdaAreaSize(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return formatSize(value);
  if (typeof value === 'string' && value.trim()) {
    const text = value.trim();
    if (/^[\d,.]+$/.test(text)) return formatSize(Number(text.replace(/,/g, '')));
    return text;
  }
  return undefined;
}

async function fetchHDAreaStats(site: StoredSite, http: HttpExecutor): Promise<SiteStats> {
  const profileUrl = extendedUserApiUrl(site);
  if (!profileUrl) throw new Error('HDArea 用户资料 API 地址不可用');
  const { payload: profile } = await hdareaApiRequest(site, profileUrl, http);
  const data = hdaAreaPayloadData(profile);
  const records = hdaAreaRecords(data);
  const uploaded = hdaAreaSize(hdaAreaValue(records, ['uploaded', 'uploaded_bytes', 'upload_bytes', 'total_uploaded']));
  const downloaded = hdaAreaSize(hdaAreaValue(records, ['downloaded', 'downloaded_bytes', 'download_bytes', 'total_downloaded']));
  const rawRatio = hdaAreaValue(records, ['ratio', 'share_ratio', 'shareRate']);
  const rawSeeding = hdaAreaValue(records, ['seeding_count', 'seedingCount', 'seed_count', 'seeder_count', 'seeding']);
  const rawSeedingSize = hdaAreaValue(records, ['seeding_size', 'seedingSize', 'seeding_bytes', 'active_seed_size', 'total_seeding_size']);
  const stats: SiteStats = {
    updatedAt: Date.now(),
    uploaded,
    downloaded,
    ratio: rawRatio == null ? (uploaded && downloaded ? String(parseSize(uploaded) / parseSize(downloaded)) : undefined) : String(rawRatio),
    bonus: hdaAreaValue(records, ['bonus', 'bonus_points', 'seedbonus', 'points']) == null ? undefined : String(hdaAreaValue(records, ['bonus', 'bonus_points', 'seedbonus', 'points'])),
    level: hdaAreaValue(records, ['level', 'class', 'class_name', 'user_class']) == null ? undefined : String(hdaAreaValue(records, ['level', 'class', 'class_name', 'user_class'])),
    invites: hdaAreaValue(records, ['invites', 'invite_count', 'invitation_count']) == null ? undefined : String(hdaAreaValue(records, ['invites', 'invite_count', 'invitation_count'])),
    username: hdaAreaValue(records, ['username', 'user_name', 'name']) == null ? undefined : String(hdaAreaValue(records, ['username', 'user_name', 'name'])),
    userId: hdaAreaValue(records, ['user_id', 'userId', 'id']) == null ? null : String(hdaAreaValue(records, ['user_id', 'userId', 'id'])),
    seedingCount: rawSeeding != null && Number.isFinite(Number(rawSeeding)) ? Number(rawSeeding) : undefined,
    seedingVolume: hdaAreaSize(rawSeedingSize),
  };

  // The profile may omit active-seeding totals; the documented user/torrents route is the fallback.
  if (stats.seedingCount == null || !stats.seedingVolume) {
    try {
      const seedingUrl = extendedSeedingApiUrl(site);
      if (seedingUrl) {
        const { payload } = await hdareaApiRequest(site, seedingUrl, http);
        const seedingData = hdaAreaPayloadData(payload);
        const rows = hdaAreaRecords(seedingData).filter((row) =>
          ['size', 'size_bytes', 'file_size', 'total_size'].some((key) => row[key] != null));
        if (stats.seedingCount == null && rows.length) stats.seedingCount = rows.length;
        if (!stats.seedingVolume && rows.length) {
          const bytes = rows.reduce((sum, row) => sum + parseSize(String(row.size_bytes ?? row.size ?? row.file_size ?? row.total_size)), 0);
          stats.seedingVolume = formatSize(bytes);
        }
      }
    } catch { /* retain profile totals when the optional list call is unavailable */ }
  }
  if (!stats.uploaded && !stats.downloaded && !stats.ratio && stats.seedingCount == null) {
    throw new Error('HDArea 用户资料接口返回成功，但未识别到上传、下载、分享率或做种字段');
  }
  return stats;
}

async function mTeamJsonSearch(site: StoredSite, keyword: string, http: HttpExecutor): Promise<GazelleJsonOutcome> {
  const request = jsonSearchRequest(site, keyword);
  if (!request) return { hits: [], definitive: false };
  const response = await requestMTeamJson(site, http, request.url, request.body);
  if (response.error) return { hits: [], definitive: false, error: response.error };
  const hits = parseExtendedJsonSearch(site, response.payload).map((item) => extendedHitToSearchHit(site, item));
  const definitive = hits.length > 0 || extendedJsonSaysNoResult(response.payload);
  return definitive
    ? { hits, definitive: true }
    : { hits: [], definitive: false, error: '/api/torrent/search 成功返回，但种子列表结构未能解析' };
}

/** 站点把业务错误放在 JSON 体里（M-Team 是 {code,message}，Unit3D 是 {message}）：取出来给用户看 */
function apiErrorMessage(payload: unknown): string | null {
  const box = payload as { message?: unknown; msg?: unknown; error?: unknown } | null;
  const raw = box?.message ?? box?.msg ?? box?.error;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  return raw.trim().slice(0, 120);
}

/**
 * requiresApiToken 站点（mTorrent / F3NIX）统计失败时的可行动错误。
 * 这两家只有 JSON 端点、站点本身是前端渲染 SPA，回退 HTML 只会拿到空壳，
 * 所以直接把「填哪个字段 + 具体失败原因」说清楚，别用「未能解析用户信息」糊弄用户。
 */
function apiTokenStatsFailure(site: StoredSite, reason: string | null): string {
  if (trackerFamily(site) === 'mtorrent') return 'M-Team 用户统计读取失败：' + (reason ?? '接口未返回有效数据');
  const hasKey = !!(site.token?.trim() || site.webToken?.trim());
  // 无论填没填，都写清楚 Key 该去哪儿拿——填了但不对的用户同样需要这个入口
  const where = trackerFamily(site) === 'beyondhd'
    ? 'BeyondHD → Settings → API 的 API Key（检索时拼进 /api/torrents/<Key> 路径，用户统计走 HTML 页面）'
    : trackerFamily(site) === 'sunnypt'
      ? 'SunnyPT 站点设置页的 API Key（请求头 X-API-Key，接口域是 api.sunnypt.top）'
      : 'M-Team 控制台 → 实验室 的 API Key';
  const keyPart = hasKey
    ? `当前填写的「Token / API Key」未通过鉴权，请检查 Key 是否过期、权限是否包含用户信息（Key 在${where}）`
    : `请在站点编辑里把「Token / API Key」填上（Key 在${where}）`;
  return `该站用户统计只有 JSON API，当前未取到数据${reason ? `：${reason}` : ''}。${keyPart}`;
}

/** 查询单个站点用户信息 */
export async function fetchUserInfo(site: StoredSite, http: HttpExecutor): Promise<UserStats | { error: string }> {
  // 公开索引站（Byrutor / EZTV / Mikan）没有账号统计，别把检索页当用户页解析出一堆噪声
  if (isPublicIndexer(site)) return { error: '公开索引站没有账号统计，只能用于聚合搜索' };
  if (trackerFamily(site) === 'piggo') {
    try {
      const stats = await fetchPiggoStats(site, http);
      return {
        userId: stats.userId ?? null,
        username: stats.username,
        uploaded: stats.uploaded,
        downloaded: stats.downloaded,
        ratio: stats.ratio,
        bonus: stats.bonus,
        level: stats.level,
        invites: stats.invites,
        seedingCount: stats.seedingCount,
        seedingSize: stats.seedingVolume,
      };
    } catch (error) {
      return { error: error instanceof Error ? error.message : '猪猪用户信息读取失败' };
    }
  }
  if (trackerFamily(site) === 'hdarea') {
    try {
      const stats = await fetchHDAreaStats(site, http);
      return {
        userId: stats.userId ?? null, username: stats.username,
        uploaded: stats.uploaded, downloaded: stats.downloaded, ratio: stats.ratio,
        bonus: stats.bonus, invites: stats.invites, level: stats.level,
        seedingCount: stats.seedingCount,
      };
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'HDArea 用户统计读取失败' };
    }
  }
  // BIB / CG / KG / HDB：专用账号链路，返回结构与通用 UserStats 对齐
  if (ptdAccountSite(site)) {
    try {
      const stats = await fetchPtdAccountStats(site, http);
      return {
        userId: stats.userId ?? null,
        username: stats.username,
        uploaded: stats.uploaded,
        downloaded: stats.downloaded,
        ratio: stats.ratio,
        bonus: stats.bonus,
        level: stats.level,
        invites: stats.invites,
        seedingCount: stats.seedingCount,
        uploads: stats.uploads,
        snatches: stats.snatches,
        bonusPerHour: stats.bonusPerHour,
        joinTime: stats.joinTime,
      };
    } catch (error) {
      return { error: error instanceof Error ? error.message : '查询失败' };
    }
  }
  const family = trackerFamily(site);
  // 扩展架构里带 JSON 用户接口的站（Unit3D / mTorrent / 朱雀 / SunnyPT）：结构化数据比 HTML 表格可靠
  let jsonFailure: string | null = null;
  if (family === 'unit3d' || family === 'mtorrent' || family === 'tnode' || family === 'sunnypt') {
    const jsonStats = await fetchExtendedJsonStats(site, http);
    if (jsonStats.stats && (jsonStats.stats.uploaded || jsonStats.stats.downloaded || jsonStats.stats.ratio)) {
      return {
        userId: jsonStats.stats.userId ?? null,
        uploaded: jsonStats.stats.uploaded,
        downloaded: jsonStats.stats.downloaded,
        ratio: jsonStats.stats.ratio,
        bonus: jsonStats.stats.bonus,
        invites: jsonStats.stats.invites,
        level: jsonStats.stats.level,
        seedingCount: jsonStats.stats.seedingCount,
      };
    }
    jsonFailure = jsonStats.error;
  }
  // Gazelle JSON 站点：ajax.php?action=index 直接给结构化用户统计，不走 HTML 解析
  if (family === 'gazelle-json') {
    const stats = await fetchGazelleJsonStats(site, http);
    if (!stats) return { error: '未能解析 Gazelle 用户信息（ajax.php 与 user.php 均未返回有效数据）' };
    return {
      userId: stats.userId ?? null,
      uploaded: stats.uploaded,
      downloaded: stats.downloaded,
      ratio: stats.ratio,
      bonus: stats.bonus,
      invites: stats.invites,
      level: stats.level,
    };
  }
  const home = trackerFamily(site) === 'gazelle' ? await fetchHomepage(site, http) : null;
  // mTorrent / F3NIX 的用户统计只有 JSON 端点，站点本身是前端渲染 SPA，HTML 抓不到东西。
  // JSON 也没通时直接说该补 Key，别把「未能解析用户信息」这种没法行动的错误抛给用户。
  if (requiresApiToken(site)) return { error: apiTokenStatsFailure(site, jsonFailure) };
  const url = userInfoUrl(site, home?.userId);
  if (!url) return { error: unsupportedQueryReason(site) };
  try {
    const response = await fetchWithCookie(site, url, http);
    if (!response.ok) return { error: `HTTP ${response.status}` };
    const accessError = pageAccessError(response.text);
    if (accessError) return { error: accessError };
    const stats = parseUserInfo(site, response.text);
    return stats ?? { error: '未能解析用户信息' };
  } catch (error) {
    return { error: error instanceof Error ? error.message : '查询失败' };
  }
}

/** Piggo `/me` plus `/me/torrents`; both endpoints share the documented Bearer envelope. */
async function fetchPiggoStats(site: StoredSite, http: HttpExecutor): Promise<SiteStats & { username?: string }> {
  const me = await piggoApiPost(site, 'me', {}, http);
  const parsed = parsePiggoUserInfo(me.envelope);
  const ownTorrents = await piggoApiPost(site, 'me/torrents?kind=seeding', {}, http);
  const seeding = parsePiggoSeeding(ownTorrents.envelope);
  const stats: SiteStats & { username?: string } = {
    updatedAt: Date.now(),
    userId: parsed.userId ?? null,
    username: parsed.username,
    uploaded: parsed.uploaded,
    downloaded: parsed.downloaded,
    ratio: parsed.ratio,
    bonus: parsed.bonus,
    level: parsed.level,
    invites: parsed.invites,
    seedingCount: seeding.count ?? (parsed.seeding != null ? Number(parsed.seeding) : undefined),
    seedingVolume: seeding.volume,
  };
  if (!stats.uploaded && !stats.downloaded && !stats.ratio && stats.seedingCount == null) {
    throw new Error('猪猪 /me 返回成功，但未识别到用户统计字段；请提供脱敏响应样例以完善字段映射');
  }
  return stats;
}

/** 做种列表 URL（NexusPHP 用 getusertorrentlist，其它架构尽力而为） */
export function seedingUrl(site: StoredSite, userId: string | null): string | null {
  const origin = siteOrigin(site);
  switch (trackerFamily(site)) {
    case 'nexusphp':
    case 'browsephp':
    case 'tbsource':
      return `${origin}/getusertorrentlist.php?userid=${userId ?? ''}&type=seeding`;
    case 'gazelle':
    case 'gazelle-json': return `${origin}/torrents.php?type=seeding&userid=${userId ?? ''}`;
    case 'unit3d': return `${origin}/api/user/torrents?state=seeding`;
    case 'xbtit': return `${origin}/index.php?page=usertorrents&active=1&userid=${userId ?? ''}`;
    // 扩展架构：mTorrent 走 /api/tracker/myPeerStatistics，私站按 PTD 目录路径
    default: return extendedSeedingUrl(site, userId);
  }
}

/** 解析做种列表：行数 = 做种数，体积列求和 = 做种体积 */
export function parseSeedingList(html: string): { count: number; volume: string } {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const rows = Array.from(doc.querySelectorAll('tr'));
  let count = 0;
  let bytes = 0;
  for (const row of rows) {
    const text = (row.textContent ?? '').trim();
    const sizeMatch = text.match(/([\d.,]+\s*[KMGT]?I?B)/i);
    // NexusPHP 的 details.php 与 Gazelle 的 torrents.php?id= 都算标题链接
    const hasTitle = row.querySelector('a[href*="details"], a[href*="/torrents/"], a[href*="torrent?id"], a[href*="torrents.php?id="], a[href*="torrents.php?torrentid="]');
    if (sizeMatch && hasTitle) {
      count += 1;
      bytes += parseSize(sizeMatch[1]);
    }
  }
  return { count, volume: formatSize(bytes) };
}

/** 首页一次抓取同时拿到：登录用户 id + 顶栏做种数（PTerClub 从 #info_block 链接直接读，免二次请求）
 *  + 顶栏用户信息（userdetails 请求失败时的兜底） */
export interface HomepageInfo {
  userId: string | null;
  seedingFromTopBar: number | null;
  infoBar: InfoBarStats | null;
}

/** 抓首页发现当前登录用户：数字 passkey 直接复用，否则从自我链接取。
 *  PT-depiler 同款优先级：先 #info_block 内的自我链接，避免匹配到页面别处他人的 userdetails 链接。
 *  Gazelle 家族（含 Luminance）同样需要这一步：user.php 必须带 id 才有统计内容，
 *  PTP 的 user.php 缺 id 直接返 400，PTD 的 Gazelle schema 也是先抓 /index.php 拿 id。 */
export async function fetchHomepage(site: StoredSite, http: HttpExecutor): Promise<HomepageInfo> {
  if (site.passkey && /^\d+$/.test(site.passkey)) return { userId: site.passkey, seedingFromTopBar: null, infoBar: null };
  const family = trackerFamily(site);
  const extended = extendedFamilyOf(site);
  // 扩展架构同样要先发现登录用户：Unit3D 的用户页是 /user/<用户名>、私站是 /user/<id>，
  // 不带标识请求会拿到匿名页，统计全空还不知道为什么
  if (family !== 'nexusphp' && family !== 'gazelle' && family !== 'gazelle-json'
    && !extended && family !== 'xbtit') {
    return { userId: null, seedingFromTopBar: null, infoBar: null };
  }
  // Gazelle 入口是 index.php；Luminance（Empornium）PTD 用站根；扩展架构用各自档案里的入口
  const home = family === 'nexusphp' || (family === 'gazelle' && gazelleMode(site) === 'luminance')
    ? `${siteOrigin(site)}/`
    : (family === 'gazelle' || family === 'gazelle-json'
      ? `${siteOrigin(site)}/index.php`
      : (extendedUserInfoUrl(site, null) ?? `${siteOrigin(site)}/`));
  try {
    const response = await fetchWithCookie(site, home, http, siteReadProfile(site).headers);
    if (!response.ok) return { userId: null, seedingFromTopBar: null, infoBar: null };
    if (family === 'gazelle' || family === 'gazelle-json') {
      // Gazelle 全家族（含 Luminance 与 JSON 站）都从顶栏自链接拿 id；
      // PTP 页面里成片的 a.username 是别的用户，gazelleSelfUserId 内部已顶栏优先
      return { userId: gazelleSelfUserId(response.text), seedingFromTopBar: null, infoBar: null };
    }
    if (extended) {
      // 私站/Unit3D 的自链接形态各不相同，discoverSelfId 按架构给模式；
      // 顺手把首页顶栏的统计带走，少一次用户页请求
      const self = discoverSelfId(response.text, extended);
      // Unit3D 顶栏是语义 class（ratio-bar__uploaded …），比通用「标签→值」提取器准得多
      const ratioBar = extended === 'unit3d' ? parseUnit3dRatioBar(response.text) : {};
      // Unit3D 只用顶栏统计条：通用「标签→值」提取器在 400KB 页面上要几十毫秒，
      // 而这些站一次 fetchSiteStats 就短路返回了，跑它纯属浪费
      const labeled = extended === 'unit3d' ? {} : parseLabeledStats(response.text);
      return {
        userId: self.userId ?? self.username ?? ratioBar.username ?? null,
        seedingFromTopBar: ratioBar.seeding != null ? Number(ratioBar.seeding) : null,
        infoBar: {
          uploaded: ratioBar.uploaded ?? labeled.uploaded,
          downloaded: ratioBar.downloaded ?? labeled.downloaded,
          ratio: ratioBar.ratio ?? labeled.ratio,
          bonus: ratioBar.bonus ?? labeled.bonus,
          invites: ratioBar.invites ?? labeled.invites,
          level: ratioBar.level ?? labeled.level,
          username: ratioBar.username ?? self.username ?? undefined,
          seedingCount: ratioBar.seeding != null ? Number(ratioBar.seeding) : undefined,
        },
      };
    }
    return {
      userId: (response.text.match(/id=["']info_block["'][\s\S]*?userdetails\.php\?id=(\d+)/i)
        ?? response.text.match(/id=["']pr-me["'][\s\S]*?userdetails\.php\?id=(\d+)/i)
        ?? response.text.match(/userdetails\.php\?id=(\d+)/i))?.[1] ?? null,
      seedingFromTopBar: parseTopBarSeeding(response.text),
      infoBar: parseInfoBar(response.text),
    };
  } catch {
    return { userId: null, seedingFromTopBar: null, infoBar: null };
  }
}

/** 顶栏做种链接文本里的做种数，如「做种 42」→ 42 */
function parseTopBarSeeding(html: string): number | null {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const link = doc.querySelector("#info_block a[href*='getusertorrentlist.php'][href*='type=seeding']");
  if (!link) return null;
  const hit = (link.textContent ?? '').replace(/,/g, '').match(/\d+/);
  return hit ? Number(hit[0]) : null;
}

interface SeedingResult { count: number; volume: string }

/** 解析做种 AJAX 响应：优先「做种数 | 做种体积」摘要 div（NexusPHP 官方格式），否则数表格行 */
export function parseSeedingTable(html: string): SeedingResult {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const summary = Array.from(doc.querySelectorAll('div')).find((div) => {
    if (!(div.textContent ?? '').includes('|')) return false;
    // PT-depiler 同款：摘要 div 与表格同级（div:has(~ table) > div:contains(' | ')）
    return !!div.querySelector('table') || Array.from(div.parentElement?.children ?? []).some((sibling) => sibling !== div && sibling.tagName === 'TABLE');
  });
  const parts = (summary?.textContent ?? '').split('|');
  if (parts.length >= 2) {
    const count = parts[0]!.replace(/,/g, '').match(/\d+/);
    const volume = parts[1]!.match(/[\d.,]+ ?[ZEPTGMK]?i?B/i);
    if (count && volume) return { count: Number(count[0]), volume: volume[0] };
  }
  return parseSeedingList(html);
}

/** HDChina 专用：从 /index.php 的 meta 拿 CSRF token（站点所有 AJAX 都要求带） */
async function fetchCsrfToken(site: StoredSite, http: HttpExecutor): Promise<string | null> {
  try {
    const response = await fetchWithCookie(site, `${siteOrigin(site)}/index.php`, http, siteReadProfile(site).headers);
    if (!response.ok) return null;
    return response.text.match(/<meta name="x-csrf" content="([^"]+)"/)?.[1] ?? null;
  } catch {
    return null;
  }
}

/** 按站点档案读取做种列表：CSRF AJAX（HDChina）→ 通用 AJAX → 旧版全页兜底 */
async function fetchSeeding(site: StoredSite, userId: string, http: HttpExecutor): Promise<SeedingResult | null> {
  const origin = siteOrigin(site);
  const profile = siteReadProfile(site);
  const headers: Record<string, string> = { ...profile.headers };
  if (site.cookie) headers.Cookie = site.cookie;
  if (site.userAgent) headers['User-Agent'] = site.userAgent;

  if (profile.seeding === 'csrfAjax') {
    const csrf = await fetchCsrfToken(site, http);
    if (csrf) {
      try {
        const response = await http(`${origin}/ajax_getusertorrentlist.php`, {
          method: 'POST',
          credentials: 'include',
          headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ userid: userId, type: 'seeding', csrf }).toString(),
        });
        const message = (JSON.parse(response.text) as { message?: string } | null)?.message;
        if (message) {
          const parsed = parseSeedingTable(message);
          if (parsed.count > 0) return parsed;
        }
      } catch { /* 落到通用流程 */ }
    }
  }

  // NexusPHP 通用 AJAX 端点（PT-depiler 同款）；Gazelle 家族没有这个页面，跳过少发一次 404
  const family = trackerFamily(site);
  if (family === 'nexusphp' || family === 'browsephp' || family === 'tbsource') {
    try {
      const response = await fetchWithCookie(site, `${origin}/getusertorrentlistajax.php?userid=${encodeURIComponent(userId)}&type=seeding`, http, profile.headers);
      if (response.ok && !pageAccessError(response.text)) {
        const parsed = parseSeedingTable(response.text);
        if (parsed.count > 0) return parsed;
      }
    } catch { /* 忽略 */ }
  }

  // 旧版全页端点兜底
  const legacy = seedingUrl(site, userId);
  if (legacy) {
    try {
      const response = await fetchWithCookie(site, legacy, http, profile.headers);
      if (response.ok && !pageAccessError(response.text)) {
        // KaraGarga 的 current.php 与 browse.php 同构（table#browse + 第 11 列体积），
        // 通用解析会拿整行文本碰运气，这里按 PTD 列号精确取
        const parsed = site.architecture === 'karagarga'
          ? parseKaragargaSeeding(response.text)
          : parseSeedingList(response.text);
        if (parsed.count > 0) return parsed;
      }
    } catch { /* 忽略 */ }
  }
  return null;
}

/**
 * PT-depiler 四个 AbstractPrivateSite 站（BIB / CG / KG / HDB）的账号读取编排：
 * 首页发现登录 uid → 资料页精确解析（KG/HDB 复用专用解析器，CG/BIB 用各自解析器）
 * → 顶栏兜底 → KG 额外读做种页。这几个站的 uid 发现与资料结构都和通用流程不同，
 * 提前分流，避免通用 discoverSelfId 漏判导致请求打到首页、统计全空。
 */
async function fetchPtdAccountStats(site: StoredSite, http: HttpExecutor): Promise<SiteStats> {
  const kind = ptdAccountSite(site)!;
  // Cinemageddon 登录后 /userdetails.php（不带 id）即当前用户资料（PTD 第二步同款）；
  // 首页根路径 / 对扩展请求常拿不到登录 statusbar，改用资料页更可靠，未登录会跳登录页
  if (kind === 'cinemageddon') return fetchCinemageddonStats(site, http);
  const profile = siteReadProfile(site);
  const homeResp = await fetchWithCookie(site, ptdAccountHome(site), http, profile.headers);
  if (!homeResp.ok) throw new Error(`首页请求失败：HTTP ${homeResp.status}`);
  const homeAccess = pageAccessError(homeResp.text);
  if (homeAccess) throw new Error(homeAccess);
  let homeText = homeResp.text;
  let self = ptdAccountSelf(kind, homeText);
  if (!self && kind === 'karagarga') {
    const browseResp = await fetchWithCookie(site, `${siteOrigin(site)}/browse.php`, http, profile.headers).catch(() => null);
    if (browseResp?.ok && !pageAccessError(browseResp.text)) {
      const browseSelf = ptdAccountSelf(kind, browseResp.text);
      if (browseSelf) {
        self = browseSelf;
        homeText = browseResp.text;
      }
    }
  }
  if (!self) {
    const pageTitle = (homeText.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
    const hasLogout = /logout\.php/i.test(homeText);
    const hasCookie = Boolean(site.cookie?.trim());
    throw new Error(`未能从首页发现当前登录用户，请先登录该站并更新登录凭据（诊断: HTTP ${homeResp.status} · title="${pageTitle}" · cookie=${hasCookie ? '有' : '无'} · logout=${hasLogout ? '有' : '无'}）`);
  }
  const bar = parsePtdAccountHome(kind, homeText);
  const stats: SiteStats = { updatedAt: Date.now(), userId: self.userId, username: self.username || bar.username };
  let failure = '未能解析用户信息或做种列表，需要补充该站的页面/API 适配';
  let hasUserInfo = false;

  // BIB / KG / HDB：资料页按各自档案精确解析
  const userResp = await fetchWithCookie(site, ptdAccountUserUrl(site, self.userId), http, profile.headers);
  const access = pageAccessError(userResp.text);
  if (!userResp.ok) failure = `用户信息请求失败：HTTP ${userResp.status}`;
  else if (access) failure = access;
  else {
    const info = kind === 'karagarga' ? parseKaragargaUserInfo(userResp.text)
      : kind === 'hdbits' ? parseHdbitsUserInfo(userResp.text)
        : parseBibliotikProfile(userResp.text);
    if (info && !('error' in info)) {
      hasUserInfo = true;
      if (info.uploaded) stats.uploaded = info.uploaded;
      if (info.downloaded) stats.downloaded = info.downloaded;
      if (info.ratio) stats.ratio = info.ratio;
      if (info.bonus) stats.bonus = info.bonus;
      if (info.level) stats.level = info.level;
      if (info.invites) stats.invites = info.invites;
      if (info.joinTime) stats.joinTime = info.joinTime;
      if (info.uploads != null) stats.uploads = info.uploads;
      if (info.bonusPerHour) stats.bonusPerHour = info.bonusPerHour;
      if (info.userId) stats.userId = info.userId;
      if (info.seedingCount != null && stats.seedingCount == null) stats.seedingCount = info.seedingCount;
      if ('seedingSize' in info && info.seedingSize && stats.seedingVolume == null) stats.seedingVolume = info.seedingSize;
    }
  }

  // 顶栏兜底：资料页缺失/被拦的字段用可信顶栏补
  if (bar.uploaded && !stats.uploaded) stats.uploaded = bar.uploaded;
  if (bar.downloaded && !stats.downloaded) stats.downloaded = bar.downloaded;
  if (bar.ratio && !stats.ratio) stats.ratio = bar.ratio;
  if (bar.bonus && !stats.bonus) stats.bonus = bar.bonus;
  if (bar.level && !stats.level) stats.level = bar.level;
  if (bar.invites && !stats.invites) stats.invites = bar.invites;
  if (bar.seedingCount != null && stats.seedingCount == null) stats.seedingCount = bar.seedingCount;
  if (bar.uploaded || bar.ratio) hasUserInfo = true;

  // KaraGarga 做种数/体积在 current.php?id=（PTD karagarga.ts 第三步），资料页没有
  if (kind === 'karagarga' && stats.seedingCount == null) {
    try {
      const resp = await fetchWithCookie(site, `${siteOrigin(site)}/current.php?id=${self.userId}`, http, profile.headers);
      if (resp.ok && !pageAccessError(resp.text)) {
        const seeding = parseKaragargaSeeding(resp.text);
        stats.seedingCount = seeding.count;
        stats.seedingVolume = seeding.volume;
      }
    } catch { /* 做种页失败不致命，保留已读到的用户统计 */ }
  }

  if (!hasUserInfo && stats.seedingCount == null) throw new Error(failure);
  return stats;
}

/**
 * Cinemageddon 专用：登录后 /userdetails.php（不带 id）即当前用户资料页，
 * 同一套 statusbar 顶栏 + rowhead 资料 + #ka2 做种表一次拿全（对齐 PTD cinemageddon.ts
 * userInfo.process 第二步）。不依赖首页根路径的 statusbar 自链接——那一条对扩展请求不可靠。
 */
async function fetchCinemageddonStats(site: StoredSite, http: HttpExecutor): Promise<SiteStats> {
  const profile = siteReadProfile(site);
  const origin = siteOrigin(site);
  const resp = await fetchWithCookie(site, `${origin}/userdetails.php`, http, profile.headers);
  if (!resp.ok) throw new Error(`用户信息请求失败：HTTP ${resp.status}`);
  const access = pageAccessError(resp.text);
  if (access) throw new Error(access);
  const info = parseCinemageddonProfile(resp.text);
  const hasData = info.uploaded || info.downloaded || info.ratio || info.seedingCount != null;
  if (!info.userId && !hasData) {
    throw new Error('未能从用户资料页发现当前登录用户，请先登录该站并更新登录凭据');
  }
  const stats: SiteStats = { updatedAt: Date.now(), userId: info.userId ?? null };
  if (info.username) stats.username = info.username;
  if (info.uploaded) stats.uploaded = info.uploaded;
  if (info.downloaded) stats.downloaded = info.downloaded;
  if (info.ratio) stats.ratio = info.ratio;
  if (info.bonus) stats.bonus = info.bonus;
  if (info.level) stats.level = info.level;
  if (info.invites) stats.invites = info.invites;
  if (info.joinTime) stats.joinTime = info.joinTime;
  if (info.seedingCount != null) stats.seedingCount = info.seedingCount;
  return stats;
}

/** BlueBird 新版 <div id="pr-me"> 个人面板专用解析（参考 MoviePilot-Plugins/userdata.py） */
async function fetchBluebirdStats(site: StoredSite, http: HttpExecutor): Promise<SiteStats | null> {
  const response = await fetchWithCookie(site, `${siteOrigin(site)}/index.php`, http);
  if (!response.ok || pageAccessError(response.text)) return null;
  const raw = response.text;
  const idx = raw.indexOf('id="pr-me"');
  const panel = idx !== -1 ? raw.slice(idx, idx + 5000) : raw;
  const strip = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const userM = panel.match(/userdetails\.php\?id=(\d+)[^>]*>([\s\S]*?)<\/a>/i);
  const username = userM ? strip(userM[2] ?? '') : '';
  const userId = userM?.[1] ?? null;
  const clsM = panel.match(/class="me-pill"[^>]*>[\s\S]*?<span>([^<]+)<\/span>/i);
  const upM = panel.match(/<span>\s*Отдано\s*<\/span>\s*<b>([\s\S]*?)<\/b>/i);
  const dnM = panel.match(/<span>\s*Скачано\s*<\/span>\s*<b>([\s\S]*?)<\/b>/i);
  const bonusM = panel.match(/mybonus\.php[^>]*>\s*<b[^>]*>([\s\S]*?)<\/b>/i);
  const seedM = panel.match(/#seeding[^>]*>\s*<b[^>]*>([\s\S]*?)<\/b>/i);
  const rtM = raw.match(/class="hd-rt[^"]*"[^>]*>[\s\S]*?<b>([\s\S]*?)<\/b>/i);
  const uploaded = upM ? strip(upM[1] ?? '') : undefined;
  const downloaded = dnM ? strip(dnM[1] ?? '') : undefined;
  if (!username && !uploaded && !downloaded) return null;
  const seedNum = seedM ? Number(strip(seedM[1] ?? '').replace(/[^\d]/g, '')) : NaN;
  return {
    updatedAt: Date.now(),
    userId,
    username: username || undefined,
    level: clsM ? strip(clsM[1] ?? '') || undefined : undefined,
    uploaded,
    downloaded,
    ratio: rtM ? strip(rtM[1] ?? '') || undefined : undefined,
    bonus: bonusM ? strip(bonusM[1] ?? '') || undefined : undefined,
    seedingCount: Number.isFinite(seedNum) ? seedNum : undefined,
  };
}

/** 汇总读取单站统计：首页发现 uid → userdetails.php 解析 → 按站点档案读做种 */
export async function fetchSiteStats(site: StoredSite, rawHttp: HttpExecutor): Promise<SiteStats> {
  // Tier 1 高安全大站硬性仅 API 模式，严禁无凭据读取 Cookie / HTML
  const tier1Error = tier1MissingApiMessage(site);
  if (tier1Error) throw new Error(tier1Error);
  const tier1Rule = matchTier1Rule(site);
  const http = withSiteGuard(rawHttp, siteGuardKey(site), { minIntervalMs: DEFAULT_MIN_INTERVAL_MS });
  if (tier1Rule?.id === 'btn') return btnApiUserInfo(site, http);
  // PTP / HDB / BHD：搜索始终 100% 强制官方 API；
  // 统计页仅在用户主动配置了 Cookie 时允许手动低频读取（受 >=5s 节流 + 熔断保护），
  // 未填 Cookie 的纯 API 用户返回友好状态，不报红错
  if (tier1Rule && !site.cookie?.trim()) {
    return { updatedAt: Date.now(), level: '仅 API 搜索' };
  }
  // BlueBird 新版 <div id="pr-me"> 个人面板专用解析（避免误取在线列表其他用户名）
  if (/bluebird-hd\.org$/i.test(siteGuardKey(site))) {
    const bbStats = await fetchBluebirdStats(site, http);
    if (bbStats) return bbStats;
  }

  const family = trackerFamily(site);
  if (!family) throw new Error(unsupportedQueryReason(site));
  // Safari 扩展页 fetch 不带浏览器 Cookie：没有任何本地凭据时，
  // 请求必然回到登录页（或被 WAF 403），提前给出可操作的提示。
  // 公开索引站不读账号统计，不在预检范围内
  if (family !== 'public' && family !== 'mtorrent' && family !== 'piggo' && family !== 'hdarea'
    && !site.cookie?.trim() && !site.passkey?.trim() && !site.token?.trim() && !site.webToken?.trim()) {
    throw new Error('该站未保存登录凭据（Safari 扩展不会自动携带浏览器 Cookie），请用「扫码 / 添加」重新导入该站');
  }
  // 公开索引站（Byrutor / EZTV / Mikan）：只有检索、没有账号统计，别报「未能解析」
  if (family === 'public') {
    throw new Error('公开索引站没有账号统计，只能用于聚合搜索');
  }
  if (family === 'piggo') return fetchPiggoStats(site, http);
  if (family === 'hdarea') return fetchHDAreaStats(site, http);
  // Gazelle JSON 站点走 ajax.php 的用户统计端点，结构与 HTML 完全不同，单独一条路径；
  // JSON 端点拿不到量（或 GGn 未填 token 时 ajax.php 不可用）时回退 user.php HTML 页面
  if (family === 'gazelle-json') {
    const jsonStats = await fetchGazelleJsonStats(site, http);
    if (jsonStats && (jsonStats.uploaded || jsonStats.downloaded || jsonStats.ratio || jsonStats.seedingCount != null)) return jsonStats;
    let accessError: Error | null = null;
    try {
      const htmlStats = await fetchGazelleHtmlStats(site, http, jsonStats?.userId ?? null);
      if (htmlStats) return htmlStats;
    } catch (error) {
      if (error instanceof Error) accessError = error;
    }
    if (jsonStats) return jsonStats;
    throw accessError ?? new Error('未能读取 Gazelle 用户统计（ajax.php?action=index/user 与 user.php 均未返回有效数据，请确认站点已登录且账号有对应权限）');
  }
  // BIB / CG / KG / HDB 四个 PTD 私站的账号读取走专用链路（uid 发现与资料结构都和通用流程不同）
  if (ptdAccountSite(site)) return fetchPtdAccountStats(site, http);
  // 首页只抓一次：Unit3D 顶栏统计条、扩展架构的自链接发现都要用它。
  // 这些站单页 400KB+，重复抓等于多等一轮请求 + 多解析一遍整页。
  // mTorrent / F3NIX 例外：用户统计的 uid 不进 URL（profile 端点就是「我的」），
  // 首页对它们零信息量，抓回来只是一轮 SPA 空壳 + 一次整页解析。
  // 通用 HTML 家族（NexusPHP / Gazelle / XBTIT 等）若已缓存上次读取到的 userId，
  // 直接跳过首页抓用户资料页 + 并行拉做种统计；仅当用户资料页未拿到数据时再回退抓首页。
  const knownUid = site.stats?.userId?.trim() || null;
  const canSkipHomepageWithUid = Boolean(
    knownUid && (
      family === 'nexusphp'
      || family === 'browsephp'
      || family === 'tbsource'
      || family === 'gazelle'
      || family === 'xbtit'
    ),
  );
  let skippedHomepage = canSkipHomepageWithUid;
  let home: HomepageInfo = family === 'mtorrent' || family === 'beyondhd' || canSkipHomepageWithUid
    ? { userId: knownUid, seedingFromTopBar: null, infoBar: null }
    : await fetchHomepage(site, http);
  // Unit3D 的顶栏统计条在站内任意页面都有，一次就给全上传/下载/分享率/魔力/做种数。
  // 拿到了就直接返回：再打用户页、JSON 接口、做种列表只是多几轮大页面解析
  if (family === 'unit3d' && (home.infoBar?.uploaded || home.infoBar?.ratio)) {
    const bar = home.infoBar;
    const stats: SiteStats = { updatedAt: Date.now() };
    stats.uploaded = bar.uploaded;
    stats.downloaded = bar.downloaded;
    stats.ratio = bar.ratio;
    stats.bonus = bar.bonus;
    stats.level = bar.level;
    stats.userId = home.userId;
    if (bar.username && !/^\d+$/.test(bar.username)) stats.username = bar.username;
    if (bar.seedingCount != null) stats.seedingCount = bar.seedingCount;
    else if (home.seedingFromTopBar != null) stats.seedingCount = home.seedingFromTopBar;
    return stats;
  }
  // 扩展架构里带 JSON 用户接口的站（Unit3D / mTorrent / 朱雀 / SunnyPT）先走 JSON，再回退既有 HTML 流程
  let jsonFailure: string | null = null;
  if (family === 'unit3d' || family === 'mtorrent' || family === 'tnode' || family === 'sunnypt') {
    const jsonStats = await fetchExtendedJsonStats(site, http, home);
    if (jsonStats.stats && (jsonStats.stats.uploaded || jsonStats.stats.downloaded || jsonStats.stats.ratio || jsonStats.stats.seedingCount != null)) {
      return jsonStats.stats;
    }
    jsonFailure = jsonStats.error;
  }
  // BeyondHD 的用户统计只有 HTML 三步（PTD beyondhd.ts），站点本身又是 SPA，
  // 走通用 HTML 流程只会抓到空壳，必须先按 / → /users/<name>.<id> → /bp 取
  if (family === 'beyondhd') {
    const html = await fetchBeyondhdHtmlStats(site, http);
    if (html.stats) return html.stats;
    throw new Error(apiTokenStatsFailure(site, html.error ?? jsonFailure));
  }
  // mTorrent / F3NIX 的用户统计只有 JSON 端点，站点本身是前端渲染 SPA：
  // 继续走 HTML 只会再抓一次空壳、最后抛出「未能解析用户信息或做种列表」这种没法行动的错误。
  // 直接把「填哪个字段 + 具体失败原因」抛出去，用户知道下一步该干什么。
  if (requiresApiToken(site)) throw new Error(apiTokenStatsFailure(site, jsonFailure));
  const profile = siteReadProfile(site);
  const stats: SiteStats = { updatedAt: Date.now() };
  let failure = '未能解析用户信息或做种列表，需要补充该站的页面/API 适配';
  let hasUserInfo = false;

  const loadUserInfo = async (targetUid: string | null): Promise<void> => {
    const infoUrl = userInfoUrl(site, targetUid);
    if (!infoUrl) return;
    try {
      const response = await fetchWithCookie(site, infoUrl, http, profile.headers);
      const accessError = pageAccessError(response.text);
      if (!response.ok) failure = `用户信息请求失败：HTTP ${response.status}`;
      else if (accessError) failure = accessError;
      else {
        const info = parseUserInfo(site, response.text);
        if (info && !('error' in info)) {
          hasUserInfo = true;
          stats.uploaded = info.uploaded;
          stats.downloaded = info.downloaded;
          stats.ratio = info.ratio;
          stats.bonus = info.bonus;
          stats.level = info.level;
          stats.invites = info.invites;
          stats.userId = info.userId ?? targetUid ?? null;
          if (info.username) stats.username = info.username;
          if (info.seedingSize && stats.seedingCount == null) stats.seedingVolume = info.seedingSize;
          if (info.seedingCount != null && stats.seedingCount == null) stats.seedingCount = info.seedingCount;
        }
      }
    } catch (error) {
      failure = error instanceof Error ? error.message : '用户信息请求失败';
    }
  };

  // 已知 userId 且顶栏未直接提供做种数时，用户资料页与做种列表并发拉取，省去一轮串行等待
  const initialUid = home.userId ?? null;
  const needParallelSeeding = Boolean(
    initialUid
    && home.seedingFromTopBar == null
    && home.infoBar?.seedingCount == null,
  );
  const parallelCommunityPromise = needParallelSeeding && family === 'gazelle'
    ? fetchGazelleCommunitySeeding(site, http).catch(() => null)
    : Promise.resolve(null);
  const parallelSeedingPromise = needParallelSeeding
    && (family === 'nexusphp' || family === 'browsephp' || family === 'tbsource' || family === 'xbtit')
    ? fetchSeeding(site, initialUid!, http).catch(() => null)
    : Promise.resolve(null);

  const [, parallelCommunity, parallelSeeding] = await Promise.all([
    loadUserInfo(initialUid),
    parallelCommunityPromise,
    parallelSeedingPromise,
  ]);

  // 跳过首页但缓存的 uid 失效或页面需顶栏兜底时，回退抓一次首页补齐
  if (!hasUserInfo && skippedHomepage) {
    skippedHomepage = false;
    home = await fetchHomepage(site, http);
    if (home.userId && home.userId !== initialUid) {
      await loadUserInfo(home.userId);
    }
  }

  const userId = stats.userId ?? home.userId ?? null;
  // userdetails 缺失/失败的字段用首页顶栏兜底（部分站 userdetails 结构特殊或被拦，顶栏仍有完整数据）
  const bar = home.infoBar;
  if (bar) {
    stats.userId ??= home.userId;
    stats.uploaded ??= bar.uploaded;
    stats.downloaded ??= bar.downloaded;
    stats.ratio ??= bar.ratio;
    stats.bonus ??= bar.bonus;
    stats.level ??= bar.level;
    stats.invites ??= bar.invites;
    if (bar.uploaded || bar.downloaded || bar.ratio) hasUserInfo = true;
  }
  // 做种数：顶栏（PTerClub）→ community_stats JSON（Anthelion/HDF）→ 站点档案 AJAX → 通用 AJAX → 旧版全页
  if (home.seedingFromTopBar != null) stats.seedingCount = home.seedingFromTopBar;
  // Unit3D 顶栏同时给了做种数，先于下面的做种列表请求
  if (stats.seedingCount == null && home.infoBar?.seedingCount != null) stats.seedingCount = home.infoBar.seedingCount;
  if (stats.seedingCount == null && parallelCommunity != null) stats.seedingCount = parallelCommunity;
  if (parallelSeeding) {
    if (stats.seedingCount == null) stats.seedingCount = parallelSeeding.count;
    if (!stats.seedingVolume && parallelSeeding.volume) stats.seedingVolume = parallelSeeding.volume;
  }
  if (stats.seedingCount == null && userId && !(needParallelSeeding && family === 'gazelle')) {
    const community = await fetchGazelleCommunitySeeding(site, http);
    if (community != null) stats.seedingCount = community;
  }
  if (stats.seedingCount == null && userId && !(needParallelSeeding && userId === initialUid && (family === 'nexusphp' || family === 'browsephp' || family === 'tbsource' || family === 'xbtit'))) {
    const seeding = await fetchSeeding(site, userId, http);
    if (seeding) {
      stats.seedingCount = seeding.count;
      stats.seedingVolume = seeding.volume;
    }
  }
  if (!hasUserInfo && stats.seedingCount == null) throw new Error(failure);
  return stats;
}

export const SUPPORTED_SEARCH_ARCH: ArchitectureId[] = ['nexusphp', 'unit3d', 'gazelle', 'filelist', 'cinemageddon', 'btitracker'];
