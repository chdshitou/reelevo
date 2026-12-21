import { describe, expect, it } from 'vitest';
import {
  gazelleApiUrl,
  gazelleCredentialUrl,
  gazelleDetailUrl,
  gazelleDownloadUrl,
  gazelleHtmlSearchUrl,
  gazelleJsonError,
  gazelleMode,
  gazelleSchemaOf,
  gazelleSearchUrl,
  gazelleUserInfoUrl,
  isGazelleSite,
  parseGazelleBrowse,
  parseGazelleIndexStats,
  parseGazelleInfo,
  parseGazelleUserStats,
  parseGgnBrowse,
} from './gazelle-json';
import { gazelleSearchProfile } from './site-read-profile';
import type { StoredSite } from './site-store';

function site(host: string, schema: string, name = host): StoredSite {
  return {
    id: 's1', name, address: `https://${host}`, architecture: 'gazelle',
    cookie: 'c=1', passkey: null, webToken: null, webDeviceId: null, webVisitorId: null, token: null,
    userAgent: null, tags: [], downloadTags: null, pages: [], enabled: true, createdAt: 1,
    meta: { aka: [], schema, buckets: [], dead: false, hosts: [host] },
  };
}

/** 通用 ajax.php?action=browse 分组响应（字段与 PT-depiler 的 groupBrowseResult 一致） */
function browsePayload(): unknown {
  return {
    status: 'success',
    response: {
      currentPage: 1,
      pages: 1,
      results: [
        {
          groupId: 1001,
          groupName: 'All Wishes Come True',
          artist: '',
          cover: 'image.php?i=9931',
          tags: ['imdb.tt35538033', 'chinese'],
          groupTime: '2026-11-01 12:00:00',
          groupYear: 2026,
          releaseType: 'Feature Film',
          vanityHouse: false,
          bookmarked: false,
          maxSize: 5368709120,
          totalSnatched: 12,
          totalSeeders: 3,
          totalLeechers: 1,
          torrents: [
            {
              torrentId: 2001, fileCount: 4, size: 5368709120, snatches: 12, seeders: 3, leechers: 1,
              isFreeleech: false, isNeutralLeech: false, isPersonalFreeleech: false, canUseToken: true, hasSnatched: false,
              editionId: 0, artists: [], remastered: false, remasterYear: 0, remasterCatalogueNumber: '', remasterTitle: '',
              media: 'WEB-DL', encoding: 'H.264', format: '1080p', hasLog: false, logScore: 0, hasCue: false,
              scene: false, vanityHouse: false, time: '2026-11-01 12:00:00',
            },
            {
              torrentId: 2002, fileCount: 4, size: 21474836480, snatches: 5, seeders: 1, leechers: 0,
              isFreeleech: true, isNeutralLeech: false, isPersonalFreeleech: false, canUseToken: true, hasSnatched: false,
              editionId: 0, artists: [], remastered: true, remasterYear: 2026, remasterCatalogueNumber: '', remasterTitle: 'DoVi',
              media: 'WEB-DL', encoding: 'H.265', format: '2160p', hasLog: true, logScore: 87, hasCue: false,
              scene: true, vanityHouse: false, time: '2026-11-01 12:30:00',
            },
          ],
        },
        {
          // 扁平结果：没有 torrents 数组，result 自身即一粒种子
          groupId: 1002,
          groupName: 'Some Neutral Release',
          tags: [],
          groupTime: '2026-10-31 08:00:00',
          torrentId: 2003, fileCount: 2, size: 1073741824, snatches: 1, seeders: 2, leechers: 3,
          isFreeleech: false, isNeutralLeech: true, isPersonalFreeleech: false, canUseToken: false, hasSnatched: false,
          category: 'Movies',
        },
      ],
    },
  };
}

