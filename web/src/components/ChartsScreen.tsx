import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Save, Share2, Trash2 } from 'lucide-react';
import type { DashboardSettings } from '../types/dashboard';
import {
  TRIP_CHANNELS,
  TRIP_PRESETS,
  TRIP_WINDOW_OPTIONS,
  type TripChannelId,
  type TripPresetId,
  type TripPresetSelection,
  type TripUiTheme,
} from '../types/tripCharts';
import type { TripRecorderController } from '../hooks/useTripRecorder';
import {
  computeTripChannelBounds,
  computeTripDurationSeconds,
  computeTripStats,
  detectTripYAxis,
  drawTripChart,
  formatTripChannelValue,
  formatTripClock,
  formatTripDuration,
  getTripChannelColor,
  getTripVisibleRange,
  type TripPlotRect,
} from '../utils/tripChartRenderer';
import { saveTripCsv, shareTripCsv } from '../utils/tripExport';
import './charts/chartsScreen.css';

export interface ChartsScreenProps {
  controller: TripRecorderController;
  settings: DashboardSettings;
  resolvedTheme: TripUiTheme;
}

const INITIAL_PLOT_RECT: TripPlotRect = {
  padL: 50,
  padR: 16,
  padT: 16,
  padB: 26,
  plotW: 100,
  plotH: 100,
  startIdx: 0,
  endIdx: 0,
};

const DOUBLE_TAP_WINDOW_MS = 340;
const DOUBLE_TAP_MAX_DISTANCE_PX = 32;
const TOAST_DURATION_MS = 2600;
const CLEAR_CONFIRM_TIMEOUT_MS = 5000;

function resolveTelemetryFontFamily(): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return "'Inter', sans-serif";
  }
  const raw = window
    .getComputedStyle(document.documentElement)
    .getPropertyValue('--font-telemetry')
    .trim();
  return raw || "'Inter', sans-serif";
}

