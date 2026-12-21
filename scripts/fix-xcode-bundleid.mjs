/**
 * 修正 safari-web-extension-converter 生成的 Xcode 工程：
 * 1) bundle id：转换器生成的父 app 与扩展 id 前缀不一致，会导致 ValidateEmbeddedBinary 失败。
 *    统一为 <PARENT> / <PARENT>.extension。
 * 2) 签名：默认不设置 DEVELOPMENT_TEAM，Xcode 会退化成 ad-hoc 临时签名，
 *    Safari 只能通过「允许未签名扩展」启用，且该开关随 Safari 重启被重置。
 *    这里写入 DEVELOPMENT_TEAM（自动签名），让扩展成为受信任的常驻扩展。
 *    团队 ID 可用环境变量 POCKET_EVO_TEAM_ID 覆盖。
 */
import { readFile, writeFile } from 'node:fs/promises';

const PARENT = 'local.pocketevo.safari';
const EXTENSION = 'local.pocketevo.safari.extension';
const projectDir = new URL('../../pocket-evo-safari/Pocket Evo 站点导入/Pocket Evo 站点导入.xcodeproj/project.xcproj', import.meta.url);
const versionPath = new URL('../../pocket-evo-safari/VERSION', import.meta.url);
const marketingVersion = (await readFile(versionPath, 'utf8')).trim();
if (!/^\d+\.\d+\.\d+$/.test(marketingVersion)) throw new Error(`Safari VERSION 格式无效：${marketingVersion}`);
// Safari 只有在 CFBundleVersion 变化时才会主动刷新已安装扩展；每次转换都生成新的构建号。
const buildNumber = process.env.POCKET_EVO_BUILD_NUMBER || String(Date.now());

let s;
try {
  s = await readFile(projectDir, 'utf8');
} catch {
  console.warn('[fix-bundleid] 未找到工程文件，跳过（可能尚未转换）');
  process.exit(0);
}

const before = s;
s = s.replace(/"PRODUCT_BUNDLE_IDENTIFIER":\s*"[^"]*"/g, (match) => {
  if (match.includes(`"${PARENT}"`)) return `"PRODUCT_BUNDLE_IDENTIFIER": "${PARENT}"`;
  if (match.includes(`"${EXTENSION}"`)) return `"PRODUCT_BUNDLE_IDENTIFIER": "${EXTENSION}"`;
  // 第一个出现的（父 app）统一为 PARENT，第二个（扩展）统一为 EXTENSION
  return match;
});
// 上面的 replace 保持原值，这里显式按出现顺序修正
const seen = [];
s = before.replace(/"PRODUCT_BUNDLE_IDENTIFIER":\s*"[^"]*"/g, (match) => {
  seen.push(match);
  return seen.length === 1 ? `"PRODUCT_BUNDLE_IDENTIFIER": "${PARENT}"` : `"PRODUCT_BUNDLE_IDENTIFIER": "${EXTENSION}"`;
});

// 2) 注入 DEVELOPMENT_TEAM（父 app + 扩展两个 target 都要，且必须一致）
const TEAM = process.env.POCKET_EVO_TEAM_ID || 'KX22989WGS';
const bidRe = /^(\s*)"PRODUCT_BUNDLE_IDENTIFIER":\s*"(?:local\.pocketevo\.safari(?:\.extension)?)",\s*$/;
const lines = s.split('\n');
let teamAdded = 0;
for (let i = 0; i < lines.length; i++) {
  const m = lines[i].match(bidRe);
  if (!m) continue;
  // 同一 buildSettings 块内是否已有 DEVELOPMENT_TEAM
  let hasTeam = false;
  for (let j = i + 1; j < lines.length; j++) {
    if (/^\s*\},?\s*$/.test(lines[j])) break;
    if (/^\s*"DEVELOPMENT_TEAM"/.test(lines[j])) { hasTeam = true; break; }
  }
  if (hasTeam) continue;
  lines.splice(i + 1, 0, `${m[1]}"DEVELOPMENT_TEAM": "${TEAM}",`);
  teamAdded++;
  i++;
}
s = lines.join('\n');

// 3) 版本号：固定 1.0 (1) 会让 Safari 把替换后的 app 继续当作旧扩展加载。
s = s.replace(/"CURRENT_PROJECT_VERSION":\s*"[^"]*"/g, `"CURRENT_PROJECT_VERSION": "${buildNumber}"`);
s = s.replace(/"MARKETING_VERSION":\s*"[^"]*"/g, `"MARKETING_VERSION": "${marketingVersion}"`);

if (s === before) {
  console.log('[fix-bundleid] bundle id 与版本号已正确，无需修改');
} else {
  await writeFile(projectDir, s);
  console.log(`[fix-bundleid] 已修正 bundle id：父 app=${PARENT}，扩展=${EXTENSION}`);
  console.log(`[fix-bundleid] 已设置版本：${marketingVersion} (${buildNumber})`);
}
if (teamAdded > 0) {
  console.log(`[fix-bundleid] 已注入 DEVELOPMENT_TEAM=${TEAM}（${teamAdded} 个 target，自动签名）`);
} else {
  console.log(`[fix-bundleid] DEVELOPMENT_TEAM 已存在，无需修改`);
}
