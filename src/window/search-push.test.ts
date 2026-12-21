import type { SearchHit } from '../domain/site-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DownloaderServer } from '../domain/downloaders';

const grab = vi.fn(async () => ({ base64: btoa('d4:infodee'), filename: 'test.torrent' }));
vi.mock('../browser/search-download-gateway', () => ({ grabSearchTorrent: grab }));
vi.mock('../browser/poster-gateway', () => ({ fetchPosterSrc: async () => null }));

const first: DownloaderServer = { id: 'one', name: 'QB1', kind: 'qbittorrent', url: 'http://localhost:8081', defaultDirectory: '/movies' };
const second: DownloaderServer = { ...first, id: 'two', name: 'QB2', url: 'http://localhost:8082' };
const hit = { siteId: 'site', siteName: 'PT', title: 'Test', link: 'https://pt.example/details.php?id=1',
  size: '1 GB', seeders: '1', leechers: '0', posterUrl: 'https://img.example/1.jpg', titleZh: '测试', genres: '剧情',
  overview: '简介', doubanRating: '8', casts: [{ name: '演员' }], imdbRating: '8', externalChecked: true, detailChecked: true };

async function boot(servers: DownloaderServer[], hits: SearchHit[] = [hit]): Promise<ReturnType<typeof vi.fn>> {
  const stored: Record<string, unknown> = {
    'pocketEvo.sites': JSON.stringify([{ id: 'site', name: 'PT', address: 'https://pt.example', architecture: 'nexusphp', cookie: '', enabled: true, pages: [], createdAt: 1 }]),
    'pocketEvo.downloaders': JSON.stringify(servers),
    'pocketEvo.lastSearch.v9': { keyword: 'Test', hits, errors: [] },
  };
  const fetcher = vi.fn(async () => ({ ok: true, status: 200, text: async () => 'Ok.', headers: new Headers() }));
  vi.stubGlobal('fetch', fetcher);
  vi.stubGlobal('chrome', {
    runtime: { getURL: (path: string) => `chrome-extension://test/${path}`, getManifest: () => ({ version: 'test' }) },
    storage: { local: { get: vi.fn(async (keys: string | string[]) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map((key) => [key, stored[key]]))), set: vi.fn(async () => {}), remove: vi.fn(async () => {}) } },
    tabs: { query: vi.fn(async () => []) },
    permissions: { contains: vi.fn(async () => false) },
  });
  await import('./main');
  await vi.waitFor(() => expect(document.querySelector('[data-search-download]')).toBeTruthy());
  return fetcher;
}

function click(selector: string): void { document.querySelector<HTMLButtonElement>(selector)!.click(); }
function change(selector: string, value: string): void {
  const select = document.querySelector<HTMLSelectElement>(selector)!;
  select.value = value;
  select.dispatchEvent(new Event('change'));
}

