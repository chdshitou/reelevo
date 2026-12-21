import { describe, expect, it } from 'vitest';
import {
  buildBackup,
  createSiteId,
  mergeSitesById,
  parseBackup,
  parseStoredSites,
  serializeStoredSites,
  siteFromDraft,
  siteOrigin,
  siteTagLabels,
  supportsSearch,
  supportsUserInfo,
  upsertSiteFromDraft,
  type StoredSite,
} from './site-store';
import type { SiteDraft } from './adapt-site';
import type { DownloaderServer } from './downloaders';

function draft(overrides: Partial<SiteDraft> = {}): SiteDraft {
  return {
    architecture: 'nexusphp', scheme: 0, name: 'Example PT', address: 'https://pt.example',
    cookie: 'session=secret', webToken: null, webDeviceId: null, webVisitorId: null,
    pages: [{ name: '综合', path: '/torrents.php', tags: null, selected: true }],
    passkey: 'pk', userAgent: 'UA', importUserAgent: true, tags: 'MOVIE,TV', downloadTags: null,
    token: null, fieldWarnings: {}, alternatives: {},
    ...overrides,
  };
}

const site: StoredSite = {
  id: 'site_1', name: 'Example PT', address: 'https://pt.example/', architecture: 'nexusphp',
  cookie: 'c', passkey: null, webToken: null, webDeviceId: null, webVisitorId: null, token: null,
  userAgent: null, tags: ['MOVIE'], downloadTags: null, pages: [], enabled: true, createdAt: 1,
};

describe('siteFromDraft', () => {
  it('把弹窗草稿转成可持久化站点并拆分标签', () => {
    const stored = siteFromDraft(draft({ tags: 'MOVIE, TV ,,GAME' }), 123);
    expect(stored.name).toBe('Example PT');
    expect(stored.tags).toEqual(['MOVIE', 'TV', 'GAME']);
    expect(stored.enabled).toBe(true);
    expect(stored.createdAt).toBe(123);
    expect(stored.id).toMatch(/^site_/);
  });

  it('保存时把标签归一成英文，中文分类不会写进站点库', () => {
    const stored = siteFromDraft(draft({ tags: '电影, 剧集 ,MOVIE' }), 123);
    expect(stored.tags).toEqual(['MOVIE', 'TV']);
  });
});

describe('siteTagLabels', () => {
  const meta = (buckets: string[]) => ({ aka: [], schema: 'NexusPHP', buckets, dead: false, hosts: [] });

  it('书签导入的站只有中文分类：照样给出英文标签', () => {
    expect(siteTagLabels({ tags: [], meta: meta(['电影', '剧集']) })).toEqual(['MOVIE', 'TV']);
  });

  it('扫码导入的站只有英文标签：原样给出', () => {
    expect(siteTagLabels({ tags: ['MOVIE', 'TV'], meta: meta(['电影', '剧集']) })).toEqual(['MOVIE', 'TV']);
  });

  it('两处取并集后去重，按 SITE_TAGS 规范序', () => {
    expect(siteTagLabels({ tags: ['TV'], meta: meta(['电影']) })).toEqual(['MOVIE', 'TV']);
  });

  it('没有 meta 时只用自己的 tags', () => {
    expect(siteTagLabels({ tags: ['MUSIC'] })).toEqual(['MUSIC']);
    expect(siteTagLabels({ tags: [] })).toEqual([]);
  });
});

