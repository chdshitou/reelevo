import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  cleanSubtitle,
  extractFacets,
  fetchHomepage,
  fetchSiteStats,
  fetchWithCookie,
  fetchUserInfo,
  formatSize,
  parseSearchResults,
  parseSeedingList,
  parseSeedingTable,
  parseSize,
  parseInfoBar,
  parseUserInfo,
  searchSites,
  searchUrl,
  seedingUrl,
  userInfoUrl,
} from './site-query';
import type { StoredSite } from './site-store';
import type { HttpResponse } from './downloaders';

function site(overrides: Partial<StoredSite> = {}): StoredSite {
  return {
    id: 's1', name: '葡萄', address: 'https://pt.sjtu.edu.cn', architecture: 'nexusphp',
    cookie: 'c=1', passkey: null, webToken: null, webDeviceId: null, webVisitorId: null, token: null,
    userAgent: null, tags: [], downloadTags: null, pages: [], enabled: true, createdAt: 1,
    ...overrides,
  };
}

function res(text: string, ok = true, status = 200): HttpResponse {
  return { status, ok, text, getHeader: () => null };
}

describe('URL 构造', () => {
  it('按架构生成搜索 URL', () => {
    expect(searchUrl(site(), 'abc')).toBe('https://pt.sjtu.edu.cn/torrents.php?search=abc');
    // Unit3D 的检索参数是 name（站点内联 JS 实证），旧版的 search 一并带上兼容
    expect(searchUrl(site({ architecture: 'unit3d' }), 'a b')).toBe('https://pt.sjtu.edu.cn/torrents?name=a%20b&search=a%20b');
    expect(searchUrl(site({ architecture: 'gazelle' }), 'x')).toContain('searchstr=x');
    // Piggo 按 PT-depiler 声明归 NexusPHP，且 piggo.me 走 /search.php 绕开 torrents.php 的 WAF 质询
    expect(searchUrl(site({ architecture: 'piggo', address: 'https://piggo.me' }), 'x'))
      .toBe('https://piggo.me/search.php?search=x');
    expect(searchUrl(site({ architecture: 'piggo', address: 'https://piggo.me' }), 'x'))
      .not.toContain('torrents.php');
    // inTheShadow 是 NexusPHP 变体，检索走 browse.php?search=（站点表单 action 实证）
    expect(searchUrl(site({ address: 'https://shadowthein.net' }), 'band'))
      .toBe('https://shadowthein.net/browse.php?search=band');
  });

  it('NexusPHP 用户资料：数字 passkey 当 uid', () => {
    expect(userInfoUrl(site({ passkey: '12345' }))).toBe('https://pt.sjtu.edu.cn/userdetails.php?id=12345');
    expect(userInfoUrl(site({ passkey: 'abcdef' }))).toBe('https://pt.sjtu.edu.cn/userdetails.php');
  });
});

describe('搜索结果解析', () => {
  it('抽取标题/体积/做种', () => {
    const html = `<table><tr class="torrent">
      <td><a href="details.php?id=101" title="t">某电影 2024</a></td>
      <td>12.5 GB</td><td>3</td><td>7</td></tr>
      <tr><td><a href="details.php?id=102">另一部剧</a></td><td>800 MB</td><td>10</td><td>2</td></tr>
      <tr><td><a href="/about">无关</a></td></tr></table>`;
    const hits = parseSearchResults(site(), html);
    expect(hits.map((h) => h.title)).toEqual(['某电影 2024', '另一部剧']);
    expect(hits[0]?.link).toBe('https://pt.sjtu.edu.cn/details.php?id=101');
    expect(hits[0]?.size).toBe('12.5 GB');
    expect(hits[0]?.seeders).toBe('3');
    expect(hits[0]?.leechers).toBe('7');
  });

  it('空页面返回空', () => {
    expect(parseSearchResults(site(), '<html><body>无结果</body></html>')).toEqual([]);
  });

  it('排除用户资料/账户链接，只保留种子结果并提取副标题', () => {
    const html = `<div class="userbar">欢迎回来, chdshitou <a href="userdetails.php?id=999">chdshitou</a> <a href="mybonus.php">魔力</a> [退出]</div>
      <table><tr class="torrent">
      <td class="embedded"><a href="details.php?id=201" title="某电影 2024 1080p">某电影 2024</a><br><font class="small">副标题：中文字幕 · 国英双语</font></td>
      <td>4.7 GB</td><td>5</td><td>1</td></tr></table>`;
    const hits = parseSearchResults(site(), html);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.title).toBe('某电影 2024 1080p'); // 取更长的 title 属性
    expect(hits[0]?.subtitleText).toContain('中文字幕');
    expect(hits[0]?.subtitle).toBe('中英字幕'); // 「国英双语」→ 中英字幕
    expect(hits.map((h) => h.title)).not.toContain('chdshitou');
    expect(hits.some((h) => /欢迎回来|魔力/.test(h.title))).toBe(false);
  });
});

describe('搜索结果解析：体积/做种/下载兜底', () => {
  it('数字单元格容忍千分位', () => {
    const html = `<table><tr><td><a href="details.php?id=501" title="t">某电影</a></td><td>1.5 TB</td><td>1,024</td><td>256</td></tr></table>`;
    const hits = parseSearchResults(site(), html);
    expect(hits[0]?.seeders).toBe('1,024');
    expect(hits[0]?.leechers).toBe('256');
    expect(hits[0]?.size).toBe('1.5 TB');
  });

  it('div 布局无表格：向上找结果容器拿到体积与做种/下载', () => {
    const html = `<div class="results"><div class="torrent">
      <div class="name"><a href="details.php?id=301" title="某电影 2024 2160p">某电影 2024</a></div>
      <div class="meta">22.40 GB · 216个做种 · 18个下载</div>
    </div></div>`;
    const hits = parseSearchResults(site(), html);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.size).toBe('22.40 GB');
    expect(hits[0]?.seeders).toBe('216');
    expect(hits[0]?.leechers).toBe('18');
  });

  it('兜底不跨结果边界：无统计的相邻结果不会拿到别条的数据', () => {
    const html = `<div class="results">
      <div class="torrent"><div class="name"><a href="details.php?id=401">电影A 2024</a></div><div class="meta">10.00 GB · 5个做种 · 1个下载</div></div>
      <div class="torrent"><div class="name"><a href="details.php?id=402">电影B 2024</a></div></div>
    </div>`;
    const hits = parseSearchResults(site(), html);
    expect(hits).toHaveLength(2);
    expect(hits[0]?.size).toBe('10.00 GB');
    expect(hits[1]?.size).toBeUndefined();
    expect(hits[1]?.seeders).toBeUndefined();
  });

  it('严格体积样式：标题里的年份+单位开头不会被误当体积', () => {
    const html = `<div class="results"><div class="torrent">
      <div class="name"><a href="details.php?id=601" title="Super Troopers 3 2026 Blu-Ray">Super Troopers 3 2026 Blu-Ray</a></div>
    </div></div>`;
    const hits = parseSearchResults(site(), html);
    expect(hits[0]?.size).toBeUndefined();
  });
});

describe('搜索结果解析：体积误取标题回归', () => {
  it('标题含 10bit 时体积取大小列，不是整个标题格', () => {
    const html = `<table><tr>
      <td><a href="details.php?id=701" title="t">All Wishes Come True 2026 2160p WEB-DL 60Fps HQ DoVi H265 10bit DTS5.1-UBWEB</a></td>
      <td>转载, WEB-DL, H.265, 4K</td><td>30.60 GB</td><td>1时25分</td><td>42</td><td>6</td></tr></table>`;
    const hits = parseSearchResults(site(), html);
    expect(hits[0]?.size).toBe('30.60 GB');
    expect(hits[0]?.seeders).toBe('42');
    expect(hits[0]?.leechers).toBe('6');
  });

  it('体积只取匹配片段：单元格带额外文字时不整格返回', () => {
    const html = `<table><tr><td><a href="details.php?id=702" title="t">某电影</a></td><td>12.5 GB (免费)</td><td>3</td><td>7</td></tr></table>`;
    const hits = parseSearchResults(site(), html);
    expect(hits[0]?.size).toBe('12.5 GB');
  });
});

