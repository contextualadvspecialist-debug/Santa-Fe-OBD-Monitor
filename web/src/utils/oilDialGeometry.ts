import { computeScaleProximity } from './dualDialsPhysics';

export const OIL_DIAL_VIEW_W = 402;
export const OIL_DIAL_VIEW_H = 202;
export const OIL_DIAL_CX = 201;
export const OIL_DIAL_CY = 185;
export const OIL_ARC_START_DEG = 180; // 9 o'clock (0 h)
export const OIL_ARC_END_DEG = 360; // 3 o'clock (limit h)

export type OilScaleZone = 'normal' | 'warning' | 'critical';

export interface OilDialPoint {
  x: number;
  y: number;
}

export interface OilDialSegment {
  index: number;
  startDeg: number;
  endDeg: number;
  midDeg: number;
  normPos: number;
  hoursAtMid: number;
  zone: OilScaleZone;
  /** 0..1 smooth fractional fill for 60 FPS needle sweep */
  fill: number;
  /** 0..1 head-to-tail optical attenuation (brightest directly behind the needle) */
  headFade: number;
  color: string;
  coreColor: string;
}

export interface OilDialTick {
  hours: number;
  deg: number;
  kind: 'major' | 'minor' | 'micro';
  zone: OilScaleZone;
  label?: string;
}

export interface OilNeedleGeometry {
  tip: OilDialPoint;
  collarCenter: OilDialPoint;
  spineStart: OilDialPoint;
  spineEnd: OilDialPoint;
  /** Lit side facet of tapered 3D blade */
  litFacetPoints: string;
  /** Shaded side facet of tapered 3D blade */
  shadeFacetPoints: string;
  /** Full silhouette for glow & shadow layers */
  fullBladePoints: string;
  /** Cast shadow polygon offset beneath the needle to convey 3D hover above dial */
  shadowBladePoints: string;
  /** Specular reflection arc range on inner titanium bezel lip */
  bezelBounceStartDeg: number;
  bezelBounceEndDeg: number;
}

export function polarPointOnDial(
  cx: number,
  cy: number,
  r: number,
  angleDeg: number,
): OilDialPoint {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function lerpChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

function interpolateHexStops(
  stops: ReadonlyArray<{ at: number; rgb: readonly [number, number, number] }>,
  t: number,
): string {
  const clamped = Math.max(0, Math.min(1, t));
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (clamped >= a.at && clamped <= b.at) {
      const localT = (clamped - a.at) / Math.max(0.0001, b.at - a.at);
      const r = lerpChannel(a.rgb[0], b.rgb[0], localT);
      const g = lerpChannel(a.rgb[1], b.rgb[1], localT);
      const bl = lerpChannel(a.rgb[2], b.rgb[2], localT);
      return `rgb(${r}, ${g}, ${bl})`;
    }
  }
  const last = stops[stops.length - 1].rgb;
  return `rgb(${last[0]}, ${last[1]}, ${last[2]})`;
}

const DARK_SPECTRUM_STOPS = [
  { at: 0, rgb: [52, 211, 153] as const }, // Emerald
  { at: 0.42, rgb: [45, 212, 191] as const }, // Teal
  { at: 0.72, rgb: [56, 189, 248] as const }, // Ice Sky
  { at: 0.84, rgb: [251, 191, 36] as const }, // Amber
  { at: 1, rgb: [244, 63, 94] as const }, // Ruby Redline
];

const LIGHT_SPECTRUM_STOPS = [
  { at: 0, rgb: [5, 150, 105] as const },
  { at: 0.42, rgb: [13, 148, 136] as const },
  { at: 0.72, rgb: [2, 132, 199] as const },
  { at: 0.84, rgb: [217, 119, 6] as const },
  { at: 1, rgb: [220, 38, 38] as const },
];

export function classifyOilScaleZone(
  hours: number,
  limitHours: number,
): OilScaleZone {
  if (hours >= limitHours - 25) return 'critical';
  if (hours >= limitHours - 50) return 'warning';
  return 'normal';
}

/**
 * Builds discrete smoked-acrylic LED lightguide segments along the 180° oil dial arch.
 * Supports smooth fractional leading-edge illumination and head-to-tail luminous falloff.
 */
export function buildOilDialSegments(
  limitHours: number,
  smoothedRatio: number,
  isDark: boolean,
  segmentCount = 30,
  gapDeg = 1.05,
): OilDialSegment[] {
  const clampedRatio = Math.max(0, Math.min(1, smoothedRatio));
  const totalSweep = OIL_ARC_END_DEG - OIL_ARC_START_DEG;
  const totalGaps = Math.max(0, segmentCount - 1) * gapDeg;
  const segSpan = (totalSweep - totalGaps) / segmentCount;
  const exactActivePos = clampedRatio * segmentCount;
  const stops = isDark ? DARK_SPECTRUM_STOPS : LIGHT_SPECTRUM_STOPS;

  const segments: OilDialSegment[] = [];

  for (let i = 0; i < segmentCount; i++) {
    const startDeg = OIL_ARC_START_DEG + i * (segSpan + gapDeg);
    const endDeg = startDeg + segSpan;
    const midDeg = (startDeg + endDeg) / 2;
    const normPos = (i + 0.5) / segmentCount;
    const hoursAtMid = normPos * limitHours;
    const zone = classifyOilScaleZone(hoursAtMid, limitHours);

    const rawFill = exactActivePos - i;
    const fill = Math.max(0, Math.min(1, rawFill));

    // Luminous head-to-tail falloff: segments right behind the needle glow brightest
    const distBehindTip = Math.max(0, exactActivePos - (i + 0.5));
    const headFade =
      fill > 0.01
        ? Math.max(0.32, Math.exp(-distBehindTip / Math.max(5.5, exactActivePos * 0.65)))
        : 0;

    const color =
      zone === 'critical'
        ? isDark
          ? '#f43f5e'
          : '#dc2626'
        : zone === 'warning'
          ? isDark
            ? '#fbbf24'
            : '#d97706'
          : interpolateHexStops(stops, normPos * 0.78);

    const coreColor =
      zone === 'critical'
        ? '#ffe4e6'
        : zone === 'warning'
          ? '#fef3c7'
          : isDark
            ? '#e0f7ff'
            : '#ffffff';

    segments.push({
      index: i,
      startDeg,
      endDeg,
      midDeg,
      normPos,
      hoursAtMid,
      zone,
      fill,
      headFade,
      color,
      coreColor,
    });
  }

  return segments;
}

