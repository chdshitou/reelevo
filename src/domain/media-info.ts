import { isPlaceholderTitle, hasChineseValue } from './media-title';
import { MEDIA_FACT_KEYS, type MediaFacts } from './media-facts';
/**
 * 影片信息合并领域层：按优先级合并站点详情页、豆瓣、TMDB 三方数据。
 *
 * 优先级规范：
 *  - 海报：TMDB > 网站 > 豆瓣（列表海报统一用 TMDB 竖版图，缺省时逐级降级）；
 *  - 中文片名（副标题）：豆瓣 > TMDB > 网站译名/中文副标题 > 不显示；
 *  - 年份：豆瓣 > TMDB > 网站 > 标题识别；
 *  - 影片类别：豆瓣 > TMDB > 网站 > 不显示（IMDb 无类别数据，不做抓取）；
 *  - 影片简介：豆瓣 > TMDB > 网站中文 > 网站原始 > 不显示；
 *  - IMDb 评分与票数：网站详情页 > OMDb 检索（详情页没有时按片名/编号补，参考 douban-rating-master-lite）；
 *  - 豆瓣评分：网站详情页 > 豆瓣接口；
 */

import type { CastMember, DoubanInfo } from './douban';
import type { ImdbInfo } from './imdb';
import type { ExternalRatings } from './ratings';
import type { SearchHit } from './site-query';
import type { TmdbInfo } from './tmdb';
import {
  formatChineseSubtitle,
  hasChinese,
  stripSeasonSuffix,
  type TitleMeta,
  type TorrentDetail,
} from './torrent-detail';

export interface MediaInfo extends MediaFacts {
  posterUrl?: string;
  backdropUrl?: string;
  /** 海报加载失败时的备用地址（豆瓣海报） */
  posterFallbackUrl?: string;
  /** 归一后的中文片名（已去季后缀） */
  titleZh?: string;
  titleSource?: 'douban' | 'tmdb' | 'site';
  tmdbUrl?: string;
  /** 原片名（豆瓣 original_title > TMDB originalTitle > 站点副标题原文）：
   *  卡片里放在中文片名下方，参考 GPW 详情页的 MovieInfo-subTitle */
  titleOriginal?: string;
  titleEnglish?: string;
  year?: string;
  imdbId?: string;
  imdbRating?: string;
  imdbVotes?: string;
  /** 烂番茄 / Metacritic / Letterboxd 外部评分（三家独立，单家失败不影响其余） */
  externalRatings?: ExternalRatings;
  doubanId?: string;
  doubanRating?: string;
  doubanVotes?: string;
  genres?: string;
  genresSource?: 'douban' | 'tmdb' | 'site';
  overview?: string;
  overviewSource?: 'site' | 'douban' | 'tmdb';
  /** 拼装后的中文副标题；无中文片名时为 undefined（不显示） */
  subtitle?: string;
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
  episodeCount?: number;
  /** 主要演员（豆瓣 casts：照片 + 中英文名 + 角色）；TMDB / 站点暂无演员数据 */
  casts?: CastMember[];
}

