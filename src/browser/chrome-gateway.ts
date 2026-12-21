import type { CookieLike } from '../domain/cookies';
import type { PageSnapshot } from '../domain/types';
import { collectPageSnapshot } from './page-probe';

export interface ActivePageContext {
  tabId: number;
  url: string;
  origin: string;
  hasPermission: boolean;
}

export function toOriginPattern(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('请在普通 HTTP 或 HTTPS 站点中使用');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('请在普通 HTTP 或 HTTPS 站点中使用');
  }
  return `${url.origin}/*`;
}

/** 同步读取 manifest 声明的 host_permissions（Safari 的 getAll() 可能不含 manifest 权限） */
export function manifestHostPatterns(): string[] {
  try {
    const manifest = chrome.runtime?.getManifest?.() as { host_permissions?: unknown } | undefined;
    return Array.isArray(manifest?.host_permissions) ? (manifest.host_permissions as string[]) : [];
  } catch {
    return [];
  }
}

/** 同步判断 manifest 是否已声明覆盖该 URL 的主机权限（命中时无需再向用户申请） */
export function manifestCoversUrl(url: URL): boolean {
  return manifestHostPatterns().some((pattern) => typeof pattern === 'string' && grantedPatternCoversUrl(pattern, url));
}

/** 合并「运行时已授权」与「manifest 已声明」的主机权限，判断该 URL 是否可读取 Cookie */
export async function hasHostPermission(url: URL): Promise<boolean> {
  let origins: string[] = [];
  try {
    if (typeof chrome.permissions?.getAll === 'function') {
      const granted = await chrome.permissions.getAll();
      origins = granted.origins ?? [];
    }
  } catch {
    // 个别浏览器不暴露 getAll，仅依据 manifest 判断
  }
  return [...origins, ...manifestHostPatterns()]
    .some((pattern) => typeof pattern === 'string' && grantedPatternCoversUrl(pattern, url));
}

function grantedPatternCoversUrl(pattern: string, url: URL): boolean {
  if (pattern === '<all_urls>') return true;
  const match = /^(\*|https?):\/\/([^/]+)\//i.exec(pattern);
  if (!match) return false;
  const scheme = match[1];
  const hostPatternValue = match[2];
  if (!scheme || !hostPatternValue) return false;
  if (scheme !== '*' && `${scheme.toLowerCase()}:` !== url.protocol) return false;

  const hostPattern = hostPatternValue.toLowerCase();
  const targetHost = url.host.toLowerCase();
  if (hostPattern === '*') return true;
  if (hostPattern.startsWith('*.')) {
    const baseHost = hostPattern.slice(2);
    const targetHostname = url.hostname.toLowerCase();
    return targetHostname === baseHost || targetHostname.endsWith(`.${baseHost}`);
  }
  return hostPattern === targetHost;
}

export async function getActivePageContext(): Promise<ActivePageContext> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) throw new Error('未找到当前页面，请重新打开站点后重试');
  toOriginPattern(tab.url);
  const url = new URL(tab.url);
  const hasPermission = await hasHostPermission(url);
  return { tabId: tab.id, url: tab.url, origin: url.origin, hasPermission };
}

async function executeInPage(tabId: number, func: () => unknown, world?: 'MAIN' | 'ISOLATED') {
  const worldOption = world ? { world } : {};
  try {
    return await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, ...worldOption, func });
  } catch {
    // Safari 等不支持 frameIds 参数时，回退为默认（主框架）注入
    return await chrome.scripting.executeScript({ target: { tabId }, ...worldOption, func });
  }
}

export async function readPageSnapshot(tabId: number): Promise<PageSnapshot> {
  const results = await executeInPage(tabId, collectPageSnapshot);
  const snapshot = results[0]?.result as PageSnapshot | undefined;
  if (!snapshot) throw new Error('页面未返回可读取的信息');
  return snapshot;
}

export async function readCookies(url: string, tabId?: number): Promise<CookieLike[]> {
  const selectedTabId = tabId;
  let stores: chrome.cookies.CookieStore[] = [];
  if (selectedTabId !== undefined && typeof chrome.cookies.getAllCookieStores === 'function') {
    try {
      stores = await chrome.cookies.getAllCookieStores();
    } catch {
      // Safari 无多 Cookie 存储（容器）概念，退化为默认存储读取
      stores = [];
    }
  }
  const storeId = selectedTabId === undefined
    ? undefined
    : stores.find((store) => store.tabIds.includes(selectedTabId))?.id;
  const hostname = new URL(url).hostname;
  let partitionKey: chrome.cookies.CookiePartitionKey | undefined;
  if (selectedTabId !== undefined && typeof chrome.cookies.getPartitionKey === 'function') {
    try {
      partitionKey = (await chrome.cookies.getPartitionKey({ tabId: selectedTabId, frameId: 0 })).partitionKey;
    } catch {
      // Ordinary cookies remain readable if Chrome cannot resolve a partition key.
    }
  }
  const queryDetails: chrome.cookies.GetAllDetails[] = [
    storeId ? { url, storeId } : { url },
    storeId ? { domain: hostname, storeId } : { domain: hostname },
  ];
  if (partitionKey) {
    queryDetails.push(
      storeId ? { url, storeId, partitionKey } : { url, partitionKey },
      storeId ? { domain: hostname, storeId, partitionKey } : { domain: hostname, partitionKey },
    );
  }
  // Some Chromium builds return only the document-visible subset for URL and
  // domain queries. Reading the granted store as a final source recovers
  // HttpOnly authentication/challenge cookies; host permissions still limit
  // what the extension can see, and formatCookieHeader filters by URL below.
  queryDetails.push(storeId ? { storeId } : {});
  if (partitionKey) {
    queryDetails.push(storeId ? { storeId, partitionKey } : { partitionKey });
  }
  const cookieQueries = await Promise.allSettled(queryDetails.map((details) => chrome.cookies.getAll(details)));
  const fulfilledQueries = cookieQueries
    .filter((result): result is PromiseFulfilledResult<chrome.cookies.Cookie[]> =>
      result.status === 'fulfilled' && Array.isArray(result.value));
  if (fulfilledQueries.length === 0) throw new Error('Chrome Cookie API unavailable');

  const uniqueCookies = new Map<string, chrome.cookies.Cookie>();
  for (const result of fulfilledQueries) {
    for (const cookie of result.value) {
      const partition = cookie.partitionKey
        ? `${cookie.partitionKey.topLevelSite ?? ''}\u0000${cookie.partitionKey.hasCrossSiteAncestor ?? ''}`
        : '';
      const key = `${cookie.name}\u0000${cookie.domain}\u0000${cookie.path}\u0000${partition}`;
      if (!uniqueCookies.has(key)) uniqueCookies.set(key, cookie);
    }
  }
  return [...uniqueCookies.values()].map((cookie) => ({
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain,
    path: cookie.path,
    secure: cookie.secure,
  }));
}
