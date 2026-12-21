/** 下载器管理面板：直接复用下载器页的渲染，外层套上窗口说明。 */

import { renderDownloaderSettings } from '../downloader/render';
import type { WindowState } from './state';

export function downloaderPanel(state: WindowState): string {
  return `<div class="subpanel dl-host">${renderDownloaderSettings(state.downloader)}</div>`;
}
