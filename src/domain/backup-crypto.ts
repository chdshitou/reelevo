const FORMAT = 'pocket-evo-encrypted-backup';
const PAYLOAD_FORMAT = 'pocket-evo-full-backup';
const DEVICE_FORMAT = 'pocket-evo-device-backup';
const DEVICE_DB = 'pocketEvo.backup-keys';
const DEVICE_KEY_ID = 'device-backup-v1';
const ITERATIONS = 310_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface FullBackupPayload {
  format: typeof PAYLOAD_FORMAT;
  version: 2;
  exportedAt: number;
  storage: Record<string, unknown>;
}

export interface DeviceBackupPayload {
  storage: Record<string, unknown>;
  secrets: Record<string, unknown>;
  secretsAvailable: boolean;
}

interface EncryptedBackupEnvelope {
  format: typeof FORMAT;
  version: 1;
  kdf: 'PBKDF2-SHA-256';
  iterations: number;
  cipher: 'AES-256-GCM';
  salt: string;
  iv: string;
  ciphertext: string;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function openDeviceKeyStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DEVICE_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('keys')) db.createObjectStore('keys');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('无法打开本机密钥存储'));
  });
}

async function deviceKey(): Promise<CryptoKey | null> {
  const db = await openDeviceKeyStore();
  try {
    const existing = await new Promise<CryptoKey | undefined>((resolve, reject) => {
      const request = db.transaction('keys', 'readonly').objectStore('keys').get(DEVICE_KEY_ID);
      request.onsuccess = () => resolve(request.result as CryptoKey | undefined);
      request.onerror = () => reject(request.error);
    });
    return existing ?? null;
  } finally {
    db.close();
  }
}

/** 跨安装导入时返回公开配置并标记凭据无法解密；同一安装会恢复凭据。 */
export async function decryptDeviceBackup(raw: string): Promise<DeviceBackupPayload | null> {
  let envelope: Record<string, unknown>;
  try { envelope = JSON.parse(raw) as Record<string, unknown>; } catch { return null; }
  if (!envelope || typeof envelope !== 'object' || envelope.format !== DEVICE_FORMAT) return null;
  if (envelope.version !== 1 || envelope.cipher !== 'AES-256-GCM'
    || !envelope.storage || typeof envelope.storage !== 'object' || Array.isArray(envelope.storage)
    || !envelope.secrets || typeof envelope.secrets !== 'object') throw new Error('本机加密备份格式无效');
  const sealed = envelope.secrets as Record<string, unknown>;
  if (typeof sealed.iv !== 'string' || typeof sealed.ciphertext !== 'string') throw new Error('本机加密备份格式无效');
  try {
    const key = await deviceKey();
    if (!key) return { storage: envelope.storage as Record<string, unknown>, secrets: {}, secretsAvailable: false };
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(fromBase64(sealed.iv)) },
      key,
      toArrayBuffer(fromBase64(sealed.ciphertext)),
    );
    const secrets = JSON.parse(decoder.decode(plaintext)) as Record<string, unknown>;
    if (!secrets || typeof secrets !== 'object' || Array.isArray(secrets)) throw new Error('凭据格式无效');
    return { storage: envelope.storage as Record<string, unknown>, secrets, secretsAvailable: true };
  } catch {
    return { storage: envelope.storage as Record<string, unknown>, secrets: {}, secretsAvailable: false };
  }
}

function validatePassword(password: string): void {
  if (password.length < 8) throw new Error('备份密码至少需要 8 位');
}

async function deriveKey(password: string, salt: Uint8Array, usage: KeyUsage[]): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: toArrayBuffer(salt), iterations: ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    usage,
  );
}

export async function encryptFullBackup(storage: Record<string, unknown>, password: string, now = Date.now()): Promise<string> {
  validatePassword(password);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const payload: FullBackupPayload = { format: PAYLOAD_FORMAT, version: 2, exportedAt: now, storage };
  const key = await deriveKey(password, salt, ['encrypt']);
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(encoder.encode(JSON.stringify(payload))),
  );
  const envelope: EncryptedBackupEnvelope = {
    format: FORMAT,
    version: 1,
    kdf: 'PBKDF2-SHA-256',
    iterations: ITERATIONS,
    cipher: 'AES-256-GCM',
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(encrypted)),
  };
  return JSON.stringify(envelope, null, 2);
}

export function serializeFullBackup(storage: Record<string, unknown>, now = Date.now()): string {
  const payload: FullBackupPayload = { format: PAYLOAD_FORMAT, version: 2, exportedAt: now, storage };
  return JSON.stringify(payload, null, 2);
}

export function parseFullBackup(raw: string): FullBackupPayload | null {
  let payload: Partial<FullBackupPayload>;
  try { payload = JSON.parse(raw) as Partial<FullBackupPayload>; } catch { return null; }
  if (!payload || typeof payload !== 'object' || payload.format !== PAYLOAD_FORMAT) return null;
  if (payload.version !== 2 || !payload.storage || typeof payload.storage !== 'object' || Array.isArray(payload.storage)) {
    throw new Error('备份内容格式无效');
  }
  return payload as FullBackupPayload;
}

/** Return null for legacy JSON backups; throw for a malformed encrypted backup or wrong password. */
export async function decryptFullBackup(raw: string, password: string): Promise<FullBackupPayload | null> {
  let envelope: Partial<EncryptedBackupEnvelope>;
  try {
    envelope = JSON.parse(raw) as Partial<EncryptedBackupEnvelope>;
  } catch {
    return null;
  }
  if (envelope.format !== FORMAT) return null;
  if (envelope.version !== 1 || envelope.kdf !== 'PBKDF2-SHA-256' || envelope.cipher !== 'AES-256-GCM'
    || typeof envelope.iterations !== 'number' || envelope.iterations < 100_000 || envelope.iterations > 1_000_000
    || typeof envelope.salt !== 'string' || typeof envelope.iv !== 'string' || typeof envelope.ciphertext !== 'string') {
    throw new Error('加密备份格式无效');
  }
  validatePassword(password);
  try {
    const salt = fromBase64(envelope.salt);
    const iv = fromBase64(envelope.iv);
    const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: toArrayBuffer(salt), iterations: envelope.iterations, hash: 'SHA-256' },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt'],
    );
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(fromBase64(envelope.ciphertext)),
    );
    const payload = JSON.parse(decoder.decode(plaintext)) as Partial<FullBackupPayload>;
    if (payload.format !== PAYLOAD_FORMAT || payload.version !== 2 || !payload.storage || typeof payload.storage !== 'object' || Array.isArray(payload.storage)) {
      throw new Error('备份内容格式无效');
    }
    return payload as FullBackupPayload;
  } catch (error) {
    if (error instanceof Error && error.message === '备份内容格式无效') throw error;
    throw new Error('备份密码不正确，或文件已损坏');
  }
}
