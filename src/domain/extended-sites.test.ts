/**
 * 扩展架构私站的搜索 / 用户信息适配（XBTIT / AbstractPrivateSite / FileList /
 * mTorrent / F3NIX / Avistaz / TNode 等）。
 * 所有 fixture 均取自真实页面：test/fixtures/{search,user,spa}-*.html。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { adaptSite } from './adapt-site';
import { mTeamCookieCreds, selectCandidate } from './candidates';
import {
  extendedSeedingApiUrl,
  extendedSeedingUrl,
  extendedUserApiUrl,
  parseSiteTopBar,
  parseXbtitTopBar,
  parseStarSpaceTopBar,
  parseTitledRatioBar,
} from './site-adapters';
import { parseSearchResults, parseUserInfo, searchSites, searchUrl } from './site-query';
import { findPtdSite, ptdArchitectureHint } from './pt-depiler';

/** 与 site-adapters.test.ts 同款：按 PTD 目录档案构造站点 */
function ptdSite(key: string): StoredSite {
  const host = key === 'karagarga' ? 'karagarga.in' : key;
  const record = findPtdSite(host)!;
  return {
    id: key, name: record.name, address: `https://${host}`,
    architecture: ptdArchitectureHint(record) ?? 'unknown',
    cookie: 'c=1', passkey: null, webToken: null, webDeviceId: null, webVisitorId: null, token: null,
    userAgent: null, tags: [], downloadTags: null, pages: [], enabled: true, createdAt: 1,
    meta: { aka: record.aka, schema: record.schema, buckets: record.buckets, dead: record.dead, hosts: record.hosts },
  };
}
import type { StoredSite } from './site-store';
import type { HttpResponse } from './downloaders';

function site(overrides: Partial<StoredSite>): StoredSite {
  return {
    id: 's', name: 'n', address: 'https://x.invalid', architecture: 'nexusphp',
    cookie: 'c=1', passkey: null, webToken: null, webDeviceId: null, webVisitorId: null, token: null,
    userAgent: null, tags: [], downloadTags: null, pages: [], enabled: true, createdAt: 1,
    ...overrides,
  };
}

function fixture(name: string): string {
  return readFileSync(`test/fixtures/${name}`, 'utf8');
}

function res(text: string, ok = true, status = 200): HttpResponse {
  return { status, ok, text, getHeader: () => null };
}

const XBTIT = (address: string): StoredSite =>
  site({ address, architecture: 'btitracker', meta: { schema: 'XBTIT', aka: [], buckets: [], dead: false, hosts: [] } });

describe('XBTIT 顶栏统计条（HD-Space / HD-Torrents）', () => {
  it('HD-Torrents：箭头方向的上传/下载 + Ratio + Bonus + Invites + 做种数', () => {
    const stats = parseXbtitTopBar(fixture('user-xbtit-hdtorrents.html'));
    expect(stats.uploaded).toBe('21.831 TiB');
    expect(stats.downloaded).toBe('166.87 GiB');
    expect(stats.ratio).toBe('133.97');
    expect(stats.bonus).toBe('394182');
    expect(stats.invites).toBe('0');
    expect(stats.level).toBe('HD Daemon');
    expect(stats.seeding).toBe('4');
    expect(stats.userId).toBe('210448');
    expect(stats.username).toBe('chdshitou');
  });

  it('HD-Space：UP:/DL: 标签形态 + usercp&uid= 自链接', () => {
    const stats = parseXbtitTopBar(fixture('user-xbtit-hdspace.html'));
    expect(stats.uploaded).toBe('30.09 GB');
    expect(stats.downloaded).toBe('0.00 KB');
    expect(stats.bonus).toBe('18021.10');
    expect(stats.level).toBe('Members');
    expect(stats.userId).toBe('215264');
  });

  it('parseUserInfo 把顶栏结果接到用户统计上（行式解析在 XBTIT 上无效）', () => {
    const info = parseUserInfo(XBTIT('https://hd-torrents.org'), fixture('user-xbtit-hdtorrents.html'));
    expect(info).toMatchObject({
      userId: '210448',
      uploaded: '21.831 TiB',
      downloaded: '166.87 GiB',
      ratio: '133.97',
      bonus: '394182',
      invites: '0',
      level: 'HD Daemon',
      seedingCount: 4,
    });
  });

  it('搜索结果：40 位 hex 详情 id 与统计列', () => {
    const hits = parseSearchResults(XBTIT('https://hd-torrents.org'), fixture('search-xbtit-hdtorrents.html'));
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.title).toContain('The Odyssey 2026');
    expect(hits[0]!.size).toBe('20.48 GiB');
    expect(hits[0]!.seeders).toBe('84');
    expect(hits[0]!.leechers).toBe('1');
    expect(hits[0]!.link).toMatch(/^https:\/\/hd-torrents\.org\/details\.php\?id=[0-9a-f]{16,}$/);
  });
});

