/**
 * 搜索站点自定义分组（预设）领域层：
 * 支持用户把常用的多站勾选组合保存为命名分组（如「电影」「剧集」「游戏」「音乐」），
 * 在聚合搜索页一键切换，并随完整备份导出与恢复。
 */

import { siteTagLabels, type StoredSite } from './site-store';

export const SEARCH_SITE_PRESETS_KEY = 'pocketEvo.searchSitePresets';

export interface SearchSitePreset {
  id: string;
  name: string;
  siteIds: string[];
}

export function createPresetId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `preset_${Date.now().toString(36)}_${rand}`;
}

/** 容错解析并归一化分组列表（支持传入已存在站点 ID 集合过滤脏数据） */
export function normalizeSearchPresets(raw: unknown, validSiteIds?: Set<string>): SearchSitePreset[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try { list = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(list)) return [];
  const seenIds = new Set<string>();
  const result: SearchSitePreset[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Partial<SearchSitePreset>;
    const name = typeof entry.name === 'string' ? entry.name.trim() : '';
    if (!name || !Array.isArray(entry.siteIds)) continue;
    const id = typeof entry.id === 'string' && entry.id.trim() && !seenIds.has(entry.id.trim())
      ? entry.id.trim()
      : createPresetId();
    seenIds.add(id);
    const siteIds = [...new Set(
      entry.siteIds
        .filter((siteId): siteId is string => typeof siteId === 'string' && siteId.trim().length > 0)
        .filter((siteId) => !validSiteIds || validSiteIds.has(siteId)),
    )];
    if (siteIds.length === 0) continue;
    result.push({ id, name: name.slice(0, 24), siteIds });
  }
  return result;
}

/** 站点被删除后清理分组中失效的站点 ID（空分组自动移除） */
export function prunePresetsForSites(
  presets: SearchSitePreset[],
  sites: Pick<StoredSite, 'id'>[],
): SearchSitePreset[] {
  const valid = new Set(sites.map((site) => site.id));
  return presets
    .map((preset) => ({
      ...preset,
      siteIds: preset.siteIds.filter((id) => valid.has(id)),
    }))
    .filter((preset) => preset.siteIds.length > 0);
}

/** 计算某个分组在当前启用站点中实际可参与搜索的站点 ID 列表 */
export function effectivePresetSiteIds(
  preset: SearchSitePreset,
  enabledSiteIds: Iterable<string>,
): string[] {
  const enabled = enabledSiteIds instanceof Set ? enabledSiteIds : new Set(enabledSiteIds);
  return preset.siteIds.filter((id) => enabled.has(id));
}

/** 判断当前搜索勾选是否精确命中某个分组（全选「全部」时返回 null） */
export function findMatchingPreset(
  presets: SearchSitePreset[],
  selectedSiteIds: string[] | null,
  enabledSiteIds: string[],
): SearchSitePreset | null {
  if (selectedSiteIds === null) return null;
  const enabledSet = new Set(enabledSiteIds);
  const selected = new Set(selectedSiteIds.filter((id) => enabledSet.has(id)));
  if (selected.size === 0) return null;
  for (const preset of presets) {
    const effective = effectivePresetSiteIds(preset, enabledSet);
    if (effective.length !== selected.size) continue;
    if (effective.every((id) => selected.has(id))) return preset;
  }
  return null;
}

/** 合并备份恢复进来的分组：保留已有分组，按 id 和名称去重追加新分组 */
export function mergeSearchPresets(
  existing: SearchSitePreset[],
  incoming: SearchSitePreset[],
): SearchSitePreset[] {
  const seenIds = new Set(existing.map((preset) => preset.id));
  const seenNames = new Set(existing.map((preset) => preset.name.toLowerCase()));
  const next = [...existing];
  for (const preset of incoming) {
    if (seenIds.has(preset.id) || seenNames.has(preset.name.toLowerCase())) continue;
    seenIds.add(preset.id);
    seenNames.add(preset.name.toLowerCase());
    next.push(preset);
  }
  return next;
}

const AUTO_PRESET_CATEGORIES: ReadonlyArray<{ tag: string; name: string }> = [
  { tag: 'MOVIE', name: '电影' },
  { tag: 'TV', name: '剧集' },
  { tag: 'ANIME', name: '动漫' },
  { tag: 'MUSIC', name: '音乐' },
  { tag: 'GAME', name: '游戏' },
  { tag: 'SOFTWARE', name: '软件' },
];

/** 根据已启用站点的标签一键生成常用分组（跳过 0 站点的分类） */
export function generatePresetsFromTags(
  sites: Pick<StoredSite, 'id' | 'enabled' | 'tags' | 'meta'>[],
): SearchSitePreset[] {
  const enabled = sites.filter((site) => site.enabled);
  const generated: SearchSitePreset[] = [];
  for (const { tag, name } of AUTO_PRESET_CATEGORIES) {
    const matched = enabled
      .filter((site) => siteTagLabels(site).includes(tag))
      .map((site) => site.id);
    if (matched.length === 0) continue;
    generated.push({
      id: `preset_tag_${tag.toLowerCase()}`,
      name,
      siteIds: matched,
    });
  }
  return generated;
}
