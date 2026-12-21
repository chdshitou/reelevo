export type PrivateSiteId = 'exoticaz' | 'filelist' | 'beyondhd' | 'hdbits' | 'bibliotik';

interface PrivateSiteDefinition {
  id: PrivateSiteId;
  root: string;
  name: string;
  path: string;
}

export const privateSites: readonly PrivateSiteDefinition[] = [
  { id: 'exoticaz', root: 'exoticaz.to', name: 'ExoticaZ', path: '/torrents' },
  { id: 'filelist', root: 'filelist.io', name: 'FileList', path: '/browse.php' },
  { id: 'beyondhd', root: 'beyond-hd.me', name: 'BeyondHD', path: '/torrents' },
  { id: 'hdbits', root: 'hdbits.org', name: 'HDBits', path: '/browse.php' },
  // Bibliotik 是 AbstractPrivateSite 血统：HTML 结构与 Unit3D/Gazelle 都对不上，
  // 不按域名固定就会被判成 unknown，扫码导入直接读不出站点
  { id: 'bibliotik', root: 'bibliotik.me', name: 'Bibliotik', path: '/torrents/' },
] as const;

export function privateSiteForHost(host: string): PrivateSiteDefinition | null {
  const normalized = host.toLowerCase().replace(/\.$/, '');
  return privateSites.find(({ root }) => normalized === root || normalized.endsWith(`.${root}`)) ?? null;
}