describe('搜索结果解析：CHDBits 嵌套标题表（table.torrentname）', () => {
  /** CHDBits 搜索结果：结果行内嵌 table.torrentname 放标题+副标题，
   *  大小写成「20.72<br>GB」，做种/下载是 <b><a> 裸数字，表头 colhead 带 img title */
  const nested = (id: string, title: string, size: string, seeders: string, leechers: string) => `
    <tr>
      <td class="rowfollow nowrap"><a href="torrents.php?cat=405"><img alt="Animations"></a></td>
      <td class="rowfollow" width="100%" align="left"><table class="torrentname"><tbody><tr>
        <td class="embedded"><a title="${title}" href="details.php?id=${id}&amp;hit=1"><b>${title}</b></a><br>
          <font class="subtitle">&nbsp;八仙！/八仙之瞒天过海 | 导演: 牟正洋</font></td>
        <td width="50" class="embedded" align="center"><a href="download.php?id=${id}"><img alt="download"></a>
          <a href="javascript: bookmark(${id},0);"><img alt="收藏"></a><br><img src="imdb.gif">8.0</td>
      </tr></tbody></table></td>
      <td class="rowfollow"><a href="comment.php?pid=${id}">0</a></td>
      <td class="rowfollow nowrap"><span title="2026-11-06">17分</span></td>
      <td class="rowfollow">${size}</td>
      <td class="rowfollow" align="center"><b><a href="details.php?id=${id}&amp;dllist=1#seeders">${seeders}</a></b></td>
      <td class="rowfollow"><b><a href="details.php?id=${id}&amp;dllist=2#leechers">${leechers}</a></b></td>
      <td class="rowfollow"><b>3</b></td>
      <td class="rowfollow"><i>匿名</i></td>
      <td class="rowfollow">--</td>
    </tr>`;

  const chdHtml = `<table class="torrents"><tbody>
    <tr><td class="colhead">类型</td><td class="colhead">标题</td><td class="colhead">评论数</td>
      <td class="colhead">存活时间</td><td class="colhead"><img title="大小"></td>
      <td class="colhead"><img title="种子数"></td><td class="colhead"><img title="下载数"></td>
      <td class="colhead"><img title="完成数"></td><td class="colhead">发布者</td><td class="colhead">进度</td></tr>
    ${nested('596642', 'All Wishes Come True 2026 2160p WEB-DL 60Fps HQ DoVi H265 10bit DTS5.1-UBWEB', '30.60<br>GB', '43', '7')}
    ${nested('596591', 'All Wishes Come True 2026 1080p iQIYI WEB-DL H.264 AAC 2.0-ADWeb', '2.09<br>GB', '48', '1')}
  </tbody></table>`;

  it('标题行嵌套时取外层结果行：体积/做种/下载按表头列映射', () => {
    const hits = parseSearchResults(site({ address: 'https://ptchdbits.co' }), chdHtml);
    expect(hits).toHaveLength(2);
    expect(hits[0]?.size).toBe('30.60 GB'); // <br> 拆开的体积拼回并补空格
    expect(hits[0]?.seeders).toBe('43'); // 不是末两个数字单元格（完成数 3 会干扰）
    expect(hits[0]?.leechers).toBe('7');
    expect(hits[1]?.size).toBe('2.09 GB');
    expect(hits[1]?.seeders).toBe('48');
    expect(hits[1]?.leechers).toBe('1');
  });

  it('标题取完整发布名（title 属性），副标题去掉链接与标签', () => {
    const hits = parseSearchResults(site({ address: 'https://ptchdbits.co' }), chdHtml);
    expect(hits[0]?.title).toBe('All Wishes Come True 2026 2160p WEB-DL 60Fps HQ DoVi H265 10bit DTS5.1-UBWEB');
    expect(hits[0]?.subtitleText).toContain('八仙之瞒天过海');
    expect(hits[0]?.subtitleText).not.toContain('download');
  });
});

describe('搜索结果解析：CHDBits 真实搜索页 fixture', () => {
  const chdHtml = readFileSync('test/fixtures/search-nexusphp-chdbits.html', 'utf8');
  const hits = parseSearchResults(site({ address: 'https://ptchdbits.co' }), chdHtml);
  const byId = (id: string) => hits.find((hit) => hit.link.includes(`id=${id}`));

  it('解析出全部 12 条结果', () => {
    expect(hits).toHaveLength(12);
    expect(new Set(hits.map((hit) => hit.link)).size).toBe(12);
  });

  it('用户反馈的三条资源：体积/做种/下载与详情页一致', () => {
    expect(byId('596591')).toMatchObject({ size: '2.09 GB', seeders: '48', leechers: '1' });
    expect(byId('596642')).toMatchObject({ size: '30.60 GB', seeders: '43', leechers: '7' });
    expect(byId('596641')).toMatchObject({ size: '14.76 GB', seeders: '46', leechers: '3' });
  });

  it('每条结果都有体积与做种/下载，标题完整（10bit 不被截断）', () => {
    for (const hit of hits) {
      expect(hit.size, hit.title).toMatch(/^[\d.,]+ [KMGT]i?B$/);
      expect(hit.seeders, hit.title).toMatch(/^[\d,]+$/);
      expect(hit.leechers, hit.title).toMatch(/^[\d,]+$/);
    }
    expect(byId('596642')?.title).toBe('All Wishes Come True 2026 2160p WEB-DL 60Fps HQ DoVi H265 10bit DTS5.1-UBWEB');
  });

  it('副标题带中文片名与字幕标签', () => {
    expect(hits[0]?.subtitleText).toContain('八仙之瞒天过海');
    expect(hits[0]?.subtitle).toBe('中文字幕');
  });
});

describe('Unit3D 真实搜索页 fixture（Blutopia）', () => {
  // test/fixtures/search-unit3d-blutopia.html 取自 Blutopia /torrents 列表页，
  // 做种/下载列表头只有图标、文字在 <th title="做种"> 上，数据列用
  // torrent-search--list__seeders/__leechers 标识——两种信号都得认
  const bluHtml = readFileSync('test/fixtures/search-unit3d-blutopia.html', 'utf8');
  const hits = parseSearchResults(site({ architecture: 'unit3d', address: 'https://blutopia.cc' }), bluHtml);
  const byId = (id: string) => hits.find((hit) => hit.link.endsWith(`/torrents/${id}`));

  it('解析出全部结果，详情链是 /torrents/<id>', () => {
    expect(hits).toHaveLength(3);
    expect(byId('410580')?.link).toBe('https://blutopia.cc/torrents/410580');
  });

  it('体积/做种/下载与页面单元格一致', () => {
    expect(byId('410580')).toMatchObject({ size: '21.1 GiB', seeders: '288', leechers: '1' });
    expect(byId('410508')).toMatchObject({ size: '32.56 GiB', seeders: '18', leechers: '0' });
    expect(byId('410463')).toMatchObject({ size: '90.26 GiB', seeders: '48', leechers: '0' });
  });

  it('每条结果都有体积与做种/下载', () => {
    for (const hit of hits) {
      expect(hit.size, hit.title).toMatch(/^[\d.,]+ [KMGT]i?B$/);
      expect(hit.seeders, hit.title).toMatch(/^[\d,]+$/);
      expect(hit.leechers, hit.title).toMatch(/^[\d,]+$/);
    }
  });
});

describe('inTheShadow（shadowthein.net）适配', () => {
  // NexusPHP 变体（PTD 目录没有该站，结构按离线页面核对）：
  //  - 检索走 browse.php?search=，主表完整发布名在锚点 output 属性里（可见文本被「...」截断）；
  //  - 「Torrents Needing Seeds」区是单格行，下载数写在标题尾部「Name... (1 leechers)」；
  //  - 用户资料表是 td.row2 标签 + td.row3 值，字段只有 Total traffic / Karma /
  //    Tracker Class / Join Date / Invites / Snatched Torrents，没有 Downloaded 与 Ratio。
  const searchHtml = readFileSync('test/fixtures/search-intheshadow.html', 'utf8');
  const userHtml = readFileSync('test/fixtures/user-intheshadow.html', 'utf8');
  const hits = parseSearchResults(site({ address: 'https://shadowthein.net' }), searchHtml);
  const byId = (id: string) => hits.find((hit) => hit.link.includes(`id=${id}`));

  it('主表结果：output 属性里的完整发布名不被「...」截断', () => {
    expect(byId('58918')).toMatchObject({
      title: 'Band of Brothers 2001 1080p BluRay DD5.1 x264-CtrlHD',
      size: '86.83 GB', seeders: '2', leechers: '0',
      resolution: '1080P', group: 'CtrlHD', source: 'BLURAY',
    });
    // 「└Collections:」是去掉合集链接后的空壳标签，不是副标题
    expect(byId('58918')?.subtitleText).toBeUndefined();
  });

  it('「Torrents Needing Seeds」区单格行也入库，下载数取标题尾部', () => {
    expect(hits).toHaveLength(14);
    expect(byId('53567')).toMatchObject({
      title: 'Extraction.2020.720p.NF.WEB-DL.DDP5.1.x264-NTG', leechers: '1',
    });
    // 该区没有体积列、也没有做种（0 做种才进这个区），两个字段必须留空
    expect(byId('53567')?.size).toBeUndefined();
    expect(byId('53567')?.seeders).toBeUndefined();
  });

  it('用户资料：row2/row3 行式解析出上传/积分/等级/加入时间/邀请/完成/做种', () => {
    const info = parseUserInfo(site({ address: 'https://shadowthein.net' }), userHtml);
    expect(info).toMatchObject({
      userId: '5340', username: 'chdshitou',
      uploaded: '35.45 TB', bonus: '3257325.4', level: 'Shade',
      joinTime: '2021-02-28 10:55:06', invites: '0', snatches: 1539, seedingCount: 0,
    });
    // 站点不显示下载量与分享率，这两个字段必须留空而不是编造
    expect(info?.downloaded).toBeUndefined();
    expect(info?.ratio).toBeUndefined();
  });

  it('镜像域名（www 前缀 / meta.hosts）同样走专用解析', () => {
    expect(parseUserInfo(site({ address: 'https://www.shadowthein.net' }), userHtml)?.uploaded).toBe('35.45 TB');
    expect(parseUserInfo(site({
      address: 'https://mirror.example',
      meta: { aka: [], schema: 'nexusphp', buckets: [], dead: false, hosts: ['shadowthein.net'] },
    }), userHtml)?.uploaded).toBe('35.45 TB');
  });

  it('一键读取：首页发现 uid → userdetails.php 专用解析，不再打做种列表', async () => {
    const http = vi.fn(async (url: string) => {
      if (url.endsWith('/')) return res('<a href="/userdetails.php?id=5340">chdshitou</a>');
      if (url.includes('userdetails.php?id=5340')) return res(userHtml);
      return res('', false, 404);
    });
    const stats = await fetchSiteStats(site({ address: 'https://shadowthein.net', passkey: null }), http);
    const urls = http.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.includes('userdetails.php?id=5340'))).toBe(true);
    // 专用解析已从顶栏拿到做种数，不必再请求不存在的 getusertorrentlistajax
    expect(urls.some((u) => u.includes('getusertorrentlist'))).toBe(false);
    expect(stats).toMatchObject({
      userId: '5340', uploaded: '35.45 TB', bonus: '3257325.4', level: 'Shade', seedingCount: 0,
    });
  });
});

