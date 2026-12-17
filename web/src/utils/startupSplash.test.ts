import { describe, expect, it } from 'vitest';
import {
  SPLASH_DOT_COUNT,
  blendRgbHex,
  computeSplashDotIntensity,
  resolveSplashAccentHex,
} from './startupSplash';

describe('startupSplash helpers', () => {
  it('resolves dark swatch hex for every accent theme and falls back to cyan', () => {
    expect(resolveSplashAccentHex('cyan')).toBe('#38BDF8');
    expect(resolveSplashAccentHex('amber')).toBe('#F59E0B');
    expect(resolveSplashAccentHex('emerald')).toBe('#34D399');
    expect(resolveSplashAccentHex('ice')).toBe('#60A5FA');
    expect(resolveSplashAccentHex('titanium')).toBe('#CBD5E1');
    expect(resolveSplashAccentHex('teal')).toBe('#2DD4BF');
    expect(resolveSplashAccentHex('amethyst')).toBe('#A78BFA');
    expect(resolveSplashAccentHex('copper')).toBe('#FB923C');
    expect(resolveSplashAccentHex('unknown')).toBe('#38BDF8');
  });

  it('computes monotonic left-to-right smoothstep dot illumination', () => {
    expect(SPLASH_DOT_COUNT).toBe(8);
    expect(computeSplashDotIntensity(0, 0)).toBe(0);
    expect(computeSplashDotIntensity(0.125, 0)).toBe(1);
    expect(computeSplashDotIntensity(0.125, 1)).toBe(0);
    expect(computeSplashDotIntensity(0.5625, 4)).toBeCloseTo(0.5, 4);
    expect(computeSplashDotIntensity(1, 7)).toBe(1);
    expect(computeSplashDotIntensity(0.5, -1)).toBe(0);
    expect(computeSplashDotIntensity(0.5, 8)).toBe(0);
  });

  it('blends RGB colors cleanly across 0..1', () => {
    expect(blendRgbHex('#000000', '#FFFFFF', 0)).toBe('rgb(0, 0, 0)');
    expect(blendRgbHex('#000000', '#FFFFFF', 1)).toBe('rgb(255, 255, 255)');
    expect(blendRgbHex('#000000', '#64C8FF', 0.5)).toBe('rgb(50, 100, 128)');
  });
});
