# 站点读取与聚合搜索支持清单

审计日期：2026-11-05。范围是当前插件内置的 414 条 PT-depiler 目录，以及当前源码的实际查询路由；不是浏览器里个人站点库的实测结果。
对照的本地 PT-depiler 源码提交：`8d229ad430c118bc6ff75f448a8d7cba8688c4f2`，目录：`/tmp/PT-depiler-fresh`。请求路径摘录只是源代码证据，不代表已在本插件实现。

## 结论

- 目录中未标记 dead：325 站，其中 131 站按目录导入后缺少统计/搜索查询路由，194 站只有通用 HTML 查询尝试。
- 目录标记 dead：89 站，单独列出。这是目录快照的标记，未据此断言网站今天已关闭。
- 导入站点名称、域名、分类，或成功扫码导入 Pocket Evo，不代表能读取账号数据和聚合搜索。查询层没有加载 PTD 的 requestConfig、selectors、认证更新和自定义方法。
- “通用尝试”不等于支持已验证：当前没有这些站点的已登录页面样本，无法给出逐站通过清单；读取失败也可能来自登录态、权限、验证页或站点模板差异。

## 优先优化顺序

1. Piggo：移植 PTD 的 /search.php 修正，避免继续走已知有 WAF 质询的 torrents.php；两种导入路径的架构值也要统一。
2. M-Team、朱雀、可乐、肉丝、野马、晴天、BeyondHD：分别接入真实搜索与用户统计 API、认证更新、JSON 字段和分页。可实现，当前属于未开发。
3. UNIT3D：从首页自我链接取得真实用户名，使用 PTD 的用户统计/做种读取方式；当前把站点名当用户名、把可能的 JSON 当 HTML 是明确缺口。
4. Gazelle/GazelleJSONAPI/Luminance：区分 HTML 与 JSON，补登录用户发现、影片分组/多版本展开和做种分页。
5. HDBits、IPTorrents、TorrentLeech、KaraGarga、AvistazNetwork、Rartracker 等：逐站移植 PTD 定义及基类依赖。
6. NexusPHP：从失败站的已登录 HTML 样本补专用规则，核对搜索入口、用户 ID 和做种列表，避免用空解析结果报告成功。

## 哪些情况不能由插件自动实现

- 缺少适配器通常可以开发，并非技术上无法实现。
- 没有有效账号、站点权限、站方要求的 API Key/Token 时，无法取得相应私有数据；扩展不能代替站方授权。
- CAPTCHA、二次验证、WAF 交互挑战无法保证无人值守完成，需要用户在站点完成验证；普通 fetch 不能当成真实页面浏览过程。
- 网站根本不提供账号上传/下载/做种数据时，无法生成真实统计。公开磁链/资源索引站尤其要区分“搜索可做”和“PT 账号统计不存在”。
- 网站已关闭、域名失效、服务不可达时，解析器不能恢复服务；只有在实际网络验证后才能确认具体站点属于此类。
- Safari 的凭据/跨域限制必须按实际请求确认；当前请求执行器直接 fetch，手工设置 Cookie/User-Agent 不保证生效，必要时需要在已登录标签页上下文请求。

## 按目录导入后缺少查询路由（131 站）

按当前 recordToProbeSite → trackerFamily → searchUrl/userInfoUrl 判定。读取标签页可能补充架构识别，表中已记录可确认的例外。`unknown/private` 不能据目录名自动推出实际查询能力。