describe('Gazelle 站点判定', () => {
  it('按 PTD schema 区分 JSON / HTML / Luminance', () => {
    expect(gazelleSchemaOf(site('alpharatio.cc', 'GazelleJSONAPI'))).toBe('GazelleJSONAPI');
    expect(gazelleMode(site('alpharatio.cc', 'GazelleJSONAPI'))).toBe('json');
    expect(gazelleMode(site('redacted.sh', 'GazelleJSONAPI'))).toBe('json');
    expect(gazelleMode(site('greatposterwall.com', 'GazelleJSONAPI'))).toBe('json');
    expect(gazelleMode(site('brokenstones.is', 'GazelleJSONAPI'))).toBe('json');
    expect(gazelleMode(site('anthelion.me', 'Gazelle'))).toBe('html');
    expect(gazelleMode(site('hdf.world', 'Gazelle'))).toBe('html');
    expect(gazelleMode(site('broadcasthe.net', 'Gazelle'))).toBe('html');
    expect(gazelleMode(site('passthepopcorn.me', 'Gazelle'))).toBe('html');
    expect(gazelleMode(site('emparadise.rs', 'Luminance'))).toBe('luminance');
    expect(gazelleMode(site('gazellegames.net', 'GazelleJSONAPI'))).toBe('ggn');
  });

  it('GGn 走 api.php，与其它 JSONAPI 站的 ajax.php 区分开', () => {
    expect(gazelleSearchProfile(site('gazellegames.net', 'GazelleJSONAPI')).path).toBe('/api.php');
    expect(gazelleSearchProfile(site('alpharatio.cc', 'GazelleJSONAPI')).path).toBeUndefined();
  });

  it('meta 缺失时按域名回查目录（扫码导入未带 PTD 档案）', () => {
    const bare: StoredSite = { ...site('redacted.sh', ''), meta: undefined };
    expect(gazelleSchemaOf(bare)).toBe('GazelleJSONAPI');
    expect(gazelleMode(bare)).toBe('json');
    expect(isGazelleSite(bare)).toBe(true);
  });

  it('非 Gazelle 站点返回 null，不影响其它架构', () => {
    expect(gazelleMode(site('pt.sjtu.edu.cn', 'NexusPHP'))).toBeNull();
    expect(isGazelleSite(site('pt.sjtu.edu.cn', 'NexusPHP'))).toBe(false);
  });
});

describe('搜索 URL：逐站参数对齐 PT-depiler', () => {
  it('通用 JSONAPI 站走 ajax.php?action=browse', () => {
    expect(gazelleSearchUrl(site('alpharatio.cc', 'GazelleJSONAPI'), '八仙'))
      .toBe('https://alpharatio.cc/ajax.php?action=browse&searchstr=%E5%85%AB%E4%BB%99');
  });

  it('DICMusic 追加 searchsubmit=1', () => {
    const url = gazelleSearchUrl(site('dicmusic.com', 'GazelleJSONAPI'), 'x')!;
    expect(url).toContain('action=browse');
    expect(url).toContain('searchsubmit=1');
    expect(url).toContain('searchstr=x');
  });

  it('关键字里的点号换成空格（Gazelle 的 searchstr 不识别点号）', () => {
    expect(gazelleSearchUrl(site('redacted.sh', 'GazelleJSONAPI'), 'All.Wishes.Come.True.2026'))
      .toContain('searchstr=All+Wishes+Come+True+2026');
  });

  it('BTN 关键字走 artistname 且必须 action=advanced', () => {
    const url = gazelleSearchUrl(site('broadcasthe.net', 'Gazelle'), 'Some.Show')!;
    expect(url).toContain('/torrents.php?');
    expect(url).toContain('action=advanced');
    expect(url).toContain('artistname=Some+Show');
    expect(url).not.toContain('searchstr');
  });

  it('HDF 走 action=basic', () => {
    const url = gazelleSearchUrl(site('hdf.world', 'Gazelle'), 'x')!;
    expect(url).toContain('action=basic');
    expect(url).toContain('searchsubmit=1');
    expect(url).toContain('searchstr=x');
  });

  it('PTP 关掉分组：noredirect=1&grouping=0', () => {
    const url = gazelleSearchUrl(site('passthepopcorn.me', 'Gazelle'), 'x')!;
    expect(url).toContain('noredirect=1');
    expect(url).toContain('grouping=0');
    expect(url).toContain('searchstr=x');
  });

  it('Anthelion / BrokenStones 用 group_results=0 拿全部版本', () => {
    const url = gazelleSearchUrl(site('anthelion.me', 'Gazelle'), 'x')!;
    expect(url).toContain('group_results=0');
    expect(url).toContain('order_way=desc');
  });

  it('Luminance 走 action=advanced + 关键字 title', () => {
    const url = gazelleSearchUrl(site('emparadise.rs', 'Luminance'), 'x')!;
    expect(url).toContain('action=advanced');
    expect(url).toContain('title=x');
    expect(url).not.toContain('searchstr');
  });

  it('GGn 走 api.php?request=search&search_type=torrents', () => {
    const url = gazelleSearchUrl(site('gazellegames.net', 'GazelleJSONAPI'), 'a.b')!;
    expect(url).toContain('/api.php?');
    expect(url).toContain('request=search');
    expect(url).toContain('search_type=torrents');
    expect(url).toContain('order_by=time');
    expect(url).toContain('searchstr=a+b');
  });

  it('AlphaRatio 的 HTML 回退带 action=basic 与 searchsubmit=1（真实表单实证）', () => {
    const url = gazelleHtmlSearchUrl(site('alpharatio.cc', 'GazelleJSONAPI'), '八仙')!;
    expect(url).toContain('/torrents.php?');
    expect(url).toContain('action=basic');
    expect(url).toContain('searchsubmit=1');
    expect(url).toContain('searchstr=');
    // JSON 路径仍走 ajax.php?action=browse，不被表单参数污染
    expect(gazelleSearchUrl(site('alpharatio.cc', 'GazelleJSONAPI'), '八仙'))
      .toBe('https://alpharatio.cc/ajax.php?action=browse&searchstr=%E5%85%AB%E4%BB%99');
  });

  it('空关键词不构造 URL', () => {
    expect(gazelleSearchUrl(site('redacted.sh', 'GazelleJSONAPI'), '   ')).toBeNull();
  });
});

