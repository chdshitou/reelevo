import type { MediaFacts } from './media-facts';
/**
 * 豆瓣影片信息归一化领域层：把 api.douban.com v2 与 subject_suggest 两种响应
 * 归一为 DoubanInfo（中文片名 / 年份 / 评分 / 票数 / 类别 / 简介）。
 * 纯函数、可测；网络 IO 与限流在 browser 层。
 */

import { hasChinese } from './torrent-detail';

/** 主要演员：照片 + 中英文名 + 角色。豆瓣 v2 接口的 casts 条目给不到角色名时，
 *  role 留空，界面只显示演员本人（参考 GPW 的演员行：照片 + 姓名 + 斜体「饰演」+ 角色） */
export interface CastMember {
  /** 演员中文名（豆瓣主名） */
  name: string;
  /** 演员英文名（豆瓣 name_en），没有则空 */
  nameEn?: string;
  /** 饰演角色；豆瓣 v2 多数条目不给，为空时界面不显示「饰演」行 */
  role?: string;
  /** 演员头像（大图） */
  avatar?: string;
  avatarFallback?: string;
}

export interface DoubanInfo extends MediaFacts {
  doubanId?: string;
  /** 中文片名 */
  title: string;
  /** 原片名（豆瓣 original_title）：卡片里放在中文片名下方，参考 GPW 的 MovieInfo-subTitle */
  originalTitle?: string;
  englishTitle?: string;
  originalLanguage?: string;
  tmdbUrl?: string;
  posterFallbackUrl?: string;
  year?: string;
  /** 评分（0-10 字符串） */
  rating?: string;
  /** 票数（千分位字符串） */
  votes?: string;
  /** 类别（斜杠分隔中文） */
  genres: string;
  /** 中文简介 */
  overview: string;
  /** 豆瓣海报（站点无海报时兜底，不用 TMDB 海报） */
  posterUrl?: string;
  /** 主要演员（豆瓣 casts，最多取前若干位） */
  casts?: CastMember[];
}

/** 演员头像取大图：avatars.large 优先，退回 medium / small（同样升级小图后缀） */
function castAvatar(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const url = textOf(record.large) || textOf(record.medium) || textOf(record.small);
  return url ? largeDoubanPoster(url) : undefined;
}

/** 角色名：豆瓣 v2 的 casts 多数不带角色，个别条目有 character / roles[0]，取到就显示 */
function castRole(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const direct = textOf(record.character);
  if (direct) return direct;
  const roles = record.roles;
  if (Array.isArray(roles)) {
    for (const role of roles) {
      const text = textOf(role) || (role && typeof role === 'object' ? textOf((role as Record<string, unknown>).name) : '');
      if (text) return text;
    }
  }
  return undefined;
}

/** 卡片里最多摆几位演员：一排横向滚动的头像，太多会撑爆卡片高度 */
export const CAST_LIMIT = 12;

/** 豆瓣 casts 条目归一：只要名字，没名字的条目（群众演员占位）直接丢掉 */
export function castFromDoubanEntry(entry: unknown): CastMember | null {
  if (!entry || typeof entry !== 'object') return null;
  const record = entry as Record<string, unknown>;
  const name = textOf(record.name);
  if (!name) return null;
  const member: CastMember = { name };
  const nameEn = textOf(record.name_en) || textOf(record.name_en_us) || textOf(record.english_name);
  if (nameEn) member.nameEn = nameEn;
  const role = castRole(record);
  if (role) member.role = role;
  const avatar = castAvatar(record.avatars);
  if (avatar) member.avatar = avatar;
  return member;
}

