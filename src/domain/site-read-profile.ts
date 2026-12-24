/**
 * NexusPHP 站点读取档案：对齐 PT-depiler（github.com/pt-plugins/PT-depiler）各站定义的差异处理。
 *
 * 通用 NexusPHP 流程（首页发现 uid → userdetails.php 解析 → 做种列表）对多数站点有效，
 * 但部分站点有自己的脾气，PT-depiler 的站点定义里逐站做了适配，这里按 host 落地同款规则：
 *
 * - PTerClub：用户信息接口强制不缓存（Cache-Control/Pragma/Expires），否则拿到过期匿名页；
 *   做种数直接读首页 #info_block 顶栏链接，免去 getusertorrentlist 请求；魔力值叫「猫粮」。
 * - HDChina（HDW/瓷器）：做种列表换成 POST /ajax_getusertorrentlist.php，返回 JSON，
 *   且必须带 /index.php 里 <meta name="x-csrf"> 的 CSRF token。
 * - SpringSunday（CMCT）：积分叫「积分/茉莉」，不在通用「魔力值」命名里。
 * - 北洋园（TJPT）：上传量独立成行（td.rowhead「上传量」），不在「传输」行里。
 * - Piggo（猪猪）：PT-depiler 将其声明为 NexusPHP（userdetails.php 同基类规则）；
 *   搜索走 /search.php，绕开 torrents.php 的 SafeLine 468 质询。
 * - inTheShadow（shadowthein.net）：NexusPHP 变体，检索走 browse.php?search=（不是 torrents.php）；
 *   用户资料表是 td.row2 标签 + td.row3 值（不是 rowhead），字段只有 Total traffic / Karma /
 *   Tracker Class / Join Date / Invites / Snatched Torrents，没有 Downloaded 与 Ratio，
 *   由 parseIntheshadowUserInfo 专用解析（见 site-query.ts）。
 * - Audiences（audiences.me）：NexusPHP 但整套换成「ud-」主题的资料页，统计卡片是
 *   「值在前、标签在后」，且没有 td.rowhead 行式表格，由 parseAudiencesUserInfo 专用解析
 *   （见 site-query.ts）。
 */

import { siteOrigin, type StoredSite } from './site-store';

export type SeedingSource = 'ajax' | 'csrfAjax' | 'topBar';

/**
 * Gazelle 家族搜索参数档案：同一架构下各站参数差异很大，对齐 PT-depiler 的站点定义落地。
 *  - BTN：关键字走 artistname 且必须 action=advanced，用 searchstr 会零结果；
 *  - HDF：action=basic；
 *  - PTP：noredirect=1&grouping=0（关掉分组，返回扁平列表）；
 *  - Anthelion / BrokenStones：group_results=0 拿全部版本信息；
 *  - Luminance（Empornium 等）：action=advanced + 关键字走 title；
 *  - GGn：走 api.php 而非 ajax.php，响应结构与其它站完全不同。
 */
export interface GazelleSearchProfile {
  /** 搜索路径，默认 /torrents.php */
  path?: string;
  /** 关键字参数名，默认 searchstr */
  keywordParam?: string;
  /** 附加查询参数 */
  params?: Record<string, string>;
  /** ajax.php?action=browse 的附加参数（DICMusic 的 searchsubmit=1） */
  jsonParams?: Record<string, string>;
}

export interface SiteReadProfile {
  /** 用户信息/做种请求附带的额外头（PTerClub 的强制不缓存） */
  headers?: Record<string, string>;
  /** 做种列表来源：ajax=GET getusertorrentlistajax.php（NexusPHP 通用）；csrfAjax=HDChina 的 POST；topBar=首页顶栏链接 */
  seeding?: SeedingSource;
  /** 「传输」行关键词，值单元格里同时含上传量/下载量/分享率 */
  transferLabels?: string[];
  /** 独立「上传量」行的关键词（北洋园） */
  uploadedLabels?: string[];
  /** 魔力/积分行关键词 */
  bonusLabels?: string[];
  /** 做种大小行关键词（PTerClub 的 userdetails 有「做种大小」行） */
  seedingSizeLabels?: string[];
  /** 覆盖 NexusPHP 默认搜索路径（Piggo 的 /search.php） */
  searchPath?: string;
  /** 用户资料页走专用解析器的站点（inTheShadow 的 row2/row3 变体结构） */
  userInfo?: 'intheshadow' | 'audiences';
}

interface ProfileEntry {
  hosts: string[];
  profile: SiteReadProfile;
}

/** Gazelle 逐站搜索档案；未命中返回空档案，走通用 searchstr + /torrents.php */
const GAZELLE_SEARCH_PROFILES: Array<{ hosts: string[]; search: GazelleSearchProfile }> = [
  {
    hosts: ['broadcasthe.net'],
    search: { params: { action: 'advanced' }, keywordParam: 'artistname' },
  },
  {
    hosts: ['hdf.world'],
    search: { params: { action: 'basic', group_results: '1', searchsubmit: '1' } },
  },
  {
    hosts: ['passthepopcorn.me'],
    search: { params: { noredirect: '1', grouping: '0' } },
  },
  {
    hosts: ['anthelion.me', 'brokenstones.is'],
    search: { params: { group_results: '0', order_way: 'desc', searchsubmit: '1' } },
  },
  {
    hosts: ['gazellegames.net'],
    search: { path: '/api.php', params: { request: 'search', search_type: 'torrents', order_by: 'time', order_way: 'desc' } },
  },
  {
    hosts: ['dicmusic.com', 'dicmusic.club'],
    search: { jsonParams: { searchsubmit: '1' } },
  },
  {
    // AlphaRatio：种子检索表单（name="torrents"）固定带隐藏字段 action=basic 与
    // searchsubmit=1（真实页面表单实证：139 处 action=basic 分类链接 + 表单隐藏域）。
    // action=search 是 forums / user / wiki 搜索框的参数，torrents.php 不认这个 action，
    // 会被当成未知 action，searchstr 不生效，结果是「搜不到」——PT-depiler 的 Gazelle
    // 家族检索同样用 action=basic&searchsubmit=1（HDF 可正常工作即为实证）。
    hosts: ['alpharatio.cc'],
    search: { params: { action: 'basic', searchsubmit: '1' } },
  },
];