| 站点 | 目录架构 | 用户数据读取 | 聚合搜索 | 原因/风险 | PTD 定义中的请求路径摘录 |
| --- | --- | --- | --- | --- | --- |
| 0Magnet (0magnet)<br>0cili.com、0cili.my、0mag.net、0magnet.com、13mag.net、16mag.net、1cili.com、6mag.net、7mag.net、8ci.li、9mag.net、cili.info、cili.uk、getmag.net、wuji.me、xcili.net | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /search |
| 1337x (1337x)<br>1337x.abcproxy.org、1337x.gd、1337x.is、1337x.mrunblock.bond、1337x.ninjaproxy1.com、1337x.proxyninja.net、1337x.proxyninja.org、1337x.so、1337x.st、1337x.to、1337x.torrentbay.st、1337x.torrentsbay.org、1337x.unblockit.download、1337x.unblockninja.com、x1337x.cc、x1337x.eu、x1337x.se、x1337x.ws | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /search |
| ABTorrents (abtorrents)<br>abtorrents.me、abtorrents.xyz、usefultrash.net | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /browse.php、/mybonus.php、/userdetails.php |
| ACG.RIP (acgrip)<br>acg.rip | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | / |
| Aidoru!Online (aidoruonline)<br>aidoru-online.me | AidoruOnline | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /get_ttable.php、/forum/usercp.php、/account.php |
| Anibt (anibt)<br>anibt.net | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /rss/magnets.xml |
| AnimeClipse (animeclipse)<br>www.animeclipse.com | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /index.php |
| AnimeTosho (animetosho)<br>animetosho.org | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /search |
| AnimeZ (animez)<br>animez.to | AvistazNetwork | 未接入 | 未接入 | PTD 的 AvistazNetwork 搜索路径、登录状态与用户统计选择器未接入，当前 exoticaz/private 查询没有对应分支。 | 继承架构/动态生成，详见源文件 |
| AniRena (anirena)<br>anirena.com、www.anirena.com | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | / |
| AniSource (anisource)<br>asnet.pw | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | / |
| AudioBook Bay (audiobookbay)<br>audiobookbay.fi、audiobookbay.is、audiobookbay.lu、audiobookbay.se、audiobookbay.ws、theaudiobookbay.se | BittorrentSite | 未接入 | 未接入 | 未接入该公开资源站搜索解析器；此类站可能没有账号上传/下载/做种统计，需按站核实可提供的数据。 | /、/page/2/ |
| AudioNews (audionews)<br>audionews.org | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /tracker.php、/index.php、/profile.php |
| AvistaZ (avistaz)<br>avistaz.to | AvistazNetwork | 未接入 | 未接入 | PTD 的 AvistazNetwork 搜索路径、登录状态与用户统计选择器未接入，当前 exoticaz/private 查询没有对应分支。 | 继承架构/动态生成，详见源文件 |
| BakaBT (bakabt)<br>bakabt.me | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /browse.php、/、/bonus.php、/user/$id$/ |
| Bangumi Moe (bangumimoe)<br>bangumi.moe | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /api/v2/torrent/search |
| BeyondHD (beyondhd)<br>beyond-hd.me | F3NIX | 未接入 | 未接入 | PTD 使用 F3NIX POST /api/torrents 及单独用户统计；当前 beyondhd 识别不能替代查询实现。 | /api/torrents、/、/bp |
| Bibliotik (bibliotik)<br>bibliotik.me | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /torrents/、/、/users/$id$ |
| BigFANGroup (bigfangroup)<br>bigfangroup.org、www.freebfg.org | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /browse.php |
| 极速之星 (bitpt)<br>bitpt.cn | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /browse.php、/index.php、/userdetails.php |
| BlueRoms (blueroms)<br>www.blueroms.ws | BittorrentSite | 未接入 | 未接入 | 未接入该公开资源站搜索解析器；此类站可能没有账号上传/下载/做种统计，需按站核实可提供的数据。 | /search |
| BT.etree (btetree)<br>bt.etree.org | BittorrentSite | 未接入 | 未接入 | 未接入该公开资源站搜索解析器；此类站可能没有账号上传/下载/做种统计，需按站核实可提供的数据。 | 继承架构/动态生成，详见源文件 |
| BWT (bwtorrents)<br>bwtorrents.cc、bwtorrents.co、bwtorrents.fun、bwtorrents.live、bwtorrents.tv、bwtorrents.us、bwtorrents.xyz、www.bwtorrents.life、www.bwtorrents.pro | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /index.php、/userdetailsmore.php |
| Byrutor (byrutor)<br>byrut.org、byrutdb.org、byrutgame.org、byruthub.org、byrutor.org、thebyrut.org | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /index.php |
| Catorrent (catorrent)<br>catorrent.net、catorrent.org | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /index.php |
| Cinemageddon (cinemageddon)<br>cinemageddon.net | 未声明 | 未接入 | 未接入 | 标签页识别后可尝试通用搜索；目录没有 schema，目录导入后无路由；读取标签页识别为 cinemageddon 后可尝试 browse.php 通用规则，仍需验证。 | /browse.php、/、/userdetails.php |
| CinemaZ (cinemaz)<br>cinemaz.to | AvistazNetwork | 未接入 | 未接入 | PTD 的 AvistazNetwork 搜索路径、登录状态与用户统计选择器未接入，当前 exoticaz/private 查询没有对应分支。 | 继承架构/动态生成，详见源文件 |
| 可乐 (colapt)<br>www.colapt.com | ReelCore | 未接入 | 未接入 | PTD 使用 ReelCore /api/v1/media 与用户统计 JSON；当前 cola 扫码适配未接入这些请求。 | /api/v1/media、/api/v1/me、/api/v1/users/$id$/profile、/api/v1/me/points/ledger |
| CrackingPatching (crackingpatching)<br>crackingpatching.com | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | / |
| DaMagNet (damagnet)<br>damag.net | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | / |
| DigitalCore (digitalcore)<br>digitalcore.club | Rartracker | 未接入 | 未接入 | PTD 使用 /api/v1/torrents、/api/v1/status、/api/v1/users/$id$ JSON；当前未接入。 | /api/v1/users/$id$/bonuslog |
| DirtyBytes (dirtybytes)<br>dirtybytes.net | Rartracker | 未接入 | 未接入 | PTD 使用 /api/v1/torrents、/api/v1/status、/api/v1/users/$id$ JSON；当前未接入。 | 继承架构/动态生成，详见源文件 |
| 動漫花園資源網 (dmhy)<br>share.dmhy.org | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /topics/list |
| E-Hentai (ehentai)<br>e-hentai.org、exhentai.org | BittorrentSite | 未接入 | 未接入 | 未接入该公开资源站搜索解析器；此类站可能没有账号上传/下载/做种统计，需按站核实可提供的数据。 | /torrents.php |
| ExoticaZ (exoticaz)<br>exoticaz.to、torrents.yourexotic.com | AvistazNetwork | 未接入 | 未接入 | PTD 的 AvistazNetwork 搜索路径、登录状态与用户统计选择器未接入，当前 exoticaz/private 查询没有对应分支。 | 继承架构/动态生成，详见源文件 |
| EXT Torrents (exttorrents)<br>ext.to、extranet.torrentbay.st、search.extto.com | BittorrentSite | 未接入 | 未接入 | 未接入该公开资源站搜索解析器；此类站可能没有账号上传/下载/做种统计，需按站核实可提供的数据。 | /browse/ |
| EZTV (eztv)<br>eztv.abcproxy.org、eztv.ag、eztv.ch、eztv.io、eztv.it、eztv.li、eztv.ninjaproxy1.com、eztv.nocensor.cloud、eztv.proxyninja.org、eztv.re、eztv.tf、eztv.unblockit.download、eztv.wf、eztv.yt、eztv1.xyz、eztvx.to | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /home |
| Fappaizuri (fappaizuri)<br>fappaizuri.me、www.fappaizuri.me | Fappaizuri | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /torrents-search.php、/account-details.php |
| FileMood (filemood)<br>filemood.com | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /result |
| Free JAV Torrent (freejavtorrent)<br>www.freejavtorrent.com | BittorrentSite | 未接入 | 未接入 | 未接入该公开资源站搜索解析器；此类站可能没有账号上传/下载/做种统计，需按站核实可提供的数据。 | /s.php |
| Gay-Torrents.net (gtnet)<br>www.gay-torrents.net | PrivateSite | 未接入 | 未接入 | 这是 PTD 私站分类，不能生成通用请求；当前缺少该站搜索、用户信息与做种适配。 | /search.php?do=process、/member.php、/member.php?$id$-$name$、/torrentslist.php |
| GayTorrent.ru (gtru)<br>www.gaytor.rent、www.gaytorrent.ru | PrivateSite | 未接入 | 未接入 | 这是 PTD 私站分类，不能生成通用请求；当前缺少该站搜索、用户信息与做种适配。 | /search.php、/userdetails.php |
| HDBits (hdbits)<br>hdbits.org | PrivateSite | 未接入 | 未接入 | 目录导入落到 private，无查询路由；标签页识别为 hdbits 后也无查询分支，PTD 的专用请求和选择器尚未移植。 | /api/torrents、/index.php、/userdetails.php |
| HDRoute (hdroute)<br>hdroute.org | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /browse.php、/、/list_uploaded.php、/userdetail.php |
| Internet Archive (internetarchive)<br>archive.org | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /advancedsearch.php |
| IPTorrents (iptorrents)<br>iptorrents.com | AbstractPrivateSite | 未接入 | 未接入 | PTD 的站点专用搜索/用户统计实现未移植，iptorrents 识别分支没有查询实现。 | /t、/、/user.php |
| KaraGarga (karagarga)<br>karagarga.in | AbstractPrivateSite | 未接入 | 未接入 | PTD 的站点专用搜索/用户统计实现未移植，karagarga 识别分支没有查询实现。 | /browse.php、/、/userdetails.php、/current.php |
| kickasstorrents.to (kickasstorrentsto)<br>kat.root.yt、katcr.to、kickass.torrentbay.st、kickass.torrentsbay.org、kickasstorrent.cr、kickasstorrents.abcproxy.org、kickasstorrents.ninjaproxy1.com、kickasstorrents.proxyninja.net、kickasstorrents.proxyninja.org、kickasstorrents.to、kickasstorrents.unblockninja.com、www.kickasstorrents.do | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /search/ |
| kickasstorrents.ws (kickasstorrentsws)<br>kat.how、kat.li、katcr.io、kattracker.com、kick4ss.com、kickass-kat.com、kickass.gg、kickass.sh、kickass.ws、kickasshydra.dev、kickasst.net、kickasstorrents.bz、kickasstorrents.id、kkat.net、kkickass.com、thekat.cc、thekat.nz、thekat.se | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /usearch |
| LearnFlakes (learnflakes)<br>learnflakes.net | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /、/?p=home&pid=1 |
| LimeTorrents (limetorrents)<br>limetorrents.abcproxy.org、limetorrents.mrunblock.bond、limetorrents.ninjaproxy1.com、limetorrents.nocensor.cloud、limetorrents.proxyninja.net、limetorrents.proxyninja.org、limetorrents.torrentbay.st、limetorrents.torrentsbay.org、limetorrents.unblockit.download、limetorrents.unblockninja.com、www.limetorrents.fun、www.limetorrents.lol | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /latest100 |
| LinuxTracker (linuxtracker)<br>linuxtracker.org | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /torrents/ |
| LosslessClub (losslessclub)<br>losslessclub.com | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /browse.php、/index.php、/userdetails.php、/userdetails.i.php |
| Mac Torrents Download (mactorrentsdownload)<br>www.torrentmac.net | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | / |
| MagnetDownload (magnetdownload)<br>www.magnetdownload.com | BittorrentSite | 未接入 | 未接入 | 未接入该公开资源站搜索解析器；此类站可能没有账号上传/下载/做种统计，需按站核实可提供的数据。 | /、/api/json_info |
| Magnetz (magnetz)<br>magnetz.eu | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /search |
| MegaPeer (megapeer)<br>alt.megapeer.ru、megapeer.ru、megapeer.vip | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /browse.php |
| Mikan Project (mikan)<br>mikanani.me | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /Home/Search |
| Milkie (milkie)<br>milkie.cc | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /api/v1/torrents、/api/v1/auth |
| MixtapeTorrent (mixtapetorrent)<br>www.mixtapetorrent.com | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /search/node/ |
| M-Team - TP (mteam)<br>ap.m-team.cc、h5.m-team.cc、kp.m-team.cc、next.m-team.cc、ob.m-team.cc、pt.m-team.cc、tp.m-team.cc、xp.m-team.cc、xp.m-team.io、zp.m-team.io | mTorrent | 未接入 | 未接入 | PTD 使用 POST /api/torrent/search 和专用认证；本插件只识别/保存 mTorrent 配置，没有接入搜索、用户统计 API。 | /api/torrent/search、/api/member/profile、/api/tracker/myPeerStatistics、/api/tracker/mybonus |
| MyAnonamouse (myanonamouse)<br>www.myanonamouse.net | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /tor/js/loadSearchJSONbasic.php、/index.php、/u/$id$、/jsonLoad.php?snatch_summary |
| MyPornClub (mypornclub)<br>myporn.club | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /ts |
| MySpleen (myspleen)<br>www.myspleen.org | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /browse.php |
| nCore (ncore)<br>ncore.pro | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /profile.php |
| nekoBT (nekobt)<br>nekobt.to | BittorrentSite | 未接入 | 未接入 | 未接入该公开资源站搜索解析器；此类站可能没有账号上传/下载/做种统计，需按站核实可提供的数据。 | /api/v1/torrents/search |
| NewStudio (newstudio)<br>newstudio.tv | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /tracker.php |
| Nipponsei (nipponsei)<br>nipponsei.minglong.org | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /index.php |
| NoNaMe Club (nonameclub)<br>nnm-club.me、nnm-club.name、nnmclub.to | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /forum/tracker.php |
| Nyaa (nyaa)<br>nyaa.media、nyaa.mom、nyaa.si、sukebei.nyaa.mom、sukebei.nyaa.si | BittorrentSite | 未接入 | 未接入 | 未接入该公开资源站搜索解析器；此类站可能没有账号上传/下载/做种统计，需按站核实可提供的数据。 | / |
| OneJAV (onejav)<br>onejav.com | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /search/ |
| OpenSharing (opensharing)<br>opensharing.org | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /search.php |
| PandaCD (pandacd)<br>pandacd.io | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /api/torznab |
| PC-torrent (pctorrent)<br>pc-torrent.org、pc-torrent.pro、pc-torrents.games | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | / |
| PluginTorrent (plugintorrent)<br>plugintorrent.com | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | / |
| PornoLab (pornolab)<br>pornolab.net | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /forum/tracker.php、/forum/index.php、/forum/profile.php |
| PornoTorrent (pornotorrent)<br>pornotorrent.com.br、pornotorrent.net.br、www.pornotorrent.eu | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /torznab/ |
| PornRips (pornrips)<br>pornrips.to | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | / |
| PornXLab (pornxlab)<br>www.pornxlab.com、www.ptorrents.com | BittorrentSite | 未接入 | 未接入 | 未接入该公开资源站搜索解析器；此类站可能没有账号上传/下载/做种统计，需按站核实可提供的数据。 | /s.php |
| PrivateHD (privatehd)<br>privatehd.to | AvistazNetwork | 未接入 | 未接入 | PTD 的 AvistazNetwork 搜索路径、登录状态与用户统计选择器未接入，当前 exoticaz/private 查询没有对应分支。 | 继承架构/动态生成，详见源文件 |
| Pussytorrents (pussytorrents)<br>pussytorrents.org | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /torrents/browse、/、/profile/$name$、/user/account/snatchlist |
| RetroToon World (retrotoon)<br>retrotoon.world | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /ajax_tsearch.php、/index.php、/userdetails.php、/ajax_peers.php |
| RinTor.NeT (rintornet)<br>rintor.net、www.rintor.net | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /index.php |
| Rousi Pro (rousipro)<br>rousi.pro | Rousi | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /api/v1/torrents、/api/v1/profile、/api/v1/seeding-reward |
| RuTor (rutor)<br>6tor.org、rutor.info、rutor.is | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /search/0/0/100/0/ |
| RuTracker.org (rutracker)<br>rutracker.net、rutracker.nl、rutracker.org | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /forum/tracker.php |
| RuTracker.RU (rutrackerru)<br>rutracker.ru | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /tracker.php |
| Sexy-Pics (sexypics)<br>www.sexy-pics.us | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /browse/all/age/desc/ |
| Shana Project (shanaproject)<br>www.shanaproject.com | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /search/ |
| showRSS (showrss)<br>showrss.info | BittorrentSite | 未接入 | 未接入 | 未接入该公开资源站搜索解析器；此类站可能没有账号上传/下载/做种统计，需按站核实可提供的数据。 | /other/all.rss |
| SkidrowRepack (skidrowrepack)<br>skidrowrepack.com | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /index.php |
| SkyeySnow (skyeysnow)<br>skyeysnow.com、www.skyey2.com | Discuz | 未接入 | 未接入 | 论坛搜索、帖子解析和登录流程未接入；PT 账号上传/下载/做种统计需按站确认是否存在。 | /forum.php、/、/home.php |
| sosulki (sosulki)<br>sosulki.bosk.cc、sosulki.com、sosulki.hlom.ru、sosulki.net | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /index.php |
| SpeedApp (speedapp)<br>icetorrent.org、myxz.eu、scenefz.me、speedapp.io、u-torrents.ro | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /browse、/adult、/profile、/profile/menu-stats |
| 星空 (starspace)<br>shadowflow.org、star-space.net | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /p_torrent/video_list_t.php、/p_music/music_list_t.php、/p_index/index.php、/p_user/user_detail.php |
| Sunny (sunnypt)<br>sunnypt.top | SunnyPT | 未接入 | 未接入 | SunnyPT 的站点专用请求、认证与字段解析未接入查询层。 | /torrents、/profile |
| Superbits (superbits)<br>superbits.org | Rartracker | 未接入 | 未接入 | PTD 使用 /api/v1/torrents、/api/v1/status、/api/v1/users/$id$ JSON；当前未接入。 | 继承架构/动态生成，详见源文件 |
| TeamHD (teamhd)<br>teamhd.org | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /browse、/index.php、/user/、/bprate.php |
| TheGeeks (thegeeks)<br>thegeeks.click | TCG | 未接入 | 未接入 | PTD 有 browse.php 与 main.php/userdetails.php 专用选择器；当前未接入该架构。 | 继承架构/动态生成，详见源文件 |
| The Pirate Bay (thepiratebay)<br>pirate-proxy.page、piratebay.by、piratebayproxy.live、piratehaven.xyz、pirateproxy.live、piratetoday.xyz、thehiddenbay.com、thepiratebay.host、thepiratebay.ninjaproxy1.com、thepiratebay.org、thepiratebay.torrentbay.st、thepiratebay10.xyz、thepirateproxy.net、tpb.monster、tpb.party、tpb.proxyninja.org、tpb.surf、tpb.wtf、ukpiratebay.org | BittorrentSite | 未接入 | 未接入 | 未接入该公开资源站搜索解析器；此类站可能没有账号上传/下载/做种统计，需按站核实可提供的数据。 | 继承架构/动态生成，详见源文件 |
| TheRARBG (therarbg)<br>rarbg.ninjaproxy1.com、rarbg.proxyninja.org、rarbg.torrentbay.st、t-rb.org、the.rarbg.club、therarbg.com、therarbg.to、trb.archivebay.online、trb.t-pb.org、trb.themirror.wiki | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /get-posts/order:-a:time:10D:paginate_by:100:format:json/ |
| TheVault (thevault)<br>thevault.click | TCG | 未接入 | 未接入 | PTD 有 browse.php 与 main.php/userdetails.php 专用选择器；当前未接入该架构。 | 继承架构/动态生成，详见源文件 |
| Tokyo Toshokan (tokyotosho)<br>tokyo-tosho.net、tokyotosho.se、www.tokyotosho.info | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /search.php |
| Torlock (torlock)<br>torlock.com、torlock.mrunblock.bond、torlock.nocensor.cloud、torlock.unblockit.download、www.torlock.com、www.torlock.icu、www.torlock2.com | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | / |
| Torrent9 (torrent9)<br>torrent9.li、torrent9.se、torrent9.to、ww2.torrent9.to、www.torrent9.fm、www.torrent9.gg、www.torrent9.to、www5.torrent9.to、www6.torrent9.to、www7.torrent9.to、www8.torrent9.site | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /search_torrent/ |
| TorrentsTD (torrentday)<br>classic.torrentday.com、secure.torrentday.com、td-update.com、td.findnemo.net、td.getcrazy.me、td.venom.global、td.workisboring.net、tday.findnemo.net、tday.getcrazy.me、tday.love、tday.venom.global、tday.workisboring.net、tdonline.org、torrentday.com、torrentday.cool、torrentday.eu、torrentday.it、www.td.af、www.torrentday.com、www.torrentday.me、www.torrentday.ru | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /t.json、/、/userdetails.php |
| TorrentGalaxyClone (torrentgalaxyclone)<br>torrentgalaxy.info、torrentgalaxy.one、torrentgalaxy.online、torrentgalaxy.space | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /get-posts/ |
| Torrenting (torrenting)<br>torrenting.com、torrenting.me | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /t |
| TorrentKitty (torrentkitty)<br>torkitty.com、www.torrentkitty.app、www.torrentkitty.best、www.torrentkitty.cam、www.torrentkitty.ink、www.torrentkitty.io、www.torrentkitty.lol、www.torrentkitty.red、www.torrentkitty.se、www.torrentkitty.tv、www.torrentkitty.vip | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | / |
| TorrentLeech (torrentleech)<br>www.tleechreload.org、www.tlgetin.cc、www.torrentleech.cc、www.torrentleech.me、www.torrentleech.org | AbstractPrivateSite | 未接入 | 未接入 | PTD 的站点专用搜索/用户统计实现未移植，torrentleech 识别分支没有查询实现。 | /torrents/browse/list/query、/、/profile/$name$、/user/account/uploadedtorrents |
| Torrent Paradise (torrentparadise)<br>torrentparadise.cc、torrentparadise.cl、torrentparadise.la、torrentparadise.org、torrentparadise.to | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /search.php |
| Torrents-CSV (torrentscsv)<br>torrents-csv.com、torrents-csv.ml | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /service/search |
| Torrentsome (torrentsome)<br>torrentsome252.com、torrentsome253.com、torrentsome254.com、torrentsome255.com、torrentsome256.com、torrentsome257.com、torrentsome258.com、torrentsome259.com、torrentsome260.com、torrentsome261.com、torrentsome262.com、torrentsome263.com、torrentsome264.com、torrentsome265.com、torrentsome266.com、torrentsome267.com、torrentsome268.com、torrentsome269.com、torrentsome270.com | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /search/index |
| Torrenttip (torrenttip)<br>torrenttip232.top、torrenttip233.top、torrenttip234.top、torrenttip235.top、torrenttip236.top、torrenttip237.top、torrenttip238.top、torrenttip239.top、torrenttip240.top、torrenttip241.top、torrenttip242.top、torrenttip243.top、torrenttip244.top、torrenttip245.top、torrenttip246.top、torrenttip247.top、torrenttip248.top、torrenttip249.top、torrenttip250.top | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /search |
| TranceTraffic (trancetraffic)<br>www.trancetraffic.com | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /browse.php、/index.php、/userdetails.php |
| U3C3 (u3c3)<br>a.u3c3.life、m0m0m0m.mnmnmnmnmn.com、m0m0m1m.mnmnmnmnmn.com、u001.25img.com、u002.25img.com、u003.25img.com、u3c3.com、u3c3.in、u3c3u3c3.u3c3u3c3u3c3.com | BittorrentSite | 未接入 | 未接入 | 未接入该公开资源站搜索解析器；此类站可能没有账号上传/下载/做种统计，需按站核实可提供的数据。 | / |
| UIndex (uindex)<br>uindex.org | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /search.php |
| VSTHouse (vsthouse)<br>vsthouse.org、vsthouse.ru | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /search/ |
| VSTorrent (vstorrent)<br>vstorrent.org | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | / |
| VST Torrentz (vsttorrents)<br>looptorrent.net、vsttorrents.net、vsttorrentz.net | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | / |
| WiHD (wihd)<br>world-in-hd.net | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /torrent/ajaxfiltertorrent/、/、/profils/user/ |
| World-torrent (worldtorrent)<br>ww1-darkfox.officiel.cc、ww1-oxtorrent.officiel.cc、ww1-sharkibox.officiel.cc、ww1-vidlox.officiel.cc、ww1-wikibox.officiel.cc、ww1.darkfox.run、ww1.oxtorrent.run、ww1.sharkibox.run、ww1.torrent911.run、ww1.vidlox.run、ww1.wikibox.run、ww1.workino.run、ww1.worldivx.run、ww2-darkfox.officiel.cc、ww2-sharkibox.officiel.cc、ww2-torrent911.officiel.cc、ww2-vidlox.officiel.cc、ww2-wikibox.officiel.cc、ww2-workino.officiel.cc、ww2-worldivx.officiel.cc、ww3-darkfox.officiel.cc、ww3-oxtorrent.officiel.cc、ww3-sharkibox.officiel.cc、ww3-torrent911.officiel.cc、ww3-vidlox.officiel.cc、ww3-wikibox.officiel.cc、ww3-workino.officiel.cc、ww3-worldivx.officiel.cc | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /derniers |
| XTR (xtr)<br>extremlymtorrents.ws | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /torrents-search.php、/、/account-details.php |
| XXXClub (xxxclub)<br>xxxclub.cc、xxxclub.me、xxxclub.to | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /torrents/browse/all/ |
| xxxtor (xxxtor)<br>xxxtor.com、xxxtor.org | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /b.php |
| YemaPT (yemapt)<br>www.yemapt.org | YemaPT | 未接入 | 未接入 | YemaPT 的 JSON 请求、认证与字段解析未接入查询层。 | /openApi/torrent/fetchOpenTorrentList.json、/openApi/user/fetchBasicInfo.json、/openApi/torrent/generateDownloadKey.json |
| YTS (yts)<br>yts.ag、yts.am、yts.bz、yts.gg、yts.lt、yts.mx、yts.ninjaproxy1.com、yts.proxyninja.org、yts.torrentbay.st、yts.torrentsbay.org | BittorrentSite | 未接入 | 未接入 | 未接入该公开资源站搜索解析器；此类站可能没有账号上传/下载/做种统计，需按站核实可提供的数据。 | /api/v2/list_movies.json |
| YzYY (yzyy)<br>bbs.yzyy.asia、www.yzyy.org | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | /torrents.php、/plugin.php |
| Zamunda LIFE (zamundalife)<br>zamunda.life、zamunda.rip | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /api/torrents |
| 知行PT (zhixing)<br>pt.zhixing.bjtu.edu.cn | CGBTSource | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /search/、/、/user/$id$ |
| 朱雀 (zhuque)<br>zhuque.in | TNode | 未接入 | 未接入 | PTD 有 TNode 专用 JSON 请求与 csrfToken 更新流程；当前通用 HTML 抓取没有实现。 | /api/torrent/advancedSearch、/api/plugins/ptppUserInfo |

