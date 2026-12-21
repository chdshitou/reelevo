import { aggregateStats } from '../domain/site-store';
import { loadSites } from '../browser/site-gateway';
import { renderPopup, type PopupActions, type PopupState } from './render';
import './styles.css';

const rootElement = document.querySelector<HTMLElement>('#app');
if (!rootElement) throw new Error('Popup root is missing');
const root: HTMLElement = rootElement;

let state: PopupState = { kind: 'loading' };

function paint(next: PopupState): void {
  state = next;
  renderPopup(root, state, actions);
}

async function loadStats(): Promise<void> {
  paint({ kind: 'loading' });
  try {
    const sites = await loadSites();
    paint({ kind: 'ready', stats: aggregateStats(sites) });
  } catch (error) {
    paint({ kind: 'error', message: error instanceof Error ? error.message : '读取统计失败' });
  }
}

const applyPopupAppearance = (theme: unknown, glass: unknown): void => {
  const selected = theme === 'light' || theme === 'dark' ? theme : 'system';
  const systemDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true;
  document.documentElement.dataset.theme = selected === 'system' ? (systemDark ? 'dark' : 'light') : selected;
  try { localStorage.setItem('pocketEvo.theme', selected); } catch { /* ignore */ }
  document.documentElement.dataset.themeMode = selected;
  document.documentElement.dataset.glass = glass === false ? 'off' : 'on';
};

applyPopupAppearance('system', true);
void chrome.storage.local.get(['pocketEvo.theme', 'pocketEvo.glassEnabled']).then((stored) => {
  applyPopupAppearance(stored['pocketEvo.theme'], stored['pocketEvo.glassEnabled']);
}).catch(() => {
  applyPopupAppearance('system', true);
});

window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', () => {
  void chrome.storage.local.get('pocketEvo.theme').then((stored) => {
    if (stored['pocketEvo.theme'] !== 'light' && stored['pocketEvo.theme'] !== 'dark') {
      applyPopupAppearance('system', document.documentElement.dataset.glass !== 'off');
    }
  });
});

/** 打开设置：在新标签页中打开站点管理窗口（window.html），并关掉当前弹窗 */
function openSettings(): void {
  const url = chrome.runtime.getURL('window.html');
  void chrome.tabs.create({ url });
  window.close();
}

const actions: PopupActions = {
  onOpenSettings: openSettings,
  onRefresh: () => { void loadStats(); },
};

void loadStats();
