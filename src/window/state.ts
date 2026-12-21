/**
 * 独立窗口（站点管理插件主界面）的视图状态。
 * 只放纯数据结构，渲染在 render.ts，IO 在 main.ts。
 */

import type { DoubanInfo } from '../domain/douban';
import type { SiteDraft } from '../domain/adapt-site';
import { createManualPage } from '../domain/torrent-pages';
import type { ArchitectureId } from '../domain/types';
import type { PtdSiteRecord } from '../domain/pt-depiler';
import type { CandidateSite } from '../domain/site-import';
import type { SearchHit } from '../domain/site-query';
import { EMPTY_FILTERS, type SearchFilters } from '../domain/search-filter';
import { DEFAULT_LEDGER_SORT, type LedgerSort } from '../domain/search-groups';
import type { StoredSite } from '../domain/site-store';
import { DEFAULT_SEARCH_PERF, type SearchPerf } from '../domain/search-perf';
import { DEFAULT_GLASS_CONFIG, type GlassConfig } from '../domain/glass-config';
import type { SearchSitePreset } from '../domain/search-presets';
import type { UpdateReleaseInfo } from '../domain/update-check';
import type { DownloaderView } from '../downloader/render';
import type { AppLogEntry, AppLogFilter } from '../domain/app-log';
import type { SiteTab } from '../browser/tab-context';
import type { NativeSelfTest } from '../browser/native-gateway';

export type SectionId = 'sites' | 'search' | 'settings' | 'backup' | 'about';
export type SettingsTabId = 'downloader' | 'tmdb' | 'search' | 'appearance' | 'logs' | 'native';
/** 外观主题：浅色 / 深色，由页面统一调度（documentElement data-theme） */
export type ThemeId = 'system' | 'light' | 'dark';
export type SitesTabId = 'list' | 'import' | 'read' | 'draft';
export type SiteSortKey = 'default' | 'name' | 'address' | 'type' | 'status' | 'created';
/** 一键导入的四种方式 */
export type ImportMethod = 'probe' | 'bookmark' | 'visited' | 'browser';

export interface ReadState {
  busy: boolean;
  done: number;
  total: number;
  current: string | null;
  results: Record<string, { ok: boolean; message: string }>;
}

export type DraftSource = 'tab' | 'manual' | null;

export interface WindowState {
  ready: boolean;
  section: SectionId;
  sitesTab: SitesTabId;
  settingsTab: SettingsTabId;
  /** Native messaging 自检：探测地址与 Cookie */
  nativeProbeUrl: string;
  nativeProbeCookie: string;
  nativeTest: NativeSelfTest | null;
  nativeTestBusy: boolean;
  /** 是否通过连点版本号解锁了 Native 自检开发者面板 */
  nativeDebugUnlocked: boolean;
  /** 运行日志列表与当前筛选条件 */
  appLogs: AppLogEntry[];
  appLogFilter: AppLogFilter;
  /** 外观主题：浅色 / 深色 */
  theme: ThemeId;
  /** 玻璃质感效果是否启用 */
  glassEnabled: boolean;
  /** 玻璃特效参数（模糊度 / 不透明度 / 饱和度） */
  glassConfig: GlassConfig;
  /** 版本更新检查状态（GitHub Releases） */
  updateInfo: UpdateReleaseInfo | null;
  updateCheckedAt: number | null;
  updateBusy: boolean;
  updateError: string | null;
  updateDismissedVersion: string | null;
  /** 左侧菜单栏是否隐藏（可随时切回，偏好持久化） */
  navHidden: boolean;
  message: string | null;
  toast: string | null;
  sites: StoredSite[];
  /** 站点列表过滤词 */
  siteQuery: string;
  /** 站点列表标签筛选（点击站点标签 chips 筛同类型站点） */
  siteTagFilter: string | null;
  /** 展开显示全部标签的站点 id */
  expandedSiteTags: string[];
  /** 站点列表排序字段与方向 */
  siteSort: SiteSortKey;
  siteSortDesc: boolean;

