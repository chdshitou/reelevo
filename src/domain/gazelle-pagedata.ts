import { torrentCompleted, torrentTimeField } from './torrent-fields';
/**
 * PTP 新版搜索结果解析。
 *
 * PTP 的 torrents.php 不再输出结果表格：`#torrents-movie-view` 是个空壳，
 * 全部结果以 `var PageData = { "Movies": [ ... ] }` 内嵌在页面里，由前端 JS 渲染。
 * 直接 fetch 拿到的是未渲染的 HTML，按 `a[href*='torrents.php?id=']` 找行一条都匹配不到
 * ——这正是「站点明明有资源却搜不到」的原因。这里改成解析这段 JSON，
 * 而且字段比表格全得多：海报、IMDb 评分/票数、年份都能直接拿到，不必再抓详情页。
 *
 * 只做纯解析，不发请求。
 */

export interface PtpTorrent {
  torrentId: string;
  groupId: string;
  /** 发布名，如 Party.Girl.1995.BluRay.480p.AAC.x264 */
  releaseName: string;
  /** 画质描述原文，如 x264 / MKV / Blu-ray / 480p / 4K Restoration / With Commentary */
  quality: string;
  /** 相对地址 torrents.php?id=<组>&torrentid=<种子> */
  href: string;
  size?: string;
  seeders?: string;
  leechers?: string;
  snatched?: string;
  publishedAt?: string;
}

export interface PtpMovie {
  groupId: string;
  title: string;
  year?: string;
  cover?: string;
  imdbId?: string;
  imdbRating?: string;
  imdbVotes?: string;
  torrents: PtpTorrent[];
}

export interface PtpPageData {
  movies: PtpMovie[];
  authKey?: string;
  torrentPass?: string;
}

const PAGE_DATA_RE = /var\s+PageData\s*=\s*\{/;

/** 页面里是否带 PTP 的 PageData（内容判定，镜像域名同样命中） */
export function hasPtpPageData(html: string): boolean {
  return PAGE_DATA_RE.test(html);
}

/**
 * 括号配对扫描取完整 JSON 对象。内容里大量出现 `}`、引号与转义，
 * 非贪婪正则会在第一处 `};` 前被截断，必须逐字符配对。
 */
function sliceJsonObject(text: string, from: number): string | null {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = from; i < text.length; i += 1) {
    const ch = text[i]!;
    if (escaped) { escaped = false; continue; }
    if (ch === '\\') { escaped = true; continue; }
    if (inString) { if (ch === '"') inString = false; continue; }
    if (ch === '"') { inString = true; continue; }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(from, i + 1);
    }
  }
  return null;
}

function text(value: unknown): string | undefined {
  if (typeof value === 'string') { const trimmed = value.trim(); return trimmed || undefined; }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return undefined;
}

/** 种子格是 HTML 片段：`<a href="torrents.php?id=..&torrentid=.." title='发布名'>画质描述</a>` */
function parseTorrentCell(html: string): { href?: string; releaseName?: string; quality: string } {
  if (!html) return { quality: '' };
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const anchor = doc.querySelector('a[href]');
  const releaseName = (anchor?.getAttribute('title') ?? '').trim();
  const quality = (anchor?.textContent ?? doc.body?.textContent ?? '').replace(/\s+/g, ' ').trim();
  return { href: anchor?.getAttribute('href') ?? undefined, releaseName: releaseName || undefined, quality };
}

/**
 * 影片下的种子列表。分组视图是 `GroupingQualities: [{ Torrents: [...] }]`，
 * `grouping=0`（我们的搜索参数）时可能是平铺的种子数组，两种都兼容。
 */
function movieTorrents(movie: Record<string, unknown>, groupId: string): PtpTorrent[] {
  const buckets = Array.isArray(movie.GroupingQualities) ? movie.GroupingQualities : [];
  const out: PtpTorrent[] = [];
  for (const bucket of buckets) {
    if (!bucket || typeof bucket !== 'object') continue;
    const entry = bucket as Record<string, unknown>;
    // 分组项带 Torrents 数组；平铺时这一项自己就是种子
    const list = Array.isArray(entry.Torrents) ? entry.Torrents : [entry];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const torrent = item as Record<string, unknown>;
      const torrentId = text(torrent.TorrentId);
      if (!torrentId) continue;
      const cell = parseTorrentCell(text(torrent.Title) ?? '');
      out.push({
        torrentId,
        groupId,
        releaseName: cell.releaseName ?? text(torrent.ReleaseName) ?? '',
        quality: cell.quality,
        href: cell.href ?? `torrents.php?id=${groupId}&torrentid=${torrentId}`,
        size: text(torrent.Size),
        seeders: text(torrent.Seeders),
        leechers: text(torrent.Leechers),
        snatched: torrentCompleted(torrent.Snatched),
        publishedAt: torrentTimeField(torrent.Time ?? torrent.UploadTime),
      });
    }
  }
  return out;
}

function normalize(raw: unknown): PtpPageData | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const movies: PtpMovie[] = [];
  for (const item of Array.isArray(data.Movies) ? data.Movies : []) {
    if (!item || typeof item !== 'object') continue;
    const movie = item as Record<string, unknown>;
    const groupId = text(movie.GroupId) ?? '';
    const torrents = movieTorrents(movie, groupId);
    if (!torrents.length) continue;
    movies.push({
      groupId,
      title: text(movie.Title) ?? '',
      year: text(movie.Year),
      cover: text(movie.Cover),
      imdbId: text(movie.ImdbId),
      imdbRating: text(movie.ImdbRating),
      imdbVotes: text(movie.ImdbVoteCount),
      torrents,
    });
  }
  if (!movies.length) return null;
  return { movies, authKey: text(data.AuthKey), torrentPass: text(data.TorrentPass) };
}

/** 解析 PTP 的 PageData；没有 Movies（空结果 / 非 PTP 页面）时返回 null */
export function extractPtpPageData(html: string): PtpPageData | null {
  const hit = PAGE_DATA_RE.exec(html);
  if (!hit) return null;
  const start = hit.index + hit[0].length - 1;
  const json = sliceJsonObject(html, start);
  if (!json) return null;
  try {
    return normalize(JSON.parse(json));
  } catch {
    return null;
  }
}
