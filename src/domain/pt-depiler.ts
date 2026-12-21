import { SITE_TAGS, type SiteTag } from './site-tags';
import { PTD_SITE_RECORDS } from './pt-depiler-data';
import { apiProtocol } from './api-protocol';
import type { ArchitectureId } from './types';

/**
 * PT-depiler 站点档案接入层。
 *
 * 数据来自 PT-depiler（MIT）的站点定义，见 scripts/gen-pt-depiler-data.mjs。
 * 这里只做「按域名查档案 → 转成本插件的标签/架构提示/分类链接」，不涉及对方运行时。
 */

export interface PtdCategory {
  name: string;
  value: string;
}

export interface PtdSiteRecord {
  id: string;
  name: string;
  aka: string[];
  hosts: string[];
  /** 13 个资源大类（中文，已合并地区/题材小类） */
  buckets: string[];
  /** PT-depiler 侧架构，如 NexusPHP / Unit3D / Gazelle */
  schema: string;
  dead: boolean;
  categories: PtdCategory[];
  categoryKey: string;
  searchPath: string;
}

/** 资源大类 → 本插件的站点标签（pocket-evo SITE_TAGS） */
const BUCKET_TO_TAG: Record<string, SiteTag> = {
  电影: 'MOVIE',
  剧集: 'TV',
  综艺: 'VARIETY SHOW',
  动漫: 'COMICS',
  纪录片: 'DOCUMENTARY',
  音乐: 'MUSIC',
  游戏: 'GAME',
  软件: 'SOFTWARE',
  体育: 'SPORTS',
  电子书: 'BOOK',
  成人: '9KG',
};

/** PT-depiler 架构 → 本插件的架构 ID（用于交叉校验，不一致时只在 UI 提示） */
const SCHEMA_TO_ARCHITECTURE: Record<string, ArchitectureId> = {
  NexusPHP: 'nexusphp',
  Unit3D: 'unit3d',
  Gazelle: 'gazelle',
  GazelleJSONAPI: 'gazelle',
  Luminance: 'gazelle',
  mTorrent: 'mtorrent',
  AvistazNetwork: 'exoticaz',
  F3NIX: 'beyondhd',
  AbstractPrivateSite: 'private',
  PrivateSite: 'private',
  TNode: 'tnode',
  Rousi: 'rousi',
  SunnyPT: 'sunnypt',
  YemaPT: 'yema',
  FileList: 'filelist',
  XBTIT: 'btitracker',
};

const hostIndex = new Map<string, PtdSiteRecord>();
for (const record of PTD_SITE_RECORDS) {
  for (const host of record.hosts) {
    const key = normalizeHost(host);
    if (!hostIndex.has(key)) hostIndex.set(key, record);
  }
}

function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/^www\./, '');
}

/** 按域名查站点档案：先精确，再退到去掉 www. 的形式 */
export function findPtdSite(host: string): PtdSiteRecord | null {
  if (!host) return null;
  const key = normalizeHost(host);
  return hostIndex.get(key) ?? null;
}

export function ptdSiteTags(record: PtdSiteRecord): SiteTag[] {
  const matched = new Set<SiteTag>();
  for (const bucket of record.buckets) {
    const tag = BUCKET_TO_TAG[bucket];
    if (tag) matched.add(tag);
  }
  return SITE_TAGS.filter((tag) => matched.has(tag));
}

export function ptdArchitectureHint(record: PtdSiteRecord): ArchitectureId | null {
  const mapped = SCHEMA_TO_ARCHITECTURE[record.schema];
  if (mapped) return mapped;
  // PTD 目录里 schema 为空的站（Cinemageddon / 部分老站）仍在本插件已适配名单中：
  // 按域名回查独立架构表，避免书签导入后架构落成 unknown 而读不了统计
  for (const host of record.hosts) {
    const api = apiProtocol(`https://${host}`);
    if (api) return api;
  }
  return null;
}

export interface PtdCategoryLink {
  category: string;
  value: string;
  url: string;
}

/** 站内分类链接：<origin><搜索路径>?<分类参数>=<值> */
export function ptdCategoryLinks(record: PtdSiteRecord, origin: string): PtdCategoryLink[] {
  if (!record.searchPath || !record.categoryKey) return [];
  try {
    const base = new URL(origin);
    return record.categories.map((category) => {
      const url = new URL(base.origin + record.searchPath);
      url.searchParams.set(record.categoryKey, category.value);
      return { category: category.name, value: category.value, url: url.toString() };
    });
  } catch {
    return [];
  }
}

/** 合并页面自身分类推出来的标签与 PT-depiler 档案标签（并集，按 SITE_TAGS 顺序） */
export function mergeSiteTags(...groups: (readonly SiteTag[])[]): SiteTag[] {
  const merged = new Set<SiteTag>();
  for (const group of groups) for (const tag of group) merged.add(tag);
  return SITE_TAGS.filter((tag) => merged.has(tag));
}
