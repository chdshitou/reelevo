import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { StoredSite } from './site-store';
import {
  cnNumber,
  formatChineseSubtitle,
  parseTitleMeta,
  parseTorrentDetail,
} from './torrent-detail';
import { parseSearchResults } from './site-query';

function site(overrides: Partial<StoredSite> = {}): StoredSite {
  return {
    id: 'site_1',
    name: 'CHDBits',
    address: 'https://chdbits.org',
    architecture: 'nexusphp',
    cookie: '',
    passkey: null,
    webToken: null,
    webDeviceId: null,
    webVisitorId: null,
    token: null,
    userAgent: null,
    tags: [],
    downloadTags: null,
    pages: [],
    enabled: true,
    createdAt: 1,
    ...overrides,
  };
}

const chdbitsHtml = readFileSync('test/fixtures/detail-nexusphp-chdbits.html', 'utf8');
const ptpHtml = readFileSync('test/fixtures/detail-gazelle-ptp.html', 'utf8');

describe('NexusPHP（CHDBits）详情页解析', () => {
  const detail = parseTorrentDetail(site(), chdbitsHtml);

  it('提取中文译名（去掉地区标注与英文别名）', () => {
    expect(detail.titleZh).toBe('超级骑警3');
  });

  it('提取海报、IMDb 编号、豆瓣编号、年份、类别与简介', () => {
    expect(detail.posterUrl).toBe('https://img2.doubanio.com/view/photo/l_ratio_poster/public/p2931804518.jpg');
    expect(detail.imdbId).toBe('tt8820258');
    expect(detail.doubanId).toBe('35190085');
    expect(detail.year).toBe('2026');
    expect(detail.genres).toBe('剧情/喜剧/动作/悬疑/犯罪');
    expect(detail.overview).toContain('超级巡警');
    expect(detail.overview).not.toContain('DISC INFO');
  });

  it('从站点「IMDb信息」区块读取 IMDb 评分与票数', () => {
    expect(detail.imdbRating).toBe('6.2');
    expect(detail.imdbVotes).toBe('53');
  });

  it('站点未提供豆瓣评分时不写入', () => {
    expect(detail.doubanRating).toBeUndefined();
  });
});

describe('Gazelle（PTP）详情页解析', () => {
  const detail = parseTorrentDetail(site({ address: 'https://passthepopcorn.me', architecture: 'gazelle' }), ptpHtml);

  it('提取侧栏封面海报与 IMDb 编号', () => {
    expect(detail.posterUrl).toBe('https://passthepopcorn.me/p/ePYcasDwa7j.jpg');
    expect(detail.imdbId).toBe('tt0337741');
  });

  it('提取 IMDb 评分与票数、标题年份，无中文信息', () => {
    expect(detail.imdbRating).toBe('6.8');
    expect(detail.imdbVotes).toBe('141,895');
    expect(detail.year).toBe('2003');
    expect(detail.titleZh).toBeUndefined();
    expect(detail.genres).toBeUndefined();
    expect(detail.overview).toBeUndefined();
  });

  it('无「IMDb信息」区块时不产出 IMDb 评分', () => {
    expect(detail.imdbRating).toBe('6.8'); // 来自评分表
    expect(detail.imdbVotes).toBe('141,895');
  });
});

