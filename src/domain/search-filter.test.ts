import { describe, expect, it } from 'vitest';
import { EMPTY_FILTERS, facetOptions, filterHits, isFilterEmpty, type SearchFilters } from './search-filter';
import type { SearchHit } from './site-query';

function hit(overrides: Partial<SearchHit> = {}): SearchHit {
  return { siteId: 'a', siteName: '葡萄', title: '某电影 2024 2160p WEB-DL 中字-Beauty', link: 'https://pt/details.php?id=1', ...overrides };
}

function filters(overrides: Partial<SearchFilters> = {}): SearchFilters {
  return { ...EMPTY_FILTERS, ...overrides };
}

describe('filterHits', () => {
  const hits = [
    hit({ siteId: 'a', siteName: '葡萄', title: '电影A 2160p WEB-DL 中字-Beauty', resolution: '2160P', source: 'WEB-DL', subtitle: '有字幕', group: 'Beauty' }),
    hit({ siteId: 'b', siteName: '柠檬', title: '剧集B 1080p HDTV', resolution: '1080P', source: 'HDTV', subtitle: undefined, group: 'ADE' }),
    hit({ siteId: 'a', siteName: '葡萄', title: '电影C 720p BluRay', resolution: '720P', source: 'BLURAY', subtitle: '有字幕', group: 'CMCT' }),
  ];

  it('默认不过滤', () => {
    expect(filterHits(hits, filters())).toHaveLength(3);
    expect(isFilterEmpty(filters())).toBe(true);
  });

  it('按站点筛选', () => {
    expect(filterHits(hits, filters({ siteIds: ['a'] })).map((item) => item.title)).toEqual(['电影A 2160p WEB-DL 中字-Beauty', '电影C 720p BluRay']);
    expect(isFilterEmpty(filters({ siteIds: ['a'] }))).toBe(false);
  });

  it('按分辨率/来源/字幕筛选', () => {
    expect(filterHits(hits, filters({ resolution: ['1080P'] }))).toHaveLength(1);
    expect(filterHits(hits, filters({ source: ['BLURAY'] }))).toHaveLength(1);
    expect(filterHits(hits, filters({ subtitle: ['无字幕'] })).map((item) => item.title)).toEqual(['剧集B 1080p HDTV']);
  });

  it('制作组支持多选精确匹配', () => {
    expect(filterHits(hits, filters({ group: ['Beauty'] })).map((item) => item.title)).toEqual(['电影A 2160p WEB-DL 中字-Beauty']);
    expect(filterHits(hits, filters({ group: ['Beauty', 'CMCT'] }))).toHaveLength(2);
    expect(filterHits(hits, filters({ group: ['beauty'] }))).toHaveLength(0);
  });

  it('分辨率/字幕支持多选（或）', () => {
    expect(filterHits(hits, filters({ resolution: ['1080P', '720P'] }))).toHaveLength(2);
    expect(filterHits(hits, filters({ subtitle: ['无字幕'] })).map((i) => i.title)).toEqual(['剧集B 1080p HDTV']);
  });

  it('多维度叠加', () => {
    expect(filterHits(hits, filters({ siteIds: ['a'], resolution: ['2160P'], subtitle: ['有字幕'] }))).toHaveLength(1);
    expect(filterHits(hits, filters({ siteIds: ['a'], resolution: ['720P'], subtitle: ['无字幕'] }))).toHaveLength(0);
  });
});

describe('facetOptions', () => {
  it('汇总站点与各维度可选项', () => {
    const options = facetOptions([
      hit({ siteId: 'a', resolution: '2160P', source: 'WEB-DL', group: 'Beauty' }),
      hit({ siteId: 'a', resolution: '2160P', source: 'BLURAY', group: 'CMCT' }),
      hit({ siteId: 'b', siteName: '柠檬', resolution: '1080P' }),
      hit({ siteId: 'a', siteName: '葡萄', resolution: '1080P', subtitle: '中文字幕' }),
    ]);
    expect(options.sites).toEqual([{ id: 'a', name: '葡萄', count: 3 }, { id: 'b', name: '柠檬', count: 1 }]);
    expect(options.resolutions).toEqual(['1080P', '2160P']);
    expect(options.sources).toEqual(['BLURAY', 'WEB-DL']);
    expect(options.groups).toEqual(['Beauty', 'CMCT']);
    expect(options.subtitles).toEqual(['无字幕', '中文字幕']);
  });
});