describe('Audiences（audiences.me）适配', () => {
  // NexusPHP 但整套换成「ud-」主题：统计卡片全是「值在前、标签在后」，没有 td.rowhead
  // 行式表格。通用「标签 → 后面第一个数字」的正则会这样抓错（离线页面实测）：
  //   上传量 1.142 TB 下载量 4.869 分享率 263454.9 爆米花
  //     → 上传量拿到 1.142 TB（其实是下载量）、分享率拿到 263454.9（其实是爆米花）。
  // fixture 是 userdetails.php 真实页面（chdshitou, uid 12315）。
  const userHtml = readFileSync('test/fixtures/user-nexusphp-audiences.html', 'utf8');
  const aud = (overrides: Partial<StoredSite> = {}) => site({ address: 'https://audiences.me', ...overrides });

  it('用户资料：值在前的卡片里取对上传/下载/分享率/爆米花', () => {
    const info = parseUserInfo(aud(), userHtml);
    expect(info).toMatchObject({
      userId: '12315', username: 'chdshitou',
      uploaded: '5.561 TB', downloaded: '1.142 TB', ratio: '4.869',
      bonus: '263454.9', invites: '0', level: '(杰出公民)Veteran User',
      joinTime: '2021-12-16 10:24:38', seedingCount: 34,
    });
  });

  it('「做种积分」「种子合规积分」不是魔力值，不抢爆米花', () => {
    const info = parseUserInfo(aud(), userHtml);
    expect(info?.bonus).toBe('263454.9');
    expect(info?.bonus).not.toBe('2413465.6');
  });

  it('顶栏（parseInfoBar）按语义 class 取数，也不被值在前顺序带偏', () => {
    const bar = parseInfoBar(userHtml);
    expect(bar).toMatchObject({
      uploaded: '5.561 TB', downloaded: '1.142 TB', ratio: '4.870', bonus: '263454.9', seedingCount: 34,
    });
  });

  it('镜像域名（www 前缀 / meta.hosts）同样走专用解析', () => {
    expect(parseUserInfo(aud({ address: 'https://www.audiences.me' }), userHtml)?.uploaded).toBe('5.561 TB');
    expect(parseUserInfo(site({
      address: 'https://mirror.example',
      meta: { aka: [], schema: 'nexusphp', buckets: [], dead: false, hosts: ['audiences.me'] },
    }), userHtml)?.ratio).toBe('4.869');
  });

  it('一键读取：首页（data-uploader-url 里的 uid）→ userdetails.php 专用解析', async () => {
    const http = vi.fn(async (url: string) => {
      if (url.endsWith('/')) return res('<a href="/userdetails.php?id=12315">chdshitou</a>');
      if (url.includes('userdetails.php?id=12315')) return res(userHtml);
      return res('', false, 404);
    });
    const stats = await fetchSiteStats(aud({ passkey: null }), http);
    const urls = http.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.includes('userdetails.php?id=12315'))).toBe(true);
    // 顶栏「↑ 34 / ↓ 0」已给出种数，不必再打 getusertorrentlistajax
    expect(urls.some((u) => u.includes('getusertorrentlist'))).toBe(false);
    expect(stats).toMatchObject({
      userId: '12315', uploaded: '5.561 TB', downloaded: '1.142 TB', ratio: '4.869', seedingCount: 34,
    });
  });
});

describe('多架构搜索 URL 与详情解析（PT-depiler schema 分流）', () => {
  const meta = (schema: string) => ({ aka: [], schema, buckets: [], dead: false, hosts: [] as string[] });
  it('FileList / CinemaGeddon 走 browse.php?search=', () => {
    expect(searchUrl(site({ architecture: 'filelist' }), 'abc')).toBe('https://pt.sjtu.edu.cn/browse.php?search=abc');
    expect(searchUrl(site({ architecture: 'cinemageddon' }), 'abc')).toBe('https://pt.sjtu.edu.cn/browse.php?search=abc');
    expect(searchUrl(site({ meta: meta('FileList'), architecture: 'unknown' }), 'abc')).toBe('https://pt.sjtu.edu.cn/browse.php?search=abc');
  });

  it('ToTheGlory(TBSource) 走 browse.php?search_field=&c=M', () => {
    expect(searchUrl(site({ meta: meta('TBSource'), architecture: 'unknown' }), 'abc'))
      .toBe('https://pt.sjtu.edu.cn/browse.php?search_field=abc&c=M');
  });

  it('XBTIT 走 index.php?page=torrents&search=，详情链接 page=torrent-details&id=', () => {
    expect(searchUrl(site({ architecture: 'btitracker' }), 'abc')).toContain('index.php?page=torrents&search=abc');
    const html = `<table><tr><td><a href="index.php?page=torrent-details&id=77" title="t">某电影 1080p</a></td><td>4 GB</td><td>1</td><td>2</td></tr></table>`;
    const hits = parseSearchResults(site({ architecture: 'btitracker' }), html);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.link).toContain('page=torrent-details&id=77');
  });

  it('schema 优先于 architecture', () => {
    expect(searchUrl(site({ architecture: 'nexusphp', meta: meta('FileList') }), 'x'))
      .toBe('https://pt.sjtu.edu.cn/browse.php?search=x');
    expect(userInfoUrl(site({ architecture: 'nexusphp', meta: meta('XBTIT') }), '9'))
      .toBe('https://pt.sjtu.edu.cn/index.php?page=userdetails&id=9');
  });

  it('仍不支持的架构返回 null', () => {
    expect(searchUrl(site({ architecture: 'mtorrent' }), 'x')).toBeNull();
  });
});

describe('用户信息解析', () => {
  it('抽取上传/下载/分享率/魔力/邀请', () => {
    const html = `<html><body><table>
      <tr><td>上传</td><td>1.5 TB</td></tr>
      <tr><td>下载</td><td>500 GB</td></tr>
      <tr><td>分享率</td><td>3.00</td></tr>
      <tr><td>魔力</td><td>12,345</td></tr>
      <tr><td>邀请</td><td>2</td></tr>
      </table><a href="userdetails.php?id=42">资料</a></body></html>`;
    const stats = parseUserInfo(site(), html);
    expect(stats?.uploaded).toBe('1.5 TB');
    expect(stats?.downloaded).toBe('500 GB');
    expect(stats?.ratio).toBe('3.00');
    expect(stats?.bonus).toBe('12,345');
    expect(stats?.invites).toBe('2');
    expect(stats?.userId).toBe('42');
  });

  it('无有效信息返回 null', () => {
    expect(parseUserInfo(site(), '<html><body>登录后可查看</body></html>')).toBeNull();
  });
});

describe('一键读取统计', () => {
  it('NexusPHP 无数字 passkey：先抓首页发现用户 id，再抓用户页与做种', async () => {
    const home = '<a href="userdetails.php?id=42">me</a>';
    const details = '<td class="rowhead">传输</td><td>上传量: 1.5 TB 下载量: 500 GB</td></tr><tr><td>分享率</td><td>3.00</td>';
    const seeding = '<table><tr><td><a href="details.php?id=1">T</a></td><td>10 GB</td></tr></table>';
    const http = vi.fn(async (url: string) => {
      if (url.endsWith('/')) return res(home);
      if (url.includes('userdetails.php?id=42')) return res(details);
      if (url.includes('getusertorrentlist')) return res(seeding);
      return res('', false, 404);
    });
    const stats = await fetchSiteStats(site({ passkey: null }), http);
    const urls = http.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.endsWith('/'))).toBe(true); // 首页发现 id
    expect(urls.some((u) => u.includes('userdetails.php?id=42'))).toBe(true);
    expect(stats.uploaded).toBe('1.5 TB');
    expect(stats.downloaded).toBe('500 GB');
    expect(stats.ratio).toBe('3.00');
    expect(stats.userId).toBe('42');
    expect(stats.seedingCount).toBe(1);
  });

  it('数字 passkey 直接当 uid，不再抓首页', async () => {
    const http = vi.fn(async (url: string) => {
      if (url.includes('userdetails.php?id=7')) return res('<td>上传</td><td>2 TB</td>');
      return res('', false, 404);
    });
    await fetchSiteStats(site({ passkey: '7' }), http);
    const urls = http.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.endsWith('/'))).toBe(false); // 未抓首页
    expect(urls.some((u) => u.includes('userdetails.php?id=7'))).toBe(true);
  });
});

