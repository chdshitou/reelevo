import type { ArchitectureId } from './types';
export function apiProtocol(address: string): ArchitectureId | null {
  try {
    const u = new URL(address);
    if ((u.protocol !== 'https:' && !(u.protocol === 'http:' && u.hostname === 'cinemageddon.net')) || u.port || u.username || u.password) return null;
    const domains: Record<string, ArchitectureId> = {
      'piggo.me':'piggo',
      'bibliotik.me':'private', 'www.bibliotik.me':'private',
      'beyond-hd.me':'beyondhd',
      'exoticaz.to':'exoticaz','filelist.io':'filelist','cinemageddon.net':'cinemageddon',
      'hdbits.org':'hdbits','karagarga.in':'karagarga','www.karagarga.in':'karagarga','www.torrentleech.org':'torrentleech','star-space.net':'ying','iptorrents.com':'iptorrents','www.yzyy.org':'yzyy',
      'zhuque.in':'tnode', 'www.zhuque.in':'tnode',
      // M-Team 的 PC 端子域随版本增减（PTD 档案里就有 ap/h5/kp/next/ob/pt/tp/xp/zp），
      // 逐个列举必然漏：用户用的 tp.m-team.cc 就漏过，导致架构识别成 unknown、
      // mTorrent 的 uid / passkey / API Key 整条分支不生效。改成按注册域名匹配。
      'haidan.cc':'haidan', 'www.haidan.cc':'haidan', 'sunnypt.top':'sunnypt', 'rousi.pro':'rousi', 'www.yemapt.org':'yema', 'www.colapt.com':'cola',
    };
    const mapped = domains[u.hostname];
    if (mapped) return mapped;
    // M-Team：任意子域都算 mTorrent（含 apex），别再维护子域白名单
    if (/(?:^|\.)m-team\.(?:cc|io)$/.test(u.hostname)) return 'mtorrent';
    return null;
  } catch { return null; }
}
export const independentApis = new Set<ArchitectureId>(['exoticaz','filelist','cinemageddon','hdbits','karagarga','torrentleech','ying','iptorrents','yzyy','api','beyondhd','tnode','mtorrent','haidan','sunnypt','rousi','yema','cola','piggo']);
