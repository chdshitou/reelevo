/** 搜索响应中的种子字段归一化；不发请求，不使用用户/影片汇总值补种子字段。 */
export function torrentCompleted(value: unknown): string | undefined {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? String(value) : undefined;
  if (typeof value !== 'string') return undefined;
  const text = value.trim().replace(/\s*times?$/i, '').trim();
  if (!/^(?:\d+|\d{1,3}(?:[,\s]\d{3})+)$/.test(text)) return undefined;
  const number = Number(text.replace(/[,\s]/g, ''));
  return Number.isSafeInteger(number) ? String(number) : undefined;
}

/** 秒/毫秒时间戳和绝对日期；相对时间、年份、布尔值不作为发布时间。 */
export function torrentTimestamp(value: unknown): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  const text = String(value).trim();
  if (/^\d{10}(?:\d{3})?$/.test(text)) {
    const date = new Date(Number(text) * (text.length === 10 ? 1000 : 1));
    return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
  }
  // PTP Time 的 title 为 "Mar 23 2023, 17:43"。
  const english = text.match(/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2})\s+((?:19|20)\d{2}),?\s+(\d{2}:\d{2}(?::\d{2})?)$/i);
  if (english) {
    const month = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(english[1]!.toLowerCase()) + 1;
    return torrentTimestamp(`${english[3]}-${String(month).padStart(2, '0')}-${english[2]!.padStart(2, '0')}T${english[4]}`);
  }
  const shortEnglish = text.replace(/\u00a0/g, ' ').match(/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2})\s+'(\d{2})$/i);
  if (shortEnglish) {
    const year = Number(shortEnglish[3]);
    return torrentTimestamp(`${shortEnglish[1]} ${shortEnglish[2]} ${year >= 70 ? 1900 + year : 2000 + year}, 00:00`)?.slice(0, 10);
  }
  // HD-F 等法语/欧洲站常用 DD-MM-YYYY, HH:MM:SS（如 "05-12-2026, 14:02:12"）
  const dmy = text.match(/^(\d{2})[-/.](\d{2})[-/.]((?:19|20)\d{2})(?:,?\s+(\d{2}:\d{2}(?::\d{2})?))?$/);
  if (dmy) {
    return torrentTimestamp(`${dmy[3]}-${dmy[2]}-${dmy[1]}${dmy[4] ? `T${dmy[4]}` : ''}`);
  }
  const match = text.match(/^((?:19|20)\d{2})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s]+(\d{2}):(\d{2})(?::(\d{2})(\.\d{1,3})?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/);
  if (!match) return undefined;
  const date = `${match[1]}-${match[2]!.padStart(2,'0')}-${match[3]!.padStart(2,'0')}`;
  const check = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(check.getTime()) || check.toISOString().slice(0,10) !== date) return undefined;
  const result = match[4] ? `${date}T${match[4]}:${match[5]}:${match[6] ?? '00'}${match[7] ?? ''}${match[8] ?? ''}` : date;
  return Number.isFinite(Date.parse(result)) && Number(match[4] ?? 0) < 24 ? result : undefined;
}

/** 只读取时间字段自身的 HTML 片段（PTP 等），不执行页面脚本。 */
export function torrentTimeField(value: unknown): string | undefined {
  const direct = torrentTimestamp(value);
  if (direct || typeof value !== 'string' || !value.includes('<')) return direct;
  const doc = new DOMParser().parseFromString(value, 'text/html');
  for (const node of doc.querySelectorAll('[datetime], [title], [data-original-title]')) {
    const time = torrentTimestamp(node.getAttribute('datetime')) ?? torrentTimestamp(node.getAttribute('title')) ?? torrentTimestamp(node.getAttribute('data-original-title'));
    if (time) return time;
  }
  return torrentTimestamp(doc.body.textContent);
}
