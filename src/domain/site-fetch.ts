/**
 * 站点请求的公共出口：带 Cookie 抓取页面文本。
 *
 * 单独成模块是为了让站点适配层（site-query / gazelle-credentials 等）都能复用同一套
 * 「Cookie + User-Agent + 同站 Referer」逻辑，而不必互相 import 形成环。
 */

import type { StoredSite } from './site-store';
import type { HttpExecutor, HttpResponse } from './downloaders';

/** 带 Cookie 抓取页面文本；extra 可附加 Referer 等请求头（部分站点详情页有来源校验） */
export async function fetchWithCookie(site: StoredSite, url: string, http: HttpExecutor, extra?: Record<string, string>): Promise<HttpResponse> {
  const headers: Record<string, string> = {};
  if (site.cookie) headers.Cookie = site.cookie;
  if (site.userAgent) headers['User-Agent'] = site.userAgent;
  if (extra) Object.assign(headers, extra);
  // 站点 WAF 常校验来源页：补一个同站 Referer（与浏览器站内跳转一致），extra 已带则不覆盖
  if (!headers.Referer) {
    try { headers.Referer = `${new URL(url).origin}/`; } catch { /* 相对 URL 等异常场景不补 */ }
  }
  return http(url, { method: 'GET', credentials: 'include', headers });
}
