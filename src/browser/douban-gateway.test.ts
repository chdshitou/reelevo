import { afterEach, describe, expect, it, vi } from 'vitest';
import { doubanLookup } from './douban-gateway';

/** 最小 chrome mock：storage.local 全量读写 + runtime.sendMessage 按 path 派发豆瓣响应 */
function stubChrome(handler: (message: Record<string, string>) => unknown): { paths: string[] } {
  const store: Record<string, unknown> = {};
  const paths: string[] = [];
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: async (key: string) => ({ [key]: store[key] }),
        set: async (values: Record<string, unknown>) => Object.assign(store, values),
      },
    },
    runtime: {
      sendMessage: async (message: Record<string, string>) => {
        if (message.kind === 'api' && message.path) paths.push(message.path);
        return handler(message);
      },
    },
  });
  return { paths };
}

afterEach(() => vi.unstubAllGlobals());

// /imdb/ 旧格式：id 是 URL，没有 casts，演员在 attrs.cast（纯字符串、无头像）
const imdbEntry = {
  id: 'https://api.douban.com/movie/35190085',
  title: 'Super Troopers 3',
  image: 'https://img3.doubanio.com/view/photo/s_ratio_poster/public/p2931804518.jpg',
  attrs: { year: ['2026'], cast: ['凯文·赫夫南 Kevin Heffernan'] },
};
// /subject/ 富数据：casts 带头像——演员行真正需要的照片来自这里
const subjectEntry = {
  id: '35190085',
  title: '超级骑警3',
  original_title: 'Super Troopers 3',
  year: '2026',
  genres: ['剧情', '喜剧'],
  images: { large: 'https://img9.doubanio.com/view/photo/l_ratio_poster/public/p2931804518.jpg' },
  casts: [
    { name: '凯文·赫夫南', avatars: { large: 'https://img9.doubanio.com/view/celebrity/m/public/p24130.jpg' } },
    { name: '布莱恩·考克斯', avatars: { large: 'https://img9.doubanio.com/view/celebrity/m/public/p24131.jpg' } },
  ],
};

describe('doubanLookup 路由到 /subject/ 取演员', () => {
  it('有 IMDb 编号：先 /imdb/ 换 subject id，再 /subject/ 补到头像演员', async () => {
    const { paths } = stubChrome((message) => {
      if (message.path === '/imdb/tt8820258') return { ok: true, entry: imdbEntry };
      if (message.path === '/subject/35190085') return { ok: true, entry: subjectEntry };
      return { ok: false, error: 'unexpected ' + message.path };
    });
    const info = await doubanLookup({ imdbId: 'tt8820258', title: 'Super Troopers 3', year: '2026' });
    // 两个接口都走到：/imdb/ 换 id，/subject/ 取富数据
    expect(paths).toEqual(['/imdb/tt8820258', '/subject/35190085']);
    // 演员来自 /subject/（带头像），中文片名也以 /subject/ 为准
    expect(info?.title).toBe('超级骑警3');
    expect(info?.casts).toEqual([
      { name: '凯文·赫夫南', avatar: 'https://img9.doubanio.com/view/celebrity/m/public/p24130.jpg' },
      { name: '布莱恩·考克斯', avatar: 'https://img9.doubanio.com/view/celebrity/m/public/p24131.jpg' },
    ]);
  });

  it('无 IMDb 编号：按片名 suggest 拿 id 后同样取 /subject/ 富数据', async () => {
    const { paths } = stubChrome((message) => {
      if (message.kind === 'suggest') return { ok: true, results: [{ id: '35190085', sub_title: '超级骑警3', year: '2026' }] };
      if (message.path === '/subject/35190085') return { ok: true, entry: subjectEntry };
      return { ok: false, error: 'unexpected' };
    });
    const info = await doubanLookup({ title: 'Super Troopers 3', year: '2026' });
    expect(paths).toEqual(['/subject/35190085']);
    expect(info?.casts?.length).toBe(2);
    expect(info?.casts?.[0]?.avatar).toContain('doubanio.com/view/celebrity');
  });

  it('/subject/ 失败时回退 /imdb/ 基础信息（仍拆出演员名，只是没头像）', async () => {
    stubChrome((message) => {
      if (message.path === '/imdb/tt8820258') return { ok: true, entry: imdbEntry };
      return { ok: false, error: 'subject down' };
    });
    const info = await doubanLookup({ imdbId: 'tt8820258', title: 'Super Troopers 3', year: '2026' });
    expect(info?.title).toBe('Super Troopers 3');
    expect(info?.year).toBe('2026');
    expect(info?.casts).toEqual([{ name: '凯文·赫夫南', nameEn: 'Kevin Heffernan' }]);
  });
});

