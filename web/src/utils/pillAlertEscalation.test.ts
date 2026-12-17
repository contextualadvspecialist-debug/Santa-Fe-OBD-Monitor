import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  PILL_ALERT_DEBOUNCE_MS,
  PILL_CRIT_REPEAT_MS,
  createPillAlertSoundController,
  isValidNavTabId,
  selectPriorityPillAlert,
  type PillAlertSelection,
} from './pillAlertEscalation';
import {
  DEFAULT_ENGINE_HOURS,
  DEFAULT_SETTINGS,
  EMPTY_ECU_TELEMETRY,
  computeSystemAlerts,
} from './telemetry';

const makeAlert = (id: 'coolant' | 'atf' | 'oil' | 'battery' | 'fuel', severity: 'warning' | 'critical') => ({
  id,
  severity,
  tab: (id === 'coolant' || id === 'oil'
    ? 'engine'
    : id === 'atf'
      ? 'transmission'
      : id === 'fuel'
        ? 'fuel'
        : 'battery') as 'engine' | 'transmission' | 'battery' | 'fuel',
  shortLabel: `${id} label`,
  detail: `${id} detail`,
  priority: severity === 'critical' ? 90 : 40,
}) as const;

const coolantWarn: PillAlertSelection = {
  id: 'coolant',
  level: 'warn',
  label: 'ОЖ 104 °C',
  targetTab: 'engine',
  tabCaption: 'Двигатель',
};

const atfCrit: PillAlertSelection = {
  id: 'atf',
  level: 'crit',
  label: 'АКПП 106 °C',
  targetTab: 'transmission',
  tabCaption: 'АКПП',
};

test('selectPriorityPillAlert returns null when ECU data is not live', () => {
  const alerts = [makeAlert('coolant', 'critical'), makeAlert('atf', 'critical')].map((a) => ({ ...a }));
  assert.equal(selectPriorityPillAlert(alerts, false), null);
  assert.notEqual(selectPriorityPillAlert(alerts, true), null);
});

test('selectPriorityPillAlert prefers critical over warning and follows coolant → ATF → oil → battery order', () => {
  const warnCoolant = { ...makeAlert('coolant', 'warning') };
  const critBattery = { ...makeAlert('battery', 'critical') };
  const critAtf = { ...makeAlert('atf', 'critical') };
  const critOil = { ...makeAlert('oil', 'critical') };

  const critPick = selectPriorityPillAlert([warnCoolant, critBattery, critOil, critAtf], true);
  assert.equal(critPick?.id, 'atf');
  assert.equal(critPick?.level, 'crit');
  assert.equal(critPick?.targetTab, 'transmission');
  assert.equal(critPick?.tabCaption, 'АКПП');

  const warnOnly = selectPriorityPillAlert(
    [
      { ...makeAlert('battery', 'warning') },
      { ...makeAlert('oil', 'warning') },
      { ...makeAlert('coolant', 'warning') },
    ],
    true,
  );
  assert.equal(warnOnly?.id, 'coolant');
  assert.equal(warnOnly?.level, 'warn');
  assert.equal(warnOnly?.targetTab, 'engine');
  assert.equal(warnOnly?.tabCaption, 'Двигатель');

  const batteryOnly = selectPriorityPillAlert([{ ...makeAlert('battery', 'critical') }], true);
  assert.equal(batteryOnly?.id, 'battery');
  assert.equal(batteryOnly?.tabCaption, 'АКБ');
});

test('selectPriorityPillAlert ranks fuel after battery among equal severity and targets the fuel tab', () => {
  const fuelCrit = { ...makeAlert('fuel', 'critical') };
  const batteryCrit = { ...makeAlert('battery', 'critical') };
  const fuelWarn = { ...makeAlert('fuel', 'warning') };
  const batteryWarn = { ...makeAlert('battery', 'warning') };

  assert.equal(selectPriorityPillAlert([fuelCrit, batteryCrit], true)?.id, 'battery');
  assert.equal(selectPriorityPillAlert([fuelWarn, batteryWarn], true)?.id, 'battery');

  const fuelOnly = selectPriorityPillAlert([fuelWarn], true);
  assert.equal(fuelOnly?.id, 'fuel');
  assert.equal(fuelOnly?.level, 'warn');
  assert.equal(fuelOnly?.targetTab, 'fuel');
  assert.equal(fuelOnly?.tabCaption, 'Топливо');

  // Critical beats any warning regardless of order
  assert.equal(
    selectPriorityPillAlert([{ ...makeAlert('coolant', 'warning') }, fuelCrit], true)?.id,
    'fuel',
  );
});

