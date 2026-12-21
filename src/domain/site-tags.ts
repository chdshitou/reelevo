export type SiteTag = (typeof SITE_TAGS)[number];

export const SITE_TAGS = ['MOVIE', 'TV', 'MUSIC', 'GAME', 'AUDIO', '9KG', 'BOOK', 'LEARNING', 'COMICS', 'DOCUMENTARY', 'CARTOON', 'VARIETY SHOW', 'MV', 'MAC', 'SPORTS', 'SOFTWARE'] as const;

/** 标签筛选器的中文显示名；存储和匹配仍使用上面的英文标签值。 */
export const SITE_TAG_LABELS: Record<SiteTag, string> = {
  MOVIE: '电影',
  TV: '剧集',
  MUSIC: '音乐',
  GAME: '游戏',
  AUDIO: '有声',
  '9KG': '9KG',
  BOOK: '书籍',
  LEARNING: '学习',
  COMICS: '漫画',
  DOCUMENTARY: '纪录片',
  CARTOON: '动画',
  'VARIETY SHOW': '综艺',
  MV: '音乐视频',
  MAC: 'Mac软件',
  SPORTS: '体育',
  SOFTWARE: '软件',
};

export function siteTagDisplayName(tag: string): string {
  return SITE_TAG_LABELS[tag as SiteTag] ?? tag;
}

const TAG_KEYWORDS: Array<{ tag: SiteTag; keywords: string[] }> = [
  { tag: 'MOVIE', keywords: ['电影', '影片'] },
  { tag: 'TV', keywords: ['电视剧', '剧集'] },
  { tag: 'MUSIC', keywords: ['音乐'] },
  { tag: 'GAME', keywords: ['游戏'] },
  { tag: 'AUDIO', keywords: ['有声书', '有声'] },
  { tag: '9KG', keywords: ['成人', '色情'] },
  { tag: 'BOOK', keywords: ['电子书', '书籍', '图书'] },
  { tag: 'LEARNING', keywords: ['学习', '教育', '教程', '课程'] },
  { tag: 'COMICS', keywords: ['动漫', '漫画'] },
  { tag: 'DOCUMENTARY', keywords: ['纪录片', '纪录'] },
  { tag: 'CARTOON', keywords: ['动画'] },
  { tag: 'VARIETY SHOW', keywords: ['综艺'] },
  { tag: 'MV', keywords: ['MV'] },
  { tag: 'MAC', keywords: ['MAC', 'Mac'] },
  { tag: 'SPORTS', keywords: ['体育', '运动'] },
  { tag: 'SOFTWARE', keywords: ['软件', '软体'] },
];

export function mapCategoriesToTags(categories: string[]): SiteTag[] {
  const matched = new Set<SiteTag>();
  for (const category of categories) {
    const text = category.trim();
    if (!text) continue;
    for (const { tag, keywords } of TAG_KEYWORDS) {
      if (keywords.some((keyword) => text.includes(keyword))) matched.add(tag);
    }
  }
  return SITE_TAGS.filter((tag) => matched.has(tag));
}

/** 站点标签归一：中文分类统一成英文标签，无法识别的原样保留（用户手填的自定义标签）。
 *  站点库里同一个站的标签可能来自两处——`tags`（扫码/添加路径写的英文）与
 *  `meta.buckets`（PT-depiler 档案里的中文分类，书签导入只写这一处），
 *  历史上于是同时出现「电影」与「MOVIE」两枚 chip。这里统一收成英文一套词表，
 *  顺序按 SITE_TAGS 规范序，自定义标签追加在后。 */
export function normalizeSiteTags(...groups: (readonly string[])[]): string[] {
  const canonical = new Set<SiteTag>();
  const custom: string[] = [];
  for (const group of groups) {
    for (const raw of group) {
      const text = raw.trim();
      if (!text) continue;
      const exact = SITE_TAGS.find((tag) => tag === text.toUpperCase());
      if (exact) {
        canonical.add(exact);
        continue;
      }
      const mapped = mapCategoriesToTags([text]);
      if (mapped.length > 0) {
        for (const tag of mapped) canonical.add(tag);
        continue;
      }
      // 不在词表里的中文（分类写法和词表对不上）不展示，避免又出现中英混排；
      // 非中文的自定义标签保留原值
      if (!/[\u4e00-\u9fa5]/.test(text) && !custom.includes(text)) custom.push(text);
    }
  }
  return [...SITE_TAGS.filter((tag) => canonical.has(tag)), ...custom];
}