## 有通用规则但不能视为逐站支持（194 站）

用户统计与做种统计需分别验证。做种列表目前只统计返回页里能解析出的行，不保证包含分页后的总量；空页面不再写成“做种 0、读取成功”。

| 站点 | 目录架构 | 用户数据读取 | 聚合搜索 | 原因/风险 | PTD 定义中的请求路径摘录 |
| --- | --- | --- | --- | --- | --- |
| 0DayFiles (0dayfiles)<br>0dayfiles.net | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | /、/users/$name$、/users/$name$/earnings、/users/$name$/hit-and-runs |
| 13city (13city)<br>13city.online、13city.org、www.13city.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 1PTBar (1ptba)<br>1ptba.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 52PT (52pt)<br>52pt.site | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| AGSVPT (agsvpt)<br>new.agsvpt.cn、pt.agsvpt.cn、www.agsvpt.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| Aither (aither)<br>aither.cc | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| alingPT (alingpt)<br>pt.aling.de | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| AlphaRatio (alpharatio)<br>alpharatio.cc | GazelleJSONAPI | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前降级为 Gazelle HTML；PTD 的 ajax.php JSON 请求和字段解析未移植，不能保证 HTML 回退可用。 | /user.php |
| AnimeBytes (animebytes)<br>animebytes.tv | Gazelle | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 仅有通用 HTML 搜索和用户页规则；用户 ID 发现、分组多版本和做种统计需按站补齐。 | /scrape.php、/、/user.php |
| Anthelion (anthelion)<br>anthelion.me | Gazelle | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 仅有通用 HTML 搜索和用户页规则；用户 ID 发现、分组多版本和做种统计需按站补齐。 | /torrents.php、/store.php、/user.php、/ajax.php |
| AsianCinema (asiancinema)<br>asiancinema.me、eiga.moi | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| Audiences (audiences)<br>audiences.me | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /getusertorrentlistajax.php |
| 梓喵 (azusa)<br>azusa.wiki | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /getusertorrentlist_ajax.php |
| 包子 (baozi)<br>p.t-baozi.cc | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| Bemaniso (bemaniso)<br>bemaniso.ws | GazelleJSONAPI | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前降级为 Gazelle HTML；PTD 的 ajax.php JSON 请求和字段解析未移植，不能保证 HTML 回退可用。 | 继承架构/动态生成，详见源文件 |
| BitPorn (bitporn)<br>bitporn.eu | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| Blutopia (blutopia)<br>blutopia.cc、blutopia.xyz | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| BroadcastTheNet (broadcasthenet)<br>broadcasthe.net | Gazelle | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 仅有通用 HTML 搜索和用户页规则；用户 ID 发现、分组多版本和做种统计需按站补齐。 | /torrents.php、/index.php、/user.php、/snatchlist.php |
| BrokenStones (brokenstones)<br>brokenstones.is | GazelleJSONAPI | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前降级为 Gazelle HTML；PTD 的 ajax.php JSON 请求和字段解析未移植，不能保证 HTML 回退可用。 | /torrents.php |
| BTSCHOOL (btschool)<br>pt.btschool.club、pt.btschool.net | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 北邮人-BYRBT (byrbt)<br>bt.byr.cn、byr.pt | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /mybonus.php |
| CapybaraBR (capybarabr)<br>capybarabr.com | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| CarPT (carpt)<br>carpt.net | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| Cathode-Ray.Tube (cathoderaytube)<br>www.cathode-ray.tube | Luminance | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前按 Gazelle HTML 处理；PTD 的 Luminance 专用选择器、用户 ID 发现与分页未移植。 | 继承架构/动态生成，详见源文件 |
| 藏宝阁 (cbg)<br>cangbao.ge | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| CeskeForum (ceskeforum)<br>t.ceskeforum.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| CGPeers (cgpeers)<br>cgpeers.to、www.cgpeers.com | Luminance | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前按 Gazelle HTML 处理；PTD 的 Luminance 专用选择器、用户 ID 发现与分页未移植。 | /torrent/browse、/、/user/$id$ |
| CHDBits (chdbits)<br>chdbits.co、ptchdbits.co | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| Cinematik (cinematik)<br>cinematik.net | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| ClearJAV (clearjav)<br>clearjav.com | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| Concertos (concertos)<br>concertos.live | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | /api/torrents/filter |
| CrabPt (crabpt)<br>crabpt.vip | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 财神 (cspt)<br>cspt.cc、cspt.date、cspt.top | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| CyanBug (cyanbug)<br>cyanbug.net | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 大宝剑 (dabaojian)<br>pt.525968.xyz | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| DanishBytes (danishbytes)<br>danishbytes.club、danishbytes2.org | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| Darkland (darkland)<br>darkland.top | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| darkpeers (darkpeers)<br>darkpeers.org | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| DataScene (datascene)<br>datascene.net、datascene.xyz | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| DaXiangJiao (daxiangjiao)<br>pt.daxiangjiao.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /torrents.php、/special.php |
| DesiGaane (desigaane)<br>desigaane.rocks | GazelleJSONAPI | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前降级为 Gazelle HTML；PTD 的 ajax.php JSON 请求和字段解析未移植，不能保证 HTML 回退可用。 | 继承架构/动态生成，详见源文件 |
| DesiTorrents (desitorrents)<br>desitorrents.rocks、desitorrents.tv、torrent.desi | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | /api/v1/torrents/filter |
| DICMusic (dicmusic)<br>dicmusic.club、dicmusic.com | GazelleJSONAPI | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前降级为 Gazelle HTML；PTD 的 ajax.php JSON 请求和字段解析未移植，不能保证 HTML 回退可用。 | /ajax.php、/bonus.php?action=bprates |
| DiscFan (discfan)<br>discfan.net、pt.gztown.net | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 龍之家 (dragonhd)<br>dragonhd.xyz、www.dragonhd.xyz | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| DreadVault (dreadvault)<br>dreadvault.org | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | /api/torrents/filter、/api/user |
| Depth Studio (dstudio)<br>dstudio.me | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 天枢 (dubhe)<br>dubhe.site | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| Empornium (empornium)<br>emparadise.rs、www.empornium.is、www.empornium.me、www.empornium.rs、www.empornium.sx | Luminance | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前按 Gazelle HTML 处理；PTD 的 Luminance 专用选择器、用户 ID 发现与分页未移植。 | 继承架构/动态生成，详见源文件 |
| eMuwarez (emuwarez)<br>emu-warez.com、emuwarez.com、emuwarez.it | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| Femdomcult (femdomcult)<br>femdomcult.org | Luminance | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前按 Gazelle HTML 处理；PTD 的 Luminance 专用选择器、用户 ID 发现与分页未移植。 | 继承架构/动态生成，详见源文件 |
| 凤凰PT (fhpt)<br>pt.521.best | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| FileList (filelist)<br>filelist.io、flro.org | FileList | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 已有 browse.php 通用搜索和 userdetails.php 读取尝试；PTD 的专用字段解析/做种统计未完整移植。 | /browse.php、/index.php、/userdetails.php |
| 自由农场 (freefarm)<br>pt.0ff.cc | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| GazelleGames (gazellegames)<br>gazellegames.net | GazelleJSONAPI | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前降级为 Gazelle HTML；PTD 的 ajax.php JSON 请求和字段解析未移植，不能保证 HTML 回退可用。 | /api.php |
| GeminiTracker (geminitracker)<br>gemini-tracker.org | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| Generation-Free (generationfree)<br>generation-free.biz、generation-free.org | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | /api/torrents/filter |
| GGPT (ggpt)<br>www.gamegamept.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /torrents.php、/special.php |
| GreatPosterWall (greatposterwall)<br>greatposterwall.com | GazelleJSONAPI | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前降级为 Gazelle HTML；PTD 的 ajax.php JSON 请求和字段解析未移植，不能保证 HTML 回退可用。 | 继承架构/动态生成，详见源文件 |
| 海胆 (haidan)<br>www.haidan.cc、www.haidan.video | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 尽管目录标为 NexusPHP，页面识别另有 haidan 分支；查询层仍优先使用目录 schema 的通用 HTML 规则，需核对站点专用接口。 | 继承架构/动态生成，详见源文件 |
| HappyFappy (happyfappy)<br>happyfappy.net、www.happyfappy.net、www.happyfappy.org | Luminance | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前按 Gazelle HTML 处理；PTD 的 Luminance 专用选择器、用户 ID 发现与分页未移植。 | 继承架构/动态生成，详见源文件 |
| HDArea (hdarea)<br>hdarea.club、www.hdarea.co | NexusPHP + 官方 JSON API | 官方 `/api/v1/torrents`（X-API-Key） | `/api/v1/user/profile` + `/api/v1/user/torrents?type=seeding` | API Key 需 read 权限；下载经 `/api/v1/torrents/genDlToken`，需 download 权限。字段解析兼容常见别名，尚未用真实令牌验证。 | 继承架构/动态生成，详见源文件 |
| HDBao (hdbao)<br>hdbao.cc | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| HDChina (hdchina)<br>hdchina.club、hdchina.org、hdwing.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /ajax_promotion.php、/ajax_getusertorrentlist.php、/index.php |
| HDCity (hdcity)<br>hdcity.city、hdcity.leniter.org、hdcity.top、hdcity.work | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /pt、/userdetails、/mybonus、/getusertorrentlistajax |
| HDClone (hdclone)<br>pt.hdclone.org、pt.hdclone.top | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| UHDDolby (hddolby)<br>hddolby.com、www.hddolby.com、www.uhddolby.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| HD-Forever (hdf)<br>hdf.world | Gazelle | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 仅有通用 HTML 搜索和用户页规则；用户 ID 发现、分组多版本和做种统计需按站补齐。 | /torrents.php、/ajax.php |
| HDFans (hdfans)<br>hdfans.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| HDHome (hdhome)<br>hdhome.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /torrents.php、/live.php |
| HDKylin (hdkylin)<br>cf.hdkylin.com、na.hdkylin.com、www.hdkyl.in | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| HDSky (hdsky)<br>hdsky.me | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| HD-Space (hdspace)<br>hd-space.org | XBTIT | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 已有 index.php 通用路径；PTD 各站独立覆盖、用户 ID 发现和做种解析未完整移植。 | /index.php |
| HDTime (hdtime)<br>hdtime.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| HD-Torrents (hdtorrents)<br>hd-torrents.me、hd-torrents.net、hd-torrents.org、hdts.ru | XBTIT | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 已有 index.php 通用路径；PTD 各站独立覆盖、用户 ID 发现和做种解析未完整移植。 | /torrents.php、/、/usercp.php、/seedbonus.php |
| HD-UNiT3D (hdunited)<br>hd-united.vn | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| HDU (hdupt)<br>pt.hdupt.com、pt.upxin.net | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| HDVideo (hdvideo)<br>hdvideo.one、hdvideo.top | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| HELLENIC-HD (hellenichd)<br>hellenic-hd.cc | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| 憨憨 (hhanclub)<br>hhanclub.net、hhanclub.top | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /rescuesettleinfo.php |
| 百川PT (hitpt)<br>pt.ghtt.net、www.hitpt.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| HomieHelpdesk (homiehelpdesk)<br>homiehelpdesk.net | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| HQMusic (hqmusic)<br>tracker.hqmusic.info | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 海棠PT (htpt)<br>htpt.cc、www.htpt.cc | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /mybonus_new.php |
| 蝴蝶-HUDBT (hudbt)<br>hudbt.hust.edu.cn | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| HUNO (huno)<br>hawke.uno | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | /api/torrents/filter、/api/profile、/、/users/$name$/hub/hunos |
| 好学 (hxpt)<br>www.hxpt.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /mybonusmine.php |
| ilolicon (ilolicon)<br>mua.xloli.cc、share.ilolicon.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /torrents.php、/special.php、/index.php、/userdetails.php |
| InfinityHD (infinityhd)<br>infinityhd.net | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | /api/torrents/filter |
| PT分享站 (itzmx)<br>pt.itzmx.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| JPopSuki (jpopsuki)<br>jpopsuki.eu | Gazelle | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 仅有通用 HTML 搜索和用户页规则；用户 ID 发现、分组多版本和做种统计需按站补齐。 | /ajax.php |
| JPTV4us (jptv4us)<br>jptv4.us | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| KamePT (kamept)<br>kamept.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /torrents.php、/special.php |
| PT@KEEPFRDS (keepfrds)<br>pt.keepfrds.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /api/userdetails.php、/userdetails.php |
| Kelu (kelu)<br>our.kelu.one | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 库非 (kufei)<br>kufei.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| kufirc (kufirc)<br>kufirc.com | Luminance | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前按 Gazelle HTML 处理；PTD 的 Luminance 专用选择器、用户 ID 发现与分页未移植。 | 继承架构/动态生成，详见源文件 |
| lajidui (lajidui)<br>pt.lajidui.top | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| LAT-Team (latteam)<br>lat-team.com | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| 柠檬不甜 (lemonhdnet)<br>lemonhd.net | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| LongPT (longpt)<br>longpt.org、wiiii.dpdns.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| LP-Bits (lpbits)<br>lp-bits.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| LST (lst)<br>lst.gg | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| LuckPT (luckpt)<br>pt.luckpt.de | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| Luminarr (luminarr)<br>luminarr.me | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| LzTr (lztr)<br>lztr.me | Gazelle | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 仅有通用 HTML 搜索和用户页规则；用户 ID 发现、分组多版本和做种统计需按站补齐。 | 继承架构/动态生成，详见源文件 |
| March-Media (march)<br>duckboobee.org、marchcms.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| MidnightScene (midnightscene)<br>midnightscene.cc | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| Monikadesign (monikadesign)<br>monikadesign.uk | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| 音乐乌托邦 (musopia)<br>pt.xzt.me、www.musopia.vip | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 慕雪阁 (muxuege)<br>pt.muxuege.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| MyPT (mypt)<br>cc.mypt.cc | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 南洋PT (nanyangpt)<br>nanyangpt.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| Nebulance (nebulance)<br>nebulance.io | Gazelle | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 仅有通用 HTML 搜索和用户页规则；用户 ID 发现、分组多版本和做种统计需按站补齐。 | /torrents.php、/ajax.php、/user.php |
| NexusHD (nexushd)<br>v6.nexushd.org、www.nexushd.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| NicePT (nicept)<br>www.nicept.net | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 浦园 (njtupt)<br>njtupt.top | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| NordicBytes (nordicbytes)<br>nordicbytes.org | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | /torrents、/、/u/$name$ |
| NordicQuality (nordicquality)<br>nordicq.org | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| NovaHD (novahd)<br>pt.novahd.top、tracker.novahd.top | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| OKPT (okpt)<br>www.okpt.net | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /torrents.php、/special.php |
| OldToonsWorld (oldtoonsworld)<br>oldtoons.world | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| OnlyEncodes+ (onlyencodes)<br>onlyencodes.cc | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| OpenCD (opencd)<br>open.cd、www.open.cd | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| Orpheus (orpheus)<br>orpheus.network | GazelleJSONAPI | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前降级为 Gazelle HTML；PTD 的 ajax.php JSON 请求和字段解析未移植，不能保证 HTML 回退可用。 | /bonus.php?action=bprates |
| OshenPT (oshenpt)<br>www.oshen.win | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| OurBits (ourbits)<br>ourbits.club、pt.ourhelp.club、www.ourbits.club | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| PandaPT (pandapt)<br>pandapt.net | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /torrents.php、/special.php |
| PassThePopcorn (passthepopcorn)<br>passthepopcorn.me | Gazelle | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 仅有通用 HTML 搜索和用户页规则；用户 ID 发现、分组多版本和做种统计需按站补齐。 | /torrents.php、/index.php、/user.php |
| PeerGarden (peergarden)<br>peergarden.org | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| Piggo (piggo)<br>piggo.me | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | PTD 已将搜索改为 /search.php，规避 torrents.php 的 SafeLine 468 质询；本插件仍走通用 torrents.php，尚未移植该修正。 | /search.php |
| PixelCove (pixelcove)<br>www.pixelcove.me | Luminance | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前按 Gazelle HTML 处理；PTD 的 Luminance 专用选择器、用户 ID 发现与分页未移植。 | 继承架构/动态生成，详见源文件 |
| PlayLet (playletpt)<br>playlet.cc、playletpt.xyz | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| PolishTorrent (polishtorrent)<br>polishtorrent.top | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| Portugas (portugas)<br>portugas.org | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| 咖啡 (ptcafe)<br>ptcafe.club | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| PTer (pter)<br>pter.club、pterclub.com、pterclub.net | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /torrents.php |
| PTFans (ptfans)<br>cusat.win、ptfans.cc | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /torrents.php、/special.php |
| PT GTK (ptgtk)<br>pt.gtk.pw、pt.gtkpw.xyz | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| PTHome (pthome)<br>pthome.net | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| PTLGS (ptlgs)<br>ptlgs.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 超科学PT喵 (ptneko)<br>ptneko.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| PTSBao (ptsbao)<br>ptsbao.club | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| PTSkit (ptskit)<br>www.ptskit.com、www.ptskit.net、www.ptskit.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /torrents.php、/special.php |
| PTTime (pttime)<br>www.pttime.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /torrents.php、/adults.php、/getusertorrentlist.php |
| PTzone (ptzone)<br>ptzone.xyz | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| QingWa (qingwa)<br>qingwapt.com、www.qingwa.pro、www.qingwapt.com、www.qingwapt.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| Racing4Everyone (racing4everyone)<br>racing4everyone.eu | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| RailgunPT (railgunpt)<br>bilibili.download | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /torrents.php、/special.php |
| Rastastugan (rastastugan)<br>rastastugan.org | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| Redacted (redacted)<br>redacted.ch、redacted.sh | GazelleJSONAPI | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前降级为 Gazelle HTML；PTD 的 ajax.php JSON 请求和字段解析未移植，不能保证 HTML 回退可用。 | 继承架构/动态生成，详见源文件 |
| ReelFliX (reelflix)<br>reelflix.cc、reelflix.xyz | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| RetroFlix (retroflix)<br>retroflix.club、retroflix.net | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /browse、/、/userdetails.php、/mybonus.php |
| RetroMoviesClub (retromoviesclub)<br>retro-movies.club | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | /api/torrents/filter、/api/user |
| RocketHD (rockethd)<br>rocket-hd.cc | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| 睿思 (rs)<br>resource.xidian.edu.cn | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| SBPT (sbpt)<br>sbpt.link | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| Secret Cinema (secretcinema)<br>secret-cinema.pw | GazelleJSONAPI | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前降级为 Gazelle HTML；PTD 的 ajax.php JSON 请求和字段解析未移植，不能保证 HTML 回退可用。 | /user.php |
| seedpool (seedpool)<br>seedpool.org | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| 下水道 (sewerpt)<br>sewerpt.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| ShareIsland (shareisland)<br>shareisland.org | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| Simurg (simurg)<br>simurg.world | Gazelle | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 仅有通用 HTML 搜索和用户页规则；用户 ID 发现、分组多版本和做种统计需按站补齐。 | 继承架构/动态生成，详见源文件 |
| 思齐 (siqi)<br>si-qi.xyz | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 葡萄 (sjtu)<br>pt.sjtu.edu.cn | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /viewusertorrents.php、/viewtorrentsdetail.php |
| SkipTheCommercials (skipthecommercials)<br>skipthecommercials.xyz | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| SoulVoice (soulvoice)<br>pt.soulvoice.club | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /torrents.php、/special.php |
| SportsCult (sportscult)<br>sportscult.org | XBTIT | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 已有 index.php 通用路径；PTD 各站独立覆盖、用户 ID 发现和做种解析未完整移植。 | /index.php |
| SpringSunday (springsunday)<br>hdcmct.org、springsunday.net | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 躺平 (tangpt)<br>www.tangpt.top | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| TorrentCCF (tccf)<br>et8.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| tey (tey)<br>pt.tey.cc | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 北洋园PT (tjupt)<br>tjupt.org、www.tjupt.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /bonus.php、/classes.php |
| TLFBits (tlfbits)<br>pt.eastgame.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| TLZ Digital (tlzdigital)<br>tlzdigital.com | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| Tokyo (tokyopt)<br>www.tokyo-manga.top、www.tokyopt.xyz | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| ToTheGlory (totheglory)<br>totheglory.im | TBSource | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 已有 browse.php 通用路径；PTD 各站请求参数、用户 ID 发现和统计选择器未完整移植。 | /browse.php、/index.php、/userdetails.php、/mybonus.php |
| Traxary (traxary)<br>beta.traxary.com | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| TU88 (tu88)<br>pt.tu88.men | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /torrents.php、/special.php |
| TURKSEED (turkseed)<br>turkseed.com | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| U2 (u2)<br>u2.dmhy.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /index.php、/userdetails.php、/mprecent.php、/getusertorrentlistajax.php |
| UBits (ubits)<br>ubits.club | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| UltraHD (ultrahd)<br>ultrahd.net | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| Unwalled (unwalled)<br>unwalled.cc | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| ULCX (uploadcx)<br>upload.cx | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| VC-Lib (vclib)<br>pt.vclib.online | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| WinterSakura (wintersakura)<br>wintersakura.net | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 修道院 (xdypt)<br>pt.1ctrl.cn、xdypt.vip | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 杏坛 (xingtan)<br>xinglin.one、xingtan.one | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 星湾 (xingwan)<br>xingwan.cc | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 星陨阁 (xingyunge)<br>pt.xingyungept.cn、pt.xingyungept.org、xingyunge.top | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| YUSCENE (yuscene)<br>yu-scene.net | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| Zenith (zenith)<br>znth.cx | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | /api/torrents/filter |
| 织梦 (zmpt)<br>zmpt.cc | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| ZRPT (zrpt)<br>naturept.top、zrpt.cc | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |

