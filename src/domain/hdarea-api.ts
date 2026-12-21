import type { HttpExecutor, HttpResponse } from './downloaders';
import { siteOrigin, type StoredSite } from './site-store';

export function isHDAreaAddress(address: string): boolean {
  try {
    const host = new URL(address).hostname.toLowerCase().replace(/^www\./, '');
    return host === 'hdarea.club' || host.endsWith('.hdarea.club') || host === 'hdarea.co' || host.endsWith('.hdarea.co');
  } catch { return false; }
}

export function hdareaApiUrl(site: StoredSite, path: string): string {
  const suffix = path.replace(/^\/+/, '');
  return `${siteOrigin(site)}/api/v1/${suffix}`;
}

export function hdareaApiHeaders(site: StoredSite): Record<string, string> {
  const key = site.token?.trim() ?? '';
  if (!key) throw new Error('请在 HDArea 站点设置中填写 API Key');
  return { Accept: 'application/json', 'X-API-Key': key };
}

/** Call HDArea's documented JSON gateway without forwarding browser cookies. */
export async function hdareaApiRequest(
  site: StoredSite,
  url: string,
  http: HttpExecutor,
  method: 'GET' | 'POST' = 'GET',
  body?: Record<string, unknown>,
): Promise<{ response: HttpResponse; payload: Record<string, unknown> }> {
  const endpoint = new URL(url);
  if (endpoint.origin !== new URL(siteOrigin(site)).origin || !endpoint.pathname.startsWith('/api/v1/')) {
    throw new Error('HDArea API 地址无效');
  }
  const headers = hdareaApiHeaders(site);
  if (body) headers['Content-Type'] = 'application/json';
  const response = await http(endpoint.href, {
    method,
    credentials: 'omit',
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let payload: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(response.text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) payload = parsed as Record<string, unknown>;
  } catch { /* handled below */ }
  if (!response.ok) {
    const rawMessage = typeof payload.message === 'string' ? payload.message : typeof payload.msg === 'string' ? payload.msg : '';
    // Preserve the server's actionable message, while preventing an API key echoed by an upstream
    // gateway from appearing in the UI or logs.
    const key = site.token?.trim() ?? '';
    const message = (key && rawMessage.includes(key) ? rawMessage.replaceAll(key, '[已隐藏]') : rawMessage).trim().slice(0, 180);
    const detail = response.status === 401 ? 'API Key 无效或缺失'
      : response.status === 403 ? `${message ? `${message}；` : ''}令牌权限、IP 白名单或站点 API 状态不允许此请求`
        : response.status === 404 ? 'API 路径不存在或当前账号不可见'
          : response.status === 429 ? '请求频率超限，请稍后重试'
            : message || `HTTP ${response.status}`;
    throw new Error(`HDArea ${endpoint.pathname}：${detail}`);
  }
  if (!Object.keys(payload).length) throw new Error(`HDArea ${endpoint.pathname} 未返回有效 JSON`);
  const code = payload.code;
  if (payload.success === false || (code != null && String(code) !== '0')) {
    const message = typeof payload.message === 'string' ? payload.message : typeof payload.msg === 'string' ? payload.msg : '接口返回业务错误';
    throw new Error(`HDArea ${endpoint.pathname}：${message}`);
  }
  return { response, payload };
}

export function hdaAreaPayloadData(payload: Record<string, unknown>): unknown {
  return payload.data ?? payload;
}
