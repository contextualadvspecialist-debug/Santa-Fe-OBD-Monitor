import { useEffect, useRef, useState } from 'react';
import type { TelemetryData, ThemeMode } from '../../types/dashboard';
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
 * Resolves dark/light mode locally from settings.themeMode without changing parent props.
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

/**
 * Critically damped spring hook for silky 60 FPS needle & cursor motion.
 * Automatically cancels its requestAnimationFrame loop when settled to save CPU.
 */
export function useSpringNumber(
  target: number,
  config: SpringConfig,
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

const SLIP_HISTORY_LIMIT = 36;
const SLIP_SAMPLE_INTERVAL_MS = Math.round(60_000 / SLIP_HISTORY_LIMIT); // ~1.67 s * 36 = 60 s
const ATF_HISTORY_LIMIT = 45;
const ATF_SAMPLE_INTERVAL_MS = 20_000; // 20 s * 45 = 15 min

export interface TransmissionLocalHistory {
  slipPoints: number[];
  atfPoints: number[];
  atfMinC: number | null;
  atfMaxC: number | null;
}

const EMPTY_HISTORY: TransmissionLocalHistory = {
  slipPoints: [],
  atfPoints: [],
  atfMinC: null,
  atfMaxC: null,
};

/**
 * Local UI telemetry buffer with honest wall-clock time axes:
 * - 60 s GDT slip trace (36 points, 1 point every ~1.67 s)
 * - 15 min ATF trend (45 points, 1 point every 20 s)
 * - Session Min/Max ATF initialized strictly from the first real live ATF reading (never poisoned with 0 °C).
 */
export function useTransmissionHistory(
  telemetry: TelemetryData,
  hasAtfData = true,
  hasTccData = true,
): TransmissionLocalHistory {
  const [history, setHistory] = useState<TransmissionLocalHistory>(() => {
    const initialAtf =
      hasAtfData && Number.isFinite(telemetry.atfTempC)
        ? Number(telemetry.atfTempC.toFixed(1))
        : null;
    const initialSlip =
      hasTccData && Number.isFinite(telemetry.tccSlipRpm)
        ? Math.max(0, Math.round(telemetry.tccSlipRpm))
        : null;

    return {
      slipPoints: initialSlip !== null ? [initialSlip, initialSlip] : [],
      atfPoints: initialAtf !== null ? [initialAtf, initialAtf] : [],
      atfMinC: initialAtf !== null ? Math.round(initialAtf) : null,
      atfMaxC: initialAtf !== null ? Math.round(initialAtf) : null,
    };
  });

  const latestAtfRef = useRef<number | null>(
    hasAtfData && Number.isFinite(telemetry.atfTempC)
      ? Number(telemetry.atfTempC.toFixed(1))
      : null,
  );
  const latestSlipRef = useRef<number | null>(
    hasTccData && Number.isFinite(telemetry.tccSlipRpm)
      ? Math.max(0, Math.round(telemetry.tccSlipRpm))
      : null,
  );
  const lastAtfAppendAtRef = useRef<number>(
    latestAtfRef.current !== null ? Date.now() : 0,
  );
  const lastSlipAppendAtRef = useRef<number>(
    latestSlipRef.current !== null ? Date.now() : 0,
  );

  // Sync live ATF reading into current tip & session Min/Max without advancing the 15-min axis prematurely
  useEffect(() => {
    if (!hasAtfData || !Number.isFinite(telemetry.atfTempC)) {
      latestAtfRef.current = null;
      lastAtfAppendAtRef.current = 0;
      setHistory((prev) =>
        prev.atfPoints.length === 0 &&
        prev.atfMinC === null &&
        prev.atfMaxC === null
          ? prev
          : {
              ...prev,
              atfPoints: [],
              atfMinC: null,
              atfMaxC: null,
            },
      );
      return;
    }

    const atfVal = Number(telemetry.atfTempC.toFixed(1));
    const atfRounded = Math.round(atfVal);
    latestAtfRef.current = atfVal;
    const now = Date.now();

    setHistory((prev) => {
      if (prev.atfPoints.length === 0) {
        lastAtfAppendAtRef.current = now;
        return {
          ...prev,
          atfPoints: [atfVal, atfVal],
          atfMinC: atfRounded,
          atfMaxC: atfRounded,
        };
      }

      const nextMin =
        prev.atfMinC === null ? atfRounded : Math.min(prev.atfMinC, atfRounded);
      const nextMax =
        prev.atfMaxC === null ? atfRounded : Math.max(prev.atfMaxC, atfRounded);

      if (now - lastAtfAppendAtRef.current >= ATF_SAMPLE_INTERVAL_MS) {
        lastAtfAppendAtRef.current = now;
        const nextAtf = [...prev.atfPoints, atfVal];
        if (nextAtf.length > ATF_HISTORY_LIMIT) {
          nextAtf.shift();
        }
        return {
          ...prev,
          atfPoints: nextAtf,
          atfMinC: nextMin,
          atfMaxC: nextMax,
        };
      }

      const lastVal = prev.atfPoints[prev.atfPoints.length - 1];
      if (lastVal === atfVal && nextMin === prev.atfMinC && nextMax === prev.atfMaxC) {
        return prev;
      }

      const nextAtf = [...prev.atfPoints];
      nextAtf[nextAtf.length - 1] = atfVal;
      return {
        ...prev,
        atfPoints: nextAtf,
        atfMinC: nextMin,
        atfMaxC: nextMax,
      };
    });
  }, [hasAtfData, telemetry.atfTempC]);

  // Honest 20s wall-clock sampler for the 15-minute ATF trend (45 points * 20s = 15 min)
  useEffect(() => {
    if (!hasAtfData) return;
    const id = window.setInterval(() => {
      const val = latestAtfRef.current;
      if (val === null) return;
      const now = Date.now();
      if (now - lastAtfAppendAtRef.current < ATF_SAMPLE_INTERVAL_MS - 250) {
        return;
      }
      lastAtfAppendAtRef.current = now;
      const rounded = Math.round(val);
      setHistory((prev) => {
        const nextAtf =
          prev.atfPoints.length === 0 ? [val, val] : [...prev.atfPoints, val];
        if (nextAtf.length > ATF_HISTORY_LIMIT) {
          nextAtf.shift();
        }
        return {
          ...prev,
          atfPoints: nextAtf,
          atfMinC:
            prev.atfMinC === null ? rounded : Math.min(prev.atfMinC, rounded),
          atfMaxC:
            prev.atfMaxC === null ? rounded : Math.max(prev.atfMaxC, rounded),
        };
      });
    }, ATF_SAMPLE_INTERVAL_MS);

    return () => window.clearInterval(id);
  }, [hasAtfData]);

  // Sync live TCC slip reading into current tip without advancing the 60s axis prematurely
  useEffect(() => {
    if (!hasTccData || !Number.isFinite(telemetry.tccSlipRpm)) {
      latestSlipRef.current = null;
      lastSlipAppendAtRef.current = 0;
      setHistory((prev) =>
        prev.slipPoints.length === 0
          ? prev
          : {
              ...prev,
              slipPoints: [],
            },
      );
      return;
    }

    const slipVal = Math.max(0, Math.round(telemetry.tccSlipRpm));
    latestSlipRef.current = slipVal;
    const now = Date.now();

    setHistory((prev) => {
      if (prev.slipPoints.length === 0) {
        lastSlipAppendAtRef.current = now;
        return {
          ...prev,
          slipPoints: [slipVal, slipVal],
        };
      }

      if (now - lastSlipAppendAtRef.current >= SLIP_SAMPLE_INTERVAL_MS) {
        lastSlipAppendAtRef.current = now;
        const nextSlip = [...prev.slipPoints, slipVal];
        if (nextSlip.length > SLIP_HISTORY_LIMIT) {
          nextSlip.shift();
        }
        return {
          ...prev,
          slipPoints: nextSlip,
        };
      }

      if (prev.slipPoints[prev.slipPoints.length - 1] === slipVal) {
        return prev;
      }

      const nextSlip = [...prev.slipPoints];
      nextSlip[nextSlip.length - 1] = slipVal;
      return {
        ...prev,
        slipPoints: nextSlip,
      };
    });
  }, [hasTccData, telemetry.tccSlipRpm]);

  // Honest ~1.67s wall-clock sampler for the 60-second GDT slip trace (36 points = 60 s)
  useEffect(() => {
    if (!hasTccData) return;
    const id = window.setInterval(() => {
      const val = latestSlipRef.current;
      if (val === null) return;
      const now = Date.now();
      if (now - lastSlipAppendAtRef.current < SLIP_SAMPLE_INTERVAL_MS - 150) {
        return;
      }
      lastSlipAppendAtRef.current = now;
      setHistory((prev) => {
        const nextSlip =
          prev.slipPoints.length === 0 ? [val, val] : [...prev.slipPoints, val];
        if (nextSlip.length > SLIP_HISTORY_LIMIT) {
          nextSlip.shift();
        }
        return {
          ...prev,
          slipPoints: nextSlip,
        };
      });
    }, SLIP_SAMPLE_INTERVAL_MS);

    return () => window.clearInterval(id);
  }, [hasTccData]);

  if (!hasAtfData && !hasTccData) {
    return EMPTY_HISTORY;
  }

  return history;
}

/**
 * Converts a series of 2D points into a smooth SVG cubic Bezier path (Catmull-Rom style)
 * clamped inside the chart bounds so curves never overshoot the floor or ceiling.
 */
export function buildSmoothSvgPath(
  points: Array<{ x: number; y: number }>,
  minY: number,
  maxY: number,
): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;

  const clampY = (y: number) => Math.max(minY, Math.min(maxY, y));
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = clampY(p1.y + (p2.y - p0.y) / 6);
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = clampY(p2.y - (p3.y - p1.y) / 6);

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }

  return d;
}
