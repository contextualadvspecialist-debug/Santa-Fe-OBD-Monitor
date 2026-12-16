import type {
  DashboardSettings,
  EngineHoursState,
  GearSelector,
  StatusLevel,
  TelemetryData,
} from '../types/dashboard';
import {
  RPM_MAX,
  RPM_REDLINE,
  getAtfStatus,
  getCoolantStatus,
  getOilResourceStats,
  getRpmStatus,
  getThermalPercent,
  getThermalScaleSpec,
  getVoltageStatus,
  type StatusInfo,
} from './telemetry';

export const FULLSCREEN_MAX_SPEED = 240;
export const VOLTAGE_BAR_MIN = 10.5;
export const VOLTAGE_BAR_MAX = 15.5;
export const HISTORY_MAX_POINTS = 24;

export interface GearDisplay {
  primary: string;
  selector: GearSelector;
  gearStep: number;
  isDriveGear: boolean;
}

export function formatGearDisplay(
  selector: GearSelector,
  gear: number,
): GearDisplay {
  const hasValidDriveGear =
    selector === 'D' && Number.isFinite(gear) && Math.round(gear) >= 1;
  const clampedStep = hasValidDriveGear
    ? Math.min(6, Math.round(gear))
    : 0;
  return {
    primary: selector === 'D' ? (hasValidDriveGear ? String(clampedStep) : 'D') : selector,
    selector,
    gearStep: clampedStep,
    isDriveGear: selector === 'D',
  };
}

export interface GearArcSegment {
  step: number;
  startDeg: number;
  endDeg: number;
  midDeg: number;
  arcPath: string;
  labelPos: Point2D;
  tickStart: Point2D;
  tickEnd: Point2D;
  pointerTip: Point2D;
  pointerBase: Point2D;
}

export interface GearSegmentVisualState {
  state: 'active' | 'passed' | 'reverse' | 'idle';
  intensity: number;
}

export const GEAR_DIAL_START_DEG = 150;
export const GEAR_DIAL_SWEEP_DEG = 240;
export const GEAR_DIAL_STEPS = 6;

export function getGearSegmentState(
  step: number,
  selector: GearSelector,
  currentGear: number,
): GearSegmentVisualState {
  if (selector === 'R') {
    return { state: 'reverse', intensity: 0.62 };
  }
  if (selector !== 'D') {
    return { state: 'idle', intensity: 0 };
  }
  if (!Number.isFinite(currentGear) || Math.round(currentGear) < 1) {
    return { state: 'idle', intensity: 0 };
  }
  const clamped = Math.min(GEAR_DIAL_STEPS, Math.round(currentGear));
  if (step === clamped) {
    return { state: 'active', intensity: 1 };
  }
  if (step < clamped) {
    const ramp = clamped > 1 ? 0.38 + (step / (clamped - 1)) * 0.36 : 0.45;
    return { state: 'passed', intensity: Number(ramp.toFixed(2)) };
  }
  return { state: 'idle', intensity: 0 };
}

export function buildGearArcSegments(
  cx: number,
  cy: number,
  arcRadius: number,
  labelRadius: number,
  tickInnerR: number,
  tickOuterR: number,
  gapDeg = 4.6,
): GearArcSegment[] {
  const stepSpan = GEAR_DIAL_SWEEP_DEG / GEAR_DIAL_STEPS;
  const halfGap = gapDeg / 2;

  return Array.from({ length: GEAR_DIAL_STEPS }, (_, idx) => {
    const step = idx + 1;
    const rawStart = GEAR_DIAL_START_DEG + idx * stepSpan;
    const rawEnd = rawStart + stepSpan;
    const startDeg = Number((rawStart + halfGap).toFixed(2));
    const endDeg = Number((rawEnd - halfGap).toFixed(2));
    const midDeg = Number(((rawStart + rawEnd) / 2).toFixed(2));

    return {
      step,
      startDeg,
      endDeg,
      midDeg,
      arcPath: describeSvgArc(cx, cy, arcRadius, startDeg, endDeg),
      labelPos: polarToCartesian(cx, cy, labelRadius, midDeg),
      tickStart: polarToCartesian(cx, cy, tickInnerR, midDeg),
      tickEnd: polarToCartesian(cx, cy, tickOuterR, midDeg),
      pointerBase: polarToCartesian(cx, cy, tickOuterR + 1.5, midDeg),
      pointerTip: polarToCartesian(cx, cy, tickInnerR - 2.5, midDeg),
    };
  });
}

