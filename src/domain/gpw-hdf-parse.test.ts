import { describe, expect, it } from 'vitest';
import { parseSearchResults } from './site-query';
import { parseGazelleBrowse } from './gazelle-json';
import type { StoredSite } from './site-store';

function makeSite(partial: Partial<StoredSite>): StoredSite {
  return {
    id: 'test-site',
    name: 'Test',
    address: 'https://example.com',
    architecture: 'gazelle',
    cookie: 'session=ok',
    passkey: null,
    token: null,
    uid: null,
    userAgent: null,
    webToken: null,
    webDeviceId: null,
    webVisitorId: null,
    tags: [],
    enabled: true,
    createdAt: 1,
    ...partial,
  } as StoredSite;
}

describe('GPW & HD-F search HTML & JSON parsing', () => {
  it('parses GPW TableTorrent rows with data-tooltip filename, cleaned TorrentTitle subtitle, 中字, and non-token downloadUrl', () => {
    const html = `
      <table class="TableTorrent Table" id="torrent_table">
        <tr class="TableTorrent-rowMovieInfo Table-row" group-id="51991">
          <td class="TableTorrent-cellMovieInfoPoster">
            <img src="https://img2.kshare.club/gpw/site/movie/imdb/tt34890576_6b13496a760a1.jpg" alt="Cover" />
          </td>
          <td class="TableTorrent-cellMovieInfoBody" colspan="6">
            <span class="TableTorrent-movieInfoTitle">
              <a href="\\torrents.php?id=51991">泥面人</a>
              <span class="TableTorrent-movieInfoYear">(2026)</span>
            </span>
            <div class="TableTorrent-movieInfoSubtitle">Clayface</div>
            <div class="TableTorrent-movieInfoFacts">
              <a href="https://www.imdb.com/title/tt34890576"><span>7.5</span></a>
              <a href="https://movie.douban.com/subject/37154591/"><span>7.6</span></a>
            </div>
          </td>
        </tr>
        <tr class="TableTorrent-rowTitle Table-row" group-id="51991" edition-id="2">
          <td class="Table-cell is-name" colspan="3">
            <div class="TableTorrent-title">
              <span class="TableTorrent-titleActions">
                [ <a href="torrents.php?action=download&amp;id=122532&amp;authkey=abc&amp;torrent_pass=def">DL</a>
                | <a href="torrents.php?action=download&amp;id=122532&amp;authkey=abc&amp;torrent_pass=def&amp;usetoken=1">FL</a> ]
              </span>
              <a data-tooltip="Clayface.2026.2160p.iT.WEB-DL.DDP5.1.Atmos.DV.HDR10+.H.265-KyoGo.mkv" href="torrents.php?id=51991&amp;torrentid=122532#torrent122532">
                <span class="TorrentTitle">
                  <span class="TorrentTitle-item resolution">2160p</span><span class="TorrentTitle-item"> / </span>
                  <span class="TorrentTitle-item codec">H.265</span><span class="TorrentTitle-item"> / </span>
                  <span class="TorrentTitle-item source">WEB</span><span class="TorrentTitle-item"> / </span>
                  <span class="TorrentTitle-item media-container">MKV</span><span class="TorrentTitle-item"> / </span>
                  <span class="TorrentTitle-item remaster_dolby_atmos"><svg><title>Dolby Atmos (Outline)</title></svg></span><span class="TorrentTitle-item"> / </span>
                  <span class="TorrentTitle-item remaster_dolby_vision"><svg><title>Dolby Vision (Outline)</title></svg></span><span class="TorrentTitle-item"> / </span>
                  <span class="TorrentTitle-item remaster_hdr10plus"><svg><title>HDR10+</title></svg></span><span class="TorrentTitle-item"> / </span>
                  <span class="TorrentTitle-item tl_chi">中字</span>
                </span>
              </a>
            </div>
          </td>
          <td class="TableTorrent-cellStatTime"><span data-tooltip="Dec 06 2026, 21:16">6 天前</span></td>
          <td class="TableTorrent-cellStatSize">18.44 GB</td>
          <td class="TableTorrent-cellStatSnatches">11</td>
          <td class="TableTorrent-cellStatSeeders">15</td>
          <td class="TableTorrent-cellStatLeechers">0</td>
        </tr>
      </table>`;

    const site = makeSite({ id: 'gpw', name: 'Great Poster Wall', address: 'https://greatposterwall.com', architecture: 'gazelle' });
    const hits = parseSearchResults(site, html);

    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      title: 'Clayface.2026.2160p.iT.WEB-DL.DDP5.1.Atmos.DV.HDR10+.H.265-KyoGo.mkv',
      groupTitle: '泥面人 (2026) Clayface',
      resolution: '2160P',
      source: 'WEB-DL',
      group: 'KyoGo',
      subtitle: '中文字幕',
      subtitleText: '2160p / H.265 / WEB-DL / MKV / Dolby Atmos / Dolby Vision / HDR10+ / 中字',
      size: '18.44 GB',
      seeders: '15',
      leechers: '0',
      completed: '11',
      publishedAt: '2026-12-06T21:16:00',
      imdbId: 'tt34890576',
      imdbRating: '7.5',
      doubanId: '37154591',
      doubanRating: '7.6',
      posterUrl: 'https://img2.kshare.club/gpw/site/movie/imdb/tt34890576_6b13496a760a1.jpg',
      downloadUrl: 'https://greatposterwall.com/torrents.php?action=download&id=122532&authkey=abc&torrent_pass=def',
    });
  });

  it('parses GPW GazelleJSONAPI browse payload with movie specs', () => {
    const site = makeSite({ id: 'gpw', name: 'Great Poster Wall', address: 'https://greatposterwall.com', architecture: 'gazelle' });
    const hits = parseGazelleBrowse(site, {
      status: 'success',
      response: {
        currentPage: 1,
        pages: 1,
        results: [
          {
            groupId: 51991,
            groupName: '泥面人',
            groupSubName: 'Clayface',
            groupYear: 2026,
            imdbId: 'tt34890576',
            doubanId: 37154591,
            tags: ['thriller', 'horror'],
            torrents: [
              {
                torrentId: 122532,
                size: 19800000000,
                snatches: 11,
                seeders: 15,
                leechers: 0,
                isFreeleech: false,
                isNeutralLeech: false,
                isPersonalFreeleech: false,
                time: '2026-12-06 21:16:00',
                resolution: '2160p',
                codec: 'H.265',
                source: 'WEB',
                container: 'MKV',
                releaseGroup: 'KyoGo',
                remasterTitle: 'dolby_atmos / dolby_vision / hdr10plus',
                subtitles: 'Chinese, English',
              },
            ],
          },
        ],
      },
    });

    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      groupTitle: '泥面人 (2026) Clayface',
      resolution: '2160P',
      source: 'WEB-DL',
      group: 'KyoGo',
      imdbId: 'tt34890576',
      doubanId: '37154591',
    });
    expect(hits[0]!.subtitleText).toContain('2160p / H.265 / WEB-DL / MKV');
    expect(hits[0]!.subtitleText).toContain('Dolby Atmos');
    expect(hits[0]!.subtitleText).toContain('中字');
  });

  it('parses HD-F Gazelle rows in clean PTP format without vote noise or language clutter', () => {
    const html = `
      <table class="torrent_table cats browse_torrent_table grouping" id="torrent_table">
        <tr class="group">
          <td class="center"><div id="showimg_25877"></div></td>
          <td class="big_info">
            <div class="group_image"><img src="https://media.senscritique.com/media/000024117777/0/clayface.png" /></div>
            <div class="group_info clear">
              <a href="torrents.php?id=25877" title="Voir le groupe de torrents">Clayface</a> [2026] <span>[Film]</span>
              <div class="db-links-container">
                <a href="https://www.imdb.com/title/tt34890576/" data-imdb-id="tt34890576">IMDb</a>
              </div>
              <div class="tags"><a href="torrents.php?taglist=horreur">horreur</a>, <a href="torrents.php?taglist=thriller">thriller</a></div>
              <div class="vote_controls"><span>2 👍 0 👎 2 Total Score : 22 | 100% Positif</span></div>
            </div>
          </td>
          <td class="nobr"><span class="time tooltip" title="08-12-2026, 10:38:18">4 jours</span></td>
          <td class="number_column">19.82 GB (Max)</td>
          <td class="number_column">140</td>
          <td class="number_column">151</td>
          <td class="number_column">0</td>
        </tr>
        <tr class="group_torrent groupid_25877 edition_abc">
          <td colspan="2">
            <span>[
              <a href="torrents.php?action=download&amp;id=78518&amp;authkey=aaa&amp;torrent_pass=bbb" title="Télécharger">T</a>
              | <a href="torrents.php?action=download&amp;id=78518&amp;authkey=aaa&amp;torrent_pass=bbb&amp;usetoken=1" title="Jeton Freeleech">FL</a>
              | <a href="torrents.php?torrentid=78518" title="Permalien">P</a> ]
            </span>
            <span><span class="team_name">HAROLD</span></span>
            <span class="torrent_info">
              <a href="torrents.php?media=WEB-DL">WEB-DL</a> ►
              <a href="torrents.php?id=25877&amp;torrentid=78518#torrent78518">
                H265 / 2160p / VFF / VO / StFR / ATVP / HDR / HDR10+ / DV
              </a>
            </span>
          </td>
          <td class="nobr"><span class="time tooltip" title="05-12-2026, 14:25:01">1 semaine</span></td>
          <td class="number_column nobr">18.85 GB</td>
          <td class="number_column">50</td>
          <td class="number_column">45</td>
          <td class="number_column">0</td>
        </tr>
      </table>`;

    const site = makeSite({ id: 'hdf', name: 'HD-F', address: 'https://hdf.world', architecture: 'gazelle' });
    const hits = parseSearchResults(site, html);

    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      title: 'Clayface.2026.2160p.ATVP.WEB-DL.HDR.HDR10+.DV.H265-HAROLD',
      groupTitle: 'Clayface (2026)',
      subtitleText: '[2026] [Film] [WEB-DL / H265 / 2160p] ATVP / HDR10+ / DV',
      resolution: '2160P',
      source: 'WEB-DL',
      group: 'HAROLD',
      size: '18.85 GB',
      seeders: '45',
      leechers: '0',
      completed: '50',
      publishedAt: '2026-12-05T14:25:01',
      imdbId: 'tt34890576',
      posterUrl: 'https://media.senscritique.com/media/000024117777/0/clayface.png',
      downloadUrl: 'https://hdf.world/torrents.php?action=download&id=78518&authkey=aaa&torrent_pass=bbb',
    });
    expect(hits[0]!.subtitleText).not.toContain('Positif');
    expect(hits[0]!.subtitleText).not.toContain('VFF');
    expect(hits[0]!.subtitleText).not.toContain('HAROLD');
  });

  it('parses HD-F ungrouped flat torrent row cleanly and classifies into 2160P / WEB-DL', () => {
    const html = `
      <table class="torrent_table" id="torrent_table">
        <tr class="colhead">
          <td></td><td>Titre / Année</td><td>Uploadé</td><td>Taille</td><td>Snatches</td><td>Seeders</td><td>Leechers</td>
        </tr>
        <tr class="torrent">
          <td></td>
          <td>
            <span>[ <a href="torrents.php?action=download&amp;id=78518&amp;authkey=aaa&amp;torrent_pass=bbb">T</a> | <a href="torrents.php?action=download&amp;id=78518&amp;authkey=aaa&amp;torrent_pass=bbb&amp;usetoken=1">FL</a> ]</span>
            <a href="torrents.php?id=25877&amp;torrentid=78518#torrent78518">Clayface</a> [2026] [Film]
            <div class="tags"><a href="torrents.php?taglist=horreur">horreur</a>, <a href="torrents.php?taglist=thriller">thriller</a>, <a href="torrents.php?taglist=sf">sf</a></div>
            <span class="team_name">HAROLD</span>
            <div class="vote_controls">2 👍 0 👎 2 Total Score : 22 | 100% Positif</div>
            [WEB-DL / H265 / 2160p][VFF / VO / StFR]ATVP / HDR10+ / DV
          </td>
          <td><span title="05-12-2026, 14:25:01">1 semaine</span></td>
          <td>18.85 GB</td>
          <td>50</td>
          <td>45</td>
          <td>0</td>
        </tr>
      </table>`;

    const site = makeSite({ id: 'hdf', name: 'HD-F', address: 'https://hdf.world', architecture: 'gazelle' });
    const hits = parseSearchResults(site, html);

    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      title: 'Clayface.2026.2160p.ATVP.WEB-DL.HDR10+.DV.H265-HAROLD',
      subtitleText: '[2026] [Film] [WEB-DL / H265 / 2160p] ATVP / HDR10+ / DV',
      resolution: '2160P',
      source: 'WEB-DL',
      group: 'HAROLD',
      size: '18.85 GB',
      seeders: '45',
      leechers: '0',
    });
  });
});
