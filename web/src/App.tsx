import {
  Suspense,
  lazy,
  memo,
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { CSSProperties } from 'react';
import { EcuConnectionPopover } from './components/EcuConnectionPopover';
import { FullscreenDashboardHost } from './components/fullscreen/FullscreenDashboardHost';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { EcuLiveDataContext } from './components/ui/ThermalGauge';
import type {
  CustomTelemetryFont,
  DashboardSettings,
  EcuConnectionState,
  EngineHoursState,
  NavTabId,
  OilChangeRecord,
  TelemetryData,
} from './types/dashboard';
import {
  buildCustomFontCssFamily,
  purgeShadowedBuiltInFonts,
  removeCustomFontFromList,
  resolveActiveCustomFont,
} from './utils/customFonts';
import {
  EcuObdClient,
  INITIAL_ECU_CONNECTION,
  shouldTriggerStreamStaleWatchdog,
} from './utils/ecuClient';
import { getNativeBridgeApi } from './data/transport/NativeBridgeTransport';
import {
  loadCustomFonts,
  loadEngineHours,
  loadSettings,
  saveCustomFonts,
  saveEngineHours,
  saveSettings,
} from './utils/storage';
import {
  EMPTY_ECU_TELEMETRY,
  HEAD_UNIT_HEIGHT,
  HEAD_UNIT_WIDTH,
  buildTabAlertMap,
  computeHeadUnitScale,
  computeSystemAlerts,
  isValidOilLimitHours,
  resolveThemeMode,
} from './utils/telemetry';
import type { SystemAlert } from './utils/telemetry';
import {
  applyEngineHoursTick,
  createDefaultEngineHoursState,
  resetOilChangeInterval,
  resumeEngineHoursState,
  summarizeEngineHours,
  type EngineHoursState as TrackerHoursState,
  type EngineHoursTick,
} from './domain/hours/EngineHoursTracker';

const loadHomeScreen = () => import('./components/HomeScreen');
const loadEngineScreen = () => import('./components/EngineScreen');
const loadTransmissionScreen = () => import('./components/TransmissionScreen');
const loadEngineHoursScreen = () => import('./components/EngineHoursScreen');
const loadBatteryScreen = () => import('./components/BatteryScreen');
const loadSettingsScreen = () => import('./components/SettingsScreen');

const MemoFullscreenDashboardHost = memo(FullscreenDashboardHost);
const LazyHomeScreen = lazy(() =>
  loadHomeScreen().then((m) => ({ default: m.HomeScreen })),
);
const LazyEngineScreen = lazy(() =>
  loadEngineScreen().then((m) => ({ default: m.EngineScreen })),
);
const LazyTransmissionScreen = lazy(() =>
  loadTransmissionScreen().then((m) => ({ default: m.TransmissionScreen })),
);
const LazyEngineHoursScreen = lazy(() =>
  loadEngineHoursScreen().then((m) => ({ default: m.EngineHoursScreen })),
);
const LazyBatteryScreen = lazy(() =>
  loadBatteryScreen().then((m) => ({ default: m.BatteryScreen })),
);
const LazySettingsScreen = lazy(() =>
  loadSettingsScreen().then((m) => ({ default: m.SettingsScreen })),
);

declare global {
  interface Window {
    __SANTA_FE_ECU__?: {
      pushTelemetry: (patch: Partial<TelemetryData>, adapterName?: string) => void;
      disconnect: () => void;
    };
    __SANTA_FE_NATIVE_RESUME__?: () => void;
    __SANTA_FE_FLUSH_HOURS__?: () => void;
  }
}

function formatNow() {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yy = String(now.getFullYear()).slice(-2);
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return {
    dateLabel: `${dd}.${mm}.${yy}`,
    timeLabel: `${hh}:${min}`,
  };
}

function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return true;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

const HOURS_SAVE_THROTTLE_MS = 20_000;
const HOURS_UI_MIRROR_INTERVAL_MS = 1_000;
const TRACKER_STORAGE_KEY = 'santafe_obd_hours_tracker_v1';

function getMonoMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function parseIntervalStartDate(label: string): number | null {
  const match = /^(\d{2})\.(\d{2})\.(\d{2})$/.exec(label.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const yy = Number(match[3]);
  const year = yy >= 70 ? 1900 + yy : 2000 + yy;
  const date = new Date(year, month - 1, day);
  return Number.isFinite(date.getTime()) ? date.getTime() : null;
}

function createTrackerFromUiHours(ui: EngineHoursState): TrackerHoursState {
  const base = createDefaultEngineHoursState(
    parseIntervalStartDate(ui.intervalStartDate) ?? Date.now(),
  );
  const totalSeconds = Math.max(0, ui.currentHours) * 3600;
  return {
    ...base,
    targetHours: ui.limitHours,
    committedSeconds: totalSeconds,
    idleSeconds: Math.min(Math.max(0, ui.intervalIdleHours ?? 0) * 3600, totalSeconds),
    coldSeconds: Math.min(Math.max(0, ui.intervalColdHours ?? 0) * 3600, totalSeconds),
    estimatedKm: Math.max(0, ui.intervalDistanceKm ?? 0),
  };
}

function loadTrackerState(ui: EngineHoursState): TrackerHoursState {
  try {
    const raw = window.localStorage.getItem(TRACKER_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<TrackerHoursState>;
      if (
        parsed &&
        typeof parsed.committedSeconds === 'number' &&
        typeof parsed.targetHours === 'number'
      ) {
        return resumeEngineHoursState({
          ...createDefaultEngineHoursState(),
          ...parsed,
          history: Array.isArray(parsed.history) ? parsed.history : [],
        });
      }
    }
  } catch (error) {
    console.warn(
      'Не удалось прочитать сохранённые моточасы, используется значение по умолчанию',
      error,
    );
  }
  return createTrackerFromUiHours(ui);
}

function saveTrackerState(state: TrackerHoursState): boolean {
  try {
    window.localStorage.setItem(TRACKER_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

function mirrorTrackerToUiHours(
  prev: EngineHoursState,
  tracker: TrackerHoursState,
): EngineHoursState {
  const summary = summarizeEngineHours(tracker);
  return {
    ...prev,
    currentHours: Number(summary.totalHours.toFixed(5)),
    intervalDistanceKm: Number(tracker.estimatedKm.toFixed(4)),
    intervalColdHours: Number((tracker.coldSeconds / 3600).toFixed(5)),
    intervalIdleHours: Number((tracker.idleSeconds / 3600).toFixed(5)),
    intervalRunningHours: Number(summary.totalHours.toFixed(5)),
  };
}

function buildTripPatchFromTracker(
  tracker: TrackerHoursState,
): Pick<
  TelemetryData,
  'tripMinutes' | 'tripDistanceKm' | 'avgSpeedKmh' | 'idleSharePct' | 'coldEngineHours'
> {
  const summary = summarizeEngineHours(tracker);
  return {
    tripMinutes: summary.currentTripSeconds / 60,
    tripDistanceKm: Math.round(tracker.estimatedKm * 10) / 10,
    avgSpeedKmh: Math.round(summary.avgSpeedKmh * 10) / 10,
    idleSharePct: Math.round(summary.idlePct),
    coldEngineHours: Math.round(summary.coldHours * 10) / 10,
  };
}

function createEmptyTelemetry(tracker: TrackerHoursState): TelemetryData {
  return {
    ...EMPTY_ECU_TELEMETRY,
    ...buildTripPatchFromTracker(tracker),
    availableFields: {},
  };
}

const readFiniteNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTabId>('custom');
  const [ecuMenuOpen, setEcuMenuOpen] = useState(false);
  const [ecuConnection, setEcuConnection] =
    useState<EcuConnectionState>(INITIAL_ECU_CONNECTION);

  const initialHoursBundleRef = useRef<{
    ui: EngineHoursState;
    tracker: TrackerHoursState;
  } | null>(null);
  if (initialHoursBundleRef.current === null) {
    const savedUi = loadEngineHours();
    const tracker = loadTrackerState(savedUi);
    initialHoursBundleRef.current = {
      ui: mirrorTrackerToUiHours(savedUi, tracker),
      tracker,
    };
  }
  const initialHoursBundle = initialHoursBundleRef.current;

  const [telemetry, setTelemetry] = useState<TelemetryData>(() =>
    createEmptyTelemetry(initialHoursBundle.tracker),
  );

  const [engineHours, setEngineHours] = useState<EngineHoursState>(
    initialHoursBundle.ui,
  );
  const [customFonts, setCustomFonts] =
    useState<CustomTelemetryFont[]>(loadCustomFonts);
  const [settings, setSettings] = useState<DashboardSettings>(() =>
    loadSettings(loadCustomFonts()),
  );
  const [systemPrefersDark, setSystemPrefersDark] = useState(getSystemPrefersDark);
  const loadedFontFacesRef = useRef<Map<string, FontFace>>(new Map());
  const ecuClientRef = useRef<EcuObdClient | null>(null);
  const bridgeLiveRef = useRef<{
    rpm: number | null;
    speedKmh: number | null;
    coolantTempC: number | null;
  }>({ rpm: null, speedKmh: null, coolantTempC: null });
  const telemetryRef = useRef<TelemetryData>(telemetry);
  const engineHoursRef = useRef<EngineHoursState>(engineHours);
  const trackerRef = useRef<TrackerHoursState>(initialHoursBundle.tracker);
  const dirtyEngineHoursRef = useRef<boolean>(false);
  const lastEngineHoursSaveAtRef = useRef<number>(Date.now());
  const lastHoursUiMirrorAtRef = useRef<number>(0);
  const lastReportedEngineActiveRef = useRef<boolean | null>(null);
  const visibleSinceRef = useRef<number>(Date.now());

  telemetryRef.current = telemetry;
  engineHoursRef.current = engineHours;

  const [clock, setClock] = useState(formatNow);

  const resolvedTheme = resolveThemeMode(settings.themeMode, systemPrefersDark);

  const prevAlertsRef = useRef<{ sig: string; list: SystemAlert[] }>({
    sig: '',
    list: [],
  });
  const activeAlerts = useMemo(() => {
    const next = computeSystemAlerts({
      isConnected: ecuConnection.status === 'connected',
      telemetry,
      engineHours,
      settings,
    });
    const sig = next
      .map((a) => `${a.id}:${a.severity}:${a.tab}:${a.shortLabel}`)
      .join('|');
    if (sig === prevAlertsRef.current.sig) {
      return prevAlertsRef.current.list;
    }
    prevAlertsRef.current = { sig, list: next };
    return next;
  }, [ecuConnection.status, telemetry, engineHours, settings]);

  const tabAlerts = useMemo(() => buildTabAlertMap(activeAlerts), [activeAlerts]);

  const flushEngineHoursStorage = useCallback((stateToSave?: EngineHoursState) => {
    const target = stateToSave ?? engineHoursRef.current;
    const result = saveEngineHours(target);
    const trackerOk = saveTrackerState(trackerRef.current);
    if (result.ok && trackerOk) {
      dirtyEngineHoursRef.current = false;
      lastEngineHoursSaveAtRef.current = Date.now();
    }
    return result;
  }, []);

  const resetBridgeLive = useCallback(() => {
    bridgeLiveRef.current.rpm = null;
    bridgeLiveRef.current.speedKmh = null;
    bridgeLiveRef.current.coolantTempC = null;
  }, []);

  // Tell the Android service whether the engine runs so it can hold/release its wakelock
  const reportEngineActive = useCallback((active: boolean) => {
    if (lastReportedEngineActiveRef.current === active) return;
    lastReportedEngineActiveRef.current = active;
    try {
      getNativeBridgeApi()?.setEngineActive?.(active);
    } catch (error) {
      lastReportedEngineActiveRef.current = null;
      console.warn('Не удалось сообщить состояние двигателя нативному слою', error);
    }
  }, []);

  const handleConnectionChange = useCallback(
    (nextState: EcuConnectionState) => {
      setEcuConnection(nextState);
      if (nextState.status === 'disconnected' || nextState.status === 'error') {
        reportEngineActive(false);
        resetBridgeLive();
        if (dirtyEngineHoursRef.current) {
          flushEngineHoursStorage();
        }
        setTelemetry(createEmptyTelemetry(trackerRef.current));
      }
    },
    [flushEngineHoursStorage, reportEngineActive, resetBridgeLive],
  );

  const mergeIncomingTelemetry = useCallback((patch: Partial<TelemetryData>) => {
    setTelemetry((prev) => {
      const nextAvailable = {
        ...(prev.availableFields ?? {}),
        ...(patch.availableFields ?? {}),
      };
      if (typeof patch.rpm === 'number' && Number.isFinite(patch.rpm)) {
        nextAvailable.rpm = true;
      }
      if (
        typeof patch.coolantTempC === 'number' &&
        Number.isFinite(patch.coolantTempC)
      ) {
        nextAvailable.coolantTempC = true;
      }
      if (typeof patch.atfTempC === 'number' && Number.isFinite(patch.atfTempC)) {
        nextAvailable.atfTempC = true;
      }
      if (typeof patch.oilTempC === 'number' && Number.isFinite(patch.oilTempC)) {
        nextAvailable.oilTempC = true;
      }
      if (typeof patch.mapKpa === 'number' && Number.isFinite(patch.mapKpa)) {
        nextAvailable.mapKpa = true;
      }
      if (
        typeof patch.engineLoadPct === 'number' &&
        Number.isFinite(patch.engineLoadPct)
      ) {
        nextAvailable.engineLoadPct = true;
      }
      if (typeof patch.ecoActive === 'boolean') {
        nextAvailable.ecoActive = true;
      }
      if (
        patch.selector === 'P' ||
        patch.selector === 'R' ||
        patch.selector === 'N' ||
        patch.selector === 'D'
      ) {
        nextAvailable.selector = true;
      }
      if (
        (typeof patch.tccSlipRpm === 'number' && Number.isFinite(patch.tccSlipRpm)) ||
        typeof patch.tccLocked === 'boolean'
      ) {
        nextAvailable.tcc = true;
      }

      const next: TelemetryData = {
        ...prev,
        ...patch,
        availableFields: nextAvailable,
      };
      // Track real minimum crank/trip voltage automatically from live ECU voltage frames
      if (
        typeof patch.ecuVoltage === 'number' &&
        Number.isFinite(patch.ecuVoltage) &&
        patch.ecuVoltage > 0 &&
        patch.minCrankVoltage === undefined
      ) {
        next.minCrankVoltage =
          prev.minCrankVoltage > 0
            ? Math.min(prev.minCrankVoltage, patch.ecuVoltage)
            : patch.ecuVoltage;
      }
      return next;
    });
  }, []);

  const handleHoursTick = useCallback(
    (tick: EngineHoursTick) => {
      reportEngineActive(tick.rpm !== null && tick.rpm >= 300);
      const prev = trackerRef.current;
      const next = applyEngineHoursTick(prev, tick);
      trackerRef.current = next;
      const changed =
        next.committedSeconds !== prev.committedSeconds ||
        next.currentTripMaxRunS !== prev.currentTripMaxRunS ||
        next.currentTripBaseRunS !== prev.currentTripBaseRunS ||
        next.idleSeconds !== prev.idleSeconds ||
        next.coldSeconds !== prev.coldSeconds ||
        next.estimatedKm !== prev.estimatedKm;
      if (!changed) return;
      dirtyEngineHoursRef.current = true;

      const now = Date.now();
      if (now - lastHoursUiMirrorAtRef.current >= HOURS_UI_MIRROR_INTERVAL_MS) {
        lastHoursUiMirrorAtRef.current = now;
        const mirrored = mirrorTrackerToUiHours(engineHoursRef.current, next);
        engineHoursRef.current = mirrored;
        setEngineHours(mirrored);
        setTelemetry((prevTelemetry) => ({
          ...prevTelemetry,
          ...buildTripPatchFromTracker(next),
        }));
      }

      if (now - lastEngineHoursSaveAtRef.current >= HOURS_SAVE_THROTTLE_MS) {
        flushEngineHoursStorage(
          mirrorTrackerToUiHours(engineHoursRef.current, next),
        );
      }
    },
    [flushEngineHoursStorage, reportEngineActive],
  );

  // Initialize real ELM327 / OBD-II client and native Android head-unit bridge hook
  useEffect(() => {
    const client = new EcuObdClient({
      onTelemetry: mergeIncomingTelemetry,
      onConnectionChange: handleConnectionChange,
      onHoursTick: handleHoursTick,
    });
    ecuClientRef.current = client;

    // Native Android WebView / head-unit JS bridge for real CAN/ELM327 services.
    // Partial patches must not inject EMPTY zeros (speed=0 / coolant=0) into hour counters.
    const bridgeLive = bridgeLiveRef.current;

    const pushFromBridge = (
      patch: Partial<TelemetryData>,
      adapterName?: string,
    ) => {
      client.markBridgeActive(adapterName);
      const patchRpm = readFiniteNumber(patch.rpm);
      const patchSpeed = readFiniteNumber(patch.speedKmh);
      const patchCoolant = readFiniteNumber(patch.coolantTempC);
      if (patchRpm !== null) bridgeLive.rpm = patchRpm;
      if (patchSpeed !== null) bridgeLive.speedKmh = patchSpeed;
      if (patchCoolant !== null) bridgeLive.coolantTempC = patchCoolant;
      mergeIncomingTelemetry(patch);
      if (bridgeLive.rpm === null) {
        return;
      }
      handleHoursTick({
        rpm: bridgeLive.rpm,
        speedKmh: bridgeLive.speedKmh,
        coolantTempC: bridgeLive.coolantTempC,
        runTimeSec: null,
        nowMonoMs: getMonoMs(),
        nowWallMs: Date.now(),
      });
    };

    window.__SANTA_FE_ECU__ = {
      pushTelemetry: (patch, adapterName) => {
        pushFromBridge(patch, adapterName);
      },
      disconnect: () => {
        void client.disconnect();
        resetBridgeLive();
        setTelemetry(createEmptyTelemetry(trackerRef.current));
      },
    };

    const onCustomEcuEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<Partial<TelemetryData>>).detail;
      if (detail && typeof detail === 'object') {
        pushFromBridge(detail);
      }
    };
    window.addEventListener('santafe-ecu-data', onCustomEcuEvent);

    const resumeNativeUsb = () => {
      const activeClient = ecuClientRef.current;
      const nativeApi = getNativeBridgeApi();
      if (!activeClient || !nativeApi) {
        return;
      }
      const status = activeClient.getConnectionState().status;
      if (status === 'connecting' || status === 'connected') {
        return;
      }
      const hasAdapter = typeof nativeApi.hasAdapter === 'function' && nativeApi.hasAdapter();
      if (!hasAdapter) {
        return;
      }
      void activeClient.connectSerial(38400).catch((error: unknown) => {
        console.warn('Автоподключение к USB-адаптеру не удалось', error);
      });
    };
    window.__SANTA_FE_NATIVE_RESUME__ = resumeNativeUsb;
    if (getNativeBridgeApi()) {
      resumeNativeUsb();
    }

    return () => {
      window.removeEventListener('santafe-ecu-data', onCustomEcuEvent);
      delete window.__SANTA_FE_NATIVE_RESUME__;
      delete window.__SANTA_FE_ECU__;
      void client.disconnect();
      ecuClientRef.current = null;
    };
  }, [mergeIncomingTelemetry, handleConnectionChange, handleHoursTick, resetBridgeLive]);

  // Watchdog: detect silent telemetry stream stalls (> 5s without frames while visible)
  useEffect(() => {
    if (ecuConnection.status !== 'connected') return;
    const STALE_TIMEOUT_MS = 5_000;
    const id = window.setInterval(() => {
      const client = ecuClientRef.current;
      const clientState = client?.getConnectionState();
      if (!client || !clientState || clientState.status !== 'connected') return;
      if (
        shouldTriggerStreamStaleWatchdog({
          nowMs: Date.now(),
          lastFrameAtMs: client.getLastFrameAt(),
          isAccStandby: client.isAccStandby(),
          visibilityState: document.visibilityState,
          visibleSinceMs: visibleSinceRef.current,
          staleTimeoutMs: STALE_TIMEOUT_MS,
        })
      ) {
        resetBridgeLive();
        client.markStreamStale(
          'Потерян поток данных от ЭБУ (> 5 с). Показания сброшены.',
        );
      }
    }, 1_000);
    return () => window.clearInterval(id);
  }, [ecuConnection.status, resetBridgeLive]);

  // Flush dirty engine hours before page hide, WebView backgrounding or Android pause/stop
  useEffect(() => {
    const flushOnHide = () => {
      if (!dirtyEngineHoursRef.current) return;
      const result = saveEngineHours(engineHoursRef.current);
      const trackerOk = saveTrackerState(trackerRef.current);
      if (result.ok && trackerOk) {
        dirtyEngineHoursRef.current = false;
        lastEngineHoursSaveAtRef.current = Date.now();
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushOnHide();
      } else if (document.visibilityState === 'visible') {
        visibleSinceRef.current = Date.now();
      }
    };
    window.__SANTA_FE_FLUSH_HOURS__ = flushOnHide;
    window.addEventListener('beforeunload', flushOnHide);
    window.addEventListener('pagehide', flushOnHide);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('beforeunload', flushOnHide);
      window.removeEventListener('pagehide', flushOnHide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      delete window.__SANTA_FE_FLUSH_HOURS__;
      flushOnHide();
    };
  }, []);

  // Restore any built-in font families that may have been shadowed in document.fonts
  useEffect(() => {
    if (typeof document !== 'undefined' && document.fonts) {
      purgeShadowedBuiltInFonts(document.fonts);
    }
  }, []);

  // Register custom uploaded fonts under isolated family names (never shadowing built-ins)
  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts) return;
    let cancelled = false;
    const activeIds = new Set(customFonts.map((f) => f.id));

    for (const [id, face] of loadedFontFacesRef.current.entries()) {
      if (!activeIds.has(id as CustomTelemetryFont['id'])) {
        document.fonts.delete(face);
        loadedFontFacesRef.current.delete(id);
      }
    }

    customFonts.forEach((font) => {
      if (loadedFontFacesRef.current.has(font.id)) return;
      const face = new FontFace(font.familyName, `url(${font.dataUrl})`, {
        weight: '100 900',
        style: 'normal',
      });
      face
        .load()
        .then((loaded) => {
          if (cancelled) return;
          document.fonts.add(loaded);
          loadedFontFacesRef.current.set(font.id, loaded);
        })
        .catch((error: unknown) => {
          console.warn(`Не удалось загрузить шрифт ${font.id}`, error);
        });
    });

    return () => {
      cancelled = true;
    };
  }, [customFonts]);

  // Listen for OS / Android head-unit system theme changes (headlights / auto mode)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);

  const activeCustomFont = useMemo(
    () => resolveActiveCustomFont(settings.telemetryFont, customFonts),
    [settings.telemetryFont, customFonts],
  );

  const customFontWrapperStyle = useMemo<CSSProperties | undefined>(
    () =>
      activeCustomFont
        ? ({
            '--font-telemetry': buildCustomFontCssFamily(activeCustomFont.familyName),
            '--telemetry-weight': '700',
          } as CSSProperties)
        : undefined,
    [activeCustomFont],
  );

  // Sync document root theme, typography (built-in or isolated custom font) & contrast
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', resolvedTheme === 'dark');
    root.setAttribute('data-theme', resolvedTheme);
    root.setAttribute('data-font', settings.telemetryFont);
    root.setAttribute('data-accent', settings.accentTheme);
    root.setAttribute('data-contrast', settings.contrastMode);

    if (activeCustomFont) {
      root.style.setProperty(
        '--font-telemetry',
        buildCustomFontCssFamily(activeCustomFont.familyName),
      );
      root.style.setProperty('--telemetry-weight', '700');
    } else {
      root.style.removeProperty('--font-telemetry');
      root.style.removeProperty('--telemetry-weight');
    }
  }, [
    resolvedTheme,
    settings.telemetryFont,
    settings.accentTheme,
    settings.contrastMode,
    activeCustomFont,
  ]);

  // Persist user preferences & custom fonts (engine hours use throttled + explicit flush)

  useEffect(() => {
    saveCustomFonts(customFonts);
  }, [customFonts]);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  // Update clock every 15s
  useEffect(() => {
    const id = window.setInterval(() => setClock(formatNow()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  // Warm lazy screen chunks once the dashboard has settled so tab switches avoid first-load stalls
  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadHomeScreen();
      void loadEngineScreen();
      void loadTransmissionScreen();
      void loadEngineHoursScreen();
      void loadBatteryScreen();
      void loadSettingsScreen();
    }, 1500);
    return () => window.clearTimeout(id);
  }, []);

  // Close ECU connection popover on Escape
  useEffect(() => {
    if (!ecuMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEcuMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ecuMenuOpen]);

  const handleConnectSerial = useCallback(async (baudRate: number) => {
    await ecuClientRef.current?.connectSerial(baudRate);
  }, []);

  const handleSelectTab = useCallback((tab: NavTabId) => {
    startTransition(() => {
      setActiveTab(tab);
    });
    setEcuMenuOpen(false);
  }, []);

  const handleToggleEcuMenu = useCallback(() => {
    setEcuMenuOpen((prev) => !prev);
  }, []);

  const handleCloseEcuMenu = useCallback(() => {
    setEcuMenuOpen(false);
  }, []);

  const handleDisconnectEcu = useCallback(async () => {
    resetBridgeLive();
    await ecuClientRef.current?.disconnect();
    setTelemetry(createEmptyTelemetry(trackerRef.current));
  }, [resetBridgeLive]);

  const handleUpdateSettings = useCallback((patch: Partial<DashboardSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleAddCustomFont = useCallback(
    (font: CustomTelemetryFont, loadedFace: FontFace) => {
      if (typeof document !== 'undefined' && document.fonts) {
        document.fonts.add(loadedFace);
      }
      loadedFontFacesRef.current.set(font.id, loadedFace);
      setCustomFonts((prev) => [...prev, font]);
      setSettings((prev) => ({ ...prev, telemetryFont: font.id }));
    },
    [],
  );

  const handleRemoveCustomFont = useCallback((idToRemove: string) => {
    setCustomFonts((prev) => {
      const { nextFonts } = removeCustomFontFromList(
        prev,
        idToRemove,
        'helios',
      );
      return nextFonts;
    });
    setSettings((prev) =>
      prev.telemetryFont === idToRemove
        ? { ...prev, telemetryFont: 'helios' }
        : prev,
    );
  }, []);

  const handleChangeLimit = useCallback(
    (limitHours: number) => {
      if (!isValidOilLimitHours(limitHours)) return;
      trackerRef.current = { ...trackerRef.current, targetHours: limitHours };
      const next = { ...engineHoursRef.current, limitHours };
      engineHoursRef.current = next;
      setEngineHours(next);
      flushEngineHoursStorage(next);
    },
    [flushEngineHoursStorage],
  );

  const handleAdjustHours = useCallback(
    (delta: number) => {
      const summary = summarizeEngineHours(trackerRef.current);
      const nextTotalHours = Math.max(0, summary.totalHours + delta);
      const appliedDeltaSec = (nextTotalHours - summary.totalHours) * 3600;
      trackerRef.current = {
        ...trackerRef.current,
        manualAdjustmentSeconds:
          trackerRef.current.manualAdjustmentSeconds + appliedDeltaSec,
      };
      const next = mirrorTrackerToUiHours(engineHoursRef.current, trackerRef.current);
      engineHoursRef.current = next;
      setEngineHours(next);
      flushEngineHoursStorage(next);
    },
    [flushEngineHoursStorage],
  );

  const handleResetOilChange = useCallback(() => {
    const today = formatNow().dateLabel;
    const prevUi = engineHoursRef.current;
    const prevTracker = trackerRef.current;
    const summary = summarizeEngineHours(prevTracker);
    const record: OilChangeRecord = {
      id: `oil-${Date.now()}`,
      date: today,
      hoursAtChange: Math.round(summary.totalHours * 10) / 10,
      limitHours: prevUi.limitHours,
      estimatedKm: Math.round(prevTracker.estimatedKm),
      coldHours: Math.round((prevTracker.coldSeconds / 3600) * 100) / 100,
      idleSharePct: Math.round(summary.idlePct),
    };
    const nextTracker = resetOilChangeInterval(prevTracker, {
      nowWallMs: Date.now(),
      currentRunTimeSec: ecuClientRef.current?.getLatestRunTimeSec() ?? null,
      odoKm: null,
      oilNote: '',
    });
    trackerRef.current = nextTracker;
    const baseUi: EngineHoursState = {
      ...prevUi,
      intervalStartDate: today,
      journal: [record, ...prevUi.journal].slice(0, 50),
    };
    const nextUi = mirrorTrackerToUiHours(baseUi, nextTracker);
    engineHoursRef.current = nextUi;
    setEngineHours(nextUi);
    setTelemetry((prev) => ({
      ...prev,
      ...buildTripPatchFromTracker(nextTracker),
    }));
    flushEngineHoursStorage(nextUi);
  }, [flushEngineHoursStorage]);

  const handleImportEngineHours = useCallback(
    (imported: EngineHoursState) => {
      const nextTracker = {
        ...createTrackerFromUiHours(imported),
        history: trackerRef.current.history,
      };
      trackerRef.current = nextTracker;
      const nextUi = mirrorTrackerToUiHours(imported, nextTracker);
      engineHoursRef.current = nextUi;
      setEngineHours(nextUi);
      setTelemetry((prev) => ({
        ...prev,
        ...buildTripPatchFromTracker(nextTracker),
      }));
      flushEngineHoursStorage(nextUi);
    },
    [flushEngineHoursStorage],
  );

  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1440,
    height: typeof window !== 'undefined' ? window.innerHeight : 900,
  }));

  useEffect(() => {
    const onResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const isBezel = settings.frameMode === 'bezel';
  const isDesktopBezel = isBezel && viewport.width >= 768;
  const bezelScale = isDesktopBezel
    ? computeHeadUnitScale(viewport.width, viewport.height, 32, 32)
    : 1;

  return (
    <div
      data-theme={resolvedTheme}
      data-font={settings.telemetryFont}
      data-accent={settings.accentTheme}
      data-contrast={settings.contrastMode}
      style={customFontWrapperStyle}
      className={`min-h-screen w-full bg-[var(--bg-backdrop)] text-[var(--text-primary)] transition-colors duration-200 ${
        isDesktopBezel ? 'flex flex-col items-center justify-center p-4' : ''
      }`}
    >
      <div
        style={
          isDesktopBezel
            ? {
                width: Math.round(HEAD_UNIT_WIDTH * bezelScale),
                height: Math.round(HEAD_UNIT_HEIGHT * bezelScale),
              }
            : undefined
        }
        className={isDesktopBezel ? 'relative shrink-0' : 'w-full'}
      >
        <div
          data-testid="head-unit-screen"
          style={
            isDesktopBezel
              ? {
                  width: HEAD_UNIT_WIDTH,
                  height: HEAD_UNIT_HEIGHT,
                  transform: bezelScale < 1 ? `scale(${bezelScale})` : undefined,
                  transformOrigin: 'top left',
                  boxShadow: 'var(--shadow-bezel)',
                }
              : undefined
          }
          className={`relative flex overflow-hidden bg-[var(--bg-shell)] transition-colors duration-200 ${
            isDesktopBezel
              ? 'rounded-2xl border border-[var(--border-subtle)]'
              : 'min-h-dvh w-full md:h-dvh'
          }`}
        >
          {/* Left Navigation Sidebar */}
          <Sidebar
            activeTab={activeTab}
            onSelect={handleSelectTab}
            iconStyle={settings.iconStyle}
            tabAlerts={tabAlerts}
          />

          {/* Right Main Viewport */}
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            <TopBar
              settings={settings}
              timeLabel={clock.timeLabel}
              ecuStatus={ecuConnection.status}
              ecuMenuOpen={ecuMenuOpen}
              onToggleEcuMenu={handleToggleEcuMenu}
              alerts={activeAlerts}
              onSelectAlertTab={handleSelectTab}
            />

            <EcuConnectionPopover
              open={ecuMenuOpen}
              onClose={handleCloseEcuMenu}
              connection={ecuConnection}
              onConnectSerial={handleConnectSerial}
              onDisconnect={handleDisconnectEcu}
            />

            <EcuLiveDataContext.Provider value={ecuConnection.status === 'connected'}>
              <main
                data-screen={activeTab === 'custom' ? 'dashboard' : undefined}
                className={
                  activeTab === 'custom'
                    ? 'min-h-0 flex-1 overflow-y-auto pb-16 md:overflow-hidden md:pb-0'
                    : 'flex-1 overflow-y-auto p-4 pb-20 md:p-4 md:pb-4'
                }
              >
                <Suspense fallback={null}>
                  {activeTab === 'home' && (
                    <LazyHomeScreen telemetry={telemetry} settings={settings} />
                  )}

                  {activeTab === 'custom' && (
                    <MemoFullscreenDashboardHost
                      telemetry={telemetry}
                      engineHours={engineHours}
                      settings={settings}
                      resolvedTheme={resolvedTheme}
                    />
                  )}

                  {activeTab === 'engine' && (
                    <LazyEngineScreen telemetry={telemetry} settings={settings} />
                  )}

                  {activeTab === 'transmission' && (
                    <LazyTransmissionScreen telemetry={telemetry} settings={settings} />
                  )}

                  {activeTab === 'hours' && (
                    <LazyEngineHoursScreen
                      telemetry={telemetry}
                      engineHours={engineHours}
                      settings={settings}
                      onAdjustHours={handleAdjustHours}
                      onResetOilChange={handleResetOilChange}
                      onImportState={handleImportEngineHours}
                    />
                  )}

                  {activeTab === 'battery' && (
                    <LazyBatteryScreen
                      telemetry={telemetry}
                      settings={settings}
                      resolvedTheme={resolvedTheme}
                    />
                  )}

                  {activeTab === 'settings' && (
                    <LazySettingsScreen
                      settings={settings}
                      resolvedTheme={resolvedTheme}
                      onUpdateSettings={handleUpdateSettings}
                      customFonts={customFonts}
                      onAddCustomFont={handleAddCustomFont}
                      onRemoveCustomFont={handleRemoveCustomFont}
                      oilLimitHours={engineHours.limitHours}
                      onSaveOilLimit={handleChangeLimit}
                    />
                  )}
                </Suspense>
              </main>
            </EcuLiveDataContext.Provider>
          </div>
        </div>
      </div>
    </div>
  );
}
