import {
  forwardRef,
  memo,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
} from 'react';

export const VOLTMETER_MIN_V = 10.0;
export const VOLTMETER_MAX_V = 16.0;
const START_DEG = -135;
const END_DEG = 135;
const TRAIL_SLICE_COUNT = 7;

export interface GaugeZone {
  from: number;
  to: number;
  color: string;
  opacity: number;
  glow: number;
}

export interface VoltmeterFrameUpdate {
  voltage: number | null;
  accentVar: string;
  bladeLightColor: string;
  displayText: string;
  valueFillVar: string;
  showValueGlow?: boolean;
}

export interface VoltmeterGaugeHandle {
  renderFrame: (update: VoltmeterFrameUpdate) => void;
}

interface VoltmeterGauge3DProps {
  ariaLabel: string;
  centerLabel: string;
  zones: GaugeZone[];
  initialDisplayText: string;
  initialAccentVar: string;
  initialBladeLightColor: string;
  initialValueFillVar: string;
  showValueGlow?: boolean;
  glowEnabled?: boolean;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function voltageToDeg(v: number): number {
  const t = clamp((v - VOLTMETER_MIN_V) / (VOLTMETER_MAX_V - VOLTMETER_MIN_V), 0, 1);
  return START_DEG + t * (END_DEG - START_DEG);
}

function polarToXY(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number,
): string {
  if (Math.abs(endAngle - startAngle) < 0.05) return '';
  const start = polarToXY(cx, cy, r, endAngle);
  const end = polarToXY(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

interface TickSpec {
  key: number;
  deg: number;
  isMajor: boolean;
  isMedium: boolean;
  x1: string;
  y1: string;
  x2: string;
  y2: string;
  sx1: string;
  sy1: string;
  sx2: string;
  sy2: string;
}

interface NumberSpec {
  key: number;
  deg: number;
  x: string;
  y: string;
  text: string;
}

const BRUSHED_GROOVE_RADII: number[] = (() => {
  const radii: number[] = [];
  for (let r = 68; r <= 116; r += 3.4) {
    radii.push(Number(r.toFixed(1)));
  }
  return radii;
})();

const STATIC_SCALE: { ticks: TickSpec[]; nums: NumberSpec[] } = (() => {
  const ticks: TickSpec[] = [];
  const nums: NumberSpec[] = [];
  for (let i = 0; i <= 60; i++) {
    const v = VOLTMETER_MIN_V + i * 0.1;
    const deg = voltageToDeg(v);
    const isMajor = i % 10 === 0;
    const isMedium = !isMajor && i % 5 === 0;
    const rOuter = 112;
    const rInner = isMajor ? 98 : isMedium ? 103.5 : 107.5;
    const p1 = polarToXY(140, 140, rOuter, deg);
    const p2 = polarToXY(140, 140, rInner, deg);

    ticks.push({
      key: i,
      deg,
      isMajor,
      isMedium,
      x1: p1.x.toFixed(2),
      y1: p1.y.toFixed(2),
      x2: p2.x.toFixed(2),
      y2: p2.y.toFixed(2),
      sx1: (p1.x + 0.8).toFixed(2),
      sy1: (p1.y + 1.1).toFixed(2),
      sx2: (p2.x + 0.8).toFixed(2),
      sy2: (p2.y + 1.1).toFixed(2),
    });

    if (isMajor) {
      const pText = polarToXY(140, 140, 82.5, deg);
      nums.push({
        key: i,
        deg,
        x: pText.x.toFixed(2),
        y: (pText.y + 5.2).toFixed(2),
        text: String(Math.round(v)),
      });
    }
  }
  return { ticks, nums };
})();

const TRAIL_INDICES = Array.from({ length: TRAIL_SLICE_COUNT }, (_, i) => i);

export const VoltmeterGauge3D = memo(
  forwardRef<VoltmeterGaugeHandle, VoltmeterGauge3DProps>(
    function VoltmeterGauge3D(
      {
        ariaLabel,
        centerLabel,
        zones,
        initialDisplayText,
        initialAccentVar,
        initialBladeLightColor,
        initialValueFillVar,
        showValueGlow = false,
        glowEnabled = true,
      },
      ref,
    ) {
      const rawUid = useId();
      const uid = `bat-${rawUid.replace(/[^a-zA-Z0-9_-]/g, '')}`;

      const ids = useMemo(
        () => ({
          bezelOuter: `${uid}-bezelOuter`,
          bezelInner: `${uid}-bezelInner`,
          bezelLip: `${uid}-bezelLip`,
          dialFace: `${uid}-dialFace`,
          dialWellAO: `${uid}-dialWellAO`,
          dialSheen: `${uid}-dialSheen`,
          centerBezelMetal: `${uid}-centerBezelMetal`,
          centerWellGrad: `${uid}-centerWellGrad`,
          needleSaddleGrad: `${uid}-needleSaddleGrad`,
          glassReflect: `${uid}-glassReflect`,
          glassRimBot: `${uid}-glassRimBot`,
          glowOptic: `${uid}-glowOptic`,
          ambientGlowSoft: `${uid}-ambientGlowSoft`,
        }),
        [uid],
      );

  const zonePaths = useMemo(
    () =>
      zones.map((z, idx) => ({
        key: idx,
        arcD: describeArc(140, 140, 116, voltageToDeg(z.from), voltageToDeg(z.to)),
        glowD:
          z.glow > 0
            ? describeArc(
                140,
                140,
                111.5,
                voltageToDeg(z.from),
                voltageToDeg(z.to),
              )
            : '',
        color: z.color,
        opacity: z.opacity,
        glow: z.glow,
      })),
    [zones],
  );

  const needleGroupRef = useRef<SVGGElement | null>(null);
  const needleShadowRef = useRef<SVGGElement | null>(null);
  const needleAuraRef = useRef<SVGLineElement | null>(null);
  const needleBladeLRef = useRef<SVGPolygonElement | null>(null);
  const needleBladeRRef = useRef<SVGPolygonElement | null>(null);
  const emitterGlowRef = useRef<SVGRectElement | null>(null);
  const coreRingRef = useRef<SVGCircleElement | null>(null);
  const valTextRef = useRef<SVGTextElement | null>(null);
  const unitTextRef = useRef<SVGTextElement | null>(null);

  const trailRefs = useRef<Array<SVGPathElement | null>>([]);
  const tickRefs = useRef<Array<SVGLineElement | null>>([]);
  const numRefs = useRef<Array<SVGTextElement | null>>([]);

  // Cached last-lit state to minimize redundant SVG attribute mutations
  const tickLitCacheRef = useRef<number[]>(
    STATIC_SCALE.ticks.map(() => -1),
  );
  const numLitCacheRef = useRef<number[]>(
    STATIC_SCALE.nums.map(() => -1),
  );
  const lastAccentRef = useRef<string>('');

  useImperativeHandle(
    ref,
    () => ({
      renderFrame({
        voltage,
        accentVar,
        bladeLightColor,
        displayText,
        valueFillVar,
        showValueGlow: frameValueGlow,
      }) {
        const hasValue = voltage !== null && Number.isFinite(voltage);
        const deg = hasValue ? voltageToDeg(voltage) : START_DEG;
        const rot = `rotate(${deg.toFixed(2)} 140 140)`;

        if (needleGroupRef.current) {
          needleGroupRef.current.setAttribute('transform', rot);
          needleGroupRef.current.setAttribute('opacity', hasValue ? '1' : '0.35');
        }
        if (needleShadowRef.current) {
          needleShadowRef.current.setAttribute('transform', rot);
          needleShadowRef.current.setAttribute('opacity', hasValue ? '1' : '0.35');
        }
        if (needleAuraRef.current) {
          needleAuraRef.current.setAttribute('stroke', accentVar);
          needleAuraRef.current.setAttribute(
            'opacity',
            hasValue && glowEnabled ? '0.24' : '0',
          );
        }
        if (needleBladeLRef.current) {
          needleBladeLRef.current.setAttribute('fill', bladeLightColor);
        }
        if (needleBladeRRef.current) {
          needleBladeRRef.current.setAttribute('fill', accentVar);
        }
        if (emitterGlowRef.current) {
          emitterGlowRef.current.setAttribute('fill', accentVar);
          emitterGlowRef.current.setAttribute('opacity', hasValue ? '1' : '0.25');
        }
        if (coreRingRef.current) {
          coreRingRef.current.setAttribute('stroke', accentVar);
          coreRingRef.current.setAttribute('opacity', hasValue ? '0.44' : '0.16');
        }
        if (valTextRef.current) {
          if (valTextRef.current.textContent !== displayText) {
            valTextRef.current.textContent = displayText;
          }
          valTextRef.current.setAttribute('fill', valueFillVar);
          const useGlow =
            glowEnabled &&
            (frameValueGlow !== undefined ? frameValueGlow : showValueGlow);
          if (useGlow && hasValue) {
            valTextRef.current.setAttribute('filter', `url(#${ids.glowOptic})`);
          } else {
            valTextRef.current.removeAttribute('filter');
          }
        }
        if (unitTextRef.current) {
          unitTextRef.current.setAttribute('opacity', hasValue ? '1' : '0');
        }

        // Update silky tapered optical trail behind needle
        const span = hasValue ? Math.min(54, Math.max(0, deg - START_DEG)) : 0;
        for (let k = 0; k < TRAIL_SLICE_COUNT; k++) {
          const p = trailRefs.current[k];
          if (!p) continue;
          if (span < 0.8) {
            if (p.getAttribute('d') !== '') p.setAttribute('d', '');
            continue;
          }
          const t0 = k / TRAIL_SLICE_COUNT;
          const t1 = (k + 1) / TRAIL_SLICE_COUNT;
          const a0 = deg - span * (1 - t0);
          const a1 =
            deg - span * (1 - t1) + (k < TRAIL_SLICE_COUNT - 1 ? 0.5 : 0);
          const intensity = Math.pow(t1, 2.1);
          p.setAttribute(
            'd',
            describeArc(140, 140, 91, a0, Math.min(deg, a1)),
          );
          p.setAttribute('stroke', accentVar);
          p.setAttribute('stroke-width', (4.5 + t1 * 12).toFixed(1));
          p.setAttribute(
            'stroke-opacity',
            ((glowEnabled ? 0.025 : 0.018) + intensity * (glowEnabled ? 0.24 : 0.16)).toFixed(3),
          );
        }

        // Dynamic proximity lighting for ticks & numbers
        const accentChanged = lastAccentRef.current !== accentVar;
        lastAccentRef.current = accentVar;

        for (let i = 0; i < STATIC_SCALE.ticks.length; i++) {
          const el = tickRefs.current[i];
          if (!el) continue;
          const spec = STATIC_SCALE.ticks[i];
          const dist = Math.abs(deg - spec.deg);
          const lit =
            hasValue && dist < 22
              ? Math.round((1 - dist / 22) * 10) / 10
              : 0;
          if (lit !== tickLitCacheRef.current[i] || (accentChanged && lit > 0)) {
            tickLitCacheRef.current[i] = lit;
            if (lit > 0.55) {
              el.setAttribute('stroke', 'var(--bat-tick-lit)');
              el.setAttribute('opacity', '1');
            } else if (lit > 0) {
              el.setAttribute('stroke', accentVar);
              el.setAttribute('opacity', (0.55 + lit * 0.45).toFixed(2));
            } else {
              el.setAttribute(
                'stroke',
                spec.isMajor ? 'var(--bat-tick-major)' : 'var(--bat-tick-minor)',
              );
              el.removeAttribute('opacity');
            }
          }
        }

        for (let i = 0; i < STATIC_SCALE.nums.length; i++) {
          const el = numRefs.current[i];
          if (!el) continue;
          const spec = STATIC_SCALE.nums[i];
          const dist = Math.abs(deg - spec.deg);
          const lit =
            hasValue && dist < 34
              ? Math.round((1 - dist / 34) * 10) / 10
              : 0;
          if (lit !== numLitCacheRef.current[i] || (accentChanged && lit > 0)) {
            numLitCacheRef.current[i] = lit;
            if (lit > 0.45) {
              el.setAttribute('fill', 'var(--bat-dial-num-lit)');
              el.setAttribute('font-weight', '700');
            } else if (lit > 0) {
              el.setAttribute('fill', accentVar);
              el.setAttribute('font-weight', '600');
            } else {
              el.setAttribute('fill', 'var(--bat-dial-num)');
              el.setAttribute('font-weight', '600');
            }
          }
        }
      },
    }),
    [ids.glowOptic, showValueGlow, glowEnabled],
  );

  const initialHasValue = initialDisplayText !== '—';

  return (
    <div className="bat-gauge-stage">
      <svg
        className={glowEnabled ? 'bat-gauge-svg' : 'bat-gauge-svg bat-gauge-svg--no-glow'}
        viewBox="0 0 280 280"
        role="img"
        aria-label={ariaLabel}
      >
        <defs>
          {/* Multi-stop CNC Brushed Titanium Bezel Gradients */}
          <linearGradient id={ids.bezelOuter} x1="12%" y1="8%" x2="88%" y2="92%">
            <stop offset="0%" stopColor="var(--bat-bezel-hi)" />
            <stop offset="22%" stopColor="var(--bat-bezel-mid)" />
            <stop offset="48%" stopColor="var(--bat-bezel-dark)" />
            <stop offset="72%" stopColor="var(--bat-bezel-deep)" />
            <stop offset="88%" stopColor="var(--bat-bezel-mid)" />
            <stop offset="100%" stopColor="var(--bat-bezel-hi)" />
          </linearGradient>
          <linearGradient id={ids.bezelInner} x1="88%" y1="90%" x2="12%" y2="10%">
            <stop offset="0%" stopColor="var(--bat-bezel-hi)" />
            <stop offset="30%" stopColor="var(--bat-bezel-dark)" />
            <stop offset="62%" stopColor="var(--bat-bezel-deep)" />
            <stop offset="100%" stopColor="var(--bat-bezel-mid)" />
          </linearGradient>
          <linearGradient id={ids.bezelLip} x1="18%" y1="12%" x2="82%" y2="88%">
            <stop offset="0%" stopColor="var(--bat-bezel-hi)" stopOpacity="0.88" />
            <stop offset="45%" stopColor="var(--bat-bezel-dark)" stopOpacity="0.4" />
            <stop offset="100%" stopColor="var(--bat-bezel-hi)" stopOpacity="0.38" />
          </linearGradient>
          <radialGradient id={ids.dialFace} cx="50%" cy="44%" r="56%">
            <stop offset="0%" stopColor="var(--bat-dial-face-1)" />
            <stop offset="76%" stopColor="var(--bat-dial-face-2)" />
            <stop offset="100%" stopColor="var(--bat-bezel-deep)" />
          </radialGradient>
          <radialGradient id={ids.dialWellAO} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(0,0,0,0)" />
            <stop offset="74%" stopColor="rgba(0,0,0,0)" />
            <stop offset="91%" stopColor="var(--bat-dial-ao)" stopOpacity="0.46" />
            <stop offset="100%" stopColor="var(--bat-dial-ao)" stopOpacity="0.96" />
          </radialGradient>
          <linearGradient id={ids.dialSheen} x1="15%" y1="0%" x2="85%" y2="100%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.065)" />
            <stop offset="42%" stopColor="rgba(255,255,255,0)" />
            <stop offset="68%" stopColor="rgba(255,255,255,0.035)" />
            <stop offset="100%" stopColor="var(--bat-dial-sheen-bot)" />
          </linearGradient>
          <linearGradient
            id={ids.centerBezelMetal}
            x1="15%"
            y1="10%"
            x2="85%"
            y2="90%"
          >
            <stop offset="0%" stopColor="var(--bat-bezel-hi)" />
            <stop offset="45%" stopColor="var(--bat-bezel-dark)" />
            <stop offset="100%" stopColor="var(--bat-bezel-mid)" />
          </linearGradient>
          <radialGradient id={ids.centerWellGrad} cx="50%" cy="40%" r="58%">
            <stop offset="0%" stopColor="var(--bat-dial-core-1)" />
            <stop offset="75%" stopColor="var(--bat-dial-core-2)" />
            <stop offset="100%" stopColor="var(--bat-bezel-deep)" />
          </radialGradient>
          <linearGradient
            id={ids.needleSaddleGrad}
            x1="0%"
            y1="0%"
            x2="100%"
            y2="100%"
          >
            <stop offset="0%" stopColor="var(--bat-needle-base-1)" />
            <stop offset="55%" stopColor="var(--bat-needle-base-2)" />
            <stop offset="100%" stopColor="var(--bat-bezel-hi)" />
          </linearGradient>
          <linearGradient
            id={ids.glassReflect}
            x1="15%"
            y1="0%"
            x2="65%"
            y2="100%"
          >
            <stop offset="0%" stopColor="var(--bat-glass-hi)" />
            <stop offset="55%" stopColor="rgba(255,255,255,0.02)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0)" />
          </linearGradient>
          <linearGradient
            id={ids.glassRimBot}
            x1="0%"
            y1="0%"
            x2="100%"
            y2="100%"
          >
            <stop offset="0%" stopColor="rgba(255,255,255,0)" />
            <stop offset="100%" stopColor="var(--bat-glass-rim)" />
          </linearGradient>

          {/* Lightweight Optical Filters (only mounted when glowEnabled, never on animated layers) */}
          {glowEnabled && (
            <>
              <filter
                id={ids.glowOptic}
                x="-30%"
                y="-30%"
                width="160%"
                height="160%"
              >
                <feGaussianBlur stdDeviation="2.0" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
              <filter
                id={ids.ambientGlowSoft}
                x="-30%"
                y="-30%"
                width="160%"
                height="160%"
              >
                <feGaussianBlur stdDeviation="3.4" />
              </filter>
            </>
          )}
        </defs>

        {/* Outer Recessed Housing Groove */}
        <circle cx="140" cy="140" r="138" fill="var(--bat-outer-groove)" />
        {/* Multi-Stepped Machined Titanium Bezel */}
        <circle cx="140" cy="140" r="135" fill={`url(#${ids.bezelOuter})`} />
        <circle
          cx="140"
          cy="140"
          r="133.2"
          fill="none"
          stroke="rgba(255,255,255,0.16)"
          strokeWidth="0.6"
        />
        <circle cx="140" cy="140" r="127.5" fill={`url(#${ids.bezelInner})`} />
        <circle
          cx="140"
          cy="140"
          r="123.5"
          fill="none"
          stroke={`url(#${ids.bezelLip})`}
          strokeWidth="1.4"
        />

        {/* Recessed Dial Face + Concentric Brushed Grooves */}
        <circle cx="140" cy="140" r="121" fill={`url(#${ids.dialFace})`} />
        <g fill="none">
          {BRUSHED_GROOVE_RADII.map((r) => (
            <circle
              key={r}
              cx="140"
              cy="140"
              r={r}
              stroke="var(--bat-dial-groove)"
              strokeWidth="0.7"
            />
          ))}
        </g>
        <circle
          cx="140"
          cy="140"
          r="121"
          fill={`url(#${ids.dialSheen})`}
          pointerEvents="none"
        />
        <circle
          cx="140"
          cy="140"
          r="121"
          fill={`url(#${ids.dialWellAO})`}
          pointerEvents="none"
        />

        {/* Color Zone Soft Optical Bloom (static only) + Crisp Edge-Lit Arcs */}
        {glowEnabled && (
          <g fill="none" filter={`url(#${ids.ambientGlowSoft})`}>
            {zonePaths.map((z) =>
              z.glowD ? (
                <path
                  key={z.key}
                  d={z.glowD}
                  stroke={z.color}
                  strokeWidth="8"
                  opacity={z.glow}
                />
              ) : null,
            )}
          </g>
        )}
        <g fill="none" strokeLinecap="butt">
          {zonePaths.map((z) =>
            z.arcD ? (
              <path
                key={z.key}
                d={z.arcD}
                stroke={z.color}
                strokeWidth="4.2"
                opacity={z.opacity}
              />
            ) : null,
          )}
        </g>

        {/* Silky Tapered Optical Trail behind Needle (pure vector alpha, zero per-frame blur filter) */}
        <g>
          {TRAIL_INDICES.map((idx) => (
            <path
              key={idx}
              ref={(el) => {
                trailRefs.current[idx] = el;
              }}
              fill="none"
              strokeLinecap="butt"
              d=""
            />
          ))}
        </g>

        {/* Etched Ticks & Scale Numbers with Proximity Illumination */}
        <g>
          {STATIC_SCALE.ticks.map((t, idx) => (
            <g key={t.key}>
              {(t.isMajor || t.isMedium) && (
                <line
                  x1={t.sx1}
                  y1={t.sy1}
                  x2={t.sx2}
                  y2={t.sy2}
                  stroke="var(--bat-tick-shadow)"
                  strokeWidth={t.isMajor ? '2.2' : '1.4'}
                  strokeLinecap="round"
                />
              )}
              <line
                ref={(el) => {
                  tickRefs.current[idx] = el;
                }}
                x1={t.x1}
                y1={t.y1}
                x2={t.x2}
                y2={t.y2}
                stroke={
                  t.isMajor ? 'var(--bat-tick-major)' : 'var(--bat-tick-minor)'
                }
                strokeWidth={t.isMajor ? '2.1' : t.isMedium ? '1.35' : '0.9'}
                strokeLinecap="round"
              />
            </g>
          ))}
          {STATIC_SCALE.nums.map((n, idx) => (
            <text
              key={n.key}
              ref={(el) => {
                numRefs.current[idx] = el;
              }}
              x={n.x}
              y={n.y}
              textAnchor="middle"
              fontSize="14.5"
              fontWeight="600"
              fill="var(--bat-dial-num)"
              className="bat-tabular"
            >
              {n.text}
            </text>
          ))}
        </g>

        {/* Physical Cast Shadow of Floating Needle on Dial Face (filter-free for 60 FPS WebView) */}
        <g transform="translate(3.2, 4.6)" pointerEvents="none">
          <g ref={needleShadowRef} transform="rotate(-135 140 140)">
            <polygon
              points="135.8,77 144.2,77 141.6,26 138.4,26"
              fill="var(--bat-needle-shadow)"
              opacity="0.34"
            />
            <polygon
              points="136.8,77 143.2,77 141.0,26 139.0,26"
              fill="var(--bat-needle-shadow)"
              opacity="0.68"
            />
          </g>
        </g>

        {/* 3D Faceted Optical Needle with Machined Titanium Collar */}
        <g ref={needleGroupRef} transform="rotate(-135 140 140)">
          <line
            ref={needleAuraRef}
            x1="140"
            y1="75"
            x2="140"
            y2="27"
            stroke={initialAccentVar}
            strokeWidth="8.5"
            strokeLinecap="round"
            opacity={glowEnabled ? '0.24' : '0'}
          />
          <polygon
            ref={needleBladeLRef}
            points="137.2,76 140,76 140,25.5 139.0,26.5"
            fill={initialBladeLightColor}
            opacity="0.96"
          />
          <polygon
            ref={needleBladeRRef}
            points="140,76 142.8,76 141.0,26.5 140,25.5"
            fill={initialAccentVar}
            opacity="0.98"
          />
          <line
            x1="140"
            y1="74"
            x2="140"
            y2="26.5"
            stroke="var(--bat-needle-core)"
            strokeWidth="1.25"
            strokeLinecap="round"
            opacity="0.92"
          />
          <circle cx="140" cy="27" r="1.4" fill="var(--bat-needle-tip)" />
          <path
            d="M 134.5 79.5 L 136.2 72.5 L 143.8 72.5 L 145.5 79.5 Z"
            fill={`url(#${ids.needleSaddleGrad})`}
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="0.6"
          />
          <rect
            ref={emitterGlowRef}
            x="137.8"
            y="72.4"
            width="4.4"
            height="1.8"
            rx="0.9"
            fill={initialAccentVar}
          />
        </g>

        {/* Recessed Central Digital Well & Machined Ring */}
        <circle
          ref={coreRingRef}
          cx="140"
          cy="140"
          r="64.5"
          fill="none"
          stroke={initialAccentVar}
          strokeWidth="2.2"
          opacity="0.44"
          filter={glowEnabled ? `url(#${ids.glowOptic})` : undefined}
        />
        <circle
          cx="140"
          cy="140"
          r="63.2"
          fill="none"
          stroke={`url(#${ids.centerBezelMetal})`}
          strokeWidth="2.6"
        />
        <circle
          cx="140"
          cy="140"
          r="61.2"
          fill={`url(#${ids.centerWellGrad})`}
          stroke="var(--bat-core-well-stroke)"
          strokeWidth="1.2"
        />
        <circle
          cx="140"
          cy="140"
          r="60"
          fill="none"
          stroke="rgba(255,255,255,0.06)"
          strokeWidth="0.7"
        />

        {/* Center Digital Readout */}
        <text
          x="140"
          y="110"
          textAnchor="middle"
          fontSize="8.5"
          fontWeight="600"
          letterSpacing="0.2em"
          fill="var(--bat-text-muted)"
        >
          {centerLabel}
        </text>
        <text
          ref={valTextRef}
          x="140"
          y="149"
          textAnchor="middle"
          className="bat-tabular"
          fontSize="36"
          fontWeight="700"
          fill={initialValueFillVar}
          filter={
            glowEnabled && showValueGlow && initialHasValue
              ? `url(#${ids.glowOptic})`
              : undefined
          }
        >
          {initialDisplayText}
        </text>
        <text
          ref={unitTextRef}
          x="140"
          y="174"
          textAnchor="middle"
          fontSize="14.5"
          fontWeight="500"
          fill="var(--bat-text-secondary)"
          opacity={initialHasValue ? '1' : '0'}
        >
          В
        </text>

        {/* Convex Anti-Glare Sapphire Glass Dome & Rim Refraction */}
        <path
          d="M 42 96 A 114 114 0 0 1 236 82 A 155 155 0 0 0 42 96 Z"
          fill={`url(#${ids.glassReflect})`}
          pointerEvents="none"
        />
        <path
          d="M 74 236 A 116 116 0 0 0 236 168"
          fill="none"
          stroke={`url(#${ids.glassRimBot})`}
          strokeWidth="1.4"
          strokeLinecap="round"
          pointerEvents="none"
        />
      </svg>
    </div>
  );
    },
  ),
);
