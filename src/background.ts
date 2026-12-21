// 注意：Safari 不支持 module service worker，本文件需保持无 import（构建产物为经典脚本）
// pocket-evo-page 页面代理允许的主机：仅三家影评聚合站（烂番茄 / Metacritic / Letterboxd），
// 用于给搜索结果补外部评分；收口白名单防止 content script 等其它上下文借道抓任意页面
const PAGE_PROXY_HOSTS = ['www.rottentomatoes.com', 'www.metacritic.com', 'letterboxd.com'];
function enableActionSidePanel(): void {
  // Safari 等不支持 sidePanel 的浏览器：点击工具栏图标直接打开弹窗（Safari manifest 已配 action.default_popup）
  if (typeof chrome === 'undefined' || typeof chrome.sidePanel?.setPanelBehavior !== 'function') return;
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
}

// 清理旧版「content script + 持久化标志」返回按钮方案的残留标志。
// 即使 Safari 仍缓存旧 visit.js，启动/安装时清掉标志也能让它读不到、不再到处注入返回按钮。
function clearLegacyReturnHint(): void {
  try { chrome.storage.local.remove('pocketEvo.returnHint'); } catch { /* ignore */ }
}

const DOWNLOADER_STORAGE_KEY = 'pocketEvo.downloaders';
const DOWNLOADER_DNR_RULE_BASE = 9001;
const DOWNLOADER_DNR_RULE_MAX = 9199;

/** 为已配置的下载器 origin 同步 declarativeNetRequest 规则：移除本扩展发起请求时的 Origin / Referer，避免 qBittorrent 4.3.9 CSRF 校验返回 403 */
async function syncDownloaderDnrRules(): Promise<{ ok: boolean; count: number; error?: string }> {
  if (typeof chrome === 'undefined' || !chrome.declarativeNetRequest?.updateDynamicRules) {
    return { ok: false, count: 0, error: '当前浏览器不支持 declarativeNetRequest' };
  }
  try {
    const stored = await chrome.storage.local.get(DOWNLOADER_STORAGE_KEY);
    const raw = stored[DOWNLOADER_STORAGE_KEY];
    let servers: Array<{ url?: string }> = [];
    if (typeof raw === 'string' && raw.trim()) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) servers = parsed;
      } catch { /* ignore */ }
    } else if (Array.isArray(raw)) {
      servers = raw;
    }
    const origins = Array.from(new Set(servers.map((item) => {
      try {
        const parsed = new URL(String(item?.url ?? '').trim());
        return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : '';
      } catch {
        return '';
      }
    }).filter(Boolean))).slice(0, DOWNLOADER_DNR_RULE_MAX - DOWNLOADER_DNR_RULE_BASE + 1);

    const existing = await chrome.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existing
      .map((rule) => rule.id)
      .filter((id) => id >= DOWNLOADER_DNR_RULE_BASE && id <= DOWNLOADER_DNR_RULE_MAX);

    const initiator = chrome.runtime?.id;
    const addRules = origins.map((origin, index) => ({
      id: DOWNLOADER_DNR_RULE_BASE + index,
      priority: 1,
      action: {
        type: 'modifyHeaders' as chrome.declarativeNetRequest.RuleActionType,
        requestHeaders: [
          { header: 'origin', operation: 'remove' as chrome.declarativeNetRequest.HeaderOperation },
          { header: 'referer', operation: 'remove' as chrome.declarativeNetRequest.HeaderOperation },
        ],
      },
      condition: {
        urlFilter: `|${origin}/*`,
        ...(initiator ? { initiatorDomains: [initiator] } : {}),
        resourceTypes: ['xmlhttprequest' as chrome.declarativeNetRequest.ResourceType, 'other' as chrome.declarativeNetRequest.ResourceType],
      },
    }));

    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
    return { ok: true, count: addRules.length };
  } catch (error) {
    return { ok: false, count: 0, error: error instanceof Error ? error.message : String(error) };
  }
}

chrome.runtime.onInstalled.addListener(enableActionSidePanel);
chrome.runtime.onStartup.addListener(clearLegacyReturnHint);
chrome.runtime.onInstalled.addListener(clearLegacyReturnHint);
chrome.runtime.onStartup.addListener(() => { void syncDownloaderDnrRules(); });
chrome.runtime.onInstalled.addListener(() => { void syncDownloaderDnrRules(); });
if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && DOWNLOADER_STORAGE_KEY in changes) {
      void syncDownloaderDnrRules();
    }
  });
}
enableActionSidePanel();
clearLegacyReturnHint();
void syncDownloaderDnrRules();

