import { hasChineseValue } from './media-title';
import type { MediaFacts } from './media-facts';
/**
 * TMDB 影片信息匹配领域层：从资源发布名解析出片名/年份，
 * 并在 TMDB 搜索结果里挑选最匹配的一项。纯函数、可测；网络 IO 在 browser 层。
 */

import type { CastMember } from './douban';

export interface TmdbInfo extends MediaFacts {
  title: string;
  /** 原片名（TMDB original_title / original_name），豆瓣缺原片名时兜底 */
  originalTitle?: string;
  englishTitle?: string;
  originalLanguage?: string;
  casts?: CastMember[];
  year?: number;
  overview: string;
  posterUrl: string | null;
  backdropUrl: string | null;
  rating?: number;
  mediaType: 'movie' | 'tv';
  /** 影片类别（斜杠分隔中文，由 genre_ids 映射，供豆瓣缺类别时兜底） */
  genres?: string;
  tmdbUrl?: string;
}

export function enrichTmdbInfo(info: TmdbInfo, payload: unknown): TmdbInfo {
  const detail = payload as {
    original_language?: string;
    production_countries?: Array<{ name?: string; iso_3166_1?: string }>;
    spoken_languages?: Array<{ name?: string; iso_639_1?: string }>;
    runtime?: number;
    episode_run_time?: number[];
    release_date?: string;
    first_air_date?: string;
    credits?: { crew?: Array<{ name?: string; job?: string; department?: string }>; cast?: Array<{ name?: string; original_name?: string; character?: string; profile_path?: string }> };
    translations?: { translations?: Array<{ iso_639_1?: string; iso_3166_1?: string; data?: { title?: string; name?: string; overview?: string } }> };
  } | null;
  if (!detail) return info;
  const chineseTranslations = detail.translations?.translations?.filter(entry => entry.iso_639_1 === 'zh') ?? [];
  const regionRank = (region: string | undefined) => region === 'CN' ? 0 : region === 'SG' ? 1 : 2;
  chineseTranslations.sort((a, b) => regionRank(a.iso_3166_1) - regionRank(b.iso_3166_1));
  const chinese = chineseTranslations.find(entry => hasChineseValue(entry.data?.title || entry.data?.name));
  const chineseTitle = chinese?.data?.title || chinese?.data?.name;
  const chineseOverview = chineseTranslations.find(entry => hasChineseValue(entry.data?.overview))?.data?.overview;
  const localizedName = (code: string | undefined, type: 'region' | 'language', fallback: string) => {
    if (!code) return fallback;
    try {
      const name = new Intl.DisplayNames(['zh-CN'], { type }).of(code);
      return name && name !== code ? name : fallback;
    } catch { return fallback; }
  };
  const translations = detail.translations?.translations?.filter((entry) => entry.iso_639_1 === 'en') ?? [];
  const english = translations.find((entry) => entry.iso_3166_1 === 'US') ?? translations[0];
  const englishTitle = english?.data?.title || english?.data?.name
    || (detail.original_language === 'en' ? info.originalTitle : undefined);
  const casts = detail.credits?.cast?.filter((cast) => cast.name).slice(0, 12).map((cast) => ({
    name: cast.name!,
    nameEn: cast.original_name && cast.original_name !== cast.name ? cast.original_name : undefined,
    role: cast.character || undefined,
    avatar: cast.profile_path ? `https://image.tmdb.org/t/p/w185${cast.profile_path}` : undefined,
  }));
  const names = (jobs: string[]) => [...new Set((detail.credits?.crew ?? []).filter((person) => jobs.includes(person.job ?? '')).map((person) => person.name).filter((name): name is string => !!name))];
  const runtime = detail.runtime || detail.episode_run_time?.[0];
  return { ...info,
    title: hasChineseValue(info.title) ? info.title : (hasChineseValue(chineseTitle) ? chineseTitle! : info.title),
    overview: hasChineseValue(info.overview) ? info.overview : (hasChineseValue(chineseOverview) ? chineseOverview! : info.overview),
    countries: detail.production_countries?.map((country) => localizedName(country.iso_3166_1, 'region', country.name ?? '')).filter(Boolean),
    languages: detail.spoken_languages?.map((language) => localizedName(language.iso_639_1, 'language', language.name ?? '')).filter(Boolean),
    runtime: runtime ? `${runtime} 分钟` : undefined,
    releaseDate: detail.release_date || detail.first_air_date,
    directors: names(['Director']), writers: names(['Writer', 'Screenplay', 'Story']),
    originalLanguage: detail.original_language || info.originalLanguage, englishTitle: englishTitle || info.englishTitle, casts: casts?.length ? casts : undefined };
}

/**
 * 从 TMDB /find/<imdb_id> 响应里挑影片。
 * /find 把结果拆成 movie_results / tv_results 两个数组，且**都不带 media_type**
 * （pickTmdbResult 靠它过滤），这里补上再合并复用同一套打分。
 */
export function pickTmdbFindResult(payload: unknown): TmdbInfo | null {
  const box = payload as { movie_results?: unknown; tv_results?: unknown } | null;
  const movies = Array.isArray(box?.movie_results)
    ? (box!.movie_results as TmdbRawResult[]).map((item) => ({ ...item, media_type: 'movie' }))
    : [];
  const tvs = Array.isArray(box?.tv_results)
    ? (box!.tv_results as TmdbRawResult[]).map((item) => ({ ...item, media_type: 'tv' }))
    : [];
  return pickTmdbResult([...movies, ...tvs]);
}

