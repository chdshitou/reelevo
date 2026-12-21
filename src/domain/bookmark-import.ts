/**
 * 书签 HTML 批量导入（Safari 友好的零权限通道）：
 * 用户在 Safari「文件 → 导出书签」得到 Netscape 格式 .html，上传后解析其中
 * 的链接，交给 matchCandidates 与 PT-depiler 站点目录比对。
 */

import type { BrowserEntry } from './site-import';

const ANCHOR_RE = /<a\b[^>]*\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;

function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x?[0-9a-f]+;/gi, '');
}

/** 用 DOMParser 解析（首选，稳） */
function parseWithDom(html: string): BrowserEntry[] {
  if (typeof DOMParser === 'undefined') return [];
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const anchors = Array.from(doc.querySelectorAll('a[href]'));
  return anchors
    .map((anchor) => ({ url: anchor.getAttribute('href') ?? '', title: (anchor.textContent ?? '').trim() }))
    .filter((entry) => /^https?:\/\//i.test(entry.url));
}

/** 正则兜底（无 DOMParser 或解析不到链接时） */
function parseWithRegex(html: string): BrowserEntry[] {
  const entries: BrowserEntry[] = [];
  let match: RegExpExecArray | null;
  ANCHOR_RE.lastIndex = 0;
  while ((match = ANCHOR_RE.exec(html)) !== null) {
    const url = decodeEntities(match[2] ?? match[3] ?? match[4] ?? '');
    const title = decodeEntities(stripTags(match[5] ?? ''));
    if (/^https?:\/\//i.test(url)) entries.push({ url, title });
  }
  return entries;
}

/** 解析书签 HTML → 浏览条目（全部标记为来自收藏夹） */
export function parseBookmarkHtml(html: string): BrowserEntry[] {
  if (!html || !html.trim()) return [];
  const viaDom = parseWithDom(html);
  const entries = viaDom.length > 0 ? viaDom : parseWithRegex(html);
  const seen = new Set<string>();
  const result: BrowserEntry[] = [];
  for (const entry of entries) {
    let key = entry.url;
    try { key = new URL(entry.url).href; } catch { /* 用原始 url */ }
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ url: entry.url, title: entry.title, fromBookmark: true });
  }
  return result;
}
