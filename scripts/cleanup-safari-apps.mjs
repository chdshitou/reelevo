/**
 * Safari 扩展去重：保证同一时间只有一个 Pocket Evo 宿主 app 被 LaunchServices 注册。
 *
 * 开发过程中 xcodebuild 的 RegisterWithLaunchServices、往 /Applications 同步、以及历史遗留的
 * -derivedDataPath 产物，都会把同一个 bundle id 注册到不同路径。Safari 扩展设置里于是出现多个
 * 同名插件，而 ExtensionKit 按 bundle id 解析时会命中其中一个——很可能是旧副本，表现为
 * 「重启了还是旧版」。每次构建后只保留 /Applications 一份注册。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_NAME = 'Pocket Evo 站点导入.app';
const BUNDLE_ID = 'local.pocketevo.safari';
const EXTENSION_DIR = 'Contents/PlugIns/Pocket Evo 站点导入 Extension.appex';
const CANONICAL = join('/Applications', APP_NAME);
const LSREGISTER = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';

function lsRegister(args) {
  // -dump 在装了较多软件的机器上有几十万行，默认 maxBuffer 会 ENOBUFS
  return execFileSync(LSREGISTER, args, { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
}

/** 解析 lsregister -dump，返回本 app 的全部注册路径 */
export function registeredPaths() {
  const dump = lsRegister(['-dump']);
  const paths = [];
  for (const record of dump.split(/\n-{10,}\n/)) {
    const id = /^codeInfoID:\s+(\S+)/m.exec(record)?.[1] ?? /^identifier:\s+(\S+)/m.exec(record)?.[1];
    if (id !== BUNDLE_ID) continue;
    const path = /^path:\s+(\/.*\.app)\s/m.exec(record)?.[1];
    if (path) paths.push(path);
  }
  return [...new Set(paths)];
}

/**
 * 我们自己会创建出来的副本路径（同步镜像 + 各 DerivedData 根 + /tmp 临时包）。
 * LaunchServices 对新出现的 .app 是异步注册的，动态扫描可能漏掉刚生成的那份，
 * 这里显式兜底，保证确定的路径一定被注销。
 */
function knownDuplicatePaths() {
  const mirror = '/Users/shitouchd/codex/pocket-evo-safari';
  const candidates = [
    join(mirror, 'Build/Products/Release', APP_NAME),
    join(mirror, 'Build/DerivedData/Build/Products/Release', APP_NAME),
    join(mirror, 'Pocket Evo 站点导入/Build/DerivedData/Build/Products/Release', APP_NAME),
  ];
  const derivedRoot = join(homedir(), 'Library/Developer/Xcode/DerivedData');
  if (existsSync(derivedRoot)) {
    for (const project of readdirSync(derivedRoot)) {
      if (project.startsWith('Pocket_Evo')) {
        candidates.push(join(derivedRoot, project, 'Build/Products/Release', APP_NAME));
      }
    }
  }
  if (existsSync('/private/tmp')) {
    for (const entry of readdirSync('/private/tmp')) {
      if (/^pocketevo.*\.app$/.test(entry)) candidates.push(join('/private/tmp', entry));
    }
  }
  return candidates;
}

/** 读取某个 app 副本内扩展的版本，用于识别过期副本 */
function appexVersion(appPath) {
  const manifest = join(appPath, EXTENSION_DIR, 'Contents/Resources/manifest.safari.json');
  if (!existsSync(manifest)) return null;
  try {
    return JSON.parse(readFileSync(manifest, 'utf8')).version ?? null;
  } catch {
    return null;
  }
}

/**
 * 注销除 /Applications 外的全部注册，并清掉过期磁盘副本。
 * 返回 { unregistered, deleted, kept } 便于日志与测试。
 */
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function unregisterOnce(dryRun, result, canonicalVersion) {
  let paths = [];
  try {
    paths = registeredPaths();
  } catch (error) {
    console.warn(`[cleanup-safari-apps] 读取 LaunchServices 失败（${error.message}），跳过去重`);
    return false;
  }
  paths = [...new Set([...paths, ...knownDuplicatePaths()])];
  let changed = false;
  for (const path of paths) {
    if (path === CANONICAL) continue;
    if (result.unregistered.includes(path)) continue;
    result.unregistered.push(path);
    changed = true;
    if (!dryRun) {
      try {
        lsRegister(['-u', path]);
      } catch {
        // 路径已不存在的悬挂记录无法单独注销，忽略即可
      }
    }
    // 过期副本（或 /tmp 里的临时包）留在磁盘上会被 Finder 扫描后重新注册
    const version = appexVersion(path);
    const stale = path.startsWith('/private/tmp/') || (canonicalVersion && version && version !== canonicalVersion);
    if (existsSync(path) && stale) {
      result.deleted.push(path);
      if (!dryRun) rmSync(path, { recursive: true, force: true });
    }
  }
  return changed;
}

export async function cleanupSafariApps({ dryRun = false } = {}) {
  const result = { unregistered: [], deleted: [], kept: [] };
  if (!existsSync(LSREGISTER)) {
    console.warn('[cleanup-safari-apps] 非 macOS 或缺少 lsregister，跳过扩展去重');
    return result;
  }

  const canonicalVersion = appexVersion(CANONICAL);
  unregisterOnce(dryRun, result, canonicalVersion);
  // LaunchServices 对新建 .app 的注册是异步的，同步镜像刚 cp 出来可能还没进库，
  // 稍等再扫一轮，避免残留重复插件。
  if (!dryRun && result.unregistered.length > 0) {
    await sleep(1500);
    unregisterOnce(dryRun, result, canonicalVersion);
  }

  result.kept.push(CANONICAL);
  if (!dryRun && existsSync(CANONICAL)) {
    // 兜底：确保唯一保留的副本确实处于已注册状态
    try {
      lsRegister(['-f', '-R', '-trusted', CANONICAL]);
    } catch {
      /* 重新注册失败不影响已安装副本 */
    }
  }
  return result;
}

/**
 * 只有「本文件就是 node 的入口」时才自动执行。
 * 曾经的写法是 `process.argv[1] && import.meta.url.endsWith('cleanup-safari-apps.mjs')`——
 * process.argv[1] 在跑任何脚本时都不为空，于是**只要被别人 import 就整段跑一遍**：
 * sync-safari-app.mjs 一 import，去重就把 /Applications（旧版）与 DerivedData（刚编的新版）
 * 版本号比对成不一致，把 DerivedData 的 .app 当过期副本删掉，随后报「未找到 Release 产物」。
 * 必须拿真实路径比对，不能只看文件名后缀。
 */
function isEntryModule() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryModule()) {
  const dryRun = process.argv.includes('--dry-run');
  cleanupSafariApps({ dryRun }).then((result) => {
    for (const path of result.unregistered) console.log(`${dryRun ? '[将注销]' : '[已注销]'} ${path}`);
    for (const path of result.deleted) console.log(`${dryRun ? '[将删除]' : '[已删除]'} ${path}`);
    console.log(`[保留] ${result.kept.join(', ')}`);
  });
}
