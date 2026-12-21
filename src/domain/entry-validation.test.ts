import { describe, expect, it } from 'vitest';
import { entryError, validEntry } from './evo-entry';

describe('API entry limits match Evo importer', () => {
  for (const [architecture, path, key] of [
    ['haidan', '/torrents.php', 'cat'],
    ['sunnypt', '/torrents', 'category'],
  ] as const) {
    it(`${architecture} rejects duplicate and oversized values`, () => {
      expect(validEntry(architecture, `${path}?${key}=1&${key}=2`)).toBe(false);
      expect(validEntry(architecture, `${path}?${key}=${'a'.repeat(1025)}`)).toBe(false);
      expect(validEntry(architecture, `${path}?${key}=${'a'.repeat(1024)}`)).toBe(true);
      expect(validEntry(architecture, path)).toBe(true);
    });
  }
});

describe('entryError messages', () => {
  it('names the current architecture so a mis-picked dropdown is actionable', () => {
    // 扫码添加落在资料页等页面时检测可能给出 unknown，用户手动选错架构就会看到这条，
    // 写出架构才能知道该改下拉框还是改入口
    expect(entryError('unit3d', '/browse.php')).toContain('unit3d');
    expect(entryError('nexusphp', '/browse.php')).toBeNull();
  });
});
