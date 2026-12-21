import { describe, expect, it } from 'vitest';
import { formatSize, formatSizeAsGb, parseSize, tidyStatValue } from './size';

describe('体积解析与格式化', () => {
  it('解析带单位的文本', () => {
    expect(parseSize('1.5 TB')).toBe(1.5 * 1024 ** 4);
    expect(parseSize('512 GiB')).toBe(512 * 1024 ** 3);
    expect(parseSize(undefined)).toBe(0);
  });

  it('格式化字节数', () => {
    expect(formatSize(1024 ** 4)).toBe('1 TB');
    expect(formatSize(1.5 * 1024 ** 4)).toBe('1.50 TB');
  });

  it('统一换算成 GB，最多保留两位小数', () => {
    expect(formatSizeAsGb(1024 ** 3)).toBe('1 GB');
    expect(formatSizeAsGb(1.234 * 1024 ** 3)).toBe('1.23 GB');
    expect(formatSizeAsGb(0)).toBe('0 GB');
  });
});

describe('统计数字展示归一', () => {
  it('带小数的保留 1 位', () => {
    expect(tidyStatValue('5.88 TiB')).toBe('5.9 TiB');
    expect(tidyStatValue('262.46 GiB')).toBe('262.5 GiB');
    expect(tidyStatValue('5455.83')).toBe('5455.8');
    expect(tidyStatValue('262.46')).toBe('262.5');
    expect(tidyStatValue('1.1 GiB')).toBe('1.1 GiB');
    expect(tidyStatValue('12.6 GiB')).toBe('12.6 GiB');
    expect(tidyStatValue('21.1\u00a0GiB')).toBe('21.1 GiB');
  });

  it('整数的原样返回，不补小数点也不动千分位', () => {
    expect(tidyStatValue('1 TB')).toBe('1 TB');
    expect(tidyStatValue('0 B')).toBe('0 B');
    expect(tidyStatValue('5961506')).toBe('5961506');
    expect(tidyStatValue('5 961 506')).toBe('5 961 506');
    expect(tidyStatValue('1,024 GB')).toBe('1,024 GB');
  });

  it('四舍五入后落到整数上去掉小数', () => {
    expect(tidyStatValue('0.00')).toBe('0');
    expect(tidyStatValue('5.96')).toBe('6');
    expect(tidyStatValue('2.05 TiB')).toBe('2.1 TiB');
  });

  it('空值与无法识别的文本原样返回', () => {
    expect(tidyStatValue(undefined)).toBe('');
    expect(tidyStatValue('')).toBe('');
    expect(tidyStatValue('—')).toBe('—');
    expect(tidyStatValue('inf')).toBe('inf');
  });
});
