/**
 * 一键导入数据源：浏览器历史 + 收藏夹。
 * history/bookmarks 是可选权限，需运行时向用户申请（隐私）。
 */

import type { BrowserEntry } from '../domain/site-import';

const OPTIONAL: chrome.permissions.Permissions = { permissions: ['history', 'bookmarks'] };

export async function hasImportPermission(): Promise<boolean> {
  // Safari 等浏览器没有 permissions API，直接视为未授权
  if (typeof chrome.permissions?.contains !== 'function') return false;
  try {
    return await chrome.permissions.contains(OPTIONAL);
  } catch {
    return false;
  }
}

/** 向用户申请 history/bookmarks 权限；个别浏览器（如 Safari）不接受这些权限，安全降级为 false */
export async function requestImportPermission(): Promise<boolean> {
  if (typeof chrome.permissions?.request !== 'function') return false;
  try {
    return await chrome.permissions.request(OPTIONAL);
  } catch {
    // Safari 会对整个组合请求直接抛错；逐个重试，任一成功即可继续
    try {
      const historyOk = await chrome.permissions.request({ permissions: ['history'] }).catch(() => false);
      const bookmarksOk = await chrome.permissions.request({ permissions: ['bookmarks'] }).catch(() => false);
      return historyOk || bookmarksOk;
    } catch {
      return false;
    }
  }
}

export async function getRecentHistory(maxResults = 2000): Promise<BrowserEntry[]> {
  const visits = await chrome.history.search({ text: '', maxResults, startTime: 0 });
  return visits.map((visit) => ({ url: visit.url ?? '', title: visit.title ?? '', visitCount: visit.visitCount ?? 0 }));
}

export async function getBookmarks(): Promise<BrowserEntry[]> {
  const tree = await chrome.bookmarks.getTree();
  const entries: BrowserEntry[] = [];
  const walk = (nodes: chrome.bookmarks.BookmarkTreeNode[]): void => {
    for (const node of nodes) {
      if (node.url) entries.push({ url: node.url, title: node.title ?? '', fromBookmark: true });
      if (node.children) walk(node.children);
    }
  };
  walk(tree);
  return entries;
}

/** 汇总历史 + 收藏夹条目（需已授权）；单个来源不可用时不影响另一个 */
export async function collectBrowserEntries(): Promise<BrowserEntry[]> {
  const settled = await Promise.allSettled([getBookmarks(), getRecentHistory()]);
  const entries: BrowserEntry[] = [];
  for (const result of settled) {
    if (result.status === 'fulfilled') entries.push(...result.value);
  }
  return entries;
}
