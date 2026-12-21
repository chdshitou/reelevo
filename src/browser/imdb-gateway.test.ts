import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { imdbLookup, loadOmdbKey, saveOmdbKey } from './imdb-gateway';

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

const okEntry = {
  Response: 'True', Title: 'Dune', Year: '2021', imdbID: 'tt1160419',
  imdbRating: '8.0', imdbVotes: '800,000', Type: 'movie',
};

afterEach(() => vi.unstubAllGlobals());

describe('loadOmdbKey / saveOmdbKey', () => {
  it('保存后读回，去空白', async () => {
    stubChrome(() => ({}));
    await saveOmdbKey('  abc123 ');
    await expect(loadOmdbKey()).resolves.toBe('abc123');
  });

  it('未配置时读为空串', async () => {
    stubChrome(() => ({}));
    await expect(loadOmdbKey()).resolves.toBe('');
  });
});

describe('imdbLookup', () => {
  it('按片名 + 年份 + 类型检索并归一结果', async () => {
    const { sent } = stubChrome(() => ({ ok: true, payload: okEntry }));
    const info = await imdbLookup({ title: 'Dune', year: 2021, mediaType: 'movie' });
    expect(info).toMatchObject({ imdbId: 'tt1160419', rating: '8.0', votes: '800,000' });
    // 未配置个人 Key 时用内置共享 Key 兜底；消息体带上片名 / 年份 / OMDb 类型
    expect(sent[0]!).toMatchObject({ type: 'pocket-evo-imdb', key: 'thewdb', title: 'Dune', year: '2021', mediaType: 'movie' });
  });

  it('有 IMDb 编号时按编号直查', async () => {
    const { sent } = stubChrome(() => ({ ok: true, payload: okEntry }));
    await imdbLookup({ imdbId: 'TT1160419', title: 'Dune', year: 2021 });
    expect(sent[0]!).toMatchObject({ imdbId: 'tt1160419', key: 'thewdb' });
    expect(sent[0]!.title).toBeUndefined();
  });

  it('剧集按 series 类型检索', async () => {
    const { sent } = stubChrome(() => ({ ok: true, payload: { ...okEntry, Title: 'The Witcher', imdbID: 'tt5180504', Type: 'series', Year: '2019–2022' } }));
    const info = await imdbLookup({ title: 'The Witcher', year: 2019, mediaType: 'tv' });
    expect(info?.year).toBe('2019');
    expect(sent[0]!.mediaType).toBe('series');
  });

  it('匹配不符（年份冲突）返回 null 且写负缓存，不重复请求', async () => {
    const { sent } = stubChrome(() => ({ ok: true, payload: okEntry }));
    await expect(imdbLookup({ title: 'Dune', year: 1984 })).resolves.toBeNull();
    await expect(imdbLookup({ title: 'Dune', year: 1984 })).resolves.toBeNull();
    expect(sent).toHaveLength(1);
  });

  it('查无此片（Response:False）返回 null', async () => {
    stubChrome(() => ({ ok: true, payload: { Response: 'False', Error: 'Movie not found!' } }));
    await expect(imdbLookup({ title: '不存在的片子', mediaType: 'movie' })).resolves.toBeNull();
  });

  it('请求失败返回 null（不抛出）', async () => {
    stubChrome(() => ({ ok: false, error: 'HTTP 401' }));
    await expect(imdbLookup({ title: 'Dune' })).resolves.toBeNull();
  });

  it('命中缓存后不再发请求', async () => {
    const { sent } = stubChrome(() => ({ ok: true, payload: okEntry }));
    await imdbLookup({ title: 'Dune', year: 2021, mediaType: 'movie' });
    await imdbLookup({ title: 'Dune', year: 2021, mediaType: 'movie' });
    expect(sent).toHaveLength(1);
  });

  it('无片名且无编号时直接返回 null，不发请求', async () => {
    const { sent } = stubChrome(() => ({ ok: true, payload: okEntry }));
    await expect(imdbLookup({ title: '   ' })).resolves.toBeNull();
    expect(sent).toHaveLength(0);
  });

  it('使用用户配置的个人 Key', async () => {
    const { sent } = stubChrome(() => ({ ok: true, payload: okEntry }));
    await saveOmdbKey('my-key');
    await imdbLookup({ title: 'Dune', year: 2021, mediaType: 'movie' });
    expect(sent[0]!.key).toBe('my-key');
  });
});
