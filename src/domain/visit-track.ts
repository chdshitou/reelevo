/**
 * 访问即积累（不依赖 history 权限的「我用过的站」信号）：
 * content script 在访问页面时把 host 记到本机 storage，站点管理窗口再与
 * PT-depiler 目录比对，得出「访问过的 PT 站」候选。数据只在本机。
 */

import type { BrowserEntry } from './site-import';

export const VISIT_STORAGE_KEY = 'pocketEvo.visitedHosts';
/** 最多保留多少个 host，超出按最近访问淘汰 */
export const VISIT_CAP = 400;

export interface VisitedHost {
  host: string;
  at: number;
  count: number;
}

export function normalizeVisitHost(host: string): string {
  return host.trim().toLowerCase().replace(/^www\./, '');
}

/** 容错解析 storage 里的访问记录 */
export function parseVisitedHosts(raw: string | null | undefined): VisitedHost[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: VisitedHost[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const host = normalizeVisitHost(String((item as { host?: unknown }).host ?? ''));
      if (!host) continue;
      const at = Number((item as { at?: unknown }).at) || 0;
      const count = Math.max(1, Number((item as { count?: unknown }).count) || 1);
      out.push({ host, at, count });
    }
    return out;
  } catch {
    return [];
  }
}

/** 记录一次访问：已存在则更新计数与时间并前移，否则前插，超限按容量淘汰 */
export function mergeVisit(existing: VisitedHost[], host: string, at: number, cap = VISIT_CAP): VisitedHost[] {
  const key = normalizeVisitHost(host);
  if (!key) return existing;
  const rest = existing.filter((item) => item.host !== key);
  const prev = existing.find((item) => item.host === key);
  const next: VisitedHost = { host: key, at, count: (prev?.count ?? 0) + 1 };
  return [next, ...rest].slice(0, Math.max(1, cap));
}

/** 访问记录 → 浏览条目（供 matchCandidates 比对目录） */
export function visitedHostsToEntries(hosts: VisitedHost[]): BrowserEntry[] {
  return hosts.map((item) => ({
    url: `https://${item.host}/`,
    visitCount: item.count,
    title: item.host,
  }));
}
