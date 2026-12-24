import { torrentCompleted, torrentTimestamp } from './torrent-fields';
/**
 * Gazelle / NexusPHP 之外架构的适配层。
 *
 * 覆盖用户书签里出现、且此前「未接入」的架构：
 *  - Unit3D（Blutopia / AsianCinema）
 *  - XBTIT（HD-Space / HD-Torrents）
 *  - FileList
 *  - AbstractPrivateSite（Bibliotik / IPTorrents / KaraGarga / 星空 StarSpace / TorrentLeech）
 *  - mTorrent（M-Team）
 *  - F3NIX（BeyondHD）
 *  - AvistazNetwork（ExoticaZ）
 *  - SunnyPT（Sunny）
 *  - TNode（朱雀）
 *  - 公开索引站（Byrutor / EZTV / Mikan，只有搜索、没有账号统计）
 *
 * 设计原则（对齐 PT-depiler）：
 *  1. 请求路径全部来自 PTD 站点目录的 searchPath / categoryKey / categories，
 *     不靠猜；目录里没有的才退回架构默认值。
 *  2. 用户统计用「标签 → 值」通用提取器：dl 的 dt/dd、table 的 rowhead/td、li、
 *     纯文本「Uploaded: 1.23 TB」四种结构一次吃下，因为私站模板千差万别。
 *  3. 解析失败时给出可读原因，交给用户补页面样本，不用空结果冒充成功。
 *
 * 本模块只做纯函数（URL 构造 + 响应解析），不发请求。
 */

import { findPtdSite } from './pt-depiler';

/** SunnyPT 的公开集成接口与站点域不同源（PTD sunnypt.ts 的 apiBaseUrl），
 *  检索 / 用户统计都打这里，鉴权头只有一个 X-API-Key */
export const SUNNYPT_API_BASE = 'https://api.sunnypt.top/api/v1/mp/';

/** SunnyPT 的 X-API-Key 头；Key 来自站点编辑的「Token / API Key」 */
export function sunnyptApiHeaders(site: StoredSite): Record<string, string> {
  return { Accept: 'application/json', 'X-API-Key': (site.token ?? '').trim() };
}

import { siteOrigin, type StoredSite } from './site-store';
import { formatSize, formatSizeAsGb, parseSize } from './size';

/** 扩展架构族：与 site-query 的 TrackerFamily 并列，由 trackerFamily 统一分流 */
export type ExtendedFamily =
  | 'unit3d'
  | 'xbtit'
  | 'filelist'
  | 'private'
  | 'mtorrent'
  | 'beyondhd'
  | 'exoticaz'
  | 'sunnypt'
  | 'tnode'
  | 'piggo'
  | 'hdarea'
  | 'public';

/** PTD schema → 扩展架构族。Gazelle / NexusPHP / TBSource 不在此表，由原路径处理 */
const SCHEMA_TO_FAMILY: Record<string, ExtendedFamily> = {
  Unit3D: 'unit3d',
  XBTIT: 'xbtit',
  FileList: 'filelist',
  AbstractPrivateSite: 'private',
  PrivateSite: 'private',
  mTorrent: 'mtorrent',
  F3NIX: 'beyondhd',
  AvistazNetwork: 'exoticaz',
  SunnyPT: 'sunnypt',
  TNode: 'tnode',
  Discuz: 'private',
};

/**
 * 公开索引站：只有检索、没有账号统计（PTD 里 schema 为空）。
 * 按 PTD 目录的 key 判定而不是主机名——这些站的镜像/代理域名动辄几十个
 * （eztv.ag / eztv.io / eztv.re / eztv.nocensor.cloud …），枚举主机名必然漏。
 */
const PUBLIC_INDEXER_KEYS = new Set(['byrutor', 'eztv', 'mikan', 'mikanproject', 'nyaa', 'anidex', 'acgrip', 'dmhy']);