// 悬浮窗 content script 请求打开独立窗口（background 无 import，仅做 tabs 跳转）
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message && message.type === 'pocket-evo-sync-dnr') {
    void syncDownloaderDnrRules().then((result) => sendResponse(result));
    return true;
  }
  if (message && message.type === 'pocket-evo-open-window') {
    const section = typeof message.section === 'string' ? message.section : '';
    const hash = section === 'downloader' ? '#settings/downloader'
      : ['sites', 'search', 'settings', 'backup', 'about'].includes(section) ? `#${section}` : '';
    void chrome.tabs.create({ url: chrome.runtime.getURL(`window.html${hash}`) });
    sendResponse({ ok: true });
  }
  if (message && message.type === 'pocket-evo-tmdb') {
    // 代理 TMDB 查询：background fetch 命中 host_permissions，可跨域且不受页面 CORS 限制
    const key = typeof message.key === 'string' ? message.key : '';
    if (message.tmdbId) {
      const id = String(message.tmdbId);
      const mediaType = message.mediaType;
      if (!key || !/^\d+$/.test(id) || !['movie', 'tv'].includes(mediaType)) {
        sendResponse({ ok: false, error: 'TMDB 详情参数不正确' });
        return true;
      }
      const detailUrl = 'https://api.themoviedb.org/3/' + mediaType + '/' + id
        + '?api_key=' + encodeURIComponent(key) + '&language=zh-CN&append_to_response=credits,translations';
      fetch(detailUrl, { signal: AbortSignal.timeout(15000) })
        .then((response) => response.ok ? response.json() : Promise.reject(new Error('HTTP ' + response.status)))
        .then((payload) => sendResponse({ ok: true, payload }))
        .catch((error) => sendResponse({ ok: false, error: String(error) }));
      return true;
    }
    const externalId = typeof message.externalId === 'string' ? message.externalId : '';
    // IMDb 编号 → /find：把 tt 编号换成「片名 + 年份」再交给各站做标题文本检索
    if (externalId) {
      if (!key || !/^tt\d{6,9}$/i.test(externalId)) {
        sendResponse({ ok: false, error: !key ? '缺少 TMDB Key' : 'IMDb 编号格式不正确' });
        return true;
      }
      const findUrl = 'https://api.themoviedb.org/3/find/' + encodeURIComponent(externalId)
        + '?api_key=' + encodeURIComponent(key) + '&language=zh-CN&external_source=imdb_id';
      fetch(findUrl)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
        .then((data) => sendResponse({ ok: true, payload: data ?? null }))
        .catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
      return true; // 异步 sendResponse，保持通道打开
    }
    const query = typeof message.query === 'string' ? message.query : '';
    if (!key || !query) { sendResponse({ ok: false, error: '缺少 TMDB Key 或关键词' }); return true; }
    const url = 'https://api.themoviedb.org/3/search/multi?api_key=' + encodeURIComponent(key)
      + '&language=zh-CN&include_adult=false&query=' + encodeURIComponent(query);
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
      .then((data) => sendResponse({ ok: true, results: data && Array.isArray(data.results) ? data.results : [] }))
      .catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
    return true; // 异步 sendResponse，保持通道打开
  }
  if (message && message.type === 'pocket-evo-imdb') {
    // 代理 IMDb（OMDb）查询：按编号直查或按「片名 + 年份 + 类型」检索，补搜索结果缺的 IMDb 评分
    const key = typeof message.key === 'string' ? message.key : '';
    const imdbId = typeof message.imdbId === 'string' ? message.imdbId : '';
    const title = typeof message.title === 'string' ? message.title : '';
    const year = typeof message.year === 'string' ? message.year : '';
    const type = typeof message.mediaType === 'string' ? message.mediaType : '';
    if (!key) { sendResponse({ ok: false, error: '缺少 OMDb API Key' }); return true; }
    if (!imdbId && !title) { sendResponse({ ok: false, error: '缺少 IMDb 编号或片名' }); return true; }
    let url = 'https://www.omdbapi.com/?apikey=' + encodeURIComponent(key);
    if (imdbId) url += '&i=' + encodeURIComponent(imdbId);
    else {
      url += '&t=' + encodeURIComponent(title) + '&type=' + encodeURIComponent(type || 'movie');
      if (year) url += '&y=' + encodeURIComponent(year);
    }
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
      .then((data) => sendResponse({ ok: true, payload: data ?? null }))
      .catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
    return true; // 异步 sendResponse，保持通道打开
  }
  if (message && message.type === 'pocket-evo-page') {
    // 代理外部影评聚合站页面（烂番茄 / Metacritic / Letterboxd）：扩展窗口直连这些站会被
    // CORS / 地区限制挡下，background fetch 命中 host_permissions 可拿到完整 HTML，
    // 再由窗口侧正则提分（评分解析逻辑在 domain/ratings.ts，便于单测）
    const url = typeof message.url === 'string' ? message.url : '';
    let host = '';
    try { host = new URL(url).host; } catch { /* 非法地址走拒绝分支 */ }
    if (!host || PAGE_PROXY_HOSTS.indexOf(host) < 0) {
      sendResponse({ ok: false, error: '不允许的页面地址' });
      return true;
    }
    fetch(url, { credentials: 'omit', headers: { 'Accept-Language': 'en-US,en;q=0.9' } })
      .then((r) => r.text().then((html) => sendResponse({ ok: r.ok, status: r.status, url: r.url || url, html })))
      .catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
    return true; // 异步 sendResponse，保持通道打开
  }
  if (message && message.type === 'pocket-evo-douban') {
    // 代理豆瓣请求：suggest 检索 + v2 API 详情；background fetch 命中 host_permissions，不受页面 CORS 限制
    const kind = message.kind === 'api' ? 'api' : 'suggest';
    const path = typeof message.path === 'string' ? message.path : '';
    const q = typeof message.q === 'string' ? message.q : '';
    if (kind === 'api' && !path) { sendResponse({ ok: false, error: '缺少豆瓣接口路径' }); return true; }
    if (kind === 'suggest' && !q) { sendResponse({ ok: false, error: '缺少豆瓣检索关键词' }); return true; }
    const request = kind === 'api'
      ? fetch('https://api.douban.com/v2/movie' + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'apikey=0ab215a8b1977939201640fa14c66bab',
      })
      : fetch('https://movie.douban.com/j/subject_suggest?q=' + encodeURIComponent(q));
    request
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
      .then((data) => sendResponse(kind === 'api' ? { ok: true, entry: data } : { ok: true, results: data }))
      .catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
    return true;
  }
  if (message && message.type === 'pocket-evo-poster') {
    // 代理海报图片：豆瓣等图床要求请求带 Referer，否则返回 418；扩展页面直载拿不到，这里补上
    const url = typeof message.url === 'string' ? message.url : '';
    if (!url || !/^https?:\/\//i.test(url)) { sendResponse({ ok: false, error: '非法海报地址' }); return true; }
    fetch(url, { referrer: 'https://movie.douban.com/', credentials: 'omit', signal: AbortSignal.timeout(10000) })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('HTTP ' + r.status))))
      .then((blob) => {
        if (!blob.type.startsWith('image/') || blob.size > 5_000_000) throw new Error('无效图片响应');
        const reader = new FileReader();
        reader.onload = () => sendResponse({ ok: true, dataUrl: String(reader.result || '') });
        reader.onerror = () => sendResponse({ ok: false, error: '海报读取失败' });
        reader.readAsDataURL(blob);
      })
      .catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
    return true;
  }
