/**
 * 外部影评聚合站评分领域层：烂番茄（Rotten Tomatoes）/ Metacritic / Letterboxd
 * 页面解析 + 标题校验。纯函数、可测；网络 IO 与限流在 browser 层（ratings-gateway.ts）。
 *
 * 链路设计（参考 douban-rating-master-lite，但其按 IMDb 编号走 Wikidata SPARQL 取
 * rtId / mcId）：Wikidata 多一跳 SPARQL，且 LBX 的 /imdb/tt 直连路径实测被 Cloudflare
 * 拦（403 Just a moment），IMDb 官网直连也有 WAF 挑战。实测三家影片页直连均返回 200
 * 且页面内嵌评分字段，故按「OMDb 归一后的英文片名 → slug → 影片页 → 正则提分」，
 * 页面标题做词校验兜底；slug 备选「无年份 → 带年份」兼容各家重名片惯例
 * （RT /m/dune_2021、MTC /movie/dune-2021、LBX /film/dune-2021/）。
 */

import { titleCovers } from './imdb';

export interface RtScores {
  /** 影评人新鲜度 Tomatometer（0-100） */
  critics?: number;
  criticVotes?: string;
  /** 观众爆米花指数 Popcornmeter（0-100） */
  audience?: number;
  audienceVotes?: string;
  /** 影片页地址（跟随 301 后的规范地址，供评分标签跳转） */
  url: string;
}

export interface MtcScores {
  /** 影评人 Metascore（0-100） */
  critic?: number;
  criticVotes?: string;
  /** 用户评分（0-10） */
  user?: number;
  userVotes?: string;
  url: string;
}

export interface LbxScores {
  /** 站内平均评分（0-5） */
  rating: number;
  votes?: string;
  url: string;
}

/** 三家外部评分；单家抓取失败不影响其余两家 */
export interface ExternalRatings {
  rt?: RtScores;
  mtc?: MtcScores;
  lbx?: LbxScores;
}

/** 期望匹配的影片特征：优先 OMDb 归一后的英文片名，回落资源发布名解析 */
export interface RatingsExpect {
  title: string;
  year?: number;
  mediaType?: 'movie' | 'tv';
}

/**
 * slug 化：小写 + 去变音符号 + & 转 and + 非字母数字压成单个连接符。
 * 连接符按站惯例：烂番茄用下划线（dune_part_two），Metacritic / Letterboxd
 * 用连字符（dune-part-two）
 */