test('computeSystemAlerts builds a fuel alert from the tracker level and LTFT value', () => {
  const alerts = computeSystemAlerts({
    isConnected: true,
    telemetry: { ...EMPTY_ECU_TELEMETRY, ltftPct: 10.4, stftPct: 2 },
    engineHours: { ...DEFAULT_ENGINE_HOURS, currentHours: 10, limitHours: 250 },
    settings: DEFAULT_SETTINGS,
    fuelAlertLevel: 'crit',
  });
  const fuel = alerts.find((alert) => alert.id === 'fuel');
  assert.equal(fuel?.severity, 'critical');
  assert.equal(fuel?.tab, 'fuel');
  assert.equal(fuel?.shortLabel, 'Топливо +10.4 %');

  const picked = selectPriorityPillAlert(alerts, true);
  assert.equal(picked?.id, 'fuel');
  assert.equal(picked?.level, 'crit');
  assert.equal(picked?.targetTab, 'fuel');
  assert.equal(picked?.tabCaption, 'Топливо');

  const richWarn = computeSystemAlerts({
    isConnected: true,
    telemetry: { ...EMPTY_ECU_TELEMETRY, ltftPct: -6.2 },
    engineHours: { ...DEFAULT_ENGINE_HOURS, currentHours: 10, limitHours: 250 },
    settings: DEFAULT_SETTINGS,
    fuelAlertLevel: 'warn',
  }).find((alert) => alert.id === 'fuel');
  assert.equal(richWarn?.severity, 'warning');
  assert.equal(richWarn?.shortLabel, 'Топливо −6.2 %');

  // No fuel alert when disconnected or tracker is idle
  assert.equal(
    computeSystemAlerts({
      isConnected: false,
      telemetry: { ...EMPTY_ECU_TELEMETRY, ltftPct: 12 },
      engineHours: { ...DEFAULT_ENGINE_HOURS, currentHours: 10, limitHours: 250 },
      settings: DEFAULT_SETTINGS,
      fuelAlertLevel: 'crit',
    }).some((alert) => alert.id === 'fuel'),
    false,
  );
  assert.equal(
    computeSystemAlerts({
      isConnected: true,
      telemetry: { ...EMPTY_ECU_TELEMETRY, ltftPct: 12 },
      engineHours: { ...DEFAULT_ENGINE_HOURS, currentHours: 10, limitHours: 250 },
      settings: DEFAULT_SETTINGS,
    }).some((alert) => alert.id === 'fuel'),
    false,
  );
});

test('selectPriorityPillAlert ignores non-telemetry oil-resource (hours) reminders and DTC-like entries', () => {
  const hoursOnly = computeSystemAlerts({
    isConnected: false,
    telemetry: EMPTY_ECU_TELEMETRY,
    engineHours: { ...DEFAULT_ENGINE_HOURS, currentHours: 300, limitHours: 250 },
    settings: DEFAULT_SETTINGS,
  });
  assert.ok(hoursOnly.some((alert) => alert.id === 'hours'));
  assert.equal(selectPriorityPillAlert(hoursOnly, true), null);

  const mixed = [
    ...hoursOnly,
    { ...makeAlert('coolant', 'warning') },
  ];
  const picked = selectPriorityPillAlert(mixed, true);
  assert.equal(picked?.id, 'coolant');
});

test('selectPriorityPillAlert picks a live critical ATF alert from computeSystemAlerts', () => {
  const alerts = computeSystemAlerts({
    isConnected: true,
    telemetry: {
      ...EMPTY_ECU_TELEMETRY,
      coolantTempC: 88,
      atfTempC: DEFAULT_SETTINGS.atfWarnC + 12,
      oilTempC: 0,
      ecuVoltage: 13.8,
      rpm: 1500,
    },
    engineHours: { ...DEFAULT_ENGINE_HOURS, currentHours: 10, limitHours: 250 },
    settings: DEFAULT_SETTINGS,
  });
  const picked = selectPriorityPillAlert(alerts, true);
  assert.equal(picked?.id, 'atf');
  assert.equal(picked?.level, 'crit');
  assert.equal(picked?.targetTab, 'transmission');
});

