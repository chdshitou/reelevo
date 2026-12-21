import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { renderWindow, windowHtml } from './render';
import { createWindowState, emptyDraft, type WindowState } from './state';
import type { StoredSite } from '../domain/site-store';
import type { DownloaderServer } from '../domain/downloaders';
import { movieGroupKey } from '../domain/search-groups';
import { DEFAULT_SEARCH_PERF } from '../domain/search-perf';

function state(overrides: Partial<WindowState> = {}): WindowState {
  return { ...createWindowState(), ready: true, ...overrides };
}

describe('搜索结果一键推送展示', () => {
  it('搜索空状态区分尚未搜索、进行中、无匹配与失败', () => {
    const base = { section: 'search' as const, searchKeyword: 'The Odyssey' };
    expect(windowHtml(state(base))).toContain('输入关键词后点「搜索」');
    expect(windowHtml(state({ ...base, searchBusy: true }))).toContain('正在搜索，请稍候');
    const done = windowHtml(state({ ...base, searchCompleted: true }));
    expect(done).toContain('未找到与「The Odyssey」匹配的资源');
    expect(done).not.toContain('输入关键词后点「搜索」');
    const failed = windowHtml(state({ ...base, searchCompleted: true, searchErrors: [{ siteId: 'frds', message: 'HTTP 403' }] }));
    expect(failed).toContain('1 个站点查询失败');
    expect(failed).toContain('HTTP 403');
    expect(failed).not.toContain('输入关键词后点「搜索」');
  });
  it('每条资源有独立 DL 按钮，EMP 副标题不展示，其余站点保持', () => {
    const common = { siteId: 'emp', siteName: 'EMP', title: 'Example', subtitleText: 'EMP 不展示内容', link: 'https://empornium.is/torrents.php?id=1' };
    const output = windowHtml(state({ section: 'search', searchHits: [common, { ...common, siteId: 'other', link: 'https://pt.example/details.php?id=2', subtitleText: '保留副标题' }] }));
    expect(output.match(/data-search-download=/g)).toHaveLength(2);
    expect(output).not.toContain('EMP 不展示内容');
    expect(output).toContain('保留副标题');
    expect(output).toContain('icon-download');
  });
});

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
    tags: ['MOVIE'],
    downloadTags: null,
    pages: [],
    enabled: true,
    createdAt: 1,
    ...overrides,
  };
}

function server(overrides: Partial<DownloaderServer> = {}): DownloaderServer {
  return { id: 'q1', kind: 'qbittorrent', name: 'QB', url: 'http://127.0.0.1:8080', username: 'u', password: 'p', ...overrides };
}

describe('独立窗口整体', () => {
  it('未就绪时菜单就绪、内容区显示载入中', () => {
    const output = windowHtml(state({ ready: false }));
    expect(output).toContain('win-shell loading');
    expect(output).toContain('载入中');
    expect(output).not.toContain('site-card');
    expect(output).not.toContain('subpanel');
  });

  it('左侧菜单渲染五个功能分区，站点管理默认选中且不显示数字角标', () => {
    const output = windowHtml(state({ sites: [site(), site({ id: 'site_2', enabled: false })] }));
    const items = [...output.matchAll(/data-section="(\w+)"/g)].map((match) => match[1]);
    expect(items).toEqual(['sites', 'search', 'settings', 'backup', 'about']);
    expect(output).toContain('menu-item on" data-section="sites"');
    expect(output).not.toMatch(/data-section="sites"[\s\S]*?<\/button>[\s\S]*?<em>2<\/em>/);
    expect(output).not.toMatch(/data-section="sites"[^>]*>[\s\S]*?<em>/);
    expect(output).not.toMatch(/data-section="settings"[^>]*>[\s\S]*?<em>/);
    expect(output).toContain('站点管理');
  });

  it('切换到设置分区后隐藏站点子 tab，标题保持简洁', () => {
    const output = windowHtml(state({
      section: 'settings',
      downloader: { ...createWindowState().downloader, servers: [server()] },
    }));
    expect(output).not.toContain('data-sites-tab');
    expect(output).toContain('<h1>系统设置</h1>');
    expect(output).not.toContain('下载器管理 ·');
  });

  it('站点分区渲染四个子 tab，非站点分区不渲染', () => {
    const output = windowHtml(state());
    const tabs = [...output.matchAll(/data-sites-tab="(\w+)"/g)].map((match) => match[1]);
    expect(tabs).toEqual(['list', 'import', 'read', 'draft']);
    expect(windowHtml(state({ section: 'backup' }))).not.toContain('data-sites-tab');
  });

  it('消息横幅可关闭', () => {
    const output = windowHtml(state({ message: '已删除站点' }));
    expect(output).toContain('已删除站点');
    expect(output).toContain('data-action="dismiss-message"');
    expect(windowHtml(state({ message: null }))).not.toContain('banner');
  });
});

