/**
 * 版本更新检查领域层（纯函数）：
 * 按平台映射 GitHub Releases 仓库、解析最新 Release、做 SemVer 比较与 24 小时节流判断。
 */

export interface UpdateReleaseInfo {
  version: string;
  tagName: string;
  name: string;
  notes: string;
  htmlUrl: string;
  publishedAt: string | null;
}

export interface ReleaseRepoTarget {
  owner: string;
  repo: string;
  apiUrl: string;
  releasesUrl: string;
}

export const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

export function releaseRepoForPlatform(isSafari: boolean): ReleaseRepoTarget {
  const owner = 'chdshitou';
  const repo = isSafari ? 'pocket-evo-safari' : 'pocket-evo-chrome';
  return {
    owner,
    repo,
    apiUrl: `https://api.github.com/repos/${owner}/${repo}/releases/latest`,
    releasesUrl: `https://github.com/${owner}/${repo}/releases/latest`,
  };
}

export function parseSemver(raw: string | null | undefined): [number, number, number] | null {
  if (!raw) return null;
  const match = raw.trim().match(/^v?(\d+)\.(\d+)\.(\d+)/i);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function compareSemver(left: string, right: string): number {
  const a = parseSemver(left);
  const b = parseSemver(right);
  if (!a || !b) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (a[i]! !== b[i]!) return a[i]! - b[i]!;
  }
  return 0;
}

export function isNewerVersion(remote: string | null | undefined, current: string | null | undefined): boolean {
  if (!remote || !current) return false;
  return compareSemver(remote, current) > 0;
}

export function shouldAutoCheckUpdate(lastCheckedAt: number | null | undefined, now = Date.now()): boolean {
  if (typeof lastCheckedAt !== 'number' || !Number.isFinite(lastCheckedAt) || lastCheckedAt <= 0) return true;
  return now - lastCheckedAt >= UPDATE_CHECK_INTERVAL_MS;
}

function summarizeNotes(body: string): string {
  const lines = body
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/^#{1,6}\s*/, '').replace(/^[-*]\s+/, '· ').trim())
    .filter((line) => line && !/^!\[/.test(line));
  const joined = lines.slice(0, 4).join('  ');
  return joined.length > 200 ? `${joined.slice(0, 199)}…` : joined;
}

export function parseGithubRelease(payload: unknown, fallbackUrl: string): UpdateReleaseInfo | null {
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as Record<string, unknown>;
  const tagName = typeof record.tag_name === 'string' ? record.tag_name.trim() : '';
  const parsed = parseSemver(tagName);
  if (!parsed) return null;
  const version = parsed.join('.');
  const name = typeof record.name === 'string' && record.name.trim() ? record.name.trim() : tagName;
  const body = typeof record.body === 'string' ? record.body : '';
  const htmlUrl = typeof record.html_url === 'string' && /^https?:\/\//i.test(record.html_url)
    ? record.html_url
    : fallbackUrl;
  const publishedAt = typeof record.published_at === 'string' && record.published_at.trim()
    ? record.published_at.trim()
    : null;
  return {
    version,
    tagName,
    name,
    notes: summarizeNotes(body),
    htmlUrl,
    publishedAt,
  };
}
