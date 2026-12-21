/** 站点管理子面板：站点列表 + 一键读取。 */

import { isSiteStaleForRead, siteIconUrl, siteOrigin, siteTagLabels, type StoredSite } from '../domain/site-store';
import { tidyStatValue } from '../domain/size';
import { siteTagDisplayName } from '../domain/site-tags';
import type { SiteSortKey, WindowState } from './state';
import { attr, escapeHtml, formatTime, hostOf } from './html';
import { icon } from './icons';
import { siteTypeLabel } from './site-label';

/** 站点的可筛选标签：统一英文（中文分类在此归一，不再中英混排） */
function siteTagValues(site: StoredSite): string[] {
  return siteTagLabels(site);
}

const SITE_CATEGORY_FILTERS = [
  { value: '', label: '全部' },
  { value: 'MOVIE', label: '电影' },
  { value: 'TV', label: '剧集' },
  { value: 'MUSIC', label: '音乐' },
  { value: 'GAME', label: '游戏' },
  { value: 'SOFTWARE', label: '软件' },
  { value: '9KG', label: '9KG' },
] as const;

function matchesSiteCategory(site: StoredSite, category: string): boolean {
  const tags = siteTagValues(site);
  if (!category) return true;
  return tags.includes(category);
}

/** 标签 chip 的 data 属性名：站点列表用 data-tag-filter，一键读取用 data-read-tag-filter */
function tagChipAttr(prefix: 'tag' | 'read'): string {
  return prefix === 'read' ? 'data-read-tag-filter' : 'data-tag-filter';
}

function tagChip(state: WindowState, value: string, prefix: 'tag' | 'read' = 'tag'): string {
  const on = prefix === 'read' ? state.readTagFilter === value : state.siteTagFilter === value;
  return `<button type="button" class="chip tag${on ? ' on' : ''}" ${tagChipAttr(prefix)}="${attr(value)}" title="筛选「${attr(value)}」同类站点" aria-pressed="${on}">${escapeHtml(value)}</button>`;
}

function tagChips(state: WindowState, site: StoredSite): string {
  const tags = siteTagLabels(site);
  const parts = tags.map((tag) => tagChip(state, tag));
  if (site.meta?.dead) parts.push('<span class="chip dead">已失效</span>');
  if (parts.length === 0) return '<span class="muted">暂无标签</span>';
  const expanded = state.expandedSiteTags.includes(site.id);
  const count = parts.length;
  const className = count === 4 ? 'count-4' : count === 5 ? 'count-5' : count === 6 ? 'count-6' : count > 6 ? 'count-many' : 'count-few';
  if (count <= 6) {
    const spacer = count === 5 ? '<span class="site-tag-spacer" aria-hidden="true"></span>' : '';
    const ordered = count === 5 ? [...parts.slice(0, 2), spacer, ...parts.slice(2)] : parts;
    return `<div class="site-tag-grid ${className}">${ordered.join('')}</div>`;
  }
  if (expanded) {
    return `<div class="site-tag-grid ${className} expanded">${parts.join('')}<button type="button" class="chip more" data-toggle-site-tags="${attr(site.id)}" aria-expanded="true">收起</button></div>`;
  }
  const hidden = count - 5;
  return `<div class="site-tag-grid ${className}">${parts.slice(0, 5).join('')}<button type="button" class="chip more" data-toggle-site-tags="${attr(site.id)}" aria-expanded="false" title="展开另外 ${hidden} 个标签">+${hidden}</button></div>`;
}

type ReadResult = { ok: boolean; message: string; at?: number };

/** 最近一次读取结果：优先本次会话的实时结果，回退到持久化的 lastRead */
function lastReadOf(state: WindowState, site: StoredSite): ReadResult | undefined {
  return state.read.results[site.id] ?? site.lastRead;
}

