import { groupDisplayHits, firstSeasonHits } from '../domain/series-display';
import { isPlaceholderTitle, hasChineseValue } from '../domain/media-title';
/**
 * 独立窗口（站点管理插件主界面）驱动：状态、IO 与事件 wiring。
 * 视图渲染在 render.ts 与 panel-*.ts，本文件只负责把用户操作映射到领域层。
 */

import QRCode from 'qrcode';
import {
  duplicateSite,
  isSiteStaleForRead,
  mergeSitesById,
  parseStoredSites,
  parseBackup,
  siteOrigin,
  siteIdentity,
  serializeStoredSites,
  SITE_STORAGE_KEY,
  siteTagLabels,
  upsertSiteFromDraft,
  type SiteStats,
  type StoredSite,
} from '../domain/site-store';
import { extractFacets, fetchSiteStats, fetchWithCookie, normalizeResolution, searchSites, withRequestTimeout, type SearchHit } from '../domain/site-query';
import { DEFAULT_SEARCH_PERF, SEARCH_PERF_FIELDS, clampSearchPerfValue, normalizeSearchPerf, type SearchPerf } from '../domain/search-perf';
import { DEFAULT_GLASS_CONFIG, GLASS_PRESETS, glassCssVars, normalizeGlassConfig, type GlassConfig } from '../domain/glass-config';
import {
  SEARCH_SITE_PRESETS_KEY,
  createPresetId,
  effectivePresetSiteIds,
  generatePresetsFromTags,
  mergeSearchPresets,
  normalizeSearchPresets,
  prunePresetsForSites,
} from '../domain/search-presets';
import { isNewerVersion, shouldAutoCheckUpdate } from '../domain/update-check';
import { fetchLatestRelease, loadUpdateCache, saveUpdateCache } from '../browser/update-gateway';
import { parseSearchQuery } from '../domain/search-match';
import {
  DEFAULT_LEDGER_SORT,
  groupSearchHits,
  groupMediaHit,
  MEDIA_FIELDS,
  propagateMediaInfo,
  type LedgerSortKey,
  type SearchResultGroup,
} from '../domain/search-groups';
import { hasChinese, parseTitleMeta, parseTorrentDetail, parsePiggoTorrentDetail, type TorrentDetail } from '../domain/torrent-detail';
import { piggoApiPost } from '../domain/piggo-api';
import { hdareaApiRequest, hdareaApiUrl } from '../domain/hdarea-api';
import { isHDAreaSite } from '../domain/site-adapters';
import { applyMediaInfo, lacksMediaInfo, mergeMediaInfo, type MediaInfo } from '../domain/media-info';
import { preciseMediaTitle, preciseMediaQuery } from '../domain/media-selection';
import type { DoubanInfo } from '../domain/douban';
import { parseTitleYear, type TmdbInfo } from '../domain/tmdb';
import { candidateToSite, matchCandidates } from '../domain/site-import';
import { parseBookmarkHtml } from '../domain/bookmark-import';
import { candidateFromRecord, probeSite } from '../domain/site-probe';
import { PTD_SITE_RECORDS } from '../domain/pt-depiler-data';
import type { PtdSiteRecord } from '../domain/pt-depiler';
import { visitedHostsToEntries } from '../domain/visit-track';
import { EMPTY_FILTERS } from '../domain/search-filter';
import {
  createServerId,
  defaultDownloader,
  defaultDownloadDirectory,
  downloadDirectories,
  extractTorrentLinks,
  mergeServersById,
  parseServers,
  pushTorrentToMany,
  pushTorrent,
  resolveFloatPushTarget,
  serializeServers,
  DOWNLOADER_STORAGE_KEY,
  testConnection,
  type DownloaderServer,
  type HttpExecutor,
} from '../domain/downloaders';
import { collectSiteDraft } from '../application/collect-site';
import { entryError } from '../domain/evo-entry';
import { encodeImportPayload, QR_ERROR_CORRECTION_LEVEL } from '../domain/payload';
import { validateDraft } from '../domain/validate-draft';
import { decryptDeviceBackup, decryptFullBackup, encryptFullBackup, parseFullBackup, serializeFullBackup } from '../domain/backup-crypto';
import { createManualPage, draftPageFromSnapshot } from '../domain/torrent-pages';
import type { ArchitectureId } from '../domain/types';
import {
  manifestCoversUrl,
  readCookies,
  readPageSnapshot,
  toOriginPattern,
} from '../browser/chrome-gateway';
import { contextForTab, listSiteTabs } from '../browser/tab-context';
import { createNativeDownloaderHttpExecutor, createNativeHttpExecutor, nativeHttpExecutor, nativeMessagingSupported, runNativeSelfTest } from '../browser/native-gateway';
import {
  appendAppLog,
  createAppLogEntry,
  formatAppLogsText,
  filterAppLogs,
  type AppLogFilter,
  type AppLogLevel,
  type AppLogScope,
} from '../domain/app-log';
import { loadAppLogs, saveAppLogs } from '../browser/log-gateway';
import type { SiteTab } from '../browser/tab-context';
import {
  collectBrowserEntries,
  hasImportPermission,
  requestImportPermission,
} from '../browser/history-gateway';
import { loadVisitedHosts } from '../browser/visit-gateway';
import { openFullscreenQr } from '../browser/fullscreen-qr';
import { isSafariBrowser } from '../browser/runtime-env';
import {
  downloadBackup,
  loadSites,
  readBackupFile,
  readTextFile,
  saveSites,
} from '../browser/site-gateway';
import {
  getActiveTab,
  grabTorrentBase64,
  httpExecutor,
  loadServers,
  readPageHtml,
  saveServers,
} from '../browser/downloader-gateway';
import { openSite } from '../browser/open-site';
import { grabSearchTorrent } from '../browser/search-download-gateway';
import { imdbKeywordToTitleKeyword, loadTmdbKey, saveTmdbKey, tmdbFindByImdb, tmdbLookup } from '../browser/tmdb-gateway';
import { bindMediaImages } from './media-images';
import { imdbLookup, loadOmdbKey, saveOmdbKey } from '../browser/imdb-gateway';
import { fetchExternalRatings } from '../browser/ratings-gateway';
import type { ImdbInfo } from '../domain/imdb';
import type { ExternalRatings } from '../domain/ratings';
import { doubanLookup, doubanSuggest } from '../browser/douban-gateway';
import { emptyForm, type ServerForm } from '../downloader/render';
import { applyDraftValue, changeDraftArchitecture, draftFromSite } from './draft-edit';
import { renderWindow } from './render';
import { scrollLeftFromThumb, scrollLeftFromTrackClick, thumbLayout, type ScrollMetrics } from './site-scroll';
import { backupFilename } from './panel-backup';
import { visibleSearchSites } from './panel-search';
import { visibleReadSites } from './panel-sites';
import { createWindowState, emptyDraft, selectedSearchSites, type ImportMethod, type SectionId, type SettingsTabId, type SiteSortKey, type SitesTabId, type ThemeId, type WindowState } from './state';
import { hostOf } from './html';
import { fetchPosterSrc } from '../browser/poster-gateway';
import './styles.css';

/**
 * 站点域 HTTP 执行器：Safari 下借宿主 app 的 appex 代发请求，从而带上 Cookie 头、
 * 绕开扩展页 fetch「不带浏览器 Cookie + Cookie 头被当 forbidden header 剥掉」的双重限制；
 * 其它环境或 native 不可用时走 window fetch，native 传输失败也逐次回退，不中断整场搜索。
 * 下载器域（localhost）不走这里，继续用 httpExecutor。
 */
const nativeSiteHttp = isSafariBrowser(navigator.userAgent) && nativeMessagingSupported();
function isPiggoApiUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname.toLowerCase() === 'api.piggo.me'
      && parsed.pathname.startsWith('/v1/api/');
  } catch {
    return false;
  }
}

function isNativeBridgeUnavailableError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /nativeMessaging|native messaging|host not found|unsupported/i.test(message);
}

function createSiteHttp(timeoutMs = 20000): HttpExecutor {
  const nativeExec = timeoutMs === 20000 ? nativeHttpExecutor : createNativeHttpExecutor(timeoutMs);
  return async (url, init) => {
    if (nativeSiteHttp) {
      try {
        // Lab API is a separate Bearer-only channel; never forward Safari cookies.
        if (isPiggoApiUrl(url)) return await nativeExec(url, { ...init, credentials: 'omit' });
        return await nativeExec(url, init);
      } catch (error) {
        // 仅当 native 通道本身不可用时回退 window fetch；远端超时/断网直接抛出，避免白白再等一轮超时
        if (!isNativeBridgeUnavailableError(error)) throw error;
      }
    }
    return httpExecutor(url, init);
  };
}

const siteHttp: HttpExecutor = createSiteHttp(20000);

function addAppLog(scope: AppLogScope, level: AppLogLevel, message: string, detail?: string): void {
  const entry = createAppLogEntry(scope, level, message, detail);
  state.appLogs = appendAppLog(state.appLogs, entry);
  void saveAppLogs(state.appLogs);
}

/** 通知 Chrome background 同步 declarativeNetRequest 规则，移除下载器请求的 Origin / Referer */
async function syncDownloaderDnrRules(): Promise<void> {
  try {
    if (typeof chrome === 'undefined' || typeof chrome.runtime?.sendMessage !== 'function') return;
    await Promise.race([
      new Promise<void>((resolve) => {
        try {
          chrome.runtime.sendMessage({ type: 'pocket-evo-sync-dnr' }, () => resolve());
        } catch {
          resolve();
        }
      }),
      new Promise<void>((resolve) => setTimeout(resolve, 600)),
    ]);
  } catch { /* ignore */ }
}

/**
 * 下载器专用 HttpExecutor：
 * - Safari（macOS）优先走 native URLSession（无 Origin 且持久化 SID Cookie）；
 * - Chrome / Edge 先同步 DNR 规则去掉 Origin/Referer 再走 fetch；
 * - 所有请求自动记录脱敏后的状态码、耗时与响应摘要到运行日志。
 */
function createDownloaderHttp(label: string, timeoutMs = 20000): HttpExecutor {
  const nativeDlExec = nativeSiteHttp ? createNativeDownloaderHttpExecutor(timeoutMs) : null;
  return async (url, init) => {
    const method = (init.method ?? 'GET').toUpperCase();
    const startedAt = Date.now();
    let channel = 'fetch';
    const exec = async () => {
      if (nativeDlExec) {
        channel = 'safari-native';
        try {
          return await nativeDlExec(url, init);
        } catch (error) {
          if (!isNativeBridgeUnavailableError(error)) throw error;
          channel = 'fetch-fallback';
        }
      }
      await syncDownloaderDnrRules();
      return httpExecutor(url, init);
    };
    try {
      const res = await exec();
      const elapsed = Date.now() - startedAt;
      const bodyPreview = res.text.trim().slice(0, 160);
      const isTrHandshake = res.status === 409 && url.includes('/transmission/rpc');
      addAppLog(
        'downloader',
        res.ok || isTrHandshake ? 'info' : 'error',
        `[${label}] ${method} ${url} -> HTTP ${res.status}${isTrHandshake ? ' (获取 Session-Id)' : ''} (${elapsed}ms, ${channel})`,
        bodyPreview && !isTrHandshake ? `响应: ${bodyPreview}` : undefined,
      );
      return res;
    } catch (error) {
      const elapsed = Date.now() - startedAt;
      const errMsg = error instanceof Error ? error.message : String(error);
      addAppLog('downloader', 'error', `[${label}] ${method} ${url} 请求异常 (${elapsed}ms, ${channel})`, errMsg);
      throw error;
    }
  };
}
/** 会话内各站点最近一次检索/读取响应耗时（毫秒）；失败/超时记高惩罚值，用于下次优先调度快站 */
const siteLatencyMs = new Map<string, number>();

function recordSiteLatency(siteId: string, elapsedMs: number): void {
  const prev = siteLatencyMs.get(siteId);
  siteLatencyMs.set(siteId, prev == null ? elapsedMs : Math.round(prev * 0.4 + elapsedMs * 0.6));
}

function prioritizeFastSites<T extends { id: string }>(targets: T[]): T[] {
  if (siteLatencyMs.size === 0) return targets;
  return [...targets].sort((a, b) => {
    const scoreA = siteLatencyMs.get(a.id) ?? 5000;
    const scoreB = siteLatencyMs.get(b.id) ?? 5000;
    return scoreA - scoreB;
  });
}

const rootElement = document.querySelector<HTMLElement>('#window-app');
if (!rootElement) throw new Error('Window root is missing');
const root: HTMLElement = rootElement;

const FLOAT_KEY = 'pocketEvo.floatButton';
const PENDING_KEY = 'pocketEvo.pendingTorrent';
const SEARCH_CACHE_KEY = 'pocketEvo.lastSearch.v9'; // v9：修正剧集分组与旧资料污染，旧缓存需要重新搜索
const SEARCH_HISTORY_KEY = 'pocketEvo.searchHistory';
const THEME_KEY = 'pocketEvo.theme';
const GLASS_KEY = 'pocketEvo.glassEnabled';
const GLASS_CONFIG_KEY = 'pocketEvo.glassConfig';
const NAV_KEY = 'pocketEvo.navHidden';
/** 搜索站点勾选结果（id 数组）：刷新 / 重开窗口后仍是上次勾的那些站，
 *  全选时存 null（等价于「全部启用站点」，站点库变动时自动跟随） */
const SEARCH_SITE_IDS_KEY = 'pocketEvo.searchSiteIds';
/** 搜索性能参数（超时 / 并发 / 间隔 / 水合批量）的存储键 */
const SEARCH_PERF_KEY = 'pocketEvo.searchPerf';
/** 一键读取列表的排序偏好（字段 + 方向），重开窗口保持用户选的顺序 */
const READ_SORT_KEY = 'pocketEvo.readSort';
/** 搜索站点选择器的排序偏好（字段 + 方向），重开窗口保持用户选的顺序 */
const SEARCH_SITE_SORT_KEY = 'pocketEvo.searchSiteSort';
const CUSTOM_CATALOG_KEY = 'pocketEvo.customCatalog';
/** 合法排序字段：存储里的脏值（旧版本/手改）回落默认导入顺序 */
const SEARCH_SITE_SORT_KEYS: SiteSortKey[] = ['default', 'name', 'address', 'type', 'status', 'created'];
/** 一键读取列表只支持 名称 / 导入时间 两种排序，持久化脏值回落默认 */
const READ_SORT_KEYS: SiteSortKey[] = ['name', 'created'];
const SEARCH_HISTORY_CAP = 8;
const READ_CONCURRENCY = 6;
/** 站点读取单次请求超时与单站硬超时（避免个别慢站拖垮整批读取） */
const READ_REQ_TIMEOUT_MS = 10000;
const READ_SITE_HARD_TIMEOUT_MS = 18000;
const PROBE_CONCURRENCY = 4;
/** 站点详情页失败重试前的退避（ms） */
const DETAIL_RETRY_DELAY = 1200;
/** 影片信息水合的并发 / 请求间隔 / 单批限量：旧版是写死的常量，现在统一走
 *  state.searchPerf（默认值与可调范围见 domain/search-perf.ts），用户在
 *  「设置 → 搜索性能」里调节，这里不再各自硬编码 */
const SECTION_IDS: SectionId[] = ['sites', 'search', 'settings', 'backup', 'about'];
/** 设置页子 tab：hash 里的脏值回落下载器管理 */
const SETTINGS_TAB_IDS: SettingsTabId[] = ['downloader', 'tmdb', 'search', 'appearance', 'logs', 'native'];

declare global {
  interface Window {
    /** 海报 <img> 加载失败时的兜底：代理补 Referer → 豆瓣备用图 → 占位 */
    pocketPosterFallback?: (img: HTMLImageElement) => Promise<void>;
    /** 站点 favicon <img> 加载失败时切到徽标的退化形态（色块 + 缩写） */
    pocketSiteIconFallback?: (img: HTMLImageElement) => void;
    /** 演员头像 / 精准匹配候选海报 <img> 加载失败时走代理补 Referer 重试，仍失败移除露出占位 */
    pocketCastPhotoFallback?: (img: HTMLImageElement) => void | Promise<void>;
  }
}

/** 海报兜底：豆瓣等图床对不带 Referer 的图片请求返回 418，页面里的 <img> 直载必然失败。
 *  先用 background 代理补上 Referer 重试原地址，仍失败换豆瓣备用图，最后移除 img 露出占位。 */
window.pocketPosterFallback = async (img: HTMLImageElement): Promise<void> => {
  const current = img.getAttribute('src') ?? '';
  if (current && !img.dataset.proxied) {
    img.dataset.proxied = '1';
    const src = await fetchPosterSrc(current);
    if (src && img.getAttribute('src') === current) {
      img.src = src;
      return;
    }
  }
  const fallback = img.dataset.fallback;
  if (fallback && img.getAttribute('src') !== fallback) {
    img.dataset.fallback = '';
    img.dataset.proxied = '';
    img.src = fallback;
    return;
  }
  img.remove();
};

/** 站点徽标兜底：favicon 取不到时给徽标打上 data-icon-failed，CSS 据此翻成
 *  色块 + 站点缩写——徽标永远不空着，也不留一个碎图占位 */
window.pocketSiteIconFallback = (img: HTMLImageElement): void => {
  const badge = img.closest?.('.site-badge') as HTMLElement | null;
  if (badge) badge.dataset.iconFailed = '1';
  img.remove();
};

/** 演员头像 / 精准匹配候选海报兜底：豆瓣图床对不带 Referer 的图片请求返回 418，页面 <img>
 *  直载必然失败。先用海报网关代理补 Referer 重试原地址，仍失败才移除 <img>，露出底层
 *  user / film 图标占位——与媒体海报同一套降级链，避免「有地址却一片碎图」 */
window.pocketCastPhotoFallback = async (img: HTMLImageElement): Promise<void> => {
  const current = img.getAttribute('src') ?? '';
  if (current && !img.dataset.proxied && /^https?:\/\//i.test(current)) {
    img.dataset.proxied = '1';
    const src = await fetchPosterSrc(current);
    // 代理请求是异步的，期间 src 可能被改动；比对原地址后再覆盖，避免盖掉别的图
    if (src && img.getAttribute('src') === current) {
      img.src = src;
      return;
    }
  }
  img.remove();
};

const state: WindowState = createWindowState();
interface PendingFloatItem {
  base64: string;
  filename: string;
}
interface PendingFloatTask {
  mode: 'single' | 'batch';
  items: PendingFloatItem[];
  failedCount: number;
  host: string;
}
/** 悬浮窗抓取到、等待推送的种子（内存态，storage 只做跨页传递） */
let pendingFloatTask: PendingFloatTask | null = null;

/* ---------- 渲染 ---------- */

/** 主题统一调度：把浅/深色写到 documentElement[data-theme]，全部组件据此翻转配色 */
async function runNativeTest(): Promise<void> {
  const url = state.nativeProbeUrl.trim();
  if (!url) {
    setMessage('请先填写探测地址');
    paint();
    return;
  }
  state.nativeTestBusy = true;
  state.nativeTest = null;
  paint();
  try {
    const cookie = state.nativeProbeCookie.trim();
    state.nativeTest = await runNativeSelfTest({
      url,
      headers: cookie ? { Cookie: cookie } : {},
    });
  } catch (error) {
    state.nativeTest = {
      supported: false,
      echoOk: false,
      echoMs: null,
      fetchOk: false,
      fetchMs: null,
      fetchStatus: null,
      fetchBytes: null,
      error: error instanceof Error ? error.message : '自检失败',
    };
  } finally {
    state.nativeTestBusy = false;
    paint();
  }
}

function applyTheme(theme: ThemeId): void {
  const systemDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true;
  document.documentElement.dataset.theme = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;
  document.documentElement.dataset.themeMode = theme;
  try { localStorage.setItem(THEME_KEY, theme); } catch { /* ignore */ }
}

/** 左侧菜单栏隐藏/显示：写 state 并持久化，立即重绘 */
function setNavHidden(hidden: boolean): void {
  if (state.navHidden === hidden) return;
  state.navHidden = hidden;
  void chrome.storage.local.set({ [NAV_KEY]: hidden }).catch(() => undefined);
  paint();
}

function setTheme(theme: ThemeId): void {
  if (state.theme !== theme) {
    state.theme = theme;
    void chrome.storage.local.set({ [THEME_KEY]: theme }).catch(() => undefined);
  }
  applyTheme(theme);
  paint();
}

let versionTapCount = 0;
let versionTapTimer: ReturnType<typeof setTimeout> | null = null;

function handleVersionTap(): void {
  versionTapCount += 1;
  if (versionTapTimer) clearTimeout(versionTapTimer);
  if (versionTapCount >= 5) {
    versionTapCount = 0;
    versionTapTimer = null;
    state.nativeDebugUnlocked = true;
    state.section = 'settings';
    state.settingsTab = 'native';
    setToast('已解锁开发者诊断（Native 自检）');
    paint();
    return;
  }
  versionTapTimer = setTimeout(() => {
    versionTapCount = 0;
    versionTapTimer = null;
  }, 1800);
}

