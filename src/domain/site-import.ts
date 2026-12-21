/**
 * 一键导入：把浏览器历史/收藏夹里的域名，与 PT-depiler 站点目录比对，
 * 得出「你访问过的 PT 站」候选，再转成站点库条目。
 */

import { findPtdSite, ptdArchitectureHint } from './pt-depiler';
import { createSiteId, type SiteMeta, type StoredSite } from './site-store';
import type { ArchitectureId } from './types';

export interface BrowserEntry {
  url: string;
  title?: string;
  visitCount?: number;
  fromBookmark?: boolean;
}

export interface CandidateSite {
  host: string;
  title: string;
  visitCount: number;
  fromBookmark: boolean;
  name: string;
  aka: string[];
  schema: string;
  buckets: string[];
  dead: boolean;
  architecture: ArchitectureId | null;
  /** 是否已在站点库中 */
  alreadyImported: boolean;
}

function hostOf(url: string): string | null {
  try { return new URL(url).host.toLowerCase().replace(/^www\./, ''); } catch { return null; }
}

/** 比对历史/收藏夹与 PT-depiler 目录，按域名去重，返回候选 PT 站 */
export function matchCandidates(entries: BrowserEntry[], existing: StoredSite[]): CandidateSite[] {
  const existingHosts = new Set(existing.map((site) => hostOf(site.address)).filter(Boolean));
  const byHost = new Map<string, CandidateSite>();
  for (const entry of entries) {
    const host = hostOf(entry.url);
    if (!host) continue;
    const record = findPtdSite(host);
    if (!record) continue;
    const existingCandidate = byHost.get(host);
    const fromBookmark = Boolean(entry.fromBookmark) || Boolean(existingCandidate?.fromBookmark);
    const visitCount = (entry.visitCount ?? 0) + (existingCandidate?.visitCount ?? 0);
    const title = entry.title?.trim() || existingCandidate?.title || record.name;
    byHost.set(host, {
      host,
      title,
      visitCount,
      fromBookmark,
      name: record.name,
      aka: record.aka,
      schema: record.schema,
      buckets: record.buckets,
      dead: record.dead,
      architecture: ptdArchitectureHint(record),
      alreadyImported: existingHosts.has(host),
    });
  }
  return [...byHost.values()].sort((a, b) => {
    if (a.fromBookmark !== b.fromBookmark) return a.fromBookmark ? -1 : 1;
    return b.visitCount - a.visitCount;
  });
}

/** 候选转成站点库条目（暂无凭据，需「一键读取」补全） */
export function candidateToSite(candidate: CandidateSite, now = Date.now()): StoredSite {
  const meta: SiteMeta = {
    aka: candidate.aka,
    schema: candidate.schema,
    buckets: candidate.buckets,
    dead: candidate.dead,
    hosts: [candidate.host],
  };
  return {
    id: createSiteId(),
    name: candidate.name,
    address: `https://${candidate.host}`,
    architecture: candidate.architecture ?? 'unknown',
    cookie: '',
    passkey: null,
    webToken: null,
    webDeviceId: null,
    webVisitorId: null,
    token: null,
    userAgent: null,
    tags: [],
    downloadTags: null,
    pages: [],
    enabled: !candidate.dead,
    createdAt: now,
    meta,
  };
}
