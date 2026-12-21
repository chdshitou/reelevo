export function openSite(url: string): void {
  const fallback = (): void => { window.open(url, '_blank', 'noopener'); };
  if (typeof chrome === 'undefined' || typeof chrome.tabs?.create !== 'function') {
    fallback();
    return;
  }
  try {
    void Promise.resolve(chrome.tabs.create({ url })).catch(fallback);
  } catch {
    fallback();
  }
}
