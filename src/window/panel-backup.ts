/** 备份 / 恢复面板：站点（含凭据）+ 下载器配置 + 设置。 */

import type { WindowState } from './state';
import { isNewerVersion } from '../domain/update-check';
import { attr, escapeHtml } from './html';
import { brandLogo, icon } from './icons';

export function backupPanel(state: WindowState): string {
  const sites = state.sites.length;
  const downloaders = state.downloader.servers.length;
  return `<div class="subpanel">
    <p class="backup-notice">导出文件包含站点、下载器及系统设置，可在其它设备直接恢复。备份不加密，文件内含 Cookie、API Key 和下载器密码，请妥善保管，勿分享。</p>
    <div class="backup-grid">
      <section class="card">
        <div class="card-heading"><h2>导出</h2>${icon('upload')}</div>
        <p class="card-note">${sites} 个站点 · ${downloaders} 个下载器 · 其它插件配置</p>
        <button type="button" class="primary" data-action="export-backup">导出备份${icon('download')}</button>
      </section>
      <section class="card">
        <div class="card-heading"><h2>恢复</h2>${icon('download')}</div>
        <p class="card-note">选择 JSON 备份文件直接导入；兼容旧版加密与本机密钥备份。</p>
        <label class="ghost file-btn">${icon('upload')}导入备份<input type="file" accept="application/json,.json" data-backup-file hidden></label>
      </section>
      <section class="card danger-card">
        <div class="card-heading"><h2>删除</h2>${icon('trash')}</div>
        <p class="card-note">删除所有配置，不可撤销，请谨慎操作。</p>
        <button type="button" class="ghost danger" data-action="clear-all" ${sites === 0 && downloaders === 0 ? 'disabled' : ''}>${icon('trash')}清空数据</button>
      </section>
    </div>
  </div>`;
}

function formatCheckedTime(ts: number | null): string {
  if (!ts) return '尚未检查';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function aboutPanel(state?: WindowState): string {
  const manifest = chrome.runtime.getManifest();
  const current = manifest.version;
  const info = state?.updateInfo ?? null;
  const hasNew = isNewerVersion(info?.version, current);
  const statusText = state?.updateBusy
    ? '正在检查 GitHub Releases…'
    : state?.updateError
      ? state.updateError
      : hasNew && info
        ? `发现新版本 v${info.version}${info.publishedAt ? `（${info.publishedAt.slice(0, 10)}）` : ''}`
        : state?.updateCheckedAt
          ? `当前已是最新版本（v${current}）`
          : '自动每 24 小时检查一次新版本，也可手动立即检查';
  return `<div class="subpanel">
    <div class="about-card">
      <span class="about-mark" aria-hidden="true">${brandLogo()}</span>
      <div>
        <strong>${escapeHtml(manifest.name)}</strong>
        <span class="muted" data-action="version-tap">v${escapeHtml(current)}</span>
      </div>
    </div>
    <section class="about-update-card">
      <div class="about-update-head">
        <div>
          <strong>版本更新</strong>
          <p class="${hasNew ? 'about-update-new' : 'muted'}">${escapeHtml(statusText)}</p>
        </div>
        <div class="about-update-actions">
          ${hasNew && info ? `<a class="primary update-link" data-ext-link href="${attr(info.htmlUrl)}" target="_blank" rel="noreferrer">前往下载 v${escapeHtml(info.version)}</a>` : ''}
          <button type="button" class="ghost" data-action="check-update" ${state?.updateBusy ? 'disabled' : ''}>${icon('refresh')}${state?.updateBusy ? '检查中…' : '检查更新'}</button>
        </div>
      </div>
      ${hasNew && info?.notes ? `<p class="about-update-notes">${escapeHtml(info.notes)}</p>` : ''}
      <span class="about-update-meta">上次检查：${escapeHtml(formatCheckedTime(state?.updateCheckedAt ?? null))}</span>
    </section>
    <dl class="about-facts">
      <div><dt>功能</dt><dd>站点管理、聚合搜索、统计、下载器推送与备份</dd></div>
      <div><dt>数据</dt><dd>站点目录来自 PT-depiler（MIT），仅用于本地匹配</dd></div>
      <div><dt>隐私</dt><dd>站点凭据与统计保存在本机，不会上传</dd></div>
    </dl>
  </div>`;
}

export function backupFilename(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `pocket-evo-backup-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}
