/**
 * 玻璃特效配置（参考 MoviePilot 透明毛玻璃 + macOS Vibrancy）：
 * 支持预设切换与模糊度、不透明度、饱和度实时微调。
 */

export type GlassPresetId = 'subtle' | 'standard' | 'transparent' | 'custom';

export interface GlassConfig {
  /** 背景模糊半径（px）：0 ~ 40 */
  blur: number;
  /** 面板不透明度（%）：35 ~ 95（数值越低越通透） */
  opacity: number;
  /** 背景色彩饱和度（%）：100 ~ 220 */
  saturate: number;
}

export interface GlassPreset {
  id: Exclude<GlassPresetId, 'custom'>;
  label: string;
  desc: string;
  config: GlassConfig;
}

export const GLASS_PRESETS: GlassPreset[] = [
  {
    id: 'subtle',
    label: '轻柔磨砂',
    desc: '高对比易读，轻度透光',
    config: { blur: 14, opacity: 86, saturate: 125 },
  },
  {
    id: 'standard',
    label: '标准毛玻璃',
    desc: '均衡通透与层次感',
    config: { blur: 22, opacity: 74, saturate: 155 },
  },
  {
    id: 'transparent',
    label: '影院通透',
    desc: '高透明玻璃质感，透出背景光影',
    config: { blur: 28, opacity: 56, saturate: 185 },
  },
];

export const DEFAULT_GLASS_CONFIG: GlassConfig = { ...GLASS_PRESETS[1]!.config };

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

export function normalizeGlassConfig(raw: unknown): GlassConfig {
  const record = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  return {
    blur: clampInt(record.blur, DEFAULT_GLASS_CONFIG.blur, 0, 40),
    opacity: clampInt(record.opacity, DEFAULT_GLASS_CONFIG.opacity, 35, 95),
    saturate: clampInt(record.saturate, DEFAULT_GLASS_CONFIG.saturate, 100, 220),
  };
}

export function detectGlassPreset(config: GlassConfig): GlassPresetId {
  const matched = GLASS_PRESETS.find((preset) => (
    preset.config.blur === config.blur
    && preset.config.opacity === config.opacity
    && preset.config.saturate === config.saturate
  ));
  return matched ? matched.id : 'custom';
}

/** 转为挂载在 :root 上的 CSS 变量键值表 */
export function glassCssVars(config: GlassConfig): Record<string, string> {
  const safe = normalizeGlassConfig(config);
  const chromeAlpha = Math.max(30, safe.opacity - 6);
  const cardAlpha = Math.max(28, safe.opacity - 10);
  return {
    '--glass-blur': `${safe.blur}px`,
    '--glass-alpha': `${safe.opacity}%`,
    '--glass-chrome-alpha': `${chromeAlpha}%`,
    '--glass-card-alpha': `${cardAlpha}%`,
    '--glass-sat': `${(safe.saturate / 100).toFixed(2)}`,
  };
}
