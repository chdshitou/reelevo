import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoredSite } from '../domain/site-store';

function site(overrides: Partial<StoredSite> = {}): StoredSite {
  return {
    id: 'site_1',
    name: '葡萄',
    address: 'https://pt.example.com',
    architecture: 'nexusphp',
    cookie: 'c',
    passkey: null,
    webToken: null,
    webDeviceId: null,
    webVisitorId: null,
    token: null,
    userAgent: null,
    tags: [],
    downloadTags: null,
    pages: [],
    enabled: true,
    createdAt: 1,
    ...overrides,
  };
}

const siteTabs = [{ id: 3, url: 'https://pt.sjtu.edu.cn/torrents.php', title: '葡萄' }];

const LOGGED_IN_HTML = `<html><body><div>上传 <a>1.20 TB</a> 下载 <a>3.40 GB</a> 分享率 0.35 等级 PU <a href="userdetails.php?id=999">me</a></div></body></html>`;

function stubChrome(stored: Record<string, unknown> = {}): void {
  vi.stubGlobal('chrome', {
    runtime: {
      getURL: (path: string) => `chrome-extension://test/${path}`,
      getManifest: () => ({ name: 'Pocket Evo 站点导入插件', version: '1.5.0' }),
    },
    storage: {
      local: {
        get: vi.fn(async (keys: string | string[]) => {
          const list = Array.isArray(keys) ? keys : [keys];
          const out: Record<string, unknown> = {};
          for (const key of list) out[key] = stored[key];
          return out;
        }),
        set: vi.fn(async () => {}),
        remove: vi.fn(async () => {}),
      },
      session: { get: vi.fn(async () => ({})), set: vi.fn(async () => {}), remove: vi.fn(async () => {}) },
    },
    tabs: {
      query: vi.fn(async () => siteTabs),
      create: vi.fn(async () => ({})),
    },
    permissions: {
      contains: vi.fn(async () => false),
      request: vi.fn(async () => false),
      getAll: vi.fn(async () => ({ permissions: [], origins: ['<all_urls>'] })),
    },
    scripting: { executeScript: vi.fn(async () => [{ result: '<html><body></body></html>' }]) },
    windows: { create: vi.fn(async () => ({})) },
  });
}

beforeEach(() => {
  location.hash = '';
  document.body.innerHTML = '<main id="window-app"></main>';
  vi.resetModules();
});

