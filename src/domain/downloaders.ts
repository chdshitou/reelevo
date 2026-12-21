/**
 * 下载器推送领域层。
 *
 * 把当前页种子（base64）推到 qBittorrent / Transmission / Aria2。
 * 这里只放纯逻辑：请求构造、响应判定、种子链接提取、存储结构。
 * 真实 IO 通过注入的 HttpExecutor 完成，便于单测，也不绑定具体运行时。
 */

export type DownloaderKind = 'qbittorrent' | 'transmission' | 'aria2';

export interface DownloaderServer {
  id: string;
  isDefault?: boolean;
  kind: DownloaderKind;
  name: string;
  /** 基地址，不含末尾斜杠，如 http://127.0.0.1:8080 */
  url: string;
  username?: string;
  password?: string;
  /** Aria2 RPC secret（--rpc-secret） */
  secret?: string;
  category?: string;
  /** 默认下载目录：未选择目录时使用 */
  defaultDirectory?: string;
  /** 预设目录列表，推送时可手动选择 */
  directories?: DownloaderDirectory[];
}

export interface DownloaderDirectory {
  name: string;
  path: string;
}

export function defaultDownloader(servers: DownloaderServer[]): DownloaderServer | undefined {
  if (servers.length === 1) return servers[0];
  const defaults = servers.filter((server) => server.isDefault);
  return defaults.length === 1 ? defaults[0] : undefined;
}

export function downloadDirectories(server: DownloaderServer): DownloaderDirectory[] {
  const directories = new Map<string, DownloaderDirectory>();
  for (const directory of server.directories ?? []) {
    const path = directory.path.trim();
    if (path) directories.set(path, { name: directory.name.trim() || path, path });
  }
  return [...directories.values()];
}

export function defaultDownloadDirectory(server: DownloaderServer): string | null {
  if (server.defaultDirectory?.trim()) return server.defaultDirectory.trim();
  const directories = downloadDirectories(server);
  return directories.length > 1 ? null : directories[0]?.path ?? '';
}

export type FloatPushTarget =
  | { kind: 'no-server' }
  | { kind: 'auto'; server: DownloaderServer; directory: string }
  | { kind: 'need-selection'; reason: 'multiple-servers' | 'multiple-directories'; serverId: string; directory: string };

/**
 * 解析悬浮窗一键推送的目标下载器与目录：
 * - 1 个下载器或已设默认下载器 + 唯一/默认目录 → 直接自动推送
 * - 多个下载器未设默认，或目标下载器有多个目录且未设默认 → 需要用户手动选择
 */
export function resolveFloatPushTarget(servers: DownloaderServer[]): FloatPushTarget {
  if (servers.length === 0) return { kind: 'no-server' };
  const server = defaultDownloader(servers);
  if (!server) {
    return {
      kind: 'need-selection',
      reason: 'multiple-servers',
      serverId: servers[0]!.id,
      directory: servers[0]!.defaultDirectory?.trim() ?? '',
    };
  }
  const directory = defaultDownloadDirectory(server);
  if (directory === null) {
    return {
      kind: 'need-selection',
      reason: 'multiple-directories',
      serverId: server.id,
      directory: '',
    };
  }
  return { kind: 'auto', server, directory };
}

export interface TorrentPayload {
  /** base64 编码的 .torrent 内容（不含 data: 前缀） */
  base64: string;
  filename?: string;
  category?: string;
  savePath?: string;
  paused?: boolean;
}

export interface HttpResponse {
  status: number;
  ok: boolean;
  text: string;
  getHeader: (name: string) => string | null;
}

export type HttpExecutor = (url: string, init: RequestInit) => Promise<HttpResponse>;

export interface PushResult {
  serverId: string;
  ok: boolean;
  message: string;
}

export const DOWNLOADER_KIND_LABELS: Record<DownloaderKind, string> = {
  qbittorrent: 'qBittorrent',
  transmission: 'Transmission',
  aria2: 'Aria2',
};

/** base64 → Uint8Array（浏览器与 Node 均可） */
export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const clean = base64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const binary = atob(clean);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  return new Uint8Array(Buffer.from(clean, 'base64'));
}