/** 站点可用状态：已失效 / 可用 / 不可用 / 未检测（据探测标记、读取结果与统计） */
function siteStatus(state: WindowState, site: StoredSite): { label: string; kind: string; hint: string } {
  if (site.meta?.dead) return { label: '已失效', kind: 'dead', hint: 'PT-depiler 标记该站已失效，可能无法访问' };
  const result = lastReadOf(state, site);
  if (result) {
    return result.ok
      ? { label: '可用', kind: 'ok', hint: `最近一次读取成功 · ${formatTime(result.at)}` }
      : { label: '不可用', kind: 'fail', hint: `读取失败：${result.message} · ${formatTime(result.at)}` };
  }
  if (site.stats) return { label: '可用', kind: 'ok', hint: '已成功读取过统计' };
  return { label: '未检测', kind: 'idle', hint: '尚未读取，点「读取」检测可用性与统计' };
}

/** 登录凭据状态：Safari 扩展页 fetch 不带浏览器 Cookie，
 *  没有本地凭据的站读取时必然回到登录页（或 403），提前在列表里暴露出来 */
function credentialState(site: StoredSite): { label: string; kind: string; hint: string } {
  if (site.cookie?.trim()) {
    return { label: '有 Cookie', kind: 'ok', hint: '已保存登录 Cookie，读取统计时随请求发送' };
  }
  if (site.token?.trim() || site.passkey?.trim() || site.webToken?.trim()) {
    return { label: '有凭据', kind: 'ok', hint: '已保存令牌 / 通行证类凭据' };
  }
  return {
    label: '无 Cookie',
    kind: 'warn',
    hint: '未保存登录凭据：Safari 扩展不会自动携带浏览器 Cookie，读取会回到登录页或被 403，请用「扫码添加」重新导入该站',
  };
}

/** 标签筛选栏：汇总所有站点标签，点击筛选同类站点。
 *  prefix 区分作用域（tag = 站点列表，read = 一键读取），两处各筛各的、互不干扰 */
