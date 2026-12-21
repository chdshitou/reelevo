import {independentHtml,independentHtmlNames} from './independent-html';
import { mTeamCookieCreds, selectCandidate, type FieldCandidate } from './candidates';
import { extractTorrentPages, type DraftPage } from './torrent-pages';
import type { ArchitectureId, DetectionResult, PageSnapshot } from './types';
import { privateSiteForHost } from './private-sites';
import { extractSiteCategories } from './site-categories';
import { mapCategoriesToTags, type SiteTag } from './site-tags';
import { findPtdSite, mergeSiteTags, ptdArchitectureHint, ptdSiteTags, type PtdSiteRecord } from './pt-depiler';
import { isHDAreaAddress } from './hdarea-api';

export interface SiteDraft {
  architecture: ArchitectureId;
  scheme: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | null;
  name: string;
  /** 用户上传的站点图标（持久化为小尺寸 data URL） */
  iconDataUrl?: string | null;
  address: string;
  cookie: string;
  webToken: string | null;
  webDeviceId: string | null;
  webVisitorId: string | null;
  pages: DraftPage[];
  passkey: string | null;
  userAgent: string | null;
  importUserAgent: boolean;
  tags: string | null;
  downloadTags: string | null;

  token: string | null;
  /** PT-depiler 站点档案（按域名命中时存在），用于标签兜底、站点名校正与分类展示 */
  ptd?: {
    site: PtdSiteRecord;
    tags: SiteTag[];
    architectureHint: ReturnType<typeof ptdArchitectureHint>;
  };


  fieldWarnings: Record<string, string>;
  alternatives: Record<string, FieldCandidate[]>;
}

export interface AdaptSiteInput {
  detection: DetectionResult;
  snapshot: PageSnapshot;
  cookieHeader: string;
}

