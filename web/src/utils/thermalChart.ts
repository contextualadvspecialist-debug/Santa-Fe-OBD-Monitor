import type { ThermalScaleSpec } from './telemetry';

export type ThermalFluidKind = 'coolant' | 'atf' | 'oil';

export interface ChartPoint {
  x: number;
  y: number;
}

export const TREND_SAMPLE_COUNT = 48;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Deterministic low-amplitude pseudo-noise for realistic OBD-II sensor
 * micro-fluctuations (road grade, airflow, ADC quantization) without
 * repeating mechanical sine-wave patterns.
 */
function sensorJitter(seed: number, index: number): number {
  const raw = Math.sin(index * 12.9898 + seed * 78.233) * 43758.5453;
  const fract = raw - Math.floor(raw);
  return (fract - 0.5) * 2; // [-1, 1]
}

/**
 * Smooth Gaussian-like bump centered at `center` with width `width`.
 */
function thermalEvent(t: number, center: number, width: number): number {
  const z = (t - center) / width;
  return Math.exp(-0.5 * z * z);
}

/**
 * Generates a physically grounded, fluid-specific thermal history trace
 * ending exactly at `tempC` and strictly bounded to `[spec.minC, spec.maxC]`.
 *
 * - Coolant (`coolant`): steeper initial warmup asymptote, subtle thermostat
 *   cracking dip around operating entry, airflow/fan modulation ripples.
 * - ATF (`atf`): higher thermal inertia, stepped torque-converter heat pulses,
 *   distinct phase from coolant so side-by-side gauges never look cloned.
 * - Oil (`oil`): slowest S-curve ramp with smooth load-driven crests.
 */
export function buildRealisticThermalHistory(
  kind: ThermalFluidKind,
  tempC: number,
  spec: ThermalScaleSpec,
  count = TREND_SAMPLE_COUNT,
): number[] {
  const safeCount = Math.max(4, Math.floor(count));
  const clampedEnd = clamp(tempC, spec.minC, spec.maxC);
  const seed = kind === 'coolant' ? 1.37 : kind === 'atf' ? 4.91 : 8.23;

  const isCold = clampedEnd < spec.coldEndC;
  const isHot = clampedEnd >= spec.warnStartC;

  // Choose realistic historical span based on thermal regime & fluid type
  let spanC: number;
  if (isCold) {
    // Active warmup ramp from cold start toward current temperature
    const headroom = clampedEnd - spec.minC;
    spanC =
      kind === 'coolant'
        ? Math.min(headroom * 0.82, 23)
        : kind === 'atf'
          ? Math.min(headroom * 0.78, 19)
          : Math.min(headroom * 0.8, 22);
  } else if (isHot) {
    // Heat-soak / steep climb from operating zone into warning/critical
    spanC = kind === 'coolant' ? 22 : kind === 'atf' ? 24 : 25;
  } else {
    // Normal operating band: either emerging out of warmup or cruising at steady state
    const distFromCold = clampedEnd - spec.coldEndC;
    if (distFromCold < 14) {
      // Recently crossed from cold into normal (e.g. ATF 53°C on highway)
      spanC = kind === 'atf' ? 21 : 18;
    } else {
      // Fully warmed driving cycle (cruise + acceleration + thermostat/fan regulation)
      spanC = kind === 'coolant' ? 15 : kind === 'atf' ? 17 : 19;
    }
  }

  const floorStart = Math.min(clampedEnd, spec.minC + 1.5);
  const startTemp = clamp(clampedEnd - Math.max(4, spanC), floorStart, clampedEnd);
  const totalRise = clampedEnd - startTemp;

  const series: number[] = [];

  for (let i = 0; i < safeCount; i++) {
    const t = i / (safeCount - 1); // 0..1

    // Base thermodynamic ramp curve (distinct per fluid & regime)
    let curveProgress: number;
    if (isHot) {
      // Steady normal cruise early, then accelerating climb under sustained load
      const expo = kind === 'coolant' ? 1.65 : 1.85;
      curveProgress = 0.25 * t + 0.75 * Math.pow(t, expo);
    } else if (isCold) {
      // Classic engine warmup exponential approach with realistic slowdown as delta-T narrows
      const k = kind === 'coolant' ? 2.15 : kind === 'atf' ? 1.55 : 1.35;
      curveProgress = (1 - Math.exp(-k * t)) / (1 - Math.exp(-k));
    } else {
      // S-shaped warmup-to-cruise stabilization with slight thermostat plateau
      const k = kind === 'coolant' ? 2.6 : kind === 'atf' ? 1.9 : 1.7;
      curveProgress = (1 - Math.exp(-k * t)) / (1 - Math.exp(-k));
    }

    let val = startTemp + totalRise * curveProgress;

    // Realistic physical driving events (taper smoothly to 0 at endpoints)
    const envelope = Math.sin(Math.PI * t) * Math.pow(1 - t, 0.35);

    if (kind === 'coolant') {
      // Acceleration load rise -> thermostat opening cooling dip -> fan cycle ripple
      const accelSurge = thermalEvent(t, 0.31, 0.095) * (isHot ? 3.8 : 2.9);
      const thermostatDip = -thermalEvent(t, 0.56, 0.085) * (isCold ? 2.1 : 3.4);
      const cruiseLoad = thermalEvent(t, 0.78, 0.075) * (isHot ? 3.1 : 2.2);
      const coastDip = -thermalEvent(t, 0.17, 0.06) * 1.5;
      val += (accelSurge + thermostatDip + cruiseLoad + coastDip) * envelope;
    } else if (kind === 'atf') {
      // Torque-converter slip warmth during low-gear climbs + lockup cooling plateaus
      const shiftRamp = thermalEvent(t, 0.24, 0.09) * 2.6;
      const lockupCool = -thermalEvent(t, 0.46, 0.08) * 2.2;
      const hillClimb = thermalEvent(t, 0.69, 0.105) * (isHot ? 3.6 : 2.9);
      const lateSettle = -thermalEvent(t, 0.86, 0.05) * 1.25;
      val += (shiftRamp + lockupCool + hillClimb + lateSettle) * envelope;
    } else {
      // Oil thermal inertia: broader, smoother crests under sustained highway RPM
      const highwayCrest = thermalEvent(t, 0.4, 0.125) * 2.6;
      const coastCool = -thermalEvent(t, 0.66, 0.095) * 2.0;
      const highRpmRise = thermalEvent(t, 0.83, 0.075) * 1.9;
      val += (highwayCrest + coastCool + highRpmRise) * envelope;
    }

    // Subtle organic OBD sensor micro-texture (zero on last sample so endpoint is exact)
    const microFade = i === safeCount - 1 ? 0 : Math.min(1, (safeCount - 1 - i) / 4);
    const micro =
      (sensorJitter(seed, i) * 0.62 +
        sensorJitter(seed + 3.1, Math.floor(i / 2)) * 0.55 +
        sensorJitter(seed + 7.4, Math.floor(i / 4)) * 0.45) *
      microFade;
    val += micro;

    if (i === safeCount - 1) {
      val = clampedEnd;
    }

    series.push(Number(clamp(val, spec.minC, spec.maxC).toFixed(2)));
  }

  return series;
}