export interface CornerScaleSegment {
  index: number;
  ratio: number;
  lit: boolean;
  isTip: boolean;
  zone: StatusLevel;
  intensity: number;
}

export interface CornerScaleZoneThresholds {
  coldEndPct?: number;
  warnStartPct?: number;
  critStartPct?: number;
  lowCritEndPct?: number;
  lowWarnEndPct?: number;
}

export function buildCornerScaleSegments(
  percent: number,
  count = 20,
  thresholds: CornerScaleZoneThresholds = {},
): CornerScaleSegment[] {
  const clamped = Math.max(0, Math.min(100, percent));
  const litCount = clamped <= 0 ? 0 : Math.max(1, Math.min(count, Math.round((clamped / 100) * count)));

  return Array.from({ length: count }, (_, idx) => {
    const segPct = ((idx + 0.5) / count) * 100;
    let zone: StatusLevel = 'normal';
    if (thresholds.lowCritEndPct !== undefined && segPct <= thresholds.lowCritEndPct) {
      zone = 'critical';
    } else if (thresholds.lowWarnEndPct !== undefined && segPct <= thresholds.lowWarnEndPct) {
      zone = 'warning';
    } else if (thresholds.critStartPct !== undefined && segPct >= thresholds.critStartPct) {
      zone = 'critical';
    } else if (thresholds.warnStartPct !== undefined && segPct >= thresholds.warnStartPct) {
      zone = 'warning';
    } else if (thresholds.coldEndPct !== undefined && segPct <= thresholds.coldEndPct) {
      zone = 'cold';
    }

    const lit = idx < litCount;
    const isTip = lit && idx === litCount - 1;
    const intensity = !lit
      ? 0
      : isTip
        ? 1
        : Number((0.46 + ((idx + 1) / Math.max(1, litCount)) * 0.48).toFixed(2));

    return {
      index: idx,
      ratio: Number(((idx + 0.5) / count).toFixed(3)),
      lit,
      isTip,
      zone,
      intensity,
    };
  });
}

export function formatRpmDisplay(rpm: number): string {
  const rounded = Math.max(0, Math.round(rpm));
  if (rounded < 1000) return String(rounded);
  const thousands = Math.floor(rounded / 1000);
  const rem = String(rounded % 1000).padStart(3, '0');
  return `${thousands}\u2009${rem}`;
}

export function getLoadTone(loadPct: number): 'normal' | 'warning' | 'critical' {
  if (loadPct >= 88) return 'critical';
  if (loadPct >= 72) return 'warning';
  return 'normal';
}

export function getVoltageBarPercent(voltage: number): number {
  const ratio =
    (voltage - VOLTAGE_BAR_MIN) / (VOLTAGE_BAR_MAX - VOLTAGE_BAR_MIN);
  return Math.max(0, Math.min(100, Number((ratio * 100).toFixed(2))));
}

export function clampRatio(value: number, min: number, max: number): number {
  if (max <= min) return 0;
  return Math.max(0, Math.min(1, (value - min) / (max - min)));
}