const APP_LOG_STORAGE_KEY = 'pocketEvo.logs';
const APP_LOG_LIMIT = 200;

function redactBgLog(raw: string): string {
  return raw
    .replace(/((?:password|passwd|secret|passkey|apikey|api_key|token|authkey)=)([^&\s;]+)/gi, '$1***')
    .replace(/(Cookie:\s*)([^\r\n]+)/gi, '$1***')
    .replace(/(Authorization:\s*Basic\s+)([^\r\n\s]+)/gi, '$1***');
}

async function appendBgLogs(entries: Array<{ level: 'info' | 'warn' | 'error'; message: string; detail?: string }>): Promise<void> {
  if (entries.length === 0) return;
  try {
    const stored = await chrome.storage.local.get(APP_LOG_STORAGE_KEY);
    const existing = Array.isArray(stored[APP_LOG_STORAGE_KEY]) ? stored[APP_LOG_STORAGE_KEY] : [];
    const nextEntries = entries.map((entry, idx) => ({
      id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      at: Date.now(),
      level: entry.level,
      scope: 'downloader',
      message: redactBgLog(entry.message),
      ...(entry.detail ? { detail: redactBgLog(entry.detail) } : {}),
    }));
    const merged = [...nextEntries.reverse(), ...existing].slice(0, APP_LOG_LIMIT);
    await chrome.storage.local.set({ [APP_LOG_STORAGE_KEY]: merged });
  } catch {
    /* ignore log write failure */
  }
}

