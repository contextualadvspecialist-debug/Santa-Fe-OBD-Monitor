import { memo, useEffect, useRef, useState } from 'react';
import { Route, Thermometer, Timer } from 'lucide-react';
import type { TelemetryData } from '../../types/dashboard';
import {
  createSpringState,
  stepSpring,
  type SpringConfig,
} from '../../utils/dualDialsPhysics';
import { formatTripDuration } from '../../utils/telemetry';
import { RADIAL_SPRING_CONFIG } from './useEngineHoursMotion';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

type QuadValues = readonly [number, number, number, number];

/**
 * Single consolidated on-demand rAF spring loop for all 4 trip meters.
 * Batches updates into one state commit per frame and stops completely once settled.
 */
function useQuadSpringNumbers(
  targets: QuadValues,
  initialStart: QuadValues,
  config: SpringConfig = RADIAL_SPRING_CONFIG,
): QuadValues {
  const [t0, t1, t2, t3] = targets;
  const reduced = prefersReducedMotion();

  const springsRef = useRef([
    createSpringState(reduced ? t0 : initialStart[0]),
    createSpringState(reduced ? t1 : initialStart[1]),
    createSpringState(reduced ? t2 : initialStart[2]),
    createSpringState(reduced ? t3 : initialStart[3]),
  ]);
  const targetsRef = useRef<QuadValues>([t0, t1, t2, t3]);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);

  const [display, setDisplay] = useState<QuadValues>(() =>
    reduced ? [t0, t1, t2, t3] : initialStart,
  );

  targetsRef.current = [t0, t1, t2, t3];

  useEffect(() => {
    const nextTargets: QuadValues = [t0, t1, t2, t3];

    if (prefersReducedMotion()) {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastTsRef.current = null;
      springsRef.current = nextTargets.map((v) => createSpringState(v));
      setDisplay((prev) =>
        prev[0] === t0 && prev[1] === t1 && prev[2] === t2 && prev[3] === t3
          ? prev
          : nextTargets,
      );
      return;
    }

    const eps = config.precision ?? 0.01;
    const alreadySettled = springsRef.current.every(
      (sp, idx) =>
        Math.abs(nextTargets[idx] - sp.value) <= eps &&
        Math.abs(sp.velocity) <= eps,
    );
    if (alreadySettled) {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastTsRef.current = null;
      return;
    }

    const tick = (ts: number) => {
      if (lastTsRef.current === null) {
        lastTsRef.current = ts;
      }
      const dtSec = Math.max(
        0.004,
        Math.min(0.06, (ts - lastTsRef.current) / 1000),
      );
      lastTsRef.current = ts;

      const curTargets = targetsRef.current;
      let allSettled = true;
      const nextVals: [number, number, number, number] = [0, 0, 0, 0];

      for (let i = 0; i < 4; i++) {
        const { next, settled } = stepSpring(
          springsRef.current[i],
          curTargets[i],
          dtSec,
          config,
        );
        springsRef.current[i] = next;
        nextVals[i] = next.value;
        if (!settled) allSettled = false;
      }

      setDisplay(nextVals);

      if (allSettled) {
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
        lastTsRef.current = null;
      }
    };
  }, [t0, t1, t2, t3, config]);

  return display;
}

interface TripStatsGridProps {
  telemetry: TelemetryData;
  currentHours: number;
  showPidCodes: boolean;
  isDark: boolean;
  glowEnabled: boolean;
}

interface MeterZone {
  leftPct: number;
  widthPct: number;
  colorVar: string;
  bandOpacity?: number;
  railOpacity?: number;
  hasBottomRail?: boolean;
}

interface MeterTick {
  posPct: number;
  isMajor: boolean;
  colorVar: string;
}

interface MeterScaleLabel {
  text: string;
  posPct: number;
  align: 'left' | 'center' | 'right';
  colorClass?: string;
}

interface HorizontalOpticalMeterProps {
  ariaLabel: string;
  valueNow: number;
  valueMin: number;
  valueMax: number;
  cursorPct: number;
  liveColor: string;
  zones: MeterZone[];
  ticks: MeterTick[];
  labels: MeterScaleLabel[];
  glowEnabled: boolean;
}

/**
 * Realistic horizontal optical drum indicator matching the ATF temperature meter
 * on the Transmission (АКПП) screen: recessed drum well, semantic zone bands & rails,
 * 3D backlit micro-prism bar, engraved vernier ticks, glass sheen, and dual-layer needle.
 */
