# Safari 扩展（个人使用）构建与启用指南

本仓库在 Chrome 版（侧边栏形态）之外附带 **Safari 变体**：工具栏弹窗形态，适配 Safari Web Extension。
Chrome 版构建流程完全不受影响（`npm run build` 仍产出侧边栏版）。

## 与 Chrome 版的差异

| 项目 | Chrome 版 | Safari 版 |
| --- | --- | --- |
| UI 形态 | 侧边栏 `sidePanel`（常驻） | 工具栏弹窗 `action.default_popup`（点外部关闭） |
| Cookie 多存储（容器） | `getAllCookieStores` 读取当前 tab 所在存储 | Safari 无此概念，自动降级为默认存储 |
| CHIPS 分区 Cookie | `getPartitionKey` | 已有特性检测，不支持时自动跳过 |
| 后台 Service Worker | ES module | Safari 不支持 module SW，构建产物为无 import 的经典脚本（`src/background.ts` 需保持无 import） |
| `scripting.executeScript` | `frameIds: [0]` 指定主框架 | 不支持时自动回退默认注入 |
| 管理页面 | 新标签页打开 `window.html` | 新标签页打开 `window.html`，下载器直达 `#settings/downloader`，兼容旧 `#downloader` 入口 |
| 历史 / 收藏夹（可选权限） | 「一键导入」时申请 `history` / `bookmarks` | **不支持**（`permissions.request` 会直接抛错），一键导入在 Safari 不可用，面板会停用该按钮并提示改用「扫码 / 手动添加」 |
| 站点抓取（搜索/统计/详情/探测） | 扩展页 `fetch` | appex 原生 `URLSession` 代发，可带 `Cookie` 头（见下文 Native Messaging） |

## 一键构建（推荐）

```bash
npm install
npm run build:safari:app
```

依次完成：切换 Safari manifest → vite 构建 → 转换为 Xcode 工程（自动修正 bundle id）→ xcodebuild 编译 Release。
产物（已拷贝到仓库旁，路径固定）：
`/Users/shitouchd/codex/pocket-evo-safari/Build/Products/Release/Pocket Evo 站点导入.app`
（Xcode 原始产物在 `~/Library/Developer/Xcode/DerivedData/Pocket_Evo_站点导入-*/Build/Products/Release/`）

## 分步命令

```bash
npm run build:safari      # 只构建 Safari 版扩展到 dist/（自动还原 Chrome manifest）
npm run convert:safari    # 转换为 Xcode 工程（含 bundle id 自动修正）
```

`build:safari:app` 编译成功后会自动执行 `scripts/sync-safari-app.mjs`：把 DerivedData 里最新的
Release 产物同步到下方固定路径。xcodebuild 默认只写 DerivedData，不同步的话固定路径会残留旧版本，
重启后会加载到旧副本（表现为版本号不更新）。

同步脚本还会顺带更新 `/Applications/Pocket Evo 站点导入.app`（如果存在）——Safari 只认它注册过的
那个宿主 app 副本，仓库旁路径更新了而 `/Applications` 还是旧的，就会出现"重启 Safari 界面也不变"。
两者构建号（`CFBundleVersion`）一致才跳过，所以每次重新构建都会自动带上。

### 扩展去重（一次注册，一个插件）

Safari 按 bundle id 解析扩展，而 xcodebuild 的 `RegisterWithLaunchServices`、往 `/Applications` 同步、
以及历史遗留的 `-derivedDataPath` 产物，都会把同一个 `local.pocketevo.safari` 注册到不同路径。
注册多了，Safari 扩展设置里会出现多个同名「Pocket Evo」插件，且 ExtensionKit 可能命中**旧副本**——
表现为"重启了还是旧版界面"。

`scripts/sync-safari-app.mjs` 末尾会自动调用 `scripts/cleanup-safari-apps.mjs`：每次构建后只保留
`/Applications` 一份注册，其余一律 `lsregister -u` 注销，并删掉版本不一致的过期磁盘副本。

