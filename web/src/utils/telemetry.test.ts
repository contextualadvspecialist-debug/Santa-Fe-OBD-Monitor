import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  DEFAULT_ENGINE_HOURS,
  DEFAULT_SETTINGS,
  EMPTY_ECU_TELEMETRY,
  HEAD_UNIT_HEIGHT,
  HEAD_UNIT_WIDTH,
  ICON_STYLE_OPTIONS,
  OIL_LIMIT_MAX_HOURS,
  OIL_LIMIT_MIN_HOURS,
  RPM_SEGMENTS_COUNT,
  TEMP_STYLE_OPTIONS,
  TELEMETRY_FONT_OPTIONS,
  buildTabAlertMap,
  computeHeadUnitScale,
  computeSystemAlerts,
  createDefaultEngineHours,
  formatDateDDMMYY,
  formatSignedDelta,
  formatTripDuration,
  getAtfStatus,
  getCoolantStatus,
  getGearModeTone,
  getOilResourceStats,
  getOilStatus,
  getRpmSegments,
  getRpmStatus,
  getSpeedPercent,
  getSpeedZoneAt,
  getThermalPercent,
  getThermalScaleSpec,
  getThermalZoneAt,
  getVoltageDelta,
  getVoltageStatus,
  isValidOilLimitHours,
  resolveThemeMode,
  toAlertLevel,
} from './telemetry';

test('coolant status classifies warmup, normal, warning, and critical thresholds', () => {
  assert.equal(getCoolantStatus(59).level, 'cold');
  assert.equal(getCoolantStatus(59).label, 'Прогрев');
  assert.equal(getCoolantStatus(96).level, 'normal');
  assert.equal(getCoolantStatus(104, 103).level, 'warning');
  assert.equal(getCoolantStatus(109, 103).level, 'critical');
});

test('ATF and oil status classifications match Santa Fe III operating ranges', () => {
  assert.equal(getAtfStatus(35).level, 'cold');
  assert.equal(getAtfStatus(53).level, 'normal');
  assert.equal(getAtfStatus(98, 96).level, 'warning');
  assert.equal(getAtfStatus(106, 96).level, 'critical');

  assert.equal(getOilStatus(42.0).level, 'cold');
  assert.equal(getOilStatus(84.8).level, 'normal');
  assert.equal(getOilStatus(114).level, 'warning');
  assert.equal(getOilStatus(121).level, 'critical');
});

test('voltage delta and AMS status calculations are exact (running and engine-off)', () => {
  assert.equal(getVoltageDelta(14.28, 14.0), 0.28);
  assert.equal(formatSignedDelta(0.28), '+0.28');
  assert.equal(formatSignedDelta(-0.15), '-0.15');
  assert.equal(getVoltageStatus(14.28).level, 'normal');
  assert.equal(getVoltageStatus(12.1).level, 'critical');

  // Engine running (rpm > 0): AMS smart alternator corridor
  assert.equal(getVoltageStatus(14.2, 12.2, 850).level, 'normal');
  assert.equal(getVoltageStatus(14.2, 12.2, 850).label, 'Норма · AMS');
  assert.equal(getVoltageStatus(12.35, 12.2, 850).level, 'warning');
  assert.equal(getVoltageStatus(12.1, 12.2, 850).level, 'critical');

  // Ignition ON, engine stopped (rpm === 0): 12.0–12.9 V is calm resting state
  assert.equal(getVoltageStatus(12.35, 12.2, 0).level, 'normal');
  assert.equal(getVoltageStatus(12.35, 12.2, 0).label, 'Зажигание · АКБ');
  assert.equal(getVoltageStatus(12.0, 12.2, 0).level, 'normal');
  assert.equal(getVoltageStatus(12.9, 12.2, 0).level, 'normal');
  assert.equal(getVoltageStatus(11.85, 12.2, 0).level, 'warning');
  assert.equal(getVoltageStatus(11.4, 12.2, 0).level, 'critical');
  assert.equal(getVoltageStatus(15.1, 12.2, 0).level, 'critical');
  assert.equal(getVoltageStatus(Number.NaN, 12.2, 0).label, 'Нет данных');
});