describe('聚合搜索', () => {
  it('合并多站结果并收集错误', async () => {
    const http = vi.fn(async (url: string) => {
      if (url.includes('sjtu')) return res('<a href="details.php?id=1">A站结果</a>');
      if (url.includes('other')) return res('<a href="details.php?id=2">B站结果</a>');
      return res('', false, 500);
    });
    const { hits, errors } = await searchSites([
      site({ id: 'a', address: 'https://sjtu.example' }),
      site({ id: 'b', address: 'https://other.example' }),
      site({ id: 'c', address: 'https://bad.example', enabled: false }),
    ], '站结果', http);
    expect(hits.map((h) => h.title).sort()).toEqual(['A站结果', 'B站结果']);
    expect(errors).toEqual([]);
    expect(http).toHaveBeenCalledTimes(2); // 禁用的 c 不查
  });

  it('跳过不支持的架构并报错', async () => {
    const http = vi.fn(async () => res(''));
    const { hits, errors } = await searchSites([site({ architecture: 'mtorrent' })], 'kw', http);
    expect(hits).toEqual([]);
    expect(errors[0]?.message).toContain('尚未接入 mtorrent');
    expect(http).not.toHaveBeenCalled();
  });

  it('本地复核按 recheckKeyword：下发词与复核词不同时按复核词过滤', async () => {
    // IMDb 编号检索：下发 TMDB 解析出的「Band of Brothers 2001」，
    // 复核用「Band of Brothers 2001 tt0108778」（保留 tt 冲突排除 + 标题词 AND）
    const seen: string[] = [];
    const http = vi.fn(async (url: string) => {
      seen.push(url);
      return res([
        '<a href="details.php?id=1">Band of Brothers 2001 1080p WEB-DL</a>',
        '<a href="details.php?id=2">Brotherhood 2001 1080p BluRay</a>',
      ].join(''));
    });
    const { hits } = await searchSites([site()], 'Band of Brothers 2001', http, 'Band of Brothers 2001 tt0108778');
    // 只命中 2001、没命中 Band/Brothers 整词的 Brotherhood 被滤掉
    expect(hits.map((hit) => hit.title)).toEqual(['Band of Brothers 2001 1080p WEB-DL']);
    // 下发各站的仍是 TMDB 解析出的检索词，tt 编号不下发
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain('Band');
    expect(seen[0]).toContain('Brothers');
    expect(seen[0]).toContain('2001');
    expect(seen[0]).not.toContain('tt0108778');
  });

  it('按 concurrency 限制同时在途的站点请求（站点多也不一次全打出去）', async () => {
    let inFlight = 0;
    let peak = 0;
    const http = vi.fn(async (url: string) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      return res('<a href="details.php?id=1">结果</a>');
    });
    const sites = Array.from({ length: 5 }, (_, index) => site({ id: `s${index}`, address: `https://s${index}.example` }));
    const { hits } = await searchSites(sites, '结果', http, '结果', { concurrency: 2 });
    expect(peak).toBeLessThanOrEqual(2);
    expect(peak).toBeGreaterThan(1);
    expect(hits).toHaveLength(5);
    expect(http).toHaveBeenCalledTimes(5);
  });

  it('站点请求超时按该站失败处理，不影响其余站点', async () => {
    const http = vi.fn(async (url: string) => {
      if (url.includes('slow')) await new Promise((resolve) => setTimeout(resolve, 300));
      return res('<a href="details.php?id=1">结果</a>');
    });
    const { hits, errors } = await searchSites([
      site({ id: 'fast', address: 'https://fast.example' }),
      site({ id: 'slow', address: 'https://slow.example' }),
    ], '结果', http, '结果', { timeoutMs: 20 });
    expect(hits.map((hit) => hit.siteId)).toEqual(['fast']);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.siteId).toBe('slow');
    expect(errors[0]?.message).toContain('超时');
  });

  it('不传限流参数时行为与旧版一致（全并发、不设超时）', async () => {
    const http = vi.fn(async (url: string) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return res('<a href="details.php?id=1">结果</a>');
    });
    const { hits } = await searchSites([
      site({ id: 'a', address: 'https://a.example' }),
      site({ id: 'b', address: 'https://b.example' }),
    ], '结果', http);
    expect(hits).toHaveLength(2);
  });

  it('缺省 recheckKeyword 时按下发词复核', async () => {
    const http = vi.fn(async () => res('<a href="details.php?id=1">Band of Brothers 2001 1080p WEB-DL</a>'));
    const { hits } = await searchSites([site()], 'Brothers', http);
    expect(hits.map((hit) => hit.title)).toEqual(['Band of Brothers 2001 1080p WEB-DL']);
  });
});

describe('用户信息抓取', () => {
  it('带上 Cookie 抓取并解析', async () => {
    const http = vi.fn(async (_url, init) => {
      expect((init.headers as Record<string, string>).Cookie).toBe('c=1');
      return res('<td>上传</td><td>2 TB</td>');
    });
    const stats = await fetchUserInfo(site({ passkey: '9' }), http);
    expect('uploaded' in stats && stats.uploaded).toBe('2 TB');
  });

  it('HTTP 错误返回错误对象', async () => {
    const http = vi.fn(async () => res('', false, 403));
    const stats = await fetchUserInfo(site({ passkey: '9' }), http);
    expect('error' in stats && stats.error).toContain('403');
  });
});

describe('筛选维度提取', () => {
  it('从标题提取分辨率/来源/制作组/字幕', () => {
    const f = extractFacets('Movie.2024.2160p.BluRay.中字-GROUP');
    expect(f.resolution).toBe('2160P');
    expect(f.source).toContain('BLURAY');
    expect(f.group).toBe('GROUP');
    expect(f.subtitle).toBe('中文字幕');
  });

  it('无维度时返回空', () => {
    expect(extractFacets('某电影')).toEqual({});
  });
});

describe('副标题清洗（AlphaRatio 等）', () => {
  it('删除 [ | | ]、[ DL | Q | RP ] 旗标方括号', () => {
    expect(cleanSubtitle('[ | | ] /  Scene / Global Freeleech!')).toBe('Scene / Global Freeleech!');
    expect(cleanSubtitle('[ | ] 标题 [DL]')).toBe('标题');
  });

  it('删除重复的发布名（资源标题）', () => {
    expect(cleanSubtitle('[ DL | Q | RP ] Resident.Evil.Vendetta.2017.German.DL.1080p.BluRay.x264.RERiP–ENCOUNTERS / Scene / Global Freeleech!'))
      .toBe('Scene / Global Freeleech!');
    expect(cleanSubtitle('To.Live.and.Die.in.L.A.1985.1080p.BluRay.x264-OFT / Global Freeleech! action, thriller, crime'))
      .toBe('Global Freeleech! action, thriller, crime');
  });

  it('删除旗标方括号与 IMDb tt 编号', () => {
    expect(cleanSubtitle('[ DL | Q | RP ] Resident.Evil.2026.1080p.MA.WEBRip.x265.10bit.DDP.Atmos.5.1-Kronos / Global Freeleech! tt35538033'))
      .toBe('Global Freeleech!');
    expect(cleanSubtitle('action, adventure, horror, sciencefiction, foreign, tt5776208'))
      .toBe('action, adventure, horror, sciencefiction, foreign');
  });

  it('AlphaRatio 截图样本：旗标/发布名/箭头/重复 Freeleech 全部清除', () => {
    expect(cleanSubtitle('Global Freeleech! [ DL | Q | RP ] To.Live.and.Die.in.L.A.1985.1080p.BluRay.x264-OFT / Global Freeleech! action, thriller, crime, tt0090180  ▲6 ▼0'))
      .toBe('Global Freeleech! action, thriller, crime');
    expect(cleanSubtitle('Global Freeleech! [ DL | Q | RP ] To.Live.and.Die.in.L.A.1985.UHD.BluRay.2160p.DTS-HD.MA.5.1.DV.HEVC.HYBRID.REMUX-FraMeSToR / Global Freeleech! tt0090180  ▲7 ▼0'))
      .toBe('Global Freeleech!');
  });

  it('删除做种/下载箭头计数', () => {
    expect(cleanSubtitle('中文字幕 ▲12 ▼3')).toBe('中文字幕');
    expect(cleanSubtitle('1080p ⬆5 ⬇1')).toBe('1080p');
  });

  it('删除 Freeleech! 后的 , , 等多余标点', () => {
    expect(cleanSubtitle('Some.Title / Global Freeleech!, ,')).toBe('Some.Title / Global Freeleech!');
    expect(cleanSubtitle('Freeleech!, , extra')).toBe('Freeleech! extra');
  });

  it('保留有意义的斜杠分隔，折叠连续斜杠', () => {
    expect(cleanSubtitle('A // B')).toBe('A / B');
    expect(cleanSubtitle('Scene / Global Freeleech!')).toBe('Scene / Global Freeleech!');
    expect(cleanSubtitle('BluRay / 中文字幕')).toBe('BluRay / 中文字幕');
  });
});