/** 合并三方影片信息；douban / tmdb 可为 null（未配置或未命中） */
export function mergeMediaInfo(
  site: TorrentDetail,
  douban: DoubanInfo | null,
  tmdb: TmdbInfo | null,
  meta: TitleMeta,
  siteSubtitle?: string,
  imdb?: ImdbInfo | null,
  external?: ExternalRatings | null,
): MediaInfo {
  const info: MediaInfo = { mediaType: meta.mediaType };
  // 海报：TMDB 优先；无 TMDB 海报时按「网站 > 豆瓣」降级，并用下一级留作加载备用
  const tmdbPoster = tmdb?.posterUrl ?? undefined;
  info.posterUrl = tmdbPoster ?? site.posterUrl ?? douban?.posterUrl;
  info.backdropUrl = tmdb?.backdropUrl ?? undefined;
  info.posterFallbackUrl = tmdbPoster
    ? (site.posterUrl ?? douban?.posterUrl)
    : (site.posterUrl ? douban?.posterUrl : undefined);
  // 年份：豆瓣 > TMDB > 网站 > 标题识别
  const tmdbYear = tmdb?.year ? String(tmdb.year) : undefined;
  info.year = meta.mediaType === 'tv'
    ? douban?.year ?? meta.year ?? site.year ?? (meta.season == null || meta.season <= 1 ? tmdbYear : undefined)
    : douban?.year ?? tmdbYear ?? site.year ?? meta.year;
  info.season = meta.season;
  info.episode = meta.episode;
  info.episodeCount = meta.episodeCount;

  // IMDb：编号、评分、票数优先站点详情页；详情页没有（Unit3D 等站不给 IMDb 数据）时
  // 用 OMDb 检索结果兜底，顺带补上 imdbId 供评分标签跳转 IMDb 影片页
  info.imdbId = site.imdbId ?? imdb?.imdbId;
  info.imdbRating = site.imdbRating ?? imdb?.rating;
  info.imdbVotes = site.imdbVotes ?? imdb?.votes;

  // 外部影评站评分：单家失败不影响其余，整体缺失就不显示（评分标签逐个判断）
  info.externalRatings = external ?? undefined;

  // 豆瓣：编号与评分优先站点页面，接口数据兜底
  info.doubanId = site.doubanId ?? douban?.doubanId;
  info.tmdbUrl = tmdb?.tmdbUrl;
  info.doubanRating = site.doubanRating ?? douban?.rating;
  info.doubanVotes = site.doubanVotes ?? douban?.votes;

  const genreCandidates = [
    { value: douban?.genres, source: 'douban' as const },
    { value: tmdb?.genres, source: 'tmdb' as const },
    { value: site.genres, source: 'site' as const },
  ].filter(entry => !!entry.value);
  const genre = genreCandidates.find(entry => hasChineseValue(entry.value)) ?? genreCandidates[0];
  if (genre) { info.genres = genre.value; info.genresSource = genre.source; }

  // 有中文简介时优先中文；同语言仍按豆瓣、TMDB、站点排序。
  const overviews = [
    { value: douban?.overview, source: 'douban' as const },
    { value: tmdb?.overview, source: 'tmdb' as const },
    { value: site.overview, source: 'site' as const },
  ].filter(entry => !!entry.value);
  const overview = overviews.find(entry => hasChineseValue(entry.value)) ?? overviews[0];
  if (overview) { info.overview = overview.value; info.overviewSource = overview.source; }

  // 中文片名：豆瓣 > TMDB > 网站译名 > 网站中文副标题首段
  const doubanTitle = douban?.title && hasChinese(douban.title) ? douban.title : '';
  const tmdbTitle = tmdb?.title && hasChinese(tmdb.title) ? tmdb.title : '';
  const siteTitle = site.titleZh && hasChinese(site.titleZh) && !isPlaceholderTitle(site.titleZh) ? site.titleZh : '';
  const subtitleTitle = siteTitle || (siteSubtitle && hasChinese(siteSubtitle) ? firstCjkSegment(siteSubtitle) : '');
  const titleZh = doubanTitle || tmdbTitle || subtitleTitle;
  info.titleSource = doubanTitle ? 'douban' : tmdbTitle ? 'tmdb' : 'site';
  if (titleZh) {
    info.titleZh = stripSeasonSuffix(titleZh);
    info.subtitle = formatChineseSubtitle({ titleZh: info.titleZh, year: info.year }, meta) || undefined;
  }
  // 原片名：豆瓣 > TMDB > 站点副标题里的英文段（中文站常把「野兽之心 / Heart of the Beast」
  // 写在同一行副标题里，取不到豆瓣/TMDB 时至少有个原文可看）。与卡片主标题（中文片名，
  // 或豆瓣/TMDB 给出的片名）相同的值不显示，免得上下两行一模一样
  const originalTitle = douban?.originalTitle || tmdb?.originalTitle || siteTitleOriginal(siteSubtitle);
  const sameAsTitle = [info.titleZh, douban?.title, tmdb?.title].some((title) => !!title && title === originalTitle);
  if (originalTitle && !sameAsTitle) info.titleOriginal = originalTitle;
  info.titleEnglish = douban?.englishTitle || tmdb?.englishTitle;
  for (const key of MEDIA_FACT_KEYS) {
    const candidates = [douban?.[key], tmdb?.[key]].filter(value => value && (!Array.isArray(value) || value.length));
    const value = candidates.find(hasChineseValue) ?? candidates[0];
    if (value && (!Array.isArray(value) || value.length)) Object.assign(info, { [key]: value });
  }
  // 演员：只有豆瓣给（v2 接口的 casts 带头像与角色），其余来源没有就不显示整块
  info.casts = mergeCasts(douban?.casts, tmdb?.casts);
  return info;
}

