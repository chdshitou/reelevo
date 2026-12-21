# PTD 站点协议核对（朱雀 / BeyondHD / SunnyPT / KaraGarga / HDBits）

核对来源：本地 PT-depiler 源码，参考提交 `04657443d5d31c71d09978d5961f0b2b16116849`。
只读公开源码 + 用户保存的离线页面，未访问任何登录站点数据。

## 朱雀（zhuque.in，schema TNode）

PTD `src/packages/site/definitions/zhuque.ts`：

- 检索：`POST /api/torrent/advancedSearch`，请求体 `{page:1, size:100, type:'title', keyword}`。
  **不是** `/api/torrent/search`；响应行在 `data.torrents`。
- 行字段：`id`、`title`、`subtitle`、`upload_time`（秒，需 ×1000）、`size`、
  `category`、`seeding`、`leeching`、`complete`、`review`、`progress`、`imdb_id`。
- 详情 `url = /torrent/info/<id>`；下载 `link = /api/torrent/download/<id>`。
- 促销：`uploadRate === 2` → 2xUp；`downloadRate === 0` → Free。
- 标签表 `tagsMap`：601 官方 / 602 禁转 / 603 国语 / 604 中字 / 611 杜比视界 /
  613 HDR10 / 614 特效字幕 / 621 完结 / 622 分集。
- 分类表：501 电影 / 502 剧集 / 503 动画 / 504 节目 / 599 其它；
  medium 301-399、resolution 401-499、videoCoding 101-199。
- 用户信息：`GET /api/plugins/ptppUserInfo`，字段全在 `data.*`：
  `id / name / levelName / joinTime(秒) / uploaded / downloaded / trueDownloaded / bonus /
  seedingPoints / bonusPerHour / uploadCount / seeding / seedingSize / messageCount /
  lastUpdateTime(秒) / invites / csrfToken`。
- CSRF：`request()` 覆写给每个请求加 `x-csrf-token`，令牌来源就是上面这个接口返回的
  `data.csrfToken`（存 runtimeSettings），**不是** 页面 `<meta name="x-csrf-token">`。
- 等级：1 筑基 / 2 结丹 / 3 元婴 / 4 出窍 / 5 炼虚 / 6 合体 / 7 大乘 / 8 真仙。

## BeyondHD（beyond-hd.me，schema F3NIX）

PTD `src/packages/site/definitions/beyondhd.ts`：

- 检索：`request()` 覆写把 URL 改写成 `POST /api/torrents/<apikey>`，**API Key 在路径里**，
  请求体至少 `{action:'search', rsskey}`，关键字走 `data.search`。
  不发 `Authorization`，也不发 `X-API-Key`。
- 响应：`{status_code:1, page, results:[…], total_pages, total_results, success:true}`；
  行在 `results`，不是 `data`。
- 行字段：`id`、`name`、`url`、`download_url`、`created_at`、`size`、`uploaded_by`、
  `seeders`、`leechers`、`times_completed`、`category`、`imdb_id`、`audios`、`subtitles`，
  以及一排 0/1 旗标：`exclusive / promo25 / promo50 / promo75 / freeleech / limited /
  rewind / refund / rescue / reboot / tv_pack`。
- 标签：`promo25`→75%、`promo50`→50%、`promo75`→25%（百分比是「省下的比例」的补数），
  `tv_pack`→完结；`audios`/`subtitles` 里出现 Chinese/Cantonese → 中配 / 中字；恒有 H&R。
- 用户统计：**HTML 三步，没有 JSON 用户端点**
  1. `GET /`：`meta[name='secret-id']` → id，`img.beta-image-avatar` 的 title → 用户名，
     `ul#beta-stats li a:has(> i.fas.fa-*)` 拿上传 / 下载 / 分享率 / 魔力 / 做种 / H&R。
  2. `GET /users/<name>.<id>`：等级（`div[style*='margin-left'] a.beta-alert` 的 title）、
     `.button-right` 下第 1/2/4 个子节点的计数、`td.bhd-user-left` 右侧的
     Real Ratio / Active Seed Size、`Member Since:` 日期。
  3. `GET /bp`：每小时魔力。