describe('体积解析与格式化', () => {
  it('解析为字节', () => {
    expect(parseSize('1 TB')).toBe(1024 ** 4);
    expect(parseSize('500 GB')).toBe(500 * 1024 ** 3);
    expect(parseSize('800 MB')).toBe(800 * 1024 ** 2);
    expect(parseSize(undefined)).toBe(0);
  });

  it('格式化为可读', () => {
    expect(formatSize(1024 ** 4)).toBe('1 TB');
    expect(formatSize(1536 * 1024 ** 3)).toBe('1.50 TB');
    expect(formatSize(0)).toBe('0 B');
  });
});

describe('做种列表解析', () => {
  it('统计行数与体积', () => {
    const html = `<table>
      <tr><td><a href="details.php?id=1">A</a></td><td>10 GB</td></tr>
      <tr><td><a href="details.php?id=2">B</a></td><td>20 GB</td></tr>
      <tr><td><a href="/about">无关</a></td><td>5 GB</td></tr>
    </table>`;
    const result = parseSeedingList(html);
    expect(result.count).toBe(2);
    expect(result.volume).toBe('30 GB');
  });

  it('NexusPHP 做种 URL 带 userid', () => {
    expect(seedingUrl(site({ passkey: '42' }), '42')).toContain('getusertorrentlist.php?userid=42&type=seeding');
  });
});

describe('单站统计汇总', () => {
  it('未接入的架构报告具体原因且不发出无效请求', async () => {
    const http = vi.fn(async () => res(''));
    await expect(fetchSiteStats(site({ architecture: 'mtorrent' }), http)).rejects.toThrow('尚未接入 mtorrent');
    expect(http).not.toHaveBeenCalled();
  });

  it.each([
    ['空白页面', '<html><body></body></html>'],
    ['登录页面', '<form><input type="password"></form>'],
    ['验证页面', '<html><head><title>Just a moment</title></head></html>'],
    ['JSON 响应', '{"message":"unauthenticated"}'],
  ])('%s 不伪装成做种 0 或读取成功', async (_name, html) => {
    const http = vi.fn(async () => res(html));
    await expect(fetchSiteStats(site({ passkey: '42' }), http)).rejects.toThrow();
  });

  it('用户信息可用但做种响应无法解析时，不捏造做种数量', async () => {
    const http = vi.fn(async (url: string) => res(url.includes('userdetails') ? '<td>上传</td><td>2 TB</td>' : ''));
    const stats = await fetchSiteStats(site({ passkey: '42' }), http);
    expect(stats.uploaded).toBe('2 TB');
    expect(stats.seedingCount).toBeUndefined();
  });

  it('合并用户信息与做种', async () => {
    const http = vi.fn(async (url: string) => {
      if (url.includes('userdetails')) return res('<td>上传</td><td>2 TB</td><a href="userdetails.php?id=42">');
      if (url.includes('getusertorrentlist')) return res('<table><tr><td><a href="details.php?id=1">A</a></td><td>10 GB</td></tr></table>');
      return res('');
    });
    const stats = await fetchSiteStats(site({ passkey: '42' }), http);
    expect(stats.uploaded).toBe('2 TB');
    expect(stats.userId).toBe('42');
    expect(stats.seedingCount).toBe(1);
    expect(stats.seedingVolume).toBe('10 GB');
  });
});

describe('PT-depiler 站点适配（NexusPHP 差异处理）', () => {
  it('行式解析：传输行取上传/下载/分享率，等级取 img title，魔力取行内数字', () => {
    const html = `<html><body><table>
      <tr><td class="rowhead">传输</td><td class="rowfollow">上传量：1.50 TB<br>下载量：500.00 GB<br>分享率：3.00</td></tr>
      <tr><td class="rowhead">等级</td><td><img src="pic/class/pu.gif" title="Power User" alt="PU"></td></tr>
      <tr><td class="rowhead">魔力值</td><td class="rowfollow">12,345</td></tr>
      </table><div id="info_block"><a href="userdetails.php?id=42">me</a></div></body></html>`;
    const stats = parseUserInfo(site(), html);
    expect(stats?.uploaded).toBe('1.50 TB');
    expect(stats?.downloaded).toBe('500.00 GB');
    expect(stats?.ratio).toBe('3.00');
    expect(stats?.level).toBe('Power User');
    expect(stats?.bonus).toBe('12345');
    expect(stats?.userId).toBe('42');
  });

  it('北洋园：上传量独立成行（不在传输行里）也取得到', () => {
    const html = `<table>
      <tr><td class="rowhead">上传量</td><td class="rowfollow">2.31 TB</td></tr>
      <tr><td class="rowhead">下载量</td><td class="rowfollow">120.40 GB</td></tr>
      <tr><td class="rowhead">分享率</td><td class="rowfollow">20.123</td></tr>
      </table>`;
    expect(parseUserInfo(site({ address: 'https://tjupt.org' }), html)?.uploaded).toBe('2.31 TB');
  });

  it('SpringSunday：积分行的「茉莉」数字当作 bonus', () => {
    const html = `<table>
      <tr><td class="rowhead">传输</td><td class="rowfollow">上传量：1.00 TB 下载量：10.00 GB</td></tr>
      <tr><td class="rowhead">积分</td><td class="rowfollow">茉莉 88,888</td></tr>
      </table>`;
    expect(parseUserInfo(site({ address: 'https://hdcmct.org' }), html)?.bonus).toBe('88888');
  });

  it('首页优先取 #info_block 自我链接，忽略页面别处他人的 userdetails 链接', async () => {
    const home = '<div>最新会员 <a href="userdetails.php?id=999">someone</a></div>'
      + '<div id="info_block"><a href="userdetails.php?id=42">me</a></div>';
    const http = vi.fn(async (url: string) => res(url.endsWith('/') ? home : '<td>上传</td><td>2 TB</td>'));
    const stats = await fetchSiteStats(site({ passkey: null }), http);
    expect(stats.userId).toBe('42');
  });

  it('PTerClub：用户信息请求带强制不缓存头，做种数直读首页顶栏链接与做种大小行', async () => {
    const home = '<div id="info_block"><a href="userdetails.php?id=42">me</a>'
      + '<a href="getusertorrentlist.php?userid=42&amp;type=seeding">做种 42</a></div>';
    const details = '<table><tr><td class="rowhead">传输</td><td>上传量：1.00 TB 下载量：10.00 GB 分享率：1.05</td></tr>'
      + '<tr><td class="rowhead">猫粮</td><td>1,234</td></tr>'
      + '<tr><td class="rowhead">做种大小</td><td>56.78 GB</td></tr></table>';
    const http = vi.fn(async (url: string, _init?: RequestInit) => res(url.endsWith('/') ? home : details));
    const stats = await fetchSiteStats(site({ address: 'https://pter.club', passkey: null }), http);
    expect(stats.seedingCount).toBe(42);
    expect(stats.seedingVolume).toBe('56.78 GB');
    expect(stats.bonus).toBe('1234');
    const urls = http.mock.calls.map((call) => String(call[0]));
    expect(urls.some((u) => u.includes('getusertorrentlist'))).toBe(false); // 顶栏直读不发列表请求
    const init = http.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>)['Cache-Control']).toBe('no-cache, no-store, must-revalidate');
    expect((init.headers as Record<string, string>).Pragma).toBe('no-cache');
  });

  it('HDChina：做种走 POST ajax_getusertorrentlist.php，带 CSRF 并解析 JSON.message 表格', async () => {
    const home = '<meta name="x-csrf" content="tok123"><div id="info_block"><a href="userdetails.php?id=42">me</a></div>';
    const details = '<table><tr><td class="rowhead">传输</td><td>上传量：8.00 TB 下载量：80.00 GB 分享率：100.00</td></tr></table>';
    const seedingHtml = '<div><div>12 | 345.67 GB</div><table><tr><td><a href="details.php?id=1">A</a></td><td>1 GB</td></tr></table></div>';
    const http = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/') || url.includes('index.php')) return res(home);
      if (url.includes('userdetails')) return res(details);
      if (url.includes('ajax_getusertorrentlist')) {
        expect(init?.method).toBe('POST');
        expect(String(init?.body)).toContain('csrf=tok123');
        expect(String(init?.body)).toContain('userid=42');
        expect(String(init?.body)).toContain('type=seeding');
        return res(JSON.stringify({ status: 0, message: seedingHtml }));
      }
      return res('', false, 404);
    });
    const stats = await fetchSiteStats(site({ address: 'https://hdchina.club', passkey: null }), http);
    expect(stats.uploaded).toBe('8.00 TB');
    expect(stats.ratio).toBe('100.00');
    expect(stats.seedingCount).toBe(12);
    expect(stats.seedingVolume).toBe('345.67 GB');
  });

  it('做种 AJAX 摘要「数量 | 体积」优先于逐行数表格', () => {
    const html = '<div><div>7 | 12.34 GB</div><table><tr><td><a href="details.php?id=1">A</a></td><td>1 GB</td></tr></table></div>';
    expect(parseSeedingTable(html)).toEqual({ count: 7, volume: '12.34 GB' });
  });

  it('做种 AJAX 无摘要时回落逐行解析', () => {
    const html = '<table><tr><td><a href="details.php?id=1">A</a></td><td>10 GB</td></tr>'
      + '<tr><td><a href="details.php?id=2">B</a></td><td>20 GB</td></tr></table>';
    expect(parseSeedingTable(html)).toEqual({ count: 2, volume: '30 GB' });
  });

  it('Piggo：按 PT-depiler 声明走 NexusPHP 用户信息读取（userdetails.php）', async () => {
    const http = vi.fn(async (url: string) => {
      if (url.endsWith('/')) return res('<div id="info_block"><a href="userdetails.php?id=7">me</a></div>');
      if (url.includes('userdetails.php?id=7')) {
        return res('<table><tr><td class="rowhead">传输</td><td>上传量：3.00 TB 下载量：30.00 GB 分享率：100.00</td></tr></table>');
      }
      return res('', false, 404);
    });
    const stats = await fetchSiteStats(site({ address: 'https://piggo.me', architecture: 'piggo', passkey: null }), http);
    expect(stats.uploaded).toBe('3.00 TB');
    expect(stats.ratio).toBe('100.00');
    const urls = http.mock.calls.map((call) => String(call[0]));
    expect(urls.some((u) => u.includes('userdetails.php?id=7'))).toBe(true);
  });

  it('fetchHomepage：数字 passkey 免抓首页，非 NexusPHP 家族返回空', async () => {
    const http = vi.fn(async () => res(''));
    expect(await fetchHomepage(site({ passkey: '5' }), http)).toEqual({ userId: '5', seedingFromTopBar: null, infoBar: null });
    expect(http).not.toHaveBeenCalled();
    expect(await fetchHomepage(site({ architecture: 'mtorrent' }), http)).toEqual({ userId: null, seedingFromTopBar: null, infoBar: null });
  });
});

