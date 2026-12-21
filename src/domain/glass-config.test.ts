import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GLASS_CONFIG,
  GLASS_PRESETS,
  detectGlassPreset,
  glassCssVars,
  normalizeGlassConfig,
} from './glass-config';

describe('glass-config', () => {
  it('normalizes missing or out-of-range values safely', () => {
    expect(normalizeGlassConfig(null)).toEqual(DEFAULT_GLASS_CONFIG);
    expect(normalizeGlassConfig({ blur: 99, opacity: 10, saturate: 500 })).toEqual({
      blur: 40,
      opacity: 35,
      saturate: 220,
    });
  });

  it('detects matching preset or returns custom', () => {
    for (const preset of GLASS_PRESETS) {
      expect(detectGlassPreset(preset.config)).toBe(preset.id);
    }
    expect(detectGlassPreset({ blur: 18, opacity: 70, saturate: 140 })).toBe('custom');
  });

  it('maps glass config to CSS variables', () => {
    expect(glassCssVars({ blur: 28, opacity: 56, saturate: 185 })).toEqual({
      '--glass-blur': '28px',
      '--glass-alpha': '56%',
      '--glass-chrome-alpha': '50%',
      '--glass-card-alpha': '46%',
      '--glass-sat': '1.85',
    });
  });
});