test('RPM bar produces 32 segments (0-8000 RPM) with accurate active counts and ~6600 RPM redline zone', () => {
  const segs = getRpmSegments(2915);
  assert.equal(segs.length, RPM_SEGMENTS_COUNT);
  assert.equal(RPM_SEGMENTS_COUNT, 32);
  const activeCount = segs.filter((s) => s.active).length;
  assert.equal(activeCount, 12); // round(2915 / 8000 * 32) = 12
  assert.equal(segs[0].zone, 'normal');
  assert.equal(segs[23].zone, 'normal'); // 6000 RPM upper bound of normal
  assert.equal(segs[24].zone, 'warning'); // 6250 RPM amber pre-redline
  assert.equal(segs[25].zone, 'warning'); // 6500 RPM amber pre-redline
  assert.equal(segs[26].zone, 'critical'); // 6750 RPM redline (~6600+)
  assert.equal(segs[31].zone, 'critical'); // 8000 RPM
});

test('engine hours resource math and default oil interval state work cleanly', () => {
  const stats = getOilResourceStats(5.8, 250);
  assert.equal(stats.remainingHours, 244.2);
  assert.equal(stats.status.level, 'normal');

  const overdue = getOilResourceStats(252, 250);
  assert.equal(overdue.remainingHours, 0);
  assert.equal(overdue.status.level, 'critical');

  assert.equal(DEFAULT_ENGINE_HOURS.currentHours, 0);
  assert.equal(DEFAULT_ENGINE_HOURS.limitHours, 250);
  assert.match(DEFAULT_ENGINE_HOURS.intervalStartDate, /^\d{2}\.\d{2}\.\d{2}$/);
  assert.equal(
    createDefaultEngineHours(new Date(2026, 11, 13)).intervalStartDate,
    formatDateDDMMYY(new Date(2026, 11, 13)),
  );
});

test('isValidOilLimitHours accepts only integers within 50..500', () => {
  assert.equal(isValidOilLimitHours(OIL_LIMIT_MIN_HOURS), true);
  assert.equal(isValidOilLimitHours(OIL_LIMIT_MAX_HOURS), true);
  assert.equal(isValidOilLimitHours(333), true);

  assert.equal(isValidOilLimitHours(49), false);
  assert.equal(isValidOilLimitHours(501), false);
  assert.equal(isValidOilLimitHours(250.5), false);
  assert.equal(isValidOilLimitHours(Number.NaN), false);
  assert.equal(isValidOilLimitHours('250'), false);
  assert.equal(isValidOilLimitHours(null), false);
});

test('trip duration formatter and neutral ECU standby telemetry hold clean zeroed state', () => {
  assert.equal(formatTripDuration(123), '2ч 03м');
  assert.equal(formatTripDuration(5), '0ч 05м');

  assert.equal(EMPTY_ECU_TELEMETRY.rpm, 0);
  assert.equal(EMPTY_ECU_TELEMETRY.speedKmh, 0);
  assert.equal(EMPTY_ECU_TELEMETRY.selector, 'P');
  assert.equal(EMPTY_ECU_TELEMETRY.gear, 0);
  assert.equal(EMPTY_ECU_TELEMETRY.ecuVoltage, 0);
  assert.equal(getRpmStatus(0).label, 'Остановлен');
  assert.equal(getRpmSegments(0).filter((s) => s.active).length, 0);
});

test('9-inch 1280x720 head-unit scale stays 1:1 on 1440x900 and scales down proportionally on smaller screens', () => {
  assert.equal(HEAD_UNIT_WIDTH, 1280);
  assert.equal(HEAD_UNIT_HEIGHT, 720);
  assert.equal(computeHeadUnitScale(1440, 900), 1);
  assert.equal(computeHeadUnitScale(1280, 720), Number(((720 - 64) / 720).toFixed(4)));
  assert.ok(computeHeadUnitScale(1024, 768) < 1);
});