interface BgServer {
  id: string;
  kind: 'qbittorrent' | 'transmission' | 'aria2';
  name: string;
  url: string;
  username?: string;
  password?: string;
  secret?: string;
  category?: string;
  defaultDirectory?: string;
}

interface BgHttpResponse {
  status: number;
  ok: boolean;
  text: string;
  getHeader: (name: string) => string | null;
}

function bgBytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function bgBase64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const clean = base64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function bgNativeFetch(url: string, init: RequestInit, timeoutMs = 20000): Promise<BgHttpResponse | null> {
  const browserApi = (globalThis as { browser?: { runtime?: { sendNativeMessage?: (id: string, msg: unknown) => Promise<unknown> } } }).browser;
  if (typeof browserApi?.runtime?.sendNativeMessage !== 'function') return null;
  const headers: Record<string, string> = {};
  if (init.headers) {
    new Headers(init.headers).forEach((v, k) => { headers[k] = v; });
  }
  let body: string | undefined;
  let bodyBase64: string | undefined;
  if (typeof init.body === 'string') {
    body = init.body;
  } else if (init.body != null) {
    const encoded = new Response(init.body);
    const ct = encoded.headers.get('content-type');
    if (ct && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
      headers['Content-Type'] = ct;
    }
    bodyBase64 = bgBytesToBase64(new Uint8Array(await encoded.arrayBuffer()));
  }
  const resp = await browserApi.runtime.sendNativeMessage('application.id', {
    action: 'fetch-downloader',
    url,
    method: (init.method ?? 'GET').toUpperCase(),
    headers,
    body,
    bodyBase64,
    timeoutMs,
  }) as { ok?: boolean; status?: number; text?: string; headers?: Record<string, string>; error?: string } | undefined;
  if (!resp) return null;
  if (resp.error && !resp.ok) throw new Error(resp.error);
  const respHeaders = resp.headers ?? {};
  return {
    status: Number(resp.status ?? 0),
    ok: Boolean(resp.ok),
    text: String(resp.text ?? ''),
    getHeader: (name: string) => respHeaders[name.toLowerCase()] ?? null,
  };
}

function createBgDownloaderHttp(label: string, pendingLogs: Array<{ level: 'info' | 'warn' | 'error'; message: string; detail?: string }>) {
  return async (url: string, init: RequestInit): Promise<BgHttpResponse> => {
    const method = (init.method ?? 'GET').toUpperCase();
    const startedAt = Date.now();
    let channel = 'fetch';
    try {
      let res: BgHttpResponse | null = null;
      try {
        const nativeRes = await bgNativeFetch(url, init, 20000);
        if (nativeRes) {
          channel = 'safari-native';
          res = nativeRes;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!/invalid call to sendNativeMessage|not found|native messaging|not supported/i.test(msg)) {
          throw err;
        }
      }
      if (!res) {
        await syncDownloaderDnrRules();
        const response = await fetch(url, { ...init, signal: AbortSignal.timeout(20000) });
        const text = await response.text();
        res = {
          status: response.status,
          ok: response.ok,
          text,
          getHeader: (name: string) => response.headers.get(name),
        };
      }
      const elapsed = Date.now() - startedAt;
      const isTrHandshake = res.status === 409 && url.includes('/transmission/rpc');
      const preview = res.text.trim().slice(0, 160);
      pendingLogs.push({
        level: res.ok || isTrHandshake ? 'info' : 'error',
        message: `[${label}] ${method} ${url} -> HTTP ${res.status}${isTrHandshake ? ' (获取 Session-Id)' : ''} (${elapsed}ms, ${channel})`,
        detail: preview && !isTrHandshake ? `响应: ${preview}` : undefined,
      });
      return res;
    } catch (error) {
      const elapsed = Date.now() - startedAt;
      const errMsg = error instanceof Error ? error.message : String(error);
      pendingLogs.push({
        level: 'error',
        message: `[${label}] ${method} ${url} 请求异常 (${elapsed}ms, ${channel})`,
        detail: errMsg,
      });
      throw error;
    }
  };
}

