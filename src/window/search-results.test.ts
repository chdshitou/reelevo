import { describe, it, expect } from 'vitest';
import { windowHtml } from './render';
import { createWindowState } from './state';
import type { SearchHit } from '../domain/site-query';
import { groupSearchHits, sortLedgerHits } from '../domain/search-groups';
import { mergeMediaInfo, applyMediaInfo } from '../domain/media-info';
import { doubanInfoFromApiEntry } from '../domain/douban';

const base: SearchHit = { siteId: 'a', siteName: 'Audiences', title: 'Clayface.2026.2160p.WEB-DL-DV', titleZh: '泥面人', imdbId: 'tt1234567', link: 'https://a.example/details.php?id=1', resolution: '2160p', source: 'WEB-DL', seeders: '0', leechers: '0', completed: '0', publishedAt: '2026-12-08', subtitleText: '中英双语字幕', promotion: '免费', official: true, doubanRating: '7.7', doubanVotes: '44000', imdbRating: '7.4', imdbVotes: '63000', externalRatings: { mtc: { critic: 58, user: 7.4, url: 'https://www.metacritic.com/movie/clayface/' } }, releaseDate: '2026-10-19', countries: ['美国'], languages: ['英语'], runtime: '109 分钟' };
const hits = [base, { ...base, siteId: 'b', siteName: 'B', link: 'https://b.example/details.php?id=2', seeders: '168', promotion: undefined, official: undefined }, { ...base, link: 'https://a.example/details.php?id=3', resolution: '1080p', seeders: undefined }];
function render(view = {}) {
 const state = createWindowState(); state.ready = true; state.section = 'search'; state.searchHits = hits;
 const group = groupSearchHits(hits)[0]!; state.resourceViews[group.key] = view;
 const doc = document.implementation.createHTMLDocument(); doc.body.innerHTML = windowHtml(state); return doc;
}
describe('聚合搜索资料和画质资源列表', () => {
 it('列头语义、跨站画质分组和真实零值', () => {
  const doc = render();
  expect([...doc.querySelectorAll('.ledger-head > *')].map(el => el.textContent?.replace('↓', ''))).toEqual(['资源信息', '体积', '做种', '下载中', '完成', '发布时间', '操作']);
  expect(doc.querySelectorAll('.resource-group')).toHaveLength(2);
  const first = doc.querySelector('.resource-group')!;
  expect(first.querySelector('summary')?.textContent).toContain('2160p / WEB-DL');
  expect([...first.querySelectorAll('.ledger-site-name')].map(el => el.textContent)).toEqual(['B', 'Audiences']);
  expect(doc.querySelector('[data-label="完成"]')?.textContent).toBe('0');
  expect(doc.querySelector('.icon-calendar')?.parentElement?.textContent).toBe('上映日期');
  for (const text of ['我的状态', '资料报错', '站内可见资源', '在种子页筛选']) expect(doc.body.textContent).not.toContain(text);
 });
 it('评分人数直接展示，MTC 分别标明影评人与用户的分数尺度', () => {
  const doc = render();
  expect(doc.querySelector('.rating.douban .votes')?.textContent).toBe('4.4万人');
  expect(doc.querySelector('.rating.imdb .votes')?.textContent).toBe('6.3万人');
  const rows = [...doc.querySelectorAll('.rating.mtc .mtc-score-line')];
  expect(rows.map(row => row.textContent)).toEqual(['影评人58/100', '用户7.4/10']);
  expect(doc.querySelector('.media-synopsis')?.parentElement?.className).toBe('media-card-main');
 });
 it('叠加筛选、副标题显隐、折叠和空状态', () => {
  const doc = render({ resolution: '2160p', free: true, official: true, hideSubtitle: true, collapsed: true });
  expect(doc.querySelectorAll('.ledger-row')).toHaveLength(1);
  expect(doc.querySelector('.ledger-subtitle')).toBeNull();
  expect(doc.querySelector('.resource-group')?.hasAttribute('open')).toBe(false);
  expect(render({ resolution: '720p' }).querySelector('.resource-empty')?.textContent).toContain('没有符合');
 });
 it('完成和发布时间排序保持输入不变', () => {
  const rows = [{ ...base, completed: '5', publishedAt: '2026-12-01' }, { ...hits[1]!, completed: '12', publishedAt: '2026-12-08' }];
  for (const key of ['completed', 'publishedAt'] as const) expect(sortLedgerHits(rows, { key, dir: 'desc' })[0]?.completed).toBe('12');
  expect(rows[0]?.completed).toBe('5');
 });
 it('豆瓣资料经合并写回搜索结果', () => {
  const douban = doubanInfoFromApiEntry({ id: '123', title: '泥面人', countries: ['美国'], languages: ['英语'], durations: ['109分钟'], pubdates: ['2026-10-19'], directors: [{ name: '导演' }], writers: [{ name: '编剧' }], aka: ['泥脸'] });
  const info = mergeMediaInfo({}, douban, null, { mediaType: 'movie', seasonPack: false });
  const result = applyMediaInfo({ ...base }, info);
  expect(result).toMatchObject({ countries: ['美国'], languages: ['英语'], runtime: '109分钟', releaseDate: '2026-10-19', directors: ['导演'], writers: ['编剧'], aliases: ['泥脸'] });
 });
});