function trimBase(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function userLabels(payload: TorrentPayload, server: DownloaderServer): string[] {
  return [...new Set((payload.category ?? server.category ?? '').split(/[,，\n]+/).map((label) => label.trim()).filter(Boolean))];
}

function pickPath(payloadPath?: string, serverPath?: string): string | undefined {
  return payloadPath || serverPath || undefined;
}

function isQbittorrentLoginOk(login: HttpResponse): boolean {
  return login.text.trim() === 'Ok.' || login.status === 204;
}

function qbittorrentLoginError(login: HttpResponse): string {
  const body = login.text.trim();
  if (login.status === 403) {
    return `登录失败（HTTP 403${body ? `：${body}` : ''}，可能是 qBittorrent CSRF/Origin/Host 校验或 IP 封禁）`;
  }
  return `登录失败（HTTP ${login.status}${body ? `：${body}` : ''}）`;
}

async function qbittorrentPush(server: DownloaderServer, payload: TorrentPayload, http: HttpExecutor): Promise<PushResult> {
  const base = trimBase(server.url);
  const login = await http(`${base}/api/v2/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: server.username ?? '', password: server.password ?? '' }).toString(),
  });
  if (!isQbittorrentLoginOk(login)) {
    return { serverId: server.id, ok: false, message: qbittorrentLoginError(login) };
  }
  const form = new FormData();
  form.append('torrents', new Blob([base64ToBytes(payload.base64)], { type: 'application/x-bittorrent' }), payload.filename ?? 'pocket-evo.torrent');
  const labels = userLabels(payload, server);
  const savePath = pickPath(payload.savePath, server.defaultDirectory);
  if (labels.length) form.append('tags', labels.join(','));
  if (savePath) form.append('savepath', savePath);
  if (payload.paused) {
    form.append('paused', 'true');
    form.append('stopped', 'true');
  }
  const add = await http(`${base}/api/v2/torrents/add`, { method: 'POST', credentials: 'include', body: form });
  const body = add.text.trim();
  if (body === 'Ok.' || add.status === 204 || (add.ok && !body)) return { serverId: server.id, ok: true, message: '已推送' };
  if (body === 'Fails.') return { serverId: server.id, ok: false, message: '下载器拒绝（可能已存在）' };
  return { serverId: server.id, ok: false, message: body || `HTTP ${add.status}` };
}

function transmissionBody(method: string, args: Record<string, unknown>): RequestInit {
  return {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ method, arguments: args }),
  };
}

async function transmissionRpc(server: DownloaderServer, method: string, args: Record<string, unknown>, http: HttpExecutor, sessionId?: string | null): Promise<HttpResponse> {
  const init = transmissionBody(method, args);
  const headers = new Headers(init.headers as HeadersInit);
  if (server.username || server.password) {
    headers.set('Authorization', 'Basic ' + btoaSafe((server.username ?? '') + ':' + (server.password ?? '')));
  }
  if (sessionId) headers.set('X-Transmission-Session-Id', sessionId);
  return http(`${trimBase(server.url)}/transmission/rpc`, { ...init, headers });
}

function btoaSafe(value: string): string {
  if (typeof btoa === 'function') return btoa(value);
  return Buffer.from(value, 'utf8').toString('base64');
}

async function transmissionRpcWithSession(
  server: DownloaderServer,
  method: string,
  args: Record<string, unknown>,
  http: HttpExecutor,
  initialSessionId?: string | null,
): Promise<{ response: HttpResponse; sessionId: string | null }> {
  let sessionId = initialSessionId ?? null;
  let response = await transmissionRpc(server, method, args, http, sessionId);
  for (let attempt = 0; attempt < 2 && response.status === 409; attempt += 1) {
    const nextId = response.getHeader('X-Transmission-Session-Id');
    if (!nextId) break;
    sessionId = nextId;
    response = await transmissionRpc(server, method, args, http, sessionId);
  }
  return { response, sessionId };
}

async function transmissionPush(server: DownloaderServer, payload: TorrentPayload, http: HttpExecutor): Promise<PushResult> {
  const args: Record<string, unknown> = { metainfo: payload.base64 };
  const savePath = pickPath(payload.savePath, server.defaultDirectory);
  if (savePath) args['download-dir'] = savePath;
  if (payload.paused) args.paused = true;
  const { response, sessionId } = await transmissionRpcWithSession(server, 'torrent-add', args, http);
  if (!response.ok) return { serverId: server.id, ok: false, message: `HTTP ${response.status}` };
  try {
    const parsed = JSON.parse(response.text) as { result?: string; arguments?: {
      'torrent-added'?: { id?: number }; 'torrent-duplicate'?: unknown;
    } };
    if (parsed.result === 'success') {
      if (parsed.arguments?.['torrent-duplicate']) return { serverId: server.id, ok: false, message: '可能已存在' };
      const labels = userLabels(payload, server);
      if (labels.length) {
        const warning: PushResult = { serverId: server.id, ok: true, message: '种子已添加，但用户标签设置失败，请在下载器检查版本支持并手动补标签，不要重复下载' };
        const id = parsed.arguments?.['torrent-added']?.id;
        if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 0) return warning;
        try {
          const labelArgs = { ids: [id], labels };
          let updated = await transmissionRpc(server, 'torrent-set', labelArgs, http, sessionId);
          if (updated.status === 409) {
            updated = await transmissionRpc(server, 'torrent-set', labelArgs, http, updated.getHeader('X-Transmission-Session-Id'));
          }
          if (!updated.ok || JSON.parse(updated.text).result !== 'success') return warning;
        } catch { return warning; }
      }
      return { serverId: server.id, ok: true, message: '已推送' };
    }
    return { serverId: server.id, ok: false, message: parsed.result ?? '推送失败' };
  } catch {
    return { serverId: server.id, ok: false, message: '响应解析失败' };
  }
}

function aria2Body(server: DownloaderServer, method: string, params: unknown[]): RequestInit {
  const token = `token:${server.secret ?? ''}`;
  return {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 'pocket-evo', method, params: [token, ...params] }),
  };
}

async function aria2Push(server: DownloaderServer, payload: TorrentPayload, http: HttpExecutor): Promise<PushResult> {
  const options: Record<string, string> = {};
  const savePath = pickPath(payload.savePath, server.defaultDirectory);
  if (savePath) options.dir = savePath;
  if (payload.paused) options.pause = 'true';
  const response = await http(`${trimBase(server.url)}/jsonrpc`, aria2Body(server, 'aria2.addTorrent', [payload.base64, [], options]));
  if (!response.ok) return { serverId: server.id, ok: false, message: `HTTP ${response.status}` };
  try {
    const parsed = JSON.parse(response.text) as { error?: { message?: string }; result?: unknown };
    if (parsed.error) return { serverId: server.id, ok: false, message: parsed.error.message ?? 'RPC 错误' };
    return { serverId: server.id, ok: true, message: userLabels(payload, server).length ? '已推送；Aria2 不支持用户标签，未应用标签' : '已推送' };
  } catch {
    return { serverId: server.id, ok: false, message: '响应解析失败' };
  }
}

/** 把种子推送到单个下载器 */
export function pushTorrent(server: DownloaderServer, payload: TorrentPayload, http: HttpExecutor): Promise<PushResult> {
  if (server.kind === 'qbittorrent') return qbittorrentPush(server, payload, http);
  if (server.kind === 'transmission') return transmissionPush(server, payload, http);
  return aria2Push(server, payload, http);
}

/** 并发推送到多个下载器，逐个返回结果 */
export async function pushTorrentToMany(servers: DownloaderServer[], payload: TorrentPayload, http: HttpExecutor): Promise<PushResult[]> {
  return Promise.all(servers.map((server) => pushTorrent(server, payload, http)));
}

/** 测试连接：各取一个轻量只读接口 */
export async function testConnection(server: DownloaderServer, http: HttpExecutor): Promise<{ ok: boolean; message: string }> {
  const base = trimBase(server.url);
  try {
    if (server.kind === 'qbittorrent') {
      const login = await http(`${base}/api/v2/auth/login`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ username: server.username ?? '', password: server.password ?? '' }).toString(),
      });
      if (!isQbittorrentLoginOk(login)) return { ok: false, message: qbittorrentLoginError(login) };
      const version = await http(`${base}/api/v2/app/version`, { method: 'GET', credentials: 'include' });
      if (!version.ok) {
        return {
          ok: false,
          message: version.status === 403
            ? `认证后访问被拒（HTTP 403，请检查 qBittorrent CSRF/Host 验证或 Cookie）`
            : `HTTP ${version.status}`,
        };
      }
      return { ok: true, message: `qBittorrent ${version.text.trim()}` };
    }
    if (server.kind === 'transmission') {
      const { response } = await transmissionRpcWithSession(server, 'session-get', {}, http);
      if (response.status === 409) {
        return { ok: false, message: 'HTTP 409（未获取到 X-Transmission-Session-Id，请检查反向代理是否剥离了该响应头）' };
      }
      return { ok: response.ok, message: response.ok ? 'Transmission 已连接' : `HTTP ${response.status}` };
    }
    const response = await http(`${base}/jsonrpc`, aria2Body(server, 'aria2.getVersion', []));
    if (!response.ok) return { ok: false, message: `HTTP ${response.status}` };
    const parsed = JSON.parse(response.text) as { error?: { message?: string }; result?: { version?: string } };
    if (parsed.error) return { ok: false, message: parsed.error.message ?? 'RPC 错误' };
    return { ok: true, message: `Aria2 ${parsed.result?.version ?? ''}`.trim() };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : '连接失败' };
  }
}

const TORRENT_HINT = /\.torrent(\?|$)|download\.php|down\.php|dl\.php|get_torrent|attachment\.php|torrent_id=|torrents\/\d+|\/download|passkey|announce|action=download|id=\d/i;

/** 从页面 HTML 里提取候选种子下载链接（绝对 URL，去重） */
export function extractTorrentLinks(html: string, baseUrl: string): string[] {
  let base: URL;
  try { base = new URL(baseUrl); } catch { return []; }
  const found = new Set<string>();
  const patterns = [
    /href\s*=\s*["']([^"']+)["']/gi,
    /(?:https?:)?\/\/[^\s"'<>]+\.torrent(?:\?[^\s"'<>]*)?/gi,
  ];
  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(html))) {
      const raw = match[1] ?? match[0];
      if (!raw || !TORRENT_HINT.test(raw)) continue;
      try {
        const absolute = new URL(raw, base.origin);
        if (absolute.protocol !== 'http:' && absolute.protocol !== 'https:') continue;
        found.add(absolute.toString());
      } catch { /* 忽略非法 URL */ }
    }
  }
  return [...found].slice(0, 20);
}

const STORAGE_KEY = 'pocketEvo.downloaders';

/** 读取已配置的下载器列表（容错：坏数据返回空数组） */
export function parseServers(raw: string | null | undefined): DownloaderServer[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isServer);
  } catch {
    return [];
  }
}

function isServer(value: unknown): value is DownloaderServer {
  if (!value || typeof value !== 'object') return false;
  const server = value as Partial<DownloaderServer>;
  return typeof server.id === 'string'
    && typeof server.url === 'string'
    && (server.kind === 'qbittorrent' || server.kind === 'transmission' || server.kind === 'aria2')
    && typeof server.name === 'string';
}

export function serializeServers(servers: DownloaderServer[]): string {
  return JSON.stringify(servers);
}

export const DOWNLOADER_STORAGE_KEY = STORAGE_KEY;

/** 按下载器 ID 合并（恢复备份用）：已存在的保留，返回新增数量 */
export function mergeServersById(
  existing: DownloaderServer[],
  incoming: DownloaderServer[],
): { servers: DownloaderServer[]; added: number } {
  const known = new Set(existing.map((server) => server.id));
  const added: DownloaderServer[] = [];
  for (const server of incoming) {
    if (known.has(server.id)) continue;
    known.add(server.id);
    added.push(server);
  }
  return { servers: [...existing, ...added], added: added.length };
}

export function createServerId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `dl_${Date.now().toString(36)}_${rand}`;
}