```bash
node scripts/cleanup-safari-apps.mjs --dry-run   # 只看会动哪些副本，不修改
node scripts/cleanup-safari-apps.mjs             # 立即去重（改 LaunchServices，需在沙箱外执行）
```

如果 Safari 扩展设置里已经堆了多个同名插件，先退出 Safari 再跑一次上面的命令即可；
卸载按钮只能清掉 Safari 侧的开关，删不掉 LaunchServices 里的注册记录。

转换工程时还会自动写入新的 `CFBundleVersion`（`MARKETING_VERSION` 跟随 `package.json`）。
Safari 不会在文件内容变化但构建号不变时刷新扩展，因此不要手动把版本固定回 `1 (1)`。
如需指定构建号，可设置 `POCKET_EVO_BUILD_NUMBER`。

## 签名（关键，决定扩展是否常驻）

Xcode 工程默认**不带 `DEVELOPMENT_TEAM`**，这样编出来的 App 是 ad-hoc 临时签名，Safari 只能靠
**开发 → 允许未签名扩展** 放行，而该开关在较新的 macOS 上会随 Safari 重启被重置，于是每次开 Safari 都要
重开 App、重新装扩展。

`scripts/fix-xcode-bundleid.mjs` 会在转换后给父 App 和扩展两个 target 自动写入
`DEVELOPMENT_TEAM`（自动签名），编出来就是受信任的 `Apple Development` 签名，Safari 会记住它，
重启 Safari、重启 Mac 都不丢，无需再开"允许未签名扩展"。

- 默认团队 ID：`KX22989WGS`（与本机 CookieCloud 的 Safari 扩展一致，即你的个人团队）。
- 换团队/换 Apple ID：`POCKET_EVO_TEAM_ID=<你的TeamID> npm run build:safari:app`。
- Xcode 里手动改也可以：两个 target 的 **Signing & Capabilities → Team** 选你的账号（自动签名）。
- 个人团队的开发证书过期后（Xcode 会提示），在 Xcode 里重新登录/更新证书再构建一次即可，扩展不用重装。

## 在 Safari 中启用（个人使用）

1. 运行一次 `Pocket Evo 站点导入.app`（双击，或 `open <上述路径>`）。
2. Safari 17+：菜单栏 **Safari → 设置 → 扩展**（或 **系统设置 → 隐私与安全性 → 扩展**）中打开「Pocket Evo 站点导入插件」。
3. 工具栏点击插件图标（拼图图标里可固定到工具栏）。
4. 弹窗是统计看板（站点数量 / 上传 / 下载 / 做种），点「更多设置」打开独立窗口（Safari 里以标签页打开）：
   - **站点管理 → 扫码 / 添加**：在浏览器里打开并登录 PT 站点，回到窗口选择对应标签页「读取站点」，生成二维码用手机扫描导入 Pocket Evo App，或直接保存到站点库。
     - 首次使用某站点需在窗口里点「允许读取本站」授予该站权限。
   - **站点管理 → 一键导入**：扫描浏览器历史与收藏夹，自动比对本机 PT-depiler 站点目录，勾选后入库（Safari 不支持该权限，此功能仅 Chrome 可用，Safari 请用上一条）。
   - **站点管理 → 一键读取**：并发读取所有启用站点的用户信息与做种统计，结果写回弹窗看板。
   - **系统设置 → 下载器管理**：配置下载器并推送种子；PT 站点页上的悬浮窗按钮会带着抓取好的种子直接打开本面板。
   - **系统设置 → TMDB API 设置**：保存 TMDB API Key，供聚合搜索匹配海报和简介。

## 重新构建（代码更新后）

```bash
npm run build:safari:app
```

工程使用 `--copy-resources`，资源已拷贝进 Xcode 工程，重新转换即可全量更新。
独立窗口入口为 `window.html`（vite 多页入口之一），弹窗「更多设置」与悬浮窗按钮都指向它；
独立的下载器推送页已合并进该页面的「系统设置 → 下载器管理」。站点链接直接用新标签页打开，不再注入返回按钮。

