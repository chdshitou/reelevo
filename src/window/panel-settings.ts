import { SEARCH_PERF_FIELDS, searchPerfDiff } from '../domain/search-perf';
import { GLASS_PRESETS, detectGlassPreset } from '../domain/glass-config';
import {
  APP_LOG_LEVEL_LABELS,
  APP_LOG_SCOPE_LABELS,
  filterAppLogs,
  formatLogTime,
  type AppLogFilter,
} from '../domain/app-log';
import type { ThemeId, WindowState } from './state';
import { attr, escapeHtml } from './html';
import { icon } from './icons';

export function tmdbSettingsPanel(state: WindowState): string {
  const status = state.tmdbKey
    ? `<span class="tmdb-on">${icon('check')}已开启</span>`
    : '<span class="muted">未配置</span>';
  const omdbStatus = state.omdbKey
    ? `<span class="tmdb-on">${icon('check')}已开启</span>`
    : '<span class="muted">未配置（用内置共享 Key）</span>';
  return `<div class="subpanel api-settings">
    <section class="api-setting-card">
      <p class="setting-note">TMDB 用于海报和中文信息；留空会关闭自动匹配。</p>
      <div class="tmdb-config">
        ${icon('film')}${status}
        <label class="filter grow"><input type="password" autocomplete="off" data-tmdb-key data-focus-key="tmdb-key" placeholder="TMDB API Key (v3)" value="${attr(state.tmdbKey)}" aria-label="TMDB API Key"></label>
        <button type="button" class="ghost" data-action="tmdb-key-save">保存</button>
      </div>
    </section>
    <section class="api-setting-card">
      <p class="setting-note">OMDb 用于补充 IMDb 评分和票数；留空使用共享 Key。</p>
      <div class="tmdb-config">
        ${icon('star')}${omdbStatus}
        <label class="filter grow"><input type="password" autocomplete="off" data-omdb-key data-focus-key="omdb-key" placeholder="OMDb API Key（可选）" value="${attr(state.omdbKey)}" aria-label="OMDb API Key"></label>
        <button type="button" class="ghost" data-action="omdb-key-save">保存</button>
      </div>
    </section>
  </div>`;
}

/** 外观设置：主题与玻璃质感偏好（参考 MoviePilot 透明毛玻璃 + macOS Vibrancy）。 */
export function appearancePanel(state: WindowState): string {
  const option = (id: ThemeId, label: string, glyph: string): string => {
    const on = state.theme === id;
    return `<button type="button" class="theme-option${on ? ' on' : ''}" data-action="set-theme" data-theme="${id}" aria-pressed="${on}">
      ${icon(glyph)}<span>${label}</span>
    </button>`;
  };
  const presetId = detectGlassPreset(state.glassConfig);
  const presets = GLASS_PRESETS.map((preset) => {
    const on = presetId === preset.id;
    return `<button type="button" class="glass-preset${on ? ' on' : ''}" data-action="set-glass-preset" data-preset="${preset.id}" aria-pressed="${on}">
      <strong>${escapeHtml(preset.label)}</strong>
      <span>${escapeHtml(preset.desc)}</span>
    </button>`;
  }).join('');
  const slider = (key: 'blur' | 'opacity' | 'saturate', label: string, value: number, min: number, max: number, step: number, unit: string, hint: string): string => `
    <label class="glass-slider-row">
      <div class="glass-slider-head">
        <span>${escapeHtml(label)}</span>
        <strong data-glass-value="${key}">${value}${unit}</strong>
      </div>
      <input type="range" data-glass-slider="${key}" min="${min}" max="${max}" step="${step}" value="${value}" aria-label="${attr(label)}">
      <small>${escapeHtml(hint)}</small>
    </label>`;
  return `<div class="subpanel">
    <section class="appearance-card">
      <div class="appearance-heading"><strong>外观模式</strong><span>跟随系统时，会随 macOS 外观自动切换</span></div>
      <div class="theme-switch" role="group" aria-label="外观模式">
      ${option('system', '跟随系统', 'monitor')}
      ${option('light', '浅色', 'sun')}
      ${option('dark', '深色', 'moon')}
      </div>
    </section>
    <section class="appearance-card glass-preference-card">
      <div class="glass-preference-head">
        <div class="appearance-heading"><strong>玻璃特效</strong><span>为面板和卡片增加半透明毛玻璃效果，支持实时调节通透度与模糊度</span></div>
        <button type="button" class="glass-toggle${state.glassEnabled ? ' on' : ''}" data-action="set-glass" role="switch" aria-checked="${state.glassEnabled}" aria-label="玻璃特效">
          <span class="glass-toggle-track"><i></i></span><span>${state.glassEnabled ? '已开启' : '已关闭'}</span>
        </button>
      </div>
      ${state.glassEnabled ? `<div class="glass-controls">
        <div class="glass-preset-grid" role="group" aria-label="玻璃质感预设">${presets}</div>
        <div class="glass-sliders">
          ${slider('blur', '背景模糊度', state.glassConfig.blur, 0, 40, 2, 'px', '数值越大，底层剧照与背景光影越柔和')}
          ${slider('opacity', '面板不透明度', state.glassConfig.opacity, 35, 95, 5, '%', '数值越低越通透，高值文字对比度更强')}
          ${slider('saturate', '色彩饱和度', state.glassConfig.saturate, 100, 220, 10, '%', '增强透过玻璃的背景色彩层次')}
        </div>
        <div class="glass-preview-stage" aria-hidden="true">
          <div class="glass-preview-card">
            <span class="glass-preview-kicker">${icon('film')}实时质感预览</span>
            <strong>ReelEvo · 影院毛玻璃</strong>
            <p>模糊 ${state.glassConfig.blur}px · 不透明度 ${state.glassConfig.opacity}% · 饱和度 ${state.glassConfig.saturate}%</p>
          </div>
        </div>
        <div class="glass-actions">
          <button type="button" class="ghost" data-action="reset-glass" ${presetId === 'standard' ? 'disabled' : ''}>恢复默认玻璃效果</button>
        </div>
      </div>` : ''}
    </section>
  </div>`;
}

