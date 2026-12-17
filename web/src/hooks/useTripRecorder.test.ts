import { describe, expect, it } from 'vitest';
import type { TelemetryData } from '../types/dashboard';
import {
  TRIP_ENGINE_START_HOLD_MS,
  TRIP_MAX_POINTS,
  TRIP_PAUSE_CONTINUE_MS,
  TRIP_TAIL_DURATION_MS,
  TripRecorderEngine,
  buildTripPoint,
  localTripDayKey,
} from './useTripRecorder';

function makeTelemetry(overrides: Partial<TelemetryData> = {}): TelemetryData {
  return {
    speedKmh: 42,
    rpm: 1800,
    gear: 3,
    selector: 'D',
    coolantTempC: 88,
    atfTempC: 72,
    oilTempC: 90,
    mapKpa: 55,
    engineLoadPct: 35,
    stftPct: null,
    ltftPct: null,
    fuelSystemStatus: null,
    intakeAirTempC: null,
    ecoActive: false,
    tccSlipRpm: 40,
    tccLocked: true,
    ecuVoltage: 14.1,
    obdVoltage: 13.9,
    minCrankVoltage: 12.4,
    tripMinutes: 5,
    tripDistanceKm: 2.1,
    avgSpeedKmh: 38,
    idleSharePct: 10,
    coldEngineHours: 0.3,
    availableFields: {
      speed: true,
      rpm: true,
      coolantTempC: true,
      atfTempC: true,
      selector: true,
    },
    ...overrides,
  };
}

function tickingRpm(rpm = 1800): TelemetryData {
  return makeTelemetry({ rpm, speedKmh: 30, gear: 2 });
}

function stoppedEngine(): TelemetryData {
  return makeTelemetry({ rpm: 0, speedKmh: 0, selector: 'P', gear: 0 });
}

function startTrip(
  engine: TripRecorderEngine,
  baseMs: number,
  telemetry: TelemetryData = tickingRpm(),
): number {
  let now = baseMs;
  engine.tick({ nowMs: now, telemetry, isEcuLive: true });
  for (let i = 0; i < 3; i += 1) {
    now += 1000;
    engine.tick({ nowMs: now, telemetry, isEcuLive: true });
  }
  return now;
}

