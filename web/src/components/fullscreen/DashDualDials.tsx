import { useContext, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import type {
  DashboardSettings,
  EngineHoursState,
  GearSelector,
  TelemetryData,
} from '../../types/dashboard';
import {
  BAR_SPRING_CONFIG,
  DUAL_DIAL_END_DEG,
  DUAL_DIAL_START_DEG,
  DUAL_DIAL_SWEEP_DEG,
  NEEDLE_SPRING_CONFIG,
  THERMAL_SPRING_CONFIG,
  WELCOME_CEREMONY_DURATION_MS,
  buildTrailArcSegments,
  clamp01,
  computeDualDialsMood,
  computeScaleProximity,
  computeThermalVisual,
  createSpringState,
  evaluateWelcomeCeremony,
  lerp,
  rgbToCss,
  stepSpring,
  type SpringState,
} from '../../utils/dualDialsPhysics';
import {
  FULLSCREEN_MAX_SPEED,
  computeFullscreenMetrics,
  describeSvgArc,
  polarToCartesian,
  toneColorForLevel,
  toneColorForLoad,
} from '../../utils/fullscreenDash';
import {
  TELEMETRY_FONT_OPTIONS,
  getGearModeTone,
  getThermalScaleSpec,
} from '../../utils/telemetry';
import { EcuLiveDataContext } from '../ui/ThermalGauge';
import { DualDialChrome, DualDialSapphireGlass } from './DualDialChrome';
import { DualThermalArc } from './DualThermalArc';

interface DashDualDialsProps {
  telemetry: TelemetryData;
  engineHours: EngineHoursState;
  settings: DashboardSettings;
  resolvedTheme: 'dark' | 'light';
}

const SPEED_MAJOR_VALUES = [0, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220, 240];
const RPM_MAJOR_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const SELECTORS: GearSelector[] = ['P', 'R', 'N', 'D'];
const TT_FORS_CSS_FAMILY =
  TELEMETRY_FONT_OPTIONS.find((f) => f.id === 'tt-fors')?.cssFamily ??
  "'TT Fors', 'TT Fors Variable', 'Poppins', sans-serif";

const SPEED_TICKS = Array.from({ length: 49 }, (_, i) => {
  const val = i * 5;
  const isMajor = val % 20 === 0;
  const isMid = !isMajor && val % 10 === 0;
  const deg = DUAL_DIAL_START_DEG + (val / FULLSCREEN_MAX_SPEED) * DUAL_DIAL_SWEEP_DEG;
  const p1 = polarToCartesian(240, 240, isMajor ? 171 : isMid ? 177 : 181, deg);
  const p2 = polarToCartesian(240, 240, 188, deg);
  return { val, isMajor, isMid, deg, p1, p2 };
});

const SPEED_LABELS = SPEED_MAJOR_VALUES.map((val) => {
  const deg = DUAL_DIAL_START_DEG + (val / FULLSCREEN_MAX_SPEED) * DUAL_DIAL_SWEEP_DEG;
  const pos = polarToCartesian(240, 240, 149, deg);
  return { val, deg, pos };
});

const RPM_TICKS = Array.from({ length: 41 }, (_, i) => {
  const val = Number((i * 0.2).toFixed(1));
  const isMajor = i % 5 === 0;
  const deg = DUAL_DIAL_START_DEG + (val / 8) * DUAL_DIAL_SWEEP_DEG;
  const p1 = polarToCartesian(240, 240, isMajor ? 169 : 180, deg);
  const p2 = polarToCartesian(240, 240, 188, deg);
  const isRed = val >= 6.5;
  const isDeepRed = val >= 7.0;
  return { i, val, isMajor, deg, p1, p2, isRed, isDeepRed };
});

const RPM_LABELS = RPM_MAJOR_VALUES.map((val) => {
  const deg = DUAL_DIAL_START_DEG + (val / 8) * DUAL_DIAL_SWEEP_DEG;
  const pos = polarToCartesian(240, 240, 146, deg);
  return { val, deg, pos, isRed: val >= 7 };
});

// Precomputed redline arc boundaries
const REDLINE_START_DEG = DUAL_DIAL_START_DEG + (6.5 / 8) * DUAL_DIAL_SWEEP_DEG;
const DEEP_REDLINE_START_DEG = DUAL_DIAL_START_DEG + (7.0 / 8) * DUAL_DIAL_SWEEP_DEG;

function shouldSkipWelcomeCeremony(): boolean {
  if (typeof window === 'undefined') return true;
  const params = new URLSearchParams(window.location.search);
  if (params.get('autostart') === '1') return true;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
  return false;
}

interface SmoothedVisualState {
  speedRatio: number;
  rpmRatio: number;
  loadPct: number;
  coolantTempC: number;
  atfTempC: number;
  ceremonyElapsedMs: number;
}

function StandbyDualThermalArc({
  uid,
  kind,
  reveal,
  isDark,
  readoutFontStyle,
}: {
  uid: string;
  kind: 'coolant' | 'atf';
  reveal: number;
  isDark: boolean;
  readoutFontStyle?: CSSProperties;
}) {
  const isCoolant = kind === 'coolant';
  const startDeg = isCoolant ? 110 : 70;
  const endDeg = isCoolant ? 174 : 6;
  const dir = endDeg > startDeg ? 1 : -1;
  const housingStartDeg = startDeg - dir * 1.4;
  const housingEndDeg = endDeg + dir * 1.4;
  const coldMarkPos = polarToCartesian(240, 240, 219, startDeg - dir * 5.6);
  const hotMarkPos = polarToCartesian(240, 240, 219, endDeg + dir * 5.6);
  const mutedStroke = isDark ? '#64748b' : '#64748b';
  const frameId = `${uid}-th-standby-${kind}-frame`;

  return (
    <g
      data-testid={`dual-thermal-${kind}`}
      data-thermal-level="nodata"
      opacity={0.18 + reveal * 0.82}
    >
      <defs>
        <linearGradient
          id={frameId}
          x1={isCoolant ? '10%' : '90%'}
          y1="20%"
          x2={isCoolant ? '75%' : '25%'}
          y2="95%"
        >
          <stop offset="0%" stopColor={isDark ? '#6f8096' : '#64748b'} />
          <stop offset="45%" stopColor={isDark ? '#273140' : '#94a3b8'} />
          <stop offset="100%" stopColor={isDark ? '#54647a' : '#475569'} />
        </linearGradient>
      </defs>

      <g aria-hidden="true">
        <path
          d={describeSvgArc(240, 240, 219.8, housingStartDeg, housingEndDeg)}
          fill="none"
          stroke={isDark ? 'rgba(0, 0, 0, 0.78)' : 'rgba(15, 23, 42, 0.16)'}
          strokeWidth="19"
          strokeLinecap="round"
        />
        <path
          d={describeSvgArc(240, 240, 219, housingStartDeg, housingEndDeg)}
          fill="none"
          stroke={`url(#${frameId})`}
          strokeWidth="16.4"
          strokeLinecap="round"
        />
        <path
          d={describeSvgArc(240, 240, 219, housingStartDeg, housingEndDeg)}
          fill="none"
          stroke={isDark ? '#05080f' : '#cbd5e1'}
          strokeWidth="13.4"
          strokeLinecap="round"
        />
        <path
          d={describeSvgArc(240, 240, 219, startDeg, endDeg)}
          fill="none"
          stroke={isDark ? '#141c2a' : '#dfe7f0'}
          strokeWidth="7.4"
          strokeLinecap="butt"
          strokeDasharray="6 3"
        />

        {/* Subtle OEM Cold (C) & Hot (H) end-cap marks */}
        <text
          data-testid={`dual-thermal-${kind}-mark-c`}
          x={coldMarkPos.x}
          y={coldMarkPos.y + 3.5}
          className="font-ui"
          fontSize="10.5"
          fontWeight="700"
          textAnchor="middle"
          fill={isDark ? '#788da8' : '#64748b'}
          opacity={0.64}
        >
          C
        </text>
        <text
          data-testid={`dual-thermal-${kind}-mark-h`}
          x={hotMarkPos.x}
          y={hotMarkPos.y + 3.5}
          className="font-ui"
          fontSize="10.5"
          fontWeight="700"
          textAnchor="middle"
          fill={isDark ? '#b85d70' : '#be123c'}
          opacity={0.56}
        >
          H
        </text>
      </g>

      {isCoolant ? (
        <g transform="translate(58, 449)" data-testid="dual-thermal-coolant-readout">
          <g
            aria-hidden="true"
            stroke={mutedStroke}
            fill="none"
            strokeWidth="1.55"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.7}
          >
            <path d="M 9 2.2 V 11.4" />
            <path d="M 9 4.5 H 12.2" strokeWidth="1.25" />
            <path d="M 9 7.2 H 12.2" strokeWidth="1.25" />
            <path d="M 9 9.8 H 11.5" strokeWidth="1.25" />
            <circle cx="9" cy="12.6" r="2.0" fill={mutedStroke} stroke="none" />
            <path d="M 1.8 14.5 Q 4 13.1 6.2 14.5 M 11.8 14.5 Q 14 13.1 16.2 14.5" strokeWidth="1.35" />
            <path d="M 2.5 17.6 Q 5.7 16.2 9 17.6 Q 12.3 19 15.5 17.6" strokeWidth="1.35" />
          </g>
          <text x="23" y="15.5" className="font-ui" textAnchor="start">
            <tspan fontSize="12" fontWeight="600" letterSpacing="0.08em" fill={mutedStroke}>
              ОЖ
            </tspan>
            <tspan
              dx="6"
              className="font-telemetry tabular-nums"
              fontSize="22.5"
              fill="var(--text-muted)"
              style={readoutFontStyle}
            >
              —
            </tspan>
          </text>
        </g>
      ) : (
        <g transform="translate(346, 449)" data-testid="dual-thermal-atf-readout">
          <g
            aria-hidden="true"
            stroke={mutedStroke}
            fill="none"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.7}
          >
            <circle cx="9" cy="10" r="6.2" />
            <path d="M 9 1.6 V 3.4 M 9 16.6 V 18.4 M 0.6 10 H 2.4 M 15.6 10 H 17.4" strokeWidth="1.65" />
            <path d="M 3.1 4.1 L 4.4 5.4 M 13.6 14.6 L 14.9 15.9 M 14.9 4.1 L 13.6 5.4 M 4.4 14.6 L 3.1 15.9" strokeWidth="1.5" />
            <path d="M 9 6.2 V 11.4" strokeWidth="1.45" />
            <circle cx="9" cy="12.2" r="1.6" fill={mutedStroke} stroke="none" />
          </g>
          <text x="23" y="15.5" className="font-ui" textAnchor="start">
            <tspan fontSize="12" fontWeight="600" letterSpacing="0.08em" fill={mutedStroke}>
              АКПП
            </tspan>
            <tspan
              dx="6"
              className="font-telemetry tabular-nums"
              fontSize="22.5"
              fill="var(--text-muted)"
              style={readoutFontStyle}
            >
              —
            </tspan>
          </text>
        </g>
      )}
    </g>
  );
}

const ATF_ARC_RADIUS = 219;
const ATF_CHANNEL_INNER_R = 211;
const ATF_CHANNEL_OUTER_R = 227;
const ATF_BEZEL_REFLECT_R = 203.2;
const ATF_ARC_START = 70;
const ATF_ARC_END = 6;

/**
 * Adaptive OEM ATF outer thermal sub-gauge:
 * - Unified 0–120 °C nominal range, automatically expanding to 0–150 °C when overheating (> 110 °C)
 *   so 3-digit overheat temperatures never peg at the top of the arc.
 * - Readout lockup shifted inward (x=322) so 3-digit values (e.g. 135 °C) never clip right edge.
 */
