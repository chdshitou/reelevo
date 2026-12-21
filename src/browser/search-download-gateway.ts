import { siteOrigin, type StoredSite } from '../domain/site-store';
import type { SearchHit } from '../domain/site-query';
import type { HttpExecutor, TorrentPayload } from '../domain/downloaders';
import { base64ToBytes } from '../domain/downloaders';
import { searchDownloadLinks, validateTorrentBytes } from '../domain/search-download';
import { fetchWithCookie } from '../domain/site-fetch';
import { nativeMessagingSupported, sendNativeMessage } from './native-gateway';
import { isSafariBrowser } from './runtime-env';
import { mTeamApiOrigin } from '../domain/site-adapters';
import { piggoApiPost } from '../domain/piggo-api';
import { hdareaApiRequest, hdareaApiUrl, hdaAreaPayloadData } from '../domain/hdarea-api';
import { isHDAreaSite } from '../domain/site-adapters';

function trustedMTeamDownload(url: URL, site: StoredSite): boolean {
  return url.protocol === 'https:' && !url.username && !url.password && !url.port
    && (url.origin === mTeamApiOrigin(site) || url.hostname === 'halomt.com' || url.hostname.endsWith('.halomt.com'));
}

async function mTeamDownloadUrl(site: StoredSite, link: URL, http: HttpExecutor): Promise<string> {
  const id = link.pathname.match(/^\/detail\/(\d+)\/?$/)?.[1] ?? link.searchParams.get('id');
  if (!id || !/^\d+$/.test(id)) throw new Error('无法识别 MT 种子编号，请重新搜索后下载');
  if (!site.token?.trim()) throw new Error('MT 下载需要 API Key，请在站点编辑中填写「Token / API Key」');
  const boundary = `PocketEvo${crypto.randomUUID().replace(/-/g, '')}`;
  const response = await http(`${mTeamApiOrigin(site)}/api/torrent/genDlToken`, {
    method: 'POST', credentials: 'omit',
    headers: { Accept: 'application/json', 'x-api-key': site.token.trim(), Origin: link.origin, 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    body: `--${boundary}\r\nContent-Disposition: form-data; name="id"\r\n\r\n${id}\r\n--${boundary}--\r\n`,
  });
  if (!response.ok) throw new Error(`MT 生成下载链接失败（HTTP ${response.status}），请检查 API Key 与站点访问状态`);
  let payload: { code?: unknown; message?: unknown; data?: unknown };
  try { payload = JSON.parse(response.text); } catch { throw new Error('MT 下载接口未返回 JSON，请检查站点访问状态'); }
  if (!payload || payload.message !== 'SUCCESS' || (payload.code != null && String(payload.code) !== '0') || typeof payload.data !== 'string') {
    throw new Error('MT 下载接口未成功生成链接，请检查 API Key 权限与种子是否可下载');
  }
  let url: URL;
  try { url = new URL(payload.data, mTeamApiOrigin(site)); } catch { throw new Error('MT 返回了无效下载地址，已停止下载'); }
  if (!trustedMTeamDownload(url, site)) throw new Error('MT 返回了非可信下载地址，已停止下载');
  return url.href;
}

function isPiggo(site: StoredSite): boolean {
  try { return site.architecture === 'piggo' && /(?:^|\.)piggo\.me$/i.test(new URL(site.address).hostname); }
  catch { return false; }
}

function findHDAreaDownloadUrl(value: unknown, depth = 0): string | null {
  if (depth > 6 || value == null) return null;
  if (typeof value === 'string') {
    const candidate = value.trim();
    return /^https:\/\//i.test(candidate) || candidate.startsWith('/') ? candidate : null;
  }
  if (typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (const item of value) { const found = findHDAreaDownloadUrl(item, depth + 1); if (found) return found; }
    return null;
  }
  const row = value as Record<string, unknown>;
  for (const key of ['download_url', 'downloadUrl', 'download_link', 'downloadLink', 'url', 'link', 'download']) {
    const found = row[key];
    if (typeof found === 'string' && (/^https:\/\//i.test(found.trim()) || found.trim().startsWith('/'))) return found.trim();
  }
  for (const nested of Object.values(row)) { const found = findHDAreaDownloadUrl(nested, depth + 1); if (found) return found; }
  return null;
}

async function hdaAreaDownloadUrl(site: StoredSite, detail: URL, http: HttpExecutor): Promise<string> {
  const id = detail.searchParams.get('id') ?? detail.pathname.match(/\/(?:torrent|torrents|detail)\/(\d+)/i)?.[1];
  if (!id || !/^\d+$/.test(id)) throw new Error('无法从 HDArea 详情地址识别种子编号，请重新搜索后下载');
  const { payload } = await hdareaApiRequest(site, hdareaApiUrl(site, 'torrents/genDlToken'), http, 'POST', { id });
  const candidate = findHDAreaDownloadUrl(hdaAreaPayloadData(payload));
  if (!candidate) throw new Error('HDArea 已响应下载凭证请求，但未识别到下载 URL；请确认令牌包含 download 权限');
  let url: URL;
  try { url = new URL(candidate, site.address); } catch { throw new Error('HDArea 返回了无效下载地址'); }
  if (url.protocol !== 'https:' || url.origin !== new URL(site.address).origin || url.username || url.password) {
    throw new Error('HDArea 返回了非可信下载地址，已停止下载');
  }
  return url.href;
}

function findPiggoDownloadLink(value: unknown, depth = 0): string | null {
  if (depth > 5 || value == null) return null;
  if (typeof value === 'string') return /^https?:\/\//i.test(value) || value.startsWith('/') ? value : null;
  if (Array.isArray(value)) {
    for (const item of value) { const link = findPiggoDownloadLink(item, depth + 1); if (link) return link; }
    return null;
  }
  if (typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  for (const key of ['download_url', 'downloadUrl', 'download_link', 'downloadLink', 'url', 'link', 'href']) {
    const found = row[key];
    if (typeof found === 'string' && found.trim()) return found.trim();
  }
  for (const nested of Object.values(row)) { const link = findPiggoDownloadLink(nested, depth + 1); if (link) return link; }
  return null;
}

async function piggoDownloadUrl(site: StoredSite, detail: URL, http: HttpExecutor): Promise<string> {
  const id = detail.pathname.match(/^\/(?:detail|torrents)\/([A-Za-z0-9_-]+)\/?$/)?.[1]
    ?? detail.searchParams.get('id');
  if (!id) throw new Error('无法从猪猪详情地址识别种子编号，请重新搜索后下载');
  const result = await piggoApiPost(site, `torrents/${encodeURIComponent(id)}/download-link`, {}, http);
  const link = findPiggoDownloadLink(result.data);
  if (!link) throw new Error('猪猪下载接口成功返回，但未识别到下载地址');
  let url: URL;
  try { url = new URL(link, site.address); } catch { throw new Error('猪猪返回了无效下载地址'); }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('猪猪返回了不安全的下载地址，已停止下载');
  return url.href;
}

export async function grabSearchTorrent(site: StoredSite, hit: SearchHit, http: HttpExecutor, timeoutSec: number): Promise<TorrentPayload> {
  if (new URL(hit.link).origin !== new URL(siteOrigin(site)).origin) throw new Error('资源详情地址与站点不同源');
  const detail = new URL(hit.link);
  const isMTeam = /(?:^|\.)m-team\.(?:cc|io)$/.test(detail.hostname);
  const piggo = isPiggo(site);
  const hdarea = isHDAreaSite(site);
  let downloadUrl = isMTeam ? await mTeamDownloadUrl(site, detail, http)
    : piggo ? await piggoDownloadUrl(site, detail, http)
      : hdarea ? await hdaAreaDownloadUrl(site, detail, http) : hit.downloadUrl;
  if (!downloadUrl) {
    const response = await fetchWithCookie(site, hit.link, http);
    if (!response.ok) throw new Error(`读取资源详情失败（HTTP ${response.status}）`);
    const links = searchDownloadLinks(response.text, hit.link);
    if (links.length !== 1) throw new Error(links.length
      ? '该结果包含多个种子版本，请打开资源详情页选择具体版本后推送'
      : '未找到该资源的下载链接，请打开资源详情页确认登录状态，或提供该页样本');
    downloadUrl = links[0]!;
  }
  let url = new URL(downloadUrl, hit.link);
  if ((isMTeam ? !trustedMTeamDownload(url, site) : piggo ? url.protocol !== 'https:' : url.origin !== detail.origin) || !/^https?:$/.test(url.protocol) || url.username || url.password) {
    throw new Error('种子下载地址与站点不同源，已停止发送登录凭据');
  }
  let base64 = '';
  const started = Date.now();
  for (let redirectCount = 0; redirectCount <= 3; redirectCount += 1) {
    const remaining = timeoutSec - (Date.now() - started) / 1000;
    if (remaining <= 0) throw new Error('抓取种子超时，请稍后重试');
    let redirectUrl: string | null = null;
    if (isSafariBrowser(navigator.userAgent) && nativeMessagingSupported()) {
      const headers: Record<string, string> = { Referer: hit.link };
      if (site.cookie && !isMTeam && !piggo && !hdarea) headers.Cookie = site.cookie;
      if (site.userAgent && !piggo && !hdarea) headers['User-Agent'] = site.userAgent;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const result = await Promise.race([
        sendNativeMessage<{ ok?: boolean; base64?: string; status?: number; redirectUrl?: string }>({
          action: 'fetch-torrent', url: url.href, headers, timeout: remaining,
        }),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('抓取种子超时，请稍后重试')), (remaining + 5) * 1000); }),
      ]).finally(() => clearTimeout(timer));
      if (result?.status && result.status >= 300 && result.status < 400 && result.redirectUrl) redirectUrl = result.redirectUrl;
      else {
        if (!result?.ok || !result.base64) throw new Error(`抓取种子失败（HTTP ${result?.status ?? '未知'}），请检查站点登录状态`);
        base64 = result.base64;
      }
    } else {
      const response = await fetch(url.href, { credentials: isMTeam || piggo || hdarea ? 'omit' : 'include', redirect: isMTeam || piggo || hdarea ? 'manual' : 'error', signal: AbortSignal.timeout(Math.ceil(remaining * 1000)) });
      if (response.status >= 300 && response.status < 400) redirectUrl = response.headers.get('Location');
      if (!redirectUrl) {
        if (response.type === 'opaqueredirect') throw new Error('浏览器隐藏了下载跳转地址，请使用 Safari 原生下载通道或打开站点详情页下载');
        if (!response.ok) throw new Error(`抓取种子失败（HTTP ${response.status}）`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        validateTorrentBytes(bytes);
        let binary = '';
        for (const byte of bytes) binary += String.fromCharCode(byte);
        base64 = btoa(binary);
      }
    }
    if (!redirectUrl) break;
    const next = new URL(redirectUrl, url);
    if (!(isMTeam ? trustedMTeamDownload(next, site) : hdarea ? next.origin === new URL(site.address).origin && next.protocol === 'https:' && !next.username && !next.password : piggo && next.protocol === 'https:' && !next.username && !next.password)) throw new Error('下载跳转到非可信地址，已停止发送登录凭据');
    if (redirectCount === 3) throw new Error('种子下载跳转次数过多，请稍后重试');
    url = next;
  }
  validateTorrentBytes(base64ToBytes(base64));
  return { base64, filename: `${hit.title.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 150)}.torrent` };
}
