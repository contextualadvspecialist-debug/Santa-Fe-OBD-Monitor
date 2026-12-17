import type { AccentTheme, StatusLevel } from '../types/dashboard';
import { getAtfStatus, getCoolantStatus, getThermalScaleSpec } from './telemetry';

export const DUAL_DIAL_START_DEG = 135;
export const DUAL_DIAL_SWEEP_DEG = 270;
export const DUAL_DIAL_END_DEG = DUAL_DIAL_START_DEG + DUAL_DIAL_SWEEP_DEG; // 405

/** Native 60 Hz VSync cadence (0 = no artificial timer gate that could beat against 16.67 ms VSync). */
export const DIAL_FRAME_INTERVAL_MS = 0;
/** Continuous sub-pixel angle output (0 = no coarse stepping; formatting uses 0.01° precision). */
export const DIAL_ANGLE_STEP_DEG = 0;

/** Idle deadband thresholds applied ONLY once a spring has settled (absorbs ECU idle jitter). */
export const RPM_IDLE_DEADBAND_RATIO = 16 / 8000;
export const SPEED_IDLE_DEADBAND_RATIO = 0.5 / 240;
export const LOAD_IDLE_DEADBAND_PCT = 0.6;

export const WELCOME_CEREMONY_DURATION_MS = 1850;

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface SpringState {
  value: number;
  velocity: number;
}

export interface SpringConfig {
  stiffness: number;
  damping: number;
  precision?: number;
}

export const NEEDLE_SPRING_CONFIG: SpringConfig = {
  stiffness: 220,
  damping: 28,
  precision: 0.0012,
};

export const BAR_SPRING_CONFIG: SpringConfig = {
  stiffness: 185,
  damping: 25.5,
  precision: 0.08,
};

export function createSpringState(initialValue: number): SpringState {
  return { value: initialValue, velocity: 0 };
}

/**
 * Second-order critically/near-critically damped spring integrator with sub-stepping.
 * Smooths low-frequency CAN / OBD-II updates (~1-5 Hz) into silky 60 FPS servo motion
 * while advancing at true wall-clock speed even if frame rate dips.
 */
