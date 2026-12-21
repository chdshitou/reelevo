/**
 * 访问即积累：在页面加载时把当前 host 记到本机 storage（去重、限容、FIFO）。
 * 自包含、无 import（经典 content script）。数据只在本机，供「一键导入 → 访问记录」比对 PT 站点目录。
 * 与 pt-push.ts 相互独立，任何异常都不影响页面。
 */
(() => {
  const KEY = 'pocketEvo.visitedHosts';
  const CAP = 400;

  function normalize(host: string): string {
    return host.trim().toLowerCase().replace(/^www\./, '');
  }

  function merge(existing: Array<{ host: string; at: number; count: number }>, host: string, at: number) {
    const rest = existing.filter((item) => item.host !== host);
    const prev = existing.find((item) => item.host === host);
    return [{ host, at, count: (prev?.count ?? 0) + 1 }, ...rest].slice(0, CAP);
  }

  function record(): void {
    const host = normalize(location.host);
    if (!host || !/^https?:$/.test(location.protocol)) return;
    try {
      chrome.storage.local.get(KEY, (stored) => {
        const raw = stored?.[KEY];
        let list: Array<{ host: string; at: number; count: number }> = [];
        if (typeof raw === 'string') {
          try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) list = parsed.filter((x) => x && typeof x.host === 'string');
          } catch { /* 忽略脏数据 */ }
        }
        const prev = list.find((item) => item.host === host);
        // 30 秒内重复访问不重复计数，避免刷量
        if (prev && Date.now() - (prev.at || 0) < 30000) return;
        const next = merge(list, host, Date.now());
        chrome.storage.local.set({ [KEY]: JSON.stringify(next) });
      });
    } catch { /* 存储不可用时静默 */ }
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') { record(); }
  else window.addEventListener('DOMContentLoaded', record, { once: true });
})();