function AdaptiveAtfThermalArc({
  uid,
  smoothedTempC,
  displayTempC,
  warnC,
  reveal,
  isDark,
  glowEnabled,
  readoutFontStyle,
}: {
  uid: string;
  smoothedTempC: number;
  displayTempC: number;
  warnC: number;
  reveal: number;
  isDark: boolean;
  glowEnabled: boolean;
  readoutFontStyle?: CSSProperties;
}) {
  const id = (name: string) => `${uid}-th-atf-${name}`;
  const peakAtfC = Math.max(smoothedTempC, displayTempC);

  const thermal = useMemo(
    () => computeThermalVisual('atf', smoothedTempC, warnC, isDark),
    [smoothedTempC, warnC, isDark],
  );

  const scaleSpec = useMemo(
    () => getThermalScaleSpec('atf', warnC, undefined, peakAtfC),
    [warnC, peakAtfC],
  );

  const effectiveTempC =
    reveal >= 0.999
      ? smoothedTempC
      : scaleSpec.minC + (smoothedTempC - scaleSpec.minC) * reveal;

  const layout = useMemo(() => {
    const minC = scaleSpec.minC;
    const maxC = scaleSpec.maxC;
    const midMarkC = maxC === 150 ? 100 : 80;
    const majorMarksC: [number, number, number] = [minC, midMarkC, maxC];
    const ratio = clamp01((effectiveTempC - minC) / (maxC - minC));
    const totalSweep = ATF_ARC_END - ATF_ARC_START; // -64
    const dir = -1;
    const absSweep = Math.abs(totalSweep);
    const tipAngleDeg = Number((ATF_ARC_START + totalSweep * ratio).toFixed(2));
    const segmentCount = 20;
    const gapDeg = 0.85;
    const slotDeg = absSweep / segmentCount;
    const halfGap = gapDeg / 2;

    const segments = Array.from({ length: segmentCount }, (_, i) => {
      const segStartRatio = i / segmentCount;
      const segEndRatio = (i + 1) / segmentCount;
      const segMidRatio = (segStartRatio + segEndRatio) / 2;
      const segEndTemp = minC + segEndRatio * (maxC - minC);
      const isRedZone = segEndTemp >= scaleSpec.critStartC || i >= segmentCount - 2;
      const rawA = ATF_ARC_START + dir * (i * slotDeg + halfGap);
      const rawB = ATF_ARC_START + dir * ((i + 1) * slotDeg - halfGap);

      let fill = 0;
      if (ratio >= segEndRatio) {
        fill = 1;
      } else if (ratio > segStartRatio) {
        fill = clamp01((ratio - segStartRatio) / (segEndRatio - segStartRatio));
      }

      const distFromTip = Math.max(0, ratio - segMidRatio);
      const headFade =
        fill <= 0
          ? 0
          : Number(
              Math.max(0.34, 1 - (distFromTip / Math.max(0.18, ratio)) * 0.62).toFixed(3),
            );

      return {
        index: i,
        startDeg: Number(rawA.toFixed(2)),
        endDeg: Number(rawB.toFixed(2)),
        fill: Number(fill.toFixed(3)),
        isRedZone,
        headFade,
      };
    });

    const stepC = maxC === 150 ? 15 : 10;
    const tickValues: number[] = [];
    for (let t = minC; t <= maxC; t += stepC) {
      tickValues.push(t);
    }
    if (!tickValues.includes(midMarkC)) {
      tickValues.push(midMarkC);
    }
    if (!tickValues.includes(maxC)) {
      tickValues.push(maxC);
    }
    tickValues.sort((a, b) => a - b);

    const ticks = tickValues.map((t) => {
      const r = clamp01((t - minC) / (maxC - minC));
      const deg = Number((ATF_ARC_START + totalSweep * r).toFixed(2));
      const isMajor = majorMarksC.includes(t);
      return {
        tempC: t,
        deg,
        isMajor,
        isRedZone: t >= scaleSpec.critStartC,
        label: isMajor ? String(t) : undefined,
      };
    });

    return { majorMarksC, ratio, tipAngleDeg, segments, ticks };
  }, [effectiveTempC, scaleSpec]);

  const housingStartDeg = ATF_ARC_START + 1.4;
  const housingEndDeg = ATF_ARC_END - 1.4;
  const tipInner = polarToCartesian(240, 240, ATF_ARC_RADIUS - 4.8, layout.tipAngleDeg);
  const tipOuter = polarToCartesian(240, 240, ATF_ARC_RADIUS + 4.8, layout.tipAngleDeg);
  const tipCenter = polarToCartesian(240, 240, ATF_ARC_RADIUS, layout.tipAngleDeg);
  const coldMarkPos = polarToCartesian(240, 240, ATF_ARC_RADIUS, ATF_ARC_START + 5.6);
  const hotMarkPos = polarToCartesian(240, 240, ATF_ARC_RADIUS, ATF_ARC_END - 5.6);
  const minLabelPos = polarToCartesian(240, 240, ATF_ARC_RADIUS, ATF_ARC_START + 10.6);
  const maxLabelPos = polarToCartesian(240, 240, ATF_ARC_RADIUS, ATF_ARC_END - 10.6);
  const readoutTextColor = thermal.isCritical ? thermal.rubyColor : 'var(--text-primary)';

  return (
    <g
      data-testid="dual-thermal-atf"
      data-thermal-level={thermal.level}
      data-atf-scale-max={scaleSpec.maxC}
      opacity={0.18 + reveal * 0.82}
    >
      <defs>
        <linearGradient id={id('frame')} x1="90%" y1="20%" x2="25%" y2="95%">
          <stop offset="0%" stopColor={isDark ? '#6f8096' : '#64748b'} />
          <stop offset="45%" stopColor={isDark ? '#273140' : '#94a3b8'} />
          <stop offset="100%" stopColor={isDark ? '#54647a' : '#475569'} />
        </linearGradient>
        <linearGradient id={id('glass')} x1="100%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#e2eeff" stopOpacity={isDark ? 0.16 : 0.62} />
          <stop offset="55%" stopColor="#ffffff" stopOpacity={isDark ? 0.04 : 0.16} />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>

      {glowEnabled && layout.ratio > 0.02 && (
        <g aria-hidden="true">
          <path
            d={describeSvgArc(240, 240, ATF_BEZEL_REFLECT_R, ATF_ARC_START, layout.tipAngleDeg)}
            fill="none"
            stroke={thermal.color}
            strokeWidth="3.6"
            strokeLinecap="round"
            opacity={isDark ? 0.24 + thermal.overheatIntensity * 0.22 : 0.12}
          />
          <path
            d={describeSvgArc(
              240,
              240,
              ATF_BEZEL_REFLECT_R - 1.4,
              ATF_ARC_START + (layout.tipAngleDeg - ATF_ARC_START) * 0.45,
              layout.tipAngleDeg,
            )}
            fill="none"
            stroke={thermal.coreColor}
            strokeWidth="1.4"
            strokeLinecap="round"
            opacity={isDark ? 0.44 : 0.18}
          />
        </g>
      )}

      <g aria-hidden="true">
        <path
          d={describeSvgArc(240, 240, ATF_ARC_RADIUS + 0.8, housingStartDeg, housingEndDeg)}
          fill="none"
          stroke={isDark ? 'rgba(0, 0, 0, 0.78)' : 'rgba(15, 23, 42, 0.16)'}
          strokeWidth="19"
          strokeLinecap="round"
        />
        <path
          d={describeSvgArc(240, 240, ATF_ARC_RADIUS, housingStartDeg, housingEndDeg)}
          fill="none"
          stroke={`url(#${id('frame')})`}
          strokeWidth="16.4"
          strokeLinecap="round"
        />
        <path
          d={describeSvgArc(240, 240, ATF_ARC_RADIUS, housingStartDeg, housingEndDeg)}
          fill="none"
          stroke={isDark ? '#05080f' : '#cbd5e1'}
          strokeWidth="13.4"
          strokeLinecap="round"
        />
        <path
          d={describeSvgArc(240, 240, ATF_CHANNEL_INNER_R + 0.5, housingStartDeg, housingEndDeg)}
          fill="none"
          stroke={isDark ? 'rgba(0, 0, 0, 0.82)' : 'rgba(15, 23, 42, 0.2)'}
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <path
          d={describeSvgArc(240, 240, ATF_CHANNEL_OUTER_R + 0.5, housingStartDeg, housingEndDeg)}
          fill="none"
          stroke={isDark ? 'rgba(203, 219, 240, 0.14)' : 'rgba(255, 255, 255, 0.62)'}
          strokeWidth="0.9"
          strokeLinecap="round"
        />
      </g>

      <g aria-hidden="true">
        {glowEnabled && isDark && layout.ratio > 0.01 && (
          <path
            d={describeSvgArc(240, 240, ATF_ARC_RADIUS, ATF_ARC_START, layout.tipAngleDeg)}
            fill="none"
            stroke={thermal.color}
            strokeWidth="12.5"
            strokeLinecap="round"
            opacity={thermal.isCritical ? 0.34 : 0.2}
            className={thermal.isCritical ? 'dual-thermal-crit-pulse' : undefined}
          />
        )}

        {layout.segments.map((seg) => {
          const segPath = describeSvgArc(240, 240, ATF_ARC_RADIUS, seg.startDeg, seg.endDeg);
          const isLit = seg.fill > 0.02;
          const inactiveFill = seg.isRedZone
            ? isDark
              ? `rgba(175, 24, 56, ${(0.28 + thermal.overheatIntensity * 0.52).toFixed(2)})`
              : `rgba(190, 18, 60, ${(0.18 + thermal.overheatIntensity * 0.35).toFixed(2)})`
            : isDark
              ? '#141c2a'
              : '#dfe7f0';
          const activeColor = seg.isRedZone ? thermal.rubyColor : thermal.color;
          const activeOpacity = Math.min(
            1,
            (0.34 + seg.headFade * 0.66) * Math.min(1, seg.fill * 1.15),
          );

          return (
            <g key={seg.index}>
              <path
                d={segPath}
                fill="none"
                stroke={inactiveFill}
                strokeWidth="7.4"
                strokeLinecap="butt"
                className={
                  seg.isRedZone && thermal.isCritical ? 'dual-thermal-icon-pulse' : undefined
                }
              />
              {!isLit && (
                <path
                  d={describeSvgArc(240, 240, ATF_ARC_RADIUS - 2.3, seg.startDeg, seg.endDeg)}
                  fill="none"
                  stroke={isDark ? 'rgba(226, 238, 255, 0.055)' : 'rgba(255, 255, 255, 0.45)'}
                  strokeWidth="0.9"
                  strokeLinecap="butt"
                />
              )}
              {isLit && (
                <>
                  {glowEnabled && isDark && (
                    <path
                      d={segPath}
                      fill="none"
                      stroke={activeColor}
                      strokeWidth="10.2"
                      strokeLinecap="butt"
                      opacity={activeOpacity * 0.28}
                    />
                  )}
                  <path
                    d={segPath}
                    fill="none"
                    stroke={activeColor}
                    strokeWidth="7.4"
                    strokeLinecap="butt"
                    opacity={activeOpacity}
                  />
                  <path
                    d={describeSvgArc(240, 240, ATF_ARC_RADIUS - 1.4, seg.startDeg, seg.endDeg)}
                    fill="none"
                    stroke={thermal.coreColor}
                    strokeWidth="1.6"
                    strokeLinecap="butt"
                    opacity={activeOpacity * (isDark ? 0.58 : 0.4)}
                  />
                </>
              )}
              {seg.isRedZone && thermal.overheatIntensity > 0.35 && (
                <path
                  d={segPath}
                  fill="none"
                  stroke={thermal.rubyColor}
                  strokeWidth={isLit ? 9.6 : 7.8}
                  strokeLinecap="butt"
                  opacity={thermal.overheatIntensity * (thermal.isCritical ? 0.78 : 0.42)}
                  className={thermal.isCritical ? 'dual-thermal-icon-pulse' : undefined}
                />
              )}
            </g>
          );
        })}

        {layout.ratio > 0.005 && (
          <g>
            {glowEnabled && (
              <circle
                cx={tipCenter.x}
                cy={tipCenter.y}
                r="8.2"
                fill={thermal.isCritical ? thermal.rubyColor : thermal.color}
                opacity={isDark ? 0.42 : 0.22}
              />
            )}
            <line
              x1={tipInner.x}
              y1={tipInner.y}
              x2={tipOuter.x}
              y2={tipOuter.y}
              stroke={thermal.isCritical ? thermal.rubyColor : thermal.color}
              strokeWidth="4.4"
              strokeLinecap="round"
              opacity={0.95}
            />
            <line
              x1={tipInner.x}
              y1={tipInner.y}
              x2={tipOuter.x}
              y2={tipOuter.y}
              stroke="#ffffff"
              strokeWidth="2"
              strokeLinecap="round"
              opacity={isDark ? 0.96 : 0.88}
            />
          </g>
        )}

        <path
          d={describeSvgArc(240, 240, ATF_ARC_RADIUS - 4.6, housingStartDeg, housingEndDeg)}
          fill="none"
          stroke={`url(#${id('glass')})`}
          strokeWidth="1.3"
          strokeLinecap="round"
        />
      </g>

      <g aria-hidden="true">
        {layout.ticks.map((tick) => {
          const proximity = computeScaleProximity(tick.deg, layout.tipAngleDeg, 10);
          const p1 = polarToCartesian(240, 240, ATF_CHANNEL_OUTER_R + 2.2, tick.deg);
          const p2 = polarToCartesian(
            240,
            240,
            ATF_CHANNEL_OUTER_R + (tick.isMajor ? 6.8 : 4.2),
            tick.deg,
          );
          const stroke = tick.isRedZone
            ? thermal.rubyColor
            : proximity > 0.28
              ? thermal.color
              : isDark
                ? '#5f6f86'
                : '#64748b';
          const opacity = tick.isRedZone
            ? 0.65 + thermal.overheatIntensity * 0.35
            : Math.min(1, (tick.isMajor ? 0.72 : 0.38) + proximity * 0.55);

          return (
            <g key={tick.tempC}>
              <line
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke={stroke}
                strokeWidth={tick.isMajor ? 1.55 : 0.95}
                strokeLinecap="round"
                opacity={opacity}
              />
              {tick.label && tick.tempC === layout.majorMarksC[1] && (() => {
                const lp = polarToCartesian(240, 240, ATF_CHANNEL_OUTER_R + 13.5, tick.deg);
                return (
                  <text
                    x={lp.x}
                    y={lp.y + 3.2}
                    className="font-telemetry tabular-nums"
                    fontSize="10"
                    textAnchor="start"
                    fill={
                      proximity > 0.35
                        ? isDark
                          ? '#e6edf5'
                          : thermal.color
                        : isDark
                          ? '#64748b'
                          : '#475569'
                    }
                    opacity={0.74 + proximity * 0.26}
                  >
                    {tick.label}
                  </text>
                );
              })()}
            </g>
          );
        })}

        {/* Subtle OEM Cold (C) & Hot (H) end-cap marks */}
        <text
          data-testid="dual-thermal-atf-mark-c"
          x={coldMarkPos.x}
          y={coldMarkPos.y + 3.5}
          className="font-ui"
          fontSize="10.5"
          fontWeight="700"
          textAnchor="middle"
          fill={isDark ? '#788da8' : '#64748b'}
          opacity={0.72}
        >
          C
        </text>
        <text
          data-testid="dual-thermal-atf-mark-h"
          x={hotMarkPos.x}
          y={hotMarkPos.y + 3.5}
          className="font-ui"
          fontSize="10.5"
          fontWeight="700"
          textAnchor="middle"
          fill={thermal.rubyColor}
          opacity={0.62 + thermal.overheatIntensity * 0.3}
        >
          H
        </text>

        <text
          x={minLabelPos.x}
          y={minLabelPos.y + 3.5}
          className="font-telemetry tabular-nums"
          fontSize="9.5"
          textAnchor="middle"
          fill={isDark ? '#64748b' : '#475569'}
          opacity={0.62}
        >
          {layout.majorMarksC[0]}
        </text>
        <text
          x={maxLabelPos.x}
          y={maxLabelPos.y + 3.5}
          className="font-telemetry tabular-nums"
          fontSize="9.5"
          textAnchor="middle"
          fill={thermal.rubyColor}
          opacity={0.62 + thermal.overheatIntensity * 0.28}
        >
          {layout.majorMarksC[2]}
        </text>
      </g>

      {/* Positioned symmetrically ~13-14px from right arc rim while keeping 3-digit values (e.g. 135 °C) unclipped */}
      <g transform="translate(346, 449)" data-testid="dual-thermal-atf-readout">
        {glowEnabled && isDark && (
          <circle
            cx="9"
            cy="10"
            r="11.5"
            fill={rgbToCss(thermal.rgb, thermal.isCritical ? 0.36 : 0.14)}
            className={thermal.isCritical ? 'dual-thermal-crit-pulse' : undefined}
            aria-hidden="true"
          />
        )}
        <g
          aria-hidden="true"
          stroke={thermal.color}
          fill="none"
          strokeWidth="1.35"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={thermal.isCritical ? 'dual-thermal-icon-pulse' : undefined}
        >
          <circle cx="9" cy="10" r="6.2" />
          <path d="M 9 1.6 V 3.4 M 9 16.6 V 18.4 M 0.6 10 H 2.4 M 15.6 10 H 17.4" strokeWidth="1.65" />
          <path d="M 3.1 4.1 L 4.4 5.4 M 13.6 14.6 L 14.9 15.9 M 14.9 4.1 L 13.6 5.4 M 4.4 14.6 L 3.1 15.9" strokeWidth="1.5" />
          <path d="M 9 6.2 V 11.4" strokeWidth="1.45" />
          <circle cx="9" cy="12.2" r="1.6" fill={thermal.color} stroke="none" />
        </g>

        <text x="23" y="15.5" className="font-ui" textAnchor="start">
          <tspan
            fontSize="12"
            fontWeight="600"
            letterSpacing="0.08em"
            fill={thermal.color}
            opacity={0.9}
          >
            АКПП
          </tspan>
          <tspan
            dx="6"
            className="font-telemetry tabular-nums"
            fontSize="22.5"
            fill={readoutTextColor}
            style={readoutFontStyle}
          >
            {displayTempC}
          </tspan>
          <tspan
            dx="2.5"
            className="font-ui"
            fontSize="12.5"
            fontWeight="600"
            fill={thermal.isCritical ? thermal.rubyColor : 'var(--text-secondary)'}
            opacity={0.78}
          >
            °C
          </tspan>
        </text>
      </g>
    </g>
  );
}

