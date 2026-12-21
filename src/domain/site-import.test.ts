import { describe, expect, it } from 'vitest';
import { candidateToSite, matchCandidates } from './site-import';
import type { StoredSite } from './site-store';

describe('matchCandidates', () => {
  it('从历史/收藏夹匹配 PT-depiler 目录中的站点并按域名去重', () => {
    const entries = [
      { url: 'https://pt.sjtu.edu.cn/torrents.php', title: '葡萄', visitCount: 30 },
      { url: 'https://pt.sjtu.edu.cn/details.php?id=1', visitCount: 5 },
      { url: 'https://www.hdsky.me/', title: '天空', visitCount: 10, fromBookmark: true },
      { url: 'https://google.com/search', visitCount: 999 },
    ];
    const candidates = matchCandidates(entries, []);
    const hosts = candidates.map((c) => c.host);
    expect(hosts).toContain('pt.sjtu.edu.cn');
    expect(hosts).toContain('hdsky.me');
    expect(hosts).not.toContain('google.com');
    const sjtu = candidates.find((c) => c.host === 'pt.sjtu.edu.cn')!;
    expect(sjtu.visitCount).toBe(35); // 30 + 5 合并
    expect(sjtu.name).toBe('葡萄');
    expect(sjtu.architecture).toBe('nexusphp');
  });

  it('收藏夹优先、按访问量排序', () => {
    const candidates = matchCandidates([
      { url: 'https://pt.sjtu.edu.cn/', visitCount: 100 },
      { url: 'https://hdsky.me/', visitCount: 5, fromBookmark: true },
    ], []);
    expect(candidates[0]?.host).toBe('hdsky.me'); // 收藏夹优先
  });

  it('标记已导入的站点', () => {
    const existing: StoredSite[] = [{
      id: 's', name: '葡萄', address: 'https://pt.sjtu.edu.cn', architecture: 'nexusphp', cookie: '', passkey: null,
      webToken: null, webDeviceId: null, webVisitorId: null, token: null, userAgent: null, tags: [], downloadTags: null,
      pages: [], enabled: true, createdAt: 1,
    }];
    const candidates = matchCandidates([{ url: 'https://pt.sjtu.edu.cn/' }], existing);
    expect(candidates[0]?.alreadyImported).toBe(true);
  });
});

describe('candidateToSite', () => {
  it('生成带档案元数据的站点条目，默认启用（关站除外）', () => {
    const candidates = matchCandidates([{ url: 'https://pt.sjtu.edu.cn/', visitCount: 1 }], []);
    const site = candidateToSite(candidates[0]!, 555);
    expect(site.address).toBe('https://pt.sjtu.edu.cn');
    expect(site.architecture).toBe('nexusphp');
    expect(site.meta?.schema).toBeTruthy();
    expect(site.enabled).toBe(true);
    expect(site.createdAt).toBe(555);
    expect(site.cookie).toBe('');
  });
});
