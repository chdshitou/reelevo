/**
 * 站点库领域层：把「已导入站点」连同样凭据持久化到本机，
 * 作为多站聚合搜索、用户信息面板、备份/恢复的共同地基。
 * 只存纯数据结构与序列化，IO 由 browser 层注入。
 */

import type { ArchitectureId } from './types';
import type { DraftPage } from './torrent-pages';
import type { SiteDraft } from './adapt-site';
import { normalizeSiteTags } from './site-tags';
import type { DownloaderServer } from './downloaders';

export interface SiteStats {
  uploaded?: string;
  downloaded?: string;
  ratio?: string;
  bonus?: string;
  level?: string;
  invites?: string;
  seedingCount?: number;
  seedingVolume?: string;
  userId?: string | null;
  updatedAt?: number;
  /** 上传种子数 / 完成数（BeyondHD 资料页、HDBits userdetails 的 heading 行） */
  uploads?: number;
  snatches?: number;
  /** 每小时魔力（BeyondHD /bp、HDBits Bonus per hour） */
  bonusPerHour?: string;
  /** 登录用户名与加入时间（JSON 用户接口直接给出） */
  username?: string;
  joinTime?: string;
}

/** 来自 PT-depiler 档案的站点元数据 */
export interface SiteMeta {
  aka: string[];
  schema: string;
  buckets: string[];
  dead: boolean;
  hosts: string[];
}

export interface StoredSite {
  id: string;
  name: string;
  iconDataUrl?: string | null;
  address: string;
  architecture: ArchitectureId;
  cookie: string;
  passkey: string | null;
  webToken: string | null;
  webDeviceId: string | null;
  webVisitorId: string | null;
  token: string | null;
  userAgent: string | null;
  tags: string[];
  downloadTags: string | null;
  pages: DraftPage[];
  /** 是否参与聚合搜索/用户信息 */
  enabled: boolean;
  createdAt: number;
  /** 一键读取得到的统计数据 */
  stats?: SiteStats;
  /** 最近一次一键读取的结果（持久化，重进后仍显示上次状态，方便知道要补读哪些站） */
  lastRead?: { ok: boolean; message: string; at: number };
  /** PT-depiler 档案元数据 */
  meta?: SiteMeta;
}

export interface BackupData {
  version: 1;
  exportedAt: number;
  sites: StoredSite[];
  downloaders: DownloaderServer[];
}

export const SITE_STORAGE_KEY = 'pocketEvo.sites';

/** 站点读取结果超过 12 小时视为过期，供「仅补读」筛选 */
export const READ_STALE_MS = 12 * 60 * 60 * 1000;

/** 判断启用站点是否需要补读：尚未成功读取过，或上次读取距今超过 12 小时 */
export function isSiteStaleForRead(site: Pick<StoredSite, 'enabled' | 'lastRead'>, now = Date.now()): boolean {
  if (!site.enabled) return false;
  if (!site.lastRead?.ok) return true;
  return now - site.lastRead.at > READ_STALE_MS;
}

/** 由弹窗生成的 SiteDraft 转成可持久化的站点 */
export function siteFromDraft(draft: SiteDraft, now = Date.now()): StoredSite {
  return {
    id: createSiteId(),
    name: draft.name,
    iconDataUrl: draft.iconDataUrl ?? null,
    address: draft.address,
    architecture: draft.architecture,
    cookie: draft.cookie,
    passkey: draft.passkey,
    webToken: draft.webToken,
    webDeviceId: draft.webDeviceId,
    webVisitorId: draft.webVisitorId,
    token: draft.token,
    userAgent: draft.userAgent,
    // 归一成英文标签：手填中文分类、与 meta.buckets 重复的中文写法都在这里收掉
    tags: normalizeSiteTags((draft.tags ?? '').split(',').map((tag) => tag.trim()).filter(Boolean)),
    downloadTags: draft.downloadTags,
    pages: draft.pages.map((page) => ({ ...page })),
    enabled: true,
    createdAt: now,
  };
}

/** 站点库条目的规范英文标签：自定义 tags 与 PT-depiler 中文分类取并集后归一。
 *  站点列表、标签筛选、编辑表单都走这里，保证同一站在各处只有一套英文标签 */
export function siteTagLabels(site: Pick<StoredSite, 'tags' | 'meta'>): string[] {
  return normalizeSiteTags(site.tags ?? [], site.meta?.buckets ?? []);
}

export function createSiteId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `site_${Date.now().toString(36)}_${rand}`;
}

function isPage(value: unknown): value is DraftPage {
  if (!value || typeof value !== 'object') return false;
  const page = value as Partial<DraftPage>;
  return typeof page.name === 'string' && typeof page.path === 'string';
}

function isSite(value: unknown): value is StoredSite {
  if (!value || typeof value !== 'object') return false;
  const site = value as Partial<StoredSite>;
  return typeof site.id === 'string'
    && typeof site.name === 'string'
    && typeof site.address === 'string'
    && typeof site.architecture === 'string'
    && Array.isArray(site.pages)
    && site.pages.every(isPage);
}

