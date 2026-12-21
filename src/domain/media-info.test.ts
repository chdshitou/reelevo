import { describe, expect, it } from 'vitest';
import type { DoubanInfo } from './douban';
import type { SearchHit } from './site-query';
import type { ExternalRatings } from './ratings';
import { applyMediaInfo, mergeMediaInfo } from './media-info';
import type { TmdbInfo } from './tmdb';
import { parseTitleMeta, type TorrentDetail } from './torrent-detail';
import { propagateMediaInfo } from './search-groups';

describe('片名来源保留', () => {
  it('合并、写回和跨站共享均保留 TMDB 片名的来源，不被豆瓣评分覆盖', () => {
    const meta = parseTitleMeta('Movie.2026.1080p');
    const info = mergeMediaInfo({ doubanId: '123' }, null, tmdb({ tmdbUrl: 'https://www.themoviedb.org/movie/456' }), meta);
    expect(info.titleSource).toBe('tmdb');
    const rich: SearchHit = { siteId: 'a', siteName: 'A', title: 'Movie.2026.1080p', link: 'https://a.example/1' };
    const poor: SearchHit = { siteId: 'b', siteName: 'B', title: 'Movie.2026.1080p', link: 'https://b.example/1' };
    applyMediaInfo(rich, info);
    propagateMediaInfo([rich, poor]);
    expect(poor).toMatchObject({ titleSource: 'tmdb', tmdbUrl: 'https://www.themoviedb.org/movie/456' });
    expect(mergeMediaInfo({}, douban(), tmdb(), meta).titleSource).toBe('douban');
    expect(mergeMediaInfo({ titleZh: '站内片名' }, null, null, meta).titleSource).toBe('site');
  });
});

function tmdb(overrides: Partial<TmdbInfo> = {}): TmdbInfo {
  return {
    title: 'TMDB 片名',
    year: 2026,
    overview: 'TMDB 简介',
    posterUrl: 'https://image.tmdb.org/t/p/w300/x.jpg',
    backdropUrl: null,
    rating: 7,
    mediaType: 'movie',
    genres: '科幻/动作',
    ...overrides,
  };
}

function douban(overrides: Partial<DoubanInfo> = {}): DoubanInfo {
  return {
    doubanId: '1292222',
    title: '豆瓣片名',
    year: '2026',
    rating: '6.6',
    votes: '14,177',
    genres: '剧情/喜剧',
    overview: '豆瓣简介',
    ...overrides,
  };
}

