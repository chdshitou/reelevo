/** 一键导入面板：全站探测 / 书签文件 / 访问记录三种批量导入方式。 */

import { PTD_SITE_RECORDS } from '../domain/pt-depiler-data';
import type { PtdSiteRecord } from '../domain/pt-depiler';
import type { CandidateSite } from '../domain/site-import';
import { normalizeSiteTags } from '../domain/site-tags';
import type { ImportMethod, WindowState } from './state';
import { attr, escapeHtml, hostOf } from './html';
import { icon } from './icons';

const METHODS: Array<{ id: ImportMethod; label: string; icon: string }> = [
  { id: 'probe', label: '全站探测', icon: 'sites' },
  { id: 'bookmark', label: '书签文件', icon: 'bookmark' },
  { id: 'visited', label: '访问记录', icon: 'history' },
];

function normalize(host: string): string {
  return host.toLowerCase().replace(/^www\./, '');
}

/* ---------- 候选列表（书签 / 访问记录共用） ---------- */

function candidateRow(state: WindowState, candidate: CandidateSite): string {
  const picked = state.picked.includes(candidate.host);
  const chips = normalizeSiteTags(candidate.buckets).map((tag) => `<span class="chip bucket">${escapeHtml(tag)}</span>`).join('');
  const sourceTag = candidate.fromBookmark ? '<span class="chip soft">收藏夹</span>' : '';
  return `<li class="cand${candidate.alreadyImported ? ' imported' : ''}" data-cand="${attr(candidate.host)}">
    <label class="switch"><input type="checkbox" data-pick="${attr(candidate.host)}" ${picked ? 'checked' : ''} ${candidate.alreadyImported ? 'disabled' : ''}><span></span></label>
    <div class="cand-main">
      <div class="cand-title">
        <strong>${escapeHtml(candidate.name)}</strong>
        <span class="badge soft">${escapeHtml(candidate.schema || '未知架构')}</span>
        ${candidate.dead ? '<span class="chip dead">已失效</span>' : ''}
        ${candidate.alreadyImported ? '<span class="chip imported">已在站点库</span>' : ''}
        ${sourceTag}
      </div>
      <span class="cand-host">${escapeHtml(candidate.host)}</span>
      ${candidate.aka.length > 0 ? `<span class="cand-aka">别名：${escapeHtml(candidate.aka.join(' / '))}</span>` : ''}
      <span class="cand-tags">${chips || '<span class="muted">暂无分类</span>'}</span>
    </div>
  </li>`;
}

function candidateArea(state: WindowState, emptyHint: string): string {
  const picked = state.candidates.filter((candidate) => !candidate.alreadyImported && state.picked.includes(candidate.host));
  const list = state.candidates.length > 0
    ? `<ul class="cand-list">${state.candidates.map((candidate) => candidateRow(state, candidate)).join('')}</ul>`
    : `<p class="empty-hint">${emptyHint}</p>`;
  return `<div class="toolbar">
      <button type="button" class="ghost" data-action="pick-all" ${state.candidates.length === 0 ? 'disabled' : ''}>全选</button>
      <button type="button" class="primary" data-action="import-candidates" ${picked.length === 0 ? 'disabled' : ''}>导入所选 ${picked.length} 个${icon('plus')}</button>
    </div>
    ${list}`;
}

/* ---------- 全站探测 ---------- */

function probeRow(state: WindowState, record: PtdSiteRecord, importedHosts: Set<string>, isCustom: boolean): string {
  const picked = state.probePicked.includes(record.id);
  const imported = importedHosts.has(normalize(record.hosts[0] ?? record.id));
  const result = state.probeResults[record.id];
  const chips = normalizeSiteTags(record.buckets).map((tag) => `<span class="chip bucket">${escapeHtml(tag)}</span>`).join('');
  const status = imported
    ? '<span class="chip imported">已在站点库</span>'
    : result
      ? `<span class="chip ${result.ok ? 'ok' : 'dead'}">${escapeHtml(result.message)}</span>`
      : '';
  return `<li class="cand${imported ? ' imported' : ''}" data-probe="${attr(record.id)}">
    <label class="switch"><input type="checkbox" data-probe-pick="${attr(record.id)}" ${picked ? 'checked' : ''} ${imported ? 'disabled' : ''}><span></span></label>
    <div class="cand-main">
      <div class="cand-title">
        <strong>${escapeHtml(record.name)}</strong>
        <span class="badge soft">${escapeHtml(record.schema || '未知架构')}</span>
        ${isCustom ? '<span class="chip soft">自定义</span>' : ''}
        ${status}
        ${isCustom ? `<button type="button" class="ghost sm" data-remove-custom-catalog="${attr(record.id)}" title="从自定义清单移除">移除</button>` : ''}
      </div>
      <span class="cand-host">${escapeHtml(record.hosts.join(' / '))}</span>
      ${record.aka.length > 0 ? `<span class="cand-aka">别名：${escapeHtml(record.aka.join(' / '))}</span>` : ''}
      <span class="cand-tags">${chips || '<span class="muted">暂无分类</span>'}</span>
    </div>
  </li>`;
}