/** 容错解析站点列表 */
export function parseStoredSites(raw: string | null | undefined): StoredSite[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isSite).map((site) => normalizeSite(site));
  } catch {
    return [];
  }
}

function normalizeSite(site: StoredSite): StoredSite {
  // Remove the legacy Piggo browser-session field; its official API uses a Bearer token.
  const { pigVisitorId: _legacyPigVisitorId, ...currentSite } = site as StoredSite & { pigVisitorId?: string | null };
  return {
    ...currentSite,
    cookie: site.cookie ?? '',
    passkey: site.passkey ?? null,
    webToken: site.webToken ?? null,
    webDeviceId: site.webDeviceId ?? null,
    webVisitorId: site.webVisitorId ?? null,
    token: site.token ?? null,
    userAgent: site.userAgent ?? null,
    tags: Array.isArray(site.tags) ? site.tags : [],
    downloadTags: site.downloadTags ?? null,
    enabled: site.enabled !== false,
    createdAt: typeof site.createdAt === 'number' ? site.createdAt : Date.now(),
    stats: site.stats && typeof site.stats === 'object' ? site.stats : undefined,
    lastRead: site.lastRead && typeof site.lastRead === 'object' && typeof site.lastRead.at === 'number'
      ? { ok: !!site.lastRead.ok, message: String(site.lastRead.message ?? ''), at: site.lastRead.at }
      : undefined,
    meta: site.meta && typeof site.meta === 'object' ? site.meta : undefined,
  };
}

export function serializeStoredSites(sites: StoredSite[]): string {
  return JSON.stringify(sites);
}

/** 按站点 ID / 同源地址合并（恢复备份用）：已存在的补齐/更新非空凭据与配置，保留原统计与创建时间 */
export function mergeSitesById(existing: StoredSite[], incoming: StoredSite[]): { sites: StoredSite[]; added: number; updated: number } {
  const merged = [...existing];
  let added = 0;
  let updated = 0;
  const pickSecret = (next: string | null | undefined, prev: string | null | undefined): string | null =>
    (next && next.trim()) ? next : (prev ?? null);
  for (const site of incoming) {
    const idx = merged.findIndex((item) => item.id === site.id || duplicateSite([item], site.address));
    if (idx < 0) {
      merged.push(site);
      added += 1;
      continue;
    }
    const prev = merged[idx]!;
    const nextToken = pickSecret(site.token, prev.token);
    const nextPasskey = pickSecret(site.passkey, prev.passkey);
    const nextCookie = (site.cookie && site.cookie.trim()) ? site.cookie : prev.cookie;
    const nextWebToken = pickSecret(site.webToken, prev.webToken);
    const nextWebDeviceId = pickSecret(site.webDeviceId, prev.webDeviceId);
    const nextWebVisitorId = pickSecret(site.webVisitorId, prev.webVisitorId);
    const nextUa = pickSecret(site.userAgent, prev.userAgent);
    const changed = nextToken !== prev.token
      || nextPasskey !== prev.passkey
      || nextCookie !== prev.cookie
      || nextWebToken !== prev.webToken
      || nextWebDeviceId !== prev.webDeviceId
      || nextWebVisitorId !== prev.webVisitorId
      || nextUa !== prev.userAgent;
    if (changed) {
      merged[idx] = {
        ...prev,
        token: nextToken,
        passkey: nextPasskey,
        cookie: nextCookie,
        webToken: nextWebToken,
        webDeviceId: nextWebDeviceId,
        webVisitorId: nextWebVisitorId,
        userAgent: nextUa,
      };
      updated += 1;
    }
  }
  return { sites: merged, added, updated };
}

/** 保存草稿：同源站点更新（保留 id / 创建时间 / 统计），否则新增 */
export function upsertSiteFromDraft(
  sites: StoredSite[],
  draft: SiteDraft,
  now = Date.now(),
): { sites: StoredSite[]; site: StoredSite; created: boolean } {
  let origin = draft.address.trim().replace(/\/+$/, '');
  try { origin = new URL(draft.address).origin; } catch { /* 用原始地址 */ }
  const index = sites.findIndex((site) => siteOrigin(site) === origin);
  if (index < 0) {
    const site = siteFromDraft(draft, now);
    return { sites: [...sites, site], site, created: true };
  }
  const previous = sites[index]!;
  const merged: StoredSite = {
    ...siteFromDraft(draft, previous.createdAt),
    id: previous.id,
    createdAt: previous.createdAt,
    enabled: true,
    stats: previous.stats,
    meta: previous.meta,
  };
  const next = [...sites];
  next[index] = merged;
  return { sites: next, site: merged, created: false };
}

