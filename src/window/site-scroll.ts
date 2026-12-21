/**
 * 站点列表横向滚动轨的换算逻辑（纯函数）：把「容器滚动度量」换算成
 * 自定义滚动轨滑块的尺寸与位置，或把滑块拖拽位置换算回 scrollLeft。
 *
 * 为什么不用原生滚动条：macOS 默认 overlay 滚动条在鼠标用户下不可见，
 * 站点表历史上的「找不到横向拉动条」就是这么来的；自绘常驻滚动轨
 * 在任何系统设置下都可见、可拖，与瑞士网格的细线语言也一致。
 */

export interface ScrollMetrics {
  /** 容器可见宽度（clientWidth） */
  clientWidth: number;
  /** 内容总宽度（scrollWidth） */
  scrollWidth: number;
  /** 当前横向滚动位置（scrollLeft） */
  scrollLeft: number;
}

export interface ThumbLayout {
  /** 内容是否超宽（不超宽不显示滚动轨） */
  visible: boolean;
  /** 滑块宽度（px），不低于 minThumb */
  width: number;
  /** 滑块左偏移（px） */
  offset: number;
}

/** 滑块最小宽度：内容再宽也别细成一条线，保住可点面积 */
export const MIN_THUMB = 32;

/** 容器滚动度量 → 滑块布局；不超宽时 visible=false */
export function thumbLayout(metrics: ScrollMetrics, minThumb: number = MIN_THUMB): ThumbLayout {
  const { clientWidth, scrollWidth, scrollLeft } = metrics;
  if (!(clientWidth > 0) || scrollWidth <= clientWidth + 1) {
    return { visible: false, width: 0, offset: 0 };
  }
  const overflow = scrollWidth - clientWidth;
  const ratio = clientWidth / scrollWidth;
  const width = Math.max(minThumb, Math.round(ratio * clientWidth));
  const track = clientWidth - width;
  const maxScroll = scrollWidth - clientWidth;
  const offset = maxScroll > 0 ? Math.round((Math.min(scrollLeft, maxScroll) / maxScroll) * track) : 0;
  return { visible: true, width, offset };
}

/** 拖拽滑块到轨道某位置 → 对应的 scrollLeft（滑块左边界坐标） */
export function scrollLeftFromThumb(metrics: ScrollMetrics, thumbLeft: number, minThumb: number = MIN_THUMB): number {
  const { clientWidth, scrollWidth } = metrics;
  if (!(clientWidth > 0) || scrollWidth <= clientWidth + 1) return 0;
  const width = Math.max(minThumb, Math.round((clientWidth / scrollWidth) * clientWidth));
  const track = clientWidth - width;
  const maxScroll = scrollWidth - clientWidth;
  if (track <= 0) return 0;
  const clamped = Math.min(Math.max(thumbLeft, 0), track);
  return Math.round((clamped / track) * maxScroll);
}

/** 点击轨道空白处 → 让滑块中心跳到点击处对应的 scrollLeft */
export function scrollLeftFromTrackClick(metrics: ScrollMetrics, clickX: number, minThumb: number = MIN_THUMB): number {
  const { clientWidth } = metrics;
  return scrollLeftFromThumb(metrics, clickX - (Math.max(minThumb, Math.round((metrics.clientWidth / metrics.scrollWidth) * clientWidth)) / 2), minThumb);
}
