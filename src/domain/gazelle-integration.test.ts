import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { fetchSiteStats, searchSites, searchUrl } from './site-query';
import type { StoredSite } from './site-store';
import type { HttpResponse } from './downloaders';

function site(host: string, schema: string, name = 'Redacted'): StoredSite {
  return {
    id: 'g1', name, address: `https://${host}`, architecture: 'gazelle',
    cookie: 'session=abc', passkey: null, webToken: null, webDeviceId: null, webVisitorId: null, token: null,
    userAgent: null, tags: [], downloadTags: null, pages: [], enabled: true, createdAt: 1,
    meta: { aka: [], schema, buckets: [], dead: false, hosts: [host] },
  };
}

function res(text: string, ok = true, status = 200): HttpResponse {
  return { status, ok, text, getHeader: () => null };
}

/** ajax.php?action=browse 的最小合法响应 */
function browse(results: unknown[]): string {
  return JSON.stringify({ status: 'success', response: { currentPage: 1, pages: 1, results } });
}

const ONE_HIT = browse([{
  groupId: 1001, groupName: '八仙', artist: '', cover: '', tags: [], groupTime: '2026-11-01 12:00:00',
  groupYear: 2026, releaseType: 'Feature Film', vanityHouse: false, bookmarked: false,
  maxSize: 1, totalSnatched: 1, totalSeeders: 1, totalLeechers: 1,
  torrents: [{
    torrentId: 2001, fileCount: 1, size: 1073741824, snatches: 1, seeders: 5, leechers: 2,
    isFreeleech: false, isNeutralLeech: false, isPersonalFreeleech: false, canUseToken: true, hasSnatched: false,
    editionId: 0, artists: [], remastered: false, remasterYear: 0, remasterCatalogueNumber: '', remasterTitle: '',
    media: 'WEB-DL', encoding: 'H.264', format: '1080p', hasLog: false, logScore: 0, hasCue: false,
    scene: false, vanityHouse: false, time: '2026-11-01 12:00:00',
  }],
}]);

/** Gazelle 风格的搜索结果 HTML（JSON 不通时的回退路径） */
const HTML_PAGE = `<table><tr>
  <td><a href="/torrents.php?id=1001" title="八仙 2026 1080p WEB-DL">八仙 2026 1080p WEB-DL</a></td>
  <td>1.00 GB</td><td>5</td><td>2</td></tr></table>`;