const schemeMap: Partial<Record<ArchitectureId, 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8>> = {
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

function siteName(snapshot: PageSnapshot, id: ArchitectureId): string {
  if (independentHtml.has(id)) return independentHtmlNames[id]!;
  if (id === 'beyondhd') return 'BeyondHD';
  if (id === 'rousi') return 'Rousi';
  if (id === 'yema') return 'YemaPT';
  if (id === 'cola') return '可乐';
  if (id === 'piggo') return '猪猪';
  if (id === 'private') return privateSiteForHost(snapshot.host)?.name ?? snapshot.host;
  const withoutGenerator = snapshot.title.replace(/\s*[-|｜:]?\s*Powered by\b.*$/i, '');
  if (id === 'unit3d') {
    const finalSegment = withoutGenerator.split(/\s+(?:-|::|\||｜)\s+/).at(-1)?.trim();
    if (finalSegment) return finalSegment;
  }
  if (id === 'gazelle') {
    const finalSegment = withoutGenerator.split('::').at(-1)?.trim();
    if (finalSegment) return finalSegment;
  }
  const brand = withoutGenerator.split(/\s+(?:-|::|\||｜)\s+/)[0] ?? '';
  const cleaned = brand
    .replace(/\s*[-|｜]\s*(?:首页|home|index)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (/(^|\.)agsvpt\.(cn|com)$/.test(snapshot.host)) return 'AGSVPT';
  return Array.from(cleaned || snapshot.host).slice(0, 20).join('');
}

function siteAddress(id: ArchitectureId, snapshot: PageSnapshot): string {
  if (id !== 'mtorrent') return snapshot.origin.replace(/\/$/, '');
  // M-Team 的 PC 端子域会变（ap/kp/next/ob/pt/tp/xp/zp）。cookie 多数按 .m-team.cc 统一下发，
  // 但也存在 host-only 的账号；用户当前所在的子域直接沿用，改写成 kp/zp 会把登录态改丢。
  if (/^(?:ap|kp|next|ob|pt|tp|xp|zp|www)\.m-team\.(?:cc|io)$/i.test(snapshot.host)) return snapshot.origin.replace(/\/$/, '');
  const io = snapshot.host === 'm-team.io' || snapshot.host.endsWith('.m-team.io');
  const mobile = snapshot.host === 'h5.m-team.cc' || snapshot.host === 'h5.m-team.io';
  return `https://${mobile ? 'h5' : io ? 'zp' : 'kp'}.m-team.${io ? 'io' : 'cc'}`;
}

function addSelectionMetadata(
  field: string,
  label: string,
  selection: ReturnType<typeof selectCandidate>,
  warnings: Record<string, string>,
  alternatives: Record<string, FieldCandidate[]>,
): void {
  if (selection.alternatives.length > 0) alternatives[field] = selection.alternatives;
  if (!selection.value) warnings[field] = `未自动获取 ${label}`;
  else if (selection.needsConfirmation) warnings[field] = `${label} 存在多个候选，请确认`;
}

export function adaptSite({ detection, snapshot, cookieHeader }: AdaptSiteInput): SiteDraft {
  const warnings: Record<string, string> = {};
  const alternatives: Record<string, FieldCandidate[]> = {};
  const passkey = selectCandidate('passkey', snapshot);
  const hdaArea = isHDAreaAddress(snapshot.origin);
  const cookie = detection.id === 'mtorrent' || detection.id === 'piggo' || hdaArea ? '' : cookieHeader;
  let mTorrentUid = '';
  let mTorrentPasskey = '';
  let webToken = '';
  let webDeviceId = '';
  let webVisitorId = '';
  let token = '';

  if (detection.id === 'mtorrent') {
    const uid = selectCandidate('uid', snapshot);
    const loginToken = selectCandidate('webToken', snapshot);
    const deviceId = selectCandidate('webDeviceId', snapshot);
    const visitorId = selectCandidate('webVisitorId', snapshot);
    mTorrentUid = uid.value;
    webToken = loginToken.value;
    webDeviceId = deviceId.value;
    webVisitorId = visitorId.value;
    // 这个字段导出时叫 mtUid（payload.ts），validateDraft 也只收数字 uid——
    // 所以这里放**用户 id**，不是 JWT 里那个 32 位 passkey（它只用于拼下载直链，
    // 检索走 Cookie + x-api-key，用不到）。JWT 里解出的 uid 优先，取不到再退回链接/存储里的。
    const creds = mTeamCookieCreds(snapshot);
    mTorrentPasskey = creds.uid || mTorrentUid;
    token = '';
    addSelectionMetadata('passkey', 'UID', uid, warnings, alternatives);
    addSelectionMetadata('webToken', 'Auth（可选）', loginToken, warnings, alternatives);
    addSelectionMetadata('webDeviceId', 'DID（可选）', deviceId, warnings, alternatives);
    addSelectionMetadata('webVisitorId', 'VID（可选）', visitorId, warnings, alternatives);
    // 登录 Cookie（tp）是 HttpOnly，document.cookie 读不到，必须由扩展的 Cookie API 提供；
    // 两项都空说明本次读取没拿到登录态，此时任何 passkey 都是猜的，直接说清楚怎么补救
    if (!mTorrentUid && !mTorrentPasskey) {
      warnings.passkey = '未获取 M-Team 登录信息：请在 pt/kp/tp.m-team.cc 登录后重新读取站点';
    }
    warnings.token = 'M-Team 检索需要 API Key：控制台 → 实验室 → 创建 API Key，填到上方「Token / API Key」';
  }

  if (detection.id === 'piggo') {
    // Piggo's laboratory API uses a dedicated access token created in the
    // account center; the legacy browser session token is not an API key.
    warnings.token = '请在猪猪个人中心创建存取令牌，再粘贴到上方「存取令牌」';
  }

  if (hdaArea) warnings.token = 'HDArea 使用 API Key：控制面板 → 安全设定 → API Key 存取令牌管理；读取需 read 权限，下载需 download 权限';

  if (!cookie && detection.id !== 'unknown' && detection.id !== 'piggo' && !hdaArea) warnings.cookie ??= '未自动获取 Cookie';
  if (detection.id !== 'mtorrent' && detection.id !== 'piggo' && !hdaArea) {
    if (passkey.needsConfirmation) warnings.passkey = 'Passkey 存在多个候选，请确认';
    if (passkey.alternatives.length > 0) alternatives.passkey = passkey.alternatives;
  }

  const name = detection.id === 'tnode' ? 'ZhuQue' : siteName(snapshot, detection.id);
  const categories = extractSiteCategories(snapshot);
  const pageTags = mapCategoriesToTags(categories);
  const ptdRecord = findPtdSite(snapshot.host);
  const ptdTags = ptdRecord ? ptdSiteTags(ptdRecord) : [];
  // 页面自身分类推得的标签与 PT-depiler 档案标签取并集：页面读不到分类时由档案兜底
  const siteTags = mergeSiteTags(pageTags, ptdTags);
  const ptd = ptdRecord
    ? { site: ptdRecord, tags: ptdTags, architectureHint: ptdArchitectureHint(ptdRecord) }
    : undefined;
  // 识别不到架构（或只能落到 private/unknown）时，用档案里的站点名，比裸 host 可读
  const resolvedName = ptdRecord && (detection.id === 'unknown' || detection.id === 'private')
    ? ptdRecord.name
    : name;
  return {
    architecture: detection.id,
    scheme: schemeMap[detection.id] ?? null,
    name: resolvedName,
    address: siteAddress(detection.id, snapshot),
    cookie,
    webToken: webToken || null,
    webDeviceId: webDeviceId || null,
    webVisitorId: webVisitorId || null,
    pages: extractTorrentPages(detection.id, snapshot),
    passkey: detection.id === 'mtorrent'
      ? mTorrentPasskey || null
      : independentHtml.has(detection.id) || detection.id === 'piggo' || hdaArea || detection.id === 'rousi' || detection.id === 'yema' || detection.id === 'cola' || detection.id === 'sunnypt' || detection.id === 'gazelle' || detection.id === 'unit3d' || detection.id === 'btitracker' || detection.id === 'private' || detection.id === 'beyondhd'
        ? null
        : passkey.value || null,
    userAgent: snapshot.userAgent || null,
    importUserAgent: true,
    tags: siteTags.length > 0 ? siteTags.join(',') : null,
    downloadTags: name,

    token: token || null,
    ptd,


    fieldWarnings: warnings,
    alternatives,
  };
}
