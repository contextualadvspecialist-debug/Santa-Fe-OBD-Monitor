import {
  TRIP_CHANNELS,
  type TripChannel,
  type TripChannelId,
  type TripPoint,
  type TripUiTheme,
} from '../types/tripCharts';

export const TRIP_GAP_BREAK_MS = 3000;

export interface TripChannelBounds {
  min: number;
  max: number;
}

export type TripBoundsMap = Record<TripChannelId, TripChannelBounds>;

export interface TripYAxisSpec {
  mode: 'physical' | 'normalized';
  label: string;
  unit: string;
  isGear: boolean;
}

export interface TripPlotRect {
  padL: number;
  padR: number;
  padT: number;
  padB: number;
  plotW: number;
  plotH: number;
  startIdx: number;
  endIdx: number;
}

export interface DrawTripChartOptions {
  points: readonly TripPoint[];
  windowSec: number;
  endOverride?: number | null;
  activeChannels: ReadonlySet<TripChannelId>;
  theme: TripUiTheme;
  glowEnabled?: boolean;
  inspectIndex?: number | null;
  exportMode?: boolean;
  bgFill?: string;
  fontFamily?: string;
  telemetryFontFamily?: string;
}

export interface TripChannelExtremes {
  min: number | null;
  max: number | null;
}

export interface TripStats {
  extremes: Record<TripChannelId, TripChannelExtremes>;
  maxCoolant: number | null;
  maxAtf: number | null;
  minVoltage: number | null;
}

const CHANNEL_BY_ID: Record<TripChannelId, TripChannel> = TRIP_CHANNELS.reduce(
  (acc, channel) => {
    acc[channel.id] = channel;
    return acc;
  },
  {} as Record<TripChannelId, TripChannel>,
);

export function getTripChannel(id: TripChannelId): TripChannel {
  return CHANNEL_BY_ID[id];
}

export function getTripChannelColor(id: TripChannelId, isLight: boolean): string {
  const ch = CHANNEL_BY_ID[id];
  return isLight ? ch.colorLight : ch.colorDark;
}

export function normalizeTripActiveChannels(
  activeChannels: ReadonlySet<TripChannelId> | readonly TripChannelId[],
): TripChannelId[] {
  const set = activeChannels instanceof Set ? activeChannels : new Set(activeChannels);
  return TRIP_CHANNELS.filter((ch) => set.has(ch.id)).map((ch) => ch.id);
}

