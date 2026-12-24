/** 扫码/添加面板：从已打开的站点标签页读取配置，或手动填写，生成二维码 / 存入站点库。 */

import type { SiteDraft } from '../domain/adapt-site';
import { entryError } from '../domain/evo-entry';
import type { ArchitectureId } from '../domain/types';
import type { WindowState } from './state';
import { API_TOKEN_HINTS, ARCHITECTURE_LABELS, ARCHITECTURE_OPTIONS } from './state';
import { attr, escapeHtml } from './html';
import { icon } from './icons';
import { isHDAreaAddress } from '../domain/hdarea-api';
import { matchTier1Rule } from '../domain/site-guard';
import { isFileListSite } from '../domain/tier2-api';

/** 各架构下密钥字段的label / placeholder：把「填哪个 key」写在输入框旁边，不用去翻文档 */
const SECRET_FIELDS: Array<{ key: keyof SiteDraft; label: string; placeholder: string }> = [
  { key: 'cookie', label: 'Cookie', placeholder: '站点登录 Cookie' },
  { key: 'passkey', label: 'Passkey', placeholder: '可选' },
  { key: 'token', label: 'Token / API Key', placeholder: 'mTorrent API Key / Piggo Token' },
  { key: 'webToken', label: 'Web Token', placeholder: 'mTorrent' },
  { key: 'webDeviceId', label: 'Web Device Id', placeholder: 'mTorrent' },
  { key: 'webVisitorId', label: 'Web Visitor Id', placeholder: 'mTorrent' },
];

/** 覆盖表：同一字段在不同架构下叫法不同，避免用户把 UID 填进 Passkey、把 RSS Key 填进 API Key */
const SECRET_FIELD_OVERRIDES: Partial<Record<ArchitectureId, Partial<Record<keyof SiteDraft, { label?: string; placeholder?: string }>>>> = {
  mtorrent: {
    passkey: { label: 'M-Team UID', placeholder: '登录后自动读取，留空则用 Cookie 里的 uid' },
    token: { label: 'Token / API Key', placeholder: 'M-Team 控制台 → 实验室 → API Key' },
    webToken: { label: 'Web Token', placeholder: '登录后自动读取（可选）' },
    webDeviceId: { label: 'Web Device Id', placeholder: '登录后自动读取（可选）' },
    webVisitorId: { label: 'Web Visitor Id', placeholder: '登录后自动读取（可选）' },
  },
  beyondhd: { token: { label: 'Token / API Key', placeholder: 'Settings → API → API Key（不是 Pass/RSS/IRC/Data Key）' } },
  gazelle: { token: { label: 'Token / API Key', placeholder: 'Control Panel → API → API Key' } },
  piggo: {
    token: { label: 'API 存取令牌（必填）', placeholder: '猪猪个人中心新建的 32 位小写十六进制令牌' },
  },
  sunnypt: { token: { label: 'Token / API Key', placeholder: 'SunnyPT 只用登录 Cookie，这里不用填' } },
  tnode: { token: { label: 'Token / API Key', placeholder: '朱雀用登录 Cookie + CSRF，不填 Key' } },
};

function hostOf(address: string): string {
  try { return new URL(address).hostname.toLowerCase().replace(/^www\./, ''); }
  catch { return ''; }
}

function isTier2GazelleApiHost(draft: SiteDraft): boolean {
  const host = hostOf(draft.address);
  return ['anthelion.me', 'redacted.sh', 'alpharatio.cc', 'gazellegames.net']
    .some((h) => host === h || host.endsWith(`.${h}`));
}

