# M-Team 请求协议核对

本次核对 PT-depiler `src/packages/site/definitions/mteam.ts`，本地参考提交为
`04657443d5d31c71d09978d5961f0b2b16116849`。最初的协议核对仅使用源码与离线测试；1.6.33 的下载修复另做了下述本机登录态验证。

## 请求约定

- `MTeam.request()` 统一改写方法为 `POST`，API 基址使用 `api.m-team.cc` 或 `api.m-team.io`。
- 鉴权头为单一 `x-api-key`，值取站点配置的 `token`。不把 Web Token 当 API Key，不重复发送大小写不同的同名头。
- 必须发送前端站点的 `Origin`，不能使用 API 域或扩展页域。PTD 源码特别标注了来源校验要求。
- `/api/member/profile`、`/api/tracker/myPeerStatistics` 发送无业务参数的 POST，不需要 UID 参数。
- `/api/torrent/search` 使用 JSON：`mode`、`keyword`、`pageNumber: 1`、`pageSize: 100`。
- 搜索结果 `[DL]` 使用 `POST /api/torrent/genDlToken`，multipart 字段 `id` 取所选种子详情编号；不从 SPA HTML 猜测下载链接。multipart 采用可经 Safari 原生通道透传的字符串与显式 boundary。
- 生成链接时发送 API Key 与前端 Origin；下载仅接受对应的 HTTPS API 域及 `halomt.com` 下载域（本机验证 API 302 到 `fr1.halomt.com`）。原生通道拒绝自动跨域跟随，将 Location 交给前端白名单检查后重新发起无 Cookie/API Key 请求；最多跟随三次，并共享下载超时预算。非 MT 资源仍禁止跨域跳转。
- PTD 的 `loggedCheck()` 检查响应 `message === "SUCCESS"`；本实现同时检查业务码，保留接口路径、HTTP 状态及业务错误。

## 数据路径

- 上传、下载、魔力：`data.memberCount.uploaded`、`downloaded`、`bonus`。
- 用户 ID、用户名、等级：`data.id`、`data.username`、`data.role`。
- 做种数、体积：`data.seederCount`、`data.seederSize`；零做种同样有效。

## 回归验证

`src/domain/mteam-protocol.test.ts` 检查方法、唯一鉴权头、前端 Origin、分页参数、无 Cookie 时仅用 API Key、
零做种、业务错误及 native messaging 参数透传。所有 HTTP 响应均为离线协议模拟，不代表真实站点已验证成功。

之前的 GET/Bearer/纯 Cookie 多形态探测已经移除。「無效的請求」不能证明 Key 已被接受，也不能直接判定 Key 过期。

## 1.6.33 本机验证（2026-11-10）

- 从已安装的 Safari 扩展环境调用当前源码中的下载网关：生成链接成功、受限 302 跳转成功、返回种子通过 bencode 校验。未向下载器添加任务。
- 同时验证 FRDS：`The Odyssey` 在站内「与」模式返回零条，切到「准确」模式返回两条；当前聚合搜索代码自动重试后保留两条，无错误。
- 页面样本未上传；网络验证仅向对应站点及其下载域发起必要请求，诊断只保留状态与计数，不记录 Cookie、API Key 或签名下载链接。
