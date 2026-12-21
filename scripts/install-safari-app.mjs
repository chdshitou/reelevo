/**
 * 手动安装宿主 app 到 /Applications（替代 SAFARI.md 里曾经的裸 ditto）。
 *
 *   node scripts/install-safari-app.mjs                    # 装 DerivedData 里最新的 Release 产物
 *   node scripts/install-safari-app.mjs /path/to/xxx.app   # 装指定的 .app
 *
 * 与 `npm run build:safari:app` 末尾的自动同步走同一条安装逻辑：先删后拷 + 验签 + 去重注册。
 */
import { existsSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { APP_NAME, findNewestBuild, installToApplications } from './safari-app-install.mjs';

const argument = process.argv[2];
let source = argument ? resolve(argument) : null;

if (argument) {
  if (!existsSync(source)) {
    console.error(`[install-safari-app] 找不到 ${source}`);
    process.exit(1);
  }
  if (basename(source) !== APP_NAME) {
    console.error(`[install-safari-app] 需要传入 ${APP_NAME}，收到的是 ${basename(source)}`);
    process.exit(1);
  }
} else {
  const newest = findNewestBuild();
  if (!newest) {
    console.error('[install-safari-app] DerivedData 里没有 Release 产物，请先运行 npm run build:safari:app');
    process.exit(1);
  }
  source = newest.path;
}

try {
  await installToApplications(source);
} catch (error) {
  console.error(`[install-safari-app] ${error.message}`);
  process.exit(1);
}
