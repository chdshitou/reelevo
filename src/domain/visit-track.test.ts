import { describe, expect, it } from 'vitest';
import { mergeVisit, normalizeVisitHost, parseVisitedHosts, visitedHostsToEntries } from './visit-track';

describe('parseVisitedHosts', () => {
  it('容错解析并归一化 host', () => {
    const hosts = parseVisitedHosts(JSON.stringify([
      { host: 'WWW.PT.sjtu.edu.cn', at: 10, count: 3 },
      { host: '', at: 1 },
      'bad',
      { host: 'hdsky.me' },
    ]));
    expect(hosts).toEqual([
      { host: 'pt.sjtu.edu.cn', at: 10, count: 3 },
      { host: 'hdsky.me', at: 0, count: 1 },
    ]);
  });

  it('脏数据/空返回空数组', () => {
    expect(parseVisitedHosts('not json')).toEqual([]);
    expect(parseVisitedHosts(null)).toEqual([]);
  });
});

describe('mergeVisit', () => {
  it('新 host 前插，已有 host 更新计数并前移', () => {
    let list = mergeVisit([], 'a.com', 1);
    list = mergeVisit(list, 'b.com', 2);
    list = mergeVisit(list, 'a.com', 3);
    expect(list[0]).toEqual({ host: 'a.com', at: 3, count: 2 });
    expect(list.map((h) => h.host)).toEqual(['a.com', 'b.com']);
  });

  it('超出容量按 FIFO 淘汰', () => {
    let list = mergeVisit([], 'a.com', 1);
    list = mergeVisit(list, 'b.com', 2);
    const capped = mergeVisit(list, 'c.com', 3, 2);
    expect(capped.map((h) => h.host)).toEqual(['c.com', 'b.com']); // 淘汰最旧的 a.com
  });
});

describe('visitedHostsToEntries', () => {
  it('转成浏览条目', () => {
    const entries = visitedHostsToEntries([{ host: 'pt.sjtu.edu.cn', at: 1, count: 5 }]);
    expect(entries[0]).toEqual({ url: 'https://pt.sjtu.edu.cn/', visitCount: 5, title: 'pt.sjtu.edu.cn' });
  });
});

describe('normalizeVisitHost', () => {
  it('去 www 与小写', () => {
    expect(normalizeVisitHost('  WWW.Example.COM ')).toBe('example.com');
  });
});
