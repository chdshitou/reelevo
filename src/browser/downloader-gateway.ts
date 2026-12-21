import {
  DOWNLOADER_STORAGE_KEY,
  parseServers,
  serializeServers,
  type DownloaderServer,
  type HttpExecutor,
  type HttpResponse,
} from '../domain/downloaders';

/** 用全局 fetch 适配成领域层的 HttpExecutor */
export const httpExecutor: HttpExecutor = async (url, init) => {
  const response = await fetch(url, init);
  const contentType = response.headers.get('content-type') ?? '';
  const charset = /charset=([a-zA-Z0-9._-]+)/i.exec(contentType)?.[1]?.toLowerCase();
  let text: string;
  if (charset && charset !== 'utf-8' && charset !== 'utf8') {
    try {
      const buf = await response.arrayBuffer();
      text = new TextDecoder(charset).decode(buf);
    } catch {
      text = await response.text();
    }
  } else {
    text = await response.text();
  }
  const result: HttpResponse = {
    status: response.status,
    ok: response.ok,
    text,
    getHeader: (name: string) => response.headers.get(name),
  };
  return result;
};

export async function loadServers(): Promise<DownloaderServer[]> {
  const stored = await chrome.storage.local.get(DOWNLOADER_STORAGE_KEY);
  return parseServers(stored[DOWNLOADER_STORAGE_KEY] as string | undefined);
}

export async function saveServers(servers: DownloaderServer[]): Promise<void> {
  await chrome.storage.local.set({ [DOWNLOADER_STORAGE_KEY]: serializeServers(servers) });
}

export interface GrabResult {
  base64?: string;
  filename?: string;
  error?: string;
}

/**
 * 在页面上下文抓取种子并转成 base64（绕开扩展跨域/cookie 限制）。
 * 注入函数保持纯 Promise 链，避免打包器改写导致 executeScript 序列化失败。
 */
export async function grabTorrentBase64(tabId: number, torrentUrl: string): Promise<GrabResult> {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    args: [torrentUrl],
    func: (url: string) => fetch(url, { credentials: 'include' }).then((response) => {
      if (!response.ok) return { error: 'HTTP ' + response.status };
      return response.blob().then((blob) => new Promise<GrabResult>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result ?? '');
          const base64 = dataUrl.replace(/^data:[^;]+;base64,/, '');
          const name = url.split('?')[0]!.split('/').pop() || 'torrent.torrent';
          resolve({ base64, filename: name.endsWith('.torrent') ? name : name + '.torrent' });
        };
        reader.onerror = () => resolve({ error: '读取种子失败' });
        reader.readAsDataURL(blob);
      }));
    }),
  });
  const first = results?.[0]?.result as GrabResult | undefined;
  return first ?? { error: '未能注入页面' };
}

export interface ActiveTab {
  tabId: number | null;
  url: string | null;
  host: string | null;
}

export async function getActiveTab(): Promise<ActiveTab> {
  const self = chrome.runtime.getURL('');
  const isSiteTab = (tab: chrome.tabs.Tab | undefined): boolean =>
    Boolean(tab?.id && tab.url && /^https?:/.test(tab.url) && !tab.url.startsWith(self));
  const [current] = await chrome.tabs.query({ active: true, currentWindow: true });
  // 独立窗口自身（弹窗 / 标签页）也是活动标签页，此时回退到其它窗口里打开着的站点页面
  const tab = isSiteTab(current)
    ? current
    : (await chrome.tabs.query({ active: true })).find(isSiteTab);
  if (!tab?.id || !tab.url) return { tabId: null, url: null, host: null };
  let host: string | null = null;
  try { host = new URL(tab.url).host; } catch { host = null; }
  return { tabId: tab.id, url: tab.url, host };
}

/** 读取当前页 HTML 供种子链接检测（在页面上下文执行，拿到渲染后的 DOM） */
export async function readPageHtml(tabId: number): Promise<string> {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => document.documentElement.outerHTML,
  });
  return String(results?.[0]?.result ?? '');
}