/** Luminance 系站点：高级搜索 + 关键字走 title（PT-depiler 的 Luminance schema 同款） */
const LUMINANCE_HOSTS = [
  'emparadise.rs', 'empornium.is', 'empornium.me', 'empornium.rs', 'empornium.sx',
  'femdomcult.org', 'happyfappy.org', 'happyfappy.net', 'pixelcove.me',
  'cgpeers.to', 'cgpeers.com', 'cathode-ray.tube', 'www.cathode-ray.tube',
  'morethan.tv', 'www.morethan.tv', 'morethantv.me', 'www.morethantv.me',
  'pornbay.org', 'kufirc.com',
];

const LUMINANCE_SEARCH: GazelleSearchProfile = { params: { action: 'advanced' }, keywordParam: 'title' };

const PROFILES: ProfileEntry[] = [
  {
    hosts: ['pter.club', 'pterclub.com', 'pterclub.net'],
    profile: {
      headers: { 'Cache-Control': 'no-cache, no-store, must-revalidate', Pragma: 'no-cache', Expires: '0' },
      seeding: 'topBar',
      bonusLabels: ['猫粮', '貓糧', 'Karma Points', '魔力'],
      seedingSizeLabels: ['做种大小', '做種大小', 'Seeding Size'],
    },
  },
  {
    hosts: ['hdchina.club', 'hdchina.org', 'hdwing.org'],
    profile: { seeding: 'csrfAjax' },
  },
  {
    hosts: ['hdcmct.org', 'springsunday.net'],
    profile: { bonusLabels: ['积分', '茉莉', 'Karma Points', '魔力'] },
  },
  {
    hosts: ['tjupt.org', 'www.tjupt.org'],
    profile: { uploadedLabels: ['上传量', '上傳量'] },
  },
  {
    hosts: ['piggo.me', 'www.piggo.me'],
    profile: { searchPath: '/search.php' },
  },
  {
    hosts: ['bluebird-hd.org', 'www.bluebird-hd.org'],
    profile: { searchPath: '/browse.php' },
  },
  // inTheShadow（shadowthein.net）：NexusPHP 变体，检索走 browse.php?search=（不是 torrents.php）；
  // 用户资料表是 row2/row3 结构、只有 Total traffic/Karma/Tracker Class，由 parseIntheshadowUserInfo 专用解析
  {
    hosts: ['shadowthein.net', 'www.shadowthein.net'],
    profile: { searchPath: '/browse.php', userInfo: 'intheshadow' },
  },
  // Audiences（audiences.me）：NexusPHP 但资料页换成「ud-」主题——统计是「值在前、标签在后」的
  // 卡片（.ud-stat__value + .ud-stat__label）与 .ud-row 标签/值格，没有 td.rowhead 行式表格，
  // 且顶栏 .site-userbar__compact-data 用语义 class，通用「标签→后面第一个数字」的正则会抓错，
  // 由 parseAudiencesUserInfo 专用解析
  {
    hosts: ['audiences.me', 'www.audiences.me'],
    profile: { userInfo: 'audiences' },
  },
];

function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/^www\./, '');
}

/** 按当前地址与 meta.hosts（镜像/历史域名）匹配站点读取档案；未命中返回空档案走通用规则 */
export function siteReadProfile(site: StoredSite): SiteReadProfile {
  const hosts = new Set<string>([normalizeHost(hostOfAddress(site.address))]);
  for (const host of site.meta?.hosts ?? []) hosts.add(normalizeHost(host));
  for (const entry of PROFILES) {
    if (entry.hosts.some((host) => hosts.has(host))) return entry.profile;
  }
  return {};
}

/**
 * 命中读取档案的 host（精确匹配或其子域）：给「读取站点」的标签页清单用。
 * PTD 目录之外、插件已按站适配的站点（如 inTheShadow）也要能扫码添加——
 * 档案是「已逐站适配」的单一事实来源，加一个 host 进 PROFILES 就同时获得适配与可添加性，
 * 不需要再维护第二份清单。
 */
export function isReadProfileHost(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/^www\./, '');
  if (!normalized) return false;
  return PROFILES.some((entry) => entry.hosts.some((candidate) => {
    const target = candidate.toLowerCase().replace(/^www\./, '');
    return normalized === target || normalized.endsWith(`.${target}`);
  }));
}

/** 取站点的 Gazelle 搜索档案：先精确 host，再 Luminance 名单 */
export function gazelleSearchProfile(site: StoredSite): GazelleSearchProfile {
  const hosts = new Set<string>([normalizeHost(hostOfAddress(site.address))]);
  for (const host of site.meta?.hosts ?? []) hosts.add(normalizeHost(host));
  for (const entry of GAZELLE_SEARCH_PROFILES) {
    if (entry.hosts.some((host) => hosts.has(host))) return entry.search;
  }
  if (LUMINANCE_HOSTS.some((host) => hosts.has(host))) return LUMINANCE_SEARCH;
  return {};
}

function hostOfAddress(address: string): string {
  try {
    return new URL(siteOrigin({ address } as StoredSite)).hostname;
  } catch {
    return address;
  }
}
