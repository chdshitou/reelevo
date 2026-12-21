/**
 * PT-depiler 目录里四个 AbstractPrivateSite 血统站的账号读取适配。
 *
 * 这四个站（Bibliotik / Cinemageddon / KaraGarga / HDBits）在通用 NexusPHP/Gazelle
 * 流程里读不到统计，原因是它们既没有 #info_block 顶栏，自链接也散落在各自的容器里
 * （BIB 的 #pre_header_status、CG 的 .statusbar、HDB 的 .curuser-stats、KG 的带
 * title 的自链接），通用 discoverSelfId 的白名单覆盖不到，uid 一直发现不了，
 * 用户资料页请求就只能打到首页，统计全空。
 *
 * 这里按 PTD 各站定义逐站精确解析：只认顶栏里「我自己」的链接，不用上传者/邀请人/
 * 邻居的 userdetails 链接猜 uid，避免脏数据。只做纯函数，不发请求；请求编排在
 * site-query 的 fetchPtdAccountStats。
 */

import { findPtdSite } from './pt-depiler';
import { siteOrigin, type SiteStats, type StoredSite } from './site-store';

export type PtdAccountSite = 'bibliotik' | 'cinemageddon' | 'karagarga' | 'hdbits';

const PTD_ACCOUNT_IDS: readonly string[] = ['bibliotik', 'cinemageddon', 'karagarga', 'hdbits'];

/** 按真实 origin 主机名判定是否这四个站之一（不依赖旧 architecture/schema，CG 的 schema 是空的） */
export function ptdAccountSite(site: StoredSite): PtdAccountSite | null {
  let host = '';
  try { host = new URL(siteOrigin(site)).hostname; } catch { return null; }
  const record = findPtdSite(host);
  return record && PTD_ACCOUNT_IDS.includes(record.id) ? record.id as PtdAccountSite : null;
}

/** 首页入口：HDBits 的真实入口是 /index.php，其余站根即可 */
export function ptdAccountHome(site: StoredSite): string {
  return `${siteOrigin(site)}${ptdAccountSite(site) === 'hdbits' ? '/index.php' : '/'}`;
}

/** 用户统计页：BIB 是 /users/<id>，其余是 NexusPHP 血统的 userdetails.php?id= */
export function ptdAccountUserUrl(site: StoredSite, userId: string): string {
  return ptdAccountSite(site) === 'bibliotik'
    ? `${siteOrigin(site)}/users/${userId}`
    : `${siteOrigin(site)}/userdetails.php?id=${userId}`;
}

