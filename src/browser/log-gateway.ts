import { normalizeAppLogs, type AppLogEntry } from '../domain/app-log';

export const APP_LOGS_STORAGE_KEY = 'pocketEvo.logs';

export async function loadAppLogs(): Promise<AppLogEntry[]> {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return [];
    const stored = await chrome.storage.local.get(APP_LOGS_STORAGE_KEY);
    return normalizeAppLogs(stored[APP_LOGS_STORAGE_KEY]);
  } catch {
    return [];
  }
}

export async function saveAppLogs(logs: AppLogEntry[]): Promise<void> {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    await chrome.storage.local.set({ [APP_LOGS_STORAGE_KEY]: logs });
  } catch {
    /* 存储不可用时静默忽略 */
  }
}
