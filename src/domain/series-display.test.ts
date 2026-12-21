import { describe, it, expect } from 'vitest';
import { groupDisplayHits, seriesMediaHit } from './series-display';
import { groupSearchHits } from './search-groups';
import type { SearchHit } from './site-query';
const row = (season: number, rating: string, seeders = '10'): SearchHit => ({ siteId: 'a', siteName: 'A', title: `Severance S0${season} ${season === 1 ? 2022 : 2025} 1080p WEB-DL`, titleZh: `人生切割术 第${season}季`, imdbId: 'tt11280740', doubanId: season === 1 ? '11111' : '22222', tmdbUrl: 'https://www.themoviedb.org/tv/95396', doubanRating: rating, doubanVotes: '10000', year: season === 1 ? '2022' : '2025', mediaType: 'tv', titleSource: 'douban', link: `https://a.example/${season}`, seeders });
describe('整剧卡片', () => {
 it('展示只合成一张卡，分季资料与种子记录保持独立', () => {
  const rows = [row(1, '9.1', '5'), row(2, '8.6', '213')];
  expect(groupSearchHits(rows)).toHaveLength(2);
  const groups = groupDisplayHits(rows);
  expect(groups).toHaveLength(1);
  expect(groups[0]?.hits).toHaveLength(2);
  expect(seriesMediaHit(groups[0]!)).toMatchObject({ titleZh: '人生切割术', doubanRating: '9.1', year: '2022–2025', mediaType: 'tv' });
  expect(seriesMediaHit(groups[0]!).season).toBeUndefined();
  expect(rows.map(hit => hit.doubanRating)).toEqual(['9.1', '8.6']);
  expect(rows.map(hit => hit.seeders)).toEqual(['5', '213']);
 });
 it('只有第二季时不拿第二季评分冒充第一季评分', () => {
  const hit = row(2, '8.6');
  const group = groupDisplayHits([hit])[0]!;
  expect(seriesMediaHit(group).doubanRating).toBeUndefined();
  hit.seriesInfo = { mediaType: 'tv', season: 1, titleZh: '人生切割术 第一季', year: '2022', doubanId: '11111', doubanRating: '9.1', doubanVotes: '10000' };
  expect(seriesMediaHit(group)).toMatchObject({ titleZh: '人生切割术', year: '2022–2025', doubanRating: '9.1' });
  expect(hit.doubanRating).toBe('8.6');
 });
 it('没有跨站编号时同剧不同季仍按基础剧名汇总', () => {
  const rows = [row(1, '9.1'), row(2, '8.6')].map(hit => ({ ...hit, tmdbUrl: undefined, imdbId: undefined }));
  expect(groupDisplayHits(rows)).toHaveLength(1);
 });
 it('同名电影及不同编号的重拍剧保持独立', () => {
  const rows = [row(1, '9.1'), row(2, '8.6'), { ...row(1, '7'), tmdbUrl: 'https://www.themoviedb.org/tv/9999', imdbId: 'tt9999999', doubanId: '33333', link: 'https://b.example/1' }, { ...row(1, '6'), title: 'Severance 2006 1080p BluRay', mediaType: 'movie' as const, tmdbUrl: 'https://www.themoviedb.org/movie/5072', imdbId: 'tt0464196', doubanId: '44444' }];
  expect(groupDisplayHits(rows)).toHaveLength(3);
 });
});

it('第一季补读的部分结果不清空已有第一季评分和片名', () => {
 const first = row(1, '9.1');
 first.seriesInfo = { mediaType: 'tv', posterUrl: 'https://img.example/poster.jpg' };
 const display = seriesMediaHit(groupDisplayHits([first, row(2, '8.6')])[0]!);
 expect(display).toMatchObject({ titleZh: '人生切割术', doubanRating: '9.1', posterUrl: 'https://img.example/poster.jpg' });
});

it('第一季缺中文名时从其它季补中文名，评分仍取第一季', () => {
 const first = { ...row(1, '9.1'), titleZh: undefined, titleOriginal: 'Severance', titleSource: 'tmdb' as const };
 const second = row(2, '8.6');
 const display = seriesMediaHit(groupDisplayHits([first, second])[0]!);
 expect(display).toMatchObject({ titleZh: '人生切割术', titleOriginal: 'Severance', doubanRating: '9.1' });
});

it('英文整剧补读不覆盖中文名和中文地区语言', () => {
 const first = { ...row(1, '9.1'), countries: ['美国'], languages: ['英语'] };
 first.seriesInfo = { mediaType: 'tv', titleZh: 'Severance', titleSource: 'douban', countries: ['United States'], languages: ['English'], doubanRating: '9.1' };
 const display = seriesMediaHit(groupDisplayHits([first, row(2, '8.6')])[0]!);
 expect(display).toMatchObject({ titleZh: '人生切割术', countries: ['美国'], languages: ['英语'], doubanRating: '9.1' });
});
