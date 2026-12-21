/**
 * 全站探测导入（对齐 PT-depiler 的一键导入思路）：
 * 不读浏览器历史/收藏夹，而是对 PT-depiler 站点目录里的站点逐个发起
 * 「带凭证的真实请求」，能解析出登录用户信息即视为「已可访问」，纳入站点库。
 *
 * 探测完全复用既有的带 Cookie 抓取（fetchWithCookie → credentials:'include'），
 * 因此 Chrome（已授 <all_urls>）下会随请求带上浏览器 cookie；
 * Safari 若扩展页跨域不带 cookie，则探测判为不可访问，用户回退书签/访问记录/手动。
 */

import { fetchWithCookie, parseUserInfo, type UserStats } from './site-query';
import { gazelleCredentialUrl, gazelleMode, parseGazelleInfo } from './gazelle-json';
import { ptdArchitectureHint, type PtdSiteRecord } from './pt-depiler';
import { candidateToSite, type CandidateSite } from './site-import';
import { siteOrigin, type StoredSite } from './site-store';
import type { HttpExecutor } from './downloaders';

export interface ProbeVerdict {
  accessible: boolean;
  reason: string;
  status?: number;
  stats?: UserStats;
}

/** 由站点档案构造一个用于探测/导入的候选（复用 candidateToSite 的导入语义） */
export function candidateFromRecord(record: PtdSiteRecord): CandidateSite {
  return {
    host: record.hosts[0] ?? record.id,
    title: record.name,
    visitCount: 0,
    fromBookmark: false,
    name: record.name,
    aka: record.aka,
    schema: record.schema,
    buckets: record.buckets,
    dead: record.dead,
    architecture: ptdArchitectureHint(record),
    alreadyImported: false,
  };
}

/** 供带凭证抓取用的临时站点（无凭据，靠 credentials:'include' 带浏览器 cookie） */
export function recordToProbeSite(record: PtdSiteRecord): StoredSite {
  return candidateToSite(candidateFromRecord(record));
}

/**
 * 纯判定：根据一次带凭证抓取的结果判断站点是否「已可访问（已登录）」。
 * 以能解析出用户信息（上传/下载/分享率等）为正信号，避免把未登录/打不开的站点导入。
 */
export function assessProbe(status: number, html: string, site: StoredSite): ProbeVerdict {
  if (!Number.isFinite(status) || status <= 0) {
    return { accessible: false, reason: '无法连接', status };
  }
  if (status >= 500) {
    return { accessible: false, reason: `服务端错误 ${status}`, status };
  }
  const stats = parseUserInfo(site, html);
  if (stats && !('error' in stats)) {
    const who = stats.username ? `已识别账号 ${stats.username}` : '已登录';
    return { accessible: true, reason: who, status, stats };
  }
  if (status === 401 || status === 403) {
    return { accessible: false, reason: '需要登录或无权访问', status };
  }
  return { accessible: false, reason: '未检测到登录信息', status };
}

/** 探测单个站点：Gazelle JSON 站先问 ajax.php?action=index，其余抓首页判定 */
export async function probeSite(record: PtdSiteRecord, http: HttpExecutor): Promise<ProbeVerdict> {
  const site = recordToProbeSite(record);
  const origin = siteOrigin(site);
  try {
    // Gazelle JSON 站点：action=index 能返回 authkey/passkey 即证明已登录，
    // 比解析首页 HTML 可靠（各站顶栏结构差异大，NexusPHP 的正则套不上）
    const mode = gazelleMode(site);
    if (mode === 'json' || mode === 'ggn') {
      const url = gazelleCredentialUrl(site);
      if (url) {
        const response = await fetchWithCookie(site, url, http);
        if (response.ok) {
          try {
            const identity = parseGazelleInfo(JSON.parse(response.text) as unknown);
            if (identity) {
              return {
                accessible: true,
                reason: identity.username ? `已识别账号 ${identity.username}` : '已登录',
                status: response.status,
              };
            }
          } catch { /* 不是 JSON，落到首页判定 */ }
        }
      }
    }
    const response = await fetchWithCookie(site, `${origin}/`, http);
    return assessProbe(response.status, response.text, site);
  } catch (error) {
    return { accessible: false, reason: error instanceof Error ? error.message : '探测失败' };
  }
}