async function checkForUpdates(manual: boolean): Promise<void> {
  if (state.updateBusy) return;
  state.updateBusy = true;
  if (manual) state.updateError = null;
  if (manual) paint();
  const isSafari = isSafariBrowser(navigator.userAgent);
  const outcome = await fetchLatestRelease(isSafari);
  state.updateBusy = false;
  if (outcome.ok) {
    state.updateCheckedAt = Date.now();
    state.updateInfo = outcome.latest;
    state.updateError = null;
    const current = chrome.runtime?.getManifest?.().version ?? '';
    await saveUpdateCache({
      appVersion: current,
      checkedAt: state.updateCheckedAt,
      latest: state.updateInfo,
      dismissedVersion: state.updateDismissedVersion,
    });
    if (manual) {
      if (isNewerVersion(outcome.latest?.version, current)) {
        setToast(`发现新版本 v${outcome.latest!.version}`);
      } else {
        setToast(`当前已是最新版本（v${current}）`);
      }
    }
  } else if (manual) {
    state.updateError = outcome.error ?? '检查更新失败';
  }
  paint();
}

function dismissUpdate(): void {
  if (!state.updateInfo) return;
  state.updateDismissedVersion = state.updateInfo.version;
  void saveUpdateCache({
    appVersion: chrome.runtime?.getManifest?.().version ?? '',
    checkedAt: state.updateCheckedAt,
    latest: state.updateInfo,
    dismissedVersion: state.updateDismissedVersion,
  });
  paint();
}

function applyGlassConfig(config: GlassConfig): void {
  const vars = glassCssVars(config);
  for (const [name, value] of Object.entries(vars)) {
    document.documentElement.style.setProperty(name, value);
  }
}

function setGlassEnabled(enabled: boolean): void {
  state.glassEnabled = enabled;
  document.documentElement.dataset.glass = enabled ? 'on' : 'off';
  applyGlassConfig(state.glassConfig);
  void chrome.storage.local.set({ [GLASS_KEY]: enabled }).catch(() => undefined);
  paint();
}

function setGlassConfig(next: GlassConfig, rerender = true): void {
  state.glassConfig = normalizeGlassConfig(next);
  applyGlassConfig(state.glassConfig);
  void chrome.storage.local.set({ [GLASS_CONFIG_KEY]: state.glassConfig }).catch(() => undefined);
  if (rerender) paint();
}

/** 搜索站点选择器排序：写 state 并持久化，立即重绘 */
function persistSearchSiteSort(): void {
  void chrome.storage.local.set({ [SEARCH_SITE_SORT_KEY]: { key: state.searchSiteSort, desc: state.searchSiteSortDesc } }).catch(() => undefined);
}

/** 一键读取列表排序：写 state 并持久化，立即重绘 */
function persistReadSort(): void {
  void chrome.storage.local.set({ [READ_SORT_KEY]: { key: state.readSort, desc: state.readSortDesc } }).catch(() => undefined);
}

/** 搜索站点勾选结果持久化：全选存 null，其余存启用站点 id 的有序子集 */
function persistSearchSiteIds(): void {
  void chrome.storage.local.set({ [SEARCH_SITE_IDS_KEY]: state.searchSiteIds }).catch(() => undefined);
}

/** 搜索站点自定义分组持久化 */
function persistSearchSitePresets(): void {
  void chrome.storage.local.set({ [SEARCH_SITE_PRESETS_KEY]: state.searchSitePresets }).catch(() => undefined);
}

/** 从存储恢复勾选结果：丢弃已删除 / 已停用的站点 id；剩下的等于全部启用站点时
 *  归一成 null（与界面上「全部」一致，避免站点增删后选择范围悄悄漂移） */
function restoreSearchSiteIds(stored: unknown, enabledIds: string[]): void {
  if (!Array.isArray(stored)) return;
  const ids = stored.filter((item): item is string => typeof item === 'string');
  const kept = enabledIds.filter((id) => ids.includes(id));
  state.searchSiteIds = kept.length === enabledIds.length ? null : kept;
}

function isMobileLayout(): boolean {
  return window.innerWidth <= 680 || document.documentElement.dataset.platform === 'ios-app';
}

let searchPushPosition: { hit: SearchHit; anchorX: number; anchorY: number } | null = null;

function paint(): void {
  // 保存当前视口位置，而不是打开下载面板时的位置。用户在系统菜单或窗口切换后，
  // 后续状态重绘不应把界面强行带回最初点击 [DL] 的位置。
  const contentBefore = root.querySelector<HTMLElement>('[data-content]');
  const scrollBefore = {
    top: contentBefore?.scrollTop ?? 0,
    left: contentBefore?.scrollLeft ?? 0,
    documentTop: (document.scrollingElement ?? document.documentElement).scrollTop,
    documentLeft: (document.scrollingElement ?? document.documentElement).scrollLeft,
  };
  const active = document.activeElement;
  const pushFocus = active instanceof HTMLElement && active.closest('.search-push-panel')
    ? ['data-search-push-server', 'data-search-push-directory', 'data-search-push-confirm', 'data-search-push-cancel'].find((name) => active.hasAttribute(name))
    : undefined;
  const focusKey = active instanceof HTMLInputElement ? active.dataset.focusKey : undefined;
  const selection = active instanceof HTMLInputElement
    ? { start: active.selectionStart, end: active.selectionEnd }
    : null;
  renderWindow(root, state);
  syncSearchPushPortal();
  wire();
  bindMediaImages(root);
  const pushPortal = document.querySelector<HTMLElement>('[data-search-push-portal]');
  if (pushPortal) bindMediaImages(pushPortal);
  positionSearchPushShade();
  if (focusKey) {
    const next = root.querySelector<HTMLInputElement>(`[data-focus-key="${focusKey}"]`);
    if (next) {
      next.focus({ preventScroll: true });
      if (selection?.start != null) next.setSelectionRange(selection.start, selection.end ?? selection.start);
    }
  }
  if (state.searchPush && pushFocus) document.querySelector<HTMLElement>(`[data-search-push-portal] [${pushFocus}]:not(:disabled)`)?.focus({ preventScroll: true });
  if (searchPushPosition) {
    const saved = searchPushPosition;
    if (!state.searchPush) {
      const opener = [...root.querySelectorAll<HTMLElement>('[data-search-download]')]
        .find((button) => button.dataset.searchDownload === saved.hit.link && button.dataset.downloadSite === saved.hit.siteId);
      opener?.focus({ preventScroll: true });
      searchPushPosition = null;
    }
    const content = root.querySelector<HTMLElement>('[data-content]');
    if (content) { content.scrollTop = scrollBefore.top; content.scrollLeft = scrollBefore.left; }
    const scrolling = document.scrollingElement ?? document.documentElement;
    scrolling.scrollTop = scrollBefore.documentTop;
    scrolling.scrollLeft = scrollBefore.documentLeft;
  }
  void drawQr();
}

/** 把弹窗移出滚动内容，避免 Safari 将 fixed 定位限制在滚动容器的布局上下文内。 */
function syncSearchPushPortal(): void {
  document.querySelector<HTMLElement>('[data-search-push-portal]')?.remove();
  const shade = root.querySelector<HTMLElement>('.search-push-shade');
  if (!shade) return;
  shade.dataset.searchPushPortal = 'true';
  document.body.append(shade);
}

/** 将下载弹窗左边缘对齐到分辨率筛选框，并限制在主工作区可见范围内。 */
function positionSearchPushShade(): void {
  const shade = document.querySelector<HTMLElement>('[data-search-push-portal]');
  const main = root.querySelector<HTMLElement>('.win-main');
  const panel = shade?.querySelector<HTMLElement>('.search-push-panel');
  if (!shade || !panel) return;
  if (isMobileLayout()) {
    shade.removeAttribute('style');
    panel.removeAttribute('style');
    return;
  }
  const saved = searchPushPosition;
  if (!main || !saved) return;
  const bounds = main.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const opener = [...root.querySelectorAll<HTMLElement>('[data-search-download]')]
    .find((button) => button.dataset.searchDownload === saved.hit.link && button.dataset.downloadSite === saved.hit.siteId);
  const anchor = opener?.getBoundingClientRect();
  const anchorX = anchor && anchor.width ? anchor.left + anchor.width / 2 : saved.anchorX;
  const anchorY = anchor && anchor.height ? anchor.top + anchor.height / 2 : saved.anchorY;
  const resourceTitle = opener?.closest('.ledger-row')?.querySelector<HTMLElement>('.ledger-title');
  const resourceTitleBounds = resourceTitle?.getBoundingClientRect();
  const resolutionFilter = root.querySelector<HTMLElement>('[data-menu="resolution"]');
  const resolutionBounds = resolutionFilter?.getBoundingClientRect();
  const margin = 16;
  shade.style.inset = 'auto';
  shade.style.left = `${bounds.left}px`;
  shade.style.top = `${bounds.top}px`;
  shade.style.width = `${bounds.width}px`;
  shade.style.height = `${bounds.height}px`;
  panel.style.maxWidth = `${Math.max(0, bounds.width - margin * 2)}px`;
  panel.style.maxHeight = `${Math.max(0, bounds.height - margin * 2)}px`;
  const panelBounds = panel.getBoundingClientRect();
  const maxLeft = Math.max(margin, bounds.width - panelBounds.width - margin);
  const maxTop = Math.max(margin, bounds.height - panelBounds.height - margin);
  const titleCenter = resourceTitleBounds?.width
    ? resourceTitleBounds.left + resourceTitleBounds.width / 2 - bounds.left
    : anchorX - bounds.left;
  const fallbackLeft = titleCenter - panelBounds.width / 2;
  const filterLeft = resolutionBounds?.width ? resolutionBounds.left - bounds.left : fallbackLeft;
  const left = Math.min(maxLeft, Math.max(margin, filterLeft));
  const top = Math.min(maxTop, Math.max(margin, anchorY - bounds.top - panelBounds.height / 2));
  panel.style.left = `${left}px`;
  panel.style.top = `${top}px`;
}

window.addEventListener('resize', positionSearchPushShade);

async function drawQr(): Promise<void> {
  if (!state.qrText) return;
  const canvas = root.querySelector<HTMLCanvasElement>('#qr-canvas');
  if (!canvas) return;
  try {
    await QRCode.toCanvas(canvas, state.qrText, {
      width: 440,
      margin: 4,
      errorCorrectionLevel: QR_ERROR_CORRECTION_LEVEL,
      color: { dark: '#102a2b', light: '#fffdf6' },
    });
  } catch {
    state.draftErrors = { payload: '二维码绘制失败' };
  }
}

function setMessage(message: string | null): void {
  state.message = message;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;
function setToast(message: string, durationMs = 2800): void {
  if (toastTimer) clearTimeout(toastTimer);
  state.toast = message;
  toastTimer = setTimeout(() => {
    toastTimer = null;
    state.toast = null;
    const el = root.querySelector<HTMLElement>('[data-toast-pill]');
    if (el) el.remove();
  }, durationMs);
}

function persistSites(): void {
  void saveSites(state.sites).catch(() => undefined);
}

function persistServers(): void {
  void saveServers(state.downloader.servers)
    .then(() => syncDownloaderDnrRules())
    .catch(() => undefined);
}

/* ---------- 启动 ---------- */

async function boot(): Promise<void> {
  const hash = location.hash.replace('#', '');
  const [section, tab] = hash.split('/');
  if (section && (SECTION_IDS as string[]).includes(section)) state.section = section as SectionId;
  if (section === 'downloader' || section === 'settings') {
    state.section = 'settings';
    state.settingsTab = SETTINGS_TAB_IDS.includes(tab as SettingsTabId) ? tab as SettingsTabId : 'downloader';
  }
  // 先出骨架：任何数据源失败都不能白屏（Safari 上部分 chrome API 缺失）
  paint();
  const failures: string[] = [];
  const settle = async <T>(task: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await task();
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
      return fallback;
    }
  };
  const [sites, servers, tabs, granted, tmdbKey, omdbKey, appLogs] = await Promise.all([
    settle(loadSites, []),
    settle(loadServers, []),
    settle(listSiteTabs, []),
    settle(hasImportPermission, false),
    settle(loadTmdbKey, ''),
    settle(loadOmdbKey, ''),
    settle(loadAppLogs, []),
  ]);
  state.appLogs = appLogs;
  addAppLog(
    'system',
    'info',
    `插件初始化完成（站点 ${sites.length} 个，下载器 ${servers.length} 个）`,
    `环境: ${isSafariBrowser(navigator.userAgent) ? 'Safari' : 'Chromium'} · native: ${nativeSiteHttp ? 'on' : 'off'}`,
  );
  state.sites = sites;
  // Native 自检默认探测站点库里第一个启用的站，省得手输
  if (!state.nativeProbeUrl) {
    const first = sites.find((item) => item.enabled) ?? sites[0];
    if (first) {
      state.nativeProbeUrl = first.address;
      state.nativeProbeCookie = first.cookie ?? '';
    }
  }
  state.downloader.servers = servers;
  state.downloader.selectedIds = servers.map((server) => server.id);
  state.tabs = tabs;
  state.permission = granted ? 'granted' : 'unknown';
  state.tmdbKey = tmdbKey;
  state.omdbKey = omdbKey;
  try {
    // 清理旧版「content script + 持久化标志」方案的残留标志，避免缓存的旧 visit.js 继续据此到处注入返回按钮
    void chrome.storage.local.remove('pocketEvo.returnHint').catch(() => undefined);
    const stored = await chrome.storage.local.get([FLOAT_KEY, PENDING_KEY, SEARCH_CACHE_KEY, SEARCH_HISTORY_KEY, THEME_KEY, GLASS_KEY, GLASS_CONFIG_KEY, NAV_KEY, SEARCH_SITE_SORT_KEY, SEARCH_SITE_IDS_KEY, SEARCH_SITE_PRESETS_KEY, SEARCH_PERF_KEY, READ_SORT_KEY, CUSTOM_CATALOG_KEY]);
    if (Array.isArray(stored[CUSTOM_CATALOG_KEY])) {
      state.customCatalogSites = (stored[CUSTOM_CATALOG_KEY] as PtdSiteRecord[]).filter((r) => r && r.id && r.name && Array.isArray(r.hosts));
    }
    state.downloader.floatButton = stored[FLOAT_KEY] !== false;
    state.theme = stored[THEME_KEY] === 'light' || stored[THEME_KEY] === 'dark' ? stored[THEME_KEY] : 'system';
    applyTheme(state.theme);
    state.glassEnabled = stored[GLASS_KEY] !== false;
    state.glassConfig = normalizeGlassConfig(stored[GLASS_CONFIG_KEY]);
    document.documentElement.dataset.glass = state.glassEnabled ? 'on' : 'off';
    applyGlassConfig(state.glassConfig);
    state.navHidden = stored[NAV_KEY] === true;
    const pending = stored[PENDING_KEY] as {
      mode?: 'single' | 'batch';
      items?: Array<{ base64?: string; filename?: string }>;
      base64?: string;
      filename?: string;
      failedCount?: number;
      host?: string;
    } | undefined;
    const rawItems: PendingFloatItem[] = Array.isArray(pending?.items)
      ? pending.items
          .filter((item): item is { base64: string; filename?: string } => typeof item?.base64 === 'string' && item.base64.length > 0)
          .map((item) => ({ base64: item.base64, filename: item.filename ?? 'torrent.torrent' }))
      : (pending?.base64 ? [{ base64: pending.base64, filename: pending.filename ?? 'torrent.torrent' }] : []);
    if (rawItems.length > 0) {
      const host = pending?.host ?? '站点';
      pendingFloatTask = {
        mode: pending?.mode === 'batch' || rawItems.length > 1 ? 'batch' : 'single',
        items: rawItems,
        failedCount: typeof pending?.failedCount === 'number' ? pending.failedCount : 0,
        host,
      };
      state.downloader.pending = {
        filename: rawItems.length > 1 ? `${rawItems.length} 个种子` : rawItems[0]!.filename,
        host,
      };
      state.downloader.pendingCount = rawItems.length;
      state.section = 'settings';
      state.settingsTab = 'downloader';
      await chrome.storage.local.remove(PENDING_KEY);
    }
    const cache = stored[SEARCH_CACHE_KEY] as { keyword?: string; hits?: SearchHit[]; errors?: Array<{ siteId: string; message: string }> } | undefined;
    if (Array.isArray(cache?.hits)) {
      state.searchCompleted = true;
      state.searchKeyword = cache.keyword ?? '';
      state.searchHits = cache.hits.map((hit) => {
        const normalized = normalizeResolution(hit.resolution);
        if (normalized === hit.resolution) return hit;
        const resolved = normalized
          ?? extractFacets(hit.title).resolution
          ?? (hit.subtitleText ? extractFacets(hit.subtitleText).resolution : undefined);
        return { ...hit, resolution: resolved };
      });
      state.searchErrors = Array.isArray(cache.errors) ? cache.errors : [];
      // 未指定 section 时，有上次搜索结果就直接落在搜索页：避免用户重开窗口以为结果丢了又搜一遍
      if (!section && cache.hits.length > 0) state.section = 'search';
      // 恢复缓存只展示本地结果；详情页补读仅在用户主动搜索或点击「继续读取」时执行。
    }
    const history = stored[SEARCH_HISTORY_KEY];
    if (Array.isArray(history)) state.searchHistory = history.filter((item): item is string => typeof item === 'string').slice(0, SEARCH_HISTORY_CAP);
    // 搜索性能参数：存脏数据 / 缺字段时逐项钳回默认值，不让一个坏值把整场搜索卡死
    state.searchPerf = normalizeSearchPerf(stored[SEARCH_PERF_KEY]);
    // 搜索站点勾选：刷新 / 重开窗口后保持上次勾选的站点（删掉的站自动剔除）
    restoreSearchSiteIds(stored[SEARCH_SITE_IDS_KEY], sites.filter((site) => site.enabled).map((site) => site.id));
    // 搜索站点自定义分组：丢弃已删除站点的残留引用
    state.searchSitePresets = normalizeSearchPresets(
      stored[SEARCH_SITE_PRESETS_KEY],
      new Set(sites.map((site) => site.id)),
    );
    // 站点选择器排序：用户按名称/时间排过一次，重开插件仍是这个顺序（存脏数据时回落默认）
    const sortPref = stored[SEARCH_SITE_SORT_KEY] as { key?: unknown; desc?: unknown } | undefined;
    if (typeof sortPref?.key === 'string' && SEARCH_SITE_SORT_KEYS.includes(sortPref.key as SiteSortKey)) {
      state.searchSiteSort = sortPref.key as SiteSortKey;
      state.searchSiteSortDesc = sortPref.desc === true;
    }
    // 一键读取列表排序：同样持久化（存脏数据时回落默认导入顺序）
    const readSortPref = stored[READ_SORT_KEY] as { key?: unknown; desc?: unknown } | undefined;
    if (typeof readSortPref?.key === 'string' && READ_SORT_KEYS.includes(readSortPref.key as SiteSortKey)) {
      state.readSort = readSortPref.key as SiteSortKey;
      state.readSortDesc = readSortPref.desc === true;
    }
  } catch {
    /* 存储读取失败时使用默认值，不阻塞界面 */
  }
  state.ready = true;
  if (failures.length > 0) setMessage(`部分数据加载失败：${failures[0]}`);
  paint();
  if (pendingFloatTask) void handlePendingFloatPush();
  else if (location.protocol !== 'pocketevo:') void detectLinks(false);
  // 旧缓存中已经尝试过但缺第一季评分的整剧，重开时只补外部资料，不访问 PT 详情页。
  const missingCachedRating = groupDisplayHits(state.searchHits).some(group => group.series
    && group.hits.every(hit => hit.seriesInfoChecked)
    && !group.hits.some(hit => !!hit.seriesInfo?.doubanRating)
    && !firstSeasonHits(group).some(hit => !!hit.doubanRating));
  if (missingCachedRating) void hydrateSeriesHeaders(state.searchHits).then(persistSearchCache).catch(() => undefined);
  // 启动后静默读取更新缓存：若当前版本已更新或缓存已过期，立即清理过时提示并重新检查
  void loadUpdateCache().then((cached) => {
    const current = chrome.runtime?.getManifest?.().version ?? '';
    const upgraded = Boolean(current && cached.appVersion && cached.appVersion !== current);
    const staleBanner = !isNewerVersion(cached.latest?.version, current);
    state.updateInfo = upgraded || staleBanner ? null : cached.latest;
    state.updateCheckedAt = upgraded ? null : cached.checkedAt;
    state.updateDismissedVersion = upgraded ? null : cached.dismissedVersion;
    paint();
    if (upgraded || shouldAutoCheckUpdate(cached.checkedAt)) {
      void checkForUpdates(false);
    }
  });
}

/* ---------- 站点列表 ---------- */

function toggleSite(id: string, enabled: boolean): void {
  const site = state.sites.find((item) => item.id === id);
  if (!site) return;
  site.enabled = enabled;
  // 停用的站点不参与聚合搜索：从勾选集合里摘掉，免得「搜索 N 站」的数字含已停用站
  if (!enabled && state.searchSiteIds?.includes(id)) {
    const kept = state.searchSiteIds.filter((item) => item !== id);
    state.searchSiteIds = kept.length === 0 ? null : kept;
    persistSearchSiteIds();
  }
  persistSites();
  paint();
}