export interface FullscreenMetrics {
  speedKmh: number;
  speedRatio: number;
  rpm: number;
  rpmFormatted: string;
  rpmK: number;
  rpmKFormatted: string;
  rpmRatio: number;
  isRedline: boolean;
  rpmStatus: StatusInfo;
  gear: GearDisplay;
  loadPct: number;
  loadTone: 'normal' | 'warning' | 'critical';
  coolantTempC: number;
  coolantPct: number;
  coolantStatus: StatusInfo;
  atfTempC: number;
  atfPct: number;
  atfStatus: StatusInfo;
  voltage: number;
  voltageFormatted: string;
  voltagePct: number;
  voltageStatus: StatusInfo;
  engineHours: number;
  engineHoursFormatted: string;
  engineHoursLimit: number;
  engineHoursRemaining: number;
  engineHoursPct: number;
  engineHoursStatus: StatusInfo;
}

export function computeFullscreenMetrics(
  telemetry: TelemetryData,
  engineHoursState: EngineHoursState,
  settings: Pick<
    DashboardSettings,
    'coolantWarnC' | 'atfWarnC' | 'lowVoltageWarnV'
  >,
): FullscreenMetrics {
  const speedKmh = Math.max(0, Math.round(telemetry.speedKmh));
  const speedRatio = clampRatio(speedKmh, 0, FULLSCREEN_MAX_SPEED);

  const rpm = Math.max(0, Math.min(RPM_MAX, Math.round(telemetry.rpm)));
  const rpmK = Number((rpm / 1000).toFixed(2));
  const rpmRatio = clampRatio(rpm, 0, RPM_MAX);

  const coolantSpec = getThermalScaleSpec('coolant', settings.coolantWarnC);
  const atfSpec = getThermalScaleSpec('atf', settings.atfWarnC);

  const coolantStatus = getCoolantStatus(
    telemetry.coolantTempC,
    settings.coolantWarnC,
  );
  const atfStatus = getAtfStatus(telemetry.atfTempC, settings.atfWarnC);
  const hasVoltage = Number.isFinite(telemetry.ecuVoltage) && telemetry.ecuVoltage > 0;
  const voltageStatus = hasVoltage
    ? getVoltageStatus(telemetry.ecuVoltage, settings.lowVoltageWarnV, telemetry.rpm)
    : { level: 'normal' as const, label: 'Нет данных' };
  const oilStats = getOilResourceStats(
    engineHoursState.currentHours,
    engineHoursState.limitHours,
  );

  const loadPct = Math.max(0, Math.min(100, Math.round(telemetry.engineLoadPct)));

  return {
    speedKmh,
    speedRatio,
    rpm,
    rpmFormatted: formatRpmDisplay(rpm),
    rpmK,
    rpmKFormatted: (rpm / 1000).toFixed(1),
    rpmRatio,
    isRedline: rpm >= RPM_REDLINE,
    rpmStatus: getRpmStatus(rpm),
    gear: formatGearDisplay(telemetry.selector, telemetry.gear),
    loadPct,
    loadTone: getLoadTone(loadPct),
    coolantTempC: Math.round(telemetry.coolantTempC),
    coolantPct: getThermalPercent(telemetry.coolantTempC, coolantSpec),
    coolantStatus,
    atfTempC: Math.round(telemetry.atfTempC),
    atfPct: getThermalPercent(telemetry.atfTempC, atfSpec),
    atfStatus,
    voltage: telemetry.ecuVoltage,
    voltageFormatted: hasVoltage ? telemetry.ecuVoltage.toFixed(1) : '—',
    voltagePct: hasVoltage ? getVoltageBarPercent(telemetry.ecuVoltage) : 0,
    voltageStatus,
    engineHours: engineHoursState.currentHours,
    engineHoursFormatted: engineHoursState.currentHours.toFixed(1),
    engineHoursLimit: engineHoursState.limitHours,
    engineHoursRemaining: oilStats.remainingHours,
    engineHoursPct: Number(oilStats.percentUsed.toFixed(1)),
    engineHoursStatus: oilStats.status,
  };
}

export interface Point2D {
  x: number;
  y: number;
}

