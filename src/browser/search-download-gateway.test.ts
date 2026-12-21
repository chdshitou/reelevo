import { afterEach, describe, expect, it, vi } from 'vitest';
import { grabSearchTorrent } from './search-download-gateway';
import type { StoredSite } from '../domain/site-store';
import type { HttpExecutor } from '../domain/downloaders';

const site = { id: 'one', address: 'https://pt.example', cookie: 'session=test', userAgent: 'test-agent' } as StoredSite;
const hit = { siteId: 'one', siteName: 'PT', title: 'Test', link: 'https://pt.example/details.php?id=1' };
const torrent = 'd4:infod6:lengthi0e4:name4:testee';
const http = vi.fn<HttpExecutor>(async () => ({ ok: true, status: 200, text: '<a href="download.php?id=1">DL</a>', getHeader: () => null }));

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('搜索结果种子抓取', () => {
  const mt = { ...site, address: 'https://kp.m-team.cc', token: 'test-key' };
  const mtHit = { ...hit, link: 'https://kp.m-team.cc/detail/123' };
  const mtResponse = (data = 'https://api.m-team.cc/api/rss/dl?token=test') => ({ ok: true, status: 200, text: JSON.stringify({ code: '0', message: 'SUCCESS', data }), getHeader: () => null });

  it.each(['cc', 'io'])('MT %s 通过 API 生成精确种子链接，不读取 SPA 详情，不转发 Key/Cookie 到下载请求', async (suffix) => {
    const request = vi.fn<HttpExecutor>(async () => mtResponse(`https://api.m-team.${suffix}/api/rss/dl?token=test`));
    const fetcher = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode(torrent).buffer }));
    vi.stubGlobal('fetch', fetcher);
    await grabSearchTorrent({ ...mt, address: `https://kp.m-team.${suffix}` }, { ...mtHit, link: `https://kp.m-team.${suffix}/detail/123` }, request, 15);
    expect(request).toHaveBeenCalledTimes(1);
    const [url, init] = request.mock.calls[0]!;
    expect(url).toBe(`https://api.m-team.${suffix}/api/torrent/genDlToken`);
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ 'x-api-key': 'test-key', Origin: `https://kp.m-team.${suffix}` });
    expect(new Headers(init.headers).has('Cookie')).toBe(false);
    const boundary = new Headers(init.headers).get('Content-Type')!.split('boundary=')[1];
    expect(init.body).toBe(`--${boundary}\r\nContent-Disposition: form-data; name="id"\r\n\r\n123\r\n--${boundary}--\r\n`);
    expect(fetcher).toHaveBeenCalledWith(`https://api.m-team.${suffix}/api/rss/dl?token=test`, expect.objectContaining({ credentials: 'omit', redirect: 'manual' }));
  });
  it('MT Safari 下载不附带 API Key 或站点 Cookie', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Version/18.0 Safari/605.1.15' });
    const send = vi.fn(async () => ({ ok: true, base64: btoa(torrent), status: 200 }));
    vi.stubGlobal('chrome', { runtime: { sendNativeMessage: send } });
    await grabSearchTorrent(mt, mtHit, async () => mtResponse(), 15);
    expect(send).toHaveBeenCalledWith('local.pocketevo.safari', expect.objectContaining({ action: 'fetch-torrent', headers: { Referer: mtHit.link, 'User-Agent': 'test-agent' } }), expect.any(Function));
  });
  it('MT Safari 支持 API 到下载域的 302，第二跳也不发送 Cookie/API Key', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Version/18.0 Safari/605.1.15' });
    const send = vi.fn().mockResolvedValueOnce({ ok: false, status: 302, redirectUrl: 'https://fr1.halomt.com/?ticket=test' })
      .mockResolvedValueOnce({ ok: true, status: 200, base64: btoa(torrent) });
    vi.stubGlobal('chrome', { runtime: { sendNativeMessage: send } });
    const output = await grabSearchTorrent(mt, mtHit, async () => mtResponse(), 15);
    expect(atob(output.base64)).toBe(torrent);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]?.[1]).toMatchObject({ url: 'https://fr1.halomt.com/?ticket=test', headers: { Referer: mtHit.link, 'User-Agent': 'test-agent' } });
    for (const call of send.mock.calls) {
      expect(Object.keys(call[1].headers)).toEqual(['Referer', 'User-Agent']);
      expect(call[1].timeout).toBeLessThanOrEqual(15);
    }
  });
  it.each(['https://halomt.com.evil.test/file', 'http://fr1.halomt.com/file', 'https://fr1.halomt.com:8443/file', 'https://user:secret@fr1.halomt.com/file'])('MT 拒绝恶意下载跳转 %s', async (url) => {
    vi.stubGlobal('navigator', { userAgent: 'Version/18.0 Safari/605.1.15' });
    const send = vi.fn(async () => ({ ok: false, status: 302, redirectUrl: url }));
    vi.stubGlobal('chrome', { runtime: { sendNativeMessage: send } });
    await expect(grabSearchTorrent(mt, mtHit, async () => mtResponse(), 15)).rejects.toThrow('非可信');
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('下载跳转循环有次数上限，普通站点不放行跨域跳转', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Version/18.0 Safari/605.1.15' });
    const send = vi.fn(async () => ({ ok: false, status: 302, redirectUrl: 'https://fr1.halomt.com/' }));
    vi.stubGlobal('chrome', { runtime: { sendNativeMessage: send } });
    await expect(grabSearchTorrent(mt, mtHit, async () => mtResponse(), 15)).rejects.toThrow('次数过多');
    expect(send).toHaveBeenCalledTimes(4);
    send.mockClear();
    await expect(grabSearchTorrent(site, { ...hit, downloadUrl: 'https://pt.example/download.php?id=1' }, http, 15)).rejects.toThrow('非可信');
    expect(send).toHaveBeenCalledTimes(1);
  });
  it.each(['https://evil.example/file', 'https://api.m-team.cc.evil.example/file', 'http://api.m-team.cc/file', 'https://user:secret@api.m-team.cc/file'])('拒绝 MT 返回不可信地址 %s', async (url) => {
    await expect(grabSearchTorrent(mt, mtHit, async () => mtResponse(url), 15)).rejects.toThrow('非可信');
  });
  it('MT 缺少 API Key、业务拒绝或登录 HTML 均不继续下载', async () => {
    const request = vi.fn<HttpExecutor>(async () => mtResponse());
    await expect(grabSearchTorrent({ ...mt, token: null }, mtHit, request, 15)).rejects.toThrow('API Key');
    expect(request).not.toHaveBeenCalled();
    await expect(grabSearchTorrent(mt, mtHit, async () => ({ ...mtResponse(), text: '{"code":"401","message":"DENIED"}' }), 15)).rejects.toThrow('未成功生成');
    await expect(grabSearchTorrent(mt, mtHit, async () => ({ ...mtResponse(), text: '<html>login</html>' }), 15)).rejects.toThrow('未返回 JSON');
  });
  it('Chrome 使用详情里的精确下载链接，携带浏览器会话并校验种子', async () => {
    const fetcher = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode(torrent).buffer }));
    vi.stubGlobal('fetch', fetcher);
    const result = await grabSearchTorrent(site, hit, http, 15);
    expect(atob(result.base64)).toBe(torrent);
    expect(fetcher).toHaveBeenCalledWith('https://pt.example/download.php?id=1', expect.objectContaining({ credentials: 'include', redirect: 'error' }));
    expect(http).toHaveBeenCalledWith(hit.link, expect.objectContaining({ headers: expect.objectContaining({ Cookie: 'session=test' }) }));
  });
  it('Safari 通过原生通道发送站点凭据，二进制不经过文本解码', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Version/18.0 Safari/605.1.15' });
    const send = vi.fn(async () => ({ ok: true, base64: btoa(torrent), status: 200 }));
    vi.stubGlobal('chrome', { runtime: { sendNativeMessage: send } });
    await grabSearchTorrent(site, { ...hit, downloadUrl: 'https://pt.example/download.php?id=1' }, http, 15);
    expect(http).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith('local.pocketevo.safari', expect.objectContaining({ action: 'fetch-torrent', timeout: 15, headers: { Cookie: 'session=test', 'User-Agent': 'test-agent', Referer: hit.link } }), expect.any(Function));
  });
  it('阻止跨站点发送凭据', async () => {
    await expect(grabSearchTorrent(site, { ...hit, link: 'https://other.example/details.php?id=1' }, http, 15)).rejects.toThrow('不同源');
    await expect(grabSearchTorrent(site, { ...hit, downloadUrl: 'https://other.example/download.php?id=1' }, http, 15)).rejects.toThrow('不同源');
    expect(http).not.toHaveBeenCalled();
  });
  it('HTTP 成功但响应为登录 HTML 时拒绝推送', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode('<html>login</html>').buffer })));
    await expect(grabSearchTorrent(site, hit, http, 15)).rejects.toThrow('不是有效种子');
  });
});
