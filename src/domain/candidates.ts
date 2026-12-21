import type { PageSnapshot } from './types';

export interface FieldCandidate {
  value: string;
  source: string;
  score: number;
}

export type CandidateField =
  | 'csrfToken'
  | 'apiToken'
  | 'webToken'
  | 'webDeviceId'
  | 'webVisitorId'
  | 'uid'
  | 'passkey';

export interface CandidateSelection {
  value: string;
  alternatives: FieldCandidate[];
  needsConfirmation: boolean;
}

const aliases: Record<CandidateField, RegExp> = {
  csrfToken: /(?:^|[-_.])(?:x[-_.]?)?csrf(?:[-_.]?token)?$/i,
  apiToken: /(?:x[-_.]?api[-_.]?key|api[-_.]?key|access[-_.]?token|authorization|bearer[-_.]?token)/i,
  webToken: /^(?:auth|token|auth_token)$/i,
  webDeviceId: /^(?:did|device_id)$/i,
  webVisitorId: /^(?:visitorId|visitor_id)$/i,
  uid: /^(?:uid|user[-_.]?id|userid|member[-_.]?id)$/i,
  passkey: /pass[-_.]?key/i,
};

function addCandidate(target: FieldCandidate[], value: string, source: string, score: number): void {
  const clean = value.trim();
  if (!clean) return;
  target.push({ value: clean, source, score });
}