function deleteSite(id: string): void {
  const site = state.sites.find((item) => item.id === id);
  if (!site) return;
  if (!window.confirm(`确定删除站点「${site.name}」？其登录凭据与统计将一并删除。`)) return;
  state.sites = state.sites.filter((item) => item.id !== id);
  delete state.read.results[id];
  // 搜索站点勾选里剔除已删除的站点，否则勾选集合会一直引用一个不存在的 id
  if (state.searchSiteIds) {
    const kept = state.searchSiteIds.filter((item) => item !== id);
    state.searchSiteIds = kept.length === state.searchSiteIds.length ? state.searchSiteIds : (kept.length === 0 ? null : kept);
    persistSearchSiteIds();
  }
  // 同步清理自定义分组中对已删除站点的引用
  const prunedPresets = prunePresetsForSites(state.searchSitePresets, state.sites);
  if (prunedPresets.length !== state.searchSitePresets.length
    || prunedPresets.some((p, idx) => p.siteIds.length !== state.searchSitePresets[idx]?.siteIds.length)) {
    state.searchSitePresets = prunedPresets;
    persistSearchSitePresets();
  }
  persistSites();
  setToast('已删除站点');
  paint();
}

function editSite(id: string): void {
  const site = state.sites.find((item) => item.id === id);
  if (!site) return;
  state.sitesTab = 'draft';
  state.draft = draftFromSite(site);
  state.draftSource = 'manual';
  state.editingSiteId = id;
  state.draftErrors = {};
  state.qrText = null;
  state.qrSiteName = site.name;
  paint();
}

/** 据读取到的统计判断是否真的成功：fetchSiteStats 失败时也返回带 updatedAt 的空对象 */
function readVerdict(stats: SiteStats): { ok: boolean; message: string } {
  const hasData = !!(stats.uploaded || stats.downloaded || stats.ratio || stats.seedingCount != null);
  if (!hasData && stats.level === '仅 API 搜索') return { ok: true, message: '已就绪（仅 API 搜索）' };
  if (!hasData) return { ok: false, message: '未读取到数据（登录可能失效或架构暂不支持）' };
  return { ok: true, message: stats.seedingCount != null ? `读取成功 · 做种 ${stats.seedingCount} 个` : '读取成功' };
}

