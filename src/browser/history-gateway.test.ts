import { afterEach, describe, expect, it, vi } from 'vitest';
import { collectBrowserEntries, hasImportPermission, requestImportPermission } from './history-gateway';

afterEach(() => vi.unstubAllGlobals());

describe('requestImportPermission', () => {
  it('Safari 对整个组合请求抛错时安全降级为 false', async () => {
    const request = vi.fn(async () => {
      throw new Error("Invalid call to permissions.request(). The 'permissions' value is invalid, because 'bookmarks' is not a valid permission.");
    });
    vi.stubGlobal('chrome', { permissions: { request, contains: vi.fn(async () => false) } });

    await expect(requestImportPermission()).resolves.toBe(false);
    // 组合 + history + bookmarks 逐个重试后仍失败
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('组合请求失败时逐个重试，任一成功即可', async () => {
    const request = vi.fn(async (perms: { permissions: string[] }) => {
      if (perms.permissions.length > 1) throw new Error('invalid');
      return perms.permissions[0] === 'history';
    });
    vi.stubGlobal('chrome', { permissions: { request } });

    await expect(requestImportPermission()).resolves.toBe(true);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('没有 permissions API 时返回 false', async () => {
    vi.stubGlobal('chrome', {});
    await expect(requestImportPermission()).resolves.toBe(false);
    await expect(hasImportPermission()).resolves.toBe(false);
  });

  it('contains 抛错时视为未授权', async () => {
    vi.stubGlobal('chrome', { permissions: { contains: vi.fn(async () => { throw new Error('nope'); }) } });
    await expect(hasImportPermission()).resolves.toBe(false);
  });
});

describe('collectBrowserEntries', () => {
  it('收藏夹不可用时仍返回历史条目', async () => {
    vi.stubGlobal('chrome', {
      history: { search: vi.fn(async () => [{ url: 'https://pt.example.com', title: 't', visitCount: 3 }]) },
      bookmarks: { getTree: vi.fn(async () => { throw new Error('bookmarks 不可用'); }) },
    });

    const entries = await collectBrowserEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0]?.url).toBe('https://pt.example.com');
    expect(entries[0]?.fromBookmark).toBeUndefined();
  });

  it('历史不可用时仍返回收藏夹条目', async () => {
    vi.stubGlobal('chrome', {
      history: { search: vi.fn(async () => { throw new Error('history 不可用'); }) },
      bookmarks: { getTree: vi.fn(async () => [{ children: [{ url: 'https://pt.example.com', title: 'b' }] }]) },
    });

    const entries = await collectBrowserEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0]?.fromBookmark).toBe(true);
  });
});
