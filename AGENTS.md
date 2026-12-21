# Pocket Evo 站点管理插件 · 开发约定

Chrome / Edge 与 Safari 使用统一版本号，当前为 1.0.16。以 `../pocket-evo-safari/VERSION` 为当前发布版本依据，package.json、两份 manifest、Safari App / Extension 与对应 Release 标签必须一致；后续发布同步递增。Chrome 独立发布到 chdshitou/pocket-evo-chrome，与 pocket-qt-extension 无关。

源码在 `src/`，`npm test` = vitest，`npm run build` = `tsc --noEmit && vite build`（产物 `dist/`）。
注释与 UI 文案用中文；领域层保持纯函数、可测，IO 与渲染分别放在 `browser/` 与 `window/`。

## 必做项：每次改动都要确认版本并重建加载

**任何功能修改 / 优化完成后，不等用户提醒，必须自己走完下面四步**，然后在回复里报告版本号与各步骤结果：

1. **确认版本**：改动涉及用户可见行为时统一递增 patch 版本；同步 package.json、package-lock.json、两份源码 manifest 及 `../pocket-evo-safari/VERSION`，Chrome / Edge 与 Safari 的 Release 标签保持一致。
2. **测试 + 构建**：`npx tsc --noEmit` → `npx vitest run` → `npm run build`。
   `scripts/safari-app-install.test.ts` 有一个已知的超时 flaky，与改动无关时不用管。
3. **重建 Safari app 并安装**：`npm run build:safari:app`
   （= `convert:safari` 同步 Xcode 工程资源 + `xcodebuild` Release + 同步安装到 `/Applications`，
   自带 `codesign` 校验）。只跑 `npm run build` 不算完成——那只更新 `dist/`，
   Xcode 工程里的 Extension 资源和 `.app` 还是旧的。
4. **确认加载**：检查 `/Applications/Pocket Evo 站点导入.app/Contents/PlugIns/*/Contents/Resources/assets/`
   里的 `window-*.js` 哈希与 `dist/assets/` 一致，且 app / appex 的 `CFBundleShortVersionString` 是新版本。
   app 没在运行时提示用户启动一次（Safari 只在 app 启动后才列出扩展）。

## 单位约定

- **界面设置里的时间一律用「秒」**，不用毫秒。存储与展示都是秒，代码用到毫秒的地方就地 `× 1000`
  （见 `src/domain/search-perf.ts`：`siteTimeoutSec` / `detailIntervalSec`）。
- 小数步长（如 0.1 秒）要在 `clampSearchPerfValue` 里按 step 保留位数，不能无脑 `Math.round`。

## 聚合搜索的限流参数

默认值与可调范围集中在 `src/domain/search-perf.ts` 的 `SEARCH_PERF_FIELDS`，界面（设置 → 搜索性能）、
钳制逻辑、README 三处都以它为准，不要在各处各写一份。
