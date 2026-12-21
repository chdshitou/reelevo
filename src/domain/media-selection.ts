import { stripSeasonSuffix } from './torrent-detail';
import type { DoubanInfo } from './douban';
import type { SearchHit } from './site-query';

export function mediaTitleHref(hit: SearchHit): string | undefined {
  const source = hit.titleSource === 'site' ? null : mediaSource({
    doubanId: hit.titleSource === 'tmdb' ? undefined : hit.doubanId,
    tmdbUrl: hit.titleSource === 'douban' ? undefined : hit.tmdbUrl,
  });
  if (source) return source.url;
  try {
    const url = new URL(hit.link);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : undefined;
  } catch { return undefined; }
}

export function mediaSource(info: { doubanId?: string; tmdbUrl?: string }): { kind: 'douban' | 'tmdb'; label: string; url: string } | null {
  if (info.doubanId && /^\d+$/.test(info.doubanId)) {
    return { kind: 'douban', label: '豆', url: `https://movie.douban.com/subject/${info.doubanId}/` };
  }
  if (info.tmdbUrl && /^https:\/\/www\.themoviedb\.org\/(movie|tv)\/\d+\/?$/.test(info.tmdbUrl)) {
    return { kind: 'tmdb', label: 'TMDB', url: info.tmdbUrl };
  }
  return null;
}

export function preciseMediaTitle(info: DoubanInfo): { title: string; chinese: boolean; fallback: boolean } {
  const language = (info.originalLanguage || info.languages?.[0] || '').trim().toLowerCase();
  const chinese = /^(?:zh|cmn|yue|nan|hak|wuu)(?:[-_]|$)|汉语|漢語|普通话|普通話|国语|國語|粤语|粵語|闽南|閩南|客家|上海话|上海話|^chinese$|^mandarin$|^cantonese$/.test(language);
  const preferred = (chinese ? info.englishTitle : info.originalTitle)?.trim();
  return { title: preferred || info.originalTitle?.trim() || info.englishTitle?.trim() || info.title.trim(), chinese, fallback: !preferred };
}

/** 全部季只去掉季集后缀，不带某一季的上映年份。 */
export function preciseMediaQuery(info: DoubanInfo, allSeasons = false): string {
  const title = preciseMediaTitle(info).title;
  if (!allSeasons) return [title, info.year].filter(Boolean).join(' ');
  return seriesTitle(title);
}

export function seriesTitle(title: string): string {
  return stripSeasonSuffix(title.replace(/[._]/g, ' '))
    .replace(/[\s-]+S\d{1,3}(?:E\d{1,3})?\s*$/i, '')
    .replace(/[\s-]+Seasons?\s*\d{1,3}(?:\s*[-–]\s*\d{1,3})?\s*$/i, '')
    .trim();
}