test('warn chimes strictly once after continuous 2 s debounce', () => {
  const controller = createPillAlertSoundController();
  const base = {
    alert: coolantWarn,
    escalationEnabled: true,
    soundEnabled: true,
    appVisible: false,
    activeTab: 'custom' as const,
  };
  assert.equal(controller.evaluate({ ...base, nowMs: 0 }), null);
  assert.equal(controller.evaluate({ ...base, nowMs: PILL_ALERT_DEBOUNCE_MS - 1 }), null);
  assert.equal(controller.evaluate({ ...base, nowMs: PILL_ALERT_DEBOUNCE_MS }), 'warn');
  assert.equal(controller.evaluate({ ...base, nowMs: 20_000 }), null);
  assert.equal(controller.evaluate({ ...base, nowMs: 600_000 }), null);
});

test('alert disappearance resets debounce before the next chime', () => {
  const controller = createPillAlertSoundController();
  const base = {
    alert: coolantWarn,
    escalationEnabled: true,
    soundEnabled: true,
    appVisible: false,
    activeTab: 'custom' as const,
  };
  assert.equal(controller.evaluate({ ...base, nowMs: 0 }), null);
  assert.equal(controller.evaluate({ ...base, nowMs: 2500 }), 'warn');
  assert.equal(controller.evaluate({ ...base, alert: null, nowMs: 3000 }), null);
  assert.equal(controller.evaluate({ ...base, nowMs: 4000 }), null);
  assert.equal(controller.evaluate({ ...base, nowMs: 6000 }), 'warn');
});

test('warn → crit escalation restarts debounce and chimes crit; crit repeats only after 60 s', () => {
  const controller = createPillAlertSoundController();
  const warnBase = {
    alert: coolantWarn,
    escalationEnabled: true,
    soundEnabled: true,
    appVisible: false,
    activeTab: 'custom' as const,
  };
  const critAlert: PillAlertSelection = { ...coolantWarn, level: 'crit', label: 'ОЖ 110 °C' };
  const critBase = { ...warnBase, alert: critAlert };

  assert.equal(controller.evaluate({ ...warnBase, nowMs: 0 }), null);
  assert.equal(controller.evaluate({ ...warnBase, nowMs: 2000 }), 'warn');

  const escalatedAt = 3000;
  assert.equal(controller.evaluate({ ...critBase, nowMs: escalatedAt }), null);
  assert.equal(
    controller.evaluate({ ...critBase, nowMs: escalatedAt + PILL_ALERT_DEBOUNCE_MS - 1 }),
    null,
  );
  assert.equal(
    controller.evaluate({ ...critBase, nowMs: escalatedAt + PILL_ALERT_DEBOUNCE_MS }),
    'crit',
  );

  const firstCritChimeAt = escalatedAt + PILL_ALERT_DEBOUNCE_MS;
  assert.equal(
    controller.evaluate({ ...critBase, nowMs: firstCritChimeAt + PILL_CRIT_REPEAT_MS - 1 }),
    null,
  );
  assert.equal(
    controller.evaluate({ ...critBase, nowMs: firstCritChimeAt + PILL_CRIT_REPEAT_MS }),
    'crit',
  );
  assert.equal(
    controller.evaluate({ ...critBase, nowMs: firstCritChimeAt + PILL_CRIT_REPEAT_MS + 1000 }),
    null,
  );
});

test('crit repeat is suppressed while the app is foreground on the problem tab', () => {
  const controller = createPillAlertSoundController();
  const base = {
    alert: atfCrit,
    escalationEnabled: true,
    soundEnabled: true,
    appVisible: false,
    activeTab: 'custom' as const,
  };
  assert.equal(controller.evaluate({ ...base, nowMs: 0 }), null);
  assert.equal(controller.evaluate({ ...base, nowMs: 2000 }), 'crit');

  const repeatedDueAt = 2000 + PILL_CRIT_REPEAT_MS;
  assert.equal(
    controller.evaluate({
      ...base,
      nowMs: repeatedDueAt,
      appVisible: true,
      activeTab: 'transmission',
    }),
    null,
  );
  assert.equal(
    controller.evaluate({
      ...base,
      nowMs: repeatedDueAt + 1000,
      appVisible: true,
      activeTab: 'custom',
    }),
    'crit',
  );
});