describe('原片名与演员合并', () => {
  const meta = parseTitleMeta('Heart.of.the.Beast.2026.1080p');
  const site = {};

  it('原片名取豆瓣，豆瓣缺时回落 TMDB，再缺时取站点副标题里的英文段', () => {
    expect(mergeMediaInfo(site, douban({ originalTitle: 'Heart of the Beast' }), null, meta).titleOriginal).toBe('Heart of the Beast');
    expect(mergeMediaInfo(site, null, tmdb({ originalTitle: 'Heart of the Beast' }), meta).titleOriginal).toBe('Heart of the Beast');
    // 站点副标题写成「野兽之心 / Heart of the Beast」时，取不到豆瓣 / TMDB 也有原文可看
    expect(mergeMediaInfo(site, null, null, meta, '野兽之心 / Heart of the Beast').titleOriginal).toBe('Heart of the Beast');
    // 副标题只有中文时不硬造原片名
    expect(mergeMediaInfo(site, null, null, meta, '野兽之心').titleOriginal).toBeUndefined();
    // 版本号 / 编码串不算原片名
    expect(mergeMediaInfo(site, null, null, meta, 'HEVC 10bit').titleOriginal).toBeUndefined();
  });

  it('原片名与中文片名相同时不显示（避免卡片里出现两行一样的字）', () => {
    const info = mergeMediaInfo(site, douban({ title: 'Heart of the Beast', originalTitle: 'Heart of the Beast' }), null, meta);
    expect(info.titleZh).toBeUndefined();
    expect(info.titleOriginal).toBeUndefined();
  });

  it('演员只有豆瓣给：TMDB / 站点没有就不出这个字段', () => {
    const casts = [{ name: '布拉德·皮特', nameEn: 'Brad Pitt', role: 'James Belmont', avatar: 'https://img9.doubanio.com/a.jpg' }];
    expect(mergeMediaInfo(site, douban({ casts }), tmdb(), meta).casts).toEqual(casts);
    expect(mergeMediaInfo(site, null, tmdb(), meta).casts).toBeUndefined();
    // 豆瓣有片名但没有演员列表时不出空数组
    expect(mergeMediaInfo(site, douban({ casts: [] }), tmdb(), meta).casts).toBeUndefined();
  });

  it('applyMediaInfo 把原片名与演员写回搜索结果记录', () => {
    const hit: SearchHit = { siteId: 's', siteName: '站', title: 'Heart of the Beast 2026 1080p', link: 'https://x/details.php?id=1' };
    const casts = [{ name: '布拉德·皮特' }];
    applyMediaInfo(hit, mergeMediaInfo(site, douban({ title: '野兽之心', originalTitle: 'Heart of the Beast', casts }), null, meta));
    expect(hit.titleZh).toBe('野兽之心');
    expect(hit.titleOriginal).toBe('Heart of the Beast');
    expect(hit.casts).toEqual(casts);
  });

  it('已水合过的记录不会被一次空合并清掉原片名与演员', () => {
    const hit: SearchHit = {
      siteId: 's', siteName: '站', title: 'Heart of the Beast 2026 1080p', link: 'https://x/details.php?id=1',
      titleZh: '野兽之心', titleOriginal: 'Heart of the Beast', casts: [{ name: '布拉德·皮特' }],
    };
    applyMediaInfo(hit, mergeMediaInfo(site, null, null, meta));
    expect(hit.titleOriginal).toBe('Heart of the Beast');
    expect(hit.casts).toEqual([{ name: '布拉德·皮特' }]);
  });
});