/** Native messaging 自检：验证 Safari 下能否借 appex 绕开扩展页 fetch 的 Cookie / CORS 限制 */
export function nativePanel(state: WindowState): string {
  const test = state.nativeTest;
  const row = (label: string, value: string, ok: boolean | null): string => `<div class="native-row">
    <span class="native-label">${label}</span>
    <span class="native-value${ok === null ? '' : ok ? ' ok' : ' fail'}">${value}</span>
  </div>`;
  const detail = test
    ? `<div class="native-result">
        ${row('nativeMessaging 支持', test.supported ? '是' : '否', test.supported)}
        ${row('IPC 回显', test.echoOk ? `连通 · ${test.echoMs ?? '-'} ms` : '失败', test.echoOk)}
        ${row('appex 代发请求', test.fetchOk ? `HTTP ${test.fetchStatus ?? '-'} · ${test.fetchMs ?? '-'} ms` : '失败', test.fetchOk)}
        ${row('返回字节', test.fetchBytes == null ? '-' : `${test.fetchBytes.toLocaleString()} 字节`, null)}
        ${test.error ? `<p class="native-error">${attr(test.error)}</p>` : ''}
      </div>`
    : `<p class="empty-hint">尚未自检。填一个探测地址后点「开始自检」——先测 IPC 是否打通，再测 appex 能否出网。</p>`;
  return `<div class="subpanel">
    <div class="notice">${icon('plug')}<div><strong>Native Messaging 自检</strong><p>Safari 扩展页的 fetch 既不携带浏览器 Cookie，手动设置的 <code>Cookie</code> 头也会被当 forbidden header 剥掉。这里改由宿主 app 的 appex 代发请求（原生 URLSession 不受这两层限制）。</p></div></div>
    <label class="field wide"><span>探测地址</span><input type="text" data-native-url spellcheck="false" placeholder="https://pt.example.com/" value="${attr(state.nativeProbeUrl)}"></label>
    <label class="field wide"><span>Cookie（可选，原样带入请求头）</span><textarea data-native-cookie rows="2" spellcheck="false" placeholder="c_secure_uid=1; c_secure_pass=...">${attr(state.nativeProbeCookie)}</textarea></label>
    <div class="native-actions">
      <button type="button" class="primary" data-action="native-test" ${state.nativeTestBusy ? 'disabled' : ''}>${state.nativeTestBusy ? '自检中…' : '开始自检'}</button>
      ${test?.fetchOk ? '<span class="native-pass">appex 出网正常</span>' : ''}
    </div>
    ${detail}
  </div>`;
}

