import { describe, expect, it } from 'vitest';
import {
  effectivePresetSiteIds,
  findMatchingPreset,
  generatePresetsFromTags,
  mergeSearchPresets,
  normalizeSearchPresets,
  prunePresetsForSites,
  type SearchSitePreset,
} from './search-presets';
import { isSiteStaleForRead, READ_STALE_MS } from './site-store';

describe('search-presets', () => {
  it('normalizes presets and drops invalid or empty items', () => {
    const valid = new Set(['s1', 's2']);
    const result = normalizeSearchPresets([
      { id: 'p1', name: '  电影  ', siteIds: ['s1', 's1', 's999'] },
      { id: 'p2', name: '   ', siteIds: ['s1'] },
      { id: 'p3', name: '已失效', siteIds: ['s999'] },
    ], valid);
    expect(result).toEqual([{ id: 'p1', name: '电影', siteIds: ['s1'] }]);
  });

  it('prunes deleted sites from presets and drops empty presets', () => {
    const presets: SearchSitePreset[] = [
      { id: 'p1', name: '电影', siteIds: ['s1', 's2'] },
      { id: 'p2', name: '游戏', siteIds: ['s3'] },
    ];
    expect(prunePresetsForSites(presets, [{ id: 's1' }])).toEqual([
      { id: 'p1', name: '电影', siteIds: ['s1'] },
    ]);
  });

  it('matches active preset against enabled sites and returns null for all-selected', () => {
    const presets: SearchSitePreset[] = [
      { id: 'p1', name: '电影', siteIds: ['s1', 's2', 's_disabled'] },
      { id: 'p2', name: '剧集', siteIds: ['s2', 's3'] },
    ];
    const enabled = ['s1', 's2', 's3'];
    expect(findMatchingPreset(presets, null, enabled)).toBeNull();
    expect(findMatchingPreset(presets, ['s2', 's1'], enabled)?.id).toBe('p1');
    expect(findMatchingPreset(presets, ['s1'], enabled)).toBeNull();
    expect(effectivePresetSiteIds(presets[0]!, enabled)).toEqual(['s1', 's2']);
  });

  it('merges incoming presets without duplicating ids or names', () => {
    const existing: SearchSitePreset[] = [{ id: 'p1', name: '电影', siteIds: ['s1'] }];
    const incoming: SearchSitePreset[] = [
      { id: 'p1', name: '其他', siteIds: ['s2'] },
      { id: 'p2', name: '电影', siteIds: ['s2'] },
      { id: 'p3', name: '音乐', siteIds: ['s3'] },
    ];
    expect(mergeSearchPresets(existing, incoming)).toEqual([
      { id: 'p1', name: '电影', siteIds: ['s1'] },
      { id: 'p3', name: '音乐', siteIds: ['s3'] },
    ]);
  });

  it('generates presets from enabled site tags', () => {
    const generated = generatePresetsFromTags([
      { id: 's1', enabled: true, tags: ['MOVIE', 'TV'] },
      { id: 's2', enabled: true, tags: ['MUSIC'] },
      { id: 's3', enabled: false, tags: ['GAME'] },
    ]);
    expect(generated.map((p) => ({ name: p.name, siteIds: p.siteIds }))).toEqual([
      { name: '电影', siteIds: ['s1'] },
      { name: '剧集', siteIds: ['s1'] },
      { name: '音乐', siteIds: ['s2'] },
    ]);
  });
});

describe('isSiteStaleForRead', () => {
  const now = 1_700_000_000_000;
  it('flags unread, failed, or >12h old enabled sites as stale', () => {
    expect(isSiteStaleForRead({ enabled: false }, now)).toBe(false);
    expect(isSiteStaleForRead({ enabled: true }, now)).toBe(true);
    expect(isSiteStaleForRead({ enabled: true, lastRead: { ok: false, message: 'err', at: now - 1000 } }, now)).toBe(true);
    expect(isSiteStaleForRead({ enabled: true, lastRead: { ok: true, message: 'ok', at: now - READ_STALE_MS - 1 } }, now)).toBe(true);
    expect(isSiteStaleForRead({ enabled: true, lastRead: { ok: true, message: 'ok', at: now - 60_000 } }, now)).toBe(false);
  });
});
