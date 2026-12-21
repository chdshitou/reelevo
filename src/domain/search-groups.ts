import { isPlaceholderTitle, hasChineseValue, preferredChineseTitle, LOCALIZED_MEDIA_FIELDS } from './media-title';
import { parseSize } from './size';
import type { SearchHit } from './site-query';
import { parseTitleYear } from './tmdb';
import { parseTitleMeta } from './torrent-detail';

export interface SearchResultGroup {
  key: string;
  primary: SearchHit;
  hits: SearchHit[];
  siteCount: number;
  series?: boolean;
}

/** 常见展示格式的计数：123 / 1,234 / 1.2k / 3m。 */
export function displayCount(value: string | undefined): number {
  const raw = (value ?? '').trim().toLowerCase().replace(/,/g, '');
  const match = raw.match(/^(\d+(?:\.\d+)?)\s*([km]?)$/);
  if (!match) return 0;
  const count = Number(match[1]);
  if (!Number.isFinite(count)) return 0;
  if (match[2] === 'k') return count * 1_000;
  if (match[2] === 'm') return count * 1_000_000;
  return count;
}

/** 种子数按常见展示格式排序。 */
export function seederCount(hit: SearchHit): number {
  return displayCount(hit.seeders);
}

/** 主记录排序：种子多的在前，同站按下载少的在前，再按站名 / 发布名兜底保持稳定 */
function primaryRank(a: SearchHit, b: SearchHit): number {
  return seederCount(b) - seederCount(a)
    || displayCount(a.leechers) - displayCount(b.leechers)
    || a.siteName.localeCompare(b.siteName, 'zh-CN')
    || a.title.localeCompare(b.title, 'zh-CN');
}

/** 发布名里的季号（忽略集号）：The.Agency.S02E04 → 2 */
function seasonOf(hit: SearchHit): string {
  const range = hit.title.match(/\bS(\d{1,3})\s*[-~–]\s*S?(\d{1,3})\b/i);
  if (range) return `${Number(range[1])}-${Number(range[2])}`;
  const season = parseTitleMeta(hit.title).season ?? hit.season;
  return season != null ? String(season) : '';
}

