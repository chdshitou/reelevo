import { describe, expect, it } from 'vitest';
import { emptyForm, renderDownloader, renderDownloaderSettings, type DownloaderView } from './render';
import type { DownloaderServer } from '../domain/downloaders';

const qbit: DownloaderServer = { id: 'q1', kind: 'qbittorrent', name: '家里 QB', url: 'http://127.0.0.1:8080', username: 'admin', password: 'x' };
const aria: DownloaderServer = { id: 'a1', kind: 'aria2', name: 'Aria2', url: 'http://127.0.0.1:6800/jsonrpc', secret: 'tok' };

function view(overrides: Partial<DownloaderView> = {}): DownloaderView {
  return {
    servers: [qbit, aria],
    selectedIds: ['q1'],
    links: [],
    selectedLink: null,
    tabHost: 'pt.example',
    busy: 'idle',
    pushDirectory: '',
    pending: null,
    floatButton: true,
    results: [],
    message: null,
    form: null,
    testingId: null,
    testResults: {},
    ...overrides,
  };
}

function render(target: HTMLElement, next: DownloaderView): void {
  target.innerHTML = renderDownloader(next);
}

describe('renderDownloader', () => {
  it('标签设置明确显示为用户标签，保留旧字段的值', () => {
    const root = document.createElement('main');
    render(root, view({ form: { ...emptyForm(), category: '电影,PT' } }));
    expect(root.textContent).toContain('用户标签（可选）');
    expect(root.textContent).not.toContain('分类/标签（可选）');
    expect(root.querySelector<HTMLInputElement>('[data-form="category"]')?.value).toBe('电影,PT');
    expect(root.querySelector<HTMLInputElement>('[data-form="category"]')?.disabled).toBe(false);
  });
  it('Aria2 标签输入禁用，明确说明不支持且保留旧设置', () => {
    const root = document.createElement('main');
    render(root, view({ form: { ...emptyForm(), kind: 'aria2', category: '电影' } }));
    expect(root.textContent).toContain('Aria2 不支持用户标签');
    expect(root.querySelector<HTMLInputElement>('[data-form="category"]')?.disabled).toBe(true);
    expect(root.querySelector<HTMLInputElement>('[data-form="category"]')?.value).toBe('电影');
  });
  it('渲染推送卡片、下载器列表', () => {
    document.body.innerHTML = '<main id="downloader-app"></main>';
    const root = document.querySelector('#downloader-app') as HTMLElement;
    render(root, view());
    expect(root.querySelector('.push-card h2')?.textContent).toBe('推送到下载器');
    expect(root.querySelector('.dl-header strong')?.textContent).toBe('下载器推送');
    expect(root.querySelectorAll('.server-row')).toHaveLength(2);
    expect(root.querySelector('[data-server-row="q1"] .server-row-kind')?.textContent).toBe('qBittorrent');
    expect(root.querySelector('[data-server-row="a1"] .server-row-kind')?.textContent).toBe('Aria2');
  });

  it('无链接且无选中下载器时禁用推送', () => {
    document.body.innerHTML = '<main id="d"></main>';
    const root = document.querySelector('#d') as HTMLElement;
    render(root, view({ servers: [], links: [], selectedLink: null, selectedIds: [] }));
    expect(root.querySelector('[data-action="push"]')?.hasAttribute('disabled')).toBe(true);
    expect(root.textContent).toContain('未在 pt.example检测到种子链接');
    expect(root.textContent).toContain('尚未配置下载器');
  });

  it('有链接与选中下载器时可推送，并高亮选中项', () => {
    document.body.innerHTML = '<main id="d"></main>';
    const root = document.querySelector('#d') as HTMLElement;
    render(root, view({ links: ['https://pt.example/download.php?id=1'], selectedLink: 'https://pt.example/download.php?id=1' }));
    expect(root.querySelector('[data-action="push"]')?.hasAttribute('disabled')).toBe(false);
    expect(root.querySelector('.link-option.on')?.textContent).toContain('download.php?id=1');
    expect(root.querySelector('[data-toggle-server="q1"]')?.hasAttribute('checked')).toBe(true);
    expect(root.querySelector('[data-toggle-server="a1"]')?.hasAttribute('checked')).toBe(false);
  });

  it('推送结果显示成功与失败', () => {
    document.body.innerHTML = '<main id="d"></main>';
    const root = document.querySelector('#d') as HTMLElement;
    render(root, view({ results: [{ serverId: 'q1', ok: true, message: '已推送' }, { serverId: 'a1', ok: false, message: 'bad token' }] }));
    const items = root.querySelectorAll('.push-results li');
    expect(items).toHaveLength(2);
    expect(items[0]?.className).toContain('ok');
    expect(items[0]?.textContent).toContain('家里 QB');
    expect(items[1]?.className).toContain('fail');
    expect(items[1]?.textContent).toContain('bad token');
  });

  it('表单按类型显示不同字段', () => {
    document.body.innerHTML = '<main id="d"></main>';
    const root = document.querySelector('#d') as HTMLElement;
    render(root, view({ form: { ...emptyForm(), kind: 'qbittorrent', url: 'http://x' } }));
    expect(root.querySelector('[data-form="username"]')).not.toBeNull();
    expect(root.querySelector('[data-form="secret"]')).toBeNull();

    render(root, view({ form: { ...emptyForm(), kind: 'aria2' } }));
    expect(root.querySelector('[data-form="secret"]')).not.toBeNull();
    expect(root.querySelector('[data-form="username"]')).toBeNull();
  });

  it('有待推送种子时显示横幅并可推送', () => {
    document.body.innerHTML = '<main id="d"></main>';
    const root = document.querySelector('#d') as HTMLElement;
    render(root, view({ pending: { filename: 'movie.torrent', host: 'pt.example' }, links: [], selectedLink: null }));
    expect(root.querySelector('.pending-banner')?.textContent).toContain('movie.torrent');
    expect(root.querySelector('[data-action="push"]')?.hasAttribute('disabled')).toBe(false);
  });

  it('悬浮窗开关反映状态', () => {
    document.body.innerHTML = '<main id="d"></main>';
    const root = document.querySelector('#d') as HTMLElement;
    render(root, view({ floatButton: false }));
    expect(root.querySelector('[data-toggle-float]')?.hasAttribute('checked')).toBe(false);
  });

  it('emptyForm 默认 qBittorrent', () => {
    expect(emptyForm().kind).toBe('qbittorrent');
    expect(emptyForm().id).toBeNull();
  });

  it('renderDownloaderSettings 在有悬浮待推送任务时显示下载器与目录选择卡片', () => {
    document.body.innerHTML = '<main id="d"></main>';
    const root = document.querySelector('#d') as HTMLElement;
    root.innerHTML = renderDownloaderSettings(view({
      pending: { filename: 'movie.torrent', host: 'pt.example' },
      pendingCount: 3,
      pendingPrompt: '检测到多个下载器且未设置默认下载器',
    }));
    expect(root.querySelector('[data-action="confirm-float-push"]')?.textContent).toContain('确认下载');
    expect(root.textContent).toContain('3 个种子');
    expect(root.textContent).toContain('检测到多个下载器且未设置默认下载器');

    root.innerHTML = renderDownloaderSettings(view({ pending: null, results: [] }));
    expect(root.querySelector('[data-action="confirm-float-push"]')).toBeNull();
  });

  it('下载目录选择器同时显示目录名称与具体路径', () => {
    document.body.innerHTML = '<main id="d"></main>';
    const root = document.querySelector('#d') as HTMLElement;
    const withDirs: DownloaderServer = {
      ...qbit,
      defaultDirectory: '/downloads/default',
      directories: [
        { name: '电影', path: '/volume1/movies' },
        { name: '剧集', path: '/volume1/tv' },
      ],
    };
    root.innerHTML = renderDownloaderSettings(view({
      servers: [withDirs],
      selectedIds: ['q1'],
      pending: { filename: 'movie.torrent', host: 'pt.example' },
    }));
    const text = root.querySelector('[data-dir-pick]')?.textContent ?? '';
    expect(text).toContain('默认目录 (/downloads/default)');
    expect(text).toContain('电影 · /volume1/movies');
    expect(text).toContain('剧集 · /volume1/tv');
  });
});