describe('parse/serialize', () => {
  it('容错：坏数据/脏项返回空', () => {
    expect(parseStoredSites(null)).toEqual([]);
    expect(parseStoredSites('{bad')).toEqual([]);
    expect(parseStoredSites(JSON.stringify([{ foo: 1 }, site]))).toHaveLength(1);
  });

  it('往返一致', () => {
    expect(parseStoredSites(serializeStoredSites([site]))).toEqual([site]);
  });

  it('生成唯一 id', () => {
    expect(createSiteId()).not.toBe(createSiteId());
  });

  it('保留最近一次读取结果 lastRead（含补读用的时间戳）', () => {
    const withRead = { ...site, lastRead: { ok: false, message: 'HTTP 403', at: 123 } };
    expect(parseStoredSites(serializeStoredSites([withRead]))[0]?.lastRead).toEqual({ ok: false, message: 'HTTP 403', at: 123 });
    // 脏 lastRead 被丢弃
    const dirty = { ...site, lastRead: { ok: true } as unknown as { ok: boolean; message: string; at: number } };
    expect(parseStoredSites(serializeStoredSites([dirty]))[0]?.lastRead).toBeUndefined();
  });
});

describe('备份/恢复', () => {
  const downloaders: DownloaderServer[] = [{ id: 'd1', kind: 'qbittorrent', name: 'QB', url: 'http://127.0.0.1:8080' }];

  it('构造并解析备份', () => {
    const raw = buildBackup([site], downloaders, 999);
    const parsed = parseBackup(raw);
    expect(parsed?.version).toBe(1);
    expect(parsed?.exportedAt).toBe(999);
    expect(parsed?.sites).toEqual([site]);
    expect(parsed?.downloaders).toEqual(downloaders);
  });

  it('脏备份返回 null', () => {
    expect(parseBackup('')).toBeNull();
    expect(parseBackup('not json')).toBeNull();
  });

  it('备份容忍缺字段', () => {
    const parsed = parseBackup(JSON.stringify({ sites: [{ id: 'x', name: 'n', address: 'a', architecture: 'nexusphp', pages: [] }] }));
    expect(parsed?.sites).toHaveLength(1);
    expect(parsed?.sites[0]?.enabled).toBe(true);
    expect(parsed?.downloaders).toEqual([]);
  });
});

describe('辅助', () => {
  it('siteOrigin 去尾部斜杠', () => {
    expect(siteOrigin(site)).toBe('https://pt.example');
  });

  it('主流架构支持搜索与用户信息', () => {
    expect(supportsSearch('nexusphp')).toBe(true);
    expect(supportsUserInfo('gazelle')).toBe(true);
    expect(supportsSearch('piggo')).toBe(false);
  });
});

function storedSite(overrides: Partial<StoredSite> = {}): StoredSite {
  return { ...site, ...overrides };
}

describe('mergeSitesById', () => {
  it('只合并不存在的站点 ID', () => {
    const incoming = [storedSite({ id: 'site_2', name: '二号' }), storedSite({ id: 'site_1', name: '重复' })];
    const merged = mergeSitesById([storedSite()], incoming);
    expect(merged.added).toBe(1);
    expect(merged.sites).toHaveLength(2);
    expect(merged.sites[1]?.name).toBe('二号');
  });

  it('没有可合并项时返回原列表', () => {
    const merged = mergeSitesById([storedSite()], [storedSite()]);
    expect(merged.added).toBe(0);
    expect(merged.sites).toHaveLength(1);
  });
});

describe('upsertSiteFromDraft', () => {
  it('同源站点更新：保留 id、创建时间与统计，替换凭据', () => {
    const existing = storedSite({ stats: { updatedAt: 5, uploaded: '1 TB' } });
    const result = upsertSiteFromDraft([existing], draft({ address: 'https://pt.example', cookie: 'new', name: '新名' }), 999);
    expect(result.created).toBe(false);
    expect(result.sites).toHaveLength(1);
    expect(result.site.id).toBe(existing.id);
    expect(result.site.createdAt).toBe(1);
    expect(result.site.stats?.uploaded).toBe('1 TB');
    expect(result.site.cookie).toBe('new');
    expect(result.site.name).toBe('新名');
  });

  it('新站点直接新增', () => {
    const result = upsertSiteFromDraft([storedSite()], draft({ address: 'https://other.example' }), 999);
    expect(result.created).toBe(true);
    expect(result.sites).toHaveLength(2);
    expect(result.site.createdAt).toBe(999);
  });
});
