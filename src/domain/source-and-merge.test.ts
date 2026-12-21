import { describe, expect, it } from 'vitest';
import { extractFacets, normalizeResolution, normalizeSource, type SearchHit } from './site-query';
import { groupSearchHits } from './search-groups';

function makeHit(partial: Partial<SearchHit>): SearchHit {
  return {
    siteId: 's1',
    siteName: 'Site 1',
    title: 'Clayface.2026.2160p.WEB-DL-KyoGo',
    link: 'https://example.com/details.php?id=1',
    ...partial,
  };
}

describe('WEB / WEB-RIP source normalization', () => {
  it('merges standalone WEB and WEBDL into WEB-DL, and WEBRip / WEB-Rip into WEB-RIP', () => {
    expect(normalizeSource('WEB')).toBe('WEB-DL');
    expect(normalizeSource('WEBDL')).toBe('WEB-DL');
    expect(normalizeSource('WEB-DL')).toBe('WEB-DL');
    expect(normalizeSource('WEBRip')).toBe('WEB-RIP');
    expect(normalizeSource('WEB-Rip')).toBe('WEB-RIP');

    expect(extractFacets('Clayface.2026.1080p.WEB.H264-GRP').source).toBe('WEB-DL');
    expect(extractFacets('Clayface.2026.1080p.WEBDL.H264-GRP').source).toBe('WEB-DL');
    expect(extractFacets('Clayface.2026.1080p.WEBRip.x265-GRP').source).toBe('WEB-RIP');
    expect(extractFacets('Clayface.2026.1080p.WEB-Rip.x265-GRP').source).toBe('WEB-RIP');
  });

  it('never classifies DV / DoVi / HDR10+ as resolution and merges into the real resolution', () => {
    expect(normalizeResolution('DV')).toBeUndefined();
    expect(normalizeResolution('DoVi')).toBeUndefined();
    expect(normalizeResolution('HDR10+')).toBeUndefined();
    expect(normalizeResolution('4K')).toBe('2160P');
    expect(normalizeResolution('UHD')).toBe('2160P');

    expect(extractFacets('Clayface.2026.DV.2160p.ATVP.WEB-DL.H265-GRP').resolution).toBe('2160P');
    expect(extractFacets('Clayface.2026.DoVi.HDR10+.1080p.WEB-DL-GRP').resolution).toBe('1080P');
    expect(extractFacets('Adventure.2026.1080p.BluRay.x264-GRP').resolution).toBe('1080P');
    expect(extractFacets('Clayface.2026.DV.HDR.WEB-DL-GRP').resolution).toBeUndefined();
  });
});

describe('Keepfrds & bilingual card merging', () => {
  it('merges Keepfrds Chinese-titled Clayface into the same movie card as GPW / HD-F', () => {
    const gpw = makeHit({
      siteId: 'gpw',
      siteName: 'Great Poster Wall',
      title: 'Clayface.2026.2160p.iT.WEB-DL.H.265-KyoGo.mkv',
      groupTitle: '泥面人 (2026) Clayface',
      imdbId: 'tt34890576',
      link: 'https://greatposterwall.com/torrents.php?id=51991&torrentid=122532',
    });
    const hdf = makeHit({
      siteId: 'hdf',
      siteName: 'HD-F',
      title: 'Clayface.2026.2160p.ATVP.WEB-DL.H265-HAROLD',
      groupTitle: 'Clayface (2026)',
      imdbId: 'tt34890576',
      link: 'https://hdf.world/torrents.php?id=25877&torrentid=78518',
    });
    const keepfrdsChinese = makeHit({
      siteId: 'keepfrds',
      siteName: 'Keepfrds',
      title: '泥面人.2026.2160p.WEB-DL.x265-FRDS',
      subtitleText: 'Clayface / 泥面人 2026 中英字幕',
      link: 'https://pt.keepfrds.com/details.php?id=99999',
    });
    const keepfrdsDotBilingual = makeHit({
      siteId: 'keepfrds',
      siteName: 'Keepfrds',
      title: '泥面人.Clayface.2026.1080p.WEB-DL.x264-FRDS',
      link: 'https://pt.keepfrds.com/details.php?id=99998',
    });

    const groups = groupSearchHits([gpw, hdf, keepfrdsChinese, keepfrdsDotBilingual]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.hits).toHaveLength(4);
    expect(groups[0]!.siteCount).toBe(3);
  });

  it('still keeps different years of the same movie title separate', () => {
    const oldMovie = makeHit({
      siteId: 's1',
      title: 'Psycho.1960.1080p.BluRay-GRP',
      link: 'https://example.com/1',
    });
    const remake = makeHit({
      siteId: 's2',
      title: 'Psycho.1998.1080p.BluRay-GRP',
      link: 'https://example.com/2',
    });

    const groups = groupSearchHits([oldMovie, remake]);
    expect(groups).toHaveLength(2);
  });
});
