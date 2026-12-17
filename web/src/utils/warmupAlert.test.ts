import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  COLD_START_MAX_TEMP_C,
  ENGINE_OFF_RESET_MS,
  HOLD_MS,
  WARMUP_BANNER_DURATION_MS,
  WARMUP_TARGET_OPTIONS,
  createWarmupAutomaton,
  isWarmupColdStart,
} from './warmupAlert';

function frame(
  automaton: ReturnType<typeof createWarmupAutomaton>,
  nowMs: number,
  coolantTempC: number,
  overrides: Partial<{
    isEcuLive: boolean;
    rpm: number;
    targetTempC: number;
    enabled: boolean;
  }> = {},
) {
  return automaton.tick({
    nowMs,
    isEcuLive: overrides.isEcuLive ?? true,
    rpm: overrides.rpm ?? 900,
    coolantTempC,
    targetTempC: overrides.targetTempC ?? 50,
    enabled: overrides.enabled ?? true,
  });
}

test('warmup constants match the contract', () => {
  assert.equal(COLD_START_MAX_TEMP_C, 25);
  assert.equal(HOLD_MS, 2000);
  assert.equal(ENGINE_OFF_RESET_MS, 30_000);
  assert.equal(WARMUP_BANNER_DURATION_MS, 6000);
  assert.deepEqual([...WARMUP_TARGET_OPTIONS], [40, 50, 60]);
  assert.equal(isWarmupColdStart(25, 40), true);
  assert.equal(isWarmupColdStart(25.1, 50), false);
  assert.equal(isWarmupColdStart(10, 60), true);
  assert.equal(isWarmupColdStart(46, 60), false);
});

test('cold start -18° -> 50° arms and notifies strictly once', () => {
  const a = createWarmupAutomaton();
  let t = 0;
  // Cold idle frames for > 2 s arm the automaton.
  assert.equal(frame(a, t, -18).state, 'idle');
  t += 500;
  assert.equal(frame(a, t, -18).state, 'idle');
  t += HOLD_MS;
  const armed = frame(a, t, -18);
  assert.equal(armed.state, 'armed');
  assert.equal(armed.shouldNotify, false);

  // Warming up below target keeps it armed without firing.
  t += 5000;
  assert.equal(frame(a, t, 41).state, 'armed');
  assert.equal(frame(a, t + 500, 49.4).state, 'armed');

  // Must hold >= target for 2 s before notifying.
  t += 1500;
  const firstAtTarget = frame(a, t, 49.6);
  assert.equal(firstAtTarget.shouldNotify, false);
  t += 500;
  frame(a, t, 50.2);
  const early = frame(a, t + HOLD_MS - 1, 50.2);
  assert.equal(early.shouldNotify, false);
  const fired = frame(a, t + HOLD_MS, 50.4);
  assert.equal(fired.state, 'notified');
  assert.equal(fired.shouldNotify, true);
  assert.equal(fired.tempC, 50);

  // Never fires again while the engine keeps running.
  let after = t + HOLD_MS;
  for (let i = 0; i < 20; i += 1) {
    after += 1000;
    const res = frame(a, after, 60 + i);
    assert.equal(res.state, 'notified');
    assert.equal(res.shouldNotify, false);
  }
});

test('hot start 68° never fires this trip', () => {
  const a = createWarmupAutomaton();
  let t = 0;
  for (let i = 0; i < 10; i += 1) {
    const res = frame(a, t, 68);
    assert.equal(res.shouldNotify, false);
    t += 500;
  }
  assert.equal(a.getState(), 'disarmed_warm');
  for (let i = 0; i < 20; i += 1) {
    assert.equal(frame(a, t, 70).shouldNotify, false);
    t += 1000;
  }
  assert.equal(a.getState(), 'disarmed_warm');
});

