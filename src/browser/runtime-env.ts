// Safari 工具栏弹窗按内容宽度撑开，Chrome 侧边栏由用户拖动控制宽度，
// 因此只有 Safari 需要预设一个默认宽度（见 popup/styles.css 的 html.safari 规则）。
export function isSafariBrowser(userAgent: string): boolean {
  return /\bSafari\//.test(userAgent) && !/\b(?:Chrome|Chromium|CriOS|Edg|OPR|FxiOS)\//.test(userAgent);
}