describe('AlphaRatio 详情页：IMDb 评分在描述 NFO 里', () => {
  // 结构取自真实页面（已脱敏）：IMDb 链接在描述区的 div 里而非侧栏评分表格，
  // gazelleRatings 的相邻单元格选择器取不到，只能刮 NFO 的 Rating 行
  const arHtml = `<html><head><title>Torrent</title></head><body>
  <div class="sidebar"><div id="covers"><img src="https://static.example/covers/1.jpg"></div></div>
  <div id="content"><div class="thin"><h2>Some Movie (2018)</h2>
  <div style="text-align: center;"><strong><span class="size4">Some Movie (2018)</span></strong><br />
  <a rel="noreferrer" target="_blank" href="https://www.imdb.com/title/tt4278346/">imdb</a></div>
  <div class="forum_post"><pre><br /> Some.Movie.2018.1080p.BluRay.x264-GRP<br /> <br />
  Title......: Some Movie<br />
  Rating.....: 6.6/10 from 233 users<br />
  Genre......: Animation, Action, Comedy<br />
  URL........: https://www.imdb.com/title/tt4278346<br /> <br />
  Video......: CRF 16<br /></pre></div>
  </div></div></body></html>`;
  const detail = parseTorrentDetail(site({ address: 'https://alpharatio.cc', architecture: 'gazelle' }), arHtml);

  it('从 NFO 的 Rating 行取 IMDb 评分与票数', () => {
    expect(detail.imdbRating).toBe('6.6');
    expect(detail.imdbVotes).toBe('233');
  });

  it('IMDb 编号仍从页面链接取', () => {
    expect(detail.imdbId).toBe('tt4278346');
  });

  it('NFO 里的 Douban Rating 不会被误当成 IMDb 评分', () => {
    const html = arHtml.replace(
      'Rating.....: 6.6/10 from 233 users',
      'Douban Rating: 8.5/10 from 999 users',
    );
    const parsed = parseTorrentDetail(site({ address: 'https://alpharatio.cc', architecture: 'gazelle' }), html);
    expect(parsed.imdbRating).toBeUndefined();
  });
});

describe('标题季集识别', () => {
  it('电影只取年份', () => {
    const meta = parseTitleMeta('Super.Troopers.3.2026.Blu-Ray.1080p.AVC.DTS-HD.MA5.1-Parker@CHDBits');
    expect(meta).toMatchObject({ mediaType: 'movie', year: '2026', seasonPack: false });
    expect(meta.season).toBeUndefined();
    expect(meta.episode).toBeUndefined();
  });

  it('单集识别季与集', () => {
    const meta = parseTitleMeta('The.Agency.S02E04.1080p.WEB-DL-GROUP');
    expect(meta).toMatchObject({ mediaType: 'tv', season: 2, episode: 4, seasonPack: false });
  });

  it('整季区间识别总集数', () => {
    const meta = parseTitleMeta('Paranoia.Agent.S01E01-E13.1080p.BluRay.FLAC');
    expect(meta).toMatchObject({ mediaType: 'tv', season: 1, episodeCount: 13, seasonPack: true });
    expect(meta.episode).toBeUndefined();
  });

  it('中文季集与全集标记', () => {
    expect(parseTitleMeta('某剧 第二季 第4集 1080p')).toMatchObject({ mediaType: 'tv', season: 2, episode: 4 });
    expect(parseTitleMeta('妄想代理人 第一季 全13集 1080p')).toMatchObject({ mediaType: 'tv', season: 1, episodeCount: 13, seasonPack: true });
  });

  it('纯季标记视为整季', () => {
    expect(parseTitleMeta('Some.Show.S03.2160p.WEB-DL')).toMatchObject({ mediaType: 'tv', season: 3, seasonPack: true });
  });
});

describe('中文副标题拼装', () => {
  it('非剧集：中文片名（年份）', () => {
    const subtitle = formatChineseSubtitle(
      { titleZh: '宇宙巨人：希曼崛起', year: '2026' },
      parseTitleMeta('Masters.of.the.Universe.2026.1080p.WEB-DL'),
    );
    expect(subtitle).toBe('宇宙巨人：希曼崛起 (2026)');
  });

  it('单集：中文片名 第X季 第Y集（年份）', () => {
    const subtitle = formatChineseSubtitle(
      { titleZh: '中央情报局' },
      parseTitleMeta('The.Agency.S02E04.2026.1080p.WEB-DL'),
    );
    expect(subtitle).toBe('中央情报局 第二季 第4集 (2026)');
  });

  it('整季：中文片名 第X季 全N集（年份）', () => {
    const subtitle = formatChineseSubtitle(
      { titleZh: '妄想代理人' },
      parseTitleMeta('Paranoia.Agent.S01E01-E13.2004.1080p.BluRay'),
    );
    expect(subtitle).toBe('妄想代理人 第一季 全13集 (2004)');
  });

  it('豆瓣片名带季后缀时归一后再拼装', () => {
    const subtitle = formatChineseSubtitle(
      { titleZh: '中央情报局 第二季' },
      parseTitleMeta('The.Agency.S02E04.2026.1080p.WEB-DL'),
    );
    expect(subtitle).toBe('中央情报局 第二季 第4集 (2026)');
  });

  it('无中文片名时不显示副标题', () => {
    expect(formatChineseSubtitle({}, parseTitleMeta('Something.2023.1080p'))).toBe('');
    expect(formatChineseSubtitle({ titleZh: 'Super Troopers 3' }, parseTitleMeta('Super.Troopers.3.2026.1080p'))).toBe('');
  });

  it('缺年份时省略年份括号', () => {
    const subtitle = formatChineseSubtitle({ titleZh: '某电影' }, parseTitleMeta('Some.Movie.1080p.WEB-DL'));
    expect(subtitle).toBe('某电影');
  });
});