/** 单站读取硬超时兜底：防止个别站点多轮重试或响应挂起占死并发槽位 */
function withHardTimeout<T>(promise: Promise<T>, ms: number, label = '读取超时'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label}（>${Math.round(ms / 1000)}s）`)), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

async function readOne(id: string): Promise<void> {
  const site = state.sites.find((item) => item.id === id);
  if (!site || state.read.busy) return;
  state.read.busy = true;
  state.read.current = site.id;
  paint();
  const readHttp = createSiteHttp(READ_REQ_TIMEOUT_MS);
  const startedAt = Date.now();
  try {
    site.stats = await withHardTimeout(fetchSiteStats(site, readHttp), READ_SITE_HARD_TIMEOUT_MS);
    recordSiteLatency(site.id, Date.now() - startedAt);
    const verdict = readVerdict(site.stats);
    state.read.results[id] = verdict;
    site.lastRead = { ok: verdict.ok, message: verdict.message, at: Date.now() };
    addAppLog(
      'site',
      verdict.ok ? 'debug' : 'error',
      `[${site.name}] 站点读取${verdict.ok ? '成功' : '失败'} (${Date.now() - startedAt}ms)`,
      `${site.address} · 架构=${site.architecture} · ${verdict.message}`,
    );
    persistSites();
  } catch (error) {
    recordSiteLatency(site.id, Date.now() - startedAt);
    const message = error instanceof Error ? error.message : '读取失败';
    state.read.results[id] = { ok: false, message };
    site.lastRead = { ok: false, message, at: Date.now() };
    addAppLog(
      'site',
      'error',
      `[${site.name}] 站点读取异常 (${Date.now() - startedAt}ms)`,
      `${site.address} · 架构=${site.architecture} · ${message}`,
    );
    persistSites();
  } finally {
    state.read.busy = false;
    state.read.current = null;
    paint();
  }
}

function siteToQr(id: string): void {
  const site = state.sites.find((item) => item.id === id);
  if (!site) return;
  state.sitesTab = 'draft';
  state.draft = draftFromSite(site);
  state.draftSource = null;
  state.editingSiteId = null;
  state.draftErrors = {};
  try {
    state.qrText = encodeImportPayload(state.draft).text;
    state.qrSiteName = site.name;
  } catch (error) {
    state.qrText = null;
    setMessage(error instanceof Error ? error.message : '二维码生成失败');
  }
  paint();
}

/* ---------- 聚合搜索 ---------- */

/** 记录最近搜索关键词（去重 + cap），并持久化 */
function rememberSearch(keyword: string): void {
  const next = [keyword, ...state.searchHistory.filter((item) => item !== keyword)].slice(0, SEARCH_HISTORY_CAP);
  state.searchHistory = next;
  void chrome.storage.local.set({ [SEARCH_HISTORY_KEY]: next }).catch(() => undefined);
}

async function runSearch(): Promise<void> {
  const keyword = state.searchKeyword.trim();
  if (!keyword) {
    setMessage('请输入搜索关键词');
    paint();
    return;
  }
  await runSearchTerm(keyword);
}

/**
 * 按给定关键词执行一次聚合搜索。term 即下发各站的检索词，也是本地 AND 复核的依据；
 * note 是可选的提示语（IMDb 编号解析失败、精准匹配说明等），随结果显示在横幅里。
 * 普通搜索与精准匹配的第二阶段都走这里，保证两条路只差一个关键词。
 */
async function runSearchTerm(keyword: string, note?: string): Promise<void> {
  const targets = selectedSearchSites(state);
  if (targets.length === 0) {
    setMessage('请至少选择一个搜索站点');
    paint();
    return;
  }
  rememberSearch(keyword);
  state.searchBusy = true;
  state.searchCompleted = false;
  state.searchProgress = { done: 0, total: targets.length, lastSiteId: null, hitCount: 0 };
  state.searchHits = [];
  state.searchErrors = [];
  state.searchOutcomes = [];
  state.filters = { ...EMPTY_FILTERS };
  state.searchFilterMenu = null;
  state.searchExpandedGroups = [];
  state.mediaCandidates = [];
  state.mediaCandidateKeyword = '';
  setMessage(null);
  paint();
  try {
    // IMDb 编号：各站按标题文本检索，tt 编号本身搜不到东西。先用 TMDB /find 换成
    // 「片名 年份」再下发；本地复核仍用原始关键字（含 tt 编号），标题词过滤杂项、
    // IMDb 冲突排除两头都保留。解析失败时按原始关键字继续，原因通过 note 告知。
    let term = keyword;
    let searchNote: string | null = note ?? null;
    const imdbId = parseSearchQuery(keyword).imdbId;
    if (imdbId) {
      const tmdbKey = await loadTmdbKey();
      const found = tmdbKey ? await tmdbFindByImdb(tmdbKey, imdbId) : null;
      if (found) term = imdbKeywordToTitleKeyword(keyword, found);
      else searchNote = tmdbKey
        ? `TMDB 未找到 IMDb 编号 ${imdbId} 对应的影片，已按原始关键字检索；可改用片名重试`
        : '未设置 TMDB API Key，无法把 IMDb 编号换成片名；请在「设置」填写，或直接用片名搜索';
    }
    const recheck = term === keyword ? keyword : `${term} ${keyword}`;
    const timeoutMs = state.searchPerf.siteTimeoutSec * 1000;
    const searchHttp = createSiteHttp(timeoutMs);
    const orderedTargets = prioritizeFastSites(targets);
    const startedAt = Date.now();
    let backgroundHitCount = 0;
    let progressFrameQueued = false;
    /** 仅原地更新进度条文本与宽度，不触发整页重绘，避免每完成一个站点就闪烁跳动 */
    const updateSearchProgressDom = (): void => {
      const progress = state.searchProgress;
      if (!state.searchBusy || !progress) return;
      const box = root.querySelector<HTMLElement>('[data-search-progress]');
      if (!box) return;
      const percent = progress.total > 0 ? Math.round(progress.done / progress.total * 100) : 0;
      const titleEl = box.querySelector<HTMLElement>('[data-search-progress-title]');
      const countEl = box.querySelector<HTMLElement>('[data-search-progress-count]');
      const trackEl = box.querySelector<HTMLElement>('[data-search-progress-track]');
      const fillEl = box.querySelector<HTMLElement>('[data-search-progress-fill]');
      const metaEl = box.querySelector<HTMLElement>('[data-search-progress-meta]');
      if (titleEl) titleEl.textContent = progress.done === 0 ? '正在后台并发搜索' : '正在后台搜索站点';
      if (countEl) countEl.textContent = `${progress.done}/${progress.total}`;
      if (trackEl) trackEl.setAttribute('aria-valuenow', String(progress.done));
      if (fillEl) fillEl.style.width = `${percent}%`;
      if (metaEl) {
        const lastSite = progress.lastSiteId ? state.sites.find((site) => site.id === progress.lastSiteId)?.name : null;
        metaEl.textContent = `${lastSite ? `最近完成：${lastSite}` : '正在连接所选站点'} · 已在后台汇总 ${progress.hitCount ?? 0} 条资源，完成后统一展示`;
      }
    };
    const scheduleProgressUpdate = (): void => {
      if (typeof requestAnimationFrame !== 'function') {
        updateSearchProgressDom();
        return;
      }
      if (progressFrameQueued) return;
      progressFrameQueued = true;
      requestAnimationFrame(() => {
        progressFrameQueued = false;
        updateSearchProgressDom();
      });
    };
    const { hits, errors, outcomes } = await searchSites(orderedTargets, term, searchHttp, recheck, {
      concurrency: state.searchPerf.siteConcurrency,
      timeoutMs,
      onProgress: (progress) => {
        const elapsed = Math.max(1, Date.now() - startedAt);
        siteLatencyMs.set(progress.siteId, progress.error ? 60000 + elapsed : elapsed);
        backgroundHitCount += progress.hits.length;
        state.searchProgress = {
          done: progress.done,
          total: progress.total,
          lastSiteId: progress.siteId,
          hitCount: backgroundHitCount,
        };
        scheduleProgressUpdate();
      },
    });
    state.searchHits = hits;
    state.searchErrors = errors;
    state.searchOutcomes = outcomes;
    const channelSummary = outcomes
      .map((o) => {
        const siteName = state.sites.find((s) => s.id === o.siteId)?.name ?? o.siteId;
        const tag = o.channel === 'api' ? '[API]' : '[HTML]';
        return `${siteName} ${tag} ${o.error ? `失败(${o.error})` : `${o.hits}条`}`;
      })
      .join(' · ');
    if (errors.length > 0) {
      addAppLog('search', hits.length > 0 ? 'warn' : 'error', `搜索「${keyword}」完成：${hits.length} 条结果，${errors.length} 站失败`, channelSummary);
    } else {
      addAppLog('search', 'info', `搜索「${keyword}」完成：共 ${hits.length} 条结果（${targets.length} 站）`, channelSummary);
    }
    void chrome.storage.local.set({ [SEARCH_CACHE_KEY]: { keyword, hits, errors, at: Date.now() } }).catch(() => undefined);
    setMessage(searchNote ?? (hits.length === 0 && errors.length === 0 ? '没有搜索结果' : null));
    void hydrateMedia(hits);
  } catch (error) {
    setMessage(error instanceof Error ? error.message : '搜索失败');
  } finally {
    state.searchBusy = false;
    state.searchCompleted = true;
    state.searchProgress = null;
    paint();
  }
}

/* ---------- 精准匹配（两段式：豆瓣候选 → 按片名年份精确检索） ---------- */

/**
 * 精准匹配第一阶段：关键词 → 豆瓣候选影片列表。
 * 用户输入的关键词常有歧义（同名影片、系列作、译名差异），直接下发站点要么搜出一堆
 * 杂项要么静默零结果；先在豆瓣把候选列出来让用户点选，第二阶段就能拿准确的
 * 「片名 + 年份」去各站精确检索（参考 MoviePilot 的元数据检索思路）。
 */
async function searchMediaCandidates(): Promise<void> {
  if (state.mediaCandidatePicking !== null) return;
  const keyword = state.searchKeyword.trim();
  if (!keyword) {
    setMessage('请输入搜索关键词');
    paint();
    return;
  }
  state.mediaCandidateBusy = true;
  state.mediaSearchAllSeasons = false;
  state.mediaCandidates = [];
  state.mediaCandidateKeyword = '';
  setMessage(null);
  paint();
  try {
    let candidates = await doubanSuggest(keyword);
    if (!candidates.length && state.tmdbKey) {
      const fallback = await tmdbLookup(state.tmdbKey, keyword);
      if (fallback) candidates = [{ title: fallback.title, originalTitle: fallback.originalTitle,
        englishTitle: fallback.englishTitle, year: fallback.year ? String(fallback.year) : undefined,
        originalLanguage: fallback.originalLanguage, tmdbUrl: fallback.tmdbUrl,
        genres: fallback.genres || '', overview: fallback.overview, posterUrl: fallback.posterUrl || undefined }];
    }
    state.mediaCandidates = candidates;
    state.mediaCandidateKeyword = keyword;
    setMessage(candidates.length === 0 ? `未找到「${keyword}」相关影片，可改用关键词搜索` : null);
    paint();
    if (state.tmdbKey) {
      let next = 0;
      const supplement = async (): Promise<void> => {
        while (next < candidates.length) {
          const candidate = candidates[next++];
          if (!candidate) return;
          const fallback = await tmdbLookup(state.tmdbKey, [candidate.title, candidate.year].filter(Boolean).join(' '));
          if (state.mediaCandidateKeyword !== keyword || state.mediaCandidates !== candidates) return;
          if (fallback && (!candidate.year || !fallback.year || candidate.year === String(fallback.year))) {
            candidate.posterFallbackUrl = fallback.posterUrl || undefined;
            candidate.posterUrl ||= candidate.posterFallbackUrl;
            candidate.englishTitle ||= fallback.englishTitle;
            candidate.originalTitle = fallback.originalTitle || candidate.originalTitle;
            candidate.originalLanguage ||= fallback.originalLanguage;
            candidate.tmdbUrl ||= fallback.tmdbUrl;
            paint();
          }
        }
      };
      await Promise.all([supplement(), supplement()]);
    }
  } catch (error) {
    setMessage(error instanceof Error ? error.message : '豆瓣候选查询失败');
  } finally {
    state.mediaCandidateBusy = false;
    paint();
  }
}

/** 精准匹配第二阶段：用选中影片的「片名 + 年份」精确检索各站点 */
async function pickMediaCandidate(index: number): Promise<void> {
  if (state.mediaCandidatePicking !== null || state.searchBusy) return;
  const keyword = state.mediaCandidateKeyword;
  const allSeasons = state.mediaSearchAllSeasons;
  const candidates = state.mediaCandidates;
  const info: DoubanInfo | undefined = state.mediaCandidates[index];
  if (!info) return;
  state.mediaCandidatePicking = index;
  paint();
  try {
    let selected = { ...info };
    let detailOriginalTitle: string | undefined;
    if (info.doubanId) {
      const detail = await doubanLookup({ doubanId: info.doubanId, title: info.title, year: info.year });
      detailOriginalTitle = detail?.originalTitle;
      if (detail) selected = { ...selected,
        originalTitle: detail.originalTitle || selected.originalTitle,
        englishTitle: detail.englishTitle || selected.englishTitle,
        originalLanguage: detail.originalLanguage || selected.originalLanguage,
        languages: detail.languages?.length ? detail.languages : selected.languages,
        year: detail.year || selected.year };
    }
    if (state.mediaCandidates !== candidates || state.mediaCandidateKeyword !== keyword) return;
    if (state.tmdbKey && (!selected.originalLanguage || !selected.originalTitle || !selected.englishTitle)) {
      const fallback = await tmdbLookup(state.tmdbKey, [selected.title, selected.year].filter(Boolean).join(' '));
      if (fallback && (!selected.year || !fallback.year || selected.year === String(fallback.year))) {
        selected.originalTitle = detailOriginalTitle || fallback.originalTitle || selected.originalTitle;
        selected.englishTitle ||= fallback.englishTitle;
        selected.originalLanguage ||= fallback.originalLanguage;
      }
    }
    if (state.mediaCandidates !== candidates || state.mediaCandidateKeyword !== keyword) return;
    const selection = preciseMediaTitle(selected);
    if (!selection.title) {
      setMessage('该候选没有可用片名，请改用关键词搜索');
      return;
    }
    const term = preciseMediaQuery(selected, allSeasons);
    const reason = selection.fallback ? `未获取到${selection.chinese ? '英文' : '原'}片名，已使用可用片名` : `已按${selection.chinese ? '华语影片英文片名' : '影片原片名'}检索`;
    state.searchKeyword = term;
    state.mediaCandidatePicking = null;
    state.mediaCandidates = [];
    state.mediaCandidateKeyword = '';
    await runSearchTerm(term, `${allSeasons ? '已按剧名搜索全部季（不限定年份和季号）' : reason}「${term}」`);
  } catch (error) {
    if (state.mediaCandidates === candidates) setMessage(error instanceof Error ? error.message : '读取影片片名失败，请重试');
  } finally {
    state.mediaCandidatePicking = null;
    paint();
  }
}

/* ---------- 影片信息水合（站点详情页 → 豆瓣 → TMDB） ---------- */

/** 站点详情页请求闸门：任意两次请求间隔不低于设置里的「详情页请求间隔」，
 *  防止对 PT 站点造成压力。间隔为 0 时直接放行（只受水合并发数限制）。 */
let detailNextSlot = 0;
async function waitDetailSlot(): Promise<void> {
  // 设置里存的是秒，setTimeout 要毫秒
  const interval = state.searchPerf.detailIntervalSec * 1000;
  if (interval <= 0) return;
  const now = Date.now();
  const slot = Math.max(now, detailNextSlot);
  detailNextSlot = slot + interval;
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
}

/** 是否需要抓站点详情页：尚无任何站点侧影片信息，或还缺点详情页才有的数据 */
function needsSiteDetail(hit: SearchHit): boolean {
  // 影片信息全缺时抓详情水合；体积/做种/下载缺失时也抓（搜索页解析不到时用详情页兜底）；
  // IMDb 评分主取站点详情页，搜索页给不了，缺了就得抓一次（detailChecked 防止反复抓同一页）；
  // 详情页也没有的站（Unit3D 等）由水合流程走 OMDb 按片名补
  const mediaEmpty = !hit.posterUrl && !hit.imdbId && !hit.titleZh && !hit.year && !hit.genres && !hit.overview;
  return mediaEmpty || !hit.size || !hit.seeders || !hit.leechers || (!hit.imdbRating && !hit.detailChecked);
}

/** 合并结果里是否真的含影片信息（年份/类型各站都能从标题认出来，不算） */
function hasMediaInfo(info: MediaInfo): boolean {
  return !!(info.posterUrl || info.titleZh || info.genres || info.overview
    || info.imdbId || info.imdbRating || info.doubanId || info.doubanRating);
}

/** 搜索页没解析出体积/做种/下载时，用站点详情页的数据兜底写回（同组多站记录共享） */
function backfillTorrentStats(hit: SearchHit, detail: TorrentDetail): void {
  if (!hit.size && detail.size) hit.size = detail.size;
  if (!hit.seeders && detail.seeders) hit.seeders = detail.seeders;
  if (!hit.leechers && detail.leechers) hit.leechers = detail.leechers;
}

/** 是否需要外部补充：缺海报 / 中文片名 / 类别 / 简介 / 豆瓣评分之一（海报改走 TMDB 优先） */
function needsExternalInfo(hit: SearchHit): boolean {
  // 缺演员也走外部查询：主要演员只由豆瓣给，其它信息齐了但还没演员时也要补一次（豆瓣结果有缓存，重复查不联网）
  return !hit.posterUrl || !hit.titleZh || !hit.genres || !hit.overview || !hit.doubanRating || !hit.doubanVotes || !hit.casts
    || (!!state.tmdbKey && (!hit.posterFallbackUrl || !hit.titleEnglish || hit.casts.some((cast) => !cast.avatar)));
}

/** 水合单个资源组：详情页（按需）→ 豆瓣（按需）→ TMDB（按需）→ IMDb（按需），合并后写回组内全部记录 */
async function hydrateGroup(group: SearchResultGroup): Promise<void> {
  const primary = group.primary;
  // 站点侧与外部信息都不缺、且 IMDb / 外部评分都补过时直接返回：否则会用一份空 info 把已
  // 水合好的海报/片名/评分全清掉（重开面板会带着缓存结果再跑一遍水合，防倒退的关键一步）。
  // 站点详情页直接给了 IMDb 评分的没走 OMDb（imdbChecked 为 false），按已有评分视作补过
  const imdbDone = primary.imdbChecked || !!primary.imdbRating;
  if (!needsSiteDetail(primary) && !needsExternalInfo(primary) && imdbDone && primary.externalChecked) return;
  const meta = parseTitleMeta(primary.title);
  let detail: TorrentDetail = {};
  if (needsSiteDetail(primary)) {
    const site = state.sites.find((item) => item.id === primary.siteId);
    if (site) detail = await fetchSiteDetail(site, primary.link);
    // 主记录的站点给不出 IMDb 信息时（Unit3D / 前端渲染站的详情页没有评分表，
    // AlphaRatio 旧版把评分写在别处），再找同组其它站的详情页补：同一影片在不同站的
    // 发布信息里各有一份 IMDb 数据，取到即停，最多再试 2 站，仍走详情页闸门限流
    if (!detail.imdbRating && !detail.imdbId) {
      const tried = new Set<string>([primary.siteId]);
      for (const hit of group.hits) {
        if (tried.size >= 3) break;
        if (tried.has(hit.siteId)) continue;
        const other = state.sites.find((item) => item.id === hit.siteId);
        if (!other) continue;
        tried.add(hit.siteId);
        const extra = await fetchSiteDetail(other, hit.link);
        if (extra.imdbRating || extra.imdbId) {
          detail.imdbId ??= extra.imdbId;
          detail.imdbRating ??= extra.imdbRating;
          detail.imdbVotes ??= extra.imdbVotes;
          break;
        }
      }
    }
  }
  const seed: TorrentDetail = { ...detail, imdbId: detail.imdbId || primary.imdbId,
    doubanId: detail.doubanId || primary.doubanId, posterUrl: detail.posterUrl || primary.posterUrl,
    titleZh: !isPlaceholderTitle(detail.titleZh) ? detail.titleZh : !isPlaceholderTitle(primary.titleZh) ? primary.titleZh : undefined, year: detail.year ?? primary.year ?? meta.year };
  let douban: DoubanInfo | null = null;
  let tmdb: TmdbInfo | null = null;
  let imdb: ImdbInfo | null = null;
  if (needsExternalInfo(primary)) {
    douban = await doubanLookup({
      doubanId: seed.doubanId,
      imdbId: seed.imdbId,
      season: meta.season ?? primary.season,
      title: seed.titleZh || parseTitleYear(primary.title).name,
      year: seed.year,
    });
    // 豆瓣仍缺类别 / 简介 / 中文片名，或海报仍无着落时，用已配置的 TMDB Key 兜底（海报优先取 TMDB）
    if (state.tmdbKey) {
      tmdb = seed.imdbId ? await tmdbFindByImdb(state.tmdbKey, seed.imdbId) : null;
      tmdb ??= await tmdbLookup(state.tmdbKey, [douban?.title || seed.titleZh || parseTitleYear(primary.title).name, seed.year].filter(Boolean).join(' '));
    }
  }
  // 详情页抓过一次就打标（含失败），下次水合不再对同一影片重复抓
  for (const hit of group.hits) hit.detailChecked = true;
  // 站点详情页没给 IMDb 评分时走 OMDb 补（参考 douban-rating-master-lite：豆瓣条目按
  // IMDb 编号/片名查 OMDb 拿评分）。有详情页拿到的 tt 编号就按编号直查，否则按
  // 「片名 + 年份 + 类型」检索；OMDb 一次带回编号，评分标签随之可跳转 IMDb 影片页
  if (!seed.imdbRating && !primary.imdbRating && !primary.imdbChecked) {
    imdb = await imdbLookup({
      imdbId: seed.imdbId,
      title: parseTitleYear(primary.title).name || primary.title,
      year: Number(seed.year ?? meta.year) || undefined,
      mediaType: meta.mediaType,
    });
    for (const hit of group.hits) hit.imdbChecked = true;
  }
  // IMDb 之后补三家影评聚合站评分（烂番茄 / Metacritic / Letterboxd，参考
  // douban-rating-master-lite）：片名优先用 OMDb 归一后的英文片名（slug 更准），
  // OMDb 没查到才回落发布名解析；三家并行、单家失败不影响其余
  let external: ExternalRatings | null = null;
  if (!primary.externalRatings && !primary.externalChecked) {
    external = await fetchExternalRatings({
      title: imdb?.title || parseTitleYear(primary.title).name || primary.title,
      year: Number(seed.year ?? meta.year) || undefined,
      mediaType: meta.mediaType,
    });
    for (const hit of group.hits) hit.externalChecked = true;
  }
  const info = mergeMediaInfo(seed, douban, tmdb, meta, primary.subtitleText, imdb, external);
  // 只有真的取到内容才写回：一次失败的请求不该把组内已有的影片信息清空
  if (hasMediaInfo(info)) {
    for (const hit of group.hits) {
      applyMediaInfo(hit, info);
    }
  } else if (external) {
    // 海报 / 片名等仍缺、只抓到外部评分时单独写回，不用一份空 info 冲掉组内已有影片信息
    for (const hit of group.hits) hit.externalRatings = external;
  }
  // 影片级分组后组内是同一影片的不同版本，详情页的体积/做种/下载只属于主记录那一条，
  // 不能再写回全组（否则每条资源都显示成同一个数）
  backfillTorrentStats(primary, seed);
}

/** 抓一个站点详情页并解析；失败重试一次，仍失败返回空（不抛出）。
 *  同样受「站点请求超时」约束：水合阶段一次只跑几个 worker，一个挂住的详情页
 *  会把后面的资源全堵住，超时后按失败走重试，不让整批卡死 */
async function fetchSiteDetail(site: StoredSite, link: string): Promise<TorrentDetail> {
  // 部分站点（如 CHDBits）对详情页有来源校验：带上站点 Referer，失败后退避重试一次
  const referer = `${siteOrigin(site)}/`;
  const http = withRequestTimeout(siteHttp, state.searchPerf.siteTimeoutSec * 1000);
  if (site.architecture === 'piggo') {
    try {
      const detailUrl = new URL(link);
      if (detailUrl.origin !== new URL(site.address).origin) return {};
      const id = detailUrl.pathname.match(/^\/(?:detail|torrents)\/([A-Za-z0-9_-]+)\/?$/)?.[1]
        ?? detailUrl.searchParams.get('id');
      if (!id) return {};
      await waitDetailSlot();
      const result = await piggoApiPost(site, `torrents/${encodeURIComponent(id)}`, {}, http);
      return parsePiggoTorrentDetail(result.envelope);
    } catch { return {}; }
  }
  if (isHDAreaSite(site)) {
    try {
      const detailUrl = new URL(link);
      if (detailUrl.origin !== new URL(site.address).origin) return {};
      const id = detailUrl.searchParams.get('id') ?? detailUrl.pathname.match(/\/(?:torrent|torrents|detail)\/(\d+)/i)?.[1];
      if (!id || !/^\d+$/.test(id)) return {};
      await waitDetailSlot();
      const { payload } = await hdareaApiRequest(site, hdareaApiUrl(site, `torrents/${encodeURIComponent(id)}`), http);
      return parsePiggoTorrentDetail(payload);
    } catch { return {}; }
  }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await waitDetailSlot();
      const response = await fetchWithCookie(site, link, http, { Referer: referer });
      if (response.ok) return parseTorrentDetail(site, response.text);
    } catch { /* 本次尝试失败，稍后重试 */ }
    if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, DETAIL_RETRY_DELAY));
  }
  return {};
}

/** 搜索后为结果水合影片信息：按跨站资源分组去重（同一资源只抓一次），低并发 + 请求间隔。
 *  首批只处理种子数最高的前 HYDRATE_GROUP_LIMIT 个资源组；「继续读取」处理其余尚未
 *  补齐影片信息的资源组（含上一批失败的），同样限量，防止请求过密被风控。 */
async function hydrateMedia(hits: SearchHit[], loadMore = false): Promise<void> {
  const allGroups = groupSearchHits(hits);
  const limit = state.searchPerf.hydrateGroupLimit;
  const groups = (loadMore
    ? allGroups.filter((group) => lacksMediaInfo(group.primary))
    : allGroups.slice(0, limit)
  ).slice(0, limit);
  if (groups.length === 0) return;
  const queue = groups.map((group) => ({ group, links: group.hits.map((hit) => hit.link) }));
  state.mediaBusy = [...state.mediaBusy, ...queue.flatMap((item) => item.links)];
  if (loadMore) paint();
  const worker = async (): Promise<void> => {
    for (;;) {
      const task = queue.shift();
      if (!task) return;
      try {
        await hydrateGroup(task.group);
      } finally {
        state.mediaBusy = state.mediaBusy.filter((link) => !task.links.includes(link));
      }
    }
  };
  // Math.max(1, …)：并发数被存成 0 时也至少要有一个 worker，否则整批水合会永远挂着
  await Promise.all(Array.from({ length: Math.max(1, Math.min(state.searchPerf.mediaConcurrency, queue.length)) }, worker));
  // 水合补齐豆瓣 / IMDb 编号后，影片级分组键会变（英文名 / 中文名不同的同一影片在此合并），
  // 并把组内已读到的影片信息同步给同组其它记录，避免重新归组后主记录反而缺信息
  propagateMediaInfo(hits);
  await hydrateSeriesHeaders(hits);
  persistSearchCache();
  paint();
}

/** 整剧卡片另存第一季资料，不覆盖每条资源的季号与分季评分。 */
async function hydrateSeriesHeaders(hits: SearchHit[]): Promise<void> {
  for (const group of groupDisplayHits(hits).filter(group => group.series).slice(0, state.searchPerf.hydrateGroupLimit)) {
    const hasChineseTitle = group.hits.some(hit => (hasChineseValue(hit.titleZh) && !isPlaceholderTitle(hit.titleZh)) || (hasChineseValue(hit.seriesInfo?.titleZh) && !isPlaceholderTitle(hit.seriesInfo?.titleZh)));
    const first = firstSeasonHits(group);
    const available = first.length ? groupMediaHit({ ...group, primary: first[0]!, hits: first }) : undefined;
    const hasFirstSeasonRating = !!available?.doubanRating || group.hits.some(hit => !!hit.seriesInfo?.doubanRating);
    if (group.hits.every(hit => hit.seriesInfoChecked) && hasChineseTitle && hasFirstSeasonRating) continue;
    let info: MediaInfo;
    if (available?.doubanRating && hasChineseTitle) {
      info = { mediaType: 'tv' };
      for (const field of MEDIA_FIELDS) if (available[field] != null) Object.assign(info, { [field]: available[field] });
    } else {
      const title = parseTitleYear(group.primary.title).name;
      const [douban, tmdb] = await Promise.all([
        doubanLookup({ title, season: 1, doubanId: available?.doubanId }),
        state.tmdbKey ? tmdbLookup(state.tmdbKey, title) : Promise.resolve(null),
      ]);
      info = mergeMediaInfo({}, douban, tmdb?.mediaType === 'tv' ? tmdb : null, { mediaType: 'tv', season: 1, seasonPack: true });
      if (hasMediaInfo(info)) {
        for (const hit of group.hits) hit.seriesInfo = info;
      }
      const query = { title, year: Number(douban?.year ?? tmdb?.year) || undefined, mediaType: 'tv' as const };
      const [imdb, external] = await Promise.all([imdbLookup(query), fetchExternalRatings(query)]);
      info = mergeMediaInfo({}, douban, tmdb?.mediaType === 'tv' ? tmdb : null, { mediaType: 'tv', season: 1, seasonPack: true }, undefined, imdb, external);
    }
    for (const hit of group.hits) {
      if (hasMediaInfo(info)) hit.seriesInfo = info;
      hit.seriesInfoChecked = true;
    }
  }
}

/** 把（可能被水合更新过的）搜索结果写回缓存，重开窗口后仍能看到影片信息 */
function persistSearchCache(): void {
  if (state.searchHits.length === 0) return;
  void chrome.storage.local.set({
    [SEARCH_CACHE_KEY]: { keyword: state.searchKeyword, hits: state.searchHits, errors: state.searchErrors, at: Date.now() },
  }).catch(() => undefined);
}

async function saveTmdbKeyFromInput(): Promise<void> {
  const input = root.querySelector<HTMLInputElement>('[data-tmdb-key]');
  const key = input?.value.trim() ?? '';
  state.tmdbKey = key;
  await saveTmdbKey(key);
  setToast(key ? 'TMDB Key 已保存，正在补齐缺失的影片信息' : '已清除 TMDB Key');
  paint();
  if (key) void hydrateMedia(state.searchHits);
}

/** 搜索性能参数持久化 */
function persistSearchPerf(): void {
  void chrome.storage.local.set({ [SEARCH_PERF_KEY]: state.searchPerf }).catch(() => undefined);
}

/** 保存搜索性能：输入框逐个钳回合法范围（手打越界值不报错，直接贴边），
 *  保存后按新参数继续水合——调大「单批水合数量」时多出来的组立刻开始补齐 */
async function saveSearchPerfFromInputs(): Promise<void> {
  const next: SearchPerf = { ...state.searchPerf };
  for (const field of SEARCH_PERF_FIELDS) {
    const input = root.querySelector<HTMLInputElement>(`[data-search-perf="${field.key}"]`);
    if (!input) continue;
    next[field.key] = clampSearchPerfValue(field.key, input.value);
  }
  state.searchPerf = next;
  persistSearchPerf();
  setToast('搜索性能设置已保存');
  paint();
  if (state.searchHits.length > 0) void hydrateMedia(state.searchHits);
}

/** 恢复默认搜索性能 */
async function resetSearchPerf(): Promise<void> {
  state.searchPerf = { ...DEFAULT_SEARCH_PERF };
  persistSearchPerf();
  setToast('已恢复默认搜索性能');
  paint();
  if (state.searchHits.length > 0) void hydrateMedia(state.searchHits);
}

/** 保存 OMDb Key：留空表示用内置共享 Key；保存后重新水合，把之前缺 IMDb 评分的结果补上 */
async function saveOmdbKeyFromInput(): Promise<void> {
  const input = root.querySelector<HTMLInputElement>('[data-omdb-key]');
  const key = input?.value.trim() ?? '';
  state.omdbKey = key;
  await saveOmdbKey(key);
  setToast(key ? 'OMDb Key 已保存，正在补齐缺失的 IMDb 评分' : '已保存：IMDb 评分使用内置共享 Key');
  paint();
  void hydrateMedia(state.searchHits);
}

/* ---------- 一键导入 ---------- */

function setImportMethod(method: ImportMethod): void {
  if (method === state.importMethod) return;
  state.importMethod = method;
  // 切换方式时清空上一方式的候选，避免混淆
  state.candidates = [];
  state.picked = [];
  state.candidateSource = null;
  paint();
}

async function scanCandidates(): Promise<void> {
  // Safari 的 permissions API 不接受 history/bookmarks，直接给出降级指引，避免抛错
  if (isSafariBrowser(navigator.userAgent)) {
    setMessage('Safari 暂不支持一键导入，请改用「全站探测 / 书签文件 / 访问记录」');
    paint();
    return;
  }
  state.importBusy = true;
  setMessage(null);
  paint();
  try {
    let granted = state.permission === 'granted';
    if (!granted) {
      granted = await requestImportPermission();
      state.permission = granted ? 'granted' : 'denied';
    }
    if (!granted) {
      setMessage('未获得历史记录 / 收藏夹读取权限');
      return;
    }
    const entries = await collectBrowserEntries();
    state.candidates = matchCandidates(entries, state.sites);
    state.candidateSource = 'browser';
    state.picked = state.candidates.filter((candidate) => !candidate.alreadyImported).map((candidate) => candidate.host);
    setMessage(state.candidates.length > 0
      ? `扫描到 ${state.candidates.length} 个已知 PT 站点`
      : '未在历史记录 / 收藏夹中发现已知 PT 站点');
  } catch (error) {
    setMessage(error instanceof Error ? error.message : '扫描失败');
  } finally {
    state.importBusy = false;
    paint();
  }
}

async function loadBookmarkFile(file: File): Promise<void> {
  state.importBusy = true;
  setMessage(null);
  paint();
  try {
    const text = await readTextFile(file);
    const entries = parseBookmarkHtml(text);
    state.candidates = matchCandidates(entries, state.sites);
    state.candidateSource = 'bookmark';
    state.picked = state.candidates.filter((candidate) => !candidate.alreadyImported).map((candidate) => candidate.host);
    setMessage(state.candidates.length > 0
      ? `从书签匹配到 ${state.candidates.length} 个已知 PT 站点`
      : '书签中未发现已知 PT 站点');
  } catch (error) {
    setMessage(error instanceof Error ? error.message : '书签解析失败');
  } finally {
    state.importBusy = false;
    paint();
  }
}

async function loadVisited(): Promise<void> {
  state.importBusy = true;
  setMessage(null);
  paint();
  try {
    const hosts = await loadVisitedHosts();
    state.candidates = matchCandidates(visitedHostsToEntries(hosts), state.sites);
    state.candidateSource = 'visited';
    state.picked = state.candidates.filter((candidate) => !candidate.alreadyImported).map((candidate) => candidate.host);
    setMessage(state.candidates.length > 0
      ? `从访问记录匹配到 ${state.candidates.length} 个已知 PT 站点`
      : '暂无访问记录命中，多浏览几个 PT 站后再来');
  } catch (error) {
    setMessage(error instanceof Error ? error.message : '读取访问记录失败');
  } finally {
    state.importBusy = false;
    paint();
  }
}

function importCandidates(): void {
  const pickedHosts = new Set(state.picked);
  let added = 0;
  let skipped = 0;
  for (const candidate of state.candidates) {
    if (candidate.alreadyImported || !pickedHosts.has(candidate.host)) continue;
    const site = candidateToSite(candidate);
    if (duplicateSite(state.sites, site.address)) {
      skipped += 1;
      continue;
    }
    state.sites = [...state.sites, site];
    added += 1;
  }
  if (added === 0) {
    setToast('没有新站点可导入');
    paint();
    return;
  }
  state.candidates = state.candidates.map((candidate) => {
    if (!pickedHosts.has(candidate.host)) return candidate;
    const site = candidateToSite(candidate);
    return duplicateSite(state.sites, site.address) ? { ...candidate, alreadyImported: true } : candidate;
  });
  state.picked = [];
  persistSites();
  setToast(`已导入 ${added} 个站点${skipped ? `，跳过 ${skipped} 个重复站点` : ''}，打开站点登录后可在「一键读取」补全统计`);
  paint();
}

/* ---------- 全站探测导入 ---------- */

function importedHostSet(): Set<string> {
  return new Set(state.sites.map((site) => siteIdentity(site.address)));
}

function allCatalogRecords(): typeof PTD_SITE_RECORDS {
  return [...state.customCatalogSites, ...PTD_SITE_RECORDS];
}

function persistCustomCatalog(): void {
  void chrome.storage.local.set({ [CUSTOM_CATALOG_KEY]: state.customCatalogSites }).catch(() => undefined);
}

async function runProbe(): Promise<void> {
  if (state.probeBusy) return;
  const picked = new Set(state.probePicked);
  const importedHosts = importedHostSet();
  const records = allCatalogRecords().filter((record) => !record.dead
    && picked.has(record.id)
    && !record.hosts.some((host) => importedHosts.has(siteIdentity(host)))
    && !importedHosts.has(siteIdentity(record.id)));
  if (records.length === 0) {
    setToast('没有可探测的新站点（可能均已导入或未勾选）');
    paint();
    return;
  }
  state.probeBusy = true;
  state.probeResults = {};
  setMessage(null);
  paint();
  let done = 0;
  const queue = [...records];
  const worker = async (): Promise<void> => {
    for (;;) {
      const record = queue.shift();
      if (!record) return;
      const verdict = await probeSite(record, siteHttp);
      if (verdict.accessible) {
        const site = candidateToSite(candidateFromRecord(record));
        if (duplicateSite(state.sites, site.address)) {
          state.probeResults[record.id] = { ok: false, message: '该站点已存在，已跳过重复导入' };
        } else {
          if (verdict.stats?.userId) site.passkey = verdict.stats.userId;
          state.sites = [...state.sites, site];
          state.probeResults[record.id] = { ok: true, message: `已导入 · ${verdict.reason}` };
        }
      } else {
        state.probeResults[record.id] = { ok: false, message: verdict.reason };
      }
      done += 1;
      for (const btn of root.querySelectorAll<HTMLButtonElement>('[data-action="run-probe"]')) {
        btn.textContent = `探测中 ${done}/${records.length}…`;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PROBE_CONCURRENCY, records.length) }, worker));
  state.probeBusy = false;
  persistSites();
  const imported = Object.values(state.probeResults).filter((result) => result.ok).length;
  setToast(`探测完成：${records.length} 个站点，导入 ${imported} 个可访问站点`);
  paint();
}

function probeSelectAll(): void {
  const importedHosts = importedHostSet();
  const query = state.probeQuery.trim().toLowerCase();
  state.probePicked = allCatalogRecords()
    .filter((record) => !record.dead
      && !record.hosts.some((host) => importedHosts.has(siteIdentity(host)))
      && !importedHosts.has(siteIdentity(record.id)))
    .filter((record) => {
      if (!query) return true;
      return record.name.toLowerCase().includes(query)
        || record.aka.some((aka) => aka.toLowerCase().includes(query))
        || record.hosts.some((host) => host.toLowerCase().includes(query));
    })
    .map((record) => record.id);
  paint();
}

/* ---------- 一键读取 ---------- */

let readPaintRaf = 0;
function scheduleReadPaint(): void {
  if (readPaintRaf) return;
  readPaintRaf = requestAnimationFrame(() => {
    readPaintRaf = 0;
    paint();
  });
}

async function readSiteTargets(targets: StoredSite[], doneMessage: string): Promise<void> {
  if (targets.length === 0 || state.read.busy) return;
  state.read.busy = true;
  state.read.done = 0;
  state.read.total = targets.length;
  state.read.current = null;
  state.read.results = {};
  setMessage(null);
  paint();
  const readHttp = createSiteHttp(READ_REQ_TIMEOUT_MS);
  const queue = prioritizeFastSites([...targets]);
  let sincePersist = 0;
  const updateReadProgress = (): void => {
    for (const btn of root.querySelectorAll<HTMLButtonElement>('[data-action="read-enabled-all"]')) {
      btn.textContent = `读取中 ${state.read.done}/${state.read.total}`;
    }
  };
  const worker = async (): Promise<void> => {
    for (;;) {
      const site = queue.shift();
      if (!site) return;
      state.read.current = site.id;
      const startedAt = Date.now();
      try {
        site.stats = await withHardTimeout(fetchSiteStats(site, readHttp), READ_SITE_HARD_TIMEOUT_MS);
        recordSiteLatency(site.id, Date.now() - startedAt);
        const verdict = readVerdict(site.stats);
        state.read.results[site.id] = verdict;
        site.lastRead = { ok: verdict.ok, message: verdict.message, at: Date.now() };
      } catch (error) {
        recordSiteLatency(site.id, Date.now() - startedAt);
        const message = error instanceof Error ? error.message : '读取失败';
        state.read.results[site.id] = { ok: false, message };
        site.lastRead = { ok: false, message, at: Date.now() };
      }
      state.read.done += 1;
      sincePersist += 1;
      if (sincePersist >= 5) {
        sincePersist = 0;
        persistSites();
      }
      updateReadProgress();
    }
  };
  await Promise.all(Array.from({ length: Math.min(READ_CONCURRENCY, targets.length) }, worker));
  if (readPaintRaf) {
    cancelAnimationFrame(readPaintRaf);
    readPaintRaf = 0;
  }
  state.read.busy = false;
  state.read.current = null;
  persistSites();
  const readEntries = Object.entries(state.read.results);
  const readFail = readEntries.filter(([, item]) => !item.ok);
  const failDetail = readFail.slice(0, 8).map(([id, item]) => `${state.sites.find((s) => s.id === id)?.name ?? id}: ${item.message}`).join(' | ');
  addAppLog(
    'site',
    readFail.length > 0 ? 'warn' : 'info',
    `站点读取完成：成功 ${readEntries.length - readFail.length}/${readEntries.length}`,
    failDetail || undefined,
  );
  setToast(doneMessage);
  paint();
}

async function readAll(): Promise<void> {
  const readable = state.sites.filter((site) => site.enabled);
  const picked = new Set(state.readPicked ?? readable.map((site) => site.id));
  const targets = readable.filter((site) => picked.has(site.id));
  await readSiteTargets(targets, '一键读取完成，弹窗统计已更新');
}

async function readStale(): Promise<void> {
  const targets = state.sites.filter((site) => isSiteStaleForRead(site));
  if (targets.length === 0) {
    setToast('所有启用站点均在 12 小时内已成功读取，无需补读');
    paint();
    return;
  }
  await readSiteTargets(targets, `补读完成（共 ${targets.length} 个站点），弹窗统计已更新`);
}

/* ---------- 扫码 / 手动添加 ---------- */

function updateDraft(transform: (draft: WindowState['draft']) => WindowState['draft']): void {
  if (!state.draft) return;
  state.draft = transform(state.draft);
}

/** 已在本次会话中动态授权过的 origin，避免重复弹窗（同步判断，不打断用户手势） */
const grantedOrigins = new Set<string>();

/**
 * 「读取站点」入口。permissions.request 必须留在点击手势的同步调用栈里，
 * manifest 已声明 http(s) 主机权限时直接进入读取，避免异步后再申请被浏览器拒绝。
 */
function startReadTabDraft(): void {
  const tab = state.tabs.find((item) => item.tabId === state.draftTabId) ?? state.tabs[0];
  if (!tab) {
    setMessage('没有可读取的网页标签页');
    paint();
    return;
  }
  let url: URL;
  try {
    url = new URL(tab.url);
  } catch {
    setMessage('请在普通 HTTP 或 HTTPS 站点中使用');
    paint();
    return;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    setMessage('请在普通 HTTP 或 HTTPS 站点中使用');
    paint();
    return;
  }
  if (manifestCoversUrl(url) || grantedOrigins.has(url.origin)) {
    void readTabDraft(tab);
    return;
  }
  state.draftBusy = true;
  setMessage(null);
  paint();
  void chrome.permissions.request({ origins: [toOriginPattern(tab.url)] })
    .then((granted) => {
      if (granted) {
        grantedOrigins.add(url.origin);
        return readTabDraft(tab);
      }
      state.draftBusy = false;
      setMessage('未授予该站点权限，无法读取完整 Cookie');
      paint();
      return undefined;
    })
    .catch(() => {
      state.draftBusy = false;
      setMessage('该浏览器不支持动态授权，请在扩展管理页开启全部站点访问权限');
      paint();
    });
}

async function readTabDraft(tab: SiteTab): Promise<void> {
  state.draftBusy = true;
  setMessage(null);
  paint();
  try {
    const context = await contextForTab({ id: tab.tabId, url: tab.url } as chrome.tabs.Tab);
    if (!context.hasPermission) {
      setMessage('未授予该站点权限，无法读取完整 Cookie');
      return;
    }
    const result = await collectSiteDraft({
      getContext: async () => context,
      readSnapshot: async () => readPageSnapshot(context.tabId),
      readCookies,
    });
    if (result.state === 'ready') {
      state.draft = result.draft;
      state.draftSource = 'tab';
      state.editingSiteId = null;
      state.draftErrors = validateDraft(result.draft).errors;
      state.qrText = null;
    } else if (result.state === 'permission-required') {
      setMessage('需要站点权限才能读取 Cookie');
    } else if (result.state === 'unsupported') {
      setMessage('未能识别该站点架构，可切换到「手动填写」');
    } else {
      setMessage(result.message);
    }
  } catch (error) {
    setMessage(error instanceof Error ? error.message : '读取站点失败');
  } finally {
    state.draftBusy = false;
    paint();
  }
}

function startManualDraft(): void {
  state.section = 'sites';
  state.sitesTab = 'draft';
  state.draft = emptyDraft();
  state.draftSource = 'manual';
  state.editingSiteId = null;
  state.draftErrors = {};
  state.qrText = null;
  paint();
}

function validateAndShowDraft(): boolean {
  if (!state.draft) return false;
  const validation = validateDraft(state.draft);
  state.draftErrors = validation.errors;
  if (!validation.valid) paint();
  return validation.valid;
}

function saveDraft(): void {
  if (!state.draft || state.draftBusy) return;
  if (!validateAndShowDraft()) return;
  const editingId = state.editingSiteId;
  const duplicate = duplicateSite(state.sites, state.draft.address, editingId ?? undefined);
  if (duplicate) {
    setMessage(`站点「${duplicate.name}」已添加，不允许重复添加`);
    paint();
    return;
  }
  const result = upsertSiteFromDraft(state.sites, state.draft);
  // 编辑时若改了地址导致 origin 变化，upsert 会新建一条；删掉原来那条避免重复入库
  const nextSites = editingId && result.site.id !== editingId
    ? result.sites.filter((item) => item.id !== editingId)
    : result.sites;
  state.sites = nextSites;
  persistSites();
  setToast(editingId
    ? '已保存站点修改'
    : (result.created ? '已保存到站点库' : '已更新站点库中同源的站点'));
  state.draft = null;
  state.editingSiteId = null;
  state.qrText = null;
  state.draftErrors = {};
  paint();
}

function generateQr(): void {
  if (!state.draft) return;
  if (!validateAndShowDraft()) return;
  try {
    state.qrText = encodeImportPayload(state.draft).text;
    state.qrSiteName = state.draft.name;
    state.draftErrors = {};
  } catch (error) {
    state.qrText = null;
    state.draftErrors = { payload: error instanceof Error ? error.message : '二维码生成失败' };
  }
  paint();
}

async function addCurrentPage(): Promise<void> {
  if (!state.draft) return;
  const tab = state.tabs.find((item) => item.tabId === state.draftTabId);
  if (!tab) return;
  try {
    const context = await contextForTab({ id: tab.tabId, url: tab.url } as chrome.tabs.Tab);
    const page = draftPageFromSnapshot(await readPageSnapshot(context.tabId), '', state.draft.architecture);
    const reason = page ? entryError(state.draft.architecture, page.path) : null;
    if (!page || reason) {
      state.draftErrors = { pages: reason ?? '未能读取当前页面地址' };
      paint();
      return;
    }
    updateDraft((draft) => (draft ? { ...draft, pages: [...draft.pages, page] } : draft));
    state.draftErrors = validateDraft(state.draft).errors;
  } catch (error) {
    state.draftErrors = { pages: error instanceof Error ? error.message : '未能读取当前页面' };
  }
  paint();
}

/* ---------- 下载器管理 ---------- */

async function detectLinks(explicit = true): Promise<void> {
  state.downloader.busy = 'detect';
  state.downloader.message = null;
  if (explicit) paint();
  try {
    const tab = await getActiveTab();
    state.downloader.tabHost = tab.host;
    if (!tab.tabId || !tab.url) {
      state.downloader.links = [];
      state.downloader.message = explicit && location.protocol !== 'pocketevo:'
        ? '未检测到打开的站点标签页，可在下方手动粘贴种子链接'
        : null;
    } else {
      const html = await readPageHtml(tab.tabId);
      const links = extractTorrentLinks(html, tab.url);
      state.downloader.links = links;
      state.downloader.selectedLink = links[0] ?? null;
      state.downloader.message = null;
    }
  } catch (error) {
    state.downloader.message = explicit ? (error instanceof Error ? error.message : '检测失败') : null;
  } finally {
    state.downloader.busy = 'idle';
    paint();
  }
}

async function executePendingFloatPush(targets: DownloaderServer[], directory: string): Promise<void> {
  const task = pendingFloatTask;
  const view = state.downloader;
  if (!task || targets.length === 0) return;
  view.busy = 'push';
  view.results = [];
  view.message = `正在推送 ${task.items.length} 个种子…`;
  paint();
  const results: Array<{ serverId: string; ok: boolean; message: string }> = [];
  try {
    for (const server of targets) {
      const dlHttp = createDownloaderHttp(`悬浮推送:${server.name}`);
      for (const item of task.items) {
        const result = await pushTorrent(
          server,
          { base64: item.base64, filename: item.filename, savePath: directory || undefined },
          dlHttp,
        );
        results.push({
          serverId: server.id,
          ok: result.ok,
          message: task.items.length > 1 ? `${item.filename}: ${result.message}` : result.message,
        });
        if (!result.ok) {
          addAppLog('downloader', 'error', `[悬浮推送:${server.name}] ${item.filename} 推送失败`, result.message);
        } else if (task.items.length === 1) {
          addAppLog('downloader', 'info', `[悬浮推送:${server.name}] ${item.filename} 推送成功`, `目录: ${directory || '默认目录'}`);
        }
      }
    }
    const okCount = results.filter((item) => item.ok).length;
    const failCount = results.length - okCount;
    if (task.items.length > 1) {
      addAppLog(
        'downloader',
        failCount > 0 ? 'warn' : 'info',
        `[悬浮批量推送] ${task.host} 共 ${task.items.length} 个种子：成功 ${okCount}，失败 ${failCount}${task.failedCount > 0 ? `（抓取失败 ${task.failedCount}）` : ''}`,
      );
    }
    pendingFloatTask = null;
    view.pending = null;
    view.pendingPrompt = null;
    view.pendingCount = undefined;
    view.results = results;
    if (failCount === 0 && task.failedCount === 0) {
      view.message = null;
      const serverNames = targets.map((server) => server.name).join('、');
      setToast(
        task.items.length > 1
          ? `批量推送完成：${okCount}/${task.items.length} 成功（${serverNames}）`
          : `已推送「${task.items[0]!.filename}」到 ${serverNames} · ${directory || '默认目录'}`,
      );
    } else {
      view.message = `推送完成：${okCount}/${results.length} 成功${failCount > 0 ? `，${failCount} 失败` : ''}${task.failedCount > 0 ? `（另有 ${task.failedCount} 个抓取失败）` : ''}`;
      setMessage(view.message);
    }
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : '推送失败';
    addAppLog('downloader', 'error', `[悬浮推送] ${task.host} 异常`, errMsg);
    view.message = errMsg;
    setMessage(errMsg);
  } finally {
    view.busy = 'idle';
    paint();
  }
}

async function handlePendingFloatPush(): Promise<void> {
  const task = pendingFloatTask;
  if (!task) return;
  const view = state.downloader;
  const target = resolveFloatPushTarget(view.servers);
  if (target.kind === 'no-server') {
    addAppLog('downloader', 'warn', `[悬浮推送:${task.host}] 尚未配置下载器，无法推送（${task.items.length} 个种子）`);
    view.pendingPrompt = '尚未配置下载器，请先在下方添加下载器后再点击「确认下载」';
    setMessage('请先添加下载器，再下载种子');
    paint();
    return;
  }
  if (target.kind === 'auto') {
    view.selectedIds = [target.server.id];
    view.pushDirectory = target.directory;
    view.pendingPrompt = null;
    await executePendingFloatPush([target.server], target.directory);
    return;
  }
  view.selectedIds = [target.serverId];
  view.pushDirectory = target.directory;
  view.pendingPrompt = target.reason === 'multiple-servers'
    ? '检测到多个下载器且未设置默认下载器，请手动选择下载器与目录后点击「确认下载」'
    : '当前下载器有多个下载目录且未设置默认目录，请手动选择下载目录后点击「确认下载」';
  paint();
}

async function pushSelected(): Promise<void> {
  const view = state.downloader;
  if (!view.selectedLink && !pendingFloatTask) return;
  if (pendingFloatTask) {
    const targets = view.servers.filter((server) => view.selectedIds.includes(server.id));
    await executePendingFloatPush(targets, view.pushDirectory);
    return;
  }
  view.busy = 'push';
  view.results = [];
  view.message = null;
  paint();
  try {
    const tab = await getActiveTab();
    if (!tab.tabId || !view.selectedLink) {
      view.message = '无法访问当前标签页';
      return;
    }
    const grabbed = await grabTorrentBase64(tab.tabId, view.selectedLink);
    if (!grabbed.base64) {
      view.message = grabbed.error ?? '抓取种子失败';
      addAppLog('downloader', 'error', `[弹窗推送] 抓取种子失败`, view.message);
      return;
    }
    const targets = view.servers.filter((server) => view.selectedIds.includes(server.id));
    const dlHttp = createDownloaderHttp('弹窗推送');
    view.results = await pushTorrentToMany(targets, {
      base64: grabbed.base64,
      filename: grabbed.filename,
      savePath: view.pushDirectory || undefined,
    }, dlHttp);
    for (const result of view.results) {
      const serverName = targets.find((server) => server.id === result.serverId)?.name ?? result.serverId;
      addAppLog('downloader', result.ok ? 'info' : 'error', `[弹窗推送:${serverName}] ${grabbed.filename ?? 'torrent'} ${result.ok ? '成功' : '失败'}`, result.message);
    }
    const okCount = view.results.filter((result) => result.ok).length;
    view.message = `推送完成：${okCount}/${view.results.length} 成功`;
  } catch (error) {
    view.message = error instanceof Error ? error.message : '推送失败';
    addAppLog('downloader', 'error', `[弹窗推送] 异常`, view.message);
  } finally {
    view.busy = 'idle';
    paint();
  }
}

async function pushSearchResult(): Promise<void> {
  const pending = state.searchPush;
  if (!pending || pending.busy || pending.directory === null) return;
  const server = state.downloader.servers.find((item) => item.id === pending.serverId);
  const site = state.sites.find((item) => item.id === pending.hit.siteId);
  if (!server || !site) {
    pending.error = '站点或下载器配置不存在，请重新选择';
    paint();
    return;
  }
  if (site.architecture === 'piggo'
    && !window.confirm('猪猪部分种子需要扣除饲料才能下载。继续获取下载链接并推送吗？请先确认当前种子的收费说明与饲料余额。')) return;
  pending.busy = true;
  pending.error = null;
  paint();
  try {
    const http = withRequestTimeout(siteHttp, state.searchPerf.siteTimeoutSec * 1000);
    const torrent = await grabSearchTorrent(site, pending.hit, http, state.searchPerf.siteTimeoutSec);
    const dlHttp = withRequestTimeout(createDownloaderHttp(`推种:${server.name}`, state.searchPerf.siteTimeoutSec * 1000), state.searchPerf.siteTimeoutSec * 1000);
    const result = await pushTorrent(server, { ...torrent, savePath: pending.directory || undefined }, dlHttp);
    if (!result.ok) throw new Error(result.message);
    setToast(`已推送「${pending.hit.title}」到 ${server.name} · ${pending.directory || '下载器自身默认目录'}${result.message !== '已推送' ? `；${result.message}` : ''}`);
    state.searchPush = null;
  } catch (error) {
    pending.error = error instanceof Error ? error.message : '推送失败';
    if (/超时|timeout/i.test(pending.error)) pending.error += '；请先检查下载器任务列表，确认未添加后再重试，避免重复下载';
  } finally {
    pending.busy = false;
    paint();
  }
}

function startSearchPush(hit: SearchHit, opener: HTMLElement): void {
  if (state.searchPush?.busy) return;
  if (!state.downloader.servers.length) {
    state.section = 'settings';
    state.settingsTab = 'downloader';
    setMessage('请先添加下载器，再选择资源下载');
    paint();
    return;
  }
  const mobile = isMobileLayout();
  const strictServer = defaultDownloader(state.downloader.servers);
  const strictDirectory = strictServer ? defaultDownloadDirectory(strictServer) : null;
  const server = strictServer ?? state.downloader.servers[0];
  const directory = strictDirectory ?? (server?.defaultDirectory?.trim() ?? '');
  const rect = opener.getBoundingClientRect();
  searchPushPosition = { hit, anchorX: rect.left + rect.width / 2, anchorY: rect.top + rect.height / 2 };
  state.searchPush = { hit, serverId: server?.id ?? '', directory, busy: false, error: null };
  if (!mobile && strictServer && strictDirectory !== null) void pushSearchResult();
  else paint();
}

function startServerForm(server?: DownloaderServer): void {
  const view = state.downloader;
  if (server) {
    view.form = {
      id: server.id,
      kind: server.kind,
      name: server.name,
      url: server.url,
      username: server.username ?? '',
      password: server.password ?? '',
      secret: server.secret ?? '',
      category: server.category ?? '',
      defaultDirectory: server.defaultDirectory ?? '',
      directories: (server.directories ?? []).map((dir) => ({ ...dir })),
    };
  } else {
    view.form = emptyForm();
  }
  paint();
}

function saveServerForm(): void {
  const view = state.downloader;
  const form = view.form;
  if (!form) return;
  const name = form.name.trim() || form.url.trim() || '下载器';
  const url = form.url.trim().replace(/\/+$/, '');
  if (!url) {
    view.message = '请填写下载器地址';
    paint();
    return;
  }
  const base: DownloaderServer = {
    id: form.id ?? createServerId(),
    isDefault: view.servers.find((server) => server.id === form.id)?.isDefault,
    kind: form.kind,
    name,
    url,
    category: form.category.trim() || undefined,
    defaultDirectory: form.defaultDirectory.trim() || undefined,
    directories: form.directories
      .filter((dir) => dir.path.trim())
      .map((dir) => ({ name: dir.name.trim() || dir.path.trim(), path: dir.path.trim() })),
  };
  if (form.kind === 'aria2') base.secret = form.secret.trim() || undefined;
  else {
    base.username = form.username;
    base.password = form.password;
  }
  const existing = view.servers.findIndex((server) => server.id === base.id);
  if (existing >= 0) view.servers[existing] = base;
  else {
    view.servers = [...view.servers, base];
    view.selectedIds = [...view.selectedIds, base.id];
  }
  view.form = null;
  view.message = `已保存 ${name}`;
  persistServers();
  paint();
}

function deleteServer(id: string): void {
  const view = state.downloader;
  view.servers = view.servers.filter((server) => server.id !== id);
  view.selectedIds = view.selectedIds.filter((selected) => selected !== id);
  delete view.testResults[id];
  persistServers();
  paint();
}

async function testServer(id: string): Promise<void> {
  const view = state.downloader;
  const server = view.servers.find((item) => item.id === id);
  if (!server) return;
  view.testingId = id;
  paint();
  try {
    const dlHttp = createDownloaderHttp(`测试:${server.name}`);
    view.testResults[id] = await testConnection(server, dlHttp);
  } catch (error) {
    view.testResults[id] = { ok: false, message: error instanceof Error ? error.message : '连接失败' };
  } finally {
    view.testingId = null;
    paint();
  }
}

function readServerForm(): void {
  const view = state.downloader;
  const form = view.form;
  if (!form) return;
  const value = (key: string): string =>
    root.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-form="${key}"]`)?.value ?? '';
  form.name = value('name');
  form.url = value('url');
  form.username = value('username');
  form.password = value('password');
  form.secret = value('secret');
  form.category = value('category');
  form.defaultDirectory = value('defaultDirectory');
  form.directories = form.directories.map((dir, index) => ({
    name: root.querySelector<HTMLInputElement>(`[data-dir-name="${index}"]`)?.value ?? dir.name,
    path: root.querySelector<HTMLInputElement>(`[data-dir-path="${index}"]`)?.value ?? dir.path,
  }));
  const kind = root.querySelector<HTMLSelectElement>('[data-form="kind"]')?.value as DownloaderServer['kind'] | undefined;
  if (kind && kind !== form.kind) {
    form.kind = kind;
    paint();
  }
}