- 站点设置里有两个 Key：`apikey`（检索必填）与 `rsskey`（可选，让下载直链免登录）。

## SunnyPT（sunnypt.top，schema SunnyPT）

PTD `src/packages/site/definitions/sunnypt.ts`：

- 接口基址 `https://api.sunnypt.top/api/v1/mp/`，**与站点域不同源**。
- `request()` 覆写：所有请求加 `X-API-Key: <apiKey>`，默认 `responseType: json`。
- 检索：`GET /torrents`，参数 `{page:1, page_size:100, sort:'created_at', order:'desc', keyword}`。
- 响应 `{code:0, data:{items:[…]}}`；`code !== 0` 即业务错误，`msg` 是原文。
- 行字段：`id`、`title`、`subtitle`、`category.name`、`details_url`（站点域相对路径）、
  `created_at`、`size`、`seeders`、`leechers`、`completed`、`imdb_id`、`tmdb_id`、`tags[]`、
  `hit_and_run`、`promotion{is_active, up_multiplier, down_multiplier}`。
- 用户统计：`GET /profile`，字段在 `data.*`：`id / username / registered_at / uploaded /
  downloaded / ratio / bonus / seeding_count / seeding_size / leeching_count /
  unread_messages / level / class`。
- `fixLink` 用站点域（不是 API 域）拼 `details_url`。
- 下载：`POST /torrents/<id>/download-token`。

## KaraGarga（karagarga.in，schema AbstractPrivateSite）

PTD `src/packages/site/definitions/karagarga.ts`：

- 检索：`GET /browse.php`，参数 `{search_type:'torrent', cat:0, genre:'', subgenre:'',
  country:0, hdrip:'', incldead:'', source:''}`，关键字在 `params.search`。
- 表头列序（1 基）：1 分类图 / 2 Title / 3 Dir-Artist / 4 Yr / 5 Genres / 6 Flag /
  7 Comm / 8 Upper / 9 Added / 10 Files / 11 Size / 12 Got / 13 Sd / 14 Lch / 15 操作。
- 副标题 = `[导演, 年份, 国家(国旗 img title), 流派, 字幕]` 用 ` / ` 连接；
  字幕是标题格里 `<span style="color:#555;font-size:95%">Subs: …</span>`（第二个 span）。
- `ext_imdb` 取自 `a[href*="imdb.com/title/tt"]`；分类取自流派图 title 冒号前那段。
- 标签：`span:contains('Freeleech')`、`span:contains('Featured')`、`font:contains('[NEW!]')`、
  `span[title*='dead torrent back to life']`、`img[title^='CURRENT']`；
  行类 `freeleechrow` / `featuredrow` 也要认。
- 用户统计三步：
  1. `GET /`：`a[title='click to see your details page']:last` 拿 id 与用户名。
  2. `GET /userdetails.php?id=<id>`：`td.rowhead` 右侧单元格拿 Uploaded / Downloaded /
     Bonus / Class / Join date；分享率只在顶栏写「Ratio: Inf.」。
  3. `GET /current.php?id=<id>`：`table#browse` 里带 `details.php?id=` 的行数即做种数，
     体积取第 11 列。

## HDBits（hdbits.org，schema PrivateSite）

PTD `src/packages/site/definitions/hdbits.ts`：

- 检索：`POST /api/torrents`，请求体 `{limit:100, search, username, passkey}`；
  行在 `data`，标题优先用 `filename`（去掉 `.torrent`），XXX（`type_category == 7`）与
  整碟（`type_medium == 1`）才用 `name`。
- 用户统计两步（HTML，与本文的检索 HTML 路径并存）：
  1. `GET /index.php`：`a[href*='userdetails.php']:first` 拿 id 与用户名。
  2. `GET /userdetails.php?id=<id>`：`td.rowhead` 与 `td.heading` **两类**标签行都要认——
     Uploaded / Downloaded / Share ratio / Bonus / Class / JOIN date / Seeding size (total)
     在 rowhead；Bonus per hour / Uploaded torrents / Currently seeding / Currently leeching /
     Completed torrents / Incomplete torrents 在 heading。
