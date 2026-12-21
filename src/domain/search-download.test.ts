import { describe, expect, it } from 'vitest';
import { defaultDownloader, defaultDownloadDirectory, parseServers, serializeServers, type DownloaderServer } from './downloaders';
import { searchDownloadLinks, validateTorrentBytes } from './search-download';

const server: DownloaderServer = { id: 'one', name: 'QB', kind: 'qbittorrent', url: 'http://localhost:8080' };

describe('一键下载目标选择', () => {
  it('唯一下载器自动选中；多个下载器仅使用明确且唯一的默认项', () => {
    expect(defaultDownloader([])).toBeUndefined();
    expect(defaultDownloader([server])).toBe(server);
    expect(defaultDownloader([server, { ...server, id: 'two' }])).toBeUndefined();
    expect(defaultDownloader([server, { ...server, id: 'two', isDefault: true }])?.id).toBe('two');
    expect(defaultDownloader([{ ...server, isDefault: true }, { ...server, id: 'two', isDefault: true }])).toBeUndefined();
  });
  it('无预设使用客户端默认；唯一目录自动选；多个目录要求选择，显式默认优先', () => {
    const directories = [{ name: '电影', path: '/movies' }, { name: '剧集', path: '/tv' }];
    expect(defaultDownloadDirectory(server)).toBe('');
    expect(defaultDownloadDirectory({ ...server, directories: directories.slice(0, 1) })).toBe('/movies');
    expect(defaultDownloadDirectory({ ...server, directories })).toBeNull();
    expect(defaultDownloadDirectory({ ...server, directories, defaultDirectory: '/default' })).toBe('/default');
    expect(defaultDownloadDirectory({ ...server, directories: [directories[0]!, directories[0]!] })).toBe('/movies');
  });
  it('默认下载器随现有配置持久化，旧配置不自动指定默认项', () => {
    expect(parseServers(serializeServers([{ ...server, isDefault: true }]))[0]?.isDefault).toBe(true);
    expect(parseServers(serializeServers([server]))[0]?.isDefault).toBeUndefined();
  });
});

describe('种子链接与响应校验', () => {
  it('不把详情页/announce 链接当成下载链接，只取所选 Gazelle 版本', () => {
    const links = searchDownloadLinks(`<a href="torrents.php?id=10">详情</a>
      <a href="torrents.php?action=download&id=11">DL</a><a href="torrents.php?action=download&id=12">DL</a>
      <a href="https://other.example/download.php?id=12">跨域</a><a href="announce.php?passkey=x">tracker</a>`,
    'https://pt.example/torrents.php?id=10&torrentid=12');
    expect(links).toEqual(['https://pt.example/torrents.php?action=download&id=12']);
  });
  it('兼容 FRDS 下载输入框，多个版本不自动取第一条', () => {
    expect(searchDownloadLinks('<input id="download_link" value="download.php?id=1&amp;passkey=key">', 'https://pt.example/details.php?id=1'))
      .toEqual(['https://pt.example/download.php?id=1&passkey=key']);
    expect(searchDownloadLinks('<a href="download.php?id=1">1</a><a href="download.php?id=2">2</a>', 'https://pt.example/torrents.php?id=3')).toHaveLength(2);
  });
  it('仅接受完整且含 info 字典的 bencode，拒绝登录 HTML 与截断响应', () => {
    const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
    expect(() => validateTorrentBytes(bytes('d4:infod6:lengthi0e4:name4:testee'))).not.toThrow();
    for (const text of ['<html>login</html>', 'd3:fooi1ee', 'd4:infod6:lengthi0e', 'd4:info3:bade', 'd4:infod4:name99:xe']) {
      expect(() => validateTorrentBytes(bytes(text))).toThrow();
    }
  });
});
