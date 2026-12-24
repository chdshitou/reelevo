import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_COOLDOWN_MS,
  DEFAULT_MIN_INTERVAL_MS,
  RATE_LIMIT_COOLDOWN_MS,
  SiteGuardError,
  checkCircuitBreaker,
  resetSiteGuard,
  tier1MissingApiMessage,
  withSiteGuard,
} from './site-guard';
import type { HttpResponse } from './downloaders';
import type { StoredSite } from './site-store';

function okResponse(text = '<html>ok</html>', status = 200): HttpResponse {
  return { ok: status >= 200 && status < 300, status, text, getHeader: () => null };
}

function makeSite(address: string, patch: Partial<StoredSite> = {}): StoredSite {
  return {
    id: 'test-site',
    name: 'Test',
    address,
    architecture: 'unknown',
    cookie: 'uid=1; pass=abc',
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

describe('site-guard', () => {
  beforeEach(() => {
    resetSiteGuard();
  });

  it('enforces minimum 5s serial interval per site', async () => {
    let now = 10_000;
    const sleeps: number[] = [];
    const http = vi.fn(async () => okResponse());
    const guarded = withSiteGuard(http, 'https://example.test/browse.php', {
      minIntervalMs: DEFAULT_MIN_INTERVAL_MS,
      now: () => now,
      sleep: async (ms) => {
        sleeps.push(ms);
        now += ms;
      },
    });

    await guarded('https://example.test/1', { method: 'GET' });
    now += 1_200; // only 1.2s elapsed
    await guarded('https://example.test/2', { method: 'GET' });

    expect(http).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([3_800]);
  });

  it('trips circuit breaker on HTTP 403 and blocks subsequent requests during cooldown', async () => {
    let now = 100_000;
    const http = vi.fn(async () => okResponse('forbidden', 403));
    const guarded = withSiteGuard(http, 'iptorrents.com', {
      minIntervalMs: 0,
      now: () => now,
    });

    const first = await guarded('https://iptorrents.com/t?q=dune', { method: 'GET' });
    expect(first.status).toBe(403);
    expect(checkCircuitBreaker('iptorrents.com', now).blocked).toBe(true);

    await expect(guarded('https://iptorrents.com/t?q=heat', { method: 'GET' })).rejects.toThrow(SiteGuardError);
    expect(http).toHaveBeenCalledTimes(1);

    // After cooldown expires, requests are allowed again
    now += DEFAULT_COOLDOWN_MS + 1;
    expect(checkCircuitBreaker('iptorrents.com', now).blocked).toBe(false);
  });

  it('uses 30-minute cooldown on HTTP 429', async () => {
    let now = 50_000;
    const http = vi.fn(async () => okResponse('too many requests', 429));
    const guarded = withSiteGuard(http, 'hd-torrents.org', { minIntervalMs: 0, now: () => now });

    await guarded('https://hd-torrents.org/torrents.php', { method: 'GET' });
    const check = checkCircuitBreaker('hd-torrents.org', now);
    expect(check.blocked).toBe(true);
    expect(check.remainingMs).toBe(RATE_LIMIT_COOLDOWN_MS);
  });

  it('trips circuit breaker on Cloudflare challenge HTML even with HTTP 200', async () => {
    const now = 20_000;
    const http = vi.fn(async () => okResponse('<html><script src="https://challenges.cloudflare.com/turnstile"></script></html>', 200));
    const guarded = withSiteGuard(http, 'bluebird-hd.org', { minIntervalMs: 0, now: () => now });

    await guarded('https://bluebird-hd.org/browse.php', { method: 'GET' });
    expect(checkCircuitBreaker('bluebird-hd.org', now).blocked).toBe(true);
  });

  it('enforces API-only mode for Tier 1 sites (PTP / BTN / HDB / BHD)', () => {
    expect(tier1MissingApiMessage(makeSite('https://passthepopcorn.me'))).toContain('ApiUser + ApiKey');
    expect(tier1MissingApiMessage(makeSite('https://broadcasthe.net'))).toContain('API Key');
    expect(tier1MissingApiMessage(makeSite('https://hdbits.org'))).toContain('username + passkey');
    expect(tier1MissingApiMessage(makeSite('https://beyond-hd.me'))).toContain('API Key');

    // Configured credentials pass check
    expect(tier1MissingApiMessage(makeSite('https://beyond-hd.me', { token: 'bhd-api-key' }))).toBeNull();
    expect(tier1MissingApiMessage(makeSite('https://hdbits.org', { passkey: 'hdb-passkey' }))).toBeNull();

    // Non-Tier-1 site is unaffected
    expect(tier1MissingApiMessage(makeSite('https://hdhome.org'))).toBeNull();
  });
});
