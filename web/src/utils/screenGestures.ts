import type { NavTabId } from '../types/dashboard';

export const NAV_TAB_ORDER: readonly NavTabId[] = [
  'custom',
  'home',
  'engine',
  'transmission',
  'hours',
  'battery',
  'charts',
  'fuel',
  'settings',
];

export const NAV_TAB_LABELS: Record<NavTabId, string> = {
  custom: 'Главная',
  home: 'Дашборд',
  engine: 'Двигатель',
  transmission: 'АКПП',
  hours: 'Моточасы',
  battery: 'АКБ',
  charts: 'Графики',
  fuel: 'Топливо',
  settings: 'Настройки',
};

export const SWIPE_MIN_DISTANCE_PX = 56;
export const SWIPE_DOMINANCE_RATIO = 1.35;
export const SWIPE_MAX_DURATION_MS = 900;
export const TAP_MAX_MOVE_PX = 12;
export const TAP_MAX_DURATION_MS = 450;

export type ScreenGestureOutcome =
  | 'toggle-chrome'
  | 'swipe-next'
  | 'swipe-prev'
  | 'none';

export interface ScreenGestureInput {
  dx: number;
  dy: number;
  maxMovePx: number;
  durationMs: number;
  startedOnInteractive: boolean;
  startedOnSwipeBlocker: boolean;
}

/**
 * Returns the next or previous dashboard tab with circular wrap-around.
 */
export function getAdjacentNavTab(
  current: NavTabId,
  direction: 'next' | 'prev',
): NavTabId {
  const index = NAV_TAB_ORDER.indexOf(current);
  const safeIndex = index >= 0 ? index : 0;
  const step = direction === 'next' ? 1 : -1;
  const wrappedIndex =
    (safeIndex + step + NAV_TAB_ORDER.length) % NAV_TAB_ORDER.length;
  return NAV_TAB_ORDER[wrappedIndex];
}

/**
 * Classifies a completed single-pointer gesture on the main viewport into
 * horizontal tab swipe, single-tap chrome toggle, or ignored/scroll gesture.
 */
export function classifyScreenGesture(
  input: ScreenGestureInput,
): ScreenGestureOutcome {
  const absX = Math.abs(input.dx);
  const absY = Math.abs(input.dy);

  if (
    !input.startedOnSwipeBlocker &&
    input.durationMs <= SWIPE_MAX_DURATION_MS &&
    absX >= SWIPE_MIN_DISTANCE_PX &&
    absX > absY * SWIPE_DOMINANCE_RATIO
  ) {
    return input.dx < 0 ? 'swipe-next' : 'swipe-prev';
  }

  if (
    !input.startedOnInteractive &&
    input.maxMovePx <= TAP_MAX_MOVE_PX &&
    input.durationMs <= TAP_MAX_DURATION_MS
  ) {
    return 'toggle-chrome';
  }

  return 'none';
}

const INTERACTIVE_TAP_SELECTOR = [
  'button',
  'a[href]',
  'input',
  'select',
  'textarea',
  'label',
  '[role="button"]',
  '[role="switch"]',
  '[role="slider"]',
  '[role="tab"]',
  '[contenteditable="true"]',
  '[data-no-immersive-toggle]',
].join(', ');

const SWIPE_BLOCKER_SELECTOR = [
  'input',
  'select',
  'textarea',
  '[role="slider"]',
  '[contenteditable="true"]',
  '[data-no-swipe]',
].join(', ');

function asElement(target: EventTarget | null): Element | null {
  if (typeof Element === 'undefined' || !target) return null;
  if (target instanceof Element) return target;
  if (typeof Node !== 'undefined' && target instanceof Node) {
    return target.parentElement;
  }
  return null;
}

export function isInteractiveTapTarget(target: EventTarget | null): boolean {
  const el = asElement(target);
  return el !== null && el.closest(INTERACTIVE_TAP_SELECTOR) !== null;
}

export function isSwipeBlockedTarget(
  target: EventTarget | null,
  boundary: Element | null,
): boolean {
  const el = asElement(target);
  if (!el) return false;
  if (el.closest(SWIPE_BLOCKER_SELECTOR) !== null) {
    return true;
  }

  let cur: Element | null = el;
  while (cur && cur !== boundary) {
    if (cur instanceof HTMLElement && cur.scrollWidth > cur.clientWidth + 4) {
      const overflowX = window.getComputedStyle(cur).overflowX;
      if (overflowX === 'auto' || overflowX === 'scroll') {
        return true;
      }
    }
    cur = cur.parentElement;
  }
  return false;
}
