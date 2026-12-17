import { getNativeBridgeApi } from '../data/transport/NativeBridgeTransport';
import type {
  FloatingPillContentMode,
  FloatingPillTheme,
  FloatingPillVisibility,
} from '../types/dashboard';

export type FloatingPillResourceStatus = 'ok' | 'warn' | 'crit';
export type FloatingPillAlertLevel = 'none' | 'warn' | 'crit';
export type AlertChimeSeverity = 'warn' | 'crit' | 'ready';

export interface FloatingPillPayload {
  enabled: boolean;
  visibility: FloatingPillVisibility;
  contentMode: FloatingPillContentMode;
  theme: FloatingPillTheme;
  resolvedAppTheme: 'dark' | 'light';
  accentHex: string;
  accentOnSolidHex: string;
  hours: number;
  limit: number;
  recording: boolean;
  resourceStatus: FloatingPillResourceStatus;
  coolantTempC: number | null;
  atfTempC: number | null;
  isEcuLive: boolean;
  longPressCycleEnabled: boolean;
  alertEscalationEnabled: boolean;
  alertLevel: FloatingPillAlertLevel;
  alertLabel: string;
  alertTargetTab: string;
  alertTabCaption: string;
  infoBannerText?: string;
}

export interface PillTempSnapshot {
  coolantTempC: number | null;
  atfTempC: number | null;
}

/** Rounds live ECU temperatures to whole degrees; null means "no data" (never a fake 0°). */
export function resolvePillTemps(
  isEcuLive: boolean,
  coolantTempC: number,
  atfTempC: number,
): PillTempSnapshot {
  if (!isEcuLive) return { coolantTempC: null, atfTempC: null };
  return {
    coolantTempC: Number.isFinite(coolantTempC) ? Math.round(coolantTempC) : null,
    atfTempC: Number.isFinite(atfTempC) ? Math.round(atfTempC) : null,
  };
}

export function isNativeFloatingPillSupported(): boolean {
  try {
    const api = getNativeBridgeApi();
    return typeof api?.updateFloatingPill === 'function';
  } catch {
    return false;
  }
}

export function hasOverlayPermission(): boolean {
  try {
    const api = getNativeBridgeApi();
    if (typeof api?.hasOverlayPermission !== 'function') {
      return false;
    }
    return Boolean(api.hasOverlayPermission());
  } catch {
    return false;
  }
}

export function requestOverlayPermission(): void {
  try {
    const api = getNativeBridgeApi();
    api?.requestOverlayPermission?.();
  } catch (error) {
    if (import.meta.env.DEV) {
      console.debug('Запрос разрешения overlay недоступен в веб-предпросмотре', error);
    }
  }
}

export function syncFloatingPill(payload: FloatingPillPayload): void {
  try {
    const api = getNativeBridgeApi();
    if (typeof api?.updateFloatingPill !== 'function') {
      return;
    }
    api.updateFloatingPill(JSON.stringify(payload));
  } catch (error) {
    if (import.meta.env.DEV) {
      console.debug('Синхронизация плавающей пилюли пропущена', error);
    }
  }
}

interface ChimeSegment {
  freqHz: number;
  startSec: number;
  durationSec: number;
  peak: number;
}

const WARN_SEGMENTS: readonly ChimeSegment[] = [
  { freqHz: 659.25, startSec: 0, durationSec: 0.26, peak: 0.17 },
];

const CRIT_SEGMENTS: readonly ChimeSegment[] = [
  { freqHz: 880, startSec: 0, durationSec: 0.18, peak: 0.18 },
  { freqHz: 1046.5, startSec: 0.19, durationSec: 0.26, peak: 0.22 },
];

const READY_SEGMENTS: readonly ChimeSegment[] = [
  { freqHz: 523.25, startSec: 0, durationSec: 0.12, peak: 0.14 },
  { freqHz: 783.99, startSec: 0.15, durationSec: 0.24, peak: 0.16 },
];

let fallbackAudioContext: AudioContext | null = null;

function getFallbackAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!ctor) return null;
  if (!fallbackAudioContext || fallbackAudioContext.state === 'closed') {
    fallbackAudioContext = new ctor();
  }
  return fallbackAudioContext;
}

function playFallbackChime(kind: AlertChimeSeverity): void {
  const ctx = getFallbackAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch((error: unknown) => {
      if (import.meta.env.DEV) {
        console.debug('Web Audio не возобновлён', error);
      }
    });
  }
  const segments =
    kind === 'crit' ? CRIT_SEGMENTS : kind === 'ready' ? READY_SEGMENTS : WARN_SEGMENTS;
  const fundamentalMix = kind === 'ready' ? 0.84 : 0.82;
  const harmonicMix = kind === 'ready' ? 0.16 : 0.18;
  const baseTime = ctx.currentTime + 0.01;
  for (const segment of segments) {
    const start = baseTime + segment.startSec;
    const end = start + segment.durationSec;
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.linearRampToValueAtTime(segment.peak, start + 0.016);
    envelope.gain.exponentialRampToValueAtTime(0.0001, end);
    envelope.connect(ctx.destination);

    const fundamental = ctx.createOscillator();
    fundamental.type = 'sine';
    fundamental.frequency.setValueAtTime(segment.freqHz, start);
    const fundamentalGain = ctx.createGain();
    fundamentalGain.gain.setValueAtTime(fundamentalMix, start);
    fundamental.connect(fundamentalGain);
    fundamentalGain.connect(envelope);

    const harmonic = ctx.createOscillator();
    harmonic.type = 'sine';
    harmonic.frequency.setValueAtTime(segment.freqHz * 2, start);
    const harmonicGain = ctx.createGain();
    harmonicGain.gain.setValueAtTime(harmonicMix, start);
    harmonic.connect(harmonicGain);
    harmonicGain.connect(envelope);

    fundamental.start(start);
    harmonic.start(start);
    fundamental.stop(end + 0.02);
    harmonic.stop(end + 0.02);
  }
}

export function playAlertChime(severity: string): void {
  const normalized = severity.trim().toLowerCase();
  const kind: AlertChimeSeverity =
    normalized === 'crit' ? 'crit' : normalized === 'ready' ? 'ready' : 'warn';
  try {
    const api = getNativeBridgeApi();
    if (typeof api?.playAlertChime === 'function') {
      api.playAlertChime(kind);
      return;
    }
    playFallbackChime(kind);
  } catch (error) {
    if (import.meta.env.DEV) {
      console.debug('Воспроизведение OEM-сигнала недоступно', error);
    }
  }
}

export function cssColorToHex(raw: string, fallback: string): string {
  const value = raw.trim();
  if (/^#[0-9a-f]{6}$/i.test(value)) {
    return value.toUpperCase();
  }
  if (/^#[0-9a-f]{3}$/i.test(value)) {
    const expanded = value
      .slice(1)
      .split('')
      .map((char) => char + char)
      .join('');
    return `#${expanded}`.toUpperCase();
  }
  const rgb = /^rgba?\(\s*(\d+)\s*[, ]\s*(\d+)\s*[, ]\s*(\d+)/i.exec(value);
  if (rgb) {
    const channel = (input: string) => {
      const clamped = Math.max(0, Math.min(255, Number(input)));
      return clamped.toString(16).padStart(2, '0');
    };
    return `#${channel(rgb[1])}${channel(rgb[2])}${channel(rgb[3])}`.toUpperCase();
  }
  return fallback.toUpperCase();
}