beforeEach(() => { vi.resetModules(); grab.mockClear(); location.hash = '#search'; document.body.innerHTML = '<main id="window-app"></main>'; });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('搜索一键推送交互', () => {
  it('多季合成一张卡，季按钮只筛选资源且评分保持第一季', async () => {
    const common = { ...hit, titleZh: '人生切割术', imdbId: 'tt11280740', tmdbUrl: 'https://www.themoviedb.org/tv/95396', mediaType: 'tv' as const, doubanVotes: '10000', seriesInfoChecked: true };
    await boot([], [
      { ...common, title: 'Severance S01 2022 1080p WEB-DL', doubanId: '11111', doubanRating: '9.1', year: '2022' },
      { ...common, title: 'Severance S02 2025 2160p WEB-DL', link: 'https://pt.example/details.php?id=2', doubanId: '22222', doubanRating: '8.6', year: '2025' },
    ]);
    expect(document.querySelectorAll('.media-card')).toHaveLength(1);
    expect(document.querySelectorAll('.ledger-row')).toHaveLength(2);
    expect(document.querySelector('.rating.douban .score')?.textContent).toBe('9.1');
    expect(document.querySelector('.media-season')).toBeNull();
    click('[data-resource-season="season:2"]');
    expect(document.querySelectorAll('.ledger-row')).toHaveLength(1);
    expect(document.querySelector('.ledger-title')?.textContent).toContain('S02');
    expect(document.querySelector('.rating.douban .score')?.textContent).toBe('9.1');
    click('[data-resource-season=""]');
    expect(document.querySelectorAll('.ledger-row')).toHaveLength(2);
  });
  it('画质筛选、免费筛选和排序控制在重绘后生效，重置恢复资源', async () => {
    await boot([], [
      { ...hit, resolution: '2160p', source: 'WEB-DL', seeders: '5', promotion: '免费' },
      { ...hit, link: 'https://pt.example/details.php?id=2', resolution: '1080p', source: 'WEB-DL', seeders: '20' },
    ]);
    expect(document.querySelectorAll('.ledger-row')).toHaveLength(2);
    click('[data-resource-resolution="2160p"]');
    expect(document.querySelectorAll('.ledger-row')).toHaveLength(1);
    click('[data-resource-toggle="free"]');
    expect(document.querySelectorAll('.ledger-row')).toHaveLength(1);
    click('[data-resource-reset]');
    expect(document.querySelectorAll('.ledger-row')).toHaveLength(2);
    click('[data-ledger-sort="seeders"]');
    expect(document.querySelector('[data-ledger-sort="seeders"]')?.getAttribute('aria-sort')).toBe('ascending');
    click('[data-resource-collapse]');
    expect(document.querySelector('.resource-group')?.hasAttribute('open')).toBe(false);
  });
  it('单下载器直接推送到默认目录，连点不重复发送', async () => {
    const fetcher = await boot([first]);
    click('[data-search-download]');
    click('[data-search-download]');
    await vi.waitFor(() => expect(document.body.textContent).toContain('已推送「Test」'));
    expect(grab).toHaveBeenCalledTimes(1);
    const add = fetcher.mock.calls.find((call) => String(call[0]).endsWith('/torrents/add'));
    expect(add?.[0]).toBe('http://localhost:8081/api/v2/torrents/add');
    expect((add?.[1] as RequestInit).body).toBeInstanceOf(FormData);
    expect(((add?.[1] as RequestInit).body as FormData).get('savepath')).toBe('/movies');
  });
  it('多个下载器无默认时等待选择，切换下载器清除之前的目录', async () => {
    const fetcher = await boot([first, { ...second, defaultDirectory: undefined, directories: [{ name: '剧集', path: '/tv' }, { name: '音乐', path: '/music' }] }]);
    click('[data-search-download]');
    expect(grab).not.toHaveBeenCalled();
    change('[data-search-push-server]', 'one');
    change('[data-search-push-server]', 'two');
    expect(document.querySelector<HTMLButtonElement>('[data-search-push-confirm]')?.disabled).toBe(true);
    change('[data-search-push-directory]', '/music');
    click('[data-search-push-confirm]');
    await vi.waitFor(() => expect(document.body.textContent).toContain('QB2 · /music'));
    const add = fetcher.mock.calls.find((call) => String(call[0]).endsWith('/torrents/add'));
    expect(add?.[0]).toBe('http://localhost:8082/api/v2/torrents/add');
    expect(((add?.[1] as RequestInit).body as FormData).get('savepath')).toBe('/music');
  });
  it('多个下载器指定默认后直接发送，抓取失败不提交下载器', async () => {
    const fetcher = await boot([first, { ...second, isDefault: true }]);
    grab.mockRejectedValueOnce(new Error('HTTP 403'));
    click('[data-search-download]');
    await vi.waitFor(() => expect(document.querySelector('[role="alert"]')?.textContent).toContain('HTTP 403'));
    expect(fetcher).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLSelectElement>('[data-search-push-server]')?.value).toBe('two');
  });
  it('取消选择不抓取种子', async () => {
    await boot([first, second]);
    click('[data-search-download]');
    expect(document.querySelector('[data-search-push-confirm]')?.textContent).toBe('下载');
    click('[data-search-push-cancel]');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(grab).not.toHaveBeenCalled();
  });
  it.each(['取消', 'Escape', '成功'])('%s 关闭弹窗保持内容与页面滚动位置，并归还 DL 焦点', async (mode) => {
    await boot([first, second]);
    const nativeFocus = HTMLElement.prototype.focus;
    const focus = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options) {
      if (!options?.preventScroll) document.querySelector<HTMLElement>('[data-content]')!.scrollTop = 9999;
      nativeFocus.call(this, options);
    });
    document.querySelector<HTMLElement>('[data-content]')!.scrollTop = 720;
    document.documentElement.scrollTop = 125;
    click('[data-search-download]');
    expect(document.querySelector('[data-content]')!.scrollTop).toBe(720);
    change('[data-search-push-server]', 'one');
    expect(document.activeElement?.hasAttribute('data-search-push-server')).toBe(true);
    expect(document.querySelector('[data-content]')!.scrollTop).toBe(720);
    if (mode === '取消') click('[data-search-push-cancel]');
    else if (mode === 'Escape') document.querySelector('.search-push-panel')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    else {
      click('[data-search-push-confirm]');
      await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    }
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.querySelector('[data-content]')!.scrollTop).toBe(720);
    expect(document.documentElement.scrollTop).toBe(125);
    expect(document.activeElement?.hasAttribute('data-search-download')).toBe(true);
    expect(focus.mock.calls.every(([options]) => options?.preventScroll)).toBe(true);
    document.documentElement.scrollTop = 0;
  });
  it('DL 使用下载器已保存的用户标签', async () => {
    const fetcher = await boot([{ ...first, category: '电影，PT' }]);
    click('[data-search-download]');
    await vi.waitFor(() => expect(document.body.textContent).toContain('已推送「Test」'));
    const add = fetcher.mock.calls.find((call) => String(call[0]).endsWith('/torrents/add'));
    const form = (add?.[1] as RequestInit).body as FormData;
    expect(form.get('tags')).toBe('电影,PT');
    expect(form.has('category')).toBe(false);
  });
  it('无下载器时引导配置，不请求站点', async () => {
    await boot([]);
    click('[data-search-download]');
    expect(document.body.textContent).toContain('请先添加下载器');
    expect(document.querySelector('.dl-host')).toBeTruthy();
    expect(grab).not.toHaveBeenCalled();
  });
  it('单下载器多个目录无默认时也必须选择目录', async () => {
    await boot([{ ...first, defaultDirectory: undefined, directories: [{ name: '电影', path: '/movies' }, { name: '剧集', path: '/tv' }] }]);
    click('[data-search-download]');
    expect(grab).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLButtonElement>('[data-search-push-confirm]')?.disabled).toBe(true);
    change('[data-search-push-directory]', '/tv');
    click('[data-search-push-confirm]');
    await vi.waitFor(() => expect(document.body.textContent).toContain('QB1 · /tv'));
  });
  it('默认设置唯一且持久化，可以取消默认', async () => {
    await boot([first, second]);
    click('[data-section="settings"]');
    click('[data-default-server="one"]');
    click('[data-default-server="two"]');
    const stored = (vi.mocked(chrome.storage.local.set).mock.calls.at(-1)?.[0] as Record<string, unknown>)?.['pocketEvo.downloaders'];
    const servers = JSON.parse(String(stored)) as DownloaderServer[];
    expect(servers.filter((server) => server.isDefault).map((server) => server.id)).toEqual(['two']);
    click('[data-default-server="two"]');
    expect(document.querySelectorAll('[data-default-server][aria-pressed="true"]')).toHaveLength(0);
  });
});
