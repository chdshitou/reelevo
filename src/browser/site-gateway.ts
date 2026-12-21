import {
  SITE_STORAGE_KEY,
  parseStoredSites,
  serializeStoredSites,
  type StoredSite,
} from '../domain/site-store';
import {
  DOWNLOADER_STORAGE_KEY,
  parseServers,
  serializeServers,
  type DownloaderServer,
} from '../domain/downloaders';

export async function loadSites(): Promise<StoredSite[]> {
  const stored = await chrome.storage.local.get(SITE_STORAGE_KEY);
  return parseStoredSites(stored[SITE_STORAGE_KEY] as string | undefined);
}

export async function saveSites(sites: StoredSite[]): Promise<void> {
  await chrome.storage.local.set({ [SITE_STORAGE_KEY]: serializeStoredSites(sites) });
}

export async function loadDownloaderServers(): Promise<DownloaderServer[]> {
  const stored = await chrome.storage.local.get(DOWNLOADER_STORAGE_KEY);
  return parseServers(stored[DOWNLOADER_STORAGE_KEY] as string | undefined);
}

/** 触发浏览器下载备份文件 */
export function downloadBackup(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** 读取用户选择的文本文件内容（备份 / 书签 HTML 通用） */
export const readTextFile = (file: File): Promise<string> => readBackupFile(file);

/** 读取用户选择的备份文件内容 */
export function readBackupFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'));
    reader.readAsText(file);
  });
}