describe('HDChina 真实搜索页 fixture（嵌套标题表 + 行内上传者链接）', () => {
  const html = readFileSync('test/fixtures/search-nexusphp-hdchina.html', 'utf8');
  const hits = parseSearchResults(site({ address: 'https://hdchina.club' }), html);

  it('行内上传者 userdetails 链接不会让数据行被跳过：结果全部带体积/做种/下载', () => {
    expect(hits).toHaveLength(30);
    for (const hit of hits) {
      expect(hit.size, hit.title).toMatch(/^[\d.,]+ [KMGT]i?B$/);
      expect(hit.seeders, hit.title).toMatch(/^[\d,]+$/);
      expect(hit.leechers, hit.title).toMatch(/^[\d,]+$/);
    }
  });

  it('首条置顶资源：体积/做种/下载与页面单元格一致', () => {
    expect(hits[0]).toMatchObject({
      title: 'Spider-Man.Brand.New.Day.2026.iTunes.WEB-DL.4K.HEVC.HDR.DDP-AREY',
      size: '25.26 GB',
      seeders: '47',
      leechers: '41',
    });
  });

  it('顶栏用户信息完整取出：魔力值在 [使用] 后面，userId 取自链接', () => {
    expect(parseUserInfo(site({ address: 'https://hdchina.club' }), html)).toMatchObject({
      userId: '311165',
      uploaded: '50.790 TB',
      downloaded: '3.386 TB',
      ratio: '15.002',
      bonus: '1,064,468.8',
      invites: '0',
    });
  });
});

describe('顶栏用户信息兜底（parseInfoBar）', () => {
  it('HDChina .userinfo：魔力值带 [使用] 前缀也取得到', () => {
    const html = '<div class="userinfo">欢迎回来 ，<a href="userdetails.php?id=1">me</a> 魔力值 [使用]：1,064,468.8 邀请 [发送]：0 分享率：15.002 上传量：50.790 TB 下载量： 3.386 TB</div>';
    expect(parseInfoBar(html)).toEqual({
      uploaded: '50.790 TB',
      downloaded: '3.386 TB',
      ratio: '15.002',
      bonus: '1,064,468.8',
      invites: '0',
    });
  });

  it('PTerClub：猫粮与做种积分并存时取猫粮，不抓做种积分或日期', () => {
    const html = '<table id="info_block"><tr><td>欢迎回来, me <a href="userdetails.php?id=2">me</a> 猫粮 [使用 | 站免池]: 6,117,900.7 签到得猫粮 邀请 [发送]: 8/0 分享率： 6.107 上传量： 48.857 TB 下载量： 8.000 TB 做种积分： 4,827,592.1</td></tr></table>';
    expect(parseInfoBar(html)).toMatchObject({
      uploaded: '48.857 TB',
      downloaded: '8.000 TB',
      ratio: '6.107',
      bonus: '6,117,900.7',
      invites: '8',
    });
  });

  it('SSD：积分叫茉莉，顶栏同时有做种积分', () => {
    const html = '<div id="info_block">欢迎回来, me [茉莉: 1.57M] [邀请: 0] 分享率: 19.701 上传量: 65.564 TB 下载量: 3.328 TB 做种积分: 5.39M</div>';
    expect(parseInfoBar(html)).toMatchObject({ bonus: '1.57', ratio: '19.701', uploaded: '65.564 TB', invites: '0' });
  });

  it('北洋园：顶栏只有上传量，分享率缺失就不猜；等级去掉方括号', () => {
    const html = '<div id="info_block">欢迎, me 等级: [持剑下山] 魔力值 [使用|茉莉园]: 4,569,574.5 做种积分: 1,106,823.8 邀请: 0 上传量: 2.984 TiB</div>';
    expect(parseInfoBar(html)).toEqual({
      uploaded: '2.984 TiB',
      ratio: undefined,
      bonus: '4,569,574.5',
      invites: '0',
      level: '持剑下山',
    });
  });

  it('无标准容器时从正文「欢迎」标记起截取，之前的搜索箱噪声不进作用域', () => {
    const html = '<html><body><div class="custom">搜索箱 类型: 电影 1080p 2026</div>'
      + '<p>欢迎回来, me 分享率： 6.107 上传量： 48.857 TB</p></body></html>';
    expect(parseInfoBar(html)).toMatchObject({ ratio: '6.107', uploaded: '48.857 TB' });
  });

  it('无顶栏返回空（调用方回退整页）', () => {
    expect(parseInfoBar('<html><body><table><tr><td>传输</td><td>1 TB</td></tr></table></body></html>')).toEqual({});
  });

  it('userdetails 缺失字段按顶栏兜底：页面噪声（脚本里的 ratio 400）不污染分享率', () => {
    const html = '<html><body><script>var ratio = 400;</script>'
      + '<div id="info_block">欢迎, me 上传量: 2.984 TiB</div>'
      + '<div>页面别处：分享率 0.01 下载量 1 GB</div></body></html>';
    const stats = parseUserInfo(site({ address: 'https://tjupt.org' }), html);
    expect(stats?.uploaded).toBe('2.984 TiB');
    expect(stats?.ratio).toBeUndefined();
    expect(stats?.downloaded).toBeUndefined();
  });
});

describe('结果行统计：td class 兜底', () => {
  it('无表头表格按 t_size / t_torrents / t_leech 取数，完成数不误当下载数', () => {
    const html = `<table><tr>
      <td class="t_cat">电影</td>
      <td class="t_name"><a href="details.php?id=900" title="某电影 2026 1080p">某电影</a></td>
      <td class="t_time">1月2天</td>
      <td class="t_size">25.26&nbsp;GB</td>
      <td class="t_torrents">47</td>
      <td class="t_leech">41</td>
      <td class="t_completed">69</td>
      <td class="t_uploader"><a href="userdetails.php?id=317546">someone</a></td>
      </tr></table>`;
    const hits = parseSearchResults(site({ address: 'https://hdchina.club' }), html);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ size: '25.26 GB', seeders: '47', leechers: '41' });
  });
});

describe('单站统计：无本地凭据预检', () => {
  it('NexusPHP 无 Cookie/凭据直接提示重新扫码导入，不发请求', async () => {
    const http = vi.fn(async () => res(''));
    await expect(fetchSiteStats(site({ address: 'https://hdchina.club', cookie: '', passkey: null, token: null, webToken: null }), http))
      .rejects.toThrow('未保存登录凭据');
    expect(http).not.toHaveBeenCalled();
  });

  it('有 Cookie 的站正常走读取流程（预检不拦截）', async () => {
    const http = vi.fn(async (url: string) => res(url.endsWith('/')
      ? '<div id="info_block"><a href="userdetails.php?id=9">me</a></div>'
      : '<td class="rowhead">传输</td><td>上传量：1.00 TB 下载量：10.00 GB 分享率：2.00</td>'));
    const stats = await fetchSiteStats(site({ cookie: 'c=1', passkey: null }), http);
    expect(stats.uploaded).toBe('1.00 TB');
  });
});