function tagFilterBar(state: WindowState, prefix: 'tag' | 'read' = 'tag'): string {
  const pool = prefix === 'read' ? state.sites.filter((site) => site.enabled) : state.sites;
  const counts = new Map<string, number>();
  for (const site of pool) {
    for (const value of siteTagValues(site)) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  if (counts.size === 0) return '';
  const chips = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
    .map(([value, count]) => {
      const on = prefix === 'read' ? state.readTagFilter === value : state.siteTagFilter === value;
      return `<button type="button" class="chip tag${on ? ' on' : ''}" ${tagChipAttr(prefix)}="${attr(value)}" aria-pressed="${on}" title="筛选「${attr(value)}」同类站点">${escapeHtml(value)} <em>${count}</em></button>`;
    }).join('');
  const active = prefix === 'read' ? state.readTagFilter : state.siteTagFilter;
  const clear = active
    ? `<button type="button" class="link" data-action="clear-${prefix === 'read' ? 'read-' : ''}tag-filter">清除「${escapeHtml(active)}」×</button>`
    : '';
  return `<div class="tag-filter-bar"><span class="fchip-label">标签</span><div class="fchip-list">${chips}</div>${clear}</div>`;
}

function approxSizeBytes(raw: string | undefined): number {
  if (!raw) return 0;
  const m = raw.replace(/,/g, '').match(/([\d.]+)\s*([KMGTPE]?i?B)/i);
  if (!m) return 0;
  const num = parseFloat(m[1] ?? '0');
  if (!Number.isFinite(num) || num <= 0) return 0;
  const unit = (m[2] ?? 'B').toUpperCase();
  const power = unit.startsWith('P') ? 5 : unit.startsWith('T') ? 4 : unit.startsWith('G') ? 3 : unit.startsWith('M') ? 2 : unit.startsWith('K') ? 1 : 0;
  return num * (1024 ** power);
}

function statsBlock(site: StoredSite): string {
  const stats = site.stats;
  if (!stats) {
    return `<div class="site-stat-grid empty"><span class="site-stat-empty">未读取</span></div>
      <div class="site-stat-mobile empty"><div class="stat-mob-row"><span class="site-stat-empty">暂未读取站点数据</span></div><div class="stat-mob-bar idle"><span></span></div></div>`;
  }
  const downVal = tidyStatValue(stats.downloaded)?.trim() || '0 B';
  const upVal = tidyStatValue(stats.uploaded)?.trim() || '0 B';
  const ratioVal = tidyStatValue(stats.ratio)?.trim() || '—';
  const seeding = stats.seedingCount != null ? `${stats.seedingCount} 个` : undefined;
  const items: Array<[string, string | undefined]> = [
    ['下载', tidyStatValue(stats.downloaded)],
    ['上传', tidyStatValue(stats.uploaded)],
    ['分享率', tidyStatValue(stats.ratio)],
    ['做种', seeding],
  ];
  const icons = ['download', 'upload', 'star', 'sites'];
  const upBytes = approxSizeBytes(stats.uploaded);
  const downBytes = approxSizeBytes(stats.downloaded);
  const totalBytes = upBytes + downBytes;
  const upPct = totalBytes > 0 ? Math.min(94, Math.max(8, Math.round((upBytes / totalBytes) * 100))) : 50;
  const downPct = 100 - upPct;
  const mobileBlock = `<div class="site-stat-mobile">
    <div class="stat-mob-row">
      <div class="stat-mob-left">
        <span class="stat-mob-up"><i>↑</i><strong>${escapeHtml(upVal)}</strong></span>
        <span class="stat-mob-down"><i>↓</i><strong>${escapeHtml(downVal)}</strong></span>
      </div>
      <div class="stat-mob-right">
        <span class="stat-mob-ratio">分享率 <b>${escapeHtml(ratioVal)}</b></span>
        ${stats.seedingCount != null ? `<span class="stat-mob-seed">做种 <b>${stats.seedingCount}</b></span>` : ''}
      </div>
    </div>
    <div class="stat-mob-bar" aria-hidden="true">
      <span class="bar-up" style="width:${upPct}%"></span>
      <span class="bar-down" style="width:${downPct}%"></span>
    </div>
  </div>`;
  return `<div class="site-stat-grid">${items.map(([label, value], index) => `<span title="${escapeHtml(label)}"><i>${icon(icons[index] ?? 'sites')}</i><em>${escapeHtml(value?.trim() || '—')}</em></span>`).join('')}</div>${mobileBlock}`;
}

function normHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, '');
}

const SORT_OPTIONS: Array<{ value: SiteSortKey; label: string }> = [
  { value: 'default', label: '导入顺序' },
  { value: 'name', label: '站点名称' },
  { value: 'address', label: '地址' },
  { value: 'type', label: '类型' },
  { value: 'status', label: '状态' },
  { value: 'created', label: '添加时间' },
];

/** 一键读取列表的排序项：读取场景只关心「按名称」与「按导入时间」，地址 / 类型 / 状态用不到 */
const READ_SORT_OPTIONS: Array<{ value: SiteSortKey; label: string }> = [
  { value: 'name', label: '站点名称' },
  { value: 'created', label: '导入时间' },
];

/** 按排序字段 + 方向重排站点；statusLabel 由调用方给（状态列文案依赖各自面板的上下文） */
function sortSitesBy(sites: StoredSite[], key: SiteSortKey, desc: boolean, statusLabel: (site: StoredSite) => string): StoredSite[] {
  if (key === 'default') return sites;
  const direction = desc ? -1 : 1;
  const value = (site: StoredSite): string | number => {
    switch (key) {
      case 'name': return site.name;
      case 'address': return hostOf(site.address);
      case 'type': return siteTypeLabel(site);
      case 'status': return statusLabel(site);
      case 'created': return site.createdAt;
      default: return 0;
    }
  };
  return [...sites].sort((a, b) => {
    const left = value(a);
    const right = value(b);
    const result = typeof left === 'number' && typeof right === 'number'
      ? left - right
      : String(left).localeCompare(String(right), 'zh-CN');
    return result * direction;
  });
}

function sortSites(state: WindowState, sites: StoredSite[]): StoredSite[] {
  return sortSitesBy(sites, state.siteSort, state.siteSortDesc, (site) => siteStatus(state, site).label);
}

