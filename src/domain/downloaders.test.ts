import { describe, expect, it, vi } from 'vitest';
import {
  base64ToBytes,
  createServerId,
  extractTorrentLinks,
  mergeServersById,
  parseServers,
  pushTorrent,
  pushTorrentToMany,
  resolveFloatPushTarget,
  serializeServers,
  testConnection,
  type DownloaderServer,
  type HttpResponse,
} from './downloaders';

const TORRENT_B64 = Buffer.from('d8:announce3:foo4:infod6:lengthi0eee').toString('base64');

function res(partial: Partial<HttpResponse> & { status: number }): HttpResponse {
  const status = partial.status;
  return {
    status,
    ok: partial.ok ?? (status >= 200 && status < 300),
    text: partial.text ?? '',
    getHeader: partial.getHeader ?? (() => null),
  };
}

const qbit: DownloaderServer = { id: 'q1', kind: 'qbittorrent', name: 'QB', url: 'http://127.0.0.1:8080/', username: 'admin', password: 'secret' };
const trans: DownloaderServer = { id: 't1', kind: 'transmission', name: 'TR', url: 'http://127.0.0.1:9091', username: 'u', password: 'p' };
const aria: DownloaderServer = { id: 'a1', kind: 'aria2', name: 'AR', url: 'http://127.0.0.1:6800/jsonrpc', secret: 'tok' };

describe('base64ToBytes', () => {
  it('解码 base64 并容忍 data 前缀与空白', () => {
    const bytes = base64ToBytes('data:application/x-bittorrent;base64,' + TORRENT_B64);
    expect(Buffer.from(bytes).toString()).toBe('d8:announce3:foo4:infod6:lengthi0eee');
  });
});

describe('qBittorrent 推送', () => {
  it('旧分类/标签配置写入用户 tags，不再写入 category；逗号分隔去重并保留中文', async () => {
    const http = vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith('/add')) {
        const form = init.body as FormData;
        expect(form.get('tags')).toBe('电影,PT 资源,收藏');
        expect(form.has('category')).toBe(false);
      }
      return res({ status: 200, text: 'Ok.' });
    });
    expect((await pushTorrent({ ...qbit, category: ' 电影, PT 资源，电影,收藏 ' }, { base64: TORRENT_B64 }, http)).ok).toBe(true);
    expect(http).toHaveBeenCalledTimes(2);
  });
  it('单次标签覆盖默认标签，显式空字符串不发送标签', async () => {
    const sent: Array<FormDataEntryValue | null> = [];
    const http = vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith('/add')) sent.push((init.body as FormData).get('tags'));
      return res({ status: 200, text: 'Ok.' });
    });
    await pushTorrent({ ...qbit, category: '默认' }, { base64: TORRENT_B64, category: '本次' }, http);
    await pushTorrent({ ...qbit, category: '默认' }, { base64: TORRENT_B64, category: '' }, http);
    expect(sent).toEqual(['本次', null]);
  });
  it('先登录再上传，均返回 Ok. 视为成功', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const http = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith('/auth/login')) return res({ status: 200, text: 'Ok.' });
      return res({ status: 200, text: 'Ok.' });
    });
    const result = await pushTorrent(qbit, { base64: TORRENT_B64, category: 'pt' }, http);
    expect(result).toEqual({ serverId: 'q1', ok: true, message: '已推送' });
    expect(calls[0]!.url).toBe('http://127.0.0.1:8080/api/v2/auth/login');
    expect(String(calls[0]!.init.body)).toContain('username=admin');
    expect(calls[1]!.url).toBe('http://127.0.0.1:8080/api/v2/torrents/add');
    expect(calls[1]!.init.body).toBeInstanceOf(FormData);
  });

  it('登录失败即返回，不再上传', async () => {
    const http = vi.fn(async () => res({ status: 403, text: 'Fails.' }));
    const result = await pushTorrent(qbit, { base64: TORRENT_B64 }, http);
    expect(result.ok).toBe(false);
    expect(result.message).toContain('登录失败');
    expect(http).toHaveBeenCalledOnce();
  });

  it('下载器返回 Fails. 视为已存在', async () => {
    const http = vi.fn(async (url: string) => res({ status: 200, text: url.endsWith('login') ? 'Ok.' : 'Fails.' }));
    const result = await pushTorrent(qbit, { base64: TORRENT_B64 }, http);
    expect(result.ok).toBe(false);
    expect(result.message).toContain('已存在');
  });

  it('兼容群晖等 qBittorrent 5.x 登录/推种返回 HTTP 204 无响应体', async () => {
    const http = vi.fn(async (url: string) => {
      if (url.endsWith('/auth/login')) return res({ status: 204, text: '' });
      if (url.endsWith('/app/version')) return res({ status: 200, text: 'v5.2.4' });
      return res({ status: 204, text: '' });
    });
    const tested = await testConnection(qbit, http);
    expect(tested).toEqual({ ok: true, message: 'qBittorrent v5.2.4' });
    const pushed = await pushTorrent(qbit, { base64: TORRENT_B64 }, http);
    expect(pushed).toEqual({ serverId: 'q1', ok: true, message: '已推送' });
  });
});

