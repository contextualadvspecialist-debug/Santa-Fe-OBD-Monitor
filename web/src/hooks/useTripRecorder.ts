import { useEffect, useRef } from 'react';
import type { TelemetryData } from '../types/dashboard';
import type {
  StoredTrip,
  TripPoint,
  TripRecordingStatus,
} from '../types/tripCharts';
import type { LiveTelemetryStore } from '../utils/liveTelemetryStore';
import {
  clearLastTrip,
  loadLastTrip,
  saveLastTrip,
} from '../utils/tripStorage';

export const TRIP_SAMPLE_INTERVAL_MS = 1000;
export const TRIP_MAX_POINTS = 14_400;
export const TRIP_ENGINE_RPM_THRESHOLD = 300;
export const TRIP_ENGINE_START_HOLD_MS = 3000;
export const TRIP_PAUSE_CONTINUE_MS = 10 * 60 * 1000;
export const TRIP_TAIL_DURATION_MS = 10_000;
export const TRIP_AUTOSAVE_INTERVAL_MS = 30_000;

type EnginePhase = 'idle' | 'recording' | 'tail' | 'finished';

export interface TripRecorderEngineOptions {
  maxPoints?: number;
  engineRpmThreshold?: number;
  startHoldMs?: number;
  pauseContinueMs?: number;
  tailDurationMs?: number;
}

export interface TripTickInput {
  nowMs: number;
  telemetry: TelemetryData | null;
  isEcuLive: boolean;
}

export interface TripTickOutcome {
  changed: boolean;
  startedNewTrip: boolean;
  finishedNow: boolean;
}