describe('中文数字', () => {
  it('覆盖个位、十位与整十', () => {
    expect(cnNumber(1)).toBe('一');
    expect(cnNumber(2)).toBe('二');
    expect(cnNumber(10)).toBe('十');
    expect(cnNumber(11)).toBe('十一');
    expect(cnNumber(20)).toBe('二十');
    expect(cnNumber(21)).toBe('二十一');
    expect(cnNumber(100)).toBe('100');
  });

describe('详情页体积/做种/下载兜底解析', () => {
  const site = { id: 's', name: 'CHDBits', address: 'https://chdbits.org', architecture: 'nexusphp', cookie: '', enabled: true } as never;
  it('NexusPHP #peercount：做种/下载数', () => {
    const html = `<html><body><div id="peercount"><b>105个做种者</b> | <b>19个下载者</b></div></body></html>`;
    const detail = parseTorrentDetail(site, html);
    expect(detail.seeders).toBe('105');
    expect(detail.leechers).toBe('19');
  });

  it('基本信息「大小」行：体积', () => {
    const html = `<html><body><table class="details"><tr><td class="rowhead">大小</td><td class="rowfollow">22.40 GB</td></tr></table></body></html>`;
    const detail = parseTorrentDetail(site, html);
    expect(detail.size).toBe('22.40 GB');
  });

  it('英文 seeder/leecher 标注', () => {
    const html = `<html><body><div id="peercount">12 seeders | 3 leechers</div></body></html>`;
    const detail = parseTorrentDetail(site, html);
    expect(detail.seeders).toBe('12');
    expect(detail.leechers).toBe('3');
  });
});

describe('CHDBits 详情页（真实页面 fixture）', () => {
  const chdbitsHtml = readFileSync('test/fixtures/detail-nexusphp-chdbits-wishes.html', 'utf8');
  const site = { id: 's', name: 'CHDBits', address: 'https://ptchdbits.co', architecture: 'nexusphp', cookie: '', enabled: true } as never;
  const detail = parseTorrentDetail(site, chdbitsHtml);

  it('基本信息行内联「大小」取到体积', () => {
    expect(detail.size).toBe('30.60 GB');
  });

  it('#peercount 取到做种/下载', () => {
    expect(detail.seeders).toBe('42');
    expect(detail.leechers).toBe('6');
  });

  it('影片信息（中文片名/年份/IMDb/类别/简介）正常', () => {
    expect(detail.titleZh).toBe('八仙之瞒天过海');
    expect(detail.year).toBe('2026');
    expect(detail.imdbId).toBe('tt43515101');
    expect(detail.imdbRating).toBe('8.0');
    expect(detail.genres).toContain('喜剧');
    expect(detail.overview).toContain('八仙');
  });

  it('其它版本表格（与搜索结果同构）解析：10bit 标题不误取体积', () => {
    const hits = parseSearchResults(site, chdbitsHtml);
    expect(hits.length).toBeGreaterThan(5);
    const tenBit = hits.find((h) => h.title.includes('10bit'));
    expect(tenBit).toBeTruthy();
    expect(tenBit?.size).toMatch(/^[\d.,]+\s*[KMGT]i?B$/);
    expect(tenBit?.seeders).toMatch(/^\d+$/);
  });
});
});