test('acknowledge silences crit repeats until the alert clears or escalates to another source', () => {
  const controller = createPillAlertSoundController();
  const base = {
    alert: atfCrit,
    escalationEnabled: true,
    soundEnabled: true,
    appVisible: false,
    activeTab: 'custom' as const,
  };
  assert.equal(controller.evaluate({ ...base, nowMs: 0 }), null);
  assert.equal(controller.evaluate({ ...base, nowMs: 2000 }), 'crit');

  controller.acknowledge();
  assert.equal(controller.evaluate({ ...base, nowMs: 70_000 }), null);
  assert.equal(controller.evaluate({ ...base, nowMs: 130_000 }), null);

  const batteryCrit: PillAlertSelection = {
    id: 'battery',
    level: 'crit',
    label: 'АКБ 11.4 В',
    targetTab: 'battery',
    tabCaption: 'АКБ',
  };
  const batteryAt = 140_000;
  assert.equal(controller.evaluate({ ...base, alert: batteryCrit, nowMs: batteryAt }), null);
  assert.equal(
    controller.evaluate({ ...base, alert: batteryCrit, nowMs: batteryAt + PILL_ALERT_DEBOUNCE_MS }),
    'crit',
  );

  controller.acknowledge();
  assert.equal(controller.evaluate({ ...base, alert: null, nowMs: 150_000 }), null);
  assert.equal(controller.evaluate({ ...base, alert: batteryCrit, nowMs: 150_000 }), null);
  assert.equal(
    controller.evaluate({ ...base, alert: batteryCrit, nowMs: 150_000 + PILL_ALERT_DEBOUNCE_MS }),
    'crit',
  );
});

test('fuel crit chimes once on escalation and never repeats after 60 s', () => {
  const controller = createPillAlertSoundController();
  const fuelWarn: PillAlertSelection = {
    id: 'fuel',
    level: 'warn',
    label: 'Топливо +7 %',
    targetTab: 'fuel',
    tabCaption: 'Топливо',
  };
  const fuelCrit: PillAlertSelection = {
    ...fuelWarn,
    level: 'crit',
    label: 'Топливо +11 %',
  };
  const base = {
    escalationEnabled: true,
    soundEnabled: true,
    appVisible: false,
    activeTab: 'custom' as const,
  };
  assert.equal(controller.evaluate({ ...base, alert: fuelWarn, nowMs: 0 }), null);
  assert.equal(controller.evaluate({ ...base, alert: fuelWarn, nowMs: PILL_ALERT_DEBOUNCE_MS }), 'warn');
  assert.equal(controller.evaluate({ ...base, alert: fuelCrit, nowMs: 3000 }), null);
  assert.equal(
    controller.evaluate({ ...base, alert: fuelCrit, nowMs: 3000 + PILL_ALERT_DEBOUNCE_MS }),
    'crit',
  );
  assert.equal(
    controller.evaluate({ ...base, alert: fuelCrit, nowMs: 3000 + PILL_ALERT_DEBOUNCE_MS + PILL_CRIT_REPEAT_MS }),
    null,
  );
  assert.equal(
    controller.evaluate({ ...base, alert: fuelCrit, nowMs: 3000 + PILL_ALERT_DEBOUNCE_MS + PILL_CRIT_REPEAT_MS * 2 }),
    null,
  );
});

test('changing alert source starts a fresh debounce and chimes the new alert', () => {
  const controller = createPillAlertSoundController();
  const base = {
    escalationEnabled: true,
    soundEnabled: true,
    appVisible: false,
    activeTab: 'custom' as const,
  };
  assert.equal(controller.evaluate({ ...base, alert: coolantWarn, nowMs: 0 }), null);
  assert.equal(controller.evaluate({ ...base, alert: coolantWarn, nowMs: 2100 }), 'warn');
  assert.equal(controller.evaluate({ ...base, alert: atfCrit, nowMs: 4000 }), null);
  assert.equal(controller.evaluate({ ...base, alert: atfCrit, nowMs: 5999 }), null);
  assert.equal(controller.evaluate({ ...base, alert: atfCrit, nowMs: 6000 }), 'crit');
});

