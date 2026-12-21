import type { HttpExecutor, HttpResponse } from './downloaders';
import type { StoredSite } from './site-store';

export const PIGGO_API_PREFIX = '/v1/api';
export const PIGGO_API_ORIGIN = 'https://api.piggo.me';

export interface PiggoEnvelope {
  code?: unknown;
  data?: unknown;
  msg?: unknown;
  time?: unknown;
}

export function piggoApiUrl(_site: StoredSite, endpoint: string): string {
  const path = endpoint.replace(/^\/+/, '');
  // Piggo lab API has its own host. The member site host returns a SPA/WAF
  // response for these routes, even though its hostname looks otherwise valid.
  return `${PIGGO_API_ORIGIN}${PIGGO_API_PREFIX}/${path}`;
}

export function piggoApiHeaders(site: StoredSite): Record<string, string> {
  const token = site.token?.trim() ?? '';
  if (!/^[0-9a-f]{32}$/.test(token)) {
    throw new Error('请在猪猪站点设置中填写个人中心创建的 32 位小写十六进制存取令牌');
  }
  return {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function message(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isCloudflareChallenge(response: HttpResponse): boolean {
  if (response.status !== 403 && response.status !== 503) return false;
  const body = response.text.slice(0, 16000).toLowerCase();
  return body.includes('cloudflare') && (
    body.includes('challenge-platform') ||
    body.includes('cf-chl-') ||
    body.includes('just a moment') ||
    body.includes('attention required')
  );
}

function piggoError(response: HttpResponse, envelope: PiggoEnvelope | null): Error {
  const data = record(envelope?.data);
  if (data?.code === 'notice_unread') {
    const gate = record(data.notice_gate);
    const title = message(gate?.title);
    const wait = typeof gate?.read_wait === 'number' ? `，需在前台停留 ${gate.read_wait} 秒` : '';
    return new Error(`猪猪有必读公告${title ? `「${title}」` : ''}未读${wait}。请打开站点前台阅读后重试；插件无法替你标记已读。`);
  }

  const serverMessage = message(envelope?.msg);
  const feeHint = /饲料|付费|收费|扣除|余额不足|支付|feed|credit|payment|paid/i.test(serverMessage)
    ? '；该种子可能需要扣除饲料，请先在站点确认所需数量和余额'
    : '';
  const withFeeHint = (text: string): string => `${text}${feeHint}`;
  if (isCloudflareChallenge(response)) {
    return new Error('Piggo 的 API 请求被 Cloudflare 验证页拦截，尚未收到 Piggo 接口响应。请先在 Safari 打开猪猪站点并完成验证，再重试；若仍出现，请联系站点确认 /v1/api 是否允许当前网络访问。');
  }
  if (response.status === 401) return new Error('猪猪存取令牌无效，或站点已关闭存取令牌。请重新创建令牌并确认实验室接口已启用。');
  if (response.status === 403) return new Error(serverMessage ? withFeeHint(`猪猪接口拒绝访问：${serverMessage}`) : '猪猪接口无权访问，请检查令牌权限及实验室接口状态。');
  if (response.status === 404) return new Error('猪猪未找到该资源，或当前账号无权查看。');
  if (response.status === 468) return new Error('猪猪 API 网关拒绝了请求（HTTP 468）。请确认请求使用 POST，并发送到独立 API 地址 api.piggo.me。');
  if (response.status === 422) return new Error(serverMessage ? withFeeHint(`猪猪接口参数无效：${serverMessage}`) : '猪猪接口参数无效，请检查搜索条件。');
  if (response.status === 429) {
    const retryAfter = response.getHeader('Retry-After');
    return new Error(`猪猪接口请求频率超限${retryAfter ? `，请 ${retryAfter} 秒后重试` : '，请稍后重试'}。`);
  }
  if (response.status >= 500) return new Error(`猪猪接口暂时不可用（HTTP ${response.status}）`);
  return new Error(serverMessage ? withFeeHint(`猪猪接口请求失败：${serverMessage}`) : `猪猪接口请求失败（HTTP ${response.status}）`);
}

/**
 * Piggo lab API: query endpoints use JSON POST bodies and Bearer access tokens.
 * Deliberately does not send browser cookies, visitor ids, or legacy web signatures.
 */
export async function piggoApiPost(
  site: StoredSite,
  endpoint: string,
  body: Record<string, unknown>,
  http: HttpExecutor,
): Promise<{ envelope: PiggoEnvelope; data: unknown }> {
  const response = await http(piggoApiUrl(site, endpoint), {
    method: 'POST',
    credentials: 'omit',
    headers: piggoApiHeaders(site),
    body: JSON.stringify(body),
  });

  let envelope: PiggoEnvelope | null = null;
  try {
    envelope = JSON.parse(response.text) as PiggoEnvelope;
  } catch {
    if (!response.ok) throw piggoError(response, null);
    throw new Error('猪猪接口未返回有效 JSON');
  }

  // notice_unread is intentionally signaled in HTTP 403 while outer code remains 0.
  if (record(envelope.data)?.code === 'notice_unread') throw piggoError(response, envelope);
  if (!response.ok || (envelope.code != null && Number(envelope.code) !== 0)) throw piggoError(response, envelope);
  return { envelope, data: envelope.data };
}
