import { afterEach, describe, expect, it, vi } from 'vitest';
import { openSite } from './open-site';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('打开站点标签页', () => {
  it('只打开标签页，不注入返回按钮或注册加载监听', async () => {
    const create = vi.fn(async () => ({ id: 1 }));
    const executeScript = vi.fn();
    const addListener = vi.fn();
    vi.stubGlobal('chrome', { tabs: { create, onUpdated: { addListener } }, scripting: { executeScript } });
    openSite('https://pt.example.com');
    expect(create).toHaveBeenCalledWith({ url: 'https://pt.example.com' });
    expect(executeScript).not.toHaveBeenCalled();
    expect(addListener).not.toHaveBeenCalled();
  });

  it('标签页 API 失败时回退浏览器打开', async () => {
    vi.stubGlobal('chrome', { tabs: { create: vi.fn(async () => { throw new Error('unavailable'); }) } });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    openSite('https://pt.example.com');
    await vi.waitFor(() => { expect(open).toHaveBeenCalledWith('https://pt.example.com', '_blank', 'noopener'); });
  });
});