export function formatTripClock(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function formatTripDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}ч ${String(m).padStart(2, '0')}м`;
  }
  return `${m}м ${String(s).padStart(2, '0')}с`;
}

export function computeTripDurationSeconds(points: readonly TripPoint[]): number {
  if (points.length === 0) return 0;
  if (points.length === 1) return 1;
  const first = points[0];
  const last = points[points.length - 1];
  const delta = (last.ts - first.ts) / 1000;
  if (!Number.isFinite(delta) || delta < 0) return points.length;
  return Math.max(1, Math.floor(delta) + 1);
}

export function formatTripChannelValue(channelId: TripChannelId, value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  switch (channelId) {
    case 'voltage':
      return value.toFixed(2);
    case 'gear':
      return value <= 0 ? 'P/N' : `D${Math.round(value)}`;
    default:
      return String(Math.round(value));
  }
}

export function formatTripChannelValueWithUnit(
  channelId: TripChannelId,
  value: number | null,
): string {
  const channel = CHANNEL_BY_ID[channelId];
  const formatted = formatTripChannelValue(channelId, value);
  if (formatted === '—' || !channel.unit) return formatted;
  return `${formatted} ${channel.unit}`;
}

export function getTripVisibleRange(
  pointCount: number,
  windowSec: number,
  endOverride?: number | null,
): { startIdx: number; endIdx: number } {
  if (pointCount <= 0) return { startIdx: 0, endIdx: -1 };
  const rawEnd =
    endOverride !== null && endOverride !== undefined
      ? Math.min(pointCount - 1, Math.max(0, Math.floor(endOverride)))
      : pointCount - 1;
  const endIdx = rawEnd;
  if (windowSec <= 0) return { startIdx: 0, endIdx };
  const startIdx = Math.max(0, endIdx - windowSec + 1);
  return { startIdx, endIdx };
}

export function computeTripChannelBounds(
  points: readonly TripPoint[],
  startIdx: number,
  endIdx: number,
): TripBoundsMap {
  const from = Math.max(0, startIdx);
  const to = Math.min(points.length - 1, endIdx);
  let hasCoolant = false;
  let hasAtf = false;
  let hasSpeed = false;
  let minCoolant = 0;
  let minAtf = 0;
  let maxAtf = -Infinity;
  let maxSpeed = 0;

  for (let i = from; i <= to; i++) {
    const p = points[i];
    if (!p) continue;
    if (typeof p.coolant === 'number' && Number.isFinite(p.coolant)) {
      hasCoolant = true;
      if (p.coolant < minCoolant) minCoolant = p.coolant;
    }
    if (typeof p.atf === 'number' && Number.isFinite(p.atf)) {
      hasAtf = true;
      if (p.atf < minAtf) minAtf = p.atf;
      if (p.atf > maxAtf) maxAtf = p.atf;
    }
    if (typeof p.speed === 'number' && Number.isFinite(p.speed)) {
      hasSpeed = true;
      if (p.speed > maxSpeed) maxSpeed = p.speed;
    }
  }

  const tempFloor = (hasCoolant && minCoolant < 0) || (hasAtf && minAtf < 0) ? -30 : 0;
  const atfMax = hasAtf && maxAtf > 115 ? 150 : 120;
  const speedMax = hasSpeed && maxSpeed > 180 ? 240 : 180;

  return {
    speed: { min: 0, max: speedMax },
    rpm: { min: 0, max: 6500 },
    voltage: { min: 11.0, max: 15.5 },
    coolant: { min: tempFloor, max: 120 },
    atf: { min: tempFloor, max: atfMax },
    gear: { min: 0, max: 6 },
  };
}

export function detectTripYAxis(
  activeChannels: ReadonlySet<TripChannelId> | readonly TripChannelId[],
  bounds: TripBoundsMap,
): { ySpec: TripYAxisSpec; axisBounds: TripBoundsMap } {
  const ids = normalizeTripActiveChannels(activeChannels);
  const axisBounds: TripBoundsMap = {
    speed: { ...bounds.speed },
    rpm: { ...bounds.rpm },
    voltage: { ...bounds.voltage },
    coolant: { ...bounds.coolant },
    atf: { ...bounds.atf },
    gear: { ...bounds.gear },
  };

  if (ids.length === 1) {
    const channel = CHANNEL_BY_ID[ids[0]];
    if (channel.id === 'gear') {
      return {
        ySpec: {
          mode: 'physical',
          label: 'Ось Y: Передача (P/N…D6)',
          unit: '',
          isGear: true,
        },
        axisBounds,
      };
    }
    return {
      ySpec: {
        mode: 'physical',
        label: `Ось Y: ${channel.label}, ${channel.unit}`,
        unit: channel.unit,
        isGear: false,
      },
      axisBounds,
    };
  }

  if (ids.length === 2 && ids.includes('coolant') && ids.includes('atf')) {
    const sharedMin = Math.min(bounds.coolant.min, bounds.atf.min);
    const sharedMax = Math.max(bounds.coolant.max, bounds.atf.max);
    axisBounds.coolant = { min: sharedMin, max: sharedMax };
    axisBounds.atf = { min: sharedMin, max: sharedMax };
    return {
      ySpec: {
        mode: 'physical',
        label: `Ось Y: Температура (${sharedMin}…${sharedMax} °C)`,
        unit: '°C',
        isGear: false,
      },
      axisBounds,
    };
  }

  return {
    ySpec: {
      mode: 'normalized',
      label: 'Ось Y: нормализованная шкала (0–100%)',
      unit: '%',
      isGear: false,
    },
    axisBounds,
  };
}

export function computeTripStats(points: readonly TripPoint[]): TripStats {
  const extremes = {} as Record<TripChannelId, TripChannelExtremes>;
  for (const channel of TRIP_CHANNELS) {
    extremes[channel.id] = { min: null, max: null };
  }
  for (const point of points) {
    for (const channel of TRIP_CHANNELS) {
      const value = point[channel.id];
      if (typeof value !== 'number' || !Number.isFinite(value)) continue;
      const entry = extremes[channel.id];
      if (entry.min === null || value < entry.min) entry.min = value;
      if (entry.max === null || value > entry.max) entry.max = value;
    }
  }
  return {
    extremes,
    maxCoolant: extremes.coolant.max,
    maxAtf: extremes.atf.max,
    minVoltage: extremes.voltage.min,
  };
}

export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function withAlpha(hexColor: string, alpha: number): string {
  const hex = hexColor.replace('#', '');
  const full =
    hex.length === 3
      ? hex
          .split('')
          .map((c) => c + c)
          .join('')
      : hex;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return hexColor;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function collectSegments(
  points: readonly TripPoint[],
  startIdx: number,
  endIdx: number,
  channelId: TripChannelId,
  gapMs: number,
): Array<[number, number]> {
  const segments: Array<[number, number]> = [];
  let segStart = -1;
  let prevTs = 0;
  for (let i = startIdx; i <= endIdx; i++) {
    const point = points[i];
    const value = point ? point[channelId] : null;
    const valid = typeof value === 'number' && Number.isFinite(value);
    if (!valid || !point) {
      if (segStart !== -1) {
        segments.push([segStart, i - 1]);
        segStart = -1;
      }
      continue;
    }
    if (segStart === -1) {
      segStart = i;
    } else if (point.ts - prevTs > gapMs) {
      segments.push([segStart, i - 1]);
      segStart = i;
    }
    prevTs = point.ts;
  }
  if (segStart !== -1) {
    segments.push([segStart, endIdx]);
  }
  return segments;
}

function getSampledIndices(segStart: number, segEnd: number, stride: number): number[] {
  const indices: number[] = [segStart];
  for (let i = segStart + stride; i < segEnd; i += stride) {
    indices.push(i);
  }
  if (segEnd !== segStart) {
    indices.push(segEnd);
  }
  return indices;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

export function drawTripChart(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: DrawTripChartOptions,
): TripPlotRect {
  const isLight = opts.theme === 'light';
  const fontFamily = opts.fontFamily ?? "'Inter', sans-serif";
  const telemetryFont = opts.telemetryFontFamily ?? fontFamily;
  const points = opts.points;
  const pointCount = points.length;
  const range = getTripVisibleRange(pointCount, opts.windowSec, opts.endOverride);
  const startIdx = range.startIdx;
  const endIdx = range.endIdx;
  const bounds = computeTripChannelBounds(points, startIdx, endIdx);
  const { ySpec, axisBounds } = detectTripYAxis(opts.activeChannels, bounds);
  const activeIds = normalizeTripActiveChannels(opts.activeChannels);

  if (opts.bgFill) {
    ctx.save();
    ctx.fillStyle = opts.bgFill;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  } else {
    ctx.clearRect(0, 0, width, height);
  }

  const padL = ySpec.mode === 'physical' ? 50 : 42;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const plotW = Math.max(40, width - padL - padR);
  const plotH = Math.max(40, height - padT - padB);
  const plotRect: TripPlotRect = { padL, padR, padT, padB, plotW, plotH, startIdx, endIdx };

  if (pointCount === 0) {
    ctx.save();
    ctx.fillStyle = isLight ? '#64748b' : '#7b8da6';
    ctx.font = `600 14px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const msg = 'Запись поездки начнётся автоматически после запуска двигателя';
    if (ctx.measureText(msg).width > width - 32) {
      ctx.fillText('Запись поездки начнётся автоматически', width / 2, height / 2 - 10);
      ctx.fillText('после запуска двигателя', width / 2, height / 2 + 12);
    } else {
      ctx.fillText(msg, width / 2, height / 2);
    }
    ctx.restore();
    return plotRect;
  }

  const gridColor = isLight ? 'rgba(15,23,42,0.08)' : 'rgba(148,163,184,0.11)';
  const axisTextColor = isLight ? '#475569' : '#7b8da6';
  const axisLineColor = isLight ? 'rgba(71,85,105,0.55)' : 'rgba(203,213,225,0.55)';
  const plotBottom = padT + plotH;
  const plotRight = padL + plotW;
  const idxSpan = Math.max(1, endIdx - startIdx);
  const idxToX = (idx: number): number => {
    if (endIdx === startIdx) return plotRight;
    return padL + ((idx - startIdx) / idxSpan) * plotW;
  };
  const valueToY = (channelId: TripChannelId, value: number): number => {
    const channelBounds =
      ySpec.mode === 'physical' ? axisBounds[channelId] : bounds[channelId];
    const span = Math.max(1e-9, channelBounds.max - channelBounds.min);
    const frac = clamp01((value - channelBounds.min) / span);
    return plotBottom - frac * plotH;
  };

  ctx.save();
  ctx.font = `600 11px ${fontFamily}`;
  ctx.lineWidth = 1;

  // Horizontal grid + Y labels
  const steps = ySpec.isGear ? 6 : 4;
  for (let i = 0; i <= steps; i++) {
    const frac = i / steps;
    const y = plotBottom - frac * plotH;
    ctx.strokeStyle = gridColor;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(plotRight, y);
    ctx.stroke();

    let label: string;
    if (ySpec.mode === 'normalized') {
      label = `${Math.round(frac * 100)}%`;
    } else if (ySpec.isGear) {
      label = i === 0 ? 'P/N' : `D${i}`;
    } else {
      const value = ySpec.mode === 'physical'
        ? axisBounds[activeIds[0] ?? 'speed'].min +
          frac * (axisBounds[activeIds[0] ?? 'speed'].max - axisBounds[activeIds[0] ?? 'speed'].min)
        : frac * 100;
      if (ySpec.unit === 'В') {
        label = value.toFixed(1);
      } else if (ySpec.unit === '°C') {
        label = `${Math.round(value)}°`;
      } else {
        label = String(Math.round(value));
      }
    }
    ctx.fillStyle = axisTextColor;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, padL - 8, y + 0.5);
  }

  // Vertical time grid + HH:MM:SS labels (5 ticks)
  const timeTicks = 4;
  for (let k = 0; k <= timeTicks; k++) {
    const frac = k / timeTicks;
    const x = padL + frac * plotW;
    ctx.strokeStyle = gridColor;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, plotBottom);
    ctx.stroke();

    const sampleIdx = Math.round(startIdx + frac * (endIdx - startIdx));
    const sample = points[Math.max(startIdx, Math.min(endIdx, sampleIdx))];
    if (sample) {
      ctx.fillStyle = axisTextColor;
      ctx.textAlign = k === 0 ? 'left' : k === timeTicks ? 'right' : 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(formatTripClock(sample.ts), x, plotBottom + 8);
    }
  }

  const visibleCount = Math.max(1, endIdx - startIdx + 1);
  const stride = Math.max(
    1,
    Math.floor(visibleCount / Math.max(1, Math.min(520, Math.floor(plotW)))),
  );

  // Gear stepped line + translucent fill
  if (activeIds.includes('gear')) {
    const gearColor = getTripChannelColor('gear', isLight);
    const segments = collectSegments(points, startIdx, endIdx, 'gear', TRIP_GAP_BREAK_MS);
    ctx.save();
    ctx.lineJoin = 'round';

    let hasArea = false;
    ctx.beginPath();
    for (const [segStart, segEnd] of segments) {
      if (segEnd <= segStart) continue;
      hasArea = true;
      const indices = getSampledIndices(segStart, segEnd, stride);
      const first = indices[0];
      const firstValue = points[first].gear;
      if (typeof firstValue !== 'number') continue;
      const firstX = idxToX(first);
      let prevY = valueToY('gear', firstValue);
      ctx.moveTo(firstX, plotBottom);
      ctx.lineTo(firstX, prevY);
      for (let k = 1; k < indices.length; k++) {
        const idx = indices[k];
        const value = points[idx].gear;
        if (typeof value !== 'number') continue;
        const x = idxToX(idx);
        const y = valueToY('gear', value);
        ctx.lineTo(x, prevY);
        ctx.lineTo(x, y);
        prevY = y;
      }
      ctx.lineTo(idxToX(indices[indices.length - 1]), plotBottom);
      ctx.closePath();
    }
    if (hasArea) {
      ctx.fillStyle = withAlpha(gearColor, 0.07);
      ctx.fill();
    }

    ctx.beginPath();
    for (const [segStart, segEnd] of segments) {
      const indices = getSampledIndices(segStart, segEnd, stride);
      if (indices.length < 2) continue;
      const firstValue = points[indices[0]].gear;
      if (typeof firstValue !== 'number') continue;
      let prevY = valueToY('gear', firstValue);
      ctx.moveTo(idxToX(indices[0]), prevY);
      for (let k = 1; k < indices.length; k++) {
        const idx = indices[k];
        const value = points[idx].gear;
        if (typeof value !== 'number') continue;
        const x = idxToX(idx);
        const y = valueToY('gear', value);
        ctx.lineTo(x, prevY);
        ctx.lineTo(x, y);
        prevY = y;
      }
    }
    ctx.strokeStyle = gearColor;
    ctx.lineWidth = 1.8;
    ctx.setLineDash([5, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  const showLiveEndpoints =
    !opts.exportMode && (opts.inspectIndex === undefined || opts.inspectIndex === null);

  // Continuous channels
  for (const channelId of activeIds) {
    if (channelId === 'gear') continue;
    const color = getTripChannelColor(channelId, isLight);
    const segments = collectSegments(points, startIdx, endIdx, channelId, TRIP_GAP_BREAK_MS);
    if (segments.length === 0) continue;

    const trace = () => {
      ctx.beginPath();
      for (const [segStart, segEnd] of segments) {
        const indices = getSampledIndices(segStart, segEnd, stride);
        const firstValue = points[indices[0]][channelId];
        if (typeof firstValue !== 'number') continue;
        ctx.moveTo(idxToX(indices[0]), valueToY(channelId, firstValue));
        for (let k = 1; k < indices.length; k++) {
          const idx = indices[k];
          const value = points[idx][channelId];
          if (typeof value !== 'number') continue;
          ctx.lineTo(idxToX(idx), valueToY(channelId, value));
        }
      }
    };

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (!isLight && opts.glowEnabled) {
      trace();
      ctx.strokeStyle = withAlpha(color, 0.2);
      ctx.lineWidth = 5.5;
      ctx.stroke();
    }
    trace();
    ctx.strokeStyle = color;
    ctx.lineWidth = channelId === 'coolant' || channelId === 'atf' ? 2.4 : 2.2;
    ctx.stroke();
    ctx.restore();

    if (showLiveEndpoints) {
      const lastPoint = points[endIdx];
      const lastValue = lastPoint ? lastPoint[channelId] : null;
      if (typeof lastValue === 'number' && Number.isFinite(lastValue)) {
        const x = idxToX(endIdx);
        const y = valueToY(channelId, lastValue);
        ctx.save();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(x, y, 1.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  // Inspection crosshair + nodes + timestamp capsule
  if (
    !opts.exportMode &&
    opts.inspectIndex !== undefined &&
    opts.inspectIndex !== null &&
    opts.inspectIndex >= startIdx &&
    opts.inspectIndex <= endIdx
  ) {
    const inspectIdx = opts.inspectIndex;
    const point = points[inspectIdx];
    if (point) {
      const cursorX = idxToX(inspectIdx);
      ctx.save();
      ctx.strokeStyle = axisLineColor;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(cursorX, padT);
      ctx.lineTo(cursorX, plotBottom);
      ctx.stroke();
      ctx.setLineDash([]);

      for (const channelId of activeIds) {
        if (channelId === 'gear') continue;
        const value = point[channelId];
        if (typeof value !== 'number' || !Number.isFinite(value)) continue;
        const color = getTripChannelColor(channelId, isLight);
        const cy = valueToY(channelId, value);
        ctx.fillStyle = withAlpha(color, 0.28);
        ctx.beginPath();
        ctx.arc(cursorX, cy, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = color;
        ctx.strokeStyle = isLight ? '#ffffff' : '#0a0f18';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cursorX, cy, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      const clockLabel = formatTripClock(point.ts);
      ctx.font = `700 11px ${telemetryFont}`;
      const textWidth = ctx.measureText(clockLabel).width;
      const boxW = textWidth + 18;
      const boxH = 22;
      const boxX = Math.max(padL, Math.min(plotRight - boxW, cursorX - boxW / 2));
      const boxY = padT + 4;
      ctx.fillStyle = isLight ? '#0f172a' : '#f1f5f9';
      roundRectPath(ctx, boxX, boxY, boxW, boxH, 11);
      ctx.fill();
      ctx.fillStyle = isLight ? '#f1f5f9' : '#0f172a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(clockLabel, boxX + boxW / 2, boxY + boxH / 2 + 0.5);
      ctx.restore();
    }
  }

  ctx.restore();
  return plotRect;
}
