/**
 * IMDb 影片信息匹配领域层：OMDb 响应归一 + 按片名 / 年份 / 类型校验。
 * 纯函数、可测；网络 IO 与限流在 browser 层。
 *
 * 数据链路参考 douban-rating-master-lite：该脚本给豆瓣条目补 IMDb 评分，
 * 主路径就是 OMDb（www.omdbapi.com）。IMDb 官网直连有 WAF 挑战、豆瓣条目页
 * 有反爬跳转，都拿不到稳定数据；OMDb 按 IMDb 编号或「片名 + 年份」检索，
 * 一次带回 imdbID / imdbRating / imdbVotes，正好补上搜索结果的 IMDb 评分与跳转链接。
 */

export interface ImdbInfo {
  imdbId: string;
  /** 评分（0-10 字符串，如 9.3） */
  rating: string;
  /** 票数（千分位字符串，如 3,235,958） */
  votes?: string;
  title: string;
  year?: string;
}

/** 期望匹配的影片特征：来自资源发布名解析 + 站点详情页（可能拿到 IMDb 编号） */
export interface ImdbExpect {
  title: string;
  year?: number;
  mediaType?: 'movie' | 'tv';
}

const IMDb_ID_RE = /^tt\d{6,9}$/;

/** 英文虚词：标题匹配时不计入，避免 the / of 差异误杀 */
const STOPWORDS = new Set(['the', 'a', 'an', 'of', 'and', 'to', 'in', 'on', 'for', 'with', 'at', 'by', 'from', 'is', 'it']);

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 标题词集合（去停用词），用于双向包含判断 */
function titleTokens(title: string): Set<string> {
  const tokens = normalize(title).split(' ').filter((token) => token && !STOPWORDS.has(token));
  return new Set(tokens);
}

/** 一方词集是否被另一方全覆盖（允许发布名带额外修饰词，如导演剪辑版标记） */
function tokensCovered(left: Set<string>, right: Set<string>): boolean {
  if (left.size === 0) return false;
  for (const token of left) if (!right.has(token)) return false;
  return true;
}

/**
 * 期望片名与实名片名的双向词覆盖：任一方被另一方全覆盖即认——发布名常带
 * Extended Edition / Remux 之类修饰词（期望被实际覆盖），站点发布名也可能省了
 * 虚词或副标题（实际被期望覆盖）。单实词的期望片名不足以确认（避免 Band →
 * Band of Brothers 这类误命中）。烂番茄 / Metacritic / Letterboxd 的页面标题
 * 校验复用同一套规则：页面标题带 Reviews / directed by 等修饰词不影响覆盖判断。
 */
export function titleMatches(expected: string, actual: string): boolean {
  const expectedTokens = titleTokens(expected);
  const actualTokens = titleTokens(actual);
  if (expectedTokens.size === 0) return false;
  if (expectedTokens.size >= 2 && tokensCovered(expectedTokens, actualTokens)) return true;
  return tokensCovered(actualTokens, expectedTokens);
}

/**
 * 页面标题校验（烂番茄 / Metacritic / Letterboxd 用）：比 titleMatches 更严——
 * 期望片名有两个以上实词时页面片名必须全覆盖：页面是照期望片名的 slug 抓回来的，
 * 覆盖不了说明落到了别的片子（如「Dune: Part Two」的 slug 抓到「Dune」页）；
 * 单词片名没有可强制的实词，退化为页面片名被期望覆盖。
 */
export function titleCovers(expected: string, actual: string): boolean {
  const expectedTokens = titleTokens(expected);
  const actualTokens = titleTokens(actual);
  if (expectedTokens.size === 0) return false;
  if (expectedTokens.size >= 2) return tokensCovered(expectedTokens, actualTokens);
  return tokensCovered(actualTokens, expectedTokens);
}

/** OMDb 年份字段可能是区间（剧集 '2019–2021'），取首个四位数年份 */
function yearOf(value: unknown): string | undefined {
  const match = text(value).match(/((?:19|20)\d{2})/);
  return match ? match[1] : undefined;
}

function ratingOf(value: unknown): string | undefined {
  const raw = text(value);
  if (!raw || raw === 'N/A') return undefined;
  const score = Number(raw);
  if (!Number.isFinite(score) || score <= 0 || score > 10) return undefined;
  return raw; // 保留 OMDb 原始格式（IMDb 展示一位小数，如 8.0）
}

function votesOf(value: unknown): string | undefined {
  const digits = text(value).replace(/[^\d]/g, '');
  if (!digits) return undefined;
  const count = Number(digits);
  if (!Number.isFinite(count) || count <= 0) return undefined;
  return String(count).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** OMDb 类型 → 站内媒体类型；episode 归到 tv */
function mediaTypeOf(value: unknown): 'movie' | 'tv' | undefined {
  const type = text(value).toLowerCase();
  if (type === 'movie') return 'movie';
  if (type === 'series' || type === 'episode') return 'tv';
  return undefined;
}

/**
 * 从 OMDb 条目响应里挑影片信息；与期望特征不符（年份冲突 / 标题对不上 /
 * 类型不符 / 无评分）一律返回 null——宁可没有评分，也不挂一个错的评分。
 */
export function pickImdbInfo(entry: unknown, expect: ImdbExpect): ImdbInfo | null {
  if (!entry || typeof entry !== 'object') return null;
  const record = entry as Record<string, unknown>;
  if (text(record.Response) !== 'True') return null;
  const imdbId = text(record.imdbID);
  if (!IMDb_ID_RE.test(imdbId)) return null;
  const rating = ratingOf(record.imdbRating);
  if (!rating) return null;
  const title = text(record.Title);
  if (!title) return null;
  const year = yearOf(record.Year);
  // 年份已知且冲突 → 拒绝（OMDb 的 t= 检索已按年份过滤，冲突说明匹配到了别的片子）
  if (expect.year != null && year && Number(year) !== expect.year) return null;
  // 标题双向词覆盖（规则见 titleMatches）：对不上就拒绝，宁可没有评分也不挂错的
  if (!titleMatches(expect.title, title)) return null;
  // 类型已知且冲突 → 拒绝（避免把电影评分挂到同名剧集上）
  const entryMediaType = mediaTypeOf(record.Type);
  if (expect.mediaType && entryMediaType && entryMediaType !== expect.mediaType) return null;
  return { imdbId, rating, votes: votesOf(record.imdbVotes), title, year };
}