/**
 * Builds precision laser-etched dial ticks (5h micro, 10h minor, 50h major with calibrated labels).
 */
export function buildOilDialTicks(limitHours: number): OilDialTick[] {
  const step = 5;
  const sweep = OIL_ARC_END_DEG - OIL_ARC_START_DEG;
  const ticks: OilDialTick[] = [];

  const pushTick = (
    hours: number,
    kind: OilDialTick['kind'],
    label?: string,
  ) => {
    const deg = OIL_ARC_START_DEG + (hours / limitHours) * sweep;
    ticks.push({
      hours,
      deg,
      kind,
      zone: classifyOilScaleZone(hours, limitHours),
      label,
    });
  };

  for (let hours = 0; hours <= limitHours - step; hours += step) {
    const kind: OilDialTick['kind'] =
      hours % 50 === 0 ? 'major' : hours % 10 === 0 ? 'minor' : 'micro';
    const suppressLabel =
      kind === 'major' && limitHours - hours < 25;
    pushTick(
      hours,
      kind,
      kind === 'major' && !suppressLabel ? String(hours) : undefined,
    );
  }

  // Always end exactly at the configured limit, even if it is not a multiple of 5h.
  pushTick(limitHours, 'major', String(limitHours));

  return ticks;
}

/**
 * Computes physically sculpted 3D faceted automotive needle geometry with hover drop shadow
 * and localized inner-bezel optical bounce reflection.
 */
export function computeOilNeedleGeometry(
  cx: number,
  cy: number,
  needleDeg: number,
  innerR = 96,
  outerR = 158.5,
): OilNeedleGeometry {
  const clampedDeg = Math.max(OIL_ARC_START_DEG, Math.min(OIL_ARC_END_DEG, needleDeg));
  const tip = polarPointOnDial(cx, cy, outerR, clampedDeg);
  const collarCenter = polarPointOnDial(cx, cy, innerR, clampedDeg);
  const tail = polarPointOnDial(cx, cy, innerR - 4.5, clampedDeg);
  const spineStart = polarPointOnDial(cx, cy, innerR + 2, clampedDeg);
  const spineEnd = polarPointOnDial(cx, cy, outerR - 2.2, clampedDeg);

  const perpRad = ((clampedDeg + 90) * Math.PI) / 180;
  const cosP = Math.cos(perpRad);
  const sinP = Math.sin(perpRad);

  const baseHalfW = 3.2;
  const tipHalfW = 0.65;

  const baseLeft = {
    x: tail.x + baseHalfW * cosP,
    y: tail.y + baseHalfW * sinP,
  };
  const baseRight = {
    x: tail.x - baseHalfW * cosP,
    y: tail.y - baseHalfW * sinP,
  };
  const tipLeft = {
    x: tip.x + tipHalfW * cosP,
    y: tip.y + tipHalfW * sinP,
  };
  const tipRight = {
    x: tip.x - tipHalfW * cosP,
    y: tip.y - tipHalfW * sinP,
  };

  const fmt = (p: OilDialPoint) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
  const shadowOffset = (p: OilDialPoint) =>
    `${(p.x + 2.1).toFixed(2)},${(p.y + 3.4).toFixed(2)}`;

  const litFacetPoints = `${fmt(tail)} ${fmt(baseLeft)} ${fmt(tipLeft)} ${fmt(tip)}`;
  const shadeFacetPoints = `${fmt(tail)} ${fmt(tip)} ${fmt(tipRight)} ${fmt(baseRight)}`;
  const fullBladePoints = `${fmt(baseLeft)} ${fmt(tipLeft)} ${fmt(tipRight)} ${fmt(baseRight)}`;
  const shadowBladePoints = `${shadowOffset(baseLeft)} ${shadowOffset(tipLeft)} ${shadowOffset(tipRight)} ${shadowOffset(baseRight)}`;

  const bezelBounceStartDeg = Math.max(OIL_ARC_START_DEG - 4, clampedDeg - 9);
  const bezelBounceEndDeg = Math.min(OIL_ARC_END_DEG + 4, clampedDeg + 9);

  return {
    tip,
    collarCenter,
    spineStart,
    spineEnd,
    litFacetPoints,
    shadeFacetPoints,
    fullBladePoints,
    shadowBladePoints,
    bezelBounceStartDeg,
    bezelBounceEndDeg,
  };
}

export function computeOilTickProximity(tickDeg: number, needleDeg: number): number {
  return computeScaleProximity(tickDeg, needleDeg, 15);
}