function sortHeader(state: WindowState, label: string, key: SiteSortKey, area: string): string {
  const active = state.siteSort === key;
  const arrow = active ? (state.siteSortDesc ? ' ↓' : ' ↑') : '';
  return `<div class="site-cell site-col-${area}"><button type="button" class="site-sort-header${active ? ' on' : ''}" data-site-sort="${key}" title="按${label}排序">${escapeHtml(label)}${arrow}</button></div>`;
}

/** 表头静态列（不可排序） */
function headCell(label: string, area: string): string {
  return `<div class="site-cell site-col-${area}"><span class="site-sort-header static">${escapeHtml(label)}</span></div>`;
}

function siteLogo(site: StoredSite): string {
  const host = hostOf(site.address);
  const origin = siteOrigin(site);
  const letter = (site.name.trim()[0] ?? host[0] ?? 'P').toUpperCase();
  const source = site.iconDataUrl ? attr(site.iconDataUrl) : attr(siteIconUrl(origin));
  return `<span class="site-logo" data-letter="${attr(letter)}"><img src="${source}" alt="" loading="lazy" onerror="this.remove()"></span>`;
}

/** 站点可用域名/镜像（meta.hosts ∪ 当前地址），多于一个才给切换 */
function domainOptions(site: StoredSite): { hosts: string[]; multiple: boolean } {
  const current = hostOf(site.address);
  const set = new Set<string>([current, ...(site.meta?.hosts ?? [])].filter(Boolean));
  return { hosts: [...set], multiple: set.size > 1 };
}

function siteRow(state: WindowState, site: StoredSite): string {
  const result = state.read.results[site.id];
  const busy = state.read.busy && state.read.current === site.id;
  const domains = domainOptions(site);
  const status = siteStatus(state, site);
  const cred = credentialState(site);
  const domainSelect = domains.multiple
    ? `<select class="site-domain" data-site-domain="${site.id}" title="切换域名 / 镜像">${domains.hosts.map((host) => `<option value="${attr(host)}"${normHost(host) === normHost(hostOf(site.address)) ? ' selected' : ''}>${escapeHtml(host)}</option>`).join('')}</select>`
    : '';
  return `<div class="site-row${site.enabled ? '' : ' off'}" data-site-card="${site.id}">
    <div class="site-cell site-col-main">
      <div class="site-card-title">
        ${siteLogo(site)}
        <div class="site-card-names"><div class="site-name-line"><a class="site-name-link" data-ext-link href="${attr(site.address)}" target="_blank" rel="noreferrer" title="在新标签页打开 ${attr(site.name)}">${escapeHtml(site.name)}</a><span class="badge status site-inline-status ${status.kind}" title="${attr(status.hint)}">${escapeHtml(status.label)}</span></div>
      <div class="site-addr-row">
        <button type="button" class="site-addr" data-action="open-site" data-url="${attr(site.address)}" title="在新标签页打开站点">${escapeHtml(hostOf(site.address))}</button>
        ${domainSelect}
      </div>
        </div>
      </div>
    </div>
    <div class="site-cell site-col-status">
      <div class="site-status-group">
        <span class="badge status ${status.kind}" title="${attr(status.hint)}">${escapeHtml(status.label)}</span>
        <span class="site-credential-indicator ${cred.kind}" title="${attr(cred.hint)}" aria-label="${attr(cred.label)}"></span>
        <label class="switch site-row-switch" title="${site.enabled ? '停用站点' : '启用站点'}"><input type="checkbox" data-toggle-site="${site.id}" ${site.enabled ? 'checked' : ''} aria-label="${site.enabled ? '停用' : '启用'} ${attr(site.name)}"><span></span></label>
        ${result ? `<span class="site-row-note ${result.ok ? 'ok' : 'fail'}" title="${attr(result.message)}">${escapeHtml(result.message)}</span>` : ''}
        ${status.kind === 'dead' ? `<span class="site-row-note fail" title="${attr(status.hint)}">站点可能无法访问</span>` : ''}
      </div>
    </div>
    <div class="site-cell site-col-type"><span class="badge soft" title="站点详细类型">${escapeHtml(siteTypeLabel(site))}</span></div>
    <div class="site-cell site-col-tags"><div class="site-tags">${tagChips(state, site)}</div></div>
    <div class="site-cell site-col-stats">${statsBlock(site)}</div>
    <div class="site-cell site-col-actions">
      <button type="button" class="ghost site-action-icon" data-action="read-site" data-site-id="${site.id}" ${busy ? 'disabled' : ''} aria-label="${busy ? '正在读取' : '读取'} ${attr(site.name)}" title="${busy ? '读取中…' : '读取站点数据'}">${icon('refresh')}</button>
      <button type="button" class="ghost site-action-icon" data-action="to-qr" data-site-id="${site.id}" aria-label="为 ${attr(site.name)} 生成二维码" title="生成二维码">${icon('qr')}</button>
      <button type="button" class="ghost site-action-icon" data-action="edit-site" data-site-id="${site.id}" aria-label="编辑 ${attr(site.name)}" title="编辑站点">${icon('edit')}</button>
      <button type="button" class="ghost site-action-icon danger" data-action="delete-site" data-site-id="${site.id}" aria-label="删除 ${attr(site.name)}" title="删除站点">${icon('trash')}</button>
    </div>
  </div>`;
}

