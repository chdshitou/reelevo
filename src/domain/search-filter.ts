/**
 * 聚合搜索结果的筛选维度：站点 / 资源来源 / 字幕 / 分辨率 / 制作组。
 * 纯函数，UI（window 面板）与单测共用。
 */

import type { SearchHit } from './site-query';

export interface SearchFilters {
  /** 站点 id 列表，空 = 全部站点（多选） */
  siteIds: string[];
  /** 分辨率，多选 */
  resolution: string[];
  /** 资源来源，多选 */
  source: string[];
  /** 字幕类别，多选；可含 '无字幕' */
  subtitle: string[];
  /** 制作组（精确匹配，多选） */
  group: string[];
}

export const EMPTY_FILTERS: SearchFilters = {
  siteIds: [],
  resolution: [],
  source: [],
  subtitle: [],
  group: [],
};

/** 筛选是否处于默认（未筛选）状态 */
export function isFilterEmpty(filters: SearchFilters): boolean {
  return filters.siteIds.length === 0
    && filters.resolution.length === 0
    && filters.source.length === 0
    && filters.subtitle.length === 0
    && filters.group.length === 0;
}

export function filterHits(hits: SearchHit[], filters: SearchFilters): SearchHit[] {
  return hits.filter((hit) => {
    if (filters.siteIds.length > 0 && !filters.siteIds.includes(hit.siteId)) return false;
    if (filters.resolution.length > 0 && !(hit.resolution && filters.resolution.includes(hit.resolution))) return false;
    if (filters.source.length > 0 && !(hit.source && filters.source.includes(hit.source))) return false;
    if (filters.subtitle.length > 0) {
      const sub = hit.subtitle ?? '';
      const wantNone = filters.subtitle.includes('无字幕');
      const cats = filters.subtitle.filter((value) => value !== '无字幕');
      const matchNone = wantNone && !sub;
      const matchCat = cats.length > 0 && cats.includes(sub);
      if (!matchNone && !matchCat) return false;
    }
    if (filters.group.length > 0 && !(hit.group && filters.group.includes(hit.group))) return false;
    return true;
  });
}

export interface SiteOption {
  id: string;
  name: string;
  count: number;
}

export interface FacetOptions {
  sites: SiteOption[];
  resolutions: string[];
  sources: string[];
  groups: string[];
  subtitles: string[];
}

function uniqueSorted(values: Array<string | undefined>): string[] {
  const set = new Set<string>();
  for (const value of values) if (value) set.add(value);
  return [...set].sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

/** 从当前结果里汇总可选的筛选项（供下拉框） */
export function facetOptions(hits: SearchHit[]): FacetOptions {
  const siteCount = new Map<string, SiteOption>();
  for (const hit of hits) {
    const option = siteCount.get(hit.siteId);
    if (option) option.count += 1;
    else siteCount.set(hit.siteId, { id: hit.siteId, name: hit.siteName, count: 1 });
  }
  return {
    sites: [...siteCount.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN')),
    resolutions: uniqueSorted(hits.map((hit) => hit.resolution)),
    sources: uniqueSorted(hits.map((hit) => hit.source)),
    groups: uniqueSorted(hits.map((hit) => hit.group)),
    subtitles: hits.some((hit) => !hit.subtitle)
      ? ['无字幕', ...uniqueSorted(hits.map((hit) => hit.subtitle))]
      : uniqueSorted(hits.map((hit) => hit.subtitle)),
  };
}
