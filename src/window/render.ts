/** 独立窗口整体渲染：左侧功能菜单 + 右侧内容区。 */

import type { StoredSite } from '../domain/site-store';
import { aggregateStats } from '../domain/site-store';
import { tidyStatValue } from '../domain/size';
import { isNewerVersion } from '../domain/update-check';
import type { SectionId, SitesTabId, WindowState } from './state';
import { attr, escapeHtml } from './html';
import { brandLogo, icon } from './icons';
import { importPanel } from './panel-import';
import { searchPanel } from './panel-search';
import { draftPanel } from './panel-draft';
import { sitesListPanel } from './panel-sites';
import { downloaderPanel } from './panel-downloader';
import { aboutPanel, backupPanel } from './panel-backup';
import { appearancePanel, logsPanel, nativePanel, searchPerfPanel, tmdbSettingsPanel } from './panel-settings';

const SECTIONS: Array<{ id: SectionId; label: string; icon: string }> = [
  { id: 'sites', label: '站点管理', icon: 'sites' },
  { id: 'search', label: '聚合搜索', icon: 'search' },
  { id: 'settings', label: '系统设置', icon: 'settings' },
  { id: 'backup', label: '备份恢复', icon: 'archive' },
  { id: 'about', label: '关于', icon: 'info' },
];

/** 扩展版本号：品牌区展示，用于确认 Safari 加载的是哪次构建 */
function extensionVersion(): string {
  try {
    if (typeof chrome === 'undefined' || !chrome.runtime?.getManifest) return '';
    return chrome.runtime.getManifest().version ?? '';
  } catch {
    return '';
  }
}

const SITES_TABS: Array<{ id: SitesTabId; label: string; icon: string }> = [
  { id: 'list', label: '站点列表', icon: 'sites' },
  { id: 'import', label: '一键导入', icon: 'history' },
  { id: 'draft', label: '扫码添加', icon: 'qr' },
];

function sectionTitle(state: WindowState): { title: string; subtitle: string } {
  if (state.section === 'sites') {
    const enabled = state.sites.filter((site: StoredSite) => site.enabled).length;
    return { title: '站点管理', subtitle: `${state.sites.length} 个站点 · ${enabled} 个已启用` };
  }
  if (state.section === 'search') {
    return { title: '聚合搜索', subtitle: '' };
  }
  if (state.section === 'settings') {
    return { title: '系统设置', subtitle: '' };
  }
  if (state.section === 'backup') return { title: '备份恢复', subtitle: '' };
  return { title: '关于', subtitle: '' };
}

function menu(state: WindowState): string {
  const stats = aggregateStats(state.sites);
  const currentVersion = extensionVersion();
  const hasUpdate = isNewerVersion(state.updateInfo?.version, currentVersion);
  const items = SECTIONS.map((section) => {
    const active = state.section === section.id;
    const badge = section.id === 'about' && hasUpdate ? '新' : '';
    const badgeCls = section.id === 'about' && hasUpdate ? ' class="update-badge"' : '';
    return `<button type="button" class="menu-item${active ? ' on' : ''}" data-section="${section.id}" aria-current="${active}">
      ${icon(section.icon)}<span>${escapeHtml(section.label)}</span>${badge ? `<em${badgeCls}>${escapeHtml(badge)}</em>` : ''}
    </button>`;
  }).join('');
  return `<aside class="win-side">
    <div class="win-brand"><span class="win-mark" aria-hidden="true">${brandLogo()}</span><div class="win-brand-text"><strong>ReelEvo</strong><span class="win-brand-sub">站点管理${extensionVersion() ? `<span class="win-version" data-action="version-tap">v${escapeHtml(extensionVersion())}</span>` : ''}</span></div>
      <button type="button" class="icon-button win-nav-toggle" data-action="toggle-nav" title="隐藏左侧菜单栏" aria-label="隐藏左侧菜单栏">${icon('navHide')}</button>
    </div>
    <nav class="win-menu">${items}</nav>
    <div class="win-side-foot">
      <span class="side-stat"><b>${icon('upload')}总上传量</b><strong>${escapeHtml(tidyStatValue(stats.uploaded))}</strong></span>
      <span class="side-stat"><b>${icon('download')}总下载量</b><strong>${escapeHtml(tidyStatValue(stats.downloaded))}</strong></span>
    </div>
  </aside>`;
}

function topActions(state: WindowState): string {
  if (state.section === 'sites') return '';
  return `<button type="button" class="ghost" data-action="reload-all" title="重新载入站点与下载器">${icon('refresh')}刷新</button>`;
}

function subTabs(state: WindowState): string {
  if (state.section === 'settings') {
    const tabs = [
      { id: 'downloader', label: '下载器设置', icon: 'plug' },
      { id: 'tmdb', label: 'API 设置', icon: 'film' },
      { id: 'search', label: '搜索设置', icon: 'search' },
      { id: 'appearance', label: '外观设置', icon: 'sun' },
      { id: 'logs', label: '运行日志', icon: 'info' },
      ...(state.nativeDebugUnlocked || state.settingsTab === 'native'
        ? [{ id: 'native', label: 'Native 自检', icon: 'plug' }]
        : []),
    ];
    return `<nav class="subtabs">${tabs.map((tab) => `<button type="button" class="subtab${state.settingsTab === tab.id ? ' on' : ''}" data-settings-tab="${tab.id}" aria-current="${state.settingsTab === tab.id}">${icon(tab.icon)}<span>${tab.label}</span></button>`).join('')}</nav>`;
  }
  if (state.section !== 'sites') return '';
  const tabs = SITES_TABS.map((tab) => {
    const active = state.sitesTab === tab.id;
    return `<button type="button" class="subtab${active ? ' on' : ''}" data-sites-tab="${tab.id}" aria-current="${active}">${icon(tab.icon)}<span>${escapeHtml(tab.label)}</span></button>`;
  }).join('');
  return `<nav class="subtabs">${tabs}</nav>`;
}

