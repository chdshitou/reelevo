/**
 * Safari 宿主 app 的安装 / 去重脚本回归测试。
 * 这两个 bug 都真实发生过：① ditto/cpSync 合并残留导致签名失效、Safari 看不到扩展；
 * ② 去重脚本的入口判断写错，被 import 就整段执行，把刚编好的 DerivedData 产物当过期副本删掉。
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** vitest 的 cwd 就是仓库根（vite.config.ts 所在目录） */
function run(args: string[]): string {
  return execFileSync(process.execPath, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

describe('宿主 app 安装', () => {
  it('installApp 先删后拷，不会把上次构建的残留文件合并进来', async () => {
    const { installApp } = await import('./safari-app-install.mjs');
    const root = mkdtempSync(join(tmpdir(), 'pocket-install-'));
    try {
      const source = join(root, 'source.app');
      const target = join(root, 'target.app');
      mkdirSync(join(source, 'assets'), { recursive: true });
      writeFileSync(join(source, 'assets', 'window-new.js'), 'new');
      // 目标里放一个上次构建的残留：vite 的内容哈希名每次构建都变，合并拷贝清不掉它，
      // 而它又不在本次的 CodeResources 清单里 → codesign 报 sealed resource invalid
      mkdirSync(join(target, 'assets'), { recursive: true });
      writeFileSync(join(target, 'assets', 'window-old.js'), 'stale');
      installApp(source, target);
      expect(readdirSync(join(target, 'assets'))).toEqual(['window-new.js']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('扩展去重脚本的入口判断', () => {
  it('被 import 时不执行任何去重（修复前 import 一次就删一遍 DerivedData 产物）', () => {
    // 修复前的守卫是 `process.argv[1] && import.meta.url.endsWith(...)`：
    // process.argv[1] 在跑任何脚本时都不为空，于是 sync-safari-app.mjs 一 import，
    // 去重就把 /Applications（旧版）和 DerivedData（刚编译的新版）比成版本不一致，
    // 把 DerivedData 的 .app 当过期副本删掉，随后报「未找到 Release 产物」。
    // 这里用一个真实的入口脚本去 import，复现当时的调用形态（node -e 时 argv[1] 为空，复现不了）。
    const root = mkdtempSync(join(tmpdir(), 'pocket-import-'));
    try {
      const entry = join(root, 'entry.mjs');
      const target = join(process.cwd(), 'scripts/cleanup-safari-apps.mjs');
      writeFileSync(entry, `await import(${JSON.stringify(`file://${target}`)});\n`);
      expect(run([entry])).toBe('');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('作为入口执行时才跑，且 dry-run 不删任何副本', () => {
    const output = run(['scripts/cleanup-safari-apps.mjs', '--dry-run']);
    expect(output).not.toContain('[已删除]');
    expect(output).not.toContain('[已注销]');
    expect(output).toMatch(/\[保留\]|LaunchServices/);
  });
});