/**
 * Standard SVG screen polar conversion where 0 deg = 3 o'clock, 90 deg = 6 o'clock,
 * 135 deg = 7:30 (classic dial start), 405 deg = 4:30 (classic dial end).
 */
export function polarToCartesian(
  cx: number,
  cy: number,
  radius: number,
  angleDeg: number,
): Point2D {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: Number((cx + radius * Math.cos(rad)).toFixed(2)),
    y: Number((cy + radius * Math.sin(rad)).toFixed(2)),
  };
}

/**
 * Builds an SVG arc path from startDeg to endDeg in either clockwise (end > start)
 * or counter-clockwise (end < start) sweep direction.
 */
export function describeSvgArc(
  cx: number,
  cy: number,
  radius: number,
  startDeg: number,
  endDeg: number,
): string {
  const delta = endDeg - startDeg;
  if (Math.abs(delta) < 0.01) {
    const p = polarToCartesian(cx, cy, radius, startDeg);
    return `M ${p.x} ${p.y}`;
  }
  const start = polarToCartesian(cx, cy, radius, startDeg);
  const end = polarToCartesian(cx, cy, radius, endDeg);
  const largeArc = Math.abs(delta) > 180 ? 1 : 0;
  const sweepFlag = delta > 0 ? 1 : 0;
  return `M ${start.x} ${start.y} A ${radius} ${radius} 0 ${largeArc} ${sweepFlag} ${end.x} ${end.y}`;
}

export interface TelemetryHistory {
  coolant: number[];
  atf: number[];
  voltage: number[];
}

export function createInitialHistory(
  telemetry: Pick<TelemetryData, 'coolantTempC' | 'atfTempC' | 'ecuVoltage'>,
  length = HISTORY_MAX_POINTS,
): TelemetryHistory {
  const coolant: number[] = [];
  const atf: number[] = [];
  const voltage: number[] = [];

  for (let i = 0; i < length; i++) {
    const progress = i / Math.max(1, length - 1);
    const wave = Math.sin(i * 0.55) * 0.8 + Math.cos(i * 0.32) * 0.5;
    coolant.push(
      Number((telemetry.coolantTempC - (1 - progress) * 2.4 + wave * 0.7).toFixed(1)),
    );
    atf.push(
      Number((telemetry.atfTempC - (1 - progress) * 1.8 + Math.cos(i * 0.48) * 0.7).toFixed(1)),
    );
    voltage.push(
      Number((telemetry.ecuVoltage + Math.sin(i * 0.65) * 0.06).toFixed(2)),
    );
  }

  return { coolant, atf, voltage };
}

export function appendTelemetryHistory(
  history: TelemetryHistory,
  telemetry: Pick<TelemetryData, 'coolantTempC' | 'atfTempC' | 'ecuVoltage'>,
  maxLength = HISTORY_MAX_POINTS,
): TelemetryHistory {
  const push = (arr: number[], value: number) => {
    const next = [...arr, value];
    return next.length > maxLength ? next.slice(next.length - maxLength) : next;
  };
  return {
    coolant: push(history.coolant, Number(telemetry.coolantTempC.toFixed(1))),
    atf: push(history.atf, Number(telemetry.atfTempC.toFixed(1))),
    voltage: push(history.voltage, Number(telemetry.ecuVoltage.toFixed(2))),
  };
}

export interface SparklineGeometry {
  linePath: string;
  areaPath: string;
  lastPoint: Point2D;
}