async function bgPushOne(
  server: BgServer,
  item: { base64: string; filename: string },
  directory: string,
  http: (url: string, init: RequestInit) => Promise<BgHttpResponse>,
): Promise<{ ok: boolean; message: string }> {
  const base = server.url.trim().replace(/\/+$/, '');
  const savePath = (directory || server.defaultDirectory || '').trim();
  const labels = [...new Set((server.category ?? '').split(/[,，\n]+/).map((s) => s.trim()).filter(Boolean))];

  if (server.kind === 'qbittorrent') {
    const login = await http(`${base}/api/v2/auth/login`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ username: server.username ?? '', password: server.password ?? '' }).toString(),
    });
    const loginBody = login.text.trim();
    if (!(login.ok && (loginBody === 'Ok.' || login.status === 204))) {
      return {
        ok: false,
        message: login.status === 403
          ? `登录失败（HTTP 403${loginBody ? `：${loginBody}` : ''}，可能是 qBittorrent CSRF/Origin/Host 校验或 IP 封禁）`
          : `登录失败（HTTP ${login.status}${loginBody ? `：${loginBody}` : ''}）`,
      };
    }
    const form = new FormData();
    form.append('torrents', new Blob([bgBase64ToBytes(item.base64)], { type: 'application/x-bittorrent' }), item.filename || 'pocket-evo.torrent');
    if (labels.length) form.append('tags', labels.join(','));
    if (savePath) form.append('savepath', savePath);
    const add = await http(`${base}/api/v2/torrents/add`, { method: 'POST', credentials: 'include', body: form });
    const body = add.text.trim();
    if (body === 'Ok.' || add.status === 204 || (add.ok && !body)) return { ok: true, message: '已推送' };
    if (body === 'Fails.') return { ok: false, message: '下载器拒绝（可能已存在）' };
    return { ok: false, message: body || `HTTP ${add.status}` };
  }

  if (server.kind === 'transmission') {
    const args: Record<string, unknown> = { metainfo: item.base64 };
    if (savePath) args['download-dir'] = savePath;
    const sendRpc = async (sessionId: string | null): Promise<BgHttpResponse> => {
      const headers = new Headers({ 'Content-Type': 'application/json' });
      if (server.username || server.password) {
        headers.set('Authorization', 'Basic ' + btoa(`${server.username ?? ''}:${server.password ?? ''}`));
      }
      if (sessionId) headers.set('X-Transmission-Session-Id', sessionId);
      return http(`${base}/transmission/rpc`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ method: 'torrent-add', arguments: args }),
      });
    };
    let sessionId: string | null = null;
    let res = await sendRpc(sessionId);
    for (let attempt = 0; attempt < 2 && res.status === 409; attempt += 1) {
      const nextId = res.getHeader('X-Transmission-Session-Id');
      if (!nextId) break;
      sessionId = nextId;
      res = await sendRpc(sessionId);
    }
    if (!res.ok) return { ok: false, message: `HTTP ${res.status}` };
    try {
      const parsed = JSON.parse(res.text) as { result?: string; arguments?: { 'torrent-duplicate'?: unknown } };
      if (parsed.result === 'success') {
        if (parsed.arguments?.['torrent-duplicate']) return { ok: false, message: '可能已存在' };
        return { ok: true, message: '已推送' };
      }
      return { ok: false, message: parsed.result ?? '推送失败' };
    } catch {
      return { ok: false, message: '响应解析失败' };
    }
  }

  // aria2
  const options: Record<string, string> = {};
  if (savePath) options.dir = savePath;
  const res = await http(`${base}/jsonrpc`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'pocket-evo',
      method: 'aria2.addTorrent',
      params: [`token:${server.secret ?? ''}`, item.base64, [], options],
    }),
  });
  if (!res.ok) return { ok: false, message: `HTTP ${res.status}` };
  try {
    const parsed = JSON.parse(res.text) as { error?: { message?: string } };
    if (parsed.error) return { ok: false, message: parsed.error.message ?? 'RPC 错误' };
    return { ok: true, message: labels.length ? '已推送；Aria2 不支持用户标签，未应用标签' : '已推送' };
  } catch {
    return { ok: false, message: '响应解析失败' };
  }
}