export function stepSpring(
  state: SpringState,
  target: number,
  dtSec: number,
  config: SpringConfig = NEEDLE_SPRING_CONFIG,
): { next: SpringState; settled: boolean } {
  const totalDt = Math.max(0.001, Math.min(0.12, dtSec));
  const subSteps = Math.max(1, Math.min(8, Math.ceil(totalDt / 0.016)));
  const dt = totalDt / subSteps;
  const precision = config.precision ?? 0.0005;

  let value = state.value;
  let velocity = state.velocity;

  for (let i = 0; i < subSteps; i++) {
    const displacement = value - target;
    const accel = -config.stiffness * displacement - config.damping * velocity;
    velocity += accel * dt;
    value += velocity * dt;
  }

  if (
    Math.abs(value - target) < precision &&
    Math.abs(velocity) < precision * 8
  ) {
    return {
      next: { value: target, velocity: 0 },
      settled: true,
    };
  }

  return {
    next: { value, velocity },
    settled: false,
  };
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function quantizeDialAngle(
  angleDeg: number,
  stepDeg = DIAL_ANGLE_STEP_DEG,
): number {
  if (!Number.isFinite(angleDeg) || stepDeg <= 0) return angleDeg;
  return Math.round(angleDeg / stepDeg) * stepDeg;
}

export function shouldRenderDialFrame(
  nowMs: number,
  lastRenderAtMs: number | null,
  minIntervalMs = DIAL_FRAME_INTERVAL_MS,
): boolean {
  if (minIntervalMs <= 0 || lastRenderAtMs === null) return true;
  return nowMs - lastRenderAtMs >= minIntervalMs;
}

/**
 * Suppresses micro-jitter (e.g. ±5..15 RPM G4KE idle wander) ONLY when the spring is already
 * settled at rest so the rAF loop can sleep cleanly. While moving (`!isSettled`) or returning
 * to exact zero, updates pass through immediately with zero lag.
 */
export function applySettledDeadband(
  currentTarget: number,
  incomingTarget: number,
  isSettled: boolean,
  threshold: number,
): number {
  if (!Number.isFinite(incomingTarget)) return currentTarget;
  if (!isSettled || threshold <= 0) return incomingTarget;
  if (incomingTarget === 0 && currentTarget !== 0) return 0;
  if (Math.abs(incomingTarget - currentTarget) < threshold) {
    return currentTarget;
  }
  return incomingTarget;
}

export function computeArcLength(
  radius: number,
  sweepDeg = DUAL_DIAL_SWEEP_DEG,
): number {
  return Number((2 * Math.PI * radius * (Math.abs(sweepDeg) / 360)).toFixed(2));
}

export interface ArcDashSpec {
  visible: boolean;
  dasharray: string;
  dashoffset: string;
}

/**
 * Computes stroke-dasharray / stroke-dashoffset (always non-negative) for rendering
 * an arbitrary [startRatio..endRatio] sub-arc on a static full-sweep SVG path without
 * rewriting the `d` attribute or transforming multiple trail paths.
 */
export function computeArcDash(
  totalLength: number,
  startRatio: number,
  endRatio: number,
): ArcDashSpec {
  const s = clamp01(startRatio);
  const e = clamp01(endRatio);
  const gapLen = totalLength + 20;
  const segLen = (e - s) * totalLength;

  if (!Number.isFinite(totalLength) || totalLength <= 0 || segLen <= 0.5) {
    return {
      visible: false,
      dasharray: `${totalLength.toFixed(2)} ${gapLen.toFixed(2)}`,
      dashoffset: totalLength.toFixed(2),
    };
  }

  const startLen = s * totalLength;
  if (startLen <= 0.05) {
    return {
      visible: true,
      dasharray: `${totalLength.toFixed(2)} ${gapLen.toFixed(2)}`,
      dashoffset: Math.max(0, totalLength * (1 - e)).toFixed(2),
    };
  }

  const period = segLen + gapLen;
  const offset = Math.max(0, period - startLen);
  return {
    visible: true,
    dasharray: `${segLen.toFixed(2)} ${gapLen.toFixed(2)}`,
    dashoffset: offset.toFixed(2),
  };
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function easeOutCubic(t: number): number {
  const c = clamp01(t);
  return 1 - (1 - c) ** 3;
}

export function easeInOutCubic(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 4 * c * c * c : 1 - ((-2 * c + 2) ** 3) / 2;
}

export function lerpRgb(a: RgbColor, b: RgbColor, t: number): RgbColor {
  const c = clamp01(t);
  return {
    r: Math.round(a.r + (b.r - a.r) * c),
    g: Math.round(a.g + (b.g - a.g) * c),
    b: Math.round(a.b + (b.b - a.b) * c),
  };
}

export function rgbToCss(color: RgbColor, alpha?: number): string {
  if (alpha === undefined) {
    return `rgb(${color.r}, ${color.g}, ${color.b})`;
  }
  const a = Number(clamp01(alpha).toFixed(3));
  return `rgba(${color.r}, ${color.g}, ${color.b}, ${a})`;
}

const DARK_ACCENT_RGB: Record<AccentTheme, RgbColor> = {
  cyan: { r: 56, g: 189, b: 248 },
  amber: { r: 245, g: 158, b: 11 },
  emerald: { r: 52, g: 211, b: 153 },
  ice: { r: 96, g: 165, b: 250 },
  titanium: { r: 203, g: 213, b: 225 },
  teal: { r: 45, g: 212, b: 191 },
  amethyst: { r: 167, g: 139, b: 250 },
  copper: { r: 251, g: 146, b: 60 },
};

const LIGHT_ACCENT_RGB: Record<AccentTheme, RgbColor> = {
  cyan: { r: 3, g: 105, b: 161 },
  amber: { r: 180, g: 83, b: 9 },
  emerald: { r: 4, g: 120, b: 87 },
  ice: { r: 29, g: 78, b: 216 },
  titanium: { r: 51, g: 65, b: 85 },
  teal: { r: 13, g: 148, b: 136 },
  amethyst: { r: 124, g: 58, b: 237 },
  copper: { r: 194, g: 65, b: 12 },
};

const SPORT_AMBER_DARK: RgbColor = { r: 245, g: 158, b: 11 };
const SPORT_CRIMSON_DARK: RgbColor = { r: 239, g: 68, b: 68 };
const SPORT_AMBER_LIGHT: RgbColor = { r: 217, g: 119, b: 6 };
const SPORT_CRIMSON_LIGHT: RgbColor = { r: 220, g: 38, b: 38 };
const RUBY_BASE_DARK: RgbColor = { r: 190, g: 24, b: 56 };
const RUBY_BASE_LIGHT: RgbColor = { r: 190, g: 18, b: 60 };
const RUBY_HOT_DARK: RgbColor = { r: 255, g: 56, b: 78 };
const RUBY_HOT_LIGHT: RgbColor = { r: 225, g: 29, b: 72 };

export interface DualDialsAccentPalette {
  accentBase: RgbColor;
  sportAmber: RgbColor;
  sportCrimson: RgbColor;
  rubyBase: RgbColor;
  rubyHot: RgbColor;
}

export function getDualDialsAccentPalette(
  accentTheme: AccentTheme,
  isDark: boolean,
): DualDialsAccentPalette {
  return {
    accentBase: isDark ? DARK_ACCENT_RGB[accentTheme] : LIGHT_ACCENT_RGB[accentTheme],
    sportAmber: isDark ? SPORT_AMBER_DARK : SPORT_AMBER_LIGHT,
    sportCrimson: isDark ? SPORT_CRIMSON_DARK : SPORT_CRIMSON_LIGHT,
    rubyBase: isDark ? RUBY_BASE_DARK : RUBY_BASE_LIGHT,
    rubyHot: isDark ? RUBY_HOT_DARK : RUBY_HOT_LIGHT,
  };
}

export interface DualDialsMood {
  /** 0..1 smooth blend from cool cruise accent to performance amber-red */
  sportBlend: number;
  /** 0..1 ruby redline intensification as RPM approaches 7000–8000 */
  redlineProximity: number;
  /** 0..1 restrained OEM shift-light intensity near cutoff */
  shiftLightIntensity: number;
  /** Whether RPM is in active shift-light pulse territory */
  isShiftPulseActive: boolean;
  /** Primary dynamic accent color (transitions smoothly from cool blue to amber-crimson) */
  accentRgb: RgbColor;
  /** Bright optical core tint for needles & active arc tips */
  coreRgb: RgbColor;
  /** Ambient halo color around bezels */
  ambientRgb: RgbColor;
  /** Deep ruby color for redline band */
  rubyRgb: RgbColor;
}

/**
 * Computes continuous telemetry-driven lighting mood:
 * - RPM > 5500 or Load > 75% smoothly blends ambient & accent from cool ice blue -> amber -> crimson
 * - Approaching 7000-8000 RPM intensifies ruby redline luminance
 * - Near redline cutoff (>= 6500 RPM) activates a restrained OEM shift light
 */
export function computeDualDialsMood(
  rpm: number,
  loadPct: number,
  accentTheme: AccentTheme,
  isDark: boolean,
): DualDialsMood {
  const rpmBlend = smoothstep(5400, 6800, rpm);
  const loadBlend = smoothstep(74, 94, loadPct);
  const sportBlend = Number(Math.max(rpmBlend, loadBlend * 0.86).toFixed(3));

  const redlineProximity = Number(smoothstep(5000, 7400, rpm).toFixed(3));
  const shiftLightIntensity = Number(smoothstep(6350, 7100, rpm).toFixed(3));
  const isShiftPulseActive = rpm >= 6550;

  const palette = getDualDialsAccentPalette(accentTheme, isDark);
  const baseRgb = palette.accentBase;
  const midWarm = palette.sportAmber;
  const hotRed = palette.sportCrimson;

  // Two-stage blend: cool accent -> warm amber -> crimson red
  const accentRgb =
    sportBlend <= 0.55
      ? lerpRgb(baseRgb, midWarm, sportBlend / 0.55)
      : lerpRgb(midWarm, hotRed, (sportBlend - 0.55) / 0.45);

  const whiteCore: RgbColor = isDark
    ? { r: 242, g: 249, b: 255 }
    : { r: 255, g: 255, b: 255 };
  const coreRgb = lerpRgb(accentRgb, whiteCore, isDark ? 0.62 : 0.45);

  const ambientRgb =
    redlineProximity > 0.72
      ? lerpRgb(accentRgb, hotRed, (redlineProximity - 0.72) / 0.28)
      : accentRgb;

  const rubyRgb = lerpRgb(palette.rubyBase, palette.rubyHot, redlineProximity);

  return {
    sportBlend,
    redlineProximity,
    shiftLightIntensity,
    isShiftPulseActive,
    accentRgb,
    coreRgb,
    ambientRgb,
    rubyRgb,
  };
}

/**
 * Gaussian proximity falloff (0..1) between a dial scale index angle and the live needle angle.
 * Powers localized optical illumination on digits & ticks as the needle passes them.
 */
export function computeScaleProximity(
  itemAngleDeg: number,
  needleAngleDeg: number,
  sigmaDeg = 18,
): number {
  const diff = Math.abs(itemAngleDeg - needleAngleDeg);
  if (diff > sigmaDeg * 3.2) return 0;
  const val = Math.exp(-(diff * diff) / (2 * sigmaDeg * sigmaDeg));
  return Number(val.toFixed(3));
}

export interface TrailArcSegment {
  index: number;
  startDeg: number;
  endDeg: number;
  opacity: number;
  widthFactor: number;
}

/**
 * Generates curved trailing sweep segments behind the needle angle so the LED comet trail
 * follows true polar curvature with exponential tail falloff.
 */
export function buildTrailArcSegments(
  needleAngleDeg: number,
  minAngleDeg = DUAL_DIAL_START_DEG,
  trailSpanDeg = 46,
  segments = 10,
): TrailArcSegment[] {
  const available = needleAngleDeg - minAngleDeg;
  if (available <= 0.6 || segments <= 0) return [];

  const actualSpan = Math.min(trailSpanDeg, available);
  const step = actualSpan / segments;
  const result: TrailArcSegment[] = [];

  for (let i = 0; i < segments; i++) {
    // i = 0 is tail (oldest/dimmest), i = segments - 1 is head (right behind needle)
    const startDeg = needleAngleDeg - actualSpan + i * step;
    const endDeg = startDeg + step + 0.35; // slight overlap avoids hairline seams
    const t = (i + 1) / segments;
    const opacity = Number((t * t * 0.92).toFixed(3));
    const widthFactor = Number((0.42 + t * 0.58).toFixed(3));

    result.push({
      index: i,
      startDeg: Number(startDeg.toFixed(2)),
      endDeg: Number(Math.min(needleAngleDeg, endDeg).toFixed(2)),
      opacity,
      widthFactor,
    });
  }

  return result;
}

export const THERMAL_SPRING_CONFIG: SpringConfig = {
  stiffness: 110,
  damping: 20,
  precision: 0.02,
};

export interface ThermalGaugeRangeSpec {
  minC: number;
  maxC: number;
  coldEndC: number;
  warnStartC: number;
  critStartC: number;
  majorMarksC: [number, number, number];
  minorStepC: number;
}

/**
 * Derives Dual Dials thermal arc bounds & thresholds directly from the app's unified
 * `getThermalScaleSpec` + user Settings (`coolantWarnC` / `atfWarnC`), using realistic
 * OEM ceilings (ОЖ: 0..115°C, АКПП: 0..110°C at defaults; auto-expanding cleanly if
 * the driver raises the warning threshold in Settings).
 */
export function getDualThermalRangeSpec(
  kind: 'coolant' | 'atf',
  warnC?: number,
): ThermalGaugeRangeSpec {
  const effectiveWarnC = warnC ?? (kind === 'coolant' ? 103 : 96);
  const base = getThermalScaleSpec(kind, effectiveWarnC);
  const defaultMaxC = kind === 'coolant' ? 115 : 110;
  const maxC = Math.max(defaultMaxC, Math.ceil((base.critStartC + 5) / 5) * 5);
  const midMarkC = kind === 'coolant' ? 90 : 80;

  return {
    minC: base.minC,
    maxC,
    coldEndC: base.coldEndC,
    warnStartC: base.warnStartC,
    critStartC: base.critStartC,
    majorMarksC: [base.minC, midMarkC, maxC],
    minorStepC: 10,
  };
}

export interface ThermalVisualResult {
  color: string;
  coreColor: string;
  glowColor: string;
  rubyColor: string;
  rgb: RgbColor;
  level: StatusLevel;
  /** 0..1 proximity/intensity of overheat ruby flare on upper zone & icon */
  overheatIntensity: number;
  isCritical: boolean;
}

/**
 * Computes OEM thermodynamic visual state directly bound to the app's unified
 * `getCoolantStatus` / `getAtfStatus` logic and `settings.coolantWarnC` / `atfWarnC`:
 * - ОЖ (coolant): <75°C icy blue, 75..(warnC-1)°C calm cyan-teal, warnC..(warnC+4)°C amber, >=warnC+5°C ruby
 * - АКПП (atf):   <45°C icy blue, 45..(warnC-1)°C calm emerald-teal, warnC..(warnC+8)°C amber, >=warnC+9°C ruby
 */
export function computeThermalVisual(
  kind: 'coolant' | 'atf',
  tempC: number,
  warnC: number,
  isDark: boolean,
): ThermalVisualResult {
  const spec = getDualThermalRangeSpec(kind, warnC);
  const status =
    kind === 'coolant'
      ? getCoolantStatus(tempC, warnC)
      : getAtfStatus(tempC, warnC);

  const coldRgb: RgbColor = isDark ? { r: 56, g: 189, b: 248 } : { r: 2, g: 132, b: 199 };
  const normalRgb: RgbColor =
    kind === 'coolant'
      ? isDark
        ? { r: 45, g: 212, b: 204 } // calm cyan-turquoise operating coolant
        : { r: 13, g: 148, b: 136 }
      : isDark
        ? { r: 46, g: 214, b: 158 } // calm emerald-turquoise operating ATF
        : { r: 5, g: 150, b: 105 };
  const warnRgb: RgbColor = isDark ? { r: 245, g: 158, b: 11 } : { r: 217, g: 119, b: 6 };
  const critRgb: RgbColor = isDark ? { r: 244, g: 63, b: 94 } : { r: 225, g: 29, b: 72 };
  const rubyBase: RgbColor = isDark ? { r: 225, g: 29, b: 72 } : { r: 190, g: 18, b: 60 };
  const rubyHot: RgbColor = isDark ? { r: 255, g: 64, b: 96 } : { r: 225, g: 29, b: 72 };

  const level = status.level;
  let rgb: RgbColor;

  if (level === 'cold') {
    const warmupBlend = smoothstep(spec.coldEndC - 8, spec.coldEndC, tempC);
    rgb = lerpRgb(coldRgb, normalRgb, warmupBlend * 0.22);
  } else if (level === 'normal') {
    const entryBlend = smoothstep(spec.coldEndC, spec.coldEndC + 6, tempC);
    const exitBlend = smoothstep(spec.warnStartC - 4, spec.warnStartC, tempC);
    const entered = lerpRgb(coldRgb, normalRgb, 0.72 + entryBlend * 0.28);
    rgb = lerpRgb(entered, warnRgb, exitBlend * 0.22);
  } else if (level === 'warning') {
    const t = smoothstep(spec.warnStartC, spec.critStartC, tempC);
    rgb = lerpRgb(warnRgb, critRgb, t * 0.52);
  } else {
    rgb = critRgb;
  }

  const overheatIntensity = Number(
    smoothstep(spec.warnStartC - 4, spec.critStartC + 2, tempC).toFixed(3),
  );
  const isCritical = level === 'critical';
  const whiteCore: RgbColor = isDark
    ? { r: 242, g: 248, b: 255 }
    : { r: 255, g: 255, b: 255 };
  const coreRgb = lerpRgb(rgb, whiteCore, isDark ? 0.65 : 0.45);
  const rubyRgb = lerpRgb(rubyBase, rubyHot, overheatIntensity);

  return {
    color: rgbToCss(rgb),
    coreColor: rgbToCss(coreRgb),
    glowColor: rgbToCss(rgb, isDark ? 0.46 : 0.22),
    rubyColor: rgbToCss(rubyRgb),
    rgb,
    level,
    overheatIntensity,
    isCritical,
  };
}

export interface ThermalLightguideSegment {
  index: number;
  startDeg: number;
  endDeg: number;
  midDeg: number;
  /** 0..1 fill proportion for this micro-segment */
  fill: number;
  /** True if segment is in the upper overheat red zone */
  isRedZone: boolean;
  /** Head-to-tail luminous attenuation (brightest at leading tip, tapering gently toward start) */
  headFade: number;
}

export interface ThermalTickMark {
  tempC: number;
  deg: number;
  isMajor: boolean;
  isRedZone: boolean;
  label?: string;
}

export interface ThermalArcLayout {
  spec: ThermalGaugeRangeSpec;
  ratio: number;
  tipAngleDeg: number;
  segments: ThermalLightguideSegment[];
  ticks: ThermalTickMark[];
}

/**
 * Builds discrete recessed LED micro-segments + precision calibration ticks along a
 * concentric curved channel (from bottom C upward to top H overheat zone), bound to
 * the app's unified `getThermalScaleSpec` + user `warnC` thresholds.
 */
export function buildThermalArcLayout(
  kind: 'coolant' | 'atf',
  tempC: number,
  warnC: number,
  startDeg: number,
  endDeg: number,
  segmentCount = 20,
  gapDeg = 0.85,
): ThermalArcLayout {
  const spec = getDualThermalRangeSpec(kind, warnC);
  const ratio = clamp01((tempC - spec.minC) / (spec.maxC - spec.minC));
  const totalSweep = endDeg - startDeg;
  const dir = totalSweep >= 0 ? 1 : -1;
  const absSweep = Math.abs(totalSweep);
  const tipAngleDeg = Number((startDeg + totalSweep * ratio).toFixed(2));

  const slotDeg = absSweep / segmentCount;
  const halfGap = gapDeg / 2;

  const segments: ThermalLightguideSegment[] = [];
  for (let i = 0; i < segmentCount; i++) {
    const segStartRatio = i / segmentCount;
    const segEndRatio = (i + 1) / segmentCount;
    const segMidRatio = (segStartRatio + segEndRatio) / 2;
    const segEndTemp = spec.minC + segEndRatio * (spec.maxC - spec.minC);
    const isRedZone = segEndTemp >= spec.critStartC || i >= segmentCount - 2;

    const rawA = startDeg + dir * (i * slotDeg + halfGap);
    const rawB = startDeg + dir * ((i + 1) * slotDeg - halfGap);
    const midDeg = Number(((rawA + rawB) / 2).toFixed(2));

    let fill = 0;
    if (ratio >= segEndRatio) {
      fill = 1;
    } else if (ratio > segStartRatio) {
      fill = clamp01((ratio - segStartRatio) / (segEndRatio - segStartRatio));
    }

    // Soft gradient attenuation from the leading tip (1.0) back toward start (0.34)
    const distFromTip = Math.max(0, ratio - segMidRatio);
    const headFade =
      fill <= 0
        ? 0
        : Number(Math.max(0.34, 1 - (distFromTip / Math.max(0.18, ratio)) * 0.62).toFixed(3));

    segments.push({
      index: i,
      startDeg: Number(rawA.toFixed(2)),
      endDeg: Number(rawB.toFixed(2)),
      midDeg,
      fill: Number(fill.toFixed(3)),
      isRedZone,
      headFade,
    });
  }

  const tickValues: number[] = [];
  for (let t = spec.minC; t <= spec.maxC; t += spec.minorStepC) {
    tickValues.push(t);
  }
  if (tickValues[tickValues.length - 1] !== spec.maxC) {
    tickValues.push(spec.maxC);
  }

  const ticks: ThermalTickMark[] = tickValues.map((t) => {
    const r = clamp01((t - spec.minC) / (spec.maxC - spec.minC));
    const deg = Number((startDeg + totalSweep * r).toFixed(2));
    const isMajor = spec.majorMarksC.includes(t);
    return {
      tempC: t,
      deg,
      isMajor,
      isRedZone: t >= spec.critStartC,
      label: isMajor ? String(t) : undefined,
    };
  });

  return {
    spec,
    ratio: Number(ratio.toFixed(4)),
    tipAngleDeg,
    segments,
    ticks,
  };
}

export interface WelcomeCeremonyState {
  /** 0..1 bezel & dial backlight wake-up */
  bezelWake: number;
  /** 0..1 tick & scale indices wake-up */
  scaleWake: number;
  /** 0..1 central telemetry column reveal */
  centerReveal: number;
  /** 0..1 outer thermal bars reveal */
  thermalReveal: number;
  /** If non-null, overrides normalized needle ratio (0..1) during synchronized sweep */
  sweepOverrideRatio: number | null;
  /** 0..1 blend weight from sweep override back to live telemetry */
  liveBlend: number;
  /** True once ceremony has finished completely */
  isComplete: boolean;
}

/**
 * Deterministic Welcome Ceremony timeline (OEM ignition wake-up):
 * 0..480ms   -> Sequential backlight wake-up of bezels & scales
 * 220..820ms -> Synchronous dual-needle sweep up to 100%
 * 820..1480ms -> Smooth return sweep gliding into live telemetry
 * 680..1580ms -> Staggered reveal of central block & outer thermal arcs
 */
export function evaluateWelcomeCeremony(
  elapsedMs: number,
  skipCeremony = false,
): WelcomeCeremonyState {
  if (skipCeremony || elapsedMs >= WELCOME_CEREMONY_DURATION_MS) {
    return {
      bezelWake: 1,
      scaleWake: 1,
      centerReveal: 1,
      thermalReveal: 1,
      sweepOverrideRatio: null,
      liveBlend: 1,
      isComplete: true,
    };
  }

  const t = Math.max(0, elapsedMs);
  const bezelWake = Number(easeOutCubic(t / 460).toFixed(3));
  const scaleWake = Number(easeOutCubic((t - 120) / 520).toFixed(3));
  const centerReveal = Number(easeOutCubic((t - 680) / 760).toFixed(3));
  const thermalReveal = Number(easeOutCubic((t - 540) / 680).toFixed(3));

  let sweepOverrideRatio: number | null = 0;
  let liveBlend = 0;

  if (t < 220) {
    sweepOverrideRatio = 0;
    liveBlend = 0;
  } else if (t < 820) {
    // Sweep cleanly up to full scale
    sweepOverrideRatio = Number(easeInOutCubic((t - 220) / 600).toFixed(4));
    liveBlend = 0;
  } else if (t < 1520) {
    // Return sweep down toward 0 while blending into live value
    const downProgress = easeInOutCubic((t - 820) / 700);
    sweepOverrideRatio = Number((1 - downProgress).toFixed(4));
    liveBlend = Number(smoothstep(1060, 1520, t).toFixed(4));
  } else {
    sweepOverrideRatio = null;
    liveBlend = 1;
  }

  return {
    bezelWake,
    scaleWake,
    centerReveal,
    thermalReveal,
    sweepOverrideRatio,
    liveBlend,
    isComplete: false,
  };
}
