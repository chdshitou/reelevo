import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractPtpPageData, hasPtpPageData } from './gazelle-pagedata';
import { parseSearchResults } from './site-query';
import type { StoredSite } from './site-store';

const ptpPage = readFileSync('test/fixtures/search-gazelle-pdp-pagedata.html', 'utf8');

function site(address = 'https://passthepopcorn.me'): StoredSite {
  return {
    id: 'g1', name: 'PassThePopcorn', address, architecture: 'gazelle',
    cookie: 'session=abc', passkey: null, webToken: null, webDeviceId: null, webVisitorId: null, token: null,
    userAgent: null, tags: [], downloadTags: null, pages: [], enabled: true, createdAt: 1,
    meta: { aka: [], schema: 'Gazelle', buckets: [], dead: false, hosts: ['passthepopcorn.me'] },
  } as StoredSite;
}

describe('PTP PageData 搜索结果解析', () => {
  it('真实浏览页：内嵌 JSON 全部解析成 hit', () => {
    const hits = parseSearchResults(site(), ptpPage);
    expect(hits.length).toBe(16);
    expect(hits[0]).toMatchObject({
      title: 'Party.Girl.1995.BluRay.480p.AAC.x264',
      size: '2.05 GiB',
      seeders: '6',
      leechers: '0',
      resolution: '480P',
      source: 'BLURAY',
      link: 'https://passthepopcorn.me/torrents.php?id=24325&torrentid=1133610',
      posterUrl: 'https://passthepopcorn.me/p/Pavob4WK4MA.jpg',
      imdbId: '0114095',
      imdbRating: '6.5',
      year: '1995',
    });
    // 画质描述原文作为副标题
    expect(hits[0]!.subtitleText).toBe('x264 / MKV / Blu-ray / 480p / 4K Restoration / With Commentary');
  });

  it('每条 hit 都带体积/做种/下载/海报/IMDb，不出残缺结果', () => {
    for (const hit of parseSearchResults(site(), ptpPage)) {
      expect(hit.size, hit.title).toBeTruthy();
      expect(hit.seeders, hit.title).toBeTruthy();
      expect(hit.leechers, hit.title).toBeTruthy();
      expect(hit.posterUrl, hit.title).toBeTruthy();
      expect(hit.imdbId, hit.title).toBeTruthy();
    }
  });

  it('同组多个种子各出一条，不折叠成组行', () => {
    const hits = parseSearchResults(site(), ptpPage);
    const ids = hits.map((hit) => hit.link.match(/torrentid=(\d+)/)?.[1]);
    expect(new Set(ids).size).toBe(hits.length);
    expect(ids).toContain('1133610');
    expect(ids).toContain('1132718');
  });

  it('发布名优先用链接 title，画质描述进副标题', () => {
    const data = extractPtpPageData(ptpPage);
    expect(data?.movies[0]?.title).toBe('Party Girl');
    expect(data?.movies[0]?.torrents[0]?.releaseName).toBe('Party.Girl.1995.BluRay.480p.AAC.x264');
    expect(data?.movies[0]?.torrents[0]?.quality).toBe('x264 / MKV / Blu-ray / 480p / 4K Restoration / With Commentary');
  });

  it('空结果（Movies 为空）返回 null，交给通用解析走零结果', () => {
    const empty = ptpPage.replace(/var PageData = \{[\s\S]*?\};/, 'var PageData = {"Movies":[],"AuthKey":"a","TorrentPass":"b"};');
    expect(extractPtpPageData(empty)).toBeNull();
    expect(parseSearchResults(site(), empty)).toEqual([]);
  });

  it('非 PTP 页面不会误判', () => {
    const plain = '<html><body><table><tr><td><a href="torrents.php?id=1">A</a></td><td>1 GB</td><td>1</td><td>0</td></tr></table></body></html>';
    expect(hasPtpPageData(plain)).toBe(false);
    expect(extractPtpPageData(plain)).toBeNull();
  });

  it('grouping=0 的平铺种子结构同样兼容', () => {
    const flat = `<html><body><script>var PageData = {"Movies":[
      {"GroupId":"99","Title":"Flat","Year":"2026","Cover":"https://x/c.jpg","ImdbId":"1234567",
       "GroupingQualities":[
         {"TorrentId":1,"Title":"<a href=\\"torrents.php?id=99&amp;torrentid=1\\" title='Flat.2026.1080p'>1080p / WEB</a>","Size":"1.00 GB","Seeders":"3","Leechers":"1"},
         {"TorrentId":2,"Title":"<a href=\\"torrents.php?id=99&amp;torrentid=2\\" title='Flat.2026.2160p'>2160p / WEB</a>","Size":"2.00 GB","Seeders":"5","Leechers":"2"}
       ]}]};</script></body></html>`;
    const hits = parseSearchResults(site(), flat);
    expect(hits.map((hit) => hit.title)).toEqual(['Flat.2026.1080p', 'Flat.2026.2160p']);
    expect(hits.map((hit) => hit.size)).toEqual(['1.00 GB', '2.00 GB']);
  });
});
