import { describe, expect, it } from 'vitest';
import { enrichTmdbInfo, imdbKeywordToTitleKeyword, parseTitleYear, pickTmdbFindResult, pickTmdbResult, type TmdbInfo } from './tmdb';

describe('parseTitleYear', () => {
  it('从发布名提取片名与年份', () => {
    expect(parseTitleYear('To.Live.and.Die.in.L.A.1985.1080p.BluRay.x264-OFT')).toEqual({ name: 'To Live and Die in L A', year: 1985 });
    expect(parseTitleYear('Resident.Evil.2026.1080p.MA.WEBRip.x265.10bit.DDP.Atmos.5.1-Kronos')).toEqual({ name: 'Resident Evil', year: 2026 });
  });

  it('剧集在 SxxExx 前截断，无年份', () => {
    expect(parseTitleYear('Some.Show.S01E01.1080p.WEB-DL-Group')).toEqual({ name: 'Some Show', year: undefined });
  });

  it('无年份时在分辨率/来源前截断', () => {
    expect(parseTitleYear('The Movie Name 2160p UHD BluRay x265')).toEqual({ name: 'The Movie Name', year: undefined });
  });
});

describe('pickTmdbResult', () => {
  it('年份命中且有海报的优先', () => {
    const info = pickTmdbResult([
      { media_type: 'movie', title: 'Wrong', release_date: '2000-01-01' },
      { media_type: 'movie', title: 'Right', release_date: '1985-05-01', poster_path: '/p.jpg', overview: 'desc', vote_average: 7.5, id: 42 },
    ], 1985);
    expect(info?.title).toBe('Right');
    expect(info?.year).toBe(1985);
    expect(info?.posterUrl).toBe('https://image.tmdb.org/t/p/w300/p.jpg');
    expect(info?.rating).toBe(7.5);
    expect(info?.tmdbUrl).toBe('https://www.themoviedb.org/movie/42');
  });

  it('空/无有效结果返回 null', () => {
    expect(pickTmdbResult([], 1985)).toBeNull();
    expect(pickTmdbResult(undefined)).toBeNull();
    expect(pickTmdbResult([{ media_type: 'person', name: 'x' }])).toBeNull();
  });

  it('识别 tv 类型并用 name/first_air_date', () => {
    const info = pickTmdbResult([{ media_type: 'tv', name: 'A Show', first_air_date: '2019-03-02', poster_path: '/t.jpg' }]);
    expect(info?.mediaType).toBe('tv');
    expect(info?.title).toBe('A Show');
    expect(info?.year).toBe(2019);
  });
});

describe('pickTmdbFindResult', () => {
  it('合并 movie/tv 结果并补齐 media_type', () => {
    const info = pickTmdbFindResult({
      movie_results: [
        { title: 'Wrong Movie', release_date: '1999-01-01' },
        { title: 'Band of Brothers', release_date: '2001-09-09', poster_path: '/m.jpg', id: 10 },
      ],
      tv_results: [{ name: 'A TV Show', first_air_date: '2019-03-02', id: 20 }],
    });
    expect(info?.title).toBe('Band of Brothers');
    expect(info?.year).toBe(2001);
    expect(info?.mediaType).toBe('movie');
    expect(info?.tmdbUrl).toBe('https://www.themoviedb.org/movie/10');
  });

  it('只有 tv_results 时按剧集解析', () => {
    const info = pickTmdbFindResult({ tv_results: [{ name: 'A TV Show', first_air_date: '2019-03-02', poster_path: '/t.jpg' }] });
    expect(info?.mediaType).toBe('tv');
    expect(info?.title).toBe('A TV Show');
    expect(info?.year).toBe(2019);
  });

  it('空/非数组返回 null', () => {
    expect(pickTmdbFindResult({})).toBeNull();
    expect(pickTmdbFindResult(null)).toBeNull();
    expect(pickTmdbFindResult({ movie_results: 'x', tv_results: 3 })).toBeNull();
  });
});

describe('TMDB 补充信息', () => {
  it('读取英文片名与演员头像、角色', () => {
    const enriched = enrichTmdbInfo({ title: '电影', year: 2025, overview: '', posterUrl: null,
      backdropUrl: null, mediaType: 'movie', tmdbUrl: 'https://www.themoviedb.org/movie/10' }, {
      original_language: 'zh',
      translations: { translations: [{ iso_639_1: 'en', iso_3166_1: 'US', data: { title: 'The Film' } }] },
      credits: { cast: [{ name: '演员名', original_name: 'Actor Name', character: '角色', profile_path: '/actor.jpg' }] },
    });
    expect(enriched.englishTitle).toBe('The Film');
    expect(enriched.casts?.[0]).toEqual({ name: '演员名', nameEn: 'Actor Name', role: '角色', avatar: 'https://image.tmdb.org/t/p/w185/actor.jpg' });
  });
});

describe('imdbKeywordToTitleKeyword', () => {
  const info: TmdbInfo = {
    title: 'Band of Brothers', year: 2001, overview: '', posterUrl: null, backdropUrl: null, mediaType: 'tv',
  };

  it('纯 tt 编号换成「片名 年份」', () => {
    expect(imdbKeywordToTitleKeyword('tt0108778', info)).toBe('Band of Brothers 2001');
  });

  it('混合词只替换编号，保留其余词', () => {
    expect(imdbKeywordToTitleKeyword('1080p tt0108778', info)).toBe('1080p Band of Brothers 2001');
  });

  it('TMDB 没给年份时只换片名', () => {
    expect(imdbKeywordToTitleKeyword('tt0108778', { ...info, year: undefined })).toBe('Band of Brothers');
  });
});

describe('剧集片名与年份归一', () => {
 it.each([
  ['Severance S02 1080p ATV WEB-DL DDP 5.1 Atmos H.264-NTb', undefined],
  ['Severance S02 2025 Complete 2160p WEB-DL', 2025],
  ['Severance 2025 S02 Complete 2160p WEB-DL', 2025],
  ['Severance.S02E01.2025.1080p.WEB-DL', 2025],
  ['Severance Season 2 2025 1080p WEB-DL', 2025],
 ])('相同作品的发布名只提取主体：%s', (title, year) => {
  expect(parseTitleYear(title)).toEqual({ name: 'Severance', year });
 });
});

it('TMDB 主字段缺中文时使用中文翻译并本地化地区和语言', () => {
 const base = pickTmdbResult([{ id: 95396, media_type: 'tv', name: 'Severance', original_name: 'Severance', overview: 'English plot' }])!;
 const info = enrichTmdbInfo(base, {
  production_countries: [{ name: 'United States of America', iso_3166_1: 'US' }],
  spoken_languages: [{ name: 'English', iso_639_1: 'en' }],
  translations: { translations: [{ iso_639_1: 'zh', iso_3166_1: 'CN', data: { name: '人生切割术', overview: '马克在卢蒙公司带领一支团队。' } }] },
 });
 expect(info).toMatchObject({ title: '人生切割术', countries: ['美国'], languages: ['英语'], overview: '马克在卢蒙公司带领一支团队。' });
});
