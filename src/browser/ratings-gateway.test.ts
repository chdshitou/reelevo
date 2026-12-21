import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchExternalRatings } from './ratings-gateway';

/** 最小 chrome mock：storage.local 全量读写 + runtime.sendMessage 按用例派发 */
function stubChrome(handler: (message: Record<string, string>) => unknown): { sent: Array<Record<string, string>> } {
  const store: Record<string, unknown> = {};
  const sent: Array<Record<string, string>> = [];
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: async (key: string) => ({ [key]: store[key] }),
        set: async (values: Record<string, unknown>) => Object.assign(store, values),
      },
    },
    runtime: {
      sendMessage: async (message: Record<string, string>) => {
        sent.push(message);
        return handler(message);
      },
    },
  });
  return { sent };
}

const rtHtml = `<html><head><title>Dune: Part Two | Rotten Tomatoes</title></head><body><script>{"criticsScore":{"scorePercent":"92%"},"audienceScore":{"scorePercent":"95%"}}</script></body></html>`;
const mtcHtml = `<html><head><title>Dune: Part Two Reviews - Metacritic</title></head><body><span title="Metascore 79 out of 100">79</span><span title="User score 8.4 out of 10">8.4</span></body></html>`;
const lbxHtml = `<html><head><title>&lrm;Dune: Part Two (2024) directed by Denis Villeneuve &bull; Letterboxd</title></head><body><script>{"aggregateRating":{"ratingValue":4.37}}</script></body></html>`;

/** 按 URL 派发三家页面；pages 缺省的源返回 404 */
function routePages(pages: Record<string, string>, missing: 'notfound' | 'reject' = 'notfound') {
  return (message: Record<string, string>) => {
    const url = String(message.url ?? '');
    if (pages[url] != null) return { ok: true, status: 200, url, html: pages[url] };
    return missing === 'reject'
      ? Promise.reject(new Error('network down'))
      : { ok: false, status: 404, url, html: '' };
  };
}

const dune = { title: 'Dune: Part Two', year: 2024, mediaType: 'movie' as const };

afterEach(() => vi.unstubAllGlobals());

