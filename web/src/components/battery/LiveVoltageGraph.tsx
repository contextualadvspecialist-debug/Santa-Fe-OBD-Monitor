import {
  forwardRef,
  memo,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';

export interface VoltageGraphThemePalette {
  bandLow: number;
  bandHigh: number;
  bandFill: string;
  bandBorder: string;
  fillTop: string;
  fillBot: string;
  lineColor: string;
  glowColor: string;
  beaconHalo: string;
}

export interface LiveVoltageGraphHandle {
  draw: (
    history: Array<number | null>,
    palette: VoltageGraphThemePalette,
    isLight: boolean,
    glowEnabled?: boolean,
    ghostHistory?: Array<number | null>,
  ) => void;
}

interface LiveVoltageGraphProps {
  ariaLabel: string;
  caption: string;
  testId?: string;
  onResize?: () => void;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function isFiniteSample(v: number | null | undefined): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export const LiveVoltageGraph = memo(
  forwardRef<LiveVoltageGraphHandle, LiveVoltageGraphProps>(
    function LiveVoltageGraph({ ariaLabel, caption, testId, onResize }, ref) {
      const wrapRef = useRef<HTMLDivElement | null>(null);
      const canvasRef = useRef<HTMLCanvasElement | null>(null);
      const onResizeRef = useRef(onResize);
      onResizeRef.current = onResize;

      const sizeRef = useRef<{ w: number; h: number; dpr: number }>({
        w: 0,
        h: 0,
        dpr: 1,
      });

      useEffect(() => {
        const wrap = wrapRef.current;
        const canvas = canvasRef.current;
        if (!wrap || !canvas) return;

        const syncSize = () => {
          const rect = wrap.getBoundingClientRect();
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const w = Math.max(10, Math.floor(rect.width));
          const h = Math.max(10, Math.floor(rect.height));
          sizeRef.current = { w, h, dpr };
          const targetW = Math.floor(w * dpr);
          const targetH = Math.floor(h * dpr);
          if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
          }
          onResizeRef.current?.();
        };

        syncSize();
        const observer = new ResizeObserver(syncSize);
        observer.observe(wrap);
        return () => {
          observer.disconnect();
        };
      }, []);

      useImperativeHandle(ref, () => ({
        draw(history, palette, isLight, glowEnabled = true, ghostHistory) {
          const canvas = canvasRef.current;
          const wrap = wrapRef.current;
          if (!canvas || !wrap) return;

          let { w, h, dpr } = sizeRef.current;
          if (w < 10 || h < 10) {
            const rect = wrap.getBoundingClientRect();
            dpr = Math.min(window.devicePixelRatio || 1, 2);
            w = Math.max(10, Math.floor(rect.width));
            h = Math.max(10, Math.floor(rect.height));
            sizeRef.current = { w, h, dpr };
            canvas.width = Math.floor(w * dpr);
            canvas.height = Math.floor(h * dpr);
          }

          const ctx = canvas.getContext('2d');
          if (!ctx) return;

          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);

          const padL = 28;
          const padR = 10;
          const padT = 10;
          const padB = 22;
          const plotW = Math.max(20, w - padL - padR);
          const plotH = Math.max(20, h - padT - padB);
          const minY = 11.0;
          const maxY = 16.0;

          const valToY = (v: number) =>
            padT + (1 - clamp((v - minY) / (maxY - minY), 0, 1)) * plotH;
          const idxToX = (i: number, len: number) =>
            padL + (i / Math.max(1, len - 1)) * plotW;

          // Horizontal grid & crisp 11px Y-axis labels (11..16 V)
          ctx.font = '600 11px Inter, -apple-system, BlinkMacSystemFont, sans-serif';
          ctx.textAlign = 'right';
          ctx.textBaseline = 'middle';
          for (let v = 11; v <= 16; v++) {
            const y = valToY(v);
            ctx.strokeStyle = isLight
              ? 'rgba(15, 23, 42, 0.12)'
              : 'rgba(148, 163, 184, 0.12)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(padL, y);
            ctx.lineTo(padL + plotW, y);
            ctx.stroke();

            ctx.fillStyle = isLight ? '#334155' : '#8ea0b8';
            ctx.fillText(String(v), padL - 6, y);
          }

          // Vertical grid & intuitive Cyrillic X-axis time labels (-60 с .. 0 с)
          ctx.textBaseline = 'top';
          for (let s = 0; s <= 60; s += 10) {
            const x = padL + (s / 60) * plotW;
            ctx.strokeStyle = isLight
              ? 'rgba(15, 23, 42, 0.08)'
              : 'rgba(148, 163, 184, 0.09)';
            ctx.beginPath();
            ctx.moveTo(x, padT);
            ctx.lineTo(x, padT + plotH);
            ctx.stroke();

            if (s % 20 === 0) {
              const offsetSec = s - 60;
              const label =
                s === 0 ? '-60 с' : s === 60 ? '0 с' : String(offsetSec);
              ctx.textAlign = s === 0 ? 'left' : s === 60 ? 'right' : 'center';
              ctx.fillStyle = isLight ? '#334155' : '#8ea0b8';
              ctx.fillText(label, x, padT + plotH + 6);
            }
          }

          // Highlighted Normal Corridor Band
          const bandTop = valToY(palette.bandHigh);
          const bandBot = valToY(palette.bandLow);
          ctx.fillStyle = palette.bandFill;
          ctx.fillRect(padL, bandTop, plotW, bandBot - bandTop);

          ctx.strokeStyle = palette.bandBorder;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(padL, bandTop);
          ctx.lineTo(padL + plotW, bandTop);
          ctx.moveTo(padL, bandBot);
          ctx.lineTo(padL + plotW, bandBot);
          ctx.stroke();

          // Optional Ghost Comparison Curve (ECU reference on OBD graph)
          if (ghostHistory && ghostHistory.length > 1) {
            ctx.save();
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = isLight
              ? 'rgba(4, 120, 87, 0.48)'
              : 'rgba(52, 211, 153, 0.36)';
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            let drawingGhost = false;
            for (let i = 0; i < ghostHistory.length; i++) {
              const val = ghostHistory[i];
              if (!isFiniteSample(val)) {
                drawingGhost = false;
                continue;
              }
              const x = idxToX(i, ghostHistory.length);
              const y = valToY(val);
              if (!drawingGhost) {
                ctx.moveTo(x, y);
                drawingGhost = true;
              } else {
                ctx.lineTo(x, y);
              }
            }
            ctx.stroke();
            ctx.restore();
          }

          if (history.length < 2) return;

          // Soft Gradient Area Fill under contiguous valid segments
          const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
          grad.addColorStop(0, palette.fillTop);
          grad.addColorStop(1, palette.fillBot);

          let segStart = -1;
          const closeAreaSegment = (startIdx: number, endIdx: number) => {
            if (endIdx <= startIdx) return;
            ctx.beginPath();
            ctx.moveTo(idxToX(startIdx, history.length), padT + plotH);
            for (let j = startIdx; j <= endIdx; j++) {
              const v = history[j];
              if (isFiniteSample(v)) {
                ctx.lineTo(idxToX(j, history.length), valToY(v));
              }
            }
            ctx.lineTo(idxToX(endIdx, history.length), padT + plotH);
            ctx.closePath();
            ctx.fillStyle = grad;
            ctx.fill();
          };

          for (let i = 0; i < history.length; i++) {
            if (isFiniteSample(history[i])) {
              if (segStart === -1) segStart = i;
            } else if (segStart !== -1) {
              closeAreaSegment(segStart, i - 1);
              segStart = -1;
            }
          }
          if (segStart !== -1) {
            closeAreaSegment(segStart, history.length - 1);
          }

          const traceHistoryPath = () => {
            ctx.beginPath();
            let drawingLine = false;
            for (let i = 0; i < history.length; i++) {
              const val = history[i];
              if (!isFiniteSample(val)) {
                drawingLine = false;
                continue;
              }
              const x = idxToX(i, history.length);
              const y = valToY(val);
              if (!drawingLine) {
                ctx.moveTo(x, y);
                drawingLine = true;
              } else {
                ctx.lineTo(x, y);
              }
            }
          };

          // Lightweight 2-pass luminous telemetry line (zero ctx.shadowBlur for WebView 60 FPS)
          ctx.save();
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          if (glowEnabled) {
            traceHistoryPath();
            ctx.strokeStyle = palette.lineColor;
            ctx.globalAlpha = isLight ? 0.18 : 0.22;
            ctx.lineWidth = 5.5;
            ctx.stroke();
          }
          traceHistoryPath();
          ctx.globalAlpha = 1;
          ctx.strokeStyle = palette.lineColor;
          ctx.lineWidth = 2.1;
          ctx.stroke();
          ctx.restore();

          // Clean static endpoint beacon with soft translucent halo (no 60fps canvas polling)
          const lastVal = history[history.length - 1];
          if (isFiniteSample(lastVal)) {
            const lastX = idxToX(history.length - 1, history.length);
            const lastY = valToY(lastVal);

            ctx.beginPath();
            ctx.arc(lastX, lastY, 6.5, 0, Math.PI * 2);
            ctx.fillStyle = palette.beaconHalo;
            ctx.fill();

            ctx.beginPath();
            ctx.arc(lastX, lastY, 3.2, 0, Math.PI * 2);
            ctx.fillStyle = isLight ? palette.lineColor : '#ffffff';
            ctx.fill();

            if (isLight) {
              ctx.lineWidth = 1.25;
              ctx.strokeStyle = '#ffffff';
              ctx.stroke();
            }
          }
        },
      }));

      return (
        <div className="bat-recessed-panel">
          <div ref={wrapRef} className="bat-graph-canvas-wrap">
            <canvas
              ref={canvasRef}
              aria-label={ariaLabel}
              data-testid={testId}
            />
          </div>
          <div className="bat-recessed-caption bat-tabular">{caption}</div>
        </div>
      );
    },
  ),
);