function sectionBody(state: WindowState): string {
  if (state.section === 'sites') {
    if (state.sitesTab === 'list') return sitesListPanel(state);
    if (state.sitesTab === 'import') return importPanel(state);
    if (state.sitesTab === 'draft') return draftPanel(state);
    return sitesListPanel(state);
  }
  if (state.section === 'search') return searchPanel(state);
  if (state.section === 'settings') {
    if (state.settingsTab === 'search') return searchPerfPanel(state);
    if (state.settingsTab === 'appearance') return appearancePanel(state);
    if (state.settingsTab === 'logs') return logsPanel(state);
    if (state.settingsTab === 'native') return nativePanel(state);
    return state.settingsTab === 'tmdb' ? tmdbSettingsPanel(state) : downloaderPanel(state);
  }
  if (state.section === 'backup') return backupPanel(state);
  return aboutPanel(state);
}

export function windowHtml(state: WindowState): string {
  const { title, subtitle } = sectionTitle(state);
  const currentVersion = extensionVersion();
  const update = state.updateInfo && isNewerVersion(state.updateInfo.version, currentVersion)
    && state.updateDismissedVersion !== state.updateInfo.version
    ? state.updateInfo
    : null;
  const updateBanner = update
    ? `<div class="update-banner" role="status">
        <div class="update-banner-copy">
          <strong>发现新版本 v${escapeHtml(update.version)}</strong>
          ${update.notes ? `<span>${escapeHtml(update.notes)}</span>` : '<span>可前往 GitHub Releases 下载最新版本</span>'}
        </div>
        <div class="update-banner-actions">
          <a class="primary update-link" data-ext-link href="${attr(update.htmlUrl)}" target="_blank" rel="noreferrer">前往下载</a>
          <button type="button" class="ghost" data-action="dismiss-update">忽略此版本</button>
        </div>
      </div>`
    : '';
  const message = state.message
    ? `<div class="banner" role="status">${escapeHtml(state.message)}<button type="button" class="icon-button" data-action="dismiss-message" aria-label="关闭提示">${icon('close')}</button></div>`
    : '';
  const toast = state.toast
    ? `<div class="toast-pill" role="status" aria-live="polite" data-toast-pill>${icon('check')}<span>${escapeHtml(state.toast)}</span></div>`
    : '';
  const backdrop = state.searchCompleted
    ? state.searchHits.find((hit) => typeof hit.backdropUrl === 'string' && /^https:\/\/image\.tmdb\.org\/t\/p\//.test(hit.backdropUrl))?.backdropUrl
    : undefined;
  return `<div class="win-shell${state.ready ? '' : ' loading'}${state.navHidden ? ' nav-hidden' : ''}">
    ${toast}
    ${backdrop ? `<img class="win-backdrop" src="${attr(backdrop)}" alt="" aria-hidden="true">` : ''}
    ${menu(state)}
    ${state.navHidden ? `<button type="button" class="win-nav-restore" data-action="toggle-nav" title="显示左侧菜单栏" aria-label="显示左侧菜单栏">${icon('navShow')}</button>` : ''}
    <main class="win-main">
      <header class="win-top">
        <div class="win-top-title"><h1>${escapeHtml(title)}</h1>${subtitle ? `<span>${escapeHtml(subtitle)}</span>` : ''}</div>
        ${topActions(state)}
      </header>
      ${updateBanner}
      ${message}
      ${subTabs(state)}
      <div class="win-content" data-content data-view="${state.section}/${state.section === 'sites' ? state.sitesTab : state.section === 'settings' ? state.settingsTab : ''}">${state.ready ? sectionBody(state) : '<p class="empty-hint">载入中…</p>'}</div>
    </main>
  </div>`;
}

export function renderWindow(root: HTMLElement, state: WindowState): void {
  const previous = root.querySelector<HTMLElement>('[data-content]');
  const scrollTop = previous?.scrollTop ?? 0;
  const scrollLeft = previous?.scrollLeft ?? 0;
  const previousView = previous?.dataset.view;
  // 内部滚动容器（如站点多选列表）自带 overflow，重绘会整体重建导致滚动跳回顶部；
  // 用稳定的 data-scroll-key 在重绘前后记住并恢复，避免「选一个站点就弹回顶部」。
  const innerScroll = new Map<string, { top: number; left: number }>();
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-scroll-key]'))) {
    const key = el.dataset.scrollKey;
    if (key) innerScroll.set(key, { top: el.scrollTop, left: el.scrollLeft });
  }
  root.innerHTML = windowHtml(state);
  const content = root.querySelector<HTMLElement>('[data-content]');
  if (content && content.dataset.view === previousView) {
    content.scrollTop = scrollTop;
    content.scrollLeft = scrollLeft;
  }
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-scroll-key]'))) {
    const saved = innerScroll.get(el.dataset.scrollKey ?? '');
    if (saved) {
      el.scrollTop = saved.top;
      el.scrollLeft = saved.left;
    }
  }
}

export { SECTIONS, SITES_TABS, attr };