function hostOf(site: StoredSite): string {
  try {
    return new URL(siteOrigin(site)).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function hostsOf(site: StoredSite): string[] {
  const set = new Set<string>([hostOf(site)]);
  for (const host of site.meta?.hosts ?? []) set.add(host.trim().toLowerCase().replace(/^www\./, ''));
  return [...set].filter(Boolean);
}

/** HDArea API is layered over a NexusPHP site, so host detection must override its PTD schema. */
export function isHDAreaSite(site: StoredSite): boolean {
  const host = hostOf(site);
  return host === 'hdarea.club' || host.endsWith('.hdarea.club') || host === 'hdarea.co' || host.endsWith('.hdarea.co');
}

/** schema 优先，缺失时按域名回查 PTD 目录（扫码导入可能没带 schema） */
export function extendedFamilyOf(site: StoredSite): ExtendedFamily | null {
  if (isHDAreaSite(site)) return 'hdarea';
  // Piggo's current site integration is its own JSON API, not the legacy
  // NexusPHP page adapter declared in the PT-depiler directory.
  if (site.architecture === 'piggo' && hostsOf(site).some((host) => host === 'piggo.me' || host.endsWith('.piggo.me'))) return 'piggo';
  const schema = (site.meta?.schema ?? '').trim();
  if (schema) return SCHEMA_TO_FAMILY[schema] ?? null;
  for (const host of hostsOf(site)) {
    const record = findPtdSite(host);
    if (!record) continue;
    if (record.schema) return SCHEMA_TO_FAMILY[record.schema] ?? null;
    if (PUBLIC_INDEXER_KEYS.has(record.id)) return 'public';
  }
  return null;
}

/** 该站是否走扩展适配层（调用方用它决定是否绕开 NexusPHP/Gazelle 的通用流程） */
export function usesExtendedAdapter(site: StoredSite): boolean {
  return extendedFamilyOf(site) !== null;
}

/* ------------------------------------------------------------------ *
 * 搜索 URL
 * ------------------------------------------------------------------ */

/** 关键字参数名：PTD 目录的 categoryKey 描述的是分类参数，关键字参数按架构给默认值 */
const KEYWORD_PARAM: Record<ExtendedFamily, string> = {
  unit3d: 'search',
  xbtit: 'search',
  filelist: 'search',
  private: 'search',
  mtorrent: 'keyword',
  beyondhd: 'search',
  exoticaz: 'search',
  sunnypt: 'keyword',
  tnode: 'search',
  piggo: 'keyword',
  hdarea: 'q',
  public: 'search',
};

/** 逐站覆盖：目录 searchPath 与关键字参数都与架构默认值不同的站 */
const SITE_SEARCH_OVERRIDES: Array<{ hosts: string[]; path?: string; keywordParam?: string; params?: Record<string, string> }> = [
  // M-Team 的 /browse 是 SPA 路由，真实检索走 POST /api/torrent/search；这里保留 GET 形态供 HTML 回退
  { hosts: ['m-team.cc', 'm-team.io'], path: '/browse', keywordParam: 'keyword', params: { mode: 'normal' } },
  // TorrentLeech 的目录路径就是检索端点，关键字拼在路径后面
  { hosts: ['torrentleech.org', 'tlgetin.cc', 'tleechreload.org'], path: '/torrents/browse/list/query', keywordParam: 'search' },
  // 星空（StarSpace）影视区列表页
  { hosts: ['star-space.net', 'shadowflow.org'], path: '/p_torrent/video_list_t.php', keywordParam: 'search' },
  // IPTorrents 的检索入口是 /t，分类参数叫 category_main
  { hosts: ['iptorrents.com'], path: '/t', keywordParam: 'q', params: {} },
  // Bibliotik 的检索入口
  { hosts: ['bibliotik.me'], path: '/torrents/', keywordParam: 'search' },
  // BeyondHD 只有 POST JSON 接口，GET 形态用于 HTML 回退
  { hosts: ['beyond-hd.me'], path: '/torrents', keywordParam: 'search' },
  // KaraGarga 的检索表单固定带 search_type=torrent（PTD karagarga.ts 的 params），
  // 缺这个参数时站点会按默认的混合检索走，结果里混进非种子条目
  { hosts: ['karagarga.in'], path: '/browse.php', keywordParam: 'search', params: { search_type: 'torrent' } },
];

interface SearchTarget {
  url: string;
  /** 需要 POST JSON 的站（BeyondHD / M-Team / 朱雀），调用方改用 http(url, {method:'POST', body}) */
  jsonPost?: { body: Record<string, unknown> };
  /** 需要 GET + 专用鉴权头的站（SunnyPT）：调用方改用 http(url, {method:'GET', headers}) */
  jsonGet?: { headers: Record<string, string> };
  /** Next.js SPA 站（SunnyPT）：GET 形态只是空壳，调用方要走 JSON 端点探测链 */
  probe?: 'sunnypt';
}

/**
 * PTD 目录声明的检索路径。schemas 给定时只信 schema 匹配的记录——
 * 否则同域名下架构判定与目录不一致时（例如把 NexusPHP 站当 XBTIT 读），
 * 会拿来一条完全不相干的 searchPath
 */
export function ptdSearchPath(site: StoredSite, schemas?: readonly string[]): { path: string; categoryKey: string } {
  for (const host of hostsOf(site)) {
    const record = findPtdSite(host);
    if (!record?.searchPath) continue;
    if (schemas && !schemas.includes(record.schema)) continue;
    return { path: record.searchPath, categoryKey: record.categoryKey };
  }
  return { path: '', categoryKey: '' };
}

/** 构造扩展架构的搜索 URL；目录与覆盖表都没有时按架构默认 */
export function extendedSearchUrl(site: StoredSite, keyword: string): SearchTarget | null {
  const family = extendedFamilyOf(site);
  if (!family) return null;
  const term = keyword.trim();
  if (!term) return null;
  const origin = siteOrigin(site);
  const hosts = hostsOf(site);
  const override = SITE_SEARCH_OVERRIDES.find((entry) => entry.hosts.some((host) => hosts.includes(host)));
  const ptd = ptdSearchPath(site);

  if (family === 'hdarea') {
    const url = new URL(`${origin}/api/v1/torrents`);
    url.searchParams.set('q', term);
    url.searchParams.set('page', '0');
    url.searchParams.set('per_page', '100');
    return { url: url.toString(), jsonGet: { headers: extendedApiHeaders(site) } };
  }

  if (family === 'beyondhd') {
    // F3NIX（PTD beyondhd.ts：request() 覆写）——API Key 拼在 URL 路径里，不是请求头：
    //   POST /api/torrents/<apikey>，body 至少带 action=search 与 rsskey
    // 响应是 {status_code:1, success:true, results:[…]}，不是 {data:[…]}
    return {
      url: `${origin}/api/torrents/${encodeURIComponent((site.token ?? '').trim())}`,
      jsonPost: { body: { action: 'search', search: term, rsskey: (site.passkey ?? '').trim() } },
    };
  }
  if (family === 'mtorrent') {
    // mTorrent：POST /api/torrent/search，JSON body {mode, keyword}；HTML 回退 /browse?keyword=
    return {
      url: `${mTeamApiOrigin(site)}/api/torrent/search`,
      jsonPost: { body: { mode: 'normal', keyword: term, pageNumber: 1, pageSize: 100 } },
    };
  }

  if (family === 'tnode') {
    // 朱雀（Powered By TNode）是 Vue SPA：GET /torrents 只回 4KB 空壳。
    // PTD zhuque.ts 的检索端点是 POST /api/torrent/advancedSearch（不是 /api/torrent/search），
    // 请求体 {page,size,type:'title',keyword}，响应行在 data.torrents；
    // 鉴权 = 登录 Cookie + x-csrf-token 头，令牌来自 /api/plugins/ptppUserInfo 的 data.csrfToken
    return {
      url: `${origin}/api/torrent/advancedSearch`,
      jsonPost: { body: { page: 1, size: 100, type: 'title', keyword: term } },
    };
  }
  if (family === 'sunnypt') {
    // SunnyPT（PTD sunnypt.ts）：接口不在站点域，而在 https://api.sunnypt.top/api/v1/mp/，
    // 统一 GET + X-API-Key 头，检索是 /torrents，参数 page/page_size/sort/order/keyword
    const api = new URL(SUNNYPT_API_BASE);
    api.pathname = `${api.pathname.replace(/\/$/, '')}/torrents`;
    for (const [key, value] of Object.entries({ page: '1', page_size: '100', sort: 'created_at', order: 'desc', keyword: term })) {
      api.searchParams.set(key, value);
    }
    return { url: api.toString(), jsonGet: { headers: sunnyptApiHeaders(site) } };
  }

  const path = override?.path || ptd.path || defaultSearchPath(family);
  const keywordParam = override?.keywordParam || KEYWORD_PARAM[family];
  const url = new URL(origin + (path.startsWith('/') ? path : `/${path}`));
  for (const [key, value] of Object.entries(override?.params ?? {})) url.searchParams.set(key, value);
  // TorrentLeech 把关键字拼在路径尾（/torrents/browse/list/query/<kw>）
  if (hosts.some((host) => host === 'torrentleech.org' || host === 'tlgetin.cc' || host === 'tleechreload.org')) {
    // PTD 的 requestConfigTransformer 会移除关键字开头的减号；TL 把它当排除语法，
    // 由 Pocket Evo 执行本地排除过滤，不能让整个站点把搜索词视为过滤表达式。
    const safeTerm = term.replace(/(^|\s)-/g, '$1');
    url.pathname = `${url.pathname.replace(/\/$/, '')}/${encodeURIComponent(safeTerm)}`;
    return { url: url.toString() };
  }
  url.searchParams.set(keywordParam, term);
  return { url: url.toString() };
}

function defaultSearchPath(family: ExtendedFamily): string {
  switch (family) {
    case 'unit3d': return '/torrents';
    case 'xbtit': return '/index.php';
    case 'filelist': return '/browse.php';
    case 'private': return '/browse.php';
    case 'sunnypt': return '/torrents';
    case 'tnode': return '/torrents';
    case 'public': return '/';
    default: return '/';
  }
}

/* ------------------------------------------------------------------ *
 * 用户信息 / 做种 URL
 * ------------------------------------------------------------------ */

/** 逐站覆盖用户资料路径；未命中按架构默认 */
const SITE_USER_OVERRIDES: Array<{ hosts: string[]; user: string; seeding: string }> = [
  { hosts: ['bibliotik.me'], user: '/users/$id$', seeding: '/users/$id$/torrents' },
  { hosts: ['iptorrents.com'], user: '/user.php?u=$id$', seeding: '/user.php?u=$id$&seeding' },
  // KaraGarga 的用户页是 NexusPHP 血统的 userdetails.php?id=（页面自链接实证），
  // 做种页是 current.php?id=（PTD karagarga.ts userInfo.process 第三步）
  { hosts: ['karagarga.in'], user: '/userdetails.php?id=$id$', seeding: '/current.php?id=$id$' },
  // TorrentLeech 新版是 /profile/<用户名>（不是 /user/<id>），做种页同前缀
  { hosts: ['torrentleech.org', 'tlgetin.cc', 'tleechreload.org'], user: '/profile/$id$', seeding: '/profile/$id$/torrents?active=1' },
  // 星空：用户详情按 uid 查，做种列表是 torrent_user.php?pop=8
  { hosts: ['star-space.net', 'shadowflow.org'], user: '/p_user/user_detail.php?uid=$id$', seeding: '/p_user/user_torrent.php?uid=$id$' },
  { hosts: ['hdbits.org'], user: '/userdetails.php?id=$id$', seeding: '/userhistory.php?action=seeding&userid=$id$' },
  { hosts: ['filelist.io', 'flro.org'], user: '/userdetails.php?id=$id$', seeding: '/usertorrents.php?id=$id$&active=1' },
  // HD-Space 的 uid 出现在 index.php?page=usercp&uid=（XBTIT 的 userdetails 不带 uid 参数）
  { hosts: ['hd-space.org'], user: '/index.php?page=usercp&uid=$id$', seeding: '/index.php?page=usercp&uid=$id$' },
  { hosts: ['sunnypt.top'], user: '/user/$id$', seeding: '/user/$id$/torrents' },
  { hosts: ['zhuque.in'], user: '/user/$id$', seeding: '/user/$id$/torrents' },
];

/** 用户资料 URL；userId 为空时返回发现用户用的首页/自我链接页 */
export function extendedUserInfoUrl(site: StoredSite, userId?: string | number | null): string | null {
  const family = extendedFamilyOf(site);
  if (!family) return null;
  const origin = siteOrigin(site);
  const hosts = hostsOf(site);

  // 公开索引站没有账号统计；mTorrent / F3NIX 的用户统计只有 JSON 端点（见 extendedUserApiUrl），
  // 站点本身是前端路由 SPA，HTML 侧拿不到资料页，只返回首页供发现登录态
  if (family === 'public') return null;
  if (family === 'mtorrent') return `${origin}/`;
  // F3NIX 的用户统计是 HTML 三步（PTD beyondhd.ts：/ → /users/<name>.<id> → /bp），
  // 没有 JSON 用户端点；userId 为空时先抓首页拿 meta[name=secret-id] 与头像 title
  if (family === 'beyondhd') return `${origin}/`;
  // 朱雀 / SunnyPT 的用户统计只有 JSON 端点（见 extendedUserApiUrl），HTML 侧是 SPA 空壳
  if (family === 'tnode' || family === 'sunnypt') return null;

  if (!userId) {
    // 首页用于发现登录用户自链接（Unit3D 是 /user/<name>，私站是 userdetails.php?id=）。
    // 只有 NexusPHP 血统的站（ExoticaZ）真的把首页放在 /index.php；
    // AbstractPrivateSite 各家（Bibliotik / KaraGarga / IPTorrents / TorrentLeech / 星空 / HDBits）
    // 都是站根即可访问，写死 index.php 会 404 或跳到错误页面
    return family === 'exoticaz' ? `${origin}/index.php` : `${origin}/`;
  }
  const override = SITE_USER_OVERRIDES.find((entry) => entry.hosts.some((host) => hosts.includes(host)));
  const template = override?.user ?? defaultUserPath(family);
  return origin + template.replace(/\$id\$/g, String(userId));
}

/**
 * M-Team 的 API 与前端不同域：PC 端域（kp/zp/pt/next…）只是 Vue SPA，
 * 检索/资料/做种端点都在 api.m-team.cc（m-team.io 站同理）。
 * 打前端域只会拿到 10KB 的空壳 HTML，检索与统计必然全空。
 */
export function mTeamApiOrigin(site: StoredSite): string {
  return /(?:^|\.)m-team\.io$/.test(hostOf(site)) ? 'https://api.m-team.io' : 'https://api.m-team.cc';
}

/**
 * 用户统计 JSON 端点（Unit3D / mTorrent / F3NIX）。
 * 与 extendedUserInfoUrl 分开：Unit3D 的 /api/user/<id> 只认数字 id，
 * 而 HTML 用户页是 /user/<用户名>，两者不能互相顶替。
 */
export function extendedUserApiUrl(site: StoredSite, userId?: string | number | null): string | null {
  const family = extendedFamilyOf(site);
  if (!family) return null;
  const origin = siteOrigin(site);
  if (family === 'hdarea') return `${origin}/api/v1/user/profile`;
  // Unit3D 的 /api/user/<user> 路由绑定用用户名，数字 id 同样认；
  // 两种标识都来自首页自链接，解析失败（返回 HTML 登录页）时由调用方回退 HTML 用户页
  if (family === 'unit3d') return userId ? `${origin}/api/user/${encodeURIComponent(String(userId))}` : null;
  if (family === 'mtorrent') return `${mTeamApiOrigin(site)}/api/member/profile`;
  if (family === 'beyondhd') return null;
  // 朱雀（PTD zhuque.ts userInfo.process）：GET /api/plugins/ptppUserInfo，
  // 全部字段在 data.*，其中 data.csrfToken 同时是后续 /api/* 请求的 CSRF 令牌来源
  if (family === 'tnode') return `${origin}/api/plugins/ptppUserInfo`;
  // SunnyPT：GET https://api.sunnypt.top/api/v1/mp/profile，字段同样在 data.*
  if (family === 'sunnypt') return `${SUNNYPT_API_BASE}profile`;
  return null;
}

/**
 * BeyondHD 用户资料第二步：/users/<用户名>.<id>（PTD beyondhd.ts getUserExtendInfoFromDetails）。
 * 用户名与 id 来自首页的 img.beta-image-avatar[title] 与 meta[name=secret-id][content]。
 */
export function extendedBeyondhdProfileUrl(site: StoredSite, name: string, id: string): string | null {
  if (extendedFamilyOf(site) !== 'beyondhd' || !name || !id) return null;
  return `${siteOrigin(site)}/users/${encodeURIComponent(name)}.${encodeURIComponent(id)}`;
}

/** 做种统计 JSON 端点（Unit3D / mTorrent）；HTML 做种页见 extendedSeedingUrl */
export function extendedSeedingApiUrl(site: StoredSite): string | null {
  const family = extendedFamilyOf(site);
  if (!family) return null;
  const origin = siteOrigin(site);
  if (family === 'hdarea') return `${origin}/api/v1/user/torrents?type=seeding`;
  if (family === 'unit3d') return `${origin}/api/user/torrents?state=seeding`;
  if (family === 'mtorrent') return `${mTeamApiOrigin(site)}/api/tracker/myPeerStatistics`;
  return null;
}

/** 种子详情链接：JSON 搜索结果只有 id，链接形态按家族拼（M-Team 是 /detail/<id>） */
export function extendedTorrentLink(site: StoredSite, id: string): string {
  const origin = siteOrigin(site);
  const family = extendedFamilyOf(site);
  if (family === 'hdarea') return `${origin}/details.php?id=${encodeURIComponent(id)}`;
  if (family === 'piggo') return `${origin}/detail/${encodeURIComponent(id)}`;
  if (family === 'beyondhd') return `${origin}/torrents/${id}`;
  if (family === 'mtorrent') return `${origin}/detail/${id}`;
  // 朱雀详情页是 /torrent/info/<id>（PTD zhuque.ts 的 url 选择器）
  if (family === 'tnode') return `${origin}/torrent/info/${id}`;
  // SunnyPT 的 details_url 是站点域下的相对路径（PTD sunnypt.ts 的 fixLink 用站点域拼）
  if (family === 'sunnypt') return `${origin}/torrents/${id}`;
  return `${origin}/torrent/${id}`;
}

function defaultUserPath(family: ExtendedFamily): string {
  switch (family) {
    case 'unit3d': return '/users/$id$';
    case 'xbtit': return '/index.php?page=userdetails&id=$id$';
    case 'exoticaz': return '/userdetails.php?id=$id$';
    case 'private': return '/user.php?id=$id$';
    default: return '/userdetails.php?id=$id$';
  }
}

/** 做种列表 URL */
export function extendedSeedingUrl(site: StoredSite, userId?: string | number | null): string | null {
  const family = extendedFamilyOf(site);
  if (!family) return null;
  const origin = siteOrigin(site);
  const hosts = hostsOf(site);
  // mTorrent / F3NIX 只有 JSON 做种端点（extendedSeedingApiUrl），站点本身是 SPA，
  // HTML 侧没有做种页：返回 JSON 地址会让调用方拿它当 HTML 解析，必须给 null
  if (family === 'mtorrent' || family === 'beyondhd' || family === 'tnode' || family === 'sunnypt' || family === 'piggo' || family === 'public') return null;
  const override = SITE_USER_OVERRIDES.find((entry) => entry.hosts.some((host) => hosts.includes(host)));
  const template = override?.seeding ?? defaultSeedingPath(family);
  return origin + template.replace(/\$id\$/g, String(userId ?? ''));
}

function defaultSeedingPath(family: ExtendedFamily): string {
  switch (family) {
    case 'xbtit': return '/index.php?page=usertorrents&active=1&userid=$id$';
    case 'exoticaz': return '/getusertorrentlist.php?userid=$id$&type=seeding';
    case 'private': return '/getusertorrentlist.php?userid=$id$&type=seeding';
    default: return '/userdetails.php?id=$id$';
  }
}

/** 从首页/任意页面发现当前登录用户的标识（id 或用户名） */
export function discoverSelfId(html: string, family: ExtendedFamily): { userId: string | null; username: string | null } {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const hrefOf = (pattern: RegExp): string | null => {
    for (const anchor of Array.from(doc.querySelectorAll('a[href]'))) {
      const href = anchor.getAttribute('href') ?? '';
      if (!pattern.test(href)) continue;
      // 只认顶栏/用户菜单里的自链接，避免抓到页面别处他人的资料链接
      const scope = anchor.closest('#info_block, .userinfo, .userbar, .navbar, nav, #nav, .usermenu, .top-nav, header');
      if (!scope) continue;
      return href;
    }
    return null;
  };
  // Unit3D 的用户页是 /users/<用户名>（复数）：写成 /user/ 一个都匹配不到，
  // 登录用户发现不了，后面的用户页请求就只能打到首页
  const patterns: RegExp[] = family === 'unit3d'
    ? [/\/users\/([^/?#]+)/i]
    : [/userdetails\.php\?[^"' ]*id=(\d+)/i, /user\.php\?[^"' ]*id=(\d+)/i, /user\.php\?u=(\d+)/i, /\/users?\/(\d+)(?:[/?#]|$)/i];
  const href = hrefOf(new RegExp(patterns.map((p) => p.source).join('|'), 'i'));
  if (href) {
    const numeric = href.match(/(?:id|u)=(\d+)/i) ?? href.match(/\/user\/(\d+)(?:[/?#]|$)/i);
    if (numeric) return { userId: numeric[1]!, username: null };
    const named = href.match(/\/users?\/([^/?#]+)/i);
    if (named) return { userId: null, username: decodeURIComponent(named[1]!) };
  }
  return { userId: null, username: null };
}

/* ------------------------------------------------------------------ *
 * 通用「标签 → 值」统计提取
 * ------------------------------------------------------------------ */

export interface LabeledStats {
  uploaded?: string;
  downloaded?: string;
  ratio?: string;
  bonus?: string;
  invites?: string;
  level?: string;
  seeding?: string;
  leeching?: string;
  seedingVolume?: string;
  username?: string;
  /** 顶栏自链接给出的用户 id（XBTIT 的 usercp?uid=、星空的 user_detail.php?uid=） */
  userId?: string;
  /** BeyondHD 资料页的扩展量：上传数 / 下载中 / 完成数 */
  uploads?: string;
  snatches?: string;
  joinTime?: string;
  bonusPerHour?: string;
}

const SIZE_RE = /([\d.,]+\s*[ZEPTGMK]?i?B)\b/i;
const NUM_RE = /([\d.,]+)/;

/** 上传/下载标签：中英文 + 常见别称 */
// \bUp\b / \bDown\b：Bibliotik 的统计格写作「Up: 91.35 GiB」「Down: 65.59 GiB」
const UPLOAD_LABELS = /上[传傳]量|上[传傳]|Uploaded|Upload|\bUp\b/i;
const DOWNLOAD_LABELS = /下[载載]量|下[载載]|Downloaded|Download|\bDown\b/i;
const RATIO_LABELS = /分享率|分享|比率|Ratio|Share\s*Rate/i;
const BONUS_LABELS = /魔力|积分|猫粮|Karma|Bonus|Points|沙粒|星焱|魅力值|金币/i;
const INVITE_LABELS = /邀请|Invites?/i;
const LEVEL_LABELS = /等级|等級|Class|Level/i;
const SEEDING_LABELS = /做种数|做種數|做种|做種|Seeding/i;
const SEEDING_VOLUME_LABELS = /做种大小|做種大小|做种体积|做種體積|Seeding Size|Seeding Volume/i;
const USERNAME_LABELS = /用户[名名]|用戶[名名]|Username/i;

/** 取标签后第一个体积/数字片段。先去掉千分位逗号：否则「1,200」只会匹配到 1 */
function valueAfter(label: string, kind: 'size' | 'number' | 'text'): string | undefined {
  const cleaned = label.replace(/,/g, '');
  if (kind === 'size') {
    return cleaned.match(SIZE_RE)?.[1]?.replace(/\s+/g, ' ');
  }
  if (kind === 'number') {
    return cleaned.match(/[\d.]+/)?.[0];
  }
  // 文本类两种入参：dt/dd、rowhead 传的是纯值（"Power User"），
  // 「标签：值」同元素文本才需要取冒号后的部分。原来一律按冒号切，
  // 纯值会被整段吃掉返回 undefined，结构化解析出的等级全丢
  const sep = cleaned.match(/^[^:：]{1,20}[:：]\s*(.+)$/);
  return (sep ? sep[1]! : cleaned).trim().slice(0, 24) || undefined;
}

/**
 * 通用统计提取：依次尝试四种结构，任一命中即用。
 *  1. dl > dt(标签) + dd(值)
 *  2. table 里 td.rowhead / th(标签) 的右侧单元格
 *  3. li / div 里「标签[:：]值」同元素文本
 *  4. 整页文本里「标签 ... 值」的正则（兜底，噪声最多放最后）
 */
export function parseLabeledStats(html: string): LabeledStats {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: LabeledStats = {};
  // 内联 <script> 里的 JSON（\u0022 之类）会被统计正则当成数字，先剔除。
  // 直接在本文档上删而不再克隆一份：大页面（400KB+）克隆整棵 body 要 100ms 以上
  doc.querySelectorAll('script, style, noscript, template').forEach((node) => node.remove());

  const take = (label: string, kind: 'size' | 'number' | 'text', key: keyof LabeledStats): void => {
    if (out[key]) return;
    const value = valueAfter(label, kind);
    if (value) out[key] = value;
  };

  // 1) dl 的 dt/dd
  for (const dt of Array.from(doc.querySelectorAll('dt'))) {
    const dd = dt.nextElementSibling;
    if (!dd || dd.tagName !== 'DD') continue;
    const label = (dt.textContent ?? '').replace(/\s+/g, ' ').trim();
    const value = (dd.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!label || !value) continue;
    const merged = `${label} ${value}`;
    if (UPLOAD_LABELS.test(label)) take(merged, 'size', 'uploaded');
    else if (DOWNLOAD_LABELS.test(label)) take(merged, 'size', 'downloaded');
    else if (RATIO_LABELS.test(label)) take(merged, 'number', 'ratio');
    else if (SEEDING_VOLUME_LABELS.test(label)) take(merged, 'size', 'seedingVolume');
    else if (SEEDING_LABELS.test(label)) take(merged, 'number', 'seeding');
    else if (INVITE_LABELS.test(label)) take(merged, 'number', 'invites');
    else if (BONUS_LABELS.test(label)) take(merged, 'number', 'bonus');
    else if (LEVEL_LABELS.test(label)) take(value, 'text', 'level');
    else if (USERNAME_LABELS.test(label)) take(value, 'text', 'username');
  }

  // 2) table 的 rowhead / th + 右侧单元格
  for (const head of Array.from(doc.querySelectorAll('td.rowhead, td.head, th.rowhead'))) {
    const cell = head.nextElementSibling;
    if (!cell) continue;
    const label = (head.textContent ?? '').replace(/\s+/g, ' ').trim();
    const value = (cell.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!label || !value) continue;
    const merged = `${label} ${value}`;
    if (UPLOAD_LABELS.test(label)) take(merged, 'size', 'uploaded');
    else if (DOWNLOAD_LABELS.test(label)) take(merged, 'size', 'downloaded');
    else if (RATIO_LABELS.test(label)) take(merged, 'number', 'ratio');
    else if (SEEDING_VOLUME_LABELS.test(label)) take(merged, 'size', 'seedingVolume');
    else if (SEEDING_LABELS.test(label)) take(merged, 'number', 'seeding');
    else if (INVITE_LABELS.test(label)) take(merged, 'number', 'invites');
    else if (BONUS_LABELS.test(label)) take(merged, 'number', 'bonus');
    else if (LEVEL_LABELS.test(label)) take(value, 'text', 'level');
    else if (USERNAME_LABELS.test(label)) take(value, 'text', 'username');
  }

  // 3) li / div / span 的「标签：值」同元素文本
  for (const node of Array.from(doc.querySelectorAll('li, div.stats li, .stats li, .panel-body li, dd, .list-stat'))) {
    const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
    const sep = text.match(/^([^:：]{1,20})[:：]\s*(.+)$/);
    if (!sep) continue;
    const label = sep[1]!;
    const value = sep[2]!;
    const merged = `${label} ${value}`;
    if (UPLOAD_LABELS.test(label)) take(merged, 'size', 'uploaded');
    else if (DOWNLOAD_LABELS.test(label)) take(merged, 'size', 'downloaded');
    else if (RATIO_LABELS.test(label)) take(merged, 'number', 'ratio');
    else if (SEEDING_VOLUME_LABELS.test(label)) take(merged, 'size', 'seedingVolume');
    else if (SEEDING_LABELS.test(label)) take(merged, 'number', 'seeding');
    else if (INVITE_LABELS.test(label)) take(merged, 'number', 'invites');
    else if (BONUS_LABELS.test(label)) take(merged, 'number', 'bonus');
    else if (LEVEL_LABELS.test(label)) take(value, 'text', 'level');
    else if (USERNAME_LABELS.test(label)) take(value, 'text', 'username');
  }

  // 4) 纯文本兜底（Unit3D 的统计面板常是裸文本）：标签后最多跳过 24 个非数字字符再取值。
  //    标签正则必须包成非捕获组——UPLOAD_LABELS 这类是多分支 alternation，
  //    不包的话后面的「[^\d]{0,24}」只作用于最后一个分支，前几个分支永远取不到值
  const text = (doc.body?.textContent ?? '').replace(/\s+/g, ' ');
  const textHit = (label: RegExp, kind: 'size' | 'number' | 'text', key: keyof LabeledStats): void => {
    if (out[key]) return;
    const gap = '[^\\d]{0,24}';
    const pattern = kind === 'size' ? `(?:${label.source})${gap}([\\d.,]+\\s*[ZEPTGMK]?i?B)`
      // 数字类必须以数字开头：否则 "Invites ," 这种残文会让 gap 回溯，
      // 把孤立的逗号/句号当统计值（ExoticaZ 的 invites、Cinemageddon 的 bonus 实测）
      : kind === 'number' ? `(?:${label.source})${gap}(\\d[\\d.,]*)`
        // 文本类（等级）冒号必需：页脚「User Classes / Searching / Text Formatting」
        // 文本相连时，Class 会命中 "Classes" 的前缀，冒号可选就会把
        // "es Searching Text Format" 当等级值。无冒号的裸文本等级（如 dt/dd 的
        // "Class / Power User"）由前三类结构化解析负责，不走这条兜底
        : `(?:${label.source})\\s*[:：]\\s*([^\\r\\n\\t,;，、|]{1,24})`;
    const value = text.match(new RegExp(pattern, 'i'))?.[1]?.replace(/\\s+/g, ' ').trim();
    if (value) out[key] = value;
  };
  textHit(UPLOAD_LABELS, 'size', 'uploaded');
  textHit(DOWNLOAD_LABELS, 'size', 'downloaded');
  textHit(RATIO_LABELS, 'number', 'ratio');
  textHit(INVITE_LABELS, 'number', 'invites');
  textHit(BONUS_LABELS, 'number', 'bonus');
  textHit(LEVEL_LABELS, 'text', 'level');
  return out;
}

/* ------------------------------------------------------------------ *
 * Unit3D 顶栏统计条
 * ------------------------------------------------------------------ */

/**
 * title 语义统计条：TorrentLeech 新版与 ExoticaZ 顶栏同构，是整站 HTML 里唯一可信的数据源。
 * 实测结构：
 *   <div title="Uploaded (Seeding)" class="div-menu-item"> … <span class="link">326.98 GB</span> (0)</div>
 *   <div title="Downloaded (Leeching)" class="div-menu-item"> … 10.94 GB (0)</div>
 *   <div title="Buffer" class="div-menu-item">316.04 GB</div>      ← 缓冲量，不是上传量
 *   <div title="Ratio" class="div-menu-item">29.894</div>
 *   <div class="div-menu-item">… TL Points: 8,531.10</div>          ← 积分
 *   <div class="div-menu-item">… Invites: 4</div>
 * 实测结构（ExoticaZ，title 直接是语义词）：
 *   <div class="d-inline-block mr-2" data-toggle="tooltip" title="Upload"><i class="fa fa-arrow-up"></i> 1.09 TB</div>
 *   <div … title="Download">… 175.16 GB</div> / <div … title="Ratio">… 6.35</div>
 *   <div … title="Buffer">… 0.91 TB</div>                          ← 缓冲量，同样跳过
 * 实测结构（IPTorrents，语义挂在内嵌 tooltip 元素上，且顶栏容器是 div.stats）：
 *   <div class="stats"><div>
 *     <a href="/u/1980835" class="tTipWrap uname"><div class="tTip ttop">Profile</div>chdshitou</a>
 *     <a href="/invite.php" class="tTipWrap"><div class="tTip ttop">Invites</div><b>( 5 )</b></a>
 *     <span class="c_ratio tTipWrap"><div class="tTip ttop">Ratio</div> 8618.623</span>
 *     <span class="tTipWrap"><div class="tTip ttop">Uploaded</div> 323 GB</span>
 *     <span class="tTipWrap"><div class="tTip ttop">Downloaded</div> 38.4 MB</span>
 *     <a href="/peers?u=1980835" class="tTipWrap"><div class="tTip ttop">Active Torrents</div> 0 0</a>
 *     <a href="/mybonus.php" class="tTipWrap"><div class="tTip ttop">Bonus Points</div> 465…</a>
 * 取数规则：优先限定在顶栏容器（div.stats / .ratio-bar）内扫——IPTorrents 的搜索结果行
 * 也大量复用 .tTipWrap，全页扫会把行内数字当成上传/下载量；语义来源是 title 属性或
 * 内嵌 tooltip 元素文本；Buffer / Slots(∞) / Hit and Run / Achievements
 * 这些同栏数字才不会混进上传量（通用「标签→值」提取器在这里必错）。
 */
export function parseTitledRatioBar(html: string): LabeledStats {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, noscript, template').forEach((node) => node.remove());
  const out: LabeledStats = {};
  // 顶栏容器优先：IPTorrents 的 div.stats、ExoticaZ 的 .ratio-bar。
  // 限定容器是关键——IPTorrents 的搜索结果行也大量复用 .tTipWrap，
  // 全页扫会把行内数字当成上传/下载量；TL 的 .div-menu-item 本身只在顶栏出现，无需容器
  const bar = doc.querySelector('div.stats, .ratio-bar') ?? doc.body;
  // 语义来源：title 属性（TL / ExoticaZ）或内嵌 tooltip 元素（IPTorrents 的 .tTip）
  const selector = '.div-menu-item, .tTipWrap, div[title]';
  for (const item of Array.from(bar.querySelectorAll(selector))) {
    const tip = item.querySelector('.tTip, [class*="tTip"]');
    const title = `${item.getAttribute('title') ?? ''} ${(tip?.textContent ?? '')}`.toLowerCase();
    const text = (item.textContent ?? '').replace(/\s+/g, ' ').trim();
    // 统计格里只有「语义词 + 一个数」，文本过长的不是统计条
    if (!text || text.length > 40) continue;
    const size = text.replace(/,/g, '').match(SIZE_RE)?.[1]?.replace(/\s+/g, ' ');
    const number = text.replace(/,/g, '').match(/[\d.]+/)?.[0];
    const source = `${title} ${text.toLowerCase()}`;
    // \bupload\b 而不是 ^upload$：ExoticaZ 的 title 就是 "Upload"，
    // 拼上数值文本后变成 "upload 1.09 tb"，行锚定匹配不到
    if (/(?:uploaded|上传|\bupload\b)/.test(source) && !out.uploaded && size) out.uploaded = size;
    else if (/(?:downloaded|下载|\bdownload\b)/.test(source) && !out.downloaded && size) out.downloaded = size;
    else if (/ratio|分享率|比率/.test(source) && !out.ratio && number) out.ratio = number;
    else if (/(?:tl\s*points|points|bonus|karma|积分|魔力)/.test(source) && !out.bonus && number) out.bonus = number;
    else if (/invites?|邀请/.test(source) && !out.invites && number) out.invites = number;
    // IPTorrents 的「Active Torrents」后面跟「做种 下载」两个数
    else if (/(?:active\s*torrents|活跃)/.test(source) && out.seeding == null && number) out.seeding = number;
  }
  // 用户名与 id：TL 的 .user_poweruser、IPTorrents 的 a.uname（href=/u/<id>）
  const user = doc.querySelector('.user_poweruser, .menu-info .link, a.uname');
  if (user && !out.username) {
    // IPTorrents 的用户链接里嵌了 tooltip 元素（<div class="tTip">Profile</div>chdshitou），
    // 直接取 textContent 会得到 "Profilechdshitou"，先剔除 tooltip 子节点
    const clone = user.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('.tTip, [class*="tTip"]').forEach((node) => node.remove());
    out.username = (clone.textContent ?? '').replace(/\s+/g, ' ').trim() || undefined;
  }
  const idMatch = user?.getAttribute('href')?.match(/\/u\/(\d+)/);
  if (idMatch && !out.userId) out.userId = idMatch[1];
  return out;
}

/* ------------------------------------------------------------------ *
 * XBTIT 顶栏统计条（HD-Space / HD-Torrents）
 * ------------------------------------------------------------------ */

/**
 * XBTIT 顶栏：两个分支站写法不同，都要认。
 * HD-Space（table.lista）：
 *   <td class="green"> UP: 30.09 GB</td><td class="red"> DL:  0.00 KB</td>
 *   <td class="yellow"> Ratio: ---</td><td class="green"><a>Bonus: 18,021.10</a></td>
 *   <td><a href="index.php?page=usercp&uid=215264">My Panel</a></td>
 * HD-Torrents（table.nav）：
 *   Welcome back, chdshitou! (Logout) | Rank: HD Daemon | Ratio: 133.97
 *   &#8593 21.831 TiB | &#8595 166.87 GiB
 *   Seeding 4 / Leeching 0 / Unique 0 | Bonus Points: 394182 | Invites: 0
 * 坑：上传/下载只有箭头没有文字标签（↑/↓ 字符），通用「标签→值」提取器只能拿到 Ratio；
 * Buffer/Slots 这些同栏概念在 XBTIT 不存在，但箭头方向必须认对（↑ 才是上传）。
 */
export function parseXbtitTopBar(html: string): LabeledStats {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, noscript, template').forEach((node) => node.remove());
  // 顶栏就在欢迎语附近：取欢迎标记起的片段，避免页面别处的 "Bonus:"（做种积分说明）抢匹配
  const body = (doc.body?.textContent ?? '').replace(/[\u00a0]/g, ' ').replace(/\s+/g, ' ');
  const welcome = body.match(/Welcome back|欢[迎迎]/i);
  const text = welcome ? body.slice(welcome.index ?? 0, (welcome.index ?? 0) + 900) : body.slice(0, 900);
  const hit = (pattern: RegExp): string | undefined => text.replace(/,/g, '').match(pattern)?.[1];
  const sizeHit = (pattern: RegExp): string | undefined =>
    text.replace(/,/g, '').match(pattern)?.[1]?.replace(/\s+/g, ' ');
  const out: LabeledStats = {};
  const uploaded = sizeHit(/UP\s*[:：]\s*([\d.,]+\s*[KMGT]i?B)/i)
    ?? sizeHit(/[↑↑]\s*([\d.,]+\s*[KMGT]i?B)/i);
  if (uploaded) out.uploaded = uploaded;
  const downloaded = sizeHit(/DL\s*[:：]\s*([\d.,]+\s*[KMGT]i?B)/i)
    ?? sizeHit(/[↓↓]\s*([\d.,]+\s*[KMGT]i?B)/i);
  if (downloaded) out.downloaded = downloaded;
  const ratio = hit(/Ratio\s*[:：]\s*([\d.]+|---|Inf|∞)/i);
  if (ratio) out.ratio = ratio;
  const bonus = hit(/Bonus(?:\s*Points)?\s*[:：]\s*([\d.,]+)/i);
  if (bonus) out.bonus = bonus;
  const invites = hit(/Invites\s*[:：]\s*(\d+)/i);
  if (invites) out.invites = invites;
  // XBTIT 的 Rank 就是用户等级（Members / HD Daemon…）
  // Rank 后面紧跟的是 UP:/DL:/Ratio: 统计格，取值必须停在下一个标签前
  // （HD-Space 是 "Rank: Members UP: 30.09 GB"，贪婪匹配会把 "Members UP" 当等级）
  const rank = text.match(/Rank\s*[:：]\s*([A-Za-z][A-Za-z ']{0,22}?)(?=\s*(?:UP|DL|Ratio|Bonus|Invites|Seeding|Rank)\s*[:：]|$)/i)?.[1];
  if (rank) out.level = rank.trim();
  // 做种数写在 "Seeding 4 / Leeching 0 / Unique 0" 里
  const seeding = text.match(/Seeding[^\d]{0,40}(\d+)/i)?.[1];
  if (seeding != null) out.seeding = seeding;
  const idMatch = html.match(/usercp(?:\.php)?[?&][^"'\s#]{0,40}?uid=(\d+)/i);
  if (idMatch) out.userId = idMatch[1];
  const user = text.match(/Welcome back,\s*([^!(]{1,30}?)!?\s*\(/i)?.[1];
  if (user) out.username = user.trim();
  return out;
}

/* ------------------------------------------------------------------ *
 * 星空 StarSpace 顶栏统计条
 * ------------------------------------------------------------------ */

/**
 * 星空顶栏：多个 <span id='user_info'> 并列，每格「标签：值」，但体积单位省略 B
 * （「上传：30.53 G」「下载：0.00 K」），做种/下载数挂在 img[alt] 后面的数字上。
 *   <span id='user_info'>欢迎：<a href='../p_user/user_detail.php?uid=10054'><span class='uc1'>chdshitou</span></a></span>
 *   <span id='user_info'><a>贡献：0.244</a></span>          ← 分享率
 *   <span id='user_info'><a>魔力：29,124.3</a></span>      ← 站点积分（与「积分」并列，取魔力）
 *   <span id='user_info'><a>上传：30.53 G</a></span>
 *   <span id='user_info_no_hover'>下载：0.00 K</span>       ← 注意这个 id 不带 hover 后缀
 *   <span id='user_info'><a><img alt='做种数' title='做种数'> 0</a></span>
 */
export function parseStarSpaceTopBar(html: string): LabeledStats {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: LabeledStats = {};
  const cells = Array.from(doc.querySelectorAll("span[id^='user_info']"));
  /** 「上传：30.53 G」无 B 单位：整格是「数字 + 单字母单位」时才认 */
  const bareSize = (text: string): string | undefined => {
    const hit = text.replace(/,/g, '').match(/^([\d.]+)\s*([KMGT]i?B|[KMGT])$/);
    return hit ? `${hit[1]} ${hit[2]}` : undefined;
  };
  for (const cell of cells) {
    const text = (cell.textContent ?? '').replace(/[\u00a0]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (/^上传[:：]/.test(text) && !out.uploaded) out.uploaded = bareSize(text.slice(3)) ?? text.slice(3).trim();
    else if (/^下载[:：]/.test(text) && !out.downloaded) out.downloaded = bareSize(text.slice(3)) ?? text.slice(3).trim();
    else if (/^魔力[:：]/.test(text) && !out.bonus) out.bonus = text.slice(3).replace(/[^\d.]/g, '') || undefined;
    else if (/^积分[:：]/.test(text) && !out.bonus) out.bonus = text.slice(3).replace(/[^\d.]/g, '') || undefined;
    else if (/^贡献[:：]/.test(text) && !out.ratio) out.ratio = text.slice(3).replace(/[^\d.]/g, '') || undefined;
  }
  // 做种/下载数：img 的 alt 是语义，后面跟数字
  for (const img of Array.from(doc.querySelectorAll("span[id^='user_info'] img[alt]"))) {
    const alt = (img.getAttribute('alt') ?? '').trim();
    const number = (img.parentElement?.textContent ?? '').replace(/[\u00a0]/g, ' ').match(/([\d.]+)/)?.[1];
    if (number == null) continue;
    if (alt === '做种数' && out.seeding == null) out.seeding = number;
    else if (alt === '下载数' && out.leeching == null) out.leeching = number;
  }
  const detail = doc.querySelector("a[href*='user_detail.php?uid=']");
  const idMatch = detail?.getAttribute('href')?.match(/uid=(\d+)/);
  if (idMatch) out.userId = idMatch[1];
  const name = doc.querySelector("span[id^='user_info'] .uc1, span[id^='user_info'] a");
  const username = (name?.textContent ?? '').trim();
  if (username && username.length <= 30) out.username = username;
  return out;
}

/**
 * 顶栏统计条统一入口：按架构族/域名选分支解析器。
 * parseUserInfo 的行式与全文正则在私站模板上基本失效（没有 td.rowhead、
 * 页面别处的数字还会抢匹配），各站顶栏是唯一结构稳定的数据源。
 */
/* ------------------------------------------------------------------ *
 * Audiences（audiences.me）顶栏统计条
 * ------------------------------------------------------------------ */

/**
 * Audiences 顶栏：class 名即语义，与 Unit3D 的 ratio-bar 同思路，比按标签文本猜可靠。
 * 实测结构（站内任意页面都有，userdetails.php 同样带）：
 *   <div class="site-userbar__compact-data">
 *     <span class="site-userbar__compact-metric site-userbar__compact-metric--ratio"><i…></i><span>4.870</span></span>
 *     <span class="site-userbar__compact-metric site-userbar__compact-metric--uploaded">…<span>5.561 TB</span></span>
 *     <span class="site-userbar__compact-metric site-userbar__compact-metric--downloaded">…<span>1.142 TB</span></span>
 *     <a class="…--bonus …--link" href="mybonus.php" title="爆米花 263,454.9">…<span>263,454.9</span></a>
 *     <span class="…--seeding-bonus" title="做种积分 2,413,465.6">…<span>2,413,465.6</span></span>
 *     <span class="…--active" title="活跃 ↑ 34 / ↓ 0">…<span>↑ 34 / ↓ 0</span></span>
 *     <a class="…--hr" href="myhr.php" title="H&R 0/0/0">…<span>0/0/0</span></a>
 *   </div>
 * 坑：
 *  - --seeding-bonus 是做种积分、--hr 是 H&R，都不是魔力值/邀请数，不能映射；
 *  - --active 的「↑ 34 / ↓ 0」↑ 是做种数、↓ 是下载数；
 *  - 头像节点上还挂了一份 data-uploader-stats JSON（上传量/下载量/爆米花/做种积分，
 *    没有分享率），class 变动时用它兜底。JSON 里是 &quot; 转义引号，DOMParser 取属性已还原。
 */
export function parseAudiencesTopBar(html: string): LabeledStats {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: LabeledStats = {};
  const bar = doc.querySelector('.site-userbar__compact-data');
  if (bar) {
    const itemText = (suffix: string): string =>
      (bar.querySelector(`.site-userbar__compact-metric--${suffix}`)?.textContent ?? '')
        .replace(/[\u00a0]/g, ' ').replace(/\s+/g, ' ').trim();
    const readSize = (suffix: string, key: keyof LabeledStats): void => {
      const hit = itemText(suffix).match(/([\d.,]+\s*[ZEPTGMK]?i?B)/i);
      if (hit) out[key] = hit[1]!.replace(/\s+/g, ' ');
    };
    const readNumber = (suffix: string, key: keyof LabeledStats): void => {
      const hit = itemText(suffix).replace(/,/g, '').match(/\d[\d.]*/);
      if (hit) out[key] = hit[0];
    };
    readSize('uploaded', 'uploaded');
    readSize('downloaded', 'downloaded');
    readNumber('ratio', 'ratio');
    readNumber('bonus', 'bonus');
    // 「↑ 34 / ↓ 0」：↑ 是做种数、↓ 是下载数
    const active = itemText('active').match(/[↑↑]\s*(\d+)/);
    if (active) out.seeding = active[1]!;
    const leeching = itemText('active').match(/[↓↓]\s*(\d+)/);
    if (leeching) out.leeching = leeching[1]!;
  }
  // data-uploader-stats：class 改版时的兜底，键名是「上传量：」「下载量：」「爆米花：」
  const statsRaw = doc.querySelector('[data-uploader-stats]')?.getAttribute('data-uploader-stats');
  if (statsRaw) {
    let entries: Array<{ label?: string; value?: string }> = [];
    try {
      entries = JSON.parse(statsRaw) as Array<{ label?: string; value?: string }>;
    } catch {
      entries = [];
    }
    for (const entry of entries) {
      const label = entry.label ?? '';
      const value = entry.value ?? '';
      if (/上[传傳]量/.test(label) && !out.uploaded && /[\d.,]+\s*[ZEPTGMK]?i?B/i.test(value)) {
        out.uploaded = value.replace(/\s+/g, ' ');
      } else if (/下[载載]量/.test(label) && !out.downloaded && /[\d.,]+\s*[ZEPTGMK]?i?B/i.test(value)) {
        out.downloaded = value.replace(/\s+/g, ' ');
      } else if (/爆米花|魔力/.test(label) && !out.bonus) {
        out.bonus = value.replace(/,/g, '');
      }
    }
  }
  return out;
}

export function parseSiteTopBar(site: StoredSite, html: string): LabeledStats {
  const family = extendedFamilyOf(site);
  if (family === 'xbtit') return parseXbtitTopBar(html);
  if (family === 'exoticaz') return parseTitledRatioBar(html);
  const host = hostOf(site);
  // TorrentLeech / IPTorrents 都是 AbstractPrivateSite 血统，按域名单独认（含常用镜像）
  if (host === 'torrentleech.org' || host === 'tlgetin.cc' || host === 'tleechreload.org') return parseTitledRatioBar(html);
  if (host === 'iptorrents.com' || host === 'iptorrents.me') return parseTitledRatioBar(html);
  // 星空同为 AbstractPrivateSite，按域名认
  if (host === 'star-space.net' || host === 'shadowflow.org') return parseStarSpaceTopBar(html);
  // Audiences（audiences.me）：NexusPHP 但顶栏是语义 class（--ratio/--uploaded/--downloaded），
  // 且统计卡片是「值在前、标签在后」，通用「标签→后面第一个数字」的正则会抓错
  if (host === 'audiences.me') return parseAudiencesTopBar(html);
  return {};
}

/**
 * Unit3D 顶栏统计条：class 名即语义，比按标签文本猜可靠，也不受页面里其它数字干扰。
 * 实测结构（Blutopia / AsianCinema  torrent 详情页）：
 *   <ul class="top-nav__ratio-bar">
 *     <li class="ratio-bar__uploaded"  title="上传">   <a><i></i> 5.88 TiB</a></li>
 *     <li class="ratio-bar__downloaded" title="下载">  <a><i></i> 1.1 GiB</a></li>
 *     <li class="ratio-bar__seeding"   title="做种">   <a><i></i> 0</a></li>
 *     <li class="ratio-bar__ratio"     title="分享率"> <a><i></i> 5455.83</a></li>
 *     <li class="ratio-bar__points"    title="我的魔力"><a><i></i> 5 961 506</a></li>
 *   </ul>
 *   <a class="top-nav__username--highresolution" href="/users/chdshitou">chdshitou</a>
 * 注意：ratio-bar__buffer 是下载额度、ratio-bar__tokens 是免费令，都不是做种体积/邀请数，不能映射。
 */
export function parseUnit3dRatioBar(html: string): LabeledStats {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: LabeledStats = {};
  const bar = doc.querySelector('.top-nav__ratio-bar, ul.ratio-bar');
  if (!bar) return out;
  const itemText = (className: string): string =>
    (bar.querySelector(`li.${className}`)?.textContent ?? '').replace(/[\u00a0]/g, ' ').replace(/\s+/g, ' ').trim();
  const readSize = (className: string, key: keyof LabeledStats): void => {
    const hit = itemText(className).match(/([\d.,]+\s*[ZEPTGMK]?i?B)/i);
    if (hit) out[key] = hit[1]!.replace(/\s+/g, ' ');
  };
  // 数字按三位分组书写（5 961 506），取值时去掉分组空格与千分位
  const readNumber = (className: string, key: keyof LabeledStats): void => {
    const hit = itemText(className).match(/\d[\d.,\s]*\d|\d/);
    const value = hit?.[0]?.replace(/[\s,]/g, '');
    if (value) out[key] = value;
  };
  readSize('ratio-bar__uploaded', 'uploaded');
  readSize('ratio-bar__downloaded', 'downloaded');
  readNumber('ratio-bar__seeding', 'seeding');
  readNumber('ratio-bar__ratio', 'ratio');
  readNumber('ratio-bar__points', 'bonus');
  readNumber('ratio-bar__invites', 'invites');
  // 用户名：顶栏自链接，Unit3D 的用户页是 /users/<用户名>（复数）
  const self = doc.querySelector('a.top-nav__username--highresolution, .top-nav__username');
  const named = self?.getAttribute('href')?.match(/\/users\/([^/?#]+)/i);
  if (named) out.username = decodeURIComponent(named[1]!);
  else {
    const text = (self?.textContent ?? '').trim();
    if (text) out.username = text;
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * JSON 响应解析
 * ------------------------------------------------------------------ */

/** Unit3D `/api/user/torrents?state=seeding`：{data:[{name,size,seeders,...}]} */
export function parseUnit3dSeeding(payload: unknown): { count: number; volume: string } {
  const rows = (payload as { data?: unknown[] } | null)?.data;
  if (!Array.isArray(rows)) return { count: 0, volume: formatSize(0) };
  let bytes = 0;
  let count = 0;
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const item = row as { size?: number; name?: string; attributes?: { size?: number; name?: string } };
    const size = num(item.size) ?? num(item.attributes?.size);
    // size 为 0 的不是真实做种条目（占位行/已删除种子），计数会虚高
    if (size == null || size <= 0) continue;
    count += 1;
    bytes += size;
  }
  return { count, volume: formatSize(bytes) };
}

/** Unit3D `/api/user/<name>`：{data:{uploaded,downloaded,ratio,seedbonus,...}} */
export function parseUnit3dUserJson(payload: unknown): LabeledStats {
  const root = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  if (!root) return {};
  const wrapped = root.data && typeof root.data === 'object' && !Array.isArray(root.data)
    ? (root.data as Record<string, unknown>)
    : null;
  const data = wrapped ?? root;
  const out: LabeledStats = {};
  const id = data.id;
  if (id != null && String(id).trim()) out.userId = String(id).trim();
  const uploaded = num(data.uploaded);
  const downloaded = num(data.downloaded);
  if (uploaded != null) out.uploaded = formatSize(uploaded);
  if (downloaded != null) out.downloaded = formatSize(downloaded);
  const ratio = data.ratio;
  if (typeof ratio === 'number' || typeof ratio === 'string') out.ratio = String(ratio);
  const bonus = num(data.seedbonus) ?? num(data.bonus_points) ?? num(data.bon);
  if (bonus != null) out.bonus = String(bonus);
  const invites = num(data.invites);
  if (invites != null) out.invites = String(invites);
  const rawGroup = data.group;
  const rawClass = data.class;
  const level = (typeof rawGroup === 'string' && rawGroup.trim() ? rawGroup.trim() : undefined)
    ?? str((rawGroup as Record<string, unknown> | undefined)?.name)
    ?? (typeof rawClass === 'string' && rawClass.trim() ? rawClass.trim() : undefined)
    ?? str((rawClass as Record<string, unknown> | undefined)?.name);
  if (level) out.level = level;
  const username = data.username;
  if (typeof username === 'string' && username.trim()) out.username = username.trim();
  return out;
}

export function parseMTeamProfile(payload: unknown): LabeledStats {
  const data = (payload as { data?: Record<string, unknown> } | null)?.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const member = data.memberCount as Record<string, unknown> | undefined;
  if (!member || typeof member !== 'object' || Array.isArray(member)) return {};
  const out: LabeledStats = {};
  const uploaded = num(member.uploaded);
  const downloaded = num(member.downloaded);
  if (uploaded != null) out.uploaded = formatSize(uploaded);
  if (downloaded != null) out.downloaded = formatSize(downloaded);
  const ratio = member.shareRate ?? member.ratio;
  if (typeof ratio === 'number' || typeof ratio === 'string') out.ratio = String(ratio);
  else if (uploaded != null && downloaded != null) out.ratio = downloaded > 0 ? String(uploaded / downloaded) : uploaded > 0 ? '∞' : '0';
  const bonus = num(member.bonus);
  if (bonus != null) out.bonus = String(bonus);
  const invites = num(member.invitations) ?? num(member.inviteNum);
  if (invites != null) out.invites = String(invites);
  const roles = ['User', 'Power User', 'Elite User', 'Crazy User', 'Insane User', 'Veteran User', 'Extreme User', 'Ultimate User', 'mTorrent Master', 'VIP'];
  const role = data.role;
  const level = role != null ? roles[Number(role) - 1] ?? String(role) : member.levelName;
  if (typeof level === 'string' && level) out.level = level;
  const username = data.username;
  if (typeof username === 'string' && username) out.username = username;
  const userId = num(data.id);
  if (userId != null) out.userId = String(userId);
  return out;
}

export function parseMTeamPeerStats(payload: unknown): { count: number; volume: string } {
  const data = (payload as { data?: Record<string, unknown> } | null)?.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { count: 0, volume: formatSize(0) };
  return { count: num(data.seederCount) ?? 0, volume: formatSize(num(data.seederSize) ?? 0) };
}

/**
 * BeyondHD（F3NIX）用户统计：PTD beyondhd.ts 走的是 HTML 三步，没有 /api/user 这个端点。
 *  1) GET /                    → id/name + ul#beta-stats 里的上传/下载/分享率/魔力/做种/H&R
 *  2) GET /users/<name>.<id>   → 等级、上传数、做种/下载/完成数、加入时间、做种体积
 *  3) GET /bp                  → 每小时魔力
 * 三步各取一部分，任何一步拿不到都不该让另外两步的结果作废，所以分开解析再合并。
 */
export function parseBeyondhdHomeUser(html: string): LabeledStats {
  const doc = parseHtml(html);
  const out: LabeledStats = {};
  const secret = doc.querySelector("meta[name='secret-id']")?.getAttribute('content')?.trim();
  if (secret) out.userId = secret;
  const name = doc.querySelector('img.beta-image-avatar')?.getAttribute('title')?.trim();
  if (name) out.username = name;
  // ul#beta-stats 的每一项都是「<a><i class=fas fa-xxx/>文本</a>」，图标 class 即语义
  const statItem = (icon: string): string | null => {
    const anchor = doc.querySelector(`ul#beta-stats li a:has(> i.fas.${icon})`)
      // 分享率那一项的图标多包了一层 span（<a><span><i class="fas fa-sync-alt"/></span>6.548</a>），
      // :has(> i) 只认直接子节点会漏掉，退回按 class 找图标再取所在链接文本
      ?? Array.from(doc.querySelectorAll(`ul#beta-stats li a i.fas.${icon}`))
        .map((iconNode) => iconNode.closest('a'))
        .find(Boolean) as Element | null;
    const text = (anchor?.textContent ?? '').replace(/\s+/g, ' ').trim();
    return text || null;
  };
  const uploaded = statItem('fa-arrow-up');
  if (uploaded) out.uploaded = firstSizeIn(uploaded) ?? uploaded;
  const downloaded = statItem('fa-arrow-down');
  if (downloaded) out.downloaded = firstSizeIn(downloaded) ?? downloaded;
  const ratio = statItem('fa-sync-alt');
  if (ratio) out.ratio = firstNumberIn(ratio) ?? ratio;
  const bonus = statItem('fa-star');
  if (bonus) out.bonus = firstNumberIn(bonus) ?? bonus;
  const seeding = statItem('fa-seedling');
  if (seeding) out.seeding = firstNumberIn(seeding) ?? seeding;
  const hnr = statItem('fa-skull-crossbones');
  if (hnr && !out.seeding) out.seeding = firstNumberIn(hnr) ?? hnr;
  return out;
}

/** BeyondHD 第二步：/users/<name>.<id> 资料页 */
export function parseBeyondhdProfileUser(html: string): LabeledStats {
  const doc = parseHtml(html);
  const out: LabeledStats = {};
  /** 站点用 <div style="margin-left:…"><a class=beta-alert title="User">…</a></div> 标等级 */
  const level = doc.querySelector("div[style*='margin-left'] a.beta-alert")?.getAttribute('title')?.trim();
  if (level) out.level = level;
  /** 「Uploads / Leeching / Snatches」三个方块：PTD beyondhd.ts 取 .button-right 下
   *  第 1 / 2 / 4 个子节点（第 3 个是另一项统计），数字在 .class-highlight 或 .bhd-tidbit-icon 里 */
  const blockText = (position: number): string | null => {
    const holder = doc.querySelector('.button-right');
    const block = holder ? Array.from(holder.children)[position - 1] : null;
    if (!block) return null;
    const marker = block.querySelector('.class-highlight, .bhd-tidbit-icon');
    if (marker) return (marker.textContent ?? '').replace(/\s+/g, ' ').trim() || null;
    // 没有专用标记类时，从整块文本里挑最后一段纯数字（块首是标签文字）
    const parts = (block.textContent ?? '').replace(/\s+/g, ' ').trim().split(' ');
    return parts.filter((part) => /^[\d,]+$/.test(part)).pop() ?? null;
  };
  const uploads = blockText(1);
  if (uploads) out.uploads = firstNumberIn(uploads) ?? undefined;
  const leeching = blockText(2);
  if (leeching) out.leeching = firstNumberIn(leeching) ?? undefined;
  const snatches = blockText(4);
  if (snatches) out.snatches = firstNumberIn(snatches) ?? undefined;
  /** 资料表明细行：<td class=bhd-user-left>标签</td><td><span class=badge-user>值</span></td> */
  const rowValue = (label: RegExp): string | null => {
    for (const cell of Array.from(doc.querySelectorAll('td.bhd-user-left'))) {
      if (!label.test((cell.textContent ?? '').replace(/\s+/g, ' ').trim())) continue;
      const value = cell.nextElementSibling;
      const text = (value?.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (text) return text;
    }
    return null;
  };
  const realRatio = rowValue(/Real Ratio/i);
  if (realRatio) out.ratio = firstNumberIn(realRatio) ?? out.ratio;
  const seedingSize = rowValue(/Active Seed Size/i);
  if (seedingSize) out.seedingVolume = firstSizeIn(seedingSize) ?? undefined;
  const joinTime = doc.querySelector("div.button-holder h5")?.textContent?.match(/Member Since:\s*(\d{4}-\d{2}-\d{2})/);
  if (joinTime) out.joinTime = joinTime[1];
  const bonusPerHour = doc.querySelector('.panel-body.no-padding .hd-table > div:first-child .class-bold');
  const bph = (bonusPerHour?.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (bph) out.bonusPerHour = firstNumberIn(bph) ?? undefined;
  return out;
}

/** BeyondHD 第三步：/bp 的每小时魔力 */
export function parseBeyondhdBonusPage(html: string): LabeledStats {
  const doc = parseHtml(html);
  const node = doc.querySelector('.panel-body.no-padding .hd-table > div:first-child .class-bold');
  const text = (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
  return text ? { bonusPerHour: firstNumberIn(text) ?? undefined } : {};
}

/**
 * 朱雀（TNode）用户统计：GET /api/plugins/ptppUserInfo，字段全在 data.*（PTD zhuque.ts）。
 * data.csrfToken 是后续 /api/* 请求的 CSRF 令牌，单独返回给调用方缓存。
 */
export function parseTnodeUserInfo(payload: unknown): LabeledStats & { csrfToken?: string } {
  const data = (payload as { data?: Record<string, unknown> } | null)?.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const out: LabeledStats & { csrfToken?: string } = {};
  const id = num(data.id);
  if (id != null) out.userId = String(id);
  const name = str(data.name);
  if (name) out.username = name;
  const level = str(data.levelName);
  if (level) out.level = level;
  const uploaded = num(data.uploaded);
  if (uploaded != null) out.uploaded = formatSize(uploaded);
  const downloaded = num(data.downloaded);
  if (downloaded != null) out.downloaded = formatSize(downloaded);
  const ratio = data.uploaded != null && data.downloaded != null
    ? ratioOf(num(data.uploaded), num(data.downloaded))
    : null;
  if (ratio != null) out.ratio = ratio;
  const bonus = num(data.bonus);
  if (bonus != null) out.bonus = String(bonus);
  const seeding = num(data.seeding);
  if (seeding != null) out.seeding = String(seeding);
  const seedingSize = num(data.seedingSize);
  if (seedingSize != null) out.seedingVolume = formatSize(seedingSize);
  const invites = num(data.invites);
  if (invites != null) out.invites = String(invites);
  const csrf = str(data.csrfToken);
  if (csrf) out.csrfToken = csrf;
  return out;
}

/** SunnyPT 用户统计：GET https://api.sunnypt.top/api/v1/mp/profile，字段在 data.*（PTD sunnypt.ts） */
export function parseSunnyptProfile(payload: unknown): LabeledStats {
  const data = (payload as { data?: Record<string, unknown> } | null)?.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const out: LabeledStats = {};
  const id = num(data.id);
  if (id != null) out.userId = String(id);
  const name = str(data.username);
  if (name) out.username = name;
  const uploaded = num(data.uploaded);
  if (uploaded != null) out.uploaded = formatSize(uploaded);
  const downloaded = num(data.downloaded);
  if (downloaded != null) out.downloaded = formatSize(downloaded);
  const ratio = data.ratio;
  if (typeof ratio === 'number' && Number.isFinite(ratio)) {
    out.ratio = ratio.toFixed(1);
  } else if (typeof ratio === 'string' && ratio.trim()) {
    const r = Number(ratio.replace(/,/g, ''));
    out.ratio = Number.isFinite(r) ? r.toFixed(1) : ratio.trim();
  }
  const bonus = num(data.bonus);
  if (bonus != null) out.bonus = bonus.toFixed(1);
  const seeding = num(data.seeding_count);
  if (seeding != null) out.seeding = String(seeding);
  const leeching = num(data.leeching_count);
  if (leeching != null) out.leeching = String(leeching);
  const seedingSize = num(data.seeding_size);
  if (seedingSize != null) out.seedingVolume = formatSize(seedingSize);
  const level = str(data.level);
  if (level) out.level = level;
  return out;
}

/** Piggo laboratory `/me` response. Accept both flat stats and nested user/profile objects. */
export function parsePiggoUserInfo(payload: unknown): LabeledStats {
  const root = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
  const data = root.data && typeof root.data === 'object' && !Array.isArray(root.data)
    ? root.data as Record<string, unknown>
    : root;
  // The lab API documentation names these values under `stats`, while real
  // responses may nest stats under `user`, `profile`, or `traffic` as well.
  // Walk the whole response tree so an extra wrapper level doesn't silently
  // drop the account's transfer totals.
  const scopes: Record<string, unknown>[] = [];
  const visit = (value: unknown, depth = 0): void => {
    if (depth > 6 || !value || typeof value !== 'object' || Array.isArray(value)) return;
    const scope = value as Record<string, unknown>;
    scopes.push(scope);
    for (const nested of Object.values(scope)) visit(nested, depth + 1);
  };
  visit(data);
  const read = (keys: string[]): unknown => {
    const aliases = new Set(keys.map((key) => key.toLowerCase().replace(/[^a-z0-9]/g, '')));
    for (const scope of scopes) {
      for (const [key, value] of Object.entries(scope)) {
        if (value != null && aliases.has(key.toLowerCase().replace(/[^a-z0-9]/g, ''))) return value;
      }
    }
    return undefined;
  };
  const unwrap = (value: unknown): unknown => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    const object = value as Record<string, unknown>;
    for (const key of ['bytes', 'value', 'total', 'amount']) if (object[key] != null) return object[key];
    return value;
  };
  const size = (keys: string[]): string | undefined => {
    const value = unwrap(read(keys));
    if (typeof value === 'number' && Number.isFinite(value)) return formatSize(value);
    if (typeof value === 'string' && value.trim()) {
      if (/^[\d,.]+$/.test(value.trim())) return formatSize(Number(value.replace(/,/g, '')));
      return value.trim();
    }
    return undefined;
  };
  const text = (keys: string[]): string | undefined => {
    const value = unwrap(read(keys));
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return undefined;
  };
  const out: LabeledStats = {
    uploaded: size(['uploaded', 'upload', 'uploaded_bytes', 'upload_bytes', 'total_uploaded', 'total_upload', 'uploaded_size', 'upload_size', 'total_uploaded_bytes', 'total_upload_bytes', 'up', 'up_bytes', 'up_size']),
    downloaded: size(['downloaded', 'download', 'downloaded_bytes', 'download_bytes', 'total_downloaded', 'total_download', 'downloaded_size', 'download_size', 'total_downloaded_bytes', 'total_download_bytes', 'down', 'down_bytes', 'down_size']),
    ratio: text(['ratio', 'share_ratio', 'shareRatio', 'share_rate', 'shareRate', 'share', 'ratio_value']),
    bonus: text(['bonus', 'bonus_points', 'bonusPoints', 'karma', 'points']),
    invites: text(['invites', 'invite_count', 'inviteCount']),
    level: text(['level', 'class', 'class_name', 'className', 'user_class', 'userClass']),
    username: text(['username', 'user_name', 'name', 'nickname']),
    userId: text(['id', 'uid', 'user_id', 'userId']),
    seeding: text(['seeding_count', 'seedingCount', 'seed_count', 'seedCount']),
  };
  return Object.fromEntries(Object.entries(out).filter(([, value]) => value != null)) as LabeledStats;
}

/** Extract seeding totals from the flexible category shape returned by `/me/torrents`. */
export function parsePiggoSeeding(payload: unknown): { count?: number; volume?: string } {
  const root = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
  const dataRows = Array.isArray(root.data) ? root.data as unknown[] : undefined;
  const data = root.data && typeof root.data === 'object' && !Array.isArray(root.data)
    ? root.data as Record<string, unknown>
    : root;
  const keys = ['items', 'torrents', 'seeding', 'seeds', 'seeding_torrents', 'seedingTorrents', 'seeded', 'seeded_torrents'];
  let rows: unknown[] | undefined = dataRows;
  for (const key of keys) if (Array.isArray(data[key])) { rows = data[key] as unknown[]; break; }
  let count = rows?.length;
  let bytes = 0;
  if (rows) for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const value = (row as Record<string, unknown>).size ?? (row as Record<string, unknown>).total_size;
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) bytes += value;
    else if (typeof value === 'string' && value.trim()) bytes += parseSize(value) || 0;
  }
  const rawCount = data.total ?? data.count ?? root.total ?? root.count ?? data.seeding_count ?? data.seedingCount ?? data.seed_count ?? data.seedCount;
  if (count == null && typeof rawCount === 'number' && Number.isFinite(rawCount)) count = rawCount;
  const rawVolume = data.seeding_size ?? data.seedingSize ?? data.seeding_volume ?? data.seedingVolume ?? data.total_size ?? root.total_size;
  const volume = typeof rawVolume === 'number' && rawVolume > 0 ? formatSize(rawVolume)
    : typeof rawVolume === 'string' && rawVolume.trim() ? rawVolume.trim()
      : bytes > 0 ? formatSize(bytes) : undefined;
  return { count, volume };
}

/** 上传/下载推算分享率：下载为 0 时站点一律显示 Inf，不能除出 0 或 NaN */
export function ratioOf(uploaded: number | null, downloaded: number | null): string | null {
  if (uploaded == null || downloaded == null) return null;
  if (downloaded <= 0) return uploaded > 0 ? '∞' : '0';
  return String(Math.round((uploaded / downloaded) * 1000) / 1000);
}

/** 朱雀 / BeyondHD 的标签表（PTD zhuque.ts tagsMap、beyondhd.ts statusTags） */
export const TNODE_TAG_MAP: Record<number, string> = {
  601: '官方', 602: '禁转', 603: '国语', 604: '中字', 611: '杜比视界',
  613: 'HDR10', 614: '特效字幕', 621: '完结', 622: '分集',
};

/** 朱雀分类表（PTD zhuque.ts categoryMap / mediumMap / resolutionMap / videoCodingMap） */
export const TNODE_CATEGORY_MAP: Record<number, string> = {
  501: '电影', 502: '剧集', 503: '动画', 504: '节目', 599: '其它',
};
export const TNODE_MEDIUM_MAP: Record<number, string> = {
  301: 'UHD Blu-ray', 302: 'UHD Blu-ray DIY', 303: 'Blu-ray', 304: 'Blu-ray DIY', 305: 'Remux',
  306: 'Encode', 307: 'UHDTV', 308: 'HDTV', 309: 'WEB-DL', 399: 'Other',
};
export const TNODE_RESOLUTION_MAP: Record<number, string> = {
  401: '720p', 402: '1080i', 403: '1080p', 404: '2160p', 499: 'Other',
};
export const TNODE_VIDEO_CODING_MAP: Record<number, string> = {
  101: 'H264', 102: 'H265', 103: 'x264', 104: 'x265', 199: 'Other',
};

/** 朱雀标签：uploadRate===2 → 2xUp、downloadRate===0 → Free，再加 tags[] 里的中文标签 */
export function tnodeTags(row: Record<string, unknown>): string[] {
  const tags: string[] = [];
  if (num(row.uploadRate) === 2) tags.push('2xUp');
  if (num(row.downloadRate) === 0) tags.push('Free');
  const list = Array.isArray(row.tags) ? row.tags : [];
  for (const item of list) {
    const name = TNODE_TAG_MAP[Number(item)];
    if (name) tags.push(name);
  }
  return tags;
}

/** BeyondHD 促销/类型旗标（PTD beyondhd.ts parseTorrentRowForTags 的 statusTags） */
export function beyondhdTags(row: Record<string, unknown>): string[] {
  const flags: Array<[string, string]> = [
    ['exclusive', 'Excl.'], ['promo25', '75%'], ['promo50', '50%'], ['promo75', '25%'],
    ['freeleech', 'Freeleech'], ['limited', 'Freeleech(UL)'], ['rewind', 'Rewind'],
    ['refund', 'Refund'], ['rescue', 'Rescue'], ['reboot', 'Reboot'], ['tv_pack', '完结'],
  ];
  const tags: string[] = [];
  for (const [key, name] of flags) if (num(row[key]) === 1) tags.push(name);
  // audios / subtitles 是「Chinese, English」这种逗号串，出现中文即打中配/中字
  const chinese = /(Chinese|Cantonese)(\s*\(.*\))?/i;
  const audios = str(row.audios)?.split(', ') ?? [];
  if (audios.some((item) => chinese.test(item))) tags.push('中配');
  const subtitles = str(row.subtitles)?.split(', ') ?? [];
  if (subtitles.some((item) => chinese.test(item))) tags.push('中字');
  tags.push('H&R');
  return tags;
}

/** SunnyPT 标签：H&R + 站点自带的 tags[]（PTD sunnypt.ts parseTorrentRowForTags） */
export function sunnyptTags(row: Record<string, unknown>): string[] {
  const tags: string[] = [];
  if (row.hit_and_run === true) tags.push('H&R');
  const list = Array.isArray(row.tags) ? row.tags : [];
  for (const item of list) {
    const name = typeof item === 'string' ? item.trim() : firstString(item, ['name', 'label', 'title']);
    if (name) tags.push(name);
  }
  return tags;
}

/** 朱雀 / BeyondHD / SunnyPT 的促销文案，供卡片副标题展示 */
export function extendedPromotionLabel(site: StoredSite, row: Record<string, unknown>): string | undefined {
  const family = extendedFamilyOf(site);
  if (family === 'sunnypt') {
    const promotion = row.promotion as Record<string, unknown> | undefined;
    if (promotion?.is_active !== true) return undefined;
    const down = num(promotion.down_multiplier);
    const up = num(promotion.up_multiplier);
    const parts: string[] = [];
    if (down === 0) parts.push('Free');
    else if (down != null && down < 1) parts.push(`${Math.round(down * 100)}%`);
    if (up != null && up > 1) parts.push(`${up}x Up`);
    return parts.length ? parts.join(' / ') : undefined;
  }
  const tags = family === 'tnode' ? tnodeTags(row) : family === 'beyondhd' ? beyondhdTags(row) : [];
  return tags.length ? tags.join(' / ') : undefined;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function num(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim())) return Number(value);
  return null;
}

/** 解析整页 HTML；本模块不发请求，DOMParser 由调用方环境（jsdom / 浏览器）提供 */
function parseHtml(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

/** 文本里第一个体积片段（「35.44GB w/7.57GB bonus」→ 35.44GB） */
function firstSizeIn(text: string): string | undefined {
  return text.replace(/,/g, '').match(/(\d[\d.]*\s*[ZEPTGMK]?i?B)\b/i)?.[1];
}

/** 文本里第一个数字片段（「Ratio: 258.899」→ 258.899） */
function firstNumberIn(text: string): string | undefined {
  return text.replace(/,/g, '').match(/\d[\d.]*/)?.[0];
}

/** 该站是否需要用户先提供 API Token（JSON API 强依赖的站） */
export function requiresApiToken(site: StoredSite): boolean {
  const family = extendedFamilyOf(site);
  return family === 'mtorrent' || family === 'beyondhd' || family === 'sunnypt' || family === 'piggo' || family === 'hdarea';
}

/** 该站只有公开检索、没有账号统计（公开索引站） */
export function isPublicIndexer(site: StoredSite): boolean {
  return extendedFamilyOf(site) === 'public';
}

export function extendedApiHeaders(site: StoredSite): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const apiKey = (site.token ?? '').trim();
  const webToken = (site.webToken ?? '').trim();
  if (extendedFamilyOf(site) === 'mtorrent') {
    headers.Origin = new URL(siteOrigin(site)).origin;
    if (apiKey) headers['x-api-key'] = apiKey;
    return headers;
  }
  if (extendedFamilyOf(site) === 'beyondhd') {
    // F3NIX 的 API Key 在 URL 路径里（/api/torrents/<apikey>），不发任何鉴权头：
    // 发 Authorization: Bearer 反而会让站点按未知凭据处理
    return headers;
  }
  if (extendedFamilyOf(site) === 'sunnypt') {
    return { ...headers, ...sunnyptApiHeaders(site) };
  }
  if (extendedFamilyOf(site) === 'piggo') {
    const token = (site.token ?? '').trim();
    return token ? { ...headers, Authorization: `Bearer ${token}` } : headers;
  }
  if (extendedFamilyOf(site) === 'hdarea') {
    if (apiKey) headers['X-API-Key'] = apiKey;
    return headers;
  }
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
    headers['X-API-Key'] = apiKey;
    headers['x-api-key'] = apiKey;
    return headers;
  }
  // 站点自签 Web Token（M-Team SPA 的 JWT）当 Bearer 兜底：没填 API Key 时部分端点仍认
  if (webToken) headers.Authorization = `Bearer ${webToken}`;
  return headers;
}

/**
 * 朱雀的 CSRF 令牌：SPA 把 `<meta name="x-csrf-token">` 的值塞进每个 /api/* 请求的
 * x-csrf-token 头（Network 面板实证）。抓一次首页即可拿到，值本身不是登录凭据。
 */
export function tnodeCsrfToken(html: string): string | null {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const meta = doc.querySelector('meta[name="x-csrf-token"]') ?? doc.querySelector('meta[name="csrf-token"]');
  const value = meta?.getAttribute('content')?.trim();
  return value || null;
}

/* ------------------------------------------------------------------ *
 * JSON 搜索响应解析（mTorrent / F3NIX）
 * ------------------------------------------------------------------ */

/** 扩展架构的 JSON 搜索结果（字段名归一后交给 site-query 转 SearchHit） */
export interface ExtendedHit {
  title: string;
  id: string;
  /** 站点直接给出的详情地址（JSON/ flight 里带 link 的站优先用它，省得按 id 拼） */
  link?: string;
  size?: string;
  seeders?: string;
  leechers?: string;
  completed?: string;
  publishedAt?: string;
  official?: boolean;
  subtitleText?: string;
  promotion?: string;
  /** 站点直接给出的 IMDb 编号（BeyondHD 的 imdb_id、朱雀的 imdb_id），没有就只能靠片名猜 */
  imdbId?: string;
}

/** 递归找出响应里第一个「像种子列表」的对象数组。
 *  M-Team 是 {data:{total,data:[…]}}、BeyondHD 是 {data:[…]} 或 {data:{torrents:[…]}}，
 *  逐站硬编码字段路径猜错就整页空，不如按结构找。 */
export function collectTorrentRows(payload: unknown, depth = 0): Record<string, unknown>[] {
  if (depth > 5 || !payload || typeof payload !== 'object') return [];
  if (Array.isArray(payload)) {
    const rows = payload.filter((row): row is Record<string, unknown> => !!row && typeof row === 'object' && !Array.isArray(row));
    return rows.length > 0 ? rows : [];
  }
  const box = payload as Record<string, unknown>;
  for (const key of ['data', 'results', 'torrents', 'items', 'list']) {
    if (key in box) {
      const rows = collectTorrentRows(box[key], depth + 1);
      if (rows.length > 0) return rows;
    }
  }
  for (const value of Object.values(box)) {
    const rows = collectTorrentRows(value, depth + 1);
    if (rows.length > 0) return rows;
  }
  return [];
}

/** 种子行的字段别名：各家 JSON 命名差异极大（mTorrent 是 status.seeders，
 *  朱雀是 seeding/leeching，SunnyPT 的 flight 里又是 seeders），一次列全避免逐站硬编码路径 */
const TITLE_KEYS = ['name', 'Name', 'title', 'Title', 'releaseName', 'ReleaseName', 'torrentName', 'torrent_name', 'torrent_title', 'subject', 'fullName'];
const ID_KEYS = ['id', 'Id', 'torrentId', 'TorrentId', 'tid', 'torrent_id'];
const IMDB_KEYS = ['imdb_id', 'imdbId', 'ImdbId', 'imdb', 'ext_imdb'];
const LINK_KEYS = ['link', 'url', 'page_url', 'detailUrl', 'detail_url', 'details_url', 'href'];
const SEED_KEYS = ['seeders', 'Seeders', 'seeder', 'Seeder', 'seeding', 'seed', 'seedCount', 'seederCount', 'peerCount'];
const LEECH_KEYS = ['leechers', 'Leechers', 'leecher', 'Leecher', 'leeching', 'leech', 'leechCount', 'leecherCount', 'downloading'];
const SIZE_KEYS = ['size', 'Size', 'fileSize', 'totalSize', 'sizeBytes', 'torrentSize', 'file_size'];
const SUBTITLE_KEYS = ['smallDescr', 'SmallDescr', 'small_descr', 'subtitle', 'Subtitle', 'subTitle', 'sub_title', 'descr', 'description', 'Description', 'shortDescr', 'subtitleText'];
const PROMOTION_KEYS = ['promotion', 'Promotion', 'promotionRule', 'discount', 'Discount', 'labels', 'badge', 'tags'];

/** 深取值：row.seeders / row.Seeders / row.status.seeders / row.Stats.Seeders 都认 */
function deepGet(row: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (key in row && row[key] != null) return row[key];
  }
  for (const nested of ['status', 'Status', 'stats', 'Stats', 'attributes', 'attrs']) {
    const box = row[nested];
    if (box && typeof box === 'object' && !Array.isArray(box)) {
      const hit = deepGet(box as Record<string, unknown>, keys);
      if (hit != null) return hit;
    }
  }
  return undefined;
}

function firstString(row: Record<string, unknown>, keys: string[]): string {
  const value = deepGet(row, keys);
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number') return String(value);
  return '';
}

function firstNumber(row: Record<string, unknown>, keys: string[]): number | null {
  const value = deepGet(row, keys);
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const hit = value.replace(/,/g, '').match(/[\d.]+/);
    if (hit) return Number(hit[0]);
  }
  return null;
}

/** 体积可能是字节数，也可能是「1.23 GB」字符串 */
function sizeText(row: Record<string, unknown>): string | undefined {
  const raw = deepGet(row, SIZE_KEYS);
  if (typeof raw === 'number' && raw > 0) return formatSize(raw);
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  return undefined;
}

/** M-Team 搜索 API 的字节值统一显示为 GB；也兼容站点返回的带单位字符串。 */
function mteamSizeText(row: Record<string, unknown>): string | undefined {
  const raw = deepGet(row, SIZE_KEYS);
  if (typeof raw === 'number' && Number.isFinite(raw)) return formatSizeAsGb(raw);
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const value = raw.trim();
  if (/^[\d,]+(?:\.\d+)?$/.test(value)) return formatSizeAsGb(Number(value.replace(/,/g, '')));
  if (/^[\d,.]+\s*[KMGT]?I?B$/i.test(value)) return formatSizeAsGb(parseSize(value));
  return value;
}

/** 副标题只接受真实文本，过滤掉 BeyondHD 等接口返回的数字旗标（如 1 / 0） */
function firstSubtitle(row: Record<string, unknown>, keys: string[]): string {
  const value = deepGet(row, keys);
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || /^\d{1,2}$/.test(trimmed)) return '';
  return trimmed;
}

/** 标签可能是字符串也可能是数组（SunnyPT 的 labels、朱雀的 tags） */
function firstLabel(row: Record<string, unknown>, keys: string[]): string {
  const value = deepGet(row, keys);
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) {
    const parts = value
      .map((item) => (typeof item === 'string' ? item.trim() : item && typeof item === 'object' ? firstString(item as Record<string, unknown>, ['name', 'label', 'title', 'text']) : ''))
      .filter(Boolean);
    return parts.join(' / ');
  }
  return '';
}

/** 这行像不像一条种子：有标题，且带体积或做种数——RSC flight 扫描靠它过滤包装对象 */
export function looksLikeTorrentRow(row: Record<string, unknown>): boolean {
  return !!firstString(row, TITLE_KEYS) && (sizeText(row) != null || firstNumber(row, SEED_KEYS) != null);
}

/**
 * 解析扩展架构的 JSON 搜索响应（mTorrent / F3NIX / 朱雀 / SunnyPT）。
 * payload 既可以是接口 JSON，也可以是「已经挑出来的种子行数组」（RSC flight 用）。
 */
export function parseExtendedJsonSearch(site: StoredSite, payload: unknown): ExtendedHit[] {
  const rows = collectTorrentRows(payload);
  const hits: ExtendedHit[] = [];
  for (const row of rows) {
    const title = firstString(row, TITLE_KEYS);
    if (!title) continue;
    const id = firstString(row, ID_KEYS) || firstString(row, LINK_KEYS) || title;
    const link = firstString(row, LINK_KEYS) || undefined;
    // IMDb 编号：站点给的是 tt 开头或纯数字，统一归一成 tt 形态
    const rawImdb = firstString(row, IMDB_KEYS);
    const imdbId = rawImdb ? (rawImdb.match(/tt\d{5,}/i)?.[0] ?? (rawImdb.match(/^\d{6,}$/) ? `tt${rawImdb}` : undefined)) : undefined;
    hits.push({
      title,
      id,
      link,
      size: site.architecture === 'mtorrent' ? mteamSizeText(row) : sizeText(row),
      seeders: String(firstNumber(row, SEED_KEYS) ?? ''),
      leechers: String(firstNumber(row, LEECH_KEYS) ?? ''),
      completed: torrentCompleted(deepGet(row, ['completed', 'Completed', 'times_completed', 'timesCompleted', 'snatched', 'Snatched', 'snatches', 'completeCount'])),
      publishedAt: torrentTimestamp(deepGet(row, ['created_at', 'createdDate', 'createdAt', 'added', 'addedTimestamp', 'uploaded_at', 'upload_time', 'uploadedAt', 'publishTime'])),
      official: row.official === true || row.is_official === true ? true : undefined,
      subtitleText: firstSubtitle(row, SUBTITLE_KEYS) || undefined,
      // 朱雀 / BeyondHD / SunnyPT 的旗标是布尔或枚举字段，得按站点语义翻成促销文案；
      // 只有这三家会把 tags 当数字 id 数组（朱雀），通用 firstLabel 会把 601 当成名字
      promotion: extendedPromotionLabel(site, row) || firstLabel(row, PROMOTION_KEYS) || undefined,
      imdbId,
    });
  }
  return hits;
}

/**
 * 把一段响应文本解析成种子行：纯 JSON 走 collectTorrentRows；
 * Next.js RSC flight 里对象就是字面 JSON，用括号配对整体扫一遍（O(n)），
 * 再按「像种子」过滤，避免把页面包装对象也当成结果。
 */
export function parseTorrentRows(text: string): Record<string, unknown>[] {
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const rows = collectTorrentRows(JSON.parse(trimmed));
      if (rows.length > 0) return rows;
    } catch { /* 不是纯 JSON，按 flight 文本处理 */ }
  }
  const seen = new Set<string>();
  const rows: Record<string, unknown>[] = [];
  for (const value of extractJsonObjects(trimmed)) {
    if (!looksLikeTorrentRow(value)) continue;
    const key = firstString(value, ID_KEYS) || firstString(value, TITLE_KEYS);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    rows.push(value);
  }
  return rows;
}

/** 扫出文本里所有能 JSON.parse 的 {...} 片段（一次遍历，括号配对） */
export function extractJsonObjects(text: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const stack: number[] = [];
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === '{') { stack.push(i); continue; }
    if (ch === '}' && stack.length > 0) {
      const start = stack.pop() as number;
      try {
        const parsed = JSON.parse(text.slice(start, i + 1));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) out.push(parsed as Record<string, unknown>);
      } catch { /* 普通花括号，不是 JSON 对象 */ }
    }
  }
  return out;
}
