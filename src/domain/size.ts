/**
 * 体积解析与格式化：站点侧数据有两种来源——HTML 文本里的 "1.5 TB"，
 * 和 JSON API 里的字节数（Gazelle 的 torrent.size 是 number）。统一走这里转换。
 * 末尾另附统计数字的展示归一（上传/下载/分享率/做种体积），规则由产品统一指定。
 */

const SIZE_UNIT: Record<string, number> = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4, PB: 1024 ** 5, KIB: 1024, MIB: 1024 ** 2, GIB: 1024 ** 3, TIB: 1024 ** 4 };

/** 解析 "1.5 TB" 之类为字节数 */
export function parseSize(text: string | undefined): number {
  if (!text) return 0;
  const match = text.match(/([\d.,]+)\s*([KMGT]?I?B)/i);
  if (!match) return 0;
  const value = Number(match[1]!.replace(/,/g, ''));
  const unit = match[2]!.toUpperCase();
  return value * (SIZE_UNIT[unit] ?? 1);
}

/** 字节数格式化为可读体积 */
export function formatSize(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** index;
  return `${value.toFixed(Number.isInteger(value) ? 0 : 2)} ${units[index]}`;
}

/** 字节数固定换算成 GB（1024³ 字节），供需要统一展示单位的站点结果使用。 */
export function formatSizeAsGb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 GB';
  const gb = bytes / 1024 ** 3;
  const value = (Math.round(gb * 100) / 100).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
  return `${value} GB`;
}

/** 统计数字展示归一：带小数的保留 1 位，整数的原样返回。
 *  "5.88 TiB"→"5.9 TiB"、"262.46 GiB"→"262.5 GiB"、"5455.83"→"5455.8"；
 *  "1 TB"→"1 TB"、"0 B"→"0 B"（整数不带小数点，也不动千分位分组）。
 *  四舍五入后落到整数上的同样去掉小数（"0.00"→"0"、"5.96"→"6"）。 */
export function tidyStatValue(text: string | undefined): string {
  const value = (text ?? '').trim();
  if (!value) return '';
  const match = value.match(/^(-?\d[\d\s,]*)\.(\d+)(?:[ \t\u00a0]*(.*))?$/);
  if (!match) return value;
  const num = Number(`${match[1]!.replace(/[\s,]/g, '')}.${match[2]}`);
  if (!Number.isFinite(num)) return value;
  const rounded = Math.round(num * 10) / 10;
  const shown = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  const unit = (match[3] ?? '').trim();
  return unit ? `${shown} ${unit}` : shown;
}