describe('Transmission 推送', () => {
  it('添加成功后只对新增 ID 设置 labels，兼容标签设置阶段会话过期', async () => {
    const methods: string[] = [];
    const http = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      methods.push(body.method);
      if (body.method === 'torrent-add') return res({ status: 200, text: JSON.stringify({ result: 'success', arguments: { 'torrent-added': { id: 42 } } }) });
      expect(body.arguments).toEqual({ ids: [42], labels: ['电影', 'PT'] });
      if (!(init.headers as Headers).get('X-Transmission-Session-Id')) return res({ status: 409, getHeader: () => 'new-session' });
      return res({ status: 200, text: '{"result":"success"}' });
    });
    const result = await pushTorrent({ ...trans, category: '电影,PT,电影' }, { base64: TORRENT_B64 }, http);
    expect(result).toEqual({ serverId: trans.id, ok: true, message: '已推送' });
    expect(methods).toEqual(['torrent-add', 'torrent-set', 'torrent-set']);
  });
  it('标签不支持或请求失败时说明种子已添加，不误报下载失败诱导重复添加', async () => {
    const http = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      if (body.method === 'torrent-add') return res({ status: 200, text: '{"result":"success","arguments":{"torrent-added":{"id":42}}}' });
      throw new Error('network');
    });
    const result = await pushTorrent({ ...trans, category: '电影' }, { base64: TORRENT_B64 }, http);
    expect(result.ok).toBe(true);
    expect(result.message).toContain('种子已添加，但用户标签设置失败');
    expect(http).toHaveBeenCalledTimes(2);
  });
  it('重复种子不修改现有标签', async () => {
    const http = vi.fn(async () => res({ status: 200, text: '{"result":"success","arguments":{"torrent-duplicate":{"id":42}}}' }));
    const result = await pushTorrent({ ...trans, category: '电影' }, { base64: TORRENT_B64 }, http);
    expect(result.ok).toBe(false);
    expect(http).toHaveBeenCalledTimes(1);
  });
  it('409 时读取 Session-Id 并重试', async () => {
    let seenSession = '';
    const http = vi.fn(async (_url: string, init: RequestInit) => {
      const headers = init.headers as Headers;
      seenSession = headers.get('X-Transmission-Session-Id') ?? '';
      if (!seenSession) return res({ status: 409, getHeader: (n) => (n.toLowerCase() === 'x-transmission-session-id' ? 'ABC123' : null) });
      return res({ status: 200, text: JSON.stringify({ result: 'success', arguments: {} }) });
    });
    const result = await pushTorrent(trans, { base64: TORRENT_B64 }, http);
    expect(result.ok).toBe(true);
    expect(seenSession).toBe('ABC123');
    expect(http).toHaveBeenCalledTimes(2);
  });

  it('重复种子给出提示', async () => {
    const http = vi.fn(async () => res({ status: 200, text: JSON.stringify({ result: 'success', arguments: { 'torrent-duplicate': { id: 1, name: 'x' } } }) }));
    const result = await pushTorrent(trans, { base64: TORRENT_B64 }, http);
    expect(result.ok).toBe(false);
    expect(result.message).toContain('已存在');
  });
});

describe('Aria2 推送', () => {
  it('不支持标签时给出说明，不悄悄声称标签已设置', async () => {
    const http = vi.fn(async () => res({ status: 200, text: '{"result":"gid"}' }));
    const result = await pushTorrent({ ...aria, category: '电影' }, { base64: TORRENT_B64 }, http);
    expect(result.ok).toBe(true);
    expect(result.message).toContain('Aria2 不支持用户标签');
  });
  it('成功返回已推送', async () => {
    const http = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      expect(body.method).toBe('aria2.addTorrent');
      expect(body.params[0]).toBe('token:tok');
      return res({ status: 200, text: JSON.stringify({ result: 'gid-1' }) });
    });
    const result = await pushTorrent(aria, { base64: TORRENT_B64 }, http);
    expect(result).toEqual({ serverId: 'a1', ok: true, message: '已推送' });
  });

  it('RPC 错误回传消息', async () => {
    const http = vi.fn(async () => res({ status: 200, text: JSON.stringify({ error: { message: 'bad token' } }) }));
    const result = await pushTorrent(aria, { base64: TORRENT_B64 }, http);
    expect(result.ok).toBe(false);
    expect(result.message).toBe('bad token');
  });
});

describe('并发推送', () => {
  it('逐个返回结果', async () => {
    const http = vi.fn(async (url: string) => res({ status: 200, text: url.includes('8080') ? 'Ok.' : JSON.stringify({ result: 'gid' }) }));
    const results = await pushTorrentToMany([qbit, aria], { base64: TORRENT_B64 }, http);
    expect(results.map((r) => r.serverId)).toEqual(['q1', 'a1']);
    expect(results.every((r) => r.ok)).toBe(true);
  });
});

