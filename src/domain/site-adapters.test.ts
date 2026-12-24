import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  collectTorrentRows,
  discoverSelfId,
  extendedApiHeaders,
  extendedFamilyOf,
  extendedSearchUrl,
  extendedSeedingApiUrl,
  extendedSeedingUrl,
  extendedTorrentLink,
  extendedBeyondhdProfileUrl,
  parseBeyondhdBonusPage,
  parseBeyondhdHomeUser,
  parseBeyondhdProfileUser,
  extendedUserApiUrl,
  extendedUserInfoUrl,
  isPublicIndexer,
  parseLabeledStats,
  parseExtendedJsonSearch,
  parseMTeamPeerStats,
  parseMTeamProfile,
  parseAudiencesTopBar,
  parseSiteTopBar,
  parseUnit3dRatioBar,
  parseUnit3dSeeding,
  parseUnit3dUserJson,
  ptdSearchPath,
  requiresApiToken,
  parseSunnyptProfile,
  parseTnodeUserInfo,
  tnodeCsrfToken,
} from './site-adapters';
import { fetchSiteStats, fetchUserInfo, jsonSearchRequest, parseUserInfo, searchSites, searchUrl, trackerFamily, userInfoUrl } from './site-query';
import { findPtdSite, ptdArchitectureHint } from './pt-depiler';
import type { StoredSite } from './site-store';
import type { HttpResponse } from './downloaders';

/**
 * 书签里出现、且此前未接入的 20 个站（PTD 目录档案驱动）。
 * 这里只验证「URL 构造 + 响应解析」的纯函数部分，不访问任何站点数据。
 */
const BOOKMARK_SITES: Array<[string, string, string]> = [
  ['blutopia', 'Blutopia', 'Unit3D'],
  ['asiancinema', 'AsianCinema', 'Unit3D'],
  ['hdspace', 'HD-Space', 'XBTIT'],
  ['hdtorrents', 'HD-Torrents', 'XBTIT'],
  ['filelist', 'FileList', 'FileList'],
  ['bibliotik', 'Bibliotik', 'AbstractPrivateSite'],
  ['iptorrents', 'IPTorrents', 'AbstractPrivateSite'],
  ['karagarga', 'KaraGarga', 'AbstractPrivateSite'],
  ['starspace', '星空', 'AbstractPrivateSite'],
  ['torrentleech', 'TorrentLeech', 'AbstractPrivateSite'],
  ['mteam', 'M-Team - TP', 'mTorrent'],
  ['beyondhd', 'BeyondHD', 'F3NIX'],
  ['exoticaz', 'ExoticaZ', 'AvistazNetwork'],
  ['sunnypt', 'Sunny', 'SunnyPT'],
  ['zhuque', '朱雀', 'TNode'],
  ['hdbits', 'HDBits', 'PrivateSite'],
  ['cinemageddon', 'Cinemageddon', ''],
  ['byrutor', 'Byrutor', ''],
  ['eztv', 'EZTV', ''],
  ['mikan', 'Mikan Project', ''],
];

function ptdSite(key: string): StoredSite {
  const host = hostOf(key);
  const record = findPtdSite(host)!;
  expect(record).toBeTruthy();
  return {
    id: key, name: record.name, address: `https://${host}`,
    // 与书签导入一致：架构优先取 PTD 档案提示（Cinemageddon 这类 schema 为空的站靠域名回查）
    architecture: ptdArchitectureHint(record) ?? 'unknown',
    cookie: 'c=1', passkey: null, webToken: null, webDeviceId: null, webVisitorId: null, token: null,
    userAgent: null, tags: [], downloadTags: null, pages: [], enabled: true, createdAt: 1,
    meta: { aka: record.aka, schema: record.schema, buckets: record.buckets, dead: record.dead, hosts: record.hosts },
  };
}

/** PTD 目录 key → 代表域名（与上面 BOOKMARK_SITES 的 key 对齐） */
function hostOf(key: string): string {
  const map: Record<string, string> = {
    blutopia: 'blutopia.cc', asiancinema: 'asiancinema.me', hdspace: 'hd-space.org',
    hdtorrents: 'hd-torrents.me', filelist: 'filelist.io', bibliotik: 'bibliotik.me',
    iptorrents: 'iptorrents.com', karagarga: 'karagarga.in', starspace: 'star-space.net',
    torrentleech: 'www.torrentleech.org', mteam: 'tp.m-team.cc', beyondhd: 'beyond-hd.me',
    exoticaz: 'exoticaz.to', sunnypt: 'sunnypt.top', zhuque: 'zhuque.in', hdbits: 'hdbits.org',
    cinemageddon: 'cinemageddon.net', byrutor: 'byrut.org', eztv: 'eztv.ag', mikan: 'mikanani.me',
  };
  return map[key]!;
}

function res(text: string, ok = true, status = 200): HttpResponse {
  return { status, ok, text, getHeader: () => null };
}

