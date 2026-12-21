import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  fetchGazelleCommunitySeeding,
  gazelleSelfUserId,
  parseGazelleUserPage,
} from './gazelle-html';
import { fetchSiteStats } from './site-query';
import type { StoredSite } from './site-store';
import type { HttpResponse } from './downloaders';

function site(host: string, schema: string, token: string | null = null): StoredSite {
  return {
    id: 'g1', name: host, address: `https://${host}`, architecture: 'gazelle',
    cookie: 'session=abc', passkey: null, webToken: null, webDeviceId: null, webVisitorId: null, token,
    userAgent: null, tags: [], downloadTags: null, pages: [], enabled: true, createdAt: 1,
    meta: { aka: [], schema, buckets: [], dead: false, hosts: [host] },
  } as StoredSite;
}

function res(text: string, ok = true, status = 200): HttpResponse {
  return { status, ok, text, getHeader: () => null };
}

/** 旧版 Gazelle 统计盒：div(标题) + ul.stats；Community 盒的 Uploaded 是上传个数 */
const GAZELLE_PAGE = `<html><body>
<div id="userinfo"><a class="username" href="user.php?id=311165">shitou</a></div>
<div class="panel__heading">Stats</div>
<ul class="stats">
  <li>Uploaded: 1.23 TB</li>
  <li>Downloaded: 45.60 GB</li>
  <li>Ratio: 2.85 (<span class="tooltip" title="2.8543">2.85</span>)</li>
  <li>Bonus Points: 123,456</li>
  <li>Joined: <span class="time" title="Jan 1 2020, 08:00">Jan 1 2020, 08:00</span></li>
</ul>
<div class="panel__heading">Personal</div>
<ul class="stats">
  <li>Class: <span class="rank">Power User</span></li>
  <li>Paranoia Level: 10</li>
</ul>
<div class="panel__heading">Community</div>
<ul class="stats">
  <li>Seeding: 42</li>
  <li>Uploaded: 108</li>
  <li>Invited: 7</li>
</ul>
</body></html>`;

/** PTP 新版面板：div.panel__heading + div.panel__body > ul.list */
const PTP_PAGE = `<html><body>
<div class="panel__heading">Stats</div>
<div class="panel__body"><ul class="list">
  <li>Uploaded: 12.34 TB</li>
  <li>Downloaded: 1.20 TB</li>
  <li>Ratio: 10.28</li>
  <li>Points: 88,000</li>
</ul></div>
<div class="panel__heading">Personal</div>
<div class="panel__body"><ul class="list"><li>Class: Elite TM</li></ul></div>
<div class="panel__heading">Community</div>
<div class="panel__body"><ul class="list"><li>Seeding: <span class="tooltip" title="320.50 GB">15</span></li><li>Seeding size: 320.50 GB</li></ul></div>
</body></html>`;

/** HDF 法语版：Statistiques / Infos personnelles，数值挂在 li（或内部 span.tooltip）的 title 上 */
const HDF_PAGE = `<html><body>
<a class="username" href="user.php?id=777">fredo</a>
<div>Statistiques</div>
<ul class="stats">
  <li class="tooltip" title="3.40 TB">Uploadé :</li>
  <li class="tooltip" title="120.00 GB">Téléchargé :</li>
  <li>Ratio : <span class="tooltip" title="28.33">28.33</span></li>
  <li>Ratio requis : <span class="tooltip" title="0.60">0.60</span></li>
  <li>Points par heure : 12</li>
</ul>
<div>Infos personnelles</div>
<ul class="stats"><li>Rang : Elite</li></ul>
<div>Communauté</div>
<ul class="stats"><li>Seed : 9</li><li>Uploadé : 3</li></ul>
<span id="bonus_points_number_link"><span>5,432</span></span>
</body></html>`;

