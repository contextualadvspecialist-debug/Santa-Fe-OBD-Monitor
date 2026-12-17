import { describe, expect, it } from 'vitest';
import {
  FUEL_ALERT_CLEAR_MS,
  FUEL_ALERT_HOLD_MS,
  createFuelAlertTracker,
  getFuelTrimStatus,
  getMixtureDiagnosis,
  isClosedLoopStatus,
  isOpenLoopStatus,
  type MixtureDiagnosisInput,
} from '../fuelDiagnostics';

const base: MixtureDiagnosisInput = {
  stftPct: 1.6,
  ltftPct: 2.1,
  fuelSystemStatus: 'closed',
  rpm: 740,
  mapKpa: 34,
  isLive: true,
};

describe('getFuelTrimStatus', () => {
  it('returns neutral for null/non-finite values', () => {
    expect(getFuelTrimStatus(null)).toEqual({ level: 'neutral', label: 'Нет данных' });
    expect(getFuelTrimStatus(Number.NaN)).toEqual({ level: 'neutral', label: 'Нет данных' });
  });

  it('uses ±6 and ±10 % thresholds', () => {
    expect(getFuelTrimStatus(5.9)).toEqual({ level: 'ok', label: 'Норма' });
    expect(getFuelTrimStatus(-5.9)).toEqual({ level: 'ok', label: 'Норма' });
    expect(getFuelTrimStatus(6)).toEqual({ level: 'warn', label: 'Обеднение' });
    expect(getFuelTrimStatus(-6)).toEqual({ level: 'warn', label: 'Обогащение' });
    expect(getFuelTrimStatus(9.9)).toEqual({ level: 'warn', label: 'Обеднение' });
    expect(getFuelTrimStatus(-9.9)).toEqual({ level: 'warn', label: 'Обогащение' });
    expect(getFuelTrimStatus(10)).toEqual({ level: 'crit', label: 'Бедная!' });
    expect(getFuelTrimStatus(-10)).toEqual({ level: 'crit', label: 'Богатая!' });
  });
});

describe('fuel loop status helpers', () => {
  it('classifies open and closed loop variants', () => {
    expect(isOpenLoopStatus('open_cold')).toBe(true);
    expect(isOpenLoopStatus('open_load')).toBe(true);
    expect(isOpenLoopStatus('open_fault')).toBe(true);
    expect(isOpenLoopStatus('closed')).toBe(false);
    expect(isOpenLoopStatus(null)).toBe(false);
    expect(isClosedLoopStatus('closed')).toBe(true);
    expect(isClosedLoopStatus('closed_fault')).toBe(true);
    expect(isClosedLoopStatus('open_cold')).toBe(false);
  });
});

