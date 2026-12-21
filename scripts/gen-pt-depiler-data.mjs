#!/usr/bin/env node
/**
 * 从 PT-depiler（https://github.com/pt-plugins/PT-depiler）的站点定义生成本插件内置数据。
 *
 * 输入（静态解析产物，由 /Users/shitouchd/codex/ptd-category-report/extract.py 生成）：
 *   site-categories.json  站点档案 + 分类维度（含 rot13 还原后的域名）
 *   site-buckets.json     13 个资源大类的归类结果
 * 输出：
 *   src/domain/pt-depiler-data.ts
 *
 * 重新生成：先浅克隆 PT-depiler 到 /tmp/PT-depiler-check，再跑 extract.py，最后执行本脚本。
 * 本脚本只做数据整形，不修改 PT-depiler 任何代码。
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const catsPath = process.argv[2] ?? "/Users/shitouchd/codex/ptd-category-report/site-categories.json";
const bucketsPath = process.argv[3] ?? "/Users/shitouchd/codex/ptd-category-report/site-buckets.json";
const outPath = resolve(here, "../src/domain/pt-depiler-data.ts");

// 各架构的站内搜索默认路径与分类参数（站点自己声明过的以站点为准）
const SCHEMA_DEFAULTS = {
  NexusPHP: { path: "/torrents.php", key: "cat" },
  Unit3D: { path: "/torrents/", key: "categories" },
  Gazelle: { path: "/torrents.php", key: "filter_cat" },
  mTorrent: { path: "/browse", key: "categories" },
  AvistazNetwork: { path: "/torrents", key: "category" },
};

const cats = JSON.parse(readFileSync(catsPath, "utf8"));
const buckets = JSON.parse(readFileSync(bucketsPath, "utf8"));

const rows = [];
for (const site of cats.sites) {
  // 必须有域名才能导入/探测
  if (!site.hosts?.length) continue;
  const first = site.dimensions?.[0];
  const options = first?.options ?? [];
  const schemaDefault = SCHEMA_DEFAULTS[site.schema] ?? { path: "", key: "" };
  const catKey = first?.key && first.key !== "#url" ? first.key : schemaDefault.key;
  // 站点自己声明的搜索路径若是 API 端点（如 MTeam 的 /api/torrent/search），人看的分类链接改用架构默认页
  const ownPath = site.searchPath && !site.searchPath.startsWith("/api/") ? site.searchPath : "";
  const searchPath = ownPath || schemaDefault.path;
  const catText = options.map((o) => `${o.name}:${o.value}`).join("|");
  const bucketText = (buckets.sites[site.id]?.buckets ?? []).filter((b) => b !== "其他").join("|");
  // 收录全部有域名的站点（含无分类/无资源大类的，如 BroadcastTheNet），
  // 让导入目录与 PT-depiler 的站点全集对齐；dead 由 UI 过滤。
  rows.push([
    site.id,
    site.name,
    (site.aka ?? []).join("|"),
    site.hosts.join("|"),
    bucketText,
    site.schema || "",
    site.isDead ? 1 : 0,
    catText,
    catKey || "",
    searchPath,
  ]);
}

const header = `// 本文件由 scripts/gen-pt-depiler-data.mjs 自动生成，请勿手工修改。
// 数据来源：https://github.com/pt-plugins/PT-depiler（MIT）站点定义，共 ${rows.length} 个站点。
// 元组字段顺序见下方 PtdSiteRecord.fromTuple 的说明。
`;
const body = `import type { PtdSiteRecord } from "./pt-depiler";

const RAW: readonly (readonly [string, string, string, string, string, string, number, string, string, string])[] = [
${rows.map((r) => `  [${r.map((v) => JSON.stringify(v)).join(", ")}],`).join("\n")}
];

const split = (value: string): string[] => (value ? value.split("|") : []);
const parseCats = (value: string): { name: string; value: string }[] =>
  value
    .split("|")
    .filter(Boolean)
    .map((item) => {
      const at = item.lastIndexOf(":");
      return { name: item.slice(0, at), value: item.slice(at + 1) };
    });

export const PTD_SITE_RECORDS: readonly PtdSiteRecord[] = RAW.map((tuple) => ({
  id: tuple[0],
  name: tuple[1],
  aka: split(tuple[2]),
  hosts: split(tuple[3]),
  buckets: split(tuple[4]),
  schema: tuple[5],
  dead: tuple[6] === 1,
  categories: parseCats(tuple[7]),
  categoryKey: tuple[8],
  searchPath: tuple[9],
}));
`;

writeFileSync(outPath, header + body, "utf8");
const kb = (Buffer.byteLength(header + body, "utf8") / 1024).toFixed(1);
console.log(`生成 ${outPath}`);
console.log(`站点数 ${rows.length}，体积 ${kb} KB`);