/* ---------- 备份恢复 ---------- */

const BACKUP_STORAGE_PREFIX = 'pocketEvo.';
const BACKUP_EXCLUDED_KEYS = new Set([PENDING_KEY, 'pocketEvo.returnHint']);

async function exportBackup(): Promise<void> {
  try {
    const password = window.prompt('请输入备份加密密码（AES-256-GCM 加密，推荐设置；留空则导出明文 JSON，点「取消」终止导出）');
    if (password === null) return;
    const stored = await chrome.storage.local.get(null);
    const storage = Object.fromEntries(Object.entries(stored)
      .filter(([key]) => key.startsWith(BACKUP_STORAGE_PREFIX) && !BACKUP_EXCLUDED_KEYS.has(key)));
    const trimmedPwd = password.trim();
    const content = trimmedPwd
      ? await encryptFullBackup(storage, trimmedPwd)
      : serializeFullBackup(storage);
    downloadBackup(backupFilename(), content);
    setToast(trimmedPwd
      ? `已导出加密备份（${Object.keys(storage).length} 项，AES-256-GCM 保护），含全部站点 API 凭据与下载器配置`
      : `已导出明文备份（${Object.keys(storage).length} 项），文件包含明文凭据，请妥善保管`);
  } catch (error) {
    setMessage(error instanceof Error ? error.message : '备份导出失败');
  }
  paint();
}

