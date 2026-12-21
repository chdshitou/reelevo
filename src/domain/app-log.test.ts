import { describe, expect, it } from 'vitest';
import {
  appendAppLog,
  createAppLogEntry,
  filterAppLogs,
  formatAppLogsText,
  redactLogText,
} from './app-log';

describe('app-log', () => {
  it('redacts sensitive credentials from log messages and details', () => {
    const raw = 'POST /api/v2/auth/login username=admin&password=mySecret123&apikey=abc999 Cookie: uid=1; pass=xyz';
    const clean = redactLogText(raw);
    expect(clean).not.toContain('mySecret123');
    expect(clean).not.toContain('abc999');
    expect(clean).not.toContain('uid=1');
    expect(clean).toContain('password=***');
    expect(clean).toContain('Cookie: ***');
  });

  it('keeps latest entries within limit and supports scope/error filtering', () => {
    let logs = appendAppLog([], createAppLogEntry('downloader', 'error', 'HTTP 403', 'POST /api/v2/auth/login', 1000), 3);
    logs = appendAppLog(logs, createAppLogEntry('search', 'info', '搜索完成', '命中 12 条', 2000), 3);
    logs = appendAppLog(logs, createAppLogEntry('site', 'warn', '站点超时', 'HTTP 504', 3000), 3);
    logs = appendAppLog(logs, createAppLogEntry('system', 'info', '启动', undefined, 4000), 3);

    expect(logs).toHaveLength(3);
    expect(logs[0]!.scope).toBe('system');
    expect(filterAppLogs(logs, 'error')).toHaveLength(1);
    expect(filterAppLogs(logs, 'search')).toHaveLength(1);
    expect(formatAppLogsText(logs)).toContain('[系统] 启动');
  });
});
