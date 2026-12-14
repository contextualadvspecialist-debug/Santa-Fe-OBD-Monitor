import { useEffect, useRef, useState } from 'react';
import {
  SPEED_CRIT,
  SPEED_MAX,
  SPEED_WARN,
  getSpeedZoneAt,
} from '../../utils/telemetry';

interface SpeedometerCardProps {
  speedKmh: number;
  glow?: boolean;
  numberClassName: string;
}

const SPEED_SMOOTH_LAMBDA = 15; // Equivalent to ~0.22/frame at 60 Hz, invariant across 30/60/90/120 Hz

function zoneColorVar(zone: 'normal' | 'warning' | 'critical'): string {
  if (zone === 'critical') return 'var(--status-crit)';
  if (zone === 'warning') return 'var(--status-warn)';
  return 'var(--accent)';
}

/**
 * Framerate-independent (dt-based) exponentially damped speed animator
 * that respects prefers-reduced-motion and stops rAF cleanly when settled.
 */
function useSmoothSpeed(targetSpeed: number): number {
  const safeTarget = Number.isFinite(targetSpeed) ? Math.max(0, targetSpeed) : 0;
  const [smoothSpeed, setSmoothSpeed] = useState(safeTarget);
  const currentRef = useRef(safeTarget);
  const targetRef = useRef(safeTarget);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number | null>(null);

  useEffect(() => {
    targetRef.current = safeTarget;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastTimeRef.current = null;
      currentRef.current = safeTarget;
      setSmoothSpeed(safeTarget);
      return;
    }

    const step = (now: number) => {
      const prevTime = lastTimeRef.current;
      const dt =
        prevTime === null
          ? 1 / 60
          : Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      lastTimeRef.current = now;

      const diff = targetRef.current - currentRef.current;
      if (Math.abs(diff) < 0.08) {
        currentRef.current = targetRef.current;
        setSmoothSpeed(targetRef.current);
        rafRef.current = null;
        lastTimeRef.current = null;
        return;
      }
      const alpha = 1 - Math.exp(-SPEED_SMOOTH_LAMBDA * dt);
      currentRef.current += diff * alpha;
      setSmoothSpeed(currentRef.current);
      rafRef.current = window.requestAnimationFrame(step);
    };

    if (rafRef.current === null) {
      lastTimeRef.current = null;
      rafRef.current = window.requestAnimationFrame(step);
    }
  }, [safeTarget]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastTimeRef.current = null;
    };
  }, []);

  return smoothSpeed;
}

/**
 * «Бегущая лента HUD» — aviation-style sliding speed ruler beneath hero speed digits
 * sized identically to the Gear card numeral.
 */
