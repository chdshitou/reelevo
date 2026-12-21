import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface ExtensionManifest {
  name?: string;
  version?: string;
  minimum_chrome_version?: string;
  permissions?: string[];
  host_permissions?: string[];
  optional_host_permissions?: string[];
  optional_permissions?: string[];
  action?: { default_popup?: string; default_title?: string };
  side_panel?: { default_path?: string };
  background?: { service_worker?: string; type?: string };
}

describe('side panel manifest', () => {
  it('uses the product name consistently in Chrome', () => {
    const manifest = JSON.parse(readFileSync('public/manifest.json', 'utf8')) as ExtensionManifest;

    expect(manifest.name).toBe('Pocket Evo 站点导入插件');
    expect(manifest.action?.default_title).toBe('打开 Pocket Evo 站点导入插件');
  });

  it('publishes the extension version from package.json', () => {
    const manifest = JSON.parse(readFileSync('public/manifest.json', 'utf8')) as ExtensionManifest;
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version?: string };

    // 版本号只认 package.json：写死数字的话每次升版本都要改测试，
    // 曾因漏改把「版本没同步」误报成测试失败
    expect(manifest.version).toBe(pkg.version);
  });

  it('declares history/bookmarks as optional permissions for one-tap site import', () => {
    const manifest = JSON.parse(readFileSync('public/manifest.json', 'utf8')) as ExtensionManifest;

    expect(manifest.optional_permissions).toEqual(expect.arrayContaining(['history', 'bookmarks']));
    expect(manifest.permissions).not.toContain('history');
    expect(manifest.permissions).not.toContain('bookmarks');
  });

  it('keeps the package version in sync with the manifests', () => {
    // app 显示版本取 package.json（fix-xcode-bundleid.mjs），扩展版本取 manifest：
    // 三处漂移会让 Safari 里看到的版本与侧栏品牌区不一致，曾因此误判「没更新」
    const chrome = JSON.parse(readFileSync('public/manifest.json', 'utf8')) as ExtensionManifest;
    const safari = JSON.parse(readFileSync('public/manifest.safari.json', 'utf8')) as ExtensionManifest;
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version?: string };

    expect(pkg.version).toBe(chrome.version);
    expect(safari.version).toBe(chrome.version);
  });

  it('keeps the Safari variant in sync on version and optional permissions', () => {
    const manifest = JSON.parse(readFileSync('public/manifest.safari.json', 'utf8')) as ExtensionManifest;
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version?: string };

    expect(manifest.version).toBe(pkg.version);
    expect(manifest.optional_permissions).toEqual(expect.arrayContaining(['history', 'bookmarks']));
  });

  it('opens a global side panel from the toolbar action instead of a transient popup', () => {
    const manifest = JSON.parse(readFileSync('public/manifest.json', 'utf8')) as ExtensionManifest;

    expect(manifest.permissions).toContain('sidePanel');
    expect(manifest.action?.default_popup).toBeUndefined();
    expect(manifest.side_panel?.default_path).toBe('popup.html');
    expect(manifest.background).toEqual({ service_worker: 'assets/background.js', type: 'module' });
  });

  it('uses persistent tab and host permissions required by the side panel Cookie flow', () => {
    const manifest = JSON.parse(readFileSync('public/manifest.json', 'utf8')) as ExtensionManifest;

    expect(manifest.permissions).toEqual(expect.arrayContaining(['tabs', 'cookies', 'scripting', 'sidePanel', 'storage']));
    expect(manifest.permissions).not.toContain('activeTab');
    expect(manifest.host_permissions).toEqual(['http://*/*', 'https://*/*']);
    expect(manifest.optional_host_permissions).toBeUndefined();
  });

  it('requires the Chrome version that can resolve the active frame partition key', () => {
    const manifest = JSON.parse(readFileSync('public/manifest.json', 'utf8')) as ExtensionManifest;

    expect(manifest.minimum_chrome_version).toBe('132');
  });
});
