import { webcrypto } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decryptFullBackup, encryptFullBackup, parseFullBackup, serializeFullBackup } from './backup-crypto';

afterEach(() => vi.unstubAllGlobals());

describe('完整备份', () => {
  const storage = {
    'pocketEvo.sites': JSON.stringify([{ id: 'site_1', cookie: 'session=private-cookie', token: 'private-api-token' }]),
    'pocketEvo.tmdbKey': 'private-tmdb-key',
    'pocketEvo.theme': 'dark',
  };

  it('未加密文件保留全部设置和凭据，可直接导入', () => {
    const raw = serializeFullBackup(storage, 123);
    expect(raw).toContain('session=private-cookie');
    expect(parseFullBackup(raw)?.storage).toEqual(storage);
  });

  it('密码加密文件不暴露凭据，可用同一密码在其它安装恢复', async () => {
    vi.stubGlobal('crypto', webcrypto);
    const raw = await encryptFullBackup(storage, 'portable-password', 123);
    expect(raw).not.toContain('session=private-cookie');
    expect(raw).not.toContain('private-api-token');
    expect(raw).not.toContain('private-tmdb-key');
    expect((await decryptFullBackup(raw, 'portable-password'))?.storage).toEqual(storage);
    await expect(decryptFullBackup(raw, 'wrong-password')).rejects.toThrow('备份密码不正确');
  });
});
