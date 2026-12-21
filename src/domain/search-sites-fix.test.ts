import { describe, expect, it, vi } from 'vitest';
import { parseSearchResults, searchSites, searchUrl } from './site-query';
import { parseTorrentleechSearch, torrentleechSearchUrl } from './torrentleech-json';
import { hitMatchesQuery, parseSearchQuery } from './search-match';
import type { StoredSite } from './site-store';
import type { HttpExecutor, HttpResponse } from './downloaders';

function site(overrides: Partial<StoredSite> = {}): StoredSite {
  return {
    id: 's1', name: 'RED', address: 'https://redacted.sh', architecture: 'gazelle',
    cookie: 'c=1', passkey: null, webToken: null, webDeviceId: null, webVisitorId: null, token: null,
    userAgent: null, tags: [], downloadTags: null, pages: [], enabled: true, createdAt: 1,
    meta: { aka: [], schema: 'GazelleJSONAPI', buckets: [], dead: false, hosts: ['redacted.sh'] },
    ...overrides,
  };
}

function res(text: string, ok = true, status = 200): HttpResponse {
  return { status, ok, text, getHeader: () => null };
}

/** Gazelle 音乐站典型结构：组行带「艺人 - 专辑」，种子行只有格式串 */
const RED_PAGE = `<html><body><table class="torrent_table">
<tr class="group"><td class="center cats_col"><div title="Music" class="cats_music"></div></td>
<td colspan="2" class="big_info"><div class="group_info clear">
<a href="artist.php?id=1" dir="ltr">Info</a> - <a href="torrents.php?id=2898618" class="tooltip" title="View torrent group" dir="ltr">Steel And Trees</a> [2026] [Album]</div></td>
<td class="number_column nobr">527.03 MB (Max)</td><td class="number_column">26</td><td class="number_column">30</td><td class="number_column">0</td></tr>
<tr class="group_torrent groupid_2898618 edition_1"><td colspan="3">
<span class="torrent_action_buttons multiple"><a href="torrents.php?action=download&amp;id=6570056" class="tooltip button_dl" title="Download">DL</a></span>
&raquo; <a href="torrents.php?id=2898618&amp;torrentid=6570056">FLAC / 24bit Lossless</a></td>
<td>8</td><td class="nobr">just now</td><td class="number_column nobr">527.03 MB</td>
<td class="number_column">11</td><td class="number_column">12</td><td class="number_column">0</td></tr>
</table></body></html>`;

/** GPW 典型结构：组标题块带年份与原片名，种子行只有画质链，行上带 group-id */
const GPW_PAGE = `<html><body><table class="TableTorrent">
<tr class="TableTorrent-rowMovieInfo"><td><span class="TableTorrent-movieInfoTitle">
<a href="\\torrents.php?id=50927">野兽之心</a><span class="TableTorrent-movieInfoYear">(2026)</span></span>
<div class="TableTorrent-movieInfoSubtitle">Heart of the Beast</div></td></tr>
<tr class="TableTorrent-rowTitle Table-row" group-id="50927" edition-id="1">
<td class="Table-cell is-name" colspan="3"><div class="TableTorrent-title">
<a class="grow" href="#" onclick="toggle()"><span class='TorrentTitle'><span class='TorrentTitle-item resolution'>1080p</span><span class="TorrentTitle-item"> / </span><span class='TorrentTitle-item codec'>H.264</span><span class="TorrentTitle-item"> / </span><span class='TorrentTitle-item source'>WEB</span></span></a>
<a href="torrents.php?action=download&amp;id=119810" data-tooltip="下载">DL</a>
<a href="torrents.php?id=50927&amp;torrentid=119810#torrent119810">PL</a></div></td>
<td class="TableTorrent-cellSize Table-cell">5.95 GB</td><td class="TableTorrent-cellSnatches Table-cell">3</td>
<td class="TableTorrent-cellSeeders Table-cell">17</td><td class="TableTorrent-cellLeechers Table-cell">2</td></tr>
</table></body></html>`;

describe('Gazelle 组标题继承', () => {
  it('种子行只有格式串时补上组标题，关键字复核不再整站落空', () => {
    const hits = parseSearchResults(site(), RED_PAGE);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.title).toBe('FLAC / 24bit Lossless');
    expect(hits[0]!.groupTitle).toBe('Steel And Trees');
    expect(hits[0]!.size).toBe('527.03 MB');
    expect(hits[0]!.seeders).toBe('12');
    // 用户搜的是艺人名：严格复核靠 groupTitle 命中
    expect(hitMatchesQuery(parseSearchQuery('Steel And Trees'), hits[0]!)).toBe(true);
  });

  it('聚合搜索按组标题保留结果（修复「显示搜到却不显示列表」）', async () => {
    const http: HttpExecutor = async (url) => {
      if (url.includes('ajax.php')) return res('{"status":"success","response":{"results":[]}}');
      return res(RED_PAGE);
    };
    const out = await searchSites([site()], 'Steel And Trees', http);
    expect(out.hits).toHaveLength(1);
    expect(out.hits[0]!.groupTitle).toBe('Steel And Trees');
  });
});