/** 当前架构下该字段的最终 label / placeholder */
function fieldLabel(draft: SiteDraft, key: keyof SiteDraft, fallbackLabel: string, fallbackPlaceholder: string) {
  if (isHDAreaAddress(draft.address) && key === 'token') {
    return { label: 'API Key（必填）', placeholder: '控制面板 → 安全设定 → API Key 存取令牌管理' };
  }
  if (key === 'token') {
    const t1 = matchTier1Rule(draft);
    if (t1?.id === 'ptp') {
      return { label: 'Token / API Key（必填 · ApiUser:ApiKey）', placeholder: '格式：ApiUser:ApiKey（英文冒号分隔，严禁 Cookie）' };
    }
    if (t1?.id === 'btn') {
      return { label: 'Token / API Key（必填）', placeholder: 'BTN Profile → API Key（严禁 Cookie）' };
    }
    if (t1?.id === 'hdb') {
      return { label: 'Token / API Key（必填 · username:passkey）', placeholder: '格式：username:passkey（严禁 Cookie）' };
    }
    if (t1?.id === 'bhd') {
      return { label: 'Token / API Key（必填）', placeholder: 'Settings → API → API Key（严禁 Cookie）' };
    }
    if (draft.architecture === 'unit3d') {
      return { label: 'Token / API Key（官方 API 优先）', placeholder: 'My Settings → API Key（支持 IMDb 直搜，留空回退 Cookie）' };
    }
    if (isFileListSite(draft) || draft.architecture === 'filelist') {
      return { label: 'Token / API Key（官方 API 优先）', placeholder: '格式：username:passkey（支持 IMDb 直搜，留空回退 Cookie）' };
    }
    if (isTier2GazelleApiHost(draft) && !isGazelleGames(draft)) {
      return { label: 'Token / API Key（官方 API 优先）', placeholder: 'Settings → API Key / Access Token（留空回退 Cookie）' };
    }
  }
  const architecture = draft.architecture;
  const override = SECRET_FIELD_OVERRIDES[architecture]?.[key];
  return { label: override?.label ?? fallbackLabel, placeholder: override?.placeholder ?? fallbackPlaceholder };
}

function isGazelleGames(draft: SiteDraft): boolean {
  try { return /(?:^|\.)gazellegames\.net$/i.test(new URL(draft.address).hostname); }
  catch { return false; }
}

function showSecretField(draft: SiteDraft, key: keyof SiteDraft): boolean {
  const hdaArea = isHDAreaAddress(draft.address);
  switch (key) {
    case 'cookie':
    case 'passkey':
      return draft.architecture !== 'piggo' && !hdaArea;
    case 'token':
      return hdaArea
        || Boolean(matchTier1Rule(draft))
        || draft.architecture === 'unit3d'
        || draft.architecture === 'hdbits'
        || draft.architecture === 'filelist'
        || isFileListSite(draft)
        || draft.architecture === 'mtorrent'
        || draft.architecture === 'beyondhd'
        || draft.architecture === 'sunnypt'
        || draft.architecture === 'piggo'
        || (draft.architecture === 'gazelle' && (isGazelleGames(draft) || isTier2GazelleApiHost(draft)));
    case 'webToken':
    case 'webDeviceId':
    case 'webVisitorId':
      return draft.architecture === 'mtorrent';
    default:
      return true;
  }
}

function fieldError(state: WindowState, key: string): string {
  const message = state.draftErrors[key];
  return message ? `<span class="field-error">${escapeHtml(message)}</span>` : '';
}

function secretField(state: WindowState, draft: SiteDraft, key: keyof SiteDraft, label: string, placeholder: string): string {
  const value = String(draft[key] ?? '');
  const revealed = state.draftRevealed.includes(String(key));
  const controlId = `draft-secret-${String(key)}`;
  const control = key === 'cookie'
    ? `<textarea id="${attr(controlId)}" class="${revealed ? '' : 'secret-concealed'}" data-draft="cookie" rows="3" spellcheck="false" placeholder="${attr(placeholder)}">${escapeHtml(value)}</textarea>`
    : `<input id="${attr(controlId)}" type="${revealed ? 'text' : 'password'}" data-draft="${attr(key)}" value="${attr(value)}" placeholder="${attr(placeholder)}" spellcheck="false" autocomplete="off">`;
  return `<div class="field wide secret">
    <label for="${attr(controlId)}">${escapeHtml(label)}</label>
    <div class="secret-row">${control}<button type="button" class="icon-button" data-reveal="${attr(key)}" aria-label="${revealed ? '隐藏' : '显示'}${escapeHtml(label)}" aria-pressed="${revealed}">${icon(revealed ? 'eyeOff' : 'eye')}</button></div>
    ${fieldError(state, String(key))}
  </div>`;
}

