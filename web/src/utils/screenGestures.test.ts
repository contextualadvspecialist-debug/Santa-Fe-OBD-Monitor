import { describe, expect, it } from 'vitest';
import {
  NAV_TAB_ORDER,
  classifyScreenGesture,
  getAdjacentNavTab,
} from './screenGestures';

describe('screenGestures', () => {
  it('cycles through all 9 tabs with circular wrap-around in both directions', () => {
    expect(NAV_TAB_ORDER).toEqual([
      'custom',
      'home',
      'engine',
      'transmission',
      'hours',
      'battery',
      'charts',
      'fuel',
      'settings',
    ]);
    expect(getAdjacentNavTab('custom', 'next')).toBe('home');
    expect(getAdjacentNavTab('battery', 'next')).toBe('charts');
    expect(getAdjacentNavTab('charts', 'next')).toBe('fuel');
    expect(getAdjacentNavTab('fuel', 'next')).toBe('settings');
    expect(getAdjacentNavTab('fuel', 'prev')).toBe('charts');
    expect(getAdjacentNavTab('charts', 'prev')).toBe('battery');
    expect(getAdjacentNavTab('settings', 'next')).toBe('custom');
    expect(getAdjacentNavTab('custom', 'prev')).toBe('settings');
    expect(getAdjacentNavTab('home', 'prev')).toBe('custom');
  });

  it('detects left/right horizontal swipes and ignores vertical scroll', () => {
    expect(
      classifyScreenGesture({
        dx: -84,
        dy: 14,
        maxMovePx: 86,
        durationMs: 210,
        startedOnInteractive: true,
        startedOnSwipeBlocker: false,
      }),
    ).toBe('swipe-next');

    expect(
      classifyScreenGesture({
        dx: 92,
        dy: -18,
        maxMovePx: 95,
        durationMs: 240,
        startedOnInteractive: false,
        startedOnSwipeBlocker: false,
      }),
    ).toBe('swipe-prev');

    // Vertical scroll must never switch tabs or toggle chrome
    expect(
      classifyScreenGesture({
        dx: 40,
        dy: -110,
        maxMovePx: 117,
        durationMs: 260,
        startedOnInteractive: false,
        startedOnSwipeBlocker: false,
      }),
    ).toBe('none');
  });

  it('toggles chrome only on short single taps over non-interactive areas', () => {
    expect(
      classifyScreenGesture({
        dx: 3,
        dy: -4,
        maxMovePx: 5,
        durationMs: 120,
        startedOnInteractive: false,
        startedOnSwipeBlocker: false,
      }),
    ).toBe('toggle-chrome');

    expect(
      classifyScreenGesture({
        dx: 1,
        dy: 1,
        maxMovePx: 2,
        durationMs: 90,
        startedOnInteractive: true,
        startedOnSwipeBlocker: false,
      }),
    ).toBe('none');

    // Long press or jittery drag > 12px should not toggle chrome
    expect(
      classifyScreenGesture({
        dx: 18,
        dy: 2,
        maxMovePx: 18,
        durationMs: 140,
        startedOnInteractive: false,
        startedOnSwipeBlocker: false,
      }),
    ).toBe('none');
  });

  it('respects swipe blockers such as sliders or inputs', () => {
    expect(
      classifyScreenGesture({
        dx: -120,
        dy: 2,
        maxMovePx: 120,
        durationMs: 180,
        startedOnInteractive: true,
        startedOnSwipeBlocker: true,
      }),
    ).toBe('none');
  });
});