export function SpeedometerCard({
  speedKmh,
  glow = true,
  numberClassName,
}: SpeedometerCardProps) {
  const hasValidSpeed = Number.isFinite(speedKmh);
  const safeSpeed = hasValidSpeed ? Math.max(0, speedKmh) : 0;
  const smoothSpeed = useSmoothSpeed(safeSpeed);
  const zone = getSpeedZoneAt(smoothSpeed);
  const activeColor = zoneColorVar(zone);
  const pxPerKmh = 4.5;

  // Render fine 2 km/h vernier ticks inside visible ±44 km/h drum arc
  const minVisible = Math.max(0, Math.floor((smoothSpeed - 44) / 2) * 2);
  const maxVisible = Math.min(SPEED_MAX, Math.ceil((smoothSpeed + 44) / 2) * 2);
  const ticks: number[] = [];
  for (let v = minVisible; v <= maxVisible; v += 2) {
    ticks.push(v);
  }

  // Painted speed-zone calibration bands positioned directly in drum coordinate space
  const bandLeft = (kmh: number) => `calc(50% + ${((kmh - smoothSpeed) * pxPerKmh).toFixed(1)}px)`;
  const bandWidth = (fromKmh: number, toKmh: number) =>
    `${((toKmh - fromKmh) * pxPerKmh).toFixed(1)}px`;

  return (
    <div
      className="flex flex-1 flex-col justify-between gap-2"
      aria-label={
        hasValidSpeed
          ? `HUD-лента скорости: ${Math.round(safeSpeed)} км/ч`
          : 'HUD-лента скорости: нет данных'
      }
    >
      <div className="flex flex-1 items-center justify-center">
        <span
          className={`font-telemetry font-semibold leading-[0.88] tracking-[-0.03em] transition-colors duration-200 ${numberClassName}`}
          style={{
            color: zone === 'normal' ? 'var(--text-primary)' : activeColor,
            textShadow:
              glow && zone !== 'normal'
                ? `0 0 22px color-mix(in srgb, ${activeColor} 32%, transparent)`
                : 'none',
          }}
        >
          {hasValidSpeed ? Math.round(safeSpeed) : '—'}
        </span>
      </div>

      {/* Realistic cylindrical instrument drum HUD speed tape */}
      <div
        className="relative h-[62px] w-full overflow-hidden rounded-xl border border-[var(--border-subtle)]"
        style={{
          background: 'var(--hud-drum-bg)',
          boxShadow: 'var(--hud-drum-shadow)',
        }}
      >
        {/* Subtle active-velocity momentum wash behind achieved speed (left of needle) */}
        <div
          className="pointer-events-none absolute inset-y-0 left-0 right-1/2 z-[1]"
          style={{
            background: `linear-gradient(90deg, transparent 10%, color-mix(in srgb, ${activeColor} 10%, transparent) 70%, color-mix(in srgb, ${activeColor} 24%, transparent) 100%)`,
          }}
        />

        {/* Center optical reticle reading illumination */}
        <div
          className="pointer-events-none absolute inset-y-0 left-1/2 z-[2] w-[38px] -translate-x-1/2"
          style={{
            background: `linear-gradient(90deg, transparent 0%, color-mix(in srgb, ${activeColor} 14%, transparent) 50%, transparent 100%)`,
          }}
        />

        {/* Scrolling calibrated drum surface */}
        <div className="relative z-[5] h-full w-full">
          {/* Painted base calibration track (0–130 km/h) */}
          <div
            className="pointer-events-none absolute top-[26px] h-[3px] rounded-l-full"
            style={{
              left: bandLeft(0),
              width: bandWidth(0, SPEED_WARN),
              backgroundColor: 'var(--border-subtle)',
              opacity: 0.72,
            }}
          />

          {/* Illuminated achieved-speed rail strictly from 0 up to current speed */}
          <div
            className="pointer-events-none absolute top-[26px] h-[3px] rounded-l-full"
            style={{
              left: bandLeft(0),
              width: bandWidth(0, Math.max(0, smoothSpeed)),
              background: `linear-gradient(90deg, color-mix(in srgb, ${activeColor} 35%, transparent) 0%, ${activeColor} 100%)`,
              boxShadow: glow
                ? `0 0 8px color-mix(in srgb, ${activeColor} 60%, transparent)`
                : 'none',
            }}
          />

          {/* Painted amber caution zone band (130–160 km/h) */}
          <div
            className="pointer-events-none absolute top-[26px] h-[3px]"
            style={{
              left: bandLeft(SPEED_WARN),
              width: bandWidth(SPEED_WARN, SPEED_CRIT),
              backgroundColor: 'var(--status-warn)',
              opacity: 0.78,
            }}
          />

          {/* Painted crimson redline zone band (160–240 km/h) */}
          <div
            className="pointer-events-none absolute top-[26px] h-[3px] rounded-r-full"
            style={{
              left: bandLeft(SPEED_CRIT),
              width: bandWidth(SPEED_CRIT, SPEED_MAX),
              backgroundColor: 'var(--status-crit)',
              opacity: 0.88,
            }}
          />

          {/* Fine 2 / 10 / 20 km/h vernier graduations & cylindrical perspective numerals */}
          {ticks.map((v) => {
            const delta = v - smoothSpeed;
            const offsetPx = delta * pxPerKmh;
            const normDist = Math.min(1, Math.abs(delta) / 42);
            const curve = Math.cos(normDist * (Math.PI / 2));

            const isMajor = v % 20 === 0;
            const isMid = v % 10 === 0 && !isMajor;
            const isPassed = v <= smoothSpeed;
            const isRed = v >= SPEED_CRIT;
            const isWarn = v >= SPEED_WARN && v < SPEED_CRIT;
            const isNearCenter = Math.abs(delta) < 6;

            const tickColor = isRed
              ? 'var(--status-crit)'
              : isWarn
                ? 'var(--status-warn)'
                : isNearCenter
                  ? 'var(--text-primary)'
                  : isPassed
                    ? 'var(--text-secondary)'
                    : 'var(--text-muted)';

            const tickHeight = isMajor ? 16 : isMid ? 11 : 5.5;
            const tickWidth = isMajor ? 2 : isMid ? 1.5 : 1;
            const baseOpacity = isMajor ? 0.96 : isMid ? 0.72 : 0.42;

            return (
              <div
                key={v}
                className="pointer-events-none absolute top-0 flex flex-col items-center"
                style={{
                  left: `calc(50% + ${offsetPx.toFixed(1)}px)`,
                  transform: 'translateX(-50%)',
                }}
              >
                {/* Bottom-aligned tick rising above the calibration rail at y=26px */}
                <span
                  className="rounded-full"
                  style={{
                    marginTop: `${25 - tickHeight}px`,
                    width: `${tickWidth}px`,
                    height: `${tickHeight}px`,
                    backgroundColor: tickColor,
                    opacity: Number((baseOpacity * (0.28 + 0.72 * curve)).toFixed(2)),
                    boxShadow:
                      isMajor && isNearCenter && glow
                        ? `0 0 6px color-mix(in srgb, ${activeColor} 50%, transparent)`
                        : 'none',
                  }}
                />

                {/* Calibrated major speed numerals with subtle center-lens magnification */}
                {isMajor && (
                  <span
                    className="font-telemetry mt-[8px] text-[12px] leading-none tracking-[-0.02em]"
                    style={{
                      color: isRed
                        ? 'var(--status-crit)'
                        : isWarn
                          ? 'var(--status-warn)'
                          : isNearCenter
                            ? 'var(--text-primary)'
                            : 'var(--text-secondary)',
                      fontWeight: isNearCenter || isRed ? 700 : 600,
                      opacity: Number((0.22 + 0.78 * Math.pow(curve, 0.85)).toFixed(2)),
                      transform: `scale(${(0.88 + 0.16 * Math.pow(curve, 2)).toFixed(3)})`,
                    }}
                  >
                    {v}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Cylindrical drum curvature shadow vignette on left & right edges */}
        <div
          className="pointer-events-none absolute inset-0 z-10"
          style={{ background: 'var(--hud-drum-vignette)' }}
        />

        {/* Subtle anti-reflective instrument glass upper specular reflection */}
        <div
          className="pointer-events-none absolute inset-0 z-[12]"
          style={{ background: 'var(--hud-glass-sheen)' }}
        />

        {/* Precision machined center optical reticle & dual-layer luminous needle */}
        <div
          className="pointer-events-none absolute inset-y-0 left-1/2 z-20 -translate-x-1/2"
          aria-hidden="true"
        >
          {/* Top beveled index chevron */}
          <svg
            viewBox="0 0 16 9"
            className="absolute top-0 left-1/2 h-[9px] w-[16px] -translate-x-1/2"
            style={{
              filter: glow
                ? `drop-shadow(0 1px 4px color-mix(in srgb, ${activeColor} 70%, transparent))`
                : 'drop-shadow(0 1px 2px rgba(15, 23, 42, 0.35))',
            }}
          >
            <polygon points="1,0 15,0 8,8.5" fill={activeColor} />
            <polygon points="3.5,0 12.5,0 8,5.8" fill="#ffffff" fillOpacity="0.45" />
          </svg>

          {/* Outer colored optical needle casing */}
          <div
            className="absolute top-[5px] bottom-[5px] left-1/2 w-[3px] -translate-x-1/2 rounded-full"
            style={{
              backgroundColor: activeColor,
              boxShadow: glow
                ? `0 0 2px rgba(15, 23, 42, 0.5), 0 0 10px 1px color-mix(in srgb, ${activeColor} 80%, transparent)`
                : '0 0 2px rgba(15, 23, 42, 0.45)',
            }}
          />

          {/* Razor-sharp luminous white inner filament */}
          <div
            className="absolute top-[6px] bottom-[6px] left-1/2 w-[1px] -translate-x-1/2 rounded-full"
            style={{
              backgroundColor: '#ffffff',
              opacity: 0.88,
            }}
          />

          {/* Bottom micro-index pointer anchored to lower bezel */}
          <svg
            viewBox="0 0 12 6"
            className="absolute bottom-0 left-1/2 h-[6px] w-[12px] -translate-x-1/2"
          >
            <polygon points="6,0 11,6 1,6" fill={activeColor} fillOpacity="0.92" />
          </svg>
        </div>
      </div>
    </div>
  );
}
