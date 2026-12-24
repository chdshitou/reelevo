/**
 * 站点级请求保护：
 * 1. 每站串行最小间隔节流（默认 ≥ 5 秒）
 * 2. 403 / 429 / 503 或 Cloudflare 盾自动熔断冷却（默认 15 分钟，429 为 30 分钟）
 * 3. Tier 1 高安全大站（PTP / BTN / HDB / BHD）仅 API 模式校验
 */

import type { HttpExecutor, HttpResponse } from './downloaders';
import type { StoredSite } from './site-store';

export const DEFAULT_MIN_INTERVAL_MS = 5_000;
export const DEFAULT_COOLDOWN_MS = 15 * 60 * 1000;
export const RATE_LIMIT_COOLDOWN_MS = 30 * 60 * 1000;

export interface Tier1Rule {
  id: 'ptp' | 'btn' | 'hdb' | 'bhd';
  name: string;
  hosts: readonly string[];
  requiredLabel: string;
}

export const TIER1_API_RULES: readonly Tier1Rule[] = [
  { id: 'ptp', name: 'PassThePopcorn (PTP)', hosts: ['passthepopcorn.me'], requiredLabel: 'ApiUser + ApiKey' },
  { id: 'btn', name: 'BroadcastTheNet (BTN)', hosts: ['broadcasthe.net'], requiredLabel: 'API Key' },
  { id: 'hdb', name: 'HDBits (HDB)', hosts: ['hdbits.org'], requiredLabel: 'username + passkey' },
  { id: 'bhd', name: 'BeyondHD (BHD)', hosts: ['beyond-hd.me'], requiredLabel: 'API Key' },
];

export interface CircuitState {
  trippedUntil: number;
  status: number;
  reason: string;
}

export class SiteGuardError extends Error {
  readonly code: 'circuit_open' | 'tier1_api_required';
  readonly remainingMs?: number;
  readonly status?: number;

  constructor(message: string, code: 'circuit_open' | 'tier1_api_required', extra?: { remainingMs?: number; status?: number }) {
    super(message);
    this.name = 'SiteGuardError';
    this.code = code;
    this.remainingMs = extra?.remainingMs;
    this.status = extra?.status;
  }
}

export interface SiteGuardOptions {
  minIntervalMs?: number;
  cooldownMs?: number;
  rateLimitCooldownMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const lastRequestAt = new Map<string, number>();
const circuitStates = new Map<string, CircuitState>();

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeHost(raw: string): string {
  try {
    return new URL(raw).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return (raw.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0] ?? '').replace(/^www\./, '');
  }
}

export function siteGuardKey(site: Pick<StoredSite, 'address'>): string {
  return normalizeHost(site.address);
}

/** 命中 Tier 1 高安全级别大站规则 */
export function matchTier1Rule(site: Pick<StoredSite, 'address'>): Tier1Rule | null {
  const host = siteGuardKey(site);
  for (const rule of TIER1_API_RULES) {
    if (rule.hosts.some((h) => host === h || host.endsWith(`.${h}`))) return rule;
  }
  return null;
}

/**
 * 判断 Tier 1 站点是否缺少官方 API 凭据。
 * 缺失时返回可直接展示给用户的中文错误文案；已配置或非 Tier 1 返回 null。
 */
export function tier1MissingApiMessage(site: Pick<StoredSite, 'address' | 'token' | 'webToken' | 'passkey'>): string | null {
  const rule = matchTier1Rule(site);
  if (!rule) return null;

  const hasToken = Boolean(site.token?.trim() || site.webToken?.trim());
  const hasPasskey = Boolean(site.passkey?.trim());

  const satisfied = rule.id === 'hdb' ? (hasPasskey || hasToken) : hasToken;
  if (satisfied) return null;

  return `${rule.name} 属高安全级别大站，已收紧为仅 API 模式：严禁 Cookie / HTML 抓取，请先在站点编辑中配置官方 ${rule.requiredLabel}`;
}

