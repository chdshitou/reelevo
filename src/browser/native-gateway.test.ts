import { afterEach, describe, expect, it, vi } from 'vitest';
import { nativeHttpExecutor, nativeMessagingSupported, nativeFetch, runNativeSelfTest, sendNativeMessage } from './native-gateway';

afterEach(() => vi.unstubAllGlobals());

/** Chrome 形态：sendNativeMessage 返回 undefined，结果走回调 */
function stubCallbackStyle(handler: (message: unknown, respond: (value: unknown) => void) => void, lastError?: string): void {
  vi.stubGlobal('chrome', {
    runtime: {
      sendNativeMessage: vi.fn((_app: string, message: unknown, callback: (value: unknown) => void) => {
        handler(message, callback);
      }),
      get lastError() { return lastError ? { message: lastError } : undefined; },
    },
  });
}

/** Safari 形态：sendNativeMessage 返回 Promise */
function stubPromiseStyle(handler: (message: unknown) => unknown): void {
  vi.stubGlobal('chrome', {
    runtime: {
      sendNativeMessage: vi.fn(async (_app: string, message: unknown) => handler(message)),
    },
  });
}

describe('nativeMessagingSupported', () => {
  it('is true when runtime exposes sendNativeMessage', () => {
    stubCallbackStyle(() => {});
    expect(nativeMessagingSupported()).toBe(true);
  });

  it('is false without a runtime', () => {
    vi.stubGlobal('chrome', {});
    expect(nativeMessagingSupported()).toBe(false);
    vi.stubGlobal('chrome', undefined);
    expect(nativeMessagingSupported()).toBe(false);
  });

  it('falls back to browser.runtime', () => {
    vi.stubGlobal('browser', { runtime: { sendNativeMessage: vi.fn(async () => ({})) } });
    expect(nativeMessagingSupported()).toBe(true);
  });
});

describe('sendNativeMessage', () => {
  it('uses the callback form and resolves the response (Chrome)', async () => {
    stubCallbackStyle((message, respond) => respond({ echo: message }));
    await expect(sendNativeMessage({ action: 'echo', payload: 'ping' })).resolves.toEqual({
      echo: { action: 'echo', payload: 'ping' },
    });
  });

  it('uses the promise form when the runtime returns one (Safari)', async () => {
    stubPromiseStyle((message) => ({ echo: message }));
    await expect(sendNativeMessage({ action: 'echo', payload: 'ping' })).resolves.toEqual({
      echo: { action: 'echo', payload: 'ping' },
    });
  });

  it('rejects with runtime.lastError reason', async () => {
    stubCallbackStyle((_message, respond) => respond(undefined), 'Specified native messaging host not found.');
    await expect(sendNativeMessage({ action: 'echo' })).rejects.toThrow('Specified native messaging host not found.');
  });

  it('rejects when the browser has no native messaging', async () => {
    vi.stubGlobal('chrome', { runtime: {} });
    await expect(sendNativeMessage({ action: 'echo' })).rejects.toThrow('当前浏览器不支持 nativeMessaging');
  });
});

describe('nativeFetch', () => {
  it('forwards url, headers and a seconds-based timeout to the appex', async () => {
    const send = vi.fn(async () => ({ ok: true, status: 200, text: '<html/>' }));
    vi.stubGlobal('chrome', { runtime: { sendNativeMessage: send } });

    await expect(nativeFetch('https://pt.example.com/', { Cookie: 'a=1', Referer: 'https://pt.example.com/' }, 5000))
      .resolves.toMatchObject({ ok: true, status: 200 });

    expect(send).toHaveBeenCalledWith('local.pocketevo.safari', {
      action: 'fetch',
      url: 'https://pt.example.com/',
      headers: { Cookie: 'a=1', Referer: 'https://pt.example.com/' },
      timeout: 5,
    }, expect.any(Function));
  });

  it('throws on a malformed payload', async () => {
    stubPromiseStyle(() => null);
    await expect(nativeFetch('https://pt.example.com/')).rejects.toThrow('native messaging 返回异常');
  });
});

