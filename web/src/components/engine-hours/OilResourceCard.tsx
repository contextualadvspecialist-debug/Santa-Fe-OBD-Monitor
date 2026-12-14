import { useId, useMemo } from 'react';
import { AlertTriangle, CheckCircle2, OctagonAlert } from 'lucide-react';
import type { StatusInfo } from '../../utils/telemetry';
import { toAlertLevel } from '../../utils/telemetry';
import {
  OIL_ARC_END_DEG,
  OIL_ARC_START_DEG,
  OIL_DIAL_CX,
  OIL_DIAL_CY,
  OIL_DIAL_VIEW_H,
  OIL_DIAL_VIEW_W,
  buildOilDialSegments,
  buildOilDialTicks,
  computeOilNeedleGeometry,
  computeOilTickProximity,
  polarPointOnDial,
} from '../../utils/oilDialGeometry';
import {
  buildLimitMilestones,
  describeArcPath,
  DIAL_SPRING_CONFIG,
  getOilTonePalette,
  useSpringNumber,
} from './useEngineHoursMotion';

interface OilResourceCardProps {
  currentHours: number;
  limitHours: 200 | 250 | 300;
  remainingHours: number;
  percentUsed: number;
  status: StatusInfo;
  intervalStartDate: string;
  isEngineRunning: boolean;
  pidSuffix: string;
  isDark: boolean;
  glowEnabled: boolean;
  pulseKey: number;
}

const LATHE_GROOVE_RADII = [103, 110, 117, 124, 131, 138, 145, 152, 158];
const LIGHTGUIDE_R = 136.5;