  // 聚合搜索
  searchKeyword: string;
  searchBusy: boolean;
  searchCompleted: boolean;
  /** 当前搜索已完成站点数与最近完成的站点；用于后台检索时的原地进度更新 */
  searchProgress: { done: number; total: number; lastSiteId: string | null; hitCount?: number } | null;
  searchHits: SearchHit[];
  searchErrors: Array<{ siteId: string; message: string }>;
  /** 最近一次聚合搜索各站执行概况（命中数 / 失败原因），供查询概况条展示 */
  searchOutcomes: Array<{ siteId: string; hits: number; error: string | null }>;
  filters: SearchFilters;
  /** 参与聚合搜索的站点 id；null = 全部启用站点 */
  searchSiteIds: string[] | null;
  /** 用户保存的搜索站点自定义分组 */
  searchSitePresets: SearchSitePreset[];
  /** 最近一次点击应用的分组 id（用于在勾选变动后提供「更新分组」快捷操作） */
  lastAppliedPresetId: string | null;
  /** 搜索分组内联新建/重命名状态 */
  searchPresetEditing: { mode: 'create' | 'rename'; presetId?: string; name: string } | null;
  /** 搜索站点选择器是否展开 */
  searchSitesOpen: boolean;
  /** 搜索站点选择器的过滤词（瞬态，不持久化，重进面板即重置） */
  searchSiteQuery: string;
  /** 搜索站点标签筛选；选择后自动勾选该标签对应的站点 */
  searchSiteTag: string;
  /** 搜索站点选择器的排序字段与方向（持久化，重开窗口保持用户选的顺序） */
  searchSiteSort: SiteSortKey;
  searchSiteSortDesc: boolean;
  /** 最近搜索关键词（去重，cap N），持久化 */
  searchHistory: string[];
  /** 筛选条件面板是否展开（默认展开，可折叠） */
  searchFiltersOpen: boolean;
  /** 当前展开的筛选下拉菜单 */
  searchFilterMenu: string | null;
  /** 当前展开全部来源的搜索结果组 */
  searchExpandedGroups: string[];
  /** 精准匹配：关键词在豆瓣的候选影片列表（两段式搜索的第一阶段结果） */
  mediaCandidates: DoubanInfo[];
  /** 精准匹配候选查询是否进行中 */
  mediaCandidateBusy: boolean;
  mediaCandidatePicking: number | null;
  /** 产生当前候选列表的关键词（列表头部展示与「重新查询」对比用） */
  mediaCandidateKeyword: string;
  mediaSearchAllSeasons: boolean;
  /** 聚合搜索的限流参数（超时 / 并发 / 请求间隔 / 水合批量），可在设置里调节 */
  searchPerf: SearchPerf;
  /** 资源流水的列排序：默认按做种数降序，点列头可切换字段与方向 */
  ledgerSort: LedgerSort;
  resourceViews: Record<string, { season?: string; resolution?: string; free?: boolean; official?: boolean; hideSubtitle?: boolean; collapsed?: boolean; sort?: LedgerSort }>;

  /** TMDB API Key（v3 api_key），空则不做 TMDB 兜底 */
  tmdbKey: string;
  /** OMDb API Key（IMDb 评分补全用），空则用内置共享 Key */
  omdbKey: string;
  /** 正在水合影片信息（站点详情页 / 豆瓣 / TMDB）的 hit.link */
  mediaBusy: string[];

  // 一键导入
  importMethod: ImportMethod;
  permission: 'unknown' | 'granted' | 'denied';
  importBusy: boolean;
  candidates: CandidateSite[];
  picked: string[];
  /** 当前候选来自哪种导入方式（影响按钮文案） */
  candidateSource: ImportMethod | null;

  // 全站探测导入（A）：从 PT-depiler 目录勾选 → 带凭证探测 → 导入可访问站点
  probeQuery: string;
  probePicked: string[];
  probeBusy: boolean;
  probeResults: Record<string, { ok: boolean; message: string }>;
  /** 用户自定义维护的站点清单条目（与内置 PTD_SITE_RECORDS 合并参与探测） */
  customCatalogSites: PtdSiteRecord[];
  customCatalogOpen: boolean;

  // 一键读取
  read: ReadState;
  /** 一键读取勾选的站点 id；null = 默认全部启用站点 */
  readPicked: string[] | null;
  /** 一键读取列表的查找词（名称 / 地址 / 简称），瞬态不持久化 */
  readQuery: string;
  /** 一键读取列表的标签筛选（点击标签 chips 筛同类站点） */
  readTagFilter: string | null;
  /** 一键读取列表的排序字段与方向（持久化，重开窗口保持用户选的顺序） */
  readSort: SiteSortKey;
  readSortDesc: boolean;
  /** 只看待补读：尚无成功读取记录的站点（未读取或上次失败） */
  readOnlyPending: boolean;

  // 扫码 / 手动添加
  tabs: SiteTab[];
  draftTabId: number | null;
  draftSource: DraftSource;
  /** 非空表示正在编辑已入库的站点（按 id），用于区分「编辑」与「新增」 */
  editingSiteId: string | null;
  draft: SiteDraft | null;
  draftErrors: Record<string, string>;
  draftRevealed: string[];
  draftBusy: boolean;
  qrText: string | null;
  qrSiteName: string | null;

  // 下载器
  downloader: DownloaderView;
  searchPush: { hit: SearchHit; serverId: string; directory: string | null; busy: boolean; error: string | null } | null;
}

