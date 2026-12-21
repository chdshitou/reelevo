/** 站点上传者/占位标签不能当作影片名；正规信息源的同名作品不受此规则影响。 */
export function isPlaceholderTitle(title: string | undefined): boolean {
  return !title?.trim() || /^(?:[（(]?(?:匿名|佚名|未知|暂无|未知名称|unknown|untitled|n\/a)[）)]?|[-—]+)$/i.test(title.trim());
}

export function hasChineseValue(value: unknown): boolean {
  return typeof value === 'string' ? /[\u3400-\u9fff]/.test(value) : Array.isArray(value) && value.some(hasChineseValue);
}

interface LocalizedTitle { title?: string; source?: 'douban' | 'tmdb' | 'site'; }
/** 中文优先，中文来源之间仍按豆瓣、TMDB、站点排序。 */
export function preferredChineseTitle(candidates: LocalizedTitle[]): LocalizedTitle | undefined {
  const rank = (source: LocalizedTitle['source']) => source === 'douban' ? 3 : source === 'tmdb' ? 2 : 1;
  return candidates.filter(candidate => hasChineseValue(candidate.title) && !isPlaceholderTitle(candidate.title))
    .sort((a, b) => rank(b.source) - rank(a.source))[0];
}

export const LOCALIZED_MEDIA_FIELDS = new Set(['titleZh', 'overview', 'genres', 'countries', 'languages', 'directors', 'writers', 'aliases', 'runtime']);