export function DashDualDials({
  telemetry,
  engineHours,
  settings,
  resolvedTheme,
}: DashDualDialsProps) {
  const uid = useId().replace(/:/g, '');
  const id = (name: string) => `${uid}-${name}`;
  const isDark = resolvedTheme === 'dark';
  const isEcuLive = useContext(EcuLiveDataContext) ?? true;
  const availability = telemetry.availableFields;
  const hasCoolantData =
    isEcuLive &&
    Number.isFinite(telemetry.coolantTempC) &&
    (availability ? Boolean(availability.coolantTempC) : true);
  const hasAtfData =
    isEcuLive &&
    Number.isFinite(telemetry.atfTempC) &&
    (availability ? Boolean(availability.atfTempC) : true);
  const hasSelectorData =
    isEcuLive && (availability ? Boolean(availability.selector) : true);
  const hasLoadData =
    isEcuLive &&
    Number.isFinite(telemetry.engineLoadPct) &&
    (availability ? Boolean(availability.engineLoadPct) : true);
  const hasVoltageData =
    isEcuLive &&
    Number.isFinite(telemetry.ecuVoltage) &&
    telemetry.ecuVoltage > 0;

  const metrics = useMemo(
    () => computeFullscreenMetrics(telemetry, engineHours, settings),
    [telemetry, engineHours, settings],
  );
  const gearTone = getGearModeTone(telemetry.selector);

  const skipCeremonyRef = useRef<boolean>(shouldSkipWelcomeCeremony());

  // Spring states for silky 60 FPS mechanical-servo inertia (engineHoursPct excluded to avoid 1 Hz rAF wakeups)
  const springsRef = useRef<{
    speed: SpringState;
    rpm: SpringState;
    load: SpringState;
    coolantTempC: SpringState;
    atfTempC: SpringState;
  }>({
    speed: createSpringState(metrics.speedRatio),
    rpm: createSpringState(metrics.rpmRatio),
    load: createSpringState(metrics.loadPct),
    coolantTempC: createSpringState(telemetry.coolantTempC),
    atfTempC: createSpringState(telemetry.atfTempC),
  });

  const targetsRef = useRef({
    speedRatio: metrics.speedRatio,
    rpmRatio: metrics.rpmRatio,
    loadPct: metrics.loadPct,
    coolantTempC: telemetry.coolantTempC,
    atfTempC: telemetry.atfTempC,
  });

  targetsRef.current = {
    speedRatio: metrics.speedRatio,
    rpmRatio: metrics.rpmRatio,
    loadPct: metrics.loadPct,
    coolantTempC: telemetry.coolantTempC,
    atfTempC: telemetry.atfTempC,
  };

  const ceremonyStartRef = useRef<number | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number | null>(null);

  const [visual, setVisual] = useState<SmoothedVisualState>(() => ({
    speedRatio: metrics.speedRatio,
    rpmRatio: metrics.rpmRatio,
    loadPct: metrics.loadPct,
    coolantTempC: telemetry.coolantTempC,
    atfTempC: telemetry.atfTempC,
    ceremonyElapsedMs: skipCeremonyRef.current ? WELCOME_CEREMONY_DURATION_MS : 0,
  }));

  // Gear shift & selector change micro-animation pulse key
  const prevGearKeyRef = useRef<string>(
    hasSelectorData ? `${telemetry.selector}-${metrics.gear.primary}` : 'nodata',
  );
  const [gearShiftSeq, setGearShiftSeq] = useState(0);

  useEffect(() => {
    if (!hasSelectorData) {
      prevGearKeyRef.current = 'nodata';
      return;
    }
    const nextKey = `${telemetry.selector}-${metrics.gear.primary}`;
    if (nextKey !== prevGearKeyRef.current) {
      prevGearKeyRef.current = nextKey;
      setGearShiftSeq((s) => s + 1);
    }
  }, [hasSelectorData, telemetry.selector, metrics.gear.primary]);

  // Persistent 60 FPS Spring-Damper + Welcome Ceremony runner (never tears down on telemetry ticks)
  const mountedRef = useRef(true);
  const startLoopRef = useRef<() => void>(() => {});

  useEffect(() => {
    mountedRef.current = true;

    const tick = (now: number) => {
      if (!mountedRef.current) return;

      if (ceremonyStartRef.current === null) {
        ceremonyStartRef.current = now;
      }
      const elapsedMs = skipCeremonyRef.current
        ? WELCOME_CEREMONY_DURATION_MS
        : now - ceremonyStartRef.current;

      const dtSec =
        lastFrameRef.current === null ? 1 / 60 : (now - lastFrameRef.current) / 1000;
      lastFrameRef.current = now;

      const targets = targetsRef.current;
      const sp = springsRef.current;

      const sRes = stepSpring(sp.speed, targets.speedRatio, dtSec, NEEDLE_SPRING_CONFIG);
      const rRes = stepSpring(sp.rpm, targets.rpmRatio, dtSec, NEEDLE_SPRING_CONFIG);
      const lRes = stepSpring(sp.load, targets.loadPct, dtSec, BAR_SPRING_CONFIG);
      const cRes = stepSpring(sp.coolantTempC, targets.coolantTempC, dtSec, THERMAL_SPRING_CONFIG);
      const aRes = stepSpring(sp.atfTempC, targets.atfTempC, dtSec, THERMAL_SPRING_CONFIG);

      sp.speed = sRes.next;
      sp.rpm = rRes.next;
      sp.load = lRes.next;
      sp.coolantTempC = cRes.next;
      sp.atfTempC = aRes.next;

      const ceremonyDone = elapsedMs >= WELCOME_CEREMONY_DURATION_MS;
      const allSettled =
        ceremonyDone &&
        sRes.settled &&
        rRes.settled &&
        lRes.settled &&
        cRes.settled &&
        aRes.settled;

      setVisual({
        speedRatio: Math.max(0, Math.min(1, sp.speed.value)),
        rpmRatio: Math.max(0, Math.min(1, sp.rpm.value)),
        loadPct: Math.max(0, Math.min(100, sp.load.value)),
        coolantTempC: sp.coolantTempC.value,
        atfTempC: sp.atfTempC.value,
        ceremonyElapsedMs: ceremonyDone ? WELCOME_CEREMONY_DURATION_MS : elapsedMs,
      });

      if (!allSettled) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      } else {
        rafIdRef.current = null;
        lastFrameRef.current = null;
      }
    };

    const ensureLoop = () => {
      if (!mountedRef.current) return;
      if (rafIdRef.current === null) {
        lastFrameRef.current = null;
        rafIdRef.current = window.requestAnimationFrame(tick);
      }
    };

    startLoopRef.current = ensureLoop;
    ensureLoop();

    return () => {
      mountedRef.current = false;
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  // Wake the persistent spring loop only when live gauge targets update (not on 1s engine-hours tick)
  useEffect(() => {
    startLoopRef.current();
  }, [
    metrics.speedRatio,
    metrics.rpmRatio,
    metrics.loadPct,
    telemetry.coolantTempC,
    telemetry.atfTempC,
  ]);

  const ceremony = evaluateWelcomeCeremony(
    visual.ceremonyElapsedMs,
    skipCeremonyRef.current,
  );

  // Blend needle positions smoothly between Welcome Ceremony sweep and spring-damped live telemetry
  const displaySpeedRatio =
    ceremony.sweepOverrideRatio === null
      ? visual.speedRatio
      : lerp(ceremony.sweepOverrideRatio, visual.speedRatio, ceremony.liveBlend);

  const displayRpmRatio =
    ceremony.sweepOverrideRatio === null
      ? visual.rpmRatio
      : lerp(ceremony.sweepOverrideRatio, visual.rpmRatio, ceremony.liveBlend);

  const displaySpeedKmh = displaySpeedRatio * FULLSCREEN_MAX_SPEED;
  const displayRpmK = displayRpmRatio * 8;
  const displayRpmRaw = displayRpmRatio * 8000;

  // Dynamic RPM / Load ambient & optical lighting mood
  const mood = useMemo(
    () =>
      computeDualDialsMood(
        ceremony.isComplete ? displayRpmRaw : metrics.rpm,
        visual.loadPct,
        settings.accentTheme,
        isDark,
      ),
    [ceremony.isComplete, displayRpmRaw, metrics.rpm, visual.loadPct, settings.accentTheme, isDark],
  );

  const voltageColor =
    !hasVoltageData
      ? 'var(--text-muted)'
      : metrics.voltageStatus.level === 'normal'
        ? 'var(--text-primary)'
        : toneColorForLevel(metrics.voltageStatus.level);

  const voltageDotColor = hasVoltageData
    ? toneColorForLevel(metrics.voltageStatus.level)
    : 'var(--text-muted)';

  const voltageStatusLabel = hasVoltageData
    ? metrics.voltageStatus.label
    : 'Нет данных';

  const loadColor =
    metrics.loadTone === 'normal'
      ? rgbToCss(mood.accentRgb)
      : toneColorForLoad(metrics.loadTone);

  const hoursColor =
    metrics.engineHoursStatus.level === 'normal'
      ? 'var(--accent)'
      : toneColorForLevel(metrics.engineHoursStatus.level);

  // Dynamic angles
  const speedAngle = DUAL_DIAL_START_DEG + displaySpeedRatio * DUAL_DIAL_SWEEP_DEG;
  const rpmAngle = DUAL_DIAL_START_DEG + displayRpmRatio * DUAL_DIAL_SWEEP_DEG;

  const speedTrailSegments = useMemo(
    () => buildTrailArcSegments(speedAngle, DUAL_DIAL_START_DEG, 48, 10),
    [speedAngle],
  );
  const rpmTrailSegments = useMemo(
    () => buildTrailArcSegments(rpmAngle, DUAL_DIAL_START_DEG, 48, 10),
    [rpmAngle],
  );

  const glowEnabled = settings.rpmGlow;
  const accentCss = rgbToCss(mood.accentRgb);
  const coreCss = rgbToCss(mood.coreRgb);
  const ambientCss = rgbToCss(mood.ambientRgb);
  const rubyCss = rgbToCss(mood.rubyRgb);
  const rpmPointerCss =
    displayRpmRaw >= 6550 || metrics.isRedline ? rubyCss : accentCss;

  // Dynamic ambient stage lighting behind the twin wells
  const ambientPoolOpacity = isDark
    ? (0.14 + mood.sportBlend * 0.14 + mood.shiftLightIntensity * 0.08) * ceremony.bezelWake
    : (0.05 + mood.sportBlend * 0.05) * ceremony.bezelWake;

  const glassDividerColor = isDark
    ? rgbToCss(mood.ambientRgb, 0.28 + mood.sportBlend * 0.22)
    : rgbToCss(mood.ambientRgb, 0.24 + mood.sportBlend * 0.14);

  const activeSelectorIndex = hasSelectorData
    ? SELECTORS.indexOf(telemetry.selector)
    : -1;
  const isCustomTelemetryFont = settings.telemetryFont.startsWith('custom-');
  const customFontFallbackStyle: CSSProperties | undefined = isCustomTelemetryFont
    ? ({
        fontFamily: TT_FORS_CSS_FAMILY,
        '--font-telemetry': TT_FORS_CSS_FAMILY,
        '--telemetry-weight': '700',
      } as CSSProperties)
    : undefined;

  return (
    <section
      data-testid="dash-variant-dual-dials"
      data-ceremony={ceremony.isComplete ? 'ready' : 'running'}
      data-mood={mood.sportBlend > 0.35 ? 'sport' : 'cruise'}
      data-shift-light={mood.isShiftPulseActive ? 'active' : 'idle'}
      aria-label="Дашборд Вариант 3: Два Колодца Hyundai / Genesis"
      className="relative grid h-full w-full grid-cols-1 items-center gap-2 overflow-hidden px-4 py-2 select-none md:grid-cols-[1fr_minmax(196px,244px)_1fr] md:gap-4 md:px-7 md:py-3 [@media(max-height:640px)]:py-1.5"
      style={{
        background: isDark
          ? 'radial-gradient(ellipse 85% 92% at 50% 48%, #0c111a 0%, #070a10 64%, #04060a 100%)'
          : 'radial-gradient(ellipse 90% 90% at 50% 48%, #eef3f8 0%, #e4ebf2 68%, #dae2ec 100%)',
      }}
    >
      {/* Dynamic Telemetry-Responsive Ambient Cockpit Glow Pools (GPU opacity/color) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
        style={{
          opacity: ambientPoolOpacity,
          transition: 'opacity 240ms ease-out',
        }}
      >
        <div
          className="absolute top-1/2 left-[22%] h-[460px] w-[460px] -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{
            background: `radial-gradient(circle, ${rgbToCss(mood.ambientRgb, 0.58)} 0%, ${rgbToCss(mood.ambientRgb, 0.16)} 44%, transparent 72%)`,
          }}
        />
        <div
          className="absolute top-1/2 right-[22%] h-[460px] w-[460px] translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{
            background: `radial-gradient(circle, ${rgbToCss(
              mood.redlineProximity > 0.5 ? mood.rubyRgb : mood.ambientRgb,
              0.64,
            )} 0%, ${rgbToCss(mood.ambientRgb, 0.18)} 46%, transparent 72%)`,
          }}
        />
      </div>

      {/* LEFT CIRCULAR DIAL: SPEED + COOLANT OUTER ARC */}
      <div
        className="relative z-10 flex h-full min-h-0 items-center justify-center"
        style={{
          opacity: 0.25 + ceremony.bezelWake * 0.75,
          transform: `scale(${0.985 + ceremony.bezelWake * 0.015})`,
        }}
      >
        <svg
          viewBox="0 0 480 480"
          className="h-full max-h-[680px] w-full max-w-[680px] overflow-visible"
          role="img"
          aria-label={`Спидометр ${metrics.speedKmh} км/ч, температура ОЖ ${hasCoolantData ? `${metrics.coolantTempC} °C` : 'нет данных'}`}
        >
          <defs>
            <filter id={id('needle-glow-l')} x="-35%" y="-35%" width="170%" height="170%">
              <feGaussianBlur stdDeviation="3.2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <linearGradient id={id('needle-body-l')} x1="0%" y1="50%" x2="100%" y2="50%">
              <stop offset="0%" stopColor={accentCss} stopOpacity="0.88" />
              <stop offset="68%" stopColor={coreCss} stopOpacity="0.98" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="1" />
            </linearGradient>
          </defs>

          {/* Outer Ambient Ring Corona behind Metallic Bezel */}
          {glowEnabled && (
            <circle
              cx="240"
              cy="240"
              r="204"
              fill="none"
              stroke={ambientCss}
              strokeWidth="6"
              opacity={isDark ? (0.14 + mood.sportBlend * 0.18) * ceremony.bezelWake : 0.07}
            />
          )}

          {/* Memoized 3D Brushed Titanium Bezel, AO Bowl & OLED Micro-Texture */}
          <DualDialChrome uid={uid} side="left" isDark={isDark} />

          {/* Curved LED Sweep Trail (Outer Scale Sector Fan behind needle) */}
          {glowEnabled && speedTrailSegments.length > 0 && (
            <g opacity={ceremony.scaleWake}>
              {speedTrailSegments.map((seg) => (
                <path
                  key={`st-o-${seg.index}`}
                  d={describeSvgArc(240, 240, 152, seg.startDeg, seg.endDeg)}
                  fill="none"
                  stroke={accentCss}
                  strokeWidth={62 * (0.72 + seg.widthFactor * 0.28)}
                  opacity={seg.opacity * (isDark ? 0.14 : 0.08)}
                />
              ))}
              {speedTrailSegments.map((seg) => (
                <path
                  key={`st-r-${seg.index}`}
                  d={describeSvgArc(240, 240, 186, seg.startDeg, seg.endDeg)}
                  fill="none"
                  stroke={coreCss}
                  strokeWidth={2.6 * seg.widthFactor}
                  strokeLinecap="round"
                  opacity={seg.opacity * (isDark ? 0.58 : 0.34)}
                />
              ))}
            </g>
          )}

          {/* Speed Scale Ticks with Localized Optical Needle Illumination */}
          <g opacity={ceremony.scaleWake}>
            {SPEED_TICKS.map((tick) => {
              const lit = tick.val <= displaySpeedKmh + 0.5;
              const proximity = computeScaleProximity(tick.deg, speedAngle, 12);
              const baseOpacity = lit ? 0.92 : tick.isMajor ? 0.68 : 0.36;
              const finalOpacity = Math.min(1, baseOpacity + proximity * 0.45);
              return (
                <g key={tick.val}>
                  {glowEnabled && isDark && proximity > 0.22 && (
                    <line
                      x1={tick.p1.x}
                      y1={tick.p1.y}
                      x2={tick.p2.x}
                      y2={tick.p2.y}
                      stroke={accentCss}
                      strokeWidth={tick.isMajor ? 6.2 : 3.4}
                      strokeLinecap="round"
                      opacity={proximity * 0.38}
                    />
                  )}
                  <line
                    x1={tick.p1.x}
                    y1={tick.p1.y}
                    x2={tick.p2.x}
                    y2={tick.p2.y}
                    stroke={
                      proximity > 0.52
                        ? isDark
                          ? '#ffffff'
                          : accentCss
                        : lit
                          ? accentCss
                          : 'var(--text-muted)'
                    }
                    strokeWidth={(tick.isMajor ? 2.4 : 1.15) + proximity * 0.65}
                    strokeLinecap="round"
                    opacity={finalOpacity}
                  />
                </g>
              );
            })}

            {/* Major Speed Numerals (0..240) with Localized Needle Bleed Highlight */}
            {SPEED_LABELS.map((item) => {
              const lit = item.val <= displaySpeedKmh + 1;
              const proximity = computeScaleProximity(item.deg, speedAngle, 11);
              return (
                <g key={item.val} style={customFontFallbackStyle}>
                  {glowEnabled && isDark && proximity > 0.28 && (
                    <text
                      aria-hidden="true"
                      x={item.pos.x}
                      y={item.pos.y + 5}
                      className="font-telemetry"
                      fontSize={15 + proximity * 1.6}
                      textAnchor="middle"
                      fill={accentCss}
                      opacity={proximity * 0.42}
                      filter={`url(#${id('needle-glow-l')})`}
                    >
                      {item.val}
                    </text>
                  )}
                  <text
                    x={item.pos.x}
                    y={item.pos.y + 5}
                    className="font-telemetry"
                    fontSize={15 + proximity * 1.4}
                    textAnchor="middle"
                    fill={
                      proximity > 0.45
                        ? isDark
                          ? '#ffffff'
                          : accentCss
                        : lit
                          ? 'var(--text-primary)'
                          : 'var(--text-secondary)'
                    }
                    opacity={lit ? 0.96 : 0.62 + proximity * 0.38}
                  >
                    {item.val}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Inner Recessed Track Ring & Layered Luminous Speed Arc */}
          <path
            d={describeSvgArc(240, 240, 102, DUAL_DIAL_START_DEG, DUAL_DIAL_END_DEG)}
            fill="none"
            stroke={isDark ? '#05080f' : '#cbd5e1'}
            strokeWidth="11.5"
            strokeLinecap="round"
          />
          <path
            d={describeSvgArc(240, 240, 102, DUAL_DIAL_START_DEG, DUAL_DIAL_END_DEG)}
            fill="none"
            stroke="var(--rpm-track)"
            strokeWidth="7.8"
            strokeLinecap="round"
          />
          {displaySpeedRatio > 0.004 && (
            <>
              {glowEnabled && isDark && (
                <path
                  d={describeSvgArc(240, 240, 102, DUAL_DIAL_START_DEG, speedAngle)}
                  fill="none"
                  stroke={accentCss}
                  strokeWidth="18"
                  strokeLinecap="round"
                  opacity="0.18"
                />
              )}
              <path
                d={describeSvgArc(240, 240, 102, DUAL_DIAL_START_DEG, speedAngle)}
                fill="none"
                stroke={accentCss}
                strokeWidth="8"
                strokeLinecap="round"
                opacity={0.86}
              />
              {/* Brightened comet head along inner ring trailing the needle */}
              {speedTrailSegments.map((seg) => (
                <path
                  key={`st-i-${seg.index}`}
                  d={describeSvgArc(240, 240, 102, seg.startDeg, seg.endDeg)}
                  fill="none"
                  stroke={coreCss}
                  strokeWidth={3.8 * seg.widthFactor}
                  strokeLinecap="round"
                  opacity={seg.opacity * (isDark ? 0.85 : 0.5)}
                />
              ))}
            </>
          )}

          {/* Physically Tangible GPU-Rotated Optical Needle Assembly */}
          <g
            style={{
              transform: `rotate(${speedAngle}deg)`,
              transformOrigin: '240px 240px',
              willChange: 'transform',
            }}
            opacity={ceremony.bezelWake}
          >
            {/* Soft optical bloom aura */}
            {glowEnabled && (
              <path
                d="M 332 234.5 L 427 238.5 L 427 241.5 L 332 245.5 Z"
                fill={accentCss}
                opacity={isDark ? 0.34 : 0.18}
                filter={`url(#${id('needle-glow-l')})`}
              />
            )}
            {/* Tapered polycarbonate needle blade */}
            <polygon
              points="333,237.4 426.5,239.1 426.5,240.9 333,242.6"
              fill={`url(#${id('needle-body-l')})`}
            />
            {/* Incandescent white optical fiber spine */}
            <line
              x1="335"
              y1="240"
              x2="425.5"
              y2="240"
              stroke="#ffffff"
              strokeWidth="1.25"
              strokeLinecap="round"
              opacity={isDark ? 0.96 : 0.78}
            />
            {/* Glowing pivot collar seated on inner ring */}
            <circle cx="342" cy="240" r="6.5" fill={accentCss} opacity={isDark ? 0.35 : 0.2} />
            <circle cx="342" cy="240" r="3.4" fill={coreCss} />
            <circle cx="342" cy="240" r="1.5" fill="#ffffff" />
          </g>

          {/* Center Speed Digital Readout (0.2s glance legibility, tabular-nums) */}
          <g opacity={0.35 + ceremony.centerReveal * 0.65}>
            <text
              x="240"
              y="256"
              className="font-telemetry tabular-nums"
              fontSize="74"
              textAnchor="middle"
              fill="var(--text-primary)"
              letterSpacing="-0.02em"
              style={
                isDark
                  ? { textShadow: `0 0 26px ${rgbToCss(mood.ambientRgb, 0.2)}` }
                  : undefined
              }
            >
              {metrics.speedKmh}
            </text>
            <text
              x="240"
              y="290"
              className="font-ui"
              fontSize="18"
              fontWeight="600"
              textAnchor="middle"
              fill="var(--text-secondary)"
            >
              км/ч
            </text>
          </g>

          {/* Anti-Reflective Sapphire Crystal Overlay (sits above dial face) */}
          <DualDialSapphireGlass uid={uid} side="left" isDark={isDark} />

          {/* Outer Lower-Left Recessed OEM Coolant Sub-Gauge */}
          {hasCoolantData ? (
            <DualThermalArc
              uid={uid}
              kind="coolant"
              smoothedTempC={visual.coolantTempC}
              displayTempC={metrics.coolantTempC}
              warnC={settings.coolantWarnC}
              reveal={ceremony.thermalReveal}
              isDark={isDark}
              glowEnabled={glowEnabled}
              readoutFontStyle={customFontFallbackStyle}
            />
          ) : (
            <StandbyDualThermalArc
              uid={uid}
              kind="coolant"
              reveal={ceremony.thermalReveal}
              isDark={isDark}
              readoutFontStyle={customFontFallbackStyle}
            />
          )}
        </svg>
      </div>

      {/* CENTER VERTICAL TELEMETRY COLUMN */}
      <div
        className="relative z-10 flex h-full max-h-[620px] flex-col justify-between overflow-hidden rounded-[22px] px-4 py-3.5 text-center md:px-5 md:py-4 [@media(max-height:640px)]:px-3.5 [@media(max-height:640px)]:py-2"
        style={{
          opacity: ceremony.centerReveal,
          transform: `translateY(${(1 - ceremony.centerReveal) * 10}px)`,
          background: isDark
            ? 'radial-gradient(ellipse 96% 64% at 50% 42%, rgba(20, 29, 44, 0.76) 0%, rgba(11, 16, 26, 0.86) 56%, rgba(6, 9, 15, 0.94) 100%)'
            : 'radial-gradient(ellipse 96% 64% at 50% 42%, rgba(248, 251, 255, 0.92) 0%, rgba(232, 239, 248, 0.94) 58%, rgba(215, 225, 238, 0.96) 100%)',
          border: isDark
            ? '1px solid rgba(148, 163, 184, 0.14)'
            : '1px solid rgba(100, 116, 139, 0.28)',
          boxShadow: isDark
            ? 'inset 0 2px 20px rgba(0, 0, 0, 0.82), inset 0 -2px 16px rgba(0, 0, 0, 0.68), inset 0 1px 0 rgba(219, 234, 254, 0.1), 0 1px 0 rgba(255, 255, 255, 0.04)'
            : 'inset 0 2.5px 14px rgba(15, 23, 42, 0.13), inset 0 -2px 10px rgba(15, 23, 42, 0.07), inset 0 1px 0 rgba(255, 255, 255, 0.78), 0 1px 0 rgba(255, 255, 255, 0.9)',
        }}
      >
        {/* Subtle Anti-Reflective Cockpit Glass Sheen */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[36%]"
          style={{
            background: isDark
              ? 'linear-gradient(180deg, rgba(219, 234, 254, 0.045) 0%, rgba(186, 214, 248, 0.014) 52%, transparent 100%)'
              : 'linear-gradient(180deg, rgba(255, 255, 255, 0.52) 0%, rgba(255, 255, 255, 0.14) 52%, transparent 100%)',
          }}
        />

        {/* Top & Bottom Machined Hairline Bevel Rims */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-7 top-0 h-px"
          style={{
            background: isDark
              ? `linear-gradient(90deg, transparent 0%, ${glassDividerColor} 28%, rgba(226, 238, 255, 0.36) 50%, ${glassDividerColor} 72%, transparent 100%)`
              : 'linear-gradient(90deg, transparent 0%, rgba(100, 116, 139, 0.28) 26%, rgba(255, 255, 255, 0.95) 50%, rgba(100, 116, 139, 0.28) 74%, transparent 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-7 bottom-0 h-px"
          style={{
            background: isDark
              ? `linear-gradient(90deg, transparent 0%, ${glassDividerColor} 28%, rgba(226, 238, 255, 0.22) 50%, ${glassDividerColor} 72%, transparent 100%)`
              : 'linear-gradient(90deg, transparent 0%, rgba(100, 116, 139, 0.24) 26%, rgba(71, 85, 105, 0.32) 50%, rgba(100, 116, 139, 0.24) 74%, transparent 100%)',
          }}
        />

        {/* Left Volumetric Chamfered Groove Divider (Desktop) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-6 left-0 hidden w-[1.5px] md:block"
          style={{
            background: isDark
              ? 'linear-gradient(180deg, transparent 0%, rgba(2, 4, 8, 0.92) 14%, rgba(2, 4, 8, 0.98) 50%, rgba(2, 4, 8, 0.92) 86%, transparent 100%)'
              : 'linear-gradient(180deg, transparent 0%, rgba(15, 23, 42, 0.18) 14%, rgba(15, 23, 42, 0.28) 50%, rgba(15, 23, 42, 0.18) 86%, transparent 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-6 left-[1.5px] hidden w-px md:block"
          style={{
            background: isDark
              ? `linear-gradient(180deg, transparent 0%, ${glassDividerColor} 16%, rgba(226, 238, 255, 0.44) 50%, ${glassDividerColor} 84%, transparent 100%)`
              : 'linear-gradient(180deg, transparent 0%, rgba(255, 255, 255, 0.72) 16%, rgba(255, 255, 255, 0.98) 50%, rgba(255, 255, 255, 0.72) 84%, transparent 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-6 left-[2.5px] hidden w-[8px] md:block"
          style={{
            background: isDark
              ? 'linear-gradient(90deg, rgba(0, 0, 0, 0.34) 0%, transparent 100%)'
              : 'linear-gradient(90deg, rgba(15, 23, 42, 0.065) 0%, transparent 100%)',
          }}
        />

        {/* Right Volumetric Chamfered Groove Divider (Desktop) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-6 right-0 hidden w-[1.5px] md:block"
          style={{
            background: isDark
              ? 'linear-gradient(180deg, transparent 0%, rgba(2, 4, 8, 0.92) 14%, rgba(2, 4, 8, 0.98) 50%, rgba(2, 4, 8, 0.92) 86%, transparent 100%)'
              : 'linear-gradient(180deg, transparent 0%, rgba(15, 23, 42, 0.18) 14%, rgba(15, 23, 42, 0.28) 50%, rgba(15, 23, 42, 0.18) 86%, transparent 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-6 right-[1.5px] hidden w-px md:block"
          style={{
            background: isDark
              ? `linear-gradient(180deg, transparent 0%, ${glassDividerColor} 16%, rgba(226, 238, 255, 0.44) 50%, ${glassDividerColor} 84%, transparent 100%)`
              : 'linear-gradient(180deg, transparent 0%, rgba(255, 255, 255, 0.72) 16%, rgba(255, 255, 255, 0.98) 50%, rgba(255, 255, 255, 0.72) 84%, transparent 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-6 right-[2.5px] hidden w-[8px] md:block"
          style={{
            background: isDark
              ? 'linear-gradient(270deg, rgba(0, 0, 0, 0.34) 0%, transparent 100%)'
              : 'linear-gradient(270deg, rgba(15, 23, 42, 0.065) 0%, transparent 100%)',
          }}
        />

        {/* SECTION 1: Gear + P R N D with Crisp Shift Micro-Animation */}
        <div className="relative flex flex-1 flex-col items-center justify-center gap-2.5 py-1 [@media(max-height:640px)]:gap-1 [@media(max-height:640px)]:py-0.5">
          {/* Specular optical flare on gear shift */}
          {hasSelectorData && gearShiftSeq > 0 && (
            <div
              key={`flare-${gearShiftSeq}`}
              aria-hidden="true"
              className="dual-gear-flare pointer-events-none absolute top-1/2 left-1/2 h-16 w-28 -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{
                background: `radial-gradient(ellipse at center, ${rgbToCss(
                  telemetry.selector === 'R' ? mood.rubyRgb : mood.ambientRgb,
                  isDark ? 0.55 : 0.26,
                )} 0%, transparent 72%)`,
              }}
            />
          )}

          <span
            key={`gear-${hasSelectorData ? gearShiftSeq : 'nodata'}`}
            data-testid="dual-dials-gear"
            className={`font-telemetry tabular-nums relative text-[clamp(3rem,4.8vw,4.35rem)] leading-none tracking-tight [@media(max-height:640px)]:text-[2.55rem] ${
              hasSelectorData && gearShiftSeq > 0 ? 'dual-gear-pop' : ''
            }`}
            style={{
              color: !hasSelectorData
                ? 'var(--text-muted)'
                : telemetry.selector === 'R'
                  ? gearTone.colorVar
                  : mood.isShiftPulseActive
                    ? rubyCss
                    : 'var(--text-primary)',
              textShadow: !hasSelectorData
                ? undefined
                : isDark
                  ? `0 4px 12px rgba(0, 0, 0, 0.72), 0 0 24px ${rgbToCss(
                      telemetry.selector === 'R' || mood.isShiftPulseActive
                        ? mood.rubyRgb
                        : mood.ambientRgb,
                      0.32,
                    )}`
                  : '0 2px 6px rgba(15, 23, 42, 0.18), 0 1px 0 rgba(255, 255, 255, 0.9)',
            }}
          >
            {hasSelectorData ? metrics.gear.primary : '—'}
          </span>

          {/* P R N D Selector Strip inside Recessed Optical Rail with Active Tile */}
          <div
            className="inline-flex items-center rounded-xl p-1"
            style={{
              backgroundColor: isDark ? 'rgba(5, 8, 14, 0.72)' : 'rgba(203, 214, 229, 0.72)',
              boxShadow: isDark
                ? 'inset 0 2px 5px rgba(0, 0, 0, 0.85), inset 0 -1px 0 rgba(226, 238, 255, 0.08)'
                : 'inset 0 1.5px 4px rgba(15, 23, 42, 0.16), inset 0 -1px 0 rgba(255, 255, 255, 0.9)',
              ...(customFontFallbackStyle ?? {}),
            }}
          >
            <div className="relative flex items-center gap-1.5">
              {/* Smooth GPU-sliding recessed active tile with bottom luminous accent */}
              {activeSelectorIndex >= 0 && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 left-0 h-7 w-8 rounded-lg transition-transform duration-200 ease-out"
                  style={{
                    transform: `translateX(${activeSelectorIndex * 38}px)`,
                    background: isDark
                      ? 'linear-gradient(180deg, rgba(16, 24, 38, 0.96) 0%, rgba(11, 17, 28, 0.98) 100%)'
                      : 'linear-gradient(180deg, rgba(229, 238, 248, 0.96) 0%, rgba(246, 250, 255, 0.98) 100%)',
                    boxShadow: isDark
                      ? `inset 0 2px 5px rgba(0, 0, 0, 0.78), inset 0 0 0 1px ${rgbToCss(
                          telemetry.selector === 'R' ? mood.rubyRgb : mood.ambientRgb,
                          0.38,
                        )}, 0 1px 0 rgba(226, 238, 255, 0.08)`
                      : `inset 0 1.5px 3.5px rgba(15, 23, 42, 0.16), inset 0 0 0 1px ${rgbToCss(
                          telemetry.selector === 'R' ? mood.rubyRgb : mood.ambientRgb,
                          0.36,
                        )}, 0 1px 0 rgba(255, 255, 255, 0.92)`,
                  }}
                >
                  {/* Crisp luminous bottom bar inside active tile */}
                  <span
                    className="absolute bottom-[2px] left-1/2 h-[2.5px] w-5 -translate-x-1/2 rounded-full"
                    style={{
                      backgroundColor:
                        telemetry.selector === 'D' ? accentCss : gearTone.colorVar,
                      boxShadow: isDark
                        ? `0 0 8px ${telemetry.selector === 'D' ? accentCss : gearTone.colorVar}, 0 -1px 4px ${telemetry.selector === 'D' ? accentCss : gearTone.colorVar}`
                        : `0 0 5px color-mix(in srgb, ${telemetry.selector === 'D' ? accentCss : gearTone.colorVar} 50%, transparent)`,
                    }}
                  />
                </div>
              )}

              {SELECTORS.map((sel) => {
                const active = hasSelectorData && telemetry.selector === sel;
                return (
                  <span
                    key={sel}
                    className="font-telemetry relative z-10 flex h-7 w-8 items-center justify-center pb-0.5 text-[15px] font-bold"
                    style={{
                      color: active
                        ? 'var(--text-primary)'
                        : isDark
                          ? 'rgba(174, 190, 212, 0.76)'
                          : 'rgba(51, 65, 85, 0.82)',
                    }}
                  >
                    {sel}
                  </span>
                );
              })}
            </div>
          </div>
        </div>

        {/* Recessed Machined Horizontal Divider 1 */}
        <div aria-hidden="true" className="relative w-full shrink-0 py-[1px]">
          <div
            className="h-px w-full"
            style={{
              background: isDark
                ? 'linear-gradient(90deg, transparent 0%, rgba(2, 4, 8, 0.92) 22%, rgba(2, 4, 8, 0.98) 50%, rgba(2, 4, 8, 0.92) 78%, transparent 100%)'
                : 'linear-gradient(90deg, transparent 0%, rgba(15, 23, 42, 0.16) 22%, rgba(15, 23, 42, 0.24) 50%, rgba(15, 23, 42, 0.16) 78%, transparent 100%)',
            }}
          />
          <div
            className="h-px w-full"
            style={{
              background: isDark
                ? `linear-gradient(90deg, transparent 0%, ${glassDividerColor} 24%, rgba(226, 238, 255, 0.34) 50%, ${glassDividerColor} 76%, transparent 100%)`
                : 'linear-gradient(90deg, transparent 0%, rgba(255, 255, 255, 0.76) 24%, rgba(255, 255, 255, 0.98) 50%, rgba(255, 255, 255, 0.76) 76%, transparent 100%)',
            }}
          />
        </div>

        {/* SECTION 2: Engine Load with Recessed Optical Channel Bar */}
        <div className="flex flex-1 flex-col items-center justify-center gap-1.5 py-1 [@media(max-height:640px)]:gap-0.5 [@media(max-height:640px)]:py-0.5">
          <span className="font-ui text-[11px] font-semibold tracking-[0.16em] text-[var(--text-secondary)] md:text-xs">
            НАГРУЗКА
          </span>
          <span
            data-testid="dual-dials-load-value"
            className="font-telemetry tabular-nums text-[2rem] leading-none md:text-[2.2rem] [@media(max-height:640px)]:text-[1.75rem]"
            style={{
              color: !hasLoadData
                ? 'var(--text-muted)'
                : metrics.loadTone === 'normal'
                  ? 'var(--text-primary)'
                  : loadColor,
              textShadow: !hasLoadData
                ? undefined
                : isDark
                  ? '0 2px 8px rgba(0, 0, 0, 0.65)'
                  : '0 1px 0 rgba(255, 255, 255, 0.85)',
              ...(customFontFallbackStyle ?? {}),
            }}
          >
            {hasLoadData ? `${metrics.loadPct}%` : '—'}
          </span>

          {/* Optical recessed load trough with 25/50/75% instrument micro-ticks */}
          <div className="mt-0.5 flex w-full flex-col gap-1">
            <div
              className="relative h-[11px] w-full overflow-hidden rounded-full"
              style={{
                backgroundColor: isDark ? '#05080e' : '#c6d2e2',
                border: isDark
                  ? '1px solid rgba(186, 214, 248, 0.13)'
                  : '1px solid rgba(15, 23, 42, 0.15)',
                boxShadow: isDark
                  ? 'inset 0 2.5px 5px rgba(0, 0, 0, 0.92), inset 0 -1px 0 rgba(226, 238, 255, 0.08)'
                  : 'inset 0 2px 4px rgba(15, 23, 42, 0.22), inset 0 -1px 0 rgba(255, 255, 255, 0.88)',
              }}
            >
              {/* Crisp 25/50/75% optical channel micro-notches */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-1/4 z-20 w-px"
                style={{
                  backgroundColor: isDark ? 'rgba(3, 5, 9, 0.68)' : 'rgba(255, 255, 255, 0.68)',
                }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-1/2 z-20 w-px"
                style={{
                  backgroundColor: isDark ? 'rgba(3, 5, 9, 0.76)' : 'rgba(255, 255, 255, 0.78)',
                }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-3/4 z-20 w-px"
                style={{
                  backgroundColor: isDark ? 'rgba(3, 5, 9, 0.68)' : 'rgba(255, 255, 255, 0.68)',
                }}
              />

              {/* Volumetric illuminated gradient fill + crisp luminous leading cap */}
              {(() => {
                const loadRatio = hasLoadData
                  ? Math.max(0, (visual.loadPct * ceremony.centerReveal) / 100)
                  : 0;
                const loadPctClamped = Math.min(100, loadRatio * 100);
                return (
                  <div
                    className="relative h-full overflow-hidden rounded-full"
                    style={{
                      width: loadRatio > 0.002 ? `max(9px, ${loadPctClamped.toFixed(2)}%)` : '0%',
                      opacity: loadRatio > 0.002 ? 1 : 0,
                      backgroundImage: isDark
                        ? `linear-gradient(180deg, rgba(255, 255, 255, 0.34) 0%, rgba(255, 255, 255, 0.04) 46%, rgba(0, 0, 0, 0.3) 100%), linear-gradient(90deg, color-mix(in srgb, ${loadColor} 66%, #07111f) 0%, ${loadColor} 74%, color-mix(in srgb, ${loadColor} 76%, #ffffff) 100%)`
                        : `linear-gradient(180deg, rgba(255, 255, 255, 0.44) 0%, rgba(255, 255, 255, 0.05) 50%, rgba(15, 23, 42, 0.16) 100%), linear-gradient(90deg, color-mix(in srgb, ${loadColor} 78%, #0f172a) 0%, ${loadColor} 78%, color-mix(in srgb, ${loadColor} 82%, #ffffff) 100%)`,
                      boxShadow:
                        isDark && glowEnabled
                          ? `0 0 12px ${loadColor}, inset 0 1px 0 rgba(255, 255, 255, 0.38)`
                          : 'inset 0 1px 0 rgba(255, 255, 255, 0.5)',
                    }}
                  >
                    {/* Crisp luminous optical leading edge */}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-[1px] right-[1px] bottom-[1px] w-[3px] rounded-full"
                      style={{
                        backgroundColor: isDark ? '#ffffff' : 'rgba(255, 255, 255, 0.92)',
                        opacity: loadRatio > 0.04 ? (isDark ? 0.94 : 0.85) : 0.65,
                        boxShadow: isDark
                          ? `0 0 8px #ffffff, 0 0 10px ${loadColor}`
                          : '0 0 4px rgba(255, 255, 255, 0.9)',
                      }}
                    />
                  </div>
                );
              })()}
            </div>

            {/* Delicate engraved graduation micro-ticks echoing main dials */}
            <div aria-hidden="true" className="relative h-1 w-full">
              <span
                className="absolute top-0 left-1/4 h-[3px] w-px -translate-x-1/2 rounded-full"
                style={{
                  backgroundColor: isDark
                    ? 'rgba(148, 163, 184, 0.34)'
                    : 'rgba(71, 85, 105, 0.38)',
                }}
              />
              <span
                className="absolute top-0 left-1/2 h-1 w-px -translate-x-1/2 rounded-full"
                style={{
                  backgroundColor: isDark
                    ? 'rgba(186, 206, 232, 0.5)'
                    : 'rgba(51, 65, 85, 0.52)',
                }}
              />
              <span
                className="absolute top-0 left-3/4 h-[3px] w-px -translate-x-1/2 rounded-full"
                style={{
                  backgroundColor: isDark
                    ? 'rgba(148, 163, 184, 0.34)'
                    : 'rgba(71, 85, 105, 0.38)',
                }}
              />
            </div>
          </div>
        </div>

        {/* Recessed Machined Horizontal Divider 2 */}
        <div aria-hidden="true" className="relative w-full shrink-0 py-[1px]">
          <div
            className="h-px w-full"
            style={{
              background: isDark
                ? 'linear-gradient(90deg, transparent 0%, rgba(2, 4, 8, 0.92) 22%, rgba(2, 4, 8, 0.98) 50%, rgba(2, 4, 8, 0.92) 78%, transparent 100%)'
                : 'linear-gradient(90deg, transparent 0%, rgba(15, 23, 42, 0.16) 22%, rgba(15, 23, 42, 0.24) 50%, rgba(15, 23, 42, 0.16) 78%, transparent 100%)',
            }}
          />
          <div
            className="h-px w-full"
            style={{
              background: isDark
                ? `linear-gradient(90deg, transparent 0%, ${glassDividerColor} 24%, rgba(226, 238, 255, 0.34) 50%, ${glassDividerColor} 76%, transparent 100%)`
                : 'linear-gradient(90deg, transparent 0%, rgba(255, 255, 255, 0.76) 24%, rgba(255, 255, 255, 0.98) 50%, rgba(255, 255, 255, 0.76) 76%, transparent 100%)',
            }}
          />
        </div>

        {/* SECTION 3: Voltage */}
        <div className="flex flex-1 flex-col items-center justify-center gap-1 py-1 [@media(max-height:640px)]:gap-0.5 [@media(max-height:640px)]:py-0.5">
          <div className="inline-flex items-center justify-center gap-1.5 text-[var(--text-secondary)]">
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              fill="none"
              className="h-3.5 w-3.5 shrink-0 opacity-85"
            >
              <rect
                x="1.75"
                y="4.25"
                width="12.5"
                height="8.5"
                rx="1.6"
                stroke="currentColor"
                strokeWidth="1.35"
              />
              <path
                d="M4.5 4.25V2.75M11.5 4.25V2.75"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
              <path
                d="M4.2 8.5H6.6M9.4 8.5H11.8M10.6 7.3V9.7"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeLinecap="round"
              />
            </svg>
            <span className="font-ui text-[11px] font-semibold tracking-[0.16em] md:text-xs">
              НАПРЯЖЕНИЕ
            </span>
          </div>

          <div className="flex items-baseline justify-center gap-1.5">
            <span
              data-testid="dual-dials-voltage-value"
              className="font-telemetry tabular-nums text-[1.95rem] leading-none md:text-[2.15rem] [@media(max-height:640px)]:text-[1.75rem]"
              style={{
                color: voltageColor,
                textShadow: !hasVoltageData
                  ? undefined
                  : isDark
                    ? '0 2px 8px rgba(0, 0, 0, 0.65)'
                    : '0 1px 0 rgba(255, 255, 255, 0.85)',
                ...(customFontFallbackStyle ?? {}),
              }}
            >
              {hasVoltageData ? metrics.voltageFormatted : '—'}
            </span>
            {hasVoltageData && (
              <span
                className="font-ui text-[15px] font-semibold"
                style={{
                  color: isDark ? 'rgba(186, 202, 224, 0.84)' : 'rgba(51, 65, 85, 0.86)',
                }}
              >
                В
              </span>
            )}
          </div>

          <div className="mt-0.5 inline-flex items-center justify-center gap-1.5">
            <span
              data-testid="dual-dials-voltage-dot"
              aria-hidden="true"
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{
                backgroundColor: voltageDotColor,
                boxShadow: !hasVoltageData
                  ? undefined
                  : isDark
                    ? `0 0 7px ${voltageDotColor}`
                    : `0 0 0 1.5px color-mix(in srgb, ${voltageDotColor} 22%, transparent)`,
              }}
            />
            <span
              className="font-ui text-xs font-medium tracking-[0.01em]"
              style={{
                color: !hasVoltageData
                  ? 'var(--text-muted)'
                  : metrics.voltageStatus.level === 'normal'
                    ? isDark
                      ? 'rgba(182, 198, 220, 0.86)'
                      : 'rgba(51, 65, 85, 0.88)'
                    : voltageColor,
              }}
            >
              {voltageStatusLabel}
            </span>
          </div>
        </div>

        {/* Recessed Machined Horizontal Divider 3 */}
        <div aria-hidden="true" className="relative w-full shrink-0 py-[1px]">
          <div
            className="h-px w-full"
            style={{
              background: isDark
                ? 'linear-gradient(90deg, transparent 0%, rgba(2, 4, 8, 0.92) 22%, rgba(2, 4, 8, 0.98) 50%, rgba(2, 4, 8, 0.92) 78%, transparent 100%)'
                : 'linear-gradient(90deg, transparent 0%, rgba(15, 23, 42, 0.16) 22%, rgba(15, 23, 42, 0.24) 50%, rgba(15, 23, 42, 0.16) 78%, transparent 100%)',
            }}
          />
          <div
            className="h-px w-full"
            style={{
              background: isDark
                ? `linear-gradient(90deg, transparent 0%, ${glassDividerColor} 24%, rgba(226, 238, 255, 0.34) 50%, ${glassDividerColor} 76%, transparent 100%)`
                : 'linear-gradient(90deg, transparent 0%, rgba(255, 255, 255, 0.76) 24%, rgba(255, 255, 255, 0.98) 50%, rgba(255, 255, 255, 0.76) 76%, transparent 100%)',
            }}
          />
        </div>

        {/* SECTION 4: Engine Hours */}
        <div className="flex flex-1 flex-col items-center justify-center gap-1 py-1 [@media(max-height:640px)]:gap-0.5 [@media(max-height:640px)]:py-0.5">
          <div className="inline-flex items-center justify-center gap-1.5 text-[var(--text-secondary)]">
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              fill="none"
              className="h-3.5 w-3.5 shrink-0 opacity-85"
            >
              <circle
                cx="8"
                cy="8.75"
                r="5.5"
                stroke="currentColor"
                strokeWidth="1.35"
              />
              <path
                d="M6.25 1.75H9.75M8 1.75V3.25"
                stroke="currentColor"
                strokeWidth="1.35"
                strokeLinecap="round"
              />
              <path
                d="M8 5.75V8.75L10.2 10.1"
                stroke="currentColor"
                strokeWidth="1.35"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="font-ui text-[11px] font-semibold tracking-[0.16em] md:text-xs">
              МОТОЧАСЫ
            </span>
          </div>

          <div className="flex items-baseline justify-center gap-1.5">
            <span
              className="font-telemetry tabular-nums text-[1.95rem] leading-none text-[var(--text-primary)] md:text-[2.15rem] [@media(max-height:640px)]:text-[1.75rem]"
              style={{
                textShadow: isDark
                  ? '0 2px 8px rgba(0, 0, 0, 0.65)'
                  : '0 1px 0 rgba(255, 255, 255, 0.85)',
                ...(customFontFallbackStyle ?? {}),
              }}
            >
              {metrics.engineHoursFormatted}
            </span>
            <span
              className="font-ui text-[15px] font-semibold"
              style={{
                color: isDark ? 'rgba(186, 202, 224, 0.84)' : 'rgba(51, 65, 85, 0.86)',
              }}
            >
              ч
            </span>
          </div>

          {/* Optical recessed engine-hours trough with clean small-value marker */}
          <div className="mt-0.5 flex w-full flex-col gap-1">
            <div
              className="relative h-[11px] w-full overflow-hidden rounded-full"
              style={{
                backgroundColor: isDark ? '#05080e' : '#c6d2e2',
                border: isDark
                  ? '1px solid rgba(186, 214, 248, 0.13)'
                  : '1px solid rgba(15, 23, 42, 0.15)',
                boxShadow: isDark
                  ? 'inset 0 2.5px 5px rgba(0, 0, 0, 0.92), inset 0 -1px 0 rgba(226, 238, 255, 0.08)'
                  : 'inset 0 2px 4px rgba(15, 23, 42, 0.22), inset 0 -1px 0 rgba(255, 255, 255, 0.88)',
              }}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-1/4 z-20 w-px"
                style={{
                  backgroundColor: isDark ? 'rgba(3, 5, 9, 0.68)' : 'rgba(255, 255, 255, 0.68)',
                }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-1/2 z-20 w-px"
                style={{
                  backgroundColor: isDark ? 'rgba(3, 5, 9, 0.76)' : 'rgba(255, 255, 255, 0.78)',
                }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-3/4 z-20 w-px"
                style={{
                  backgroundColor: isDark ? 'rgba(3, 5, 9, 0.68)' : 'rgba(255, 255, 255, 0.68)',
                }}
              />

              {(() => {
                const hoursRatio = Math.max(
                  0,
                  Math.min(1, (metrics.engineHoursPct * ceremony.centerReveal) / 100),
                );
                const hoursPctClamped = hoursRatio * 100;
                const isMicroFill = hoursRatio <= 0.06;
                return (
                  <div
                    className="relative h-full overflow-hidden rounded-full transition-[width,opacity] duration-300 ease-out"
                    style={{
                      width:
                        hoursRatio > 0.0005
                          ? `max(9px, ${hoursPctClamped.toFixed(2)}%)`
                          : '0%',
                      opacity: hoursRatio > 0.0005 ? 1 : 0,
                      backgroundImage: isDark
                        ? `linear-gradient(180deg, rgba(255, 255, 255, 0.34) 0%, rgba(255, 255, 255, 0.04) 48%, rgba(0, 0, 0, 0.28) 100%), linear-gradient(90deg, color-mix(in srgb, ${hoursColor} 68%, #07111f) 0%, ${hoursColor} 76%, color-mix(in srgb, ${hoursColor} 78%, #ffffff) 100%)`
                        : `linear-gradient(180deg, rgba(255, 255, 255, 0.44) 0%, rgba(255, 255, 255, 0.05) 52%, rgba(15, 23, 42, 0.16) 100%), linear-gradient(90deg, color-mix(in srgb, ${hoursColor} 78%, #0f172a) 0%, ${hoursColor} 78%, color-mix(in srgb, ${hoursColor} 82%, #ffffff) 100%)`,
                      boxShadow:
                        isDark && glowEnabled
                          ? `0 0 10px ${hoursColor}, inset 0 1px 0 rgba(255, 255, 255, 0.38)`
                          : 'inset 0 1px 0 rgba(255, 255, 255, 0.5)',
                    }}
                  >
                    {isMicroFill ? (
                      /* Crisp centered specular pinpoint when rendered as a compact luminous bead */
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1/2 left-1/2 h-[3px] w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full"
                        style={{
                          backgroundColor: isDark ? '#ffffff' : 'rgba(255, 255, 255, 0.94)',
                          boxShadow: isDark ? `0 0 5px #ffffff` : undefined,
                        }}
                      />
                    ) : (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-[1px] right-[1px] bottom-[1px] w-[3px] rounded-full"
                        style={{
                          backgroundColor: isDark ? '#ffffff' : 'rgba(255, 255, 255, 0.92)',
                          opacity: isDark ? 0.92 : 0.82,
                          boxShadow: isDark
                            ? `0 0 7px #ffffff, 0 0 9px ${hoursColor}`
                            : '0 0 4px rgba(255, 255, 255, 0.9)',
                        }}
                      />
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Delicate engraved graduation micro-ticks echoing main dials */}
            <div aria-hidden="true" className="relative h-1 w-full">
              <span
                className="absolute top-0 left-1/4 h-[3px] w-px -translate-x-1/2 rounded-full"
                style={{
                  backgroundColor: isDark
                    ? 'rgba(148, 163, 184, 0.34)'
                    : 'rgba(71, 85, 105, 0.38)',
                }}
              />
              <span
                className="absolute top-0 left-1/2 h-1 w-px -translate-x-1/2 rounded-full"
                style={{
                  backgroundColor: isDark
                    ? 'rgba(186, 206, 232, 0.5)'
                    : 'rgba(51, 65, 85, 0.52)',
                }}
              />
              <span
                className="absolute top-0 left-3/4 h-[3px] w-px -translate-x-1/2 rounded-full"
                style={{
                  backgroundColor: isDark
                    ? 'rgba(148, 163, 184, 0.34)'
                    : 'rgba(71, 85, 105, 0.38)',
                }}
              />
            </div>

            <span
              className="font-telemetry tabular-nums text-xs font-medium leading-tight"
              style={{
                color: isDark ? 'rgba(176, 192, 214, 0.82)' : 'rgba(51, 65, 85, 0.84)',
                ...(customFontFallbackStyle ?? {}),
              }}
            >
              из {metrics.engineHoursLimit} ч
            </span>
          </div>
        </div>
      </div>

      {/* RIGHT CIRCULAR DIAL: RPM + ATF OUTER ARC */}
      <div
        className="relative z-10 flex h-full min-h-0 items-center justify-center"
        style={{
          opacity: 0.25 + ceremony.bezelWake * 0.75,
          transform: `scale(${0.985 + ceremony.bezelWake * 0.015})`,
        }}
      >
        <svg
          viewBox="0 0 480 480"
          className="h-full max-h-[680px] w-full max-w-[680px] overflow-visible"
          role="img"
          aria-label={`Тахометр ${metrics.rpm} об/мин, температура АКПП ${hasAtfData ? `${metrics.atfTempC} °C` : 'нет данных'}`}
        >
          <defs>
            <filter id={id('needle-glow-r')} x="-35%" y="-35%" width="170%" height="170%">
              <feGaussianBlur stdDeviation="3.2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <linearGradient id={id('needle-body-r')} x1="0%" y1="50%" x2="100%" y2="50%">
              <stop offset="0%" stopColor={rpmPointerCss} stopOpacity="0.9" />
              <stop offset="68%" stopColor={coreCss} stopOpacity="0.98" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="1" />
            </linearGradient>
            <radialGradient id={id('ruby-sector')} cx="62%" cy="66%" r="54%">
              <stop
                offset="0%"
                stopColor={rubyCss}
                stopOpacity={(isDark ? 0.36 : 0.22) + mood.redlineProximity * 0.3}
              />
              <stop
                offset="65%"
                stopColor={isDark ? '#881337' : '#be123c'}
                stopOpacity={(isDark ? 0.2 : 0.1) + mood.redlineProximity * 0.22}
              />
              <stop offset="100%" stopColor="#4c0519" stopOpacity="0.04" />
            </radialGradient>
          </defs>

          {/* Outer Ambient Ring Corona + Restrained OEM Shift-Light Pulse */}
          {glowEnabled && (
            <circle
              cx="240"
              cy="240"
              r="204"
              fill="none"
              stroke={mood.isShiftPulseActive ? rubyCss : ambientCss}
              strokeWidth={mood.isShiftPulseActive ? 8 : 6}
              opacity={
                isDark
                  ? (0.14 + mood.sportBlend * 0.18 + mood.shiftLightIntensity * 0.24) *
                    ceremony.bezelWake
                  : 0.08
              }
              className={mood.isShiftPulseActive ? 'dual-shift-pulse' : undefined}
            />
          )}

          {/* Memoized 3D Brushed Titanium Bezel, AO Bowl & OLED Micro-Texture */}
          <DualDialChrome uid={uid} side="right" isDark={isDark} />

          {/* Deep Ruby Redline Sector (6.5..8.0 with intensified 7.0..8.0 core) */}
          <g opacity={ceremony.scaleWake}>
            {/* Base ruby transition sector 6.5..8.0 */}
            <path
              d={describeSvgArc(240, 240, 154, REDLINE_START_DEG, DUAL_DIAL_END_DEG)}
              fill="none"
              stroke={`url(#${id('ruby-sector')})`}
              strokeWidth="66"
            />
            {/* Concentrated 7.0..8.0 deep ruby glow */}
            <path
              d={describeSvgArc(240, 240, 155, DEEP_REDLINE_START_DEG, DUAL_DIAL_END_DEG)}
              fill="none"
              stroke={rubyCss}
              strokeWidth="62"
              opacity={(isDark ? 0.12 : 0.08) + mood.redlineProximity * (isDark ? 0.26 : 0.14)}
            />
            {/* Crisp illuminated ruby perimeter arc along 7..8 */}
            <path
              d={describeSvgArc(240, 240, 187.5, DEEP_REDLINE_START_DEG, DUAL_DIAL_END_DEG)}
              fill="none"
              stroke={rubyCss}
              strokeWidth={2.2 + mood.redlineProximity * 1.4}
              strokeLinecap="round"
              opacity={0.62 + mood.redlineProximity * 0.38}
              filter={
                glowEnabled && isDark && mood.redlineProximity > 0.35
                  ? `url(#${id('needle-glow-r')})`
                  : undefined
              }
            />
          </g>

          {/* Curved LED Sweep Trail (Outer Scale Fan behind RPM needle) */}
          {glowEnabled && rpmTrailSegments.length > 0 && (
            <g opacity={ceremony.scaleWake}>
              {rpmTrailSegments.map((seg) => (
                <path
                  key={`rt-o-${seg.index}`}
                  d={describeSvgArc(240, 240, 152, seg.startDeg, seg.endDeg)}
                  fill="none"
                  stroke={rpmPointerCss}
                  strokeWidth={62 * (0.72 + seg.widthFactor * 0.28)}
                  opacity={seg.opacity * (isDark ? 0.15 : 0.08)}
                />
              ))}
              {rpmTrailSegments.map((seg) => (
                <path
                  key={`rt-r-${seg.index}`}
                  d={describeSvgArc(240, 240, 186, seg.startDeg, seg.endDeg)}
                  fill="none"
                  stroke={coreCss}
                  strokeWidth={2.6 * seg.widthFactor}
                  strokeLinecap="round"
                  opacity={seg.opacity * (isDark ? 0.6 : 0.34)}
                />
              ))}
            </g>
          )}

          {/* Minor & Major RPM Ticks (0..8 step 0.2) with Proximity Illumination */}
          <g opacity={ceremony.scaleWake}>
            {RPM_TICKS.map((tick) => {
              const lit = tick.val <= displayRpmK + 0.04;
              const proximity = computeScaleProximity(tick.deg, rpmAngle, 17);
              const baseStroke = tick.isRed
                ? rubyCss
                : lit
                  ? accentCss
                  : 'var(--text-muted)';
              const baseOpacity =
                lit || tick.isRed ? 0.92 : tick.isMajor ? 0.7 : 0.38;

              return (
                <g key={tick.i}>
                  {glowEnabled &&
                    isDark &&
                    (proximity > 0.22 || (tick.isDeepRed && mood.redlineProximity > 0.35)) && (
                      <line
                        x1={tick.p1.x}
                        y1={tick.p1.y}
                        x2={tick.p2.x}
                        y2={tick.p2.y}
                        stroke={tick.isRed ? rubyCss : accentCss}
                        strokeWidth={tick.isMajor ? 6.4 : 3.4}
                        strokeLinecap="round"
                        opacity={Math.max(
                          proximity * 0.42,
                          tick.isDeepRed ? mood.redlineProximity * 0.35 : 0,
                        )}
                      />
                    )}
                  <line
                    x1={tick.p1.x}
                    y1={tick.p1.y}
                    x2={tick.p2.x}
                    y2={tick.p2.y}
                    stroke={
                      proximity > 0.52
                        ? isDark
                          ? '#ffffff'
                          : rpmPointerCss
                        : baseStroke
                    }
                    strokeWidth={(tick.isMajor ? 2.6 : 1.15) + proximity * 0.7}
                    strokeLinecap="round"
                    opacity={Math.min(1, baseOpacity + proximity * 0.45)}
                  />
                </g>
              );
            })}

            {/* Major RPM Numerals 0..8 with Localized Optical Illumination */}
            {RPM_LABELS.map((item) => {
              const lit = item.val <= displayRpmK + 0.08;
              const proximity = computeScaleProximity(item.deg, rpmAngle, 23);
              const rubyBoost = item.isRed ? mood.redlineProximity : 0;

              return (
                <g key={item.val} style={customFontFallbackStyle}>
                  {glowEnabled && isDark && (proximity > 0.24 || rubyBoost > 0.25) && (
                    <text
                      aria-hidden="true"
                      x={item.pos.x}
                      y={item.pos.y + 7}
                      className="font-telemetry"
                      fontSize={24 + proximity * 1.8}
                      textAnchor="middle"
                      fill={item.isRed ? rubyCss : accentCss}
                      opacity={Math.max(proximity * 0.48, rubyBoost * 0.55)}
                      filter={`url(#${id('needle-glow-r')})`}
                    >
                      {item.val}
                    </text>
                  )}
                  <text
                    x={item.pos.x}
                    y={item.pos.y + 7}
                    className="font-telemetry"
                    fontSize={24 + proximity * 1.5}
                    textAnchor="middle"
                    fill={
                      proximity > 0.48
                        ? isDark
                          ? '#ffffff'
                          : rpmPointerCss
                        : item.isRed
                          ? rubyCss
                          : lit
                            ? 'var(--text-primary)'
                            : 'var(--text-secondary)'
                    }
                    opacity={
                      item.isRed
                        ? 0.88 + rubyBoost * 0.12
                        : lit
                          ? 0.96
                          : 0.64 + proximity * 0.36
                    }
                  >
                    {item.val}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Restrained OEM Shift-Light Crown Arc (appears only near redline >= 6350 RPM) */}
          {mood.shiftLightIntensity > 0.02 && (
            <g
              className={mood.isShiftPulseActive ? 'dual-shift-pulse' : undefined}
              opacity={mood.shiftLightIntensity}
            >
              <path
                d={describeSvgArc(240, 240, 111, 248, 292)}
                fill="none"
                stroke={rubyCss}
                strokeWidth="4.5"
                strokeLinecap="round"
                filter={isDark ? `url(#${id('needle-glow-r')})` : undefined}
              />
              <path
                d={describeSvgArc(240, 240, 111, 256, 284)}
                fill="none"
                stroke="#ffffff"
                strokeWidth="1.4"
                strokeLinecap="round"
                opacity={0.85}
              />
            </g>
          )}

          {/* Inner Recessed Track Ring & Glowing Active RPM Arc */}
          <path
            d={describeSvgArc(240, 240, 102, DUAL_DIAL_START_DEG, DUAL_DIAL_END_DEG)}
            fill="none"
            stroke={isDark ? '#05080f' : '#cbd5e1'}
            strokeWidth="11.5"
            strokeLinecap="round"
          />
          <path
            d={describeSvgArc(240, 240, 102, DUAL_DIAL_START_DEG, DUAL_DIAL_END_DEG)}
            fill="none"
            stroke="var(--rpm-track)"
            strokeWidth="7.8"
            strokeLinecap="round"
          />
          {displayRpmRatio > 0.004 && (
            <>
              {glowEnabled && isDark && (
                <path
                  d={describeSvgArc(240, 240, 102, DUAL_DIAL_START_DEG, rpmAngle)}
                  fill="none"
                  stroke={rpmPointerCss}
                  strokeWidth="18"
                  strokeLinecap="round"
                  opacity={mood.isShiftPulseActive ? 0.32 : 0.2}
                />
              )}
              <path
                d={describeSvgArc(240, 240, 102, DUAL_DIAL_START_DEG, rpmAngle)}
                fill="none"
                stroke={rpmPointerCss}
                strokeWidth="8"
                strokeLinecap="round"
                opacity={0.9}
              />
              {rpmTrailSegments.map((seg) => (
                <path
                  key={`rt-i-${seg.index}`}
                  d={describeSvgArc(240, 240, 102, seg.startDeg, seg.endDeg)}
                  fill="none"
                  stroke={coreCss}
                  strokeWidth={3.8 * seg.widthFactor}
                  strokeLinecap="round"
                  opacity={seg.opacity * (isDark ? 0.88 : 0.52)}
                />
              ))}
            </>
          )}

          {/* Physically Tangible GPU-Rotated RPM Optical Needle Assembly */}
          <g
            style={{
              transform: `rotate(${rpmAngle}deg)`,
              transformOrigin: '240px 240px',
              willChange: 'transform',
            }}
            opacity={ceremony.bezelWake}
          >
            {glowEnabled && (
              <path
                d="M 332 234.5 L 427 238.5 L 427 241.5 L 332 245.5 Z"
                fill={rpmPointerCss}
                opacity={isDark ? 0.38 : 0.2}
                filter={`url(#${id('needle-glow-r')})`}
              />
            )}
            <polygon
              points="333,237.4 426.5,239.1 426.5,240.9 333,242.6"
              fill={`url(#${id('needle-body-r')})`}
            />
            <line
              x1="335"
              y1="240"
              x2="425.5"
              y2="240"
              stroke="#ffffff"
              strokeWidth="1.25"
              strokeLinecap="round"
              opacity={isDark ? 0.96 : 0.8}
            />
            <circle cx="342" cy="240" r="6.5" fill={rpmPointerCss} opacity={isDark ? 0.36 : 0.2} />
            <circle cx="342" cy="240" r="3.4" fill={coreCss} />
            <circle cx="342" cy="240" r="1.5" fill="#ffffff" />
          </g>

          {/* Center RPM Readout (tabular-nums, razor sharp readability) */}
          <g opacity={0.35 + ceremony.centerReveal * 0.65}>
            <text
              x="240"
              y="256"
              className="font-telemetry tabular-nums"
              fontSize="62"
              textAnchor="middle"
              fill={metrics.isRedline ? rubyCss : 'var(--text-primary)'}
              letterSpacing="-0.02em"
              style={
                isDark
                  ? {
                      textShadow: `0 0 24px ${rgbToCss(
                        metrics.isRedline ? mood.rubyRgb : mood.ambientRgb,
                        0.22,
                      )}`,
                    }
                  : undefined
              }
            >
              {metrics.rpmFormatted}
            </text>
            <text
              x="240"
              y="290"
              className="font-ui"
              fontSize="18"
              fontWeight="600"
              textAnchor="middle"
              fill="var(--text-secondary)"
            >
              об/мин
            </text>
          </g>

          {/* Anti-Reflective Sapphire Crystal Overlay */}
          <DualDialSapphireGlass uid={uid} side="right" isDark={isDark} />

          {/* Outer Lower-Right Recessed OEM ATF Sub-Gauge (adaptive 0–120 / 150 °C ceiling) */}
          {hasAtfData ? (
            <AdaptiveAtfThermalArc
              uid={uid}
              smoothedTempC={visual.atfTempC}
              displayTempC={metrics.atfTempC}
              warnC={settings.atfWarnC}
              reveal={ceremony.thermalReveal}
              isDark={isDark}
              glowEnabled={glowEnabled}
              readoutFontStyle={customFontFallbackStyle}
            />
          ) : (
            <StandbyDualThermalArc
              uid={uid}
              kind="atf"
              reveal={ceremony.thermalReveal}
              isDark={isDark}
              readoutFontStyle={customFontFallbackStyle}
            />
          )}
        </svg>
      </div>
    </section>
  );
}
