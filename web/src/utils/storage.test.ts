import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import type { EngineHoursState } from '../types/dashboard';
import { DEFAULT_ENGINE_HOURS, DEFAULT_SETTINGS } from './telemetry';
import {
  loadSettings,
  resolveEngineHoursWithBackup,
  serializeHoursBackupEnvelope,
} from './storage';

const SAMPLE_HOURS: EngineHoursState = {
  ...DEFAULT_ENGINE_HOURS,
  currentHours: 142.5,
  limitHours: 250,
  intervalStartDate: '10.10.26',
  intervalDistanceKm: 4120,
  intervalColdHours: 12.4,
  intervalIdleHours: 38.2,
  intervalRunningHours: 142.5,
};

test('resolveEngineHoursWithBackup restores backup when localStorage is empty or corrupted', () => {
  const backupJson = serializeHoursBackupEnvelope(SAMPLE_HOURS, 1_700_000_000_000);

  const fromEmpty = resolveEngineHoursWithBackup(null, backupJson);
  assert.equal(fromEmpty.restoredFromBackup, true);
  assert.equal(fromEmpty.state.currentHours, 142.5);
  assert.equal(fromEmpty.state.intervalDistanceKm, 4120);

  const fromCorrupt = resolveEngineHoursWithBackup('{bad-json', backupJson);
  assert.equal(fromCorrupt.restoredFromBackup, true);
  assert.equal(fromCorrupt.state.currentHours, 142.5);
});

test('resolveEngineHoursWithBackup restores backup only when backup.currentHours is strictly greater', () => {
  const olderLocal = JSON.stringify({ ...SAMPLE_HOURS, currentHours: 100.0 });
  const fresherLocal = JSON.stringify({ ...SAMPLE_HOURS, currentHours: 168.4 });
  const equalLocal = JSON.stringify({ ...SAMPLE_HOURS, currentHours: 142.5 });
  const backupJson = serializeHoursBackupEnvelope(SAMPLE_HOURS, 1_700_000_000_000);

  const restored = resolveEngineHoursWithBackup(olderLocal, backupJson);
  assert.equal(restored.restoredFromBackup, true);
  assert.equal(restored.state.currentHours, 142.5);

  const keepFresher = resolveEngineHoursWithBackup(fresherLocal, backupJson);
  assert.equal(keepFresher.restoredFromBackup, false);
  assert.equal(keepFresher.state.currentHours, 168.4);

  const keepEqual = resolveEngineHoursWithBackup(equalLocal, backupJson);
  assert.equal(keepEqual.restoredFromBackup, false);
  assert.equal(keepEqual.state.currentHours, 142.5);
});

test('resolveEngineHoursWithBackup falls back to defaults when both local and backup are invalid', () => {
  const res = resolveEngineHoursWithBackup(null, '{not-valid');
  assert.equal(res.restoredFromBackup, false);
  assert.equal(res.state.currentHours, DEFAULT_ENGINE_HOURS.currentHours);
});

test('loadSettings keeps a saved floatingPillFuelAlertSound boolean and sanitizes invalid values to default', () => {
  const readSettings = (raw: string) => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => (key === 'santafe_obd_settings_v1' ? raw : null),
      },
    });
    try {
      return loadSettings([]);
    } finally {
      vi.unstubAllGlobals();
    }
  };

  assert.equal(DEFAULT_SETTINGS.floatingPillFuelAlertSound, true);
  assert.equal(
    readSettings(JSON.stringify({ floatingPillFuelAlertSound: false }))
      .floatingPillFuelAlertSound,
    false,
  );
  assert.equal(
    readSettings(JSON.stringify({ floatingPillFuelAlertSound: true }))
      .floatingPillFuelAlertSound,
    true,
  );
  assert.equal(
    readSettings(JSON.stringify({ floatingPillFuelAlertSound: 'off' }))
      .floatingPillFuelAlertSound,
    DEFAULT_SETTINGS.floatingPillFuelAlertSound,
  );
  assert.equal(
    readSettings('{broken').floatingPillFuelAlertSound,
    DEFAULT_SETTINGS.floatingPillFuelAlertSound,
  );
});
