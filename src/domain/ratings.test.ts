import { describe, expect, it } from 'vitest';
import {
  letterboxdUrls,
  metacriticUrls,
  parseLetterboxdPage,
  parseMetacriticPage,
  parseRottenTomatoesPage,
  rottenTomatoesUrl,
  slugifyTitle,
} from './ratings';

/**
 * 烂番茄影片页片段（实测结构）：
 * 1. <media-scorecard> web component 先渲染，分数槽位写成 HTML 属性 slot="audienceScore"，
 *    同样含带引号的键名——按属性位置取 JSON 块会串到 scoreboard 父对象；
 * 2. 内嵌 JSON 的 scoreboard 父对象里 audienceScore 排在 criticsScore 前面，
 *    父块内第一个 scorePercent 是观众分——影评人分必须按带冒号的键名定位
 */
function rtPage(name: string, critics?: string, audience?: string): string {
  const criticsJson = critics == null ? '' : `,"criticsScore":{"averageRating":"8.40","certified":true,"likedCount":429,"notLikedCount":37,"ratingCount":466,"reviewCount":466,"reviewsPageUrl":"/m/x/reviews","scorePercent":"${critics}","sentiment":"POSITIVE","title":"Tomatometer"}`;
  const audienceJson = audience == null ? '' : `,"audienceScore":{"averageRating":"4.7","bandedRatingCount":"5,000+ Verified Ratings","certified":true,"reviewsPageUrl":"/m/x/reviews/verified-audience","scorePercent":"${audience}","sentiment":"POSITIVE","title":"Popcornmeter"}`;
  const scorecards = [
    critics == null ? '' : '<media-scorecard slot="criticsScore"></media-scorecard>',
    audience == null ? '' : '<media-scorecard slot="audienceScore"></media-scorecard>',
  ].join('');
  return `<html><head><title>${name} | Rotten Tomatoes</title></head><body>${scorecards}<script>window.data={"scoreboard":{"scorePercent":""${audienceJson}${criticsJson}};</script></body></html>`;
}

/** Metacritic 影片页片段（实测结构：语义化 title 属性） */
function mtcPage(name: string, critic?: string, user?: string): string {
  const criticAttr = critic == null ? '' : `<span class="metascore_w" title="Metascore ${critic} out of 100">${critic}</span>`;
  const userAttr = user == null ? '' : `<span class="metascore_w user" title="User score ${user} out of 10">${user}</span>`;
  return `<html><head><title>${name} Reviews - Metacritic</title></head><body>${criticAttr}${userAttr}<div>"userScore":1312</div></body></html>`;
}

/** Letterboxd 影片页片段（实测结构：页名带 (年份)，JSON-LD 带 ratingValue） */
function lbxPage(name: string, year: number, rating: string): string {
  return `<html><head><title>&lrm;${name} (${year}) directed by Denis Villeneuve &bull; Reviews, film + cast &bull; Letterboxd</title></head><body><script type="application/ld+json">{"@type":"Movie","aggregateRating":{"@type":"AggregateRating","ratingCount":123456,"bestRating":5,"worstRating":0.5,"ratingValue":${rating}}</script></body></html>`;
}

const dune = { title: 'Dune: Part Two', year: 2024, mediaType: 'movie' as const };

describe('slugifyTitle', () => {
  it('标点压成单个连接符，& 转 and', () => {
    expect(slugifyTitle('Dune: Part Two', '_')).toBe('dune_part_two');
    expect(slugifyTitle('Dune: Part Two', '-')).toBe('dune-part-two');
    expect(slugifyTitle('Beauty & the Beast', '_')).toBe('beauty_and_the_beast');
    expect(slugifyTitle("Ocean's 11", '-')).toBe('oceans-11');
  });

  it('去变音符号并小写', () => {
    expect(slugifyTitle('Amélie', '-')).toBe('amelie');
    expect(slugifyTitle('Léon', '-')).toBe('leon');
  });
});

describe('页面地址', () => {
  it('烂番茄电影 /m/、剧集 /tv/', () => {
    expect(rottenTomatoesUrl('Dune: Part Two')).toBe('https://www.rottentomatoes.com/m/dune_part_two');
    expect(rottenTomatoesUrl('The Last of Us', 'tv')).toBe('https://www.rottentomatoes.com/tv/the_last_of_us');
  });

  it('Metacritic 候选 [无年份, 带年份]', () => {
    expect(metacriticUrls('Dune', 'movie', 2021)).toEqual([
      'https://www.metacritic.com/movie/dune/',
      'https://www.metacritic.com/movie/dune-2021/',
    ]);
    expect(metacriticUrls('The Last of Us', 'tv')).toEqual(['https://www.metacritic.com/tv/the-last-of-us/']);
  });

  it('Letterboxd 候选 [无年份, 带年份]', () => {
    expect(letterboxdUrls('Dune', 2021)).toEqual([
      'https://letterboxd.com/film/dune/',
      'https://letterboxd.com/film/dune-2021/',
    ]);
  });
});

