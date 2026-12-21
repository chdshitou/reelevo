import {
  DOWNLOADER_KIND_LABELS,
  type DownloaderDirectory,
  type DownloaderKind,
  type DownloaderServer,
  type PushResult,
} from '../domain/downloaders';

export interface ServerForm {
  id: string | null;
  kind: DownloaderKind;
  name: string;
  url: string;
  username: string;
  password: string;
  secret: string;
  category: string;
  defaultDirectory: string;
  directories: DownloaderDirectory[];
}

export interface DownloaderView {
  servers: DownloaderServer[];
  selectedIds: string[];
  links: string[];
  selectedLink: string | null;
  tabHost: string | null;
  busy: 'idle' | 'detect' | 'push';
  pushDirectory: string;
  pending: { filename: string; host: string } | null;
  pendingPrompt?: string | null;
  pendingCount?: number;
  floatButton: boolean;
  results: PushResult[];
  message: string | null;
  form: ServerForm | null;
  testingId: string | null;
  testResults: Record<string, { ok: boolean; message: string }>;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function icon(name: 'arrow' | 'plus' | 'refresh' | 'remove' | 'edit' | 'check' | 'plug'): string {
  const paths: Record<typeof name, string> = {
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/>',
    remove: '<path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/>',
    edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    check: '<path d="m5 13 4 4L19 7"/>',
    plug: '<path d="M9 2v6M15 2v6M7 8h10v4a5 5 0 0 1-10 0Z"/><path d="M12 17v5"/>',
  };
  return `<svg class="icon icon-${name}" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
}

function pushCard(view: DownloaderView): string {
  const links = view.links.length > 0
    ? view.links.map((link) => {
        const on = view.selectedLink === link;
        let label = link;
        try { label = new URL(link).pathname.split('/').filter(Boolean).pop() ?? link; } catch { /* keep raw */ }
        return `<button type="button" class="link-option${on ? ' on' : ''}" data-select-link="${escapeHtml(link)}" aria-pressed="${on}"><span class="link-option-name">${escapeHtml(label)}</span><span class="link-option-url">${escapeHtml(link)}</span></button>`;
      }).join('')
    : `<p class="empty-hint">未在 ${escapeHtml(view.tabHost ?? '当前页面')}检测到种子链接，请打开种子详情页后重试。</p>`;
  const serverBoxes = view.servers.length > 0
    ? view.servers.map((server) => {
        const on = view.selectedIds.includes(server.id);
        return `<label class="server-pick${on ? ' on' : ''}"><input type="checkbox" data-toggle-server="${server.id}" ${on ? 'checked' : ''}><span class="server-pick-kind">${escapeHtml(DOWNLOADER_KIND_LABELS[server.kind])}</span><span>${escapeHtml(server.name)}</span></label>`;
      }).join('')
    : '<p class="empty-hint">尚未配置下载器，请先在下方添加。</p>';
  const canPush = view.busy !== 'push' && (Boolean(view.pending) || Boolean(view.selectedLink)) && view.selectedIds.length > 0;
  const results = view.results.length > 0
    ? `<ul class="push-results">${view.results.map((result) => {
        const server = view.servers.find((item) => item.id === result.serverId);
        return `<li class="${result.ok ? 'ok' : 'fail'}">${result.ok ? icon('check') : icon('remove')}<span class="push-result-name">${escapeHtml(server?.name ?? result.serverId)}</span><span class="push-result-msg">${escapeHtml(result.message)}</span></li>`;
      }).join('')}</ul>`
    : '';
  return `<section class="card push-card">
    <div class="card-heading"><h2>推送到下载器</h2>${icon('plug')}</div>
    ${view.pending ? `<div class="pending-banner">${icon('check')}<div><strong>已抓取种子</strong><span>${escapeHtml(view.pending.filename)} · 来自 ${escapeHtml(view.pending.host)}</span></div><button type="button" class="ghost" data-action="clear-pending">清除</button></div>` : ''}
    <div class="card-block">
      <div class="card-block-head"><span class="card-block-title">当前页面种子</span><button type="button" class="ghost" data-action="detect" ${view.busy === 'detect' ? 'disabled' : ''}>${icon('refresh')}重新检测</button></div>
      <div class="link-list">${links}</div>
      <details class="manual-link"><summary>检测不到？手动输入种子链接</summary>
        <div class="manual-link-row"><input data-manual-link type="text" placeholder="粘贴 .torrent 或下载链接" spellcheck="false"><button type="button" class="ghost" data-action="use-manual">使用</button></div>
      </details>
    </div>
    <div class="card-block">
      <span class="card-block-title">目标下载器</span>
      <div class="server-picks">${serverBoxes}</div>
    </div>
    ${dirPicker(view)}
    <button type="button" class="primary block" data-action="push" ${canPush ? '' : 'disabled'}>${view.busy === 'push' ? '推送中…' : '推送所选种子'}${icon('arrow')}</button>
    ${results}
  </section>`;
}

function dirPicker(view: DownloaderView): string {
  const selected = view.servers.filter((server) => view.selectedIds.includes(server.id));
  const dirs: DownloaderDirectory[] = [];
  const seen = new Set<string>();
  for (const server of selected) for (const dir of server.directories ?? []) {
    const path = dir.path.trim();
    if (path && !seen.has(path)) { seen.add(path); dirs.push({ name: dir.name.trim(), path }); }
  }
  const defaultDir = selected.find((server) => server.defaultDirectory?.trim())?.defaultDirectory?.trim() ?? '';
  if (dirs.length === 0 && !defaultDir) return '';
  const defaultLabel = defaultDir ? `默认目录 (${defaultDir})` : '默认目录';
  const options = [`<option value="">${escapeHtml(defaultLabel)}</option>`,
    ...dirs.map((dir) => {
      const label = dir.name && dir.name !== dir.path ? `${dir.name} · ${dir.path}` : dir.path;
      return `<option value="${escapeHtml(dir.path)}" ${view.pushDirectory === dir.path ? 'selected' : ''}>${escapeHtml(label)}</option>`;
    }),
  ].join('');
  return `<label class="dir-pick"><span>下载目录</span><select data-dir-pick>${options}</select></label>`;
}

function serverRow(view: DownloaderView, server: DownloaderServer): string {
  const test = view.testResults[server.id];
  const expanded = view.form?.id === server.id;
  return `<li class="server-row${expanded ? ' expanded' : ''}" data-server-row="${server.id}" data-server-expand="${server.id}" tabindex="0" aria-expanded="${expanded}" aria-label="${expanded ? '收起' : '展开'}${escapeHtml(server.name)}设置">
    <div class="server-row-main">
      <span class="server-row-kind">${escapeHtml(DOWNLOADER_KIND_LABELS[server.kind])}</span>
      <div class="server-row-text"><strong>${escapeHtml(server.name)}</strong><span>${escapeHtml(server.url)}</span></div>
    </div>
    <div class="server-row-actions">
      <button type="button" class="ghost" data-default-server="${escapeHtml(server.id)}" aria-pressed="${server.isDefault === true}">${server.isDefault ? '默认下载器 · 取消默认' : '设为默认'}</button>
      ${test ? `<span class="server-test ${test.ok ? 'ok' : 'fail'}">${escapeHtml(test.message)}</span>` : ''}
      <button type="button" class="ghost" data-action="test" data-server-id="${server.id}" ${view.testingId === server.id ? 'disabled' : ''}>测试</button>
      <button type="button" class="icon-button" data-action="edit" data-server-id="${server.id}" aria-label="编辑 ${escapeHtml(server.name)}">${icon('edit')}</button>
      <button type="button" class="icon-button danger" data-action="delete" data-server-id="${server.id}" aria-label="删除 ${escapeHtml(server.name)}">${icon('remove')}</button>
    </div>
  </li>`;
}

function serversCard(view: DownloaderView): string {
  const rows = view.servers.length > 0
    ? `<ul class="server-list">${view.servers.map((server) => serverRow(view, server)).join('')}</ul>`
    : '<p class="empty-hint">还没有下载器，添加后即可一键推送。</p>';
  return `<section class="card">
    <div class="card-heading"><h2>我的下载器</h2><div class="heading-actions"><label class="float-toggle"><input type="checkbox" data-toggle-float ${view.floatButton ? 'checked' : ''}><span>站点悬浮窗按钮</span></label><button type="button" class="ghost" data-action="add">${icon('plus')}添加</button></div></div>
    ${rows}
  </section>`;
}

function formCard(form: ServerForm): string {
  const kindOptions = (Object.keys(DOWNLOADER_KIND_LABELS) as DownloaderKind[]).map((kind) => `<option value="${kind}" ${form.kind === kind ? 'selected' : ''}>${escapeHtml(DOWNLOADER_KIND_LABELS[kind])}</option>`).join('');
  const needsUser = form.kind === 'qbittorrent' || form.kind === 'transmission';
  const needsSecret = form.kind === 'aria2';
  return `<section class="card form-card" data-form-card>
    <div class="card-heading"><h2>${form.id ? '编辑下载器' : '添加下载器'}</h2></div>
    <div class="form-grid">
      <label class="field"><span>类型</span><select data-form="kind">${kindOptions}</select></label>
      <label class="field"><span>名称</span><input data-form="name" type="text" value="${escapeHtml(form.name)}" placeholder="我的 qB"></label>
      <label class="field wide"><span>地址</span><input data-form="url" type="text" value="${escapeHtml(form.url)}" placeholder="http://127.0.0.1:8080" spellcheck="false"></label>
      ${needsUser ? `<label class="field"><span>用户名</span><input data-form="username" type="text" value="${escapeHtml(form.username)}" autocomplete="off"></label>
      <label class="field"><span>密码</span><input data-form="password" type="password" value="${escapeHtml(form.password)}" autocomplete="off"></label>` : ''}
      ${needsSecret ? `<label class="field wide"><span>RPC Secret</span><input data-form="secret" type="text" value="${escapeHtml(form.secret)}" placeholder="--rpc-secret" autocomplete="off"></label>` : ''}
      <label class="field"><span>用户标签（可选）</span><input data-form="category" type="text" value="${escapeHtml(form.category)}" placeholder="多个标签用逗号分隔" ${needsSecret ? 'disabled' : ''}><small>${needsSecret ? 'Aria2 不支持用户标签，原设置保留但不应用' : '显示在下载器的用户标签中，不是分类'}</small></label>
      <label class="field wide"><span>默认下载目录（可选）</span><input data-form="defaultDirectory" type="text" value="${escapeHtml(form.defaultDirectory)}" spellcheck="false"></label>
    </div>
    <div class="dir-editor">
      <div class="card-block-head"><span class="card-block-title">预设目录（推送时可选）</span><button type="button" class="ghost" data-action="add-dir">${icon('plus')}添加目录</button></div>
      ${form.directories.length === 0 ? '<p class="empty-hint">未配置预设目录，推送将使用默认目录。</p>' : ''}
      ${form.directories.map((dir, index) => `<div class="dir-row"><input data-dir-name="${index}" type="text" value="${escapeHtml(dir.name)}" placeholder="名称，如 电影"><input data-dir-path="${index}" type="text" value="${escapeHtml(dir.path)}" placeholder="路径" spellcheck="false"><button type="button" class="icon-button danger" data-dir-remove="${index}" aria-label="删除目录">${icon('remove')}</button></div>`).join('')}
    </div>
    <div class="form-actions">
      <button type="button" class="primary" data-action="save">保存</button>
      <button type="button" class="ghost" data-action="cancel">取消</button>
    </div>
  </section>`;
}

export function renderDownloader(view: DownloaderView): string {
  const message = view.message ? `<p class="page-message" role="status">${escapeHtml(view.message)}</p>` : '';
  return `<div class="dl-shell">
    <header class="dl-header"><span class="dl-mark" aria-hidden="true">P</span><div><strong>下载器推送</strong><span>把当前页种子发送到本机下载器</span></div></header>
    ${message}
    ${pushCard(view)}
    ${serversCard(view)}
    ${view.form ? formCard(view.form) : ''}
    <footer class="dl-footer">站点导入请使用工具栏的 ReelEvo 弹窗。</footer>
  </div>`;
}

function floatPendingCard(view: DownloaderView): string {
  if (!view.pending && view.results.length === 0) return '';
  const results = view.results.length > 0
    ? `<ul class="push-results">${view.results.map((result) => {
        const server = view.servers.find((item) => item.id === result.serverId);
        return `<li class="${result.ok ? 'ok' : 'fail'}">${result.ok ? icon('check') : icon('remove')}<span class="push-result-name">${escapeHtml(server?.name ?? result.serverId)}</span><span class="push-result-msg">${escapeHtml(result.message)}</span></li>`;
      }).join('')}</ul>`
    : '';
  if (!view.pending) {
    return `<section class="card push-card">
      <div class="card-heading"><h2>下载到 ReelEvo · 推送结果</h2>${icon('plug')}</div>
      ${results}
    </section>`;
  }
  const countText = view.pendingCount && view.pendingCount > 1
    ? `${view.pendingCount} 个种子`
    : view.pending.filename;
  const serverBoxes = view.servers.length > 0
    ? view.servers.map((server) => {
        const on = view.selectedIds.includes(server.id);
        return `<label class="server-pick${on ? ' on' : ''}"><input type="checkbox" data-toggle-server="${server.id}" ${on ? 'checked' : ''}><span class="server-pick-kind">${escapeHtml(DOWNLOADER_KIND_LABELS[server.kind])}</span><span>${escapeHtml(server.name)}</span></label>`;
      }).join('')
    : '<p class="empty-hint">尚未配置下载器，请先在下方添加。</p>';
  const canPush = view.busy !== 'push' && view.selectedIds.length > 0;
  return `<section class="card push-card">
    <div class="card-heading"><h2>下载到 ReelEvo</h2>${icon('plug')}</div>
    <div class="pending-banner">${icon('check')}<div><strong>已抓取 ${escapeHtml(countText)}</strong><span>来自 ${escapeHtml(view.pending.host)}</span></div><button type="button" class="ghost" data-action="clear-pending">取消</button></div>
    ${view.pendingPrompt ? `<p class="page-message" role="status">${escapeHtml(view.pendingPrompt)}</p>` : ''}
    <div class="card-block">
      <span class="card-block-title">目标下载器</span>
      <div class="server-picks">${serverBoxes}</div>
    </div>
    ${dirPicker(view)}
    <button type="button" class="primary block" data-action="confirm-float-push" ${canPush ? '' : 'disabled'}>${view.busy === 'push' ? '推送中…' : '确认下载'}${icon('arrow')}</button>
    ${results}
  </section>`;
}

/** 设置页只管理下载器连接配置，有悬浮窗待推送或推送结果时展示推送卡片。 */
export function renderDownloaderSettings(view: DownloaderView): string {
  const message = view.message ? `<p class="page-message" role="status">${escapeHtml(view.message)}</p>` : '';
  return `<div class="dl-shell">${message}${floatPendingCard(view)}${serversCard(view)}${view.form ? formCard(view.form) : ''}</div>`;
}

export function emptyForm(): ServerForm {
  return { id: null, kind: 'qbittorrent', name: '', url: '', username: '', password: '', secret: '', category: '', defaultDirectory: '', directories: [] };
}
