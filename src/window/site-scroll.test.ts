import { describe, expect, it } from 'vitest';
import { MIN_THUMB, scrollLeftFromThumb, scrollLeftFromTrackClick, thumbLayout } from './site-scroll';

describe('thumbLayout', () => {
  it('内容不超宽时不显示滚动轨', () => {
    expect(thumbLayout({ clientWidth: 800, scrollWidth: 700, scrollLeft: 0 })).toEqual({ visible: false, width: 0, offset: 0 });
    expect(thumbLayout({ clientWidth: 800, scrollWidth: 800, scrollLeft: 0 }).visible).toBe(false);
  });

  it('滑块宽度按可见比例换算，且不低于最小宽度', () => {
    const layout = thumbLayout({ clientWidth: 500, scrollWidth: 1000, scrollLeft: 0 });
    expect(layout.visible).toBe(true);
    expect(layout.width).toBe(250);
    expect(layout.offset).toBe(0);
    // 内容很宽时滑块缩到最小宽度，仍可点可拖
    const tiny = thumbLayout({ clientWidth: 400, scrollWidth: 8000, scrollLeft: 0 });
    expect(tiny.width).toBe(MIN_THUMB);
  });

  it('滑块位置随 scrollLeft 在轨道内移动', () => {
    const start = thumbLayout({ clientWidth: 500, scrollWidth: 1000, scrollLeft: 0 });
    const middle = thumbLayout({ clientWidth: 500, scrollWidth: 1000, scrollLeft: 250 });
    const end = thumbLayout({ clientWidth: 500, scrollWidth: 1000, scrollLeft: 500 });
    expect(start.offset).toBe(0);
    expect(middle.offset).toBe(125);
    expect(end.offset).toBe(250);
  });

  it('scrollLeft 超出最大值时钳到末端', () => {
    const layout = thumbLayout({ clientWidth: 500, scrollWidth: 1000, scrollLeft: 9999 });
    expect(layout.offset).toBe(250);
  });

  it('clientWidth 为 0（未布局）时不显示', () => {
    expect(thumbLayout({ clientWidth: 0, scrollWidth: 1000, scrollLeft: 0 }).visible).toBe(false);
  });
});

describe('scrollLeftFromThumb', () => {
  it('滑块拖到轨道中点 → 滚动到内容中点', () => {
    expect(scrollLeftFromThumb({ clientWidth: 500, scrollWidth: 1000, scrollLeft: 0 }, 125)).toBe(250);
  });

  it('拖出轨道范围时钳制', () => {
    expect(scrollLeftFromThumb({ clientWidth: 500, scrollWidth: 1000, scrollLeft: 0 }, -50)).toBe(0);
    expect(scrollLeftFromThumb({ clientWidth: 500, scrollWidth: 1000, scrollLeft: 0 }, 9999)).toBe(500);
  });

  it('不超宽时返回 0', () => {
    expect(scrollLeftFromThumb({ clientWidth: 800, scrollWidth: 600, scrollLeft: 0 }, 100)).toBe(0);
  });
});

describe('scrollLeftFromTrackClick', () => {
  it('点击轨道中点 → 滑块中心跳到该处', () => {
    // 轨道 500 宽、滑块 250：点击 x=250 时滑块中心对到点击点 → offset 125 → scrollLeft 250
    expect(scrollLeftFromTrackClick({ clientWidth: 500, scrollWidth: 1000, scrollLeft: 0 }, 250)).toBe(250);
  });

  it('点击左端 → 回到开头', () => {
    expect(scrollLeftFromTrackClick({ clientWidth: 500, scrollWidth: 1000, scrollLeft: 400 }, 10)).toBe(0);
  });
});