describe('扩展架构站点清单（书签内 20 站）', () => {
  it('每个站都能判出架构族，且 trackerFamily 都能分流', () => {
    for (const [key, , schema] of BOOKMARK_SITES) {
      const site = ptdSite(key);
      // trackerFamily 是搜索/统计的真实入口，必须非空，否则会走「尚未接入」
      expect(trackerFamily(site), `${key} (${schema})`).toBeTruthy();
      // Cinemageddon 目录 schema 为空，由 browsephp 家族（NexusPHP 血统）负责，扩展层判不出族
      if (key !== 'cinemageddon') {
        expect(extendedFamilyOf(site), `${key} (${schema})`).toBeTruthy();
      }
    }
  });

  it('每个站都产出非空搜索地址，且地址互不相同', () => {
    // 统一走 searchUrl（真实入口）：Cinemageddon 的 PTD schema 为空，走 browsephp 家族而非扩展层
    const urls = BOOKMARK_SITES.map(([key]) => {
      const url = searchUrl(ptdSite(key), 'heart of the beast');
      expect(url, key).toBeTruthy();
      return url!;
    });
    expect(new Set(urls).size).toBe(BOOKMARK_SITES.length);
  });

  it('扩展层为 19 个站产出搜索地址（Cinemageddon 由 browsephp 家族负责）', () => {
    for (const [key] of BOOKMARK_SITES) {
      const site = ptdSite(key);
      const target = extendedSearchUrl(site, 'heart of the beast');
      if (key === 'cinemageddon') {
        expect(target, key).toBeNull();
        continue;
      }
      expect(target?.url, key).toBeTruthy();
    }
  });

  it('搜索地址带关键字与站点档案声明的路径', () => {
    // 路径来自 PTD 目录 searchPath，不靠架构默认值猜
    expect(searchUrl(ptdSite('torrentleech'), 'x')).toBe('https://www.torrentleech.org/torrents/browse/list/query/x');
    expect(searchUrl(ptdSite('iptorrents'), 'x')).toBe('https://iptorrents.com/t?q=x');
    expect(searchUrl(ptdSite('blutopia'), 'x')).toBe('https://blutopia.cc/torrents?name=x&search=x');
    expect(searchUrl(ptdSite('mteam'), 'x')).toBe('https://api.m-team.cc/api/torrent/search');
    // F3NIX 的 API Key 拼在 URL 路径里（PTD beyondhd.ts 的 request() 覆写），不是查询参数
    expect(searchUrl(ptdSite('beyondhd'), 'x')).toBe('https://beyond-hd.me/api/torrents/');
  });

  it('XBTIT 检索路径按目录声明：HD-Space 是 index.php，HD-Torrents 是 torrents.php', () => {
    expect(searchUrl(ptdSite('hdspace'), 'x')).toBe('https://hd-space.org/index.php?page=torrents&search=x');
    expect(searchUrl(ptdSite('hdtorrents'), 'x')).toBe('https://hd-torrents.me/torrents.php?search=x');
    // 目录声明只信 schema 匹配的记录：NexusPHP 站不会被误当成 XBTIT 读走它的 searchPath
    expect(ptdSearchPath({ ...ptdSite('hdtorrents'), address: 'https://pt.sjtu.edu.cn', meta: undefined }, ['XBTIT'])).toEqual({ path: '', categoryKey: '' });
  });

  it('只有 JSON 接口的站才要求 POST，并带上站点档案的检索体', () => {
    expect(jsonSearchRequest(ptdSite('mteam'), 'beast')).toEqual({
      url: 'https://api.m-team.cc/api/torrent/search',
      body: { mode: 'normal', keyword: 'beast', pageNumber: 1, pageSize: 100 },
    });
    expect(jsonSearchRequest(ptdSite('beyondhd'), 'beast')?.url).toBe('https://beyond-hd.me/api/torrents/');
    expect(jsonSearchRequest(ptdSite('beyondhd'), 'beast')?.body).toEqual({ action: 'search', search: 'beast', rsskey: '' });
    expect(jsonSearchRequest(ptdSite('blutopia'), 'beast')).toBeNull();
    expect(requiresApiToken(ptdSite('mteam'))).toBe(true);
    expect(requiresApiToken(ptdSite('beyondhd'))).toBe(true);
    expect(requiresApiToken(ptdSite('blutopia'))).toBe(false);
  });

  it('用户统计端点按家族分开：HTML 用户页与 JSON 接口不互相顶替', () => {
    expect(extendedUserInfoUrl(ptdSite('blutopia'), null)).toBe('https://blutopia.cc/');
    // 私站首页是站根，不是 index.php：写死 index.php 会 404，发现不了登录用户
    expect(extendedUserInfoUrl(ptdSite('bibliotik'), null)).toBe('https://bibliotik.me/');
    expect(extendedUserInfoUrl(ptdSite('hdbits'), null)).toBe('https://hdbits.org/');
    // NexusPHP 血统的 ExoticaZ 才用 index.php
    expect(extendedUserInfoUrl(ptdSite('exoticaz'), null)).toBe('https://exoticaz.to/index.php');
    expect(extendedUserInfoUrl(ptdSite('blutopia'), '7')).toBe('https://blutopia.cc/users/7');
    expect(extendedUserApiUrl(ptdSite('blutopia'), '7')).toBe('https://blutopia.cc/api/user/7');
    // Unit3D 路由绑定用用户名：首页自链接给的是用户名，同样能拼进 API 地址
    expect(extendedUserApiUrl(ptdSite('blutopia'), 'chdshitou')).toBe('https://blutopia.cc/api/user/chdshitou');
    // Unit3D 的 /api/user/<user> 路由绑定用用户名：首页自链接给的用户名同样能拼
    expect(extendedUserApiUrl(ptdSite('blutopia'), 'someone')).toBe('https://blutopia.cc/api/user/someone');
    expect(extendedUserApiUrl(ptdSite('blutopia'), null)).toBeNull();
    expect(extendedUserApiUrl(ptdSite('mteam'), null)).toBe('https://api.m-team.cc/api/member/profile');
    // F3NIX 没有 JSON 用户端点：PTD beyondhd.ts 走 HTML 三步（/ → /users/<name>.<id> → /bp）
    expect(extendedUserApiUrl(ptdSite('beyondhd'), null)).toBeNull();
    expect(extendedBeyondhdProfileUrl(ptdSite('beyondhd'), 'chdshitou', '1119607')).toBe('https://beyond-hd.me/users/chdshitou.1119607');
    expect(extendedBeyondhdProfileUrl(ptdSite('beyondhd'), '', '1119607')).toBeNull();
    expect(extendedSeedingApiUrl(ptdSite('blutopia'))).toBe('https://blutopia.cc/api/user/torrents?state=seeding');
    expect(extendedSeedingApiUrl(ptdSite('mteam'))).toBe('https://api.m-team.cc/api/tracker/myPeerStatistics');
    // 私站没有 JSON 做种端点，走 HTML 做种页
    expect(extendedSeedingApiUrl(ptdSite('bibliotik'))).toBeNull();
    expect(extendedSeedingUrl(ptdSite('bibliotik'), '42')).toBe('https://bibliotik.me/users/42/torrents');
    expect(extendedSeedingUrl(ptdSite('hdbits'), '42')).toBe('https://hdbits.org/userhistory.php?action=seeding&userid=42');
  });

  it('种子详情链接按家族拼：M-Team 是 /detail，BeyondHD 是 /torrents', () => {
    expect(extendedTorrentLink(ptdSite('mteam'), '123')).toBe('https://tp.m-team.cc/detail/123');
    expect(extendedTorrentLink(ptdSite('beyondhd'), '123')).toBe('https://beyond-hd.me/torrents/123');
    expect(extendedTorrentLink(ptdSite('blutopia'), '123')).toBe('https://blutopia.cc/torrent/123');
  });

  it('公开索引站只有检索，没有账号统计', () => {
    for (const key of ['byrutor', 'eztv', 'mikan']) {
      const site = ptdSite(key);
      expect(isPublicIndexer(site), key).toBe(true);
      expect(extendedUserInfoUrl(site, '1'), key).toBeNull();
      expect(extendedSeedingUrl(site, '1'), key).toBeNull();
    }
    expect(isPublicIndexer(ptdSite('blutopia'))).toBe(false);
    // 公开站的镜像域名众多（eztv 有十几个代理域名），按 PTD key 判定才不漏
    expect(isPublicIndexer({ ...ptdSite('eztv'), address: 'https://eztv.nocensor.cloud' })).toBe(true);
  });

  it('Cinemageddon 目录 schema 为空，靠域名回查落到 NexusPHP 血统', () => {
    const site = ptdSite('cinemageddon');
    expect(extendedFamilyOf(site)).toBeNull();
    expect(trackerFamily(site)).toBe('browsephp');
    expect(searchUrl(site, 'x')).toBe('https://cinemageddon.net/browse.php?search=x');
  });
});