/**
 * Updates thermal history smoothly when live temperature drifts, or re-seeds
 * a coherent physical trajectory on large scenario jumps.
 */
export function advanceThermalHistory(
  prev: number[],
  nextTempC: number,
  spec: ThermalScaleSpec,
  kind: ThermalFluidKind,
): number[] {
  const clamped = Number(clamp(nextTempC, spec.minC, spec.maxC).toFixed(2));
  if (prev.length < 4) {
    return buildRealisticThermalHistory(kind, clamped, spec);
  }
  const last = prev[prev.length - 1];
  const delta = Math.abs(clamped - last);
  if (delta < 0.05) {
    return prev;
  }
  if (delta > 7) {
    return buildRealisticThermalHistory(kind, clamped, spec, prev.length);
  }
  return [...prev.slice(1), clamped];
}

/**
 * Computes a smooth thermal-inertia moving average line for subtle background
 * reference behind the live OBD sensor trace.
 */
export function computeMovingAverage(values: number[], radius = 3): number[] {
  if (values.length === 0) return [];
  const lastIdx = values.length - 1;
  return values.map((_, idx) => {
    if (idx === lastIdx) return values[lastIdx];
    const start = Math.max(0, idx - radius);
    const end = Math.min(lastIdx, idx + radius);
    let weightedSum = 0;
    let totalWeight = 0;
    for (let j = start; j <= end; j++) {
      const weight = radius + 1 - Math.abs(j - idx);
      weightedSum += values[j] * weight;
      totalWeight += weight;
    }
    return Number((weightedSum / totalWeight).toFixed(2));
  });
}

/**
 * Fritsch–Carlson monotone cubic Hermite spline path builder.
 * Produces smooth, instrumentation-grade SVG curves with zero overshoot
 * or artificial looping between data points.
 */
export function buildMonotoneSplinePath(points: ChartPoint[]): string {
  const n = points.length;
  if (n === 0) return '';
  if (n === 1) return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  if (n === 2) {
    return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)} L ${points[1].x.toFixed(2)} ${points[1].y.toFixed(2)}`;
  }

  const dx: number[] = new Array(n - 1);
  const dy: number[] = new Array(n - 1);
  const slopes: number[] = new Array(n - 1);

  for (let i = 0; i < n - 1; i++) {
    dx[i] = points[i + 1].x - points[i].x;
    dy[i] = points[i + 1].y - points[i].y;
    slopes[i] = dx[i] === 0 ? 0 : dy[i] / dx[i];
  }

  const tangents: number[] = new Array(n);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tangents[i] = (w1 + w2) / (w1 / slopes[i - 1] + w2 / slopes[i]);
    }
  }

  // Enforce monotonicity constraint
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(slopes[i]) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / slopes[i];
      const b = tangents[i + 1] / slopes[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        const scale = 3 / h;
        tangents[i] = scale * a * slopes[i];
        tangents[i + 1] = scale * b * slopes[i];
      }
    }
  }

  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const seg = dx[i] / 3;
    const cp1x = p0.x + seg;
    const cp1y = p0.y + tangents[i] * seg;
    const cp2x = p1.x - seg;
    const cp2y = p1.y - tangents[i + 1] * seg;
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
  }

  return d;
}
