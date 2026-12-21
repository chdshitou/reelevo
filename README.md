# ReelEvo

ReelEvo（原 Pocket Evo 扩展）为 PT 站点提供统一的接入、管理、多站聚合搜索与下载器推送体验。

本仓库已合并 **Chrome / Edge 扩展** 与 **macOS Safari 扩展**，统一版本号、统一构建并同步发布到同一个 GitHub Release。

## 下载安装

前往 [Releases 页面](https://github.com/chdshitou/reelevo/releases) 下载对应版本：
- **Chrome / Edge**：`ReelEvo-Chrome-<version>.zip`（解压后在浏览器扩展页开启「开发者模式」→「加载已解压的扩展程序」）
- **macOS Safari**：`ReelEvo-Safari-<version>-macos-arm64.zip`（解压运行后在 Safari「设置 → 扩展」中启用）

## 目录结构

- `src/` / `public/`：Chrome、Edge、Safari 共用的扩展源码与资源。
- `Pocket Evo 站点导入/`：macOS Safari 宿主 App 与原生网络桥接 Xcode 工程。
- `VERSION`：双端唯一版本号入口。
- `scripts/sync-version.mjs`：同步 `VERSION` 到 `package.json`、各端 `manifest*.json` 与 Xcode 工程。
- `scripts/build-safari.mjs`：构建并核验 macOS Safari Release 产物。

## 统一构建与发版流程

1. 修改根目录 `VERSION`。
2. 同步版本号并构建前端扩展：
   ```bash
   node scripts/sync-version.mjs
   npm ci
   npm run build
   ```
3. 同步扩展构建产物到 Safari 资源目录并构建 macOS App：
   ```bash
   node scripts/build-safari.mjs
   ```
4. 将 Chrome/Edge zip 与 macOS Safari zip 一起上传到同一个 GitHub Release。

## 历史仓库说明

- 原 `chdshitou/pocket-evo-safari` 与 `chdshitou/pocket-evo-chrome` 已合并至本仓库并设为只读归档。

## 致谢

本项目基于 [Kxmrg/pocket-evo-extension](https://github.com/Kxmrg/pocket-evo-extension) 独立适配与迭代，并参考了 [pt-plugins/PT-depiler](https://github.com/pt-plugins/PT-depiler) 的站点适配数据。第三方许可信息见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
