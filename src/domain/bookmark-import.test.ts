import { describe, expect, it } from 'vitest';
import { parseBookmarkHtml } from './bookmark-import';

const NETSCAPE = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
  <DT><H3>PT</H3>
  <DL><p>
    <DT><A HREF="https://pt.sjtu.edu.cn/index.php">葡萄</A>
    <DT><A HREF="https://www.hdsky.me/torrents.php">天空</A>
    <DT><A HREF="https://google.com/">Google</A>
  </DL><p>
</DL><p>`;

describe('parseBookmarkHtml', () => {
  it('解析 Netscape 书签中的 http(s) 链接并去重', () => {
    const entries = parseBookmarkHtml(NETSCAPE);
    const urls = entries.map((e) => e.url);
    expect(urls).toContain('https://pt.sjtu.edu.cn/index.php');
    expect(urls).toContain('https://www.hdsky.me/torrents.php');
    expect(entries.every((e) => e.fromBookmark)).toBe(true);
    expect(entries.find((e) => e.url.includes('sjtu'))?.title).toBe('葡萄');
  });

  it('去重相同链接', () => {
    const dup = `<DL><DT><A HREF="https://pt.sjtu.edu.cn/">a</A><DT><A HREF="https://pt.sjtu.edu.cn/">b</A></DL>`;
    expect(parseBookmarkHtml(dup)).toHaveLength(1);
  });

  it('空内容/无链接返回空', () => {
    expect(parseBookmarkHtml('')).toEqual([]);
    expect(parseBookmarkHtml('<DL><DT><A HREF="ftp://x/">no</A></DL>')).toEqual([]);
  });
});
