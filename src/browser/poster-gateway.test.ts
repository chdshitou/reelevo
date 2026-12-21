import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchPosterSrc } from './poster-gateway';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const URL_A = 'https://img9.doubanio.com/view/photo/l_ratio_poster/public/p1.jpg';
const URL_B = 'https://img2.doubanio.com/view/photo/s_ratio_poster/public/p2.jpg';
const URL_C = 'https://img9.doubanio.com/view/photo/l_ratio_poster/public/p3.jpg';

function stubPageFetch(impl: (url: string, init?: RequestInit) => Promise<Response> | Response): void {
  vi.stubGlobal('fetch', vi.fn(impl as typeof fetch));
  vi.stubGlobal('URL', Object.assign(Object.create(URL), URL, { createObjectURL: vi.fn(() => 'blob:pocket-evo/1') }));
}

function stubBackground(response: unknown): ReturnType<typeof vi.fn> {
  const send = vi.fn(async () => response);
  vi.stubGlobal('chrome', { runtime: { sendMessage: send } });
  return send;
}

function imageResponse(ok = true): Response {
  return { ok, blob: async () => ({ type: 'image/jpeg', size: 100 }) } as unknown as Response;
}

describe('海报网关', () => {
  it('页面 fetch 成功时返回 object URL，并带上 referrer', async () => {
    stubPageFetch(async () => imageResponse());
    await expect(fetchPosterSrc(URL_A)).resolves.toBe('blob:pocket-evo/1');
    expect(fetch).toHaveBeenCalledWith(URL_A, expect.objectContaining({ referrer: 'https://movie.douban.com/' }));
  });

  it('页面 fetch 失败时回退 background 代理', async () => {
    stubPageFetch(async () => { throw new Error('cors'); });
    const send = stubBackground({ ok: true, dataUrl: 'data:image/jpeg;base64,AAAA' });
    await expect(fetchPosterSrc(URL_B)).resolves.toBe('data:image/jpeg;base64,AAAA');
    expect(send).toHaveBeenCalledWith({ type: 'pocket-evo-poster', url: URL_B });
  });

  it('页面返回非图片内容时也回退 background 代理', async () => {
    stubPageFetch(async () => ({ ok: true, blob: async () => ({ type: 'text/html' }) }) as unknown as Response);
    stubBackground({ ok: true, dataUrl: 'data:image/png;base64,BBBB' });
    await expect(fetchPosterSrc(URL_C)).resolves.toBe('data:image/png;base64,BBBB');
  });

  it('两条路都失败返回 null', async () => {
    stubPageFetch(async () => imageResponse(false));
    stubBackground({ ok: false, error: 'HTTP 418' });
    await expect(fetchPosterSrc('https://img9.doubanio.com/x.jpg')).resolves.toBeNull();
  });

  it('同一地址只取一次（会话内缓存）', async () => {
    stubPageFetch(async () => imageResponse());
    await fetchPosterSrc('https://img9.doubanio.com/cached.jpg');
    await fetchPosterSrc('https://img9.doubanio.com/cached.jpg');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('非 http(s) 地址直接拒绝，不发任何请求', async () => {
    stubPageFetch(async () => imageResponse());
    const send = stubBackground({ ok: true, dataUrl: 'data:image/png;base64,CCCC' });
    await expect(fetchPosterSrc('javascript:alert(1)')).resolves.toBeNull();
    await expect(fetchPosterSrc('')).resolves.toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});