export function OilResourceCard({
  currentHours,
  limitHours,
  remainingHours,
  percentUsed,
  status,
  intervalStartDate,
  isEngineRunning,
  pidSuffix,
  isDark,
  glowEnabled,
  pulseKey,
}: OilResourceCardProps) {
  const uid = useId().replace(/:/g, '');
  const id = (name: string) => `eh-oil-${uid}-${name}`;

  const alertLevel = toAlertLevel(status.level);
  const palette = useMemo(
    () => getOilTonePalette(status.level, isDark),
    [status.level, isDark],
  );

  // Strictly derived from real component variables: (remaining / limit) * 100%
  const remainingPct = useMemo(() => {
    if (limitHours <= 0) return 0;
    return Math.max(0, Math.min(100, (remainingHours / limitHours) * 100));
  }, [remainingHours, limitHours]);

  const clampedUsedRatio = Math.max(0, Math.min(1, percentUsed / 100));

  // Spring-damped normalized usage ratio (0..1) driving both arc needle & timeline cursor
  const smoothedRatio = useSpringNumber(
    clampedUsedRatio,
    DIAL_SPRING_CONFIG,
    Math.max(0, clampedUsedRatio - 0.025),
  );
  const clampedSmoothRatio = Math.max(0, Math.min(1, smoothedRatio));

  const milestones = useMemo(
    () => buildLimitMilestones(limitHours),
    [limitHours],
  );

  const needleDeg =
    OIL_ARC_START_DEG + clampedSmoothRatio * (OIL_ARC_END_DEG - OIL_ARC_START_DEG);

  // Discrete 30-segment smoked-acrylic LED lightguide & precision 5h/10h/50h vernier ticks
  const dialSegments = useMemo(
    () => buildOilDialSegments(limitHours, clampedSmoothRatio, isDark, 30, 1.05),
    [limitHours, clampedSmoothRatio, isDark],
  );

  const dialTicks = useMemo(() => buildOilDialTicks(limitHours), [limitHours]);

  // Physically sculpted 3D faceted needle geometry with hover drop shadow & bezel bounce
  const needleGeom = useMemo(
    () => computeOilNeedleGeometry(OIL_DIAL_CX, OIL_DIAL_CY, needleDeg, 95.5, 158.5),
    [needleDeg],
  );

  const needleAmbientCenter = useMemo(
    () => polarPointOnDial(OIL_DIAL_CX, OIL_DIAL_CY, 134, needleDeg),
    [needleDeg],
  );

  // Curved optical comet trail behind the sweeping needle
  const trailSpanDeg = Math.min(30, Math.max(5, needleDeg - OIL_ARC_START_DEG));
  const trailStartDeg = Math.max(OIL_ARC_START_DEG, needleDeg - trailSpanDeg);
  const trailArcPath =
    needleDeg - OIL_ARC_START_DEG > 0.35
      ? describeArcPath(OIL_DIAL_CX, OIL_DIAL_CY, LIGHTGUIDE_R, trailStartDeg, needleDeg)
      : '';

  const bezelBouncePath = useMemo(
    () =>
      describeArcPath(
        OIL_DIAL_CX,
        OIL_DIAL_CY,
        163.8,
        needleGeom.bezelBounceStartDeg,
        needleGeom.bezelBounceEndDeg,
      ),
    [needleGeom.bezelBounceStartDeg, needleGeom.bezelBounceEndDeg],
  );

  // Timeline micro-ticks (every 10 hours)
  const timelineMicroTicks = useMemo(() => {
    const count = Math.round(limitHours / 10);
    return Array.from({ length: count + 1 }, (_, i) => ({
      index: i,
      pct: (i / count) * 100,
      isMajor: (i * 10) % 50 === 0,
    }));
  }, [limitHours]);

  // Precomputed static structural arch paths for CNC titanium bezel & recessed lightguide trough
  const staticPaths = useMemo(
    () => ({
      leftHalo: describeArcPath(OIL_DIAL_CX, OIL_DIAL_CY, 193, 168, 204),
      rightHalo: describeArcPath(OIL_DIAL_CX, OIL_DIAL_CY, 193, 336, 372),
      bezelOuterChamfer: describeArcPath(OIL_DIAL_CX, OIL_DIAL_CY, 180, 166, 374),
      bezelMainBarrel: describeArcPath(OIL_DIAL_CX, OIL_DIAL_CY, 172.6, 166, 374),
      bezelTopSheen: describeArcPath(OIL_DIAL_CX, OIL_DIAL_CY, 176.2, 196, 344),
      bezelShoulderGlint: describeArcPath(OIL_DIAL_CX, OIL_DIAL_CY, 169, 210, 330),
      bezelMilledGroove: describeArcPath(OIL_DIAL_CX, OIL_DIAL_CY, 166.4, 167, 373),
      bezelInnerLip: describeArcPath(OIL_DIAL_CX, OIL_DIAL_CY, 164.2, 167, 373),
      bezelAoSeam: describeArcPath(OIL_DIAL_CX, OIL_DIAL_CY, 161.8, 167, 373),
      lightguideTrack: describeArcPath(
        OIL_DIAL_CX,
        OIL_DIAL_CY,
        LIGHTGUIDE_R,
        OIL_ARC_START_DEG - 1.2,
        OIL_ARC_END_DEG + 1.2,
      ),
      lightguideOuterRim: describeArcPath(
        OIL_DIAL_CX,
        OIL_DIAL_CY,
        LIGHTGUIDE_R + 6.2,
        OIL_ARC_START_DEG - 1.2,
        OIL_ARC_END_DEG + 1.2,
      ),
      lightguideInnerRim: describeArcPath(
        OIL_DIAL_CX,
        OIL_DIAL_CY,
        LIGHTGUIDE_R - 6.2,
        OIL_ARC_START_DEG - 1.2,
        OIL_ARC_END_DEG + 1.2,
      ),
      fullColorArc: describeArcPath(
        OIL_DIAL_CX,
        OIL_DIAL_CY,
        LIGHTGUIDE_R,
        OIL_ARC_START_DEG,
        OIL_ARC_END_DEG,
      ),
      sapphireRim: describeArcPath(OIL_DIAL_CX, OIL_DIAL_CY, 159.2, 204, 336),
    }),
    [],
  );

  const cursorPct = Math.max(0.6, Math.min(99.4, clampedSmoothRatio * 100));

  const StatusIcon =
    status.level === 'critical'
      ? OctagonAlert
      : status.level === 'warning'
        ? AlertTriangle
        : CheckCircle2;

  return (
    <section
      className="eh-card eh-enter-1 flex-1 min-h-0"
      data-alert={alertLevel ?? 'none'}
      data-testid="oil-resource-card"
    >
      {/* Card Header */}
      <header className="eh-card-header shrink-0">
        <div className="flex min-w-0 items-center gap-2">
          {/* Custom OEM Oil Can Vector Icon */}
          <svg
            width="20"
            height="16"
            viewBox="0 0 24 18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0 text-[var(--text-secondary)]"
            aria-hidden="true"
          >
            <path d="M5 10.5 L3.2 8.2 L5.2 6.8 L7 8.5" />
            <path d="M6.8 8.5 H14.5 L19.8 5.8 L20.8 7.1 L15.5 13 H6.8 Z" />
            <path d="M9.5 8.5 V6.2 M8 6.2 H11.4" />
            <path
              d="M21.2 9.4 C21.2 9.4 22.3 11 22.3 11.9 C22.3 12.6 21.8 13.1 21.2 13.1 C20.6 13.1 20.1 12.6 20.1 11.9 C20.1 11 21.2 9.4 21.2 9.4 Z"
              fill="currentColor"
              stroke="none"
            />
          </svg>
          <h2 className="truncate text-[13px] font-semibold tracking-[0.06em] text-[var(--text-primary)]">
            РЕСУРС МАСЛА · МОТОЧАСЫ
            {pidSuffix && (
              <span className="ml-1.5 text-[10px] font-normal tracking-normal text-[var(--text-muted)]">
                {pidSuffix}
              </span>
            )}
          </h2>
        </div>

        {/* Dynamic Status Badge matching Reference (✔ Ресурс в норме) */}
        <span
          data-testid="oil-status-badge"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-semibold whitespace-nowrap transition-colors duration-200"
          style={{
            backgroundColor: palette.badgeBg,
            borderColor: palette.badgeBorder,
            color: palette.badgeText,
            boxShadow:
              glowEnabled && isDark
                ? `0 0 14px ${palette.glow.replace('0.52', '0.24').replace('0.5', '0.24')}, inset 0 1px 0 rgba(255,255,255,0.08)`
                : 'inset 0 1px 0 rgba(255,255,255,0.7)',
          }}
        >
          <StatusIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{status.label}</span>
        </span>
      </header>

      {/* Main Body */}
      <div className="flex flex-1 min-h-0 flex-col justify-between gap-3 px-4 pt-3 pb-3.5">
        {/* Top Hero Zone: Full-Width Panoramic 3D Brushed Titanium Instrument Gauge */}
        <div className="relative flex flex-1 min-h-[190px] w-full items-center justify-center">
          <svg
            viewBox={`0 0 ${OIL_DIAL_VIEW_W} ${OIL_DIAL_VIEW_H}`}
            className="h-full max-h-[340px] w-full max-w-[620px] select-none"
            preserveAspectRatio="xMidYMid meet"
              role="meter"
              aria-label={`Наработка моточасов: ${currentHours.toFixed(1)} из ${limitHours} ч`}
              aria-valuemin={0}
              aria-valuemax={limitHours}
              aria-valuenow={Number(currentHours.toFixed(1))}
            >
              <defs>
                {/* 6-Stop CNC-Machined Titanium Outer Chamfer */}
                <linearGradient id={id('bezel-outer')} x1="10%" y1="0%" x2="90%" y2="100%">
                  {isDark ? (
                    <>
                      <stop offset="0%" stopColor="#d2e1f4" />
                      <stop offset="18%" stopColor="#62738c" />
                      <stop offset="38%" stopColor="#263142" />
                      <stop offset="58%" stopColor="#94a6bf" />
                      <stop offset="78%" stopColor="#1c2533" />
                      <stop offset="100%" stopColor="#adc0d9" />
                    </>
                  ) : (
                    <>
                      <stop offset="0%" stopColor="#64748b" />
                      <stop offset="18%" stopColor="#f8fafc" />
                      <stop offset="40%" stopColor="#94a3b8" />
                      <stop offset="64%" stopColor="#475569" />
                      <stop offset="84%" stopColor="#e2e8f0" />
                      <stop offset="100%" stopColor="#334155" />
                    </>
                  )}
                </linearGradient>

                {/* Anisotropic Brushed Gunmetal / Satin Aluminum Main Barrel */}
                <linearGradient id={id('bezel-main')} x1="0%" y1="12%" x2="100%" y2="88%">
                  {isDark ? (
                    <>
                      <stop offset="0%" stopColor="#8fa4c2" />
                      <stop offset="20%" stopColor="#263245" />
                      <stop offset="44%" stopColor="#6f839f" />
                      <stop offset="66%" stopColor="#151d2a" />
                      <stop offset="85%" stopColor="#566882" />
                      <stop offset="100%" stopColor="#95a9c6" />
                    </>
                  ) : (
                    <>
                      <stop offset="0%" stopColor="#475569" />
                      <stop offset="22%" stopColor="#f1f5f9" />
                      <stop offset="46%" stopColor="#7c8da3" />
                      <stop offset="70%" stopColor="#ffffff" />
                      <stop offset="88%" stopColor="#8596ac" />
                      <stop offset="100%" stopColor="#334155" />
                    </>
                  )}
                </linearGradient>

                {/* Diamond-Cut Inner Bezel Chamfer Lip */}
                <linearGradient id={id('bezel-inner')} x1="16%" y1="0%" x2="84%" y2="100%">
                  <stop
                    offset="0%"
                    stopColor={isDark ? '#f0f7ff' : '#ffffff'}
                    stopOpacity={isDark ? 0.84 : 0.96}
                  />
                  <stop
                    offset="42%"
                    stopColor={isDark ? '#54657d' : '#94a3b8'}
                    stopOpacity="0.42"
                  />
                  <stop
                    offset="72%"
                    stopColor={isDark ? '#1e2736' : '#64748b'}
                    stopOpacity="0.34"
                  />
                  <stop
                    offset="100%"
                    stopColor={isDark ? '#b8cbe4' : '#475569'}
                    stopOpacity={isDark ? 0.58 : 0.72}
                  />
                </linearGradient>

                {/* Curved Metallic Specular Glint Sweep along Bezel */}
                <linearGradient id={id('bezel-glint')} x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
                  <stop offset="32%" stopColor="#e6f2ff" stopOpacity={isDark ? 0.42 : 0.92} />
                  <stop offset="50%" stopColor="#ffffff" stopOpacity={isDark ? 0.68 : 1} />
                  <stop offset="68%" stopColor="#e6f2ff" stopOpacity={isDark ? 0.36 : 0.85} />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
                </linearGradient>

                {/* Deep Recessed OLED Dial Well Substrate */}
                <radialGradient id={id('dial-well')} cx="50%" cy="62%" r="60%">
                  {isDark ? (
                    <>
                      <stop offset="0%" stopColor="#1e2d44" />
                      <stop offset="46%" stopColor="#101928" />
                      <stop offset="82%" stopColor="#080e18" />
                      <stop offset="100%" stopColor="#03050a" />
                    </>
                  ) : (
                    <>
                      <stop offset="0%" stopColor="#ffffff" />
                      <stop offset="52%" stopColor="#f3f7fc" />
                      <stop offset="84%" stopColor="#e1e9f3" />
                      <stop offset="100%" stopColor="#cbd6e5" />
                    </>
                  )}
                </radialGradient>

                {/* Deep Cylindrical Ambient Occlusion Wall Shadow */}
                <radialGradient id={id('wall-ao')} cx="50%" cy="50%" r="50%">
                  <stop offset="66%" stopColor="#000000" stopOpacity="0" />
                  <stop offset="85%" stopColor="#000000" stopOpacity={isDark ? 0.46 : 0.1} />
                  <stop offset="94%" stopColor="#000000" stopOpacity={isDark ? 0.86 : 0.26} />
                  <stop offset="100%" stopColor="#000000" stopOpacity={isDark ? 0.98 : 0.4} />
                </radialGradient>

                {/* Recessed Binnacle Upper Hood Overhang Shadow */}
                <linearGradient id={id('hood-shadow')} x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#000000" stopOpacity={isDark ? 0.62 : 0.16} />
                  <stop offset="24%" stopColor="#000000" stopOpacity={isDark ? 0.22 : 0.05} />
                  <stop offset="52%" stopColor="#000000" stopOpacity="0" />
                </linearGradient>

                {/* Diagonal Brushed Optical Sheen across Dial Substrate */}
                <linearGradient id={id('dial-sheen')} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
                  <stop offset="46%" stopColor="#dbeafe" stopOpacity={isDark ? 0.055 : 0.24} />
                  <stop offset="52%" stopColor="#ffffff" stopOpacity={isDark ? 0.015 : 0.06} />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
                </linearGradient>

                {/* Recessed Stepped Central Telemetry Dish */}
                <radialGradient id={id('center-dish')} cx="50%" cy="46%" r="58%">
                  {isDark ? (
                    <>
                      <stop offset="0%" stopColor="#1b293f" />
                      <stop offset="58%" stopColor="#0e1623" />
                      <stop offset="88%" stopColor="#080d16" />
                      <stop offset="100%" stopColor="#04070d" />
                    </>
                  ) : (
                    <>
                      <stop offset="0%" stopColor="#ffffff" />
                      <stop offset="62%" stopColor="#f4f8fc" />
                      <stop offset="90%" stopColor="#e3ebf4" />
                      <stop offset="100%" stopColor="#cfdbe8" />
                    </>
                  )}
                </radialGradient>

                {/* Metallic Bevel Ring around Central Dish */}
                <linearGradient id={id('dish-ring')} x1="15%" y1="0%" x2="85%" y2="100%">
                  <stop
                    offset="0%"
                    stopColor={isDark ? '#d8e8fc' : '#ffffff'}
                    stopOpacity={isDark ? 0.52 : 0.95}
                  />
                  <stop
                    offset="48%"
                    stopColor={isDark ? '#4a5b73' : '#94a3b8'}
                    stopOpacity="0.28"
                  />
                  <stop
                    offset="100%"
                    stopColor={isDark ? '#9fb3cd' : '#475569'}
                    stopOpacity={isDark ? 0.4 : 0.52}
                  />
                </linearGradient>

                {/* Outer Floating Halo Gradient */}
                <linearGradient id={id('halo-vert')} x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor={palette.primary} stopOpacity="0.03" />
                  <stop offset="55%" stopColor={palette.primary} stopOpacity={isDark ? 0.72 : 0.5} />
                  <stop offset="100%" stopColor={palette.primary} stopOpacity="0.02" />
                </linearGradient>

                {/* Active Comet Trail Gradient */}
                <linearGradient id={id('comet-grad')} x1="0%" y1="100%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor={palette.primary} stopOpacity="0.04" />
                  <stop offset="100%" stopColor={palette.primary} stopOpacity="0.96" />
                </linearGradient>

                {/* Curved Anti-Reflective Sapphire Crystal Specular Dome */}
                <linearGradient id={id('sapphire')} x1="16%" y1="0%" x2="68%" y2="66%">
                  <stop
                    offset="0%"
                    stopColor={isDark ? '#e0f2fe' : '#ffffff'}
                    stopOpacity={isDark ? 0.095 : 0.5}
                  />
                  <stop
                    offset="34%"
                    stopColor={isDark ? '#93c5fd' : '#ffffff'}
                    stopOpacity={isDark ? 0.03 : 0.16}
                  />
                  <stop offset="58%" stopColor="#ffffff" stopOpacity="0" />
                </linearGradient>

                {/* Metallic Collar Cap Gradient for 3D Needle Pivot */}
                <radialGradient id={id('collar-metal')} cx="35%" cy="30%" r="68%">
                  <stop offset="0%" stopColor={isDark ? '#eef6ff' : '#ffffff'} />
                  <stop offset="48%" stopColor={isDark ? '#64748b' : '#94a3b8'} />
                  <stop offset="100%" stopColor={isDark ? '#1e293b' : '#475569'} />
                </radialGradient>

                {/* Localized Status Ambient Glow near Needle */}
                <radialGradient id={id('needle-ambient')} cx="50%" cy="50%" r="50%">
                  <stop
                    offset="0%"
                    stopColor={palette.primary}
                    stopOpacity={isDark ? '0.46' : '0.22'}
                  />
                  <stop
                    offset="52%"
                    stopColor={palette.primary}
                    stopOpacity={isDark ? '0.14' : '0.06'}
                  />
                  <stop offset="100%" stopColor={palette.primary} stopOpacity="0" />
                </radialGradient>

                {/* Bottom Panoramic Fade-Out Mask (keeps 180° horizon & 0/limit marks 100% crisp) */}
                <linearGradient id={id('bottom-fade-grad')} x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
                  <stop offset="93%" stopColor="#ffffff" stopOpacity="1" />
                  <stop offset="97.5%" stopColor="#ffffff" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
                </linearGradient>
                <mask id={id('panoramic-mask')}>
                  <rect
                    x="0"
                    y="0"
                    width={OIL_DIAL_VIEW_W}
                    height={OIL_DIAL_VIEW_H}
                    fill={`url(#${id('bottom-fade-grad')})`}
                  />
                </mask>

                {/* Needle Optical Glow Filter */}
                <filter id={id('needle-glow')} x="-50%" y="-50%" width="200%" height="200%">
                  <feGaussianBlur stdDeviation="3.4" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>

                {/* Subtle Real Cast Shadow for Floating 3D Needle */}
                <filter id={id('needle-shadow')} x="-40%" y="-40%" width="180%" height="180%">
                  <feGaussianBlur stdDeviation="1.8" />
                </filter>

                {/* Hero Numeral Subtle Optical Depth */}
                <filter id={id('hero-depth')} x="-25%" y="-25%" width="150%" height="150%">
                  <feDropShadow
                    dx="0"
                    dy="2"
                    stdDeviation={isDark ? '2.4' : '1.2'}
                    floodColor="#000000"
                    floodOpacity={isDark ? '0.68' : '0.15'}
                  />
                  {glowEnabled && isDark && (
                    <feDropShadow
                      dx="0"
                      dy="0"
                      stdDeviation="5"
                      floodColor={palette.primary}
                      floodOpacity="0.22"
                    />
                  )}
                </filter>

                <clipPath id={id('dial-clip')}>
                  <circle cx={OIL_DIAL_CX} cy={OIL_DIAL_CY} r="160.8" />
                </clipPath>
              </defs>

              <g mask={`url(#${id('panoramic-mask')})`}>
                {/* 1. Subtle Outer Cockpit Optical Halo Framing Arcs */}
                <g aria-hidden="true">
                  <path
                    d={staticPaths.leftHalo}
                    fill="none"
                    stroke={`url(#${id('halo-vert')})`}
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                  <path
                    d={staticPaths.rightHalo}
                    fill="none"
                    stroke={`url(#${id('halo-vert')})`}
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                  {glowEnabled && isDark && (
                    <>
                      <path
                        d={staticPaths.leftHalo}
                        fill="none"
                        stroke={palette.primary}
                        strokeWidth="6"
                        strokeLinecap="round"
                        opacity="0.12"
                      />
                      <path
                        d={staticPaths.rightHalo}
                        fill="none"
                        stroke={palette.primary}
                        strokeWidth="6"
                        strokeLinecap="round"
                        opacity="0.12"
                      />
                    </>
                  )}
                </g>

                {/* 2. Deep Multi-Stage Cast Shadow Grounding Heavy Titanium Housing */}
                <circle
                  cx={OIL_DIAL_CX}
                  cy={OIL_DIAL_CY + 3.2}
                  r="182"
                  fill="none"
                  stroke={isDark ? 'rgba(0, 0, 0, 0.84)' : 'rgba(15, 23, 42, 0.18)'}
                  strokeWidth="9.5"
                  aria-hidden="true"
                />
                <circle
                  cx={OIL_DIAL_CX}
                  cy={OIL_DIAL_CY + 1.2}
                  r="181.5"
                  fill="none"
                  stroke={isDark ? 'rgba(0, 0, 0, 0.58)' : 'rgba(15, 23, 42, 0.09)'}
                  strokeWidth="4.2"
                  aria-hidden="true"
                />

                {/* 3. Deep Recessed Cylindrical OLED Dial Face + Concentric Lathe Micro-Grooves */}
                <circle
                  cx={OIL_DIAL_CX}
                  cy={OIL_DIAL_CY}
                  r="166"
                  fill={`url(#${id('dial-well')})`}
                />

                <g clipPath={`url(#${id('dial-clip')})`} aria-hidden="true">
                  {LATHE_GROOVE_RADII.map((r, idx) => (
                    <circle
                      key={r}
                      cx={OIL_DIAL_CX}
                      cy={OIL_DIAL_CY}
                      r={r}
                      fill="none"
                      stroke={isDark ? '#d8e6f8' : '#334155'}
                      strokeWidth={idx % 2 === 0 ? 0.65 : 0.35}
                      opacity={isDark ? (idx % 2 === 0 ? 0.065 : 0.032) : 0.065}
                    />
                  ))}
                  {/* Diagonal anisotropic brushed sheen */}
                  <rect
                    x={OIL_DIAL_CX - 166}
                    y={OIL_DIAL_CY - 166}
                    width="332"
                    height="332"
                    fill={`url(#${id('dial-sheen')})`}
                    transform={`rotate(-28 ${OIL_DIAL_CX} ${OIL_DIAL_CY})`}
                  />
                  {/* Localized volumetric caustic wash near sweeping needle */}
                  {glowEnabled && (
                    <circle
                      cx={needleAmbientCenter.x}
                      cy={needleAmbientCenter.y}
                      r="54"
                      fill={`url(#${id('needle-ambient')})`}
                    />
                  )}
                </g>

                {/* Deep Cylindrical Ambient Occlusion Perimeter & Upper Binnacle Hood Shadow */}
                <circle
                  cx={OIL_DIAL_CX}
                  cy={OIL_DIAL_CY}
                  r="161.2"
                  fill={`url(#${id('wall-ao')})`}
                  aria-hidden="true"
                />
                <circle
                  cx={OIL_DIAL_CX}
                  cy={OIL_DIAL_CY}
                  r="161"
                  fill={`url(#${id('hood-shadow')})`}
                  aria-hidden="true"
                />

                {/* 4. Recessed Smoked-Acrylic 30-Segment Optical LED Lightguide Channel */}
                <g aria-hidden="true">
                  {/* Recessed dark optical trough floor */}
                  <path
                    d={staticPaths.lightguideTrack}
                    fill="none"
                    stroke={isDark ? '#04070e' : '#c8d4e3'}
                    strokeWidth="12.6"
                    strokeLinecap="round"
                  />
                  {/* Outer trough AO bevel */}
                  <path
                    d={staticPaths.lightguideOuterRim}
                    fill="none"
                    stroke={isDark ? 'rgba(0, 0, 0, 0.84)' : 'rgba(15, 23, 42, 0.2)'}
                    strokeWidth="1.2"
                    strokeLinecap="round"
                  />
                  {/* Inner trough metallic catch-light */}
                  <path
                    d={staticPaths.lightguideInnerRim}
                    fill="none"
                    stroke={isDark ? 'rgba(203, 220, 244, 0.14)' : 'rgba(255, 255, 255, 0.68)'}
                    strokeWidth="0.9"
                    strokeLinecap="round"
                  />

                  {/* Discrete micro-prism LED segments */}
                  {dialSegments.map((seg) => {
                    const segPath = describeArcPath(
                      OIL_DIAL_CX,
                      OIL_DIAL_CY,
                      LIGHTGUIDE_R,
                      seg.startDeg,
                      seg.endDeg,
                    );
                    const isLit = seg.fill > 0.02;
                    const inactiveStroke =
                      seg.zone === 'critical'
                        ? isDark
                          ? 'rgba(168, 28, 58, 0.34)'
                          : 'rgba(190, 18, 60, 0.18)'
                        : seg.zone === 'warning'
                          ? isDark
                            ? 'rgba(146, 98, 22, 0.24)'
                            : 'rgba(180, 83, 9, 0.15)'
                          : isDark
                            ? '#131c2b'
                            : '#dde6f1';

                    const activeOpacity = Math.min(
                      1,
                      (0.38 + seg.headFade * 0.62) * Math.min(1, seg.fill * 1.15),
                    );

                    return (
                      <g key={seg.index}>
                        {/* Always-visible recessed smoked-acrylic micro-block */}
                        <path
                          d={segPath}
                          fill="none"
                          stroke={inactiveStroke}
                          strokeWidth="7.4"
                          strokeLinecap="butt"
                        />
                        {!isLit && (
                          <path
                            d={describeArcPath(
                              OIL_DIAL_CX,
                              OIL_DIAL_CY,
                              LIGHTGUIDE_R - 2.3,
                              seg.startDeg,
                              seg.endDeg,
                            )}
                            fill="none"
                            stroke={
                              isDark ? 'rgba(226, 238, 255, 0.06)' : 'rgba(255, 255, 255, 0.5)'
                            }
                            strokeWidth="0.85"
                            strokeLinecap="butt"
                          />
                        )}
                        {isLit && (
                          <>
                            {glowEnabled && isDark && (
                              <path
                                d={segPath}
                                fill="none"
                                stroke={seg.color}
                                strokeWidth="11"
                                strokeLinecap="butt"
                                opacity={activeOpacity * 0.32}
                              />
                            )}
                            <path
                              d={segPath}
                              fill="none"
                              stroke={seg.color}
                              strokeWidth="7.4"
                              strokeLinecap="butt"
                              opacity={activeOpacity}
                            />
                            {/* Inner bright optical-fiber highlight along lit prism */}
                            <path
                              d={describeArcPath(
                                OIL_DIAL_CX,
                                OIL_DIAL_CY,
                                LIGHTGUIDE_R - 1.4,
                                seg.startDeg,
                                seg.endDeg,
                              )}
                              fill="none"
                              stroke={seg.coreColor}
                              strokeWidth="1.6"
                              strokeLinecap="butt"
                              opacity={activeOpacity * (isDark ? 0.62 : 0.42)}
                            />
                          </>
                        )}
                      </g>
                    );
                  })}

                  {/* Curved Luminous Comet Trail directly behind sweeping needle */}
                  {trailArcPath && (
                    <path
                      d={trailArcPath}
                      fill="none"
                      stroke={`url(#${id('comet-grad')})`}
                      strokeWidth="4.2"
                      strokeLinecap="round"
                      opacity={isDark ? 0.82 : 0.52}
                      filter={glowEnabled ? `url(#${id('needle-glow')})` : undefined}
                    />
                  )}

                  {/* Optical recalibration pulse ring when limit changes or counter resets */}
                  {pulseKey > 0 && (
                    <path
                      key={pulseKey}
                      d={staticPaths.fullColorArc}
                      fill="none"
                      stroke={isDark ? '#7dd3fc' : '#0284c7'}
                      strokeWidth="7.5"
                      strokeLinecap="round"
                      className="eh-optical-pulse"
                    />
                  )}
                </g>

                {/* 5. High-Density Laser-Etched Vernier Ticks (5h / 10h / 50h) + Proximity Illumination */}
                <g aria-hidden="true">
                  {dialTicks.map((tick) => {
                    const rOuter = 158.2;
                    const rInner =
                      tick.kind === 'major' ? 145 : tick.kind === 'minor' ? 150.2 : 153.8;
                    const p1 = polarPointOnDial(OIL_DIAL_CX, OIL_DIAL_CY, rOuter, tick.deg);
                    const p2 = polarPointOnDial(OIL_DIAL_CX, OIL_DIAL_CY, rInner, tick.deg);
                    const proximity = computeOilTickProximity(tick.deg, needleDeg);
                    const isPassed = tick.deg <= needleDeg + 0.4;

                    const baseStroke =
                      tick.zone === 'critical'
                        ? isDark
                          ? '#fb7185'
                          : '#dc2626'
                        : tick.zone === 'warning'
                          ? isDark
                            ? '#fbbf24'
                            : '#d97706'
                          : proximity > 0.45
                            ? isDark
                              ? '#ffffff'
                              : palette.primary
                            : isPassed
                              ? palette.primary
                              : isDark
                                ? '#7e93b0'
                                : '#64748b';

                    const baseOpacity =
                      tick.kind === 'major'
                        ? isPassed || tick.zone !== 'normal'
                          ? 0.94
                          : 0.72
                        : tick.kind === 'minor'
                          ? isPassed
                            ? 0.76
                            : 0.46
                          : isPassed
                            ? 0.52
                            : 0.28;

                    const finalOpacity = Math.min(1, baseOpacity + proximity * 0.42);
                    const strokeW =
                      (tick.kind === 'major' ? 2.2 : tick.kind === 'minor' ? 1.2 : 0.8) +
                      proximity * 0.55;

                    return (
                      <g key={tick.hours}>
                        {glowEnabled && isDark && tick.kind === 'major' && proximity > 0.25 && (
                          <line
                            x1={p1.x.toFixed(1)}
                            y1={p1.y.toFixed(1)}
                            x2={p2.x.toFixed(1)}
                            y2={p2.y.toFixed(1)}
                            stroke={palette.primary}
                            strokeWidth="5.4"
                            strokeLinecap="round"
                            opacity={proximity * 0.36}
                          />
                        )}
                        <line
                          x1={p1.x.toFixed(1)}
                          y1={p1.y.toFixed(1)}
                          x2={p2.x.toFixed(1)}
                          y2={p2.y.toFixed(1)}
                          stroke={baseStroke}
                          strokeWidth={strokeW.toFixed(2)}
                          strokeLinecap="round"
                          opacity={finalOpacity.toFixed(2)}
                        />
                      </g>
                    );
                  })}
                </g>

                {/* 6. Calibrated Illuminated Inner Scale Numerals (Seated Beneath Sapphire Crystal) */}
                <g aria-hidden="true">
                  {dialTicks
                    .filter((t) => t.kind === 'major' && t.label)
                    .map((tick) => {
                      const isZero = tick.hours === 0;
                      const isMax = tick.hours === limitHours;
                      const displayDeg = isZero ? 180.2 : isMax ? 359.8 : tick.deg;
                      const labelR = isZero || isMax ? 116 : 117.5;
                      const pos = polarPointOnDial(OIL_DIAL_CX, OIL_DIAL_CY, labelR, displayDeg);
                      const proximity = computeOilTickProximity(tick.deg, needleDeg);
                      const isPassed = tick.deg <= needleDeg + 1;

                      const fill =
                        tick.zone === 'critical'
                          ? isDark
                            ? '#fb7185'
                            : '#dc2626'
                          : proximity > 0.42
                            ? isDark
                              ? '#ffffff'
                              : palette.primary
                            : isPassed
                              ? isDark
                                ? '#e6effb'
                                : '#0f172a'
                              : isDark
                                ? '#8da1bc'
                                : '#475569';

                      return (
                        <g key={`num-${tick.hours}`}>
                          {glowEnabled && isDark && proximity > 0.3 && (
                            <text
                              x={pos.x.toFixed(1)}
                              y={(pos.y + 4).toFixed(1)}
                              textAnchor="middle"
                              className="font-telemetry tabular-nums"
                              fontSize={(12.5 + proximity * 1.4).toFixed(1)}
                              fontWeight="700"
                              fill={palette.primary}
                              opacity={(proximity * 0.45).toFixed(2)}
                              filter={`url(#${id('needle-glow')})`}
                            >
                              {tick.label}
                            </text>
                          )}
                          <text
                            x={pos.x.toFixed(1)}
                            y={(pos.y + 4).toFixed(1)}
                            textAnchor="middle"
                            className="font-telemetry tabular-nums"
                            fontSize={(12.5 + proximity * 1.2).toFixed(1)}
                            fontWeight={proximity > 0.35 || isMax ? '700' : '600'}
                            fill={fill}
                            opacity={(isPassed ? 0.96 : 0.68 + proximity * 0.32).toFixed(2)}
                          >
                            {tick.label}
                          </text>
                        </g>
                      );
                    })}
                </g>

                {/* 7. Recessed Stepped Central Telemetry Dish */}
                <g aria-hidden="true">
                  <circle
                    cx={OIL_DIAL_CX}
                    cy={OIL_DIAL_CY + 1.8}
                    r="96.5"
                    fill="none"
                    stroke={isDark ? 'rgba(0, 0, 0, 0.78)' : 'rgba(15, 23, 42, 0.16)'}
                    strokeWidth="4.2"
                  />
                  <circle
                    cx={OIL_DIAL_CX}
                    cy={OIL_DIAL_CY}
                    r="95.5"
                    fill={`url(#${id('center-dish')})`}
                  />
                  <circle
                    cx={OIL_DIAL_CX}
                    cy={OIL_DIAL_CY}
                    r="95.5"
                    fill="none"
                    stroke={`url(#${id('dish-ring')})`}
                    strokeWidth="1.6"
                  />
                  <circle
                    cx={OIL_DIAL_CX}
                    cy={OIL_DIAL_CY}
                    r="88.5"
                    fill="none"
                    stroke={isDark ? 'rgba(148, 174, 212, 0.12)' : 'rgba(100, 116, 139, 0.18)'}
                    strokeWidth="0.9"
                  />
                </g>

                {/* 8. Multi-Stage CNC-Machined 3D Brushed Titanium Outer Bezel */}
                <g aria-hidden="true">
                  <path
                    d={staticPaths.bezelOuterChamfer}
                    fill="none"
                    stroke={`url(#${id('bezel-outer')})`}
                    strokeWidth="3.8"
                    strokeLinecap="butt"
                  />
                  <path
                    d={staticPaths.bezelMainBarrel}
                    fill="none"
                    stroke={`url(#${id('bezel-main')})`}
                    strokeWidth="11.2"
                    strokeLinecap="butt"
                  />
                  {/* Upper & shoulder metallic specular catch-lights */}
                  <path
                    d={staticPaths.bezelTopSheen}
                    fill="none"
                    stroke={`url(#${id('bezel-glint')})`}
                    strokeWidth="1.7"
                    strokeLinecap="round"
                  />
                  <path
                    d={staticPaths.bezelShoulderGlint}
                    fill="none"
                    stroke={`url(#${id('bezel-glint')})`}
                    strokeWidth="1"
                    strokeLinecap="round"
                    opacity="0.52"
                  />
                  {/* Precision CNC index notches at 9, 12, and 3 o'clock on titanium barrel */}
                  {[180, 270, 360].map((deg) => {
                    const n1 = polarPointOnDial(OIL_DIAL_CX, OIL_DIAL_CY, 169.2, deg);
                    const n2 = polarPointOnDial(OIL_DIAL_CX, OIL_DIAL_CY, 176.2, deg);
                    return (
                      <line
                        key={deg}
                        x1={n1.x.toFixed(1)}
                        y1={n1.y.toFixed(1)}
                        x2={n2.x.toFixed(1)}
                        y2={n2.y.toFixed(1)}
                        stroke={isDark ? 'rgba(226, 238, 255, 0.36)' : 'rgba(51, 65, 85, 0.38)'}
                        strokeWidth="1.5"
                        strokeLinecap="round"
                      />
                    );
                  })}
                  {/* Milled step groove */}
                  <path
                    d={staticPaths.bezelMilledGroove}
                    fill="none"
                    stroke={isDark ? 'rgba(4, 7, 13, 0.8)' : 'rgba(51, 65, 85, 0.26)'}
                    strokeWidth="1.4"
                  />
                  {/* Diamond-cut inner specular lip */}
                  <path
                    d={staticPaths.bezelInnerLip}
                    fill="none"
                    stroke={`url(#${id('bezel-inner')})`}
                    strokeWidth="2.2"
                  />
                  {/* Localized optical light bounce cast by needle onto inner titanium chamfer */}
                  {glowEnabled && bezelBouncePath && (
                    <path
                      d={bezelBouncePath}
                      fill="none"
                      stroke={palette.primary}
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      opacity={isDark ? 0.78 : 0.42}
                    />
                  )}
                  {/* Deep dark seam separating bezel from cylindrical dial wall */}
                  <path
                    d={staticPaths.bezelAoSeam}
                    fill="none"
                    stroke={isDark ? 'rgba(2, 4, 8, 0.95)' : 'rgba(15, 23, 42, 0.28)'}
                    strokeWidth="2.2"
                  />
                </g>

                {/* 9. Physically Sculpted 3D Faceted Optical Needle Assembly (with Hover Cast Shadow) */}
                <g aria-hidden="true">
                  {/* Soft cast shadow floating beneath needle onto recessed dial face */}
                  <polygon
                    points={needleGeom.shadowBladePoints}
                    fill={isDark ? 'rgba(0, 0, 0, 0.72)' : 'rgba(15, 23, 42, 0.26)'}
                    filter={`url(#${id('needle-shadow')})`}
                  />

                  {/* Optical needle blade & glowing spine */}
                  <g filter={glowEnabled ? `url(#${id('needle-glow')})` : undefined}>
                    {/* Soft bloom silhouette */}
                    {glowEnabled && isDark && (
                      <polygon
                        points={needleGeom.fullBladePoints}
                        fill={palette.primary}
                        opacity="0.34"
                      />
                    )}
                    {/* Shaded 3D facet with subtle dark bevel */}
                    <polygon
                      points={needleGeom.shadeFacetPoints}
                      fill={palette.primary}
                      opacity={isDark ? 0.84 : 0.94}
                    />
                    <polygon
                      points={needleGeom.shadeFacetPoints}
                      fill="#000000"
                      opacity={isDark ? 0.32 : 0.2}
                    />
                    {/* Lit specular 3D facet with knife-edge catch-light */}
                    <polygon
                      points={needleGeom.litFacetPoints}
                      fill={palette.primary}
                      opacity="1"
                    />
                    <polygon
                      points={needleGeom.litFacetPoints}
                      fill="#ffffff"
                      opacity={isDark ? 0.34 : 0.45}
                    />
                    {/* Razor-sharp incandescent white optical-fiber spine */}
                    <line
                      x1={needleGeom.spineStart.x.toFixed(2)}
                      y1={needleGeom.spineStart.y.toFixed(2)}
                      x2={needleGeom.spineEnd.x.toFixed(2)}
                      y2={needleGeom.spineEnd.y.toFixed(2)}
                      stroke="#ffffff"
                      strokeWidth="1.65"
                      strokeLinecap="round"
                      opacity={isDark ? 0.98 : 0.92}
                    />
                  </g>

                  {/* Machined metallic pivot collar shoe riding along central dish rim */}
                  <circle
                    cx={needleGeom.collarCenter.x.toFixed(2)}
                    cy={needleGeom.collarCenter.y.toFixed(2)}
                    r="6.2"
                    fill={`url(#${id('collar-metal')})`}
                    stroke={isDark ? 'rgba(2, 4, 8, 0.82)' : 'rgba(15, 23, 42, 0.24)'}
                    strokeWidth="1"
                  />
                  <circle
                    cx={needleGeom.collarCenter.x.toFixed(2)}
                    cy={needleGeom.collarCenter.y.toFixed(2)}
                    r="3.2"
                    fill={palette.primary}
                  />
                  <circle
                    cx={needleGeom.collarCenter.x.toFixed(2)}
                    cy={needleGeom.collarCenter.y.toFixed(2)}
                    r="1.35"
                    fill="#ffffff"
                    opacity="0.95"
                  />
                </g>

                {/* 10. Anti-Reflective Curved Sapphire Crystal Glass Overlay (Sits Above Ticks & Needle) */}
                <g clipPath={`url(#${id('dial-clip')})`} pointerEvents="none" aria-hidden="true">
                  <ellipse
                    cx={OIL_DIAL_CX - 26}
                    cy={OIL_DIAL_CY - 96}
                    rx="148"
                    ry="78"
                    fill={`url(#${id('sapphire')})`}
                    transform={`rotate(-14 ${OIL_DIAL_CX - 26} ${OIL_DIAL_CY - 96})`}
                  />
                  <path
                    d={staticPaths.sapphireRim}
                    fill="none"
                    stroke={isDark ? 'rgba(186, 230, 253, 0.16)' : 'rgba(255, 255, 255, 0.72)'}
                    strokeWidth="1.2"
                    strokeLinecap="round"
                  />
                </g>
              </g>

              {/* 11. Central Hero Digital Telemetry Readout (Crisp Unmasked Typography) */}
              <text
                x={OIL_DIAL_CX}
                y={OIL_DIAL_CY - 70}
                textAnchor="middle"
                className="font-ui"
                fontSize="8.8"
                fontWeight="600"
                letterSpacing="0.16em"
                fill={isDark ? 'rgba(148, 172, 204, 0.74)' : 'rgba(71, 85, 105, 0.8)'}
              >
                МОТОЧАСЫ
              </text>
              <text
                x={OIL_DIAL_CX}
                y={OIL_DIAL_CY - 19}
                textAnchor="middle"
                className="font-telemetry tabular-nums"
                fontSize="58"
                fontWeight="700"
                letterSpacing="-0.025em"
                fill={isDark ? '#f4f9ff' : '#0f172a'}
                filter={`url(#${id('hero-depth')})`}
              >
                {currentHours.toFixed(1)}
              </text>
              <text
                x={OIL_DIAL_CX}
                y={OIL_DIAL_CY + 9}
                textAnchor="middle"
                className="font-ui tabular-nums"
                fontSize="16"
                fontWeight="500"
                fill={isDark ? '#9eb0c8' : '#475569'}
              >
                / {limitHours} ч
              </text>
            </svg>
        </div>

        {/* Remaining Resource Telemetry Strip */}
        <div className="eh-recessed shrink-0 grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 py-2.5">
          {/* Left Metric: Remaining Hours */}
          <div className="flex flex-col items-center justify-center gap-0.5 text-center">
            <span className="text-[10.5px] font-semibold tracking-[0.08em] text-[var(--text-secondary)]">
              ОСТАТОК
            </span>
            <div className="flex items-baseline gap-1.5 leading-none">
              <span
                data-testid="oil-remaining-hours"
                className="font-telemetry text-[clamp(1.65rem,2.3vw,2.2rem)] font-bold leading-none tabular-nums transition-colors duration-200"
                style={{
                  color: palette.primary,
                  textShadow:
                    glowEnabled && isDark
                      ? `0 0 18px ${palette.glow.replace('0.52', '0.35')}`
                      : undefined,
                }}
              >
                {remainingHours.toFixed(1)}
              </span>
              <span
                className="font-ui text-base font-semibold leading-none"
                style={{ color: palette.primary }}
              >
                ч
              </span>
            </div>
          </div>

          {/* Vertical Hairline Divider */}
          <div
            aria-hidden="true"
            className="h-10 w-px"
            style={{
              background: isDark
                ? 'linear-gradient(180deg, rgba(148, 163, 184, 0.04) 0%, rgba(148, 163, 184, 0.28) 50%, rgba(148, 163, 184, 0.04) 100%)'
                : 'linear-gradient(180deg, rgba(148, 163, 184, 0.08) 0%, rgba(148, 163, 184, 0.5) 50%, rgba(148, 163, 184, 0.08) 100%)',
            }}
          />

          {/* Right Metric: Remaining Resource Percentage */}
          <div className="flex flex-col items-center justify-center gap-0.5 text-center">
            <span className="text-[10.5px] font-semibold tracking-[0.08em] text-[var(--text-secondary)]">
              ЗАПАС РЕСУРСА
            </span>
            <div className="flex items-baseline gap-0.5 leading-none">
              <span
                data-testid="oil-remaining-pct"
                className="font-telemetry text-[clamp(1.65rem,2.3vw,2.2rem)] font-bold leading-none tabular-nums transition-colors duration-200"
                style={{
                  color: palette.secondaryPct,
                  textShadow:
                    glowEnabled && isDark
                      ? `0 0 18px ${
                          status.level === 'normal'
                            ? 'rgba(56, 189, 248, 0.32)'
                            : palette.glow.replace('0.5', '0.32')
                        }`
                      : undefined,
                }}
              >
                {remainingPct.toFixed(1)}
              </span>
              <span
                className="font-telemetry text-lg font-semibold leading-none"
                style={{ color: palette.secondaryPct }}
              >
                %
              </span>
            </div>
          </div>
        </div>

        {/* Lower Linear Timeline Track inside Card */}
        <div className="shrink-0 px-1 pt-0.5">
          {(() => {
            const normalEndPct = ((limitHours - 50) / limitHours) * 100;
            const warnWidthPct = (25 / limitHours) * 100;
            const critStartPct = ((limitHours - 25) / limitHours) * 100;
            const critWidthPct = (25 / limitHours) * 100;

            return (
              <div
                role="meter"
                aria-label={`Линейная шкала интервала замены масла: ${currentHours.toFixed(1)} из ${limitHours} ч`}
                aria-valuemin={0}
                aria-valuemax={limitHours}
                aria-valuenow={Number(currentHours.toFixed(1))}
                className="relative h-[26px] w-full overflow-hidden rounded-[9px] border border-[var(--border-subtle)] select-none"
                style={{
                  background: 'var(--hud-drum-bg)',
                  boxShadow: 'var(--hud-drum-shadow)',
                }}
              >
                {/* Semantic zone bands & top/bottom precision rails */}
                <div className="pointer-events-none" aria-hidden="true">
                  {/* Normal operating zone */}
                  <div
                    className="absolute inset-y-0 left-0"
                    style={{
                      width: `${normalEndPct}%`,
                      backgroundColor: 'var(--status-ok)',
                      opacity: isDark ? 0.08 : 0.1,
                    }}
                  />
                  <div
                    className="absolute top-0 left-0 h-[2px]"
                    style={{
                      width: `${normalEndPct}%`,
                      backgroundColor: 'var(--status-ok)',
                      opacity: 0.72,
                    }}
                  />
                  <div
                    className="absolute bottom-0 left-0 h-[1.5px]"
                    style={{
                      width: `${normalEndPct}%`,
                      backgroundColor: 'var(--status-ok)',
                      opacity: 0.55,
                    }}
                  />

                  {/* Warning zone (last 50h..25h) */}
                  <div
                    className="absolute inset-y-0"
                    style={{
                      left: `${normalEndPct}%`,
                      width: `${warnWidthPct}%`,
                      backgroundColor: 'var(--status-warn)',
                      opacity: isDark ? 0.16 : 0.18,
                    }}
                  />
                  <div
                    className="absolute top-0 h-[2px]"
                    style={{
                      left: `${normalEndPct}%`,
                      width: `${warnWidthPct}%`,
                      backgroundColor: 'var(--status-warn)',
                      opacity: 0.85,
                    }}
                  />
                  <div
                    className="absolute bottom-0 h-[1.5px]"
                    style={{
                      left: `${normalEndPct}%`,
                      width: `${warnWidthPct}%`,
                      backgroundColor: 'var(--status-warn)',
                      opacity: 0.65,
                    }}
                  />

                  {/* Critical redline zone (final 25h) */}
                  <div
                    className="absolute inset-y-0"
                    style={{
                      left: `${critStartPct}%`,
                      width: `${critWidthPct}%`,
                      backgroundColor: 'var(--status-crit)',
                      opacity: isDark ? 0.2 : 0.2,
                    }}
                  />
                  <div
                    className="absolute top-0 h-[2px]"
                    style={{
                      left: `${critStartPct}%`,
                      width: `${critWidthPct}%`,
                      backgroundColor: 'var(--status-crit)',
                      opacity: 0.92,
                    }}
                  />
                  <div
                    className="absolute bottom-0 h-[1.5px]"
                    style={{
                      left: `${critStartPct}%`,
                      width: `${critWidthPct}%`,
                      backgroundColor: 'var(--status-crit)',
                      opacity: 0.78,
                    }}
                  />
                </div>

                {/* Ambient trough backlight bloom behind active value */}
                {glowEnabled && cursorPct > 1 && (
                  <div
                    className="pointer-events-none absolute inset-y-0 left-0"
                    style={{
                      width: `${cursorPct}%`,
                      background: `linear-gradient(90deg, transparent 0%, color-mix(in srgb, ${palette.primary} 15%, transparent) 60%, color-mix(in srgb, ${palette.primary} 34%, transparent) 100%)`,
                    }}
                    aria-hidden="true"
                  />
                )}

                {/* Recessed inner optical channel containing 3D backlit micro-prism bar */}
                <div
                  className="pointer-events-none absolute inset-x-[4px] top-[5.5px] bottom-[5.5px] overflow-hidden rounded-[4.5px] bg-[var(--rpm-track)]/45"
                  aria-hidden="true"
                >
                  <div
                    className="relative h-full overflow-hidden rounded-[4px]"
                    style={{
                      width: `${cursorPct}%`,
                      background: `linear-gradient(180deg, color-mix(in srgb, ${palette.primary} 66%, #ffffff) 0%, ${palette.primary} 46%, color-mix(in srgb, ${palette.primary} 76%, #000000) 100%)`,
                      boxShadow: glowEnabled
                        ? `inset 0 1px 0 rgba(255, 255, 255, 0.48), 0 0 12px color-mix(in srgb, ${palette.primary} 56%, transparent)`
                        : 'inset 0 1px 0 rgba(255, 255, 255, 0.34)',
                    }}
                  >
                    {/* Fine micro-prism optical grooves */}
                    <div
                      className="absolute inset-0"
                      style={{
                        backgroundImage:
                          'repeating-linear-gradient(90deg, transparent 0px, transparent 7px, rgba(0, 0, 0, 0.24) 7px, rgba(0, 0, 0, 0.24) 8.5px)',
                      }}
                    />
                  </div>

                  {/* Subtle light impulse sweep when limit changes or resets */}
                  {pulseKey > 0 && (
                    <div
                      key={`tl-flash-${pulseKey}`}
                      className="eh-timeline-flash pointer-events-none absolute inset-y-0 w-1/3"
                      style={{
                        background:
                          'linear-gradient(90deg, transparent 0%, rgba(186, 230, 253, 0.78) 50%, transparent 100%)',
                      }}
                    />
                  )}
                </div>

                {/* Engraved vernier graduation ticks along top & bottom rails */}
                <div
                  className="pointer-events-none absolute inset-0 z-[8]"
                  aria-hidden="true"
                >
                  {timelineMicroTicks
                    .filter((t) => t.pct > 0 && t.pct < 100)
                    .map((tick) => {
                      const tickHours = tick.index * 10;
                      const tickColor =
                        tickHours >= limitHours - 25
                          ? 'var(--status-crit)'
                          : tickHours >= limitHours - 50
                            ? 'var(--status-warn)'
                            : isDark
                              ? 'rgba(203, 220, 244, 0.85)'
                              : 'rgba(51, 65, 85, 0.72)';

                      return (
                        <div
                          key={tick.index}
                          className="absolute inset-y-0 -translate-x-1/2"
                          style={{ left: `${tick.pct}%` }}
                        >
                          <span
                            className="block rounded-b-full"
                            style={{
                              width: tick.isMajor ? '1.5px' : '1px',
                              height: tick.isMajor ? '6.5px' : '3.5px',
                              backgroundColor: tickColor,
                              opacity: tick.isMajor ? 0.78 : 0.36,
                            }}
                          />
                          <span
                            className="absolute bottom-0 left-0 block rounded-t-full"
                            style={{
                              width: tick.isMajor ? '1.5px' : '1px',
                              height: tick.isMajor ? '6.5px' : '3.5px',
                              backgroundColor: tickColor,
                              opacity: tick.isMajor ? 0.78 : 0.36,
                            }}
                          />
                        </div>
                      );
                    })}
                </div>

                {/* Subtle side cylindrical vignette for recessed physical depth */}
                <div
                  className="pointer-events-none absolute inset-0 z-[10] opacity-40"
                  style={{ background: 'var(--hud-drum-vignette)' }}
                  aria-hidden="true"
                />

                {/* Anti-reflective upper instrument glass specular reflection */}
                <div
                  className="pointer-events-none absolute inset-0 z-[12]"
                  style={{ background: 'var(--hud-glass-sheen)' }}
                  aria-hidden="true"
                />

                {/* Spring-damped precision dual-layer optical needle assembly */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 z-20 -translate-x-1/2"
                  style={{ left: `${cursorPct}%` }}
                >
                  {/* Top beveled micro-chevron */}
                  <svg
                    viewBox="0 0 12 6"
                    className="absolute top-0 left-1/2 h-[5.5px] w-[11px] -translate-x-1/2"
                    style={{
                      filter: glowEnabled
                        ? `drop-shadow(0 1px 2.5px color-mix(in srgb, ${palette.primary} 75%, transparent))`
                        : 'drop-shadow(0 1px 1px rgba(15, 23, 42, 0.35))',
                    }}
                  >
                    <polygon points="1,0 11,0 6,5.8" fill={palette.primary} />
                    <polygon
                      points="3,0 9,0 6,3.6"
                      fill="#ffffff"
                      fillOpacity="0.54"
                    />
                  </svg>

                  {/* Outer glowing optical needle casing */}
                  <div
                    className="absolute top-[2px] bottom-[2px] left-1/2 w-[2.5px] -translate-x-1/2 rounded-full"
                    style={{
                      backgroundColor: palette.primary,
                      boxShadow: glowEnabled
                        ? `0 0 2px rgba(15, 23, 42, 0.58), 0 0 9px 1px color-mix(in srgb, ${palette.primary} 82%, transparent)`
                        : '0 0 2px rgba(15, 23, 42, 0.5)',
                    }}
                  />

                  {/* Razor-sharp incandescent white inner filament */}
                  <div className="absolute top-[3.5px] bottom-[3.5px] left-1/2 w-[1px] -translate-x-1/2 rounded-full bg-white/95" />

                  {/* Bottom micro-pointer anchored to lower bezel */}
                  <svg
                    viewBox="0 0 10 5"
                    className="absolute bottom-0 left-1/2 h-[4.5px] w-[9px] -translate-x-1/2"
                  >
                    <polygon
                      points="5,0 9.5,5 0.5,5"
                      fill={palette.primary}
                      fillOpacity="0.94"
                    />
                  </svg>
                </div>
              </div>
            );
          })()}

          {/* Dynamic Milestone Labels Row */}
          <div className="relative mt-1.5 h-[28px] w-full select-none">
            {milestones.map((m, idx) => {
              const isFirst = idx === 0;
              const isLast = idx === milestones.length - 1;
              const alignClass = isFirst
                ? 'items-start text-left'
                : isLast
                  ? 'items-end text-right -translate-x-full'
                  : 'items-center text-center -translate-x-1/2';

              return (
                <div
                  key={m.hours}
                  className={`absolute top-0 flex flex-col whitespace-nowrap leading-[1.2] ${alignClass}`}
                  style={{ left: `${m.ratio * 100}%` }}
                >
                  <span className="font-telemetry text-[11px] font-semibold tabular-nums text-[var(--text-primary)] opacity-90">
                    {m.topLabel}
                  </span>
                  {m.bottomLabel && (
                    <span className="text-[10px] text-[var(--text-muted)]">
                      {m.bottomLabel}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Recessed Bottom Footer Bar */}
        <div className="eh-recessed shrink-0 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-[11.5px]">
          <span className="text-[var(--text-secondary)]">
            Старт интервала:{' '}
            <span className="font-telemetry font-medium text-[var(--text-primary)]">
              {intervalStartDate}
            </span>
          </span>

          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5 items-center justify-center" aria-hidden="true">
              {isEngineRunning && (
                <span
                  className="eh-beacon-ring absolute inset-0 rounded-full"
                  style={{ backgroundColor: isDark ? '#34d399' : '#059669' }}
                />
              )}
              <span
                className={`relative h-2 w-2 rounded-full ${isEngineRunning ? 'eh-live-breathe' : ''}`}
                style={{
                  backgroundColor: isEngineRunning
                    ? isDark
                      ? '#34d399'
                      : '#059669'
                    : isDark
                      ? '#64748b'
                      : '#94a3b8',
                  boxShadow:
                    isEngineRunning && glowEnabled && isDark
                      ? '0 0 8px rgba(52, 211, 153, 0.85)'
                      : undefined,
                }}
              />
            </span>
            <span className="text-[var(--text-secondary)]">
              {isEngineRunning
                ? 'Идёт учёт (двигатель работает)'
                : 'Учёт на паузе (ДВС заглушен)'}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
