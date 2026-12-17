import { test } from 'vitest';
import assert from 'node:assert/strict';
import { resolvePillTemps } from './floatingPillBridge';
import { loadSettings } from './storage';
import {
  DEFAULT_SETTINGS,
  EMPTY_ECU_TELEMETRY,
  isValidFloatingPillContentMode,
} from './telemetry';

test('floating pill content mode defaults keep hours mode and long-press cycling on', () => {
  assert.equal(DEFAULT_SETTINGS.floatingPillContentMode, 'hours');
  assert.equal(DEFAULT_SETTINGS.floatingPillLongPressCycle, true);
});

test('isValidFloatingPillContentMode accepts only hours, temps and mix', () => {
  assert.equal(isValidFloatingPillContentMode('hours'), true);
  assert.equal(isValidFloatingPillContentMode('temps'), true);
  assert.equal(isValidFloatingPillContentMode('mix'), true);
  assert.equal(isValidFloatingPillContentMode('engine-hours'), false);
  assert.equal(isValidFloatingPillContentMode(''), false);
  assert.equal(isValidFloatingPillContentMode(null), false);
  assert.equal(isValidFloatingPillContentMode(42), false);
});

test('resolvePillTemps returns null temps (never 0°) when ECU is not live', () => {
  const offline = resolvePillTemps(false, 91.4, 86.2);
  assert.equal(offline.coolantTempC, null);
  assert.equal(offline.atfTempC, null);

  const emptyDefaults = resolvePillTemps(
    false,
    EMPTY_ECU_TELEMETRY.coolantTempC,
    EMPTY_ECU_TELEMETRY.atfTempC,
  );
  assert.equal(emptyDefaults.coolantTempC, null);
  assert.equal(emptyDefaults.atfTempC, null);
});

test('resolvePillTemps rounds live values to whole degrees and keeps winter minus', () => {
  const live = resolvePillTemps(true, 91.4, 86.6);
  assert.equal(live.coolantTempC, 91);
  assert.equal(live.atfTempC, 87);

  const winter = resolvePillTemps(true, -18.2, -7.6);
  assert.equal(winter.coolantTempC, -18);
  assert.equal(winter.atfTempC, -8);
});

test('resolvePillTemps reports null for non-finite live values only for the bad channel', () => {
  const partial = resolvePillTemps(true, Number.NaN, 86);
  assert.equal(partial.coolantTempC, null);
  assert.equal(partial.atfTempC, 86);

  const infinite = resolvePillTemps(true, 91, Number.POSITIVE_INFINITY);
  assert.equal(infinite.coolantTempC, 91);
  assert.equal(infinite.atfTempC, null);
});

test('loadSettings migrates old saved settings to safe content-mode defaults', () => {
  const store = new Map<string, string>();
  store.set(
    'santafe_obd_settings_v1',
    JSON.stringify({
      floatingPillEnabled: true,
      floatingPillTheme: 'glass',
      floatingPillVisibility: 'always',
    }),
  );
  const previousWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    },
  };
  try {
    const loaded = loadSettings([]);
    assert.equal(loaded.floatingPillEnabled, true);
    assert.equal(loaded.floatingPillTheme, 'glass');
    assert.equal(loaded.floatingPillContentMode, 'hours');
    assert.equal(loaded.floatingPillLongPressCycle, true);

    store.set(
      'santafe_obd_settings_v1',
      JSON.stringify({
        floatingPillContentMode: 'engine-hours',
        floatingPillLongPressCycle: 'yes',
      }),
    );
    const invalid = loadSettings([]);
    assert.equal(invalid.floatingPillContentMode, 'hours');
    assert.equal(invalid.floatingPillLongPressCycle, true);

    store.set(
      'santafe_obd_settings_v1',
      JSON.stringify({
        floatingPillContentMode: 'mix',
        floatingPillLongPressCycle: false,
      }),
    );
    const valid = loadSettings([]);
    assert.equal(valid.floatingPillContentMode, 'mix');
    assert.equal(valid.floatingPillLongPressCycle, false);
  } finally {
    if (previousWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = previousWindow;
    }
  }
});
