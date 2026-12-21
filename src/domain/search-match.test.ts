/**
 * 聚合搜索本地复核：验证「Band of Brothers」不再混入 Band of Gold / Brotherhood /
 * Bandwidth，以及引号短语、排除词、IMDb 编号、年份精度、中文子串等规则。
 */
import { describe, expect, it } from 'vitest';
import { hitMatchesQuery, normalizeMatchText, parseSearchQuery, searchHitRelevant } from './search-match';
import type { SearchHit } from './site-query';

function hit(over: Partial<SearchHit>): SearchHit {
  return { siteId: 's', siteName: 'S', title: '', link: '', ...over };
}

describe('normalizeMatchText', () => {
  it('NFKC + 小写 + 去重音 + 标点分隔符统一为空格', () => {
    expect(normalizeMatchText('Band_of-Brothers.2001')).toBe('band of brothers 2001');
    expect(normalizeMatchText('Amélie')).toBe('amelie');
    expect(normalizeMatchText('1080p BluRay')).toBe('1080p bluray');
  });
});

describe('parseSearchQuery', () => {
  it('拆分必含词、停用词、引号短语、排除词与 IMDb 编号', () => {
    const q = parseSearchQuery('Band of "the Brothers" -cam tt0185906');
    expect(q.words).toEqual(['band']);        // of 是停用词；"the Brothers" 被引号收成短语
    expect(q.softWords).toEqual(['of']);
    expect(q.phrases).toEqual(['the brothers']);
    expect(q.excludes).toEqual(['cam']);
    expect(q.imdbId).toBe('tt0185906');
  });
  it('引号短语原样保留（归一后）', () => {
    expect(parseSearchQuery('"band of brothers"').phrases).toEqual(['band of brothers']);
  });
});

describe('hitMatchesQuery 相关性', () => {
  const q = parseSearchQuery('Band of Brothers');
  it('保留真正匹配的标题', () => {
    expect(searchHitRelevant('Band of Brothers', hit({ title: 'Band of Brothers 2001 S01 1080p BluRay' }))).toBe(true);
  });
  it('滤掉只命中个别词的结果', () => {
    expect(searchHitRelevant('Band of Brothers', hit({ title: 'Band of Gold 1997' }))).toBe(false);
    expect(searchHitRelevant('Band of Brothers', hit({ title: 'Brotherhood 2010' }))).toBe(false);
    expect(searchHitRelevant('Band of Brothers', hit({ title: 'Bandwidth Tester 2020' }))).toBe(false);
  });
  it('省略虚词的标题仍算匹配（Band Brothers）', () => {
    expect(searchHitRelevant('Band of Brothers', hit({ title: 'Band Brothers 2001' }))).toBe(true);
  });
  it('年份参与精度：用户给了 2001 就不留 1999', () => {
    expect(searchHitRelevant('Band of Brothers 2001', hit({ title: 'Band of Brothers 2001' }))).toBe(true);
    expect(searchHitRelevant('Band of Brothers 2001', hit({ title: 'Band of Brothers 1999' }))).toBe(false);
  });
  it('副标题也参与匹配（标题缺词时）', () => {
    expect(searchHitRelevant('Band of Brothers', hit({ title: '兄弟连', subtitleText: 'Band of Brothers 2001 S01' }))).toBe(true);
  });
  it('引号短语要求连续', () => {
    expect(searchHitRelevant('"band of brothers"', hit({ title: 'Band of Brothers 2001' }))).toBe(true);
    expect(searchHitRelevant('"band brothers"', hit({ title: 'Band of Brothers 2001' }))).toBe(false);
  });
  it('排除词本地过滤', () => {
    expect(searchHitRelevant('brothers -cam', hit({ title: 'Brothers 2001 BluRay' }))).toBe(true);
    expect(searchHitRelevant('brothers -cam', hit({ title: 'Brothers 2001 CAM' }))).toBe(false);
  });
  it('中文连续子串匹配', () => {
    expect(searchHitRelevant('兄弟连', hit({ title: '兄弟连 2001' }))).toBe(true);
    expect(searchHitRelevant('兄弟连', hit({ title: '兄弟 2001' }))).toBe(false);
  });
  it('IMDb 编号：冲突即排除，缺失不误杀', () => {
    expect(searchHitRelevant('tt0185906', hit({ title: 'X', imdbId: 'tt0185906' }))).toBe(true);
    expect(searchHitRelevant('tt0185906', hit({ title: 'X', imdbId: 'tt9999999' }))).toBe(false);
    expect(searchHitRelevant('tt0185906', hit({ title: 'X' }))).toBe(true);
  });
  it('空查询不过滤任何结果', () => {
    expect(hitMatchesQuery(parseSearchQuery('   '), hit({ title: 'anything' }))).toBe(true);
  });
  it('必含词为空且无其它条件时保留', () => {
    expect(hitMatchesQuery(parseSearchQuery('the'), hit({ title: 'whatever' }))).toBe(true);
  });
});
