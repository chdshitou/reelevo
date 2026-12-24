import { describe, expect, it, vi } from 'vitest';
import { filelistApiSearch, unit3dApiSearch } from './tier2-api';
import type { HttpResponse } from './downloaders';
import type { StoredSite } from './site-store';

function jsonRes(body: unknown, status = 200): HttpResponse {
  return { ok: status >= 200 && status < 300, status, text: JSON.stringify(body), getHeader: () => null };
}

function makeSite(address: string, patch: Partial<StoredSite> = {}): StoredSite {
  return {
    id: 's1',
    name: 'Test',
    address,
    architecture: 'unit3d',
    cookie: '',
    passkey: null,
    webToken: null,
    webDeviceId: null,
    webVisitorId: null,
    token: null,
    userAgent: null,
    tags: [],
    downloadTags: null,
    pages: [],
    enabled: true,
    createdAt: 0,
    ...patch,
  };
}

describe('tier2-api', () => {
  it('queries Unit3D /api/torrents/filter with api_token and IMDb ID', async () => {
    const http = vi.fn<(url: string) => Promise<HttpResponse>>(async () => jsonRes({
      data: [{
        id: 42,
        attributes: {
          name: 'Heat.1995.2160p.UHD.BluRay',
          size: 1024 * 1024 * 1024,
          seeders: 12,
          leechers: 1,
          times_completed: 99,
          freeleech: '100%',
          details_link: 'https://blutopia.cc/torrents/42',
          download_link: 'https://blutopia.cc/torrent/download/42.abc',
          created_at: '2026-01-01T00:00:00Z',
        },
      }],
    }));
    const site = makeSite('https://blutopia.cc', { token: 'blu-tok' });
    const res = await unit3dApiSearch(site, 'tt0113277', http);

    expect(res.usedApi).toBe(true);
    expect(res.hits).toHaveLength(1);
    expect(res.hits[0]).toMatchObject({
      title: 'Heat.1995.2160p.UHD.BluRay',
      seeders: '12',
      link: 'https://blutopia.cc/torrents/42',
    });
    expect(http.mock.calls[0]?.[0]).toContain('/api/torrents/filter?');
    expect(http.mock.calls[0]?.[0]).toContain('imdbId=0113277');
  });

  it('skips Unit3D API when no token is configured', async () => {
    const http = vi.fn(async () => jsonRes({ data: [] }));
    const res = await unit3dApiSearch(makeSite('https://asiancinema.me'), 'In the Mood for Love', http);
    expect(res.usedApi).toBe(false);
    expect(http).not.toHaveBeenCalled();
  });

  it('queries FileList /api.php?action=search-torrents with username + passkey', async () => {
    const http = vi.fn<(url: string) => Promise<HttpResponse>>(async () => jsonRes([
      {
        id: 777,
        name: 'Dune.Part.Two.2024.1080p',
        size: 5 * 1024 * 1024 * 1024,
        seeders: 50,
        leechers: 2,
        times_completed: 200,
        freeleech: 1,
        download_link: 'https://filelist.io/download.php?id=777&passkey=pk',
        upload_date: '2026-02-01 12:00:00',
      },
    ]));
    const site = makeSite('https://filelist.io', { architecture: 'filelist', passkey: 'pk', stats: { username: 'alice' } });
    const res = await filelistApiSearch(site, 'Dune', http);

    expect(res.usedApi).toBe(true);
    expect(res.hits).toHaveLength(1);
    expect(res.hits[0]).toMatchObject({
      title: 'Dune.Part.Two.2024.1080p',
      seeders: '50',
    });
    expect(http.mock.calls[0]?.[0]).toContain('action=search-torrents');
    expect(http.mock.calls[0]?.[0]).toContain('username=alice');
  });
});
