import type { StoredSite } from '../domain/site-store';
import { ARCHITECTURE_LABELS } from './state';

/** 站点类型优先使用 PT-depiler 的详细目录类型，缺失时回退到本插件的架构标签。 */
export function siteTypeLabel(site: StoredSite): string {
  return site.meta?.schema?.trim() || ARCHITECTURE_LABELS[site.architecture] || site.architecture;
}