describe('getMixtureDiagnosis', () => {
  it('waits for ECU data when offline or trims are missing', () => {
    expect(getMixtureDiagnosis({ ...base, isLive: false }).level).toBe('neutral');
    expect(
      getMixtureDiagnosis({ ...base, isLive: false }),
    ).toMatchObject({ badge: 'Нет данных', title: 'Ожидание данных от ЭБУ' });
    expect(getMixtureDiagnosis({ ...base, stftPct: null }).level).toBe('neutral');
    expect(getMixtureDiagnosis({ ...base, ltftPct: null }).level).toBe('neutral');
  });

  it('reports open loop with cyan level', () => {
    const diag = getMixtureDiagnosis({ ...base, fuelSystemStatus: 'open_cold' });
    expect(diag.level).toBe('cyan');
    expect(diag.badge).toBe('Open Loop');
    expect(diag.title).toContain('Разомкнутый контур');
    expect(diag.desc).toContain('STFT временно удерживается на 0 %');
    expect(getMixtureDiagnosis({ ...base, fuelSystemStatus: 'open_load' }).level).toBe('cyan');
  });

  it('diagnoses lean idle (vacuum leak) vs lean under load', () => {
    const idle = getMixtureDiagnosis({ ...base, stftPct: 4, ltftPct: 10.5, rpm: 740, mapKpa: 34 });
    expect(idle.level).toBe('crit');
    expect(idle.badge).toBe('Бедная · ХХ');
    expect(idle.title).toContain('подсос неучтённого воздуха на холостом ходу');

    const idleNoMap = getMixtureDiagnosis({
      ...base,
      stftPct: 4,
      ltftPct: 10.5,
      rpm: 900,
      mapKpa: null,
    });
    expect(idleNoMap.badge).toBe('Бедная · ХХ');

    const load = getMixtureDiagnosis({ ...base, stftPct: 4, ltftPct: 10.5, rpm: 2400, mapKpa: 80 });
    expect(load.level).toBe('crit');
    expect(load.badge).toBe('Бедная · Нагрузка');
    expect(load.title).toContain('Нехватка топлива под нагрузкой');

    const loadHighMap = getMixtureDiagnosis({ ...base, stftPct: 4, ltftPct: 10.5, rpm: 740, mapKpa: 60 });
    expect(loadHighMap.badge).toBe('Бедная · Нагрузка');
  });

  it('triggers lean/rich by combined sum >= ±14 even when LTFT stays inside ±10', () => {
    const leanSum = getMixtureDiagnosis({ ...base, stftPct: 7, ltftPct: 7.5, rpm: 2000, mapKpa: 70 });
    expect(leanSum.level).toBe('crit');
    expect(leanSum.badge).toBe('Бедная · Нагрузка');

    const richSum = getMixtureDiagnosis({ ...base, stftPct: -7, ltftPct: -7.5 });
    expect(richSum.level).toBe('crit');
    expect(richSum.badge).toBe('Богатая смесь');
  });

  it('diagnoses rich mixture', () => {
    const rich = getMixtureDiagnosis({ ...base, stftPct: -2, ltftPct: -10.2 });
    expect(rich.level).toBe('crit');
    expect(rich.badge).toBe('Богатая смесь');
    expect(rich.title).toContain('Переобогащение');
    expect(rich.desc).toContain('1-го датчика кислорода');
  });

  it('warns when LTFT is outside ±6 % while still below critical', () => {
    const leanWarn = getMixtureDiagnosis({ ...base, stftPct: 1.2, ltftPct: 6.4 });
    expect(leanWarn.level).toBe('warn');
    expect(leanWarn.badge).toBe('Лёгкое обеднение');
    expect(leanWarn.title).toContain('±5 %');

    const richWarn = getMixtureDiagnosis({ ...base, stftPct: -1.2, ltftPct: -7.5 });
    expect(richWarn.level).toBe('warn');
    expect(richWarn.badge).toBe('Лёгкое обогащение');
  });

  it('reports healthy mixture inside the ±5 % corridor', () => {
    const ok = getMixtureDiagnosis(base);
    expect(ok.level).toBe('ok');
    expect(ok.badge).toBe('Смесь в норме');
    expect(ok.title).toContain('в норме');
  });
});

