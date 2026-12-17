import { useEffect, useId, useRef, useState } from 'react';
import type { AccentTheme } from '../types/dashboard';
import { isNativeTransportAvailable } from '../data/transport/NativeBridgeTransport';
import {
  SPLASH_BG_HEX,
  SPLASH_DOT_COUNT,
  SPLASH_SOCKET_FILL_HEX,
  SPLASH_SOCKET_STROKE_HEX,
  blendRgbHex,
  computeSplashDotIntensity,
  hexToRgbTuple,
  resolveSplashAccentHex,
} from '../utils/startupSplash';

interface StartupSplashOverlayProps {
  accentTheme: AccentTheme;
  appReady: boolean;
  onRevealStart?: () => void;
}

const DESIGN_WIDTH = 1280;
const DESIGN_HEIGHT = 720;
const DOT_ROW_Y = 442;
const DOT_RADIUS = 11;
const DOT_STEP = 44;
const GLOW_RADIUS = DOT_RADIUS * 2.25;
const START_X = DESIGN_WIDTH / 2 - ((SPLASH_DOT_COUNT - 1) * DOT_STEP) / 2;
const VISUAL_RATE_PER_SEC = 1.05;
const HOLD_AT_FULL_MS = 220;
const LOOP_HOLD_MS = 650;
const FADE_OUT_MS = 280;

function isLoopPreviewRequested(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('splash') === 'loop';
}

export function StartupSplashOverlay({
  accentTheme,
  appReady,
  onRevealStart,
}: StartupSplashOverlayProps) {
  const loopPreview = isLoopPreviewRequested();
  const [visible, setVisible] = useState<boolean>(
    () => loopPreview || !isNativeTransportAvailable(),
  );
  const [fadingOut, setFadingOut] = useState(false);
  const [progress, setProgress] = useState(0);
  const appReadyRef = useRef(appReady);
  appReadyRef.current = appReady;
  const onRevealStartRef = useRef(onRevealStart);
  onRevealStartRef.current = onRevealStart;
  const glowGradId = useId();

  useEffect(() => {
    if (!visible) return;
    let rafId = 0;
    let fadeTimer = 0;
    let lastTs = performance.now();
    let displayProgress = 0;
    let fullReachedAt: number | null = null;
    let dismissing = false;

    const tick = (now: number) => {
      if (dismissing) return;
      const dtSec = Math.min(Math.max(0, (now - lastTs) / 1000), 0.1);
      lastTs = now;

      const target = loopPreview
        ? 1
        : appReadyRef.current
          ? 1
          : Math.min(0.84, displayProgress + 0.16);

      if (displayProgress < target) {
        displayProgress = Math.min(target, displayProgress + VISUAL_RATE_PER_SEC * dtSec);
      }

      if (displayProgress >= 0.995 && (loopPreview || appReadyRef.current)) {
        displayProgress = 1;
        if (fullReachedAt === null) {
          fullReachedAt = now;
        }
        const holdDuration = loopPreview ? LOOP_HOLD_MS : HOLD_AT_FULL_MS;
        if (now - fullReachedAt >= holdDuration) {
          if (loopPreview) {
            displayProgress = 0;
            fullReachedAt = null;
          } else {
            dismissing = true;
            setProgress(1);
            setFadingOut(true);
            onRevealStartRef.current?.();
            fadeTimer = window.setTimeout(() => setVisible(false), FADE_OUT_MS);
            return;
          }
        }
      }

      setProgress(displayProgress);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (fadeTimer) window.clearTimeout(fadeTimer);
    };
  }, [visible, loopPreview]);

  if (!visible) return null;

  const accentHex = resolveSplashAccentHex(accentTheme);
  const [accentR, accentG, accentB] = hexToRgbTuple(accentHex);
  const coreR = Math.round(accentR + (255 - accentR) * 0.62);
  const coreG = Math.round(accentG + (255 - accentG) * 0.62);
  const coreB = Math.round(accentB + (255 - accentB) * 0.62);

  return (
    <div
      data-testid="startup-splash-overlay"
      aria-label="Загрузка Santa Fe OBD Monitor"
      className="fixed inset-0 z-50 flex items-center justify-center select-none"
      style={{
        backgroundColor: SPLASH_BG_HEX,
        opacity: fadingOut ? 0 : 1,
        transition: `opacity ${FADE_OUT_MS}ms ease-out`,
        pointerEvents: fadingOut ? 'none' : 'auto',
      }}
    >
      <div
        className="relative aspect-video w-full"
        style={{ maxWidth: 'min(100vw, calc(100vh * 16 / 9))' }}
      >
        <img
          src="./splash-screen-art.png"
          alt="SANTA FE OBD MONITOR"
          draggable={false}
          className="h-full w-full object-contain"
        />

        <svg
          viewBox={`0 0 ${DESIGN_WIDTH} ${DESIGN_HEIGHT}`}
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id={glowGradId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={accentHex} stopOpacity="0.47" />
              <stop offset="55%" stopColor={accentHex} stopOpacity="0.15" />
              <stop offset="100%" stopColor={accentHex} stopOpacity="0" />
            </radialGradient>
          </defs>

          {Array.from({ length: SPLASH_DOT_COUNT }, (_, i) => {
            const cx = START_X + i * DOT_STEP;
            const intensity = computeSplashDotIntensity(progress, i, SPLASH_DOT_COUNT);
            const ignitePulse = 4 * intensity * (1 - intensity);
            const radius = DOT_RADIUS * (0.94 + 0.06 * intensity + 0.08 * ignitePulse);
            const dotFill = blendRgbHex(SPLASH_SOCKET_FILL_HEX, accentHex, intensity);

            return (
              <g key={i}>
                <circle
                  cx={cx}
                  cy={DOT_ROW_Y}
                  r={DOT_RADIUS}
                  fill={SPLASH_SOCKET_FILL_HEX}
                  stroke={SPLASH_SOCKET_STROKE_HEX}
                  strokeWidth={1.5}
                />
                {intensity > 0.01 && (
                  <>
                    <circle
                      cx={cx}
                      cy={DOT_ROW_Y}
                      r={GLOW_RADIUS}
                      fill={`url(#${glowGradId})`}
                      opacity={intensity}
                    />
                    <circle cx={cx} cy={DOT_ROW_Y} r={radius} fill={dotFill} />
                    <circle
                      cx={cx}
                      cy={DOT_ROW_Y - radius * 0.18}
                      r={radius * 0.46}
                      fill={`rgba(${coreR}, ${coreG}, ${coreB}, ${(intensity * 0.53).toFixed(3)})`}
                    />
                  </>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
