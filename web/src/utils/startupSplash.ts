import type { AccentTheme } from '../types/dashboard';
import { ACCENT_THEME_OPTIONS } from './telemetry';

export const SPLASH_DOT_COUNT = 8;
export const SPLASH_BG_HEX = '#131721';
export const SPLASH_SOCKET_FILL_HEX = '#22293A';
export const SPLASH_SOCKET_STROKE_HEX = '#334059';

const DEFAULT_SPLASH_ACCENT = '#38BDF8';

export function resolveSplashAccentHex(accentTheme: AccentTheme | string): string {
  const match = ACCENT_THEME_OPTIONS.find((opt) => opt.id === accentTheme);
  return match ? match.swatchDark : DEFAULT_SPLASH_ACCENT;
}

export function computeSplashDotIntensity(
  progress: number,
  dotIndex: number,
  dotCount: number = SPLASH_DOT_COUNT,
): number {
  if (dotCount <= 0 || dotIndex < 0 || dotIndex >= dotCount) {
    return 0;
  }
  const clampedProgress = Math.max(0, Math.min(1, progress));
  const segStart = dotIndex / dotCount;
  const segSpan = 1 / dotCount;
  const raw = Math.max(0, Math.min(1, (clampedProgress - segStart) / segSpan));
  return raw * raw * (3 - 2 * raw);
}

export function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const value = Number.parseInt(clean, 16);
  if (!Number.isFinite(value)) {
    return [56, 189, 248];
  }
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

export function blendRgbHex(fromHex: string, toHex: string, fraction: number): string {
  const t = Math.max(0, Math.min(1, fraction));
  const [r1, g1, b1] = hexToRgbTuple(fromHex);
  const [r2, g2, b2] = hexToRgbTuple(toHex);
  const r = Math.round(r1 + (r2 - r1) * t);
  const g = Math.round(g1 + (g2 - g1) * t);
  const b = Math.round(b1 + (b2 - b1) * t);
  return `rgb(${r}, ${g}, ${b})`;
}