export const ARCHITECTURE_LABELS: Record<ArchitectureId, string> = {
  api: 'API',
  nexusphp: 'NexusPHP',
  tnode: 'TNode',
  mtorrent: 'mTorrent',
  piggo: 'Piggo',
  haidan: '海带',
  sunnypt: 'SunnyPT',
  rousi: 'Rousi',
  yema: '野马',
  cola: '可乐',
  gazelle: 'Gazelle',
  unit3d: 'Unit3D',
  btitracker: 'BTI',
  beyondhd: 'BeyondHD',
  exoticaz: 'Exoticaz',
  filelist: 'FileList',
  cinemageddon: 'CinemaGeddon',
  hdbits: 'HDBits',
  karagarga: 'Karagarga',
  torrentleech: 'TorrentLeech',
  ying: 'Ying',
  iptorrents: 'IPTorrents',
  yzyy: '远志',
  private: '私有站点',
  unknown: '未知',
};

export const ARCHITECTURE_OPTIONS: ArchitectureId[] = [
  'nexusphp', 'unit3d', 'gazelle', 'mtorrent', 'piggo', 'tnode', 'haidan', 'sunnypt', 'rousi', 'yema', 'cola',
  'btitracker', 'beyondhd', 'exoticaz', 'filelist', 'cinemageddon', 'hdbits', 'karagarga', 'torrentleech', 'ying',
  'iptorrents', 'yzyy', 'private', 'api', 'unknown',
];

/**
 * 每个架构「Token / API Key」到底该填哪个密钥。
 * 私站的密钥页通常并列四五个 key（pass key / rss key / irc key / api key / data key），
 * 填错的表现为「填了 api 还是读不到数据」，所以在表单里直接写清楚。
 */
export const API_TOKEN_HINTS: Partial<Record<ArchitectureId, { title: string; body: string; filled?: string }>> = {
  mtorrent: {
    title: 'M-Team：填控制台的 API Key',
    body: 'M-Team 控制台 → 实验室 → 创建 API Key，填进上方「Token / API Key」。按照 PTD 协议，用户统计与搜索统一使用 POST，请求发送 x-api-key 以及当前前端站点的 Origin。Web Token、UID、Passkey 和 Cookie 都不能代替这个 API Key。',
    filled: '若已填写仍读不到，请在 Safari 里打开 M-Team → Option+⌘+I → Network → 点一下个人资料页，把那条 /api/member/profile 请求的方法、URL 和请求头名发我（不要贴 Key 的值）。',
  },
  beyondhd: {
    title: 'BeyondHD：填 Settings → API 的 API Key',
    body: 'BeyondHD 站点 → 头像 → my security → API → API Key，填进上方「Token / API Key」。检索时这个 Key 会拼进请求路径 /api/torrents/<Key>（不发 Authorization 头）；用户统计走站点 HTML 页面，用登录 Cookie。RSS Key 可选，填在「Passkey」里可让下载直链免登录。',
    filled: '若已填写仍读不到，请确认该 Key 未被站点侧吊销，且权限包含检索。',
  },
  piggo: {
    title: '猪猪 API：填写官方存取令牌',
    body: '在猪猪个人中心新建存取令牌，将 32 位小写十六进制令牌填入上方「API 存取令牌」。令牌等同账号密码，请勿分享。关闭站点存取令牌后，实验室 API 将不可用。',
    filled: '如果接口提示必读公告未读，请打开猪猪前台阅读公告后再试。插件无法替你标记已读。',
  },
  gazelle: {
    title: 'GazelleGames：填 API Key',
    body: 'GazelleGames 站点 → Control Panel → API → API Key，填进上方「Token / API Key」（请求头 X-API-Key），用于 JSON 统计与下载直链。不填则回退 HTML 用户页，上传/下载可能读不到。',
    filled: '若已填写仍读不到，请确认该 Key 属于当前登录账号。',
  },
  sunnypt: {
    title: 'SunnyPT：填站点设置页的 API Key',
    body: 'SunnyPT 的接口不在站点域，而在 https://api.sunnypt.top/api/v1/mp/，鉴权头只有一个 X-API-Key（登录 Cookie 在那里不生效）。Key 在 SunnyPT 站点设置页获取，填进上方「Token / API Key」。检索走 GET /torrents，用户统计走 GET /profile，两者都返回 {code:0,data}。',
    filled: '若已填写仍读不到，请确认 Key 属于当前登录账号且未被吊销；站点返回的业务错误原文会直接显示在错误里。',
  },
  tnode: {
    title: '朱雀：用登录 Cookie + CSRF，不需要填 Key',
    body: '朱雀是 Vue SPA，HTML 只有空壳。检索走 POST /api/torrent/advancedSearch，鉴权 = 登录 Cookie + x-csrf-token 头；令牌由 GET /api/plugins/ptppUserInfo 响应的 data.csrfToken 提供（插件会自动先取一次再检索）。用户统计同样走这个接口，字段都在 data.* 下。Torrent Key 只用于下载种子、RSS Key 只用于订阅，两个都不是检索用的，填了也不生效。',
    filled: '若仍读不到，请在 Safari 开发菜单里搜一个词，把 Network 中那条 /api/torrent/advancedSearch 请求的方法、URL 与请求体键名发我。',
  },
  api: {
    title: 'API 站点：填接口令牌',
    body: '按站点文档把接口令牌填进上方「Token / API Key」，并保证「资源入口」指向受支持的 JSON 路径。',
  },
};