describe('独立窗口驱动冒烟', () => {
  it('恢复零结果搜索缓存时显示无匹配，不再回到初始说明', async () => {
    location.hash = '#search';
    stubChrome({ 'pocketEvo.lastSearch.v9': { keyword: 'The Odyssey', hits: [], errors: [] } });
    await import('./main');
    await vi.waitFor(() => expect(document.body.textContent).toContain('未找到与「The Odyssey」匹配的资源'));
    expect(document.body.textContent).not.toContain('输入关键词后点「搜索」');
  });
  it.each(['#downloader', '#settings/downloader'])('兼容下载器入口 %s', async (hash) => {
    location.hash = hash;
    stubChrome();
    await import('./main');
    await vi.waitFor(() => {
      expect(document.querySelector('.win-shell')?.classList.contains('loading')).toBe(false);
    });
    expect(document.querySelector('[data-section="settings"][aria-current="true"]')).toBeTruthy();
    expect(document.querySelector('[data-settings-tab="downloader"][aria-current="true"]')).toBeTruthy();
    expect(document.querySelector('.dl-host')).toBeTruthy();
  });

  it('系统设置保存 TMDB Key，搜索页不再显示配置输入', async () => {
    location.hash = '#settings/tmdb';
    stubChrome();
    await import('./main');
    await vi.waitFor(() => { expect(document.querySelector('[data-tmdb-key]')).toBeTruthy(); });
    const input = document.querySelector<HTMLInputElement>('[data-tmdb-key]')!;
    input.value = ' test-key ';
    document.querySelector<HTMLButtonElement>('[data-action="tmdb-key-save"]')!.click();
    await vi.waitFor(() => {
      expect(chrome.storage.local.set).toHaveBeenCalledWith({ 'pocketEvo.tmdbKey': 'test-key' });
      expect(document.querySelector('[data-tmdb-key]')).toBeTruthy();
      expect(document.body.textContent).toContain('已开启');
    });
    document.querySelector<HTMLButtonElement>('[data-section="search"]')!.click();
    expect(document.querySelector('[data-tmdb-key]')).toBeNull();
  });

  it('搜索后自动水合影片信息：豆瓣兜底中文片名/类别/简介，滚动位置保留', async () => {
    const hit = {
      siteId: 'site_1', siteName: 'PTP', link: 'https://pt.example.com/torrents.php?id=1',
      title: "Something's Gotta Give 2003 1080p BluRay DTS x264-GROUP", seeders: '12',
    };
    location.hash = '#search';
    stubChrome({ 'pocketEvo.tmdbKey': 'key', 'pocketEvo.lastSearch.v9': { keyword: 'Something', hits: [hit], errors: [] } });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('详情页不可达'); }));
    (chrome.runtime as unknown as { sendMessage: unknown }).sendMessage = vi.fn(async (message: { type: string; kind?: string }) => {
      if (message.type === 'pocket-evo-douban' && message.kind === 'suggest') {
        return { ok: true, results: [{ id: '1292222', sub_title: '爱是妥协', title: "Something's Gotta Give", year: '2003', type: 'movie' }] };
      }
      if (message.type === 'pocket-evo-douban' && message.kind === 'api') {
        return { ok: true, entry: { id: '1292222', title: '爱是妥协', year: '2003', rating: { average: 6.6, votes: 14177 }, genres: ['剧情', '喜剧', '爱情'], summary: '一位年长的制片人与年轻女歌手之间的爱情故事。' } };
      }
      return { ok: false };
    });
    await import('./main');
    await vi.waitFor(() => { expect(document.querySelector('.result-card')).toBeTruthy(); });
    document.querySelector<HTMLElement>('[data-content]')!.scrollTop = 850;
    // 海报改走 TMDB 优先，水合会多打一次 TMDB（失败重试一次），放宽等待
    await vi.waitFor(() => {
      expect(document.querySelector('.media-title')?.textContent).toContain('爱是妥协');
      expect(document.querySelector('.media-year')?.textContent).toContain('2003');
    }, { timeout: 8000 });
    expect(document.body.textContent).toContain('剧情');
    expect(document.body.textContent).toContain('爱情故事');
    expect(document.querySelector('[data-content]')!.scrollTop).toBe(850);
    // 水合结果写回缓存，重开窗口仍可见
    await vi.waitFor(() => {
      expect(chrome.storage.local.set).toHaveBeenCalledWith(expect.objectContaining({ 'pocketEvo.lastSearch.v9': expect.anything() }));
    });
  });

  it('影片信息分批水合：未补齐显示「继续读取」，补齐后消失', async () => {
    const hit = { siteId: 'site_1', siteName: '葡萄', title: 'Movie.2020.1080p.WEB-DL', link: 'https://pt.example.com/details.php?id=1' };
    location.hash = '#search';
    stubChrome({
      'pocketEvo.sites': JSON.stringify([site()]),
      'pocketEvo.lastSearch.v9': { keyword: 'Movie', hits: [hit], errors: [] },
    });
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => '<html><body><div id="kdescr">◎译　　名　某电影<br />◎年　　代　2020<br />◎类　　别　剧情<br />◎简　　介<br />一部测试电影。</div></body></html>' })));
    (chrome.runtime as unknown as { sendMessage: unknown }).sendMessage = vi.fn(async () => ({ ok: false }));
    await import('./main');
    await vi.waitFor(() => { expect(document.querySelector('[data-action="hydrate-more"]')).toBeTruthy(); });
    expect(document.body.textContent).toContain('还有 1 个资源未读取影片信息');
    await vi.waitFor(() => {
      expect(document.querySelector('.media-title')?.textContent).toContain('某电影');
      expect(document.querySelector('.media-year')?.textContent).toContain('2020');
    }, { timeout: 6000 });
    await vi.waitFor(() => { expect(document.querySelector('[data-action="hydrate-more"]')).toBeNull(); }, { timeout: 6000 });
    expect(document.body.textContent).toContain('一部测试电影');
  });

  it('有上次搜索缓存且未指定 section：重开窗口直接落在搜索页', async () => {
    const hit = { siteId: 'site_1', siteName: '葡萄', title: 'Movie.2020.1080p.WEB-DL', link: 'https://pt.example.com/details.php?id=1' };
    location.hash = '';
    stubChrome({
      'pocketEvo.sites': JSON.stringify([site()]),
      'pocketEvo.lastSearch.v9': { keyword: 'Movie', hits: [hit], errors: [] },
    });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('详情页不可达'); }));
    (chrome.runtime as unknown as { sendMessage: unknown }).sendMessage = vi.fn(async () => ({ ok: false }));
    await import('./main');
    await vi.waitFor(() => { expect(document.querySelector('.result-card')).toBeTruthy(); });
    expect(document.body.textContent).toContain('Movie.2020.1080p.WEB-DL');
  });

  it('主站点详情页没有 IMDb 时，回退同组其它站的详情页补评分', { timeout: 15000 }, async () => {
    // ACM（Unit3D）详情页不带 IMDb 评分表，AR（Gazelle）把评分写在 NFO 里：
    // 主记录取不到 IMDb 时应再找同组其它站的详情页，而不是整组都没有评分
    const hits = [
      { siteId: 'site_1', siteName: 'ACM', link: 'https://acm.example.com/torrents/1', title: 'Raise the Red Lantern 1991 1080p WEB-DL', seeders: '20' },
      { siteId: 'site_2', siteName: 'AR', link: 'https://ar.example.com/torrents.php?id=2&torrentid=3', title: 'Raise the Red Lantern 1991 1080p BluRay', seeders: '5' },
    ];
    location.hash = '#search';
    stubChrome({
      'pocketEvo.sites': JSON.stringify([
        site({ id: 'site_1', name: 'ACM', address: 'https://acm.example.com' }),
        site({ id: 'site_2', name: 'AR', address: 'https://ar.example.com' }),
      ]),
      'pocketEvo.lastSearch.v9': { keyword: 'Raise the Red Lantern', hits, errors: [] },
    });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const html = url.includes('acm.example.com')
        ? '<html><body><h1>Raise the Red Lantern</h1></body></html>'
        : '<html><body><div class="forum_post"><pre>Title: Raise the Red Lantern\nRating.....: 8.5/10 from 12345 users\nURL: https://www.imdb.com/title/tt0102889</pre></div></body></html>';
      return { ok: true, status: 200, text: async () => html, headers: { get: () => null } };
    }));
    (chrome.runtime as unknown as { sendMessage: unknown }).sendMessage = vi.fn(async () => ({ ok: false }));
    await import('./main');
    await vi.waitFor(() => { expect(document.querySelector('.result-card')).toBeTruthy(); });
    await vi.waitFor(() => {
      expect(document.querySelector('.tag.rating.imdb')?.textContent).toContain('8.5');
    }, { timeout: 10000 });
    // IMDb 编号同样补上，评分徽标可跳转 IMDb 影片页
    expect(document.querySelector('.tag.rating.imdb')?.getAttribute('href')).toContain('tt0102889');
  });

  it('重开窗口带缓存结果：影片信息不被二次水合清空（IMDb 评分只在详情页有）', async () => {
    // 已水合完整的缓存结果：海报/中文片名/类别/简介/豆瓣评分/IMDb 评分都在
    const hit = {
      siteId: 'site_1', siteName: '葡萄', title: 'Heart of the Beast 2025 1080p WEB-DL', link: 'https://pt.example.com/details.php?id=1',
      size: '9.31 GiB', seeders: '12', leechers: '3',
      posterUrl: 'https://poster/x.jpg', titleZh: '野兽之心', year: '2025', mediaType: 'movie',
      genres: '剧情/惊悚', overview: '一位父亲深入荒野。', genresSource: 'douban', overviewSource: 'douban',
      doubanId: '37236410', doubanRating: '6.8', imdbId: 'tt1234567', imdbRating: '6.2', imdbVotes: '1,204',
      detailChecked: true, imdbChecked: true,
      externalRatings: {
        rt: { critics: 92, audience: 95, url: 'https://www.rottentomatoes.com/m/x' },
        mtc: { critic: 79, user: 8.4, url: 'https://www.metacritic.com/movie/x/' },
        lbx: { rating: 4.1, url: 'https://letterboxd.com/film/x/' },
      },
      externalChecked: true,
    };
    location.hash = '#search';
    stubChrome({
      'pocketEvo.sites': JSON.stringify([site()]),
      'pocketEvo.lastSearch.v9': { keyword: 'Heart', hits: [hit], errors: [] },
    });
    // 详情页与外部接口全部不可达：旧实现会拿一份空 info 覆盖掉缓存里的影片信息
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('详情页不可达'); }));
    (chrome.runtime as unknown as { sendMessage: unknown }).sendMessage = vi.fn(async () => ({ ok: false }));
    await import('./main');
    await vi.waitFor(() => { expect(document.querySelector('.result-card')).toBeTruthy(); });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(document.querySelector('.media-title')?.textContent).toContain('野兽之心');
    expect(document.querySelector('.media-overview')?.textContent).toContain('一位父亲深入荒野');
    expect(document.body.textContent).toContain('剧情');
    // IMDb 评分仍在，且整块可点跳 IMDb 影片页
    const imdb = document.querySelector('.tag.rating.imdb');
    expect(imdb?.textContent).toContain('6.2');
    expect(imdb?.getAttribute('href')).toBe('https://www.imdb.com/title/tt1234567/');
    // 外部影评站评分同样不被二次水合清掉，标签跳对应影片页
    expect(document.querySelector('.tag.rating.rt')?.textContent).toContain('92%');
    expect(document.querySelector('.tag.rating.rt')?.getAttribute('href')).toBe('https://www.rottentomatoes.com/m/x');
    expect(document.querySelector('.tag.rating.mtc')?.textContent).toContain('79');
    expect(document.querySelector('.tag.rating.mtc .src.mtc')?.className).not.toContain('low');
    expect(document.querySelector('.tag.rating.lbx')?.textContent).toContain('4.1');
    expect(document.querySelector('.tag.rating.lbx')?.getAttribute('href')).toBe('https://letterboxd.com/film/x/');
  });

  it('IMDb 编号检索：先用 TMDB /find 换成「片名 年份」再下发各站', async () => {
    location.hash = '#search';
    stubChrome({
      'pocketEvo.sites': JSON.stringify([site()]),
      'pocketEvo.tmdbKey': 'tmdb-key',
    });
    const requested: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      requested.push(String(url));
      if (String(url).includes('torrents.php')) {
        return {
          ok: true, status: 200, headers: { get: () => null },
          text: async () => '<a href="details.php?id=1">Band of Brothers 2001 1080p WEB-DL</a>',
        };
      }
      return { ok: false, status: 404, headers: { get: () => null }, text: async () => '' };
    }));
    (chrome.runtime as unknown as { sendMessage: unknown }).sendMessage = vi.fn(async (message: { type: string; externalId?: string }) => {
      if (message.type === 'pocket-evo-tmdb' && message.externalId) {
        return { ok: true, payload: { movie_results: [{ id: 1, title: 'Band of Brothers', release_date: '2001-09-09' }] } };
      }
      return { ok: false };
    });
    await import('./main');
    await vi.waitFor(() => { expect(document.querySelector('[data-search-keyword]')).toBeTruthy(); });
    const input = document.querySelector<HTMLInputElement>('[data-search-keyword]')!;
    input.value = 'tt0108778';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector<HTMLButtonElement>('[data-action="search"]')!.click();
    // 站点收到的是 TMDB 解析出的「片名 年份」，tt 编号本身不下发
    await vi.waitFor(() => {
      expect(requested.some((url) => url.includes('torrents.php') && url.includes('Band') && url.includes('2001'))).toBe(true);
    }, { timeout: 8000 });
    expect(requested.some((url) => url.includes('tt0108778'))).toBe(false);
    await vi.waitFor(() => { expect(document.body.textContent).toContain('Band of Brothers 2001'); });
    // 本地复核仍保留 tt 冲突排除，结果按标题词过滤后正常渲染
    expect(document.querySelector('.result-card')).toBeTruthy();
  });

  it('刷新 / 重开窗口后保持上次勾选的搜索站点', async () => {
    const sites = [
      site({ id: 'a', name: '甲', address: 'https://a.example' }),
      site({ id: 'b', name: '乙', address: 'https://b.example' }),
      site({ id: 'c', name: '丙', address: 'https://c.example' }),
    ];
    location.hash = '#search';
    // 上次只勾了「甲」：重开窗口不该 silent 变回全选
    stubChrome({ 'pocketEvo.sites': JSON.stringify(sites), 'pocketEvo.searchSiteIds': ['a'] });
    (chrome.runtime as unknown as { sendMessage: unknown }).sendMessage = vi.fn(async () => ({ ok: false }));
    await import('./main');
    await vi.waitFor(() => { expect(document.querySelector('[data-search-keyword]')).toBeTruthy(); });
    document.querySelector<HTMLElement>('[data-action="toggle-search-sites"]')!.click();
    expect(document.querySelector<HTMLInputElement>('[data-search-site="a"]')!.checked).toBe(true);
    expect(document.querySelector<HTMLInputElement>('[data-search-site="b"]')!.checked).toBe(false);
    // 勾上「乙」立刻写回存储；顺序按站点库，不按点击顺序
    document.querySelector<HTMLInputElement>('[data-search-site="b"]')!.click();
    await vi.waitFor(() => {
      expect(chrome.storage.local.set).toHaveBeenCalledWith({ 'pocketEvo.searchSiteIds': ['a', 'b'] });
    });
    // 全选时归一成 null（等价于「全部启用站点」，站点增删时自动跟随）
    document.querySelector<HTMLElement>('[data-action="search-sites-all"]')!.click();
    await vi.waitFor(() => {
      expect(chrome.storage.local.set).toHaveBeenCalledWith({ 'pocketEvo.searchSiteIds': null });
    });
  });

  it('停用的站点不会留在搜索站点勾选里', async () => {
    const sites = [
      site({ id: 'a', name: '甲', address: 'https://a.example' }),
      site({ id: 'b', name: '乙', address: 'https://b.example' }),
      site({ id: 'c', name: '丙', address: 'https://c.example' }),
    ];
    location.hash = '#search';
    stubChrome({ 'pocketEvo.sites': JSON.stringify(sites), 'pocketEvo.searchSiteIds': ['a', 'b'] });
    (chrome.runtime as unknown as { sendMessage: unknown }).sendMessage = vi.fn(async () => ({ ok: false }));
    await import('./main');
    await vi.waitFor(() => { expect(document.querySelector('[data-search-keyword]')).toBeTruthy(); });
    // 停用「乙」：从勾选集合里摘掉，免得「搜索 N 站」的数字含已停用站
    document.querySelector<HTMLElement>('[data-section="sites"]')!.click();
    document.querySelector<HTMLInputElement>('[data-toggle-site="b"]')!.click();
    await vi.waitFor(() => {
      expect(chrome.storage.local.set).toHaveBeenCalledWith({ 'pocketEvo.searchSiteIds': ['a'] });
    });
  });

  it.each([
    { title: '野兽之心', original: 'Heart of the Beast', language: '英语', english: 'Heart of the Beast', term: 'Heart of the Beast', all: false },
    { title: '流浪地球', original: '流浪地球', language: '汉语普通话', english: 'The Wandering Earth', term: 'The Wandering Earth', all: false },
    { title: '怪物', original: '怪物', language: '日语', english: 'Monster', term: '怪物', all: false },
    { title: '人生切割术 第二季', original: 'Severance Season 2', language: '英语', english: 'Severance Season 2', term: 'Severance', all: true },
  ])('精准匹配 $title 按语言选择 $term，来源标识仅打开信息页', async ({ title, original, language, english, term, all }) => {
    location.hash = '#search';
    stubChrome({ 'pocketEvo.sites': JSON.stringify([site({ id: 'a', name: '甲', address: 'https://a.example' })]) });
    const requested: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      requested.push(String(url));
      return { ok: true, status: 200, headers: { get: () => null }, text: async () => '<a href="details.php?id=1">野兽之心 2026 1080p</a>' };
    }));
    (chrome.runtime as unknown as { sendMessage: unknown }).sendMessage = vi.fn(async (message: { type: string; kind?: string }) => {
      if (message.type === 'pocket-evo-douban' && message.kind === 'suggest') {
        return { ok: true, results: [
          { id: '1', sub_title: title, title: original, year: '2026', img: 'https://img2.doubanio.com/view/photo/s_ratio_poster/public/p1.jpg' },
          { id: '2', sub_title: '另一部', title: 'Another Film', year: '1999' },
        ] };
      }
      if (message.type === 'pocket-evo-douban' && message.kind === 'api') return { ok: true, entry: { id: '1', title, original_title: original, languages: [language], aka: [english], year: '2026' } };
      return { ok: false };
    });
    await import('./main');
    await vi.waitFor(() => { expect(document.querySelector('[data-search-keyword]')).toBeTruthy(); });
    const input = document.querySelector<HTMLInputElement>('[data-search-keyword]')!;
    input.value = '野兽';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    // 第一阶段：关键词 → 豆瓣候选列表
    document.querySelector<HTMLElement>('[data-action="search-media"]')!.click();
    await vi.waitFor(() => { expect(document.querySelector('[data-action="pick-media-candidate"]')).toBeTruthy(); });
    expect(document.body.textContent).toContain(title);
    document.querySelector<HTMLAnchorElement>('.media-source-badge')!.click();
    expect(chrome.tabs.create).toHaveBeenCalledWith({ url: 'https://movie.douban.com/subject/1/' });
    expect(requested.some((url) => url.includes('a.example/torrents.php'))).toBe(false);
    if (all) {
      const scope = document.querySelector<HTMLSelectElement>('[data-media-search-scope]')!;
      scope.value = 'all'; scope.dispatchEvent(new Event('change'));
    }
    document.querySelectorAll<HTMLButtonElement>('[data-action="pick-media-candidate"]')[0]!.click();
    await vi.waitFor(() => { expect(requested.some((url) => url.includes('a.example/torrents.php'))).toBe(true); }, { timeout: 8000 });
    expect(requested.map(decodeURIComponent).some((url) => url.includes(all ? term : `${term} 2026`))).toBe(true);
    // 关键词框换成精确检索词，候选面板收起，原关键词搜索按钮仍在
    expect(document.querySelector<HTMLInputElement>('[data-search-keyword]')!.value).toBe(all ? term : `${term} 2026`);
    expect(document.querySelector('[data-action="pick-media-candidate"]')).toBeNull();
    expect(document.querySelector('[data-action="search"]')).toBeTruthy();
  });

  it('豆瓣无候选时，TMDB 保留来源与语言，华语剧集按英文片名搜索', async () => {
    location.hash = '#search';
    stubChrome({ 'pocketEvo.sites': JSON.stringify([site({ address: 'https://a.example' })]), 'pocketEvo.tmdbKey': 'test-key' });
    const requested: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      requested.push(String(url));
      return { ok: true, status: 200, headers: { get: () => null }, text: async () => '<p>没有种子</p>' };
    }));
    (chrome.runtime as unknown as { sendMessage: unknown }).sendMessage = vi.fn(async (message: { type: string; kind?: string; tmdbId?: string }) => {
      if (message.type === 'pocket-evo-douban') return { ok: true, results: [] };
      if (message.type === 'pocket-evo-tmdb' && message.tmdbId) return { ok: true, payload: { original_language: 'zh', translations: { translations: [{ iso_639_1: 'en', data: { name: 'Chinese Series' } }] } } };
      if (message.type === 'pocket-evo-tmdb') return { ok: true, results: [{ id: 456, media_type: 'tv', name: '华语剧集', original_name: '华语剧集', original_language: 'zh', first_air_date: '2026-01-01' }] };
      return { ok: false };
    });
    await import('./main');
    await vi.waitFor(() => expect(document.querySelector('[data-search-keyword]')).toBeTruthy());
    const input = document.querySelector<HTMLInputElement>('[data-search-keyword]')!;
    input.value = '华语剧集';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector<HTMLElement>('[data-action="search-media"]')!.click();
    await vi.waitFor(() => expect(document.querySelector('.media-source-badge.tmdb')).toBeTruthy());
    expect(document.querySelector('.media-source-badge.tmdb')?.getAttribute('href')).toBe('https://www.themoviedb.org/tv/456');
    document.querySelector<HTMLButtonElement>('[data-action="pick-media-candidate"]')!.click();
    await vi.waitFor(() => expect(requested.map(decodeURIComponent).some((url) => url.includes('search=Chinese Series 2026'))).toBe(true));
    expect(document.querySelector<HTMLInputElement>('[data-search-keyword]')!.value).toBe('Chinese Series 2026');
  });

  it('豆瓣候选仅有英文译名时，用 TMDB 原片名补齐非华语检索，不把英文译名当原名', async () => {
    location.hash = '#search';
    stubChrome({
      'pocketEvo.sites': JSON.stringify([site({ address: 'https://a.example' })]),
      'pocketEvo.tmdbKey': 'test-key',
      'pocketEvo.tmdb.v5': { entries: { 't:中文译名|2026': { at: Date.now(), info: { title: '中文译名', originalTitle: '原題', englishTitle: 'English Translation', originalLanguage: 'ja', year: 2026, tmdbUrl: 'https://www.themoviedb.org/movie/456', genres: '', overview: '', mediaType: 'movie', posterUrl: null, backdropUrl: null } } } },
    });
    const requested: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      requested.push(String(url));
      return { ok: true, status: 200, headers: { get: () => null }, text: async () => '<p>没有种子</p>' };
    }));
    (chrome.runtime as unknown as { sendMessage: unknown }).sendMessage = vi.fn(async (message: { type: string; kind?: string }) => {
      if (message.type === 'pocket-evo-douban' && message.kind === 'suggest') return { ok: true, results: [{ id: '123', sub_title: '中文译名', title: 'English Translation', year: '2026' }] };
      if (message.type === 'pocket-evo-douban' && message.kind === 'api') return { ok: true, entry: { id: '123', title: '中文译名', year: '2026', languages: ['日语'] } };
      return { ok: false };
    });
    await import('./main');
    await vi.waitFor(() => expect(document.querySelector('[data-search-keyword]')).toBeTruthy());
    const input = document.querySelector<HTMLInputElement>('[data-search-keyword]')!;
    input.value = '中文译名';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector<HTMLElement>('[data-action="search-media"]')!.click();
    await vi.waitFor(() => expect(document.querySelector('.candidate-original')?.textContent).toBe('原題'));
    expect(document.querySelector('.media-source-badge')?.textContent).toBe('豆');
    document.querySelector<HTMLButtonElement>('[data-action="pick-media-candidate"]')!.click();
    await vi.waitFor(() => expect(requested.map(decodeURIComponent).some((url) => url.includes('search=原題 2026'))).toBe(true));
  });

  it('IMDb 编号检索无 TMDB Key：提示改用片名，仍按原关键字检索', async () => {
    location.hash = '#search';
    stubChrome({ 'pocketEvo.sites': JSON.stringify([site()]) });
    const requested: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      requested.push(String(url));
      return { ok: true, status: 200, headers: { get: () => null }, text: async () => '<a href="details.php?id=1">某资源</a>' };
    }));
    (chrome.runtime as unknown as { sendMessage: unknown }).sendMessage = vi.fn(async () => ({ ok: false }));
    await import('./main');
    await vi.waitFor(() => { expect(document.querySelector('[data-search-keyword]')).toBeTruthy(); });
    const input = document.querySelector<HTMLInputElement>('[data-search-keyword]')!;
    input.value = 'tt0108778';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector<HTMLButtonElement>('[data-action="search"]')!.click();
    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('未设置 TMDB API Key');
    }, { timeout: 8000 });
    // 解析失败不阻断检索：原关键字继续下发
    expect(requested.some((url) => url.includes('torrents.php') && url.includes('tt0108778'))).toBe(true);
  });

  it('搜索站点选择器排序偏好持久化：按名称排序后重开窗口保持', async () => {
    const sites = [
      site({ id: 'site_1', name: '站点B', address: 'https://pt.example.com' }),
      site({ id: 'site_2', name: '站点A', address: 'https://zzz.example.com' }),
    ];
    const openPicker = async (): Promise<void> => {
      await vi.waitFor(() => { expect(document.querySelector('[data-action="toggle-search-sites"]')).toBeTruthy(); });
      document.querySelector<HTMLElement>('[data-action="toggle-search-sites"]')!.click();
      await vi.waitFor(() => { expect(document.querySelector('select[data-search-site-sort]')).toBeTruthy(); });
    };
    location.hash = '#search';
    stubChrome({ 'pocketEvo.sites': JSON.stringify(sites) });
    (chrome.runtime as unknown as { sendMessage: unknown }).sendMessage = vi.fn(async () => ({ ok: false }));
    await import('./main');
    await openPicker();
    const select = document.querySelector<HTMLSelectElement>('select[data-search-site-sort]')!;
    select.value = 'name';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => {
      expect(chrome.storage.local.set).toHaveBeenCalledWith({ 'pocketEvo.searchSiteSort': { key: 'name', desc: false } });
    });
    // 重开窗口：读回偏好，选择器与列表顺序都仍是按名称
    document.body.innerHTML = '<main id="window-app"></main>';
    vi.resetModules();
    stubChrome({ 'pocketEvo.sites': JSON.stringify(sites), 'pocketEvo.searchSiteSort': { key: 'name', desc: false } });
    (chrome.runtime as unknown as { sendMessage: unknown }).sendMessage = vi.fn(async () => ({ ok: false }));
    await import('./main');
    await openPicker();
    expect(document.querySelector<HTMLSelectElement>('select[data-search-site-sort]')!.value).toBe('name');
    // 列表顺序也按名称排：站点A 在 站点B 前面（导入顺序本是 站点B 在前）
    const names = [...document.querySelectorAll('.search-site-option strong')].map((node) => node.textContent);
    expect(names).toEqual(['站点A', '站点B']);
  });

  it('启动后渲染窗口外壳、菜单与站点列表面板', async () => {
    stubChrome({ 'pocketEvo.sites': JSON.stringify([site()]) });
    await import('./main');
    await vi.waitFor(() => {
      expect(document.querySelector('.win-shell')).toBeTruthy();
    });
    const shell = document.querySelector('.win-shell');
    expect(shell?.classList.contains('loading')).toBe(false);
    expect(document.querySelector('[data-section="sites"]')).toBeTruthy();
    expect(document.querySelector('[data-section="settings"]')).toBeTruthy();
    expect(document.querySelector('[data-site-query]')).toBeTruthy();
    expect(document.querySelector('[data-site-card="site_1"]')).toBeTruthy();
  });

  it('聚合搜索站点选择器可展开、取消勾选与清空', async () => {
    location.hash = '#search';
    stubChrome({ 'pocketEvo.sites': JSON.stringify([site(), site({ id: 'site_2', name: '草莓' })]) });
    await import('./main');
    await vi.waitFor(() => { expect(document.querySelector('[data-action="toggle-search-sites"]')).toBeTruthy(); });
    document.querySelector<HTMLButtonElement>('[data-action="toggle-search-sites"]')!.click();
    await vi.waitFor(() => { expect(document.querySelector('[data-search-site="site_1"]')).toBeTruthy(); });
    const first = document.querySelector<HTMLInputElement>('[data-search-site="site_1"]')!;
    first.checked = false;
    first.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => { expect(document.body.textContent).toContain('1 / 2'); });
    document.querySelector<HTMLButtonElement>('[data-action="search-sites-none"]')!.click();
    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('搜索 0 站');
      expect(document.querySelector<HTMLButtonElement>('[data-action="search"]')!.disabled).toBe(true);
    });
  });

  it('搜索站点选择器支持查找定位与排序', async () => {
    location.hash = '#search';
    const sites = [
      site({ id: 'a', name: '葡萄', address: 'https://pt.example.com', createdAt: 300 }),
      site({ id: 'b', name: '草莓', address: 'https://mteam.example', createdAt: 100, meta: { aka: ['Zulu'], schema: 'mTorrent', buckets: [], dead: false, hosts: [] } }),
      site({ id: 'c', name: '芒果', address: 'https://cmct.example', createdAt: 200 }),
    ];
    stubChrome({ 'pocketEvo.sites': JSON.stringify(sites) });
    await import('./main');
    await vi.waitFor(() => { expect(document.querySelector('[data-action="toggle-search-sites"]')).toBeTruthy(); });
    document.querySelector<HTMLButtonElement>('[data-action="toggle-search-sites"]')!.click();
    await vi.waitFor(() => { expect(document.querySelectorAll('[data-search-site]')).toHaveLength(3); });

    // 查找：按简称（aka）也能定位
    const query = document.querySelector<HTMLInputElement>('[data-search-site-query]')!;
    query.value = 'zulu';
    query.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => {
      expect(document.querySelectorAll('[data-search-site]')).toHaveLength(1);
      expect(document.querySelector('[data-search-site="b"]')).toBeTruthy();
      expect(document.body.textContent).toContain('列表 1 / 3 个');
    });

    // 无匹配时给出提示，不渲染空网格
    query.value = '不存在的站';
    query.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => {
      expect(document.querySelectorAll('[data-search-site]')).toHaveLength(0);
      expect(document.body.textContent).toContain('没有匹配的站点');
    });

    // 清掉查找词，按名称排序（zh-CN 按拼音：草莓 < 芒果 < 葡萄）
    query.value = '';
    query.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => { expect(document.querySelectorAll('[data-search-site]')).toHaveLength(3); });
    const sort = document.querySelector<HTMLSelectElement>('[data-search-site-sort]')!;
    sort.value = 'name';
    sort.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => {
      expect([...document.querySelectorAll<HTMLElement>('[data-search-site]')].map((box) => box.dataset.searchSite)).toEqual(['b', 'c', 'a']);
    });
    document.querySelector<HTMLButtonElement>('[data-action="toggle-search-site-sort-dir"]')!.click();
    await vi.waitFor(() => {
      expect([...document.querySelectorAll<HTMLElement>('[data-search-site]')].map((box) => box.dataset.searchSite)).toEqual(['a', 'c', 'b']);
    });

    // 按添加时间排序：方向保持上一步的降序，300(a) > 200(c) > 100(b)
    sort.value = 'created';
    sort.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => {
      expect([...document.querySelectorAll<HTMLElement>('[data-search-site]')].map((box) => box.dataset.searchSite)).toEqual(['a', 'c', 'b']);
    });
  });

  it('选择器内全选/清空只作用于当前可见站点', async () => {
    location.hash = '#search';
    const sites = [
      site({ id: 'a', name: '葡萄', address: 'https://a.example' }),
      site({ id: 'b', name: '草莓', address: 'https://b.example' }),
    ];
    stubChrome({ 'pocketEvo.sites': JSON.stringify(sites) });
    await import('./main');
    await vi.waitFor(() => { expect(document.querySelector('[data-action="toggle-search-sites"]')).toBeTruthy(); });
    document.querySelector<HTMLButtonElement>('[data-action="toggle-search-sites"]')!.click();
    await vi.waitFor(() => { expect(document.querySelectorAll('[data-search-site]')).toHaveLength(2); });

    // 先全不选，再查找「草莓」后全选：只勾中可见的草莓，葡萄保持未选
    document.querySelector<HTMLButtonElement>('[data-action="search-sites-none"]')!.click();
    await vi.waitFor(() => { expect(document.body.textContent).toContain('搜索 0 站'); });
    const query = document.querySelector<HTMLInputElement>('[data-search-site-query]')!;
    query.value = '草莓';
    query.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => { expect(document.querySelectorAll('[data-search-site]')).toHaveLength(1); });
    document.querySelector<HTMLButtonElement>('[data-action="search-sites-all"]')!.click();
    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('1 / 2');
      expect(document.querySelector<HTMLInputElement>('[data-search-site="b"]')!.checked).toBe(true);
    });

    // 清掉查找词后葡萄仍未勾选，证明全选没有静默扩展到看不见的站点
    query.value = '';
    query.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLInputElement>('[data-search-site="a"]')!.checked).toBe(false);
      expect(document.querySelector<HTMLInputElement>('[data-search-site="b"]')!.checked).toBe(true);
    });
  });

  it('聚合搜索始终铺开跨站来源，并用多选下拉筛选', async () => {
    location.hash = '#search';
    const hits = [
      { siteId: 'site_1', siteName: '葡萄', title: 'Movie.2024.2160p.WEB-DL-Beauty', link: 'https://a.example/1', source: 'WEB-DL', group: 'Beauty', seeders: '20' },
      { siteId: 'site_2', siteName: '草莓', title: 'Movie 2024 2160p WEB DL Beauty', link: 'https://b.example/1', source: 'WEB-DL', group: 'Beauty', seeders: '1.2k' },
    ];
    stubChrome({ 'pocketEvo.lastSearch.v9': { keyword: 'Movie', hits, errors: [] } });
    await import('./main');
    await vi.waitFor(() => { expect(document.querySelectorAll('.result-card')).toHaveLength(1); });
    expect(document.body.textContent).toContain('2 条资源 · 2 个站点');

    // 资源流水默认展开，无需点击；两站资源按站点聚合成块
    await vi.waitFor(() => { expect(document.querySelectorAll('.ledger-row')).toHaveLength(2); });
    expect(document.querySelectorAll('.ledger-site-name')).toHaveLength(2);
    expect(document.querySelector('.result-ledger')?.textContent).toContain('葡萄');
    expect(document.querySelector('.result-ledger')?.textContent).toContain('草莓');
    // 「推荐」徽标与来源记录强调条都已取消：资源行不再有主次之分
    expect(document.querySelector('.ledger-row.primary')).toBeNull();
    expect(document.querySelector('.result-ledger')?.textContent).not.toContain('推荐');
    // 站点组头带 favicon 徽标，站名整块可点跳站点（默认按做种降序，草莓种子多排在前）
    const icons = [...document.querySelectorAll('.resource-tags .site-badge-img')].map((node) => node.getAttribute('src'));
    expect(icons).toEqual(['https://b.example/favicon.ico', 'https://a.example/favicon.ico']);
    const links = [...document.querySelectorAll('.ledger-site-link')].map((node) => node.getAttribute('href'));
    expect(links).toEqual(['https://b.example', 'https://a.example']);

    document.querySelector<HTMLButtonElement>('[data-action="toggle-filter-menu"][data-menu="source"]')!.click();
    await vi.waitFor(() => { expect(document.querySelector('[data-filter-chip="source"]')).toBeTruthy(); });
    document.querySelector<HTMLButtonElement>('[data-filter-chip="source"][data-value="WEB-DL"]')!.click();
    await vi.waitFor(() => {
      expect(document.querySelector('.filter-dropdown.open .filter-select strong')?.textContent).toBe('已选 1');
      expect(document.querySelector('[data-filter-chip="source"]')).toBeTruthy();
    });
    document.querySelector<HTMLButtonElement>('[data-filter-name="source"]')!.click();
    await vi.waitFor(() => {
      expect(document.querySelector('.filter-dropdown.open .filter-select strong')?.textContent).toBe('全部');
    });
  });

  it('查询概况条：有命中的站点可点选筛选，与「站点」多选联动', async () => {
    location.hash = '#search';
    stubChrome({
      'pocketEvo.sites': JSON.stringify([
        site({ id: 'site_1', name: '葡萄', address: 'https://a.example.com' }),
        site({ id: 'site_2', name: '草莓', address: 'https://b.example.com' }),
      ]),
    });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
      ok: true, status: 200, headers: { get: () => null },
      text: async () => `<a href="details.php?id=1">${String(url).includes('a.example.com') ? 'Movie' : 'Other'} 2024 1080p WEB-DL</a>`,
    })));
    (chrome.runtime as unknown as { sendMessage: unknown }).sendMessage = vi.fn(async () => ({ ok: false }));
    await import('./main');
    await vi.waitFor(() => { expect(document.querySelector('[data-search-keyword]')).toBeTruthy(); });
    const input = document.querySelector<HTMLInputElement>('[data-search-keyword]')!;
    input.value = '2024';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector<HTMLButtonElement>('[data-action="search"]')!.click();
    const pillFor = (name: string): HTMLButtonElement =>
      [...document.querySelectorAll<HTMLButtonElement>('.outcome-strip button.outcome')].find((pill) => pill.textContent?.includes(name))!;
    await vi.waitFor(() => {
      expect(document.querySelectorAll('.outcome-strip button.outcome.ok')).toHaveLength(2);
    }, { timeout: 10000 });
    expect(document.querySelectorAll('.result-card')).toHaveLength(2);

    // 点「葡萄」pill → 只看该站：筛选角标 +1、结果收窄到 1 张卡片、pill 选中态
    pillFor('葡萄').click();
    await vi.waitFor(() => {
      expect(document.querySelector('.filter-toggle em')?.textContent).toBe('1');
      expect(document.querySelectorAll('.result-card')).toHaveLength(1);
    });
    expect(pillFor('葡萄').getAttribute('aria-pressed')).toBe('true');
    // 与筛选栏「站点」多选同一份 state：展开下拉可见「已选 1」
    document.querySelector<HTMLButtonElement>('[data-action="toggle-filter-menu"][data-menu="siteIds"]')!.click();
    await vi.waitFor(() => {
      expect(document.querySelector('.filter-dropdown.open .filter-select strong')?.textContent).toBe('已选 1');
    });

    // 再点一次 pill 取消筛选：结果恢复、角标消失
    pillFor('葡萄').click();
    await vi.waitFor(() => {
      expect(document.querySelectorAll('.result-card')).toHaveLength(2);
      expect(document.querySelector('.filter-toggle em')).toBeNull();
    });
  });

  it('资源流水列头可切换排序，默认做种数降序', async () => {
    location.hash = '#search';
    const base = { siteName: 'CHDBits', resolution: '1080p', source: 'Blu-Ray', subtitle: '中英字幕', group: 'Parker' };
    const hits = [
      { ...base, siteId: 'site_1', title: 'Super.Troopers.3.2026.1080p', link: 'https://a.example/1', seeders: '10', size: '9.31 GiB' },
      { ...base, siteId: 'site_2', siteName: 'HDF', title: 'Super.Troopers.3.2026.2160p', link: 'https://b.example/1', seeders: '300', size: '18.62 GiB' },
    ];
    stubChrome({ 'pocketEvo.lastSearch.v9': { keyword: 'Super', hits, errors: [] } });
    await import('./main');
    await vi.waitFor(() => { expect(document.querySelectorAll('.ledger-row')).toHaveLength(2); });
    const siteOrder = (): string[] => [...document.querySelectorAll('.ledger-site-name')].map((el) => el.textContent ?? '');

    // 默认按做种数降序：做种最多的 HDF 排最前
    expect(siteOrder()).toEqual(['HDF', 'CHDBits']);
    expect(document.body.textContent).toContain('按做种数降序');
    expect(document.querySelector('[data-action="reset-ledger-sort"]')).toBeNull();

    // 点「体积」列切降序（HDF 18.62 GiB > CHDBits 9.31 GiB），再点一次切升序
    document.querySelector<HTMLButtonElement>('[data-ledger-sort="size"]')!.click();
    await vi.waitFor(() => { expect(document.body.textContent).toContain('按体积降序'); });
    expect(siteOrder()).toEqual(['HDF', 'CHDBits']);
    document.querySelector<HTMLButtonElement>('[data-ledger-sort="size"]')!.click();
    await vi.waitFor(() => { expect(document.body.textContent).toContain('按体积升序'); });
    expect(siteOrder()).toEqual(['CHDBits', 'HDF']);

    // 非默认排序给出「重置」，点回默认
    document.querySelector<HTMLButtonElement>('[data-resource-reset]')!.click();
    await vi.waitFor(() => { expect(document.body.textContent).toContain('按做种数降序'); });
    expect(siteOrder()).toEqual(['HDF', 'CHDBits']);
    expect(document.querySelector('[data-action="reset-ledger-sort"]')).toBeNull();
  });

  it('站点列表搜索与列头排序可交互', async () => {
    const sites = [
      site({ id: 'a', name: '葡萄', address: 'https://a.example', meta: { aka: ['Zulu'], schema: 'NexusPHP', buckets: [], dead: false, hosts: [] } }),
      site({ id: 'b', name: '草莓', address: 'https://b.example', meta: { aka: ['Alpha'], schema: 'NexusPHP', buckets: [], dead: false, hosts: [] } }),
    ];
    stubChrome({ 'pocketEvo.sites': JSON.stringify(sites) });
    await import('./main');
    await vi.waitFor(() => { expect(document.querySelectorAll('[data-site-card]')).toHaveLength(2); });

    const query = document.querySelector<HTMLInputElement>('[data-site-query]')!;
    query.value = 'alpha';
    query.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => {
      expect(document.querySelector('[data-site-card="a"]')).toBeNull();
      expect(document.querySelector('[data-site-card="b"]')).toBeTruthy();
    });

    const resetQuery = document.querySelector<HTMLInputElement>('[data-site-query]')!;
    resetQuery.value = '';
    resetQuery.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => { expect(document.querySelectorAll('[data-site-card]')).toHaveLength(2); });

    document.querySelector<HTMLButtonElement>('[data-site-sort="address"]')!.click();
    await vi.waitFor(() => {
      expect([...document.querySelectorAll<HTMLElement>('[data-site-card]')].map((row) => row.dataset.siteCard)).toEqual(['a', 'b']);
    });
    document.querySelector<HTMLButtonElement>('[data-site-sort="address"]')!.click();
    await vi.waitFor(() => {
      expect([...document.querySelectorAll<HTMLElement>('[data-site-card]')].map((row) => row.dataset.siteCard)).toEqual(['b', 'a']);
    });
  });

  it('空站点库时也能渲染外壳', async () => {
    stubChrome();
    await import('./main');
    await vi.waitFor(() => {
      expect(document.querySelector('.win-shell')).toBeTruthy();
    });
    expect(document.querySelector('.win-shell')?.classList.contains('loading')).toBe(false);
    expect(document.body.textContent).toContain('站点库为空');
  });

  it('chrome 桩不完整时不抛未捕获异常（各数据源独立容错）', async () => {
    vi.stubGlobal('chrome', {
      runtime: { getURL: (path: string) => `chrome-extension://test/${path}`, getManifest: () => ({ version: '1.5.0' }) },
      storage: { local: { get: vi.fn(async () => { throw new Error('storage 不可用'); }) } },
      tabs: { query: vi.fn(async () => { throw new Error('tabs 不可用'); }) },
    });
    await import('./main');
    await vi.waitFor(() => {
      expect(document.querySelector('.win-shell')).toBeTruthy();
    });
    expect(document.querySelector('.win-shell')?.classList.contains('loading')).toBe(false);
  });

  it('Safari UA 下浏览器历史方式被禁用，默认走全站探测且不申请权限', async () => {
    stubChrome();
    const spy = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
    );
    await import('./main');
    await vi.waitFor(() => {
      expect(document.querySelector('.win-shell')).toBeTruthy();
    });
    (document.querySelector('[data-sites-tab="import"]') as HTMLButtonElement).click();
    await vi.waitFor(() => {
      expect(document.querySelector('[data-import-method="browser"]')).toBeTruthy();
    });
    // 浏览器历史方式在 Safari 下禁用
    expect(document.querySelector<HTMLButtonElement>('[data-import-method="browser"]')?.disabled).toBe(true);
    // 默认落在全站探测，功能可用
    expect(document.querySelector('[data-action="run-probe"]')).toBeTruthy();
    expect(document.querySelector('[data-probe-query]')).toBeTruthy();
    expect(chrome.permissions.request).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  // Safari 的 permissions.request 只在用户手势的同步栈内有效：
  // 曾因 await contextForTab 之后才申请，报 "Invalid call to permissions.request()"。
  it('读取站点：manifest 已声明主机权限时不再动态申请（Safari 手势限制）', async () => {
    const request = vi.fn(async () => false);
    stubChrome();
    (chrome.permissions as { getAll: unknown }).getAll = vi.fn(async () => ({ permissions: [], origins: [] }));
    (chrome.permissions as { request: unknown }).request = request;
    (chrome.runtime as { getManifest: unknown }).getManifest = () => ({
      name: 'x', version: '1.5.1', host_permissions: ['http://*/*', 'https://*/*'],
    });
    location.hash = 'sites';
    await import('./main');
    await vi.waitFor(() => {
      expect(document.querySelector('.win-shell')?.classList.contains('loading')).toBe(false);
    });
    (document.querySelector('[data-sites-tab="draft"]') as HTMLButtonElement).click();
    await vi.waitFor(() => {
      expect(document.querySelector('[data-action="read-tab"]')).toBeTruthy();
    });
    (document.querySelector('[data-action="read-tab"]') as HTMLButtonElement).click();
    expect(request).not.toHaveBeenCalled();
  });

  it('读取站点：确需授权时同步发起申请，不打断用户手势', async () => {
    const request = vi.fn(async () => false);
    stubChrome();
    (chrome.permissions as { getAll: unknown }).getAll = vi.fn(async () => ({ permissions: [], origins: [] }));
    (chrome.permissions as { request: unknown }).request = request;
    location.hash = 'sites';
    await import('./main');
    await vi.waitFor(() => {
      expect(document.querySelector('.win-shell')?.classList.contains('loading')).toBe(false);
    });
    (document.querySelector('[data-sites-tab="draft"]') as HTMLButtonElement).click();
    await vi.waitFor(() => {
      expect(document.querySelector('[data-action="read-tab"]')).toBeTruthy();
    });
    (document.querySelector('[data-action="read-tab"]') as HTMLButtonElement).click();
    // 同步栈内即已发起申请：浏览器才认可这次用户手势
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith({ origins: ['https://pt.sjtu.edu.cn/*'] });
  });

  it('全站探测：勾选站点并探测到登录页后导入站点库', async () => {
    const setSpy = vi.fn(async () => {});
    stubChrome();
    (chrome.storage.local as { set: unknown }).set = setSpy;
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true, status: 200, text: async () => LOGGED_IN_HTML, headers: { get: () => null },
    })));
    await import('./main');
    await vi.waitFor(() => { expect(document.querySelector('.win-shell')).toBeTruthy(); });
    (document.querySelector('[data-sites-tab="import"]') as HTMLButtonElement).click();
    await vi.waitFor(() => { expect(document.querySelector('[data-probe-pick]')).toBeTruthy(); });
    const box = document.querySelector<HTMLInputElement>('[data-probe-pick]')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await vi.waitFor(() => { expect(document.querySelector<HTMLButtonElement>('[data-action="run-probe"]')?.disabled).toBe(false); });
    (document.querySelector('[data-action="run-probe"]') as HTMLButtonElement).click();
    await vi.waitFor(() => { expect(setSpy).toHaveBeenCalled(); }, { timeout: 3000 });
    (document.querySelector('[data-sites-tab="list"]') as HTMLButtonElement).click();
    await vi.waitFor(() => { expect(document.querySelector('[data-site-card]')).toBeTruthy(); });
    vi.unstubAllGlobals();
  });

  it('访问记录：读取本机访问 host 并匹配出 PT 站候选', async () => {
    stubChrome({ 'pocketEvo.visitedHosts': JSON.stringify([{ host: 'pt.sjtu.edu.cn', at: 1, count: 3 }]) });
    await import('./main');
    await vi.waitFor(() => { expect(document.querySelector('.win-shell')).toBeTruthy(); });
    (document.querySelector('[data-sites-tab="import"]') as HTMLButtonElement).click();
    (document.querySelector('[data-import-method="visited"]') as HTMLButtonElement).click();
    await vi.waitFor(() => { expect(document.querySelector('[data-action="load-visited"]')).toBeTruthy(); });
    (document.querySelector('[data-action="load-visited"]') as HTMLButtonElement).click();
    await vi.waitFor(() => { expect(document.querySelector('[data-cand]')).toBeTruthy(); });
    expect(document.body.textContent).toContain('sjtu');
  });
});