test('theme mode resolution and alert level helpers work for night, day, and auto modes', () => {
  assert.equal(resolveThemeMode('dark', false), 'dark');
  assert.equal(resolveThemeMode('light', true), 'light');
  assert.equal(resolveThemeMode('auto', true), 'dark');
  assert.equal(resolveThemeMode('auto', false), 'light');

  assert.equal(toAlertLevel('cold'), undefined);
  assert.equal(toAlertLevel('normal'), undefined);
  assert.equal(toAlertLevel('warning'), 'warning');
  assert.equal(toAlertLevel('critical'), 'critical');
});

test('telemetry font presets include Helios, TT Fors, TT Commons Pro and DS-Digital', () => {
  assert.equal(DEFAULT_SETTINGS.telemetryFont, 'helios');
  assert.deepEqual(
    TELEMETRY_FONT_OPTIONS.map((f) => ({ id: f.id, weight: f.weight })),
    [
      { id: 'helios', weight: 700 },
      { id: 'tt-fors', weight: 700 },
      { id: 'tt-commons', weight: 600 },
      { id: 'ds-digital', weight: 700 },
    ],
  );
  const dsDigital = TELEMETRY_FONT_OPTIONS.find((f) => f.id === 'ds-digital');
  assert.equal(dsDigital?.primaryFamily, 'DS-Digital');
  assert.match(dsDigital?.cssFamily ?? '', /^'DS-Digital', 'Arimo'/);
});

test('sidebar icon redesign presets expose all 4 automotive styles with solid-antiglare default', () => {
  assert.equal(DEFAULT_SETTINGS.iconStyle, 'solid-antiglare');
  assert.deepEqual(
    ICON_STYLE_OPTIONS.map((o) => o.id),
    ['solid-antiglare', 'oem-duotone', 'cockpit-badge', 'micro-hud'],
  );
});

test('gear selector semantic color coding distinguishes D (drive), R (reverse), and P/N (neutral)', () => {
  assert.equal(getGearModeTone('D').tone, 'drive');
  assert.equal(getGearModeTone('R').tone, 'reverse');
  assert.equal(getGearModeTone('P').tone, 'neutral');
  assert.equal(getGearModeTone('N').tone, 'neutral');
});

test('temperature card presets expose all 5 styles and accurate thermal zone scale math', () => {
  assert.equal(DEFAULT_SETTINGS.tempStyle, 'column-trend');
  assert.deepEqual(
    TEMP_STYLE_OPTIONS.map((o) => o.id),
    ['vertical-column', 'wedge-bar', 'arc-dial', 'corridor-hud', 'column-trend'],
  );

  const coolantSpec = getThermalScaleSpec('coolant', 103);
  assert.equal(coolantSpec.minC, 0);
  assert.equal(getThermalPercent(0, coolantSpec), 0);
  assert.equal(getThermalPercent(60, coolantSpec), 50);
  assert.equal(getThermalPercent(120, coolantSpec), 100);
  assert.equal(getThermalZoneAt(59, coolantSpec), 'cold');
  assert.equal(getThermalZoneAt(90, coolantSpec), 'normal');
  assert.equal(getThermalZoneAt(104, coolantSpec), 'warning');
  assert.equal(getThermalZoneAt(109, coolantSpec), 'critical');

  const atfSpec = getThermalScaleSpec('atf', 96);
  assert.equal(atfSpec.minC, 0);
  assert.equal(getThermalPercent(0, atfSpec), 0);
  assert.equal(getThermalPercent(60, atfSpec), 50);
  assert.equal(getThermalPercent(120, atfSpec), 100);
  assert.equal(getThermalZoneAt(53, atfSpec), 'normal');
  assert.equal(getThermalZoneAt(106, atfSpec), 'critical');

  const oilSpec = getThermalScaleSpec('oil', 112);
  assert.equal(oilSpec.minC, 0);
  assert.equal(getThermalPercent(0, oilSpec), 0);
  assert.equal(getThermalPercent(135, oilSpec), 100);
  assert.equal(getThermalZoneAt(51, oilSpec), 'cold');
  assert.equal(getThermalZoneAt(95, oilSpec), 'normal');
  assert.equal(getThermalZoneAt(115, oilSpec), 'warning');
  assert.equal(getThermalZoneAt(120, oilSpec), 'critical');

  // Winter sub-zero adaptive scale expansion (keeps 0 °C reference tick)
  const winterCoolant = getThermalScaleSpec('coolant', 103, -22);
  assert.equal(winterCoolant.minC, -30);
  assert.ok(winterCoolant.midTicks.includes(0));
  assert.ok(getThermalPercent(-22, winterCoolant) > 0);
  assert.equal(getThermalPercent(-30, winterCoolant), 0);

  const winterOil = getThermalScaleSpec('oil', 112, -35);
  assert.equal(winterOil.minC, -40);
  assert.ok(winterOil.midTicks.includes(0));
  assert.ok(getThermalPercent(-35, winterOil) > 0);
});

