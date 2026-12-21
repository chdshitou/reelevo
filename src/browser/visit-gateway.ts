/**
 * 访问记录数据源：从本机 storage 读取 content script 积累的访问 host。
 * 与 history/bookmarks 无关，Safari/Chrome 通用。
 */

import { parseVisitedHosts, VISIT_STORAGE_KEY, type VisitedHost } from '../domain/visit-track';

export async function loadVisitedHosts(): Promise<VisitedHost[]> {
  const stored = await chrome.storage.local.get(VISIT_STORAGE_KEY);
  return parseVisitedHosts(stored[VISIT_STORAGE_KEY] as string | undefined);
}