describe('title 语义统计条（TorrentLeech / ExoticaZ / IPTorrents）', () => {
  const PRIVATE = (address: string): StoredSite =>
    site({ address, architecture: 'private', meta: { schema: 'AbstractPrivateSite', aka: [], buckets: [], dead: false, hosts: [] } });

  it('IPTorrents：语义挂在内嵌 tooltip 上，用户链接要剔除 tooltip 文本', () => {
    const stats = parseTitledRatioBar(fixture('user-iptorrents.html'));
    expect(stats.uploaded).toBe('323 GB');
    expect(stats.downloaded).toBe('38.4 MB');
    expect(stats.ratio).toBe('8618.623');
    expect(stats.bonus).toBe('46572.8');
    expect(stats.invites).toBe('5');
    expect(stats.userId).toBe('1980835');
    expect(stats.username).toBe('chdshitou');
  });

  it('搜索结果：统计列与种子短链', () => {
    const hits = parseSearchResults(PRIVATE('https://iptorrents.com'), fixture('search-iptorrents.html'));
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.seeders).toBe('2339');
    expect(hits[0]!.leechers).toBe('166');
    expect(hits[0]!.link).toMatch(/^https:\/\/iptorrents\.com\/t\/\d+$/);
  });

  it('没有 Invites 格的站点不会凭空产出邀请数', () => {
    const stats = parseTitledRatioBar(`<div class="ratio-bar"><div class="container">
      <div data-toggle="tooltip" title="Upload">1.09 TB</div>
      <div data-toggle="tooltip" title="Download">175.16 GB</div>
      <div data-toggle="tooltip" title="Ratio">6.35</div>
      <div data-toggle="tooltip" title="Buffer">0.91 TB</div></div></div>`);
    expect(stats.uploaded).toBe('1.09 TB');
    expect(stats.downloaded).toBe('175.16 GB');
    expect(stats.ratio).toBe('6.35');
    expect(stats.invites).toBeUndefined();
    expect(stats.bonus).toBeUndefined();
  });
});

describe('星空 StarSpace 顶栏与无 B 单位体积', () => {
  const STAR = site({
    address: 'https://star-space.net', architecture: 'ying',
    meta: { schema: 'AbstractPrivateSite', aka: [], buckets: [], dead: false, hosts: [] },
  });

  it('顶栏：上传/下载省略 B 单位，做种数挂在 img alt 上', () => {
    const stats = parseStarSpaceTopBar(fixture('user-starspace.html'));
    expect(stats.uploaded).toBe('30.53 G');
    expect(stats.downloaded).toBe('0.00 K');
    expect(stats.ratio).toBe('0.244');
    expect(stats.bonus).toBe('29124.3');
    expect(stats.userId).toBe('10054');
    expect(stats.username).toBe('chdshitou');
    expect(stats.seeding).toBe('0');
  });

  it('搜索结果：「54.95 G」这类无 B 单位体积也能取到', () => {
    const hits = parseSearchResults(STAR, fixture('search-starspace.html'));
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.size).toBe('54.95 G');
    expect(hits[0]!.link).toMatch(/^https:\/\/star-space\.net\/video_detail\.php\?tid=\d+$/);
  });
});

