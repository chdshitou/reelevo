import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { torrentCompleted, torrentTimestamp } from './torrent-fields';
import { parseSearchResults } from './site-query';
import { parseGazelleBrowse, parseGgnBrowse } from './gazelle-json';
import { parseExtendedJsonSearch } from './site-adapters';
import { parseTorrentleechSearch } from './torrentleech-json';
import type { StoredSite } from './site-store';
const site = (architecture = 'gazelle') => ({ id: 's', name: '测试', address: 'https://example.test', architecture } as StoredSite);
describe('搜索完成数及发布时间（仅离线响应）', () => {
 it('PTP 本地 PageData 样本的完成数与英文时间传到最终资源', () => {
  const html = readFileSync('test/fixtures/search-gazelle-pdp-pagedata.html', 'utf8');
  expect(parseSearchResults(site(), html)[0]).toMatchObject({ completed: '35', publishedAt: '2023-03-23T17:43:00' });
 });
 it('Gazelle 分组取每粒种子的 snatches/time，不能取影片汇总数/日期', () => {
  const hits = parseGazelleBrowse(site(), {status:'success', response:{results:[{groupId:1,groupName:'Movie',totalSnatched:999,groupTime:'2020-01-01',torrents:[{torrentId:2,snatches:0,time:'2026-12-01 10:20:30'},{torrentId:3}]}]}});
  expect(hits[0]).toMatchObject({completed:'0',publishedAt:'2026-12-01T10:20:30'});
  expect(hits[1]?.completed).toBeUndefined();
  expect(hits[1]?.publishedAt).toBeUndefined();
 });
 it('Gazelle 平铺与 GGn 读取自身字段，忽略用户已下载标记', () => {
  const flat = parseGazelleBrowse(site(), {status:'success',response:{results:[{groupId:1,groupName:'Movie',torrentId:2,snatches:12,time:'2026-01-02',hasSnatched:true}]}});
  expect(flat[0]).toMatchObject({completed:'12',publishedAt:'2026-01-02'});
  const hits = parseGgnBrowse(site(), {status:'success',response:{1:{Torrents:{2:{ID:'2',GroupID:'1',ReleaseTitle:'Game',Size:'1000',Snatched:0,Time:'2026-01-02 01:02:03',IsSnatched:true}}}}});
  expect(hits[0]).toMatchObject({completed:'0',publishedAt:'2026-01-02T01:02:03'});
 });
 it.each([
  { status:{timesCompleted:0},createdDate:'2026-12-01 10:20:30' },
  { times_completed:'0',created_at:'2026-12-01T10:20:30' },
  { snatched:'0',uploaded_at:'2026-12-01T10:20:30' },
 ])('扩展架构保留零及嵌套完成数字段 %j', fields => {
  const hits = parseExtendedJsonSearch(site('mtorrent'), {data:[{id:1,name:'Movie',size:1024,...fields}]});
  expect(hits[0]).toMatchObject({completed:'0',publishedAt:'2026-12-01T10:20:30'});
 });
 it('TorrentLeech 的 addedTimestamp 支持秒级时间戳', () => {
  const hits = parseTorrentleechSearch(site(), {torrentList:[{fid:'2',name:'Movie',completed:0,addedTimestamp:1796740641}]});
  expect(hits[0]?.completed).toBe('0');
  expect(Date.parse(hits[0]!.publishedAt!)).toBe(1796740641000);
 });
 it.each(['完成数','Snatched','Completed','C','Got','<img title="完成" src="done.png">'])('HTML 表头 %s 按列取数，不影响做种/下载', label => {
  const html = `<table><tr><th>名称</th><th>Size</th><th>Seeders</th><th>Leechers</th><th>${label}</th><th>Added</th></tr><tr><td><a href="details.php?id=1">Movie</a></td><td>2 GB</td><td>8</td><td>3</td><td>1,234</td><td><span title="2026-12-01 10:20:30">3小时前</span></td></tr></table>`;
  expect(parseSearchResults(site('nexusphp'),html)[0]).toMatchObject({completed:'1234',seeders:'8',leechers:'3',publishedAt:'2026-12-01T10:20:30'});
 });
 it.each([
  ['hdbits','hdbits','HDBits','17','2025-05-01T11:04:34'],
  ['unit3d-blutopia','unit3d','Unit3D','116','2026-11-07T10:46:19'],
  ['xbtit-hdtorrents','btitracker','XBTIT','106','2026-11-07'],
  ['nexusphp-chdbits','nexusphp','NexusPHP','3','2026-11-06T22:09:36'],
  ['nexusphp-hdchina','nexusphp','NexusPHP','69','2026-10-05T21:59:21'],
  ['karagarga','karagarga','KaraGarga','25','2009-05-31'],
 ])('本地 %s 样本的完成数和日期进入资源列表', (name,architecture,schema,completed,publishedAt) => {
  const target = {...site(architecture),address: name === 'karagarga' ? 'https://karagarga.in' : 'https://example.test',meta:{schema}} as StoredSite;
  const hits = parseSearchResults(target,readFileSync(`test/fixtures/search-${name}.html`,'utf8'));
  expect(hits[0]).toMatchObject({completed,publishedAt});
 });
 it('FileList div 布局的完成数和绝对时间', () => {
  const html='<div><div class="colhead">Name</div><div class="colhead">Size</div><div class="colhead">Seeders</div><div class="colhead">Leechers</div><div class="colhead">Completed</div><div class="colhead">Added</div><div class="torrentrow"><div><a href="details.php?id=1">Movie</a></div><div>2 GB</div><div>8</div><div>3</div><div>0</div><div title="2026-12-01 10:20:30">3小时前</div></div></div>';
  expect(parseSearchResults(site('nexusphp'),html)[0]).toMatchObject({completed:'0',publishedAt:'2026-12-01T10:20:30'});
 });
 it('IPT 本地推荐区不含完成数/绝对日期时保持缺失', () => {
  const hits=parseSearchResults(site('iptorrents'),readFileSync('test/fixtures/search-iptorrents.html','utf8'));
  expect(hits.length).toBeGreaterThan(0);
  expect(hits.every(hit=>hit.completed===undefined && hit.publishedAt===undefined)).toBe(true);
 });
 it('没有明确完成列时不把下载人数当完成数', () => {
  const html='<table><tr><td><a href="details.php?id=1">Movie</a></td><td>2 GB</td><td>8</td><td>3</td></tr></table>';
  expect(parseSearchResults(site('nexusphp'),html)[0]?.completed).toBeUndefined();
 });
 it('计数拒绝布尔、负数、日期及状态文本', () => {
  for (const value of [true,false,-1,'-1','1.2','2026-01-02','已下载 1',null]) expect(torrentCompleted(value)).toBeUndefined();
  expect(torrentCompleted('1,234')).toBe('1234');
  expect(torrentCompleted(0)).toBe('0');
 });
 it('日期支持秒/毫秒、时区与毫秒，拒绝相对时间及无效日期', () => {
  expect(torrentTimestamp(1796740641000)).toBe(torrentTimestamp(1796740641));
  expect(torrentTimestamp('2026-12-08T22:37:21.123+08:00')).toBe('2026-12-08T22:37:21.123+08:00');
  for (const value of ['2026','2 hours ago','2026-02-30','2026-01-01 24:00:00',true,0]) expect(torrentTimestamp(value)).toBeUndefined();
 });
});
