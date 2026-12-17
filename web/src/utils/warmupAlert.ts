import type { WarmupTargetTempC } from '../types/dashboard';

export type WarmupPhase = 'idle' | 'armed' | 'notified' | 'disarmed_warm';

export const COLD_START_MAX_TEMP_C = 25;
export const HOLD_MS = 2000;
export const ENGINE_OFF_RESET_MS = 30_000;
export const WARMUP_BANNER_DURATION_MS = 6000;
export const WARMUP_ENGINE_RUNNING_RPM = 300;
export const WARMUP_TARGET_OPTIONS: readonly WarmupTargetTempC[] = [40, 50, 60];

export interface WarmupTickInput {
  nowMs: number;
  isEcuLive: boolean;
  rpm: number;
  coolantTempC: number;
  targetTempC: number;
  enabled: boolean;
}

export interface WarmupTickResult {
  state: WarmupPhase;
  shouldNotify: boolean;
  tempC: number | null;
}

export interface WarmupAutomaton {
  tick(input: WarmupTickInput): WarmupTickResult;
  reset(): void;
  getState(): WarmupPhase;
}

export function isWarmupColdStart(coolantTempC: number, targetTempC: number): boolean {
  return coolantTempC <= COLD_START_MAX_TEMP_C && coolantTempC <= targetTempC - 15;
}

export function createWarmupAutomaton(): WarmupAutomaton {
  let state: WarmupPhase = 'idle';
  let engineOffSince: number | null = null;
  let classification: 'cold' | 'warm' | null = null;
  let classificationSince: number | null = null;
  let targetSince: number | null = null;

  function clearHolds(): void {
    classification = null;
    classificationSince = null;
    targetSince = null;
  }

  function result(shouldNotify = false, tempC: number | null = null): WarmupTickResult {
    return { state, shouldNotify, tempC };
  }

  function tick(input: WarmupTickInput): WarmupTickResult {
    const { nowMs, isEcuLive, rpm, coolantTempC, targetTempC, enabled } = input;

    if (!enabled) {
      state = 'idle';
      engineOffSince = null;
      clearHolds();
      return result();
    }

    const engineRunning =
      isEcuLive &&
      Number.isFinite(coolantTempC) &&
      Number.isFinite(rpm) &&
      rpm > WARMUP_ENGINE_RUNNING_RPM;

    if (!engineRunning) {
      clearHolds();
      if (engineOffSince === null) {
        engineOffSince = nowMs;
      } else if (nowMs - engineOffSince >= ENGINE_OFF_RESET_MS) {
        state = 'idle';
      }
      return result();
    }

    engineOffSince = null;

    if (state === 'idle') {
      const cold = isWarmupColdStart(coolantTempC, targetTempC);
      const kind: 'cold' | 'warm' = cold ? 'cold' : 'warm';
      if (classification !== kind || classificationSince === null) {
        classification = kind;
        classificationSince = nowMs;
        return result();
      }
      if (nowMs - classificationSince >= HOLD_MS) {
        state = cold ? 'armed' : 'disarmed_warm';
        clearHolds();
      }
      return result();
    }

    if (state === 'armed') {
      if (coolantTempC >= targetTempC) {
        if (targetSince === null) {
          targetSince = nowMs;
          return result();
        }
        if (nowMs - targetSince >= HOLD_MS) {
          const rounded = Math.round(coolantTempC);
          state = 'notified';
          clearHolds();
          return result(true, rounded);
        }
      } else {
        targetSince = null;
      }
      return result();
    }

    if (state === 'notified' || state === 'disarmed_warm') {
      return result();
    }

    return result();
  }

  return {
    tick,
    reset() {
      state = 'idle';
      engineOffSince = null;
      clearHolds();
    },
    getState() {
      return state;
    },
  };
}