describe('用户信息与凭据 URL', () => {
  it('index 拿 id 与基础统计，user 补扩展统计', () => {
    expect(gazelleUserInfoUrl(site('redacted.sh', 'GazelleJSONAPI')))
      .toBe('https://redacted.sh/ajax.php?action=index');
    expect(gazelleUserInfoUrl(site('redacted.sh', 'GazelleJSONAPI'), 42))
      .toBe('https://redacted.sh/ajax.php?action=user&id=42');
  });

  it('GGn 的凭据端点是 quick_user（其 index 不返回 authkey）', () => {
    expect(gazelleCredentialUrl(site('gazellegames.net', 'GazelleJSONAPI')))
      .toBe('https://gazellegames.net/ajax.php?action=quick_user');
    expect(gazelleCredentialUrl(site('redacted.sh', 'GazelleJSONAPI')))
      .toBe('https://redacted.sh/ajax.php?action=index');
  });

  it('非 Gazelle 站点不产出 URL', () => {
    expect(gazelleApiUrl(site('pt.sjtu.edu.cn', 'NexusPHP'), 'index')).toBeNull();
    expect(gazelleUserInfoUrl(site('pt.sjtu.edu.cn', 'NexusPHP'))).toBeNull();
    expect(gazelleCredentialUrl(site('pt.sjtu.edu.cn', 'NexusPHP'))).toBeNull();
  });
});

describe('下载与详情直链', () => {
  it('下载链接带 authkey / torrent_pass', () => {
    expect(gazelleDownloadUrl(site('redacted.sh', 'GazelleJSONAPI'), 2001, 'ak', 'pk'))
      .toBe('https://redacted.sh/torrents.php?action=download&id=2001&authkey=ak&torrent_pass=pk');
  });

  it('详情链接同时带 groupId 与 torrentid，直接定位具体版本', () => {
    expect(gazelleDetailUrl(site('redacted.sh', 'GazelleJSONAPI'), 1001, 2001))
      .toBe('https://redacted.sh/torrents.php?id=1001&torrentid=2001');
  });
});

