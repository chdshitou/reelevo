import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LEDGER_SORT,
  groupHitsBySite,
  groupSearchHits,
  groupMediaHit,
  movieGroupKey,
  propagateMediaInfo,
  sortLedgerHits,
  seederCount,
} from './search-groups';
import type { SearchHit } from './site-query';

function hit(overrides: Partial<SearchHit> = {}): SearchHit {
  return {
    siteId: 'a',
    siteName: '葡萄',
    title: 'Movie.2024.2160p.WEB-DL-Beauty',
    link: 'https://a.example/details/1',
    seeders: '100',
    ...overrides,
  };
}

describe('search-groups', () => {
  it('种子数支持千位分隔与 k/m 简写', () => {
    expect(seederCount(hit({ seeders: '1,234' }))).toBe(1234);
    expect(seederCount(hit({ seeders: '1.2k' }))).toBe(1200);
    expect(seederCount(hit({ seeders: '3M' }))).toBe(3_000_000);
    expect(seederCount(hit({ seeders: '—' }))).toBe(0);
  });

  it('影片级分组：砍掉画质/编码/来源/制作组，只留片名 + 年份', () => {
    const first = hit();
    const second = hit({
      siteId: 'b',
      siteName: '柠檬',
      title: 'Movie.2024.1080p.BluRay.x264-Other',
      link: 'https://b.example/details/2',
      seeders: '1.2k',
    });
    expect(movieGroupKey(first)).toBe(movieGroupKey(second));

    const groups = groupSearchHits([first, second]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.siteCount).toBe(2);
    expect(groups[0]?.primary.siteId).toBe('b'); // 种子多的为主记录
    expect(groups[0]?.hits).toHaveLength(2);
  });

  it('同站不同版本不再拆成多条，全部并入同一影片', () => {
    const first = hit({ link: 'https://a.example/details/1' });
    const second = hit({ link: 'https://a.example/details/2', seeders: '80', title: 'Movie.2024.1080p.WEB-DL-Beauty' });
    const groups = groupSearchHits([first, second]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.hits).toHaveLength(2);
    expect(groups[0]?.siteCount).toBe(1);
  });

  it('跨站标题经大小写、分隔符与标点归一化后合并', () => {
    const first = hit();
    const second = hit({
      siteId: 'b',
      siteName: '柠檬',
      title: 'movie 2024 2160P WEB DL Beauty',
      link: 'https://b.example/details/2',
    });
    expect(movieGroupKey(first)).toBe(movieGroupKey(second));
  });

  it('年份不同或季不同不合并，集号不参与分组', () => {
    const groups = groupSearchHits([
      hit({ siteId: 'a', title: 'Movie.2024.1080p', link: 'https://a/1' }),
      hit({ siteId: 'a', title: 'Movie.2025.1080p', link: 'https://a/2' }),
    ]);
    expect(groups).toHaveLength(2);

    const tv = groupSearchHits([
      hit({ siteId: 'a', title: 'The.Agency.S02E04.2026.1080p', link: 'https://a/1' }),
      hit({ siteId: 'b', siteName: '柠檬', title: 'The.Agency.S02E09.2026.1080p', link: 'https://b/1' }),
      hit({ siteId: 'c', siteName: '草莓', title: 'The.Agency.S03E01.2026.1080p', link: 'https://c/1' }),
    ]);
    expect(tv).toHaveLength(2);
    expect(tv[0]?.hits).toHaveLength(2); // 第二季的单集合并
    expect(tv[1]?.hits).toHaveLength(1); // 第三季独立成条
  });

  it('水合拿到豆瓣 / IMDb 编号后，中英文片名不同的同一影片并成一条', () => {
    const english = hit({ siteId: 'a', title: 'Eight.Immortals.2026.2160p.WEB-DL', link: 'https://a/1', seeders: '10' });
    const chinese = hit({ siteId: 'b', siteName: '柠檬', title: '八仙.2026.1080p.BluRay', link: 'https://b/1', seeders: '300' });
    expect(groupSearchHits([english, chinese])).toHaveLength(2);

    // 水合后两条都带上豆瓣编号与年份
    const enriched = [english, chinese].map((item) => ({ ...item, doubanId: '37236410', year: '2026' }));
    const groups = groupSearchHits(enriched);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.hits).toHaveLength(2);
    expect(groups[0]?.primary.siteId).toBe('b');
  });

  it('标题不带年份的同一影片也合并（各站标题年份写法不一致）', () => {
    // CHDBits 标题带年份、另一站标题不带年份：旧实现按年份分组，同一影片被拆成两条
    const withYear = hit({
      siteId: 'a', title: 'Heart of the Beast 2025 2160p WEB-DL H265-ADWeb',
      link: 'https://a/1', seeders: '120',
    });
    const noYear = hit({
      siteId: 'b', siteName: '柠檬', title: 'Heart of the Beast 1080p BluRay x264-GROUP',
      link: 'https://b/1', seeders: '60',
    });
    const groups = groupSearchHits([withYear, noYear]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.hits).toHaveLength(2);
    expect(groups[0]?.siteCount).toBe(2);
  });

  it('同名不同年且都没有编号时按年份拆开，缺年份的记录并入多数那一年', () => {
    const groups = groupSearchHits([
      hit({ siteId: 'a', title: 'Psycho.1960.1080p.BluRay', link: 'https://a/1', seeders: '10' }),
      hit({ siteId: 'b', siteName: '柠檬', title: 'Psycho.1998.1080p.BluRay', link: 'https://b/1', seeders: '20' }),
      hit({ siteId: 'c', siteName: '草莓', title: 'Psycho.1998.2160p.WEB-DL', link: 'https://c/1', seeders: '5' }),
      // 标题认不出年份 → 跟 1998 那一批（数量占多数）
      hit({ siteId: 'd', siteName: '芒果', title: 'Psycho.1080p.WEB-DL', link: 'https://d/1', seeders: '1' }),
    ]);
    expect(groups).toHaveLength(2);
    expect(groups.map((group) => group.hits.length).sort()).toEqual([1, 3]);
  });

  it('IMDb 编号相同但季不同不合并（IMDb 对剧集是整剧编号）', () => {
    const s2 = hit({ siteId: 'a', title: 'The.Agency.S02E04.2026.1080p', link: 'https://a/1', imdbId: 'tt1234567' });
    const s3 = hit({ siteId: 'b', siteName: '柠檬', title: 'The.Agency.S03E01.2026.1080p', link: 'https://b/1', imdbId: 'tt1234567' });
    expect(movieGroupKey(s2)).not.toBe(movieGroupKey(s3));
    expect(groupSearchHits([s2, s3])).toHaveLength(2);
  });

  it('编号类型不同也要合并：IMDb 编号与豆瓣编号的同一影片并成一条', () => {
    // 用户实测：ar/ant/audiences/acm/bhd 搜 Raise the Red Lantern，ant+audiences 水合出 IMDb
    // 编号、acm+bhd 水合出豆瓣编号，老实现按两套桶各归各的，同一影片被拆成两组
    const groups = groupSearchHits([
      hit({ siteId: 'ant', siteName: 'Anthelion', title: 'Raise.the.Red.Lantern.1991.1080p.BluRay.x264-Drones', link: 'https://ant/1', imdbId: 'tt0095872', seeders: '30' }),
      hit({ siteId: 'aud', siteName: 'Audiences', title: 'Raise the Red Lantern 1991 1080p BluRay x264-Drones', link: 'https://aud/1', imdbId: 'tt0095872', seeders: '20' }),
      hit({ siteId: 'acm', siteName: 'AsianCinema', title: 'Raise the Red Lantern 1991 1080p BluRay x264-GROUP', link: 'https://acm/1', doubanId: '1292222', seeders: '15' }),
      hit({ siteId: 'bhd', siteName: 'BeyondHD', title: 'Raise the Red Lantern 1991 BluRay 1080p x264-GROUP', link: 'https://bhd/1', doubanId: '1292222', seeders: '10' }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.siteCount).toBe(4);
    expect(groups[0]?.primary.siteId).toBe('ant');
  });

  it('有水合编号与没有编号的同一影片也合并（兜底不再各归各的）', () => {
    const groups = groupSearchHits([
      hit({ siteId: 'a', title: 'Heart of the Beast 2025 2160p WEB-DL', link: 'https://a/1', doubanId: '37236410', seeders: '50' }),
      hit({ siteId: 'b', siteName: '柠檬', title: 'Heart of the Beast 2025 1080p BluRay', link: 'https://b/1', seeders: '30' }),
      hit({ siteId: 'c', siteName: '草莓', title: 'Heart of the Beast 1080p WEB-DL', link: 'https://c/1', seeders: '10' }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.hits).toHaveLength(3);
  });

  it('编号传递合并：一条记录同时带豆瓣与 IMDb 编号时，两拔站点经它并到一起', () => {
    const groups = groupSearchHits([
      hit({ siteId: 'a', title: 'Eight.Immortals.2026.2160p.WEB-DL', link: 'https://a/1', imdbId: 'tt1234567', seeders: '10' }),
      hit({ siteId: 'b', siteName: '柠檬', title: '八仙.2026.1080p.BluRay', link: 'https://b/1', doubanId: '37236410', imdbId: 'tt1234567', seeders: '8' }),
      hit({ siteId: 'c', siteName: '草莓', title: 'Eight Immortals 2026 1080p WEB-DL', link: 'https://c/1', doubanId: '37236410', seeders: '5' }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.hits).toHaveLength(3);
  });

  it('中英文混排片名剥掉中文那一侧后按英文名归并', () => {
    const bilingual = hit({ siteId: 'a', title: '大红灯笼高高挂 Raise the Red Lantern 1991 1080p BluRay', link: 'https://a/1', seeders: '10' });
    const english = hit({ siteId: 'b', siteName: '柠檬', title: 'Raise the Red Lantern 1991 2160p WEB-DL', link: 'https://b/1', seeders: '5' });
    expect(movieGroupKey(bilingual)).toBe(movieGroupKey(english));
    expect(groupSearchHits([bilingual, english])).toHaveLength(1);
    // 纯中文片名没有可剥的另一半，保持原样，不与英文名误并
    const pure = hit({ siteId: 'c', siteName: '草莓', title: '大红灯笼高高挂 1991 1080p BluRay', link: 'https://c/1' });
    expect(movieGroupKey(pure)).not.toBe(movieGroupKey(english));
  });

  it('编号互斥不合并：同片名两个豆瓣编号是两部影片', () => {
    const groups = groupSearchHits([
      hit({ siteId: 'a', title: 'Psycho.1960.1080p.BluRay', link: 'https://a/1', doubanId: '1291', seeders: '10' }),
      hit({ siteId: 'b', siteName: '柠檬', title: 'Psycho.1998.1080p.BluRay', link: 'https://b/1', doubanId: '1292', seeders: '20' }),
    ]);
    expect(groups).toHaveLength(2);
  });

  it('资源组按最高种子数排序', () => {
    const groups = groupSearchHits([
      hit({ siteId: 'a', title: 'Low', seeders: '5', link: 'https://a/1' }),
      hit({ siteId: 'b', siteName: '柠檬', title: 'High', seeders: '2.5k', link: 'https://b/1' }),
    ]);
    expect(groups.map((group) => group.primary.title)).toEqual(['High', 'Low']);
  });
});

describe('资源流水排序与站点聚合', () => {
  const hits = [
    hit({ siteId: 'a', siteName: 'CHDBits', title: 'A.2026.1080p', link: 'https://a/1', seeders: '10', leechers: '5', size: '9.31 GiB' }),
    hit({ siteId: 'b', siteName: 'HDF', title: 'B.2026.2160p', link: 'https://b/1', seeders: '300', leechers: '2', size: '18.62 GiB' }),
    hit({ siteId: 'a', siteName: 'CHDBits', title: 'C.2026.720p', link: 'https://a/2', seeders: '80', leechers: '30', size: '2.05 GiB' }),
    hit({ siteId: 'c', siteName: 'CMCT', title: 'D.2026.1080p', link: 'https://c/1', seeders: '40', leechers: '1', size: '25.07 GiB' }),
  ];

  it('默认按做种数降序', () => {
    expect(DEFAULT_LEDGER_SORT).toEqual({ key: 'seeders', dir: 'desc' });
    expect(sortLedgerHits(hits, DEFAULT_LEDGER_SORT).map((item) => item.title)).toEqual(['B.2026.2160p', 'C.2026.720p', 'D.2026.1080p', 'A.2026.1080p']);
  });

  it('切换字段与方向均可排序', () => {
    expect(sortLedgerHits(hits, { key: 'size', dir: 'desc' }).map((item) => item.title)).toEqual(['D.2026.1080p', 'B.2026.2160p', 'A.2026.1080p', 'C.2026.720p']);
    expect(sortLedgerHits(hits, { key: 'size', dir: 'asc' }).map((item) => item.title)).toEqual(['C.2026.720p', 'A.2026.1080p', 'B.2026.2160p', 'D.2026.1080p']);
    expect(sortLedgerHits(hits, { key: 'leechers', dir: 'desc' }).map((item) => item.title)).toEqual(['C.2026.720p', 'A.2026.1080p', 'B.2026.2160p', 'D.2026.1080p']);
    expect(sortLedgerHits(hits, { key: 'title', dir: 'asc' }).map((item) => item.title)).toEqual(['A.2026.1080p', 'B.2026.2160p', 'C.2026.720p', 'D.2026.1080p']);
  });

  it('站点按「该站最优值」聚合，块内资源连续', () => {
    const sites = groupHitsBySite(sortLedgerHits(hits, DEFAULT_LEDGER_SORT));
    expect(sites.map((site) => site.siteName)).toEqual(['HDF', 'CHDBits', 'CMCT']);
    expect(sites.map((site) => site.hits.length)).toEqual([1, 2, 1]);
    expect(sites[1]?.hits.map((item) => item.title)).toEqual(['C.2026.720p', 'A.2026.1080p']);
  });

  it('按站点名排序时，站点块按名次排列', () => {
    const sites = groupHitsBySite(sortLedgerHits(hits, { key: 'site', dir: 'asc' }));
    expect(sites.map((site) => site.siteName)).toEqual(['CHDBits', 'CMCT', 'HDF']);
  });
});

describe('影片信息在同组内同步', () => {
  it('主记录缺影片信息时，用同组其它记录补上；站点侧字段不动', () => {
    // 两条都已水合出同一豆瓣编号（归并成一组），但种子多的那条没拿到中文片名/类别/简介
    const rich = hit({
      siteId: 'a', siteName: 'CHDBits', link: 'https://a/1', seeders: '10', size: '9.31 GiB',
      doubanId: '37236410', year: '2026', titleZh: '八仙', genres: '剧情/喜剧', overview: '简介', posterUrl: 'https://poster/x.jpg',
      detailChecked: true,
    });
    const poor = hit({
      siteId: 'b', siteName: 'HDF', link: 'https://b/1', seeders: '300', size: '18.62 GiB',
      doubanId: '37236410', year: '2026',
    });
    propagateMediaInfo([rich, poor]);

    expect(poor.titleZh).toBe('八仙');
    expect(poor.genres).toBe('剧情/喜剧');
    expect(poor.overview).toBe('简介');
    expect(poor.posterUrl).toBe('https://poster/x.jpg');
    // 站点侧字段保持各自的值
    expect(poor.size).toBe('18.62 GiB');
    expect(poor.seeders).toBe('300');
    expect(poor.link).toBe('https://b/1');
    // 详情页抓取标记一并同步：同影片已抓过一次，其它站的记录不必再抓
    expect(poor.detailChecked).toBe(true);
  });

  it('组内没有任何影片信息时不动', () => {
    const first = hit({ siteId: 'a', link: 'https://a/1' });
    const second = hit({ siteId: 'b', siteName: '柠檬', link: 'https://b/1' });
    propagateMediaInfo([first, second]);
    expect(second.titleZh).toBeUndefined();
    expect(second.doubanId).toBeUndefined();
  });
});

describe('Severance 重复卡片回归', () => {
 it('同季季号位于年份前后，整剧首播年不拆散第二季', () => {
  const rows = [
   hit({ title: 'Severance S02 1080p ATV WEB-DL DDP 5.1 Atmos H.264-NTb', link: 'https://a/1', imdbId: 'tt11280740', year: '2022', titleSource: 'tmdb' }),
   hit({ title: 'Severance S02 2025 Complete 2160p WEB-DL', link: 'https://b/1', doubanId: '22222', year: '2025', titleSource: 'douban' }),
   hit({ title: 'Severance 2025 S02 Complete 2160p WEB-DL', link: 'https://c/1' }),
  ];
  expect(groupSearchHits(rows)).toHaveLength(1);
  expect(groupSearchHits(rows)[0]?.hits).toHaveLength(3);
 });
 it('相同 TMDB 作品和季号可连接跨站不同 IMDb 标识，电影与其它季保持独立', () => {
  const rows = [
   hit({ title: 'Severance S01 1080p', link: 'https://a/s1', tmdbUrl: 'https://www.themoviedb.org/tv/95396' }),
   hit({ title: 'Severance S02 1080p', link: 'https://a/s2', imdbId: 'tt11280740', tmdbUrl: 'https://www.themoviedb.org/tv/95396', year: '2022' }),
   hit({ title: 'Severance 2025 S02 Complete 2160p', link: 'https://b/s2', imdbId: 'tt9999999', tmdbUrl: 'https://www.themoviedb.org/tv/95396/', year: '2025' }),
   hit({ title: 'Severance 2006 1080p BluRay', link: 'https://a/movie', tmdbUrl: 'https://www.themoviedb.org/movie/95396' }),
  ];
  const groups = groupSearchHits(rows);
  expect(groups).toHaveLength(3);
  expect(groups.find(group => group.hits.some(hit => hit.link === 'https://a/s2'))?.hits).toHaveLength(2);
 });
 it('不同 TMDB 作品的同名同季不能仅凭名称误合并', () => {
  expect(groupSearchHits([
   hit({ title: 'Severance S02 1080p', link: 'https://a/1', tmdbUrl: 'https://www.themoviedb.org/tv/95396' }),
   hit({ title: 'Severance S02 2160p', link: 'https://b/1', tmdbUrl: 'https://www.themoviedb.org/tv/12345' }),
  ])).toHaveLength(2);
 });
 it('豆瓣 URL 编号与数字编号归一', () => {
  expect(groupSearchHits([
   hit({ title: 'Severance S02 1080p', doubanId: 'https://api.douban.com/movie/22222', link: 'https://a/1' }),
   hit({ title: '人生切割术 第二季 2025 2160p', doubanId: '22222', link: 'https://b/1' }),
  ])).toHaveLength(1);
 });
 it('影片信息选择完整记录，资源主记录和数字不被替换', () => {
  const groups = groupSearchHits([
   hit({ title: 'Severance S02 1080p', titleZh: '（匿名）', titleSource: 'site', year: '2022', seeders: '213', link: 'https://a/1' }),
   hit({ title: 'Severance 2025 S02 Complete 2160p', titleZh: '人生切割术', titleSource: 'douban', doubanId: '22222', doubanRating: '8.6', year: '2025', seeders: '4', link: 'https://b/1' }),
  ]);
  expect(groups).toHaveLength(1);
  const media = groupMediaHit(groups[0]!);
  expect(media).toMatchObject({ titleZh: '人生切割术', year: '2025', season: 2, seeders: '213', link: 'https://a/1' });
  expect(groups[0]?.primary.titleZh).toBe('（匿名）');
 });
});

it('第一季保留 TMDB 整剧首播年，第二季不套用该年份', () => {
 for (const season of [1, 2]) {
  const group = groupSearchHits([hit({ title: `Severance S0${season} 1080p`, tmdbUrl: 'https://www.themoviedb.org/tv/95396', titleSource: 'tmdb', year: '2022' })])[0]!;
  expect(groupMediaHit(group).year).toBe(season === 1 ? '2022' : undefined);
 }
});