describe('请求头：同站 Referer', () => {
  it('fetchWithCookie 默认补同站 Referer，extra 可覆盖', async () => {
    const http = vi.fn(async (_url: string, _init?: RequestInit) => res('ok'));
    const refererOf = (call: number): unknown =>
      ((http.mock.calls[call]?.[1] as RequestInit).headers as Record<string, string> | undefined)?.Referer;
    await fetchWithCookie(site({ address: 'https://pt.sjtu.edu.cn' }), 'https://pt.sjtu.edu.cn/userdetails.php?id=1', http);
    expect(refererOf(0)).toBe('https://pt.sjtu.edu.cn/');

    await fetchWithCookie(site({ address: 'https://pt.sjtu.edu.cn' }), 'https://pt.sjtu.edu.cn/torrents.php', http, { Referer: 'https://pt.sjtu.edu.cn/index.php' });
    expect(refererOf(1)).toBe('https://pt.sjtu.edu.cn/index.php');
  });
});

describe('单站统计：userdetails 失败时顶栏兜底', () => {
  it('userdetails 403 也不整站报错，用首页顶栏补上传/下载/分享率/魔力', async () => {
    const home = '<div class="userinfo">欢迎回来 ，<a href="userdetails.php?id=311165">me</a> '
      + '魔力值 [使用]：1,064,468.8 分享率：15.002 上传量：50.790 TB 下载量： 3.386 TB</div>';
    const http = vi.fn(async (url: string) => {
      if (url.endsWith('/')) return res(home);
      if (url.includes('userdetails.php')) return res('', false, 403);
      return res('', false, 404);
    });
    const stats = await fetchSiteStats(site({ address: 'https://hdchina.club', passkey: null }), http);
    expect(stats.uploaded).toBe('50.790 TB');
    expect(stats.downloaded).toBe('3.386 TB');
    expect(stats.ratio).toBe('15.002');
    expect(stats.bonus).toBe('1,064,468.8');
    expect(stats.userId).toBe('311165');
  });
});