test('one-frame 0° glitch does not arm a warm engine', () => {
  const a = createWarmupAutomaton();
  let t = 0;
  frame(a, t, 68);
  t += HOLD_MS;
  frame(a, t, 68);
  assert.equal(a.getState(), 'disarmed_warm');

  // Single bad frame with 0° must not re-arm.
  t += 1000;
  assert.equal(frame(a, t, 0).state, 'disarmed_warm');
  t += 16;
  const next = frame(a, t, 68);
  assert.equal(next.state, 'disarmed_warm');
  assert.equal(next.shouldNotify, false);
});

test('one-frame 0° glitch while idle does not arm', () => {
  const a = createWarmupAutomaton();
  let t = 0;
  // Cold engine warms up steadily; idle classification starts warm.
  frame(a, t, 30);
  t += 500;
  const glitch = frame(a, t, 0);
  assert.equal(glitch.state, 'idle');
  t += 16;
  frame(a, t, 30);
  t += HOLD_MS - 1;
  assert.equal(frame(a, t, 30).state, 'idle');
  t += 16;
  assert.equal(frame(a, t, 30).state, 'disarmed_warm');
});

test('engine off 30 s + cooling down arms again on next cold start', () => {
  const a = createWarmupAutomaton();
  let t = 0;
  // Previous trip already notified.
  frame(a, t, -15);
  t += HOLD_MS;
  assert.equal(frame(a, t, -15).state, 'armed');
  t += 1000;
  frame(a, t, 50);
  t += HOLD_MS;
  assert.equal(frame(a, t, 50).shouldNotify, true);
  assert.equal(a.getState(), 'notified');

  // Engine off (rpm 0) for less than 30 s keeps state.
  t += 1000;
  assert.equal(frame(a, t, 49, { rpm: 0 }).state, 'notified');
  t += ENGINE_OFF_RESET_MS - 1500;
  assert.equal(frame(a, t, 20, { rpm: 0 }).state, 'notified');

  // Crossing 30 s of engine-off resets to idle.
  t += 2000;
  const offReset = frame(a, t, 20, { rpm: 0 });
  assert.equal(offReset.state, 'idle');

  // Next cold start (coolant cooled back down) arms again.
  t += 1000;
  frame(a, t, 5);
  t += HOLD_MS;
  assert.equal(frame(a, t, 5).state, 'armed');
  t += 1000;
  frame(a, t, 50);
  t += HOLD_MS;
  const fired = frame(a, t, 51);
  assert.equal(fired.shouldNotify, true);
  assert.equal(fired.tempC, 51);
});

test('offline ECU or invalid coolant counts as engine off', () => {
  const a = createWarmupAutomaton();
  frame(a, 0, -10);
  let t = HOLD_MS;
  assert.equal(frame(a, t, -10).state, 'armed');
  t += 1000;
  assert.equal(frame(a, t, 50, { isEcuLive: false }).state, 'armed');
  t += 1000;
  assert.equal(frame(a, t, Number.NaN).state, 'armed');
  t += ENGINE_OFF_RESET_MS;
  assert.equal(frame(a, t, 50, { isEcuLive: false }).state, 'idle');
});

test('disabled automaton never notifies and clears state', () => {
  const a = createWarmupAutomaton();
  frame(a, 0, -18);
  let t = HOLD_MS;
  assert.equal(frame(a, t, -18).state, 'armed');
  t += 1000;
  const disabled = frame(a, t, 60, { enabled: false });
  assert.equal(disabled.shouldNotify, false);
  assert.equal(disabled.state, 'idle');
  assert.equal(a.getState(), 'idle');
});

test('rising above target resets the 2 s hold', () => {
  const a = createWarmupAutomaton();
  frame(a, 0, -10);
  const t0 = HOLD_MS;
  assert.equal(frame(a, t0, -10).state, 'armed');
  frame(a, t0 + 1000, 50);
  // Drops below target before 2 s: hold must restart.
  assert.equal(frame(a, t0 + 1900, 49).shouldNotify, false);
  assert.equal(frame(a, t0 + 2000, 50).shouldNotify, false);
  assert.equal(frame(a, t0 + 3900, 50).shouldNotify, false);
  const fired = frame(a, t0 + 4000, 50.6);
  assert.equal(fired.shouldNotify, true);
  assert.equal(fired.tempC, 51);
});
