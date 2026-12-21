# 搜索资源完成数与发布时间：离线修复记录

2026-12-09，Safari v1.0.16。仅检查仓库代码、已有 HTML 样本与模拟响应，未读取浏览器站点库、登录页面或在线接口。

| 解析路径 | 修复内容 |
| --- | --- |
| PassThePopcorn PageData | `Snatched` 传到最终资源；解析 `Time` 内 HTML 的绝对日期提示 |
| Gazelle JSON | 每粒种子的 `snatches`、`time`，兼容分组和平铺；不使用影片的 `totalSnatched` / `groupTime` |
| GazelleGames | `Snatched`、`Time`；不把 `IsSnatched` 当完成数 |
| TorrentLeech | 保留完成数并补上 `addedTimestamp` |
| 通用 JSON（M-Team、BeyondHD、朱雀、SunnyPT、Piggo 等所走路径） | 修复嵌套 `status.timesCompleted`；兼容常用大小写和日期别名，规范秒/毫秒时间戳 |
| 通用 HTML（NexusPHP、Unit3D、Gazelle HTML 等） | 按表头文本、图标提示、列 class、逻辑列号读取完成数；兼容千分位和零值 |
| FileList div 结果行 | 按同级表头识别完成数；补上 div 日期提示读取 |
| XBTIT | C 完成列；按本站架构的日/月/年解释 Added |
| KaraGarga | 保留 `25 times` 计数；补上 `May 31 '09` 短日期 |

本地 PTP、HDBits、Blutopia、HD-Torrents、CHDBits、HDChina、KaraGarga 样本均已验证字段进入最终 SearchHit。FileList div、Gazelle/GGn、通用 JSON 和 TorrentLeech 使用模拟响应验证。

没有读取用户当前添加站点列表，因此这里覆盖的是项目的搜索解析路径，不代表逐一联网验证了用户站点。响应未提供字段时继续显示缺失；例如仓库 IPTorrents 推荐区样本只有相对时间，没有绝对发布时间和完成数，不推算或填造这些值。没有新增详情页请求或自动搜索。

升级后需由用户重新发起搜索，已有缓存的旧资源不会凭空补出字段。
