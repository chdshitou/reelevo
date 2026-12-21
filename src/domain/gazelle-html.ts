/**
 * Gazelle / Luminance 用户页（user.php）解析。
 *
 * PT-depiler 的 Gazelle schema 用 `div:contains('Stats') + ul.stats > li:contains('Uploaded:')`
 * 取数，PTP 新版是 `div.panel__heading + div.panel__body > ul.list`，HDF 是法语
 * 「Statistiques / Infos personnelles」且数值挂在 li 的 title 属性上，Luminance（Empornium）
 * 整页只有一个 ul.stats。这里统一成「定位统计盒 → 按 li 标签取值」，三种布局一套代码。
 *
 * 只做纯解析，不发请求；请求出口在 site-fetch.ts。
 */

import { fetchWithCookie } from './site-fetch';
import { siteOrigin, type StoredSite } from './site-store';
import type { HttpExecutor } from './downloaders';

export interface GazellePageStats {
  userId?: string;
  username?: string;
  uploaded?: string;
  downloaded?: string;
  ratio?: string;
  bonus?: string;
  level?: string;
  invites?: string;
  seedingCount?: number;
  seedingVolume?: string;
  uploads?: number;
}

type BoxName = 'stats' | 'personal' | 'community' | 'generic';

const BOX_HEADINGS: Array<{ box: BoxName; re: RegExp }> = [
  { box: 'stats', re: /^(stats|statistics|statistiques?)$/i },
  { box: 'personal', re: /^(personal|infos personnelles|informations personnelles)$/i },
  { box: 'community', re: /^(community|communaut[eé]|communaute)$/i },
];

/** 统计盒标题：旧版 Gazelle 是 `div + ul.stats`，PTP 新版是 `div.panel__heading + div.panel__body > ul.list` */
function boxNameOf(list: Element): BoxName {
  const siblings = [list.previousElementSibling, list.parentElement?.previousElementSibling];
  for (const el of siblings) {
    if (!el) continue;
    const text = (el.textContent ?? '').trim();
    if (!text || text.length > 40) continue;
    for (const item of BOX_HEADINGS) if (item.re.test(text)) return item.box;
  }
  return 'generic';
}

/** 体积串：必须带单位（KB/MB/GB/TB…）。单位可选会把社区盒的「Uploaded: 45」个数误当成体积 */
export function parseSizeText(value: string): string | undefined {
  const text = value.replace(/,/g, '').trim();
  const hit = text.match(/([\d.]+ ?[ZEPTGMK]i?B)/i);
  return hit?.[1]?.replace(/\s+/g, ' ');
}

function firstNumber(value: string): string | undefined {
  const hit = value.replace(/,/g, '').match(/-?[\d.]+/);
  return hit?.[0];
}

/** 标签 → 值的切分：`Uploaded: 1.2 TB` / `Ratio : 1.05`（法语标签带空格冒号） */
function splitLabel(text: string): { label: string; value: string } {
  const idx = text.indexOf(':');
  if (idx < 0) return { label: text.trim(), value: '' };
  return { label: text.slice(0, idx).trim(), value: text.slice(idx + 1).trim() };
}

/**
 * 解析 Gazelle 家族用户页。返回值至少含一个字段才算成功（返回 null 表示页面没有统计内容，
 * 调用方按「解析失败」处理）。
 */
