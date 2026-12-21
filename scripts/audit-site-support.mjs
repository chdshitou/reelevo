import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'vite';

const project = new URL('..', import.meta.url).pathname;
const reference = resolve(process.argv[2] ?? '/tmp/PT-depiler-fresh');
const server = await createServer({ root: project, configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });

try {
  const { PTD_SITE_RECORDS } = await server.ssrLoadModule('/src/domain/pt-depiler-data.ts');
  const { recordToProbeSite } = await server.ssrLoadModule('/src/domain/site-probe.ts');
  const { searchUrl, userInfoUrl } = await server.ssrLoadModule('/src/domain/site-query.ts');
  const { apiProtocol } = await server.ssrLoadModule('/src/domain/api-protocol.ts');
  const special = {
    piggo: 'PTD 已将搜索改为 /search.php，规避 torrents.php 的 SafeLine 468 质询；本插件仍走通用 torrents.php，尚未移植该修正。',
    mteam: 'PTD 使用 POST /api/torrent/search 和专用认证；本插件只识别/保存 mTorrent 配置，没有接入搜索、用户统计 API。',
    zhuque: 'PTD 有 TNode 专用 JSON 请求与 csrfToken 更新流程；当前通用 HTML 抓取没有实现。',
    colapt: 'PTD 使用 ReelCore /api/v1/media 与用户统计 JSON；当前 cola 扫码适配未接入这些请求。',
    beyondhd: 'PTD 使用 F3NIX POST /api/torrents 及单独用户统计；当前 beyondhd 识别不能替代查询实现。',
    sunnypt: 'SunnyPT 的站点专用请求、认证与字段解析未接入查询层。',
    rousi: 'Rousi 的站点专用请求、认证与字段解析未接入查询层。',
    yemapt: 'YemaPT 的 JSON 请求、认证与字段解析未接入查询层。',
    haidan: '尽管目录标为 NexusPHP，页面识别另有 haidan 分支；查询层仍优先使用目录 schema 的通用 HTML 规则，需核对站点专用接口。',
    hdbits: '目录导入落到 private，无查询路由；标签页识别为 hdbits 后也无查询分支，PTD 的专用请求和选择器尚未移植。',
    torrentleech: 'PTD 的站点专用搜索/用户统计实现未移植，torrentleech 识别分支没有查询实现。',
    iptorrents: 'PTD 的站点专用搜索/用户统计实现未移植，iptorrents 识别分支没有查询实现。',
    karagarga: 'PTD 的站点专用搜索/用户统计实现未移植，karagarga 识别分支没有查询实现。',
    cinemageddon: '目录没有 schema，目录导入后无路由；读取标签页识别为 cinemageddon 后可尝试 browse.php 通用规则，仍需验证。',
    filelist: '已有 browse.php 通用搜索和 userdetails.php 读取尝试；PTD 的专用字段解析/做种统计未完整移植。',
  };
  const schemaReasons = {
    NexusPHP: '只有通用 HTML 规则；PTD 的站点独立覆盖、分页和用户/做种选择器未接入，需登录样本验证。',
    Unit3D: '搜索仅尝试 /torrents?search=；用户地址误用站点名称而非登录用户名，做种接口按 HTML 解析，用户统计不能视为完整支持。',
    Gazelle: '仅有通用 HTML 搜索和用户页规则；用户 ID 发现、分组多版本和做种统计需按站补齐。',
    GazelleJSONAPI: '当前降级为 Gazelle HTML；PTD 的 ajax.php JSON 请求和字段解析未移植，不能保证 HTML 回退可用。',
    Luminance: '当前按 Gazelle HTML 处理；PTD 的 Luminance 专用选择器、用户 ID 发现与分页未移植。',
    AvistazNetwork: 'PTD 的 AvistazNetwork 搜索路径、登录状态与用户统计选择器未接入，当前 exoticaz/private 查询没有对应分支。',
    Rartracker: 'PTD 使用 /api/v1/torrents、/api/v1/status、/api/v1/users/$id$ JSON；当前未接入。',
    TCG: 'PTD 有 browse.php 与 main.php/userdetails.php 专用选择器；当前未接入该架构。',
    XBTIT: '已有 index.php 通用路径；PTD 各站独立覆盖、用户 ID 发现和做种解析未完整移植。',
    TBSource: '已有 browse.php 通用路径；PTD 各站请求参数、用户 ID 发现和统计选择器未完整移植。',
    FileList: '已有通用 HTML 路由；FileList 专用统计和结果字段仍需校验。',
    BittorrentSite: '未接入该公开资源站搜索解析器；此类站可能没有账号上传/下载/做种统计，需按站核实可提供的数据。',
    AbstractPrivateSite: '这是 PTD 私站基类，实际能力来自该站定义的请求、选择器和方法；当前只导入目录，没有移植实现。',
    PrivateSite: '这是 PTD 私站分类，不能生成通用请求；当前缺少该站搜索、用户信息与做种适配。',
    Discuz: '论坛搜索、帖子解析和登录流程未接入；PT 账号上传/下载/做种统计需按站确认是否存在。',
  };
  const items = PTD_SITE_RECORDS.map((record) => {
    const imported = recordToProbeSite(record);
    const detected = record.hosts.map((host) => apiProtocol(`https://${host}`)).find(Boolean);
    const search = Boolean(searchUrl(imported, 'test'));
    const read = Boolean(userInfoUrl(imported));
    const detectedSite = detected ? { ...imported, architecture: detected } : imported;
    const alternative = !search && searchUrl(detectedSite, 'test') ? '标签页识别后可尝试通用搜索；' : '';
    const definition = resolve(reference, 'src/packages/site/definitions', `${record.id}.ts`);
    const source = existsSync(definition) ? readFileSync(definition, 'utf8') : '';
    const paths = [...new Set([...source.matchAll(/url:\s*["'`]([^"'`\n]+)["'`]/g)].map((match) => match[1]).filter((path) => path.startsWith('/') && !path.includes('${')))].slice(0, 4);
    return { record, search, read, reason: alternative + (special[record.id] ?? schemaReasons[record.schema] ?? '目录未提供可复用的通用查询架构；站点专用请求/解析器未移植，标签页实际识别后需重新判断。'), paths };
  });
  const active = items.filter((item) => !item.record.dead);
  const missing = active.filter((item) => !item.search || !item.read);
  const generic = active.filter((item) => item.search && item.read);
  const dead = items.filter((item) => item.record.dead);
  const cell = (value) => String(value).replaceAll('|', '／').replaceAll('\n', ' ');
  const table = (rows) => [
    '| 站点 | 目录架构 | 用户数据读取 | 聚合搜索 | 原因/风险 | PTD 定义中的请求路径摘录 |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows.map(({ record, read, search, reason, paths }) => `| ${cell(`${record.name} (${record.id})`)}<br>${cell(record.hosts.join('、'))} | ${record.schema || '未声明'} | ${read ? '通用尝试，未逐站验证' : '未接入'} | ${search ? '通用尝试，未逐站验证' : '未接入'} | ${cell(reason)} | ${cell(paths.join('、') || '继承架构/动态生成，详见源文件')} |`),
  ].join('\n');
  let revision = '未提供本地 PTD 源码';
  if (existsSync(resolve(reference, '.git'))) revision = execFileSync('git', ['-C', reference, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const report = `# 站点读取与聚合搜索支持清单

审计日期：2026-11-05。范围是当前插件内置的 ${items.length} 条 PT-depiler 目录，以及当前源码的实际查询路由；不是浏览器里个人站点库的实测结果。
对照的本地 PT-depiler 源码提交：\`${revision}\`，目录：\`${reference}\`。请求路径摘录只是源代码证据，不代表已在本插件实现。

## 结论

- 目录中未标记 dead：${active.length} 站，其中 ${missing.length} 站按目录导入后缺少统计/搜索查询路由，${generic.length} 站只有通用 HTML 查询尝试。
- 目录标记 dead：${dead.length} 站，单独列出。这是目录快照的标记，未据此断言网站今天已关闭。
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

## 按目录导入后缺少查询路由（${missing.length} 站）

按当前 recordToProbeSite → trackerFamily → searchUrl/userInfoUrl 判定。读取标签页可能补充架构识别，表中已记录可确认的例外。\`unknown/private\` 不能据目录名自动推出实际查询能力。

${table(missing)}

## 有通用规则但不能视为逐站支持（${generic.length} 站）

用户统计与做种统计需分别验证。做种列表目前只统计返回页里能解析出的行，不保证包含分页后的总量；空页面不再写成“做种 0、读取成功”。

${table(generic)}

## 目录标记 dead（${dead.length} 站）

${table(dead)}

## 本插件对应实现

- \`src/domain/pt-depiler-data.ts\`：站点目录，不包含 PTD 运行时适配器。
- \`src/domain/pt-depiler.ts\`：目录架构提示，只用于导入与交叉识别。
- \`src/domain/api-protocol.ts\`、\`src/domain/detect-architecture.ts\`：站点识别，不等于查询支持。
- \`src/domain/site-query.ts\`：当前真正的查询分流、URL、HTML 解析和统计请求。
- \`src/browser/downloader-gateway.ts\`：请求执行器，直接使用扩展页 fetch。

重新生成：\`npm run audit:sites -- /tmp/PT-depiler-fresh\`。
`;
  const target = resolve(project, 'docs/site-support-audit.md');
  writeFileSync(target, report);
  console.log(JSON.stringify({ report: target, total: items.length, active: active.length, missing: missing.length, generic: generic.length, dead: dead.length, missingPrivate: missing.filter((item) => item.record.schema !== 'BittorrentSite' && item.record.schema !== '').map((item) => item.record.name) }, null, 2));
} finally {
  await server.close();
}
