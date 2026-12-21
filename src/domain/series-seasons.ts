import { seriesMediaHit } from './series-display';
import type { SearchHit } from './site-query';
import { displayCount, groupMediaHit, type SearchResultGroup } from './search-groups';
import { parseTitleMeta } from './torrent-detail';
import { parseTitleYear } from './tmdb';
import { seriesTitle } from './media-selection';

export interface SeasonSummary {
  label: string;
  seasons: number[];
  count: number;
  sites: number;
  seeders?: number;
  partialSeeders: boolean;
  target: string;
  key: string;
}
export interface SeriesSummary {
  title: string;
  seasonCount: number;
  count: number;
  sites: number;
  seasons: SeasonSummary[];
}

export function seasonLabel(hit: SearchHit): { key: string; label: string; seasons: number[] } | null {
  const range = hit.title.match(/\bS(\d{1,3})\s*[-~–]\s*S?(\d{1,3})\b/i);
  if (range) {
    const start = Number(range[1]), end = Number(range[2]);
    if (end > start && end - start < 100) return { key: `range:${start}-${end}`, label: `第${start}–${end}季合集`, seasons: Array.from({ length: end - start + 1 }, (_, i) => start + i) };
  }
  const meta = parseTitleMeta(hit.title);
  const season = meta.season ?? hit.season;
  if (season != null) return { key: `season:${season}`, label: season === 0 ? '特别篇' : `第${season}季`, seasons: [season] };
  if (meta.mediaType === 'tv' || hit.mediaType === 'tv') return { key: 'unknown', label: '未标明季号', seasons: [] };
  return null;
}

/** 汇总本次结果中的季；跨季合集单列，不重复计入各单季的资源数。 */
export function seriesSeasonSummaries(groups: SearchResultGroup[]): Map<string, SeriesSummary> {
  const series = new Map<string, { title: string; hits: SearchHit[]; groups: Set<string>; buckets: Map<string, { label: string; seasons: number[]; hits: SearchHit[]; target: string }> }>();
  for (const group of groups) {
    const media = seriesMediaHit(group);
    for (const hit of group.hits) {
      const season = seasonLabel(hit);
      if (!season) continue;
      const title = seriesTitle(media.titleZh || parseTitleYear(media.titleOriginal || hit.title).name);
      const tmdb = (media.tmdbUrl || hit.tmdbUrl)?.match(/\/tv\/(\d+)/)?.[1];
      const key = tmdb ? `tmdb:${tmdb}` : (media.imdbId || hit.imdbId) ? `imdb:${(media.imdbId || hit.imdbId)!.toLowerCase()}` : `name:${title.toLowerCase().replace(/\s+/g, ' ')}`;
      let item = series.get(key);
      if (!item) { item = { title, hits: [], groups: new Set(), buckets: new Map() }; series.set(key, item); }
      item.hits.push(hit); item.groups.add(group.key);
      let bucket = item.buckets.get(season.key);
      if (!bucket) { bucket = { label: season.label, seasons: season.seasons, hits: [], target: group.key }; item.buckets.set(season.key, bucket); }
      bucket.hits.push(hit);
    }
  }
  const result = new Map<string, SeriesSummary>();
  for (const item of series.values()) {
    const allSeasons = new Set([...item.buckets.values()].flatMap(bucket => bucket.seasons));
    if (allSeasons.size < 1 || (allSeasons.size < 2 && !groups.some(group => group.series && item.groups.has(group.key)))) continue;
    const summary: SeriesSummary = {
      title: item.title, seasonCount: allSeasons.size, count: item.hits.length, sites: new Set(item.hits.map(hit => hit.siteId)).size,
      seasons: [...item.buckets.entries()].map(([key, value]) => ({ ...value, key })).sort((a, b) => Number(a.seasons.length > 1) - Number(b.seasons.length > 1) || (a.seasons[0] ?? Infinity) - (b.seasons[0] ?? Infinity)).map(bucket => ({
        key: bucket.key, label: bucket.label, seasons: bucket.seasons, count: bucket.hits.length, sites: new Set(bucket.hits.map(hit => hit.siteId)).size,
        seeders: bucket.hits.some(hit => hit.seeders != null) ? bucket.hits.reduce((sum, hit) => sum + displayCount(hit.seeders), 0) : undefined,
        partialSeeders: bucket.hits.some(hit => hit.seeders == null), target: bucket.target,
      })),
    };
    for (const key of item.groups) result.set(key, summary);
  }
  return result;
}