async function handlePushTorrentsMessage(message: {
  serverId?: string;
  directory?: string;
  host?: string;
  items?: Array<{ base64?: string; filename?: string }>;
}): Promise<{ ok: boolean; okCount: number; failCount: number; message: string }> {
  const pendingLogs: Array<{ level: 'info' | 'warn' | 'error'; message: string; detail?: string }> = [];
  try {
    const stored = await chrome.storage.local.get(DOWNLOADER_STORAGE_KEY);
    const raw = stored[DOWNLOADER_STORAGE_KEY];
    let servers: BgServer[] = [];
    if (typeof raw === 'string' && raw.trim()) {
      try { servers = JSON.parse(raw) as BgServer[]; } catch { servers = []; }
    } else if (Array.isArray(raw)) {
      servers = raw as BgServer[];
    }
    const server = servers.find((s) => s.id === message.serverId);
    if (!server) {
      pendingLogs.push({ level: 'error', message: `[悬浮推送] 未找到目标下载器 (${message.serverId ?? 'unknown'})` });
      await appendBgLogs(pendingLogs);
      return { ok: false, okCount: 0, failCount: 1, message: '未找到目标下载器，请在扩展设置中检查配置' };
    }
    const items = Array.isArray(message.items)
      ? message.items.filter((i): i is { base64: string; filename: string } => typeof i?.base64 === 'string' && i.base64.length > 0)
      : [];
    if (items.length === 0) {
      return { ok: false, okCount: 0, failCount: 1, message: '没有可推送的种子数据' };
    }
    const directory = typeof message.directory === 'string' ? message.directory.trim() : '';
    const host = typeof message.host === 'string' ? message.host : '站点';
    const http = createBgDownloaderHttp(`悬浮推送:${server.name}`, pendingLogs);

    let okCount = 0;
    let firstError = '';
    for (const item of items) {
      try {
        const res = await bgPushOne(server, { base64: item.base64, filename: item.filename || 'torrent.torrent' }, directory, http);
        if (res.ok) {
          okCount += 1;
          if (items.length === 1) {
            pendingLogs.push({
              level: 'info',
              message: `[悬浮推送:${server.name}] ${item.filename || 'torrent.torrent'} 推送成功`,
              detail: `目录: ${directory || server.defaultDirectory || '默认目录'}`,
            });
          }
        } else {
          if (!firstError) firstError = res.message;
          pendingLogs.push({
            level: 'error',
            message: `[悬浮推送:${server.name}] ${item.filename || 'torrent.torrent'} 推送失败`,
            detail: res.message,
          });
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        if (!firstError) firstError = errMsg;
        pendingLogs.push({
          level: 'error',
          message: `[悬浮推送:${server.name}] ${item.filename || 'torrent.torrent'} 推送异常`,
          detail: errMsg,
        });
      }
    }
    const failCount = items.length - okCount;
    if (items.length > 1) {
      pendingLogs.push({
        level: failCount > 0 ? 'warn' : 'info',
        message: `[悬浮批量推送:${server.name}] ${host} 共 ${items.length} 个种子：成功 ${okCount}，失败 ${failCount}`,
      });
    }
    await appendBgLogs(pendingLogs);
    const dirLabel = directory || server.defaultDirectory || '默认目录';
    const summary = items.length === 1
      ? (okCount === 1 ? `已推送到 ${server.name} · ${dirLabel}` : `推送失败：${firstError || '未知错误'}`)
      : (failCount === 0
          ? `批量推送完成：${okCount}/${items.length} 成功（${server.name} · ${dirLabel}）`
          : `批量推送完成：${okCount}/${items.length} 成功，${failCount} 失败${firstError ? `（${firstError}）` : ''}`);
    return { ok: failCount === 0, okCount, failCount, message: summary };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    pendingLogs.push({ level: 'error', message: '[悬浮推送] 后台处理异常', detail: errMsg });
    await appendBgLogs(pendingLogs);
    return { ok: false, okCount: 0, failCount: 1, message: `推送异常：${errMsg}` };
  }
}

async function handleSpaGrabMessage(message: {
  kind?: 'mteam' | 'sunnypt';
  host?: string;
  id?: string;
}): Promise<{ ok: boolean; base64?: string; filename?: string; error?: string; rateLimited?: boolean }> {
  const id = String(message.id ?? '').trim();
  const host = String(message.host ?? '').trim().toLowerCase();
  if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) return { ok: false, error: '无效的种子编号' };
  try {
    const stored = await chrome.storage.local.get('pocketEvo.sites');
    const raw = stored['pocketEvo.sites'];
    let sites: Array<{ address?: string; token?: string; cookie?: string }> = [];
    if (typeof raw === 'string' && raw.trim()) {
      try { sites = JSON.parse(raw); } catch { sites = []; }
    } else if (Array.isArray(raw)) {
      sites = raw;
    }
    const matched = sites.find((s) => {
      try { return new URL(String(s.address ?? '')).hostname.toLowerCase() === host; } catch { return false; }
    }) ?? sites.find((s) => String(s.address ?? '').toLowerCase().includes(message.kind === 'sunnypt' ? 'sunnypt' : 'm-team'));
    const token = matched?.token?.trim() ?? '';
    if (!token) {
      return { ok: false, error: `${message.kind === 'sunnypt' ? 'SunnyPT' : 'M-Team'} 下载需要 API Key，请先在扩展站点管理中保存该站点的 Token / API Key` };
    }

    let dlUrl = '';
    const fetchHeaders: Record<string, string> = {};
    if (message.kind === 'sunnypt') {
      dlUrl = `https://api.sunnypt.top/api/v1/mp/torrents/${id}/download`;
      fetchHeaders['X-API-Key'] = token;
    } else {
      const apiOrigin = host.endsWith('.io') ? 'https://api.m-team.io' : 'https://api.m-team.cc';
      const boundary = `PocketEvo${crypto.randomUUID().replace(/-/g, '')}`;
      const genRes = await fetch(`${apiOrigin}/api/torrent/genDlToken`, {
        method: 'POST',
        credentials: 'omit',
        headers: {
          Accept: 'application/json',
          'x-api-key': token,
          Origin: `https://${host}`,
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
        },
        body: `--${boundary}\r\nContent-Disposition: form-data; name="id"\r\n\r\n${id}\r\n--${boundary}--\r\n`,
        signal: AbortSignal.timeout(15000),
      });
      if (!genRes.ok) {
        return { ok: false, error: `MT 生成下载链接失败（HTTP ${genRes.status}）`, rateLimited: genRes.status === 429 || genRes.status === 503 };
      }
      const genJson = (await genRes.json()) as { message?: string; code?: unknown; data?: unknown };
      if (genJson?.message !== 'SUCCESS' || typeof genJson.data !== 'string') {
        return { ok: false, error: 'MT 下载接口未成功生成链接，请检查 API Key 权限' };
      }
      dlUrl = genJson.data;
    }

    const dlRes = await fetch(dlUrl, { credentials: 'omit', headers: fetchHeaders, signal: AbortSignal.timeout(20000) });
    if (!dlRes.ok) {
      return { ok: false, error: `HTTP ${dlRes.status}`, rateLimited: dlRes.status === 429 || dlRes.status === 503 };
    }
    const bytes = new Uint8Array(await dlRes.arrayBuffer());
    if (bytes.length < 10 || bytes[0] !== 0x64) {
      return { ok: false, error: '返回内容不是有效的 .torrent 文件', rateLimited: true };
    }
    return { ok: true, base64: bgBytesToBase64(bytes), filename: `${id}.torrent` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

  if (message && message.type === 'pocket-evo-spa-grab') {
    void handleSpaGrabMessage(message as { kind?: 'mteam' | 'sunnypt'; host?: string; id?: string }).then((res) => sendResponse(res));
    return true;
  }
  if (message && message.type === 'pocket-evo-push-torrents') {
    void handlePushTorrentsMessage(message as {
      serverId?: string;
      directory?: string;
      host?: string;
      items?: Array<{ base64?: string; filename?: string }>;
    }).then((res) => sendResponse(res));
    return true;
  }
  return false;
});