/** Luminance（Empornium）：整页一个 ul.stats，做种数在顶栏 nav_seeding_r */
const LUMINANCE_PAGE = `<html><body>
<a class="username" href="user.php?id=9001">someone</a>
<a id="nav_seeding" href="torrents.php?type=seeding"><span id="nav_seeding_r">23</span></a>
<ul class="stats">
  <li>Joined: <span class="time" title="2020-01-01 08:00">Jan 1 2020</span></li>
  <li>Uploaded: 8.88 TB</li>
  <li>Downloaded: 8.88 GB</li>
  <li>Ratio: <span>1000.00</span></li>
  <li>Class: <span class="rank">Ultimate User</span></li>
  <li title="Uploaded: 56">Uploaded: 56</li>
  <li>Seeding Size: 456.78 GB</li>
  <li>Forum Posts: 12</li>
</ul>
<div id="bonusdiv"><h4>Credits: 9,876</h4></div>
</body></html>`;

describe('Gazelle 用户页统计盒解析', () => {
  it('旧版 Gazelle：Stats 盒取体积，Community 盒的 Uploaded 个数不混淆', () => {
    const stats = parseGazelleUserPage(GAZELLE_PAGE);
    expect(stats).toMatchObject({
      userId: '311165',
      username: 'shitou',
      uploaded: '1.23 TB',
      downloaded: '45.60 GB',
      ratio: '2.85', // 文本值优先：title 只在文本为空时兜底（PTP 的 title 是附加信息）
      bonus: '123456',
      level: 'Power User',
      uploads: 108,
    });
  });

  it('PTP 新版面板：panel__body > ul.list 同样解析', () => {
    const stats = parseGazelleUserPage(PTP_PAGE);
    expect(stats).toMatchObject({
      uploaded: '12.34 TB',
      downloaded: '1.20 TB',
      ratio: '10.28',
      bonus: '88000',
      level: 'Elite TM',
    });
    expect(stats?.seedingCount).toBe(15);
  });

  it('HDF 法语：title 属性里的体积、Rang 等级、Ratio requis 不误当分享率', () => {
    const stats = parseGazelleUserPage(HDF_PAGE);
    expect(stats).toMatchObject({
      userId: '777',
      uploaded: '3.40 TB',
      downloaded: '120.00 GB',
      ratio: '28.33',
      level: 'Elite',
    });
  });

  it('Luminance：单 ul.stats + 顶栏做种数 + Credits', () => {
    const stats = parseGazelleUserPage(LUMINANCE_PAGE);
    expect(stats).toMatchObject({
      userId: '9001',
      uploaded: '8.88 TB',
      downloaded: '8.88 GB',
      ratio: '1000.00',
      level: 'Ultimate User',
      seedingCount: 23,
      seedingVolume: '456.78 GB',
      uploads: 56,
    });
    expect(stats?.bonus).toBe('9876');
  });

  it('首页自链接：a.username 优先，避免抓到页面别处他人的链接', () => {
    const home = `<div><a href="user.php?id=999">别人</a><a class="username" href="user.php?id=311165">我</a></div>`;
    expect(gazelleSelfUserId(home)).toBe('311165');
  });
});

describe('Gazelle 统计读取流程', () => {
  it('PTP：先抓 index.php 拿 id，再请求 user.php?id=，不再打无 id 的 user.php（400）', async () => {
    const http = vi.fn(async (url: string) => {
      if (url.endsWith('/index.php')) return res('<a class="username" href="user.php?id=311165">shitou</a>');
      if (url.includes('user.php?id=311165')) return res(PTP_PAGE);
      return res('', false, 400);
    });
    const stats = await fetchSiteStats(site('passthepopcorn.me', 'Gazelle'), http);
    expect(stats.uploaded).toBe('12.34 TB');
    expect(stats.downloaded).toBe('1.20 TB');
    const urls = http.mock.calls.map((call) => String(call[0]));
    expect(urls.some((u) => u.endsWith('/user.php'))).toBe(false);
  });

  it('Anthelion / HDF：做种数走 ajax.php?action=community_stats', async () => {
    const http = vi.fn(async (url: string) => {
      if (url.endsWith('/index.php')) return res('<a class="username" href="user.php?id=42">me</a>');
      if (url.includes('user.php?id=42')) return res(GAZELLE_PAGE);
      if (url.includes('action=community_stats')) return res(JSON.stringify({ status: 'success', response: { seeding: 42 } }));
      return res('', false, 404);
    });
    const stats = await fetchSiteStats(site('hdf.world', 'Gazelle'), http);
    expect(stats.seedingCount).toBe(42);
    expect(stats.uploaded).toBe('1.23 TB');
  });

  it('Empornium：首页拿 id 后解析 Luminance 用户页', async () => {
    const http = vi.fn(async (url: string) => {
      if (url.endsWith('/')) return res('<a class="username" href="user.php?id=9001">someone</a>');
      if (url.includes('user.php?id=9001')) return res(LUMINANCE_PAGE);
      return res('', false, 404);
    });
    const stats = await fetchSiteStats(site('empornium.is', 'Luminance'), http);
    expect(stats.uploaded).toBe('8.88 TB');
    expect(stats.seedingCount).toBe(23);
  });

  it('community_stats 未登录时不影响其它字段', async () => {
    const http = vi.fn(async () => res('', false, 403));
    expect(await fetchGazelleCommunitySeeding(site('hdf.world', 'Gazelle'), http)).toBeNull();
  });
});

