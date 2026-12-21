/** 站点草稿的纯编辑逻辑：字段应用、架构切换、由站点库条目反构草稿。UI 驱动与单测共用。 */

import { apiProtocol, independentApis } from '../domain/api-protocol';
import { independentHtml } from '../domain/independent-html';
import type { SiteDraft } from '../domain/adapt-site';
import { createManualPage } from '../domain/torrent-pages';
import type { ArchitectureId } from '../domain/types';
import { siteTagLabels, type StoredSite } from '../domain/site-store';

const schemeByArchitecture: Partial<Record<ArchitectureId, 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8>> = {
  nexusphp: 0,
  tnode: 1,
  mtorrent: 2,
  haidan: 3,
  sunnypt: 4,
  rousi: 5,
  yema: 6,
  cola: 7,
  piggo: 8,
};

/** 这些架构不适用 Cookie/Passkey 体系，切换时清掉残留字段 */
const credentialFreeArchitectures = new Set<ArchitectureId>([
  'rousi', 'yema', 'cola', 'sunnypt', 'gazelle', 'unit3d', 'btitracker', 'private', 'beyondhd',
]);

function text(value: unknown): string {
  return String(value ?? '');
}

function remapPages(draft: SiteDraft, architecture: ArchitectureId): SiteDraft['pages'] {
  const previous = createManualPage(draft.architecture).path;
  const next = createManualPage(architecture).path;
  return draft.pages.map((page) => ({ ...page, path: page.path === previous ? next : page.path }));
}

/** 应用单个表单字段（与旧弹窗 onFieldChange 等价） */
export function applyDraftValue(draft: SiteDraft, field: string, value: unknown): SiteDraft {
  switch (field) {
    case 'architecture':
      return changeDraftArchitecture(draft, value as ArchitectureId);
    case 'name':
      return { ...draft, name: text(value) };
    case 'address': {
      const address = text(value);
      const architecture = independentApis.has(draft.architecture) ? (apiProtocol(address) ?? 'api') : draft.architecture;
      const switching = architecture !== draft.architecture;
      return {
        ...draft,
        address,
        architecture,
        token: switching && (architecture === 'piggo' || draft.architecture === 'piggo') ? null : draft.token,
        scheme: schemeByArchitecture[architecture] ?? null,
        pages: remapPages(draft, architecture),
      };
    }
    case 'cookie':
      return { ...draft, cookie: text(value), fieldWarnings: { ...draft.fieldWarnings, cookie: '' } };
    case 'webToken':
      return { ...draft, webToken: text(value) || null, fieldWarnings: { ...draft.fieldWarnings, webToken: '' } };
    case 'webDeviceId':
      return { ...draft, webDeviceId: text(value) || null, fieldWarnings: { ...draft.fieldWarnings, webDeviceId: '' } };
    case 'webVisitorId':
      return { ...draft, webVisitorId: text(value) || null, fieldWarnings: { ...draft.fieldWarnings, webVisitorId: '' } };
    case 'token':
      return { ...draft, token: text(value) || null, fieldWarnings: { ...draft.fieldWarnings, token: '' } };
    case 'passkey':
      return { ...draft, passkey: text(value) || null, fieldWarnings: { ...draft.fieldWarnings, passkey: '' } };
    case 'userAgent':
      return { ...draft, userAgent: text(value) || null };
    case 'importUserAgent':
      return { ...draft, importUserAgent: Boolean(value) };
    case 'tags':
      return { ...draft, tags: text(value) || null };
    case 'downloadTags':
      return { ...draft, downloadTags: text(value) || null };
    default:
      return draft;
  }
}

/** 切换架构：重置 scheme、pages 默认路径与不适用的凭据字段 */
export function changeDraftArchitecture(draft: SiteDraft, architecture: ArchitectureId): SiteDraft {
  const resolved = architecture === 'api' ? (apiProtocol(draft.address) ?? 'api') : architecture;
  const switching = resolved !== draft.architecture;
  const pages = draft.pages.length > 0 ? remapPages(draft, resolved) : [{ ...createManualPage(resolved), name: '综合' }];
  return {
    ...draft,
    architecture: resolved,
    scheme: schemeByArchitecture[resolved] ?? null,
    token: switching && (resolved === 'piggo' || draft.architecture === 'piggo') ? null : draft.token,
    webToken: resolved === 'mtorrent' ? draft.webToken : null,
    webDeviceId: resolved === 'mtorrent' ? draft.webDeviceId : null,
    webVisitorId: resolved === 'mtorrent' ? draft.webVisitorId : null,
    passkey: independentHtml.has(resolved) || credentialFreeArchitectures.has(resolved) ? null : draft.passkey,
    pages,
    fieldWarnings: {},
  };
}

/** 由站点库条目反构草稿（用于重新生成导入二维码） */
export function draftFromSite(site: StoredSite): SiteDraft {
  return {
    architecture: site.architecture,
    scheme: schemeByArchitecture[site.architecture] ?? null,
    name: site.name,
    iconDataUrl: site.iconDataUrl ?? null,
    address: site.address,
    cookie: site.cookie ?? '',
    webToken: site.webToken,
    webDeviceId: site.webDeviceId,
    webVisitorId: site.webVisitorId,
    pages: site.pages.map((page) => ({ ...page })),
    passkey: site.passkey,
    userAgent: site.userAgent,
    importUserAgent: Boolean(site.userAgent),
    // 反构时也归一成英文：书签导入的站 tags 为空、分类只在 meta.buckets 里，
    // 直接用 site.tags 会把编辑表单的标签框填空，与列表显示对不上
    tags: siteTagLabels(site).join(',') || null,
    downloadTags: site.downloadTags,
    token: site.token,
    fieldWarnings: {},
    alternatives: {},
  };
}
