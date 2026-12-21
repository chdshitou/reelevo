/**
 * 运行日志领域层：记录下载器通信、聚合搜索、站点读取与系统环境关键事件，
 * 便于定位 HTTP 403、超时、解析异常等问题，并自动对敏感凭据脱敏。
 */

export type AppLogLevel = 'debug' | 'info' | 'warn' | 'error';
export type AppLogScope = 'downloader' | 'search' | 'site' | 'system';
export type AppLogFilter = 'all' | 'error' | 'debug' | 'info' | AppLogScope;

export interface AppLogEntry {
  id: string;
  at: number;
  level: AppLogLevel;
  scope: AppLogScope;
  message: string;
  detail?: string;
}

export const APP_LOG_LIMIT = 200;

export const APP_LOG_SCOPE_LABELS: Record<AppLogScope, string> = {
  downloader: '下载器',
  search: '聚合搜索',
  site: '站点读取',
  system: '系统',
};

export const APP_LOG_LEVEL_LABELS: Record<AppLogLevel, string> = {
  debug: 'DEBUG',
  info: 'INFO',
  warn: 'WARN',
  error: 'ERR',
};

/** 脱敏处理：避免把密码、Cookie、Passkey、API Key 或 RPC Secret 写入持久化日志 */
export function redactLogText(raw: string): string {
  return raw
    .replace(/((?:password|passwd|secret|passkey|apikey|api_key|token|authkey)=)([^&\s;]+)/gi, '$1***')
    .replace(/(Cookie:\s*)([^\r\n]+)/gi, '$1***')
    .replace(/(Authorization:\s*Basic\s+)([^\r\n\s]+)/gi, '$1***');
}

export function createAppLogEntry(
  scope: AppLogScope,
  level: AppLogLevel,
  message: string,
  detail?: string,
  at = Date.now(),
): AppLogEntry {
  return {
    id: `${at}-${Math.random().toString(36).slice(2, 7)}`,
    at,
    level,
    scope,
    message: redactLogText(message).slice(0, 300),
    detail: detail ? redactLogText(detail).slice(0, 800) : undefined,
  };
}

export function appendAppLog(
  logs: AppLogEntry[],
  entry: AppLogEntry,
  limit = APP_LOG_LIMIT,
): AppLogEntry[] {
  return [entry, ...logs].slice(0, Math.max(1, limit));
}

export function normalizeAppLogs(raw: unknown): AppLogEntry[] {
  if (!Array.isArray(raw)) return [];
  const validLevels = new Set<AppLogLevel>(['debug', 'info', 'warn', 'error']);
  const validScopes = new Set<AppLogScope>(['downloader', 'search', 'site', 'system']);
  const out: AppLogEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const level = validLevels.has(record.level as AppLogLevel) ? (record.level as AppLogLevel) : 'info';
    const scope = validScopes.has(record.scope as AppLogScope) ? (record.scope as AppLogScope) : 'system';
    const message = typeof record.message === 'string' ? record.message.trim() : '';
    const at = typeof record.at === 'number' && Number.isFinite(record.at) ? record.at : Date.now();
    if (!message) continue;
    out.push({
      id: typeof record.id === 'string' && record.id ? record.id : `${at}-${out.length}`,
      at,
      level,
      scope,
      message: redactLogText(message),
      detail: typeof record.detail === 'string' && record.detail.trim() ? redactLogText(record.detail.trim()) : undefined,
    });
    if (out.length >= APP_LOG_LIMIT) break;
  }
  return out;
}

export function filterAppLogs(logs: AppLogEntry[], filter: AppLogFilter): AppLogEntry[] {
  if (filter === 'all') return logs;
  if (filter === 'error') return logs.filter((entry) => entry.level === 'error' || entry.level === 'warn');
  if (filter === 'debug' || filter === 'info') return logs.filter((entry) => entry.level === filter);
  return logs.filter((entry) => entry.scope === filter);
}

export function formatLogTime(at: number): string {
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatAppLogsText(logs: AppLogEntry[]): string {
  return logs.map((entry) => {
    const head = `[${formatLogTime(entry.at)}] [${APP_LOG_LEVEL_LABELS[entry.level]}] [${APP_LOG_SCOPE_LABELS[entry.scope]}] ${entry.message}`;
    return entry.detail ? `${head}\n  ${entry.detail}` : head;
  }).join('\n');
}
