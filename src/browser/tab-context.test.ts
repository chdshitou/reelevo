import { afterEach, describe, expect, it, vi } from 'vitest';
import { contextForTab, listSiteTabs } from './tab-context';

afterEach(() => vi.unstubAllGlobals());

function stub(origins: string[], hostPermissions?: string[]): void {
  vi.stubGlobal('chrome', {
    tabs: { query: vi.fn(async () => []) },
    permissions: { getAll: vi.fn(async () => ({ permissions: [], origins })) },
    runtime: { getManifest: () => ({ name: 'x', version: '1.0.0', ...(hostPermissions ? { host_permissions: hostPermissions } : {}) }) },
  });
}

const tab = (url: string) => ({ id: 3, url }) as chrome.tabs.Tab;

describe('contextForTab', () => {
  it('accepts a runtime grant matching the tab origin', async () => {
    stub(['https://hdchina.club/*']);
    await expect(contextForTab(tab('https://hdchina.club/torrents.php'))).resolves.toMatchObject({
      tabId: 3,
      origin: 'https://hdchina.club',
      hasPermission: true,
    });
  });

  it('accepts a wildcard runtime grant', async () => {
    stub(['https://*/*']);
    await expect(contextForTab(tab('https://hdchina.club/torrents.php'))).resolves.toMatchObject({ hasPermission: true });
  });

  // Safari 的 permissions.getAll() 不返回 manifest 声明的 host_permissions，
  // 只查 getAll 会把已授权站点误判为未授权，进而触发被浏览器拒绝的动态授权。
  it('falls back to manifest host_permissions when getAll() omits them (Safari)', async () => {
    stub([], ['http://*/*', 'https://*/*']);
    await expect(contextForTab(tab('https://hdchina.club/torrents.php'))).resolves.toMatchObject({ hasPermission: true });
  });

  it('still denies when neither runtime nor manifest grants the origin', async () => {
    stub([]);
    await expect(contextForTab(tab('https://hdchina.club/torrents.php'))).resolves.toMatchObject({ hasPermission: false });
  });

  it('rejects a tab without id or url', async () => {
    stub(['<all_urls>']);
    await expect(contextForTab({ url: 'https://hdchina.club/' } as chrome.tabs.Tab)).rejects.toThrow('该标签页不可读取');
  });
});

describe('listSiteTabs', () => {
  it('keeps http(s) tabs and drops extension pages', async () => {
    vi.stubGlobal('chrome', {
      tabs: {
        query: vi.fn(async () => [
          { id: 1, url: 'https://hdchina.club/torrents.php', title: 'HDChina' },
          { id: 2, url: 'chrome://extensions', title: 'ext' },
          { id: 3, url: 'chrome-extension://test/src/window/index.html', title: 'self' },
          { id: 4, url: 'https://pterclub.com/', title: '' },
        ]),
      },
      runtime: { getURL: (path: string) => `chrome-extension://test/${path}` },
    });
    await expect(listSiteTabs()).resolves.toEqual([
      { tabId: 1, url: 'https://hdchina.club/torrents.php', title: 'HDChina', host: 'hdchina.club' },
      { tabId: 4, url: 'https://pterclub.com/', title: '', host: 'pterclub.com' },
    ]);
  });

  it('放行目录外但已按站适配的站点（inTheShadow），未适配站仍拦截', async () => {
    vi.stubGlobal('chrome', {
      tabs: {
        query: vi.fn(async () => [
          { id: 1, url: 'https://shadowthein.net/browse.php', title: 'inTheShadow' },
          { id: 2, url: 'https://www.shadowthein.net/', title: 'inTheShadow' },
          { id: 3, url: 'https:// totally-unrelated.example/', title: 'x' },
          { id: 4, url: 'https://unknown-tracker.io/torrents.php', title: 'y' },
        ]),
      },
      runtime: { getURL: (path: string) => `chrome-extension://test/${path}` },
    });
    const tabs = await listSiteTabs();
    expect(tabs.map((tab) => tab.host)).toEqual(['shadowthein.net', 'www.shadowthein.net']);
  });
});