逐站查询支持范围与未实现原因见 [站点支持审计](docs/site-support-audit.md)。

### 更新后 Safari 仍显示旧界面

更新代码后需要重新构建并启动宿主 app。`npm run build:safari:app` 末尾的
`scripts/sync-safari-app.mjs` 已经会自动装好 `/Applications/Pocket Evo 站点导入.app`
（先删后拷 + 验签 + 去重注册），正常情况下不需要手动安装。只有在自动同步被沙箱拦下、
或想单独重装某一份产物时，才需要手动装：

```bash
node scripts/install-safari-app.mjs                    # 装 DerivedData 里最新的 Release 产物
node scripts/install-safari-app.mjs /path/to/xxx.app   # 装指定的 .app
open -a "/Applications/Pocket Evo 站点导入.app"
```

> **另一个更隐蔽的坑：去重脚本的入口判断。** `cleanup-safari-apps.mjs` 曾用
> `process.argv[1] && import.meta.url.endsWith('cleanup-safari-apps.mjs')` 判断「是不是入口」——
> `process.argv[1]` 在跑任何脚本时都不为空，于是**只要被别人 import 就整段跑一遍**：
> `sync-safari-app.mjs` 一 import，去重就把 `/Applications`（还是上一版）和 DerivedData
> （刚编译的新版）比成版本不一致，把 DerivedData 的 `.app` 当过期副本删掉，随后报
> 「未在 DerivedData 找到 Release 产物」。现在改成 `realpathSync` 比对真实路径，
> 并有回归测试（`scripts/safari-app-install.test.ts`）守着。

> **不要用 `ditto` 直接往已存在的 `/Applications/Pocket Evo 站点导入.app` 上拷。**
> `ditto` / `cpSync --recursive` 是**合并**语义而不是替换：上一次构建残留的文件
> （vite 的 `window-<hash>.js`，内容哈希名每次构建都会变）不会被清掉，却不在本次的
> `CodeResources` 清单里，`codesign -v --deep --strict` 于是报
> `a sealed resource is missing or invalid`，连带 appex 签名失效 → 宿主 app 启动即退出
> → **Safari 里根本看不到扩展**。规则只有一条：**先 `rm -rf`，再拷贝**，
> 并且拷完立刻验签。`scripts/install-safari-app.mjs` 与 `sync-safari-app.mjs`
> 都走这条路径，签名不过会直接报错退出，不会留一个半坏的安装。

然后彻底退出 Safari（`⌘Q`）再打开。若仍显示旧界面，在 **Safari → 设置 → 扩展** 中先关闭再重新开启
「Pocket Evo 站点导入插件」。扩展注册路径可用下面的命令核对：

```bash
pluginkit -m -v | grep -i pocketevo
```

## Native Messaging（绕开 Safari 抓取限制）

### 为什么需要它

Safari 扩展页（`safari-web-extension://`）的 `fetch` 有两层限制，导致登录态 PT 站抓不到内容：

1. 扩展页请求**不带浏览器 Cookie**；
2. 即使手动设置 `Cookie` 请求头，也会被当作 **forbidden header** 直接剥掉。

于是站点库里存的 `site.cookie` 在 Safari 里形同虚设，聚合搜索 / 统计常返回登录页或 403。

### 机制：Safari 的 native messaging 不是 Chrome 那套

- **Chrome**：`sendNativeMessage` 走「外部宿主进程 + stdin/stdout 定长 JSON」，需要单独的 native messaging manifest 文件、宿主常驻、额外安装 / 签名。
- **Safari**：**忽略 application id**，消息直达**包含 app 自己的 `.appex`**，通过 `NSExtensionContext` + `SFExtensionMessageKey` 收发。**没有外部宿主进程、没有 manifest 文件、无需额外安装 / 签名**——原生代码就写在 `Pocket Evo 站点导入.app` 的 appex 里。
- 原生侧实现 `SafariWebExtensionHandler.beginRequest(with context: NSExtensionContext)`。
- content script **不能**发 native message；background script 或扩展页面可以。
- manifest 需加 `nativeMessaging` 权限（`public/manifest.json` 与 `manifest.safari.json` 均已加）。