/**
 * 搜索性能设置：站点请求超时 / 搜索并发 / 详情页请求间隔 / 影片信息并发 / 单批水合数量。
 * 这些参数是「多站同时搜索」与「不打挂站点」之间的权衡，默认值偏保守（参考 PTD 的
 * 限流思路），用户可按自己的站点数量与网络情况调节；每个输入框下方给出可调范围。
 */
export function searchPerfPanel(state: WindowState): string {
  const changed = searchPerfDiff(state.searchPerf);
  const rows = SEARCH_PERF_FIELDS.map((field) => {
    const value = state.searchPerf[field.key];
    return `<div class="perf-row">
      <label class="perf-field">
        <span class="perf-label">${escapeHtml(field.label)}<em>${escapeHtml(field.unit)}</em></span>
        <input type="number" data-search-perf="${field.key}" data-focus-key="search-perf-${field.key}"
          min="${field.min}" max="${field.max}" step="${field.step}" value="${value}"
          aria-label="${attr(`${field.label}（${field.min}～${field.max}${field.unit}）`)}">
      </label>
      <p class="perf-hint"><span class="perf-range">可调 ${field.min}～${field.max}</span>${escapeHtml(field.hint)}</p>
    </div>`;
  }).join('');
  return `<div class="subpanel">
    <div class="perf-list">${rows}</div>
    <div class="perf-actions">
      <button type="button" class="primary" data-action="search-perf-save">保存设置</button>
      <button type="button" class="ghost" data-action="search-perf-reset" ${changed.length === 0 ? 'disabled' : ''}>恢复默认</button>
    </div>
  </div>`;
}

const LOG_FILTERS: Array<{ id: AppLogFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'error', label: '仅异常' },
  { id: 'info', label: 'Info' },
  { id: 'debug', label: 'Debug' },
  { id: 'downloader', label: '下载器' },
  { id: 'search', label: '聚合搜索' },
  { id: 'site', label: '站点读取' },
  { id: 'system', label: '系统' },
];

/** 运行日志面板：集中展示下载器、搜索、站点读取及异常报文，支持筛选与一键复制排查 */
export function logsPanel(state: WindowState): string {
  const visible = filterAppLogs(state.appLogs, state.appLogFilter);
  const filters = LOG_FILTERS.map((item) => {
    const active = state.appLogFilter === item.id;
    return `<button type="button" class="chip${active ? ' on' : ''}" data-log-filter="${item.id}" aria-pressed="${active}">${item.label}</button>`;
  }).join('');
  const list = visible.length
    ? `<ul class="log-list">${visible.map((entry) => `<li class="log-item level-${entry.level}">
        <div class="log-item-head">
          <span class="log-badge level-${entry.level}">${APP_LOG_LEVEL_LABELS[entry.level]}</span>
          <span class="log-scope">${escapeHtml(APP_LOG_SCOPE_LABELS[entry.scope])}</span>
          <span class="log-time">${formatLogTime(entry.at)}</span>
        </div>
        <div class="log-msg">${escapeHtml(entry.message)}</div>
        ${entry.detail ? `<pre class="log-detail">${escapeHtml(entry.detail)}</pre>` : ''}
      </li>`).join('')}</ul>`
    : `<p class="empty-hint">${state.appLogs.length ? '当前筛选条件下没有日志。' : '暂无运行日志；执行下载器测试、推种、聚合搜索或站点读取后会自动记录。'}</p>`;
  return `<div class="subpanel log-panel">
    <div class="log-toolbar">
      <div class="log-filters" role="group" aria-label="日志分类筛选">${filters}</div>
      <div class="log-actions">
        <button type="button" class="ghost" data-action="logs-copy" ${visible.length === 0 ? 'disabled' : ''}>${icon('copy')}复制日志</button>
        <button type="button" class="ghost" data-action="logs-clear" ${state.appLogs.length === 0 ? 'disabled' : ''}>${icon('trash')}清空</button>
      </div>
    </div>
    <p class="setting-note">仅保留最近 200 条记录，自动脱敏密码、Cookie 与 API Key。遇到 403 或连接异常时可复制日志排查。</p>
    ${list}
  </div>`;
}
