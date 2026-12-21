import { torrentTimestamp } from './torrent-fields';
/**
 * TorrentLeech 检索适配层。
 *
 * TL 全站是 Cycle.js SPA：`/torrents/browse/...` 页面只返回空壳
 * `<div id="search-app">`，种子数据全部由前端 XHR 拉 JSON——
 * 端点就是页面路径本身（`/torrents/browse/list/query/<关键词>`，见站点
 * main.*.js 的 SEARCH.url）。HTML 解析在这里必然零结果，必须走 JSON。
 *
 * 响应体（前端 applyResponse 实证）：
 *   { mediaObject, facets, torrentList: [{ fid, name, filename, size(字节),
 *     completed, seeders, leechers, addedTimestamp, uploader, numComments,
 *     imdbID, rating, genres, tags, download_multiplier }], page, perPage, numFound }
 *
 * 本模块只做纯函数（URL 构造 + 响应解析），不发请求。
 */

import { detectSubtitle, extractFacets, type SearchHit } from './site-query';
import { formatSize } from './size';
import { siteOrigin, type StoredSite } from './site-store';

export const TORRENTLEECH_HOSTS = ['torrentleech.org', 'tlgetin.cc', 'tleechreload.org'];

/** 站点是否 TorrentLeech（按地址与 PTD 档案 hosts 判定，镜像域名一并覆盖） */
export function isTorrentleechSite(site: StoredSite): boolean {
  const hosts = new Set<string>();
  try {
    hosts.add(new URL(siteOrigin(site)).hostname.toLowerCase().replace(/^www\./, ''));
  } catch { /* 地址异常时只靠 meta.hosts 判定 */ }
  for (const host of site.meta?.hosts ?? []) hosts.add(host.trim().toLowerCase().replace(/^www\./, ''));
  return [...hosts].some((host) => TORRENTLEECH_HOSTS.some((root) => host === root || host.endsWith(`.${root}`)));
}

/** 检索 URL：关键字拼在路径尾（/torrents/browse/list/query/<kw>），与前端 SEARCH.url 一致 */
export function torrentleechSearchUrl(site: StoredSite, keyword: string): string | null {
  const term = keyword.trim().replace(/(^|\s)-/g, '$1');
  if (!term) return null;
  return `${siteOrigin(site)}/torrents/browse/list/query/${encodeURIComponent(term)}`;
}

/** 响应是否不是预期的检索 JSON（登录态失效被重定向 / 接口调整） */
export function torrentleechPayloadLooksWrong(payload: unknown): boolean {
  if (!payload || typeof payload !== 'object') return true;
  return !Array.isArray((payload as { torrentList?: unknown }).torrentList);
}

interface TorrentleechItem {
  fid?: unknown;
  name?: unknown;
  filename?: unknown;
  size?: unknown;
  completed?: unknown;
  addedTimestamp?: unknown;
  seeders?: unknown;
  leechers?: unknown;
  imdbID?: unknown;
  rating?: unknown;
  genres?: unknown;
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function countOf(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return String(value);
  const digits = textOf(value).replace(/[^\d]/g, '');
  return digits || undefined;
}

/** JSON 响应 → SearchHit 列表；结构不符时返回空数组（由调用方给可读报错） */
export function parseTorrentleechSearch(site: StoredSite, payload: unknown): SearchHit[] {
  const list = (payload as { torrentList?: unknown } | null)?.torrentList;
  if (!Array.isArray(list)) return [];
  const origin = siteOrigin(site);
  const hits: SearchHit[] = [];
  for (const raw of list) {
    const item = (raw ?? {}) as TorrentleechItem;
    const fid = textOf(item.fid);
    const name = textOf(item.name) || textOf(item.filename);
    if (!fid || !name) continue;
    const facets = extractFacets(name);
    const genres = textOf(item.genres);
    hits.push({
      siteId: site.id,
      siteName: site.name,
      title: name,
      link: `${origin}/torrent/${fid}`,
      size: typeof item.size === 'number' && item.size > 0 ? formatSize(item.size) : undefined,
      seeders: countOf(item.seeders),
      leechers: countOf(item.leechers),
      completed: countOf(item.completed),
      publishedAt: torrentTimestamp(item.addedTimestamp),
      imdbId: textOf(item.imdbID).toLowerCase() || undefined,
      imdbRating: typeof item.rating === 'number' && item.rating > 0 ? String(item.rating) : undefined,
      resolution: facets.resolution,
      source: facets.source,
      subtitle: facets.subtitle ?? detectSubtitle(genres),
      subtitleText: genres || undefined,
      group: facets.group,
    });
    if (hits.length >= 30) break;
  }
  return hits;
}