describe('createFuelAlertTracker', () => {
  const liveClosed = { isLive: true, fuelSystemStatus: 'closed' as const };

  it('activates warn only after LTFT stays at ±6 % or more for 10 s', () => {
    const tracker = createFuelAlertTracker();
    const input = { ...liveClosed, ltftPct: 7.2 };
    expect(tracker.evaluate({ ...input, nowMs: 0 })).toBeNull();
    expect(tracker.evaluate({ ...input, nowMs: FUEL_ALERT_HOLD_MS - 1 })).toBeNull();
    expect(tracker.evaluate({ ...input, nowMs: FUEL_ALERT_HOLD_MS })).toBe('warn');

    const dipTracker = createFuelAlertTracker();
    expect(dipTracker.evaluate({ ...liveClosed, nowMs: 0, ltftPct: 7.2 })).toBeNull();
    expect(dipTracker.evaluate({ ...liveClosed, nowMs: 6000, ltftPct: 5.9 })).toBeNull();
    expect(dipTracker.evaluate({ ...liveClosed, nowMs: 9000, ltftPct: 7.2 })).toBeNull();
    expect(dipTracker.evaluate({ ...liveClosed, nowMs: 18_999, ltftPct: 7.2 })).toBeNull();
    expect(dipTracker.evaluate({ ...liveClosed, nowMs: 19_000, ltftPct: 7.2 })).toBe('warn');
  });

  it('enters crit after a 10 s hold and keeps hysteresis until recovery holds 5 s', () => {
    const tracker = createFuelAlertTracker();
    expect(tracker.evaluate({ ...liveClosed, nowMs: 0, ltftPct: -11.4 })).toBeNull();
    expect(tracker.evaluate({ ...liveClosed, nowMs: 9999, ltftPct: -11.4 })).toBeNull();
    expect(tracker.evaluate({ ...liveClosed, nowMs: 10_000, ltftPct: -11.4 })).toBe('crit');

    // Hysteresis: still crit while |LTFT| stays above 8 %
    expect(tracker.evaluate({ ...liveClosed, nowMs: 20_000, ltftPct: -8.5 })).toBe('crit');

    // Below 8 % but above 4 %: crit downgrades to warn after 5 s
    expect(tracker.evaluate({ ...liveClosed, nowMs: 25_000, ltftPct: -7.5 })).toBe('crit');
    expect(tracker.evaluate({ ...liveClosed, nowMs: 25_000 + FUEL_ALERT_CLEAR_MS - 1, ltftPct: -7.5 })).toBe('crit');
    expect(tracker.evaluate({ ...liveClosed, nowMs: 25_000 + FUEL_ALERT_CLEAR_MS, ltftPct: -7.5 })).toBe('warn');

    // Warn holds until |LTFT| drops below 4 % for 5 s
    expect(tracker.evaluate({ ...liveClosed, nowMs: 40_000, ltftPct: -4.5 })).toBe('warn');
    expect(tracker.evaluate({ ...liveClosed, nowMs: 50_000, ltftPct: -3.9 })).toBe('warn');
    expect(tracker.evaluate({ ...liveClosed, nowMs: 54_999, ltftPct: -3.9 })).toBe('warn');
    expect(tracker.evaluate({ ...liveClosed, nowMs: 55_000, ltftPct: -3.9 })).toBeNull();
  });

  it('upgrades warn to crit only after the crit threshold holds 10 s', () => {
    const tracker = createFuelAlertTracker();
    expect(tracker.evaluate({ ...liveClosed, nowMs: 0, ltftPct: 6.5 })).toBeNull();
    expect(tracker.evaluate({ ...liveClosed, nowMs: 10_000, ltftPct: 6.5 })).toBe('warn');
    expect(tracker.evaluate({ ...liveClosed, nowMs: 11_000, ltftPct: 10.4 })).toBe('warn');
    expect(tracker.evaluate({ ...liveClosed, nowMs: 20_999, ltftPct: 10.4 })).toBe('warn');
    expect(tracker.evaluate({ ...liveClosed, nowMs: 21_000, ltftPct: 10.4 })).toBe('crit');
  });

  it('accepts closed_fault as closed loop and resets on open loop, offline or missing LTFT', () => {
    const closedFault = createFuelAlertTracker();
    expect(
      closedFault.evaluate({
        isLive: true,
        fuelSystemStatus: 'closed_fault',
        nowMs: 0,
        ltftPct: 6.4,
      }),
    ).toBeNull();
    expect(
      closedFault.evaluate({
        isLive: true,
        fuelSystemStatus: 'closed_fault',
        nowMs: 10_000,
        ltftPct: 6.4,
      }),
    ).toBe('warn');

    const tracker = createFuelAlertTracker();
    expect(tracker.evaluate({ ...liveClosed, nowMs: 0, ltftPct: 12 })).toBeNull();
    expect(tracker.evaluate({ ...liveClosed, nowMs: 10_000, ltftPct: 12 })).toBe('crit');
    expect(
      tracker.evaluate({ ...liveClosed, fuelSystemStatus: 'open_cold', nowMs: 11_000, ltftPct: 12 }),
    ).toBeNull();
    expect(tracker.evaluate({ ...liveClosed, nowMs: 12_000, ltftPct: 12 })).toBeNull();
    expect(tracker.evaluate({ ...liveClosed, nowMs: 21_999, ltftPct: 12 })).toBeNull();
    expect(tracker.evaluate({ ...liveClosed, nowMs: 22_000, ltftPct: 12 })).toBe('crit');

    expect(tracker.evaluate({ ...liveClosed, isLive: false, nowMs: 23_000, ltftPct: 12 })).toBeNull();
    expect(tracker.evaluate({ ...liveClosed, nowMs: 24_000, ltftPct: null })).toBeNull();
    expect(tracker.evaluate({ ...liveClosed, fuelSystemStatus: null, nowMs: 25_000, ltftPct: 12 })).toBeNull();
  });
});
