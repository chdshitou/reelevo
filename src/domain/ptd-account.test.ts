/**
 * PTD 四个 AbstractPrivateSite 站（Bibliotik / Cinemageddon / KaraGarga / HDBits）的
 * 账号读取适配：纯解析单测 + 抓取链路（首页发现 uid → 资料页 → 做种）集成测试。
 * fixture 取自真实页面或按 PTD 结构最小化脱敏，不访问任何站点数据。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { fetchSiteStats, fetchUserInfo } from './site-query';
import {
  parseBibliotikProfile,
  parseCinemageddonProfile,
  parsePtdAccountHome,
  ptdAccountSite,
  ptdAccountSelf,
} from './ptd-account';
import type { StoredSite } from './site-store';
import type { HttpResponse } from './downloaders';

function fixture(name: string): string {
  return readFileSync(`test/fixtures/${name}`, 'utf8');
}

function site(overrides: Partial<StoredSite>): StoredSite {
  return {
    id: 's', name: 'n', address: 'https://x.invalid', architecture: 'nexusphp',
    cookie: 'c=1', passkey: null, webToken: null, webDeviceId: null, webVisitorId: null, token: null,
    userAgent: null, tags: [], downloadTags: null, pages: [], enabled: true, createdAt: 1,
    ...overrides,
  };
}

function res(text: string, ok = true, status = 200): HttpResponse {
  return { status, ok, text, getHeader: () => null };
}

const KG = site({ id: 'kg', address: 'https://karagarga.in', architecture: 'karagarga' });
const HDB = site({ id: 'hd', address: 'https://hdbits.org', architecture: 'hdbits' });
const CG = site({ id: 'cg', address: 'https://cinemageddon.net', architecture: 'cinemageddon' });
const BIB = site({ id: 'bib', address: 'https://bibliotik.me', architecture: 'private' });

describe('ptdAccountSite 按真实域名判定四站', () => {
  it('识别四个站，其它站返回 null', () => {
    expect(ptdAccountSite(KG)).toBe('karagarga');
    expect(ptdAccountSite(HDB)).toBe('hdbits');
    expect(ptdAccountSite(CG)).toBe('cinemageddon');
    expect(ptdAccountSite(BIB)).toBe('bibliotik');
    expect(ptdAccountSite(site({ address: 'https://pt.sjtu.edu.cn' }))).toBeNull();
  });
});

describe('首页自链接发现 uid（只认顶栏里的我自己）', () => {
  it('KaraGarga：取带 title 的自链接，不抓邀请人', () => {
    expect(ptdAccountSelf('karagarga', fixture('home-karagarga.html'))).toEqual({ userId: '99457', username: 'chdshitou' });
    // 资料页里同时有 Invited by 的他人链接，自链接仍是 99457
    expect(ptdAccountSelf('karagarga', fixture('user-karagarga.html'))?.userId).toBe('99457');
  });
  it('HDBits：.curuser-stats 里的 userdetails 自链接', () => {
    expect(ptdAccountSelf('hdbits', fixture('home-hdbits.html'))).toEqual({ userId: '1119607', username: 'chdshitou' });
  });
  it('Cinemageddon：.statusbar 里的自链接', () => {
    expect(ptdAccountSelf('cinemageddon', fixture('home-cinemageddon.html'))).toEqual({ userId: '268694', username: 'chdshitou' });
  });
  it('Bibliotik：#pre_header_status 的 /users/ 自链接', () => {
    expect(ptdAccountSelf('bibliotik', fixture('user-bibliotik.html'))).toEqual({ userId: '34089', username: 'chdshitou' });
  });
});

describe('首页顶栏统计逐站精确解析', () => {
  it('Bibliotik：Up/Down/Ratio + 等级 + 邀请', () => {
    expect(parsePtdAccountHome('bibliotik', fixture('user-bibliotik.html'))).toMatchObject({
      userId: '34089', uploaded: '91.35 GiB', downloaded: '65.59 GiB', ratio: '1.393', level: 'Elite', invites: '4',
    });
  });
  it('Cinemageddon：statusbar 的 u/d/r + credits + 等级 + 做种', () => {
    expect(parsePtdAccountHome('cinemageddon', fixture('home-cinemageddon.html'))).toMatchObject({
      userId: '268694', uploaded: '8.872 tb', downloaded: '2.54 gb', ratio: '3578.238', bonus: '3723', level: 'User', seedingCount: 0,
    });
  });
  it('HDBits：UL/DL/Ratio/Bonus', () => {
    expect(parsePtdAccountHome('hdbits', fixture('home-hdbits.html'))).toMatchObject({
      userId: '1119607', uploaded: '39.59 TiB', downloaded: '156.58 GiB', ratio: '258.899', bonus: '3636261',
    });
  });
  it('KaraGarga：顶栏只有 Ratio', () => {
    expect(parsePtdAccountHome('karagarga', fixture('home-karagarga.html'))).toMatchObject({ userId: '99457', ratio: 'Inf' });
  });
});

describe('资料页增强解析', () => {
  it('Bibliotik /users/<id>：Class / Joined / Uploads', () => {
    expect(parseBibliotikProfile(fixture('user-bibliotik-profile.html'))).toMatchObject({
      level: 'Elite', joinTime: '2018-03-14T00:00:00Z', uploads: 137, uploaded: '91.35 GiB',
    });
  });
  it('Cinemageddon userdetails：自链接 + rowhead 上/下/等级/加入 + statusbar 兜底 + #ka2 做种', () => {
    expect(parseCinemageddonProfile(fixture('user-cinemageddon.html'))).toMatchObject({
      userId: '268694', username: 'chdshitou',
      uploaded: '8.872 TB', downloaded: '2.540 GB', ratio: '3578.238', bonus: '3723',
      level: 'User', joinTime: '2015-06-01', seedingCount: 2,
    });
  });
});

describe('fetchSiteStats 全链路', () => {
  it('KaraGarga：首页发现 99457 → userdetails 解析 → current.php 做种', async () => {
    const http = vi.fn(async (url: string) => {
      if (url === 'https://karagarga.in/') return res(fixture('home-karagarga.html'));
      if (url.includes('userdetails.php?id=99457')) return res(fixture('user-karagarga.html'));
      if (url.includes('current.php?id=99457')) return res(fixture('seeding-karagarga.html'));
      return res('', false, 404);
    });
    const stats = await fetchSiteStats(KG, http);
    const urls = http.mock.calls.map((c) => String(c[0]));
    expect(urls[0]).toBe('https://karagarga.in/');
    expect(urls.some((u) => u.includes('userdetails.php?id=99457'))).toBe(true);
    expect(urls.some((u) => u.includes('current.php?id=99457'))).toBe(true);
    expect(stats).toMatchObject({
      userId: '99457', username: 'chdshitou',
      uploaded: '35.44 GB', downloaded: '0.00B', ratio: 'Inf', level: 'User',
      joinTime: '2023-04-24 12:08:58', seedingCount: 2,
    });
  });

  it('HDBits：/index.php 发现 1119607 → userdetails 精确上传/下载/魔力', async () => {
    const http = vi.fn(async (url: string) => {
      if (url === 'https://hdbits.org/index.php') return res(fixture('home-hdbits.html'));
      if (url.includes('userdetails.php?id=1119607')) return res(fixture('user-hdbits.html'));
      return res('', false, 404);
    });
    const stats = await fetchSiteStats(HDB, http);
    const urls = http.mock.calls.map((c) => String(c[0]));
    expect(urls[0]).toBe('https://hdbits.org/index.php');
    expect(urls.some((u) => u.includes('userdetails.php?id=1119607'))).toBe(true);
    expect(stats).toMatchObject({
      userId: '1119607', uploaded: '39.59 TiB', downloaded: '156.58 GiB', ratio: '258.899',
      bonus: '3636260.572', level: '1080i', seedingCount: 0, bonusPerHour: '10.000',
    });
  });

  it('Cinemageddon：直接抓 /userdetails.php（不带 id），资料页自链接 + rowhead + 做种', async () => {
    const http = vi.fn(async (url: string) => {
      if (url.includes('userdetails.php')) return res(fixture('user-cinemageddon.html'));
      return res('', false, 404);
    });
    const stats = await fetchSiteStats(CG, http);
    const urls = http.mock.calls.map((c) => String(c[0]));
    expect(urls[0]).toBe('https://cinemageddon.net/userdetails.php');
    expect(stats).toMatchObject({
      userId: '268694', username: 'chdshitou',
      uploaded: '8.872 TB', downloaded: '2.540 GB', ratio: '3578.238',
      bonus: '3723', level: 'User', seedingCount: 2, joinTime: '2015-06-01',
    });
  });

  it('Cinemageddon 未登录：/userdetails.php 跳登录页时给出登录提示', async () => {
    const http = vi.fn(async () => res('<html><body><form><input type="password" name="password"></form></body></html>'));
    await expect(fetchSiteStats(CG, http)).rejects.toThrow(/登录/);
  });

  it('Bibliotik：首页 Up/Down + 资料页 Class/Uploads', async () => {
    const http = vi.fn(async (url: string) => {
      if (url === 'https://bibliotik.me/') return res(fixture('user-bibliotik.html'));
      if (url.includes('/users/34089')) return res(fixture('user-bibliotik-profile.html'));
      return res('', false, 404);
    });
    const stats = await fetchSiteStats(BIB, http);
    const urls = http.mock.calls.map((c) => String(c[0]));
    expect(urls[0]).toBe('https://bibliotik.me/');
    expect(urls.some((u) => u.includes('/users/34089'))).toBe(true);
    expect(stats).toMatchObject({
      userId: '34089', uploaded: '91.35 GiB', downloaded: '65.59 GiB', ratio: '1.393',
      level: 'Elite', invites: '4', uploads: 137,
    });
  });

  it('未登录（无自链接）给出可行动报错，而不是静默空统计', async () => {
    const http = vi.fn(async (url: string) => {
      if (url.endsWith('/')) return res('<html><body><form><input type="password"></form></body></html>');
      return res('', false, 404);
    });
    await expect(fetchSiteStats(KG, http)).rejects.toThrow(/登录|userdetails|发现/i);
  });
});

describe('fetchUserInfo 复用同一链路', () => {
  it('HDBits 返回对齐 UserStats 的字段', async () => {
    const http = vi.fn(async (url: string) => {
      if (url === 'https://hdbits.org/index.php') return res(fixture('home-hdbits.html'));
      if (url.includes('userdetails.php?id=1119607')) return res(fixture('user-hdbits.html'));
      return res('', false, 404);
    });
    const info = await fetchUserInfo(HDB, http);
    expect('error' in info).toBe(false);
    if (!('error' in info)) {
      expect(info).toMatchObject({
        userId: '1119607', uploaded: '39.59 TiB', downloaded: '156.58 GiB', ratio: '258.899',
        bonus: '3636260.572', level: '1080i', seedingCount: 0,
      });
    }
  });
});