describe('parseRottenTomatoesPage', () => {
  it('取影评人与观众双分（scorePercent）', () => {
    const scores = parseRottenTomatoesPage(rtPage('Dune: Part Two', '92%', '95%'), dune);
    expect(scores).toEqual({ critics: 92, audience: 95, criticVotes: '466', audienceVotes: '5,000+' });
  });

  it('兼容旧结构的 score 字段', () => {
    const html = `<html><head><title>Dune | Rotten Tomatoes</title></head><body><script>{"criticsScore":{"score":89},"audienceScore":{"score":98}}</script></body></html>`;
    expect(parseRottenTomatoesPage(html, { title: 'Dune', year: 2021 })).toEqual({ critics: 89, audience: 98 });
  });

  it('兼容老 key 名 tomatometerscore / popcornmeter', () => {
    const html = `<html><head><title>Dune | Rotten Tomatoes</title></head><body><script>{"tomatometerscore":{"scorePercent":"83%"},"popcornmeter":{"scorePercent":"90%"}}</script></body></html>`;
    expect(parseRottenTomatoesPage(html, { title: 'Dune' })).toEqual({ critics: 83, audience: 90 });
  });

  it('年份后缀页标题带 (2021)，剥掉后仍能对上', () => {
    expect(parseRottenTomatoesPage(rtPage('Dune (2021)', '82%', '94%'), { title: 'Dune', year: 2021 }))
      .toEqual({ critics: 82, audience: 94, criticVotes: '466', audienceVotes: '5,000+' });
  });

  it('web component 属性 + 父对象 audienceScore 在前，不串分', () => {
    // 回归：rtPage 夹具复现真实页面——slot="audienceScore" 属性在前、
    // scoreboard 父对象里 audienceScore 排在 criticsScore 前；旧的按属性位置取块
    // 会让影评人分解析成观众分（把 95 当 92）
    const scores = parseRottenTomatoesPage(rtPage('Dune: Part Two', '92%', '95%'), dune);
    expect(scores?.critics).toBe(92);
    expect(scores?.audience).toBe(95);
  });

  it('只有影评人分时观众为 undefined', () => {
    expect(parseRottenTomatoesPage(rtPage('Dune: Part Two', '92%'), dune)).toEqual({ critics: 92, audience: undefined, criticVotes: '466' });
  });

  it('页片名对不上（404 页 / 同名老片）返回 null', () => {
    expect(parseRottenTomatoesPage(rtPage('Rotten Tomatoes: Movies'), dune)).toBeNull();
    expect(parseRottenTomatoesPage(rtPage('Dune'), { title: 'Dune: Part Two', year: 2024 })).toBeNull();
  });

  it('页面对但无任何评分为 null', () => {
    expect(parseRottenTomatoesPage(rtPage('Dune: Part Two'), dune)).toBeNull();
  });
});

describe('parseMetacriticPage', () => {
  it('取影评人与用户双分', () => {
    expect(parseMetacriticPage(mtcPage('Dune: Part Two', '79', '8.4'), dune)).toEqual({ critic: 79, user: 8.4 });
  });

  it('无 metascore（tbd）时只有用户分', () => {
    expect(parseMetacriticPage(mtcPage('Dune: Part Two', undefined, '8.4'), dune)).toEqual({ critic: undefined, user: 8.4 });
  });

  it('忽略内嵌 JSON 脏数据（"userScore":1312 是计数不是分数）', () => {
    expect(parseMetacriticPage(mtcPage('Dune: Part Two', '79', '8.4'), dune)).toEqual({ critic: 79, user: 8.4 });
  });

  it('页片名对不上返回 null', () => {
    expect(parseMetacriticPage(mtcPage('Dune', '79', '8.4'), dune)).toBeNull();
    expect(parseMetacriticPage(mtcPage('Dune: Part Two'), dune)).toBeNull();
  });
});

describe('parseLetterboxdPage', () => {
  it('取平均分（满分 5）', () => {
    expect(parseLetterboxdPage(lbxPage('Dune: Part Two', 2024, '4.37'), dune)).toEqual({ rating: 4.37, votes: '123456' });
  });

  it('页名年份与期望差超过 1 年（落到老片）返回 null', () => {
    expect(parseLetterboxdPage(lbxPage('Dune', 1984, '3.8'), { title: 'Dune', year: 2021 })).toBeNull();
  });

  it('电影节首映年与公映差 1 年内放行', () => {
    expect(parseLetterboxdPage(lbxPage('Dune: Part Two', 2023, '4.37'), dune)).toEqual({ rating: 4.37, votes: '123456' });
  });

  it('页片名对不上返回 null', () => {
    expect(parseLetterboxdPage(lbxPage('Dune', 2021, '4.37'), dune)).toBeNull();
  });

  it('无评分字段返回 null', () => {
    expect(parseLetterboxdPage('<html><head><title>Dune: Part Two (2024) directed by x</title></head><body></body></html>', dune)).toBeNull();
  });

  it('无 JSON-LD 时退化到页面内嵌 ratingValue', () => {
    const html = `<html><head><title>Dune: Part Two (2024) directed by x</title></head><body><script>var x = {"ratingValue":4.37};</script></body></html>`;
    expect(parseLetterboxdPage(html, dune)).toEqual({ rating: 4.37 });
  });
});

describe('MTC 评分人数', () => {
 it('分别从影评人与用户摘要读取计数，不串用两种分母', () => {
  const html = mtcPage('Dune: Part Two', '79', '8.4') + '<script>{"criticScoreSummary":{"reviewCount":62},"userScoreSummary":{"ratingCount":1246}}</script>';
  expect(parseMetacriticPage(html, dune)).toEqual({ critic: 79, user: 8.4, criticVotes: '62', userVotes: '1246' });
 });
});