function customCatalogForm(state: WindowState): string {
  if (!state.customCatalogOpen) return '';
  return `<div class="card-block">
    <div class="card-block-head">
      <span class="card-block-title">添加站点</span>
      <button type="button" class="ghost" data-action="toggle-custom-catalog">收起</button>
    </div>
    <div class="form-grid">
      <label class="field"><span>名称</span><input type="text" data-custom-catalog-name placeholder="如 BlueBird"></label>
      <label class="field"><span>域名</span><input type="text" data-custom-catalog-host placeholder="bluebird-hd.org" spellcheck="false"></label>
      <label class="field"><span>架构</span><select data-custom-catalog-schema>
        <option value="NexusPHP">NexusPHP / TBDev</option>
        <option value="Gazelle">Gazelle</option>
        <option value="UNIT3D">UNIT3D</option>
        <option value="BtiTracker">BtiTracker / xbtit</option>
      </select></label>
      <label class="field"><span>标签（逗号分隔）</span><input type="text" data-custom-catalog-tags placeholder="电影,剧集"></label>
    </div>
    <div class="toolbar-actions" style="justify-content:flex-end;margin-top:10px;">
      <button type="button" class="ghost" data-action="toggle-custom-catalog">取消</button>
      <button type="button" class="primary" data-action="save-custom-catalog">保存</button>
    </div>
  </div>`;
}

function probeArea(state: WindowState): string {
  const importedHosts = new Set(state.sites.map((site) => normalize(hostOf(site.address))));
  const customIds = new Set(state.customCatalogSites.map((r) => r.id));
  const allRecords = [...state.customCatalogSites, ...PTD_SITE_RECORDS];
  const query = state.probeQuery.trim().toLowerCase();
  const records = allRecords
    .filter((record) => !record.dead)
    .filter((record) => {
      if (!query) return true;
      return record.name.toLowerCase().includes(query)
        || record.aka.some((aka) => aka.toLowerCase().includes(query))
        || record.hosts.some((host) => host.toLowerCase().includes(query));
    });
  const selectable = records.filter((record) => !importedHosts.has(normalize(record.hosts[0] ?? record.id)));
  const pickedCount = state.probePicked.filter((id) => selectable.some((record) => record.id === id)).length;
  const list = records.length > 0
    ? `<ul class="cand-list">${records.map((record) => probeRow(state, record, importedHosts, customIds.has(record.id))).join('')}</ul>`
    : '<p class="empty-hint">没有匹配的站点。</p>';
  return `<div class="toolbar">
      <label class="search-field">${icon('search')}<input type="search" data-probe-query data-focus-key="probe-query" placeholder="按名称 / 别名 / 域名过滤 ${allRecords.filter((r) => !r.dead).length} 个站点" value="${attr(state.probeQuery)}"></label>
      <div class="toolbar-actions">
        <button type="button" class="ghost" data-action="toggle-custom-catalog">${icon('plus')}维护清单</button>
        <button type="button" class="ghost" data-action="probe-select-all" ${selectable.length === 0 ? 'disabled' : ''}>全选 ${selectable.length}</button>
        <button type="button" class="ghost" data-action="probe-clear" ${state.probePicked.length === 0 ? 'disabled' : ''}>清空勾选</button>
        <button type="button" class="primary" data-action="run-probe" ${pickedCount === 0 || state.probeBusy ? 'disabled' : ''}>${state.probeBusy ? '探测中…' : `探测导入 ${pickedCount} 个`}${icon('sites')}</button>
      </div>
    </div>
    ${customCatalogForm(state)}
    ${list}`;
}

/* ---------- 各方式内容 ---------- */

function methodBody(state: WindowState): string {
  if (state.importMethod === 'probe') return probeArea(state);
  if (state.importMethod === 'bookmark') {
    return `<div class="toolbar">
        <label class="file-field">
          ${icon('archive')}<span>选择书签 HTML</span>
          <input type="file" accept=".html,.htm,text/html" data-bookmark-file>
        </label>
        <span class="muted">Safari：文件 → 导出书签；Chrome：书签管理器 → 导出</span>
      </div>
      ${candidateArea(state, '还没有解析书签。上传导出的书签 HTML，将自动匹配其中的 PT 站点。')}`;
  }
  if (state.importMethod === 'visited') {
    return `<div class="toolbar">
        <button type="button" class="primary" data-action="load-visited" ${state.importBusy ? 'disabled' : ''}>${state.importBusy ? '读取中…' : '读取访问记录'}${icon('history')}</button>
        <span class="muted">访问记录仅存本机，可在「备份恢复」一并导出</span>
      </div>
      ${candidateArea(state, '点击「读取访问记录」，将你访问过的网页比对成 PT 站点候选。')}`;
  }
  return '';
}

export function importPanel(state: WindowState): string {
  const methods = METHODS.map((method) => {
    const active = state.importMethod === method.id;
    return `<button type="button" class="method-btn${active ? ' on' : ''}" data-import-method="${method.id}" aria-current="${active}">${icon(method.icon)}<span>${escapeHtml(method.label)}</span></button>`;
  }).join('');
  return `<div class="subpanel">
    <nav class="import-methods">${methods}</nav>
    ${methodBody(state)}
  </div>`;
}
