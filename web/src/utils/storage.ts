import type {
  CustomTelemetryFont,
  DashboardSettings,
  EngineHoursState,
} from '../types/dashboard';
import { isValidTelemetryFontId } from './customFonts';
import {
  DEFAULT_ENGINE_HOURS,
  DEFAULT_OIL_LIMIT_HOURS,
  DEFAULT_SETTINGS,
  ICON_STYLE_OPTIONS,
  isValidAccentTheme,
  isValidOilLimitHours,
} from './telemetry';

const VALID_ICON_STYLE_IDS = new Set(ICON_STYLE_OPTIONS.map((i) => i.id));

const KEYS = {
  hours: 'santafe_obd_hours_v1',
  settings: 'santafe_obd_settings_v1',
  customFonts: 'santafe_obd_custom_fonts_v1',
} as const;

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export interface StorageWriteResult {
  ok: boolean;
  quotaExceeded?: boolean;
}

function isQuotaExceededError(err: unknown): boolean {
  if (typeof DOMException !== 'undefined' && err instanceof DOMException) {
    return (
      err.name === 'QuotaExceededError' ||
      err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      err.code === 22 ||
      err.code === 1014
    );
  }
  if (err && typeof err === 'object') {
    const maybeErr = err as { name?: string; code?: number };
    return (
      maybeErr.name === 'QuotaExceededError' ||
      maybeErr.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      maybeErr.code === 22 ||
      maybeErr.code === 1014
    );
  }
  return false;
}

function safeWrite<T>(key: string, value: T): StorageWriteResult {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      quotaExceeded: isQuotaExceededError(err),
    };
  }
}

function nonNegativeFinite(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : 0;
}

export function loadEngineHours(): EngineHoursState {
  const saved = safeRead<EngineHoursState>(KEYS.hours, DEFAULT_ENGINE_HOURS);
  if (typeof saved?.currentHours !== 'number' || !Array.isArray(saved?.journal)) {
    return DEFAULT_ENGINE_HOURS;
  }
  return {
    ...saved,
    currentHours: nonNegativeFinite(saved.currentHours),
    limitHours: isValidOilLimitHours(saved.limitHours)
      ? saved.limitHours
      : DEFAULT_OIL_LIMIT_HOURS,
    intervalDistanceKm: nonNegativeFinite(saved.intervalDistanceKm),
    intervalColdHours: nonNegativeFinite(saved.intervalColdHours),
    intervalIdleHours: nonNegativeFinite(saved.intervalIdleHours),
    intervalRunningHours: nonNegativeFinite(saved.intervalRunningHours),
  };
}

export function saveEngineHours(state: EngineHoursState): StorageWriteResult {
  return safeWrite(KEYS.hours, state);
}

export function loadCustomFonts(): CustomTelemetryFont[] {
  const saved = safeRead<CustomTelemetryFont[]>(KEYS.customFonts, []);
  if (!Array.isArray(saved)) return [];
  return saved.filter(
    (item): item is CustomTelemetryFont =>
      typeof item?.id === 'string' &&
      item.id.startsWith('custom-') &&
      typeof item.name === 'string' &&
      typeof item.familyName === 'string' &&
      typeof item.dataUrl === 'string',
  );
}

export function saveCustomFonts(fonts: CustomTelemetryFont[]): StorageWriteResult {
  return safeWrite(KEYS.customFonts, fonts);
}

export function loadSettings(
  customFonts: CustomTelemetryFont[] = loadCustomFonts(),
): DashboardSettings {
  const saved = safeRead<Partial<DashboardSettings>>(KEYS.settings, {});
  const merged = { ...DEFAULT_SETTINGS, ...saved };
  if (!isValidTelemetryFontId(merged.telemetryFont, customFonts)) {
    merged.telemetryFont = DEFAULT_SETTINGS.telemetryFont;
  }
  if (!VALID_ICON_STYLE_IDS.has(merged.iconStyle)) {
    merged.iconStyle = DEFAULT_SETTINGS.iconStyle;
  }
  if (!isValidAccentTheme(merged.accentTheme)) {
    merged.accentTheme = DEFAULT_SETTINGS.accentTheme;
  }
  merged.tempStyle = 'column-trend';
  merged.fullscreenVariant = 'dual-dials';
  return merged;
}

export function saveSettings(settings: DashboardSettings): StorageWriteResult {
  return safeWrite(KEYS.settings, settings);
}