/** 各站首页登录自链接：只认顶栏里的「我自己」 */
export function ptdAccountSelf(kind: PtdAccountSite, html: string): { userId: string; username: string } | null {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  let anchor: Element | null = null;
  if (kind === 'bibliotik') anchor = doc.querySelector('#pre_header_status a[href*="/users/"]');
  // href 不强制前导斜杠：CG 不同页面可能用相对或绝对链接，两种都要认
  else if (kind === 'cinemageddon') anchor = doc.querySelector('.statusbar a[href*="userdetails.php?id="]');
  else if (kind === 'hdbits') {
    anchor = doc.querySelector('.curuser-stats a[href*="userdetails.php?id="]')
      ?? doc.querySelector('#info_block a[href*="userdetails.php?id="]');
  } else {
    // KG 的自链接没有容器，靠 title 识别；jsdom 不认 :last，取集合最后一个
    const all = Array.from(doc.querySelectorAll("a[title='click to see your details page']"));
    anchor = all[all.length - 1]
      ?? doc.querySelector('#statusbar a[href*="userdetails.php?id="], .statusbar a[href*="userdetails.php?id="], header a[href*="userdetails.php?id="], nobr a[href*="userdetails.php?id="]')
      ?? (doc.querySelector('a[href*="logout.php"]') ? doc.querySelector('a[href*="userdetails.php?id="]') : null);
  }
  const href = anchor?.getAttribute('href') ?? '';
  let userId = href.match(/[?&]id=(\d+)/)?.[1] ?? href.match(/\/users\/(\d+)(?:[/?#]|$)/)?.[1];
  let username = (anchor?.textContent ?? '').trim();
  if (!userId && kind === 'karagarga') {
    const rawMatch = html.match(/title=['"]click to see your details page['"][^>]*href=['"]?[^'">\s]*[?&]id=(\d+)/i)
      ?? html.match(/Hi\s+<a[^>]*href=['"]?[^'">\s]*userdetails\.php\?id=(\d+)/i);
    if (rawMatch?.[1]) userId = rawMatch[1];
  }
  return userId ? { userId, username } : null;
}

const SIZE = '(\\d[\\d.,]*\\s*[ZEPTGMK]?i?B)\\b';
const normSize = (raw: string | undefined): string | undefined => raw?.replace(/\s+/g, ' ').trim();
const normNum = (raw: string | undefined): string | undefined => raw?.replace(/,/g, '');

/**
 * 首页顶栏统计：逐站精确取，只在各自容器内匹配，避免通用整页正则刮到做种积分/
 * 流量排名/他人资料等噪声。上传/下载只在 HDB / BIB / CG 的顶栏有，KG 顶栏只有 Ratio，
 * KG 的上传/下载由 userdetails 资料页补。
 */
export function parsePtdAccountHome(kind: PtdAccountSite, html: string): Partial<SiteStats> {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: Partial<SiteStats> = {};
  const self = ptdAccountSelf(kind, html);
  if (self) { out.userId = self.userId; out.username = self.username || undefined; }

  if (kind === 'bibliotik') {
    const status = doc.querySelector('#pre_header_status');
    const lis = Array.from(status?.querySelectorAll('li') ?? []);
    for (const li of lis) {
      const t = (li.textContent ?? '').replace(/\s+/g, ' ');
      if (!out.uploaded) out.uploaded = normSize(t.match(new RegExp(`\\bUp:\\s*${SIZE}`, 'i'))?.[1]);
      if (!out.downloaded) out.downloaded = normSize(t.match(new RegExp(`\\bDown:\\s*${SIZE}`, 'i'))?.[1]);
      if (!out.ratio) out.ratio = normNum(t.match(/\bRatio:\s*(∞|Inf\.?\d*|[\d.,]+)/i)?.[1]);
    }
    const selfLi = lis.find((li) => li.querySelector('a[href*="/users/"]'));
    const level = selfLi?.textContent?.match(/\(([^)]+)\)/)?.[1]?.trim();
    if (level) out.level = level;
    const nav = doc.querySelector('#pre_header_nav');
    const inviteLi = Array.from(nav?.querySelectorAll('li') ?? []).find((li) => /invites/i.test(li.textContent ?? ''));
    const invites = inviteLi?.textContent?.match(/\((\d+)\)/)?.[1];
    if (invites) out.invites = invites;
  } else if (kind === 'cinemageddon') {
    const bar = doc.querySelector('.statusbar');
    const text = (bar?.textContent ?? '').replace(/\s+/g, ' ');
    out.uploaded = normSize(text.match(new RegExp(`\\bu:\\s*${SIZE}`, 'i'))?.[1]);
    out.downloaded = normSize(text.match(new RegExp(`\\bd:\\s*${SIZE}`, 'i'))?.[1]);
    out.ratio = normNum(text.match(/\br:\s*(∞|Inf\.?\d*|[\d.,]+)/i)?.[1]?.replace(/\.$/, ''));
    const credit = bar?.querySelector('a[href="/credits.php"]')?.textContent?.replace(/,/g, '').trim();
    if (credit) out.bonus = credit;
    const selfA = bar?.querySelector('a[href*="/userdetails.php?id="]');
    const level = selfA?.nextSibling?.textContent?.match(/\(([^)]+)\)/)?.[1]?.trim();
    if (level) out.level = level;
    const seed = bar?.querySelector('img[alt="seeding"]')?.nextElementSibling?.textContent?.replace(/,/g, '').match(/\d+/)?.[0];
    if (seed != null) out.seedingCount = Number(seed);
  } else if (kind === 'hdbits') {
    const text = Array.from(doc.querySelectorAll('.curuser-stats')).map((n) => n.textContent ?? '').join(' ').replace(/\s+/g, ' ');
    out.uploaded = normSize(text.match(new RegExp(`\\bUL:\\s*${SIZE}`, 'i'))?.[1]);
    out.downloaded = normSize(text.match(new RegExp(`\\bDL:\\s*${SIZE}`, 'i'))?.[1]);
    out.ratio = normNum(text.match(/\bRatio:\s*(∞|Inf\.?\d*|[\d.,]+)/i)?.[1]?.replace(/\.$/, ''));
    out.bonus = normNum(text.match(/\bBonus:\s*([\d.,]+)/i)?.[1]);
  } else {
    // KG 顶栏：Ratio: Inf. (↑35.44GB w/7.57GB bonus ↓0.00B)
    const text = (doc.body?.textContent ?? '').replace(/\s+/g, ' ');
    out.ratio = normNum(text.match(/\bRatio:\s*(∞|Inf\.?\d*|[\d.,]+)/i)?.[1]?.replace(/\.$/, ''));
  }
  return out;
}

/**
 * Bibliotik 用户资料页 /users/<id>：顶栏 Up/Down/Ratio 与首页同构，这里补资料盒里的
 * Class / Joined 与侧栏 Uploads 数（PTD bibliotik.ts userInfo.process 第二步）。
 * bonus 按 PTD 固定为 N/A，不解析。
 */
export function parseBibliotikProfile(html: string): Partial<SiteStats> {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: Partial<SiteStats> = {};
  // 顶栏 Up/Down/Ratio 在资料页同样存在，作为兜底
  Object.assign(out, parsePtdAccountHome('bibliotik', html));
  const paras = Array.from(doc.querySelectorAll('#detailsbox p'));
  const classP = paras.find((p) => /Class:\s*/i.test(p.textContent ?? ''));
  const level = classP?.textContent?.replace(/\s+/g, ' ').match(/Class:\s*([^<\n]+)/i)?.[1]?.trim();
  if (level) out.level = level;
  const joinP = paras.find((p) => /Joined /i.test(p.textContent ?? ''));
  const join = joinP?.querySelector('time')?.getAttribute('datetime')
    ?? joinP?.textContent?.replace(/\s+/g, ' ').match(/Joined\s+(.+?)(?:\s*\(|$)/i)?.[1]?.trim();
  if (join) out.joinTime = join;
  // Uploads 数：<li><a href="/uploads">Uploads</a> (100)</li>，取 li 文本里的 (100)
  const uploadLi = Array.from(doc.querySelectorAll('#sidebar li, #detailsbox li'))
    .find((li) => (li.querySelector("a[href*='/uploads']") ? true : false));
  const uploads = uploadLi?.textContent?.match(/\((\d+)\)/)?.[1];
  if (uploads) out.uploads = Number(uploads);
  return out;
}

/**
 * Cinemageddon 用户资料页 /userdetails.php?id=<id>：精确 Uploaded/Downloaded/Class/Join
 * 与做种表 #ka2（PTD cinemageddon.ts userInfo.process 第二步）。首页 statusbar 已给核心量，
 * 这里只作增强；解析不到就由 statusbar 兜底。
 */
export function parseCinemageddonProfile(html: string): Partial<SiteStats> {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: Partial<SiteStats> = {};
  // 顶栏兜底：statusbar 的自链接（uid/name）、u/d/r、credits、做种图标计数。
  // CG 的 /userdetails.php 带同一套 statusbar，资料页 rowhead 缺项时由此补，未登录也能靠自链接判失败
  Object.assign(out, parsePtdAccountHome('cinemageddon', html));
  const rowCell = (label: string): string | undefined => {
    const head = Array.from(doc.querySelectorAll('td.rowhead'))
      .find((node) => (node.textContent ?? '').replace(/\s+/g, ' ').trim().toLowerCase() === label.toLowerCase());
    return head?.nextElementSibling?.textContent?.replace(/\s+/g, ' ').trim();
  };
  const uploaded = normSize(rowCell('Uploaded')?.match(new RegExp(SIZE, 'i'))?.[1]);
  if (uploaded) out.uploaded = uploaded;
  const downloaded = normSize(rowCell('Downloaded')?.match(new RegExp(SIZE, 'i'))?.[1]);
  if (downloaded) out.downloaded = downloaded;
  const level = rowCell('Class');
  if (level) out.level = level;
  const join = rowCell('Join date') ?? rowCell('Joined');
  if (join) out.joinTime = join.split(' (')[0]!.trim();
  const table = doc.querySelector('#ka2 table');
  if (table) {
    const rows = Array.from(table.querySelectorAll('tr'))
      .filter((row) => row.closest('table') === table && row.querySelector('a[href*="details.php?id="]'));
    out.seedingCount = rows.length;
  }
  return out;
}
