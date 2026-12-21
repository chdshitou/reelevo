/**
 * 让 Safari appex 具备 native messaging 抓取能力（在 safari-web-extension-converter 之后运行）：
 *
 * 1) 注入自定义 SafariWebExtensionHandler.swift。转换器每次都会重新生成这个文件，
 *    自定义逻辑必须放在 scripts/safari-native/ 下，由本脚本复制进工程。
 * 2) 给「Extension」target 补 ENABLE_OUTGOING_NETWORK_CONNECTIONS。
 *    转换器生成的 appex 是 ENABLE_APP_SANDBOX=YES 但没有出网 entitlement，
 *    沙箱会挡掉 URLSession——native messaging 抓取就废在这一步。
 *
 * 背景：Safari 的 browser.runtime.sendNativeMessage 会忽略 application id，
 * 消息直达包含 app 自己的 .appex（NSExtensionContext + SFExtensionMessageKey），
 * 不是 Chrome 那套外部宿主 + manifest。所以 native 代码就写在现有 appex 里。
 */
import { readFile, writeFile, copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const HANDLER_NAME = 'SafariWebExtensionHandler.swift';
const EXTENSION_TARGET = 'Pocket Evo 站点导入 Extension';
const projectDir = fileURLToPath(new URL('../../pocket-evo-safari/Pocket Evo 站点导入/Pocket Evo 站点导入.xcodeproj/project.xcproj', import.meta.url));
const handlerSource = fileURLToPath(new URL(`./safari-native/${HANDLER_NAME}`, import.meta.url));
const handlerTarget = fileURLToPath(new URL(`../../pocket-evo-safari/Pocket Evo 站点导入/${EXTENSION_TARGET}/${HANDLER_NAME}`, import.meta.url));

// 1) 注入自定义 handler
try {
  await copyFile(handlerSource, handlerTarget);
  console.log(`[fix-native] 已注入自定义 ${HANDLER_NAME}（echo + fetch）`);
} catch (error) {
  console.warn(`[fix-native] 注入 ${HANDLER_NAME} 失败：${error.message}`);
}

// 2) 给 Extension target 补出网 entitlement
let s;
try {
  s = await readFile(projectDir, 'utf8');
} catch {
  console.warn('[fix-native] 未找到工程文件，跳过 entitlement 注入');
  process.exit(0);
}
const before = s;

const marker = `"name": "${EXTENSION_TARGET}"`;
const targetStart = s.indexOf(marker);
if (targetStart === -1) {
  console.warn(`[fix-native] 未找到 ${EXTENSION_TARGET} target，跳过 entitlement 注入`);
  process.exit(0);
}
// Extension 是最后一个 target，作用域到 targets 数组结束
const targetsEnd = s.indexOf('\n  ],', targetStart);
const regionEnd = targetsEnd === -1 ? s.length : targetsEnd;
let region = s.slice(targetStart, regionEnd);

if (region.includes('ENABLE_OUTGOING_NETWORK_CONNECTIONS')) {
  console.log('[fix-native] Extension target 已有出网 entitlement，无需修改');
} else {
  const anchor = region.indexOf('"ENABLE_HARDENED_RUNTIME"');
  if (anchor === -1) {
    console.warn('[fix-native] 未找到 ENABLE_HARDENED_RUNTIME 锚点，跳过 entitlement 注入');
  } else {
    const lineEnd = region.indexOf('\n', anchor);
    const indent = /^\s*/.exec(region.slice(region.lastIndexOf('\n', anchor) + 1, anchor))?.[0] ?? '        ';
    const insertAt = lineEnd === -1 ? region.length : lineEnd + 1;
    region = `${region.slice(0, insertAt)}${indent}"ENABLE_OUTGOING_NETWORK_CONNECTIONS": "YES",\n${region.slice(insertAt)}`;
    s = `${s.slice(0, targetStart)}${region}${s.slice(regionEnd)}`;
    await writeFile(projectDir, s);
    console.log('[fix-native] 已为 Extension target 注入 ENABLE_OUTGOING_NETWORK_CONNECTIONS=YES（appex 沙箱出网）');
  }
}

if (s === before) {
  console.log('[fix-native] 工程无需修改');
}

// 3) 为 macOS App 与 Extension 的 Info.plist 注入 NSAppTransportSecurity（允许连接 HTTP 下载器，如 http://域名:端口）
const macPlists = [
  fileURLToPath(new URL(`../../pocket-evo-safari/Pocket Evo 站点导入/${EXTENSION_TARGET}/Info.plist`, import.meta.url)),
  fileURLToPath(new URL('../../pocket-evo-safari/Pocket Evo 站点导入/Pocket Evo 站点导入/Info.plist', import.meta.url)),
];
const atsBlock = '\t<key>NSAppTransportSecurity</key>\n\t<dict>\n\t\t<key>NSAllowsArbitraryLoads</key>\n\t\t<true/>\n\t</dict>\n';
for (const plistPath of macPlists) {
  try {
    const raw = await readFile(plistPath, 'utf8');
    if (raw.includes('NSAppTransportSecurity')) continue;
    const anchorIdx = raw.indexOf('<dict>\n');
    if (anchorIdx === -1) continue;
    const insertAt = anchorIdx + '<dict>\n'.length;
    const next = `${raw.slice(0, insertAt)}${atsBlock}${raw.slice(insertAt)}`;
    await writeFile(plistPath, next, 'utf8');
    console.log(`[fix-native] 已注入 NSAppTransportSecurity: ${plistPath}`);
  } catch (error) {
    console.warn(`[fix-native] 注入 ATS 失败 (${plistPath})：${error.message}`);
  }
}
