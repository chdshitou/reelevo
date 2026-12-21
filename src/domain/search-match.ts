/**
 * 聚合搜索的本地结果复核（参考 PT-depiler 的 useAdvanceFilter / filter.ts）。
 *
 * 各站检索多为 OR / 全文匹配，还会混入推荐位、只命中个别词的结果（搜「Band of Brothers」
 * 出一堆「Band of Gold」「Brotherhood」）。这里在汇总处按「标题 + 副标题」做一次 AND 全词复核：
 *  - 用户给的每个有效词都必须命中（不是命中其一就算了）；
 *  - 英文/数字用词边界，避免 Band→Bandwidth、Brothers→Brotherhood 这类误命中；
 *  - 中文按连续子串匹配；
 *  - 引号短语要求连续；`-词` 本地排除（不下发给站点，避免站点不支持该语法）；
 *  - IMDb 编号（tt…）按 imdbId 精确复核；
 *  - 用户显式给的年份 / S01 / E01 等条件一律保留参与匹配，不自行丢弃。
 * 只做纯函数判定，不发请求。
 */

import type { SearchHit } from './site-query';

export interface SearchQuery {
  imdbId: string | null;
  /** 必须命中的词（已去停用词） */
  words: string[];
  /** 停用词：不参与 AND，避免「Band Brothers」这类省略 of/the 的标题被误杀 */
  softWords: string[];
  /** 引号短语：要求连续出现 */
  phrases: string[];
  /** 本地排除词 */
  excludes: string[];
}

/** 常见英文虚词：不提供区分度，且常被标题省略，设为软匹配 */
const STOPWORDS = new Set(['the', 'a', 'an', 'of', 'and', 'to', 'in', 'on', 'for', 'with', 'at', 'by', 'from', 'is', 'it', 'de', 'la', 'le', 'el']);

/** NFKC 归一 + 去拉丁重音 + 小写 + 标点/分隔符统一成空格（保留中英日与数字） */
export function normalizeMatchText(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const hasCjk = (text: string): boolean => /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/.test(text);

/** 单词命中：中文连续子串；英文/数字按空格边界整词匹配。
 *  relaxed = 前缀匹配（只要求词首边界，不要求词尾）：站点按 OR/全文检索返回的结果里
 *  常见复数与派生词（command → commands / commandment），严格整词会一条不剩；
 *  仅在各站严格复核全部落空时兜底，不让用户看到静默的「搜不到」。 */
function wordInText(word: string, hay: string, relaxed = false): boolean {
  if (!word) return true;
  if (hasCjk(word)) return hay.includes(word);
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tail = relaxed ? '' : '(?: |$)';
  return new RegExp(`(?:^| )${escaped}${tail}`, 'i').test(hay);
}

/** 解析用户关键字为结构化查询 */
export function parseSearchQuery(raw: string): SearchQuery {
  let kw = (raw ?? '').trim();
  const imdbMatch = kw.match(/\btt\d{6,9}\b/i);
  const imdbId = imdbMatch ? imdbMatch[0].toLowerCase() : null;
  if (imdbMatch) kw = kw.replace(imdbMatch[0], ' ');

  const phrases: string[] = [];
  kw = kw.replace(/"([^"]+)"/g, (_all, phrase: string) => {
    const normalized = normalizeMatchText(phrase);
    if (normalized) phrases.push(normalized);
    return ' ';
  });

  const words: string[] = [];
  const softWords: string[] = [];
  const excludes: string[] = [];
  for (const token of kw.split(/\s+/)) {
    if (!token) continue;
    const excluded = token.startsWith('-');
    const normalized = normalizeMatchText(token.replace(/^-+/, ''));
    if (!normalized) continue;
    if (excluded) excludes.push(normalized);
    else if (STOPWORDS.has(normalized)) softWords.push(normalized);
    else words.push(normalized);
  }
  return { imdbId, words, softWords, phrases, excludes };
}

/** 该结果是否与查询相关：IMDb 冲突即排除；排除词/短语/必含词全部按规则校验 */
export function hitMatchesQuery(query: SearchQuery, hit: SearchHit, relaxed = false): boolean {
  if (!query.words.length && !query.phrases.length && !query.excludes.length && !query.imdbId) return true;
  const hay = normalizeMatchText(
    [hit.title, hit.groupTitle, hit.subtitleText, hit.titleZh, hit.subtitleZh].filter(Boolean).join(' '),
  );
  if (query.imdbId && hit.imdbId && hit.imdbId.toLowerCase() !== query.imdbId) return false;
  for (const exclude of query.excludes) if (wordInText(exclude, hay, relaxed)) return false;
  for (const phrase of query.phrases) if (!hay.includes(phrase)) return false;
  for (const word of query.words) if (!wordInText(word, hay, relaxed)) return false;
  return true;
}

/** 便捷入口：原始关键字 → 是否保留该结果 */
export function searchHitRelevant(raw: string, hit: SearchHit): boolean {
  return hitMatchesQuery(parseSearchQuery(raw), hit);
}
