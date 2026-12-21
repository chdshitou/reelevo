import { afterEach, describe, expect, it, vi } from 'vitest';
import { nativeHttpExecutor } from '../browser/native-gateway';
import { fetchSiteStats, fetchUserInfo, searchSites } from './site-query';
import type { HttpExecutor, HttpResponse } from './downloaders';
import type { StoredSite } from './site-store';

const site: StoredSite = {
  id: 'mt', name: 'M-Team', address: 'https://tp.m-team.cc', architecture: 'mtorrent',
  cookie: '', passkey: null, token: 'test-api-key', webToken: 'test-web-token',
  webDeviceId: null, webVisitorId: null, userAgent: null, tags: [], downloadTags: null,
  pages: [], enabled: true, createdAt: 1,
};

function response(data: unknown, status = 200): HttpResponse {
  return { text: JSON.stringify(data), ok: status >= 200 && status < 300, status, getHeader: () => null };
}

const profile = {
  code: '0', message: 'SUCCESS', data: {
    id: '123', username: 'test-user', role: '2',
    memberCount: { uploaded: '2199023255552', downloaded: '1099511627776', bonus: '12' },
  },
};

function assertPtdRequest(target: StoredSite, url: string, init?: RequestInit): void {
  expect(new URL(url).origin).toBe(target.address.includes('m-team.io') ? 'https://api.m-team.io' : 'https://api.m-team.cc');
  expect(init?.method).toBe('POST');
  const headers = init?.headers as Record<string, string>;
  expect(headers).toMatchObject({ Origin: new URL(target.address).origin, 'x-api-key': target.token });
  expect(Object.keys(headers).filter(key => key.toLowerCase() === 'x-api-key')).toHaveLength(1);
  expect(headers.Authorization).toBeUndefined();
  expect(headers.apiKey).toBeUndefined();
}

afterEach(() => vi.unstubAllGlobals());

describe('M-Team PTD 请求协议（离线模拟）', () => {
  for (const address of ['https://tp.m-team.cc', 'https://kp.m-team.cc', 'https://zp.m-team.io']) {
    it(`${address}：统计用 POST + 前端 Origin，API Key 不依赖 Cookie`, async () => {
      const target = { ...site, address };
      const http = vi.fn<HttpExecutor>(async (url, init) => {
        assertPtdRequest(target, url, init);
        expect(init?.body).toBeUndefined();
        if (url.endsWith('/api/member/profile')) return response(profile);
        expect(url.endsWith('/api/tracker/myPeerStatistics')).toBe(true);
        return response({ code: '0', message: 'SUCCESS', data: { seederCount: '17', seederSize: '5368709120' } });
      });
      const stats = await fetchSiteStats(target, http);
      expect(stats).toMatchObject({
        userId: '123', uploaded: '2 TB', downloaded: '1 TB', ratio: '2', bonus: '12',
        level: 'Power User', seedingCount: 17, seedingVolume: '5 GB',
      });
      expect(http).toHaveBeenCalledTimes(2);
    });
  }

  it('搜索发送 PTD 分页参数与 Origin，不轮询其它鉴权方式', async () => {
    const http = vi.fn<HttpExecutor>(async (url, init) => {
      assertPtdRequest(site, url, init);
      expect(url).toBe('https://api.m-team.cc/api/torrent/search');
      expect(JSON.parse(String(init?.body))).toEqual({ mode: 'normal', keyword: 'test', pageNumber: 1, pageSize: 100 });
      return response({ code: '0', message: 'SUCCESS', data: { total: 0, data: [] } });
    });
    expect(await searchSites([site], 'test', http)).toEqual({
      hits: [], errors: [], outcomes: [{ siteId: site.id, hits: 0, error: null }],
    });
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('零做种是有效统计，不是失败重试', async () => {
    const http = vi.fn<HttpExecutor>(async url => url.endsWith('/profile') ? response(profile)
      : response({ code: '0', message: 'SUCCESS', data: { seederCount: 0, seederSize: 0 } }));
    expect(await fetchSiteStats(site, http)).toMatchObject({ seedingCount: 0, seedingVolume: '0 B' });
    expect(http).toHaveBeenCalledTimes(2);
  });

  it('只填 Web Token/Cookie 不当作 API Key，缺 Key 时不请求站点', async () => {
    const http = vi.fn<HttpExecutor>();
    const target = { ...site, cookie: 'tp=test', token: null };
    const result = await fetchUserInfo(target, http);
    expect(result).toHaveProperty('error', expect.stringContaining('实验室'));
    const searched = await searchSites([target], 'test', http);
    expect(searched.errors[0]?.message).toContain('Token / API Key');
    expect(http).not.toHaveBeenCalled();
  });

  it('無效的請求保留接口和业务码，不武断宣称 API Key 失效', async () => {
    const http = vi.fn<HttpExecutor>(async () => response({ code: '400', message: '無效的請求', data: { total: 0 } }));
    await expect(fetchSiteStats(site, http)).rejects.toThrow('/api/member/profile：無效的請求（code=400）');
    expect(http).toHaveBeenCalledTimes(1);
    const searched = await searchSites([site], 'test', http);
    expect(searched.errors[0]?.message).toContain('無效的請求');
    expect(searched.errors[0]?.message).not.toContain('未通过鉴权');
    expect(searched.errors[0]?.message).not.toContain('test-api-key');
  });

  it('HTTP 502 不误报 API Key 权限问题', async () => {
    const http = vi.fn<HttpExecutor>(async () => response({}, 502));
    const result = await fetchUserInfo(site, http);
    expect(result).toHaveProperty('error', expect.stringContaining('HTTP 502'));
    expect(result).toHaveProperty('error', expect.not.stringContaining('未通过鉴权'));
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('接口返回成功但统计字段缺失时不能冒充成功', async () => {
    const http = vi.fn<HttpExecutor>(async () => response({ code: '0', message: 'SUCCESS', data: {} }));
    await expect(fetchSiteStats(site, http)).rejects.toThrow('data.memberCount.uploaded/downloaded');
  });

  it('做种接口失败保留原因，不把不完整统计标记成功', async () => {
    const http = vi.fn<HttpExecutor>(async url => url.endsWith('/profile') ? response(profile)
      : response({ code: '400', message: '無效的請求' }));
    await expect(fetchSiteStats(site, http)).rejects.toThrow('/api/tracker/myPeerStatistics：無效的請求');
    expect(http).toHaveBeenCalledTimes(2);
  });

  it('原生 messaging 完整保留 POST、Origin 与唯一 x-api-key', async () => {
    const nativeSend = vi.fn(async (_application: string, message: unknown) => {
      const request = message as { url: string; method: string; headers: Record<string, string> };
      assertPtdRequest(site, request.url, { method: request.method, headers: request.headers });
      return {
        ok: true, status: 200, text: JSON.stringify(request.url.endsWith('/profile') ? profile
          : { code: '0', message: 'SUCCESS', data: { seederCount: 0, seederSize: 0 } }),
      };
    });
    vi.stubGlobal('chrome', { runtime: { sendNativeMessage: nativeSend } });
    expect(await fetchSiteStats(site, nativeHttpExecutor)).toMatchObject({ userId: '123', seedingCount: 0 });
    expect(nativeSend).toHaveBeenCalledTimes(2);
  });
});
