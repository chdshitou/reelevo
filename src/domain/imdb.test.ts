import { describe, expect, it } from 'vitest';
import { pickImdbInfo } from './imdb';

const entry = {
  Response: 'True',
  Title: 'The Shawshank Redemption',
  Year: '1994',
  imdbID: 'tt0111161',
  imdbRating: '9.3',
  imdbVotes: '3,235,958',
  Type: 'movie',
};

describe('pickImdbInfo', () => {
  it('归一有效条目', () => {
    expect(pickImdbInfo(entry, { title: 'The Shawshank Redemption', year: 1994, mediaType: 'movie' })).toEqual({
      imdbId: 'tt0111161',
      rating: '9.3',
      votes: '3,235,958',
      title: 'The Shawshank Redemption',
      year: '1994',
    });
  });

  it('剧集年份区间取首年，series 归为 tv', () => {
    const info = pickImdbInfo(
      { ...entry, Title: 'Breaking Bad', Year: '2008–2013', Type: 'series' },
      { title: 'Breaking Bad', year: 2008, mediaType: 'tv' },
    );
    expect(info?.year).toBe('2008');
    expect(info?.rating).toBe('9.3');
  });

  it('拒绝 Response:False / 无评分 / 编号格式错', () => {
    expect(pickImdbInfo({ Response: 'False', Error: 'Movie not found!' }, { title: 'x' })).toBeNull();
    expect(pickImdbInfo({ ...entry, imdbRating: 'N/A' }, { title: 'The Shawshank Redemption' })).toBeNull();
    expect(pickImdbInfo({ ...entry, imdbID: '0111161' }, { title: 'The Shawshank Redemption' })).toBeNull();
  });

  it('年份冲突即拒绝', () => {
    expect(pickImdbInfo(entry, { title: 'The Shawshank Redemption', year: 1995 })).toBeNull();
  });

  it('标题对不上即拒绝（防止模糊匹配跑偏）', () => {
    expect(pickImdbInfo(entry, { title: 'The Green Mile' })).toBeNull();
    expect(pickImdbInfo(entry, { title: 'Shawshank' })).toBeNull();
  });

  it('标题词序/虚词/额外修饰词不影响匹配', () => {
    expect(pickImdbInfo(entry, { title: 'shawshank redemption the' })?.imdbId).toBe('tt0111161');
    expect(pickImdbInfo(entry, { title: 'The Shawshank Redemption Director Cut' })?.imdbId).toBe('tt0111161');
  });

  it('类型冲突即拒绝（电影评分不挂到同名剧集）', () => {
    expect(pickImdbInfo(entry, { title: 'The Shawshank Redemption', mediaType: 'tv' })).toBeNull();
  });

  it('缺票数时仍返回评分', () => {
    const info = pickImdbInfo({ ...entry, imdbVotes: 'N/A' }, { title: 'The Shawshank Redemption' });
    expect(info?.rating).toBe('9.3');
    expect(info?.votes).toBeUndefined();
  });
});
