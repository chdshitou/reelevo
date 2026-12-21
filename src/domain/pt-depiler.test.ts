import { describe, expect, it } from 'vitest';
import {
  findPtdSite,
  mergeSiteTags,
  ptdArchitectureHint,
  ptdCategoryLinks,
  ptdSiteTags,
} from './pt-depiler';
import { SITE_TAGS } from './site-tags';
import { PTD_SITE_RECORDS, isPtdSiteHost } from './pt-depiler-data';

describe('PT-depiler 站点档案', () => {
  it('按域名命中站点（含 www 与大小写）', () => {
    const site = findPtdSite('pt.sjtu.edu.cn');
    expect(site?.name).toBe('葡萄');
    expect(findPtdSite('WWW.PT.SJTU.EDU.CN')?.id).toBe(site?.id);
  });

  it('目录只声明 www 域名时也能用裸域名命中', () => {
    expect(findPtdSite('nicept.net')?.id).toBe('nicept');
    expect(findPtdSite('www.nicept.net')?.id).toBe('nicept');
    expect(findPtdSite('torrentleech.org')?.id).toBe('torrentleech');
    expect(findPtdSite('www.torrentleech.org')?.id).toBe('torrentleech');
  });

  it('命中不到时返回 null', () => {
    expect(findPtdSite('example.invalid')).toBeNull();
    expect(findPtdSite('')).toBeNull();
  });

  it('资源大类转成 pocket-evo 标签', () => {
    const site = findPtdSite('hdsky.me');
    expect(site).not.toBeNull();
    const tags = ptdSiteTags(site!);
    expect(tags).toContain('MOVIE');
    expect(tags).toContain('TV');
    expect(tags).toContain('DOCUMENTARY');
    // 顺序遵循 SITE_TAGS
    expect(tags).toEqual(SITE_TAGS.filter((tag) => tags.includes(tag)));
  });

  it('没有对应标签的大类不会产出标签', () => {
    const fake = { ...findPtdSite('hdsky.me')!, buckets: ['学习', '其他'] };
    expect(ptdSiteTags(fake)).toEqual([]);
  });

  it('架构提示与 pocket-evo 架构对应', () => {
    expect(ptdArchitectureHint(findPtdSite('pt.sjtu.edu.cn')!)).toBe('nexusphp');
    expect(ptdArchitectureHint({ ...findPtdSite('pt.sjtu.edu.cn')!, schema: '' })).toBeNull();
  });

  it('站内分类链接用站点声明的参数与路径', () => {
    const links = ptdCategoryLinks(findPtdSite('pt.sjtu.edu.cn')!, 'https://pt.sjtu.edu.cn/torrents.php?tab=all');
    expect(links.length).toBeGreaterThan(5);
    expect(links[0]?.url).toMatch(/^https:\/\/pt\.sjtu\.edu\.cn\/torrents\.php\?cat=/);
    expect(links.some((link) => link.url.includes('cat=401'))).toBe(true);
  });

  it('来源非法时不给链接', () => {
    expect(ptdCategoryLinks(findPtdSite('pt.sjtu.edu.cn')!, 'not-a-url')).toEqual([]);
  });

  it('收录无分类维度的有效站点（如 BroadcastTheNet）', () => {
    const btn = findPtdSite('broadcasthe.net');
    expect(btn).not.toBeNull();
    expect(btn?.name).toBe('BroadcastTheNet');
    expect(btn?.dead).toBe(false);
    expect(ptdArchitectureHint(btn!)).toBe('gazelle');
    expect(ptdSiteTags(btn!)).toContain('TV'); // 大类「剧集」→ TV
  });

  it('站点目录覆盖 PT-depiler 全集（≥400，含 dead 标记）', () => {
    expect(PTD_SITE_RECORDS.length).toBeGreaterThanOrEqual(400);
    // 每个条目都至少有域名或 id，供探测/导入使用
    expect(PTD_SITE_RECORDS.every((r) => r.hosts.length > 0 || r.id)).toBe(true);
  });

  it('合并标签取并集且去重排序', () => {
    const merged = mergeSiteTags(['MOVIE', 'TV'], ['TV', 'GAME'] as never, ['MOVIE']);
    expect(merged).toEqual(['MOVIE', 'TV', 'GAME']);
    expect(mergeSiteTags([], [])).toEqual([]);
  });
});

describe('isPtdSiteHost（限定「读取站点」的标签页范围）', () => {
  it('命中已知 PT 站（大小写 / www / 子域都算）', () => {
    expect(isPtdSiteHost('pt.sjtu.edu.cn')).toBe(true);
    expect(isPtdSiteHost('PT.SJTU.EDU.CN')).toBe(true);
    expect(isPtdSiteHost('www.pt.sjtu.edu.cn')).toBe(true);
    expect(isPtdSiteHost('tracker.pt.sjtu.edu.cn')).toBe(true);
  });

  it('拒绝非目录站点与伪装域名', () => {
    expect(isPtdSiteHost('example.com')).toBe(false);
    expect(isPtdSiteHost('notsjtu.edu.cn')).toBe(false);
    expect(isPtdSiteHost('pt.sjtu.edu.cn.evil.com')).toBe(false);
    expect(isPtdSiteHost('')).toBe(false);
  });
});
