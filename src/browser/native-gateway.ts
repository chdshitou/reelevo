import type { HttpExecutor, HttpResponse } from '../domain/downloaders';
/**
 * Safari native messaging 网关。
 *
 * 与 Chrome 的关键差异：Chrome 的 sendNativeMessage 走「外部宿主进程 + stdin/stdout 定长 JSON」，
 * 需要单独的 native messaging manifest；Safari 则**忽略 application id**，消息直达包含 app 自己的
 * .appex，通过 NSExtensionContext / SFExtensionMessageKey 收发。所以这里不需要装任何额外宿主，
 * native 代码就在 Pocket Evo 站点导入.app 的 appex 里（见 scripts/safari-native/）。
 *
 * 为什么需要它：扩展页（safari-web-extension://）的 fetch 既不携带浏览器 Cookie，
 * 手动设置的 Cookie 头又会被当作 forbidden header 剥掉；appex 里的原生 URLSession 没这两层限制。
 */

/** Safari 忽略 application id，仍按规范传一个稳定值便于阅读 */
export const NATIVE_APPLICATION_ID = 'local.pocketevo.safari';

interface NativeRuntime {
  sendNativeMessage?: (...args: unknown[]) => unknown;
  lastError?: { message?: string } | null;
}

/** chrome.runtime / browser.runtime 都可能是宿主；Safari 两者都提供 */
function nativeRuntime(): NativeRuntime | null {
  const scope = globalThis as { chrome?: { runtime?: NativeRuntime }; browser?: { runtime?: NativeRuntime } };
  return scope.chrome?.runtime ?? scope.browser?.runtime ?? null;
}

export function nativeMessagingSupported(): boolean {
  return typeof nativeRuntime()?.sendNativeMessage === 'function';
}

/**
 * 发一条 native message。Chrome 是回调式（返回 undefined），Safari 支持 Promise，
 * 这里两种形态都兼容，谁先返回谁生效。
 */
export function sendNativeMessage<T = unknown>(message: unknown): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const runtime = nativeRuntime();
    if (typeof runtime?.sendNativeMessage !== 'function') {
      reject(new Error('当前浏览器不支持 nativeMessaging'));
      return;
    }
    let settled = false;
    const once = (action: () => void): void => {
      if (settled) return;
      settled = true;
      action();
    };
    try {
      const returned = runtime.sendNativeMessage(NATIVE_APPLICATION_ID, message, (response: unknown) => {
        const reason = runtime.lastError?.message;
        if (reason) {
          once(() => reject(new Error(reason)));
          return;
        }
        once(() => resolve(response as T));
      }) as unknown;
      if (returned && typeof (returned as Promise<unknown>).then === 'function') {
        (returned as Promise<T>).then(
          (value) => once(() => resolve(value)),
          (error: unknown) => once(() => reject(error instanceof Error ? error : new Error(String(error)))),
        );
      }
    } catch (error) {
      once(() => reject(error instanceof Error ? error : new Error(String(error))));
    }
  });
}

export interface NativeFetchResult {
  ok: boolean;
  status: number;
  text: string;
  headers?: Record<string, string>;
  truncated?: boolean;
  error?: string;
}

export interface NativeFetchInit {
  action?: 'fetch' | 'fetch-downloader';
  method?: string;
  body?: string;
  bodyBase64?: string;
}

/** 让 appex 代发一次 HTTP 请求；原生代码不受浏览器 forbidden header 约束，Cookie 头能原样带上 */
export async function nativeFetch(
  url: string,
  headers: Record<string, string> = {},
  timeoutMs = 20000,
  init: NativeFetchInit = {},
): Promise<NativeFetchResult> {
  const message: Record<string, unknown> = {
    action: init.action ?? 'fetch',
    url,
    headers,
    timeout: timeoutMs / 1000,
  };
  // 只为非 GET / 带 body 的请求附带 method/body，保持默认 GET 的消息体与自检一致
  if (init.method && init.method !== 'GET') message.method = init.method;
  if (init.body != null) message.body = init.body;
  if (init.bodyBase64 != null) message.bodyBase64 = init.bodyBase64;
  const response = await sendNativeMessage<NativeFetchResult>(message);
  if (!response || typeof response !== 'object') throw new Error('native messaging 返回异常');
  return response;
}

/** 把 RequestInit.headers 规整成普通对象（兼容 Headers / 数组 / 对象三种形态） */
function normalizeHeaders(input: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!input) return out;
  if (typeof Headers !== 'undefined' && input instanceof Headers) {
    input.forEach((value, key) => { out[key] = value; });
    return out;
  }
  if (Array.isArray(input)) {
    for (const [key, value] of input) out[String(key)] = String(value);
    return out;
  }
  for (const [key, value] of Object.entries(input as Record<string, string>)) out[key] = String(value);
  return out;
}

