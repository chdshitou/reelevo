import type { AggregatedStats } from '../domain/site-store';
import { tidyStatValue } from '../domain/size';
import { brandLogo } from '../window/icons';

export type PopupState =
  | { kind: 'loading' }
  | { kind: 'ready'; stats: AggregatedStats }
  | { kind: 'error'; message: string };

export interface PopupActions {
  onOpenSettings: () => void;
  onRefresh: () => void;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

function icon(name: 'settings' | 'refresh'): string {
  const paths: Record<typeof name, string> = {
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/>',
  };
  return `<svg class="icon icon-${name}" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
}

function statCell(label: string, value: string): string {
  return `<div class="stat-cell"><span class="stat-label">${escapeHtml(label)}</span><span class="stat-value">${escapeHtml(value)}</span></div>`;
}

function recentSyncTime(timestamp: number | undefined): string {
  if (!timestamp || !Number.isFinite(timestamp)) return '暂无记录';
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, '0');
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const now = new Date();
  return date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate()
    ? time
    : `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${time}`;
}

function header(): string {
  const version = globalThis.chrome?.runtime?.getManifest?.().version;
  const subtitle = version ? `PT 站点管理 · v${escapeHtml(version)}` : 'PT 站点管理';
  return `<header class="dash-header">
    <div class="dash-brand"><span class="dash-mark" aria-hidden="true">${brandLogo()}</span><div><strong>ReelEvo</strong><span>${subtitle}</span></div></div>
    <button type="button" class="header-action" data-action="refresh" aria-label="刷新统计">${icon('refresh')}</button>
  </header>`;
}

function overviewHeading(): string {
  return `<div class="overview-heading"><h1>账户总览</h1><p>站点与数据统计</p></div>`;
}

function siteStatus(label: string, tone: 'ok' | 'loading' | 'error'): string {
  return `<span class="site-status ${tone}"><i aria-hidden="true"></i>${label}</span>`;
}

function readyView(stats: AggregatedStats): string {
  const count = String(stats.count);
  const enabled = Math.max(0, Math.min(stats.enabledCount, stats.count));
  const progressMax = Math.max(1, stats.count);
  return `<div class="shell dash-shell">
    ${header()}
    ${overviewHeading()}
    <section class="stat-grid">
      <div class="site-summary">
        <div class="site-summary-copy"><span>已启用站点</span>${siteStatus('运行正常', 'ok')}</div>
        <strong class="site-summary-count">${escapeHtml(stats.enabledCount)}<small> / ${escapeHtml(count)}</small></strong>
        <div class="site-progress" role="progressbar" aria-label="启用站点比例" aria-valuemin="0" aria-valuemax="${progressMax}" aria-valuenow="${enabled}"><span style="width:${stats.count ? Math.round(enabled / stats.count * 100) : 0}%"></span></div>
      </div>
      ${statCell('总上传量', tidyStatValue(stats.uploaded))}
      ${statCell('总下载量', tidyStatValue(stats.downloaded))}
      ${statCell('总做种数', String(stats.seedingCount))}
      ${statCell('总做种体积', tidyStatValue(stats.seedingVolume))}
    </section>
    <div class="recent-sync"><span>最近同步</span><time>${escapeHtml(recentSyncTime(stats.lastSyncedAt))}</time></div>
    <button type="button" class="primary dash-more" data-action="open-settings">打开站点管理</button>
  </div>`;
}

export function popupHtml(state: PopupState): string {
  if (state.kind === 'loading') {
    return `<div class="shell dash-shell">${header()}${overviewHeading()}<section class="stat-grid loading">${icon('refresh')}<span>加载统计…</span>${siteStatus('读取中', 'loading')}</section></div>`;
  }
  if (state.kind === 'error') {
    return `<div class="shell dash-shell">${header()}${overviewHeading()}<div class="error-status-row">${siteStatus('状态异常', 'error')}</div><p class="dash-error">${escapeHtml(state.message)}</p><button type="button" class="primary dash-more" data-action="refresh">重试</button></div>`;
  }
  return readyView(state.stats);
}

export function renderPopup(root: HTMLElement, state: PopupState, actions: PopupActions): void {
  root.innerHTML = popupHtml(state);
  root.querySelector<HTMLElement>('[data-action="open-settings"]')?.addEventListener('click', actions.onOpenSettings);
  root.querySelector<HTMLElement>('[data-action="refresh"]')?.addEventListener('click', actions.onRefresh);
}