describe('剧集季汇总展示', () => {
 it('在整剧卡片展示各季数量，默认只用第一季评分', () => {
  const state = createWindowState(); state.ready = true; state.section = 'search';
  state.searchHits = [
   { ...base, title: 'Severance.S01.1080p.WEB-DL', imdbId: 'tt11280740', doubanId: '11111', titleZh: '人生切割术', mediaType: 'tv', doubanRating: '9.1' },
   { ...base, link: 'https://a.example/2', title: 'Severance.S02.2160p.WEB-DL', imdbId: 'tt11280740', doubanId: '22222', titleZh: '人生切割术', mediaType: 'tv', doubanRating: '8.8' },
  ];
  const doc = document.implementation.createHTMLDocument(); doc.body.innerHTML = windowHtml(state);
  expect(doc.querySelectorAll('.media-card')).toHaveLength(1);
  expect(doc.querySelector('.resource-toolbar .season-summary')?.textContent).toContain('本次命中 2 季 · 2 条资源 · 1 个站点');
  expect([...doc.querySelectorAll('.media-card')].map(card => card.querySelector('.rating.douban .score')?.textContent).sort()).toEqual(['9.1']);
  expect(doc.querySelectorAll('.season-stat[data-resource-season]')).toHaveLength(3);
  expect(doc.querySelector('.media-season')).toBeNull();
 });
});

describe('Severance 同季卡片合并', () => {
 it('年份/季号位置变化和整剧年份不会生成重复第二季卡片', () => {
  const state = createWindowState(); state.ready = true; state.section = 'search';
  const tv = { ...base, imdbId: 'tt11280740', tmdbUrl: 'https://www.themoviedb.org/tv/95396', mediaType: 'tv' as const };
  state.searchHits = [
   { ...tv, title: 'Severance S01 1080p WEB-DL', link: 'https://a/s1', titleZh: '人生切割术', titleSource: 'tmdb', year: '2022' },
   { ...tv, title: 'Severance S02 1080p ATV WEB-DL DDP 5.1 Atmos H.264-NTb', link: 'https://a/s2', titleZh: '（匿名）', titleSource: 'site', year: '2022', seeders: '213' },
   { ...tv, title: 'Severance 2025 S02 Complete 2160p WEB-DL', link: 'https://b/s2', titleZh: '人生切割术', titleSource: 'douban', year: '2025', doubanId: '22222', seeders: '4' },
   { ...base, title: 'Severance 2006 1080p BluRay', link: 'https://a/movie', titleZh: '断头气', year: '2006', imdbId: 'tt0464196', tmdbUrl: 'https://www.themoviedb.org/movie/5072' },
  ];
  const doc = document.implementation.createHTMLDocument(); doc.body.innerHTML = windowHtml(state);
  const cards = [...doc.querySelectorAll('.media-card')];
  expect(cards).toHaveLength(2);
  expect(cards.map(card => card.querySelector('.media-title')?.textContent).sort()).toEqual(['人生切割术', '断头气'].sort());
  const second = cards.find(card => card.textContent?.includes('分季列表'))!;
  expect(second.querySelectorAll('.ledger-row')).toHaveLength(3);
  expect(second.querySelector('.media-year')?.textContent).toBe('(2022–2025)');
  expect(second.querySelector('.season-summary')?.textContent).toContain('3 条资源');
 });
});

it('整剧主标题优先中文，第一季英文资料和评分仍可共存', () => {
 const state = createWindowState(); state.ready = true; state.section = 'search';
 const tv = { ...base, imdbId: 'tt11280740', tmdbUrl: 'https://www.themoviedb.org/tv/95396', mediaType: 'tv' as const, titleOriginal: 'Severance', seriesInfoChecked: true };
 state.searchHits = [
  { ...tv, title: 'Severance S01 2022 1080p WEB-DL', titleZh: undefined, titleSource: 'tmdb', doubanRating: '9.1', doubanId: '11111', link: 'https://a.example/s1', seriesInfo: { mediaType: 'tv', titleZh: 'Severance', titleSource: 'douban', doubanRating: '9.1', year: '2022' } },
  { ...tv, title: 'Severance S02 2025 2160p WEB-DL', titleZh: '人生切割术 第二季', titleSource: 'douban', doubanRating: '8.6', doubanId: '22222', link: 'https://a.example/s2' },
 ];
 const doc = document.implementation.createHTMLDocument(); doc.body.innerHTML = windowHtml(state);
 expect(doc.querySelectorAll('.media-card')).toHaveLength(1);
 expect(doc.querySelector('.media-title')?.textContent).toBe('人生切割术');
 expect(doc.querySelector('.media-title-original')?.textContent).toBe('Severance');
 expect(doc.querySelector('.rating.douban .score')?.textContent).toBe('9.1');
});