参考：Apple《Messaging a web extension's native app》。

### 代码接线

- `src/browser/native-gateway.ts`
  - `sendNativeMessage()`：兼容 Chrome 回调式与 Safari Promise 式两种返回形态。
  - `nativeFetch(url, headers, timeoutMs, { method, body })`：让 appex 代发一次请求；仅非 GET / 带 body 时才附带 `method` / `body`。
  - `nativeHttpExecutor: HttpExecutor`：适配成领域层 `HttpExecutor`（`site-query.ts` 用的就是它）。传输层失败与 window fetch 一致地 `throw`，HTTP 错误码作为已解析响应返回；`getHeader` 恒为 `null`（站点解析不依赖响应头）。
- `src/window/main.ts`
  - `siteHttp`：`isSafariBrowser(ua) && nativeMessagingSupported()` 时用 `nativeHttpExecutor`，否则用 window `httpExecutor`；native 单次失败会回退 window fetch，不中断整场搜索。
  - **只把站点域调用点**切到 `siteHttp`：`searchSites` / `fetchSiteStats` / `fetchUserInfo` / 种子详情 / `probeSite`。
  - **下载器域（`pushTorrentToMany` / `testConnection`）保持 `httpExecutor` 不动**——那是 localhost，没有 Cookie / forbidden header 问题。
- 原生侧 `scripts/safari-native/SafariWebExtensionHandler.swift`：`beginRequest` 按 `action` 分派 `echo` / `fetch`；`fetch` 用 `URLSession` 原样带上请求头（含 `Cookie`）与 body，响应体截断到 1MB。由 `scripts/fix-xcode-native.mjs` 在转换后注入 Xcode 工程，并给 Extension target 加 `ENABLE_OUTGOING_NETWORK_CONNECTIONS`（appex 沙箱出网）。

### 三点实证（这套方案成立的最小验证）

| 点 | 结论 | 怎么验的 |
| --- | --- | --- |
| ① IPC 通路 | 连通 · 126 ms | 扩展页 `sendNativeMessage` → appex 回显；自检 echo |
| ② appex 出网 | HTTP 200 · 1011 ms | appex `URLSession` 真能出网；自检 fetch |
| ③ Cookie 头存活 | 原样带回 | 原生 Swift 工具向 `httpbin.org/headers` 发带 `Cookie` 头的请求，服务端原样回显该头——证明原生代码不受浏览器 forbidden header 限制 |

自检入口：独立窗口 → **系统设置 → Native 自检** → 探测地址 / Cookie 默认取站点库第一个启用站 → 「开始自检」。回显 `echoOk`（=①）、`fetchOk` / `fetchStatus` / `fetchBytes`（=②）。

### 注意事项

- **改 Swift handler 只能改 `scripts/safari-native/SafariWebExtensionHandler.swift`**：`safari-web-extension-converter` 每次都会重新生成工程里的同名文件，自定义逻辑必须放在 `scripts/safari-native/` 下由 `fix-xcode-native.mjs` 注入。改动 handler 会触发 appex 全量重编译（数分钟），不是卡住。
- `codesign -d --entitlements` 对 appex 会报 `invalid entitlements blob. The OS will ignore these entitlements.`——对本功能**无害**：entitlement 被采纳（沙箱 + `network.client`）或被忽略（等于无沙箱）两种情况下出网都成立，且 appex 实际能正常加载运行（扩展本身可用即证）。
- 下载器域的 `getHeader('X-Transmission-Session-Id')` 依赖响应头，所以下载器路径不走 native（其 `getHeader` 恒 null）；站点域不读响应头，无影响。

## 分发给自己（可选）

- 本机构建直接运行即可，无需开发者账号。
- 导出 `.app` 给其它 Mac 使用：对方需同样允许未签名扩展；或加入 Apple Developer（$99/年）签名 + 公证后自由分发。