describe('连接测试', () => {
  it('qBittorrent 返回版本号', async () => {
    const http = vi.fn(async (url: string) => res({ status: 200, text: url.endsWith('version') ? 'v4.6.0' : 'Ok.' }));
    const result = await testConnection(qbit, http);
    expect(result.ok).toBe(true);
    expect(result.message).toContain('4.6.0');
  });

  it('Aria2 无 secret 也能测', async () => {
    const http = vi.fn(async (_url: string, init: RequestInit) => {
      expect(JSON.parse(String(init.body)).params[0]).toBe('token:');
      return res({ status: 200, text: JSON.stringify({ result: { version: '1.36.0' } }) });
    });
    const result = await testConnection({ ...aria, secret: undefined }, http);
    expect(result.ok).toBe(true);
    expect(result.message).toContain('1.36.0');
  });

  it('异常被捕获为失败', async () => {
    const http = vi.fn(async () => { throw new Error('网络不通'); });
    const result = await testConnection(qbit, http);
    expect(result).toEqual({ ok: false, message: '网络不通' });
  });
});

describe('种子链接提取', () => {
  it('提取 .torrent 与 download.php 链接并转绝对 URL', () => {
    const html = `
      <a href="/download.php?id=123&passkey=abc">下载</a>
      <a href="https://other.example/file.torrent">外部</a>
      <a href="/torrents/456/download">Unit3D</a>
      <a href="/about">无关</a>`;
    const links = extractTorrentLinks(html, 'https://pt.example/torrents.php');
    expect(links).toContain('https://pt.example/download.php?id=123&passkey=abc');
    expect(links).toContain('https://other.example/file.torrent');
    expect(links).toContain('https://pt.example/torrents/456/download');
    expect(links.some((l) => l.includes('/about'))).toBe(false);
  });

  it('非法 base 返回空', () => {
    expect(extractTorrentLinks('<a href="/x.torrent">', 'not-a-url')).toEqual([]);
  });
});

describe('存储解析', () => {
  it('坏数据容错为空数组', () => {
    expect(parseServers(null)).toEqual([]);
    expect(parseServers('{oops')).toEqual([]);
    expect(parseServers(JSON.stringify([{ foo: 1 }]))).toEqual([]);
  });

  it('合法数据往返一致', () => {
    const servers = [qbit, trans, aria];
    expect(parseServers(serializeServers(servers))).toEqual(servers);
  });

  it('生成唯一 id', () => {
    expect(createServerId()).not.toBe(createServerId());
  });
});

describe('mergeServersById', () => {
  it('只合并不存在的下载器 ID', () => {
    const merged = mergeServersById([qbit], [trans, { ...qbit, name: '重复' }]);
    expect(merged.added).toBe(1);
    expect(merged.servers).toHaveLength(2);
    expect(merged.servers[0]?.name).toBe('QB');
  });

  it('没有可合并项时返回原列表', () => {
    const merged = mergeServersById([qbit], [qbit]);
    expect(merged.added).toBe(0);
    expect(merged.servers).toHaveLength(1);
  });
});

describe('resolveFloatPushTarget', () => {
  it('无下载器时返回 no-server', () => {
    expect(resolveFloatPushTarget([])).toEqual({ kind: 'no-server' });
  });

  it('单下载器且无多目录冲突时直接自动推送', () => {
    expect(resolveFloatPushTarget([qbit])).toEqual({ kind: 'auto', server: qbit, directory: '' });
    const oneDir = { ...qbit, directories: [{ name: '电影', path: '/movies' }] };
    expect(resolveFloatPushTarget([oneDir])).toEqual({ kind: 'auto', server: oneDir, directory: '/movies' });
  });

  it('多下载器但设置了默认下载器时自动选中默认下载器', () => {
    const defTrans = { ...trans, isDefault: true, defaultDirectory: '/tv' };
    expect(resolveFloatPushTarget([qbit, defTrans])).toEqual({
      kind: 'auto',
      server: defTrans,
      directory: '/tv',
    });
  });

  it('多下载器且未设置默认下载器时要求手动选择', () => {
    expect(resolveFloatPushTarget([qbit, trans])).toEqual({
      kind: 'need-selection',
      reason: 'multiple-servers',
      serverId: qbit.id,
      directory: '',
    });
  });

  it('多目录且未设置默认目录时要求手动选择目录，设了默认目录则自动使用', () => {
    const multiDirNoDefault: DownloaderServer = {
      ...qbit,
      directories: [
        { name: '电影', path: '/movies' },
        { name: '剧集', path: '/tv' },
      ],
    };
    expect(resolveFloatPushTarget([multiDirNoDefault])).toEqual({
      kind: 'need-selection',
      reason: 'multiple-directories',
      serverId: qbit.id,
      directory: '',
    });

    const multiDirWithDefault: DownloaderServer = {
      ...multiDirNoDefault,
      defaultDirectory: '/movies',
    };
    expect(resolveFloatPushTarget([multiDirWithDefault])).toEqual({
      kind: 'auto',
      server: multiDirWithDefault,
      directory: '/movies',
    });
  });
});