describe('搜索结果解析：Gazelle 通用提示语标题与同组多种子', () => {
  const gazelle = site({ name: 'PTP', address: 'https://passthepopcorn.me', architecture: 'gazelle' });

  it('title 属性是「View Torrent」时取链接文本，不当成标题', () => {
    const html = `<table class="torrent_table"><tr class="colhead"><td>Name</td><td>Size</td><td>SN</td><td>LN</td></tr>
    <tr class="torrent"><td>
      <a href="series.php?id=1" title="View Series">La Villa</a> -
      <a href="torrents.php?id=1147732&amp;torrentid=2288904" title="View Torrent">S11E56</a>
      <div class="nobr"><b>Release Name</b>: <span title="La.Villa.S11E56.1080p.WEB-DL.AAC2.0.H.264-BYOR" style="float:none;">La.Villa.S11E56.1080p.WEB-DL.AAC2.0.H.264-BYOR</span></div>
    </td><td>970.59 MB</td><td>0</td><td>0</td></tr></table>`;
    const hits = parseSearchResults(gazelle, html);
    expect(hits).toHaveLength(1);
    // BTN 的行内发布名比链接文本完整，优先取它
    expect(hits[0]!.title).toBe('La.Villa.S11E56.1080p.WEB-DL.AAC2.0.H.264-BYOR');
    expect(hits[0]!.size).toBe('970.59 MB');
  });

  it('AlphaRatio 的 title 属性是「View Auto Torrent」时取链接文本（真实 8 列表格）', () => {
    // AlphaRatio 浏览页真实结构：分类 / 名称 / 文件 / 时间 / 体积 / 下载 / 做种 / 下载者 共 8 列，
    // 列名写在 img 的 title/alt 上；种子链接的 title 全是「View Auto Torrent」，发布名在链接文本里
    const html = `<table id="torrent_table">
    <tr class="colhead"><td class="cats_col"></td><td>Name / <a href="#">Year</a></td><td>Files</td><td>Time</td><td>Size</td>
      <td class="sign"><a href="#"><img src="s.png" alt="Snatches" title="Snatches" /></a></td>
      <td class="sign"><a href="#"><img src="s.png" alt="Seeders" title="Seeders" /></a></td>
      <td class="sign"><a href="#"><img src="s.png" alt="Leechers" title="Leechers" /></a></td></tr>
    <tr class="torrent"><td class="center cats_col"><a href="./torrents.php?action=basic&amp;filter_cat[29]=1"><div title="House" class="cats_music"></div></a></td>
      <td class="big_info"><div class="group_info clear"><span>[ <a href="torrents.php?action=download&amp;id=3588717&amp;authkey=x" title="Download">DL</a> ]</span>
      <a href="torrents.php?id=3588751&amp;torrentid=3588717" title="View Auto Torrent" dir="ltr">Henry_Robin-Cold_Keeps_Me-(ETC798BP)-WEB-2026-PTC</a> /
      <font color="#33A1FF"><strong class="torrent_label tl_scene" title="Scene">Scene</strong></font>
      <div class="tags"><a href="torrents.php?action=basic&amp;taglist=house">house</a> <a href="torrents.php?action=basic&amp;taglist=tt4278346">tt4278346</a></div></div></td>
      <td>6</td><td class="nobr"><span class="time">5 mins ago</span></td><td class="nobr">15.31 MB</td><td>6</td><td>7</td><td>0</td></tr></table>`;
    const hits = parseSearchResults(gazelle, html);
    // DL 链接（torrents.php?action=download&id=）不是种子详情链接，不能混进来
    expect(hits).toHaveLength(1);
    expect(hits[0]!.title).toBe('Henry_Robin-Cold_Keeps_Me-(ETC798BP)-WEB-2026-PTC');
    expect(hits[0]!.size).toBe('15.31 MB');
    expect(hits[0]!.seeders).toBe('7');
    expect(hits[0]!.leechers).toBe('0');
    expect(hits[0]!.link).toBe('https://passthepopcorn.me/torrents.php?id=3588751&torrentid=3588717');
    // 行内标签里的 IMDb 编号要留住：HTML 回退路径没有它就补不到 IMDb 评分
    expect(hits[0]!.imdbId).toBe('tt4278346');
  });

  it('「View User Torrent」等同形态 tooltip 也判为通用提示语', () => {
    const html = `<table class="torrent_table"><tr class="colhead"><td>Name</td><td>Size</td><td>SN</td><td>LN</td></tr>
    <tr class="torrent"><td class="big_info"><div class="group_info">
      <a href="torrents.php?id=50927&amp;torrentid=119810" title="View User Torrent">Chuck.Steel.2018.1080p.BluRay.x264-ORBS</a>
    </div></td><td>5.09 GB</td><td>7</td><td>1</td></tr></table>`;
    const hits = parseSearchResults(gazelle, html);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.title).toBe('Chuck.Steel.2018.1080p.BluRay.x264-ORBS');
  });

  it('法语站 title 属性是「Voir le groupe de torrents」时取链接文本', () => {
    const html = `<table class="torrent_table"><tr class="colhead"><td>Name</td><td>Size</td><td>SN</td><td>LN</td></tr>
    <tr class="group"><td class="big_info"><div class="group_info">
      <a href="torrents.php?id=25617" class="tooltip" title="Voir le groupe de torrents" dir="ltr">Tourments</a> [2026]
    </div></td><td>19.58 GB</td><td>1</td><td>0</td></tr></table>`;
    const hits = parseSearchResults(gazelle, html);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.title).toBe('Tourments');
    expect(hits[0]!.size).toBe('19.58 GB');
  });

  it('NexusPHP 的 title 属性是完整标题，不受通用提示语规则影响', () => {
    const html = `<table><tr><td><a href="details.php?id=99" title="Some.Movie.2024.1080p.WEB-DL">短文本</a></td>
      <td>4.00 GB</td><td>3</td><td>1</td></tr></table>`;
    const hits = parseSearchResults(site(), html);
    expect(hits[0]!.title).toBe('Some.Movie.2024.1080p.WEB-DL');
  });

  it('同组多个种子各出一条：去重键用 torrentid，不用组 id', () => {
    const html = `<table class="torrent_table"><tr class="colhead"><td>Name</td><td>Size</td><td>SN</td><td>LN</td></tr>
    <tr class="group"><td><a href="torrents.php?id=50927">野兽之心</a></td><td>5.95 GB</td><td>3</td><td>0</td></tr>
    <tr class="group_torrent"><td><a href="torrents.php?id=50927&amp;torrentid=119810">1080p / H.264 / WEB</a></td><td>5.95 GB</td><td>17</td><td>0</td></tr>
    <tr class="group_torrent"><td><a href="torrents.php?id=50927&amp;torrentid=119811">2160p / H.265 / WEB</a></td><td>10.99 GB</td><td>6</td><td>0</td></tr>
    </table>`;
    const hits = parseSearchResults(gazelle, html);
    // 组行是全组汇总（体积 Max、做种合计），同组种子行已带真实统计时跳过，只留两条种子
    expect(hits.map((hit) => hit.title)).toEqual(['1080p / H.264 / WEB', '2160p / H.265 / WEB']);
    expect(hits.map((hit) => hit.size)).toEqual(['5.95 GB', '10.99 GB']);
    expect(hits.map((hit) => hit.seeders)).toEqual(['17', '6']);
  });

  it('组行有统计但同组种子行没统计时保留组行（统计只在组行上的站）', () => {
    const html = `<table class="torrent_table"><tr class="colhead"><td>Name</td><td>Size</td><td>SN</td><td>LN</td></tr>
    <tr class="group"><td><a href="torrents.php?id=50927">野兽之心</a></td><td>5.95 GB</td><td>3</td><td>0</td></tr>
    <tr class="group_torrent"><td><a href="torrents.php?id=50927&amp;torrentid=119810">1080p / H.264 / WEB</a></td><td></td><td></td><td></td></tr>
    </table>`;
    const hits = parseSearchResults(gazelle, html);
    expect(hits.map((hit) => hit.title)).toEqual(['野兽之心', '1080p / H.264 / WEB']);
    expect(hits[0]!.size).toBe('5.95 GB');
    expect(hits[0]!.seeders).toBe('3');
  });

  it('纯组行毫无统计且同组有种子行时跳过，不出没体积没做种的废结果', () => {
    // GPW 折叠视图：组行只有标题，体积/做种全在种子行
    const html = `<table><tr class="TableTorrent-rowMovieInfo" group-id="50927">
      <td class="TableTorrent-cellMovieInfoBody"><span class="TableTorrent-movieInfoTitle"><a href="torrents.php?id=50927">野兽之心</a></span></td>
    </tr><tr class="TableTorrent-rowTorrent">
      <td><a href="torrents.php?id=50927&amp;torrentid=119810">1080p / H.264 / WEB / MKV / -50%</a></td>
      <td>5.95 GB</td><td>17</td><td>0</td>
    </tr></table>`;
    const hits = parseSearchResults(gazelle, html);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.title).toBe('1080p / H.264 / WEB / MKV / -50%');
    expect(hits[0]!.seeders).toBe('17');
  });

  it('Anthelion 实测页：rowspan/colspan 表格按列号对齐，标题取发布名、副标题取格式串', () => {
    // 取自 anthelion.me 浏览页真实结构：海报格 rowspan=2、信息格 colspan=3，
    // 种子行首格 colspan=2，列名写在 svg 的 title/alt 上（Snatches/Seeders/Leechers）
    const html = `<table class="box torrent_table cats grouping gallery-toggle" id="torrent_table">
    <tr class="colhead">
      <td class="small"></td><td>Name / <a href="#">Year</a></td><td></td><td>Files</td>
      <td><a href="#">Time</a></td><td><a href="#">Size</a></td>
      <td class="sign snatches"><a href="#"><svg class="tooltip" alt="Snatches" title="Snatches"></svg></a></td>
      <td class="sign seeders"><a href="#"><svg class="tooltip" alt="Seeders" title="Seeders"></svg></a></td>
      <td class="sign leechers"><a href="#"><svg class="tooltip" alt="Leechers" title="Leechers"></svg></a></td>
    </tr>
    <tr class="group">
      <td class="poster_wraper" rowspan="2"><div class="poster_wrap"><a class="torrent_title" href="torrents.php?id=1400119"><img src="/p.jpg"></a></div></td>
      <td class="big_info group_unit" colspan="3"><div class="group_info clear">
        <a href="torrents.php?id=1400119">Heart of the Beast</a> [2026] [R] by <a href="artist.php?tmdb=1">Director</a>
        <div class="tags"><a href="#">drama</a></div>
        <div class="browse_rating"><a href="https://www.imdb.com/title/tt1234567" target="_blank">IMDb:</a> 6.8</div>
      </div></td>
      <td class="nobr"><span class="time tooltip" title="Nov 05 2026, 18:53 UTC">1 day, 21 hours ago</span></td>
      <td class="number_column nobr">2.97 GiB (Max)</td>
      <td class="number_column">8</td><td class="number_column">15</td><td class="number_column">0</td>
    </tr>
    <tr class="group_torrent groupid_1400119" style="font-weight: normal;" id="torrent210874">
      <td colspan="2"><span class="brackets"> <a href="torrents.php?action=download&amp;id=210874">DL</a> | <a href="torrents.php?action=download&amp;id=210874">FL</a> | <a href="reportsv2.php?action=report&amp;id=210874">RP</a> | <span class="thanksContainer"><label class="thanksHeart" title="Thank">&#10084;</label></span> </span>
        &raquo; <a href="torrents.php?id=1400119&amp;torrentid=210874" title="Heart.of.the.Beast.2026.720p.WEB-DL.DDP5.1.H.264-KyoGo">720p / WEB / H264 / EAC3 / Subs / MKV / KyoGo</a>
      </td>
      <td class="number_column">1</td>
      <td class="nobr"><span class="time tooltip" title="Nov 05 2026, 18:53 UTC">1 day, 21 hours ago</span></td>
      <td class="number_column nobr">2.97 GiB</td>
      <td class="number_column">8</td><td class="number_column">15</td><td class="number_column">0</td>
    </tr>
    </table>`;
    const hits = parseSearchResults(gazelle, html);
    // 组行是全组汇总，跳过；只留种子行
    expect(hits).toHaveLength(1);
    // 标题取 title 属性里的发布名（链接文本是给人看的格式串）
    expect(hits[0]!.title).toBe('Heart.of.the.Beast.2026.720p.WEB-DL.DDP5.1.H.264-KyoGo');
    // 副标题回落到链接文本：画质/音轨/字幕/封装信息都在里面
    expect(hits[0]!.subtitleText).toBe('720p / WEB / H264 / EAC3 / Subs / MKV / KyoGo');
    // 体积/做种/下载按列号对齐，不被 Snatches 列（8）和多出来的单元格挪位
    expect(hits[0]!.size).toBe('2.97 GiB');
    expect(hits[0]!.seeders).toBe('15');
    expect(hits[0]!.leechers).toBe('0');
    // 筛选信息：分辨率/来源/制作组都从发布名里认出来
    expect(hits[0]!.resolution).toBe('720P');
    expect(hits[0]!.source).toBe('WEB-DL');
    expect(hits[0]!.group).toBe('KyoGo');
    expect(hits[0]!.subtitle).toBe('有字幕');
  });

  it('TTG 详情页的「[隐藏列表]」折叠链接不当成搜索结果', () => {
    const html = `<table class="main" border="1"><tr><td class="heading" valign="top" align="right" nowrap><a name="seeders">做种者</a><br />
      <a href="/details.php?id=840521" class="sublink">[隐藏列表]</a></td>
      <td valign="top" align=left><b>40 做种者</b></td></tr></table>`;
    const hits = parseSearchResults(gazelle, html);
    expect(hits).toHaveLength(0);
  });

  it('AlphaRatio 的扁平行：DL 链不当标题、View Auto Torrent 不当标题、按列号取统计', () => {
    // AR 是 no_grouping 扁平表：行里同时有下载直链（title="Download"，文本「DL」）、
    // 标题链（title="View Auto Torrent"，文本才是发布名）与分类装饰链接
    const html = `<table class="torrent_table cats no_grouping" id="torrent_table">
    <tr class="colhead"><td class="small cats_col"></td><td width="100%">Name / Year</td><td>Files</td><td>Time</td><td>Size</td><td class="sign">Snatches</td><td class="sign">Seeders</td><td class="sign">Leechers</td></tr>
    <tr class="torrent">
      <td class="center cats_col"><a href="./torrents.php?groupname=&action=basic&filter_cat[8]=1"><div title="Movie" class="cats_movies"></div></a></td>
      <td class="big_info"><div class="group_info clear">
        <span>[ <a href="torrents.php?action=download&amp;id=111&amp;authkey=0&amp;torrent_pass=0" title="Download">DL</a>
        | <a href="reportsv2.php?action=report&amp;id=111" title="Report">RP</a> ]</span>
        <a href="torrents.php?id=222&amp;torrentid=111" title="View Auto Torrent" dir="ltr">Raise.the.Red.Lantern.1991.1080p.BluRay.x264-DRONES</a>
        <div class="tags"><a href="torrents.php?action=basic&amp;taglist=chinese">chinese</a></div>
      </div></td>
      <td>6</td><td class="nobr"><span class="time">1 day ago</span></td><td class="nobr">15.31 GB</td><td>6</td><td>7</td><td>0</td>
    </tr></table>`;
    const hits = parseSearchResults(site({ name: 'AlphaRatio', address: 'https://alpharatio.cc', architecture: 'gazelle' }), html);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.title).toBe('Raise.the.Red.Lantern.1991.1080p.BluRay.x264-DRONES');
    expect(hits[0]!.size).toBe('15.31 GB');
    expect(hits[0]!.seeders).toBe('7');
    expect(hits[0]!.leechers).toBe('0');
    expect(hits[0]!.group).toBe('DRONES');
  });

  it('组行自带统计时也跳过（Anthelion 的组行是全组汇总，留着数字虚高）', () => {
    const html = `<table class="torrent_table"><tr class="colhead"><td>Name</td><td>Size</td><td>SN</td><td>LN</td></tr>
    <tr class="group"><td><a href="torrents.php?id=1400153">The Cabinet of Caligari</a></td><td>5.26 GiB (Max)</td><td>1</td><td>0</td></tr>
    <tr class="group_torrent groupid_1400153"><td><a href="torrents.php?id=1400153&amp;torrentid=210959">720p / HDTV / H264</a></td><td>5.26 GiB</td><td>1</td><td>0</td></tr>
    </table>`;
    const hits = parseSearchResults(gazelle, html);
    expect(hits.map((hit) => hit.title)).toEqual(['720p / HDTV / H264']);
    expect(hits[0]!.size).toBe('5.26 GiB');
  });
});
