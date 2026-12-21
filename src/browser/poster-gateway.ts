/** 海报网关：豆瓣等图床对不带 Referer 的图片请求返回 418，扩展页面里的 <img> 直载又拿不到
 *  Referer（Safari 扩展页甚至可能一个都不发），所以海报统一在这里取：
 *   1) 页面内 fetch，用 `referrer` 初始化项显式带上来源（Referer 是 fetch 禁用头，只能这样设），
 *      命中 host_permissions 时不受页面 CORS 限制，拿到 blob 转 object URL；
 *   2) 页面 fetch 被拦时走 background 代理（同样是带 referrer 的 fetch），回 data URL。
 *  两条路都可能被浏览器忽略 referrer，但豆瓣只要求 Referer 非空，扩展页自身来源也能过。
 *  会话内按原地址缓存，同一张海报只取一次。 */

import { nativeMessagingSupported, sendNativeMessage } from './native-gateway';
import { isSafariBrowser } from './runtime-env';

const DOUBAN_REFERRER = 'https://movie.douban.com/';

const cache = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();
const failed = new Map<string, number>();
const waiting: Array<() => void> = [];
let active = 0;

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs);
    })]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function loadImage(url: string): Promise<string | null> {
  if (active >= 6) await new Promise<void>((resolve) => waiting.push(resolve));
  else active += 1;
  try {
    if (typeof navigator !== 'undefined' && isSafariBrowser(navigator.userAgent) && nativeMessagingSupported()) {
      try {
        const result = await withTimeout(
          sendNativeMessage<{ ok?: boolean; dataUrl?: string }>({ action: 'fetch-image', url, timeout: 10 }), 12000,
        );
        if (result?.ok && result.dataUrl?.startsWith('data:image/')) return result.dataUrl;
      } catch { /* 原生通道不可用时继续浏览器请求 */ }
    }
    return await fetchInPage(url) ?? await fetchViaBackground(url);
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active -= 1;
  }
}

/** 取可直接喂给 <img> 的海报地址（object URL 或 data URL）；失败返回 null */
export async function fetchPosterSrc(url: string): Promise<string | null> {
  const trimmed = (url ?? '').trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  const hit = cache.get(trimmed);
  if (hit) return hit;
  if ((failed.get(trimmed) ?? 0) > Date.now()) return null;
  const existing = pending.get(trimmed);
  if (existing) return existing;
  const task = loadImage(trimmed).then((src) => {
    if (src) cache.set(trimmed, src);
    else failed.set(trimmed, Date.now() + 20000);
    if (cache.size > 500) cache.delete(cache.keys().next().value!);
    if (failed.size > 500) failed.delete(failed.keys().next().value!);
    return src;
  }).finally(() => pending.delete(trimmed));
  pending.set(trimmed, task);
  return task;
}

/** 页面内取图：显式带 Referer，避开图床 418；object URL 生命周期跟随本页面 */
async function fetchInPage(url: string): Promise<string | null> {
  if (typeof fetch !== 'function' || typeof URL.createObjectURL !== 'function') return null;
  try {
    const response = await fetch(url, { credentials: 'omit', referrer: DOUBAN_REFERRER, signal: AbortSignal.timeout(10000) });
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.type.startsWith('image/') || blob.size > 5_000_000) return null;
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

/** background 代理取图：页面 fetch 被 CORS 拦下时兜底，回传 data URL */
async function fetchViaBackground(url: string): Promise<string | null> {
  try {
    const response = await withTimeout(chrome.runtime.sendMessage({ type: 'pocket-evo-poster', url }), 12000) as {
      ok?: boolean;
      dataUrl?: string;
      error?: string;
    } | undefined;
    const dataUrl = response?.ok && typeof response.dataUrl === 'string' && response.dataUrl.startsWith('data:image')
      ? response.dataUrl
      : null;
    return dataUrl;
  } catch {
    return null;
  }
}