describe('通用「标签 → 值」统计提取', () => {
  it('dl 的 dt/dd 结构', () => {
    const html = `<dl><dt>Uploaded</dt><dd>1.23 TB</dd><dt>Downloaded</dt><dd>500.00 GB</dd>
      <dt>Ratio</dt><dd>2.46</dd><dt>Bonus</dt><dd>1,200</dd><dt>Invites</dt><dd>7</dd>
      <dt>Class</dt><dd>Power User</dd></dl>`;
    const stats = parseLabeledStats(html);
    expect(stats.uploaded).toBe('1.23 TB');
    expect(stats.downloaded).toBe('500.00 GB');
    expect(stats.ratio).toBe('2.46');
    expect(stats.bonus).toBe('1200');
    expect(stats.invites).toBe('7');
    expect(stats.level).toBe('Power User');
  });

  it('table 的 rowhead 行', () => {
    const html = `<table><tr><td class="rowhead">上传量</td><td>3.50 TB</td></tr>
      <tr><td class="rowhead">下载量</td><td>1.20 TB</td></tr>
      <tr><td class="rowhead">分享率</td><td>2.91</td></tr>
      <tr><td class="rowhead">做种数</td><td>128</td></tr>
      <tr><td class="rowhead">做种大小</td><td>900.00 GB</td></tr></table>`;
    const stats = parseLabeledStats(html);
    expect(stats.uploaded).toBe('3.50 TB');
    expect(stats.downloaded).toBe('1.20 TB');
    expect(stats.ratio).toBe('2.91');
    expect(stats.seeding).toBe('128');
    expect(stats.seedingVolume).toBe('900.00 GB');
  });

  it('li / div 的「标签：值」同元素文本', () => {
    const html = `<ul class="stats"><li>Uploaded: 12.5 GB</li><li>Downloaded: 1.5 GB</li>
      <li>Share Rate: 8.33</li><li>Seeding: 9</li></ul>`;
    const stats = parseLabeledStats(html);
    expect(stats.uploaded).toBe('12.5 GB');
    expect(stats.downloaded).toBe('1.5 GB');
    expect(stats.ratio).toBe('8.33');
    expect(stats.seeding).toBe('9');
  });

  it('纯文本「标签 ... 值」兜底（私站模板没有语义结构时）', () => {
    const html = `<div>账户信息 Uploaded 4.44 TB Downloaded 200.00 GB Ratio 22.20 Invites 3</div>`;
    const stats = parseLabeledStats(html);
    expect(stats.uploaded).toBe('4.44 TB');
    expect(stats.downloaded).toBe('200.00 GB');
    expect(stats.ratio).toBe('22.20');
    expect(stats.invites).toBe('3');
  });

  it('没有统计字段时返回空对象，不捏造数据', () => {
    expect(parseLabeledStats('<html><body><p> nothing here </p></body></html>')).toEqual({});
  });

  it('作为 parseUserInfo 兜底：私站页面没有 rowhead 也能读到量', () => {
    const html = `<html><body><div class="panel"><ul class="stats">
      <li>Uploaded: 7.70 TB</li><li>Downloaded: 800.00 GB</li><li>Ratio: 9.62</li></ul></div></body></html>`;
    const stats = parseUserInfo(ptdSite('bibliotik'), html);
    expect(stats?.uploaded).toBe('7.70 TB');
    expect(stats?.downloaded).toBe('800.00 GB');
    expect(stats?.ratio).toBe('9.62');
  });
});

describe('自链接发现', () => {
  it('Unit3D 导航里的 /users/<用户名>', () => {
    const html = `<nav><a href="/users/chdshitou">chdshitou</a><a href="/logout">退出</a></nav>`;
    expect(discoverSelfId(html, 'unit3d')).toEqual({ userId: null, username: 'chdshitou' });
  });

  it('NexusPHP 血统顶栏的 userdetails.php?id=', () => {
    const html = `<div id="info_block"><a href="userdetails.php?id=311165">me</a></div>`;
    expect(discoverSelfId(html, 'private')).toEqual({ userId: '311165', username: null });
  });

  it('不认页面别处他人的资料链接', () => {
    const html = `<div class="torrent"><a href="/user/someoneelse"> someoneelse </a></div>`;
    expect(discoverSelfId(html, 'unit3d')).toEqual({ userId: null, username: null });
  });
});

describe('Unit3D 顶栏统计条（真实页面 fixture）', () => {
  // test/fixtures/user-unit3d-blutopia.html 取自 Blutopia 真实种子详情页的顶栏
  const blutopia = readFileSync('test/fixtures/user-unit3d-blutopia.html', 'utf8');

  it('按语义 class 取上传/下载/做种/分享率/魔力', () => {
    const stats = parseUnit3dRatioBar(blutopia);
    expect(stats.uploaded).toBe('5.88 TiB');
    expect(stats.downloaded).toBe('1.1 GiB');
    expect(stats.seeding).toBe('0');
    expect(stats.ratio).toBe('5455.83');
    // 魔力值按三位分组书写（5 961 506），必须去掉分组空格
    expect(stats.bonus).toBe('5961506');
    expect(stats.username).toBe('chdshitou');
  });

  it('额度与免费令不是做种体积/邀请数，不能映射', () => {
    const stats = parseUnit3dRatioBar(blutopia);
    // ratio-bar__buffer 是下载额度（14.71 TiB）、ratio-bar__tokens 是免费令（72）
    expect(stats.seedingVolume).toBeUndefined();
    expect(stats.invites).toBeUndefined();
  });

  it('不抓内联脚本里的数字（\u0022 曾让 ratio 变成 "0022"）', () => {
    const stats = parseUnit3dRatioBar(blutopia);
    expect(stats.ratio).not.toBe('0022');
    expect(stats.ratio).toBe('5455.83');
  });

  it('没有统计条时返回空对象', () => {
    expect(parseUnit3dRatioBar('<html><body><p>nothing</p></body></html>')).toEqual({});
  });

  it('parseUserInfo 用它兜底：Unit3D 页面没有 #info_block / rowhead', () => {
    const stats = parseUserInfo(ptdSite('blutopia'), blutopia);
    expect(stats).toMatchObject({
      username: 'chdshitou',
      uploaded: '5.88 TiB',
      downloaded: '1.1 GiB',
      ratio: '5455.83',
      bonus: '5961506',
      seedingCount: 0,
    });
  });

  it('用户页是 /users/<用户名>（复数），不是 /user/<id>', () => {
    expect(userInfoUrl(ptdSite('blutopia'), 'chdshitou')).toBe('https://blutopia.cc/users/chdshitou');
    expect(discoverSelfId(blutopia, 'unit3d')).toEqual({ userId: null, username: 'chdshitou' });
  });
});