describe('Gazelle 统计的错误透出', () => {
  it('JSON 与 user.php 都回到登录页时，提示更新登录凭据', async () => {
    const login = '<html><body><form><input type="password" name="password"></form></body></html>';
    const http = vi.fn(async (url: string) => {
      if (url.includes('ajax.php')) return res(JSON.stringify({ status: 'failure', error: 'not logged in' }));
      if (url.endsWith('/index.php') || url.includes('user.php')) return res(login);
      return res(login);
    });
    await expect(fetchSiteStats(site('brokenstones.is', 'GazelleJSONAPI'), http))
      .rejects.toThrow('返回登录页，请先登录站点并更新登录凭据');
  });

  it('Gazelle 家族不再请求 NexusPHP 专用的 getusertorrentlistajax.php', async () => {
    const http = vi.fn(async (url: string) => {
      if (url.endsWith('/index.php')) return res('<a class="username" href="user.php?id=42">me</a>');
      if (url.includes('user.php?id=42')) return res(GAZELLE_PAGE);
      if (url.includes('torrents.php?type=seeding')) return res('<table><tr><td><a href="/torrents.php?id=1">A</a></td><td>1 GB</td></tr></table>');
      return res('', false, 404);
    });
    const stats = await fetchSiteStats(site('anthelion.me', 'Gazelle'), http);
    expect(stats.seedingCount).toBe(42); // 来自 Community 盒，不必抓列表
    const urls = http.mock.calls.map((call) => String(call[0]));
    expect(urls.some((u) => u.includes('getusertorrentlistajax'))).toBe(false);
  });
});

describe('PTP tooltip 布局：title 是附加信息，不是数值', () => {
  /** PTP 的统计值在文本里，tooltip title 放的是体积等附加信息 */
  const PTP_USER_PAGE = `<html><body>
<div class="panel__heading">Stats</div>
<div class="panel__body"><ul class="list">
  <li>Uploaded: <span class="tooltip" title="13452129792.00 bytes">12.54 TB</span></li>
  <li>Downloaded: <span class="tooltip" title="2775648256.00 bytes">2.58 TB</span></li>
  <li>Ratio: <span class="tooltip" title="4.8455">4.84</span></li>
</ul></div>
<div class="panel__heading">Community</div>
<div class="panel__body"><ul class="list">
  <li>Seeding: <span class="tooltip" title="130.8354 TiB">15</span></li>
  <li>Seeding size: <span class="tooltip" title="141414414414144 bytes">130.83 TiB</span></li>
</ul></div>
</body></html>`;

  it('做种数取文本值 15，不把 title 里的体积 130.8354 TiB 当成个数', () => {
    const stats = parseGazelleUserPage(PTP_USER_PAGE);
    expect(stats?.seedingCount).toBe(15);
    expect(stats?.uploaded).toBe('12.54 TB');
    expect(stats?.downloaded).toBe('2.58 TB');
    expect(stats?.ratio).toBe('4.84');
  });

  it('做种体积只取面板文本值，顶栏 stats_seeding 的 title 不是做种体积', () => {
    const stats = parseGazelleUserPage(PTP_USER_PAGE);
    expect(stats?.seedingVolume).toBe('130.83 TiB');
    // PTP 顶栏的 Up/Down 就是上传/下载量（id 名有误导性），title 里放的是上传量，
    // 面板没给做种体积时就该留空，而不是把上传量当做成种体积
    const barOnly = PTP_USER_PAGE.replace('<li>Seeding size: <span class="tooltip" title="141414414414144 bytes">130.83 TiB</span></li>', '')
      + '<ul id="userinfo_stats" class="user-info-bar__list"><li id="stats_seeding" class="user-info-bar__item"><a class="user-info-bar__link" href="torrents.php?type=seeding&amp;userid=125372" title="130.8354 TiB">Up</a>: <span class="user-info-bar__text">130.835 TiB</span></li></ul>';
    expect(parseGazelleUserPage(barOnly)?.seedingVolume).toBeUndefined();
  });
});