/** RequestInit.body → 字符串；站点域只会用到 string / URLSearchParams */
function bodyToString(body: BodyInit | null | undefined): string | undefined {
  if (body == null) return undefined;
  if (typeof body === 'string') return body;
  if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) return body.toString();
  return undefined;
}

/**
 * 站点域专用的 HttpExecutor 工厂：借 appex 代发请求，从而带上 Cookie 头、绕过扩展页 fetch 限制。
 * 支持传入超时毫秒数，直接下发给原生 URLRequest.timeoutInterval，避免前后端超时不一致。
 * 传输层失败（连不上/超时）与 window fetch 一致地 throw；HTTP 错误码则作为已解析响应返回。
 * 站点解析不依赖响应头，故 getHeader 恒为 null。
 */
export function createNativeHttpExecutor(timeoutMs = 20000): HttpExecutor {
  return async (url, init) => {
    const result = await nativeFetch(
      url,
      normalizeHeaders(init?.headers),
      timeoutMs,
      { method: init?.method, body: bodyToString(init?.body) },
    );
    if (result.error && !result.ok) throw new Error(result.error);
    const response: HttpResponse = {
      status: result.status,
      ok: result.ok,
      text: result.text,
      getHeader: () => null,
    };
    return response;
  };
}

export const nativeHttpExecutor: HttpExecutor = createNativeHttpExecutor(20000);

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** 下载器专用的 Safari native HttpExecutor：支持 FormData 转 bodyBase64，自动持久化 SID Cookie 且不带 Origin 触发 qB 403 */
export function createNativeDownloaderHttpExecutor(timeoutMs = 20000): HttpExecutor {
  return async (url, init) => {
    const headers = normalizeHeaders(init?.headers);
    let body = bodyToString(init?.body);
    let bodyBase64: string | undefined;
    if (body === undefined && init?.body != null && typeof Response !== 'undefined') {
      const encoded = new Response(init.body);
      const ct = encoded.headers.get('content-type');
      if (ct && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
        headers['Content-Type'] = ct;
      }
      const buffer = await encoded.arrayBuffer();
      bodyBase64 = bytesToBase64(new Uint8Array(buffer));
    }
    const result = await nativeFetch(url, headers, timeoutMs, {
      action: 'fetch-downloader',
      method: init?.method,
      body,
      bodyBase64,
    });
    if (result.error && !result.ok) throw new Error(result.error);
    const respHeaders = result.headers ?? {};
    return {
      status: result.status,
      ok: result.ok,
      text: result.text,
      getHeader: (name: string) => respHeaders[name.toLowerCase()] ?? null,
    };
  };
}

export interface NativeSelfTest {
  supported: boolean;
  echoOk: boolean;
  echoMs: number | null;
  fetchOk: boolean;
  fetchMs: number | null;
  fetchStatus: number | null;
  fetchBytes: number | null;
  error: string | null;
}

/**
 * native messaging 自检：先回显测 IPC 打通与耗时，再让 appex 代发一次请求测沙箱出网。
 * 这是判断「Safari 下能否绕过扩展页 fetch 限制」的最小实证。
 */
export async function runNativeSelfTest(probe: { url: string; headers?: Record<string, string> }): Promise<NativeSelfTest> {
  const result: NativeSelfTest = {
    supported: nativeMessagingSupported(),
    echoOk: false,
    echoMs: null,
    fetchOk: false,
    fetchMs: null,
    fetchStatus: null,
    fetchBytes: null,
    error: null,
  };
  if (!result.supported) {
    result.error = '当前浏览器不支持 nativeMessaging（需 Safari 宿主 app 或 Chrome）';
    return result;
  }
  try {
    const echoStart = Date.now();
    const echo = await sendNativeMessage<{ echo?: unknown }>({ action: 'echo', payload: 'ping' });
    result.echoMs = Date.now() - echoStart;
    result.echoOk = !!echo && typeof echo === 'object' && 'echo' in echo;
    if (!result.echoOk) {
      result.error = result.error ?? 'appex 未返回预期的回显';
      return result;
    }
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
    return result;
  }
  try {
    const fetchStart = Date.now();
    const fetched = await nativeFetch(probe.url, probe.headers ?? {});
    result.fetchMs = Date.now() - fetchStart;
    result.fetchOk = fetched.ok;
    result.fetchStatus = fetched.status;
    result.fetchBytes = fetched.text?.length ?? 0;
    if (!fetched.ok) result.error = fetched.error ?? `HTTP ${fetched.status}`;
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
  }
  return result;
}