export const ChartsScreen = memo(function ChartsScreen({
  controller,
  settings,
  resolvedTheme,
}: ChartsScreenProps) {
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
  );
  const points = controller.getPoints();
  const isLight = resolvedTheme === 'light';

  const [activePreset, setActivePreset] = useState<TripPresetSelection>('all');
  const [activeChannels, setActiveChannels] = useState<Set<TripChannelId>>(
    () => new Set(TRIP_CHANNELS.map((channel) => channel.id)),
  );
  const [windowSec, setWindowSec] = useState(600);
  const [isLive, setIsLive] = useState(true);
  const [inspectIndex, setInspectIndex] = useState<number | null>(null);
  const [pausedEndIndex, setPausedEndIndex] = useState<number | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasContainerRef = useRef<HTMLDivElement | null>(null);
  const lastPlotRectRef = useRef<TripPlotRect>(INITIAL_PLOT_RECT);
  const activePointerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const confirmTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const windowSecRef = useRef(windowSec);
  const inspectIndexRef = useRef(inspectIndex);
  const pausedEndIndexRef = useRef(pausedEndIndex);
  windowSecRef.current = windowSec;
  inspectIndexRef.current = inspectIndex;
  pausedEndIndexRef.current = pausedEndIndex;

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, TOAST_DURATION_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current !== null) {
        window.clearTimeout(confirmTimerRef.current);
      }
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setInspectIndex(null);
    setPausedEndIndex(null);
    setIsLive(true);
  }, [snapshot.tripId]);

  useEffect(() => {
    if (snapshot.status === 'recording') {
      setInspectIndex(null);
      setPausedEndIndex(null);
      setIsLive(true);
    }
  }, [snapshot.status]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const container = canvasContainerRef.current;
    if (!canvas || !container) return;
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width < 20 || height < 20) return;
    const dpr = Math.min(
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      2,
    );
    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const plotRect = drawTripChart(ctx, width, height, {
      points: controller.getPoints(),
      windowSec: windowSecRef.current,
      endOverride: pausedEndIndexRef.current,
      activeChannels,
      theme: resolvedTheme,
      glowEnabled: settings.rpmGlow,
      inspectIndex: inspectIndexRef.current,
      fontFamily: "'Inter', sans-serif",
      telemetryFontFamily: resolveTelemetryFontFamily(),
    });
    lastPlotRectRef.current = plotRect;
  }, [
    controller,
    activeChannels,
    resolvedTheme,
    settings.rpmGlow,
    settings.telemetryFont,
  ]);

  const drawRef = useRef(draw);
  drawRef.current = draw;

  useEffect(() => {
    draw();
  }, [draw, snapshot.revision, windowSec, inspectIndex, pausedEndIndex]);

  useEffect(() => {
    const container = canvasContainerRef.current;
    if (!container) return;
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        drawRef.current();
      });
      observer.observe(container);
    }
    const onResize = () => drawRef.current();
    window.addEventListener('resize', onResize);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const tripStats = useMemo(
    () => computeTripStats(points),
    [points, snapshot.revision],
  );
  const durationLabel = formatTripDuration(computeTripDurationSeconds(points));

  const peaksSummary =
    points.length === 0
      ? 'Нет данных'
      : `ОЖ ${
          tripStats.maxCoolant !== null
            ? `${Math.round(tripStats.maxCoolant)}°`
            : '—'
        } · АКПП ${
          tripStats.maxAtf !== null ? `${Math.round(tripStats.maxAtf)}°` : '—'
        } · min ${
          tripStats.minVoltage !== null
            ? `${tripStats.minVoltage.toFixed(1)} В`
            : '—'
        }`;

  const inspectPoint =
    inspectIndex !== null && inspectIndex >= 0 && inspectIndex < points.length
      ? points[inspectIndex]
      : null;
  const isInspecting = inspectPoint !== null;
  const targetPoint =
    inspectPoint ?? (points.length > 0 ? points[points.length - 1] : null);

  const isActiveLive =
    snapshot.status === 'recording' && isLive && !isInspecting;
  const isPausedAccent =
    isInspecting || (snapshot.status === 'recording' && !isLive);

  const visibleRange = getTripVisibleRange(
    points.length,
    windowSec,
    pausedEndIndex,
  );
  const axisBounds = computeTripChannelBounds(
    points,
    visibleRange.startIdx,
    visibleRange.endIdx,
  );
  const { ySpec } = detectTripYAxis(activeChannels, axisBounds);

  const returnToLive = useCallback(() => {
    setInspectIndex(null);
    setPausedEndIndex(null);
    setIsLive(true);
  }, []);

  const handlePreset = (presetId: TripPresetId) => {
    const preset = TRIP_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    setActiveChannels(new Set(preset.channels));
    setActivePreset(presetId);
  };

  const handleWindow = (seconds: number) => {
    setWindowSec(seconds);
    setInspectIndex(null);
    setPausedEndIndex(null);
    setIsLive(true);
  };

  const handleStatusPill = () => {
    if (isActiveLive) {
      setPausedEndIndex(points.length > 0 ? points.length - 1 : null);
      setIsLive(false);
      setInspectIndex(null);
      return;
    }
    if (snapshot.status === 'recording' || isInspecting) {
      returnToLive();
    }
  };

  const toggleChannel = (id: TripChannelId) => {
    if (activeChannels.has(id) && activeChannels.size === 1) {
      showToast('Должен оставаться активен хотя бы 1 параметр');
      return;
    }
    const next = new Set(activeChannels);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setActiveChannels(next);
    setActivePreset('custom');
  };

  const handleCancelClear = () => {
    setConfirmClear(false);
    if (confirmTimerRef.current !== null) {
      window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
  };

  const handleAskClear = () => {
    setConfirmClear(true);
    if (confirmTimerRef.current !== null) {
      window.clearTimeout(confirmTimerRef.current);
    }
    confirmTimerRef.current = window.setTimeout(() => {
      setConfirmClear(false);
      confirmTimerRef.current = null;
    }, CLEAR_CONFIRM_TIMEOUT_MS);
  };

  const handleConfirmClear = () => {
    handleCancelClear();
    controller.clearTrip();
    setInspectIndex(null);
    setPausedEndIndex(null);
    setIsLive(true);
    showToast('Буфер поездки очищен — началась новая запись');
  };

  const handleSave = async () => {
    const currentPoints = controller.getPoints();
    const count = currentPoints.length;
    if (count === 0) {
      showToast('Нет данных поездки для сохранения');
      return;
    }
    const outcome = await saveTripCsv(currentPoints);
    if (outcome === 'picker') {
      showToast('Выберите место для сохранения CSV-лога');
    } else if (outcome === 'saved') {
      showToast(`CSV-лог сохранён (${count} строк)`);
    } else if (outcome === 'empty') {
      showToast('Нет данных поездки для сохранения');
    } else if (outcome === 'error') {
      showToast('Не удалось сохранить CSV-лог');
    }
  };

  const handleShare = async () => {
    const currentPoints = controller.getPoints();
    const count = currentPoints.length;
    if (count === 0) {
      showToast('Нет данных поездки для отправки');
      return;
    }
    const outcome = await shareTripCsv(currentPoints);
    if (outcome === 'shared') {
      showToast('CSV-лог поездки передан в меню «Поделиться»');
    } else if (outcome === 'saved') {
      showToast(`CSV-лог сохранён (${count} строк)`);
    } else if (outcome === 'empty') {
      showToast('Нет данных поездки для отправки');
    } else if (outcome === 'error') {
      showToast('Не удалось открыть меню «Поделиться»');
    }
  };

  const scrubToClientX = useCallback(
    (clientX: number) => {
      const container = canvasContainerRef.current;
      if (!container) return;
      const currentPoints = controller.getPoints();
      if (currentPoints.length === 0) return;
      const rect = container.getBoundingClientRect();
      const scale =
        rect.width > 0 && container.clientWidth > 0
          ? rect.width / container.clientWidth
          : 1;
      const localX = (clientX - rect.left) / scale;
      const plot = lastPlotRectRef.current;
      const startIdx = Math.max(
        0,
        Math.min(plot.startIdx, currentPoints.length - 1),
      );
      const endIdx = Math.max(
        startIdx,
        Math.min(plot.endIdx, currentPoints.length - 1),
      );
      const frac = Math.max(
        0,
        Math.min(1, (localX - plot.padL) / Math.max(1, plot.plotW)),
      );
      const idx = Math.max(
        startIdx,
        Math.min(
          endIdx,
          Math.round(startIdx + frac * Math.max(0, endIdx - startIdx)),
        ),
      );
      setInspectIndex(idx);
      setIsLive(false);
    },
    [controller],
  );

  const handleCanvasPointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const currentPoints = controller.getPoints();
    if (currentPoints.length === 0) return;

    const now =
      typeof performance !== 'undefined' ? performance.now() : Date.now();
    const lastTap = lastTapRef.current;
    if (
      lastTap &&
      now - lastTap.time <= DOUBLE_TAP_WINDOW_MS &&
      Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) <=
        DOUBLE_TAP_MAX_DISTANCE_PX
    ) {
      lastTapRef.current = null;
      activePointerRef.current = null;
      returnToLive();
      return;
    }
    lastTapRef.current = { time: now, x: event.clientX, y: event.clientY };

    activePointerRef.current = event.pointerId;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch (error) {
      if (import.meta.env.DEV) {
        console.debug('Pointer capture недоступен, осмотр продолжит работу', error);
      }
    }

    if (pausedEndIndexRef.current === null) {
      const frozenEnd = currentPoints.length - 1;
      pausedEndIndexRef.current = frozenEnd;
      setPausedEndIndex(frozenEnd);
    }
    setIsLive(false);
    scrubToClientX(event.clientX);
  };

  const handleCanvasPointerMove = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (activePointerRef.current !== event.pointerId) return;
    scrubToClientX(event.clientX);
  };

  const handleCanvasPointerEnd = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (activePointerRef.current !== event.pointerId) return;
    activePointerRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch (error) {
      if (import.meta.env.DEV) {
        console.debug('Pointer capture уже освобождён браузером', error);
      }
    }
  };

  const hintContent = inspectPoint ? (
    <>
      Осмотр точки:{' '}
      <strong className="charts-telemetry charts-tabular">
        {formatTripClock(inspectPoint.ts)}
      </strong>
    </>
  ) : snapshot.status === 'recording' && !isLive ? (
    'Прокрутка на паузе — нажмите «Вернуть Live»'
  ) : (
    'Нажмите или проведите пальцем по графику для осмотра'
  );

  return (
    <div
      className="charts-screen"
      data-testid="charts-screen"
      data-charts-theme={resolvedTheme}
      aria-label="Графики телеметрии поездки"
    >
      {/* Row 1: presets, time windows, live status */}
      <div className="charts-top-bar">
        <div
          className="charts-pill-group"
          role="group"
          aria-label="Пресеты параметров"
        >
          {TRIP_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`charts-preset-btn${
                activePreset === preset.id ? ' active' : ''
              }`}
              aria-pressed={activePreset === preset.id}
              onClick={() => handlePreset(preset.id)}
              data-preset={preset.id}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="charts-top-right">
          <div
            className="charts-pill-group"
            role="group"
            aria-label="Окно времени"
          >
            {TRIP_WINDOW_OPTIONS.map((option) => (
              <button
                key={option.seconds}
                type="button"
                className={`charts-win-btn${
                  windowSec === option.seconds ? ' active' : ''
                }`}
                aria-pressed={windowSec === option.seconds}
                onClick={() => handleWindow(option.seconds)}
                data-window={option.seconds}
              >
                {option.label}
              </button>
            ))}
          </div>

          {isActiveLive ? (
            <button
              type="button"
              className="charts-live-pill live"
              onClick={handleStatusPill}
              title="Нажмите, чтобы поставить прокрутку на паузу"
              data-testid="charts-live-pill"
            >
              <span className="charts-live-dot" aria-hidden="true" />
              <span>Live</span>
            </button>
          ) : isPausedAccent ? (
            <button
              type="button"
              className="charts-live-pill paused"
              onClick={returnToLive}
              data-testid="charts-live-pill"
            >
              <span className="charts-live-dot" aria-hidden="true" />
              <span>Вернуть Live</span>
            </button>
          ) : (
            <span
              className="charts-live-pill finished"
              role="status"
              data-testid="charts-live-pill"
            >
              <span className="charts-live-dot" aria-hidden="true" />
              <span>
                {snapshot.status === 'finished' ? 'Завершена' : 'Ожидание'}
              </span>
            </span>
          )}
        </div>
      </div>

      {/* Row 2: chart card */}
      <section className="charts-card" aria-label="График поездки">
        <div className="charts-meta-strip">
          <span className="charts-axis-badge" data-testid="charts-axis-badge">
            {ySpec.label}
          </span>
          <span className="charts-inspect-hint" data-testid="charts-inspect-hint">
            {hintContent}
          </span>
        </div>

        <div
          ref={canvasContainerRef}
          className="charts-canvas-wrap"
          data-no-swipe
          data-no-immersive-toggle
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerEnd}
          onPointerCancel={handleCanvasPointerEnd}
          onDoubleClick={returnToLive}
        >
          <canvas
            ref={canvasRef}
            data-testid="charts-canvas"
            aria-label="График 6 параметров поездки"
          />
        </div>
      </section>

      {/* Row 3: channel chips */}
      <div
        className="charts-chip-grid"
        role="group"
        aria-label="Параметры графика"
      >
        {TRIP_CHANNELS.map((channel) => {
          const isActive = activeChannels.has(channel.id);
          const color = getTripChannelColor(channel.id, isLight);
          const value = targetPoint ? targetPoint[channel.id] : null;
          const maxValue = tripStats.extremes[channel.id].max;
          const peakText =
            maxValue !== null
              ? `max ${formatTripChannelValue(channel.id, maxValue)}`
              : 'max —';
          return (
            <button
              key={channel.id}
              type="button"
              className={`charts-chip${isActive ? '' : ' inactive'}`}
              onClick={() => toggleChannel(channel.id)}
              aria-pressed={isActive}
              data-channel={channel.id}
              data-testid={`charts-chip-${channel.id}`}
              style={
                isActive
                  ? {
                      borderColor: `color-mix(in srgb, ${color} 48%, transparent)`,
                    }
                  : undefined
              }
            >
              <span
                className="charts-chip-bar"
                style={{ background: color }}
                aria-hidden="true"
              />
              <span className="charts-chip-top">
                <span className="charts-chip-name">
                  <span
                    className="charts-chip-dot"
                    style={{ background: color }}
                    aria-hidden="true"
                  />
                  <span className="charts-chip-label">{channel.label}</span>
                </span>
                <span className="charts-chip-peak charts-tabular">
                  {peakText}
                </span>
              </span>
              <span className="charts-chip-val-row">
                <span
                  className="charts-chip-val charts-telemetry"
                  style={isActive ? { color } : undefined}
                >
                  {formatTripChannelValue(channel.id, value)}
                </span>
                {channel.unit && (
                  <span className="charts-chip-unit">{channel.unit}</span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Row 4: footer summary + actions */}
      <footer className="charts-footer">
        <div className="charts-summary-pill" data-testid="trip-summary">
          <span>
            Поездка:{' '}
            <strong className="charts-telemetry charts-tabular">
              {durationLabel}
            </strong>
          </span>
          <span className="charts-summary-sep" aria-hidden="true" />
          <span>
            Точек:{' '}
            <strong className="charts-telemetry charts-tabular">
              {points.length}
            </strong>
          </span>
          <span className="charts-summary-sep" aria-hidden="true" />
          <span>
            Пики:{' '}
            <strong className="charts-telemetry charts-tabular">
              {peaksSummary}
            </strong>
          </span>
        </div>

        <div className="charts-footer-actions">
          <div className="charts-clear-slot">
            {confirmClear ? (
              <>
                <button
                  type="button"
                  className="charts-btn danger"
                  onClick={handleConfirmClear}
                  data-testid="charts-clear-confirm"
                >
                  Подтвердить
                </button>
                <button
                  type="button"
                  className="charts-btn"
                  onClick={handleCancelClear}
                  data-testid="charts-clear-cancel"
                >
                  Отмена
                </button>
              </>
            ) : (
              <button
                type="button"
                className="charts-btn"
                onClick={handleAskClear}
                data-testid="charts-clear"
              >
                <Trash2 className="charts-btn-icon" aria-hidden="true" />
                Очистить
              </button>
            )}
          </div>

          <button
            type="button"
            className="charts-btn"
            onClick={() => void handleSave()}
            data-testid="charts-save"
          >
            <Save className="charts-btn-icon" aria-hidden="true" />
            Сохранить
          </button>

          <button
            type="button"
            className="charts-btn primary"
            onClick={() => void handleShare()}
            data-testid="charts-share"
          >
            <Share2 className="charts-btn-icon" aria-hidden="true" />
            Поделиться
          </button>
        </div>
      </footer>

      <div
        className={`charts-toast${toast ? ' show' : ''}`}
        role="status"
        aria-live="polite"
        data-testid="charts-toast"
      >
        {toast ?? ''}
      </div>
    </div>
  );
});