export interface TripRecorderSnapshot {
  revision: number;
  status: TripRecordingStatus;
  tripId: string | null;
  startedAt: number | null;
  endedAt: number | null;
  dayKey: string | null;
  pointCount: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function localTripDayKey(tsMs: number): string {
  const d = new Date(tsMs);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function buildTripPoint(telemetry: TelemetryData | null, ts: number): TripPoint {
  if (!telemetry) {
    return { ts, speed: null, rpm: null, voltage: null, coolant: null, atf: null, gear: null };
  }
  const available = telemetry.availableFields ?? {};

  const speedRaw = finiteOrNull(telemetry.speedKmh);
  const speed = available.speed && speedRaw !== null && speedRaw >= 0 ? speedRaw : null;
  const rpm = available.rpm ? finiteOrNull(telemetry.rpm) : null;
  const coolant = available.coolantTempC ? finiteOrNull(telemetry.coolantTempC) : null;
  const atf = available.atfTempC ? finiteOrNull(telemetry.atfTempC) : null;

  const ecuVoltage = finiteOrNull(telemetry.ecuVoltage);
  const obdVoltage = finiteOrNull(telemetry.obdVoltage);
  const voltage =
    ecuVoltage !== null && ecuVoltage > 0
      ? ecuVoltage
      : obdVoltage !== null && obdVoltage > 0
        ? obdVoltage
        : null;

  let gear: number | null = null;
  if (available.selector) {
    if (telemetry.selector === 'D') {
      const gearRaw = finiteOrNull(telemetry.gear);
      gear = gearRaw !== null ? Math.max(0, Math.min(6, Math.round(gearRaw))) : 0;
    } else {
      gear = 0;
    }
  }

  return { ts, speed, rpm, voltage, coolant, atf, gear };
}

function extractValidRpm(telemetry: TelemetryData | null): number | null {
  if (!telemetry) return null;
  if (!telemetry.availableFields?.rpm) return null;
  return finiteOrNull(telemetry.rpm);
}

let tripIdCounter = 0;

function createTripId(nowMs: number): string {
  tripIdCounter += 1;
  return `trip-${nowMs}-${tripIdCounter}`;
}

/**
 * Pure trip lifecycle state machine (1 Hz ticks):
 * - starts after rpm > 300 is held for >= 3 s while the ECU link is live;
 * - continues a previous trip when the pause is <= 10 min on the same calendar day;
 * - overwrites the previous trip otherwise;
 * - appends a 10 s tail after engine stop while the link is still alive, then finishes;
 * - finalizes immediately on link loss;
 * - keeps a ring buffer capped at 14 400 points (4 h at 1 Hz).
 */
export class TripRecorderEngine {
  private readonly maxPoints: number;
  private readonly engineRpmThreshold: number;
  private readonly startHoldMs: number;
  private readonly pauseContinueMs: number;
  private readonly tailDurationMs: number;

  private phase: EnginePhase = 'idle';
  private points: TripPoint[] = [];
  private id: string | null = null;
  private startedAt: number | null = null;
  private endedAt: number | null = null;
  private dayKey: string | null = null;
  private highRpmSinceMs: number | null = null;
  private tailEndsAtMs: number | null = null;

  constructor(options: TripRecorderEngineOptions = {}) {
    this.maxPoints = options.maxPoints ?? TRIP_MAX_POINTS;
    this.engineRpmThreshold = options.engineRpmThreshold ?? TRIP_ENGINE_RPM_THRESHOLD;
    this.startHoldMs = options.startHoldMs ?? TRIP_ENGINE_START_HOLD_MS;
    this.pauseContinueMs = options.pauseContinueMs ?? TRIP_PAUSE_CONTINUE_MS;
    this.tailDurationMs = options.tailDurationMs ?? TRIP_TAIL_DURATION_MS;
  }

  get status(): TripRecordingStatus {
    if (this.phase === 'tail') return 'recording';
    return this.phase;
  }

  get tripPoints(): readonly TripPoint[] {
    return this.points;
  }

  get pointCount(): number {
    return this.points.length;
  }

  get tripId(): string | null {
    return this.id;
  }

  get startedAtMs(): number | null {
    return this.startedAt;
  }

  get endedAtMs(): number | null {
    return this.endedAt;
  }

  get tripDayKey(): string | null {
    return this.dayKey;
  }

  restore(stored: StoredTrip | null, _nowMs: number): boolean {
    if (!stored || stored.points.length === 0) return false;
    if (this.phase === 'recording' || this.phase === 'tail') return false;
    const points =
      stored.points.length > this.maxPoints
        ? stored.points.slice(stored.points.length - this.maxPoints)
        : stored.points.slice();
    const lastTs = points[points.length - 1].ts;
    const endedAt = Number.isFinite(stored.endedAt) ? stored.endedAt : lastTs;
    this.points = points;
    this.id = stored.id;
    this.startedAt = stored.startedAt;
    this.endedAt = endedAt;
    this.dayKey = stored.dayKey || localTripDayKey(endedAt);
    this.phase = 'finished';
    this.highRpmSinceMs = null;
    this.tailEndsAtMs = null;
    return true;
  }

  clear(): boolean {
    const hadAnything =
      this.phase !== 'idle' || this.points.length > 0 || this.id !== null;
    this.phase = 'idle';
    this.points = [];
    this.id = null;
    this.startedAt = null;
    this.endedAt = null;
    this.dayKey = null;
    this.highRpmSinceMs = null;
    this.tailEndsAtMs = null;
    return hadAnything;
  }

  tick(input: TripTickInput): TripTickOutcome {
    const { nowMs, telemetry, isEcuLive } = input;
    const rpm = extractValidRpm(telemetry);
    const engineRunning =
      isEcuLive && rpm !== null && rpm > this.engineRpmThreshold;

    if (engineRunning) {
      if (this.highRpmSinceMs === null) {
        this.highRpmSinceMs = nowMs;
      }
    } else {
      this.highRpmSinceMs = null;
    }

    if (this.phase === 'recording' || this.phase === 'tail') {
      if (!isEcuLive) {
        this.finish(nowMs);
        return { changed: true, startedNewTrip: false, finishedNow: true };
      }
      if (this.phase === 'recording' && !engineRunning) {
        this.phase = 'tail';
        this.tailEndsAtMs = nowMs + this.tailDurationMs;
      } else if (this.phase === 'tail' && engineRunning) {
        this.phase = 'recording';
        this.tailEndsAtMs = null;
      }

      this.appendPoint(buildTripPoint(telemetry, nowMs));

      let finishedNow = false;
      if (
        this.phase === 'tail' &&
        this.tailEndsAtMs !== null &&
        nowMs >= this.tailEndsAtMs
      ) {
        this.finish(nowMs);
        finishedNow = true;
      }
      return { changed: true, startedNewTrip: false, finishedNow };
    }

    if (
      engineRunning &&
      this.highRpmSinceMs !== null &&
      nowMs - this.highRpmSinceMs >= this.startHoldMs
    ) {
      const todayKey = localTripDayKey(nowMs);
      const previousEndedAt = this.endedAt;
      const canContinue =
        this.id !== null &&
        this.points.length > 0 &&
        previousEndedAt !== null &&
        nowMs >= previousEndedAt &&
        nowMs - previousEndedAt <= this.pauseContinueMs &&
        localTripDayKey(previousEndedAt) === todayKey &&
        this.dayKey === todayKey;

      let startedNewTrip = false;
      if (canContinue) {
        this.endedAt = null;
      } else {
        this.points = [];
        this.id = createTripId(nowMs);
        this.startedAt = nowMs;
        this.endedAt = null;
        this.dayKey = todayKey;
        startedNewTrip = true;
      }
      this.phase = 'recording';
      this.tailEndsAtMs = null;
      this.appendPoint(buildTripPoint(telemetry, nowMs));
      return { changed: true, startedNewTrip, finishedNow: false };
    }

    return { changed: false, startedNewTrip: false, finishedNow: false };
  }

  toStoredTrip(): StoredTrip | null {
    if (
      this.id === null ||
      this.startedAt === null ||
      this.dayKey === null ||
      this.points.length === 0
    ) {
      return null;
    }
    const lastTs = this.points[this.points.length - 1].ts;
    return {
      version: 1,
      id: this.id,
      dayKey: this.dayKey,
      startedAt: this.startedAt,
      endedAt: this.endedAt ?? lastTs,
      points: this.points.slice(),
    };
  }

  private appendPoint(point: TripPoint): void {
    this.points.push(point);
    if (this.points.length > this.maxPoints) {
      this.points.splice(0, this.points.length - this.maxPoints);
    }
  }

  private finish(nowMs: number): void {
    const lastTs =
      this.points.length > 0 ? this.points[this.points.length - 1].ts : nowMs;
    this.endedAt = lastTs;
    this.phase = 'finished';
    this.tailEndsAtMs = null;
  }
}

export type TripPersistFn = (trip: StoredTrip) => Promise<boolean>;
export type TripLoadFn = () => Promise<StoredTrip | null>;
export type TripClearFn = () => Promise<boolean>;

export interface TripRecorderControllerOptions {
  engine?: TripRecorderEngine;
  loadPersisted?: TripLoadFn;
  savePersisted?: TripPersistFn;
  clearPersisted?: TripClearFn;
}

export class TripRecorderController {
  private readonly engine: TripRecorderEngine;
  private readonly loadPersisted: TripLoadFn;
  private readonly savePersisted: TripPersistFn;
  private readonly clearPersisted: TripClearFn;
  private snapshot: TripRecorderSnapshot;
  private listeners = new Set<() => void>();
  private lastPersistAtMs = 0;
  private hydrationStarted = false;
  private persistChain: Promise<void> = Promise.resolve();

  constructor(options: TripRecorderControllerOptions = {}) {
    this.engine = options.engine ?? new TripRecorderEngine();
    this.loadPersisted = options.loadPersisted ?? loadLastTrip;
    this.savePersisted = options.savePersisted ?? saveLastTrip;
    this.clearPersisted = options.clearPersisted ?? clearLastTrip;
    this.snapshot = this.buildSnapshot(0);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): TripRecorderSnapshot => this.snapshot;

  getPoints(): readonly TripPoint[] {
    return this.engine.tripPoints;
  }

  async hydrate(): Promise<void> {
    if (this.hydrationStarted) return;
    this.hydrationStarted = true;
    try {
      const stored = await this.loadPersisted();
      if (!stored) return;
      if (this.engine.status === 'recording' || this.engine.pointCount > 0) return;
      if (this.engine.restore(stored, Date.now())) {
        this.notify();
      }
    } catch {
      // Storage failures (private mode, missing IndexedDB) must not break recording.
    }
  }

  tick(input: TripTickInput): void {
    const outcome = this.engine.tick(input);
    if (outcome.changed) {
      this.notify();
    }
    if (outcome.finishedNow || outcome.startedNewTrip) {
      void this.persistNow(input.nowMs);
    } else if (
      this.engine.status === 'recording' &&
      input.nowMs - this.lastPersistAtMs >= TRIP_AUTOSAVE_INTERVAL_MS
    ) {
      void this.persistNow(input.nowMs);
    }
  }

  clearTrip(): void {
    const changed = this.engine.clear();
    this.lastPersistAtMs = Date.now();
    if (changed) {
      this.notify();
    }
    const task = async () => {
      try {
        await this.clearPersisted();
      } catch {
        // Ignore storage clear failures; in-memory trip is already gone.
      }
    };
    this.persistChain = this.persistChain.then(task, task);
  }

  persistNow(nowMs: number = Date.now()): Promise<void> {
    const stored = this.engine.toStoredTrip();
    if (!stored) return Promise.resolve();
    this.lastPersistAtMs = nowMs;
    const task = async () => {
      try {
        await this.savePersisted(stored);
      } catch {
        // Autosave is best-effort and must never interrupt telemetry recording.
      }
    };
    this.persistChain = this.persistChain.then(task, task);
    return this.persistChain;
  }

  private buildSnapshot(revision: number): TripRecorderSnapshot {
    return {
      revision,
      status: this.engine.status,
      tripId: this.engine.tripId,
      startedAt: this.engine.startedAtMs,
      endedAt: this.engine.endedAtMs,
      dayKey: this.engine.tripDayKey,
      pointCount: this.engine.pointCount,
    };
  }

  private notify(): void {
    this.snapshot = this.buildSnapshot(this.snapshot.revision + 1);
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}

export interface UseTripRecorderOptions {
  store: LiveTelemetryStore;
  isEcuLive: boolean;
}

export function useTripRecorder({
  store,
  isEcuLive,
}: UseTripRecorderOptions): TripRecorderController {
  const controllerRef = useRef<TripRecorderController | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = new TripRecorderController();
  }
  const controller = controllerRef.current;
  const isEcuLiveRef = useRef(isEcuLive);
  isEcuLiveRef.current = isEcuLive;
  const storeRef = useRef(store);
  storeRef.current = store;
  const latestTelemetryRef = useRef<TelemetryData | null>(store.getSnapshot());

  useEffect(() => {
    const activeStore = storeRef.current;
    latestTelemetryRef.current = activeStore.getSnapshot();
    const unsubscribe = activeStore.subscribe((next) => {
      latestTelemetryRef.current = next;
    });

    void controller.hydrate();

    const intervalId = window.setInterval(() => {
      controller.tick({
        nowMs: Date.now(),
        telemetry: latestTelemetryRef.current,
        isEcuLive: isEcuLiveRef.current,
      });
    }, TRIP_SAMPLE_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void controller.persistNow();
      }
    };
    const onPageHide = () => {
      void controller.persistNow();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      window.clearInterval(intervalId);
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      void controller.persistNow();
    };
  }, [controller]);

  return controller;
}