export function buildSparklineGeometry(
  values: number[],
  width: number,
  height: number,
  minVal: number,
  maxVal: number,
  padY = 4,
): SparklineGeometry {
  if (values.length === 0) {
    return { linePath: '', areaPath: '', lastPoint: { x: 0, y: height } };
  }
  const usableH = Math.max(4, height - padY * 2);
  const span = Math.max(0.001, maxVal - minVal);
  const stepX = values.length > 1 ? width / (values.length - 1) : 0;

  const pts: Point2D[] = values.map((v, idx) => {
    const norm = Math.max(0, Math.min(1, (v - minVal) / span));
    return {
      x: Number((idx * stepX).toFixed(2)),
      y: Number((padY + (1 - norm) * usableH).toFixed(2)),
    };
  });

  const linePath = pts
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
    .join(' ');
  const first = pts[0];
  const last = pts[pts.length - 1];
  const areaPath = `${linePath} L ${last.x} ${height} L ${first.x} ${height} Z`;

  return { linePath, areaPath, lastPoint: last };
}

export function toneColorForLevel(level: StatusLevel): string {
  switch (level) {
    case 'cold':
      return 'var(--status-cold)';
    case 'normal':
      return 'var(--status-ok)';
    case 'warning':
      return 'var(--status-warn)';
    case 'critical':
      return 'var(--status-crit)';
  }
}

export function toneColorForLoad(
  tone: 'normal' | 'warning' | 'critical',
): string {
  if (tone === 'critical') return 'var(--status-crit)';
  if (tone === 'warning') return 'var(--status-warn)';
  return 'var(--accent)';
}

export interface CockpitOpticalState {
  /** Normalized 0..1 intensity of redline / shift-light urgency */
  redlineIntensity: number;
  /** Duration (seconds) of the optical photon pulse flowing along the speed bar */
  speedFlowDurationSec: number;
  /** Duration (seconds) of the optical photon pulse flowing along the RPM bar */
  rpmFlowDurationSec: number;
  /** Ambient console deck reflection opacity (0..1) */
  deckReflectionOpacity: number;
  /** Center dial concentric orbital scanner opacity (0..1) */
  gearOrbitOpacity: number;
}

/**
 * Derives smooth, physically plausible optical animation & lighting metrics
 * for the symmetric cockpit stage from live telemetry ratios.
 */
export function computeCockpitOpticalState(
  speedRatio: number,
  rpmRatio: number,
  loadPct: number,
  isRedline: boolean,
  isDark: boolean,
  isDriveGear: boolean,
): CockpitOpticalState {
  const s = Math.max(0, Math.min(1, speedRatio));
  const r = Math.max(0, Math.min(1, rpmRatio));
  const l = Math.max(0, Math.min(1, loadPct / 100));

  const redlineIntensity = isRedline
    ? 1
    : r >= 0.72
      ? Number(((r - 0.72) / 0.28).toFixed(2))
      : 0;

  // Faster flow at higher speeds/RPM, clamped so motion stays fluid & non-distracting
  const speedFlowDurationSec = Number((4.6 - s * 2.8).toFixed(2));
  const rpmFlowDurationSec = Number((4.2 - r * 2.7).toFixed(2));

  const baseReflect = isDark ? 0.22 : 0.1;
  const deckReflectionOpacity = Number(
    Math.min(0.65, baseReflect + Math.max(s, r, l) * (isDark ? 0.34 : 0.14)).toFixed(2),
  );

  const gearOrbitOpacity = isDriveGear
    ? Number((isDark ? 0.32 + r * 0.42 : 0.2 + r * 0.24).toFixed(2))
    : isDark
      ? 0.12
      : 0.08;

  return {
    redlineIntensity,
    speedFlowDurationSec,
    rpmFlowDurationSec,
    deckReflectionOpacity,
    gearOrbitOpacity,
  };
}

/**
 * Clamps normalized pointer coordinates inside the cockpit stage (-1..1)
 * to gentle percentage offsets for realistic curved sapphire glass & metallic sheen tracking.
 */
export function clampSpecularLight(normX: number, normY: number): {
  lightX: number;
  lightY: number;
} {
  const cx = Math.max(-1, Math.min(1, normX));
  const cy = Math.max(-1, Math.min(1, normY));
  return {
    lightX: Number((50 + cx * 24).toFixed(1)),
    lightY: Number((22 + cy * 18).toFixed(1)),
  };
}

