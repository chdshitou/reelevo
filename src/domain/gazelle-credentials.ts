/**
 * Gazelle 下载凭据（authkey / torrent_pass）的获取与缓存。
 *
 * 关键点：这两个值不需要用户填写。Gazelle 的 `ajax.php?action=index`（GGn 用 `quick_user`）
 * 会把它直接返回给已登录用户，扩展借浏览器会话即可拿到，再拼出结构化下载直链：
 *   torrents.php?action=download&id=<torrentId>&authkey=..&torrent_pass=..
 * 这样下载不必依赖「先在标签页打开站点」再由 content script 抓页面。
 *
 * 缓存只存在于内存（模块级 Map，随扩展页面生命周期），不写入 storage，
 * 避免凭据被带进备份文件。TTL 与 Jackett 同取 55 分钟。
 */

import { fetchWithCookie } from './site-fetch';
import {
  gazelleCredentialUrl,
  gazelleDownloadUrl,
  parseGazelleInfo,
  type GazelleIdentity,
} from './gazelle-json';
import type { StoredSite } from './site-store';
import type { HttpExecutor } from './downloaders';

const CREDENTIAL_TTL_MS = 55 * 60 * 1000;

interface CachedCredentials extends GazelleIdentity {
  at: number;
}

const cache = new Map<string, CachedCredentials>();

/** 取站点下载凭据：先缓存，未命中则请求 action=index / quick_user */
export async function getGazelleCredentials(site: StoredSite, http: HttpExecutor): Promise<GazelleIdentity | null> {
  const cached = cache.get(site.id);
  if (cached && Date.now() - cached.at < CREDENTIAL_TTL_MS) return cached;
  const url = gazelleCredentialUrl(site);
  if (!url) return null;
  try {
    const response = await fetchWithCookie(site, url, http);
    if (!response.ok) return null;
    const identity = parseGazelleInfo(JSON.parse(response.text) as unknown);
    if (!identity) return null;
    cache.set(site.id, { ...identity, at: Date.now() });
    return identity;
  } catch {
    return null;
  }
}

/** 凭据失效（如下载返回 403/登录页）时清缓存，下次重新获取 */
export function invalidateGazelleCredentials(siteId: string): void {
  cache.delete(siteId);
}

/** 结构化下载直链；拿不到凭据返回 null，调用方回退到页面抓取 */
export async function gazelleTorrentLink(site: StoredSite, torrentId: string | number, http: HttpExecutor): Promise<string | null> {
  const identity = await getGazelleCredentials(site, http);
  if (!identity) return null;
  return gazelleDownloadUrl(site, torrentId, identity.authkey, identity.passkey);
}
