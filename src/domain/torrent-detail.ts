/**
 * 种子详情页解析领域层：从站点详情页 HTML 提取影片元信息
 * （海报 / IMDb 编号与评分 / 豆瓣编号与评分 / 中文译名 / 年份 / 类别 / 简介），
 * 并从资源发布标题识别剧集季集信息。
 *
 * 纯函数、不发请求；解析规则按主流模板启发式：
 *  - NexusPHP（CHDBits 等）：简介区 `◎译名/年代/类别/简介` 字段块 + 简介内海报大图；
 *  - Gazelle（PTP 等）：`.sidebar-cover-image` 海报 + `#imdb-title-link` 与评分表；
 *  - 通用兜底：`meta[property="og:image"]`、页面内 imdb/douban 链接。
 */

import { siteOrigin, type StoredSite } from './site-store';
import { formatSize } from './size';

/** 严格体积样式：必须带 K/M/G/T 单位，避免命中标题里的 "10bit"（10b）之类 */
const STRICT_SIZE_RE = /[\d.,]+\s*[KMGT]i?B\b/i;

/** 站点详情页提取的影片信息（尚未做豆瓣 / TMDB 兜底） */
export interface TorrentDetail {
  posterUrl?: string;
  imdbId?: string;
  imdbRating?: string;
  imdbVotes?: string;
  doubanId?: string;
  doubanRating?: string;
  doubanVotes?: string;
  /** 网站中文译名（NexusPHP ◎译名 的第一段中文名） */
  titleZh?: string;
  year?: string;
  /** 网站原始类别（斜杠分隔，如 剧情/喜剧/动作） */
  genres?: string;
  /** 网站原始简介 */
  overview?: string;
  /** 站点详情页解析到的资源体积 / 做种 / 下载（搜索页缺失时兜底写回卡片） */
  size?: string;
  seeders?: string;
  leechers?: string;
}

/** Piggo `/v1/api/torrents/{id}` JSON detail parser; tolerates common flat/nested field names. */
export function parsePiggoTorrentDetail(payload: unknown): TorrentDetail {
  const root = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
  const data = root.data && typeof root.data === 'object' && !Array.isArray(root.data)
    ? root.data as Record<string, unknown> : root;
  const scopes: Record<string, unknown>[] = [data];
  for (const key of ['torrent', 'movie', 'media', 'metadata']) {
    const value = data[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) scopes.push(value as Record<string, unknown>);
  }
  const read = (keys: string[]): unknown => {
    for (const scope of scopes) for (const key of keys) if (scope[key] != null) return scope[key];
    return undefined;
  };
  const text = (keys: string[]): string | undefined => {
    const value = read(keys);
    return typeof value === 'string' && value.trim() ? value.trim()
      : typeof value === 'number' && Number.isFinite(value) ? String(value) : undefined;
  };
  const sizeValue = read(['size', 'total_size', 'file_size', 'size_bytes']);
  const size = typeof sizeValue === 'number' && sizeValue > 0 ? formatSize(sizeValue)
    : typeof sizeValue === 'string' && sizeValue.trim() ? sizeValue.trim() : undefined;
  const genresValue = read(['genres', 'genre', 'categories', 'category']);
  const genres = Array.isArray(genresValue)
    ? genresValue.map((value) => typeof value === 'string' ? value : value && typeof value === 'object' ? String((value as Record<string, unknown>).name ?? '') : '').filter(Boolean).join('/')
    : typeof genresValue === 'string' ? genresValue : undefined;
  return {
    posterUrl: text(['poster_url', 'posterUrl', 'poster', 'cover_url', 'cover']),
    imdbId: text(['imdb_id', 'imdbId', 'imdb']),
    imdbRating: text(['imdb_rating', 'imdbRating']),
    imdbVotes: text(['imdb_votes', 'imdbVotes']),
    doubanId: text(['douban_id', 'doubanId']),
    doubanRating: text(['douban_rating', 'doubanRating']),
    doubanVotes: text(['douban_votes', 'doubanVotes']),
    titleZh: text(['title_zh', 'titleZh', 'name_zh', 'nameZh', 'translated_title']),
    year: text(['year', 'release_year', 'releaseYear']),
    genres,
    overview: text(['overview', 'description', 'intro', 'summary']),
    size,
    seeders: text(['seeders', 'seeder_count', 'seeding_count']),
    leechers: text(['leechers', 'leecher_count', 'leeching_count']),
  };
}