describe('Audiences（audiences.me）顶栏统计条（真实页面 fixture）', () => {
  // 与 Unit3D 同思路：class 名即语义（--ratio/--uploaded/--downloaded），
  // 统计卡片是「值在前、标签在后」，按标签文本猜必然抓错
  const page = readFileSync('test/fixtures/user-nexusphp-audiences.html', 'utf8');
  const aud = (overrides: Partial<StoredSite> = {}) => ({
    id: 'aud', name: 'Audiences', address: 'https://audiences.me', architecture: 'nexusphp' as const,
    cookie: 'c=1', passkey: null, webToken: null, webDeviceId: null, webVisitorId: null, token: null,
    userAgent: null, tags: [], downloadTags: null, pages: [], enabled: true, createdAt: 1,
    ...overrides,
  });

  it('按语义 class 取上传/下载/分享率/爆米花', () => {
    const stats = parseAudiencesTopBar(page);
    expect(stats).toMatchObject({
      uploaded: '5.561 TB', downloaded: '1.142 TB', ratio: '4.870', bonus: '263454.9',
    });
  });

  it('「↑ 34 / ↓ 0」↑ 是做种数、↓ 是下载数', () => {
    const stats = parseAudiencesTopBar(page);
    expect(stats.seeding).toBe('34');
    expect(stats.leeching).toBe('0');
  });

  it('做种积分与 H&R 不是魔力值/邀请数，不能映射', () => {
    const stats = parseAudiencesTopBar(page);
    // --seeding-bonus 是做种积分 2,413,465.6、--hr 是 H&R 0/0/0
    expect(stats.bonus).not.toBe('2413465.6');
    expect(stats.invites).toBeUndefined();
  });

  it('parseSiteTopBar 按域名分流到 Audiences 解析', () => {
    expect(parseSiteTopBar(aud(), page)).toMatchObject({ uploaded: '5.561 TB', ratio: '4.870' });
    expect(parseSiteTopBar(aud({ address: 'https://www.audiences.me' }), page)).toMatchObject({ uploaded: '5.561 TB' });
    // 别的 NexusPHP 站不走这条路（返回空，由通用 parseInfoBar 兜底）
    expect(parseSiteTopBar({ ...aud(), address: 'https://pt.sjtu.edu.cn' }, page)).toEqual({});
  });

  it('data-uploader-stats JSON 兜底：class 改版时仍取得到上传/下载/爆米花', () => {
    // 抹掉语义 class 的统计条，只留头像节点上的 JSON
    const stripped = page.replace(/<div class="site-userbar__compact-data">[\s\S]*?<\/div>\s*<\/div>/, '');
    const stats = parseAudiencesTopBar(stripped);
    expect(stats).toMatchObject({ uploaded: '5.561 TB', downloaded: '1.142 TB', bonus: '263454.9' });
  });

  it('没有统计条时返回空对象', () => {
    expect(parseAudiencesTopBar('<html><body><p>nothing</p></body></html>')).toEqual({});
  });
});

describe('JSON 搜索响应解析', () => {
  it('M-Team 的 {data:{total,data:[…]}} 形态', () => {
    const payload = { code: '0', message: 'SUCCESS', data: { total: 2, data: [
      { id: '123456', name: 'Heart of the Beast 2026 2160p WEB-DL', size: 12345678901, status: { seeders: 12, leechers: 3 }, smallDescr: '野兽之心' },
      { id: '123457', name: 'Heart of the Beast 2026 1080p WEB-DL', size: 5678901234, status: { seeders: 8, leechers: 1 } },
    ] } };
    const rows = collectTorrentRows(payload);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.id).toBe('123456');
  });

  it('BeyondHD 的 {data:[…]} 与 {data:{torrents:[…]}} 两种形态', () => {
    expect(collectTorrentRows({ data: [{ id: '1', Name: 'A' }] })).toHaveLength(1);
    expect(collectTorrentRows({ data: { torrents: [{ id: '1', Name: 'A' }] } })).toHaveLength(1);
    expect(collectTorrentRows({ data: [] })).toHaveLength(0);
    // 递归深度上限：畸形嵌套不能把栈打爆
    expect(collectTorrentRows({ a: { b: { c: { d: { e: { f: [{ id: '1' }] } } } } } })).toHaveLength(0);
  });

  it('体积是字节数时格式化成可读体积', () => {
    const payload = { data: [{ id: '9', name: 'A 2026 1080p', size: 12345678901, seeders: 5, leechers: 2 }] };
    const hits = parseExtendedJsonSearch(ptdSite('beyondhd'), payload);
    expect(hits[0]?.size).toBe('11.50 GB');
    expect(hits[0]?.seeders).toBe('5');
    expect(hits[0]?.leechers).toBe('2');
  });
});