describe('FRDS 中文介绍与英文发布名分离', () => {
  const frds = site({ id: 'frds', name: 'FRDS', address: 'https://pt.keepfrds.com', architecture: 'nexusphp', meta: undefined });
  const page = `<table class="torrents"><tr><td class="rowfollow">
    <table><tr><td class="embedded browse_td_name_cell">
      <div class="browse_imdb_poster"><img src="/poster.jpg"></div>
      <a href="details.php?id=1&amp;hit=1" title="【奥德赛】中英字幕 2160p 10bit HEVC 版本"><b><span>【奥德赛】中英字幕 2160p 10bit HEVC 版本</span></b></a>
      <img class="tag"><br><span>The Odyssey 2026 2160p 10bit HDR BluRay 6CH x265 HEVC-PSA<b>[<div class="famfamfam-silk information" title="包含媒体信息"></div>]</b><b>[<font class="recommended">限时禁转</font>]</b></span>
    </td></tr></table></td><td>12.50 GB</td><td>10</td><td>2</td></tr>
    <tr><td class="embedded browse_td_name_cell"><a href="details.php?id=2&amp;hit=1" title="【奥德赛】中英字幕"><b><span>【奥德赛】中英字幕</span></b></a><br><span>The Odyssey 2026 1080p Blu-ray x265 10bit DTSHD-FRDS<b>[热门]</b></span></td><td>6.00 GB</td><td>8</td><td>1</td></tr>
    <tr><td class="embedded browse_td_name_cell"><a href="details.php?id=3&amp;hit=1" title="【艾利之书】"><b><span>【艾利之书】</span></b></a><br><span>The Book of Eli 2010 BluRay 1080p x265</span></td><td>5.00 GB</td><td>7</td><td>0</td></tr></table>`;

  it('按该站结构提取发布名作为标题，中文介绍保留为副标题，去除徽章文本', () => {
    const hits = parseSearchResults(frds, page);
    expect(hits).toHaveLength(3);
    expect(hits[0]?.title).toBe('The Odyssey 2026 2160p 10bit HDR BluRay 6CH x265 HEVC-PSA');
    expect(hits[0]?.subtitleText).toBe('【奥德赛】中英字幕 2160p 10bit HEVC 版本');
    expect(hits[0]?.resolution).toBe('2160P');
    expect(hits[0]?.size).toBe('12.50 GB');
    expect(hits[1]?.title).not.toContain('热门');
  });

  it('FRDS 使用明确搜索范围和状态，不继承上次站内筛选，旧架构档案不覆盖真实域名', async () => {
    const imported = { ...frds, architecture: 'gazelle' as const, meta: { ...site().meta!, schema: 'GazelleJSONAPI' } };
    const request = vi.fn<HttpExecutor>(async (url) => {
      const target = new URL(url);
      expect(target.pathname).toBe('/torrents.php');
      expect(Object.fromEntries(target.searchParams)).toEqual({ search: 'The Odyssey', notnewword: '1', search_area: '0', search_mode: '0', incldead: '1', spstate: '0', inclbookmarked: '0', 'option-torrents': '0' });
      return res(page);
    });
    expect((await searchSites([imported], 'The Odyssey', request)).hits).toHaveLength(2);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('FRDS 区分无结果、无法识别页面和本地复核无匹配，不探测无关 browse.php', async () => {
    const request = vi.fn<HttpExecutor>(async () => res('<html><body>未知页面</body></html>'));
    expect((await searchSites([frds], 'The Odyssey', request)).errors[0]?.message).toContain('未识别到资源列表');
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls.every(([url]) => new URL(url).pathname === '/torrents.php')).toBe(true);
    expect((await searchSites([frds], 'The Odyssey', async () => res('<p>没有找到符合条件的种子</p>'))).errors).toEqual([]);
    expect((await searchSites([frds], 'Unrelated Movie', async () => res(page))).errors[0]?.message).toContain('返回 3 条资源');
  });

  it('FRDS 与模式对英文短词返回零条时，按站内准确模式重试并保留本地复核', async () => {
    const request = vi.fn<HttpExecutor>(async (url) => new URL(url).searchParams.get('search_mode') === '2'
      ? res(page) : res('<h2>搜索结果 "The Odyssey"</h2><p>没有种子。请用准确的关键字重试。</p>'));
    const output = await searchSites([frds], 'The Odyssey', request);
    expect(output.hits).toHaveLength(2);
    expect(output.errors).toEqual([]);
    expect(request).toHaveBeenCalledTimes(2);
    expect(new URL(request.mock.calls[1]![0]).searchParams.get('search')).toBe('The Odyssey');
    expect(new URL(request.mock.calls[1]![0]).searchParams.get('search_area')).toBe('0');
    expect(request.mock.calls[1]![1].headers).toMatchObject({ Cookie: 'c=1' });
  });

  it('FRDS 单词无结果不额外重试，准确模式的 HTTP/登录错误明确显示', async () => {
    const request = vi.fn<HttpExecutor>(async () => res('<p>没有种子。</p>'));
    await searchSites([frds], 'NoSuchMovie', request);
    expect(request).toHaveBeenCalledTimes(1);
    const denied = await searchSites([frds], 'The Odyssey', async (url) => new URL(url).searchParams.get('search_mode') === '2'
      ? res('denied', false, 403) : res('<p>没有种子。</p>'));
    expect(denied.errors[0]?.message).toContain('准确模式重试失败（HTTP 403）');
  });

  it.each(['The Odyssey', '奥德赛'])('聚合搜索 %s 能保留对应影片，不放行无关结果', async (keyword) => {
    const http = vi.fn<HttpExecutor>(async () => res(page));
    const output = await searchSites([frds], keyword, http);
    expect(output.hits.map((hit) => hit.link)).toEqual(['https://pt.keepfrds.com/details.php?id=1&hit=1', 'https://pt.keepfrds.com/details.php?id=2&hit=1']);
    expect(output.outcomes).toEqual([{ siteId: 'frds', hits: 2, error: null }]);
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('其它站点及 FRDS 旧布局不应用此标题换位规则', () => {
    expect(parseSearchResults(site({ address: 'https://pt.example.com', architecture: 'nexusphp', meta: undefined }), page)[0]?.title).toContain('【奥德赛】');
    const legacy = '<table><tr><td><a href="details.php?id=4" title="The Odyssey 2026 1080p">The Odyssey</a></td><td>1.00 GB</td><td>1</td><td>0</td></tr></table>';
    expect(parseSearchResults(frds, legacy)[0]?.title).toBe('The Odyssey 2026 1080p');
  });
});

describe('GPW 组标题（年份 + 原片名）', () => {
  it('从 TableTorrent-movieInfoTitle 取组标题，反斜杠 href 与 group-id 都认', () => {
    const hits = parseSearchResults(site({ address: 'https://greatposterwall.com', name: 'GPW' }), GPW_PAGE);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.groupTitle).toBe('野兽之心 (2026) Heart of the Beast');
    expect(hits[0]!.size).toBe('5.95 GB');
    expect(hits[0]!.seeders).toBe('17');
  });

  it('搜英文原片名也能命中中文站结果', async () => {
    const http: HttpExecutor = async (url) => {
      if (url.includes('ajax.php')) return res('{"status":"success","response":{"results":[]}}');
      return res(GPW_PAGE);
    };
    const out = await searchSites([site({ address: 'https://greatposterwall.com', name: 'GPW' })], 'Heart of the Beast', http);
    expect(out.hits).toHaveLength(1);
  });
});

describe('TorrentLeech JSON 检索', () => {
  const tlSite = site({
    name: 'TL', address: 'https://www.torrentleech.org', architecture: 'torrentleech',
    meta: { aka: [], schema: 'AbstractPrivateSite', buckets: [], dead: false, hosts: ['torrentleech.org'] },
  });

  it('检索 URL 把关键字拼在路径尾（与前端 SEARCH.url 一致）', () => {
    expect(torrentleechSearchUrl(tlSite, 'murder by decree'))
      .toBe('https://www.torrentleech.org/torrents/browse/list/query/murder%20by%20decree');
    expect(searchUrl(tlSite, 'murder by decree'))
      .toBe('https://www.torrentleech.org/torrents/browse/list/query/murder%20by%20decree');
  });

  it('解析 torrentList：字节体积、做种/下载、IMDb 编号', () => {
    const hits = parseTorrentleechSearch(tlSite, {
      status: 'success',
      torrentList: [
        { fid: '12345', name: 'Murder.By.Decree.1979.1080p.BluRay.x264-GRP', size: 9663676416, seeders: 12, leechers: 3, completed: 40, imdbID: 'tt0079592', rating: 7.2, genres: 'Mystery' },
      ],
      numFound: 1,
    });
    expect(hits).toHaveLength(1);
    expect(hits[0]!.link).toBe('https://www.torrentleech.org/torrent/12345');
    expect(hits[0]!.size).toBe('9 GB');
    expect(hits[0]!.seeders).toBe('12');
    expect(hits[0]!.imdbId).toBe('tt0079592');
    expect(hits[0]!.resolution?.toLowerCase()).toBe('1080p');
  });

  it('聚合搜索走 JSON 端点；结构不符时给可读原因', async () => {
    const http = vi.fn<HttpExecutor>(async (url) => {
      expect(url).toContain('/torrents/browse/list/query/');
      return res(JSON.stringify({ torrentList: [{ fid: '1', name: 'Murder By Decree 1979', size: 1000, seeders: 1, leechers: 0 }] }));
    });
    const out = await searchSites([tlSite], 'Murder By Decree', http);
    expect(out.hits).toHaveLength(1);
    expect(out.hits[0]!.title).toBe('Murder By Decree 1979');

    const bad: HttpExecutor = async () => res('<html><body>login</body></html>');
    const failed = await searchSites([tlSite], 'Murder By Decree', bad);
    expect(failed.hits).toHaveLength(0);
    expect(failed.errors[0]!.message).toContain('TorrentLeech');
  });
});

describe('本地复核放宽（站点 OR 匹配时不再静默零结果）', () => {
  it('严格整词一条不剩时按前缀匹配放行（CG 搜 the devil command 实测）', async () => {
    const cg = site({
      name: 'CG', address: 'https://cinemageddon.net', architecture: 'cinemageddon',
      meta: { aka: [], schema: 'CinemaGeddon', buckets: [], dead: false, hosts: ['cinemageddon.net'] },
    });
    const page = `<html><body><table class="torrent_table">
<tr class="prim"><td class="nobr"><a href="details.php?id=1">The Devil's Commandment [Italy] [1956/DVDRIP/x264]</a></td>
<td class="nobr">707.87 MB</td><td class="nobr">5</td><td class="nobr">1</td></tr>
</table></body></html>`;
    const http: HttpExecutor = async () => res(page);
    const out = await searchSites([cg], 'the devil command', http);
    expect(out.outcomes[0]!.hits).toBe(1);
    expect(out.hits).toHaveLength(1);
  });

  it('站点结果与关键字无关时仍然滤掉（不滥用放宽）', async () => {
    const cg = site({
      name: 'CG', address: 'https://cinemageddon.net', architecture: 'cinemageddon',
      meta: { aka: [], schema: 'CinemaGeddon', buckets: [], dead: false, hosts: ['cinemageddon.net'] },
    });
    const page = `<html><body><table class="torrent_table">
<tr class="prim"><td class="nobr"><a href="details.php?id=1">Godzilla [1954/JAPANESE/x264]</a></td>
<td class="nobr">1.00 GB</td><td class="nobr">5</td><td class="nobr">1</td></tr>
</table></body></html>`;
    const http: HttpExecutor = async () => res(page);
    const out = await searchSites([cg], 'the devil command', http);
    expect(out.hits).toHaveLength(0);
  });
});

describe('NexusPHP browse.php 兜底', () => {
  it('torrents.php 零结果时按 browse.php 再试一次（inTheShadow 检索入口实证）', async () => {
    // 未命中读取档案的 NexusPHP 站：主形态 torrents.php?search= 零结果，
    // 兜底形态 browse.php?search= 有结果——inTheShadow 的检索入口就是 browse.php
    const its = site({ name: 'ITS', address: 'https://pt.example.com', architecture: 'nexusphp', meta: undefined });
    const browsePage = `<html><body><table class="torrent_table">
<tr><td class="rowfollow"><a href="details.php?id=81679&amp;hit=1">City.of.God.S02E01.1080p.WEB.h264-GRACE</a></td>
<td class="nobr">3.57 GB</td><td class="nobr">3</td><td class="nobr">1</td></tr>
</table></body></html>`;
    const http = vi.fn<HttpExecutor>(async (url) => {
      if (url.includes('browse.php')) return res(browsePage);
      return res('<html><body><table class="torrent_table"></table></body></html>');
    });
    const out = await searchSites([its], 'City of God', http);
    expect(out.hits).toHaveLength(1);
    expect(http).toHaveBeenCalledTimes(2);
    expect(http.mock.calls[1]![0]).toContain('browse.php?search=City%20of%20God');
  });
});