export function sitesListPanel(state: WindowState): string {
  const keyword = state.siteQuery.trim().toLowerCase();
  const tag = state.siteTagFilter;
  let sites = state.sites;
  if (keyword) {
    sites = sites.filter((site) => site.name.toLowerCase().includes(keyword)
      || site.address.toLowerCase().includes(keyword)
      || (site.meta?.aka ?? []).some((aka) => aka.toLowerCase().includes(keyword)));
  }
  if (tag) sites = sites.filter((site) => matchesSiteCategory(site, tag));
  sites = sortSites(state, sites);
  const empty = state.sites.length === 0
    ? '站点库为空：用「一键导入」探测站点，或在「扫码添加」里手动添加。'
    : tag ? `没有带「${escapeHtml(tag)}」标签的站点。` : '没有匹配的站点。';
  const enabledCount = state.sites.filter((site) => site.enabled).length;
  const staleCount = state.sites.filter((site) => isSiteStaleForRead(site)).length;
  const categoryChips = SITE_CATEGORY_FILTERS.map(({ value, label }) => {
    const on = (state.siteTagFilter ?? '') === value;
    return `<button type="button" class="site-category-chip${on ? ' on' : ''}" data-site-category="${value}" aria-pressed="${on}">${label}</button>`;
  }).join('');
  const tagOptions = [...new Set(state.sites.flatMap(siteTagValues))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const tagSelect = `<label class="site-tag-select"><select data-site-tag-select aria-label="按标签筛选"><option value=""${!state.siteTagFilter ? ' selected' : ''}>标签：全部</option>${tagOptions.map((value) => `<option value="${attr(value)}"${state.siteTagFilter === value ? ' selected' : ''}>标签：${escapeHtml(siteTagDisplayName(value))}</option>`).join('')}</select>${icon('chevron')}</label>`;
  const table = `<div class="site-table-scroll">
    <div class="site-table-wrap" data-scroll-key="site-table">
      <div class="site-table" role="table" aria-label="站点清单">
        <div class="site-head" role="row">
          ${sortHeader(state, '站点', 'name', 'main')}
          ${sortHeader(state, '状态', 'status', 'status')}
          ${sortHeader(state, '类型', 'type', 'type')}
          ${headCell('标签', 'tags')}
          ${headCell('数据', 'stats')}
          ${headCell('操作', 'actions')}
        </div>
        ${sites.map((site) => siteRow(state, site)).join('')}
      </div>
    </div>
    <div class="site-scroll-rail" data-site-scroll-rail hidden aria-hidden="true"><span class="site-scroll-thumb" data-site-scroll-thumb></span></div>
  </div>`;
  return `<div class="subpanel sites-list-panel">
    <div class="sites-list-heading"><h2>已连接站点</h2><p>集中查看站点状态、类型与个人数据</p></div>
    <div class="toolbar sites-toolbar">
      <label class="search-field sites-search">${icon('search')}<input type="search" data-site-query data-focus-key="site-query" placeholder="搜索站点名称、简称或地址" value="${attr(state.siteQuery)}"></label>
      ${tagSelect}
      <span class="site-list-count">显示 ${sites.length} / ${state.sites.length} 个站点</span>
      <div class="toolbar-actions">
        <button type="button" class="ghost" data-action="goto-import">${icon('download')}一键导入</button>
        <button type="button" class="ghost" data-action="read-stale" title="仅读取未成功或超过 12 小时未更新的启用站点" ${state.read.busy || staleCount === 0 ? 'disabled' : ''}>${icon('refresh')}<span class="desk-only-inline">仅</span>补读${staleCount > 0 ? `<span class="desk-only-inline"> (${staleCount})</span>` : ''}</button>
        <button type="button" class="ghost" data-action="read-enabled-all" title="同步所有已启用站点的状态和数据" ${state.read.busy || enabledCount === 0 ? 'disabled' : ''}>${icon('refresh')}${state.read.busy ? `<span class="desk-only-inline">读取中 </span>${state.read.done}/${state.read.total}` : '一键读取'}</button>
        <button type="button" class="primary" data-action="goto-draft">${icon('plus')}添加站点</button>
      </div>
    </div>
    <div class="site-category-row">${categoryChips}<span class="site-enabled-count">${enabledCount} 个已启用</span></div>
    ${table}
    ${sites.length === 0 ? `<p class="empty-hint">${empty}</p>` : ''}
  </div>`;
}

function readRow(state: WindowState, site: StoredSite, picked: boolean): string {
  const result = lastReadOf(state, site);
  const busy = state.read.busy && state.read.current === site.id;
  const kind = result ? (result.ok ? 'ok' : 'fail') : '';
  const status = busy ? '读取中…' : result ? `${result.ok ? '✓ ' : '✕ '}${result.message}` : '未读取';
  const when = !busy && result ? `<span class="read-row-time">${formatTime(result.at)}</span>` : '';
  return `<li class="read-row" data-read-row="${site.id}">
    <label class="page-check read-row-pick" title="勾选后参与一键读取"><input type="checkbox" data-read-pick="${site.id}" ${picked ? 'checked' : ''} ${state.read.busy ? 'disabled' : ''}><span></span></label>
    <a class="read-row-name" data-ext-link href="${attr(site.address)}" target="_blank" rel="noreferrer" title="在新标签页打开 ${attr(site.name)}">${escapeHtml(site.name)}</a>
    <span class="read-row-status ${kind}">${escapeHtml(status)}${when}</span>
    <button type="button" class="ghost read-row-btn" data-action="read-site" data-site-id="${site.id}" ${state.read.busy ? 'disabled' : ''} title="单独读取此站点">${busy ? '…' : '读取'}</button>
  </li>`;
}

/**
 * 一键读取的可见站点：按查找词（名称 / 地址 / 简称）过滤 → 标签筛选 → 只看待补读，
 * 最后按排序字段输出。渲染与「全选 / 清空」共用这一份——按钮作用范围必须和眼前
 * 看到的列表一致，否则带查找词时全选会静默改到一堆看不见的站点。
 */
export function visibleReadSites(state: WindowState): StoredSite[] {
  const enabled = state.sites.filter((site) => site.enabled);
  const keyword = state.readQuery.trim().toLowerCase();
  const matched = keyword
    ? enabled.filter((site) => site.name.toLowerCase().includes(keyword)
      || site.address.toLowerCase().includes(keyword)
      || (site.meta?.aka ?? []).some((aka) => aka.toLowerCase().includes(keyword)))
    : enabled;
  const tagged = state.readTagFilter ? matched.filter((site) => siteTagValues(site).includes(state.readTagFilter!)) : matched;
  // 待补读：尚无成功读取记录的站点（未读取或上次失败）
  const pending = state.readOnlyPending ? tagged.filter((site) => !lastReadOf(state, site)?.ok) : tagged;
  return sortSitesBy(pending, state.readSort, state.readSortDesc, (site) => siteStatus(state, site).label);
}

export function sitesReadPanel(state: WindowState): string {
  const readable = state.sites.filter((site) => site.enabled);
  const visible = visibleReadSites(state);
  const picked = new Set(state.readPicked ?? readable.map((site) => site.id));
  const pickedCount = readable.filter((site) => picked.has(site.id)).length;
  const allPicked = readable.length > 0 && pickedCount === readable.length;
  // 待补读：尚无成功读取记录的站点（未读取或上次失败）
  const needRead = readable.filter((site) => !lastReadOf(state, site)?.ok).length;
  const staleCount = readable.filter((site) => isSiteStaleForRead(site)).length;
  const summary = readable.length > 0
    ? `<div class="read-summary"><span class="pill ok">${readable.length - needRead} 个已读取</span><span class="pill ${needRead > 0 ? 'warn' : 'muted'}">${needRead} 个待补读</span></div>`
    : '';
  const progress = state.read.total > 0
    ? `<div class="progress"><div class="progress-bar" style="width:${Math.round((state.read.done / state.read.total) * 100)}%"></div></div><span class="progress-text">${state.read.done}/${state.read.total}</span>`
    : '';
  // 工具栏：查找 / 排序 / 只看待补读。查找框定宽不撑满（见 .read-search），排序只留名称与导入时间；
  // 勾选 / 取消全选统一交给上方主工具栏的「全选」，这里不再放重复的取消勾选 / 清空
  const readToolbar = `<div class="toolbar">
      <label class="search-field read-search">${icon('search')}<input type="search" data-read-query data-focus-key="read-query" placeholder="查找站点" value="${attr(state.readQuery)}"></label>
      <label class="site-sort-field"><span>排序</span><select data-read-sort>${READ_SORT_OPTIONS.map((option) => `<option value="${option.value}"${state.readSort === option.value ? ' selected' : ''}>${escapeHtml(option.label)}</option>`).join('')}</select></label>
      <button type="button" class="ghost site-sort-dir" data-action="toggle-read-sort-dir" title="切换升序/降序">${state.readSortDesc ? '降序 ↓' : '升序 ↑'}</button>
      <label class="page-check read-pending-toggle" title="只列出尚无成功读取记录的站点"><input type="checkbox" data-read-only-pending ${state.readOnlyPending ? 'checked' : ''}><span>只看待补读</span></label>
      <span class="site-list-count">列表 ${visible.length} / ${readable.length} 个</span>
    </div>`;
  return `<div class="subpanel">
    ${summary}
    <div class="toolbar">
      <button type="button" class="primary" data-action="read-all" ${state.read.busy || pickedCount === 0 ? 'disabled' : ''}>${state.read.busy ? '读取中…' : `读取选中 ${pickedCount} 个站点`}${icon('refresh')}</button>
      <button type="button" class="ghost" data-action="read-stale" title="仅读取未成功或超过 12 小时未更新的启用站点" ${state.read.busy || staleCount === 0 ? 'disabled' : ''}>仅补读 (${staleCount})</button>
      <button type="button" class="ghost" data-action="read-select-all" ${state.read.busy || readable.length === 0 ? 'disabled' : ''}>${allPicked ? '取消全选' : '全选'}</button>
      ${progress}
    </div>
    ${readable.length === 0 ? '<p class="empty-hint">没有启用的站点。</p>' : `${readToolbar}${tagFilterBar(state, 'read')}${visible.length === 0 ? '<p class="empty-hint">没有匹配的站点，换个关键词或清除筛选。</p>' : `<ul class="read-list">${visible.map((site) => readRow(state, site, picked.has(site.id))).join('')}</ul>`}`}
  </div>`;
}
