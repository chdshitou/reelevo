import { describe, expect, it } from 'vitest';
import { mediaSource, mediaTitleHref, preciseMediaTitle, preciseMediaQuery } from './media-selection';
import { doubanInfoFromApiEntry, type DoubanInfo } from './douban';
import { enrichTmdbInfo, pickTmdbResult } from './tmdb';

const info: DoubanInfo = { title: '中文译名', originalTitle: 'Original title', englishTitle: 'English title', genres: '', overview: '' };

describe('精准匹配片名规则', () => {
  it.each(['zh', 'zh-CN', 'yue', 'cmn', 'nan', '汉语普通话', '粵語', 'Mandarin', 'Cantonese'])('华语语言 %s 使用英文片名', (language) => {
    expect(preciseMediaTitle({ ...info, originalTitle: '原片名', originalLanguage: language })).toEqual({ title: 'English title', chinese: true, fallback: false });
  });
  it.each(['ja', 'ko', 'fr', 'en'])('非华语语言 %s 使用原片名，不用中文译名或英文译名', (language) => {
    expect(preciseMediaTitle({ ...info, originalTitle: '原題', originalLanguage: language }).title).toBe('原題');
  });
  it('豆瓣主要语言判断华语，但不按中文译名、汉字或产地判断', () => {
    expect(preciseMediaTitle({ ...info, languages: ['粤语', '英语'] }).title).toBe('English title');
    expect(preciseMediaTitle({ ...info, originalTitle: '怪物', languages: ['日语'] }).chinese).toBe(false);
    expect(preciseMediaTitle(info).chinese).toBe(false);
  });
  it('缺失目标片名时显式标记回退，不产生空关键词', () => {
    expect(preciseMediaTitle({ ...info, originalLanguage: 'zh', englishTitle: undefined })).toEqual({ title: 'Original title', chinese: true, fallback: true });
    expect(preciseMediaTitle({ ...info, originalTitle: undefined, englishTitle: undefined })).toEqual({ title: '中文译名', chinese: false, fallback: true });
  });
  it('豆瓣 API 新旧格式保留语言和英文别名', () => {
    const current = doubanInfoFromApiEntry({ title: '流浪地球', original_title: '流浪地球', languages: ['汉语普通话', '英语'], aka: ['The Wandering Earth'] });
    expect(current?.languages).toEqual(['汉语普通话', '英语']);
    expect(preciseMediaTitle(current!).title).toBe('The Wandering Earth');
    expect(doubanInfoFromApiEntry({ title: '电影', attrs: { language: ['粤语'] } })?.languages).toEqual(['粤语']);
  });
  it('TMDB 搜索和详情保留原始语言与来源链接，英文译名不覆盖原片名', () => {
    const result = pickTmdbResult([{ id: 123, media_type: 'movie', title: '怪物', original_title: '怪物', original_language: 'ja' }])!;
    const enriched = enrichTmdbInfo(result, { translations: { translations: [{ iso_639_1: 'en', data: { title: 'Monster' } }] } });
    expect(enriched).toMatchObject({ originalLanguage: 'ja', originalTitle: '怪物', englishTitle: 'Monster', tmdbUrl: 'https://www.themoviedb.org/movie/123' });
  });
});

describe('影片来源链接', () => {
  const hit = { siteId: 'one', siteName: 'PT', title: 'Release', link: 'https://pt.example/details.php?id=1', doubanId: '123', tmdbUrl: 'https://www.themoviedb.org/movie/456' };
  it('候选优先标注豆瓣，TMDB 候选保留 movie/tv 对应页面', () => {
    expect(mediaSource(hit)).toEqual({ kind: 'douban', label: '豆', url: 'https://movie.douban.com/subject/123/' });
    expect(mediaSource({ tmdbUrl: 'https://www.themoviedb.org/tv/456' })?.label).toBe('TMDB');
  });
  it('信息区按实际片名来源跳转，不被其它评分来源覆盖', () => {
    expect(mediaTitleHref({ ...hit, titleSource: 'tmdb' })).toBe(hit.tmdbUrl);
    expect(mediaTitleHref({ ...hit, titleSource: 'douban' })).toBe('https://movie.douban.com/subject/123/');
    expect(mediaTitleHref({ ...hit, titleSource: 'site' })).toBe(hit.link);
    expect(mediaTitleHref(hit)).toBe('https://movie.douban.com/subject/123/');
  });
  it('无有效来源不编造链接，不接受脚本协议或伪造来源域名', () => {
    expect(mediaSource({ doubanId: '../abc', tmdbUrl: 'https://www.themoviedb.org.evil.test/movie/1' })).toBeNull();
    expect(mediaSource({ tmdbUrl: 'javascript:alert(1)' })).toBeNull();
    expect(mediaTitleHref({ ...hit, titleSource: 'site', link: 'javascript:alert(1)' })).toBeUndefined();
  });
});

describe('精准匹配全部季查询', () => {
 it('按条目保留年份，全部季去掉英文季号和年份', () => {
  const info = { title: '人生切割术 第二季', originalTitle: 'Severance Season 2', year: '2025', genres: '', overview: '' };
  expect(preciseMediaQuery(info)).toBe('Severance Season 2 2025');
  expect(preciseMediaQuery(info, true)).toBe('Severance');
 });
 it('华语剧英文别名同样去掉季集后缀', () => {
  const info = { title: '大江大河 第二季', englishTitle: 'Like a Flowing River S02', languages: ['汉语普通话'], year: '2020', genres: '', overview: '' };
  expect(preciseMediaQuery(info, true)).toBe('Like a Flowing River');
 });
});