describe('Gazelle 聚合搜索：JSON 优先', () => {
  it('GGn 搜索 API 携带已配置的 X-API-Key，HTML 回退不泄漏 API Key', async () => {
    const ggn = { ...site('gazellegames.net', 'GazelleJSONAPI'), token: 'test-api-key' };
    const calls: Array<{ url: string; headers: Headers }> = [];
    await searchSites([ggn], 'Example', async (url, init) => {
      calls.push({ url, headers: new Headers(init.headers) });
      return res('Forbidden', false, 403);
    });
    expect(calls[0]?.url).toContain('/api.php?');
    expect(calls[0]?.headers.get('X-API-Key')).toBe('test-api-key');
    expect(calls[1]?.url).toContain('/torrents.php?');
    expect(calls[1]?.headers.has('X-API-Key')).toBe(false);
  });
  it('JSON 通时直接用结构化结果，不再抓 HTML', async () => {
    const http = vi.fn(async (url: string) => (url.includes('ajax.php') ? res(ONE_HIT) : res(HTML_PAGE)));
    const { hits, errors } = await searchSites([site('redacted.sh', 'GazelleJSONAPI')], '八仙', http);
    expect(errors).toEqual([]);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.title).toBe('八仙 [2026] [Feature Film]');
    expect(hits[0]!.size).toBe('1 GB');
    expect(hits[0]!.seeders).toBe('5');
    expect(hits[0]!.leechers).toBe('2');
    // 只发了一次请求：没有多余的 HTML 抓取
    expect(http).toHaveBeenCalledTimes(1);
    expect(http.mock.calls[0]![0]).toContain('ajax.php?action=browse');
  });

  it('体积/做种/下载与链接都来自 JSON，不看 HTML 表格', async () => {
    const http = vi.fn(async (url: string) => (url.includes('ajax.php') ? res(ONE_HIT) : res(HTML_PAGE)));
    const { hits } = await searchSites([site('redacted.sh', 'GazelleJSONAPI')], '八仙', http);
    expect(hits[0]!.link).toBe('https://redacted.sh/torrents.php?id=1001&torrentid=2001');
  });

  it('JSON 返回登录页（Cookie 失效）时回退 HTML，由 HTML 给出可读报错', async () => {
    const http = vi.fn(async (url: string) => (url.includes('ajax.php')
      ? res('<html><body><form><input type="password" name="password"></form></body></html>')
      : res('<html><body><form><input type="password" name="password"></form></body></html>')));
    const { hits, errors } = await searchSites([site('redacted.sh', 'GazelleJSONAPI')], '八仙', http);
    expect(hits).toEqual([]);
    expect(errors).toEqual([{ siteId: 'g1', message: '返回登录页，请先登录站点并更新登录凭据' }]);
    // JSON 试过 + HTML 兜底，共两次请求
    expect(http).toHaveBeenCalledTimes(2);
  });

  it('JSON 零结果也回退 HTML：不把「JSON 说没有」当终判', async () => {
    // AlphaRatio 实测：ajax.php?action=browse 与 torrents.php 表单检索不是一回事，
    // JSON 空手而 HTML 有结果是常态。老实现在这里短路，该站就静默零结果
    const http = vi.fn(async (url: string) => (url.includes('ajax.php') ? res(browse([])) : res(HTML_PAGE)));
    const { hits, errors } = await searchSites([site('redacted.sh', 'GazelleJSONAPI')], '不存在的片', http);
    expect(hits).toEqual([]);
    expect(errors).toEqual([]);
    // HTML 兜底照样打一次：站点真的没有结果时也不会漏
    expect(http).toHaveBeenCalledTimes(2);
    expect(http.mock.calls[1]![0]).toContain('torrents.php?searchstr=');
  });

  it('JSON 返回全量浏览列表（searchstr 被站点忽略）时回退 HTML 表单检索', async () => {
    // AlphaRatio 的 ajax.php?action=browse 把 searchstr 当耳边风：条目都能解析、
    // 却一条都不命中关键字。照单全收会被汇总处的本地复核全部滤掉，用户看到静默的
    // 「搜不到」——此时必须回退 torrents.php 表单检索，而不是把杂项当结果
    const irrelevant = browse([{
      groupId: 2002, groupName: '另一部无关电影', artist: '', cover: '', tags: [], groupTime: '2026-11-02 12:00:00',
      groupYear: 2020, releaseType: 'Feature Film', vanityHouse: false, bookmarked: false,
      maxSize: 1, totalSnatched: 1, totalSeeders: 1, totalLeechers: 1,
      torrents: [{
        torrentId: 3002, fileCount: 1, size: 536870912, snatches: 1, seeders: 3, leechers: 1,
        isFreeleech: false, isNeutralLeech: false, isPersonalFreeleech: false, canUseToken: true, hasSnatched: false,
        editionId: 0, artists: [], remastered: false, remasterYear: 0, remasterCatalogueNumber: '', remasterTitle: '',
        media: 'WEB-DL', encoding: 'H.264', format: '1080p', hasLog: false, logScore: 0, hasCue: false,
        scene: false, vanityHouse: false, time: '2026-11-02 12:00:00',
      }],
    }]);
    const http = vi.fn(async (url: string) => (url.includes('ajax.php') ? res(irrelevant) : res(HTML_PAGE)));
    const { hits } = await searchSites([site('alpharatio.cc', 'GazelleJSONAPI', 'AlphaRatio')], '八仙', http);
    // JSON 的杂项没有被收下，HTML 表单检索的结果留下
    expect(hits).toHaveLength(1);
    expect(hits[0]!.title).toBe('八仙 2026 1080p WEB-DL');
    expect(http).toHaveBeenCalledTimes(2);
  });

  it('JSON 零结果而 HTML 有时照样拿到（AR 的 ajax 与表单检索不同源）', async () => {
    const http = vi.fn(async (url: string) => (url.includes('ajax.php') ? res(browse([])) : res(HTML_PAGE)));
    const { hits, errors } = await searchSites([site('alpharatio.cc', 'GazelleJSONAPI', 'AlphaRatio')], '八仙', http);
    expect(errors).toEqual([]);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.title).toBe('八仙 2026 1080p WEB-DL');
    expect(http).toHaveBeenCalledTimes(2);
    // AR 的 HTML 回退带站点表单参数（action=basic&searchsubmit=1，真实表单实证），不是裸 searchstr
    expect(http.mock.calls[1]![0]).toContain('/torrents.php?');
    expect(http.mock.calls[1]![0]).toContain('action=basic');
    expect(http.mock.calls[1]![0]).toContain('searchstr=');
  });

  it('JSON 结果非空却一条都解析不出（字段对不上）时回退 HTML，不哄报「搜不到」', async () => {
    // AlphaRatio 的 ajax browse 字段没有逐站验证过：results 有内容但解析器认不出时，
    // 必须回退 HTML，否则用户看到的是「没有任何结果」且没有任何错误提示
    const http = vi.fn(async (url: string) => (url.includes('ajax.php')
      ? res(browse([{ groupId: 9, groupName: '' }]))
      : res(HTML_PAGE)));
    const { hits } = await searchSites([site('alpharatio.cc', 'GazelleJSONAPI', 'AlphaRatio')], '八仙', http);
    expect(hits).toHaveLength(1);
    expect(http).toHaveBeenCalledTimes(2);
    // AR 的 HTML 回退带站点表单参数（action=basic&searchsubmit=1），不是裸 searchstr
    expect(http.mock.calls[1]![0]).toContain('/torrents.php?');
    expect(http.mock.calls[1]![0]).toContain('action=basic');
    expect(http.mock.calls[1]![0]).toContain('searchstr=');
  });

  it('逐站执行概况：命中数 / 失败原因都带回，前端可展示哪站没结果', async () => {
    const http = vi.fn(async (url: string) => (url.includes('ajax.php') ? res(browse([])) : res(HTML_PAGE)));
    const { hits, outcomes } = await searchSites([
      site('alpharatio.cc', 'GazelleJSONAPI', 'AlphaRatio'),
      site('redacted.sh', 'GazelleJSONAPI'),
    ], '八仙', http);
    expect(hits).toHaveLength(2);
    expect(outcomes).toEqual([
      { siteId: 'g1', hits: 1, error: null },
      { siteId: 'g1', hits: 1, error: null },
    ]);
  });

  it('站点查询失败时概况里带原因（HTTP 403 / 登录页）', async () => {
    const http = vi.fn(async (url: string) => (url.includes('ajax.php')
      ? res('', false, 403)
      : res('<html><body><form><input type="password" name="password"></form></body></html>')));
    const { hits, errors, outcomes } = await searchSites([site('redacted.sh', 'GazelleJSONAPI')], '八仙', http);
    expect(hits).toEqual([]);
    expect(errors).toEqual([{ siteId: 'g1', message: '返回登录页，请先登录站点并更新登录凭据' }]);
    expect(outcomes).toEqual([{ siteId: 'g1', hits: 0, error: '返回登录页，请先登录站点并更新登录凭据' }]);
  });

  it('带参表单检索零结果时兜底裸 searchstr（顶栏快速搜索框形态）', async () => {
    // AlphaRatio 的检索表单参数各分支接受程度不一：action=basic&searchsubmit=1 零结果时，
    // 再试一次 torrents.php?searchstr=…，多一种形态多一分命中
    const seen: string[] = [];
    const http = vi.fn(async (url: string) => {
      seen.push(url);
      if (url.includes('ajax.php')) return res(browse([]));
      // 带参形态返回空列表页，裸 searchstr 形态才给结果
      if (url.includes('action=basic')) return res('<table class="torrent_table"><tr class="colhead"><td>Name</td></tr></table>');
      return res(HTML_PAGE);
    });
    const { hits } = await searchSites([site('alpharatio.cc', 'GazelleJSONAPI', 'AlphaRatio')], '八仙', http);
    expect(hits).toHaveLength(1);
    expect(seen.filter((url) => url.includes('torrents.php')).length).toBe(2);
    expect(seen[seen.length - 1]).toContain('/torrents.php?searchstr=');
    expect(seen[seen.length - 1]).not.toContain('action=basic');
  });

  it('带参表单检索有结果时不再打裸 searchstr（不多余请求）', async () => {
    const http = vi.fn(async (url: string) => (url.includes('ajax.php') ? res(browse([])) : res(HTML_PAGE)));
    const { hits } = await searchSites([site('alpharatio.cc', 'GazelleJSONAPI', 'AlphaRatio')], '八仙', http);
    expect(hits).toHaveLength(1);
    // JSON 一次 + 带参 HTML 一次，没有第三次裸检索
    expect(http).toHaveBeenCalledTimes(2);
  });

  it('JSON 报 failure（未登录/权限不足）时回退 HTML', async () => {
    const http = vi.fn(async (url: string) => (url.includes('ajax.php')
      ? res(JSON.stringify({ status: 'failure', error: 'bad credentials' }))
      : res(HTML_PAGE)));
    const { hits } = await searchSites([site('redacted.sh', 'GazelleJSONAPI')], '八仙', http);
    // 回退到 HTML 并成功拿到结果
    expect(hits).toHaveLength(1);
    expect(http).toHaveBeenCalledTimes(2);
  });

  it('站点完全不通时两条路都失败，报错不丢失', async () => {
    const http = vi.fn(async () => res('', false, 502));
    const { hits, errors } = await searchSites([site('redacted.sh', 'GazelleJSONAPI')], '八仙', http);
    expect(hits).toEqual([]);
    expect(errors).toEqual([{ siteId: 'g1', message: 'HTTP 502' }]);
  });

  it('非 Gazelle 站点行为不变', async () => {
    const nexus: StoredSite = { ...site('pt.sjtu.edu.cn', 'NexusPHP'), id: 'n1' };
    const http = vi.fn(async (_url: string) => res('<table><tr><td><a href="details.php?id=1" title="某电影 2026">某电影 2026</a></td><td>1 GB</td><td>1</td><td>1</td></tr></table>'));
    const { hits } = await searchSites([nexus], '电影', http);
    expect(hits).toHaveLength(1);
    expect(http).toHaveBeenCalledTimes(1);
    expect(http.mock.calls[0]![0]).toContain('torrents.php?search=');
    expect(http.mock.calls[0]![0]).not.toContain('ajax.php');
  });
});