/** 解码 JWT payload（base64url → JSON）；结构不符或解析失败返回 null */
function jwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1]!.replace(/-/g, '+').replace(/_/g, '/');
    const padded = `${base64}${'='.repeat((4 - (base64.length % 4)) % 4)}`;
    return JSON.parse(atob(padded)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** 用户对象里的数字 id：必须同时有用户名字段才认，避免把 torrent id / 配置数字当 uid */
function userObjectId(box: Record<string, unknown>): string | null {
  const nameKeys = ['username', 'userName', 'name', 'nickname', 'memberName', 'displayName', 'account'];
  const idKeys = ['id', 'uid', 'userId', 'user_id', 'memberId', 'member_id'];
  const hasName = nameKeys.some((key) => typeof box[key] === 'string' && String(box[key]).trim());
  if (!hasName) return null;
  for (const key of idKeys) {
    const raw = box[key];
    const id = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : '';
    if (/^[1-9]\d{2,19}$/.test(id)) return id;
  }
  return null;
}

/** 递归（深度 ≤3）在任意嵌套结构里找用户对象 id；不枚举 key，按值形态判定 */
function digUserId(value: unknown, depth = 0): string | null {
  if (depth > 3 || !value || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = digUserId(item, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  const box = value as Record<string, unknown>;
  const direct = userObjectId(box);
  if (direct) return direct;
  for (const nested of Object.values(box)) {
    const hit = digUserId(nested, depth + 1);
    if (hit) return hit;
  }
  return null;
}

/**
 * 递归找 passkey。名字正好叫 passkey 的字段最可靠，取最浅一层；
 * 只有它不存在时才退到「名字带 pass/key」的宽松匹配——JWT payload 里常有
 * 好几个 16 位以上字母数字串（token、authkey…），按遍历顺序取第一个会拿错。
 */
function digPasskey(value: unknown): string {
  const hits: Array<{ value: string; depth: number; exact: boolean }> = [];
  const walk = (node: unknown, depth: number): void => {
    if (depth > 3 || !node || typeof node !== 'object') return;
    const box = node as Record<string, unknown>;
    for (const [key, raw] of Object.entries(box)) {
      if (typeof raw === 'string' && /^[A-Za-z0-9]{16,}$/.test(raw.trim()) && /pass[-_.]?key/i.test(key)) {
        hits.push({ value: raw.trim(), depth, exact: /^pass[-_.]?key$/i.test(key) });
      }
      if (raw && typeof raw === 'object') walk(raw, depth + 1);
    }
  };
  walk(value, 0);
  hits.sort((left, right) => (left.exact === right.exact ? left.depth - right.depth : left.exact ? -1 : 1));
  return hits[0]?.value ?? '';
}

/**
 * 登录 cookie 的全部可能来源。
 * M-Team 的 `tp` 是 HttpOnly，`document.cookie` 根本看不到——只有扩展的 Cookie API
 * （collect-site 已把它并进 snapshot.candidates，source 为 cookie）拿得到。
 * 早先只扫 documentCookie，等于在最常见的场景下恒定取空，uid/passkey 全丢。
 */
function cookieJars(snapshot: PageSnapshot): string[] {
  const jars: string[] = [];
  if (snapshot.documentCookie) jars.push(snapshot.documentCookie);
  for (const candidate of snapshot.candidates ?? []) {
    if (/^tp$/i.test(candidate.key)) jars.push(`tp=${candidate.value}`);
  }
  for (const entry of snapshot.storage ?? []) {
    if (/^tp$/i.test(entry.key)) jars.push(`tp=${entry.value}`);
  }
  return jars;
}

/**
 * M-Team PC 端登录凭据：登录 cookie（tp）本身就是 JWT，payload 里同时带
 * 用户 id 与 passkey。这是登录态下最稳定的来源——SPA 的 localStorage key
 * 随版本变动，个人资料链接只在打开过个人页时才出现，而 cookie 只要登录就在。
 */
export function mTeamCookieCreds(snapshot: PageSnapshot): { uid: string; passkey: string; token: string } {
  const out = { uid: '', passkey: '', token: '' };
  for (const jar of cookieJars(snapshot)) {
    const jwt = jar.match(/(?:^|;\s*)tp=([A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})/);
    if (!jwt) continue;
    // 令牌先记下：payload 解不开时，调用方还能把它当 Bearer 用
    out.token ||= jwt[1]!;
    const payload = jwtPayload(jwt[1]!);
    if (!payload) continue;
    out.uid = digUserId(payload) ?? '';
    out.passkey = digPasskey(payload);
    if (out.uid || out.passkey) break;
  }
  return out;
}

/**
 * M-Team PC 端（kp/zp/pt/next/ob/ap/xp.m-team.*）登录后的用户标识。
 *
 * PC 端与 h5 端是两套前端：h5 把用户对象存在 localStorage 的 `user_data`（key 固定），
 * PC 端是 Vue SPA，初始 HTML 只有 `<div id="root">`，uid 只存在于登录后 JS 写进去的
 * 用户对象或渲染出来的个人主页路由里，且 key 名随版本变动。
 * 因此不枚举 key，改成按「值本身像不像用户对象」判定——必须有用户名字段 + 数字 id，
 * 两项同时满足才认，避免把 torrent id / 配置里的数字当 uid。
 */
function mTeamPcUid(snapshot: PageSnapshot): { value: string; source: string } {
  const idKeys = ['id', 'uid', 'userId', 'user_id', 'memberId', 'member_id'];
  const nameKeys = ['username', 'userName', 'name', 'nickname', 'memberName', 'displayName', 'account'];
  const idOf = (box: Record<string, unknown>): string | null => {
    const hasName = nameKeys.some((key) => typeof box[key] === 'string' && String(box[key]).trim());
    if (!hasName) return null;
    for (const key of idKeys) {
      const raw = box[key];
      const id = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : '';
      if (/^[1-9]\d{2,19}$/.test(id)) return id;
    }
    return null;
  };
  const dig = (value: unknown, depth = 0): string | null => {
    if (depth > 3 || !value || typeof value !== 'object') return null;
    if (Array.isArray(value)) {
      for (const item of value) {
        const hit = dig(item, depth + 1);
        if (hit) return hit;
      }
      return null;
    }
    const box = value as Record<string, unknown>;
    const direct = idOf(box);
    if (direct) return direct;
    for (const nested of Object.values(box)) {
      const hit = dig(nested, depth + 1);
      if (hit) return hit;
    }
    return null;
  };
  const sourceOf = (entry: { area: string; key: string }): string => `${entry.area}Storage:${entry.key}`;
  // 0) 登录 cookie（tp）是 JWT，payload 直接带用户 id——登录态下最先试这个
  const creds = mTeamCookieCreds(snapshot);
  if (creds.uid) return { value: creds.uid, source: '登录 Cookie' };
  // 1) 登录后渲染出来的个人主页路由（/profile/detail/<id>、/user/<id> …）
  for (const link of snapshot.links) {
    const hit = link.href.match(/\/(?:profile\/detail|profile|user|users|member)\/(\d{3,})(?:[/?#]|$)/i);
    if (hit) return { value: hit[1]!, source: '个人资料链接' };
  }
  // 2) localStorage 里的用户对象
  for (const entry of snapshot.storage) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(entry.value);
    } catch {
      continue;
    }
    const hit = dig(parsed);
    if (hit) return { value: hit, source: sourceOf(entry) };
  }
  // 3) 正文里内嵌的用户 JSON（少数版本挂在 window.__APP__ / __NUXT__ 上）
  const embedded = snapshot.textSample.match(/"id"\s*:\s*(\d{4,})[\s\S]{0,600}?"(?:username|userName|name)"/)
    ?? snapshot.textSample.match(/"(?:username|userName|name)"\s*:\s*"[^"]{1,40}"[\s\S]{0,600}?"id"\s*:\s*(\d{4,})/);
  if (embedded) return { value: embedded[1]!, source: '页面内嵌用户数据' };
  return { value: '', source: '' };
}

/** M-Team PC 端登录态令牌：SPA 登录后写进 localStorage，key 名不固定，
 *  按形态认——JWT（三段点分）或 32 位以上 hex/base64，且 key 名带 token/auth 优先 */
function mTeamPcToken(snapshot: PageSnapshot): string {
  const jwt = /^[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/;
  const opaque = /^[A-Za-z0-9_-]{32,}$/;
  let fallback = '';
  // 登录 cookie（tp）本身就是 API 认的 Bearer 令牌，优先于 localStorage 扫描
  const cookieToken = mTeamCookieCreds(snapshot).token;
  if (cookieToken) return cookieToken;
  for (const entry of snapshot.storage) {
    const value = entry.value.trim();
    if (!jwt.test(value) && !opaque.test(value)) continue;
    if (/token|auth/i.test(entry.key)) return value;
    fallback ||= value;
  }
  return fallback;
}

/**
 * M-Team 的 PC 端子域名（h5 走移动端分支，不在此列）。
 * 子域清单与 PTD 目录的 hosts 对齐：ap / kp / next / ob / pt / tp / xp / zp / www。
 * 漏掉任何一个（曾漏掉 tp，而 PTD 的站名就叫「M-Team - TP」）都会让 PC 端的
 * uid / 令牌短路整条不生效，通用候选在 SPA 空壳页面上只能刮到 torrent id。
 */
const MTEAM_PC_HOST = /^(?:ap|kp|next|ob|pt|tp|xp|zp|www)\.m-team\.(?:cc|io)$/i;

function linkCandidates(field: CandidateField, snapshot: PageSnapshot, target: FieldCandidate[]): void {
  for (const link of snapshot.links) {
    let url: URL;
    try {
      url = new URL(link.href, snapshot.url);
    } catch {
      continue;
    }
    if (field === 'uid') {
      const match = url.pathname.toLowerCase().endsWith('/userdetails.php') ? url.searchParams.get('id') : null;
      if (match) addCandidate(target, match, '个人资料链接', 60);
      const profileDetail = url.pathname.match(/\/profile\/detail\/(\d+)(?:\/|$)/i);
      if (profileDetail?.[1]) addCandidate(target, profileDetail[1], '个人资料链接', 140);
    }
    if (field === 'passkey') {
      const queryValue = url.searchParams.get('passkey');
      if (queryValue) addCandidate(target, queryValue, '下载链接', 65);
      const route = url.pathname.match(/\/api\/torrent\/download\/[^/]+\/([^/?#]+)/i);
      if (route?.[1]) addCandidate(target, decodeURIComponent(route[1]), '下载链接', 65);
    }
  }
}

export function selectCandidate(field: CandidateField, snapshot: PageSnapshot): CandidateSelection {
  const found: FieldCandidate[] = [];
  const pattern = aliases[field];

  // M-Team PC 端：uid 与登录令牌都只能从 SPA 运行时写进去的数据里拿，通用候选
  // （meta/input/任意属性的 key 匹配）会把 torrent id、配置数字当 uid，必须整条短路
  if (MTEAM_PC_HOST.test(snapshot.host) && field === 'uid') {
    const found = mTeamPcUid(snapshot);
    return {
      value: found.value,
      alternatives: found.value ? [{ value: found.value, source: found.source, score: 150 }] : [],
      needsConfirmation: false,
    };
  }
  // webToken 只做「加分项」：结构化扫描没认出来时继续走通用候选
  // （PC 端历史版本就把令牌直接存在 key 为 auth/token 的条目里）
  if (MTEAM_PC_HOST.test(snapshot.host) && field === 'webToken') {
    const value = mTeamPcToken(snapshot);
    if (value) return { value, alternatives: [{ value, source: 'M-Team 本地存储', score: 130 }], needsConfirmation: false };
  }
  if (/^h5\.m-team\.(cc|io)$/.test(snapshot.host)) {
    const mobileKeys: Partial<Record<CandidateField, string>> = {
      webToken: 'auth_token', webDeviceId: 'device_id', webVisitorId: 'visitor_id', uid: 'user_data',
    };
    const key = mobileKeys[field];
    if (key) {
      const stored = snapshot.storage.find(entry => entry.area === 'local' && entry.key === key);
      let value = stored?.value.trim() ?? '';
      if (field === 'uid') {
        try {
          const id = String(JSON.parse(value || '{}').id ?? '');
          value = /^[1-9][0-9]{0,19}$/.test(id) ? id : '';
        } catch { value = ''; }
      }
      // Mobile authentication must never fall back to stale PC storage or other users' links.
      return {value, alternatives: [], needsConfirmation: false};
    }
  }
  if (field === 'uid') {
    const currentUser = snapshot.candidates.find((candidate) => (
      candidate.source === 'current-user-profile' && pattern.test(candidate.key)
    ));
    if (currentUser?.value.trim()) {
      return {
        value: currentUser.value.trim(),
        alternatives: [{ value: currentUser.value.trim(), source: '顶部当前用户', score: 160 }],
        needsConfirmation: false,
      };
    }
  }

  for (const meta of snapshot.meta) {
    const key = meta.name || meta.property;
    if (pattern.test(key)) addCandidate(found, meta.content, `meta:${key}`, 120);
  }
  for (const candidate of snapshot.candidates) {
    if (pattern.test(candidate.key)) {
      const score = candidate.source.toLowerCase().includes('meta') ? 115 : 100;
      addCandidate(found, candidate.value, candidate.source, score);
    }
  }
  for (const entry of snapshot.storage) {
    if (pattern.test(entry.key)) addCandidate(found, entry.value, `${entry.area}Storage:${entry.key}`, 80);
  }
  linkCandidates(field, snapshot, found);

  const byValue = new Map<string, FieldCandidate>();
  for (const item of found.sort((a, b) => b.score - a.score)) {
    if (!byValue.has(item.value)) byValue.set(item.value, item);
  }
  const alternatives = [...byValue.values()].sort((a, b) => b.score - a.score);
  return {
    value: alternatives[0]?.value ?? '',
    alternatives,
    needsConfirmation: alternatives.length > 1,
  };
}