/** 从资源发布标题识别出的剧集元信息 */
export interface TitleMeta {
  year?: string;
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
  /** 整季 / 多集打包的总集数 */
  episodeCount?: number;
  /** 是否为整季或多集打包资源 */
  seasonPack: boolean;
}

const CJK_RE = /[\u4e00-\u9fff]/;

/** 是否含中文字符 */
export function hasChinese(text: string | undefined): boolean {
  return !!text && CJK_RE.test(text);
}

const CN_DIGITS = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

/** 数字转中文数字（1-99），超出范围回退阿拉伯数字，用于「第二季」 */
export function cnNumber(value: number): string {
  if (!Number.isFinite(value) || value < 1) return String(value);
  if (value >= 100) return String(value);
  if (value < 10) return CN_DIGITS[value]!;
  if (value === 10) return '十';
  if (value < 20) return `十${CN_DIGITS[value - 10]!}`;
  const tens = Math.floor(value / 10);
  const ones = value % 10;
  return `${CN_DIGITS[tens]!}十${ones ? CN_DIGITS[ones]! : ''}`;
}

/** 中文数字转阿拉伯数字（支持 一 ~ 九十九） */
export function cnNumberToInt(text: string): number | undefined {
  const map: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (/^\d+$/.test(text)) return Number(text);
  if (text === '十') return 10;
  const tenIdx = text.indexOf('十');
  if (tenIdx >= 0) {
    const tensPart = text.slice(0, tenIdx);
    const onesPart = text.slice(tenIdx + 1);
    const tens = tensPart ? map[tensPart] : 1;
    const ones = onesPart ? map[onesPart] : 0;
    if (tens == null || ones == null) return undefined;
    return tens * 10 + ones;
  }
  return text.split('').reduce((sum, char) => {
    const digit = map[char];
    return digit == null ? sum : sum * 10 + digit;
  }, 0) || undefined;
}