describe('Gazelle 用户统计：走 ajax.php', () => {
  const INDEX = JSON.stringify({
    status: 'success',
    response: {
      username: 'shitou', id: 311165, authkey: 'ak', passkey: 'pk',
      notifications: { messages: 0, notifications: 0, newAnnouncement: false, newBlog: false, newSubscriptions: false },
      userstats: { uploaded: 2199023255552, downloaded: 1099511627776, ratio: 2, requiredratio: 0.6, class: 'Power User' },
    },
  });
  const USER = JSON.stringify({
    status: 'success',
    response: {
      username: 'shitou', avatar: '',
      stats: { joinedDate: '2020-01-01 00:00:00', lastAccess: '2026-11-07 00:00:00', uploaded: 1, downloaded: 1, ratio: '2.0', requiredRatio: 0.6, bonusPoints: 12345, bonusPointsPerHour: 10, bonusSeedingPointsPerHour: null, seedingSize: 5368709120 },
      ranks: { uploaded: 1, downloaded: 1, uploads: 3, requests: 0, bounty: 0, posts: 0, artists: 0, overall: 1 },
      personal: { class: 'Power User', paranoia: 0, donor: false, warned: false, enabled: true, passkey: 'pk' },
      community: { posts: 1, torrentComments: null, artistComments: null, collageComments: null, requestComments: null, collagesStarted: null, collagesContrib: null, requestsFilled: null, bountyEarned: null, requestsVoted: null, bountySpent: null, perfectFlacs: null, uploaded: 3, groups: 4, seeding: 42, leeching: 1, snatched: 5, invited: 7, artistsAdded: null },
    },
  });

  it('index + user 两个端点拼出完整统计', async () => {
    const http = vi.fn(async (url: string) => (url.includes('action=user') ? res(USER) : res(INDEX)));
    const stats = await fetchSiteStats(site('redacted.sh', 'GazelleJSONAPI'), http);
    expect(stats.uploaded).toBe('2 TB');
    expect(stats.downloaded).toBe('1 TB');
    expect(stats.ratio).toBe('2');
    expect(stats.level).toBe('Power User');
    expect(stats.userId).toBe('311165');
    expect(stats.seedingCount).toBe(42);
    expect(stats.seedingVolume).toBe('5 GB');
    expect(stats.invites).toBe('7');
    expect(stats.bonus).toBe('12345');
    expect(http).toHaveBeenCalledTimes(2);
  });

  it('扩展统计（action=user）缺失时不阻塞基础统计', async () => {
    const http = vi.fn(async (url: string) => (url.includes('action=user')
      ? res(JSON.stringify({ status: 'failure', error: 'nope' }))
      : res(INDEX)));
    const stats = await fetchSiteStats(site('redacted.sh', 'GazelleJSONAPI'), http);
    expect(stats.uploaded).toBe('2 TB');
    expect(stats.seedingCount).toBeUndefined();
  });

  it('两个端点都失败时给出可操作报错', async () => {
    const http = vi.fn(async () => res(JSON.stringify({ status: 'failure', error: 'not logged in' })));
    await expect(fetchSiteStats(site('redacted.sh', 'GazelleJSONAPI'), http))
      .rejects.toThrow('Gazelle 用户统计');
  });

  it('没有保存任何凭据时提前提示，不发无效请求', async () => {
    const bare: StoredSite = { ...site('redacted.sh', 'GazelleJSONAPI'), cookie: '' };
    const http = vi.fn(async () => res(INDEX));
    await expect(fetchSiteStats(bare, http)).rejects.toThrow('未保存登录凭据');
    expect(http).not.toHaveBeenCalled();
  });
});

