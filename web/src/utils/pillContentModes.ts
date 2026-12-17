import type { FloatingPillContentMode } from '../types/dashboard';

export const FLOATING_PILL_CONTENT_MODE_ORDER: readonly FloatingPillContentMode[] = [
  'hours',
  'temps',
  'mix',
];

export const FLOATING_PILL_CONTENT_MODE_LABELS: Record<FloatingPillContentMode, string> = {
  hours: 'Моточасы',
  temps: 'ОЖ + АКПП',
  mix: 'Микс',
};