/** 归一化片名：大小写、分隔符与中英文标点统一，便于跨站同名合并 */
function normalizeName(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[._\-—–·|/\\:：'"`!?,]+/g, ' ')
    .replace(/[[\](){}【】]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}


function doubanKey(value: string | undefined): string {
  const raw = value?.trim() ?? '';
  return raw.match(/(?:subject|movie)\/(\d+)/)?.[1] ?? raw;
}
function imdbKey(value: string | undefined): string {
  const raw = value?.trim().toLowerCase() ?? '';
  return raw.match(/tt\d{5,}/)?.[0] ?? raw;
}
function tmdbKey(hit: SearchHit): string {
  return hit.tmdbUrl?.match(/themoviedb\.org\/(movie|tv)\/(\d+)/)?.slice(1).join(':') ?? '';
}

/** 编号级分组键：豆瓣编号唯一；IMDb 编号对剧集是整剧编号，需再带季号 */
function idGroupKey(hit: SearchHit): string | undefined {
  if (hit.doubanId) return `id:${doubanKey(hit.doubanId)}${seasonOf(hit) ? `|S${seasonOf(hit)}` : ''}`;
  if (hit.imdbId) return `id:${imdbKey(hit.imdbId)}|S${seasonOf(hit)}`;
  if (tmdbKey(hit)) return `tmdb:${tmdbKey(hit)}|S${seasonOf(hit)}`;
  return undefined;
}

/** 中英文混排片名里，中文片名常作为前缀/后缀跟在英文名旁边（AsianCinema / Keepfrds 等站实测）。
 *  剥掉不影响主体的那一侧，让「大红灯笼高高挂 Raise the Red Lantern」「泥面人.Clayface」与
 *  「Raise the Red Lantern」「Clayface」归到同一个键；纯中文片名没有可剥的另一半，原样保留 */
function stripBilingualWrap(name: string): string {
  const cjk = '[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]';
  const stripped = name
    .replace(new RegExp(`^${cjk}+[\\s.·:：/\\-]+`), '')
    .replace(new RegExp(`[\\s.·:：/\\-]+${cjk}+$`), '')
    .trim();
  return stripped || name;
}

const SPEC_ONLY_SEGMENT_RE = /^(?:2160p|1080p|1080i|720p|480p|4k|uhd|web-?dl|web-?rip|web|blu-?ray|remux|hdtv|h\.?26[45]|x26[45]|hevc|avc|hdr10\+?|hdr|dv|atmos|mkv|mp4|\[\d{4}\])$/i;

/** 从单段标题提取中/英文别名键（不含季号）：同时保留原文与剥离双语包装后的两侧 */
function extractTitleAliases(raw: string | undefined): string[] {
  if (!raw) return [];
  const out = new Set<string>();
  const add = (candidate: string): void => {
    const norm = normalizeName(candidate);
    if (norm.length >= 2 && !SPEC_ONLY_SEGMENT_RE.test(norm)) out.add(norm);
  };
  const { name } = parseTitleYear(raw);
  if (name) {
    add(name);
    add(stripBilingualWrap(name));
    // 处理 "泥面人 (2026) Clayface" / "泥面人 / Clayface" 双语串：分别提取中文段与英文段
    const cjkPrefix = name.match(/^([\u3400-\u9fff][\u3400-\u9fff0-9：:·\s]{1,24}?)(?:[\s./|()（）-]+[A-Za-z])/)?.[1];
    if (cjkPrefix) add(cjkPrefix);
    const latinTail = name.match(/[\u3400-\u9fff][\s./|()（）-]+([A-Za-z][A-Za-z0-9\s:'&.-]{1,60})$/)?.[1];
    if (latinTail) add(latinTail);
  }
  return [...out];
}

/** 为单条搜索结果生成所有可用于跨站合并的「片名 + 季号」候选键，
 *  覆盖 Keepfrds 等中文主标题 / 副标题双语站点与纯英文站点合并的场景。 */
function candidateNameKeys(hit: SearchHit): string[] {
  const season = seasonOf(hit);
  const keys = new Set<string>([nameGroupKey(hit)]);
  const addFrom = (raw: string | undefined): void => {
    for (const alias of extractTitleAliases(raw)) {
      keys.add([alias, season].join('|'));
    }
  };
  addFrom(hit.title);
  addFrom(hit.groupTitle);
  addFrom(hit.titleZh);
  addFrom(hit.titleOriginal);
  addFrom(hit.titleEnglish);
  // Keepfrds 等站点常把中文片名放主标题、英文片名放副标题（或反之）；取副标题首段（斜杠/竖线前）作为补充别名
  if (hit.subtitleText) {
    const head = hit.subtitleText.split(/\s*[|｜/]\s*/)[0]?.trim();
    if (head && !/^\[/.test(head)) addFrom(head);
  }
  return [...keys];
}

/** 名称级分组键：归一化片名 + 季号，砍掉画质、编码、来源、制作组与集号。
 *  刻意不带年份——各站标题不一定带年份（有的写 2025、有的根本不写），带了就会把
 *  同一影片拆成多条；同名不同年的情况由 groupSearchHits 里的年份拆开兜底。 */
function nameGroupKey(hit: SearchHit): string {
  const { name } = parseTitleYear(hit.title);
  return [normalizeName(stripBilingualWrap(name)), seasonOf(hit)].join('|') || `link:${hit.link}`;
}

/** 影片级分组键：有水合出的豆瓣 / IMDb 编号时走编号，否则走「归一化片名 + 季号」 */
export function movieGroupKey(hit: SearchHit): string {
  return idGroupKey(hit) ?? nameGroupKey(hit);
}

/** 记录已知的年份：水合补的优先，否则从发布标题里认（各站标题不一定带年份） */
function knownYear(hit: SearchHit): string | undefined {
  const fromTitle = parseTitleYear(hit.title).year;
  // TMDB TV 年份是整剧首播年，不能拿它拆开同一季的资源。
  if (seasonOf(hit)) return fromTitle ? String(fromTitle) : hit.titleSource === 'douban' ? hit.year?.trim() : undefined;
  const hydrated = hit.year?.trim();
  if (hydrated) return hydrated;
  return fromTitle ? String(fromTitle) : undefined;
}

/** 分组成员在归组过程中的累计信息：年份集合 + 豆瓣/IMDb 编号集合 */
interface MergeInfo {
  years: Set<string>;
  douban: Set<string>;
  imdb: Set<string>;
  tmdb: Set<string>;
}

/** 编号集合是否互斥：两边都有豆瓣（或 IMDb）编号且毫无交集，即「同片名两个不同影片」 */
function idsDisjoint(a: Set<string>, b: Set<string>): boolean {
  return a.size > 0 && b.size > 0 && ![...a].some((id) => b.has(id));
}

/** 年份是否兼容：任一侧缺年份、或同侧年份本身就不统一（脏数据）时不拿年份当拆分依据 */
function yearsCompatible(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== 1 || b.size !== 1) return true;
  return [...a][0] === [...b][0];
}

/**
 * 把不同站点发布的同一影片归为一组，优先展示种子数最多的记录。
 *
 * 老实现用两套互不相通的键分桶：「有水合编号的按编号归档，没编号的按片名归档」。
 * 于是一场搜索里只要一部分站水合出了编号、另一部分没有（或一部分给豆瓣编号、
 * 另一部分给 IMDb 编号），同一影片就会被拆成两三组——搜 Raise the Red Lantern 时
 * ant/audiences 带 IMDb 编号并成一组、acm/bhd 带豆瓣编号并成另一组，正是这么来的。
 *
 * 现在按并查集归组，满足任一条就并：
 *  1. 豆瓣编号相同（豆瓣 subject id 唯一，跨中英文片名也能并）；
 *  2. IMDb 编号相同且季号相同（IMDb 对剧集是整剧编号，季不同不能并）；
 *  3. 归一化片名 + 季号相同，且年份兼容、编号不冲突（没水合出编号时的兜底）。
 * 编号与片名两条路通过并查集的传递性打通：一条记录同时带豆瓣 + IMDb 编号时，
 * 两拔站点会经它并到一起。同名不同年（1960 / 1998 两部《惊魂记》）与编号互斥
 * （同片名两个豆瓣 id）时不并；缺年份的记录并入人数最多的那一年。
 */
export function groupSearchHits(hits: SearchHit[]): SearchResultGroup[] {
  const parent = hits.map((_hit, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) root = parent[root]!;
    let walk = index;
    while (parent[walk] !== root) {
      const next = parent[walk]!;
      parent[walk] = root;
      walk = next;
    }
    return root;
  };
  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    // 序号小的当根：组的代表记录始终是出现最早的那条，重绘时顺序不跳
    if (ra < rb) parent[rb] = ra;
    else parent[ra] = rb;
  };

  // 第一轮：编号相同即同一影片。豆瓣编号直接比；IMDb 编号要带季号
  const doubanSeen = new Map<string, number>();
  const imdbSeen = new Map<string, number>();
  const tmdbSeen = new Map<string, number>();
  for (let index = 0; index < hits.length; index += 1) {
    const hit = hits[index]!;
    const doubanId = doubanKey(hit.doubanId);
    if (doubanId) {
      const key = `${doubanId}|S${seasonOf(hit)}`;
      const seen = doubanSeen.get(key);
      if (seen == null) doubanSeen.set(key, index);
      else union(seen, index);
    }
    const imdbId = imdbKey(hit.imdbId);
    if (imdbId) {
      const key = `${imdbId}|S${seasonOf(hit)}`;
      const seen = imdbSeen.get(key);
      if (seen == null) imdbSeen.set(key, index);
      else union(seen, index);
    }
    const tmdb = tmdbKey(hit);
    if (tmdb) {
      const key = `${tmdb}|S${seasonOf(hit)}`;
      const seen = tmdbSeen.get(key);
      if (seen == null) tmdbSeen.set(key, index);
      else union(seen, index);
    }
  }

  // 第二轮：同一片名（含双语别名 / 组标题 / 已水合译名）+ 季号的记录按「年份兼容 + 编号不冲突」归并。
  // 先按根聚合出成员，再在成员之间做合并决策，避免两两比对
  const byName = new Map<string, number[]>();
  for (let index = 0; index < hits.length; index += 1) {
    for (const key of candidateNameKeys(hits[index]!)) {
      const list = byName.get(key);
      if (list) list.push(index);
      else byName.set(key, [index]);
    }
  }
  const membersOf = new Map<number, number[]>();
  for (let index = 0; index < hits.length; index += 1) {
    const root = find(index);
    const list = membersOf.get(root);
    if (list) list.push(index);
    else membersOf.set(root, [index]);
  }
  const infoOf = new Map<number, MergeInfo>();
  const infoFor = (root: number): MergeInfo => {
    const cached = infoOf.get(root);
    if (cached) return cached;
    const info: MergeInfo = { years: new Set(), douban: new Set(), imdb: new Set(), tmdb: new Set() };
    for (const index of membersOf.get(root) ?? []) {
      const hit = hits[index]!;
      const year = knownYear(hit);
      if (year) info.years.add(year);
      const doubanId = doubanKey(hit.doubanId);
      if (doubanId) info.douban.add(doubanId);
      const imdbId = imdbKey(hit.imdbId);
      if (imdbId) info.imdb.add(`${imdbId}|S${seasonOf(hit)}`);
      const tmdb = tmdbKey(hit);
      if (tmdb) info.tmdb.add(`${tmdb}|S${seasonOf(hit)}`);
    }
    infoOf.set(root, info);
    return info;
  };

  for (const indices of byName.values()) {
    const roots = [...new Set(indices.map(find))];
    if (roots.length < 2) continue;
    // 带年份的先行合并（同年才并），缺年份的稍后并入人数最多的那批
    const dated = roots.filter((root) => infoFor(root).years.size > 0);
    const undated = roots.filter((root) => infoFor(root).years.size === 0)
      .sort((a, b) => (membersOf.get(b)?.length ?? 0) - (membersOf.get(a)?.length ?? 0));
    const accepted: Array<{ root: number; size: number; info: MergeInfo }> = [];
    // 全都缺年份时没有「同年」可依：拿最大的当种子，其余按编号兼容性直接并入
    // （年份无从判断，拆开只会把同一影片拆散）
    if (dated.length === 0 && undated.length > 0) {
      const seed = undated.shift()!;
      accepted.push({ root: seed, size: (membersOf.get(seed) ?? []).length, info: infoFor(seed) });
    }
    for (const root of dated) {
      const info = infoFor(root);
      const target = accepted.find((item) => yearsCompatible(item.info.years, info.years)
        && !idsDisjoint(item.info.douban, info.douban)
        && !idsDisjoint(item.info.imdb, info.imdb) && !idsDisjoint(item.info.tmdb, info.tmdb));
      if (target) {
        union(target.root, root);
        target.size += (membersOf.get(root) ?? []).length;
        for (const year of info.years) target.info.years.add(year);
        for (const id of info.douban) target.info.douban.add(id);
        for (const id of info.imdb) target.info.imdb.add(id);
        for (const id of info.tmdb) target.info.tmdb.add(id);
      } else {
        accepted.push({ root, size: (membersOf.get(root) ?? []).length, info });
      }
    }
    for (const root of undated) {
      const info = infoFor(root);
      const target = accepted
        .filter((item) => !idsDisjoint(item.info.douban, info.douban) && !idsDisjoint(item.info.imdb, info.imdb) && !idsDisjoint(item.info.tmdb, info.tmdb))
        .sort((a, b) => b.size - a.size)[0];
      if (target) {
        union(target.root, root);
        target.size += (membersOf.get(root) ?? []).length;
        for (const id of info.douban) target.info.douban.add(id);
        for (const id of info.imdb) target.info.imdb.add(id);
        for (const id of info.tmdb) target.info.tmdb.add(id);
      }
    }
  }

  const buckets = new Map<number, SearchHit[]>();
  for (let index = 0; index < hits.length; index += 1) {
    const root = find(index);
    const bucket = buckets.get(root);
    if (bucket) bucket.push(hits[index]!);
    else buckets.set(root, [hits[index]!]);
  }
  const groups: SearchResultGroup[] = [];
  const usedKeys = new Set<string>();
  for (const bucket of buckets.values()) {
    const ranked = [...bucket].sort(primaryRank);
    // 组键取代表记录的片名键；同名多组（同年份被编号拆开等）时加序号保证 DOM 键唯一
    let key = nameGroupKey(ranked[0]!);
    if (usedKeys.has(key)) {
      let serial = 2;
      while (usedKeys.has(`${key}#${serial}`)) serial += 1;
      key = `${key}#${serial}`;
    }
    usedKeys.add(key);
    groups.push({
      key,
      primary: ranked[0]!,
      hits: ranked,
      siteCount: new Set(bucket.map((hit) => hit.siteId)).size,
    });
  }
  return groups
    .sort((a, b) => seederCount(b.primary) - seederCount(a.primary)
      || b.siteCount - a.siteCount
      || a.primary.title.localeCompare(b.primary.title, 'zh-CN'));
}

/* ---------- 资源流水：列排序 + 站点聚合 ---------- */

/** 资源流水的可排序列 */
export type LedgerSortKey = 'site' | 'title' | 'subtitle' | 'size' | 'seeders' | 'leechers' | 'completed' | 'publishedAt';
export interface LedgerSort { key: LedgerSortKey; dir: 'asc' | 'desc'; }
/** 默认按做种数降序 */
export const DEFAULT_LEDGER_SORT: LedgerSort = { key: 'seeders', dir: 'desc' };

export interface SiteLedger { siteId: string; siteName: string; hits: SearchHit[]; }

function ledgerValue(hit: SearchHit, key: LedgerSortKey): number | string {
  switch (key) {
    case 'site': return hit.siteName;
    case 'title': return hit.title;
    case 'subtitle': return hit.subtitleText ?? '';
    case 'size': return parseSize(hit.size);
    case 'seeders': return displayCount(hit.seeders);
    case 'leechers': return displayCount(hit.leechers);
    case 'completed': return displayCount(hit.completed);
    case 'publishedAt': return Date.parse(hit.publishedAt ?? '') || 0;
  }
}

/**
 * 按列排序全部资源。站点分组顺序由「该站点在排序字段下的最优值」决定
 * （先整体排序再按站点切块），所以点哪一列，站点块的先后都跟着变，不会自相矛盾。
 */
export function sortLedgerHits(hits: SearchHit[], sort: LedgerSort): SearchHit[] {
  const factor = sort.dir === 'desc' ? -1 : 1;
  return [...hits].sort((a, b) => {
    const va = ledgerValue(a, sort.key);
    const vb = ledgerValue(b, sort.key);
    const cmp = typeof va === 'number' && typeof vb === 'number'
      ? va - vb
      : String(va).localeCompare(String(vb), 'zh-CN');
    if (cmp) return cmp * factor;
    return primaryRank(a, b);
  });
}

/** 站点聚合：保持传入顺序（已按排序字段排好），同站资源连续成块 */
export function groupHitsBySite(hits: SearchHit[]): SiteLedger[] {
  const order: string[] = [];
  const map = new Map<string, SearchHit[]>();
  for (const hit of hits) {
    const bucket = map.get(hit.siteId);
    if (bucket) bucket.push(hit);
    else {
      map.set(hit.siteId, [hit]);
      order.push(hit.siteId);
    }
  }
  return order.map((siteId) => {
    const bucket = map.get(siteId)!;
    return { siteId, siteName: bucket[0]!.siteName, hits: bucket };
  });
}

/** 影片级信息字段（水合才能补齐的），用于衡量一条记录的影片信息完整度 */
export const MEDIA_FIELDS: Array<keyof SearchHit> = [
  'titleOriginal', 'titleEnglish', 'titleSource', 'tmdbUrl', 'casts', 'posterFallbackUrl', 'backdropUrl',
  'titleZh', 'subtitleZh', 'posterUrl', 'doubanId', 'doubanRating', 'doubanVotes',
  'imdbId', 'imdbRating', 'imdbVotes', 'externalRatings', 'genres', 'overview', 'year',
  'countries', 'languages', 'runtime', 'releaseDate', 'aliases', 'directors', 'writers', 'certification',
];

/** 同组资料按来源优先级选取，避免做种最多但资料缺失的一条决定卡片标题。 */
export function groupMediaHit(group: SearchResultGroup): SearchHit {
  const ranked = [...group.hits].sort((a, b) => {
    const score = (hit: SearchHit) => (hit.titleSource === 'douban' ? 200 : hit.titleSource === 'tmdb' ? 100 : 0)
      + MEDIA_FIELDS.filter(field => hit[field]).length;
    return score(b) - score(a);
  });
  const display = { ...group.primary };
  display.detailChecked ||= group.hits.some(hit => hit.detailChecked);
  const meta = parseTitleMeta(display.title);
  display.mediaType = meta.mediaType === 'tv' ? 'tv' : display.mediaType;
  display.season = meta.season ?? display.season;
  display.episode = meta.episode ?? display.episode;
  for (const field of MEDIA_FIELDS) {
    const candidates = ranked.filter(hit => {
      const value = hit[field];
      return value && (!Array.isArray(value) || value.length) && (field !== 'titleZh' || !isPlaceholderTitle(hit.titleZh));
    });
    const source = (LOCALIZED_MEDIA_FIELDS.has(field) ? candidates.find(hit => hasChineseValue(hit[field])) : undefined) ?? candidates[0];
    if (source) {
      Object.assign(display, { [field]: source[field] });
      if (field === 'overview') display.overviewSource = source.overviewSource ?? source.titleSource;
      if (field === 'genres') display.genresSource = source.genresSource ?? source.titleSource;
    }
  }
  display.doubanId = doubanKey(display.doubanId) || undefined;
  display.imdbId = imdbKey(display.imdbId) || undefined;
  const localized = preferredChineseTitle(ranked.flatMap(hit => [{ title: hit.titleZh, source: hit.titleSource }, { title: hit.groupTitle, source: 'site' as const }]));
  const title = ranked.find(hit => !isPlaceholderTitle(hit.titleZh));
  display.titleZh = localized?.title ?? title?.titleZh;
  display.titleSource = localized?.source ?? title?.titleSource;
  if (seasonOf(display)) {
    const doubanYear = ranked.find(hit => hit.titleSource === 'douban' && hit.year)?.year;
    const years = new Map<string, number>();
    for (const hit of group.hits) {
      const year = parseTitleYear(hit.title).year;
      if (year) years.set(String(year), (years.get(String(year)) ?? 0) + 1);
    }
    const seasonYear = [...years].sort((a, b) => b[1] - a[1] || Number(b[0]) - Number(a[0]))[0]?.[0];
    // 第一季可用整剧首播年；后续季不能套用它。
    const seriesYear = ranked.find(hit => tmdbKey(hit).startsWith('tv:') && hit.year)?.year;
    display.year = doubanYear ?? seasonYear ?? (display.season === 1 ? seriesYear : undefined);
  }
  return display;
}

/**
 * 影片级合并后，把组内已读到的影片信息同步给同组其它记录，避免重新归组后主记录反而缺信息。
 * 只动影片级字段（海报 / 评分 / 编号 / 片名 / 类别 / 简介），站点侧字段（体积 / 做种 / 下载 / 链接）不碰。
 */
export function propagateMediaInfo(hits: SearchHit[]): void {
  for (const group of groupSearchHits(hits)) {
    const source = groupMediaHit(group);
    for (const hit of group.hits) {
      if (hit === source) continue;
      hit.posterUrl ||= source.posterUrl;
      hit.backdropUrl ||= source.backdropUrl;
      hit.posterFallbackUrl ||= source.posterFallbackUrl;
      hit.imdbId ||= source.imdbId;
      hit.imdbRating ||= source.imdbRating;
      hit.imdbVotes ||= source.imdbVotes;
      hit.externalRatings ||= source.externalRatings;
      hit.doubanId ||= source.doubanId;
      hit.doubanRating ||= source.doubanRating;
      hit.doubanVotes ||= source.doubanVotes;
      if (isPlaceholderTitle(hit.titleZh) && source.titleZh) {
        hit.titleZh = source.titleZh;
        hit.titleSource = source.titleSource;
      } else if (hit.titleZh === source.titleZh) hit.titleSource ||= source.titleSource;
      hit.tmdbUrl ||= source.tmdbUrl;
      hit.titleOriginal ||= source.titleOriginal;
      hit.titleEnglish ||= source.titleEnglish;
      hit.casts ||= source.casts;
      hit.subtitleZh ||= source.subtitleZh;
      hit.year ||= source.year;
      hit.mediaType ||= source.mediaType;
      hit.season ??= source.season;
      hit.episode ??= source.episode;
      hit.episodeCount ??= source.episodeCount;
      hit.genres ||= source.genres;
      hit.genresSource ||= source.genresSource;
      hit.overview ||= source.overview;
      hit.overviewSource ||= source.overviewSource;
      // 详情页抓取标记一并同步：同影片已抓过一次，其它站的记录不必再抓
      hit.detailChecked ||= source.detailChecked;
    }
  }
}