/** 手动添加站点用的空草稿 */
export function emptyDraft(): SiteDraft {
  return {
    architecture: 'nexusphp',
    scheme: 0,
    name: '',
    iconDataUrl: null,
    address: '',
    cookie: '',
    webToken: null,
    webDeviceId: null,
    webVisitorId: null,
    pages: [createManualPage('nexusphp')],
    passkey: null,
    userAgent: null,
    importUserAgent: false,
    tags: null,
    downloadTags: null,
    token: null,
    fieldWarnings: {},
    alternatives: {},
  };
}

export function createWindowState(): WindowState {
  return {
    ready: false,
    section: 'sites',
    sitesTab: 'list',
    settingsTab: 'downloader',
    nativeProbeUrl: '',
    nativeProbeCookie: '',
    nativeTest: null,
    nativeTestBusy: false,
    nativeDebugUnlocked: false,
    appLogs: [],
    appLogFilter: 'all',
    theme: 'system',
    glassEnabled: true,
    glassConfig: { ...DEFAULT_GLASS_CONFIG },
    updateInfo: null,
    updateCheckedAt: null,
    updateBusy: false,
    updateError: null,
    updateDismissedVersion: null,
    navHidden: false,
    message: null,
    toast: null,
    sites: [],
    siteQuery: '',
    siteTagFilter: null,
    expandedSiteTags: [],
    siteSort: 'default',
    siteSortDesc: false,
    searchKeyword: '',
    searchBusy: false,
    searchCompleted: false,
    searchProgress: null,
    searchHits: [],
    searchErrors: [],
    searchOutcomes: [],
    filters: { ...EMPTY_FILTERS },
    searchSiteIds: null,
    searchSitePresets: [],
    lastAppliedPresetId: null,
    searchPresetEditing: null,
    searchSitesOpen: false,
    searchSiteQuery: '',
    searchSiteTag: '',
    searchSiteSort: 'default',
    searchSiteSortDesc: false,
    searchHistory: [],
    searchFiltersOpen: true,
    searchFilterMenu: null,
    searchExpandedGroups: [],
    mediaCandidates: [],
    mediaCandidateBusy: false,
    mediaCandidatePicking: null,
    mediaCandidateKeyword: '',
    mediaSearchAllSeasons: false,
    searchPerf: { ...DEFAULT_SEARCH_PERF },
    ledgerSort: { ...DEFAULT_LEDGER_SORT },
    resourceViews: {},
    tmdbKey: '',
    omdbKey: '',
    mediaBusy: [],
    permission: 'unknown',
    importMethod: 'probe',
    importBusy: false,
    candidates: [],
    picked: [],
    candidateSource: null,
    probeQuery: '',
    probePicked: [],
    probeBusy: false,
    probeResults: {},
    customCatalogSites: [],
    customCatalogOpen: false,
    read: { busy: false, done: 0, total: 0, current: null, results: {} },
    readPicked: null,
    readQuery: '',
    readTagFilter: null,
    readSort: 'created',
    readSortDesc: false,
    readOnlyPending: false,
    tabs: [],
    draftTabId: null,
    draftSource: null,
    editingSiteId: null,
    draft: null,
    draftErrors: {},
    draftRevealed: [],
    draftBusy: false,
    qrText: null,
    qrSiteName: null,
    searchPush: null,
    downloader: {
      servers: [],
      selectedIds: [],
      links: [],
      selectedLink: null,
      tabHost: null,
      busy: 'idle',
      pushDirectory: '',
      pending: null,
      floatButton: true,
      results: [],
      message: null,
      form: null,
      testingId: null,
      testResults: {},
    },
  };
}

/** 当前参与聚合搜索的站点：默认全部启用站点，显式选择时只返回选中的启用站点。 */
export function selectedSearchSites(state: WindowState): StoredSite[] {
  const enabled = state.sites.filter((site) => site.enabled);
  if (state.searchSiteIds === null) return enabled;
  const selected = new Set(state.searchSiteIds);
  return enabled.filter((site) => selected.has(site.id));
}
