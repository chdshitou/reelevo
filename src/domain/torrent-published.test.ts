import { describe, expect, it } from 'vitest';
import { parseSearchResults } from './site-query';
import type { StoredSite } from './site-store';
import { torrentPublishedAt } from './torrent-published';
function row(markup: string): Element { return new DOMParser().parseFromString(`<table>${markup}</table>`, 'text/html').querySelector('tr')!; }
describe('资源发布时间', () => {
 it('Audiences 影视资源行读取 time，保留源时区', () => {
  const node = row('<tr data-added="1796740641"><th><a href="details.php?id=756011">Clayface</a></th><td><time class="mc-date" datetime="2026-12-08T22:37:21+08:00" title="2026-12-08 22:37:21">2026-12-08</time></td></tr>');
  expect(torrentPublishedAt(node)).toBe('2026-12-08T22:37:21+08:00');
 });
 it('NexusPHP 相对日期从子节点 title 读取，兼容日期时间换行', () => {
  expect(torrentPublishedAt(row('<tr><td><a href="details.php?id=1">片名</a></td><td><span title="2026-12-08&#10;22:37:21">2小时前</span></td></tr>'))).toBe('2026-12-08T22:37:21');
 });
 it('Audiences 搜索解析将时间提示传递到资源记录', () => {
  const site = { id: 'aud', name: 'Audiences', address: 'https://audiences.me', architecture: 'nexusphp' } as StoredSite;
  const html = '<table><tr><td><table class="torrentname"><tr><td><a href="details.php?id=756011" title="Clayface 2026 2160p WEB-DL">Clayface</a></td></tr></table></td><td><span title="2026-12-08 22:37:21">2小时前</span></td><td>18.73 GB</td><td>168</td><td>7</td></tr></table>';
  expect(parseSearchResults(site, html)[0]?.publishedAt).toBe('2026-12-08T22:37:21');
 });
 it('标题中的日期和免费截止时间不当作发布时间', () => {
  expect(torrentPublishedAt(row('<tr><td><a href="details.php?id=1" title="Movie 2026-10-19">Movie</a><span title="2026-12-12 08:00:00">免费截止</span></td><td>18 GB</td></tr>'))).toBeUndefined();
 });
 it('Audiences data-added 时间戳作兜底', () => {
  const value = torrentPublishedAt(row('<tr data-added="1796740641"><td>18 GB</td></tr>'));
  expect(Date.parse(value!)).toBe(1796740641000);
 });
});