test('disabled escalation or muted sound suppresses the chime without breaking tracking', () => {
  const controller = createPillAlertSoundController();
  const base = {
    alert: coolantWarn,
    escalationEnabled: true,
    soundEnabled: true,
    appVisible: false,
    activeTab: 'custom' as const,
  };
  assert.equal(controller.evaluate({ ...base, escalationEnabled: false, nowMs: 0 }), null);
  assert.equal(controller.evaluate({ ...base, escalationEnabled: false, nowMs: 5000 }), null);

  assert.equal(controller.evaluate({ ...base, soundEnabled: false, nowMs: 6000 }), null);
  assert.equal(controller.evaluate({ ...base, soundEnabled: false, nowMs: 9000 }), null);
  assert.equal(controller.evaluate({ ...base, soundEnabled: true, nowMs: 9000 }), 'warn');
  assert.equal(controller.evaluate({ ...base, soundEnabled: true, nowMs: 20_000 }), null);
});

test('computeSystemAlerts formats zero and near-zero LTFT without a sign artifact', () => {
  for (const value of [0, -0, 0.02, -0.04]) {
    const fuel = computeSystemAlerts({
      isConnected: true,
      telemetry: { ...EMPTY_ECU_TELEMETRY, ltftPct: value },
      engineHours: { ...DEFAULT_ENGINE_HOURS, currentHours: 10, limitHours: 250 },
      settings: DEFAULT_SETTINGS,
      fuelAlertLevel: 'warn',
    }).find((alert) => alert.id === 'fuel');
    assert.equal(fuel?.shortLabel, 'Топливо 0.0 %');
    assert.equal(fuel?.detail.includes('LTFT 0.0 %'), true);
  }
});

test('crit→warn downgrade on the same source stays silent and preserves acknowledgement', () => {
  const controller = createPillAlertSoundController();
  const base = {
    escalationEnabled: true,
    soundEnabled: true,
    appVisible: false,
    activeTab: 'custom' as const,
  };
  const atfWarn: PillAlertSelection = {
    ...atfCrit,
    level: 'warn',
    label: 'АКПП 100 °C',
  };

  // Crit chimes once, user acknowledges via pill tap
  assert.equal(controller.evaluate({ ...base, alert: atfCrit, nowMs: 0 }), null);
  assert.equal(controller.evaluate({ ...base, alert: atfCrit, nowMs: 2000 }), 'crit');
  controller.acknowledge();

  // Downgrade to warn: no warn chime even well past the debounce window
  assert.equal(controller.evaluate({ ...base, alert: atfWarn, nowMs: 10_000 }), null);
  assert.equal(controller.evaluate({ ...base, alert: atfWarn, nowMs: 12_000 }), null);
  assert.equal(controller.evaluate({ ...base, alert: atfWarn, nowMs: 60_000 }), null);

  // Re-escalation is a new escalation: fresh 2 s debounce, then crit chime
  assert.equal(controller.evaluate({ ...base, alert: atfCrit, nowMs: 70_000 }), null);
  assert.equal(controller.evaluate({ ...base, alert: atfCrit, nowMs: 71_999 }), null);
  assert.equal(controller.evaluate({ ...base, alert: atfCrit, nowMs: 72_000 }), 'crit');
});

test('crit→warn downgrade before the first chime also stays silent', () => {
  const controller = createPillAlertSoundController();
  const base = {
    escalationEnabled: true,
    soundEnabled: true,
    appVisible: false,
    activeTab: 'custom' as const,
  };
  const coolantWarnSame: PillAlertSelection = {
    ...coolantWarn,
    level: 'warn',
    label: 'ОЖ 104 °C',
  };
  const coolantCrit: PillAlertSelection = {
    ...coolantWarn,
    level: 'crit',
    label: 'ОЖ 110 °C',
  };
  assert.equal(controller.evaluate({ ...base, alert: coolantCrit, nowMs: 0 }), null);
  assert.equal(controller.evaluate({ ...base, alert: coolantWarnSame, nowMs: 1000 }), null);
  assert.equal(controller.evaluate({ ...base, alert: coolantWarnSame, nowMs: 3000 }), null);
  assert.equal(controller.evaluate({ ...base, alert: coolantWarnSame, nowMs: 30_000 }), null);
});

test('isValidNavTabId accepts only known dashboard tabs', () => {
  assert.equal(isValidNavTabId('transmission'), true);
  assert.equal(isValidNavTabId('hours'), true);
  assert.equal(isValidNavTabId('engine-hours'), false);
  assert.equal(isValidNavTabId(''), false);
  assert.equal(isValidNavTabId(null), false);
});