## 目录标记 dead（89 站）

| 站点 | 目录架构 | 用户数据读取 | 聚合搜索 | 原因/风险 | PTD 定义中的请求路径摘录 |
| --- | --- | --- | --- | --- | --- |
| 2xFree (2xfree)<br>pt.2xfree.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 52movie (52movie)<br>www.52movie.top | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| Afun (afun)<br>www.ptlover.cc | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /torrents.php、/special.php |
| ANIMELOVERS (animelovers)<br>animelovers.club | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| ASMR PT (asmrpt)<br>www.asmrpt.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| Aura4k (aura4k)<br>aura4k.net | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| 爱薇网 (avgv)<br>avgv.cc | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| Awesome-HD (awesomehd)<br>awesome-hd.me | Gazelle | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 仅有通用 HTML 搜索和用户页规则；用户 ID 发现、分组多版本和做种统计需按站补齐。 | 继承架构/动态生成，详见源文件 |
| baconBits (baconbits)<br>baconbits.org | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | 继承架构/动态生成，详见源文件 |
| 备胎 (beitai)<br>www.beitai.pt | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| bitbr (bitbr)<br>bitbr.cc | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| CCFBits (ccfbits)<br>ccfbits.org | TBSource | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 已有 browse.php 通用路径；PTD 各站请求参数、用户 ID 发现和统计选择器未完整移植。 | 继承架构/动态生成，详见源文件 |
| CD File (cdfile)<br>pt.cdfile.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 传道院 (cdy)<br>pt.cdy.pics、pt.cdy.skin | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 国语视界 (cnlang)<br>cnlang.org | Discuz | 未接入 | 未接入 | 论坛搜索、帖子解析和登录流程未接入；PT 账号上传/下载/做种统计需按站确认是否存在。 | 继承架构/动态生成，详见源文件 |
| 圣城家园PT (cnscg)<br>www.cnscg.club、www.hdscg.cc | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| ConCen (concen)<br>concen.org | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /torrents |
| DAJIAO (dajiao)<br>dajiao.cyou | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| DHTCLUB PT (dhtclub)<br>pt.dhtclub.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| DXDHD (dxdhd)<br>dxdhd.com | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| ECUSTPT (ecustpt)<br>ecustpt.eu.org、pt.ecust.pp.ua、public.ecustpt.eu.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| FearNoPeer (fearnopeer)<br>fearnopeer.com | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| Filept (filept)<br>www.filept.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| FSM (fsm)<br>fsm.name | FSM | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /Torrents/listTorrents、/Users/infos、/Users/profile、/Mail/countUnRead |
| 丐帮 (gainbound)<br>gainbound.net | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| GFXPeers (gfxpeers)<br>gfxpeers.net | Gazelle | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 仅有通用 HTML 搜索和用户页规则；用户 ID 发现、分组多版本和做种统计需按站补齐。 | 继承架构/动态生成，详见源文件 |
| Gay-Torrents.Org (gtorg)<br>gay-torrents.org | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | /torrents_beta.php、/index.php、/usercp.php |
| HaresClub (hares)<br>club.hares.top | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| HD4FANS (hd4fans)<br>pt.hd4fans.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| HD4Free (hd4free)<br>hd4.xyz | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| HDAI (hdai)<br>hd.ai、www.hd.ai | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| HDATMOS (hdatmos)<br>hdatmos.club | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| HDDisk (hddisk)<br>hddisk.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| HDmayi (hdmayi)<br>hdmayi.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| HDPOST (hdpost)<br>pt.hdpost.top | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| 明教 (hdpt)<br>hdpt.xyz | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 高清街 (hdstreet)<br>hdstreet.club | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| HDZone (hdzone)<br>hdfun.me、hdzone.me | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 回声PT (hspt)<br>hspt.club | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| iAnon (ianon)<br>ianon.app | GazelleJSONAPI | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前降级为 Gazelle HTML；PTD 的 ajax.php JSON 请求和字段解析未移植，不能保证 HTML 回退可用。 | 继承架构/动态生成，详见源文件 |
| ICC (icc2022)<br>www.icc2022.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| iHDBits (ihdbits)<br>ihdbits.me、pt.newworld.plus | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| JoyHD (joyhd)<br>www.joyhd.net | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| JPTVClub (jptvclub)<br>jptv.club | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| KIMOJI (kimoji)<br>kimoji.club | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| 昆仑 (kunlun)<br>www.yhpp.cc | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| LemonHD (lemonhd)<br>lemonhd.club | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| LemonHD (lemonhdorg)<br>leaguehd.com、lemonhd.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| MINE.pt (minept)<br>mine.pt | meanTorrent | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | 继承架构/动态生成，详见源文件 |
| MoeCat (moecat)<br>moecat.best | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| MomentPT (momentpt)<br>www.momentpt.top | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /torrents.php |
| MooKo (mooko)<br>mooko.org | Gazelle | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 仅有通用 HTML 搜索和用户页规则；用户 ID 发现、分组多版本和做种统计需按站补齐。 | /ajax.php、/user.php |
| MoreThanTV (morethantv)<br>www.morethan.tv、www.morethantv.me | Luminance | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前按 Gazelle HTML 处理；PTD 的 Luminance 专用选择器、用户 ID 发现与分页未移植。 | /api/torznab |
| 六维空间 (neu6)<br>bt.neu6.edu.cn | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| NPUBits (npupt)<br>npupt.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 麦田PT (nwsuaf6)<br>pt.nwsuaf6.edu.cn | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| Oppaitime (oppaiti)<br>oppaiti.me | GazelleJSONAPI | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前降级为 Gazelle HTML；PTD 的 ajax.php JSON 请求和字段解析未移植，不能保证 HTML 回退可用。 | 继承架构/动态生成，详见源文件 |
| Pornbay (pornbay)<br>pornbay.org | Luminance | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前按 Gazelle HTML 处理；PTD 的 Luminance 专用选择器、用户 ID 发现与分页未移植。 | 继承架构/动态生成，详见源文件 |
| Pornbits (pornbits)<br>pornbits.net、pornbits.org | AbstractPrivateSite | 未接入 | 未接入 | 这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。 | 继承架构/动态生成，详见源文件 |
| PT99 (pt99)<br>pt.j99.info | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| PTChina (ptchina)<br>ptchina.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| PTDream (ptdream)<br>plus.ptdream.net、www.ptdream.net | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| PTLAO (ptlao)<br>ptlao.top | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| PTLSP (ptlsp)<br>ptlsp.com、www.ptlsp.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| PTMSG (ptmsg)<br>pt.msg.vg | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 象岛 (ptvicomo)<br>ptvicomo.net | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 清影PT (qingyingpt)<br>hitpt.org | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 雨 (raingfh)<br>raingfh.top | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 红叶 (redleaves)<br>leaves.red | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | /search.php、/torrents.php、/special.php、/games.php |
| Rousi (rousi)<br>rousi.zip | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | Rousi 的站点专用请求、认证与字段解析未接入查询层。 | /torrents.php、/special.php |
| 伞 (sanpro)<br>sanpro.pw | Gazelle | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 仅有通用 HTML 搜索和用户页规则；用户 ID 发现、分组多版本和做种统计需按站补齐。 | 继承架构/动态生成，详见源文件 |
| SDBits (sdbits)<br>sdbits.org | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | 继承架构/动态生成，详见源文件 |
| 鲨鱼PT (sharkpt)<br>sharkpt.net | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| Snakepop (snakepop)<br>snakepop.art | GazelleJSONAPI | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前降级为 Gazelle HTML；PTD 的 ajax.php JSON 请求和字段解析未移植，不能保证 HTML 回退可用。 | 继承架构/动态生成，详见源文件 |
| STSPT (stspt)<br>www.sts.tw | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| SugoiMusic (sugoimusic)<br>sugoimusic.me | GazelleJSONAPI | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前降级为 Gazelle HTML；PTD 的 ajax.php JSON 请求和字段解析未移植，不能保证 HTML 回退可用。 | 继承架构/动态生成，详见源文件 |
| Telly (telly)<br>telly.wtf | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| 唐门 (tmpt)<br>tmpt.top | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| TorrentHub (torrenthub)<br>torrenthub.club | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| TorrentSeeds (torrentseeds)<br>www.torrentseeds.org | Unit3D | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。 | 继承架构/动态生成，详见源文件 |
| ToSky (tosky)<br>t.tosky.club | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| UHDBits (uhdbits)<br>uhdbits.org | GazelleJSONAPI | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 当前降级为 Gazelle HTML；PTD 的 ajax.php JSON 请求和字段解析未移植，不能保证 HTML 回退可用。 | /torrents.php |
| 珞樱-WHUPT (whupt)<br>whu.pt | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 悟空问道 (wukongwendao)<br>wukongwendao.top | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 溪涧草堂PT (xauat6)<br>pt.xauat6.edu.cn | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| x·ite.me (xite)<br>x-ite.me | 未声明 | 未接入 | 未接入 | 目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。 | 继承架构/动态生成，详见源文件 |
| 伊甸园 (ydypt)<br>pt.hdbd.us | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 影客 (yingk)<br>yingk.com | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |
| 樱花 (yinguskg)<br>pt.ying.us.kg | NexusPHP | 通用尝试，未逐站验证 | 通用尝试，未逐站验证 | 只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。 | 继承架构/动态生成，详见源文件 |

## 本插件对应实现

- `src/domain/pt-depiler-data.ts`：站点目录，不包含 PTD 运行时适配器。
- `src/domain/pt-depiler.ts`：目录架构提示，只用于导入与交叉识别。
- `src/domain/api-protocol.ts`、`src/domain/detect-architecture.ts`：站点识别，不等于查询支持。
- `src/domain/site-query.ts`：当前真正的查询分流、URL、HTML 解析和统计请求。
- `src/browser/downloader-gateway.ts`：请求执行器，直接使用扩展页 fetch。

重新生成：`npm run audit:sites -- /tmp/PT-depiler-fresh`。
