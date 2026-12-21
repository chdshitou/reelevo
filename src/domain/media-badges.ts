import type { SearchHit } from './site-query';

export type MediaBadgeTone = 'gold' | 'dv' | 'hdr' | 'audio' | 'cinema' | 'sub' | 'official' | 'neutral';

export interface MediaBadge {
  label: string;
  tone: MediaBadgeTone;
}

/**
 * 从种子标题与已解析字段中提取影音规格徽章（4K / Dolby Vision / HDR / Atmos / REMUX / 制作组 / 字幕 / 官组）。
 * 保持纯函数、去重且顺序稳定，用于渲染类似 Apple TV / Infuse 的影迷规格标签。
 */
export function extractMediaBadges(hit: Pick<SearchHit, 'title' | 'resolution' | 'source' | 'subtitle' | 'group' | 'official'>): MediaBadge[] {
  const badges: MediaBadge[] = [];
  const seen = new Set<string>();
  const add = (label: string | undefined, tone: MediaBadgeTone): void => {
    const text = label?.trim();
    if (!text) return;
    const key = text.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    badges.push({ label: text, tone });
  };

  const title = hit.title ?? '';

  // 1. 4K / 超高清标识
  if (/\b(?:2160p|4K|UHD)\b/i.test(title) || hit.resolution === '4K' || hit.resolution === '2160p') {
    add('4K', 'gold');
  }

  // 2. 动态范围：Dolby Vision / HDR10+ / HDR10 / HDR
  if (/\b(?:DV|DoVi|Dolby[\s._-]?Vision)\b/i.test(title)) {
    add('Dolby Vision', 'dv');
  }
  if (/\bHDR10\+/i.test(title)) {
    add('HDR10+', 'hdr');
  } else if (/\bHDR10\b/i.test(title)) {
    add('HDR10', 'hdr');
  } else if (/\bHDR\b/i.test(title)) {
    add('HDR', 'hdr');
  }

  // 3. 影院规格：IMAX / REMUX
  if (/\bIMAX\b/i.test(title)) {
    add('IMAX', 'cinema');
  }
  if (/\bREMUX\b/i.test(title) || (hit.source && /remux/i.test(hit.source))) {
    add('REMUX', 'cinema');
  }

  // 4. 次世代音轨：Atmos / TrueHD / DTS:X / DTS-HD MA
  if (/\bAtmos\b/i.test(title)) {
    add('Atmos', 'audio');
  }
  if (/\bTrueHD\b/i.test(title)) {
    add('TrueHD', 'audio');
  } else if (/\bDTS[\s._-]?X\b/i.test(title)) {
    add('DTS:X', 'audio');
  } else if (/\bDTS[\s._-]?HD[\s._-]?MA\b/i.test(title)) {
    add('DTS-HD MA', 'audio');
  }

  // 5. 制作组 / 字幕 / 官组
  if (hit.group) add(hit.group, 'neutral');
  if (hit.subtitle) add(hit.subtitle, 'sub');
  if (hit.official) add('官组', 'official');

  return badges;
}