/**
 * 把关键字里的 IMDb 编号替换成 TMDB 解析出的「片名 年份」，得到下发站点的检索词。
 * 各站检索都是标题文本匹配，tt 编号本身搜不到东西；替换后本地复核仍用原始
 * 关键字（含 tt 编号）保留 IMDb 冲突排除，两头都不丢。
 */
export function imdbKeywordToTitleKeyword(keyword: string, info: TmdbInfo): string {
  const label = [info.title, info.year ? String(info.year) : ''].filter(Boolean).join(' ');
  return keyword.replace(/\btt\d{6,9}\b/gi, label).replace(/\s+/g, ' ').trim();
}

/** TMDB genre_id → 中文类别名（电影与剧集常用，官方 stable list） */
const TMDB_GENRE_NAMES: Record<string, string> = {
  '28': '动作', '12': '冒险', '16': '动画', '35': '喜剧', '80': '犯罪', '99': '纪录',
  '18': '剧情', '10751': '家庭', '14': '奇幻', '36': '历史', '27': '恐怖', '10402': '音乐',
  '9648': '悬疑', '10749': '爱情', '878': '科幻', '10770': '电视电影', '53': '惊悚',
  '10752': '战争', '37': '西部', '10759': '动作冒险', '10762': '儿童', '10763': '新闻',
  '10764': '真人秀', '10765': '科幻', '10766': '肥皂剧', '10767': '脱口秀', '10768': '战争',
};

/** genre_ids 映射为斜杠分隔的中文类别；未覆盖的 id 忽略 */
export function tmdbGenreNames(ids: unknown): string | undefined {
  if (!Array.isArray(ids)) return undefined;
  const names = ids
    .map((id) => TMDB_GENRE_NAMES[String(id)])
    .filter((name): name is string => !!name);
  return names.length > 0 ? names.join('/') : undefined;
}

/** 从发布名解析片名与年份（用于 TMDB 检索） */
export function parseTitleYear(raw: string): { name: string; year?: number } {
  let text = raw.replace(/[._]/g, ' ').replace(/\s+/g, ' ').trim();
  // 先从完整发布名取年份，再截断季集/格式；S02、S02E01 和年份先后顺序不同不影响片名。
  const yearMatch = text.match(/\b(19\d{2}|20[0-2]\d)\b/);
  const year = yearMatch ? Number(yearMatch[1]) : undefined;
  const season = text.search(/\b(?:S\d{1,3}(?:E\d{1,3})?|Season\s*\d{1,3}|\d{1,3}x\d{1,3})\b|第\s*[0-9一二三四五六七八九十]{1,3}\s*季/i);
  const format = text.search(/\b(2160p|1080p|1080i|720p|480p|576p|4k|8k|uhd|bluray|blu-ray|bdrip|brrip|web-?dl|webrip|hdtv|remux|dvdrip|hdrip|x264|x265|h\.?264|h\.?265|hevc|avc)\b/i);
  const cuts = [season, yearMatch?.index ?? -1, format].filter(index => index > 0);
  if (cuts.length) text = text.slice(0, Math.min(...cuts));
  const name = text
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[(){}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { name, year };
}

interface TmdbRawResult {
  id?: number;
  title?: string;
  name?: string;
  genre_ids?: unknown;
  release_date?: string;
  first_air_date?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  vote_average?: number;
  media_type?: string;
  original_title?: string;
  original_name?: string;
  original_language?: string;
}

function imageUrl(path: string | null | undefined, size: string): string | null {
  return path ? `https://image.tmdb.org/t/p/${size}${path}` : null;
}

/** 在 TMDB /search/multi 结果里挑选最匹配的一项（年份优先，其次有海报/简介） */
export function pickTmdbResult(results: TmdbRawResult[] | undefined, year?: number): TmdbInfo | null {
  if (!Array.isArray(results) || results.length === 0) return null;
  const scored = results
    .filter((item): item is TmdbRawResult => !!item && (item.media_type === 'movie' || item.media_type === 'tv'))
    .map((item) => {
      const date = item.release_date ?? item.first_air_date ?? '';
      const itemYear = /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : undefined;
      let score = 0;
      if (year && itemYear === year) score += 5;
      if (item.poster_path) score += 2;
      if (item.overview) score += 1;
      if (item.vote_average) score += Math.min(1, item.vote_average / 10);
      return { item, itemYear, score };
    })
    .sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best) return null;
  const { item, itemYear } = best;
  const mediaType = item.media_type === 'tv' ? 'tv' : 'movie';
  const originalTitle = (item.original_title ?? item.original_name ?? '').trim();
  return {
    title: item.title ?? item.name ?? '',
    originalTitle: originalTitle || undefined,
    originalLanguage: item.original_language,
    englishTitle: item.original_language === 'en' ? originalTitle || undefined : undefined,
    year: itemYear,
    overview: item.overview ?? '',
    posterUrl: imageUrl(item.poster_path, 'w300'),
    backdropUrl: imageUrl(item.backdrop_path ?? item.poster_path, 'w780'),
    rating: item.vote_average,
    genres: tmdbGenreNames(item.genre_ids),
    mediaType,
    tmdbUrl: item.id ? `https://www.themoviedb.org/${mediaType}/${item.id}` : undefined,
  };
}