/** 去掉中文片名里的地区标注（(台)/(港) 等）与首尾空白 */
export function cleanChineseTitle(text: string | undefined): string {
  if (!text) return '';
  return text
    .replace(/[（(]\s*(?:台|港|陆|陸|美|日|韩|英|港版|台版)\s*[）)]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 去掉片名里的季/部后缀（豆瓣、TMDB 片名常带「第二季」，需归一后重新拼装） */
export function stripSeasonSuffix(text: string): string {
  return text
    .replace(/[\s,，]*第\s*[0-9一二三四五六七八九十]{1,3}\s*季\s*$/u, '')
    .replace(/[\s,]*Season\s*\d{1,3}$/i, '')
    .replace(/[\s,，]*第\s*[0-9一二三四五六七八九十]{1,3}\s*[部季]\s*$/u, '')
    .trim();
}

/** 斜杠分段的译名里挑第一段中文名；无中文段时返回空 */
export function firstChineseSegment(text: string | undefined): string {
  if (!text) return '';
  for (const segment of text.split(/\s*[/｜|]\s*/)) {
    const cleaned = cleanChineseTitle(segment);
    if (hasChinese(cleaned)) return cleaned;
  }
  return '';
}

function absoluteUrl(href: string, origin: string): string {
  try { return new URL(href, origin).toString(); } catch { return href; }
}

function fieldText(text: string, label: string): string | undefined {
  const pattern = new RegExp(`◎\\s*${label}\\s*([^\\n◎]*)`);
  const match = text.match(pattern);
  const value = match?.[1]?.trim();
  return value ? value.replace(/\s+/g, ' ').trim() : undefined;
}

/** 简介类多行字段：取值到下一个 ◎ 字段、引用块或代码块为止。
 *  标记后只跳过空白（不吞内容）：jsdom 的 textContent 不会把 <br> 还原成换行，
 *  标记与内容可能挤在同一行，此时也要能取到正文。 */
function blockText(text: string, label: string): string | undefined {
  const pattern = new RegExp(`◎\\s*${label}[ \\t\\u3000]*\\n?([\\s\\S]*?)(?=\\n\\s*◎|◎|\\n\\s*引用|\\[code\\]|$)`);
  const match = text.match(pattern);
  const value = (match?.[1] ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !/^引用$/.test(line))
    .join('\n')
    .trim();
  return value || undefined;
}

/** 简介区节点：CHDBits 用 #kdescr，主流 NexusPHP 用 td.rowfollow */
function descrTextOf(doc: Document): string {
  const node = doc.querySelector('#kdescr') ?? doc.querySelector('td.rowfollow') ?? doc.body;
  const text = (node?.textContent ?? '').replace(/\r/g, '');
  return text.replace(/[ \t]+/g, ' ');
}

/** 海报：优先简介区内的大图（ doubanio / tmdb 图源 ），再退到第一张非占位图 */
function nexusPoster(doc: Document, origin: string): string | undefined {
  const scope = doc.querySelector('#kdescr') ?? doc.querySelector('td.rowfollow');
  if (!scope) return undefined;
  const images = Array.from(scope.querySelectorAll('img'));
  const preferred = images.find((img) => /doubanio|themoviedb|tmdb|image\.tmdb/i.test(img.getAttribute('src') ?? ''));
  const source = preferred ?? images.find((img) => {
    const src = img.getAttribute('src') ?? '';
    if (!src || /trans\.gif|spacer|blank|1x1|dot\.gif|\.gif$/i.test(src)) return false;
    const width = Number(img.getAttribute('width') ?? '0');
    const height = Number(img.getAttribute('height') ?? '0');
    return !(width && width < 80) && !(height && height < 80);
  });
  const src = source?.getAttribute('src');
  return src ? absoluteUrl(src, origin) : undefined;
}

function ogImage(doc: Document, origin: string): string | undefined {
  const content = doc.querySelector('meta[property="og:image"]')?.getAttribute('content');
  return content ? absoluteUrl(content, origin) : undefined;
}

/** Gazelle（PTP 等）侧栏封面海报 */
function gazellePoster(doc: Document, origin: string): string | undefined {
  // AlphaRatio 把封面放在 .sidebar 的 #covers 盒子里（img.src 是站内图片代理），
  // 与 GGn/PTP 的 .sidebar-cover-image 不是同一套 class
  const src = doc.querySelector('.sidebar-cover-image, #cover-image, img[data-lightbox="cover"], #covers img, .box_albumart img')
    ?.getAttribute('src');
  return src ? absoluteUrl(src, origin) : undefined;
}

/** 从任意 imdb.com/title/ttxxxx 链接提取编号 */
function imdbIdFromHtml(html: string): string | undefined {
  const match = html.match(/imdb\.com\/title\/(tt\d{5,})/i);
  return match?.[1]?.toLowerCase();
}

/** 从任意 douban  subject 链接提取豆瓣 id */
function doubanIdFromHtml(html: string): string | undefined {
  const match = html.match(/douban\.com\/(?:subject|movie)\/(\d{4,})/i);
  return match?.[1];
}

/** Gazelle 评分表：IMDb 评分与票数在 #imdb-title-link 相邻单元格 */
/**
 * 详情页同伴区（NexusPHP `#peercount`：「105个做种者 | 19个下载者」）的做种/下载数。
 * 优先 #peercount，其次全文标注（英文 seeder/leecher）。
 */
function detailPeers(doc: Document): { seeders?: string; leechers?: string } {
  const scoped = (doc.querySelector('#peercount')?.textContent ?? '').replace(/\s+/g, ' ');
  const text = scoped || (doc.body?.textContent ?? '').replace(/\s+/g, ' ');
  const seeded = text.match(/([\d.,]+)\s*个?做种/) ?? text.match(/([\d.,]+)\s*seeders?/i);
  const leeched = text.match(/([\d.,]+)\s*个?下载/) ?? text.match(/([\d.,]+)\s*leechers?/i);
  return { seeders: seeded?.[1], leechers: leeched?.[1] };
}

/** 详情页基本信息区的体积：独立「大小」行头，或 CHDBits 把基本信打成一格（「大小：2.09 GB 类型: ...」） */
function detailSizeOf(doc: Document): string | undefined {
  for (const head of Array.from(doc.querySelectorAll('td.rowhead, th'))) {
    const label = (head.textContent ?? '').trim();
    if (label.length > 8 || !/大小|体积|size/i.test(label)) continue;
    let cell = head.nextElementSibling;
    while (cell) {
      const match = (cell.textContent ?? '').match(STRICT_SIZE_RE);
      if (match) return match[0];
      cell = cell.nextElementSibling;
    }
  }
  // 内联标签制（CHDBits 基本信息格：「大小：</b>2.09 GB&nbsp;类型: ...」）
  for (const cell of Array.from(doc.querySelectorAll('td'))) {
    const text = (cell.textContent ?? '').replace(/\s+/g, ' ');
    const inline = text.match(/(?:大\s*小|体\s*积|Size)\s*[:：]\s*([\d.,]+\s*[KMGT]i?B\b)/i);
    if (inline) return inline[1];
  }
  return undefined;
}


/**
 * NFO 描述块里的 IMDb 评分行：`Rating.....: 6.6/10 from 233 users`。
 * AlphaRatio 等站把 IMDb 链接与评分都放在发布描述的 NFO 里（侧栏没有评分表格），
 * 通用的 #imdb-title-link 相邻单元格选择器取不到，只能从这行刮。
 * 避开 Douban / TMDB 前缀，免得把豆瓣分当成 IMDb 分。
 */
function nfoRating(text: string): { rating?: string; votes?: string } {
  // 同行再多吃 40 字符：票数（from 233 users）与评分写在同一行，截到行尾避免刮到别行
  const match = text.match(/(?<!douban\s)(?<!tmdb\s)\brating\b[.\s:：\-]*(\d(?:\.\d+)?)\s*\/\s*10\b[^\n]{0,40}/i);
  if (!match) return {};
  const votes = match[0].match(/from\s+([\d,]+)\s*(?:users?|votes?)/i)?.[1]?.replace(/,/g, '');
  return { rating: match[1], votes };
}

function gazelleRatings(doc: Document): { rating?: string; votes?: string } {
  const link = doc.querySelector('#imdb-title-link, a[href*="imdb.com/title/"]');
  const cell = link?.closest('td')?.nextElementSibling;
  if (!cell) return {};
  const text = (cell.textContent ?? '').replace(/\s+/g, ' ');
  const rating = text.match(/(\d+(?:\.\d+)?)\s*\/\s*(?:10|100)\b/)?.[1];
  const votes = text.match(/\(([\d,]+)\s*votes?\)/i)?.[1];
  return { rating, votes };
}

/** 解析 NexusPHP ◎ 字段块（中文站常用） */
function applyNexusFields(detail: TorrentDetail, text: string, html: string): void {
  const translated = fieldText(text, '译\\s*名');
  const titleZh = firstChineseSegment(translated) || firstChineseSegment(fieldText(text, '片\\s*名'));
  if (titleZh) detail.titleZh = titleZh;
  const year = fieldText(text, '年\\s*代')?.match(/((?:19|20)\d{2})/)?.[1];
  if (year) detail.year = year;
  const genres = fieldText(text, '类\\s*别');
  if (genres) detail.genres = genres.replace(/\s+/g, ' ').trim();
  const overview = blockText(text, '简\\s*介');
  if (overview) detail.overview = overview;
  const imdbField = fieldText(text, 'IMDb\\s*链接');
  const imdbId = imdbIdFromHtml(imdbField ?? '') ?? imdbIdFromHtml(html);
  if (imdbId) detail.imdbId = imdbId;
  const doubanId = doubanIdFromHtml(fieldText(text, '豆瓣\\s*链接') ?? '') ?? doubanIdFromHtml(html);
  if (doubanId) detail.doubanId = doubanId;
  const doubanRating = fieldText(text, '豆瓣\\s*评分')?.match(/(\d+(?:\.\d+)?)\s*\/\s*10/)?.[1];
  if (doubanRating && Number(doubanRating) > 0) detail.doubanRating = doubanRating;
}

/** 站点自抓的 IMDb 信息区块（CHDBits 等 NexusPHP 站的「IMDb信息」折叠块） */
function imdbBlockOf(doc: Document): Element | null {
  return doc.querySelector('#kimdb, #imdb, .kimdb, .imdb-info');
}

/** 解析 IMDb 信息区块：评分 / 票数 / 中文片名 / 年代 / 剧情概要（站点缓存自 IMDb 的数据） */
function applyImdbBlock(detail: TorrentDetail, doc: Document): void {
  const block = imdbBlockOf(doc);
  if (!block) return;
  const text = (block.textContent ?? '').replace(/[ \t\u3000\xa0]+/g, ' ').replace(/\r/g, '');
  const rating = text.match(/评分\s*[:：]\s*(\d+(?:\.\d+)?)/)?.[1];
  if (rating && Number(rating) > 0 && !detail.imdbRating) detail.imdbRating = rating;
  const votes = text.match(/票数\s*[:：]\s*([\d,]+)/)?.[1];
  if (votes && !detail.imdbVotes) detail.imdbVotes = votes;
  const title = text.match(/片名\s*[:：]\s*([^\n]+)/)?.[1]?.trim();
  if (title && hasChinese(title) && !detail.titleZh) detail.titleZh = firstChineseSegment(title) || cleanChineseTitle(title);
  const year = text.match(/年代\s*[:：]\s*((?:19|20)\d{2})/)?.[1];
  if (year && !detail.year) detail.year = year;
  const plot = text.match(/剧情概要\s*[:：]\s*([\s\S]*?)(?=\n?[-—=]{4,}|主演|导演|$)/)?.[1];
  if (plot && !detail.overview) {
    const cleaned = plot.split('\n').map((line) => line.trim()).filter(Boolean).join('\n').trim();
    if (cleaned) detail.overview = cleaned;
  }
}

/** IMDb 区块附带的海报图（站点缓存，体积较小，仅作无简介海报时兜底） */
function imdbBlockPoster(doc: Document, origin: string): string | undefined {
  const src = doc.querySelector('#posterimdb img, .posterimdb img')?.getAttribute('src');
  return src ? absoluteUrl(src, origin) : undefined;
}

/** 解析种子详情页，提取站点侧的影片信息 */
export function parseTorrentDetail(site: StoredSite, html: string): TorrentDetail {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const origin = siteOrigin(site);
  const detail: TorrentDetail = {};
  const descrText = descrTextOf(doc);
  if (descrText.includes('◎')) applyNexusFields(detail, descrText, html);
  applyImdbBlock(detail, doc);
  detail.posterUrl = nexusPoster(doc, origin) ?? gazellePoster(doc, origin) ?? imdbBlockPoster(doc, origin) ?? ogImage(doc, origin);
  if (!detail.imdbId) detail.imdbId = imdbIdFromHtml(html);
  if (!detail.doubanId) detail.doubanId = doubanIdFromHtml(html);
  const ratings = gazelleRatings(doc);
  if (ratings.rating && !detail.imdbRating) detail.imdbRating = ratings.rating;
  if (ratings.votes && !detail.imdbVotes) detail.imdbVotes = ratings.votes;
  // 侧栏没有 IMDb 评分表格的站（AlphaRatio 的链接与评分都在描述 NFO 里）：刮 Rating 行兜底
  if (!detail.imdbRating) {
    const nfo = nfoRating(descrText);
    if (nfo.rating) {
      detail.imdbRating = nfo.rating;
      if (nfo.votes && !detail.imdbVotes) detail.imdbVotes = nfo.votes;
    }
  }
  const peers = detailPeers(doc);
  if (peers.seeders && !detail.seeders) detail.seeders = peers.seeders;
  if (peers.leechers && !detail.leechers) detail.leechers = peers.leechers;
  const detailSize = detailSizeOf(doc);
  if (detailSize && !detail.size) detail.size = detailSize;
  // 标题里的年份兜底（Gazelle 标题形如 Something's Gotta Give [2003]）
  if (!detail.year) {
    const titleYear = (doc.querySelector('h1, h2.title, title')?.textContent ?? '').match(/\b(19\d{2}|20[0-2]\d)\b/);
    if (titleYear) detail.year = titleYear[1];
  }
  return detail;
}

/** 从资源发布标题识别年份与剧集季集信息 */
export function parseTitleMeta(raw: string): TitleMeta {
  const text = raw.replace(/[_.]/g, ' ').replace(/\s+/g, ' ');
  const meta: TitleMeta = { mediaType: 'movie', seasonPack: false };
  const yearMatch = text.match(/\b(19\d{2}|20[0-2]\d)\b/);
  if (yearMatch) meta.year = yearMatch[1];
  // S01E04 / S01E04E05 / S01E04-E09 / 1x04
  const seRange = text.match(/\bS(\d{1,3})E(\d{1,3})(?:[-~]E?P?(\d{1,3}))?\b/i);
  const altSe = text.match(/\b(\d{1,3})x(\d{1,3})\b/i);
  const episodeRange = text.match(/\bEP?(\d{1,3})[-~]E?P?(\d{1,3})\b/i);
  const seasonOnly = text.match(/\bS(\d{1,3})\b(?!\s*E\d)/i) ?? text.match(/\bSeason\s*(\d{1,3})\b/i);
  const cnSeason = text.match(/第\s*([0-9]{1,2}|[一二三四五六七八九十]{1,3})\s*季/u);
  const cnEpisode = text.match(/第\s*(\d{1,3})\s*集/u);
  const cnAllEpisodes = text.match(/全\s*(\d{1,3})\s*集/u);
  if (seRange) {
    meta.mediaType = 'tv';
    meta.season = Number(seRange[1]);
    const start = Number(seRange[2]);
    const end = seRange[3] ? Number(seRange[3]) : undefined;
    if (end && end > start) {
      meta.seasonPack = true;
      meta.episodeCount = end - start + 1;
    } else {
      meta.episode = start;
    }
  } else if (altSe) {
    meta.mediaType = 'tv';
    meta.season = Number(altSe[1]);
    meta.episode = Number(altSe[2]);
  } else {
    if (seasonOnly) {
      meta.mediaType = 'tv';
      meta.season = Number(seasonOnly[1]);
    } else if (cnSeason) {
      meta.mediaType = 'tv';
      meta.season = cnNumberToInt(cnSeason[1]!);
    }
    if (episodeRange) {
      meta.mediaType = 'tv';
      meta.seasonPack = true;
      meta.episodeCount = Number(episodeRange[2]) - Number(episodeRange[1]) + 1;
    } else if (cnAllEpisodes) {
      meta.mediaType = 'tv';
      meta.seasonPack = true;
      meta.episodeCount = Number(cnAllEpisodes[1]);
    } else if (cnEpisode) {
      meta.mediaType = 'tv';
      meta.episode = Number(cnEpisode[1]);
    }
    if (meta.mediaType === 'tv' && meta.season != null && meta.episode == null && !meta.seasonPack) {
      meta.seasonPack = true;
    }
  }
  return meta;
}

/** 据中文片名与季集信息拼装副标题；无中文片名时返回空（不显示） */
export function formatChineseSubtitle(detail: TorrentDetail, meta: TitleMeta): string {
  const name = stripSeasonSuffix(cleanChineseTitle(detail.titleZh));
  if (!name || !hasChinese(name)) return '';
  const year = (meta.year ?? detail.year ?? '').trim();
  const suffix = year ? ` (${year})` : '';
  if (meta.mediaType === 'tv') {
    if (meta.season != null) {
      if (meta.episode != null) return `${name} 第${cnNumber(meta.season)}季 第${meta.episode}集${suffix}`;
      if (meta.episodeCount != null) return `${name} 第${cnNumber(meta.season)}季 全${meta.episodeCount}集${suffix}`;
      return `${name} 第${cnNumber(meta.season)}季${suffix}`;
    }
    if (meta.episodeCount != null) return `${name} 全${meta.episodeCount}集${suffix}`;
    if (meta.episode != null) return `${name} 第${meta.episode}集${suffix}`;
  }
  return `${name}${suffix}`;
}
