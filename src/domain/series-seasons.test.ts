import { describe, it, expect } from 'vitest';
import { groupSearchHits } from './search-groups';
import { seriesSeasonSummaries } from './series-seasons';
import type { SearchHit } from './site-query';
const hit = (season: string, site: string, id: string, seeds = '10'): SearchHit => ({ siteId: site, siteName: site, title: `Severance.${season}.1080p.WEB-DL`, titleZh: '人生切割术', imdbId: 'tt11280740', doubanId: id, link: `https://${site}.example/${season}`, seeders: seeds, mediaType: 'tv' });
describe('跨季资源汇总', () => {
 it('豆瓣分季 ID 分开，IMDb 整剧 ID 相同也能汇总', () => {
  const groups = groupSearchHits([hit('S01', 'a', '1'), hit('S02', 'a', '2', '1.2k'), hit('S02', 'b', '2')]);
  expect(groups).toHaveLength(2);
  const summary = [...seriesSeasonSummaries(groups).values()][0]!;
  expect(summary).toMatchObject({ seasonCount: 2, count: 3, sites: 2 });
  expect(summary.seasons.map(row => [row.label, row.count, row.sites, row.seeders])).toEqual([['第1季', 1, 1, 10], ['第2季', 2, 2, 1210]]);
 });
 it('跨季合集单列，每条资源只计一次', () => {
  const groups = groupSearchHits([hit('S01', 'a', '1'), hit('S01-S03', 'b', '1')]);
  expect(groups).toHaveLength(2);
  const summary = [...seriesSeasonSummaries(groups).values()][0]!;
  expect(summary).toMatchObject({ seasonCount: 3, count: 2 });
  expect(summary.seasons.map(row => row.label)).toEqual(['第1季', '第1–3季合集']);
  expect(summary.seasons.reduce((sum, row) => sum + row.count, 0)).toBe(2);
 });
 it('共享豆瓣编号仍保持不同季的资料分组', () => {
  expect(groupSearchHits([hit('S01', 'a', '1'), hit('S02', 'b', '1')])).toHaveLength(2);
 });
 it('不把同名不同 IMDb ID 的剧合并，也不显示单季汇总', () => {
  const rows = [hit('S01', 'a', '1'), { ...hit('S02', 'b', '2'), imdbId: 'tt9999999' }];
  expect(seriesSeasonSummaries(groupSearchHits(rows)).size).toBe(0);
 });
});