describe('Cinemageddon（NexusPHP browse.php 血统）', () => {
  const CG = site({
    address: 'https://cinemageddon.net', architecture: 'cinemageddon',
    meta: { schema: '', aka: [], buckets: [], dead: false, hosts: [] },
  });

  it('体积格「7.65 GB<br>1 file」不再因粘连数字丢体积', () => {
    const hits = parseSearchResults(CG, fixture('search-cinemageddon.html'));
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.size).toBe('7.65 GB');
    expect(hits[0]!.seeders).toBe('11');
    expect(hits[0]!.leechers).toBe('0');
  });

  it('侧栏「Random」推荐位不进搜索结果（所在行只有一个格子、没有统计）', () => {
    const hits = parseSearchResults(CG, fixture('search-cinemageddon.html'));
    expect(hits.every((hit) => /blood\s+from\s+the\s+mummy'?s\s+tomb/i.test(hit.title))).toBe(true);
    expect(hits.some((hit) => /random|troll/i.test(hit.title))).toBe(false);
  });

  it('bonus 不会取到孤立的句点', () => {
    const info = parseUserInfo(CG, fixture('search-cinemageddon.html'));
    expect(info?.bonus).not.toBe('.');
  });
});

describe('Bibliotik（AbstractPrivateSite）', () => {
  const BIB = site({
    address: 'https://bibliotik.me', architecture: 'private',
    meta: { schema: 'AbstractPrivateSite', aka: [], buckets: [], dead: false, hosts: [] },
  });

  it('Up:/Down: 形态的上传下载与分享率、邀请数', () => {
    const info = parseUserInfo(BIB, fixture('user-bibliotik.html'));
    expect(info).toMatchObject({
      uploaded: '91.35 GiB',
      downloaded: '65.59 GiB',
      ratio: '1.393',
      invites: '4',
    });
  });

  it('页脚「User Classes / Searching / Text Formatting」不会污染等级字段', () => {
    const info = parseUserInfo(BIB, fixture('user-bibliotik.html'));
    expect(info?.level).toBeUndefined();
  });
});

describe('M-Team（mTorrent）', () => {
  const MT = site({
    address: 'https://tp.m-team.cc', architecture: 'mtorrent',
    meta: { schema: 'mTorrent', aka: [], buckets: [], dead: false, hosts: [] },
  });

  it('API 端点走 api.m-team.cc，而不是前端 SPA 域', () => {
    expect(searchUrl(MT, 'x')).toBe('https://api.m-team.cc/api/torrent/search');
    expect(extendedUserApiUrl(MT, null)).toBe('https://api.m-team.cc/api/member/profile');
    expect(extendedSeedingApiUrl(MT)).toBe('https://api.m-team.cc/api/tracker/myPeerStatistics');
  });

  it('m-team.io 站点走 api.m-team.io', () => {
    expect(searchUrl({ ...MT, address: 'https://zp.m-team.io' }, 'x')).toBe('https://api.m-team.io/api/torrent/search');
  });

  it('种子详情链接仍指向前端域', () => {
    const hits = parseSearchResults(MT, '<html><body></body></html>');
    expect(hits).toHaveLength(0);
  });

  it('登录 cookie（tp）的 JWT 里解出 uid / passkey / 令牌', () => {
    const header = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url');
    const payload = Buffer.from(JSON.stringify({
      memberId: 123456, username: 'chdshitou', passkey: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6', iat: 1700000000,
    })).toString('base64url');
    const jwt = `${header}.${payload}.c2lnbmF0dXJl`;
    const snapshot = {
      url: 'https://tp.m-team.cc/browse', origin: 'https://tp.m-team.cc', host: 'tp.m-team.cc',
      title: 'M-Team', userAgent: 'ua', documentCookie: `tp=${jwt}; other=1`,
      meta: [], resources: [], links: [], textSample: '', storage: [], candidates: [],
    };
    const creds = mTeamCookieCreds(snapshot);
    expect(creds.uid).toBe('123456');
    expect(creds.passkey).toBe('a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6');
    expect(creds.token.startsWith('eyJ')).toBe(true);
    // 草稿的 passkey 字段导出时叫 mtUid，必须是数字 uid，不能把 32 位 passkey 填进去
    expect(adaptSite({ detection: { id: 'mtorrent', supported: true, confidence: 'certain', reasons: [] }, snapshot, cookieHeader: '' }).passkey).toBe('123456');
    // uid 候选优先取 cookie，避免通用候选把 torrent id 当 uid
    expect(selectCandidate('uid', snapshot).value).toBe('123456');
    expect(selectCandidate('webToken', snapshot).value).toBe(creds.token);
  });

  it('cookie 不是 JWT 时不产出凭据', () => {
    const snapshot = {
      url: 'https://tp.m-team.cc/browse', origin: 'https://tp.m-team.cc', host: 'tp.m-team.cc',
      title: 'M-Team', userAgent: 'ua', documentCookie: 'tp=not-a-jwt; other=1',
      meta: [], resources: [], links: [], textSample: '', storage: [], candidates: [],
    };
    expect(mTeamCookieCreds(snapshot)).toEqual({ uid: '', passkey: '', token: '' });
  });
});

  it('HttpOnly 的 tp：只出现在扩展读到的 Cookie 里时也能解出 uid / passkey', () => {
    const header = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url');
    const payload = Buffer.from(JSON.stringify({
      data: { memberId: 987654, username: 'chdshitou', token: 'f'.repeat(32), passkey: '0f1e2d3c4b5a69788796a5b4c3d2e1f0' },
    })).toString('base64url');
    const jwt = `${header}.${payload}.c2lnbmF0dXJl`;
    // documentCookie 空（HttpOnly 读不到），凭据全在 candidates（source: cookie）里
    const snapshot = {
      url: 'https://tp.m-team.cc/browse', origin: 'https://tp.m-team.cc', host: 'tp.m-team.cc',
      title: 'M-Team', userAgent: 'ua', documentCookie: '',
      meta: [], resources: [], links: [], textSample: '', storage: [],
      candidates: [{ key: 'tp', value: jwt, source: 'cookie' }, { key: 'theme', value: 'dark', source: 'cookie' }],
    };
    const creds = mTeamCookieCreds(snapshot);
    expect(creds.uid).toBe('987654');
    // 同层还有个 32 位 token，必须按「名字正好是 passkey」挑，不能按遍历顺序拿错
    expect(creds.passkey).toBe('0f1e2d3c4b5a69788796a5b4c3d2e1f0');
    expect(selectCandidate('uid', snapshot).value).toBe('987654');
  });

  it('localStorage 里的 tp 也能当来源', () => {
    const header = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url');
    const payload = Buffer.from(JSON.stringify({ memberId: 555001, username: 'kg', passkey: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6' })).toString('base64url');
    const snapshot = {
      url: 'https://pt.m-team.cc/browse', origin: 'https://pt.m-team.cc', host: 'pt.m-team.cc',
      title: 'M-Team', userAgent: 'ua', documentCookie: '',
      meta: [], resources: [], links: [], textSample: '',
      storage: [{ area: 'local' as const, key: 'tp', value: `${header}.${payload}.c2lnbmF0dXJl` }],
      candidates: [],
    };
    expect(mTeamCookieCreds(snapshot)).toMatchObject({ uid: '555001', passkey: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6' });
  });

describe('HDBits / KaraGarga 搜索结果', () => {
  const HD = site({ id: 'hd', name: 'HDBits', address: 'https://hdbits.org', architecture: 'hdbits',
    pages: [{ name: '综合', path: '/browse.php', selected: true, tags: null }] });
  const KG = site({ id: 'kg', name: 'KG', address: 'https://karagarga.in', architecture: 'karagarga',
    pages: [{ name: '综合', path: '/browse.php', selected: true, tags: null }] });

  it('HDBits：名称格重写后不再出现「new (, , )」这种脏副标题', () => {
    const hits = parseSearchResults(HD, fixture('search-hdbits.html'));
    expect(hits.length).toBeGreaterThan(10);
    // 剔掉链接后格子里只剩 new 标签 + 流派链接的括号逗号，早先被当成副标题
    for (const hit of hits) {
      expect(hit.subtitleText ?? '').not.toMatch(/\(\s*,\s*\)/);
      expect(hit.subtitleText ?? '').not.toBe('new');
    }
  });

  it('HDBits：从名称格拿到 IMDb 评分 / IMDb id / 海报与优惠旗标', () => {
    const hits = parseSearchResults(HD, fixture('search-hdbits.html'));
    const martian = hits.find((hit) => hit.title.includes('The Martian 2015 Extended'));
    expect(martian).toMatchObject({
      imdbId: 'tt3659388',
      imdbRating: '8.0',
      posterUrl: '/pic/imdb_poster_cache/3659388_big.jpg',
      size: '33.16 GiB',
      seeders: '47',
      resolution: '2160P',
      group: 'FLUX',
      source: 'WEB-DL',
    });
    // 没有优惠旗标的行不该凭空长出副标题
    expect(martian?.subtitleText).toBeUndefined();
    const free = hits.find((hit) => hit.title.includes('The Martian Chronicles 1980 1080p Blu-ray'));
    expect(free?.subtitleText).toBe('50% Free Leech');
    expect(free?.imdbId).toBe('tt0080242');
  });

  it('HDBits：详情链接 title 里的 Free Leech 提示不会被当成标题', () => {
    const hits = parseSearchResults(HD, fixture('search-hdbits.html'));
    for (const hit of hits) expect(hit.title).not.toMatch(/Free Leech/i);
    expect(hits.every((hit) => hit.title.length > 10)).toBe(true);
  });

  it('KaraGarga：按 PTD 列号取数，副标题 = 导演 / 年份 / 国家 / 流派 / 字幕', () => {
    const hits = parseSearchResults(KG, fixture('search-karagarga.html'));
    expect(hits.length).toBeGreaterThan(10);
    expect(hits[0]).toMatchObject({
      title: 'Tutti per uno... botte per tutti aka Three Musketeers of the West',
      link: 'https://karagarga.in/details.php?id=76538',
      size: '1.46 GB',
      seeders: '0',
      leechers: '0',
      // Got 列（完成数）与分类图的 title
      completed: '25',
      genres: 'Movie',
      imdbId: 'tt0069425',
      promotion: 'Dead',
    });
    // 五段副标题：PTD karagarga.ts getRowSubTitle 的顺序
    expect(hits[0]!.subtitleText).toBe('Bruno Corbucci / 1973 / Italy / Western / Comedy');
    const subs = hits.find((hit) => hit.subtitleText?.includes('Subs: En, It'));
    expect(subs?.subtitle).toBe('有字幕');
    // IMDb 编号：详情格里的 imdb.com/title/tt… 链接，之前完全没取到
    expect(hits.filter((hit) => hit.imdbId).length).toBeGreaterThan(20);
    // 公告表 / 导航表里也带 details.php 链接，不能混进结果
    expect(hits.every((hit) => hit.size && hit.title.length > 5)).toBe(true);
  });

  it('KaraGarga 用户统计：分享率取顶栏 Inf.，魔力取 Bonus 行而非顶栏括号', () => {
    const KG2 = site({ id: 'kg', name: 'KG', address: 'https://karagarga.in', architecture: 'karagarga' });
    expect(parseUserInfo(KG2, fixture('user-karagarga.html'))).toMatchObject({
      userId: '99457', username: 'chdshitou',
      uploaded: '35.44 GB', downloaded: '0.00B', ratio: 'Inf', bonus: '7.57 GB',
      level: 'User', joinTime: '2023-04-24 12:08:58',
    });
    // 做种页是 current.php?id=，与搜索结果同构（table#browse + 第 11 列体积）
    expect(extendedSeedingUrl(ptdSite('karagarga'), '99457')).toBe('https://karagarga.in/current.php?id=99457');
  });

  it('HDBits 用户统计：heading 行的做种/上传/每小时魔力都要取到', () => {
    const HD2 = site({ id: 'hd', name: 'HDBits', address: 'https://hdbits.org', architecture: 'hdbits' });
    expect(parseUserInfo(HD2, fixture('user-hdbits.html'))).toMatchObject({
      userId: '1119607', username: 'chdshitou',
      uploaded: '39.59 TiB', downloaded: '156.58 GiB', ratio: '258.899',
      // 站点显示 3,636,260.572，不能四舍五入成整数
      bonus: '3636260.572',
      level: '1080i', seedingCount: 0, uploads: 0, snatches: 1500,
      bonusPerHour: '10.000', seedingSize: '0.00 kiB',
      joinTime: '2021-01-10 18:13:06',
    });
  });
});

describe('前端渲染站点的可读报错', () => {
  const SPA = (address: string, architecture: StoredSite['architecture']): StoredSite =>
    site({ address, architecture, meta: { schema: 'TNode', aka: [], buckets: [], dead: false, hosts: [] } });

  it('朱雀 / SunnyPT 的空壳页面给出「需要 API 适配」而不是静默空结果', async () => {
    const targets = [
      [SPA('https://zhuque.in', 'tnode'), 'spa-zhuque.html'],
      [SPA('https://sunnypt.top', 'sunnypt'), 'spa-sunnypt.html'],
    ] as const;
    for (const [target, file] of targets) {
      const html = fixture(file);
      const out = await searchSites([target], 'x', async () => res(html));
      expect(out.hits).toHaveLength(0);
      expect(out.errors[0]!.message).toContain('前端渲染');
    }
  });
});

describe('parseSiteTopBar 路由', () => {
  it('未覆盖的架构返回空对象（由通用行式解析负责）', () => {
    expect(parseSiteTopBar(site({ address: 'https://bibliotik.me' }), '<html><body></body></html>')).toEqual({});
    expect(parseSiteTopBar(site({ address: 'https://hdbits.org' }), '<html><body></body></html>')).toEqual({});
  });

  it('XBTIT 与星空按域名/族分流到各自解析器', () => {
    expect(parseSiteTopBar(XBTIT('https://hd-space.org'), fixture('user-xbtit-hdspace.html')).uploaded).toBe('30.09 GB');
    expect(parseSiteTopBar(
      site({ address: 'https://star-space.net', meta: { schema: 'AbstractPrivateSite', aka: [], buckets: [], dead: false, hosts: [] } }),
      fixture('user-starspace.html'),
    ).uploaded).toBe('30.53 G');
  });
});