function restoreFullBackup(storage: Record<string, unknown>, secrets: Record<string, unknown> = {}): { sitesAdded: number; downloadersAdded: number; settings: Record<string, unknown> } {
  const restore = Object.fromEntries(Object.entries(storage)
    .filter(([key]) => key.startsWith(BACKUP_STORAGE_PREFIX) && !BACKUP_EXCLUDED_KEYS.has(key)));
  const siteSecrets = secrets.sites && typeof secrets.sites === 'object' ? secrets.sites as Record<string, Record<string, unknown>> : {};
  const downloaderSecrets = secrets.downloaders && typeof secrets.downloaders === 'object' ? secrets.downloaders as Record<string, Record<string, unknown>> : {};
  const sensitiveSettings = secrets.storage && typeof secrets.storage === 'object' ? secrets.storage as Record<string, unknown> : {};
  Object.assign(restore, sensitiveSettings);
  const incomingSites = parseStoredSites(typeof restore[SITE_STORAGE_KEY] === 'string' ? restore[SITE_STORAGE_KEY] as string : '')
    .map((site) => ({ ...site, ...(siteSecrets[site.id] ?? {}) }));
  const incomingServers = parseServers(typeof restore[DOWNLOADER_STORAGE_KEY] === 'string' ? restore[DOWNLOADER_STORAGE_KEY] as string : '')
    .map((server) => ({ ...server, ...(downloaderSecrets[server.id] ?? {}) }));
  const sitesMerged = mergeSitesById(state.sites, incomingSites);
  const serversMerged = mergeServersById(state.downloader.servers, incomingServers);
  const incomingPresets = normalizeSearchPresets(
    restore[SEARCH_SITE_PRESETS_KEY],
    new Set(sitesMerged.sites.map((site) => site.id)),
  );
  if (incomingPresets.length > 0 || state.searchSitePresets.length > 0) {
    const mergedPresets = prunePresetsForSites(
      mergeSearchPresets(state.searchSitePresets, incomingPresets),
      sitesMerged.sites,
    );
    restore[SEARCH_SITE_PRESETS_KEY] = mergedPresets;
    state.searchSitePresets = mergedPresets;
  }
  restore[SITE_STORAGE_KEY] = serializeStoredSites(sitesMerged.sites);
  restore[DOWNLOADER_STORAGE_KEY] = serializeServers(serversMerged.servers);
  return {
    sitesAdded: sitesMerged.added,
    downloadersAdded: serversMerged.added,
    settings: restore,
  };
}

async function importBackup(file: File): Promise<void> {
  try {
    const raw = await readBackupFile(file);
    const device = await decryptDeviceBackup(raw);
    if (device) {
      const restored = restoreFullBackup(device.storage, device.secrets);
      await chrome.storage.local.set(restored.settings);
      state.sites = parseStoredSites(restored.settings[SITE_STORAGE_KEY] as string);
      state.downloader.servers = parseServers(restored.settings[DOWNLOADER_STORAGE_KEY] as string);
      state.downloader.selectedIds = state.downloader.servers.map((server) => server.id);
      const credentialNotice = device.secretsAvailable
        ? '敏感凭据已解密恢复'
        : '此文件来自其他安装，已恢复普通配置；Cookie、API Key 和下载器密码未恢复，请重新填写';
      setMessage(`已恢复 ${restored.sitesAdded} 个站点、${restored.downloadersAdded} 个下载器及系统配置；${credentialNotice}，正在刷新`);
      paint();
      window.setTimeout(() => window.location.reload(), 700);
      return;
    }
    const isPasswordEncrypted = (() => { try { return (JSON.parse(raw) as { format?: string }).format === 'pocket-evo-encrypted-backup'; } catch { return false; } })();
    const password = isPasswordEncrypted ? window.prompt('请输入备份密码') : null;
    if (isPasswordEncrypted && password === null) return;
    const full = isPasswordEncrypted ? await decryptFullBackup(raw, password ?? '') : parseFullBackup(raw);
    if (full) {
      const restored = restoreFullBackup(full.storage);
      await chrome.storage.local.set(restored.settings);
      state.sites = parseStoredSites(restored.settings[SITE_STORAGE_KEY] as string);
      state.downloader.servers = parseServers(restored.settings[DOWNLOADER_STORAGE_KEY] as string);
      state.downloader.selectedIds = state.downloader.servers.map((server) => server.id);
      setMessage(`已恢复 ${restored.sitesAdded} 个站点、${restored.downloadersAdded} 个下载器及系统配置，正在刷新`);
      paint();
      window.setTimeout(() => window.location.reload(), 500);
      return;
    }
    const data = parseBackup(raw);
    if (!data) {
      setMessage('备份文件无法解析或格式不受支持');
      return;
    }
    const sitesMerged = mergeSitesById(state.sites, data.sites);
    const serversMerged = mergeServersById(state.downloader.servers, data.downloaders);
    state.sites = sitesMerged.sites;
    state.downloader.servers = serversMerged.servers;
    state.downloader.selectedIds = [...new Set([
      ...state.downloader.selectedIds,
      ...serversMerged.servers.map((server) => server.id),
    ])];
    persistSites();
    persistServers();
    setToast(`已恢复 ${sitesMerged.added} 个站点、${serversMerged.added} 个下载器`);
  } catch (error) {
    setMessage(error instanceof Error ? error.message : '导入失败');
  } finally {
    paint();
  }
}

function clearAll(): void {
  if (!window.confirm('确定删除所有配置？不可撤销，请谨慎操作。')) return;
  state.sites = [];
  state.downloader.servers = [];
  state.downloader.selectedIds = [];
  state.downloader.results = [];
  state.read.results = {};
  state.searchHits = [];
  state.searchErrors = [];
  state.searchOutcomes = [];
  state.searchSitePresets = [];
  state.lastAppliedPresetId = null;
  persistSearchSitePresets();
  persistSites();
  persistServers();
  setToast('已清空数据');
  paint();
}

/* ---------- 事件 wiring ---------- */

function wireMenu(): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-section]')) {
    button.addEventListener('click', () => {
      const section = button.dataset.section as SectionId | undefined;
      if (section && section !== state.section) {
        state.section = section;
        location.hash = section;
        paint();
      }
    });
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-sites-tab]')) {
    button.addEventListener('click', () => {
      const tab = button.dataset.sitesTab as SitesTabId | undefined;
      if (tab && tab !== state.sitesTab) {
        state.sitesTab = tab;
        paint();
      }
    });
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-settings-tab]')) {
    button.addEventListener('click', () => {
      state.settingsTab = button.dataset.settingsTab as SettingsTabId;
      location.hash = `settings/${state.settingsTab}`;
      paint();
    });
  }
  root.querySelector<HTMLElement>('[data-action="dismiss-message"]')
    ?.addEventListener('click', () => { setMessage(null); paint(); });
  root.querySelector<HTMLElement>('[data-action="reload-all"]')
    ?.addEventListener('click', () => { void boot().catch((error: unknown) => {
  state.ready = true;
  setMessage(error instanceof Error ? error.message : '窗口初始化失败，请点右上角刷新重试');
  paint();
  }); });
  root.querySelector<HTMLElement>('[data-action="goto-draft"]')
    ?.addEventListener('click', startManualDraft);
}

function wireSitesList(): void {
  const query = root.querySelector<HTMLInputElement>('[data-site-query]');
  query?.addEventListener('input', () => {
    state.siteQuery = query.value;
    paint();
  });
  for (const select of root.querySelectorAll<HTMLSelectElement>('select[data-site-sort]')) {
    select.addEventListener('change', () => {
      state.siteSort = (select.value as WindowState['siteSort']) || 'default';
      if (state.siteSort === 'default') state.siteSortDesc = false;
      paint();
    });
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('button[data-site-sort]')) {
    button.addEventListener('click', () => {
      const key = button.dataset.siteSort as WindowState['siteSort'];
      if (!key) return;
      if (state.siteSort === key) state.siteSortDesc = !state.siteSortDesc;
      else {
        state.siteSort = key;
        state.siteSortDesc = false;
      }
      paint();
    });
  }
  root.querySelector<HTMLElement>('[data-action="toggle-site-sort-dir"]')
    ?.addEventListener('click', () => {
      if (state.siteSort === 'default') return;
      state.siteSortDesc = !state.siteSortDesc;
      paint();
    });
  root.querySelector<HTMLElement>('[data-action="goto-import"]')
    ?.addEventListener('click', () => { state.sitesTab = 'import'; paint(); });
  root.querySelector<HTMLElement>('[data-action="read-stale"]')
    ?.addEventListener('click', () => { void readStale(); });
  root.querySelector<HTMLElement>('[data-action="read-enabled-all"]')
    ?.addEventListener('click', () => {
      state.readPicked = state.sites.filter((site) => site.enabled).map((site) => site.id);
      void readAll();
    });
  root.querySelector<HTMLSelectElement>('[data-site-tag-select]')
    ?.addEventListener('change', (event) => {
      const value = (event.currentTarget as HTMLSelectElement).value;
      state.siteTagFilter = value || null;
      paint();
    });
  for (const chip of root.querySelectorAll<HTMLButtonElement>('[data-site-category]')) {
    chip.addEventListener('click', () => {
      const value = chip.dataset.siteCategory ?? '';
      state.siteTagFilter = value && state.siteTagFilter !== value ? value : null;
      paint();
    });
  }
  for (const chip of root.querySelectorAll<HTMLButtonElement>('[data-tag-filter]')) {
    chip.addEventListener('click', () => {
      const value = chip.dataset.tagFilter ?? '';
      if (!value) return;
      state.siteTagFilter = state.siteTagFilter === value ? null : value;
      paint();
    });
  }
  root.querySelector<HTMLElement>('[data-action="clear-tag-filter"]')
    ?.addEventListener('click', () => { state.siteTagFilter = null; paint(); });
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-toggle-site-tags]')) {
    button.addEventListener('click', () => {
      const id = button.dataset.toggleSiteTags;
      if (!id) return;
      state.expandedSiteTags = state.expandedSiteTags.includes(id)
        ? state.expandedSiteTags.filter((siteId) => siteId !== id)
        : [...state.expandedSiteTags, id];
      paint();
    });
  }
  for (const box of root.querySelectorAll<HTMLInputElement>('[data-toggle-site]')) {
    box.addEventListener('change', () => toggleSite(box.dataset.toggleSite ?? '', box.checked));
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="to-qr"]')) {
    button.addEventListener('click', () => siteToQr(button.dataset.siteId ?? ''));
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="edit-site"]')) {
    button.addEventListener('click', () => editSite(button.dataset.siteId ?? ''));
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="delete-site"]')) {
    button.addEventListener('click', () => deleteSite(button.dataset.siteId ?? ''));
  }
  for (const select of root.querySelectorAll<HTMLSelectElement>('[data-site-domain]')) {
    select.addEventListener('change', () => {
      const site = state.sites.find((item) => item.id === select.dataset.siteDomain);
      const host = select.value.trim();
      if (!site || !host) return;
      site.address = `https://${host}`;
      persistSites();
      setToast(`已将「${site.name}」切换到 ${host}`);
      paint();
    });
  }
  wireSiteScrollRail();
}

/** 站点清单横向滚动轨：自绘常驻轨——macOS overlay 滚动条对鼠标用户不可见，
 *  列表超宽时这条轨任何系统设置下都可见、可点、可拖（换算逻辑见 site-scroll.ts）。
 *  每次 paint 会重建 DOM，这里的监听随之重绑，滑块位置由 update() 按当前滚动量重算。 */
function wireSiteScrollRail(): void {
  const wrap = root.querySelector<HTMLElement>('[data-scroll-key="site-table"]');
  const rail = root.querySelector<HTMLElement>('[data-site-scroll-rail]');
  const thumb = root.querySelector<HTMLElement>('[data-site-scroll-thumb]');
  if (!wrap || !rail || !thumb) return;
  const metrics = (): ScrollMetrics => ({ clientWidth: wrap.clientWidth, scrollWidth: wrap.scrollWidth, scrollLeft: wrap.scrollLeft });
  const update = (): void => {
    const layout = thumbLayout(metrics());
    rail.hidden = !layout.visible;
    if (!layout.visible) return;
    thumb.style.width = `${layout.width}px`;
    thumb.style.transform = `translateX(${layout.offset}px)`;
  };
  wrap.addEventListener('scroll', update, { passive: true });
  // 窗口缩放 / 侧栏显隐会改变容器宽度，重算滑块与显隐
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(update).observe(wrap);
  // 点轨道空白处：滑块中心跳到点击处
  rail.addEventListener('click', (event) => {
    if (event.target === thumb) return; // 点滑块本身不跳转
    const rect = rail.getBoundingClientRect();
    wrap.scrollLeft = scrollLeftFromTrackClick(metrics(), event.clientX - rect.left);
    update();
  });
  // 拖滑块：按住位置与滑块左边界对齐，松手落在最近的滚动位置
  let dragging = false;
  let grabOffset = 0;
  thumb.addEventListener('pointerdown', (event) => {
    grabOffset = event.clientX - thumb.getBoundingClientRect().left;
    dragging = true;
    thumb.classList.add('dragging');
    thumb.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  thumb.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    const rect = rail.getBoundingClientRect();
    wrap.scrollLeft = scrollLeftFromThumb(metrics(), event.clientX - rect.left - grabOffset);
    update();
  });
  const endDrag = (event: PointerEvent): void => {
    if (!dragging) return;
    dragging = false;
    thumb.classList.remove('dragging');
    if (thumb.hasPointerCapture(event.pointerId)) thumb.releasePointerCapture(event.pointerId);
  };
  thumb.addEventListener('pointerup', endDrag);
  thumb.addEventListener('pointercancel', endDrag);
  update();
}

