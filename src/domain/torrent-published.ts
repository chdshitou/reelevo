import { torrentTimestamp } from './torrent-fields';
/** 从资源行的日期节点读取发布时间，避免把标题中的日期或优惠截止时间当作发布时间。 */
export function torrentPublishedAt(row: Element | null, dayFirst = false): string | undefined {
  if (!row) return undefined;
  const parse = (value: string | null) => {
    const text = value?.trim();
    // XBTIT 的 Added 列明确采用日/月/年，不能交给 Date.parse 猜月日。
    const dmy = dayFirst ? text?.match(/^(\d{2})\/(\d{2})\/((?:19|20)\d{2})$/) : undefined;
    return torrentTimestamp(dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : text);
  };
  for (const time of row.querySelectorAll('time[datetime]')) {
    if (time.closest('.promotion, .remaining, .expiry, [data-expiry]')) continue;
    const date = parse(time.getAttribute('datetime'));
    if (date) return date;
  }
  // NexusPHP 常把绝对时间放在 span 的 title，单元格里只显示“几小时前”。
  for (const cell of Array.from(row.children).filter((el) => /^(TD|TH)$/.test(el.tagName) || /torrentrow|torrent-row/i.test(row.className))) {
    if (cell.matches('.promotion, .remaining, .expiry, [data-expiry]') || cell.querySelector('a[href*="details.php"], a[href*="torrentid="], a[href*="/torrents/"]')) continue;
    for (const node of [cell, ...cell.querySelectorAll('[title], [data-original-title], [data-tooltip]')]) {
      if (node.closest('.promotion, .remaining, .expiry, [data-expiry]')) continue;
      const date = parse(node.getAttribute('title'))
        ?? parse(node.getAttribute('data-original-title'))
        ?? parse(node.getAttribute('data-tooltip'));
      if (date) return date;
    }
    const date = parse(cell.textContent);
    if (date) return date;
  }
  return torrentTimestamp(row.getAttribute('data-added'));
}
