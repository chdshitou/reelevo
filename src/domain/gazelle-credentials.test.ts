import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  gazelleTorrentLink,
  getGazelleCredentials,
  invalidateGazelleCredentials,
} from './gazelle-credentials';
import type { StoredSite } from './site-store';
import type { HttpResponse } from './downloaders';

function site(host: string, schema: string): StoredSite {
  return {
    id: 'g1', name: host, address: `https://${host}`, architecture: 'gazelle',
    cookie: 'session=abc', passkey: null, webToken: null, webDeviceId: null, webVisitorId: null, token: null,
    userAgent: null, tags: [], downloadTags: null, pages: [], enabled: true, createdAt: 1,
    meta: { aka: [], schema, buckets: [], dead: false, hosts: [host] },
  };
}

function res(text: string, ok = true, status = 200): HttpResponse {
  return { status, ok, text, getHeader: () => null };
}

const INFO = JSON.stringify({
  status: 'success',
  response: {
    username: 'shitou', id: 311165, authkey: 'ak123', passkey: 'pk456',
    notifications: { messages: 0, notifications: 0, newAnnouncement: false, newBlog: false, newSubscriptions: false },
    userstats: { uploaded: 1, downloaded: 1, ratio: 1, requiredratio: 0, class: 'User' },
  },
});

describe('Gazelle 下载凭据', () => {
  beforeEach(() => {
    invalidateGazelleCredentials('g1');
  });

  it('从 action=index 拿到 authkey / passkey，用户无需填写', async () => {
    const http = vi.fn(async (_url: string) => res(INFO));
    const creds = await getGazelleCredentials(site('redacted.sh', 'GazelleJSONAPI'), http);
    expect(creds).toEqual({ userId: '311165', username: 'shitou', authkey: 'ak123', passkey: 'pk456' });
    expect(http).toHaveBeenCalledTimes(1);
    expect(http.mock.calls[0]![0]).toContain('action=index');
  });

  it('GGn 走 quick_user 端点', async () => {
    const http = vi.fn(async (_url: string) => res(INFO));
    await getGazelleCredentials(site('gazellegames.net', 'GazelleJSONAPI'), http);
    expect(http.mock.calls[0]![0]).toContain('action=quick_user');
  });

  it('TTL 内命中缓存，不重复请求', async () => {
    const http = vi.fn(async () => res(INFO));
    const s = site('redacted.sh', 'GazelleJSONAPI');
    await getGazelleCredentials(s, http);
    await getGazelleCredentials(s, http);
    await getGazelleCredentials(s, http);
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('缓存被清除后重新请求', async () => {
    const http = vi.fn(async () => res(INFO));
    const s = site('redacted.sh', 'GazelleJSONAPI');
    await getGazelleCredentials(s, http);
    invalidateGazelleCredentials('g1');
    await getGazelleCredentials(s, http);
    expect(http).toHaveBeenCalledTimes(2);
  });

  it('未登录（返回登录页 HTML）时拿不到凭据，返回 null 而不抛错', async () => {
    const http = vi.fn(async () => res('<html><form><input type="password"></form></html>'));
    expect(await getGazelleCredentials(site('redacted.sh', 'GazelleJSONAPI'), http)).toBeNull();
  });

  it('响应不是合法 JSON 时返回 null', async () => {
    const http = vi.fn(async () => res('{oops'));
    expect(await getGazelleCredentials(site('redacted.sh', 'GazelleJSONAPI'), http)).toBeNull();
  });

  it('HTTP 非 2xx 返回 null', async () => {
    const http = vi.fn(async () => res('', false, 403));
    expect(await getGazelleCredentials(site('redacted.sh', 'GazelleJSONAPI'), http)).toBeNull();
  });

  it('网络异常不向上抛，交由调用方回退页面抓取', async () => {
    const http = vi.fn(async () => { throw new Error('network down'); });
    expect(await getGazelleCredentials(site('redacted.sh', 'GazelleJSONAPI'), http)).toBeNull();
  });

  it('拼出结构化下载直链', async () => {
    const http = vi.fn(async () => res(INFO));
    const link = await gazelleTorrentLink(site('redacted.sh', 'GazelleJSONAPI'), 2001, http);
    expect(link).toBe('https://redacted.sh/torrents.php?action=download&id=2001&authkey=ak123&torrent_pass=pk456');
  });

  it('拿不到凭据时下载直链为 null', async () => {
    const http = vi.fn(async () => res('', false, 500));
    expect(await gazelleTorrentLink(site('redacted.sh', 'GazelleJSONAPI'), 2001, http)).toBeNull();
  });
});
