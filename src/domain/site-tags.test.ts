import { describe, expect, it } from 'vitest';
import { SITE_TAGS, mapCategoriesToTags, normalizeSiteTags } from './site-tags';

describe('mapCategoriesToTags', () => {
  it('exposes the built-in standard tags', () => {
    expect(SITE_TAGS).toEqual(['MOVIE', 'TV', 'MUSIC', 'GAME', 'AUDIO', '9KG', 'BOOK', 'LEARNING', 'COMICS', 'DOCUMENTARY', 'CARTOON', 'VARIETY SHOW', 'MV', 'MAC', 'SPORTS', 'SOFTWARE']);
  });

  it('maps each Chinese category to its standard tag', () => {
    expect(mapCategoriesToTags(['电影'])).toEqual(['MOVIE']);
    expect(mapCategoriesToTags(['影片'])).toEqual(['MOVIE']);
    expect(mapCategoriesToTags(['电视剧'])).toEqual(['TV']);
    expect(mapCategoriesToTags(['剧集'])).toEqual(['TV']);
    expect(mapCategoriesToTags(['音乐'])).toEqual(['MUSIC']);
    expect(mapCategoriesToTags(['游戏'])).toEqual(['GAME']);
    expect(mapCategoriesToTags(['有声书'])).toEqual(['AUDIO']);
    expect(mapCategoriesToTags(['成人'])).toEqual(['9KG']);
    expect(mapCategoriesToTags(['电子书'])).toEqual(['BOOK']);
    expect(mapCategoriesToTags(['书籍'])).toEqual(['BOOK']);
    expect(mapCategoriesToTags(['动画'])).toEqual(['CARTOON']);
    expect(mapCategoriesToTags(['动漫'])).toEqual(['COMICS']);
    expect(mapCategoriesToTags(['漫画'])).toEqual(['COMICS']);
    expect(mapCategoriesToTags(['纪录片'])).toEqual(['DOCUMENTARY']);
    expect(mapCategoriesToTags(['综艺'])).toEqual(['VARIETY SHOW']);
    expect(mapCategoriesToTags(['MV'])).toEqual(['MV']);
    expect(mapCategoriesToTags(['MAC'])).toEqual(['MAC']);
    expect(mapCategoriesToTags(['Mac'])).toEqual(['MAC']);
    expect(mapCategoriesToTags(['体育'])).toEqual(['SPORTS']);
    expect(mapCategoriesToTags(['软件'])).toEqual(['SOFTWARE']);
    expect(mapCategoriesToTags(['动画片'])).toEqual(['CARTOON']);
  });

  it('keeps SITE_TAGS order and dedupes across categories', () => {
    expect(mapCategoriesToTags(['剧集', '电影', '影片'])).toEqual(['MOVIE', 'TV']);
    expect(mapCategoriesToTags(['音乐', '游戏', '音乐'])).toEqual(['MUSIC', 'GAME']);
  });

  it('ignores unknown or empty categories', () => {
    expect(mapCategoriesToTags(['其他', '未分类', ''])).toEqual([]);
    expect(mapCategoriesToTags([])).toEqual([]);
  });

  it('maps 学习 to LEARNING', () => {
    expect(mapCategoriesToTags(['学习'])).toEqual(['LEARNING']);
    expect(mapCategoriesToTags(['教育', '教程'])).toEqual(['LEARNING']);
  });
});

describe('normalizeSiteTags', () => {
  it('中文分类统一成英文标签', () => {
    expect(normalizeSiteTags(['电影'])).toEqual(['MOVIE']);
    expect(normalizeSiteTags(['剧集', '电影'])).toEqual(['MOVIE', 'TV']);
    expect(normalizeSiteTags(['学习'])).toEqual(['LEARNING']);
  });

  it('英文标签原样保留（大小写不敏感），并按 SITE_TAGS 规范序输出', () => {
    expect(normalizeSiteTags(['movie'])).toEqual(['MOVIE']);
    expect(normalizeSiteTags(['tv', 'movie'])).toEqual(['MOVIE', 'TV']);
    expect(normalizeSiteTags(['9kg'])).toEqual(['9KG']);
  });

  it('同一站的中文分类与英文标签去重后只出一个', () => {
    expect(normalizeSiteTags(['MOVIE'], ['电影'])).toEqual(['MOVIE']);
    expect(normalizeSiteTags(['电影'], ['MOVIE', '影片'])).toEqual(['MOVIE']);
  });

  it('自定义的非中文标签原样保留，追加在规范标签之后', () => {
    expect(normalizeSiteTags(['电影', 'MYFAV'])).toEqual(['MOVIE', 'MYFAV']);
    expect(normalizeSiteTags(['MYFAV', '电影', 'MYFAV'])).toEqual(['MOVIE', 'MYFAV']);
  });

  it('不在词表里的中文不展示，避免又出现中英混排', () => {
    expect(normalizeSiteTags(['其它', '未分类'])).toEqual([]);
    expect(normalizeSiteTags([])).toEqual([]);
    expect(normalizeSiteTags(['', '  '])).toEqual([]);
  });
});
