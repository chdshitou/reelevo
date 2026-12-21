import { afterEach, describe, expect, it, vi } from 'vitest';
import { getActiveTab } from './downloader-gateway';

afterEach(() => vi.unstubAllGlobals());

function stubChrome(currentWindowTabs: unknown[], allWindowsTabs: unknown[]): void {
  vi.stubGlobal('chrome', {
    runtime: { getURL: (path: string) => `chrome-extension://test/${path}` },
    tabs: {
      query: vi.fn(async (info: { currentWindow?: boolean }) => (info.currentWindow ? currentWindowTabs : allWindowsTabs)),
    },
  });
}

describe('getActiveTab', () => {
  it('当前窗口就是站点页面时直接使用', async () => {
    stubChrome([{ id: 7, url: 'https://pt.example.com/torrents.php' }], []);
    await expect(getActiveTab()).resolves.toEqual({
      tabId: 7,
      url: 'https://pt.example.com/torrents.php',
      host: 'pt.example.com',
    });
  });

  it('当前窗口是扩展自身页面时，回退到其它窗口里打开着的站点页面', async () => {
    stubChrome(
      [{ id: 1, url: 'chrome-extension://test/window.html' }],
      [
        { id: 2, url: 'https://pt.example.com/torrents.php' },
        { id: 1, url: 'chrome-extension://test/window.html' },
      ],
    );
    await expect(getActiveTab()).resolves.toMatchObject({ tabId: 2, host: 'pt.example.com' });
  });

  it('忽略非 HTTP(S) 页面', async () => {
    stubChrome([{ id: 3, url: 'chrome://extensions' }], [{ id: 4, url: 'file:///tmp/a.html' }]);
    await expect(getActiveTab()).resolves.toEqual({ tabId: null, url: null, host: null });
  });

  it('没有任何站点页面时返回空', async () => {
    stubChrome([], []);
    await expect(getActiveTab()).resolves.toEqual({ tabId: null, url: null, host: null });
  });
});