export function slugifyTitle(title: string, separator: '_' | '-'): string {
  return title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['\u2019]/g, '')
    .replace(/&/g, ' and ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(separator);
}

/** 烂番茄影片页地址：电影 /m/、剧集 /tv/。错误 slug 落 404 页（无评分字段，解析自然失败） */
export function rottenTomatoesUrl(title: string, mediaType?: 'movie' | 'tv'): string {
  const slug = slugifyTitle(title, '_');
  return `https://www.rottentomatoes.com/${mediaType === 'tv' ? 'tv' : 'm'}/${slug}`;
}

/**
 * Metacritic 影片页候选地址：[无年份, 带年份]。MTC 重名片靠年份后缀区分
 * （1984 版 dune-2021 之外的 dune；新版 dune-part-two 反而无需年份）
 */
export function metacriticUrls(title: string, mediaType?: 'movie' | 'tv', year?: number): string[] {
  const slug = slugifyTitle(title, '-');
  const base = `https://www.metacritic.com/${mediaType === 'tv' ? 'tv' : 'movie'}`;
  const urls = [`${base}/${slug}/`];
  if (year) urls.push(`${base}/${slug}-${year}/`);
  return urls;
}

/**
 * Letterboxd 影片页候选地址：[无年份, 带年份]；LBX 只有电影条目，剧集不给地址。
 * 页名带 (年份)，与期望年份差超过 1 年即拒绝——拦的是 slug 没带年份却落到
 * 老片上的情况（/film/dune/ 是 1984 版，/film/dune-2021/ 才是 2021 版）
 */
export function letterboxdUrls(title: string, year?: number): string[] {
  const slug = slugifyTitle(title, '-');
  const urls = [`https://letterboxd.com/film/${slug}/`];
  if (year) urls.push(`https://letterboxd.com/film/${slug}-${year}/`);
  return urls;
}

/** 取页面 <title> 文本，剥掉 HTML 实体与首尾空白 */
function pageTitle(html: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match) return '';
  return match[1]!
    .replace(/&lrm;|&rlm;/gi, '')
    .replace(/&bull;/gi, '·')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .trim();
}

/** 剥掉片名尾部的 (年份)：RT 年份后缀页标题是「Dune (2021) | Rotten Tomatoes」 */
function stripYearSuffix(name: string): string {
  return name.replace(/\s*\(\d{4}\)\s*$/, '');
}

/** 烂番茄页片名：「Dune: Part Two | Rotten Tomatoes」→ 取竖线前一段 */
function rtPageName(html: string): string {
  return stripYearSuffix(pageTitle(html).split('|')[0]!.trim());
}

/** Metacritic 页片名：「Dune: Part Two Reviews - Metacritic」→ 去站名后缀 */
function mtcPageName(html: string): string {
  return stripYearSuffix(
    pageTitle(html)
      .replace(/\s+reviews?\s*[-–]\s*metacritic\s*$/i, '')
      .replace(/\s*[-–]\s*metacritic\s*$/i, '')
      .trim(),
  );
}

/** Letterboxd 页片名：「Dune: Part Two (2024) directed by … • Letterboxd」→ directed by 前一段 + 年份 */
function lbxPageName(html: string): { name: string; year?: number } {
  const raw = pageTitle(html).split(/\s+directed by\s+/i)[0]!.trim();
  const yearMatch = raw.match(/\((\d{4})\)\s*$/);
  return {
    name: stripYearSuffix(raw),
    year: yearMatch ? Number(yearMatch[1]) : undefined,
  };
}

/**
 * 按 key 截取页面内嵌 JSON 对象文本（支持一层嵌套，最多 4KB）。
 * 三家都把评分写在内嵌 JSON 里，直接对整页做对象级截取，比整页正则更稳
 * （不会串到别处的同名字段）。
 * 必须匹配带冒号的 JSON 键：烂番茄页面的 <media-scorecard> web component
 * 把分数写成 HTML 属性（slot="audienceScore"），同样含带引号的键名，
 * 且其后第一个 { 是包住两个分数的 scoreboard 父对象（父对象里 audienceScore
 * 排在 criticsScore 前），按属性位置取块会让影评人分解析成观众分
 */
function jsonBlock(html: string, key: string): string | null {
  const match = new RegExp(`"${key}"\\s*:`).exec(html);
  if (!match) return null;
  const start = html.indexOf('{', match.index + match[0].length);
  if (start < 0) return null;
  let depth = 0;
  for (let i = start; i < html.length && i - start < 4096; i += 1) {
    const char = html[i];
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return html.slice(start, i + 1);
    }
  }
  return null;
}