describe('TripRecorderEngine lifecycle', () => {
  it('starts recording only after rpm > 300 is held for >= 3 s on a live link', () => {
    const engine = new TripRecorderEngine();
    const base = new Date(2026, 5, 10, 12, 0, 0).getTime();

    expect(
      engine.tick({ nowMs: base, telemetry: tickingRpm(), isEcuLive: false }),
    ).toEqual({ changed: false, startedNewTrip: false, finishedNow: false });

    const first = engine.tick({
      nowMs: base + 1000,
      telemetry: tickingRpm(),
      isEcuLive: true,
    });
    expect(first.startedNewTrip).toBe(false);
    expect(engine.status).toBe('idle');

    const beforeHold = engine.tick({
      nowMs: base + 1000 + TRIP_ENGINE_START_HOLD_MS - 1,
      telemetry: tickingRpm(),
      isEcuLive: true,
    });
    expect(beforeHold.startedNewTrip).toBe(false);
    expect(engine.pointCount).toBe(0);

    const startedAt = base + 1000 + TRIP_ENGINE_START_HOLD_MS;
    const started = engine.tick({
      nowMs: startedAt,
      telemetry: tickingRpm(),
      isEcuLive: true,
    });
    expect(started).toEqual({
      changed: true,
      startedNewTrip: true,
      finishedNow: false,
    });
    expect(engine.status).toBe('recording');
    expect(engine.startedAtMs).toBe(startedAt);
    expect(engine.pointCount).toBe(1);
    expect(engine.tripPoints[0]?.rpm).toBe(1800);
  });

  it('drops the start hold when rpm falls back to idle before 3 s', () => {
    const engine = new TripRecorderEngine();
    const base = new Date(2026, 5, 10, 12, 5, 0).getTime();
    engine.tick({ nowMs: base, telemetry: tickingRpm(), isEcuLive: true });
    engine.tick({
      nowMs: base + 2000,
      telemetry: stoppedEngine(),
      isEcuLive: true,
    });
    const restarted = engine.tick({
      nowMs: base + 3000,
      telemetry: tickingRpm(),
      isEcuLive: true,
    });
    expect(restarted.startedNewTrip).toBe(false);
    expect(engine.status).toBe('idle');
  });

  it('samples at 1 Hz and enforces the ring buffer limit', () => {
    const engine = new TripRecorderEngine({ maxPoints: 5 });
    const base = new Date(2026, 5, 10, 12, 10, 0).getTime();
    let now = startTrip(engine, base);
    const startedId = engine.tripId;
    expect(engine.pointCount).toBe(1);

    for (let i = 0; i < 7; i += 1) {
      now += 1000;
      engine.tick({ nowMs: now, telemetry: tickingRpm(), isEcuLive: true });
    }

    expect(engine.pointCount).toBe(5);
    expect(engine.tripPoints.map((p) => p.ts)).toEqual([
      now - 4000,
      now - 3000,
      now - 2000,
      now - 1000,
      now,
    ]);
    expect(engine.tripId).toBe(startedId);
    expect(TRIP_MAX_POINTS).toBe(14_400);
  });

  it('appends a 10 s tail after engine stop while the link is alive, then finishes', () => {
    const engine = new TripRecorderEngine();
    const base = new Date(2026, 5, 10, 12, 20, 0).getTime();
    let now = startTrip(engine, base);

    now += 1000;
    const tailStart = engine.tick({
      nowMs: now,
      telemetry: stoppedEngine(),
      isEcuLive: true,
    });
    expect(tailStart.finishedNow).toBe(false);
    expect(engine.status).toBe('recording');

    for (let i = 1; i <= 9; i += 1) {
      const outcome = engine.tick({
        nowMs: now + i * 1000,
        telemetry: stoppedEngine(),
        isEcuLive: true,
      });
      expect(outcome.finishedNow).toBe(false);
      expect(engine.status).toBe('recording');
    }

    const finishAt = now + TRIP_TAIL_DURATION_MS;
    const finished = engine.tick({
      nowMs: finishAt,
      telemetry: stoppedEngine(),
      isEcuLive: true,
    });
    expect(finished).toEqual({
      changed: true,
      startedNewTrip: false,
      finishedNow: true,
    });
    expect(engine.status).toBe('finished');
    expect(engine.endedAtMs).toBe(finishAt);
    expect(engine.tripPoints[engine.tripPoints.length - 1]?.ts).toBe(finishAt);
  });

  it('finishes immediately on link loss without a tail', () => {
    const engine = new TripRecorderEngine();
    const base = new Date(2026, 5, 10, 12, 30, 0).getTime();
    let now = startTrip(engine, base);
    now += 1000;
    engine.tick({ nowMs: now, telemetry: tickingRpm(), isEcuLive: true });
    const countBeforeLoss = engine.pointCount;

    const outcome = engine.tick({
      nowMs: now + 1000,
      telemetry: tickingRpm(),
      isEcuLive: false,
    });
    expect(outcome).toEqual({
      changed: true,
      startedNewTrip: false,
      finishedNow: true,
    });
    expect(engine.status).toBe('finished');
    expect(engine.pointCount).toBe(countBeforeLoss);
    expect(engine.endedAtMs).toBe(now);
  });

  it('continues the previous trip when the pause is <= 10 min on the same day', () => {
    const engine = new TripRecorderEngine();
    const base = new Date(2026, 5, 10, 13, 0, 0).getTime();
    let now = startTrip(engine, base);
    const originalId = engine.tripId;
    const originalStart = engine.startedAtMs;

    now += 1000;
    engine.tick({ nowMs: now, telemetry: stoppedEngine(), isEcuLive: true });
    now += TRIP_TAIL_DURATION_MS;
    engine.tick({ nowMs: now, telemetry: stoppedEngine(), isEcuLive: true });
    expect(engine.status).toBe('finished');
    const pointsAfterFirst = engine.pointCount;

    const resumeStart =
      now + TRIP_PAUSE_CONTINUE_MS - TRIP_ENGINE_START_HOLD_MS;
    engine.tick({
      nowMs: resumeStart,
      telemetry: tickingRpm(),
      isEcuLive: true,
    });
    for (let i = 0; i < 2; i += 1) {
      engine.tick({
        nowMs: resumeStart + (i + 1) * 1000,
        telemetry: tickingRpm(),
        isEcuLive: true,
      });
    }
    expect(engine.status).toBe('finished');
    const resumed = engine.tick({
      nowMs: resumeStart + TRIP_ENGINE_START_HOLD_MS,
      telemetry: tickingRpm(),
      isEcuLive: true,
    });
    expect(resumed.startedNewTrip).toBe(false);
    expect(engine.status).toBe('recording');
    expect(engine.tripId).toBe(originalId);
    expect(engine.startedAtMs).toBe(originalStart);
    expect(engine.endedAtMs).toBeNull();
    expect(engine.pointCount).toBe(pointsAfterFirst + 1);
  });

  it('overwrites the previous trip after a pause longer than 10 min', () => {
    const engine = new TripRecorderEngine();
    const base = new Date(2026, 5, 10, 13, 30, 0).getTime();
    let now = startTrip(engine, base);
    const originalId = engine.tripId;

    now += 1000;
    engine.tick({ nowMs: now, telemetry: stoppedEngine(), isEcuLive: true });
    now += TRIP_TAIL_DURATION_MS;
    engine.tick({ nowMs: now, telemetry: stoppedEngine(), isEcuLive: true });
    expect(engine.status).toBe('finished');

    const restartBase = now + TRIP_PAUSE_CONTINUE_MS + 1000;
    engine.tick({
      nowMs: restartBase,
      telemetry: tickingRpm(),
      isEcuLive: true,
    });
    let started = engine.tick({
      nowMs: restartBase + 1000,
      telemetry: tickingRpm(),
      isEcuLive: true,
    });
    started = engine.tick({
      nowMs: restartBase + 2000,
      telemetry: tickingRpm(),
      isEcuLive: true,
    });
    started = engine.tick({
      nowMs: restartBase + TRIP_ENGINE_START_HOLD_MS,
      telemetry: tickingRpm(),
      isEcuLive: true,
    });
    expect(started.startedNewTrip).toBe(true);
    expect(engine.tripId).not.toBe(originalId);
    expect(engine.startedAtMs).toBe(
      restartBase + TRIP_ENGINE_START_HOLD_MS,
    );
    expect(engine.pointCount).toBe(1);
  });

  it('starts a clean trip on a new calendar day even within 10 min', () => {
    const engine = new TripRecorderEngine();
    const day1 = new Date(2026, 5, 10, 23, 58, 0).getTime();
    let now = startTrip(engine, day1);
    const originalId = engine.tripId;

    now += 1000;
    engine.tick({ nowMs: now, telemetry: stoppedEngine(), isEcuLive: true });
    now += TRIP_TAIL_DURATION_MS;
    engine.tick({ nowMs: now, telemetry: stoppedEngine(), isEcuLive: true });
    expect(engine.status).toBe('finished');

    const day2 = new Date(2026, 5, 11, 0, 1, 0).getTime();
    expect(day2 - now).toBeLessThan(TRIP_PAUSE_CONTINUE_MS);
    expect(localTripDayKey(day2)).not.toBe(localTripDayKey(now));

    engine.tick({ nowMs: day2, telemetry: tickingRpm(), isEcuLive: true });
    engine.tick({
      nowMs: day2 + 1000,
      telemetry: tickingRpm(),
      isEcuLive: true,
    });
    engine.tick({
      nowMs: day2 + 2000,
      telemetry: tickingRpm(),
      isEcuLive: true,
    });
    const started = engine.tick({
      nowMs: day2 + TRIP_ENGINE_START_HOLD_MS,
      telemetry: tickingRpm(),
      isEcuLive: true,
    });
    expect(started.startedNewTrip).toBe(true);
    expect(engine.tripId).not.toBe(originalId);
    expect(engine.pointCount).toBe(1);
  });

  it('restores a stored trip as finished and clear() wipes it', () => {
    const engine = new TripRecorderEngine();
    const stored = {
      version: 1 as const,
      id: 'stored-trip',
      dayKey: '2026-06-10',
      startedAt: 1000,
      endedAt: 3000,
      points: [
        buildTripPoint(tickingRpm(), 1000),
        buildTripPoint(tickingRpm(), 2000),
        buildTripPoint(tickingRpm(), 3000),
      ],
    };
    expect(engine.restore(stored, 5000)).toBe(true);
    expect(engine.status).toBe('finished');
    expect(engine.pointCount).toBe(3);
    expect(engine.tripId).toBe('stored-trip');
    expect(engine.endedAtMs).toBe(3000);

    expect(engine.clear()).toBe(true);
    expect(engine.status).toBe('idle');
    expect(engine.pointCount).toBe(0);
    expect(engine.tripId).toBeNull();
    expect(engine.toStoredTrip()).toBeNull();
  });
});