describe('fetchExternalRatings', () => {
  it('三家并行抓取并组装 ExternalRatings', async () => {
    const { sent } = stubChrome(routePages({
      'https://www.rottentomatoes.com/m/dune_part_two': rtHtml,
      'https://www.metacritic.com/movie/dune-part-two/': mtcHtml,
      'https://letterboxd.com/film/dune-part-two/': lbxHtml,
    }));
    const ratings = await fetchExternalRatings(dune);
    expect(ratings).toEqual({
      rt: { critics: 92, audience: 95, url: 'https://www.rottentomatoes.com/m/dune_part_two' },
      mtc: { critic: 79, user: 8.4, url: 'https://www.metacritic.com/movie/dune-part-two/' },
      lbx: { rating: 4.37, url: 'https://letterboxd.com/film/dune-part-two/' },
    });
    // 三家各发一次页面代理请求
    expect(sent).toHaveLength(3);
    expect(sent.every((message) => message.type === 'pocket-evo-page')).toBe(true);
    expect(sent.map((message) => message.url)).toEqual([
      'https://www.rottentomatoes.com/m/dune_part_two',
      'https://www.metacritic.com/movie/dune-part-two/',
      'https://letterboxd.com/film/dune-part-two/',
    ]);
  });

  it('剧集走 /tv/ 路径且跳过 Letterboxd（LBX 无剧集条目）', async () => {
    const { sent } = stubChrome(routePages({
      'https://www.rottentomatoes.com/tv/the_last_of_us': '<html><head><title>The Last of Us | Rotten Tomatoes</title></head><body>{"criticsScore":{"scorePercent":"96%"}}</body></html>',
      'https://www.metacritic.com/tv/the-last-of-us/': '<html><head><title>The Last of Us Reviews - Metacritic</title></head><body><span title="Metascore 84 out of 100">84</span></body></html>',
    }));
    const ratings = await fetchExternalRatings({ title: 'The Last of Us', year: 2023, mediaType: 'tv' });
    expect(ratings?.rt).toMatchObject({ critics: 96 });
    expect(ratings?.mtc).toMatchObject({ critic: 84 });
    expect(ratings?.lbx).toBeUndefined();
    expect(sent).toHaveLength(2);
    expect(sent.some((message) => String(message.url).includes('letterboxd'))).toBe(false);
  });

  it('Metacritic 无年份 slug 落 404 时换带年份候选', async () => {
    const { sent } = stubChrome(routePages({
      'https://www.metacritic.com/movie/dune-2021/': '<html><head><title>Dune Reviews - Metacritic</title></head><body><span title="Metascore 74 out of 100">74</span></body></html>',
    }));
    const ratings = await fetchExternalRatings({ title: 'Dune', year: 2021, mediaType: 'movie' });
    expect(ratings?.mtc).toEqual({ critic: 74, url: 'https://www.metacritic.com/movie/dune-2021/' });
    // 烂番茄 / LBX 也 all-miss，MTC 试了两个候选
    expect(sent.map((message) => message.url)).toContain('https://www.metacritic.com/movie/dune/');
    expect(sent.map((message) => message.url)).toContain('https://www.metacritic.com/movie/dune-2021/');
  });

  it('Letterboxd 无年份 slug 落到 1984 老片（年份不符）时换带年份候选', async () => {
    stubChrome(routePages({
      'https://letterboxd.com/film/dune/': '<html><head><title>&lrm;Dune (1984) directed by David Lynch &bull; Letterboxd</title></head><body>{"aggregateRating":{"ratingValue":3.5}}</body></html>',
      'https://letterboxd.com/film/dune-2021/': '<html><head><title>&lrm;Dune (2021) directed by Denis Villeneuve &bull; Letterboxd</title></head><body>{"aggregateRating":{"ratingValue":4.13}}</body></html>',
    }));
    const ratings = await fetchExternalRatings({ title: 'Dune', year: 2021, mediaType: 'movie' });
    expect(ratings?.lbx).toEqual({ rating: 4.13, url: 'https://letterboxd.com/film/dune-2021/' });
  });

  it('单家失败不影响其余两家（页面对不上只丢这一家）', async () => {
    const { sent } = stubChrome(routePages({
      'https://www.rottentomatoes.com/m/dune_part_two': rtHtml,
      'https://letterboxd.com/film/dune-part-two/': lbxHtml,
    }));
    const ratings = await fetchExternalRatings(dune);
    expect(ratings?.rt).toMatchObject({ critics: 92 });
    expect(ratings?.lbx).toMatchObject({ rating: 4.37 });
    expect(ratings?.mtc).toBeUndefined();
    expect(sent).toHaveLength(4); // RT + LBX 命中，MTC 两个候选都 404
  });

  it('三家全部未命中返回 null（不抛出）', async () => {
    stubChrome(routePages({}));
    await expect(fetchExternalRatings(dune)).resolves.toBeNull();
  });

  it('网络持续失败返回 null（不抛出），且按源缓存负结果', async () => {
    const { sent } = stubChrome((message) => {
      const url = String(message.url ?? '');
      // 烂番茄连接持续失败，其余两家 404
      return url.includes('rottentomatoes')
        ? Promise.reject(new Error('network down'))
        : { ok: false, status: 404, url, html: '' };
    });
    await expect(fetchExternalRatings(dune)).resolves.toBeNull();
    // 烂番茄重试一次（2 条），MTC / LBX 各两个候选 404（4 条）
    expect(sent).toHaveLength(6);
    await fetchExternalRatings(dune);
    expect(sent).toHaveLength(6); // 负结果已缓存，不再发请求
  });

  it('网络失败重试一次后成功', async () => {
    let attempts = 0;
    stubChrome((message) => {
      const url = String(message.url ?? '');
      if (url.includes('rottentomatoes')) {
        attempts += 1;
        return attempts === 1 ? Promise.reject(new Error('timeout')) : { ok: true, status: 200, url, html: rtHtml };
      }
      return { ok: false, status: 404, url, html: '' };
    });
    const ratings = await fetchExternalRatings(dune);
    expect(attempts).toBe(2);
    expect(ratings?.rt).toMatchObject({ critics: 92 });
  });

  it('命中缓存后不再发请求', async () => {
    const { sent } = stubChrome(routePages({
      'https://www.rottentomatoes.com/m/dune_part_two': rtHtml,
      'https://www.metacritic.com/movie/dune-part-two/': mtcHtml,
      'https://letterboxd.com/film/dune-part-two/': lbxHtml,
    }));
    await fetchExternalRatings(dune);
    await fetchExternalRatings(dune);
    expect(sent).toHaveLength(3);
  });

  it('无片名直接返回 null，不发请求', async () => {
    const { sent } = stubChrome(routePages({}));
    await expect(fetchExternalRatings({ title: '  ' })).resolves.toBeNull();
    expect(sent).toHaveLength(0);
  });

  it('片名大小写 / 空白不影响缓存键', async () => {
    const { sent } = stubChrome(routePages({
      'https://www.rottentomatoes.com/m/dune_part_two': rtHtml,
      'https://www.metacritic.com/movie/dune-part-two/': mtcHtml,
      'https://letterboxd.com/film/dune-part-two/': lbxHtml,
    }));
    await fetchExternalRatings(dune);
    await fetchExternalRatings({ ...dune, title: '  dune: part two  ' });
    expect(sent).toHaveLength(3);
  });
});