/** 从评分 JSON 片段里取 0-100 分数：先 "score":N（旧结构），再 "scorePercent":"N%"（当前结构） */
function percentFromBlock(block: string | null): number | undefined {
  if (!block) return undefined;
  const direct = block.match(/"score"\s*:\s*"?(\d{1,3})\b/);
  const percent = block.match(/"scorePercent"\s*:\s*"?(\d{1,3})\s*%?/);
  const raw = direct?.[1] ?? percent?.[1];
  if (!raw) return undefined;
  const score = Number(raw);
  if (!Number.isFinite(score) || score < 0 || score > 100) return undefined;
  return score;
}

/**
 * 解析烂番茄影片页：影评人新鲜度 + 观众爆米花指数。
 * 实测当前页面 criticsScore / audienceScore 里只有 scorePercent（"92%"），
 * 旧版结构才有 score，两种都兼容；tomatometerscore / popcornmeter 是老 key 名
 */
export function parseRottenTomatoesPage(html: string, expect: RatingsExpect): Omit<RtScores, 'url'> | null {
  if (!titleCovers(expect.title, rtPageName(html))) return null;
  const critics = percentFromBlock(jsonBlock(html, 'criticsScore')) ?? percentFromBlock(jsonBlock(html, 'tomatometerscore'));
  const audience = percentFromBlock(jsonBlock(html, 'audienceScore')) ?? percentFromBlock(jsonBlock(html, 'popcornmeter'));
  if (critics == null && audience == null) return null;
  const count = (key: string, fallback: string) => {
    const block = jsonBlock(html, key) ?? jsonBlock(html, fallback);
    return block?.match(/"(?:ratingCount|reviewCount)"\s*:\s*"?(\d+(?:,\d{3})*)/)?.[1]
      ?? block?.match(/"bandedRatingCount"\s*:\s*"(\d+(?:,\d{3})*\+?)/)?.[1];
  };
  const criticVotes = count('criticsScore', 'tomatometerscore');
  const audienceVotes = count('audienceScore', 'popcornmeter');
  return { critics, audience, ...(criticVotes ? { criticVotes } : {}), ...(audienceVotes ? { audienceVotes } : {}) };
}

/**
 * 解析 Metacritic 影片页：影评人 Metascore + 用户评分，取语义化 title 属性
 * （"Metascore 79 out of 100" / "User score 8.4 out of 10"）。
 * 不用页面内嵌 JSON 兜底：实测当前页面里 "userScore":1312 是脏数据（计数/编号），
 * 参考脚本那条 /"userScore":(\d+)/ 正则会解析出 1312 这种荒谬分数
 */
export function parseMetacriticPage(html: string, expect: RatingsExpect): Omit<MtcScores, 'url'> | null {
  if (!titleCovers(expect.title, mtcPageName(html))) return null;
  const criticMatch = html.match(/title="Metascore\s+(\d{1,3})\s+out of\s+100"/i);
  const userMatch = html.match(/title="User score\s+(\d{1,2}(?:\.\d)?)\s+out of\s+10"/i);
  const critic = criticMatch ? Number(criticMatch[1]) : undefined;
  const user = userMatch ? Number(userMatch[1]) : undefined;
  if (critic == null && user == null) return null;
  if (critic != null && (critic < 0 || critic > 100)) return null;
  if (user != null && (user <= 0 || user > 10)) return null;
  const votes = (key: string) => jsonBlock(html, key)?.match(/"(?:reviewCount|ratingCount|count)"\s*:\s*"?(\d+(?:,\d{3})*)/)?.[1];
  const criticVotes = votes('criticScoreSummary');
  const userVotes = votes('userScoreSummary');
  return { critic, user, ...(criticVotes ? { criticVotes } : {}), ...(userVotes ? { userVotes } : {}) };
}

/**
 * 解析 Letterboxd 影片页：站内平均评分（满分 5）。
 * 优先 JSON-LD aggregateRating.ratingValue，退化到页面内嵌 "ratingValue":4.37
 */
export function parseLetterboxdPage(html: string, expect: RatingsExpect): Omit<LbxScores, 'url'> | null {
  const page = lbxPageName(html);
  if (!titleCovers(expect.title, page.name)) return null;
  // 页名带 (年份)：差超过 1 年即拒绝（电影节首映 vs 公映可能差一年，放宽到 ±1）
  if (expect.year != null && page.year != null && Math.abs(page.year - expect.year) > 1) return null;
  const match = html.match(/"aggregateRating"\s*:\s*\{[^{}]*?"ratingValue"\s*:\s*([\d.]+)/)
    ?? html.match(/"ratingValue"\s*:\s*([\d.]+)/);
  if (!match) return null;
  const rating = Number(match[1]);
  if (!Number.isFinite(rating) || rating <= 0 || rating > 5) return null;
  const aggregate = jsonBlock(html, 'aggregateRating');
  const votes = aggregate?.match(/"ratingCount"\s*:\s*"?(\d+(?:,\d{3})*)/)?.[1];
  return { rating, ...(votes ? { votes } : {}) };
}