describe('站点管理子面板', () => {
  it('站点列表渲染开关、地址、统计与操作按钮', () => {
    const output = windowHtml(state({
      sites: [site({ stats: { updatedAt: 1700000000000, uploaded: '1 TB', seedingCount: 3 } })],
    }));
    expect(output).toContain('data-toggle-site="site_1"');
    expect(output).toContain('pt.example.com');
    expect(output).toContain('data-action="read-site"');
    expect(output).toContain('data-action="to-qr"');
    expect(output).toContain('data-action="delete-site"');
    expect(output).toContain('做种');
  });

  it('站点列表统计数字统一规则：小数 1 位、整数不带小数点', () => {
    const output = windowHtml(state({
      sites: [site({
        stats: {
          updatedAt: 1700000000000,
          uploaded: '5.88 TiB',
          downloaded: '1.1 GiB',
          ratio: '5455.83',
          seedingCount: 12,
          seedingVolume: '0.00 B',
        },
      })],
    }));
    expect(output).toContain('5.9 TiB');
    expect(output).toContain('1.1 GiB');
    expect(output).toContain('5455.8');
    expect(output).toContain('12 个 · 0 B');
    expect(output).not.toContain('5.88 TiB');
    expect(output).not.toContain('5455.83');
    expect(output).not.toContain('0.00 B');
  });

  it('侧栏汇总同样按该规则展示', () => {
    const output = windowHtml(state({
      sites: [site({ stats: { updatedAt: 1700000000000, uploaded: '1 TB' } }), site({ id: 'site_2', stats: { updatedAt: 1700000000000, uploaded: '0.5 TB' } })],
    }));
    // bytesToSize 产出 "1.50 TB"，汇总位也要按同一规则收成 1 位小数
    expect(output).toContain('1.5 TB');
    expect(output).not.toContain('1.50 TB');
  });

  it('站点列表暴露登录凭据状态：无 Cookie 的站给出重新导入指引', () => {
    const output = windowHtml(state({
      sites: [
        site({ id: 'site_ok', name: '有票站' }),
        site({ id: 'site_none', name: '没票站', cookie: '', passkey: null, token: null, webToken: null }),
      ],
    }));
    expect(output).toContain('>有 Cookie</span>');
    expect(output).toContain('>无 Cookie</span>');
    expect(output).toContain('Safari 扩展不会自动携带浏览器 Cookie');
  });

  it('左侧菜单栏可隐藏：隐藏后只留左上角恢复按钮', () => {
    const shown = windowHtml(state({ section: 'sites' }));
    expect(shown).toContain('data-action="toggle-nav"');
    expect(shown).not.toContain('win-nav-restore');
    expect(shown).not.toContain('nav-hidden');

    const hidden = windowHtml(state({ section: 'sites', navHidden: true }));
    expect(hidden).toContain('win-shell nav-hidden');
    expect(hidden).toContain('win-nav-restore');
    expect(hidden).toContain('显示左侧菜单栏');
  });

  it('站点清单使用带表头的列表，并且只显示详细站点类型', () => {
    const output = windowHtml(state({
      sites: [site({ architecture: 'gazelle', meta: { aka: [], schema: 'GazelleJSONAPI', buckets: [], dead: false, hosts: [] } })],
    }));
    expect(output).toContain('aria-label="站点清单"');
    expect(output).toContain('data-site-sort="name"');
    expect(output).not.toContain('data-site-sort="alias"');
    expect(output).toContain('data-site-sort="address"');
    expect(output).toContain('data-site-sort="status"');
    expect(output).toContain('data-site-sort="type"');
    expect(output).not.toContain('site-col-alias');
    expect(output).toContain('site-col-address');
    expect(output).toContain('GazelleJSONAPI');
    expect(output.match(/title="站点详细类型"/g)).toHaveLength(1);
  });

  it('站点列表支持按名称、简称和地址搜索（简称列已删，仍可搜简称），并按地址排序', () => {
    const sites = [
      site({ id: 'a', name: '葡萄', address: 'https://a.example', meta: { aka: ['Zulu'], schema: 'NexusPHP', buckets: [], dead: false, hosts: [] } }),
      site({ id: 'b', name: '草莓', address: 'https://b.example', meta: { aka: ['Alpha'], schema: 'NexusPHP', buckets: [], dead: false, hosts: [] } }),
    ];
    const byAlias = windowHtml(state({ sites, siteQuery: 'alpha' }));
    expect(byAlias).toContain('data-site-card="b"');
    expect(byAlias).not.toContain('data-site-card="a"');
    expect(byAlias).toContain('1 / 2 个');

    const byAddress = windowHtml(state({ sites, siteQuery: 'a.example' }));
    expect(byAddress).toContain('data-site-card="a"');
    expect(byAddress).not.toContain('data-site-card="b"');

    const sorted = windowHtml(state({ sites, siteSort: 'address' }));
    expect(sorted.indexOf('data-site-card="a"')).toBeLessThan(sorted.indexOf('data-site-card="b"'));
  });

  it('站点卡片带 logo，多域名时给切换下拉且外链用 open-site', () => {
    const output = windowHtml(state({
      sites: [site({ meta: { aka: [], schema: 'NexusPHP', buckets: [], dead: false, hosts: ['pt.example.com', 'pt2.example.com'] } })],
    }));
    expect(output).toContain('site-logo');
    expect(output).toContain('data-site-domain="site_1"');
    expect(output).toContain('pt2.example.com');
    expect(output).toContain('data-action="open-site"');
  });

  it('站点名称可点击跳转站点，长站名靠加宽列与 nowrap 与图标同行', () => {
    const output = windowHtml(state({ sites: [site({ name: 'BroadcastTheNet' })] }));
    expect(output).toContain('class="site-name-link"');
    expect(output).toContain('data-ext-link'); // 外链统一走 chrome.tabs.create 新标签页
    expect(output).toContain('href="https://pt.example.com"');
    expect(output).toContain('target="_blank"');
    expect(output).toContain('title="在新标签页打开 BroadcastTheNet"');
    // 站名与 logo 同一 flex 行：nowrap + 省略号，放不下不再掉到图标下一行
    const css = readFileSync('src/window/styles.css', 'utf8');
    expect(css).toContain('flex-wrap: nowrap');
    // 站名列走网格弹性列（宽窗单行八列的主列），不再写死 300px
    expect(css).toMatch(/\.site-table \{[^}]*--site-columns: 40px minmax\(180px, 1\.25fr\) 132px 112px 82px 80px 196px 172px/);
    expect(css).toMatch(/\.site-head, \.site-row \{[^}]*gap: 8px 12px/);
  });

  it('站点清单断点重排 + 自绘滚动轨：内容不丢、超宽有可见拉动条', () => {
    const css = readFileSync('src/window/styles.css', 'utf8');
    // 网格容器允许收缩到 .subpanel 网格项宽度以内（否则被内容撑爆、永不滚动）
    expect(css).toMatch(/\.site-table-scroll \{[^}]*min-width: 0/);
    // 宽窗单行八列；中窄宽度把 类型/标签/统计 重排到第二三行，不出横向滚动
    expect(css).toMatch(/--site-areas: "enable main address status type tags stats actions"/);
    // 容器查询而非视口媒体查询：侧栏窄视口会折叠，视口宽与表格容器宽不再是线性关系。
    // 每行 areas 名字数必须与列数相等，否则整条 grid-template-areas 被浏览器丢弃
    // （曾经的 4/5/5 对 4 列、4/4/3/3 对 3 列就是因此从未生效）
    expect(css).toMatch(/@container \(max-width: 1150px\)[\s\S]*?--site-areas:\s*"enable main\s+main\s+main\s+actions"\s*"enable address status type\s+actions"\s*"enable tags\s+stats\s+stats\s+actions"/);
    expect(css).toMatch(/@container \(max-width: 660px\)[\s\S]*?--site-areas:\s*"enable main\s+main\s+actions"\s*"enable address tags\s+actions"\s*"enable status type\s+actions"\s*"enable stats\s+stats\s+actions"/);
    // 表格容器自身建立容器上下文，容器查询才量得准可用宽度
    expect(css).toMatch(/\.site-table-wrap \{[^}]*container-type: inline-size/);
    // 极端窄窗才横向滚动：wrap 可滚 + 常驻自绘滚动轨（overlay 滚动条不可见时的替代）
    expect(css).toMatch(/\.site-table-wrap \{[^}]*overflow-x: auto/);
    expect(css).toMatch(/\.site-scroll-rail \{[^}]*cursor: pointer/);
  });

  it('站点清单渲染出自绘横向滚动轨', () => {
    const output = windowHtml(state({ sites: [site()] }));
    expect(output).toContain('data-site-scroll-rail');
    expect(output).toContain('data-site-scroll-thumb');
  });

  it('搜索后展示逐站查询概况：命中数 / 零结果 / 失败原因都可见', () => {
    const output = windowHtml(state({
      section: 'search',
      searchOutcomes: [
        { siteId: 'site_1', hits: 12, error: null },
        { siteId: 'site_2', hits: 0, error: null },
        { siteId: 'site_3', hits: 0, error: 'HTTP 403' },
      ],
      sites: [site(), site({ id: 'site_2', name: '乙站' }), site({ id: 'site_3', name: '丙站' })],
    }));
    expect(output).toContain('class="outcome-strip"');
    expect(output).toContain('outcome ok');
    expect(output).toContain('outcome zero');
    expect(output).toContain('outcome fail');
    // 失败站的名字与原因直接露在标题提示里，不用展开折叠错误框
    expect(output).toContain('title="丙站：HTTP 403"');
    // 有命中的 pill 是站点筛选开关（button），零结果 / 失败站不可点
    expect(output).toContain('<button type="button" class="outcome ok" data-action="toggle-site-filter" data-site-id="site_1"');
    expect(output).toContain('点击只看该站');
    expect(output).toContain('<span class="outcome zero"');
    expect(output).toContain('<span class="outcome fail"');
  });

  it('查询概况条：命中 pill 随站点筛选联动呈现选中态', () => {
    const outcomes = [
      { siteId: 'site_1', hits: 12, error: null },
      { siteId: 'site_2', hits: 3, error: null },
    ];
    const sites = [site(), site({ id: 'site_2', name: '乙站' })];
    const base = state({ section: 'search', searchOutcomes: outcomes, sites });
    expect(windowHtml(base)).not.toContain('outcome ok on');
    const filtered = windowHtml({ ...base, filters: { ...base.filters, siteIds: ['site_1'] } });
    expect(filtered).toContain('outcome ok on');
    expect(filtered).toContain('data-site-id="site_1" aria-pressed="true"');
    expect(filtered).toContain('点击取消只看该站');
    // 另一站未选中，不带 on
    expect(filtered).toContain('<button type="button" class="outcome ok" data-action="toggle-site-filter" data-site-id="site_2"');
  });

  it('站点列表渲染可点击标签筛选栏与可用状态徽标', () => {
    const output = windowHtml(state({
      sites: [site({ tags: ['MOVIE'], meta: { aka: [], schema: 'NexusPHP', buckets: ['电影'], dead: false, hosts: [] } })],
    }));
    expect(output).toContain('data-tag-filter="MOVIE"');
    expect(output).toContain('tag-filter-bar');
    expect(output).toContain('badge status');
    expect(output).toContain('未检测');
  });

  it('标签统一英文：中文分类与英文标签只出一枚 chip，筛选栏也按英文计数', () => {
    const output = windowHtml(state({
      sites: [
        site({ id: 'site_1', tags: ['MOVIE'], meta: { aka: [], schema: 'NexusPHP', buckets: ['电影'], dead: false, hosts: [] } }),
        site({ id: 'site_2', name: '乙', address: 'https://b.example.com', tags: [], meta: { aka: [], schema: 'Unit3D', buckets: ['剧集', '电影'], dead: false, hosts: [] } }),
      ],
    }));
    // 站点行里同一个站不再同时出现「电影」与「MOVIE」
    expect(output).not.toContain('data-tag-filter="电影"');
    expect(output).not.toContain('data-tag-filter="剧集"');
    expect(output).toContain('data-tag-filter="MOVIE"');
    expect(output).toContain('data-tag-filter="TV"');
    // 筛选栏按英文聚合：MOVIE 2 个站、TV 1 个站
    expect(output).toMatch(/data-tag-filter="MOVIE"[^>]*>MOVIE <em>2<\/em>/);
    expect(output).toMatch(/data-tag-filter="TV"[^>]*>TV <em>1<\/em>/);
  });

  it('站点读取失败后状态徽标为不可用并展示原因', () => {
    const output = windowHtml(state({
      sites: [site()],
      read: { busy: false, done: 1, total: 1, current: null, results: { site_1: { ok: false, message: 'HTTP 403' } } },
    }));
    expect(output).toContain('badge status fail');
    expect(output).toContain('不可用');
    expect(output).toContain('HTTP 403');
  });

  it('点击标签筛选后只显示同类站点并可清除', () => {
    const output = windowHtml(state({
      sites: [site({ id: 'a', tags: ['MOVIE'] }), site({ id: 'b', tags: ['TV'] })],
      siteTagFilter: 'MOVIE',
    }));
    expect(output).toContain('data-site-card="a"');
    expect(output).not.toContain('data-site-card="b"');
    expect(output).toContain('data-action="clear-tag-filter"');
  });

  it('空站点库给出引导文案', () => {
    const output = windowHtml(state());
    expect(output).toContain('站点库为空');
  });

  it('聚合搜索使用五个多选下拉，结果按跨站资源合并为列表', () => {
    const hits = [
      { siteId: 's1', siteName: '葡萄', title: 'Movie.2024.2160p.WEB-DL-Beauty', link: 'https://a/x', resolution: '2160p', source: 'WEB-DL', subtitle: '中英字幕', group: 'Beauty', seeders: '20' },
      { siteId: 's2', siteName: '柠檬', title: 'Movie 2024 2160p WEB DL Beauty', link: 'https://b/x', resolution: '2160p', source: 'WEB-DL', subtitle: '中英字幕', group: 'Beauty', seeders: '1.2k' },
    ];
    const output = windowHtml(state({
      section: 'search',
      searchKeyword: '沙丘',
      searchHistory: ['沙丘', '沙丘2'],
      searchHits: hits,
      searchFilterMenu: 'group',
      filters: { ...createWindowState().filters, group: ['Beauty'] },
    }));
    expect(output).toContain('data-search-keyword');
    expect(output).toContain('data-action="search"');
    expect(output).toContain('data-history="沙丘"');
    const menus = [...output.matchAll(/data-menu="(\w+)"/g)].map((match) => match[1]);
    expect(menus).toEqual(['siteIds', 'resolution', 'source', 'subtitle', 'group']);
    expect(output).toContain('data-filter-chip="group"');
    expect(output).toContain('data-action="clear-search-filter"');
    expect(output).not.toContain('综合筛选');
    expect(output).not.toMatch(/data-filter="/);
    expect(output.match(/class="result-card[^"]*"/g)).toHaveLength(1);
    expect(output).toContain('2 条资源 · 2 个站点');
    // 资源流水始终展开：两站资源按站点聚合成块，组头带站点徽标且站名可点跳站点
    expect(output).toContain('result-ledger');
    expect(output).toContain('Movie 2024 2160p WEB DL Beauty');
    expect(output).toContain('Movie.2024.2160p.WEB-DL-Beauty');
    expect(output).toContain('葡萄');
    expect(output).toContain('柠檬');
    // 「推荐」徽标已取消：组头只承载站点标识，不再给某条资源打推荐标
    expect(output).not.toContain('推荐');
    // 站点徽标用站点自己的 favicon，取不到才退化成色块 + 缩写
    expect(output).toContain('class="site-badge-img"');
    expect(output).toContain('/favicon.ico');
    expect(output).toContain('class="site-badge-text"');
    expect(output).toContain('data-ext-link');
  });

  it('聚合搜索可在搜索前勾选参与查询的站点', () => {
    const output = windowHtml(state({
      section: 'search',
      sites: [site(), site({ id: 'site_2', name: '草莓', enabled: false }), site({ id: 'site_3', name: '柠檬' })],
      searchSitesOpen: true,
      searchSiteIds: ['site_3'],
    }));
    expect(output).toContain('data-action="toggle-search-sites"');
    expect(output).toContain('1 / 2');
    expect(output).toContain('data-search-site="site_1"');
    expect(output).toContain('data-search-site="site_3" checked');
    expect(output).not.toContain('data-search-site="site_2"');
    expect(output).toContain('搜索 1 站');
  });

  it('筛选条件可折叠：收起时隐藏筛选体、按钮显示展开', () => {
    const open = windowHtml(state({ section: 'search', searchFiltersOpen: true }));
    expect(open).toContain('data-action="toggle-filters"');
    expect(open).toContain('filter-body');
    const closed = windowHtml(state({ section: 'search', searchFiltersOpen: false }));
    expect(closed).toContain('data-action="toggle-filters"');
    expect(closed).not.toContain('filter-body');
    expect(closed).toContain('展开');
  });

  it('一键导入默认渲染全站探测，切换到浏览器历史渲染扫描与导入按钮', () => {
    const probe = windowHtml(state({ sitesTab: 'import' }));
    expect(probe).toContain('data-import-method="probe"');
    expect(probe).toContain('data-action="run-probe"');
    expect(probe).toContain('data-probe-query');

    const browser = windowHtml(state({ sitesTab: 'import', importMethod: 'browser' }));
    expect(browser).toContain('data-action="scan"');
    expect(browser).toContain('data-action="pick-all"');
    expect(browser).toContain('data-action="import-candidates"');
    expect(browser).toContain('历史');
  });

  it('一键读取渲染多选、全选与「读取选中」按钮，未启用站点不参与', () => {
    const output = windowHtml(state({ sitesTab: 'read', sites: [site(), site({ id: 'site_2', name: '草莓', enabled: false })] }));
    expect(output).toContain('data-action="read-all"');
    expect(output).toContain('data-action="read-select-all"');
    expect(output).toContain('data-read-pick="site_1" checked');
    expect(output).toContain('读取选中 1 个站点');
    expect(output).not.toContain('data-read-pick="site_2"');
    // 一键读取的站点名称同样可点击跳转站点
    expect(output).toContain('class="read-row-name"');
    expect(output).toContain('href="https://pt.example.com"');
    expect(output.match(/class="read-row-name"/g)).toHaveLength(1); // 未启用站点不渲染行
  });

  it('一键读取：手动勾选后只读选中站点', () => {
    const output = windowHtml(state({
      sitesTab: 'read',
      sites: [site(), site({ id: 'site_2', name: '草莓' })],
      readPicked: ['site_1'],
    }));
    expect(output).toContain('读取选中 1 个站点');
    expect(output).toContain('data-read-pick="site_1" checked');
    expect(output).toContain('data-read-pick="site_2"');
    expect(output).not.toContain('data-read-pick="site_2" checked');
  });

  it('扫码 / 添加面板在无草稿时渲染标签页选择', () => {
    const output = windowHtml(state({
      sitesTab: 'draft',
      tabs: [{ tabId: 7, url: 'https://pt.example.com', title: '葡萄', host: 'pt.example.com' }],
    }));
    expect(output).toContain('data-tab-id');
    expect(output).toContain('data-action="read-tab"');
    expect(output).toContain('data-action="draft-manual"');
  });

  it('M-Team 草稿写明 API Key 填哪个，UID 字段改名', () => {
    const output = windowHtml(state({
      sitesTab: 'draft',
      draft: { ...emptyDraft(), architecture: 'mtorrent', name: 'M-Team', address: 'https://tp.m-team.cc' },
    }));
    expect(output).toContain('控制台');
    expect(output).toContain('实验室');
    expect(output).toContain('>M-Team UID<');
    expect(output).toContain('placeholder="M-Team 控制台 → 实验室 → API Key"');
  });

  it('BeyondHD 草稿点明 Key 拼进 URL 路径、用户统计走 HTML、RSS Key 填 Passkey', () => {
    const output = windowHtml(state({
      sitesTab: 'draft',
      draft: { ...emptyDraft(), architecture: 'beyondhd', name: 'BeyondHD', address: 'https://beyond-hd.me' },
    }));
    // PTD beyondhd.ts：POST /api/torrents/<apikey>，不发 Authorization 头
    expect(output).toContain('/api/torrents/');
    expect(output).toContain('RSS Key 可选，填在「Passkey」里');
    expect(output).not.toContain('placeholder="M-Team 控制台');
  });

  it('朱雀草稿说明 Torrent Key 与 RSS Key 都不是检索用的，只用登录 Cookie + CSRF', () => {
    const output = windowHtml(state({
      sitesTab: 'draft',
      draft: { ...emptyDraft(), architecture: 'tnode', name: 'ZQ', address: 'https://zhuque.in' },
    }));
    expect(output).toContain('Torrent Key 只用于下载种子');
    expect(output).toContain('RSS Key 只用于订阅');
    // PTD zhuque.ts：检索端点是 advancedSearch，CSRF 来自 ptppUserInfo
    expect(output).toContain('/api/torrent/advancedSearch');
    expect(output).toContain('/api/plugins/ptppUserInfo');
    expect(output).not.toContain('尚未接入');
  });

  it('SunnyPT 草稿说明接口在 api.sunnypt.top、鉴权头只有 X-API-Key', () => {
    const output = windowHtml(state({
      sitesTab: 'draft',
      draft: { ...emptyDraft(), architecture: 'sunnypt', name: 'Sunny', address: 'https://sunnypt.top' },
    }));
    expect(output).toContain('api.sunnypt.top/api/v1/mp/');
    expect(output).toContain('X-API-Key');
    expect(output).not.toContain('尚未接入');
  });
});

describe('系统设置：搜索性能', () => {
  it('五个参数都带默认值与可调范围，保存 / 恢复默认按钮齐全', () => {
    const output = windowHtml(state({ section: 'settings', settingsTab: 'search' }));
    for (const key of ['siteTimeoutSec', 'siteConcurrency', 'detailIntervalSec', 'mediaConcurrency', 'hydrateGroupLimit']) {
      expect(output).toContain(`data-search-perf="${key}"`);
    }
    // 时间参数一律用「秒」，面板里不出现毫秒
    expect(output).toContain('可调 5～60');
    expect(output).toContain('可调 1～8');
    expect(output).toContain('可调 0～3');
    expect(output).toContain('可调 1～4');
    expect(output).toContain('可调 10～100');
    expect(output).not.toContain('毫秒');
    expect(output).toContain('data-action="search-perf-save"');
    // 未修改时恢复默认不可点
    expect(output).toMatch(/data-action="search-perf-reset"[^>]*disabled/);
    // 默认值直接写进输入框（时间默认值就是秒）
    expect(output).toMatch(/data-search-perf="siteConcurrency"[^>]*value="4"/);
    expect(output).toMatch(/data-search-perf="siteTimeoutSec"[^>]*value="15"/);
    expect(output).toMatch(/data-search-perf="detailIntervalSec"[^>]*value="0.4"/);
    // 小数步长：0.1 秒一档
    expect(output).toMatch(/data-search-perf="detailIntervalSec"[^>]*step="0.1"/);
    // 改过之后才允许恢复默认，并标出改了几项
    const changed = windowHtml(state({
      section: 'settings',
      settingsTab: 'search',
      searchPerf: { ...DEFAULT_SEARCH_PERF, siteConcurrency: 6, hydrateGroupLimit: 20 },
    }));
    expect(changed).not.toMatch(/data-action="search-perf-reset"[^>]*disabled/);
    expect(changed).toContain('（2 项已修改）');
  });

  it('设置页有搜索性能子 tab', () => {
    const output = windowHtml(state({ section: 'settings' }));
    expect(output).toContain('data-settings-tab="search"');
    expect(output).toContain('搜索性能');
  });
});

describe('备份与关于', () => {
  it('备份面板渲染导出 / 恢复 / 清空', () => {
    const output = windowHtml(state({ section: 'backup' }));
    expect(output).toContain('data-action="export-backup"');
    expect(output).toContain('data-backup-file');
    expect(output).toContain('data-action="clear-all"');
  });

  it('关于面板读取 manifest 名称与版本', () => {
    vi.stubGlobal('chrome', { runtime: { getManifest: () => ({ name: 'Pocket Evo 站点导入插件', version: '1.5.1' }) } });
    const output = windowHtml(state({ section: 'about' }));
    expect(output).toContain('Pocket Evo 站点导入插件');
    expect(output).toContain('v1.5.1');
    vi.unstubAllGlobals();
  });

  it('左上角品牌区在 ReelEvo旁展示版本号（确认 Safari 加载的是哪次构建）', () => {
    vi.stubGlobal('chrome', { runtime: { getManifest: () => ({ name: 'ReelEvo', version: '1.5.1' }) } });
    const output = windowHtml(state({ section: 'sites' }));
    expect(output).toContain('win-version');
    expect(output).toMatch(/ReelEvo<\/strong><span class="win-brand-sub">站点管理<span class="win-version"[^>]*>v1\.5\.1<\/span>/);
    vi.unstubAllGlobals();
  });

  it('无 chrome 全局时品牌区不展示版本号（不抛错）', () => {
    vi.unstubAllGlobals();
    const output = windowHtml(state({ section: 'sites' }));
    expect(output).toContain('ReelEvo');
    expect(output).not.toContain('win-version');
  });

  it('左侧「聚合搜索」菜单（原「搜索结果」已改名）', () => {
    const output = windowHtml(state({ section: 'search' }));
    expect(output).toContain('聚合搜索');
    expect(output).not.toContain('搜索结果');
  });
});

describe('一键读取面板', () => {
  const readState = (overrides: Partial<WindowState> = {}): WindowState =>
    state({ section: 'sites', sitesTab: 'read', sites: [site(), site({ id: 'site_2', name: '草莓' })], ...overrides });

  it('每个站点带单独「读取」按钮，并显示待补读汇总', () => {
    const output = windowHtml(readState());
    expect(output).toContain('data-action="read-site"');
    expect(output).toContain('2 个待补读');
    expect(output).toContain('0 个已读取');
  });

  it('支持查找 / 排序(仅名称与导入时间) / 标签筛选 / 只看待补读', () => {
    const sites = [
      site({ id: 'site_1', name: '葡萄', tags: ['MOVIE'] }),
      site({ id: 'site_2', name: '草莓', tags: ['TV'] }),
    ];
    const base = windowHtml(readState({ sites }));
    expect(base).toContain('data-read-query');
    expect(base).toContain('data-read-sort');
    expect(base).toContain('data-read-only-pending');
    expect(base).toContain('data-read-tag-filter="MOVIE"');
    // 勾选 / 取消全选只在主工具栏（read-select-all），读取子工具栏不再放取消勾选 / 清空
    expect(base).toContain('data-action="read-select-all"');
    expect(base).not.toContain('data-action="read-select-visible"');
    expect(base).not.toContain('data-action="read-select-none"');
    // 排序只留 站点名称 / 导入时间，不出现地址 / 类型 / 状态
    expect(base).toContain('站点名称');
    expect(base).toContain('导入时间');
    expect(base).not.toContain('添加时间');

    // 查找词只留命中的站，计数同步变成「列表 1 / 2 个」
    const filtered = windowHtml(readState({ sites, readQuery: '草莓' }));
    expect(filtered).toContain('data-read-row="site_2"');
    expect(filtered).not.toContain('data-read-row="site_1"');
    expect(filtered).toContain('列表 1 / 2 个');

    // 标签筛选同样只留同类站点
    const tagged = windowHtml(readState({ sites, readTagFilter: 'TV' }));
    expect(tagged).toContain('data-read-row="site_2"');
    expect(tagged).not.toContain('data-read-row="site_1"');

    // 只看待补读：已有成功读取记录的站被收起
    const ok = site({ id: 'site_1', name: '葡萄', lastRead: { ok: true, message: '读取成功', at: 1 } });
    const pending = windowHtml(readState({ sites: [ok, site({ id: 'site_2', name: '草莓', tags: ['TV'] })], readOnlyPending: true }));
    expect(pending).not.toContain('data-read-row="site_1"');
    expect(pending).toContain('data-read-row="site_2"');

    // 排序：按名称升序时「草莓」排在「葡萄」前面
    const sorted = windowHtml(readState({ sites, readSort: 'name' }));
    expect(sorted.indexOf('data-read-row="site_2"')).toBeLessThan(sorted.indexOf('data-read-row="site_1"'));
  });

  it('据持久化 lastRead 显示最近一次读取状态与时间，成功站不计入待补读', () => {
    const ok = site({ id: 'site_1', lastRead: { ok: true, message: '读取成功 · 做种 12 个', at: 1700000000000 } });
    const fail = site({ id: 'site_2', name: '草莓', lastRead: { ok: false, message: 'HTTP 403', at: 1700000000000 } });
    const output = windowHtml(state({ section: 'sites', sitesTab: 'read', sites: [ok, fail] }));
    expect(output).toContain('1 个待补读');
    expect(output).toContain('1 个已读取');
    expect(output).toContain('读取成功 · 做种 12 个');
    expect(output).toContain('HTTP 403');
    expect(output).toContain('read-row-status ok');
    expect(output).toContain('read-row-status fail');
  });
});

describe('聚合搜索影片信息卡片', () => {
  const hydrated = {
    siteId: 'site_1',
    siteName: 'CHDBits',
    title: 'Super.Troopers.3.2026.Blu-Ray.1080p.AVC.DTS-HD.MA5.1-Parker@CHDBits',
    link: 'https://pt.example.com/details.php?id=1',
    posterUrl: 'https://img2.doubanio.com/view/photo/l_ratio_poster/public/p2931804518.jpg',
    imdbId: 'tt8820258',
    imdbRating: '6.8',
    imdbVotes: '130,185',
    doubanRating: '6.6',
    doubanVotes: '14,177',
    titleZh: '超级骑警3',
    subtitleZh: '超级骑警3 (2026)',
    year: '2026',
    mediaType: 'movie' as const,
    genres: '剧情/喜剧/动作',
    genresSource: 'site' as const,
    overview: '当法尔瓦与索尼妹妹那场浮夸的印度式订婚仪式陷入一片混乱时。',
    overviewSource: 'site' as const,
  };

  it('列表条目展示海报、豆瓣/IMDb 评分、类别、中文片名、年份与简介', () => {
    const output = windowHtml(state({ section: 'search', searchHits: [hydrated] }));
    expect(output).toContain('media-card');
    expect(output).toContain('media-poster');
    expect(output).toContain(hydrated.posterUrl);
    expect(output).toContain('tag rating douban');
    expect(output).toContain('src douban');
    expect(output).toContain('6.6');
    expect(output).toContain('1.4万'); // 14,177 紧凑制
    expect(output).toContain('tag rating imdb');
    expect(output).toContain('6.8');
    expect(output).toContain('13万'); // 130,185 紧凑制
    expect(output).toContain('剧情');
    expect(output).toContain('喜剧');
    expect(output).toContain('动作');
    // 中文片名 + 上映年份 + 原始发布名（资源流水行内，悬停显示完整发布名）
    const rendered = new DOMParser().parseFromString(output, 'text/html');
    expect(rendered.querySelector('.media-title a')?.textContent).toBe('超级骑警3');
    expect(output).toContain('media-year');
    expect(output).toContain('(2026)');
    expect(output).toContain(hydrated.title);
    expect(output).toContain(`title="${hydrated.title}"`);
    expect(output).toContain('当法尔瓦与索尼妹妹');
    expect(output).not.toContain('tmdb-modal');
    expect(output).not.toContain('data-action="tmdb-fetch"');
  });

  it('中文片名下方展示原片名，并排出主要演员行（照片 + 姓名 + 角色）', () => {
    const output = windowHtml(state({
      section: 'search',
      searchHits: [{
        ...hydrated,
        titleOriginal: 'Super Troopers 3',
        casts: [
          { name: '布拉德·皮特', nameEn: 'Brad Pitt', role: 'James Belmont', avatar: 'https://img9.doubanio.com/view/celebrity/l_ratio_celebrity/public/p1.jpg' },
          { name: 'J·K·西蒙斯', nameEn: 'J.K. Simmons' },
        ],
      }],
    }));
    expect(output).toContain('media-title-original');
    expect(output).toContain('Super Troopers 3');
    // 演员行：头像 + 中英文名 + 斜体「饰演」+ 角色名；豆瓣给不到头像时用 user 图标占位
    expect(output).toContain('media-cast');
    expect(output).not.toContain('cast-photo');
    expect(output).toContain('布拉德·皮特');
    expect(output).toContain('Brad Pitt');
    expect(output).toContain('饰演');
    expect(output).toContain('James Belmont');
    expect(output).toContain('icon-user');
    // 原片名与中文片名相同时不重复显示
    const same = windowHtml(state({ section: 'search', searchHits: [{ ...hydrated, titleOriginal: '超级骑警3' }] }));
    expect(same).not.toContain('media-title-original');
  });

  it('精准匹配先列出豆瓣候选影片，选中后按「片名 + 年份」精确检索', () => {
    const output = windowHtml(state({
      section: 'search',
      mediaCandidateKeyword: '野兽',
      mediaCandidates: [{
        doubanId: '36828393',
        title: '野兽之心',
        originalTitle: 'Heart of the Beast',
        year: '2026',
        rating: '7.3',
        genres: '',
        overview: '',
        posterUrl: 'https://img9.doubanio.com/view/photo/l_ratio_poster/public/p1.jpg',
      }],
    }));
    expect(output).toContain('data-action="search-media"');
    expect(output).toContain('data-action="pick-media-candidate"');
    expect(output).toContain('data-action="clear-media-candidates"');
    expect(output).toContain('野兽之心');
    expect(output).toContain('Heart of the Beast');
    expect(output).toContain('(2026) · 7.3 分');
    // 原关键词搜索按钮仍在：精准匹配是并列的另一条路，不取代关键词搜索
    expect(output).toContain('data-action="search"');
  });

  it('候选来源标识与选择按钮是独立操作，豆瓣/TMDB 标识均能打开对应影片页', () => {
    const root = document.createElement('div');
    renderWindow(root, state({ section: 'search', mediaCandidates: [
      { title: '豆瓣影片', doubanId: '123', genres: '', overview: '' },
      { title: 'TMDB 剧集', tmdbUrl: 'https://www.themoviedb.org/tv/456', genres: '', overview: '' },
      { title: '缺少来源', genres: '', overview: '' },
    ] }));
    const badges = [...root.querySelectorAll<HTMLAnchorElement>('.media-source-badge')];
    expect(badges.map((badge) => badge.textContent)).toEqual(['豆', 'TMDB']);
    expect(badges.map((badge) => badge.href)).toEqual(['https://movie.douban.com/subject/123/', 'https://www.themoviedb.org/tv/456']);
    expect(badges.every((badge) => !badge.closest('button') && badge.hasAttribute('data-ext-link'))).toBe(true);
    expect(root.querySelectorAll('[data-action="pick-media-candidate"]')).toHaveLength(3);
  });

  it.each(['douban', 'tmdb', 'site'] as const)('影片区主片名、原片名、英文名跳转实际来源 %s', (source) => {
    const root = document.createElement('div');
    renderWindow(root, state({ section: 'search', searchHits: [{ siteId: 'one', siteName: 'PT', title: 'Movie 2026', titleZh: '电影', titleOriginal: '原題', titleEnglish: 'Movie', titleSource: source, doubanId: '123', tmdbUrl: 'https://www.themoviedb.org/movie/456', link: 'https://pt.example/details.php?id=1' }] }));
    const expected = source === 'douban' ? 'https://movie.douban.com/subject/123/' : source === 'tmdb' ? 'https://www.themoviedb.org/movie/456' : 'https://pt.example/details.php?id=1';
    expect([...root.querySelectorAll<HTMLAnchorElement>('.media-title-link')].map((anchor) => anchor.href)).toEqual([expected, expected]);
  });

  it('评分可点击跳转豆瓣/IMDb 影片页，缺 id 时退化为不可点标签', () => {
    const linked = windowHtml(state({
      section: 'search',
      searchHits: [{ ...hydrated, doubanId: '1292222', imdbId: 'tt8820258' }],
    }));
    expect(linked).toContain('data-ext-link'); // 外链统一走 chrome.tabs.create 新标签页打开
    expect(linked).toContain('href="https://movie.douban.com/subject/1292222/"');
    expect(linked).toContain('href="https://www.imdb.com/title/tt8820258/"');
    expect(linked).toContain('target="_blank"');
    expect(linked).toContain('点击跳转豆瓣影片页');
    expect(linked).toContain('点击跳转IMDb影片页');
    // 无豆瓣 id：豆瓣评分是不可点 span，IMDb 仍可跳转
    const noDouban = windowHtml(state({ section: 'search', searchHits: [hydrated] }));
    expect(noDouban).toContain('<span class="tag rating douban"');
    expect(noDouban).not.toContain('movie.douban.com/subject/undefined');
    expect(noDouban).toContain('href="https://www.imdb.com/title/tt8820258/"');
  });

  it('烂番茄 / Metacritic / Letterboxd 评分标签：同一外壳、平台色、可跳转影片页', () => {
    const external = {
      rt: { critics: 92, audience: 95, url: 'https://www.rottentomatoes.com/m/super_troopers_3' },
      mtc: { critic: 79, user: 8.4, url: 'https://www.metacritic.com/movie/super-troopers-3/' },
      lbx: { rating: 4.1, url: 'https://letterboxd.com/film/super-troopers-3/' },
    };
    const output = windowHtml(state({ section: 'search', searchHits: [{ ...hydrated, externalRatings: external }] }));
    // 三家与豆瓣 / IMDb 同一外壳：彩色 .src 块 + 分数，整块可点跳对应影片页
    expect(output).toContain('tag rating rt');
    expect(output).toContain('src rt');
    expect(output).toContain('92%');
    expect(output).toContain('href="https://www.rottentomatoes.com/m/super_troopers_3"');
    expect(output).toContain('爆米花 95%'); // 副分数压进 title 悬停
    expect(output).toContain('tag rating mtc');
    expect(output).toContain('src mtc');
    expect(output).toContain('>79<');
    expect(output).toContain('href="https://www.metacritic.com/movie/super-troopers-3/"');
    expect(output).toContain('用户 8.4');
    expect(output).toContain('tag rating lbx');
    expect(output).toContain('src lbx');
    expect(output).toContain('4.1');
    expect(output).toContain('href="https://letterboxd.com/film/super-troopers-3/"');
    // 五个评分标签同一行、放不下换行，不裁信息
    expect(output).toContain('tag-row ratings');
  });

  it('Metacritic 影评人分档配色：≤39 红 / 40-60 黄 / ≥61 绿', () => {
    const tag = (critic: number): string => windowHtml(state({
      section: 'search',
      searchHits: [{ ...hydrated, externalRatings: { mtc: { critic, user: 8, url: 'https://www.metacritic.com/movie/x/' } } }],
    }));
    expect(tag(35)).toContain('src mtc low');
    expect(tag(55)).toContain('src mtc mid');
    expect(tag(79)).toContain('src mtc"'); // 高档无附加 class
  });

  it('没有外部评分时不出现 RT / MTC / LBX 标签', () => {
    const output = windowHtml(state({ section: 'search', searchHits: [hydrated] }));
    expect(output).not.toContain('tag rating rt');
    expect(output).not.toContain('tag rating mtc');
    expect(output).not.toContain('tag rating lbx');
  });

  it('影片类别按内容尺寸自适应排布，不固定每行几个', () => {
    const four = windowHtml(state({ section: 'search', searchHits: [{ ...hydrated, genres: '喜剧/动画/奇幻/冒险' }] }));
    expect(four).toContain('tag-row genres');
    // 不再按数量切等分列，改按词宽排布、放不下换行
    expect(four).not.toContain('--genre-columns');
    for (const genre of ['喜剧', '动画', '奇幻', '冒险']) expect(four).toContain(genre);
    // 标签文本包一层 .tag-label 供省略号截断
    expect(four).toContain('tag-label');
    const six = windowHtml(state({ section: 'search', searchHits: [{ ...hydrated, genres: '剧情/喜剧/动作/爱情/科幻/动画' }] }));
    for (const genre of ['剧情', '喜剧', '动作', '爱情', '科幻', '动画']) expect(six).toContain(genre);
  });

  it('资源行的影片筛选信息：分辨率/来源/字幕/制作组同一套规格，放不下换行', () => {
    const output = windowHtml(state({
      section: 'search',
      searchHits: [{ ...hydrated, resolution: '2160p', source: 'WEB-DL', subtitle: '中文字幕', group: 'UBWEB' }],
    }));
    const chipsRow = output.slice(output.indexOf('ledger-chips'));
    expect(chipsRow.match(/class="tag"/g)?.length).toBe(2);
    expect(output).toContain('2160p / WEB-DL');
    expect(output).toContain('resource-group');
    expect(chipsRow).toContain('中文字幕');
    expect(chipsRow).toContain('UBWEB'); // 制作组不再被裁掉
    expect(chipsRow).toContain('tag-label');
    // 字幕与分辨率/来源/制作组同一套 .tag，不再有 strong 特殊色
    expect(output).not.toContain('tag strong');
    // 体积/做种/下载三列成栏，缺数据以「—」占位
    expect(output).toContain('col-size');
    expect(output).toContain('col-stat up');
    expect(output).toContain('col-stat down');
  });

  it('列表条目：左列海报，右列 片名/年份 → 评分 → 简介 → 类别，下方资源流水', () => {
    const output = windowHtml(state({
      section: 'search',
      searchHits: [{ ...hydrated, resolution: '1080p', source: 'Blu-Ray', subtitle: '中英字幕', group: 'Parker' }],
    }));
    expect(output).toContain('media-rail');
    expect(output).toContain('media-body');
    expect(output.indexOf('media-rail')).toBeLessThan(output.indexOf('media-body'));
    // 左栏只剩海报规格栏，影片信息（评分/类别）移到右栏
    const rail = output.slice(output.indexOf('media-rail'), output.indexOf('media-body'));
    expect(rail).toContain('media-poster');
    expect(rail).not.toContain('media-info');
    expect(rail).not.toContain('tag rating');
    // 右栏自上而下：片名+年份+评分 → 简介 → 类别
    const body = output.slice(output.indexOf('media-body'), output.indexOf('result-source-list'));
    expect(body.indexOf('media-title')).toBeLessThan(body.indexOf('tag rating'));
    expect(body.indexOf('tag rating')).toBeLessThan(body.indexOf('media-overview'));
    expect(body.indexOf('tag-row genres')).toBeLessThan(body.indexOf('media-overview'));
    // 站点分组头、资源标题、副标题、筛选信息、体积/做种/下载都在资源流水里
    const ledger = output.slice(output.indexOf('result-ledger'));
    for (const token of ['ledger-site-name', 'ledger-title', 'ledger-chips', 'col-size', 'col-stat up', 'col-stat down']) {
      expect(ledger, token).toContain(token);
    }
    // 单条资源不铺列头（避免一行数据配一列表头）；多资源时才出列头
    expect(ledger).toContain('ledger-head');
  });

  it('资源流水按站点聚合，多资源时出列头，默认做种数降序', () => {
    const base = { ...hydrated, resolution: '1080p', source: 'Blu-Ray', subtitle: '中英字幕', group: 'Parker' };
    const output = windowHtml(state({
      section: 'search',
      searchHits: [
        { ...base, siteId: 'site_1', siteName: 'CHDBits', link: 'https://pt.example.com/details.php?id=1', seeders: '10' },
        { ...base, siteId: 'site_2', siteName: 'HDF', link: 'https://pt.example.com/details.php?id=2', seeders: '300', title: 'Super.Troopers.3.2026.2160p.WEB-DL-Parker@HDF' },
        { ...base, siteId: 'site_1', siteName: 'CHDBits', link: 'https://pt.example.com/details.php?id=3', seeders: '80', title: 'Super.Troopers.3.2026.720p.WEB-DL-Parker@CHDBits' },
      ],
    }));
    // 同一影片的三条发布归一个条目，影片信息只出现一次
    expect(output.match(/class="result-card[^"]*"/g)).toHaveLength(1);
    expect(output.match(/<h3 class="media-title">/g)).toHaveLength(1);
    // 站点聚合成块：HDF 做种最多排最前，CHDBits 两条连续
    const sites = [...output.matchAll(/ledger-site-name[^>]*>([^<]+)</g)].map((match) => match[1]);
    expect(sites).toEqual(['HDF', 'CHDBits', 'CHDBits']);
    expect(output).toContain('resource-group');
    // 列头与资源行共用一套栅格；体积/做种/下载可点，默认做种降序
    const ledger = output.slice(output.indexOf('result-ledger'));
    expect(ledger).toContain('ledger-head');
    for (const key of ['title', 'size', 'seeders', 'leechers', 'completed', 'publishedAt']) {
      expect(ledger).toContain(`data-ledger-sort="${key}"`);
    }
    expect(ledger).toContain('data-ledger-sort="seeders" aria-sort="descending"');
    expect(output).toContain('按做种数降序');
    // 资源行不再分主次：强调条与「推荐」标都已取消
    const rows = [...output.matchAll(/<div class="ledger-row([^"]*)">/g)].map((match) => match[1] ?? '');
    expect(rows.every((cls) => cls === '')).toBe(true);
    expect(output).toContain('3 条资源 · 2 个站点');
  });

  it('海报 img 使用脚本加载器并保留来源地址（兼容扩展 CSP）', () => {
    const output = windowHtml(state({ section: 'search', searchHits: [hydrated] }));
    expect(output).toContain(`data-media-src="${hydrated.posterUrl}"`);
    expect(output).toContain(`data-poster-src="${hydrated.posterUrl}"`);
    expect(output).toContain('src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs="');
    expect(output).not.toContain('onerror="window.pocketPosterFallback');
  });

  it('水合中显示占位提示，无海报不用 TMDB 海报顶替', () => {
    const output = windowHtml(state({
      section: 'search',
      searchHits: [{ siteId: 'site_1', siteName: '葡萄', title: 'Movie.2020.1080p', link: 'https://pt.example.com/details.php?id=2' }],
      mediaBusy: ['https://pt.example.com/details.php?id=2'],
    }));
    expect(output).toContain('影片信息读取中');
    expect(output).toContain('media-poster loading');
    const done = windowHtml(state({
      section: 'search',
      searchHits: [{ siteId: 'site_1', siteName: '葡萄', title: 'Movie.2020.1080p', link: 'https://pt.example.com/details.php?id=2' }],
    }));
    expect(done).toContain('暂无影片简介');
    expect(done).toContain('media-poster empty');
  });

  it('Key 配置入口在系统设置，搜索页不显示', () => {
    const noKey = windowHtml(state({ section: 'search', tmdbKey: '' }));
    expect(noKey).not.toContain('data-tmdb-key');
    expect(noKey).not.toContain('data-omdb-key');
    const settings = windowHtml(state({ section: 'settings', settingsTab: 'tmdb' }));
    expect(settings).toContain('data-tmdb-key');
    expect(settings).toContain('data-action="tmdb-key-save"');
    expect(settings).toContain('未配置');
    // IMDb（OMDb）Key 入口与 TMDB 同面板，未配置时提示用内置共享 Key
    expect(settings).toContain('data-omdb-key');
    expect(settings).toContain('data-action="omdb-key-save"');
    expect(settings).toContain('未配置（用内置共享 Key）');
  });

  it('未水合时回退展示站点副标题原文', () => {
    const output = windowHtml(state({
      section: 'search',
      searchHits: [{
        siteId: 'site_1', siteName: 'CHDBits', title: 'Super.Troopers.3.2026.1080p', link: 'https://pt.example.com/details.php?id=3',
        subtitleText: '超级骑警3/乌龙巡警3(台) [原盘DIY简繁双语四字幕]',
      }],
    }));
    // 未水合：片名回退发布名，站点副标题原文进资源流水行
    expect(output).toContain('Super.Troopers.3.2026.1080p');
    expect(output).toContain('ledger-subtitle');
    expect(output).toContain('超级骑警3 / 乌龙巡警3(台) [原盘DIY简繁双语四字幕]');
  });
});

describe('结果区滚动位置', () => {
  it('影片信息异步水合、展开来源均保留滚动位置，切换分区重置', () => {
    const root = document.createElement('div');
    const hit = { siteId: 'site_1', siteName: '葡萄', title: 'Movie', link: 'https://pt.example.com/details.php?id=1' };
    const current = state({ section: 'search', searchHits: [hit] });
    renderWindow(root, current);
    root.querySelector<HTMLElement>('[data-content]')!.scrollTop = 720;
    current.mediaBusy = [hit.link];
    renderWindow(root, current);
    expect(root.querySelector('[data-content]')!.scrollTop).toBe(720);
    current.searchHits = [{ ...hit, posterUrl: 'https://img/p.jpg', subtitleZh: '某电影 (2020)' }];
    current.mediaBusy = [];
    renderWindow(root, current);
    expect(root.querySelector('[data-content]')!.scrollTop).toBe(720);
    current.ledgerSort = { key: 'size', dir: 'asc' };
    renderWindow(root, current);
    expect(root.querySelector('[data-content]')!.scrollTop).toBe(720);
    current.section = 'settings';
    renderWindow(root, current);
    expect(root.querySelector('[data-content]')!.scrollTop).toBe(0);
  });
});

describe('站点多选列表滚动位置', () => {
  it('勾选站点重绘后保留搜索站点列表内部滚动，不弹回顶部', () => {
    const root = document.createElement('div');
    const sites = [site({ id: 'a', name: '甲' }), site({ id: 'b', name: '乙' }), site({ id: 'c', name: '丙' })];
    const current = state({ section: 'search', sites, searchSitesOpen: true });
    renderWindow(root, current);
    const grid = root.querySelector<HTMLElement>('[data-scroll-key="search-site-grid"]');
    expect(grid).toBeTruthy();
    grid!.scrollTop = 120;
    // 模拟勾选一个站点后整体重绘
    current.searchSiteIds = ['a', 'b'];
    renderWindow(root, current);
    expect(root.querySelector('[data-scroll-key="search-site-grid"]')!.scrollTop).toBe(120);
  });
});

describe('站点表格横向滚动位置', () => {
  it('点击读取后重绘保留表格横向滚动，不往左跳回', () => {
    const root = document.createElement('div');
    const sites = [site({ id: 'a', name: '甲' }), site({ id: 'b', name: '乙' })];
    const current = state({ section: 'sites', sitesTab: 'list', sites });
    renderWindow(root, current);
    const wrap = root.querySelector<HTMLElement>('[data-scroll-key="site-table"]');
    expect(wrap).toBeTruthy();
    wrap!.scrollLeft = 320;
    // 模拟「读取」→ 状态变化触发整体重绘
    current.sites = sites.map((item) => ({ ...item, stats: { updatedAt: Date.now(), uploaded: '1 TB' } }));
    renderWindow(root, current);
    expect(root.querySelector('[data-scroll-key="site-table"]')!.scrollLeft).toBe(320);
  });
});