/** 构造备份文件内容 */
export function buildBackup(sites: StoredSite[], downloaders: DownloaderServer[], now = Date.now()): string {
  const data: BackupData = { version: 1, exportedAt: now, sites, downloaders };
  return JSON.stringify(data, null, 2);
}

/** 解析备份文件，容忍旧版/脏数据 */
export function parseBackup(raw: string): BackupData | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<BackupData>;
    if (!parsed || typeof parsed !== 'object') return null;
    const sites = Array.isArray(parsed.sites) ? parsed.sites.filter(isSite).map(normalizeSite) : [];
    const downloaders = Array.isArray(parsed.downloaders) ? parsed.downloaders : [];
    return {
      version: 1,
      exportedAt: typeof parsed.exportedAt === 'number' ? parsed.exportedAt : Date.now(),
      sites,
      downloaders: downloaders as DownloaderServer[],
    };
  } catch {
    return null;
  }
}

/** 站点 origin，容错 */
export function siteOrigin(site: StoredSite): string {
  try { return new URL(site.address).origin; } catch { return site.address.replace(/\/+$/, ''); }
}

/** A site identity ignores scheme and a leading www so the same tracker cannot be added twice. */
export function siteIdentity(address: string): string {
  try {
    const url = new URL(address.trim());
    const hostname = url.hostname.toLowerCase().replace(/^www\./, '');
    const defaultPort = (url.protocol === 'https:' && url.port === '443') || (url.protocol === 'http:' && url.port === '80');
    return `${hostname}${url.port && !defaultPort ? `:${url.port}` : ''}`;
  } catch {
    return address.trim().replace(/\/+$/, '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '');
  }
}

export function duplicateSite(sites: StoredSite[], address: string, exceptId?: string): StoredSite | undefined {
  const identity = siteIdentity(address);
  return sites.find((site) => site.id !== exceptId && siteIdentity(site.address) === identity);
}

/** 返回站点实际使用的图标地址；部分站点把图标放在自定义路径而非 /favicon.ico。 */
export function siteIconUrl(origin: string): string {
  try {
    const url = new URL(origin);
    if (url.hostname === 'pt.sjtu.edu.cn') return `${url.origin}/pic/12.png`;
    return `${url.origin}/favicon.ico`;
  } catch {
    return `${origin.replace(/\/+$/, '')}/favicon.ico`;
  }
}

/** 该站点是否支持聚合搜索（覆盖主流架构 + 通用 PHP 家族） */
export function supportsSearch(architecture: ArchitectureId): boolean {
  return architecture === 'nexusphp' || architecture === 'unit3d' || architecture === 'gazelle'
    || architecture === 'filelist' || architecture === 'cinemageddon' || architecture === 'btitracker';
}

/** 该站点是否支持用户信息 */
export function supportsUserInfo(architecture: ArchitectureId): boolean {
  return architecture === 'nexusphp' || architecture === 'unit3d' || architecture === 'gazelle'
    || architecture === 'filelist' || architecture === 'cinemageddon' || architecture === 'btitracker';
}

export interface AggregatedStats {
  count: number;
  enabledCount: number;
  uploaded: string;
  downloaded: string;
  seedingCount: number;
  seedingVolume: string;
  lastSyncedAt?: number;
}

function sizeToBytes(text: string | undefined): number {
  if (!text) return 0;
  const match = text.match(/([\d.,]+)\s*([KMGT]?I?B)/i);
  if (!match) return 0;
  const units: Record<string, number> = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4, PB: 1024 ** 5, KIB: 1024, MIB: 1024 ** 2, GIB: 1024 ** 3, TIB: 1024 ** 4 };
  return Number(match[1]!.replace(/,/g, '')) * (units[match[2]!.toUpperCase()] ?? 1);
}

function bytesToSize(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** index;
  return `${value.toFixed(Number.isInteger(value) ? 0 : 2)} ${units[index]}`;
}

/** 汇总所有站点统计（供弹窗看板） */
export function aggregateStats(sites: StoredSite[]): AggregatedStats {
  let uploaded = 0;
  let downloaded = 0;
  let seedingCount = 0;
  let seedingVolume = 0;
  let lastSyncedAt = 0;
  for (const site of sites) {
    const stats = site.stats;
    lastSyncedAt = Math.max(lastSyncedAt, site.lastRead?.at ?? 0, stats?.updatedAt ?? 0);
    if (!stats) continue;
    uploaded += sizeToBytes(stats.uploaded);
    downloaded += sizeToBytes(stats.downloaded);
    seedingCount += stats.seedingCount ?? 0;
    seedingVolume += sizeToBytes(stats.seedingVolume);
  }
  return {
    count: sites.length,
    enabledCount: sites.filter((site) => site.enabled).length,
    uploaded: bytesToSize(uploaded),
    downloaded: bytesToSize(downloaded),
    seedingCount,
    seedingVolume: bytesToSize(seedingVolume),
    ...(lastSyncedAt > 0 ? { lastSyncedAt } : {}),
  };
}