function pageRow(draft: SiteDraft, index: number): string {
  const page = draft.pages[index]!;
  const reason = page.selected ? entryError(draft.architecture, page.path) : null;
  return `<div class="page-row" data-page="${index}">
    <label class="page-check"><input type="checkbox" data-page-selected="${index}" ${page.selected ? 'checked' : ''}><span></span></label>
    <input type="text" data-page-name="${index}" value="${attr(page.name)}" placeholder="入口名称，如 综合">
    <input type="text" class="grow" data-page-path="${index}" value="${attr(page.path)}" placeholder="/torrents.php" spellcheck="false">
    <button type="button" class="icon-button danger" data-page-remove="${index}" aria-label="删除入口">${icon('trash')}</button>
    ${reason ? `<span class="field-error">${escapeHtml(reason)}</span>` : ''}
  </div>`;
}

/** 只保留最简短的 API Key 获取路径说明 */
function apiTokenHint(state: WindowState, draft: SiteDraft): string {
  if (isHDAreaAddress(draft.address)) {
    return `<div class="notice notice-tight"><div><strong>HDArea</strong><p>控制面板 → 安全设定 → API Key 存取令牌管理</p></div></div>`;
  }
  const t1 = matchTier1Rule(draft);
  if (t1) {
    const desc: Record<typeof t1.id, string> = {
      ptp: 'Edit Profile → Security → API 生成 ApiUser 和 ApiKey，按 <code>ApiUser:ApiKey</code> 填写',
      btn: 'Edit Profile → API Key 生成后填入上方输入框',
      hdb: 'Settings → Security / Profile 获取 passkey，按 <code>username:passkey</code> 填写',
      bhd: 'Settings → API → API Key',
    };
    return `<div class="notice notice-tight"><div><strong>${escapeHtml(t1.name)}</strong><p>${desc[t1.id]}</p></div></div>`;
  }
  if (draft.architecture === 'unit3d') {
    return `<div class="notice notice-tight"><div><strong>Unit3D</strong><p>My Settings → API Key</p></div></div>`;
  }
  if (isFileListSite(draft) || draft.architecture === 'filelist') {
    return `<div class="notice notice-tight"><div><strong>FileList</strong><p>Profile 获取 passkey，按 <code>username:passkey</code> 填写</p></div></div>`;
  }
  if (isTier2GazelleApiHost(draft) && !isGazelleGames(draft)) {
    return `<div class="notice notice-tight"><div><strong>API Key</strong><p>Settings → Access Tokens / API Key</p></div></div>`;
  }
  if (draft.architecture === 'gazelle' && (!state.editingSiteId || !isGazelleGames(draft))) return '';
  const hint = API_TOKEN_HINTS[draft.architecture];
  if (!hint) return '';
  return `<div class="notice notice-tight"><div><strong>${escapeHtml(hint.title)}</strong><p>${escapeHtml(hint.body)}</p></div></div>`;
}