describe('影片信息合并优先级', () => {
  it('海报优先用 TMDB，IMDb 评分票数取站点详情页', () => {
    const info = mergeMediaInfo(
      { posterUrl: 'https://site/poster.jpg', imdbId: 'tt8820258', imdbRating: '6.8', imdbVotes: '130,185' },
      douban(),
      tmdb(),
      parseTitleMeta('Movie.2026.1080p'),
    );
    expect(info.posterUrl).toBe('https://image.tmdb.org/t/p/w300/x.jpg');
    expect(info.posterFallbackUrl).toBe('https://site/poster.jpg');
    expect(info.imdbId).toBe('tt8820258');
    expect(info.imdbRating).toBe('6.8');
    expect(info.imdbVotes).toBe('130,185');
  });

  it('站点详情页没有 IMDb 数据时用 OMDb 检索结果兜底', () => {
    const info = mergeMediaInfo(
      {},
      douban(),
      tmdb(),
      parseTitleMeta('Dune.2021.1080p'),
      undefined,
      { imdbId: 'tt1160419', rating: '8.0', votes: '800,000', title: 'Dune', year: '2021' },
    );
    expect(info.imdbId).toBe('tt1160419');
    expect(info.imdbRating).toBe('8.0');
    expect(info.imdbVotes).toBe('800,000');
  });

  it('站点详情页已有 IMDb 评分时不覆盖', () => {
    const info = mergeMediaInfo(
      { imdbId: 'tt8820258', imdbRating: '6.8', imdbVotes: '130,185' },
      douban(),
      tmdb(),
      parseTitleMeta('Movie.2026.1080p'),
      undefined,
      { imdbId: 'tt9999999', rating: '7.7', votes: '1,000', title: 'Movie', year: '2026' },
    );
    expect(info.imdbRating).toBe('6.8');
    expect(info.imdbId).toBe('tt8820258');
  });

  it('无 TMDB 海报时按 网站 > 豆瓣 降级，并留作加载备用', () => {
    const withSite = mergeMediaInfo(
      { posterUrl: 'https://site/poster.jpg' },
      douban({ posterUrl: 'https://douban/poster.jpg' }),
      null,
      parseTitleMeta('Movie.2026.1080p'),
    );
    expect(withSite.posterUrl).toBe('https://site/poster.jpg');
    expect(withSite.posterFallbackUrl).toBe('https://douban/poster.jpg');
    const withoutSite = mergeMediaInfo({}, douban({ posterUrl: 'https://douban/poster.jpg' }), null, parseTitleMeta('Movie.2026.1080p'));
    expect(withoutSite.posterUrl).toBe('https://douban/poster.jpg');
    expect(withoutSite.posterFallbackUrl).toBeUndefined();
    // TMDB 有海报但站点没有：备用位落到豆瓣海报
    const tmdbOnly = mergeMediaInfo({}, douban({ posterUrl: 'https://douban/poster.jpg' }), tmdb(), parseTitleMeta('Movie.2026.1080p'));
    expect(tmdbOnly.posterUrl).toBe('https://image.tmdb.org/t/p/w300/x.jpg');
    expect(tmdbOnly.posterFallbackUrl).toBe('https://douban/poster.jpg');
  });

  it('影片类别按 豆瓣 > TMDB > 网站 选取', () => {
    const meta = parseTitleMeta('Movie.2026.1080p');
    expect(mergeMediaInfo({ genres: '动作/悬疑' }, douban(), tmdb(), meta).genres).toBe('剧情/喜剧');
    expect(mergeMediaInfo({ genres: '动作/悬疑' }, null, tmdb(), meta).genres).toBe('科幻/动作');
    expect(mergeMediaInfo({ genres: '动作/悬疑' }, null, null, meta).genres).toBe('动作/悬疑');
    expect(mergeMediaInfo({ genres: '动作/悬疑' }, null, tmdb(), meta).genresSource).toBe('tmdb');
  });

  it('影片简介：豆瓣 > TMDB > 网站中文 > 网站原始', () => {
    const meta = parseTitleMeta('Movie.2026.1080p');
    expect(mergeMediaInfo({ overview: '网站中文简介' }, douban(), tmdb(), meta).overview).toBe('豆瓣简介');
    expect(mergeMediaInfo({ overview: '网站中文简介' }, null, tmdb(), meta).overview).toBe('TMDB 简介');
    expect(mergeMediaInfo({ overview: 'English overview' }, null, null, meta).overview).toBe('English overview');
    expect(mergeMediaInfo({ overview: '网站中文简介' }, null, null, meta).overview).toBe('网站中文简介');
    expect(mergeMediaInfo({}, null, null, meta).overview).toBeUndefined();
  });

  it('中文片名：豆瓣 > TMDB > 网站译名，并拼装副标题', () => {
    const meta = parseTitleMeta('The.Agency.S02E04.2026.1080p');
    expect(mergeMediaInfo({ titleZh: '中央情报局' }, douban(), tmdb(), meta).subtitle).toBe('豆瓣片名 第二季 第4集 (2026)');
    expect(mergeMediaInfo({}, null, tmdb(), meta).subtitle).toBe('TMDB 片名 第二季 第4集 (2026)');
    expect(mergeMediaInfo({ titleZh: '中央情报局' }, null, null, meta).subtitle).toBe('中央情报局 第二季 第4集 (2026)');
    expect(mergeMediaInfo({}, douban({ title: 'Something' }), tmdb({ title: 'Something' }), meta).subtitle).toBeUndefined();
  });

  it('网站无中文片名时用副标题原文第一段中文兜底', () => {
    const info = mergeMediaInfo({}, null, null, parseTitleMeta('Movie.2026.1080p'), '超级骑警3/乌龙巡警3(台) [原盘DIY]');
    expect(info.subtitle).toBe('超级骑警3 (2026)');
  });

  it('豆瓣评分站点优先、接口兜底，豆瓣编号同理', () => {
    const meta = parseTitleMeta('Movie.2026.1080p');
    expect(mergeMediaInfo({ doubanId: '35190085', doubanRating: '7.1' }, douban(), null, meta).doubanRating).toBe('7.1');
    expect(mergeMediaInfo({}, douban(), null, meta).doubanRating).toBe('6.6');
    expect(mergeMediaInfo({}, douban(), null, meta).doubanVotes).toBe('14,177');
    expect(mergeMediaInfo({}, douban(), null, meta).doubanId).toBe('1292222');
    expect(mergeMediaInfo({}, null, null, meta).doubanRating).toBeUndefined();
  });

  it('年份按 豆瓣 > TMDB > 网站 > 标题识别 选取', () => {
    expect(mergeMediaInfo({ year: '2020' }, douban(), tmdb(), parseTitleMeta('Movie.2026.1080p')).year).toBe('2026');
    expect(mergeMediaInfo({ year: '2020' }, null, tmdb(), parseTitleMeta('Movie.1080p')).year).toBe('2026');
    expect(mergeMediaInfo({ year: '2020' }, null, null, parseTitleMeta('Movie.1080p')).year).toBe('2020');
    expect(mergeMediaInfo({ year: '2020' }, douban({ year: '2019' }), null, parseTitleMeta('Movie.2026.1080p')).year).toBe('2019');
  });

  it('季集信息透传，供卡片展示', () => {
    const info = mergeMediaInfo({ titleZh: '妄想代理人' }, null, null, parseTitleMeta('Paranoia.Agent.S01E01-E13.2004.BluRay'));
    expect(info).toMatchObject({ mediaType: 'tv', season: 1, episodeCount: 13 });
    expect(info.subtitle).toBe('妄想代理人 第一季 全13集 (2004)');
  });
});