test('speed HUD scale math classifies normal, warning (130+), and critical (160+) zones accurately (0-240 km/h)', () => {
  assert.equal(getSpeedPercent(0), 0);
  assert.equal(getSpeedPercent(120), 50);
  assert.equal(getSpeedPercent(240), 100);
  assert.equal(getSpeedPercent(260), 100);
  assert.equal(getSpeedZoneAt(0), 'normal');
  assert.equal(getSpeedZoneAt(110), 'normal');
  assert.equal(getSpeedZoneAt(130), 'warning');
  assert.equal(getSpeedZoneAt(155), 'warning');
  assert.equal(getSpeedZoneAt(160), 'critical');
  assert.equal(getSpeedZoneAt(185), 'critical');
});

test('DEFAULT_SETTINGS uses fullscreen frameMode for head units and computeSystemAlerts prioritizes critical faults', () => {
  assert.equal(DEFAULT_SETTINGS.frameMode, 'fullscreen');

  // Disconnected clean start: zero alerts
  assert.deepEqual(
    computeSystemAlerts({
      isConnected: false,
      telemetry: EMPTY_ECU_TELEMETRY,
      engineHours: DEFAULT_ENGINE_HOURS,
      settings: DEFAULT_SETTINGS,
    }),
    [],
  );

  // Connected ignition-off resting battery 12.3 V: no false battery alert
  assert.deepEqual(
    computeSystemAlerts({
      isConnected: true,
      telemetry: {
        ...EMPTY_ECU_TELEMETRY,
        rpm: 0,
        coolantTempC: 40,
        atfTempC: 35,
        oilTempC: 40,
        ecuVoltage: 12.3,
      },
      engineHours: DEFAULT_ENGINE_HOURS,
      settings: DEFAULT_SETTINGS,
    }),
    [],
  );

  // Connected multi-fault scenario: critical coolant wins top slot, engine tab inherits critical
  const alerts = computeSystemAlerts({
    isConnected: true,
    telemetry: {
      ...EMPTY_ECU_TELEMETRY,
      rpm: 2400,
      coolantTempC: 109,
      atfTempC: 98,
      oilTempC: 115,
      ecuVoltage: 11.4,
    },
    engineHours: { ...DEFAULT_ENGINE_HOURS, currentHours: 235, limitHours: 250 },
    settings: DEFAULT_SETTINGS,
  });

  assert.equal(alerts[0].id, 'coolant');
  assert.equal(alerts[0].severity, 'critical');
  assert.equal(alerts[0].shortLabel, 'ОЖ 109 °C');
  assert.equal(alerts[1].id, 'battery');
  assert.equal(alerts[1].severity, 'critical');
  assert.equal(alerts.length, 5);

  const tabMap = buildTabAlertMap(alerts);
  assert.equal(tabMap.engine, 'critical');
  assert.equal(tabMap.transmission, 'warning');
  assert.equal(tabMap.battery, 'critical');
  assert.equal(tabMap.hours, 'warning');
});