describe('PTP 真实用户页（fixture：test/fixtures/user-gazelle-ptp.html）', () => {
  const ptpUserPage = readFileSync('test/fixtures/user-gazelle-ptp.html', 'utf8');

  it('自链接取顶栏 #nav_userinfo，不取页面里别人的 a.username', () => {
    // 页面上有大量 a.username（bonus 历史接收人 gzypt/126026 等），登录用户自己的链接
    // 在顶栏 #nav_userinfo 且没有 username class——取错就会抓到别人的资料页，统计全错
    const stats = parseGazelleUserPage(ptpUserPage);
    expect(stats?.userId).toBe('125372');
    expect(stats?.username).toBe('chdshitou');
    expect(gazelleSelfUserId(ptpUserPage)).toBe('125372');
  });

  it('统计盒取值：上传/下载/分享率/积分/等级', () => {
    const stats = parseGazelleUserPage(ptpUserPage);
    expect(stats).toMatchObject({
      uploaded: '130.835 TiB',
      downloaded: '2.582 TiB',
      ratio: '50.66',
      bonus: '139884035',
      level: 'Power User',
      invites: '0',
    });
  });

  it('Percentile 排名的「Data uploaded: 98%」不当成上传个数，取 Community 盒的 44', () => {
    // 该 li 的 title 挂的是真实体积 130.835 TiB，纯文本是百分比 98%，
    // 既不能当体积也不能当个数
    const stats = parseGazelleUserPage(ptpUserPage);
    expect(stats?.uploads).toBe(44);
  });

  it('做种数取 Community 盒文本 8，做种体积 140.68 GiB（顶栏 Up 的 title 是上传量，不是做种体积）', () => {
    const stats = parseGazelleUserPage(ptpUserPage);
    expect(stats?.seedingCount).toBe(8);
    expect(stats?.seedingVolume).toBe('140.68 GiB');
  });
});

describe('各站顶栏形状：自链接选择器不能只看 a.username', () => {
  it('Anthelion：顶栏是 #nav_user > a.username，页面上唯一的 username 链接就是自己', () => {
    // Anthelion 没有 #nav_userinfo / #userinfo / .userinfo / .user-info-bar，
    // 必须一路回退到 a.username 才对
    const page = `<div id="header"><div id="menu"><ul>
      <li id="nav_user" class="nav_dropdown"><a href="user.php?id=7327" class="username">chdshitou</a></li>
      <li id="nav_logout"><a href="logout.php">Logout</a></li>
    </ul></div></div>`;
    expect(gazelleSelfUserId(page)).toBe('7327');
  });

  it('HD-F：顶栏在 #userinfo_left，username 链接文本为空也不能丢', () => {
    const page = `<div id="head"><div id="userinfo_left"><div class="user-details"><div class="user-name-class">
      <a href="user.php?id=13692" class="username"><strong></strong></a>
      <a href="user.php?id=13692">chdshitou</a>
    </div></div></div></div>`;
    expect(gazelleSelfUserId(page)).toBe('13692');
  });

  it('PTP 详情页：顶栏在前、41 条他人 username 在后，仍取顶栏 id', () => {
    // 上传者/相似影片提交人都是 a.username，旧代码按 a.username 优先会抓到他们
    const page = `<div id="userinfo" class="user-info-bar"><ul id="userinfo_username" class="user-info-bar__list">
      <li id="nav_userinfo" class="user-info-bar__item"><a class="user-info-bar__link" href="user.php?id=125372">chdshitou</a></li>
    </ul></div>
    <table><tr><td>Uploaded by <a class="username" href="user.php?id=111766">mrmreynol</a></td></tr></table>`;
    expect(gazelleSelfUserId(page)).toBe('125372');
  });
});