describe('豆瓣分季与评分人数', () => {
 it('已知季号时按季检索，避免 IMDb 整剧编号映射到第一季', async () => {
  const requests: Record<string, string>[] = [];
  const { paths } = stubChrome(message => {
   requests.push(message);
   if (message.kind === 'suggest') return { ok: true, results: [{ id: '22222', sub_title: '人生切割术 第二季', title: 'Severance Season 2', year: '2025' }, { id: '11111', sub_title: '人生切割术', year: '2022' }] };
   if (message.path === '/subject/22222') return { ok: true, entry: { id: '22222', title: '人生切割术 第二季', year: '2025', rating: { average: 9 }, ratings_count: 45678 } };
   return { ok: false };
  });
  const info = await doubanLookup({ title: 'Severance', imdbId: 'tt11280740', season: 2, year: '2025' });
  expect(requests.find(message => message.kind === 'suggest')?.q).toBe('Severance Season 2');
  expect(paths).toEqual(['/subject/22222']);
  expect(info).toMatchObject({ title: '人生切割术 第二季', votes: '45,678' });
 });
 it('搜不到对应季时不回退到其它季评分', async () => {
  stubChrome(message => message.kind === 'suggest' ? { ok: true, results: [{ id: '11111', sub_title: '人生切割术', year: '2022' }] } : { ok: false });
  expect(await doubanLookup({ title: 'Severance', season: 2 })).toBeNull();
 });
});

describe('Severance 第一季实测响应回归', () => {
 it('Season 1 返回空时回退基础剧名，并从详情取评分及人数', async () => {
  const queries: string[] = [];
  const { paths } = stubChrome(message => {
   if (message.kind === 'suggest') {
    queries.push(message.q!);
    return { ok: true, results: message.q === 'Severance' ? [{ id: '34885342', title: '人生切割术 第一季', sub_title: 'Severance', year: '2022' }] : [] };
   }
   if (message.path === '/subject/34885342') return { ok: true, entry: { id: '34885342', title: '人生切割术 第一季', rating: { average: 9.0 }, ratings_count: 187626 } };
   return { ok: false };
  });
  const info = await doubanLookup({ title: 'Severance', season: 1 });
  expect(queries).toEqual(['Severance Season 1', 'Severance']);
  expect(paths).toEqual(['/subject/34885342']);
  expect(info).toMatchObject({ doubanId: '34885342', rating: '9', votes: '187,626' });
 });
 it('基础剧名只返回第一季时，不能给第二季使用其评分', async () => {
  const { paths } = stubChrome(message => message.kind === 'suggest' ? { ok: true, results: [{ id: '34885342', title: '人生切割术 第一季', sub_title: 'Severance', year: '2022' }] } : { ok: false });
  expect(await doubanLookup({ title: 'Severance', season: 2 })).toBeNull();
  expect(paths).toEqual([]);
 });
 it('空结果缓存五分钟后可重试，成功评分继续长缓存', async () => {
  let calls = 0;
  const clock = vi.spyOn(Date, 'now');
  let now = new Date().getTime() + 100000;
  clock.mockImplementation(() => now);
  stubChrome(() => { calls++; return { ok: true, entry: calls === 1 ? {} : { id: '34885342', title: '人生切割术 第一季', rating: { average: 9.0 } } }; });
  try {
   expect(await doubanLookup({ title: 'Severance', doubanId: '34885342' })).toBeNull();
   now += 1000;
   expect(await doubanLookup({ title: 'Severance', doubanId: '34885342' })).toBeNull();
   expect(calls).toBe(1);
   now += 6 * 60 * 1000;
   expect((await doubanLookup({ title: 'Severance', doubanId: '34885342' }))?.rating).toBe('9');
   now += 10 * 60 * 1000;
   expect((await doubanLookup({ title: 'Severance', doubanId: '34885342' }))?.rating).toBe('9');
   expect(calls).toBe(2);
  } finally { clock.mockRestore(); }
 });
});