function HorizontalOpticalMeter({
  ariaLabel,
  valueNow,
  valueMin,
  valueMax,
  cursorPct,
  liveColor,
  zones,
  ticks,
  labels,
  glowEnabled,
}: HorizontalOpticalMeterProps) {
  const clampedPct = Math.max(0, Math.min(100, cursorPct));

  return (
    <div className="flex w-full flex-col select-none">
      {/* Recessed horizontal optical drum track */}
      <div
        role="meter"
        aria-label={ariaLabel}
        aria-valuemin={valueMin}
        aria-valuemax={valueMax}
        aria-valuenow={valueNow}
        className="relative h-[22px] w-full overflow-hidden rounded-[8px] border border-[var(--border-subtle)] [@media(max-height:640px)]:h-[18px]"
        style={{
          background: 'var(--hud-drum-bg)',
          boxShadow: 'var(--hud-drum-shadow)',
        }}
      >
        {/* Semantic zone bands & top/bottom precision rails */}
        {zones.map((zone, idx) => (
          <div key={idx} className="pointer-events-none" aria-hidden="true">
            {zone.bandOpacity ? (
              <div
                className="absolute inset-y-0"
                style={{
                  left: `${zone.leftPct}%`,
                  width: `${zone.widthPct}%`,
                  backgroundColor: zone.colorVar,
                  opacity: zone.bandOpacity,
                }}
              />
            ) : null}
            <div
              className="absolute top-0 h-[2px]"
              style={{
                left: `${zone.leftPct}%`,
                width: `${zone.widthPct}%`,
                backgroundColor: zone.colorVar,
                opacity: zone.railOpacity ?? 0.72,
              }}
            />
            {zone.hasBottomRail ? (
              <div
                className="absolute bottom-0 h-[1.5px]"
                style={{
                  left: `${zone.leftPct}%`,
                  width: `${zone.widthPct}%`,
                  backgroundColor: zone.colorVar,
                  opacity: 0.65,
                }}
              />
            ) : null}
          </div>
        ))}

        {/* Ambient trough backlight bloom behind active value */}
        {glowEnabled && clampedPct > 1 && (
          <div
            className="pointer-events-none absolute inset-y-0 left-0"
            style={{
              width: `${clampedPct}%`,
              background: `linear-gradient(90deg, transparent 0%, color-mix(in srgb, ${liveColor} 14%, transparent) 60%, color-mix(in srgb, ${liveColor} 30%, transparent) 100%)`,
            }}
            aria-hidden="true"
          />
        )}

        {/* Recessed inner channel containing 3D backlit prism bar */}
        <div
          className="pointer-events-none absolute inset-x-[3px] top-[5px] bottom-[5px] overflow-hidden rounded-[4px] bg-[var(--rpm-track)]/45"
          aria-hidden="true"
        >
          <div
            className="relative h-full overflow-hidden rounded-[3.5px]"
            style={{
              width: `${clampedPct}%`,
              background: `linear-gradient(180deg, color-mix(in srgb, ${liveColor} 68%, #ffffff) 0%, ${liveColor} 44%, color-mix(in srgb, ${liveColor} 78%, #000000) 100%)`,
              boxShadow: glowEnabled
                ? `inset 0 1px 0 rgba(255, 255, 255, 0.44), 0 0 10px color-mix(in srgb, ${liveColor} 52%, transparent)`
                : 'inset 0 1px 0 rgba(255, 255, 255, 0.32)',
            }}
          >
            {/* Fine micro-prism optical grooves */}
            <div
              className="absolute inset-0"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(90deg, transparent 0px, transparent 6.5px, rgba(0, 0, 0, 0.22) 6.5px, rgba(0, 0, 0, 0.22) 8px)',
              }}
            />
          </div>
        </div>

        {/* Engraved vernier graduation ticks along top & bottom rails */}
        <div
          className="pointer-events-none absolute inset-0 z-[8]"
          aria-hidden="true"
        >
          {ticks.map((tick, idx) => (
            <div
              key={idx}
              className="absolute inset-y-0 -translate-x-1/2"
              style={{ left: `${tick.posPct}%` }}
            >
              <span
                className="block rounded-b-full"
                style={{
                  width: tick.isMajor ? '1.5px' : '1px',
                  height: tick.isMajor ? '5.5px' : '3.5px',
                  backgroundColor: tick.colorVar,
                  opacity: tick.isMajor ? 0.68 : 0.34,
                }}
              />
              <span
                className="absolute bottom-0 left-0 block rounded-t-full"
                style={{
                  width: tick.isMajor ? '1.5px' : '1px',
                  height: tick.isMajor ? '5.5px' : '3.5px',
                  backgroundColor: tick.colorVar,
                  opacity: tick.isMajor ? 0.68 : 0.34,
                }}
              />
            </div>
          ))}
        </div>

        {/* Anti-reflective upper instrument glass specular reflection */}
        <div
          className="pointer-events-none absolute inset-0 z-[12]"
          style={{ background: 'var(--hud-glass-sheen)' }}
          aria-hidden="true"
        />

        {/* Spring-damped precision dual-layer optical needle assembly */}
        <div
          className="pointer-events-none absolute inset-y-0 z-20 -translate-x-1/2"
          style={{ left: `${clampedPct}%` }}
          aria-hidden="true"
        >
          {/* Top beveled micro-chevron */}
          <svg
            viewBox="0 0 12 6"
            className="absolute top-0 left-1/2 h-[5px] w-[10px] -translate-x-1/2"
            style={{
              filter: glowEnabled
                ? `drop-shadow(0 1px 2.5px color-mix(in srgb, ${liveColor} 72%, transparent))`
                : 'drop-shadow(0 1px 1px rgba(15, 23, 42, 0.35))',
            }}
          >
            <polygon points="1,0 11,0 6,5.8" fill={liveColor} />
            <polygon
              points="3,0 9,0 6,3.6"
              fill="#ffffff"
              fillOpacity="0.52"
            />
          </svg>

          {/* Outer glowing needle casing */}
          <div
            className="absolute top-[2px] bottom-[2px] left-1/2 w-[2.5px] -translate-x-1/2 rounded-full"
            style={{
              backgroundColor: liveColor,
              boxShadow: glowEnabled
                ? `0 0 2px rgba(15, 23, 42, 0.55), 0 0 8px 1px color-mix(in srgb, ${liveColor} 80%, transparent)`
                : '0 0 2px rgba(15, 23, 42, 0.5)',
            }}
          />

          {/* Razor-sharp luminous white inner filament */}
          <div className="absolute top-[3px] bottom-[3px] left-1/2 w-[1px] -translate-x-1/2 rounded-full bg-white/95" />

          {/* Bottom micro-pointer anchored to lower bezel */}
          <svg
            viewBox="0 0 10 5"
            className="absolute bottom-0 left-1/2 h-[4px] w-[8px] -translate-x-1/2"
          >
            <polygon
              points="5,0 9.5,5 0.5,5"
              fill={liveColor}
              fillOpacity="0.92"
            />
          </svg>
        </div>
      </div>

      {/* Proportional scale labels aligned with engraved major ticks */}
      <div className="relative mt-1 h-[11px] w-full text-[9.5px] font-medium leading-none [@media(max-height:640px)]:mt-0.5 [@media(max-height:640px)]:h-[10px]">
        {labels.map((label, idx) => {
          const transformClass =
            label.align === 'center'
              ? '-translate-x-1/2'
              : label.align === 'right'
                ? '-translate-x-full'
                : '';

          return (
            <span
              key={idx}
              className={`font-telemetry absolute top-0 whitespace-nowrap tabular-nums ${transformClass} ${
                label.colorClass ?? 'text-[var(--text-muted)]'
              }`}
              style={{ left: `${label.posPct}%` }}
            >
              {label.text}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export const TripStatsGrid = memo(function TripStatsGrid({
  telemetry,
  currentHours,
  showPidCodes,
  isDark,
  glowEnabled,
}: TripStatsGridProps) {
  const pid = (code: string) => (showPidCodes ? ` (${code})` : '');

  // Consolidated single on-demand rAF spring loop for all 4 telemetry meters
  const targetTripMin = Math.max(0, telemetry.tripMinutes);
  const targetIdlePct = Math.max(0, Math.min(100, telemetry.idleSharePct));
  const targetColdHours = Math.max(0, telemetry.coldEngineHours);
  const targetAvgSpeed = Math.max(0, Math.min(180, telemetry.avgSpeedKmh));

  const [smoothTripMin, smoothIdlePct, smoothColdHours, smoothAvgSpeed] =
    useQuadSpringNumbers(
      [targetTripMin, targetIdlePct, targetColdHours, targetAvgSpeed],
      [Math.max(0, targetTripMin - 18), 0, 0, 0],
      RADIAL_SPRING_CONFIG,
    );

  // 1. Current Trip scale (0..4h default, expands cleanly by 2h steps if trip exceeds 4h)
  const tripMaxHours = Math.max(4, Math.ceil(telemetry.tripMinutes / 120) * 2);
  const tripMaxMinutes = tripMaxHours * 60;
  const tripPct = (smoothTripMin / tripMaxMinutes) * 100;
  const tripLiveColor = 'var(--accent)';
  const tripZones: MeterZone[] = [
    {
      leftPct: 0,
      widthPct: 25,
      colorVar: 'var(--status-cold)',
      railOpacity: isDark ? 0.55 : 0.65,
    },
    {
      leftPct: 25,
      widthPct: 50,
      colorVar: 'var(--status-ok)',
      bandOpacity: isDark ? 0.11 : 0.13,
      railOpacity: 0.78,
      hasBottomRail: true,
    },
    {
      leftPct: 75,
      widthPct: 25,
      colorVar: 'var(--status-warn)',
      bandOpacity: 0.12,
      railOpacity: 0.7,
    },
  ];
  const tripTicks: MeterTick[] = Array.from({ length: 15 }, (_, idx) => {
    const posPct = ((idx + 1) / 16) * 100;
    const isMajor = (idx + 1) % 4 === 0;
    const colorVar =
      posPct >= 75
        ? 'var(--status-warn)'
        : posPct >= 25
          ? 'var(--status-ok)'
          : 'var(--status-cold)';
    return { posPct, isMajor, colorVar };
  });
  const tripLabels: MeterScaleLabel[] = [
    { text: '0', posPct: 0, align: 'left', colorClass: 'text-[var(--status-cold)]' },
    { text: `${tripMaxHours / 4} ч`, posPct: 25, align: 'center' },
    { text: `${tripMaxHours / 2} ч`, posPct: 50, align: 'center' },
    { text: `${(tripMaxHours * 3) / 4} ч`, posPct: 75, align: 'center' },
    { text: `${tripMaxHours} ч`, posPct: 100, align: 'right' },
  ];

  // 2. Estimated Distance / Avg Speed scale (0..120 km/h, expands if > 120)
  const speedMax = telemetry.avgSpeedKmh > 120 ? 180 : 120;
  const speedPct = (smoothAvgSpeed / speedMax) * 100;
  const speedLiveColor =
    telemetry.avgSpeedKmh >= speedMax * 0.82
      ? isDark
        ? '#fbbf24'
        : '#c76700'
      : telemetry.avgSpeedKmh >= 35
        ? isDark
          ? '#34d399'
          : '#047857'
        : 'var(--accent)';
  const speedZones: MeterZone[] = [
    {
      leftPct: 0,
      widthPct: 25,
      colorVar: 'var(--status-cold)',
      railOpacity: isDark ? 0.55 : 0.65,
    },
    {
      leftPct: 25,
      widthPct: 50,
      colorVar: 'var(--status-ok)',
      bandOpacity: isDark ? 0.13 : 0.14,
      railOpacity: 0.85,
      hasBottomRail: true,
    },
    {
      leftPct: 75,
      widthPct: 25,
      colorVar: 'var(--status-warn)',
      bandOpacity: 0.14,
      railOpacity: 0.78,
    },
  ];
  const speedTicks: MeterTick[] = Array.from({ length: 11 }, (_, idx) => {
    const posPct = ((idx + 1) / 12) * 100;
    const isMajor = (idx + 1) % 4 === 0;
    const colorVar =
      posPct >= 75
        ? 'var(--status-warn)'
        : posPct >= 25
          ? 'var(--status-ok)'
          : 'var(--status-cold)';
    return { posPct, isMajor, colorVar };
  });
  const speedLabels: MeterScaleLabel[] = [
    { text: '0', posPct: 0, align: 'left', colorClass: 'text-[var(--status-cold)]' },
    { text: `${Math.round(speedMax / 3)}`, posPct: 33.33, align: 'center' },
    { text: `${Math.round((speedMax * 2) / 3)}`, posPct: 66.67, align: 'center' },
    {
      text: `${speedMax} км/ч`,
      posPct: 100,
      align: 'right',
      colorClass: 'text-[var(--status-warn)]',
    },
  ];

  // 3. Idle Share scale (0..100%)
  const idlePct = Math.max(0, Math.min(100, smoothIdlePct));
  const idleLiveColor =
    telemetry.idleSharePct >= 50
      ? isDark
        ? '#f87171'
        : '#dc2626'
      : telemetry.idleSharePct >= 25
        ? isDark
          ? '#fbbf24'
          : '#c76700'
        : isDark
          ? '#34d399'
          : '#047857';
  const idleZones: MeterZone[] = [
    {
      leftPct: 0,
      widthPct: 25,
      colorVar: 'var(--status-ok)',
      bandOpacity: isDark ? 0.13 : 0.14,
      railOpacity: 0.85,
      hasBottomRail: true,
    },
    {
      leftPct: 25,
      widthPct: 25,
      colorVar: 'var(--status-warn)',
      bandOpacity: 0.14,
      railOpacity: 0.78,
    },
    {
      leftPct: 50,
      widthPct: 50,
      colorVar: 'var(--status-crit)',
      bandOpacity: 0.16,
      railOpacity: 0.85,
    },
  ];
  const idleTicks: MeterTick[] = Array.from({ length: 19 }, (_, idx) => {
    const val = (idx + 1) * 5;
    const isMajor = val % 25 === 0;
    const colorVar =
      val >= 50
        ? 'var(--status-crit)'
        : val >= 25
          ? 'var(--status-warn)'
          : 'var(--status-ok)';
    return { posPct: val, isMajor, colorVar };
  });
  const idleLabels: MeterScaleLabel[] = [
    { text: '0%', posPct: 0, align: 'left', colorClass: 'text-[var(--status-ok)]' },
    { text: '25%', posPct: 25, align: 'center', colorClass: 'text-[var(--status-warn)]' },
    { text: '50%', posPct: 50, align: 'center', colorClass: 'text-[var(--status-crit)]' },
    { text: '75%', posPct: 75, align: 'center' },
    { text: '100%', posPct: 100, align: 'right', colorClass: 'text-[var(--status-crit)]' },
  ];

  // 4. Cold Engine Operation scale (0..4h floor, scales smoothly if cold hours or interval grows)
  const coldScaleMax = Math.max(
    4,
    telemetry.coldEngineHours > 4
      ? Math.ceil(telemetry.coldEngineHours / 2) * 2
      : currentHours > 20
        ? 8
        : 4,
  );
  const coldPct = Math.max(0, Math.min(100, (smoothColdHours / coldScaleMax) * 100));
  const coldLiveColor =
    coldPct >= 75
      ? isDark
        ? '#f87171'
        : '#dc2626'
      : coldPct >= 45
        ? isDark
          ? '#fbbf24'
          : '#c76700'
        : isDark
          ? '#38bdf8'
          : '#0284c7';
  const coldZones: MeterZone[] = [
    {
      leftPct: 0,
      widthPct: 45,
      colorVar: 'var(--status-cold)',
      bandOpacity: isDark ? 0.13 : 0.14,
      railOpacity: 0.85,
      hasBottomRail: true,
    },
    {
      leftPct: 45,
      widthPct: 30,
      colorVar: 'var(--status-warn)',
      bandOpacity: 0.14,
      railOpacity: 0.78,
    },
    {
      leftPct: 75,
      widthPct: 25,
      colorVar: 'var(--status-crit)',
      bandOpacity: 0.18,
      railOpacity: 0.88,
    },
  ];
  const coldTicks: MeterTick[] = Array.from({ length: 15 }, (_, idx) => {
    const posPct = ((idx + 1) / 16) * 100;
    const isMajor = (idx + 1) % 4 === 0;
    const colorVar =
      posPct >= 75
        ? 'var(--status-crit)'
        : posPct >= 45
          ? 'var(--status-warn)'
          : 'var(--status-cold)';
    return { posPct, isMajor, colorVar };
  });
  const coldLabels: MeterScaleLabel[] = [
    { text: '0', posPct: 0, align: 'left', colorClass: 'text-[var(--status-cold)]' },
    { text: `${coldScaleMax / 4} ч`, posPct: 25, align: 'center' },
    { text: `${coldScaleMax / 2} ч`, posPct: 50, align: 'center', colorClass: 'text-[var(--status-warn)]' },
    { text: `${(coldScaleMax * 3) / 4} ч`, posPct: 75, align: 'center' },
    { text: `${coldScaleMax} ч`, posPct: 100, align: 'right', colorClass: 'text-[var(--status-crit)]' },
  ];

  return (
    <div
      className="grid flex-1 min-h-0 grid-cols-1 gap-3 sm:grid-cols-2 sm:grid-rows-2 [@media(max-height:640px)]:gap-2"
      data-testid="trip-stats-grid"
    >
      {/* 1. CURRENT TRIP */}
      <article className="eh-card eh-enter-3 h-full min-h-0">
        <div className="relative z-[1] flex h-full w-full flex-col justify-between gap-2 px-3.5 py-3.5 [@media(max-height:640px)]:gap-1 [@media(max-height:640px)]:px-3 [@media(max-height:640px)]:py-2">
          <div className="flex min-w-0 items-center gap-1.5 text-[10px] font-semibold tracking-[0.02em] text-[var(--text-primary)] opacity-90">
            <Timer
              className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <span className="truncate">
              ТЕКУЩАЯ ПОЕЗДКА
              {pid('011F') && (
                <span className="ml-1 text-[9.5px] font-normal text-[var(--text-muted)]">
                  {pid('011F')}
                </span>
              )}
            </span>
          </div>

          <div className="flex flex-col gap-1.5 [@media(max-height:640px)]:gap-0.5">
            <span className="font-telemetry text-[clamp(1.35rem,1.9vw,1.65rem)] font-bold leading-none tabular-nums text-[var(--text-primary)] [@media(max-height:640px)]:text-[1.22rem]">
              {formatTripDuration(telemetry.tripMinutes)}
            </span>
            <span className="truncate text-[11px] text-[var(--text-muted)] [@media(max-height:640px)]:text-[10.5px]">
              От запуска двигателя
            </span>
          </div>

          <HorizontalOpticalMeter
            ariaLabel={`Шкала текущей поездки: ${formatTripDuration(telemetry.tripMinutes)}`}
            valueNow={Math.round(telemetry.tripMinutes)}
            valueMin={0}
            valueMax={tripMaxMinutes}
            cursorPct={tripPct}
            liveColor={tripLiveColor}
            zones={tripZones}
            ticks={tripTicks}
            labels={tripLabels}
            glowEnabled={glowEnabled}
          />
        </div>
      </article>

      {/* 2. ESTIMATED DISTANCE / AVG SPEED */}
      <article className="eh-card eh-enter-3 h-full min-h-0">
        <div className="relative z-[1] flex h-full w-full flex-col justify-between gap-2 px-3.5 py-3.5 [@media(max-height:640px)]:gap-1 [@media(max-height:640px)]:px-3 [@media(max-height:640px)]:py-2">
          <div className="flex min-w-0 items-center gap-1.5 text-[10px] font-semibold tracking-[0.015em] text-[var(--text-primary)] opacity-90">
            <Route
              className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <span className="truncate">РАСЧЁТНЫЙ ПРОБЕГ / СР. СКОРОСТЬ</span>
          </div>

          <div className="flex flex-col gap-1.5 [@media(max-height:640px)]:gap-0.5">
            <div className="flex items-baseline gap-1 leading-none whitespace-nowrap">
              <span className="font-telemetry text-[clamp(1.35rem,1.9vw,1.65rem)] font-bold tabular-nums text-[var(--text-primary)] [@media(max-height:640px)]:text-[1.22rem]">
                {telemetry.tripDistanceKm}
              </span>
              <span className="font-ui text-[11.5px] font-medium text-[var(--text-secondary)]">
                км ·
              </span>
              <span className="font-telemetry text-[clamp(1.35rem,1.9vw,1.65rem)] font-bold tabular-nums text-[var(--text-primary)] [@media(max-height:640px)]:text-[1.22rem]">
                {telemetry.avgSpeedKmh}
              </span>
              <span className="font-ui text-[11.5px] font-medium text-[var(--text-secondary)]">
                км/ч
              </span>
            </div>
            <span className="truncate text-[11px] text-[var(--text-muted)] [@media(max-height:640px)]:text-[10.5px]">
              Расчёт по скорости{showPidCodes ? ' (010D)' : ''}
            </span>
          </div>

          <HorizontalOpticalMeter
            ariaLabel={`Шкала средней скорости: ${telemetry.avgSpeedKmh} км/ч`}
            valueNow={telemetry.avgSpeedKmh}
            valueMin={0}
            valueMax={speedMax}
            cursorPct={speedPct}
            liveColor={speedLiveColor}
            zones={speedZones}
            ticks={speedTicks}
            labels={speedLabels}
            glowEnabled={glowEnabled}
          />
        </div>
      </article>

      {/* 3. IDLE SHARE */}
      <article className="eh-card eh-enter-4 h-full min-h-0">
        <div className="relative z-[1] flex h-full w-full flex-col justify-between gap-2 px-3.5 py-3.5 [@media(max-height:640px)]:gap-1 [@media(max-height:640px)]:px-3 [@media(max-height:640px)]:py-2">
          <div className="flex min-w-0 items-center gap-1.5 text-[10px] font-semibold tracking-[0.02em] text-[var(--text-primary)] opacity-90">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="shrink-0 text-[var(--text-secondary)]"
              aria-hidden="true"
            >
              <path d="M7 9h8l2 2h3v6h-3l-2 2H8l-2-2H4v-6h3V9z" />
              <path d="M10 6h4M12 6v3M2 12v4" />
            </svg>
            <span className="truncate">ДОЛЯ ХОЛОСТОГО ХОДА</span>
          </div>

          <div className="flex flex-col gap-1.5 [@media(max-height:640px)]:gap-0.5">
            <div className="flex items-baseline gap-1 leading-none">
              <span className="font-telemetry text-[clamp(1.35rem,1.9vw,1.65rem)] font-bold tabular-nums text-[var(--text-primary)] [@media(max-height:640px)]:text-[1.22rem]">
                {telemetry.idleSharePct}
              </span>
              <span className="font-ui text-xs font-medium text-[var(--text-secondary)]">
                %
              </span>
            </div>
            <span className="truncate text-[11px] text-[var(--text-muted)] [@media(max-height:640px)]:text-[10.5px]">
              Прогревы и пробки (0 км/ч)
            </span>
          </div>

          <HorizontalOpticalMeter
            ariaLabel={`Шкала доли холостого хода: ${telemetry.idleSharePct}%`}
            valueNow={telemetry.idleSharePct}
            valueMin={0}
            valueMax={100}
            cursorPct={idlePct}
            liveColor={idleLiveColor}
            zones={idleZones}
            ticks={idleTicks}
            labels={idleLabels}
            glowEnabled={glowEnabled}
          />
        </div>
      </article>

      {/* 4. COLD ENGINE OPERATION */}
      <article className="eh-card eh-enter-4 h-full min-h-0">
        <div className="relative z-[1] flex h-full w-full flex-col justify-between gap-2 px-3.5 py-3.5 [@media(max-height:640px)]:gap-1 [@media(max-height:640px)]:px-3 [@media(max-height:640px)]:py-2">
          <div className="flex min-w-0 items-center gap-1.5 text-[10px] font-semibold tracking-[0.02em] text-[var(--text-primary)] opacity-90">
            <Thermometer
              className="h-3.5 w-3.5 shrink-0 text-[var(--status-cold)]"
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <span className="truncate">НА ХОЛОДНОМ ДВИГАТЕЛЕ</span>
          </div>

          <div className="flex flex-col gap-1.5 [@media(max-height:640px)]:gap-0.5">
            <div className="flex items-baseline gap-1 leading-none">
              <span className="font-telemetry text-[clamp(1.35rem,1.9vw,1.65rem)] font-bold tabular-nums text-[var(--text-primary)] [@media(max-height:640px)]:text-[1.22rem]">
                {telemetry.coldEngineHours.toFixed(1)}
              </span>
              <span className="font-ui text-xs font-medium text-[var(--text-secondary)]">
                ч
              </span>
            </div>
            <span className="truncate text-[11px] text-[var(--text-muted)] [@media(max-height:640px)]:text-[10.5px]">
              Работа при ОЖ &lt; 60 °C
            </span>
          </div>

          <HorizontalOpticalMeter
            ariaLabel={`Шкала работы на холодном двигателе: ${telemetry.coldEngineHours.toFixed(1)} ч`}
            valueNow={Number(telemetry.coldEngineHours.toFixed(1))}
            valueMin={0}
            valueMax={coldScaleMax}
            cursorPct={coldPct}
            liveColor={coldLiveColor}
            zones={coldZones}
            ticks={coldTicks}
            labels={coldLabels}
            glowEnabled={glowEnabled}
          />
        </div>
      </article>
    </div>
  );
});
