import type { SearchHit } from './site-query';

export function searchDownloadLinks(html: string, detailUrl: string): string[] {
  const detail = new URL(detailUrl);
  const torrentId = detail.searchParams.get('torrentid') ?? detail.hash.match(/^#torrent(\d+)$/)?.[1];
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const links = new Set<string>();
  for (const anchor of doc.querySelectorAll('a[href], input#download_link[value]')) {
    try {
      const url = new URL(anchor.getAttribute('href') ?? anchor.getAttribute('value')!, detail);
      if (url.origin !== detail.origin || !/^https?:$/.test(url.protocol)) continue;
      if (!/(?:^|\/)(?:download|down|dl|get_torrent)\.php$|\.torrent$|\/(?:download|download_torrent)(?:\/|$)/i.test(url.pathname)
        && url.searchParams.get('action') !== 'download') continue;
      // Gazelle 站（GPW / HD-F 等）常并列 [DL | FL]，其中 FL 带 usetoken=1 会消耗免费令牌，排除之
      if (url.searchParams.get('usetoken') === '1') continue;
      if (torrentId) {
        const downloadId = url.searchParams.get('id') ?? url.searchParams.get('torrentid')
          ?? url.pathname.match(/\/(?:download|download_torrent)\/(\d+)/)?.[1];
        if (downloadId !== torrentId) continue;
      }
      links.add(url.href);
    } catch { continue; }
  }
  return [...links];
}

export function isEmpResult(hit: SearchHit): boolean {
  try {
    return /(^|\.)(empornium\.(?:is|me|rs|sx)|emparadise\.rs)$/.test(new URL(hit.link).hostname);
  } catch { return false; }
}

export function validateTorrentBytes(bytes: Uint8Array): void {
  if (bytes.length === 0 || bytes.length > 20_000_000 || bytes[0] !== 100 || bytes[bytes.length - 1] !== 101) {
    throw new Error('下载响应不是有效种子，可能登录已失效或被站点拦截');
  }
  let offset = 0;
  let hasInfo = false;
  const decoder = new TextDecoder();
  const parse = (depth: number): void => {
    if (depth > 100 || offset >= bytes.length) throw new Error('种子文件结构无效');
    const marker = bytes[offset]!;
    if (marker === 100 || marker === 108) {
      offset += 1;
      while (bytes[offset] !== 101) {
        if (marker === 100) {
          const start = offset;
          if (bytes[offset]! < 48 || bytes[offset]! > 57) throw new Error('种子字典无效');
          parse(depth + 1);
          if (depth === 0 && decoder.decode(bytes.subarray(start, offset)) === '4:info' && bytes[offset] === 100) hasInfo = true;
        }
        parse(depth + 1);
      }
      offset += 1;
    } else if (marker === 105) {
      const end = bytes.indexOf(101, offset + 1);
      if (end < 0 || !/^(?:0|-?[1-9]\d*)$/.test(decoder.decode(bytes.subarray(offset + 1, end)))) throw new Error('种子整数无效');
      offset = end + 1;
    } else {
      const end = bytes.indexOf(58, offset);
      const raw = decoder.decode(bytes.subarray(offset, end));
      if (end < 0 || !/^(?:0|[1-9]\d*)$/.test(raw)) throw new Error('种子字符串无效');
      offset = end + 1 + Number(raw);
      if (!Number.isSafeInteger(offset) || offset > bytes.length) throw new Error('种子文件不完整');
    }
  };
  parse(0);
  if (offset !== bytes.length || !hasInfo) throw new Error('种子文件缺少有效 info 字典');
}