describe('解析 ajax.php?action=browse', () => {
  const s = site('redacted.sh', 'GazelleJSONAPI', 'Redacted');

  it('分组结果展开为多个版本，字段映射正确', () => {
    const hits = parseGazelleBrowse(s, browsePayload());
    expect(hits).toHaveLength(3);
    const [first, second, third] = hits;
    expect(first!.title).toBe('All Wishes Come True [2026] [Feature Film]');
    expect(first!.torrentId).toBe(2001);
    expect(first!.groupId).toBe(1001);
    expect(first!.size).toBe('5 GB');
    expect(first!.seeders).toBe('3');
    expect(first!.leechers).toBe('1');
    expect(first!.subtitleText).toBe('1080p / H.264 / WEB-DL');
    expect(first!.link).toBe('https://redacted.sh/torrents.php?id=1001&torrentid=2001');
    expect(second!.size).toBe('20 GB');
    expect(second!.subtitleText).toBe('2160p / H.265 / WEB-DL / Log(87%) / 2026 / DoVi / Scene / Freeleech');
    expect(third!.title).toBe('Some Neutral Release');
    expect(third!.subtitleText).toBe('Neutral Leech');
    expect(third!.size).toBe('1 GB');
  });

  it('海报取 cover 字段，无需再抓详情页', () => {
    const hits = parseGazelleBrowse(s, browsePayload());
    expect(hits[0]!.posterUrl).toBe('https://redacted.sh/image.php?i=9931');
  });

  it('从 tags 里抠 IMDb 编号', () => {
    expect(parseGazelleBrowse(s, browsePayload())[0]!.imdbId).toBe('tt35538033');
  });

  it('releaseType 为 null / Unknown 时不拼进标题', () => {
    const payload = browsePayload() as { response: { results: Array<Record<string, unknown>> } };
    payload.response.results[0]!.releaseType = null;
    expect(parseGazelleBrowse(s, payload)[0]!.title).toBe('All Wishes Come True [2026]');
    payload.response.results[0]!.releaseType = 'Unknown';
    expect(parseGazelleBrowse(s, payload)[0]!.title).toBe('All Wishes Come True [2026]');
  });

  it('失败响应与空 results 返回空数组', () => {
    expect(parseGazelleBrowse(s, { status: 'failure', error: 'bad credentials' })).toEqual([]);
    expect(parseGazelleBrowse(s, { status: 'success', response: { results: [] } })).toEqual([]);
    expect(parseGazelleBrowse(s, null)).toEqual([]);
    expect(parseGazelleBrowse(s, 'not json')).toEqual([]);
  });

  it('体积为 0 时显示 0 B 而不是 undefined', () => {
    const payload = browsePayload() as { response: { results: Array<{ torrents: Array<{ size: number }> }> } };
    payload.response.results[0]!.torrents[0]!.size = 0;
    expect(parseGazelleBrowse(s, payload)[0]!.size).toBe('0 B');
  });
});

describe('解析 GGn api.php', () => {
  const s = site('gazellegames.net', 'GazelleJSONAPI', 'GazelleGames');

  it('PascalCase 字段 + 以 groupId 为键的对象', () => {
    const hits = parseGgnBrowse(s, {
      status: 'success',
      response: {
        '556677': {
          Artists: [{ id: 1, name: 'PC' }],
          Year: '2026',
          Torrents: {
            '998877': {
              ID: '998877', GroupID: '556677', CategoryID: '1', Language: 'English', Format: 'ISO',
              Encoding: '-', Region: 'World', Remastered: '0', RemasterYear: '0', RemasterTitle: '',
              Scene: '0', ReleaseTitle: 'Some.Game-FLT', GameDOXType: '', Size: '42949672960',
              Time: '2026-11-01 10:00:00', TorrentType: 'Game', Miscellaneous: '', FreeTorrent: '1',
              IsSnatched: false, Seeders: 7, Leechers: 2, Snatched: 100,
            },
          },
        },
      },
    });
    expect(hits).toHaveLength(1);
    expect(hits[0]!.title).toBe('Some.Game-FLT');
    expect(hits[0]!.size).toBe('40 GB');
    expect(hits[0]!.seeders).toBe('7');
    expect(hits[0]!.leechers).toBe('2');
    expect(hits[0]!.link).toBe('https://gazellegames.net/torrents.php?id=556677&torrentid=998877');
    // 平台（Artist）+ Freeleech 旗标进副标题
    expect(hits[0]!.subtitleText).toBe('PC / 2026 / English / World / ISO / Freeleech');
  });

  it('Neutral 与 GameDOX 分支', () => {
    const hits = parseGgnBrowse(s, {
      status: 'success',
      response: {
        '1': {
          Artists: [{ id: 2, name: 'Nintendo' }],
          Year: '0',
          Torrents: {
            '2': {
              ID: '2', GroupID: '1', CategoryID: '1', Language: '', Format: '', Encoding: '', Region: '',
              Remastered: '0', RemasterYear: '0', RemasterTitle: '', Scene: '0', ReleaseTitle: 'Dox.Game',
              GameDOXType: 'Base', Size: '1024', Time: '', TorrentType: 'Game', Miscellaneous: 'GameDOX',
              FreeTorrent: '2', IsSnatched: false, Seeders: 0, Leechers: 0, Snatched: 0,
            },
          },
        },
      },
    });
    expect(hits[0]!.subtitleText).toBe('Nintendo / Base / GameDOX / Neutral Leech');
    expect(hits[0]!.size).toBe('1 KB');
  });

  it('失败响应返回空数组', () => {
    expect(parseGgnBrowse(s, { status: 'failure', error: 'x' })).toEqual([]);
    expect(parseGgnBrowse(s, { status: 'success', response: {} })).toEqual([]);
  });
});