function wireSearch(): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-search-download]')) {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const hit = state.searchHits.find((item) => item.link === button.dataset.searchDownload && item.siteId === button.dataset.downloadSite);
      if (hit) startSearchPush(hit, button);
    });
  }
  for (const row of root.querySelectorAll<HTMLElement>('.ledger-row[data-ledger-hit-link]')) {
    row.addEventListener('click', (event) => {
      if (!isMobileLayout()) return;
      event.preventDefault();
      const hit = state.searchHits.find((item) => item.link === row.dataset.ledgerHitLink && item.siteId === row.dataset.ledgerHitSite);
      if (hit) startSearchPush(hit, row);
    });
  }
  const pushDialog = document.querySelector<HTMLElement>('[data-search-push-portal]');
  pushDialog?.addEventListener('click', (event) => {
    if (event.target === pushDialog && !state.searchPush?.busy) {
      state.searchPush = null;
      paint();
    }
  });
  pushDialog?.querySelector<HTMLSelectElement>('[data-search-push-server]')?.addEventListener('change', (event) => {
    const pending = state.searchPush;
    if (!pending || pending.busy) return;
    pending.serverId = (event.target as HTMLSelectElement).value;
    const server = state.downloader.servers.find((item) => item.id === pending.serverId);
    pending.directory = server ? (defaultDownloadDirectory(server) ?? server.defaultDirectory?.trim() ?? '') : '';
    pending.error = null;
    paint();
  });
  pushDialog?.querySelector<HTMLSelectElement>('[data-search-push-directory]')?.addEventListener('change', (event) => {
    const pending = state.searchPush;
    if (!pending || pending.busy) return;
    const value = (event.target as HTMLSelectElement).value;
    const server = state.downloader.servers.find((item) => item.id === pending.serverId);
    if (!server || (value && value !== server.defaultDirectory && !downloadDirectories(server).some((directory) => directory.path === value))) return;
    pending.directory = value;
    // Safari 的 select 原生菜单会在焦点丢失时关闭当前扩展窗口。选目录只需更新
    // 确认按钮和错误提示，保留现有 DOM 与窗口焦点。
    const confirm = pushDialog.querySelector<HTMLButtonElement>('[data-search-push-confirm]');
    if (confirm) confirm.disabled = pending.directory === null || pending.busy;
    pushDialog.querySelector('.search-push-panel [role="alert"]')?.remove();
  });
  pushDialog?.querySelector('[data-search-push-confirm]')?.addEventListener('click', () => { void pushSearchResult(); });
  pushDialog?.querySelector('[data-search-push-cancel]')?.addEventListener('click', () => { state.searchPush = null; paint(); });
  const dialog = pushDialog?.querySelector<HTMLElement>('.search-push-panel');
  if (dialog) {
    const focusable = [...dialog.querySelectorAll<HTMLElement>('select:not(:disabled), button:not(:disabled)')];
    focusable[0]?.focus({ preventScroll: true });
    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !state.searchPush?.busy) { event.preventDefault(); state.searchPush = null; paint(); }
      if (event.key !== 'Tab' || !focusable.length) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus({ preventScroll: true }); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus({ preventScroll: true }); }
    });
  }
  const keyword = root.querySelector<HTMLInputElement>('[data-search-keyword]');
  keyword?.addEventListener('input', () => { state.searchKeyword = keyword.value; });
  keyword?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void runSearch();
    }
  });
  root.querySelector<HTMLElement>('[data-action="search"]')
    ?.addEventListener('click', () => { void runSearch(); });
  root.querySelector<HTMLElement>('[data-action="search-media"]')
    ?.addEventListener('click', () => { void searchMediaCandidates(); });
  root.querySelector<HTMLElement>('[data-action="clear-media-candidates"]')
    ?.addEventListener('click', () => { state.mediaCandidates = []; state.mediaCandidateKeyword = ''; paint(); });
  root.querySelector<HTMLSelectElement>('[data-media-search-scope]')?.addEventListener('change', (event) => {
    state.mediaSearchAllSeasons = (event.target as HTMLSelectElement).value === 'all'; paint();
  });
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="pick-media-candidate"]')) {
    button.addEventListener('click', () => { void pickMediaCandidate(Number(button.dataset.index ?? '-1')); });
  }
  root.querySelector<HTMLElement>('[data-action="toggle-search-sites"]')
    ?.addEventListener('click', () => { state.searchSitesOpen = !state.searchSitesOpen; paint(); });
  // 搜索站点自定义分组：切换 / 新建 / 重命名 / 更新 / 删除 / 按标签一键生成
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="apply-site-preset"]')) {
    button.addEventListener('click', () => {
      const presetId = button.dataset.presetId ?? '';
      const enabledIds = state.sites.filter((site) => site.enabled).map((site) => site.id);
      if (!presetId) {
        state.searchSiteIds = null;
        state.lastAppliedPresetId = null;
        state.searchSiteTag = '';
      } else {
        const preset = state.searchSitePresets.find((item) => item.id === presetId);
        if (!preset) return;
        const effective = effectivePresetSiteIds(preset, enabledIds);
        state.searchSiteIds = effective.length === enabledIds.length ? null : effective;
        state.lastAppliedPresetId = preset.id;
        state.searchSiteTag = '';
      }
      persistSearchSiteIds();
      paint();
    });
  }
  root.querySelector<HTMLElement>('[data-action="start-save-preset"]')
    ?.addEventListener('click', () => {
      state.searchPresetEditing = { mode: 'create', name: '' };
      paint();
      root.querySelector<HTMLInputElement>('[data-preset-name-input]')?.focus();
    });
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="rename-site-preset"]')) {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const presetId = button.dataset.presetId ?? '';
      const preset = state.searchSitePresets.find((item) => item.id === presetId);
      if (!preset) return;
      state.searchPresetEditing = { mode: 'rename', presetId: preset.id, name: preset.name };
      paint();
      const input = root.querySelector<HTMLInputElement>('[data-preset-name-input]');
      input?.focus();
      input?.select();
    });
  }
  const commitPresetEdit = (): void => {
    const editing = state.searchPresetEditing;
    if (!editing) return;
    const name = editing.name.trim().slice(0, 24);
    if (!name) {
      setMessage('请输入分组名称');
      paint();
      return;
    }
    if (editing.mode === 'rename' && editing.presetId) {
      const target = state.searchSitePresets.find((item) => item.id === editing.presetId);
      if (target) {
        target.name = name;
        persistSearchSitePresets();
        setToast(`已将分组重命名为「${name}」`);
      }
    } else {
      const selected = selectedSearchSites(state).map((site) => site.id);
      if (selected.length === 0) {
        setMessage('请先至少勾选 1 个站点再保存分组');
        paint();
        return;
      }
      const existingByName = state.searchSitePresets.find((item) => item.name.toLowerCase() === name.toLowerCase());
      if (existingByName) {
        existingByName.siteIds = selected;
        state.lastAppliedPresetId = existingByName.id;
        setToast(`已更新分组「${name}」（${selected.length} 站）`);
      } else {
        const created = { id: createPresetId(), name, siteIds: selected };
        state.searchSitePresets = [...state.searchSitePresets, created];
        state.lastAppliedPresetId = created.id;
        setToast(`已保存分组「${name}」（${selected.length} 站）`);
      }
      persistSearchSitePresets();
    }
    state.searchPresetEditing = null;
    paint();
  };
  const presetInput = root.querySelector<HTMLInputElement>('[data-preset-name-input]');
  presetInput?.addEventListener('input', () => {
    if (state.searchPresetEditing) state.searchPresetEditing.name = presetInput.value;
  });
  presetInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitPresetEdit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      state.searchPresetEditing = null;
      paint();
    }
  });
  root.querySelector<HTMLElement>('[data-action="confirm-save-preset"]')
    ?.addEventListener('click', commitPresetEdit);
  root.querySelector<HTMLElement>('[data-action="cancel-save-preset"]')
    ?.addEventListener('click', () => {
      state.searchPresetEditing = null;
      paint();
    });
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="update-site-preset"]')) {
    button.addEventListener('click', () => {
      const presetId = button.dataset.presetId ?? '';
      const preset = state.searchSitePresets.find((item) => item.id === presetId);
      const selected = selectedSearchSites(state).map((site) => site.id);
      if (!preset || selected.length === 0) return;
      preset.siteIds = selected;
      persistSearchSitePresets();
      setToast(`已将当前 ${selected.length} 个站点保存到分组「${preset.name}」`);
      paint();
    });
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="delete-site-preset"]')) {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const presetId = button.dataset.presetId ?? '';
      const preset = state.searchSitePresets.find((item) => item.id === presetId);
      if (!preset) return;
      state.searchSitePresets = state.searchSitePresets.filter((item) => item.id !== presetId);
      if (state.lastAppliedPresetId === presetId) state.lastAppliedPresetId = null;
      persistSearchSitePresets();
      setToast(`已删除分组「${preset.name}」`);
      paint();
    });
  }
  const reorderPresets = (fromId: string, toId: string): void => {
    if (!fromId || !toId || fromId === toId) return;
    const list = [...state.searchSitePresets];
    const fromIdx = list.findIndex((p) => p.id === fromId);
    const toIdx = list.findIndex((p) => p.id === toId);
    if (fromIdx < 0 || toIdx < 0) return;
    const [moved] = list.splice(fromIdx, 1);
    if (!moved) return;
    list.splice(toIdx, 0, moved);
    state.searchSitePresets = list;
    persistSearchSitePresets();
    paint();
  };
  const openPresetActionSheet = (presetId: string): void => {
    const preset = state.searchSitePresets.find((item) => item.id === presetId);
    if (!preset) return;
    document.querySelector('.preset-sheet-backdrop')?.remove();
    const backdrop = document.createElement('div');
    backdrop.className = 'preset-sheet-backdrop';
    backdrop.innerHTML = `<div class="preset-sheet" role="dialog" aria-label="分组操作">
      <div class="preset-sheet-title">分组「${preset.name.replace(/[<>&"]/g, '')}」</div>
      <button type="button" class="ghost" data-sheet-act="rename">重命名</button>
      <button type="button" class="ghost" style="color:var(--danger,#e5484d);" data-sheet-act="delete">删除分组</button>
      <button type="button" class="primary" data-sheet-act="cancel">取消</button>
    </div>`;
    const close = () => backdrop.remove();
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    backdrop.querySelector('[data-sheet-act="cancel"]')?.addEventListener('click', close);
    backdrop.querySelector('[data-sheet-act="rename"]')?.addEventListener('click', () => {
      close();
      state.searchPresetEditing = { mode: 'rename', presetId: preset.id, name: preset.name };
      paint();
      const input = root.querySelector<HTMLInputElement>('[data-preset-name-input]');
      input?.focus();
      input?.select();
    });
    backdrop.querySelector('[data-sheet-act="delete"]')?.addEventListener('click', () => {
      close();
      state.searchSitePresets = state.searchSitePresets.filter((item) => item.id !== presetId);
      if (state.lastAppliedPresetId === presetId) state.lastAppliedPresetId = null;
      persistSearchSitePresets();
      setToast(`已删除分组「${preset.name}」`);
      paint();
    });
    document.body.appendChild(backdrop);
  };
  let draggingPresetId: string | null = null;
  let suppressNextPresetClick = false;
  for (const wrap of root.querySelectorAll<HTMLElement>('[data-preset-wrap]')) {
    const wrapId = wrap.dataset.presetWrap ?? '';
    wrap.addEventListener('dragstart', (event) => {
      draggingPresetId = wrapId;
      wrap.classList.add('dragging');
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', wrapId);
      }
    });
    wrap.addEventListener('dragover', (event) => {
      if (!draggingPresetId || draggingPresetId === wrapId) return;
      event.preventDefault();
      wrap.classList.add('drag-over');
    });
    wrap.addEventListener('dragleave', () => { wrap.classList.remove('drag-over'); });
    wrap.addEventListener('drop', (event) => {
      event.preventDefault();
      wrap.classList.remove('drag-over');
      const fromId = draggingPresetId || event.dataTransfer?.getData('text/plain') || '';
      draggingPresetId = null;
      reorderPresets(fromId, wrapId);
    });
    wrap.addEventListener('dragend', () => {
      draggingPresetId = null;
      for (const el of root.querySelectorAll<HTMLElement>('[data-preset-wrap]')) {
        el.classList.remove('dragging', 'drag-over');
      }
    });
    let pressTimer: number | null = null;
    let startX = 0;
    let startY = 0;
    let longPressed = false;
    let touchMoved = false;
    let touchTargetId = '';
    wrap.addEventListener('touchstart', (event) => {
      if (event.touches.length !== 1) return;
      const t = event.touches[0]!;
      startX = t.clientX;
      startY = t.clientY;
      longPressed = false;
      touchMoved = false;
      touchTargetId = '';
      pressTimer = window.setTimeout(() => {
        longPressed = true;
        wrap.classList.add('dragging');
      }, 320);
    }, { passive: true });
    wrap.addEventListener('touchmove', (event) => {
      const t = event.touches[0];
      if (!t) return;
      const dx = Math.abs(t.clientX - startX);
      const dy = Math.abs(t.clientY - startY);
      if (!longPressed) {
        if (dx > 8 || dy > 8) {
          if (pressTimer !== null) { clearTimeout(pressTimer); pressTimer = null; }
        }
        return;
      }
      event.preventDefault();
      touchMoved = true;
      const hit = document.elementFromPoint(t.clientX, t.clientY)?.closest<HTMLElement>('[data-preset-wrap]');
      for (const el of root.querySelectorAll<HTMLElement>('[data-preset-wrap]')) {
        if (el !== wrap) el.classList.remove('drag-over');
      }
      if (hit && hit.dataset.presetWrap && hit.dataset.presetWrap !== wrapId) {
        hit.classList.add('drag-over');
        touchTargetId = hit.dataset.presetWrap;
      }
    }, { passive: false });
    const endTouch = () => {
      if (pressTimer !== null) { clearTimeout(pressTimer); pressTimer = null; }
      wrap.classList.remove('dragging');
      for (const el of root.querySelectorAll<HTMLElement>('[data-preset-wrap]')) {
        el.classList.remove('drag-over');
      }
      if (longPressed) {
        suppressNextPresetClick = true;
        window.setTimeout(() => { suppressNextPresetClick = false; }, 350);
        if (touchMoved && touchTargetId) {
          reorderPresets(wrapId, touchTargetId);
        } else if (!touchMoved) {
          openPresetActionSheet(wrapId);
        }
      }
      longPressed = false;
      touchMoved = false;
      touchTargetId = '';
    };
    wrap.addEventListener('touchend', endTouch);
    wrap.addEventListener('touchcancel', endTouch);
    wrap.addEventListener('click', (event) => {
      if (suppressNextPresetClick) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, true);
  }
  root.querySelector<HTMLElement>('[data-action="auto-generate-presets"]')
    ?.addEventListener('click', () => {
      const generated = generatePresetsFromTags(state.sites);
      if (generated.length === 0) {
        setMessage('当前启用站点暂无分类标签，请先手动勾选站点后点击「+ 保存当前分组」');
        paint();
        return;
      }
      state.searchSitePresets = mergeSearchPresets(state.searchSitePresets, generated);
      persistSearchSitePresets();
      setToast(`已按站点标签生成 ${generated.length} 个常用分组`);
      paint();
    });
  // 全选/清空只作用于当前可见（过滤+排序后）的站点：带查找词时不该静默改到看不见的站
  const applyVisibleSelection = (mode: 'all' | 'none'): void => {
    const enabledIds = state.sites.filter((site) => site.enabled).map((site) => site.id);
    const visibleIds = visibleSearchSites(state).map((site) => site.id);
    const selected = new Set(state.searchSiteIds ?? enabledIds);
    for (const id of visibleIds) {
      if (mode === 'all') selected.add(id);
      else selected.delete(id);
    }
    const next = enabledIds.filter((id) => selected.has(id));
    state.searchSiteIds = next.length === enabledIds.length ? null : next;
    persistSearchSiteIds();
    paint();
  };
  root.querySelector<HTMLElement>('[data-action="search-sites-all"]')
    ?.addEventListener('click', () => applyVisibleSelection('all'));
  root.querySelector<HTMLElement>('[data-action="search-sites-none"]')
    ?.addEventListener('click', () => applyVisibleSelection('none'));
  root.querySelector<HTMLSelectElement>('[data-search-site-tag]')
    ?.addEventListener('change', (event) => {
      const tag = (event.currentTarget as HTMLSelectElement).value;
      state.searchSiteTag = tag;
      if (tag) {
        const enabledIds = state.sites.filter((site) => site.enabled).map((site) => site.id);
        const matched = state.sites.filter((site) => site.enabled && siteTagLabels(site).includes(tag)).map((site) => site.id);
        state.searchSiteIds = matched.length === enabledIds.length ? null : matched;
        persistSearchSiteIds();
      }
      paint();
    });
  // 选择器内查找站点：过滤词命中名称/地址/简称，与站点列表面板同一套匹配
  const siteQuery = root.querySelector<HTMLInputElement>('[data-search-site-query]');
  siteQuery?.addEventListener('input', () => {
    state.searchSiteQuery = siteQuery.value;
    paint();
  });
  for (const select of root.querySelectorAll<HTMLSelectElement>('select[data-search-site-sort]')) {
    select.addEventListener('change', () => {
      state.searchSiteSort = (select.value as WindowState['searchSiteSort']) || 'default';
      if (state.searchSiteSort === 'default') state.searchSiteSortDesc = false;
      persistSearchSiteSort();
      paint();
    });
  }
  root.querySelector<HTMLElement>('[data-action="toggle-search-site-sort-dir"]')
    ?.addEventListener('click', () => {
      if (state.searchSiteSort === 'default') return;
      state.searchSiteSortDesc = !state.searchSiteSortDesc;
      persistSearchSiteSort();
      paint();
    });
  for (const box of root.querySelectorAll<HTMLInputElement>('[data-search-site]')) {
    box.addEventListener('change', () => {
      const enabledIds = state.sites.filter((site) => site.enabled).map((site) => site.id);
      const selected = new Set(state.searchSiteIds ?? enabledIds);
      const id = box.dataset.searchSite ?? '';
      if (box.checked) selected.add(id);
      else selected.delete(id);
      const next = enabledIds.filter((siteId) => selected.has(siteId));
      state.searchSiteIds = next.length === enabledIds.length ? null : next;
      persistSearchSiteIds();
      paint();
    });
  }
  for (const chip of root.querySelectorAll<HTMLButtonElement>('[data-history]')) {
    chip.addEventListener('click', () => {
      const keyword = chip.dataset.history ?? '';
      if (!keyword) return;
      // 已是当前显示的结果则不重复联网搜索
      if (keyword === state.searchKeyword && state.searchHits.length > 0) return;
      state.searchKeyword = keyword;
      void runSearch();
    });
  }
  root.querySelector<HTMLElement>('[data-action="hydrate-more"]')
    ?.addEventListener('click', () => { void hydrateMedia(state.searchHits, true); });
  root.querySelector<HTMLElement>('[data-action="toggle-filters"]')
    ?.addEventListener('click', () => { state.searchFiltersOpen = !state.searchFiltersOpen; paint(); });
  root.querySelector<HTMLElement>('[data-action="reset-filters"]')
    ?.addEventListener('click', () => {
      state.filters = { ...EMPTY_FILTERS };
      state.searchFilterMenu = null;
      state.searchExpandedGroups = [];
      paint();
    });
  // 每部影片独立筛选与排序，重绘后保留设置及滚动位置。
  for (const card of root.querySelectorAll<HTMLElement>('[data-result-group]')) {
    const key = card.dataset.resultGroup!;
    const view = () => state.resourceViews[key] ??= {};
    const repaint = () => {
      const scroll = root.querySelector('.win-content');
      const top = scroll?.scrollTop ?? 0;
      paint();
      const next = root.querySelector('.win-content');
      if (next) next.scrollTop = top;
    };
    for (const button of card.querySelectorAll<HTMLElement>('[data-resource-season]')) button.addEventListener('click', () => { view().season = button.dataset.resourceSeason; repaint(); });
    for (const button of card.querySelectorAll<HTMLElement>('[data-resource-resolution]')) button.addEventListener('click', () => { view().resolution = button.dataset.resourceResolution; repaint(); });
    for (const button of card.querySelectorAll<HTMLElement>('[data-resource-toggle]')) button.addEventListener('click', () => {
      const field = button.dataset.resourceToggle as 'free' | 'official' | 'hideSubtitle';
      view()[field] = !view()[field]; repaint();
    });
    for (const button of card.querySelectorAll('[data-resource-reset]')) button.addEventListener('click', () => { state.resourceViews[key] = {}; repaint(); });
    card.querySelector('[data-resource-collapse]')?.addEventListener('click', () => { view().collapsed = !view().collapsed; repaint(); });
    card.querySelector<HTMLSelectElement>('[data-resource-sort]')?.addEventListener('change', (event) => {
      const value = (event.target as HTMLSelectElement).value;
      view().sort = { key: value === 'default' ? 'seeders' : value as LedgerSortKey, dir: 'desc' }; repaint();
    });
    for (const button of card.querySelectorAll<HTMLElement>('[data-ledger-sort]')) button.addEventListener('click', () => {
      const field = button.dataset.ledgerSort as LedgerSortKey;
      const current = view().sort ?? state.ledgerSort;
      view().sort = { key: field, dir: current.key === field && current.dir === 'desc' ? 'asc' : 'desc' }; repaint();
    });
  }
  for (const button of root.querySelectorAll<HTMLElement>('[data-action="reset-ledger-sort"]')) {
    button.addEventListener('click', () => {
      state.ledgerSort = { ...DEFAULT_LEDGER_SORT };
      paint();
    });
  }
  for (const button of root.querySelectorAll<HTMLElement>('[data-action="toggle-filter-menu"]')) {
    button.addEventListener('click', () => {
      const menu = button.dataset.menu ?? '';
      state.searchFilterMenu = state.searchFilterMenu === menu ? null : menu;
      paint();
    });
  }
  for (const button of root.querySelectorAll<HTMLElement>('[data-action="clear-search-filter"]')) {
    button.addEventListener('click', () => {
      const name = button.dataset.filterName;
      if (name === 'siteIds') state.filters.siteIds = [];
      else if (name === 'resolution') state.filters.resolution = [];
      else if (name === 'source') state.filters.source = [];
      else if (name === 'subtitle') state.filters.subtitle = [];
      else if (name === 'group') state.filters.group = [];
      state.searchExpandedGroups = [];
      paint();
    });
  }
  for (const button of root.querySelectorAll<HTMLElement>('[data-action="toggle-overview"]')) {
    const overview = button.previousElementSibling;
    if (overview instanceof HTMLElement) {
      // 自适应简介：内容超出可用空间时底部渐隐并给出「展开全文」
      const clamped = overview.scrollHeight > overview.clientHeight + 1;
      overview.classList.toggle('clamped', clamped);
      if (clamped) button.hidden = false;
    }
    button.addEventListener('click', () => {
      const card = button.closest('.result-card');
      if (!card) return;
      const expanded = card.classList.toggle('expanded');
      button.textContent = expanded ? '收起 ▴' : '展开全文 ▾';
      button.setAttribute('aria-expanded', String(expanded));
    });
  }
  for (const link of root.querySelectorAll<HTMLAnchorElement>('a.hit-title')) {
    link.addEventListener('click', (event) => {
      if (isMobileLayout()) {
        event.preventDefault();
        return;
      }
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      openSite(link.href);
    });
  }
  for (const chip of root.querySelectorAll<HTMLButtonElement>('[data-filter-chip]')) {
    chip.addEventListener('click', () => {
      const name = chip.dataset.filterChip ?? '';
      const value = chip.dataset.value ?? '';
      const current = name === 'siteIds' ? state.filters.siteIds
        : name === 'resolution' ? state.filters.resolution
          : name === 'source' ? state.filters.source
            : name === 'subtitle' ? state.filters.subtitle
              : name === 'group' ? state.filters.group
                : null;
      if (!current) return;
      const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
      if (name === 'siteIds') state.filters.siteIds = next;
      else if (name === 'resolution') state.filters.resolution = next;
      else if (name === 'source') state.filters.source = next;
      else if (name === 'subtitle') state.filters.subtitle = next;
      else state.filters.group = next;
      state.searchExpandedGroups = [];
      paint();
    });
  }
  // 查询概况条里的命中 pill 即站点筛选开关：点「只看该站」/ 再点取消，与筛选栏「站点」多选联动
  for (const pill of root.querySelectorAll<HTMLButtonElement>('[data-action="toggle-site-filter"]')) {
    pill.addEventListener('click', () => {
      const siteId = pill.dataset.siteId ?? '';
      if (!siteId) return;
      state.filters.siteIds = state.filters.siteIds.includes(siteId)
        ? state.filters.siteIds.filter((item) => item !== siteId)
        : [...state.filters.siteIds, siteId];
      state.searchExpandedGroups = [];
      paint();
    });
  }
}

function wireImport(): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-import-method]')) {
    button.addEventListener('click', () => {
      setImportMethod((button.dataset.importMethod as ImportMethod | undefined) ?? 'probe');
    });
  }
  // 全站探测 & 清单维护
  for (const btn of root.querySelectorAll<HTMLElement>('[data-action="toggle-custom-catalog"]')) {
    btn.addEventListener('click', () => { state.customCatalogOpen = !state.customCatalogOpen; paint(); });
  }
  root.querySelector<HTMLElement>('[data-action="save-custom-catalog"]')
    ?.addEventListener('click', () => {
      const name = root.querySelector<HTMLInputElement>('[data-custom-catalog-name]')?.value.trim() ?? '';
      const rawHost = root.querySelector<HTMLInputElement>('[data-custom-catalog-host]')?.value.trim() ?? '';
      const schema = root.querySelector<HTMLSelectElement>('[data-custom-catalog-schema]')?.value ?? 'NexusPHP';
      const rawTags = root.querySelector<HTMLInputElement>('[data-custom-catalog-tags]')?.value.trim() ?? '';
      const host = rawHost.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
      if (!name || !host) {
        setMessage('请填写站点名称和域名');
        paint();
        return;
      }
      const id = `custom-${host.replace(/[^a-z0-9]/g, '-')}`;
      if (allCatalogRecords().some((r) => r.id === id || r.hosts.some((h) => h.toLowerCase() === host))) {
        setMessage(`域名 ${host} 已在站点清单中`);
        paint();
        return;
      }
      const buckets = rawTags ? rawTags.split(/[,|，]/).map((s) => s.trim()).filter(Boolean) : [];
      state.customCatalogSites = [
        { id, name, aka: [], hosts: [host], buckets, schema, dead: false, categories: [], categoryKey: 'cat', searchPath: '/torrents.php' },
        ...state.customCatalogSites,
      ];
      state.probePicked = [...new Set([id, ...state.probePicked])];
      state.customCatalogOpen = false;
      persistCustomCatalog();
      setToast(`已将「${name}」加入探测清单并勾选`);
      paint();
    });
  for (const btn of root.querySelectorAll<HTMLElement>('[data-remove-custom-catalog]')) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.removeCustomCatalog ?? '';
      state.customCatalogSites = state.customCatalogSites.filter((r) => r.id !== id);
      state.probePicked = state.probePicked.filter((p) => p !== id);
      persistCustomCatalog();
      setToast('已从自定义清单移除');
      paint();
    });
  }
  const probeQuery = root.querySelector<HTMLInputElement>('[data-probe-query]');
  probeQuery?.addEventListener('input', () => { state.probeQuery = probeQuery.value; paint(); });
  root.querySelector<HTMLElement>('[data-action="probe-select-all"]')
    ?.addEventListener('click', probeSelectAll);
  root.querySelector<HTMLElement>('[data-action="probe-clear"]')
    ?.addEventListener('click', () => { state.probePicked = []; paint(); });
  root.querySelector<HTMLElement>('[data-action="run-probe"]')
    ?.addEventListener('click', () => { void runProbe(); });
  for (const box of root.querySelectorAll<HTMLInputElement>('[data-probe-pick]')) {
    box.addEventListener('change', () => {
      const id = box.dataset.probePick ?? '';
      state.probePicked = box.checked
        ? [...new Set([...state.probePicked, id])]
        : state.probePicked.filter((item) => item !== id);
      paint();
    });
  }
  // 书签文件
  root.querySelector<HTMLInputElement>('[data-bookmark-file]')
    ?.addEventListener('change', () => {
      const file = root.querySelector<HTMLInputElement>('[data-bookmark-file]')?.files?.[0];
      if (file) void loadBookmarkFile(file);
    });
  // 访问记录
  root.querySelector<HTMLElement>('[data-action="load-visited"]')
    ?.addEventListener('click', () => { void loadVisited(); });
  // 浏览器历史/收藏夹
  root.querySelector<HTMLElement>('[data-action="scan"]')
    ?.addEventListener('click', () => { void scanCandidates(); });
  // 候选列表（书签/访问记录/浏览器历史 共用）
  root.querySelector<HTMLElement>('[data-action="pick-all"]')
    ?.addEventListener('click', () => {
      state.picked = state.candidates.filter((candidate) => !candidate.alreadyImported).map((candidate) => candidate.host);
      paint();
    });
  root.querySelector<HTMLElement>('[data-action="import-candidates"]')
    ?.addEventListener('click', importCandidates);
  for (const box of root.querySelectorAll<HTMLInputElement>('[data-pick]')) {
    box.addEventListener('change', () => {
      const host = box.dataset.pick ?? '';
      state.picked = box.checked
        ? [...new Set([...state.picked, host])]
        : state.picked.filter((item) => item !== host);
      paint();
    });
  }
}

