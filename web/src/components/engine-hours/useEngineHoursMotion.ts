import { useEffect, useRef, useState } from 'react';
import type { StatusLevel, ThemeMode } from '../../types/dashboard';
import {
  createSpringState,
  stepSpring,
  type SpringConfig,
} from '../../utils/dualDialsPhysics';
import { resolveThemeMode } from '../../utils/telemetry';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Resolves dark/light mode locally from settings.themeMode without modifying parent props.
 */
export function useResolvedIsDark(themeMode: ThemeMode): boolean {
  const [sysDark, setSysDark] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSysDark(e.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);

  return resolveThemeMode(themeMode, sysDark) === 'dark';
}

export const DIAL_SPRING_CONFIG: SpringConfig = {
  stiffness: 170,
  damping: 22,
  precision: 0.0005,
};

export const RADIAL_SPRING_CONFIG: SpringConfig = {
  stiffness: 150,
  damping: 21,
  precision: 0.001,
};

/**
 * Critically/under-damped spring number hook for 60 FPS GPU-friendly needle, slider & radial arcs.
 * Stops its rAF loop automatically once settled.
 */
export function useSpringNumber(
  target: number,
  config: SpringConfig = DIAL_SPRING_CONFIG,
  initialStartValue?: number,
): number {
  const reduced = prefersReducedMotion();
  const startVal = reduced ? target : (initialStartValue ?? target);
  const springRef = useRef(createSpringState(startVal));
  const targetRef = useRef(target);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
  const lastPublishRef = useRef(0);
  const [display, setDisplay] = useState<number>(startVal);

  targetRef.current = target;

  useEffect(() => {
    if (prefersReducedMotion()) {
      springRef.current = createSpringState(target);
      setDisplay(target);
      return;
    }

    const tick = (ts: number) => {
      if (lastTsRef.current === null) {
        lastTsRef.current = ts;
      }
      const dtSec = Math.max(0.004, Math.min(0.06, (ts - lastTsRef.current) / 1000));
      lastTsRef.current = ts;

      const { next, settled } = stepSpring(
        springRef.current,
        targetRef.current,
        dtSec,
        config,
      );
      springRef.current = next;
      if (settled || ts - lastPublishRef.current >= 32) {
        lastPublishRef.current = ts;
        setDisplay(next.value);
      }

      if (settled) {
        rafRef.current = null;
        lastTsRef.current = null;
      } else {
        rafRef.current = window.requestAnimationFrame(tick);
      }
    };

    if (rafRef.current === null) {
      lastTsRef.current = null;
      rafRef.current = window.requestAnimationFrame(tick);
    }

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [target, config]);

  return display;
}

export interface TimelineMilestone {
  hours: number;
  ratio: number;
  topLabel: string;
  bottomLabel?: string;
}

/**
 * Builds dynamically recalculated dial & timeline milestones for a custom limit in hours.
 * Preserves exact 250 h reference labels:
 * 0 ч (Старт), 50, 100, 150 ч (Проверка), 200 ч (Внимание), 250 ч (Лимит замены).
 */
export function buildLimitMilestones(limitHours: number): TimelineMilestone[] {
  type MilestoneRole = 'start' | 'regular' | 'check' | 'attention' | 'limit';

  const checkHours = limitHours - 100;
  const attentionHours = limitHours - 50;
  const specialHours = [checkHours, attentionHours, limitHours].filter(
    (hours) => hours > 0 && hours < limitHours,
  );
  specialHours.push(limitHours);

  const roleByHours = new Map<number, MilestoneRole>();
  roleByHours.set(0, 'start');
  if (checkHours > 0) roleByHours.set(checkHours, 'check');
  if (attentionHours > 0) roleByHours.set(attentionHours, 'attention');
  roleByHours.set(limitHours, 'limit');

  const minGapFromSpecial = Math.max(20, limitHours * 0.07);
  for (let hours = 50; hours < limitHours; hours += 50) {
    if (roleByHours.has(hours)) continue;
    const nearSpecial = specialHours.some(
      (special) => Math.abs(special - hours) <= minGapFromSpecial,
    );
    if (!nearSpecial) roleByHours.set(hours, 'regular');
  }

  const sorted = Array.from(roleByHours.entries()).sort((a, b) => a[0] - b[0]);
  const visibleBottomRatios = [0, 1];
  const bottomLabelVisible = sorted.map(([hours]) => {
    const role = roleByHours.get(hours);
    if (role === 'start' || role === 'limit') return true;
    if (role !== 'check' && role !== 'attention') return false;
    const ratio = hours / limitHours;
    // Below 0.19 the right-aligned 'Лимит замены' collides with the previous caption.
    const fits = visibleBottomRatios.every(
      (visibleRatio) => Math.abs(ratio - visibleRatio) >= 0.19,
    );
    if (fits) visibleBottomRatios.push(ratio);
    return fits;
  });

  return sorted.map(([hours], index) => {
    const role = roleByHours.get(hours) ?? 'regular';
    const ratio = hours / limitHours;
    let topLabel = String(hours);
    let bottomLabel: string | undefined;

    if (role === 'start') {
      topLabel = '0 ч';
      bottomLabel = 'Старт';
    } else if (role === 'limit') {
      topLabel = `${limitHours} ч`;
      bottomLabel = 'Лимит замены';
    } else if (role === 'check') {
      topLabel = `${hours} ч`;
      if (bottomLabelVisible[index]) bottomLabel = 'Проверка';
    } else if (role === 'attention') {
      topLabel = `${hours} ч`;
      if (bottomLabelVisible[index]) bottomLabel = 'Внимание';
    }

    return { hours, ratio, topLabel, bottomLabel };
  });
}

/**
 * Polar helper for SVG arc coordinates (0 deg = 3 o'clock, 180 deg = 9 o'clock, -90 deg = 12 o'clock).
 */
export function polarPoint(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

/**
 * SVG path for a clockwise arc from startDeg to endDeg (in standard SVG angle space where
 * 180° is left, 270° is top, 360° is right).
 */
export function describeArcPath(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
): string {
  const sweep = endDeg - startDeg;
  if (Math.abs(sweep) < 0.05) return '';
  const start = polarPoint(cx, cy, r, startDeg);
  const end = polarPoint(cx, cy, r, endDeg);
  const largeArc = Math.abs(sweep) > 180 ? 1 : 0;
  const sweepFlag = sweep >= 0 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${largeArc} ${sweepFlag} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export interface OilTonePalette {
  primary: string;
  secondaryPct: string;
  glow: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
}

export function getOilTonePalette(
  level: StatusLevel,
  isDark: boolean,
): OilTonePalette {
  if (level === 'critical') {
    return isDark
      ? {
          primary: '#fb7185',
          secondaryPct: '#f87171',
          glow: 'rgba(244, 63, 94, 0.5)',
          badgeBg: 'rgba(69, 17, 29, 0.85)',
          badgeBorder: 'rgba(244, 63, 94, 0.52)',
          badgeText: '#fda4af',
        }
      : {
          primary: '#dc2626',
          secondaryPct: '#b91c1c',
          glow: 'rgba(220, 38, 38, 0.24)',
          badgeBg: '#fee2e2',
          badgeBorder: 'rgba(220, 38, 38, 0.42)',
          badgeText: '#991b1b',
        };
  }
  if (level === 'warning') {
    return isDark
      ? {
          primary: '#fbbf24',
          secondaryPct: '#f59e0b',
          glow: 'rgba(245, 158, 11, 0.48)',
          badgeBg: 'rgba(54, 38, 12, 0.86)',
          badgeBorder: 'rgba(245, 158, 11, 0.5)',
          badgeText: '#fcd34d',
        }
      : {
          primary: '#c76700',
          secondaryPct: '#b45309',
          glow: 'rgba(217, 119, 6, 0.24)',
          badgeBg: '#fef3c7',
          badgeBorder: 'rgba(217, 119, 6, 0.48)',
          badgeText: '#92400e',
        };
  }
  return isDark
    ? {
        primary: '#34d399',
        secondaryPct: '#4db8ff',
        glow: 'rgba(52, 211, 153, 0.52)',
        badgeBg: 'rgba(13, 46, 36, 0.86)',
        badgeBorder: 'rgba(52, 211, 153, 0.44)',
        badgeText: '#5eead4',
      }
    : {
        primary: '#047857',
        secondaryPct: '#0369a1',
        glow: 'rgba(4, 120, 87, 0.24)',
        badgeBg: '#d1fae5',
        badgeBorder: 'rgba(4, 120, 87, 0.36)',
        badgeText: '#065f46',
      };
}
