import { describe, expect, it } from 'vitest';
import {
  UPDATE_CHECK_INTERVAL_MS,
  compareSemver,
  isNewerVersion,
  parseGithubRelease,
  releaseRepoForPlatform,
  shouldAutoCheckUpdate,
} from './update-check';

describe('update-check', () => {
  it('compares semver strings with optional v prefix', () => {
    expect(compareSemver('v1.0.21', '1.0.20')).toBeGreaterThan(0);
    expect(compareSemver('1.0.20', 'v1.0.20')).toBe(0);
    expect(compareSemver('1.0.19', '1.0.20')).toBeLessThan(0);
    expect(isNewerVersion('v1.1.0', '1.0.20')).toBe(true);
    expect(isNewerVersion('1.0.20', '1.0.20')).toBe(false);
  });

  it('maps Safari and Chrome/Edge to their respective GitHub repos', () => {
    expect(releaseRepoForPlatform(true).repo).toBe('pocket-evo-safari');
    expect(releaseRepoForPlatform(false).repo).toBe('pocket-evo-chrome');
  });

  it('parses GitHub latest release payload and summarizes notes', () => {
    const info = parseGithubRelease({
      tag_name: 'v1.0.22',
      name: 'v1.0.22 影院升级',
      html_url: 'https://github.com/chdshitou/pocket-evo-safari/releases/tag/v1.0.22',
      published_at: '2026-12-12T10:00:00Z',
      body: '## 更新内容\n- 修复 GPW / HD-F 搜索\n- 优化搜索并发速度',
    }, 'https://github.com/chdshitou/pocket-evo-safari/releases/latest');

    expect(info).toEqual({
      version: '1.0.22',
      tagName: 'v1.0.22',
      name: 'v1.0.22 影院升级',
      notes: '更新内容  · 修复 GPW / HD-F 搜索  · 优化搜索并发速度',
      htmlUrl: 'https://github.com/chdshitou/pocket-evo-safari/releases/tag/v1.0.22',
      publishedAt: '2026-12-12T10:00:00Z',
    });
  });

  it('throttles automatic update checks to once per 24 hours', () => {
    const now = 1_800_000_000_000;
    expect(shouldAutoCheckUpdate(null, now)).toBe(true);
    expect(shouldAutoCheckUpdate(now - UPDATE_CHECK_INTERVAL_MS + 1000, now)).toBe(false);
    expect(shouldAutoCheckUpdate(now - UPDATE_CHECK_INTERVAL_MS, now)).toBe(true);
  });
});
