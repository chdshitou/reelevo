import { isPlaceholderTitle, hasChineseValue, preferredChineseTitle, LOCALIZED_MEDIA_FIELDS } from './media-title';
/** 展示按整剧合并；资料读取仍按季处理，避免各季评分互相覆盖。 */
import { groupSearchHits, groupMediaHit, MEDIA_FIELDS, type SearchResultGroup } from './search-groups';
import type { SearchHit } from './site-query';
import { parseTitleMeta } from './torrent-detail';
import { parseTitleYear } from './tmdb';
import { seriesTitle } from './media-selection';
import { applyMediaInfo, type MediaInfo } from './media-info';

export function seasonNumber(hit: SearchHit): number | undefined {
  return parseTitleMeta(hit.title).season ?? hit.season;
}
export function firstSeasonHits(group: SearchResultGroup): SearchHit[] {
  return group.hits.filter(hit => seasonNumber(hit) === 1 && !/\bS\d+\s*[-~–]\s*S?\d+/i.test(hit.title));
}

function tvGroup(group: SearchResultGroup): boolean {
  return group.hits.some(hit => seasonNumber(hit) != null || hit.mediaType === 'tv' || /\/tv\/\d+/.test(hit.tmdbUrl ?? ''));
}
function identity(group: SearchResultGroup) {
  const tmdb = new Set<string>(), imdb = new Set<string>(), names = new Set<string>();
  for (const hit of group.hits) {
    const id = hit.tmdbUrl?.match(/\/tv\/(\d+)/)?.[1];
    if (id) tmdb.add(id);
    if (hit.imdbId) imdb.add(hit.imdbId.toLowerCase());
    for (const title of [parseTitleYear(hit.title).name, hit.titleOriginal, hit.titleZh]) {
      if (title && !isPlaceholderTitle(title)) names.add(seriesTitle(title).toLowerCase().replace(/[\s._-]+/g, ' ').trim());
    }
  }
  return { tmdb, imdb, names };
}
const overlaps = (a: Set<string>, b: Set<string>) => [...a].some(value => b.has(value));
const conflicts = (a: Set<string>, b: Set<string>) => a.size > 0 && b.size > 0 && !overlaps(a, b);

export function groupDisplayHits(hits: SearchHit[]): SearchResultGroup[] {
  const groups = groupSearchHits(hits);
  const parent = groups.map((_, index) => index);
  const ids = groups.map(identity);
  const find = (index: number): number => parent[index] === index ? index : (parent[index] = find(parent[index]!));
  for (let a = 0; a < groups.length; a++) {
    if (!tvGroup(groups[a]!)) continue;
    for (let b = a + 1; b < groups.length; b++) {
      if (!tvGroup(groups[b]!)) continue;
      const ra = find(a), rb = find(b);
      if (ra === rb) continue;
      const left = ids[ra]!, right = ids[rb]!;
      if (conflicts(left.tmdb, right.tmdb)) continue;
      const sharedTmdb = overlaps(left.tmdb, right.tmdb);
      const sharedImdb = overlaps(left.imdb, right.imdb);
      if (!sharedTmdb && !sharedImdb && (conflicts(left.imdb, right.imdb) || !overlaps(left.names, right.names))) continue;
      // 无共同编号时，同季同名但年份互斥仍可能是重拍剧。
      if (!sharedTmdb && !sharedImdb) {
        const rowsA = groups.flatMap((group, index) => find(index) === ra ? group.hits : []);
        const rowsB = groups.flatMap((group, index) => find(index) === rb ? group.hits : []);
        const collision = rowsA.some(x => rowsB.some(y => seasonNumber(x) === seasonNumber(y)
          && parseTitleYear(x.title).year && parseTitleYear(y.title).year
          && parseTitleYear(x.title).year !== parseTitleYear(y.title).year));
        if (collision) continue;
      }
      parent[rb] = ra;
      for (const key of ['tmdb', 'imdb', 'names'] as const) for (const value of right[key]) left[key].add(value);
    }
  }
  const buckets = new Map<number, SearchResultGroup[]>();
  groups.forEach((group, index) => { const root = find(index); buckets.set(root, [...(buckets.get(root) ?? []), group]); });
  const used = new Set<string>();
  return [...buckets.values()].map(parts => {
    if (!tvGroup(parts[0]!)) return parts[0]!;
    const all = parts.flatMap(group => group.hits);
    const keyBase = `series:${parseTitleYear(all[0]!.title).name.toLowerCase()}`;
    let key = keyBase, suffix = 2;
    while (used.has(key)) key = `${keyBase}#${suffix++}`;
    used.add(key);
    return { key, primary: parts[0]!.primary, hits: all, siteCount: new Set(all.map(hit => hit.siteId)).size, series: true };
  });
}

/** 上方整剧资料只用第一季的评分，不用后续季评分补空。 */
export function seriesMediaHit(group: SearchResultGroup): SearchHit {
  if (!group.series) return groupMediaHit(group);
  const first = firstSeasonHits(group);
  const display = groupMediaHit(first.length ? { ...group, primary: first[0]!, hits: first } : group);
  if (!first.length) {
    display.doubanId = undefined; display.doubanRating = undefined; display.doubanVotes = undefined;
    display.imdbRating = undefined; display.imdbVotes = undefined; display.externalRatings = undefined;
    display.year = undefined; display.releaseDate = undefined; display.overview = undefined;
    display.titleSource = display.tmdbUrl ? 'tmdb' : 'site';
  }
  const info = group.hits.find(hit => hit.seriesInfo)?.seriesInfo;
  if (info) {
    const combined: MediaInfo = { mediaType: 'tv' };
    for (const field of MEDIA_FIELDS) if (display[field] != null) Object.assign(combined, { [field]: display[field] });
    for (const [field, value] of Object.entries(info)) {
      if (value == null || (Array.isArray(value) && !value.length) || (field === 'titleSource' && !info.titleZh)) continue;
      if (LOCALIZED_MEDIA_FIELDS.has(field) && hasChineseValue(display[field as keyof SearchHit]) && !hasChineseValue(value)) continue;
      Object.assign(combined, { [field]: value });
    }
    applyMediaInfo(display, combined);
  }
  // 评分固定第一季，中文名称可由同一作品其它季的可靠资料补齐。
  const localized = preferredChineseTitle([
    { title: display.titleZh, source: display.titleSource },
    ...group.hits.flatMap(hit => [
      { title: hit.titleZh, source: hit.titleSource },
      { title: hit.seriesInfo?.titleZh, source: hit.seriesInfo?.titleSource },
      { title: hit.groupTitle, source: 'site' as const },
    ]),
  ]);
  if (localized) { display.titleZh = localized.title; display.titleSource = localized.source; }
  for (const field of ['countries', 'languages'] as const) {
    if (!hasChineseValue(display[field])) {
      const chinese = group.hits.find(hit => hasChineseValue(hit[field]));
      if (chinese) display[field] = chinese[field];
    }
  }
  display.titleZh = display.titleZh ? seriesTitle(display.titleZh) : undefined;
  display.titleOriginal = display.titleOriginal ? seriesTitle(display.titleOriginal) : undefined;
  display.titleEnglish = display.titleEnglish ? seriesTitle(display.titleEnglish) : undefined;
  display.mediaType = 'tv'; display.season = undefined; display.episode = undefined; display.episodeCount = undefined;
  const start = Number(display.year);
  const years = group.hits.map(hit => parseTitleYear(hit.title).year).filter((year): year is number => !!year);
  const end = years.length ? Math.max(...years) : start;
  if (start && end > start) display.year = `${start}–${end}`;
  return display;
}