- Bonus 原样是「3,636,260.572 (4,170,860.572 ever)」，取括号前的小数值，不取整。
- 标签：`type_category == 7` → NL.；`freeleech == 'yes'` → Free；
  `type_medium ∈ {1,5,4}` 或 `type_origin == 1` 或 `type_category ∈ {2,3}` → 50%。

## 实现约定

- 所有 URL / 字段路径都从上面这些源码摘录而来，不靠猜；猜不到的（朱雀高级筛选参数）明确
  标注为待复核。
- 测试断言**请求形态**（method / URL / headers / body）与解析结果两件事，避免回到
  「猜一种形态」的老路。
- 错误文案保留站点原话（HTTP 状态 + 业务码 + message），不推断 Key 是否有效，
  也不在文案里泄漏 Key 值。

## 四个 AbstractPrivateSite 站的账号读取（1.6.13）

覆盖 Bibliotik / Cinemageddon / KaraGarga / HDBits。它们在通用 NexusPHP/Gazelle
流程里读不到统计，根因是**没有 `#info_block` 顶栏，自链接散落在各自容器**，通用
`discoverSelfId` 的白名单覆盖不到，uid 一直发现不了，用户资料页请求只能打到首页、
统计全空。改为按 PTD 各站定义逐站精确解析（`src/domain/ptd-account.ts` + `site-query.ts`
的 `fetchPtdAccountStats`），只认顶栏里「我自己」的链接，不用上传者/邀请人/邻居的
`userdetails` 链接猜 uid，避免脏数据：

- Bibliotik：`#pre_header_status a[href*='/users/']` 自链接；`Up/Down/Ratio` 顶栏即给全量，
  资料页 `/users/<id>` 的 `#detailsbox` 补 Class/Joined、`#sidebar` 补 Uploads；bonus 按 PTD 为 N/A。
- Cinemageddon：`.statusbar` 自链接 + `u:/d:/r:` + `credits` + `(User)` 等级 + 做种图标后的数字；
  schema 为空，靠真实域名 `findPtdSite` 判定，不走通用 `extendedFamilyOf`。
- KaraGarga：`a[title='click to see your details page']` 取最后一个当自链接；上传/下载在
  `userdetails.php?id=` 的 rowhead；做种在 `current.php?id=` 的 `table#browse` 详情行。
- HDBits：`/index.php` 的 `.curuser-stats` 自链接 + `UL/DL/Ratio/Bonus`；`userdetails.php?id=`
  的 rowhead/heading 给精确量（Bonus 保留小数 `3,636,260.572`）。

`private` 架构的 supported 判定：`apiProtocol` 显式登记的根域（bibliotik.me）算可添加；
`privateSiteForHost` 的按根域匹配子域（如 img.hdbits.org）一律不支持，避免把镜像/图片
子域当成可导入站点。

## 聚合搜索本地结果复核（1.6.13）

各站检索多为 OR/全文匹配，还会混入推荐位与只命中个别词的结果（搜「Band of Brothers」
出「Band of Gold」「Brotherhood」）。参考 PTD `useAdvanceFilter` / `filter.ts`，在
`searchSites` 汇总处按「标题 + 副标题」做一次 AND 全词复核（`src/domain/search-match.ts`）：

- 用户给的每个有效词都必须命中；英文/数字按词边界（防 Band→Bandwidth、Brothers→Brotherhood）；
  中文按连续子串；引号短语要求连续；`-词` 本地排除（不下发站点）；IMDb `tt…` 按 imdbId 精确复核。
- 停用词（of/the/a…）设为软匹配，避免「Band Brothers」这类省略虚词的标题被误杀。
- 用户显式给的年份 / S01 / E01 等条件一律保留参与匹配，不自行丢弃。