describe('Gazelle 搜索 URL 逐站落地', () => {
  it('11 个目标站都产出非空且互不相同的搜索 URL', () => {
    const cases: Array<[string, string]> = [
      ['alpharatio.cc', 'GazelleJSONAPI'],
      ['redacted.sh', 'GazelleJSONAPI'],
      ['dicmusic.com', 'GazelleJSONAPI'],
      ['greatposterwall.com', 'GazelleJSONAPI'],
      ['brokenstones.is', 'GazelleJSONAPI'],
      ['gazellegames.net', 'GazelleJSONAPI'],
      ['anthelion.me', 'Gazelle'],
      ['hdf.world', 'Gazelle'],
      ['broadcasthe.net', 'Gazelle'],
      ['passthepopcorn.me', 'Gazelle'],
      ['emparadise.rs', 'Luminance'],
    ];
    const urls = cases.map(([host, schema]) => searchUrl(site(host, schema), 'test'));
    for (const url of urls) expect(url).toBeTruthy();
    expect(new Set(urls).size).toBe(cases.length);
  });
});

describe('Gazelle 统计：JSON 端点与 HTML 回退', () => {
  /** action=index：部分站（AR/BS 风格）把体积格式化成「1.23 TB」而不是字节数 */
  const INDEX_FORMATTED = JSON.stringify({
    status: 'success',
    response: {
      username: 'shitou', id: 311165, authkey: 'ak', passkey: 'pk',
      notifications: { messages: 0, notifications: 0, newAnnouncement: false, newBlog: false, newSubscriptions: false },
      userstats: { uploaded: '1.23 TB', downloaded: '45.60 GB', ratio: '2.85', requiredratio: '0.00', class: 'Power User' },
    },
  });

  const INDEX_BYTES = JSON.stringify({
    status: 'success',
    response: {
      username: 'shitou', id: 311165, authkey: 'ak', passkey: 'pk',
      notifications: { messages: 0, notifications: 0, newAnnouncement: false, newBlog: false, newSubscriptions: false },
      userstats: { uploaded: 1325899909888, downloaded: 48955484160, ratio: '27.08', requiredratio: '0.00', class: 'Power User' },
    },
  });

  /** action=index 不带 userstats（只有身份），上传/下载要回退 user.php */
  const INDEX_NO_STATS = JSON.stringify({
    status: 'success',
    response: {
      username: 'shitou', id: 311165, authkey: 'ak', passkey: 'pk',
      notifications: { messages: 0, notifications: 0, newAnnouncement: false, newBlog: false, newSubscriptions: false },
    },
  });

  const USER_PAGE = `<html><body><a class="username" href="user.php?id=311165">shitou</a>
<div>Stats</div><ul class="stats">
  <li>Uploaded: 9.99 TB</li><li>Downloaded: 9.99 GB</li><li>Ratio: 1000.00</li>
</ul>
<div>Personal</div><ul class="stats"><li>Class: Power User</li></ul>
<div>Community</div><ul class="stats"><li>Seeding: 42</li></ul>
</body></html>`;

  const HOME = '<a class="username" href="user.php?id=311165">shitou</a>';

  it('userstats 是「1.23 TB」字符串时也能取到上传/下载', async () => {
    const http = vi.fn(async (url: string) => (url.includes('ajax.php') ? res(INDEX_FORMATTED) : res(HOME)));
    const stats = await fetchSiteStats(site('alpharatio.cc', 'GazelleJSONAPI'), http);
    expect(stats.uploaded).toBe('1.23 TB');
    expect(stats.downloaded).toBe('45.60 GB');
    expect(stats.ratio).toBe('2.85');
    expect(stats.level).toBe('Power User');
  });

  it('userstats 是字节数时格式化为可读体积', async () => {
    const http = vi.fn(async (url: string) => (url.includes('ajax.php') ? res(INDEX_BYTES) : res(HOME)));
    const stats = await fetchSiteStats(site('brokenstones.is', 'GazelleJSONAPI'), http);
    expect(stats.uploaded).toBe('1.21 TB');
    expect(stats.downloaded).toBe('45.59 GB');
  });

  it('index 没有 userstats 时回退 user.php?id= 统计盒', async () => {
    const http = vi.fn(async (url: string) => {
      if (url.includes('action=index')) return res(INDEX_NO_STATS);
      if (url.endsWith('/index.php')) return res(HOME);
      if (url.includes('user.php?id=311165')) return res(USER_PAGE);
      return res('', false, 404);
    });
    const stats = await fetchSiteStats(site('brokenstones.is', 'GazelleJSONAPI'), http);
    expect(stats.uploaded).toBe('9.99 TB');
    expect(stats.downloaded).toBe('9.99 GB');
    expect(stats.seedingCount).toBe(42);
  });

  it('GGn 未填 token：ajax.php 不可用时同样回退 user.php', async () => {
    const http = vi.fn(async (url: string) => {
      if (url.includes('ajax.php')) return res('', false, 404);
      if (url.endsWith('/index.php')) return res(HOME);
      if (url.includes('user.php?id=311165')) return res(USER_PAGE);
      return res('', false, 404);
    });
    const stats = await fetchSiteStats(site('gazellegames.net', 'GazelleJSONAPI'), http);
    expect(stats.uploaded).toBe('9.99 TB');
    expect(stats.seedingCount).toBe(42);
  });

  it('GGn 填了 token：走 api.php quick_user / user，并带 X-API-Key 头', async () => {
    const ggn: StoredSite = { ...site('gazellegames.net', 'GazelleJSONAPI'), token: 'tok123' };
    const http = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url.includes('api.php?request=quick_user')) return res(INDEX_FORMATTED);
      if (url.includes('api.php?request=user')) {
        return res(JSON.stringify({
          status: 'success',
          response: {
            username: 'shitou',
            stats: { joinedDate: '2020-01-01 08:00', gold: '1234' },
            community: { seeding: 7, seedSize: 5368709120, hourlyGold: '5' },
          },
        }));
      }
      return res('', false, 404);
    });
    const stats = await fetchSiteStats(ggn, http);
    expect(stats.uploaded).toBe('1.23 TB');
    expect(stats.seedingCount).toBe(7);
    expect(stats.bonus).toBe('1234');
    const init = http.mock.calls.find((call) => String(call[0]).includes('api.php'))?.[1] as RequestInit;
    expect((init.headers as Record<string, string>)['X-API-Key']).toBe('tok123');
  });

  it('action=user 的做种体积/魔力同样兼容字符串', async () => {
    const http = vi.fn(async (url: string) => {
      if (url.includes('action=index')) return res(INDEX_NO_STATS);
      if (url.includes('action=user')) {
        return res(JSON.stringify({
          status: 'success',
          response: {
            username: 'shitou',
            community: { seeding: 13, invited: 4, seedSize: '5 GB', hourlyGold: '12' },
            stats: { gold: '2,048' },
          },
        }));
      }
      if (url.endsWith('/index.php')) return res(HOME);
      if (url.includes('user.php?id=311165')) return res(USER_PAGE);
      return res('', false, 404);
    });
    const stats = await fetchSiteStats(site('redacted.sh', 'GazelleJSONAPI'), http);
    expect(stats.seedingCount).toBe(13);
    expect(stats.seedingVolume).toBe('5 GB');
    expect(stats.invites).toBe('4');
    expect(stats.bonus).toBe('2048');
    expect(stats.uploaded).toBe('9.99 TB');
  });
});