describe('JSON 用户统计解析', () => {
  it('Unit3D /api/user/<id>', () => {
    const payload = { data: { uploaded: 1234567890123, downloaded: 456789012345, ratio: 2.7, seedbonus: 1200, invites: 5, username: 'chdshitou', group: { name: 'Power User' } } };
    const stats = parseUnit3dUserJson(payload);
    expect(stats.uploaded).toBe('1.12 TB');
    expect(stats.downloaded).toBe('425.42 GB');
    expect(stats.ratio).toBe('2.7');
    expect(stats.bonus).toBe('1200');
    expect(stats.invites).toBe('5');
    expect(stats.level).toBe('Power User');
    expect(stats.username).toBe('chdshitou');
  });

  it('mTorrent /api/member/profile 的 memberCount 嵌套', () => {
    const payload = { code: '0', data: { memberCount: { uploaded: 2199023255552, downloaded: 1099511627776, shareRate: 2, bonus: 300, invitations: 4, levelName: 'User' }, username: 'chdshitou' } };
    const stats = parseMTeamProfile(payload);
    expect(stats.uploaded).toBe('2 TB');
    expect(stats.downloaded).toBe('1 TB');
    expect(stats.ratio).toBe('2');
    expect(stats.bonus).toBe('300');
    expect(stats.invites).toBe('4');
    expect(stats.level).toBe('User');
  });

  it('mTorrent 做种统计：seederCount / seederSize', () => {
    const stats = parseMTeamPeerStats({ code: '0', data: { seederCount: 42, seederSize: 549755813888, leecherCount: 3 } });
    expect(stats.count).toBe(42);
    expect(stats.volume).toBe('512 GB');
  });

  it('Unit3D 做种列表：行数 = 做种数，体积求和', () => {
    const payload = { data: [
      { name: 'A', size: 1073741824 },
      { name: 'B', size: 2147483648 },
      { name: 'C', size: 0 }, // size 为 0 的不计数
    ] };
    const stats = parseUnit3dSeeding(payload);
    expect(stats.count).toBe(2);
    expect(stats.volume).toBe('3 GB');
  });
});

