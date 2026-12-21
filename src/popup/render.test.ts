import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderPopup, type PopupActions, type PopupState } from './render';
import type { AggregatedStats } from '../domain/site-store';

function stats(overrides: Partial<AggregatedStats> = {}): AggregatedStats {
  return { count: 3, enabledCount: 2, uploaded: '5.00 TB', downloaded: '1.20 TB', seedingCount: 42, seedingVolume: '18.5 GB', ...overrides };
}

function actions(): PopupActions {
  return { onOpenSettings: vi.fn(), onRefresh: vi.fn() };
}

let root: HTMLElement;

beforeEach(() => {
  document.body.innerHTML = '<main id="app"></main>';
  root = document.querySelector('#app') as HTMLElement;
});

describe('popup dashboard', () => {
  it('shows the Pocket Evo header, site status, four stats, and the manager entry', () => {
    renderPopup(root, { kind: 'ready', stats: stats() }, actions());
    expect(root.querySelector('.dash-brand strong')?.textContent).toBe('ReelEvo');
    const cells = [...root.querySelectorAll('.stat-cell')].map((cell) => cell.textContent);
    expect(cells.some((text) => text?.includes('总上传量') && text?.includes('5 TB'))).toBe(true);
    expect(cells.some((text) => text?.includes('总下载量') && text?.includes('1.2 TB'))).toBe(true);
    expect(cells.some((text) => text?.includes('总做种数') && text?.includes('42'))).toBe(true);
    expect(cells.some((text) => text?.includes('总做种体积') && text?.includes('18.5 GB'))).toBe(true);
    expect(root.querySelector('.site-summary')?.textContent).toContain('2 / 3');
    const more = root.querySelector<HTMLButtonElement>('[data-action="open-settings"]');
    expect(more?.textContent).toContain('打开站点管理');
  });

  it('统计数字按统一规则展示：小数 1 位、整数不带小数点', () => {
    renderPopup(root, { kind: 'ready', stats: stats({ uploaded: '5.88 TiB', downloaded: '262.46 GiB', seedingVolume: '0.00 B' }) }, actions());
    const cells = [...root.querySelectorAll('.stat-cell')].map((cell) => cell.textContent);
    expect(cells.some((text) => text?.includes('总上传量') && text?.includes('5.9 TiB'))).toBe(true);
    expect(cells.some((text) => text?.includes('总下载量') && text?.includes('262.5 GiB'))).toBe(true);
    expect(cells.some((text) => text?.includes('总做种体积') && text?.includes('0 B'))).toBe(true);
  });

  it('opens settings on click', () => {
    const handlers = actions();
    renderPopup(root, { kind: 'ready', stats: stats() }, handlers);
    root.querySelector<HTMLButtonElement>('[data-action="open-settings"]')?.click();
    expect(handlers.onOpenSettings).toHaveBeenCalledOnce();
  });

  it('shows a loading state', () => {
    renderPopup(root, { kind: 'loading' }, actions());
    expect(root.textContent).toContain('加载统计');
    expect(root.querySelector('[data-action="open-settings"]')).toBeNull();
  });

  it('shows an error state with retry', () => {
    const handlers = actions();
    renderPopup(root, { kind: 'error', message: '读取失败' }, handlers);
    expect(root.textContent).toContain('读取失败');
    root.querySelector<HTMLButtonElement>('[data-action="refresh"]')?.click();
    expect(handlers.onRefresh).toHaveBeenCalledOnce();
  });

  it('empty library shows zeroed stats', () => {
    renderPopup(root, { kind: 'ready', stats: stats({ count: 0, enabledCount: 0, uploaded: '0 B', downloaded: '0 B', seedingCount: 0, seedingVolume: '0 B' }) }, actions());
    const cells = [...root.querySelectorAll('.stat-cell')].map((cell) => cell.textContent);
    expect(root.querySelector('.site-summary')?.textContent).toContain('0 / 0');
  });
});