describe('runNativeSelfTest', () => {
  it('reports echo and fetch results with timings', async () => {
    stubPromiseStyle((message) => {
      if ((message as { action: string }).action === 'echo') return { echo: 'ping', action: 'echo' };
      return { ok: true, status: 200, text: 'x'.repeat(2048), truncated: true };
    });

    const result = await runNativeSelfTest({ url: 'https://pt.example.com/', headers: { Cookie: 'a=1' } });

    expect(result.supported).toBe(true);
    expect(result.echoOk).toBe(true);
    expect(result.fetchOk).toBe(true);
    expect(result.fetchStatus).toBe(200);
    expect(result.fetchBytes).toBe(2048);
    expect(result.error).toBeNull();
    expect(result.echoMs).toBeGreaterThanOrEqual(0);
    expect(result.fetchMs).toBeGreaterThanOrEqual(0);
  });

  it('stops after a failed echo without attempting the fetch', async () => {
    const send = vi.fn(async () => ({ unexpected: true }));
    vi.stubGlobal('chrome', { runtime: { sendNativeMessage: send } });

    const result = await runNativeSelfTest({ url: 'https://pt.example.com/' });

    expect(result.echoOk).toBe(false);
    expect(result.fetchOk).toBe(false);
    expect(result.error).toBe('appex 未返回预期的回显');
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('surfaces the appex error when the fetch is rejected', async () => {
    stubCallbackStyle((message, respond) => {
      if ((message as { action: string }).action === 'echo') respond({ echo: 'ping' });
      else respond({ ok: false, status: 403, text: '', error: 'HTTP 403' });
    });

    const result = await runNativeSelfTest({ url: 'https://pt.example.com/' });

    expect(result.echoOk).toBe(true);
    expect(result.fetchOk).toBe(false);
    expect(result.fetchStatus).toBe(403);
    expect(result.error).toBe('HTTP 403');
  });

  it('reports unsupported without calling the runtime', async () => {
    vi.stubGlobal('chrome', { runtime: {} });
    const result = await runNativeSelfTest({ url: 'https://pt.example.com/' });
    expect(result.supported).toBe(false);
    expect(result.error).toContain('不支持 nativeMessaging');
  });
});

describe('nativeHttpExecutor', () => {
  function stubSend(handler: (message: unknown) => unknown): void {
    vi.stubGlobal('chrome', { runtime: { sendNativeMessage: vi.fn(async (_app: string, message: unknown) => handler(message)) } });
  }

  it('forwards a GET without method/body and maps the response', async () => {
    const send = vi.fn(async (_app: string, _message: unknown) => ({ ok: true, status: 200, text: '<html>ok</html>' }));
    vi.stubGlobal('chrome', { runtime: { sendNativeMessage: send } });

    const res = await nativeHttpExecutor('https://pt.example.com/', { headers: { Cookie: 'a=1' } });

    expect(res.status).toBe(200);
    expect(res.ok).toBe(true);
    expect(res.text).toBe('<html>ok</html>');
    expect(res.getHeader('set-cookie')).toBeNull();
    const message = send.mock.calls[0]![1] as Record<string, unknown>;
    expect(message).toMatchObject({ action: 'fetch', url: 'https://pt.example.com/', headers: { Cookie: 'a=1' } });
    expect(message).not.toHaveProperty('method');
    expect(message).not.toHaveProperty('body');
  });

  it('forwards method and body for a POST', async () => {
    const send = vi.fn(async (_app: string, _message: unknown) => ({ ok: true, status: 200, text: '{}' }));
    vi.stubGlobal('chrome', { runtime: { sendNativeMessage: send } });

    await nativeHttpExecutor('https://pt.example.com/ajax', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ userid: '1', type: 'seeding' }).toString(),
    });

    const message = send.mock.calls[0]![1] as Record<string, unknown>;
    expect(message.method).toBe('POST');
    expect(message.body).toBe('userid=1&type=seeding');
  });

  it('normalizes Headers instances and array headers', async () => {
    const send = vi.fn(async (_app: string, _message: unknown) => ({ ok: true, status: 200, text: '' }));
    vi.stubGlobal('chrome', { runtime: { sendNativeMessage: send } });

    await nativeHttpExecutor('https://pt.example.com/', { headers: new Headers({ Cookie: 'a=1', 'User-Agent': 'ua' }) });
    expect((send.mock.calls[0]![1] as { headers: Record<string, string> }).headers)
      .toEqual({ cookie: 'a=1', 'user-agent': 'ua' });

    await nativeHttpExecutor('https://pt.example.com/', { headers: [['Cookie', 'b=2']] });
    expect((send.mock.calls[1]![1] as { headers: Record<string, string> }).headers).toEqual({ Cookie: 'b=2' });
  });

  it('throws on a transport failure but returns HTTP errors as resolved', async () => {
    stubSend((message) => ((message as { action: string }).action === 'fetch'
      ? { ok: false, status: -1, text: '', error: 'The network connection was lost.' }
      : {}));
    await expect(nativeHttpExecutor('https://pt.example.com/', {})).rejects.toThrow('The network connection was lost.');

    stubSend(() => ({ ok: false, status: 403, text: 'forbidden' }));
    const res = await nativeHttpExecutor('https://pt.example.com/', {});
    expect(res.ok).toBe(false);
    expect(res.status).toBe(403);
    expect(res.text).toBe('forbidden');
  });
});