function mergeCasts(primary?: CastMember[], fallback?: CastMember[]): CastMember[] | undefined {
  if (!primary?.length) return fallback;
  if (!fallback?.length) return primary;
  const normalize = (name: string): string => name.toLowerCase().replace(/[\s.·-]/g, '');
  const merged = primary.map((cast) => {
    const names = [cast.name, cast.nameEn].filter((name): name is string => !!name).map(normalize);
    const match = fallback.find((candidate) => [candidate.name, candidate.nameEn].some((name) => name && names.includes(normalize(name))));
    return match ? { ...cast, nameEn: cast.nameEn || match.nameEn || (match.name !== cast.name ? match.name : undefined),
      role: cast.role || match.role, avatar: cast.avatar || match.avatar,
      avatarFallback: cast.avatar && match.avatar !== cast.avatar ? match.avatar : undefined } : cast;
  });
  return merged.some((cast) => cast.avatar) ? merged : fallback;
}

/** 副标题原文里挑第一段中文内容（地区标注已清洗） */
function firstCjkSegment(text: string): string {
  const withoutFlags = text.replace(/\[[^\]]*\]/g, ' ');
  for (const segment of withoutFlags.split(/\s*[/｜|]\s*/)) {
    const cleaned = segment.replace(/[（(]\s*(?:台|港|陆|陸|美|日|韩|英)\s*[）)]/g, '').trim();
    if (hasChinese(cleaned)) return cleaned;
  }
  return '';
}

/** 站点副标题里的英文原片名：中文站常写成「中文名 / English Name」或「中文名 English Name」 */
function siteTitleOriginal(siteSubtitle?: string): string {
  if (!siteSubtitle) return '';
  const withoutFlags = siteSubtitle.replace(/\[[^\]]*\]/g, ' ');
  for (const segment of withoutFlags.split(/\s*[/｜|]\s*/)) {
    const cleaned = segment.replace(/[（(]\s*(?:台|港|陆|陸|美|日|韩|英)\s*[）)]/g, '').trim();
    // 只认「以拉丁字母开头且含空格或多个词」的段，避开版本号 / 编码串（HEVC / 1080p）
    if (/^[A-Za-z][A-Za-z'’\-.:]*(?:\s+[A-Za-z0-9][A-Za-z'’\-.:]*)+$/.test(cleaned)) return cleaned;
  }
  return '';
}

/** 把合并后的影片信息写回搜索结果记录（同一资源的多站记录共享一份信息） */
export function applyMediaInfo(hit: SearchHit, info: MediaInfo): SearchHit {
  for (const key of MEDIA_FACT_KEYS) {
    const value = info[key];
    if (value && (!Array.isArray(value) || value.length)) Object.assign(hit, { [key]: value });
  }
  hit.posterUrl = info.posterUrl || hit.posterUrl;
  if (info.backdropUrl) hit.backdropUrl = info.backdropUrl;
  hit.posterFallbackUrl = info.posterFallbackUrl || hit.posterFallbackUrl;
  hit.imdbId = info.imdbId;
  hit.imdbRating = info.imdbRating;
  hit.imdbVotes = info.imdbVotes;
  // 外部评分只增不减：本次没抓到（info 缺）时保留组内已有结果，别被一次空合并清掉
  if (info.externalRatings) hit.externalRatings = info.externalRatings;
  hit.doubanId = info.doubanId;
  hit.doubanRating = info.doubanRating;
  if (info.doubanVotes) hit.doubanVotes = info.doubanVotes;
  hit.titleZh = info.titleZh;
  hit.titleSource = info.titleSource;
  if (info.tmdbUrl) hit.tmdbUrl = info.tmdbUrl;
  // 原片名与演员只增不减：本次没抓到（info 缺）时保留组内已有结果，
  // 别被一次空合并冲掉（与 externalRatings 同一套「只增不减」原则）
  if (info.titleOriginal) hit.titleOriginal = info.titleOriginal;
  if (info.titleEnglish) hit.titleEnglish = info.titleEnglish;
  hit.subtitleZh = info.subtitle;
  hit.year = info.year;
  hit.mediaType = info.mediaType;
  hit.season = info.season;
  hit.episode = info.episode;
  hit.episodeCount = info.episodeCount;
  if (info.casts?.length) hit.casts = info.casts;
  hit.genres = info.genres;
  hit.genresSource = info.genresSource;
  hit.overview = info.overview;
  hit.overviewSource = info.overviewSource;
  return hit;
}

/** 是否尚未读取到任何站点侧影片信息（用于分批水合与「继续读取」提示） */
export function lacksMediaInfo(hit: SearchHit): boolean {
  return !hit.posterUrl && !hit.imdbId && !hit.titleZh;
}