function wireReadAll(): void {
  root.querySelector<HTMLElement>('[data-action="read-all"]')
    ?.addEventListener('click', () => { void readAll(); });
  root.querySelector<HTMLElement>('[data-action="read-stale"]')
    ?.addEventListener('click', () => { void readStale(); });
  // 每个站点后面的单独「读取」按钮
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="read-site"]')) {
    button.addEventListener('click', () => { void readOne(button.dataset.siteId ?? ''); });
  }
  root.querySelector<HTMLElement>('[data-action="read-select-all"]')
    ?.addEventListener('click', () => {
      const readable = state.sites.filter((site) => site.enabled);
      const picked = new Set(state.readPicked ?? readable.map((site) => site.id));
      const allPicked = readable.length > 0 && readable.every((site) => picked.has(site.id));
      state.readPicked = allPicked ? [] : readable.map((site) => site.id);
      paint();
    });
  for (const box of root.querySelectorAll<HTMLInputElement>('[data-read-pick]')) {
    box.addEventListener('change', () => {
      const id = box.dataset.readPick ?? '';
      const readable = state.sites.filter((site) => site.enabled);
      const current = new Set(state.readPicked ?? readable.map((site) => site.id));
      if (box.checked) current.add(id); else current.delete(id);
      state.readPicked = readable.filter((site) => current.has(site.id)).map((site) => site.id);
      paint();
    });
  }
  // 查找站点：过滤词命中名称 / 地址 / 简称，与站点列表面板同一套匹配
  const readQuery = root.querySelector<HTMLInputElement>('[data-read-query]');
  readQuery?.addEventListener('input', () => {
    state.readQuery = readQuery.value;
    paint();
  });
  for (const select of root.querySelectorAll<HTMLSelectElement>('select[data-read-sort]')) {
    select.addEventListener('change', () => {
      state.readSort = (select.value as WindowState['readSort']) || 'default';
      if (state.readSort === 'default') state.readSortDesc = false;
      persistReadSort();
      paint();
    });
  }
  root.querySelector<HTMLElement>('[data-action="toggle-read-sort-dir"]')
    ?.addEventListener('click', () => {
      if (state.readSort === 'default') return;
      state.readSortDesc = !state.readSortDesc;
      persistReadSort();
      paint();
    });
  // 只看待补读：勾上就只剩尚无成功读取记录的站点，补读时不用在一长串列表里翻
  root.querySelector<HTMLInputElement>('[data-read-only-pending]')
    ?.addEventListener('change', (event) => {
      state.readOnlyPending = (event.target as HTMLInputElement).checked;
      paint();
    });
  // 标签筛选：与站点列表同一套 chips，作用域只在一键读取面板内
  for (const chip of root.querySelectorAll<HTMLButtonElement>('[data-read-tag-filter]')) {
    chip.addEventListener('click', () => {
      const value = chip.dataset.readTagFilter ?? '';
      state.readTagFilter = state.readTagFilter === value ? null : value;
      paint();
    });
  }
  root.querySelector<HTMLElement>('[data-action="clear-read-tag-filter"]')
    ?.addEventListener('click', () => { state.readTagFilter = null; paint(); });
}

function wireDraft(): void {
  const tabSelect = root.querySelector<HTMLSelectElement>('[data-tab-id]');
  tabSelect?.addEventListener('change', () => {
    state.draftTabId = Number(tabSelect.value) || null;
  });
  root.querySelector<HTMLElement>('[data-action="read-tab"]')
    ?.addEventListener('click', () => { startReadTabDraft(); });
  root.querySelector<HTMLElement>('[data-action="draft-manual"]')
    ?.addEventListener('click', startManualDraft);
  root.querySelector<HTMLInputElement>('[data-site-icon]')
    ?.addEventListener('change', (event) => {
      const input = event.currentTarget as HTMLInputElement;
      const file = input.files?.[0];
      if (!file || !state.draft) return;
      if (!file.type.startsWith('image/')) {
        setMessage('请选择图片格式的站点图标');
        paint();
        return;
      }
      const reader = new FileReader();
      reader.addEventListener('load', () => {
        if (typeof reader.result !== 'string') return;
        const image = new Image();
        image.addEventListener('load', () => {
          const canvas = document.createElement('canvas');
          canvas.width = 96;
          canvas.height = 96;
          const context = canvas.getContext('2d');
          if (!context) return;
          const scale = Math.min(96 / image.width, 96 / image.height);
          const width = Math.max(1, Math.round(image.width * scale));
          const height = Math.max(1, Math.round(image.height * scale));
          context.clearRect(0, 0, 96, 96);
          context.drawImage(image, (96 - width) / 2, (96 - height) / 2, width, height);
          updateDraft((draft) => draft ? { ...draft, iconDataUrl: canvas.toDataURL('image/webp', 0.82) } : draft);
          paint();
        }, { once: true });
        image.src = reader.result;
      }, { once: true });
      reader.readAsDataURL(file);
    });
  root.querySelector<HTMLElement>('[data-action="clear-site-icon"]')
    ?.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      updateDraft((draft) => draft ? { ...draft, iconDataUrl: null } : draft);
      paint();
    });
  for (const control of root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-draft]')) {
    const field = control.dataset.draft ?? '';
    if (field === 'architecture') {
      control.addEventListener('change', () => {
        updateDraft((draft) => (draft ? changeDraftArchitecture(draft, control.value as ArchitectureId) : draft));
        paint();
      });
      continue;
    }
    control.addEventListener('input', () => {
      const value = control instanceof HTMLInputElement && control.type === 'checkbox' ? control.checked : control.value;
      updateDraft((draft) => (draft ? applyDraftValue(draft, field, value) : draft));
    });
    control.addEventListener('change', () => {
      if (!state.draft) return;
      state.draftErrors = validateDraft(state.draft).errors;
      paint();
    });
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-reveal]')) {
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const key = button.dataset.reveal ?? '';
      state.draftRevealed = state.draftRevealed.includes(key)
        ? state.draftRevealed.filter((item) => item !== key)
        : [...state.draftRevealed, key];
      paint();
    });
  }
  for (const input of root.querySelectorAll<HTMLInputElement>('[data-page-name], [data-page-path]')) {
    input.addEventListener('input', () => {
      const index = Number(input.dataset.pageName != null ? input.dataset.pageName : input.dataset.pagePath);
      const field = input.dataset.pageName != null ? 'name' : 'path';
      if (!Number.isInteger(index)) return;
      updateDraft((draft) => (draft ? {
        ...draft,
        pages: draft.pages.map((page, pageIndex) => (pageIndex === index ? { ...page, [field]: input.value } : page)),
      } : draft));
    });
  }
  for (const box of root.querySelectorAll<HTMLInputElement>('[data-page-selected]')) {
    box.addEventListener('change', () => {
      const index = Number(box.dataset.pageSelected);
      if (!Number.isInteger(index)) return;
      updateDraft((draft) => (draft ? {
        ...draft,
        pages: draft.pages.map((page, pageIndex) => (pageIndex === index ? { ...page, selected: box.checked } : page)),
      } : draft));
      paint();
    });
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-page-remove]')) {
    button.addEventListener('click', () => {
      const index = Number(button.dataset.pageRemove);
      if (!Number.isInteger(index)) return;
      updateDraft((draft) => (draft ? { ...draft, pages: draft.pages.filter((_, pageIndex) => pageIndex !== index) } : draft));
      paint();
    });
  }
  root.querySelector<HTMLElement>('[data-action="page-add-current"]')
    ?.addEventListener('click', () => { void addCurrentPage(); });
  root.querySelector<HTMLElement>('[data-action="page-add-manual"]')
    ?.addEventListener('click', () => {
      updateDraft((draft) => (draft ? { ...draft, pages: [...draft.pages, createManualPage(draft.architecture)] } : draft));
      paint();
    });
  root.querySelector<HTMLElement>('[data-action="draft-save"]')
    ?.addEventListener('click', saveDraft);
  root.querySelector<HTMLElement>('[data-action="draft-qr"]')
    ?.addEventListener('click', generateQr);
  root.querySelector<HTMLElement>('[data-action="draft-fullscreen"]')
    ?.addEventListener('click', () => {
      if (!state.qrText) return;
      void openFullscreenQr({ text: state.qrText, siteName: state.qrSiteName ?? '' });
    });
  root.querySelector<HTMLElement>('[data-action="draft-cancel"]')
    ?.addEventListener('click', () => {
      state.draft = null;
      state.editingSiteId = null;
      state.qrText = null;
      state.draftErrors = {};
      paint();
    });
}

function wireDownloader(): void {
  const view = state.downloader;
  for (const row of root.querySelectorAll<HTMLElement>('[data-server-expand]')) {
    const toggle = () => {
      const id = row.dataset.serverExpand ?? '';
      const server = view.servers.find((item) => item.id === id);
      if (!server) return;
      if (view.form?.id === id) {
        view.form = null;
        paint();
      } else startServerForm(server);
    };
    row.addEventListener('click', (event) => {
      if ((event.target as HTMLElement).closest('button, input, select, label, a')) return;
      toggle();
    });
    row.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if ((event.target as HTMLElement).closest('button, input, select, label, a')) return;
      event.preventDefault();
      toggle();
    });
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-default-server]')) {
    button.addEventListener('click', () => {
      const selected = view.servers.find((server) => server.id === button.dataset.defaultServer);
      if (!selected) return;
      const enable = !selected.isDefault;
      for (const server of view.servers) server.isDefault = enable && server.id === selected.id;
      persistServers();
      paint();
    });
  }
  root.querySelector<HTMLElement>('[data-action="detect"]')
    ?.addEventListener('click', () => { void detectLinks(); });
  root.querySelector<HTMLElement>('[data-action="push"]')
    ?.addEventListener('click', () => { void pushSelected(); });
  root.querySelector<HTMLElement>('[data-action="confirm-float-push"]')
    ?.addEventListener('click', () => {
      const targets = view.servers.filter((server) => view.selectedIds.includes(server.id));
      if (targets.length === 0) {
        setMessage('请至少选择一个目标下载器');
        paint();
        return;
      }
      void executePendingFloatPush(targets, view.pushDirectory);
    });
  root.querySelector<HTMLElement>('[data-action="clear-pending"]')
    ?.addEventListener('click', () => {
      pendingFloatTask = null;
      view.pending = null;
      view.pendingPrompt = null;
      view.pendingCount = undefined;
      paint();
    });
  const floatBox = root.querySelector<HTMLInputElement>('[data-toggle-float]');
  floatBox?.addEventListener('change', () => {
    view.floatButton = floatBox.checked;
    void chrome.storage.local.set({ [FLOAT_KEY]: floatBox.checked });
  });
  root.querySelector<HTMLElement>('[data-action="use-manual"]')
    ?.addEventListener('click', () => {
      const input = root.querySelector<HTMLInputElement>('[data-manual-link]');
      const value = input?.value.trim() ?? '';
      if (!value) {
        view.message = '请先粘贴种子链接';
        paint();
        return;
      }
      view.links = view.links.includes(value) ? view.links : [value, ...view.links];
      view.selectedLink = value;
      view.message = null;
      paint();
    });
  root.querySelector<HTMLElement>('[data-action="add"]')
    ?.addEventListener('click', () => startServerForm());
  root.querySelector<HTMLElement>('[data-action="save"]')
    ?.addEventListener('click', saveServerForm);
  root.querySelector<HTMLElement>('[data-action="cancel"]')
    ?.addEventListener('click', () => { view.form = null; paint(); });
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-select-link]')) {
    button.addEventListener('click', () => {
      view.selectedLink = button.dataset.selectLink ?? null;
      paint();
    });
  }
  for (const box of root.querySelectorAll<HTMLInputElement>('[data-toggle-server]')) {
    box.addEventListener('change', () => {
      const id = box.dataset.toggleServer ?? '';
      view.selectedIds = box.checked
        ? [...new Set([...view.selectedIds, id])]
        : view.selectedIds.filter((selected) => selected !== id);
      if (view.pending && view.selectedIds.length === 1) {
        const picked = view.servers.find((server) => server.id === view.selectedIds[0]);
        if (picked) view.pushDirectory = defaultDownloadDirectory(picked) ?? '';
      }
      paint();
    });
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="edit"]')) {
    button.addEventListener('click', () => {
      const server = view.servers.find((item) => item.id === button.dataset.serverId);
      if (server) startServerForm(server);
    });
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="delete"]')) {
    button.addEventListener('click', () => deleteServer(button.dataset.serverId ?? ''));
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="test"]')) {
    button.addEventListener('click', () => { void testServer(button.dataset.serverId ?? ''); });
  }
  root.querySelector<HTMLElement>('[data-action="add-dir"]')
    ?.addEventListener('click', () => {
      if (view.form) {
        view.form = { ...view.form, directories: [...view.form.directories, { name: '', path: '' }] };
        paint();
      }
    });
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-dir-remove]')) {
    button.addEventListener('click', () => {
      const index = Number(button.dataset.dirRemove);
      if (view.form && Number.isInteger(index)) {
        view.form = { ...view.form, directories: view.form.directories.filter((_, item) => item !== index) };
        paint();
      }
    });
  }
  const dirPick = root.querySelector<HTMLSelectElement>('[data-dir-pick]');
  dirPick?.addEventListener('change', () => { view.pushDirectory = dirPick.value; });
  for (const input of root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-form], [data-dir-name], [data-dir-path]')) {
    input.addEventListener('change', readServerForm);
  }
}

function wireBackup(): void {
  root.querySelector<HTMLElement>('[data-action="export-backup"]')
    ?.addEventListener('click', exportBackup);
  root.querySelector<HTMLInputElement>('[data-backup-file]')
    ?.addEventListener('change', () => {
      const file = root.querySelector<HTMLInputElement>('[data-backup-file]')?.files?.[0];
      if (file) void importBackup(file);
    });
  root.querySelector<HTMLElement>('[data-action="clear-all"]')
    ?.addEventListener('click', clearAll);
}

function wireOpenSite(): void {
  for (const button of root.querySelectorAll<HTMLElement>('[data-action="open-site"]')) {
    button.addEventListener('click', () => {
      const url = button.dataset.url;
      if (!url) return;
      openSite(url);
    });
  }
}

function wire(): void {
  wireMenu();
  wireOpenSite();
  if (state.section === 'sites') {
    if (state.sitesTab === 'list') { wireSitesList(); wireReadAll(); }
    if (state.sitesTab === 'import') wireImport();
    if (state.sitesTab === 'draft') wireDraft();
  }
  if (state.section === 'search') wireSearch();
  if (state.section === 'settings') {
    if (state.settingsTab === 'downloader') wireDownloader();
    root.querySelector<HTMLElement>('[data-action="tmdb-key-save"]')
      ?.addEventListener('click', () => { void saveTmdbKeyFromInput(); });
    root.querySelector<HTMLElement>('[data-action="omdb-key-save"]')
      ?.addEventListener('click', () => { void saveOmdbKeyFromInput(); });
    root.querySelector<HTMLElement>('[data-action="search-perf-save"]')
      ?.addEventListener('click', () => { void saveSearchPerfFromInputs(); });
    root.querySelector<HTMLElement>('[data-action="search-perf-reset"]')
      ?.addEventListener('click', () => { void resetSearchPerf(); });
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="set-theme"]')) {
      button.addEventListener('click', () => {
        const value = button.dataset.theme;
        setTheme(value === 'light' || value === 'dark' ? value : 'system');
      });
    }
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="set-glass"]')) {
      button.addEventListener('click', () => setGlassEnabled(!state.glassEnabled));
    }
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="set-glass-preset"]')) {
      button.addEventListener('click', () => {
        const preset = GLASS_PRESETS.find((item) => item.id === button.dataset.preset);
        if (preset) setGlassConfig(preset.config, true);
      });
    }
    root.querySelector<HTMLButtonElement>('[data-action="reset-glass"]')
      ?.addEventListener('click', () => setGlassConfig(DEFAULT_GLASS_CONFIG, true));
    for (const slider of root.querySelectorAll<HTMLInputElement>('[data-glass-slider]')) {
      const key = slider.dataset.glassSlider as keyof GlassConfig | undefined;
      if (!key) continue;
      slider.addEventListener('input', () => {
        const value = Number(slider.value);
        const next = normalizeGlassConfig({ ...state.glassConfig, [key]: value });
        state.glassConfig = next;
        applyGlassConfig(next);
        const unit = key === 'blur' ? 'px' : '%';
        const label = root.querySelector<HTMLElement>(`[data-glass-value="${key}"]`);
        if (label) label.textContent = `${next[key]}${unit}`;
        const previewText = root.querySelector<HTMLElement>('.glass-preview-card p');
        if (previewText) previewText.textContent = `模糊 ${next.blur}px · 不透明度 ${next.opacity}% · 饱和度 ${next.saturate}%`;
      });
      slider.addEventListener('change', () => {
        setGlassConfig(state.glassConfig, true);
      });
    }
    root.querySelector<HTMLElement>('[data-action="native-test"]')
      ?.addEventListener('click', () => { void runNativeTest(); });
    root.querySelector<HTMLInputElement>('[data-native-url]')
      ?.addEventListener('input', (event) => {
        state.nativeProbeUrl = (event.target as HTMLInputElement).value;
      });
    root.querySelector<HTMLTextAreaElement>('[data-native-cookie]')
      ?.addEventListener('input', (event) => {
        state.nativeProbeCookie = (event.target as HTMLTextAreaElement).value;
      });
    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-log-filter]')) {
      button.addEventListener('click', () => {
        state.appLogFilter = (button.dataset.logFilter as AppLogFilter) || 'all';
        paint();
      });
    }
    root.querySelector<HTMLButtonElement>('[data-action="logs-copy"]')
      ?.addEventListener('click', () => {
        const text = formatAppLogsText(filterAppLogs(state.appLogs, state.appLogFilter));
        if (!text) return;
        void navigator.clipboard?.writeText(text).then(
          () => { setToast('已复制运行日志到剪贴板'); paint(); },
          () => { setMessage('复制失败，请检查剪贴板权限'); paint(); },
        );
      });
    root.querySelector<HTMLButtonElement>('[data-action="logs-clear"]')
      ?.addEventListener('click', () => {
        state.appLogs = [];
        void saveAppLogs([]);
        setToast('已清空运行日志');
        paint();
      });
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action="toggle-nav"]')) {
    button.addEventListener('click', () => { setNavHidden(!state.navHidden); });
  }
  for (const el of root.querySelectorAll<HTMLElement>('[data-action="version-tap"]')) {
    el.addEventListener('click', () => { handleVersionTap(); });
  }
  root.querySelector<HTMLButtonElement>('[data-action="dismiss-update"]')
    ?.addEventListener('click', () => { dismissUpdate(); });
  root.querySelector<HTMLButtonElement>('[data-action="check-update"]')
    ?.addEventListener('click', () => { void checkForUpdates(true); });
  if (state.section === 'backup') wireBackup();
}

window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (state.theme === 'system') applyTheme('system');
});

/** 卡片外链统一在新标签页打开：Safari 扩展页里 target="_blank 不可靠（会在原页面跳转），
 *  左键无修饰键时改走 chrome.tabs.create；修饰键/中键点击仍交给浏览器原生行为 */
document.addEventListener('click', (event: MouseEvent) => {
  if (event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const anchor = (event.target as Element | null)?.closest?.('a[data-ext-link]');
  if (!anchor) return;
  const href = anchor.getAttribute('href');
  if (!href) return;
  event.preventDefault();
  void chrome.tabs.create({ url: href });
});

/** macOS 风格快捷键：⌘K / Ctrl+K 直达聚合搜索框 */
document.addEventListener('keydown', (event: KeyboardEvent) => {
  if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    if (state.section !== 'search') {
      state.section = 'search';
      paint();
    }
    const input = root.querySelector<HTMLInputElement>('[data-search-keyword]');
    input?.focus();
    input?.select();
  }
});

void boot();