it('已标记完成但缺第一季豆瓣评分的旧结果仍会补读', async () => {
 location.hash = '#search';
 const cached = { siteId: 'a', siteName: 'A', title: 'Severance S02 2025 1080p WEB-DL', link: 'https://a.example/2', titleZh: '人生切割术', posterUrl: 'https://img.example/poster.jpg', genres: '剧情', overview: '简介', casts: [{ name: '演员' }], doubanId: '22222', doubanRating: '8.6', doubanVotes: '1000', imdbRating: '8.6', mediaType: 'tv', detailChecked: true, externalChecked: true, seriesInfoChecked: true, seriesInfo: { mediaType: 'tv', titleZh: '人生切割术', year: '2022' } };
 stubChrome({ 'pocketEvo.lastSearch.v9': { keyword: 'Severance', hits: [cached], errors: [] } });
 const queries: string[] = [];
 (chrome.runtime as unknown as { sendMessage: unknown }).sendMessage = vi.fn(async (message: { type: string; kind?: string; q?: string; path?: string; url?: string }) => {
  if (message.type === 'pocket-evo-douban' && message.kind === 'suggest') { queries.push(message.q!); return { ok: true, results: message.q === 'Severance' ? [{ id: '34885342', title: '人生切割术 第一季', sub_title: 'Severance', year: '2022' }] : [] }; }
  if (message.type === 'pocket-evo-douban' && message.path === '/subject/34885342') return { ok: true, entry: { id: '34885342', title: '人生切割术 第一季', year: '2022', rating: { average: 9 }, ratings_count: 187626 } };
  if (message.type === 'pocket-evo-imdb') return { ok: true, payload: { Response: 'False' } };
  if (message.type === 'pocket-evo-page') return { ok: true, html: '<title>Severance</title>', status: 200, url: message.url };
  return { ok: false };
 });
 await import('./main');
 await vi.waitFor(() => expect(document.querySelector('.rating.douban .score')?.textContent).toBe('9'), { timeout: 10000 });
 await vi.waitFor(() => expect(chrome.storage.local.set).toHaveBeenCalledWith(expect.objectContaining({ 'pocketEvo.lastSearch.v9': expect.objectContaining({ hits: expect.arrayContaining([expect.objectContaining({ seriesInfo: expect.objectContaining({ doubanRating: '9' }), seriesInfoChecked: true })]) }) })), { timeout: 10000 });
 expect(queries).toContain('Severance');
 expect(document.querySelector('.rating.douban .votes')?.textContent).toBe('18.8万人');
}, 15000);
