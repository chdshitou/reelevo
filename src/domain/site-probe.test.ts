import { describe, expect, it } from 'vitest';
import { assessProbe, candidateFromRecord, probeSite, recordToProbeSite } from './site-probe';
import { PTD_SITE_RECORDS } from './pt-depiler-data';
import type { HttpExecutor, HttpResponse } from './downloaders';

const LOGGED_IN = `<html><body><div class="user">
  上传 <a>1.20 TB</a> 下载 <a>3.40 GB</a> 分享率 0.35 等级 Power User
  <a href="userdetails.php?id=12345">me</a> <a href="logout.php">登出</a>
</div></body></html>`;
const LOGIN_WALL = `<html><body><form action="takelogin.php"><input name="username"><input type="password" name="password"></form></body></html>`;

function httpOf(status: number, text: string): HttpExecutor {
  return async (): Promise<HttpResponse> => ({ status, ok: status >= 200 && status < 300, text, getHeader: () => null });
}

describe('assessProbe', () => {
  const site = recordToProbeSite(PTD_SITE_RECORDS[0]!);

  it('能解析出用户信息 → 可访问并带回统计', () => {
    const verdict = assessProbe(200, LOGGED_IN, site);
    expect(verdict.accessible).toBe(true);
    expect(verdict.stats?.uploaded).toBe('1.20 TB');
    expect(verdict.stats?.userId).toBe('12345');
  });

  it('登录墙/无用户信息 → 不可访问', () => {
    expect(assessProbe(200, LOGIN_WALL, site).accessible).toBe(false);
  });

  it('网络错误与服务端错误 → 不可访问', () => {
    expect(assessProbe(0, '', site).accessible).toBe(false);
    expect(assessProbe(502, 'gateway', site).accessible).toBe(false);
    expect(assessProbe(403, 'forbidden', site).accessible).toBe(false);
  });
});

describe('probeSite', () => {
  it('抓首页并据响应判定', async () => {
    const record = PTD_SITE_RECORDS.find((r) => r.hosts[0] === 'pt.sjtu.edu.cn') ?? PTD_SITE_RECORDS[0]!;
    const ok = await probeSite(record, httpOf(200, LOGGED_IN));
    expect(ok.accessible).toBe(true);
    const bad = await probeSite(record, httpOf(200, LOGIN_WALL));
    expect(bad.accessible).toBe(false);
  });

  it('fetch 抛错 → 不可访问且不抛出', async () => {
    const boom: HttpExecutor = async () => { throw new Error('network down'); };
    const verdict = await probeSite(PTD_SITE_RECORDS[0]!, boom);
    expect(verdict.accessible).toBe(false);
    expect(verdict.reason).toContain('network down');
  });
});

describe('candidateFromRecord', () => {
  it('取首个 host 并带出架构提示', () => {
    const record = PTD_SITE_RECORDS.find((r) => r.schema === 'NexusPHP')!;
    const candidate = candidateFromRecord(record);
    expect(candidate.host).toBe(record.hosts[0]);
    expect(candidate.architecture).toBe('nexusphp');
    expect(candidate.dead).toBe(record.dead);
  });
});
