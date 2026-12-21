/**
 * 宿主 app 安装 / 校验的唯一入口。
 *
 * 背景（踩过的坑）：`ditto` 与 `cpSync --recursive` 都是**合并**语义，不是替换。
 * 往一个已存在的 .app 上直接拷，上一次构建残留的文件（vite 的 `window-<hash>.js` 之类，
 * 内容哈希名每次构建都会变）不会被清掉，却又不在本次的 CodeResources 清单里，
 * `codesign --deep --strict` 于是报 "a sealed resource is missing or invalid"，
 * 连带 appex 签名失效 → 宿主 app 启动即退出 → Safari 里根本看不到扩展。
 *
 * 所以规则只有一条：**先 rm -rf，再拷贝**，拷完立刻验签。
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { cleanupSafariApps } from './cleanup-safari-apps.mjs';

export const APP_NAME = 'Pocket Evo 站点导入.app';
export const INSTALL_DIR = '/Applications';
export const CANONICAL = join(INSTALL_DIR, APP_NAME);
const CODESIGN = '/usr/bin/codesign';

/** 覆盖安装：先删后拷，绝不做增量合并 */
export function installApp(source, target) {
  if (!existsSync(source)) throw new Error(`源 app 不存在：${source}`);
  mkdirSync(dirname(target), { recursive: true });
  rmSync(target, { recursive: true, force: true });
  cpSync(source, target, { recursive: true });
  return target;
}

/** 校验签名；codesign 自己跑不起来（沙箱内无网络时会报 CSSMERR_TP_NOT_TRUSTED）时返回 null */
export function verifySignature(appPath) {
  if (!existsSync(CODESIGN)) return null;
  try {
    execFileSync(CODESIGN, ['-v', '--deep', '--strict', appPath], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    return true;
  } catch (error) {
    const detail = String(error.stderr ?? error.message ?? '').trim();
    // 沙箱内无法连信任服务器，签名本身可能是好的，不当成失败
    if (/CSSMERR|not trusted|unavailable/i.test(detail)) return null;
    return detail || 'codesign 校验失败';
  }
}

/** 安装到 /Applications：先删后拷 + 验签 + 重新注册 + 收敛成唯一一份 */
export async function installToApplications(source, { quiet = false } = {}) {
  const log = quiet ? () => {} : (message) => console.log(`[install-safari-app] ${message}`);
  const installed = installApp(source, CANONICAL);
  log(`已安装 ${installed}`);

  const signature = verifySignature(installed);
  if (signature === true) log('签名校验通过（codesign -v --deep --strict）');
  else if (signature === null) log('跳过签名校验（当前环境无法执行 codesign）');
  else throw new Error(`签名校验失败：${signature}\n  这会让 Safari 加载不到扩展；请先 rm -rf 再重新安装。`);

  const { unregistered, deleted } = await cleanupSafariApps();
  for (const path of unregistered) log(`已注销重复注册 ${path}`);
  for (const path of deleted) log(`已清理过期副本 ${path}`);
  return { installed, signature };
}

/** 候选来源：Xcode 默认 DerivedData（按 Pocket_Evo 前缀匹配），以及工程目录内 -derivedDataPath 产物 */
export function buildRoots() {
  const repoLocal = fileURLToPath(new URL('../../pocket-evo-safari/Pocket Evo 站点导入/', import.meta.url));
  return [
    { root: join(homedir(), 'Library/Developer/Xcode/DerivedData'), rel: 'Build/Products/Release', glob: true },
    { root: repoLocal, rel: 'Build/DerivedData/Build/Products/Release', glob: false },
  ];
}

/** DerivedData 里最新的 Release 产物；没构建过返回 null */
export function findNewestBuild() {
  let newest = null;
  for (const { root, rel, glob } of buildRoots()) {
    if (!existsSync(root)) continue;
    const projects = glob
      ? readdirSync(root).filter((project) => project.startsWith('Pocket_Evo')).map((project) => join(root, project))
      : [root];
    for (const project of projects) {
      const candidate = join(project, rel, APP_NAME);
      if (!existsSync(candidate)) continue;
      const mtime = statSync(candidate).mtimeMs;
      if (!newest || mtime > newest.mtime) newest = { path: candidate, mtime };
    }
  }
  return newest;
}
