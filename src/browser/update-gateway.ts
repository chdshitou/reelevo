import {
  parseGithubRelease,
  releaseRepoForPlatform,
  type UpdateReleaseInfo,
} from '../domain/update-check';

const UPDATE_CACHE_KEY = 'pocketEvo.updateCheck.v1';

export interface StoredUpdateCache {
  appVersion?: string | null;
  checkedAt: number | null;
  latest: UpdateReleaseInfo | null;
  dismissedVersion: string | null;
}

export async function loadUpdateCache(): Promise<StoredUpdateCache> {
  try {
    const stored = await chrome.storage.local.get(UPDATE_CACHE_KEY);
    const raw = stored[UPDATE_CACHE_KEY] as Partial<StoredUpdateCache> | undefined;
    if (!raw || typeof raw !== 'object') {
      return { appVersion: null, checkedAt: null, latest: null, dismissedVersion: null };
    }
    return {
      appVersion: typeof raw.appVersion === 'string' ? raw.appVersion : null,
      checkedAt: typeof raw.checkedAt === 'number' && Number.isFinite(raw.checkedAt) ? raw.checkedAt : null,
      latest: raw.latest && typeof raw.latest === 'object' && typeof raw.latest.version === 'string' ? raw.latest : null,
      dismissedVersion: typeof raw.dismissedVersion === 'string' ? raw.dismissedVersion : null,
    };
  } catch {
    return { appVersion: null, checkedAt: null, latest: null, dismissedVersion: null };
  }
}

export async function saveUpdateCache(cache: StoredUpdateCache): Promise<void> {
  try {
    await chrome.storage.local.set({ [UPDATE_CACHE_KEY]: cache });
  } catch {
    // 忽略存储写入异常
  }
}

export interface UpdateFetchOutcome {
  ok: boolean;
  latest: UpdateReleaseInfo | null;
  error: string | null;
  releasesUrl: string;
}

/** 请求 GitHub Releases 最新版本；超时与限流均优雅降级，不中断主界面 */
export async function fetchLatestRelease(isSafari: boolean): Promise<UpdateFetchOutcome> {
  const target = releaseRepoForPlatform(isSafari);
  try {
    const init: RequestInit = {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
    };
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      init.signal = AbortSignal.timeout(8000);
    }
    const response = await fetch(target.apiUrl, init);
    if (response.status === 404) {
      return { ok: true, latest: null, error: null, releasesUrl: target.releasesUrl };
    }
    if (!response.ok) {
      return { ok: false, latest: null, error: `检查失败（HTTP ${response.status}）`, releasesUrl: target.releasesUrl };
    }
    const payload = await response.json() as unknown;
    const latest = parseGithubRelease(payload, target.releasesUrl);
    if (!latest) {
      return { ok: false, latest: null, error: '未解析到有效版本号', releasesUrl: target.releasesUrl };
    }
    return { ok: true, latest, error: null, releasesUrl: target.releasesUrl };
  } catch (error) {
    const message = error instanceof Error ? error.message : '网络请求失败';
    return { ok: false, latest: null, error: message, releasesUrl: target.releasesUrl };
  }
}