describe('buildTripPoint', () => {
  it('maps all six channels when telemetry fields are available', () => {
    const point = buildTripPoint(
      makeTelemetry({
        speedKmh: 64.5,
        rpm: 2150,
        ecuVoltage: 14.2,
        coolantTempC: 89,
        atfTempC: 74,
        selector: 'D',
        gear: 3.4,
      }),
      12345,
    );
    expect(point).toEqual({
      ts: 12345,
      speed: 64.5,
      rpm: 2150,
      voltage: 14.2,
      coolant: 89,
      atf: 74,
      gear: 3,
    });
  });

  it('returns null for unavailable sensors instead of fake zeros', () => {
    const point = buildTripPoint(
      makeTelemetry({
        speedKmh: 0,
        rpm: 0,
        coolantTempC: 0,
        atfTempC: 0,
        availableFields: {},
      }),
      500,
    );
    expect(point).toEqual({
      ts: 500,
      speed: null,
      rpm: null,
      voltage: 14.1,
      coolant: null,
      atf: null,
      gear: null,
    });
  });

  it('falls back to OBD voltage and maps selector states to gear numbers', () => {
    const fallback = buildTripPoint(
      makeTelemetry({ ecuVoltage: 0, obdVoltage: 12.7 }),
      10,
    );
    expect(fallback.voltage).toBe(12.7);

    const noVoltage = buildTripPoint(
      makeTelemetry({ ecuVoltage: 0, obdVoltage: 0 }),
      10,
    );
    expect(noVoltage.voltage).toBeNull();

    const parked = buildTripPoint(
      makeTelemetry({ selector: 'P', gear: 4 }),
      10,
    );
    expect(parked.gear).toBe(0);

    const reverse = buildTripPoint(
      makeTelemetry({ selector: 'R', gear: 0 }),
      10,
    );
    expect(reverse.gear).toBe(0);

    const manual = buildTripPoint(
      makeTelemetry({ selector: 'D', gear: 9 }),
      10,
    );
    expect(manual.gear).toBe(6);
  });

  it('returns an all-null point when telemetry is missing', () => {
    expect(buildTripPoint(null, 777)).toEqual({
      ts: 777,
      speed: null,
      rpm: null,
      voltage: null,
      coolant: null,
      atf: null,
      gear: null,
    });
  });
});
