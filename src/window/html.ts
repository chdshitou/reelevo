/** HTML 片段拼装的小工具（转义 + 属性）。 */

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function attr(value: unknown): string {
  return escapeHtml(value);
}

/** 站点 host，容错 */
export function hostOf(address: string): string {
  try { return new URL(address).host; } catch { return address.replace(/^https?:\/\//, '').replace(/\/+$/, ''); }
}

/** 时间戳 → 本地时间 */
export function formatTime(timestamp: number | undefined): string {
  if (!timestamp) return '—';
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function bytesText(value: string | undefined): string {
  return value && value.trim() ? value : '—';
}

export function maskSecret(value: string | null | undefined, revealed: boolean): string {
  if (!value) return '';
  if (revealed) return value;
  if (value.length <= 8) return '•'.repeat(value.length);
  return `${value.slice(0, 4)}${'•'.repeat(Math.min(12, value.length - 8))}${value.slice(-4)}`;
}