describe('Gazelle HTML 统计：PTP 顶栏自链接', () => {
  /** PTP 首页：顶栏 #nav_userinfo 才是自己的链接，页面里成片 a.username 是别人 */
  const PTP_HOME = `<ul id="userinfo_username" class="user-info-bar__list">
  <li id="nav_userinfo" class="user-info-bar__item"><a class="user-info-bar__link" href="user.php?id=125372">chdshitou</a></li>
  <li id="nav_useredit" class="user-info-bar__item"><a class="user-info-bar__link" href="user.php?action=edit&amp;userid=125372">Edit</a></li>
</ul>
<div class="sidebar"><a class="username username--custom-class" href="user.php?id=126026">gzypt</a></div>`;

  it('拿顶栏 id 抓自己的 user.php，统计不是别人的', async () => {
    const http = vi.fn(async (url: string) => {
      if (url.endsWith('/index.php')) return res(PTP_HOME);
      if (url.includes('user.php?id=125372')) return res(readFileSync('test/fixtures/user-gazelle-ptp.html', 'utf8'));
      return res('', false, 404);
    });
    const stats = await fetchSiteStats(site('passthepopcorn.me', 'Gazelle', 'PTP'), http);
    expect(stats.userId).toBe('125372');
    expect(stats.uploaded).toBe('130.835 TiB');
    expect(stats.ratio).toBe('50.66');
    expect(stats.level).toBe('Power User');
    expect(stats.seedingCount).toBe(8);
    expect(stats.seedingVolume).toBe('140.68 GiB');
    // 顶栏 id 取错时会去抓 user.php?id=126026（别人的资料页），这里必须没发生过
    const urls = http.mock.calls.map((call) => String(call[0]));
    expect(urls.some((u) => u.includes('id=126026'))).toBe(false);
  });
});
