import { describe, expect, it } from 'vitest';
import { applyDraftValue, changeDraftArchitecture, draftFromSite } from './draft-edit';
import { emptyDraft } from './state';
import type { StoredSite } from '../domain/site-store';

function site(overrides: Partial<StoredSite> = {}): StoredSite {
  return {
    id: 'site_1',
    name: '葡萄',
    address: 'https://pt.example.com',
    architecture: 'nexusphp',
    cookie: 'session=abc',
    passkey: 'pk',
    webToken: null,
    webDeviceId: null,
    webVisitorId: null,
    token: null,
    userAgent: 'UA',
    tags: ['MOVIE', 'TV'],
    downloadTags: null,
    pages: [{ name: '综合', path: '/torrents.php', tags: null, selected: true }],
    enabled: true,
    createdAt: 1,
    ...overrides,
  };
}

describe('applyDraftValue', () => {
  it('更新名称与标签', () => {
    const next = applyDraftValue(emptyDraft(), 'name', '新站点');
    expect(next.name).toBe('新站点');
    expect(applyDraftValue(emptyDraft(), 'tags', 'MOVIE,TV').tags).toBe('MOVIE,TV');
  });

  it('更新 Cookie 时清掉对应字段告警', () => {
    const draft = { ...emptyDraft(), fieldWarnings: { cookie: '缺失' } };
    const next = applyDraftValue(draft, 'cookie', 'session=abc');
    expect(next.cookie).toBe('session=abc');
    expect(next.fieldWarnings.cookie).toBe('');
  });

  it('可清空可选字段（空串转 null）', () => {
    const next = applyDraftValue(emptyDraft(), 'passkey', '');
    expect(next.passkey).toBeNull();
  });

  it('复选框字段按布尔应用', () => {
    expect(applyDraftValue(emptyDraft(), 'importUserAgent', true).importUserAgent).toBe(true);
    expect(applyDraftValue(emptyDraft(), 'importUserAgent', false).importUserAgent).toBe(false);
  });

  it('NexusPHP 修改地址不改变架构', () => {
    const next = applyDraftValue(emptyDraft(), 'address', 'https://pt.other.com');
    expect(next.address).toBe('https://pt.other.com');
    expect(next.architecture).toBe('nexusphp');
    expect(next.scheme).toBe(0);
  });

  it('API 型架构按地址推导协议', () => {
    const draft = { ...emptyDraft(), architecture: 'piggo' as const };
    const next = applyDraftValue(draft, 'address', 'https://pt.example.com');
    expect(next.architecture).not.toBe('piggo');
    expect(next.scheme).toBeNull();
  });
});

describe('changeDraftArchitecture', () => {
  it('切到 Unit3D 时重置 scheme、passkey 与默认入口路径', () => {
    const draft = { ...emptyDraft(), passkey: 'pk' };
    const next = changeDraftArchitecture(draft, 'unit3d');
    expect(next.architecture).toBe('unit3d');
    expect(next.scheme).toBeNull();
    expect(next.passkey).toBeNull();
    expect(next.pages[0]?.path).toBe('/torrents');
    expect(next.fieldWarnings).toEqual({});
  });

  it('切到 mTorrent 保留 Web 凭据，离开时清空', () => {
    const withWeb = { ...emptyDraft(), webToken: 't', webDeviceId: 'd', webVisitorId: 'v' };
    const toMt = changeDraftArchitecture(withWeb, 'mtorrent');
    expect(toMt.webToken).toBe('t');
    expect(toMt.pages[0]?.path).toBe('/browse');
    const back = changeDraftArchitecture(toMt, 'nexusphp');
    expect(back.webToken).toBeNull();
    expect(back.webDeviceId).toBeNull();
    expect(back.webVisitorId).toBeNull();
  });

  it('Piggo 切走时清掉 Token，切回时不再残留', () => {
    const piggo = { ...emptyDraft(), architecture: 'piggo' as const, token: 'tok' };
    const away = changeDraftArchitecture(piggo, 'nexusphp');
    expect(away.token).toBeNull();
  });

  it('空 pages 时补一条默认入口', () => {
    const next = changeDraftArchitecture({ ...emptyDraft(), pages: [] }, 'unit3d');
    expect(next.pages).toHaveLength(1);
    expect(next.pages[0]?.name).toBe('综合');
  });
});

describe('draftFromSite', () => {
  it('由站点库条目反构草稿', () => {
    const draft = draftFromSite(site());
    expect(draft.name).toBe('葡萄');
    expect(draft.address).toBe('https://pt.example.com');
    expect(draft.architecture).toBe('nexusphp');
    expect(draft.scheme).toBe(0);
    expect(draft.cookie).toBe('session=abc');
    expect(draft.tags).toBe('MOVIE,TV');
    expect(draft.importUserAgent).toBe(true);
    expect(draft.pages).toEqual([{ name: '综合', path: '/torrents.php', tags: null, selected: true }]);
    expect(draft.pages[0]).not.toBe(site().pages[0]);
  });

});
