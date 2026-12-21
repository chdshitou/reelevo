import { describe, expect, it } from 'vitest';
import { extractMediaBadges } from './media-badges';

describe('extractMediaBadges', () => {
  it('extracts cinema video, audio, and release spec badges with distinct tones', () => {
    const badges = extractMediaBadges({
      title: 'Dune.Part.Two.2024.2160p.IMAX.UHD.BluRay.REMUX.DV.HDR10+.TrueHD.Atmos.7.1-WiKi',
      resolution: '4K',
      source: 'REMUX',
      subtitle: '中字',
      group: 'WiKi',
      official: true,
    });

    expect(badges).toEqual([
      { label: '4K', tone: 'gold' },
      { label: 'Dolby Vision', tone: 'dv' },
      { label: 'HDR10+', tone: 'hdr' },
      { label: 'IMAX', tone: 'cinema' },
      { label: 'REMUX', tone: 'cinema' },
      { label: 'Atmos', tone: 'audio' },
      { label: 'TrueHD', tone: 'audio' },
      { label: 'WiKi', tone: 'neutral' },
      { label: '中字', tone: 'sub' },
      { label: '官组', tone: 'official' },
    ]);
  });

  it('deduplicates badges and handles DTS-HD MA cleanly', () => {
    const badges = extractMediaBadges({
      title: 'Interstellar.2014.1080p.BluRay.DTS-HD.MA.5.1.x264-CHD',
      resolution: '1080p',
      source: 'BluRay',
      group: 'CHD',
    });

    expect(badges).toEqual([
      { label: 'DTS-HD MA', tone: 'audio' },
      { label: 'CHD', tone: 'neutral' },
    ]);
  });
});