export function parseGazelleUserPage(html: string): GazellePageStats | null {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: GazellePageStats = {};

  // 自链接：必须顶栏优先。PTP 页面上成片的 a.username 全是别的用户（bonus 历史接收人、
  // 邻居、最近上传者），登录用户自己的链接在顶栏 #nav_userinfo 且没有 username class。
  const selfLink = gazelleSelfLink(doc);
  const idMatch = selfLink?.getAttribute('href')?.match(/user\.php\?id=(\d+)/);
  if (idMatch) out.userId = idMatch[1];
  // 用户名取自自链接文本：顶栏链接没有 username class，a.username 的第一个可能是别人
  const username = selfLink?.textContent?.trim() ?? doc.querySelector('a.username')?.textContent?.trim();
  if (username) out.username = username;

  // 统计盒：ul.stats（旧 Gazelle / Luminance）与 ul.list（PTP 新版）
  const lists = Array.from(doc.querySelectorAll('ul.stats, ul.list'));
  for (const list of lists) {
    const box = boxNameOf(list);
    for (const li of Array.from(list.querySelectorAll(':scope > li'))) {
      // 两种 tooltip 布局要分开：HDF 把数值放在 li（或内部 span.tooltip）的 title 上、li 文本只剩标签；
      // PTP 反过来——title 放的是附加信息（做种数的 title 是做种体积），数值在文本里。
      // 因此文本值优先，文本为空才退回 title。
      const title = (li.getAttribute('title')
        ?? li.querySelector('.tooltip[title]')?.getAttribute('title') ?? '').trim();
      const { label, value } = splitLabel((li.textContent ?? '').replace(/\s+/g, ' ').trim());
      const raw = value || title;
      if (!label) continue;
      const lower = label.toLowerCase();
      // 「Ratio requis / Required ratio」不是分享率
      if (/requis|required/i.test(lower)) continue;
      if (/upload/i.test(lower)) {
        const size = parseSizeText(raw);
        if (size && !out.uploaded) { out.uploaded = size; continue; }
        // 无单位的 Uploaded 是「上传个数」：Community 盒里是一项（PTD 同款：Community 盒内
        // li:contains('Uploaded')），Luminance 则挂在带 title 的 li 上。
        // label 必须是以 upload 开头的单词：Percentile 盒的「Data uploaded: 98%」
        // 「Torrents uploaded: 85%」是百分比排名，title 挂的是真实体积，不能当成上传个数。
        if (!size && /^upload/i.test(lower) && !/\s/.test(lower) && (box === 'community' || li.hasAttribute('title')) && out.uploads == null) {
          const count = Number(firstNumber(raw) ?? NaN);
          if (Number.isFinite(count)) out.uploads = count;
        }
        continue;
      }
      if (/download|t[eé]l[eé]charg/i.test(lower)) {
        const size = parseSizeText(raw);
        if (size && !out.downloaded) out.downloaded = size;
        continue;
      }
      if (/^ratio/i.test(lower)) {
        const num = firstNumber(raw) ?? (/infinity|∞/i.test(raw) ? '∞' : undefined);
        if (num && !out.ratio) out.ratio = num;
        continue;
      }
      if (/^class/i.test(lower) || /^rang/i.test(lower)) {
        const level = (raw || value).trim();
        if (level && !out.level) out.level = level.slice(0, 20);
        continue;
      }
      if (/seeding\s*size|seed\s*size|taille/i.test(lower)) {
        // HDF 的 title 形如「Seeding size: 1.2 TB」，取冒号后的部分
        const size = parseSizeText(raw.includes(':') ? raw.slice(raw.indexOf(':') + 1) : raw);
        if (size && !out.seedingVolume) out.seedingVolume = size;
        continue;
      }
      if (/^seeding/i.test(lower)) {
        const count = Number(firstNumber(raw) ?? NaN);
        if (Number.isFinite(count) && out.seedingCount == null) out.seedingCount = count;
        continue;
      }
      if (/^invited|^invites/i.test(lower)) {
        const count = Number(firstNumber(raw) ?? NaN);
        if (Number.isFinite(count) && out.invites == null) out.invites = String(count);
        continue;
      }
      if (/bonus|credits|points|gold/i.test(lower) && !/per hour|heure/i.test(lower)) {
        const num = firstNumber(raw);
        if (num && !out.bonus) out.bonus = num;
      }
    }
  }

  // 布局兜底：数值不在统计盒里的站点（Luminance 顶栏做种数 / HDF 与 Anthelion 的专用元素）
  const navSeeding = doc.querySelector("[id='nav_seeding_r'], #nav_seeding_r");
  if (navSeeding && out.seedingCount == null) {
    const count = Number(firstNumber(navSeeding.textContent ?? '') ?? NaN);
    if (Number.isFinite(count)) out.seedingCount = count;
  }
  const bonusLink = doc.querySelector('#bonus_points_number_link span, #bonusdiv > h4, a[href*="store.php"]');
  if (bonusLink && !out.bonus) {
    const num = firstNumber(bonusLink.textContent ?? '');
    if (num) out.bonus = num;
  }
  const commUpload = doc.querySelector('#comm_upload');
  if (commUpload && out.uploads == null) {
    const num = Number(firstNumber(commUpload.textContent ?? '') ?? NaN);
    if (Number.isFinite(num)) out.uploads = num;
  }
  const commSeedSize = doc.querySelector('#comm_seedsize span.tooltip, #comm_seedsize');
  if (commSeedSize && !out.seedingVolume) {
    const raw = (commSeedSize.getAttribute('title') ?? commSeedSize.textContent ?? '').trim();
    const size = parseSizeText(raw.includes(':') ? raw.slice(raw.indexOf(':') + 1) : raw);
    if (size) out.seedingVolume = size;
  }
  if (!Object.keys(out).length) return null;
  return out;
}

/**
 * 登录用户的自链接。顶栏优先：PTP 的 `#nav_userinfo > a.user-info-bar__link` 才是自己的链接
 * （`user.php?id=125372`），页面里大量 `a.username` 是其他用户；旧版 Gazelle / Luminance 的
 * 顶栏同样是 `#nav_userinfo`，里面的 `a.username` 就是自己，两种布局都能命中。
 */
function gazelleSelfLink(doc: Document): Element | null {
  return doc.querySelector("#nav_userinfo a[href*='user.php?id='], #userinfo a[href*='user.php?id='], .userinfo a[href*='user.php?id='], .user-info-bar a[href*='user.php?id=']")
    ?? doc.querySelector("a.username[href*='user.php?id=']")
    ?? doc.querySelector("a[href*='user.php?id=']");
}

/** 首页/入口页的自链接 userid */
export function gazelleSelfUserId(html: string): string | null {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return gazelleSelfLink(doc)?.getAttribute('href')?.match(/user\.php\?id=(\d+)/)?.[1] ?? null;
}

/** 支持 `ajax.php?action=community_stats` 读做种数的站点（PTD 的 anthelion / hdf 定义同款） */
const COMMUNITY_STATS_HOSTS = new Set(['anthelion.me', 'hdf.world']);

export function supportsCommunityStats(site: StoredSite): boolean {
  try { return COMMUNITY_STATS_HOSTS.has(new URL(siteOrigin(site)).hostname); } catch { return false; }
}

/** `ajax.php?action=community_stats` → 做种数（比抓整页做种列表轻） */
export async function fetchGazelleCommunitySeeding(site: StoredSite, http: HttpExecutor): Promise<number | null> {
  if (!supportsCommunityStats(site)) return null;
  try {
    const response = await fetchWithCookie(site, `${siteOrigin(site)}/ajax.php?action=community_stats`, http);
    if (!response.ok) return null;
    const payload = JSON.parse(response.text) as { status?: string; response?: { seeding?: unknown; community?: { seeding?: unknown } } };
    if (payload.status !== 'success' || !payload.response) return null;
    const value = payload.response.seeding ?? payload.response.community?.seeding;
    const count = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(count) ? count : null;
  } catch {
    return null;
  }
}