describe('外部影评站评分', () => {
  const external: ExternalRatings = {
    rt: { critics: 92, audience: 95, url: 'https://www.rottentomatoes.com/m/x' },
    mtc: { critic: 79, user: 8.4, url: 'https://www.metacritic.com/movie/x/' },
    lbx: { rating: 4.1, url: 'https://letterboxd.com/film/x/' },
  };
  const meta = parseTitleMeta('Movie.2026.1080p');

  it('外部评分作为第七并入 info', () => {
    expect(mergeMediaInfo({}, null, null, meta, undefined, null, external).externalRatings).toEqual(external);
  });

  it('未抓到外部评分时为 undefined', () => {
    expect(mergeMediaInfo({}, null, null, meta, undefined, null, null).externalRatings).toBeUndefined();
    expect(mergeMediaInfo({}, null, null, meta).externalRatings).toBeUndefined();
  });

  it('applyMediaInfo 只增不减：本次合并没有外部评分时保留组内已有结果', () => {
    const hit: SearchHit = {
      siteId: 's', siteName: '站', link: 'https://x/1', title: 'Movie 2026 1080p',
      externalRatings: external,
    };
    applyMediaInfo(hit, mergeMediaInfo({}, null, null, meta));
    expect(hit.externalRatings).toEqual(external);
    applyMediaInfo(hit, mergeMediaInfo({}, null, null, meta, undefined, null, {
      lbx: { rating: 3.9, url: 'https://letterboxd.com/film/y/' },
    }));
    expect(hit.externalRatings?.lbx).toEqual({ rating: 3.9, url: 'https://letterboxd.com/film/y/' });
  });
});

describe('剧集年份和占位片名', () => {
 it('第二季资源年份优先于 TMDB 的整剧首播年', () => {
  const info = mergeMediaInfo({}, null, tmdb({ year: 2022 }), parseTitleMeta('Severance S02 2025 1080p WEB-DL'));
  expect(info.year).toBe('2025');
 });
 it('第二季无可靠年份时不使用 TMDB 整剧首播年', () => {
  expect(mergeMediaInfo({}, null, tmdb({ year: 2022 }), parseTitleMeta('Severance S02 1080p')).year).toBeUndefined();
 });
 it('匿名上传者标签不能作为站点片名', () => {
  expect(mergeMediaInfo({ titleZh: '（匿名）' }, null, null, parseTitleMeta('Severance S02 1080p')).titleZh).toBeUndefined();
 });
});

it('中文简介优先于其它来源的英文简介', () => {
 const info = mergeMediaInfo({}, douban({ overview: 'English plot' }), tmdb({ overview: '中文剧情简介' }), parseTitleMeta('Movie 2026'));
 expect(info.overview).toBe('中文剧情简介');
 expect(info.overviewSource).toBe('tmdb');
});
