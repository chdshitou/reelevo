/**
 * 聚合搜索的性能参数：站点请求超时、并发、请求间隔、水合批量。
 *
 * 这些值直接决定「多站同时搜索时会不会把站点打挂 / 被风控」，因此集中成一份可
 * 持久化、可调节的配置（参考 PTD 的限流思路：低并发 + 请求间隔 + 单批限量）。
 * 领域层只做纯函数式的归一与钳制，真实存储与界面在 window 层。
 */

export interface SearchPerf {
  /** 单个站点请求的超时时间（秒）：超时即判该站失败，不再拖住整场搜索。
   *  界面与存储都用秒，用到毫秒的地方（setTimeout / AbortSignal）就地 × 1000 */
  siteTimeoutSec: number;
  /** 同时请求的站点数：并发越高越快，但越容易触发站点风控 */
  siteConcurrency: number;
  /** 站点详情页两次请求之间的最小间隔（秒）：水合阶段的主力限流手段。
   *  同样是「秒」，允许小数（0.1 秒一档） */
  detailIntervalSec: number;
  /** 影片信息水合的资源组并发数 */
  mediaConcurrency: number;
  /** 单批水合的资源组上限：超出部分保留站点搜索结果，靠「继续读取」补齐 */
  hydrateGroupLimit: number;
}

export type SearchPerfKey = keyof SearchPerf;

export interface SearchPerfField {
  key: SearchPerfKey;
  label: string;
  unit: string;
  /** 默认值：与界面显示、代码里的钳制同源，改一处即全改 */
  default: number;
  min: number;
  max: number;
  step: number;
  /** 界面上的取值说明：默认值 + 可调范围 + 调节后果 */
  hint: string;
}

/** 字段元数据：设置面板与钳制逻辑共用一份，避免「界面写一套、校验写一套」 */
export const SEARCH_PERF_FIELDS: SearchPerfField[] = [
  {
    key: 'siteTimeoutSec',
    label: '站点请求超时',
    unit: '秒',
    default: 15,
    min: 5,
    max: 60,
    step: 1,
    hint: '超时后跳过该站，不影响其他站点。',
  },
  {
    key: 'siteConcurrency',
    label: '站点搜索并发',
    unit: '个',
    default: 4,
    min: 1,
    max: 8,
    step: 1,
    hint: '并发越高越快，也更容易触发站点风控。',
  },
  {
    key: 'detailIntervalSec',
    label: '详情页请求间隔',
    unit: '秒',
    default: 0.4,
    min: 0,
    max: 3,
    step: 0.1,
    hint: '站点详情请求间隔；设为 0 则不额外等待。',
  },
  {
    key: 'mediaConcurrency',
    label: '影片信息并发',
    unit: '个',
    default: 2,
    min: 1,
    max: 4,
    step: 1,
    hint: '并发越高越快，也更容易触发限流。',
  },
  {
    key: 'hydrateGroupLimit',
    label: '单批水合数量',
    unit: '个',
    default: 40,
    min: 10,
    max: 100,
    step: 10,
    hint: '超出数量可在结果页继续读取。',
  },
];

/** 默认值：宁可慢一点也不打挂站点——PT 站对突发并发很敏感 */
export const DEFAULT_SEARCH_PERF: SearchPerf = Object.fromEntries(
  SEARCH_PERF_FIELDS.map((field) => [field.key, field.default]),
) as unknown as SearchPerf;

/**
 * 把存储里的脏值钳到合法范围；非数字（含空串 / null / undefined）回落默认值。
 * 未知字段没有默认值可言，返回 0——调用方只会在合法键上取值，真传错了也让上层
 * 按「无效值」处理（并发数会被 Math.max(1, …) 兜住，不会把水合 Worker 打成 0 个）
 */
export function clampSearchPerfValue(key: SearchPerfKey, value: unknown): number {
  const field = SEARCH_PERF_FIELDS.find((item) => item.key === key);
  if (!field) return 0;
  const raw = typeof value === 'number'
    ? value
    : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
  if (!Number.isFinite(raw)) return field.default;
  // 按 step 决定保留几位小数：整数步长（并发数 / 批量）取整，
  // 0.1 秒一档的小数步长（详情页请求间隔）必须留住小数，否则 0.4 会被 round 成 0
  const decimals = field.step < 1 ? String(field.step).split('.')[1]!.length : 0;
  const factor = 10 ** decimals;
  return Math.min(field.max, Math.max(field.min, Math.round(raw * factor) / factor));
}

/** 归一一份完整的性能配置：缺字段补默认，越界值钳回范围 */
export function normalizeSearchPerf(value: unknown): SearchPerf {
  const record = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const perf = { ...DEFAULT_SEARCH_PERF };
  for (const field of SEARCH_PERF_FIELDS) perf[field.key] = clampSearchPerfValue(field.key, record[field.key]);
  return perf;
}

/** 与默认值的差异项（用于设置面板的「已修改」标记与恢复默认） */
export function searchPerfDiff(perf: SearchPerf): SearchPerfKey[] {
  return SEARCH_PERF_FIELDS.filter((field) => perf[field.key] !== DEFAULT_SEARCH_PERF[field.key]).map((field) => field.key);
}