function draftForm(state: WindowState, draft: SiteDraft): string {
  const archOptions = ARCHITECTURE_OPTIONS
    .map((id) => `<option value="${id}"${draft.architecture === id ? ' selected' : ''}>${escapeHtml(ARCHITECTURE_LABELS[id])}</option>`)
    .join('');
  const sameOrigin = state.draftSource === 'tab';
  const siteIcon = draft.iconDataUrl
    ? `<img src="${attr(draft.iconDataUrl)}" alt="图标预览"><button type="button" class="icon-button danger" data-action="clear-site-icon" aria-label="移除图标">${icon('trash')}</button>`
    : `<span class="site-icon-placeholder">${icon('sites')}</span>`;
  return `<div class="draft-form">
    ${state.editingSiteId ? `<p class="draft-editing">正在编辑「${escapeHtml(draft.name || '未命名站点')}」· 保存后将按站点地址就地更新，取消可放弃改动</p>` : ''}
    <div class="form-grid">
      <div class="draft-identity-row">
        <label class="field"><span>架构</span><select data-draft="architecture">${archOptions}</select>${fieldError(state, 'architecture')}</label>
        <label class="field"><span>名称</span><input type="text" data-draft="name" value="${attr(draft.name)}" maxlength="20" placeholder="如 葡萄">${fieldError(state, 'name')}</label>
        <label class="field"><span>地址</span><input type="text" data-draft="address" value="${attr(draft.address)}" placeholder="https://pt.example.com" spellcheck="false">${fieldError(state, 'address')}</label>
        <div class="field site-icon-field"><span>图标</span><label class="site-icon-upload">${siteIcon}<input type="file" data-site-icon accept="image/*" aria-label="上传图标"></label></div>
      </div>
      ${SECRET_FIELDS.filter((field) => showSecretField(draft, field.key)).map((field) => {
        const resolved = fieldLabel(draft, field.key, field.label, field.placeholder);
        return secretField(state, draft, field.key, resolved.label, resolved.placeholder);
      }).join('')}
      ${apiTokenHint(state, draft)}
      <label class="field"><span>标签（逗号分隔）</span><input type="text" data-draft="tags" value="${attr(draft.tags ?? '')}" placeholder="MOVIE,TV">${fieldError(state, 'tags')}</label>
      <label class="field"><span>下载标签（逗号分隔）</span><input type="text" data-draft="downloadTags" value="${attr(draft.downloadTags ?? '')}">${fieldError(state, 'downloadTags')}</label>
      <label class="field wide ua-field"><span>User-Agent</span><input type="text" data-draft="userAgent" value="${attr(draft.userAgent ?? '')}" spellcheck="false"><label class="inline-check"><input type="checkbox" data-draft="importUserAgent" ${draft.importUserAgent ? 'checked' : ''}><span>一并导入</span></label>${fieldError(state, 'userAgent')}</label>
    </div>
    <div class="card-block">
      <div class="card-block-head"><span class="card-block-title">资源入口（pages）</span>
        <span class="heading-actions">
          ${sameOrigin ? `<button type="button" class="ghost" data-action="page-add-current">${icon('plus')}添加当前页</button>` : ''}
          <button type="button" class="ghost" data-action="page-add-manual">${icon('plus')}手动添加</button>
        </span>
      </div>
      ${draft.pages.map((_, index) => pageRow(draft, index)).join('')}
      ${fieldError(state, 'pages')}
    </div>
    <div class="draft-actions">
      <button type="button" class="primary" data-action="draft-save" ${state.draftBusy ? 'disabled' : ''}>${state.editingSiteId ? '保存修改' : '保存到站点库'}${icon('check')}</button>
      <button type="button" class="primary" data-action="draft-qr" ${state.draftBusy ? 'disabled' : ''}>生成二维码${icon('qr')}</button>
      ${state.qrText ? `<button type="button" class="ghost" data-action="draft-fullscreen">全屏${icon('expand')}</button>` : ''}
      <button type="button" class="ghost" data-action="draft-cancel">取消</button>
    </div>
    ${state.qrText ? `<div class="qr-box"><canvas id="qr-canvas" width="440" height="440"></canvas><p class="qr-hint">${escapeHtml(state.qrSiteName ?? '')} · 用 ReelEvo App 扫码导入</p></div>` : ''}
  </div>`;
}

export function draftPanel(state: WindowState): string {
  const tabOptions = state.tabs.length > 0
    ? state.tabs.map((tab) => `<option value="${tab.tabId}"${state.draftTabId === tab.tabId ? ' selected' : ''}>${escapeHtml(tab.title || tab.host)} · ${escapeHtml(tab.host)}</option>`).join('')
    : '<option value="">没有已打开的 PT 站点标签页</option>';
  const reader = `<div class="toolbar reader-toolbar">
    <label class="filter grow compact" title="选择要读取配置的站点标签页"><select data-tab-id>${tabOptions}</select></label>
    <div class="toolbar-actions">
      <button type="button" class="primary" data-action="read-tab" ${state.draftBusy || state.tabs.length === 0 ? 'disabled' : ''}>${state.draftBusy ? '读取中…' : '读取站点'}${icon('arrow')}</button>
      <button type="button" class="ghost" data-action="draft-manual">手动填写${icon('edit')}</button>
    </div>
  </div>`;
  return `<div class="subpanel">
    <div class="qr-add-intro"><span class="qr-add-icon" aria-hidden="true">${icon('qr')}</span><div><strong>扫码添加</strong><p>打开PT站点，读取配置，生成二维码给 ReelEvo App，同时可直接保存至站点库。</p></div></div>
    ${state.draft ? draftForm(state, state.draft) : reader}
  </div>`;
}