/** 检测常见 Cloudflare / 反爬质询页面 */
export function looksLikeAntiBotChallenge(text: string): boolean {
  if (!text) return false;
  const sample = text.slice(0, 8192).toLowerCase();
  return (
    sample.includes('cf-browser-verification')
    || sample.includes('__cf_chl_opt')
    || sample.includes('challenges.cloudflare.com')
    || (sample.includes('just a moment...') && sample.includes('cloudflare'))
  );
}

/** 查询某站当前是否处于熔断冷却中 */
export function checkCircuitBreaker(siteKey: string, now: number = Date.now()): { blocked: boolean; state?: CircuitState; remainingMs?: number } {
  const key = normalizeHost(siteKey);
  const state = circuitStates.get(key);
  if (!state) return { blocked: false };
  const remainingMs = state.trippedUntil - now;
  if (remainingMs <= 0) {
    circuitStates.delete(key);
    return { blocked: false };
  }
  return { blocked: true, state, remainingMs };
}

/** 手动触发或更新某站熔断状态 */
export function tripCircuitBreaker(
  siteKey: string,
  status: number,
  reason: string,
  cooldownMs: number = status === 429 ? RATE_LIMIT_COOLDOWN_MS : DEFAULT_COOLDOWN_MS,
  now: number = Date.now(),
): CircuitState {
  const key = normalizeHost(siteKey);
  const state: CircuitState = {
    trippedUntil: now + cooldownMs,
    status,
    reason,
  };
  circuitStates.set(key, state);
  return state;
}

/** 清空站点节流与熔断记录（供手动恢复或单元测试使用） */
export function resetSiteGuard(siteKey?: string): void {
  if (!siteKey) {
    lastRequestAt.clear();
    circuitStates.clear();
    return;
  }
  const key = normalizeHost(siteKey);
  lastRequestAt.delete(key);
  circuitStates.delete(key);
}

function formatCooldownMessage(state: CircuitState, remainingMs: number): string {
  const mins = Math.max(1, Math.ceil(remainingMs / 60_000));
  return `风控保护：该站近期触发 ${state.reason}，已自动冷却熔断（剩余约 ${mins} 分钟），请勿频繁重试`;
}

/**
 * 包装 HttpExecutor，强制执行站点级最小间隔节流与 403 / 429 / 503 自动熔断。
 */
export function withSiteGuard(http: HttpExecutor, siteKey: string, options: SiteGuardOptions = {}): HttpExecutor {
  const key = normalizeHost(siteKey);
  const minIntervalMs = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;
  const nowFn = options.now ?? Date.now;
  const sleepFn = options.sleep ?? defaultSleep;

  return async (url, init): Promise<HttpResponse> => {
    const check = checkCircuitBreaker(key, nowFn());
    if (check.blocked && check.state && check.remainingMs) {
      throw new SiteGuardError(formatCooldownMessage(check.state, check.remainingMs), 'circuit_open', {
        remainingMs: check.remainingMs,
        status: check.state.status,
      });
    }

    if (minIntervalMs > 0) {
      const prev = lastRequestAt.get(key) ?? 0;
      const wait = minIntervalMs - (nowFn() - prev);
      if (wait > 0) {
        await sleepFn(wait);
      }
    }
    lastRequestAt.set(key, nowFn());

    const response = await http(url, init);
    const status = response.status;
    if (status === 403 || status === 429 || status === 503) {
      const cooldown = status === 429
        ? (options.rateLimitCooldownMs ?? RATE_LIMIT_COOLDOWN_MS)
        : (options.cooldownMs ?? DEFAULT_COOLDOWN_MS);
      tripCircuitBreaker(key, status, `HTTP ${status}`, cooldown, nowFn());
    } else if (looksLikeAntiBotChallenge(response.text)) {
      tripCircuitBreaker(key, status || 403, 'Cloudflare 验证盾', options.cooldownMs ?? DEFAULT_COOLDOWN_MS, nowFn());
    }

    return response;
  };
}