/** 演员列表归一：去重（同名同角只留一个）+ 限量 */
export function castsFromDouban(value: unknown): CastMember[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const casts: CastMember[] = [];
  for (const entry of value) {
    const member = castFromDoubanEntry(entry);
    if (!member) continue;
    const key = `${member.name}|${member.role ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    casts.push(member);
    if (casts.length >= CAST_LIMIT) break;
  }
  return casts.length > 0 ? casts : undefined;
}

/** 取首个非空字符串：兼容「字符串」与「字符串数组」两种形态（旧格式 attrs.year 是数组） */
function firstScalar(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) {
    for (const item of value) if (typeof item === 'string' && item.trim()) return item.trim();
  }
  return '';
}

/** 旧格式 /imdb/ 的演员在 attrs.cast：纯字符串数组（「中文名 英文名」或纯英文），无头像无角色。
 *  仅作 /subject/ 取不到富数据时的兜底，把「中文名 英文名」拆成 name + nameEn */
function castsFromAttrCast(value: unknown): CastMember[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const casts: CastMember[] = [];
  for (const item of value) {
    const text = textOf(item);
    if (!text) continue;
    const split = text.match(/^(.+?[\u4e00-\u9fa5][^A-Za-z]*?)\s+([A-Za-z].+)$/);
    casts.push(split ? { name: split[1]!.trim(), nameEn: split[2]!.trim() } : { name: text });
    if (casts.length >= CAST_LIMIT) break;
  }
  return casts.length > 0 ? casts : undefined;
}

/** 小图升级为大图：s_ratio_poster / s_ratio_celebrity / s_pic → l_*，imgN → img9
 *  （参考 DouBan-Info-for-PT；演员头像走的是 s_ratio_celebrity，同样按同一套规则放大） */
export function largeDoubanPoster(url: string): string {
  return url.replace(/s(_ratio_poster|_ratio_celebrity|_pic)/g, 'l$1').replace(/img\d/, 'img9');
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function commaVotes(value: unknown): string | undefined {
  if (value == null) return undefined;
  const digits = String(value).replace(/[^\d]/g, '');
  if (!digits) return undefined;
  const number = Number(digits);
  if (!Number.isFinite(number) || number <= 0) return undefined;
  return String(number).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 评分值归一：支持 number 与 { average, rating } 两种形态 */
function ratingOf(value: unknown): string | undefined {
  if (typeof value === 'number' || typeof value === 'string') {
    const match = String(value).match(/(\d+(?:\.\d+)?)/);
    const score = match ? Number(match[1]) : 0;
    return score > 0 ? String(score) : undefined;
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const raw = record.average ?? record.rating ?? record.value;
    const match = typeof raw === 'number' || typeof raw === 'string' ? String(raw).match(/(\d+(?:\.\d+)?)/) : null;
    const score = match ? Number(match[1]) : 0;
    if (score <= 0) return undefined;
    return String(score);
  }
  return undefined;
}

function votesOf(value: unknown): string | undefined {
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return commaVotes(record.votes ?? record.vote_count ?? record.numRaters ?? record.ratings_count ?? record.rating_count ?? record.total);
  }
  return undefined;
}

/** api.douban.com/v2/movie 条目归一（/imdb/{imdbId} 与 /subject/{doubanId} 同构） */
export function doubanInfoFromApiEntry(entry: unknown): DoubanInfo | null {
  if (!entry || typeof entry !== 'object') return null;
  const record = entry as Record<string, unknown>;
  const attrs = (record.attrs && typeof record.attrs === 'object' ? record.attrs : {}) as Record<string, unknown>;
  const id = textOf(record.id) || undefined;
  const titles = [textOf(record.title), textOf(record.chinese_title)].filter(Boolean);
  const title = titles.find(hasChinese) || titles[0] || textOf(record.original_title);
  if (!title) return null;
  // 新格式 /subject/ 的 year 是字符串，旧格式 /imdb/ 的年份在 attrs.year（数组）
  const year = (firstScalar(record.year) || firstScalar(attrs.year)).match(/((?:19|20)\d{2})/)?.[1];
  const genres = Array.isArray(record.genres)
    ? record.genres.map((genre) => textOf(genre)).filter(Boolean).join('/')
    : '';
  const summary = textOf(record.summary) || textOf(record.description);
  const images = (record.images && typeof record.images === 'object' ? record.images : {}) as Record<string, unknown>;
  // 海报：新格式 images.large，旧格式单张 image
  const poster = textOf(images.large) || textOf(images.medium) || textOf(images.small) || textOf(record.image);
  const originalTitle = textOf(record.original_title) || textOf(record.original_title_cn);
  // 演员：新格式 casts（带头像）；旧格式兜底拆 attrs.cast 纯字符串（无头像）
  const casts = castsFromDouban(record.casts ?? record.actors) ?? castsFromAttrCast(attrs.cast);
  const info: DoubanInfo = {
    doubanId: id,
    title,
    year,
    rating: ratingOf(record.rating),
    votes: votesOf(record.rating) ?? commaVotes(record.ratings_count ?? record.rating_count ?? record.votes ?? record.numRaters),
    genres,
    overview: summary === '暂无相关剧情介绍' ? '' : summary,
    posterUrl: poster ? largeDoubanPoster(poster) : undefined,
  };
  const languageValue = record.languages ?? record.language ?? attrs.language;
  const languages = (Array.isArray(languageValue) ? languageValue.map(textOf) : textOf(languageValue).split(/\s*[/／,，]\s*/)).filter(Boolean);
  if (languages.length) info.languages = languages;
  if (textOf(record.original_language)) info.originalLanguage = textOf(record.original_language);
  // 原片名与演员都属于「有才写」：缺字段时不出现在对象里，免得合并层把空值
  // 当成有效数据覆盖掉站点/TMDB 已有的更好结果
  if (originalTitle) info.originalTitle = originalTitle;
  const aliases = Array.isArray(record.aka) ? record.aka : [];
  const english = [originalTitle, ...aliases.map(textOf)].find((title) => /^[A-Za-z]/.test(title) && !hasChinese(title));
  if (english) info.englishTitle = english;
  const list = (value: unknown): string[] => (Array.isArray(value) ? value : value ? [value] : [])
    .map((item) => typeof item === 'object' && item ? textOf((item as Record<string, unknown>).name) : textOf(item)).filter(Boolean);
  const countries = list(record.countries ?? attrs.country);
  if (countries.length) info.countries = countries;
  const directors = list(record.directors ?? attrs.director);
  if (directors.length) info.directors = directors;
  const writers = list(record.writers ?? attrs.writer);
  if (writers.length) info.writers = writers;
  const alternateNames = list(record.aka ?? attrs.aka);
  if (alternateNames.length) info.aliases = alternateNames;
  const runtime = list(record.durations ?? attrs.movie_duration)[0];
  if (runtime) info.runtime = runtime;
  const releaseDate = list(record.pubdates ?? attrs.pubdate)[0];
  if (releaseDate) info.releaseDate = releaseDate;
  if (casts) info.casts = casts;
  return info;
}

/** subject_suggest 条目归一（用于无 IMDb 编号时按片名检索） */
export function doubanInfoFromSuggestEntry(entry: unknown): DoubanInfo | null {
  if (!entry || typeof entry !== 'object') return null;
  const record = entry as Record<string, unknown>;
  const id = textOf(record.id) || undefined;
  // suggest 的中文片名在 sub_title，部分站点/版本放在 title
  const titles = [textOf(record.sub_title), textOf(record.title)].filter(Boolean);
  const title = titles.find(hasChinese) || titles[0];
  if (!title) return null;
  const year = textOf(record.year).match(/((?:19|20)\d{2})/)?.[1];
  const img = textOf(record.img);
  // suggest 的 title 多为原片名（英文），sub_title 是中文片名：两者不同才留下原片名，
  // 精准匹配的候选列表要靠它区分「野兽之心 / Heart of the Beast」这类同名影片
  const original = titles.find((candidate) => candidate !== title) || '';
  const info: DoubanInfo = {
    doubanId: id,
    title,
    year,
    rating: ratingOf(record.rating),
    votes: votesOf(record.rating) ?? commaVotes(record.ratings_count ?? record.rating_count ?? record.votes ?? record.numRaters),
    genres: '',
    overview: '',
    posterUrl: img ? largeDoubanPoster(img) : undefined,
  };
  if (original && original !== title) info.originalTitle = original;
  if (/^[A-Za-z]/.test(original) && !hasChinese(original)) info.englishTitle = original;
  return info;
}

/** 在豆瓣候选条目里挑选最匹配的一项：年份优先，其次有评分、有中文片名 */
export function pickDoubanInfo(
  entries: unknown[],
  year?: string,
  normalize: (entry: unknown) => DoubanInfo | null = doubanInfoFromSuggestEntry,
): DoubanInfo | null {
  if (!Array.isArray(entries) || entries.length === 0) return null;
  const scored = entries
    .map((entry) => ({ info: normalize(entry), entry }))
    .filter((item): item is { info: DoubanInfo; entry: unknown } => !!item.info)
    .map(({ info }) => {
      let score = 0;
      if (year && info.year === year) score += 5;
      if (hasChinese(info.title)) score += 3;
      if (info.rating) score += 2;
      if (info.overview) score += 1;
      if (info.genres) score += 1;
      return { info, score };
    })
    .sort((a, b) => b.score - a.score);
  return scored[0]?.info ?? null;
}