describe('扩展架构搜索接入', () => {
  it('mTorrent POST JSON 命中后不再请求 HTML', async () => {
    const site = { ...ptdSite('mteam'), token: 'mt-key' };
    const http = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe('https://api.m-team.cc/api/torrent/search');
      expect(init?.method).toBe('POST');
      expect(JSON.parse(String(init?.body))).toEqual({ mode: 'normal', keyword: 'beast', pageNumber: 1, pageSize: 100 });
      return res(JSON.stringify({ code: '0', data: { total: 1, data: [
        { id: '777', name: 'Heart of the Beast 2026 2160p WEB-DL', size: 8589934592, status: { seeders: 6, leechers: 1 } },
      ] } }));
    });
    const out = await searchSites([site], 'beast', http);
    expect(out.errors).toEqual([]);
    expect(out.hits).toHaveLength(1);
    expect(out.hits[0]).toMatchObject({
      title: 'Heart of the Beast 2026 2160p WEB-DL',
      link: 'https://tp.m-team.cc/detail/777',
      size: '8 GB',
      seeders: '6',
      leechers: '1',
    });
    // 抽到的筛选信息与 HTML 路径一致
    expect(out.hits[0]?.resolution).toBe('2160P');
    expect(out.hits[0]?.source).toBe('WEB-DL');
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('JSON 明确返回 0 条时不重复请求 HTML', async () => {
    const http = vi.fn(async () => res(JSON.stringify({ code: '0', data: { total: 0, data: [] } })));
    const out = await searchSites([{ ...ptdSite('mteam'), token: 'mt-key' }], 'none', http);
    expect(out.hits).toEqual([]);
    expect(out.errors).toEqual([]);
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('缺 API Key 的 F3NIX 站给出可操作原因，不去抓 SPA 空壳', async () => {
    const http = vi.fn(async () => res(JSON.stringify({ status: 'failure', error: 'Invalid API Key' })));
    const out = await searchSites([ptdSite('beyondhd')], 'beast', http);
    expect(out.hits).toEqual([]);
    expect(out.errors[0]?.message).toContain('API Key');
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('F3NIX 检索不发鉴权头（Key 在 URL 路径里），缺 Key 的 401 说清要填哪个字段', async () => {
    const http = vi.fn(async (url: string, init?: RequestInit) => {
      // PTD beyondhd.ts：POST /api/torrents/<apikey>，头里只有 Accept
      expect(url).toBe('https://beyond-hd.me/api/torrents/bhd-key');
      // 只有 Accept + Content-Type + 登录 Cookie，没有任何 Key 形态的鉴权头
      expect((init?.headers ?? {}) as Record<string, string>).toEqual({
        Accept: 'application/json', 'Content-Type': 'application/json', Cookie: 'c=1',
      });
      return res('unauthorized', false, 401);
    });
    const out = await searchSites([{ ...ptdSite('beyondhd'), token: 'bhd-key' }], 'beast', http);
    expect(out.hits).toEqual([]);
    expect(out.errors[0]?.message).toContain('Token / API Key');
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('M-Team 的 HTTP 鉴权错误保留状态，不轮询不同请求形态', async () => {
    const http = vi.fn(async () => res('forbidden', false, 403));
    const out = await searchSites([{ ...ptdSite('mteam'), token: 'stale-key' }], 'beast', http);
    expect(out.hits).toEqual([]);
    expect(out.errors[0]?.message).toContain('HTTP 403');
    expect(out.errors[0]?.message).toContain('API Key');
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('Unit3D 搜索走 HTML 分支（列表页有真实行结构）', async () => {
    const site = ptdSite('blutopia');
    const http = vi.fn(async (url: string) => {
      expect(url).toBe('https://blutopia.cc/torrents?name=beast&search=beast');
      return res(`<table><tr><td><a href="/torrent/555">Heart of the Beast 2026 1080p WEB-DL</a></td>
        <td>4.20 GB</td><td>9</td><td>2</td></tr></table>`);
    });
    const out = await searchSites([site], 'beast', http);
    expect(out.errors).toEqual([]);
    expect(out.hits[0]).toMatchObject({ title: 'Heart of the Beast 2026 1080p WEB-DL', size: '4.20 GB', seeders: '9', leechers: '2' });
  });
});

describe('扩展架构用户统计接入', () => {
  it('Unit3D：JSON 拿基础量，做种端点补做种数', async () => {
    const site = ptdSite('blutopia');
    const http = vi.fn(async (url: string) => {
      if (url === 'https://blutopia.cc/') return res('<nav><a href="/users/chdshitou">me</a></nav>');
      if (url === 'https://blutopia.cc/api/user/chdshitou') return res(JSON.stringify({ data: { uploaded: 1099511627776, downloaded: 536870912000, ratio: 2.05, seedbonus: 500, invites: 2 } }));
      if (url === 'https://blutopia.cc/api/user/torrents?state=seeding') return res(JSON.stringify({ data: [{ name: 'A', size: 1073741824 }, { name: 'B', size: 2147483648 }] }));
      throw new Error(`unexpected url ${url}`);
    });
    const stats = await fetchSiteStats(site, http);
    expect(stats.uploaded).toBe('1 TB');
    expect(stats.downloaded).toBe('500 GB');
    expect(stats.ratio).toBe('2.05');
    expect(stats.seedingCount).toBe(2);
    expect(stats.seedingVolume).toBe('3 GB');
    expect(stats.userId).toBe('chdshitou');
  });

  it('mTorrent：profile + myPeerStatistics', async () => {
    const site = { ...ptdSite('mteam'), token: 'mt-key' };
    const http = vi.fn(async (url: string) => {
      if (url === 'https://api.m-team.cc/api/member/profile') return res(JSON.stringify({ code: '0', data: { memberCount: { uploaded: 1099511627776, downloaded: 109951162777, shareRate: 10, bonus: 88 } } }));
      if (url === 'https://api.m-team.cc/api/tracker/myPeerStatistics') return res(JSON.stringify({ code: '0', data: { seederCount: 17, seederSize: 5368709120 } }));
      throw new Error(`unexpected url ${url}`);
    });
    const stats = await fetchSiteStats(site, http);
    expect(stats.uploaded).toBe('1 TB');
    expect(stats.seedingCount).toBe(17);
    expect(http).toHaveBeenCalledTimes(2);
  });

  it('公开索引站读取统计时报「没有账号统计」，不报「未能解析」', async () => {
    const http = vi.fn(async () => res(''));
    await expect(fetchSiteStats(ptdSite('eztv'), http)).rejects.toThrow('公开索引站没有账号统计');
    await expect(fetchUserInfo(ptdSite('mikan'), http)).resolves.toEqual({ error: '公开索引站没有账号统计，只能用于聚合搜索' });
    expect(http).not.toHaveBeenCalled();
  });

  it('JSON 全部不可用时回退 HTML 用户页', async () => {
    const site = ptdSite('blutopia');
    const http = vi.fn(async (url: string) => {
      if (url === 'https://blutopia.cc/') return res('<nav><a href="/users/chdshitou">me</a></nav>');
      if (url === 'https://blutopia.cc/api/user/chdshitou') return res(JSON.stringify({ data: {} }), true, 200);
      if (url === 'https://blutopia.cc/api/user/torrents?state=seeding') return res('', true, 500);
      if (url === 'https://blutopia.cc/users/chdshitou') return res('<table><tr><td class="rowhead">上传</td><td>2.00 TB</td></tr><tr><td class="rowhead">下载</td><td>1.00 TB</td></tr><tr><td class="rowhead">分享率</td><td>2.00</td></tr></table>');
      throw new Error(`unexpected url ${url}`);
    });
    const stats = await fetchSiteStats(site, http);
    expect(stats.uploaded).toBe('2.00 TB');
    expect(stats.downloaded).toBe('1.00 TB');
  });

  it('未保存任何凭据时提前提示，不发无效请求', async () => {
    const bare = { ...ptdSite('blutopia'), cookie: '', passkey: null, token: null, webToken: null };
    const http = vi.fn(async () => res(''));
    await expect(fetchSiteStats(bare, http)).rejects.toThrow('未保存登录凭据');
    expect(http).not.toHaveBeenCalled();
  });
});

describe('M-Team 按 PTD 发送鉴权头', () => {
  it('搜索结果体积始终换算成 GB', () => {
    const site = ptdSite('mteam');
    expect(parseExtendedJsonSearch(site, { data: [
      { id: 1, name: 'A', size: 12 * 1024 ** 3 },
      { id: 2, name: 'B', size: '1.5 TB' },
      { id: 3, name: 'C', size: '536870912' },
    ] }).map((hit) => hit.size)).toEqual(['12 GB', '1536 GB', '0.5 GB']);
    expect(parseExtendedJsonSearch(ptdSite('beyondhd'), { data: [{ id: 4, name: 'D', size: 12 * 1024 ** 3 }] })[0]?.size).toBe('12 GB');
  });

  it('只发送一份 x-api-key，Origin 指向用户保存的前端域名', () => {
    expect(extendedApiHeaders({ ...ptdSite('mteam'), token: 'mt-key' })).toEqual({
      Accept: 'application/json', Origin: 'https://tp.m-team.cc', 'x-api-key': 'mt-key',
    });
  });

  it('F3NIX 只发 Accept：API Key 在 URL 路径里，发 Bearer 反而会被当未知凭据', () => {
    expect(extendedApiHeaders({ ...ptdSite('beyondhd'), token: 'bhd-key' })).toEqual({ Accept: 'application/json' });
    expect(extendedApiHeaders({ ...ptdSite('beyondhd'), passkey: 'rss-rid' })).toEqual({ Accept: 'application/json' });
  });

  it('SunnyPT 只发 X-API-Key（接口在 api.sunnypt.top，与站点域不同源）', () => {
    expect(extendedApiHeaders({ ...ptdSite('sunnypt'), token: 'sunny-key' })).toEqual({
      Accept: 'application/json', 'X-API-Key': 'sunny-key',
    });
  });

  it('Web Token 不冒充 M-Team 的 API Key', () => {
    expect(extendedApiHeaders({ ...ptdSite('mteam'), webToken: 'jwt-value' })).toEqual({
      Accept: 'application/json', Origin: 'https://tp.m-team.cc',
    });
  });
});

describe('朱雀（TNode）检索 API', () => {
  const ZQ = ptdSite('zhuque');

  it('检索走 POST /api/torrent/advancedSearch，请求体是 PTD 的 {page,size,type,keyword}', () => {
    expect(jsonSearchRequest(ZQ, 'beast')).toEqual({
      url: 'https://zhuque.in/api/torrent/advancedSearch',
      body: { page: 1, size: 100, type: 'title', keyword: 'beast' },
    });
  });

  it('CSRF 令牌取自 SPA 的 meta 标签', () => {
    expect(tnodeCsrfToken('<html><head><meta name="x-csrf-token" content="24e4be4e9deb0fcd35359a8607805288"></head></html>'))
      .toBe('24e4be4e9deb0fcd35359a8607805288');
    expect(tnodeCsrfToken('<html><head><meta name="csrf-token" content="abc"></head></html>')).toBe('abc');
    expect(tnodeCsrfToken('<html><body></body></html>')).toBeNull();
  });

  it('CSRF 令牌先打 /api/plugins/ptppUserInfo 取（PTD 唯一来源），首轮 POST 被挡再重试', async () => {
    const http = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === 'https://zhuque.in/api/plugins/ptppUserInfo') {
        return res(JSON.stringify({ code: 0, data: { id: 99457, name: 'chdshitou', levelName: '结丹', csrfToken: 'csrf-24e4' } }));
      }
      if (init?.method === 'POST' && url === 'https://zhuque.in/api/torrent/advancedSearch') {
        const headers = (init.headers ?? {}) as Record<string, string>;
        expect(headers['x-csrf-token']).toBe('csrf-24e4');
        return res(JSON.stringify({ code: 0, data: { total: 1, torrents: [
          { id: 901, title: 'Heart of the Beast 2026 2160p WEB-DL', size: 12884901888, seeding: 6, leeching: 1, subtitle: 'WEB-DL H265', uploadRate: 2, downloadRate: 0, tags: [603] },
        ] } }));
      }
      return res('', false, 404);
    });
    const out = await searchSites([ZQ], 'beast', http);
    expect(out.errors).toEqual([]);
    expect(out.hits).toHaveLength(1);
    expect(out.hits[0]).toMatchObject({
      title: 'Heart of the Beast 2026 2160p WEB-DL',
      size: '12 GB',
      seeders: '6',
      leechers: '1',
      subtitleText: 'WEB-DL H265',
      // uploadRate=2 → 2xUp、downloadRate=0 → Free、tags[603] → 国语
      promotion: '2xUp / Free / 国语',
      link: 'https://zhuque.in/torrent/info/901',
    });
    // 先取一次 CSRF，再 POST 检索；首页 meta 兜底没有触发
    expect(http).toHaveBeenCalledTimes(2);
  });

  it('用户统计按 PTD 解析 data.*，并缓存 csrfToken 供检索用', () => {
    const parsed = parseTnodeUserInfo({ code: 0, data: {
      id: 99457, name: 'chdshitou', levelName: '结丹', joinTime: 1682216938,
      uploaded: 1099511627776, downloaded: 1073741824, trueDownloaded: 1073741824,
      bonus: 12345, seedingPoints: 66, bonusPerHour: 1.5, uploadCount: 12,
      seeding: 7, seedingSize: 8796093022208, messageCount: 3, invites: 2,
      csrfToken: 'csrf-abc', lastUpdateTime: 1762054191,
    } });
    expect(parsed).toMatchObject({
      userId: '99457', username: 'chdshitou', level: '结丹', uploaded: '1 TB', downloaded: '1 GB',
      ratio: '1024', bonus: '12345', seeding: '7', seedingVolume: '8 TB', invites: '2', csrfToken: 'csrf-abc',
    });
  });
});

describe('BeyondHD（F3NIX）检索与用户统计', () => {
  const BHD = ptdSite('beyondhd');

  it('检索响应是 {status_code,success,results:[…]}，行字段按 PTD 取名', async () => {
    const http = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe('https://beyond-hd.me/api/torrents/bhd-key');
      expect(init?.method).toBe('POST');
      expect(JSON.parse(String(init?.body))).toEqual({ action: 'search', search: 'beast', rsskey: 'rss-rid' });
      return res(JSON.stringify({
        status_code: 1, page: 1, total_pages: 1, total_results: 2, success: true,
        results: [
          { id: 158672, name: 'Heart of the Beast 2026 2160p WEB-DL DDP5.1 Atmos DV HDR10+ H265-GTM', size: 12884901888,
            uploaded_by: 'chdshitou', category: 'Movie', seeders: 12, leechers: 3, times_completed: 40,
            created_at: '2026-11-01 10:00:00', url: 'https://beyond-hd.me/torrents/heart-of-the-beast.158672',
            imdb_id: 'tt1234567', freeleech: 1, audios: 'Chinese, English', subtitles: 'English', tv_pack: 0 },
          { id: 158673, name: 'Heart of the Beast 2026 1080p Blu-ray REMUX AVC TrueHD 7.1-FraMeSToR', size: 42949672960,
            uploaded_by: null, category: 'Movie', seeders: 5, leechers: 1, times_completed: 8,
            created_at: '2026-11-02 10:00:00', url: 'https://beyond-hd.me/torrents/heart.158673',
            imdb_id: null, promo50: 1, exclusive: 1 },
        ],
      }));
    });
    const out = await searchSites([{ ...BHD, token: 'bhd-key', passkey: 'rss-rid' }], 'beast', http);
    expect(out.errors).toEqual([]);
    expect(out.hits).toHaveLength(2);
    expect(out.hits[0]).toMatchObject({
      title: 'Heart of the Beast 2026 2160p WEB-DL DDP5.1 Atmos DV HDR10+ H265-GTM',
      size: '12 GB', seeders: '12', leechers: '3',
      link: 'https://beyond-hd.me/torrents/heart-of-the-beast.158672',
      imdbId: 'tt1234567',
      // freeleech=1 + 中配 + H&R
      promotion: 'Freeleech / 中配 / H&R',
    });
    expect(out.hits[1]!.promotion).toBe('Excl. / 50% / H&R');
  });

  it('用户统计第一步：首页 meta[name=secret-id] + 头像 title + ul#beta-stats 六项', () => {
    const parsed = parseBeyondhdHomeUser([
      '<html><head><meta name="secret-id" content="1119607"></head><body>',
      '<img class="beta-image-avatar" title="chdshitou" src="/avatar.png">',
      '<ul id="beta-stats">',
      '<li><a href="#"><i class="fas fa-arrow-up"></i>1.02 TiB</a></li>',
      '<li><a href="#"><i class="fas fa-arrow-down"></i>156.58 GiB</a></li>',
      '<li><a href="#"><span><i class="fas fa-sync-alt"></i></span>6.548</a></li>',
      '<li><a href="#"><i class="fas fa-star"></i>123,456</a></li>',
      '<li><a href="#"><i class="fas fa-seedling"></i>42</a></li>',
      '<li><a href="#"><i class="fas fa-skull-crossbones"></i>0</a></li>',
      '</ul></body></html>',
    ].join(''));
    expect(parsed).toEqual({
      userId: '1119607', username: 'chdshitou',
      uploaded: '1.02 TiB', downloaded: '156.58 GiB', ratio: '6.548', bonus: '123456', seeding: '42',
    });
  });

  it('用户统计第二步：/users/<name>.<id> 拿等级、上传数、做种体积、真实分享率', () => {
    const parsed = parseBeyondhdProfileUser([
      '<html><body>',
      '<div style="margin-left: 20px"><a class="beta-alert" title="Elite">Elite</a></div>',
      '<div class="button-right">',
      '<div class="bhd-block"><span class="class-highlight">1,204</span> uploads</div>',
      '<div class="bhd-block"><span class="bhd-tidbit-icon">7</span> leeching</div>',
      '<div class="bhd-block">seeding time <span class="bhd-tidbit-icon">3Y</span></div>',
      '<div class="bhd-block">snatches <span class="bhd-tidbit-icon">980</span></div>',
      '</div>',
      '<div class="button-holder"><h5>Member Since: 2021-01-10</h5></div>',
      '<table><tr><td class="bhd-user-left">Real Ratio</td><td><span class="badge-user">6.548</span></td></tr>',
      '<tr><td class="bhd-user-left">Active Seed Size</td><td><span class="badge-user">8.00 TiB</span></td></tr></table>',
      '<div class="panel-body no-padding"><div class="hd-table"><div><span class="class-bold">25.5</span> BP/hour</div></div></div>',
      '</body></html>',
    ].join(''));
    expect(parsed).toMatchObject({
      level: 'Elite', uploads: '1204', snatches: '980',
      ratio: '6.548', seedingVolume: '8.00 TiB', joinTime: '2021-01-10', bonusPerHour: '25.5',
    });
  });

  it('用户统计第三步：/bp 的每小时魔力', () => {
    expect(parseBeyondhdBonusPage('<div class="panel-body no-padding"><div class="hd-table"><div><span class="class-bold">25.5</span></div></div></div>'))
      .toEqual({ bonusPerHour: '25.5' });
  });

  it('fetchSiteStats 按 HTML 三步汇总，任一页失败不作废其它步', async () => {
    const http = vi.fn(async (url: string) => {
      if (url === 'https://beyond-hd.me/') {
        return res([
          '<html><head><meta name="secret-id" content="1119607"></head><body>',
          '<img class="beta-image-avatar" title="chdshitou" src="/a.png">',
          '<ul id="beta-stats"><li><a href="#"><i class="fas fa-arrow-up"></i>1.02 TiB</a></li>',
          '<li><a href="#"><i class="fas fa-arrow-down"></i>156.58 GiB</a></li>',
          '<li><a href="#"><span><i class="fas fa-sync-alt"></i></span>6.548</a></li>',
          '<li><a href="#"><i class="fas fa-star"></i>123,456</a></li>',
          '<li><a href="#"><i class="fas fa-seedling"></i>42</a></li></ul></body></html>',
        ].join(''));
      }
      if (url === 'https://beyond-hd.me/users/chdshitou.1119607') {
        return res('<html><body><div style="margin-left:20px"><a class="beta-alert" title="Elite">E</a></div>',
          );
      }
      expect(url).toBe('https://beyond-hd.me/bp');
      return res('', false, 404);
    });
    const stats = await fetchSiteStats({ ...BHD, token: 'bhd-key' }, http);
    expect(stats).toMatchObject({
      userId: '1119607', username: 'chdshitou', level: 'Elite',
      uploaded: '1.02 TiB', downloaded: '156.58 GiB', ratio: '6.548', bonus: '123456', seedingCount: 42,
    });
    // /bp 404 不该让前两步的结果作废
    expect(http).toHaveBeenCalledTimes(3);
  });
});

describe('SunnyPT 检索 API（PTD sunnypt.ts：api.sunnypt.top + X-API-Key）', () => {
  const SUN = ptdSite('sunnypt');

  it('检索端点指向 api.sunnypt.top 的 /torrents，带 X-API-Key 头', () => {
    const target = extendedSearchUrl({ ...SUN, token: 'sunny-key' } as never, 'beast');
    expect(target).not.toBeNull();
    expect(target!.url).toBe('https://api.sunnypt.top/api/v1/mp/torrents?page=1&page_size=100&sort=created_at&order=desc&keyword=beast');
    expect(target!.jsonGet!.headers).toMatchObject({ Accept: 'application/json', 'X-API-Key': 'sunny-key' });
    // 站点域（sunnypt.top）本身不该再被请求：Next.js RSC 探测链已废弃
    // 站点域本身不再被请求：Next.js RSC 探测链已废弃，只有 api.sunnypt.top 一个端点
    expect(target!.url.startsWith('https://api.sunnypt.top/')).toBe(true);
    expect(target!.probe).toBeUndefined();
  });

  it('用户统计走同源的 /profile，字段在 data.*', () => {
    expect(extendedUserApiUrl(SUN, '1')).toBe('https://api.sunnypt.top/api/v1/mp/profile');
    expect(extendedUserInfoUrl(SUN, '1')).toBeNull();
    const parsed = parseSunnyptProfile({ code: 0, data: {
      id: 4242, username: 'chdshitou', uploaded: 2199023255552, downloaded: 1099511627776,
      ratio: 2, bonus: 12345, seeding_count: 37, seeding_size: 8796093022208,
      leeching_count: 2, unread_messages: 5, level: 'Ultimate User', class: 8,
    } });
    expect(parsed).toMatchObject({
      userId: '4242', username: 'chdshitou', uploaded: '2 TB', downloaded: '1 TB',
      ratio: '2.0', bonus: '12345.0', seeding: '37', seedingVolume: '8 TB', leeching: '2', level: 'Ultimate User',
    });
  });

  it('{code:0,data:{items:[…]}} 解析出种子行；code 非 0 时报业务错误原话', async () => {
    const http = vi.fn(async (url: string) => {
      expect(url).toContain('api.sunnypt.top/api/v1/mp/torrents');
      return res(JSON.stringify({ code: 0, data: { items: [
        { id: 301, title: 'Heart of the Beast 2026 2160p WEB-DL', subtitle: '野兽之心', media_type: 'movie',
          category: { id: 1, name: 'Movies' }, size: 12884901888, created_at: '2026-11-01T10:00:00+08:00',
          seeders: 6, leechers: 1, completed: 12, imdb_id: 'tt1234567', tags: ['官方'], hit_and_run: true,
          promotion: { is_active: true, up_multiplier: 2, down_multiplier: 0, until: '' },
          details_url: '/torrents/301' },
      ] } }));
    });
    const out = await searchSites([{ ...SUN, token: 'sunny-key' } as never], 'beast', http);
    expect(out.errors).toEqual([]);
    expect(out.hits).toHaveLength(1);
    expect(out.hits[0]).toMatchObject({
      title: 'Heart of the Beast 2026 2160p WEB-DL',
      subtitleText: '野兽之心',
      size: '12 GB', seeders: '6', leechers: '1',
      link: 'https://sunnypt.top/torrents/301',
    });
    // 促销：down_multiplier=0 → Free，up_multiplier=2 → 2x Up
    expect(out.hits[0]!.promotion).toBe('Free / 2x Up');
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('code 非 0 时把 msg 原话带给用户，不再静默回退 HTML', async () => {
    const http = vi.fn(async () => res(JSON.stringify({ code: 401, msg: 'API Key 无效或已过期' })));
    const out = await searchSites([{ ...SUN, token: 'bad' } as never], 'beast', http);
    expect(out.hits).toEqual([]);
    expect(out.errors[0]!.message).toContain('API Key 无效或已过期');
    expect(http).toHaveBeenCalledTimes(1);
  });
});