describe('解析用户信息与凭据', () => {
  const infoPayload: unknown = {
    status: 'success',
    response: {
      username: 'shitou',
      id: 311165,
      authkey: 'a1b2c3d4e5f6',
      passkey: 'p1q2r3s4t5',
      notifications: { messages: 2, notifications: 1, newAnnouncement: false, newBlog: false, newSubscriptions: false },
      userstats: { uploaded: 2199023255552, downloaded: 1099511627776, ratio: 2.0, requiredratio: 0.6, class: 'Power User' },
    },
  };

  it('action=index 一次拿到 id / authkey / passkey，无需用户填写', () => {
    const identity = parseGazelleInfo(infoPayload);
    expect(identity).toEqual({ userId: '311165', username: 'shitou', authkey: 'a1b2c3d4e5f6', passkey: 'p1q2r3s4t5' });
  });

  it('未登录或结构不全时返回 null', () => {
    expect(parseGazelleInfo({ status: 'failure', error: 'not logged in' })).toBeNull();
    expect(parseGazelleInfo({ status: 'success', response: { id: 1, username: 'x' } })).toBeNull();
    expect(parseGazelleInfo(null)).toBeNull();
  });

  it('userstats 的字节数转成可读体积', () => {
    expect(parseGazelleIndexStats(infoPayload)).toEqual({
      userId: '311165', username: 'shitou', uploaded: '2 TB', downloaded: '1 TB', ratio: '2', level: 'Power User',
    });
  });

  it('action=user 补做种数 / 邀请 / 魔力 / 做种体积', () => {
    expect(parseGazelleUserStats({
      status: 'success',
      response: {
        username: 'shitou',
        avatar: '',
        stats: { joinedDate: '2020-01-01', lastAccess: '2026-11-07', uploaded: 1, downloaded: 1, ratio: '2.0', requiredRatio: 0.6, bonusPoints: 12345, bonusPointsPerHour: 12.5, bonusSeedingPointsPerHour: null, seedingSize: 5368709120 },
        ranks: { uploaded: 1, downloaded: 1, uploads: 1, requests: 0, bounty: 0, posts: 0, artists: 0, overall: 1 },
        personal: { class: 'Power User', paranoia: 0, donor: false, warned: false, enabled: true, passkey: 'p' },
        community: { posts: 1, torrentComments: null, artistComments: null, collageComments: null, requestComments: null, collagesStarted: null, collagesContrib: null, requestsFilled: null, bountyEarned: null, requestsVoted: null, bountySpent: null, perfectFlacs: null, uploaded: 3, groups: 4, seeding: 42, leeching: 1, snatched: 5, invited: 7, artistsAdded: null },
      },
    })).toEqual({ seedingCount: 42, invites: '7', bonus: '12345', bonusPerHour: '12.5', seedingVolume: '5 GB', level: 'Power User', username: 'shitou' });
  });

  it('Redacted 的 community_stats 字段（seedingsize）也认', () => {
    const stats = parseGazelleUserStats({
      status: 'success',
      response: {
        username: 'x', stats: {}, personal: {},
        community: { seeding: 5, seedSize: 2147483648 },
      },
    });
    expect(stats?.seedingCount).toBe(5);
    expect(stats?.seedingVolume).toBe('2 GB');
  });
});

describe('JSON 失败判定', () => {
  it('success 不算失败', () => {
    expect(gazelleJsonError({ status: 'success', response: {} })).toBeNull();
  });

  it('failure 带 error 文案', () => {
    expect(gazelleJsonError({ status: 'failure', error: 'bad credentials' })).toBe('bad credentials');
    expect(gazelleJsonError({ status: 'failure' })).toContain('未登录或权限不足');
  });

  it('非对象不当失败', () => {
    expect(gazelleJsonError(null)).toBeNull();
    expect(gazelleJsonError('<html>login</html>')).toBeNull();
  });
});
