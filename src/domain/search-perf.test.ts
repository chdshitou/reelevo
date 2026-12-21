import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SEARCH_PERF,
  SEARCH_PERF_FIELDS,
  clampSearchPerfValue,
  normalizeSearchPerf,
  searchPerfDiff,
} from './search-perf';

describe('搜索性能默认值', () => {
  it('默认值都落在各自的可调范围内', () => {
    for (const field of SEARCH_PERF_FIELDS) {
      const value = DEFAULT_SEARCH_PERF[field.key];
      expect(value).toBeGreaterThanOrEqual(field.min);
      expect(value).toBeLessThanOrEqual(field.max);
    }
  });

  it('默认偏保守：低并发 + 有请求间隔 + 单批限量，避免打挂站点', () => {
    expect(DEFAULT_SEARCH_PERF.siteConcurrency).toBeLessThanOrEqual(4);
    expect(DEFAULT_SEARCH_PERF.detailIntervalSec).toBeGreaterThan(0);
    expect(DEFAULT_SEARCH_PERF.hydrateGroupLimit).toBeLessThanOrEqual(40);
  });

  it('时间参数的默认值与范围都是「秒」，默认值落在范围内', () => {
    const timeout = SEARCH_PERF_FIELDS.find((field) => field.key === 'siteTimeoutSec')!;
    const interval = SEARCH_PERF_FIELDS.find((field) => field.key === 'detailIntervalSec')!;
    expect(timeout.unit).toBe('秒');
    expect(interval.unit).toBe('秒');
    expect(timeout.default).toBe(15);
    expect(timeout.min).toBe(5);
    expect(timeout.max).toBe(60);
    expect(interval.default).toBe(0.4);
    expect(interval.min).toBe(0);
    expect(interval.max).toBe(3);
    // 小数步长：0.1 秒一档
    expect(interval.step).toBe(0.1);
  });
});

describe('性能值钳制', () => {
  it('越界值贴边，非数字回落默认', () => {
    expect(clampSearchPerfValue('siteConcurrency', 99)).toBe(8);
    expect(clampSearchPerfValue('siteConcurrency', 0)).toBe(1);
    expect(clampSearchPerfValue('siteTimeoutSec', 1)).toBe(5);
    expect(clampSearchPerfValue('siteTimeoutSec', 9999)).toBe(60);
    expect(clampSearchPerfValue('detailIntervalSec', 99999)).toBe(3);
    expect(clampSearchPerfValue('hydrateGroupLimit', 5)).toBe(10);
    expect(clampSearchPerfValue('hydrateGroupLimit', 1000)).toBe(100);
  });

  it('接受数字字符串（输入框 value 的形态）', () => {
    expect(clampSearchPerfValue('siteTimeoutSec', '20')).toBe(20);
    expect(clampSearchPerfValue('mediaConcurrency', '2.6')).toBe(3);
    expect(clampSearchPerfValue('mediaConcurrency', 'abc')).toBe(DEFAULT_SEARCH_PERF.mediaConcurrency);
    expect(clampSearchPerfValue('siteConcurrency', null)).toBe(DEFAULT_SEARCH_PERF.siteConcurrency);
  });

  it('小数步长留住小数：0.4 秒不会被 round 成 0', () => {
    expect(clampSearchPerfValue('detailIntervalSec', 0.4)).toBe(0.4);
    expect(clampSearchPerfValue('detailIntervalSec', '0.25')).toBe(0.3);
    expect(clampSearchPerfValue('detailIntervalSec', 0.44)).toBe(0.4);
    // 整数步长的字段仍然取整
    expect(clampSearchPerfValue('siteTimeoutSec', 15.7)).toBe(16);
  });

  it('未知字段返回 0（上层按无效值处理，不会把水合 Worker 打成 0 个）', () => {
    expect(clampSearchPerfValue('nope' as 'siteConcurrency', 7)).toBe(0);
  });
});

describe('归一整份配置', () => {
  it('缺字段补默认、脏值钳回范围', () => {
    const perf = normalizeSearchPerf({ siteConcurrency: 99, detailIntervalSec: 'oops' });
    expect(perf.siteConcurrency).toBe(8);
    expect(perf.detailIntervalSec).toBe(DEFAULT_SEARCH_PERF.detailIntervalSec);
    expect(perf.siteTimeoutSec).toBe(DEFAULT_SEARCH_PERF.siteTimeoutSec);
  });

  it('空值 / 非对象都给一份完整默认配置', () => {
    expect(normalizeSearchPerf(undefined)).toEqual(DEFAULT_SEARCH_PERF);
    expect(normalizeSearchPerf(null)).toEqual(DEFAULT_SEARCH_PERF);
    expect(normalizeSearchPerf('x')).toEqual(DEFAULT_SEARCH_PERF);
  });

  it('差异项只列真正改过的字段', () => {
    expect(searchPerfDiff({ ...DEFAULT_SEARCH_PERF })).toEqual([]);
    expect(searchPerfDiff({ ...DEFAULT_SEARCH_PERF, siteConcurrency: 6, hydrateGroupLimit: 20 }).sort())
      .toEqual(['hydrateGroupLimit', 'siteConcurrency']);
  });
});
