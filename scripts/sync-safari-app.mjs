/**
 * 把 xcodebuild 产物（DerivedData 里最新的 Release .app）同步到仓库旁固定路径，
 * 保证 SAFARI.md 中记录的路径始终指向最新构建，避免误重启旧副本。
 *
 * 安装 / 验签逻辑统一走 safari-app-install.mjs：**先删后拷**，绝不做增量合并
 * （ditto / cpSync 的合并语义会残留上一次构建的文件，导致 appex 签名失效、
 *   Safari 里看不到扩展）。
 */
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_NAME, findNewestBuild, installApp, installToApplications } from './safari-app-install.mjs';
import { cleanupSafariApps } from './cleanup-safari-apps.mjs';

/** 读取 app 的 CFBundleVersion（构建号），用于判断两个副本是否同一次构建 */
function bundleVersion(appPath) {
  const plist = join(appPath, 'Contents/Info.plist');
  if (!existsSync(plist)) return null;
  const xml = readFileSync(plist, 'utf8');
  const match = xml.match(/<key>CFBundleVersion<\/key>\s*<string>([^<]+)<\/string>/);
  return match ? match[1] : null;
}

const target = join(
  fileURLToPath(new URL('../../pocket-evo-safari/Build/Products/Release/', import.meta.url)),
  APP_NAME,
);

const newest = findNewestBuild();
if (!newest) {
  console.error('[sync-safari-app] 未在 DerivedData 找到 Release 产物，请先运行 xcodebuild');
  process.exit(1);
}
if (newest.path !== target) {
  mkdirSync(join(target, '..'), { recursive: true });
  installApp(newest.path, target);
  console.log(`[sync-safari-app] 已同步 ${newest.path} -> ${target}`);
}

// Safari 只会加载它注册过的那个宿主 app 副本；用户常把 Release 产物装在 /Applications，
// 这里一并更新，避免仓库旁路径是新的、Safari 仍在跑旧副本（表现为界面不刷新）。
const installed = join('/Applications', APP_NAME);
if (!existsSync(installed)) {
  console.log(`[sync-safari-app] 未发现 ${installed}；Safari 界面不刷新时执行 node scripts/install-safari-app.mjs`);
} else {
  try {
    if (bundleVersion(installed) === bundleVersion(target)) {
      console.log(`[sync-safari-app] ${installed} 已是同一构建，跳过`);
      const { unregistered, deleted } = await cleanupSafariApps();
      for (const path of unregistered) console.log(`[sync-safari-app] 已注销重复注册 ${path}`);
      for (const path of deleted) console.log(`[sync-safari-app] 已清理过期副本 ${path}`);
    } else {
      const { signature } = await installToApplications(target);
      console.log(`[sync-safari-app] 已同步 ${target} -> ${installed}${signature === true ? '（签名已校验）' : ''}`);
    }
  } catch (error) {
    console.warn(`[sync-safari-app] 无法更新 ${installed}（${error.message}）；请在沙箱外执行，或手动 node scripts/install-safari-app.mjs`);
  }
}
