import type { FuelSystemStatus } from '../domain/model/types';

export type FuelTrimLevel = 'ok' | 'warn' | 'crit' | 'neutral';
export type MixtureLevel = 'ok' | 'warn' | 'crit' | 'cyan' | 'neutral';

export interface FuelTrimStatus {
  level: FuelTrimLevel;
  label: string;
}

export function getFuelTrimStatus(val: number | null): FuelTrimStatus {
  if (val === null || !Number.isFinite(val)) {
    return { level: 'neutral', label: 'Нет данных' };
  }
  const abs = Math.abs(val);
  if (abs >= 10) {
    return { level: 'crit', label: val > 0 ? 'Бедная!' : 'Богатая!' };
  }
  if (abs >= 6) {
    return { level: 'warn', label: val > 0 ? 'Обеднение' : 'Обогащение' };
  }
  return { level: 'ok', label: 'Норма' };
}

export function isOpenLoopStatus(status: FuelSystemStatus | null): boolean {
  return status === 'open_cold' || status === 'open_load' || status === 'open_fault';
}

export function isClosedLoopStatus(status: FuelSystemStatus | null): boolean {
  return status === 'closed' || status === 'closed_fault';
}

export type FuelAlertLevel = 'warn' | 'crit';

export const FUEL_ALERT_HOLD_MS = 10_000;
export const FUEL_ALERT_CLEAR_MS = 5_000;

export interface FuelAlertTrackerInput {
  nowMs: number;
  isLive: boolean;
  fuelSystemStatus: FuelSystemStatus | null;
  ltftPct: number | null;
}

export interface FuelAlertTracker {
  evaluate(input: FuelAlertTrackerInput): FuelAlertLevel | null;
  reset(): void;
}

/**
 * Tracks sustained LTFT deviation in closed loop only. Entering warn/crit requires
 * holding ≥ 6 % / ≥ 10 % for 10 s; hysteresis exits below 8 % (crit) / 4 % (warn)
 * sustained for 5 s. Open loop, offline or missing data resets immediately.
 */
export function createFuelAlertTracker(): FuelAlertTracker {
  let level: FuelAlertLevel | null = null;
  let pendingActive = false;
  let pendingLevel: FuelAlertLevel | null = null;
  let pendingSinceMs = 0;

  const clearPending = (): void => {
    pendingActive = false;
    pendingLevel = null;
  };

  const reset = (): void => {
    level = null;
    clearPending();
    pendingSinceMs = 0;
  };

  return {
    evaluate({ nowMs, isLive, fuelSystemStatus, ltftPct }: FuelAlertTrackerInput): FuelAlertLevel | null {
      if (
        !isLive ||
        !isClosedLoopStatus(fuelSystemStatus) ||
        ltftPct === null ||
        !Number.isFinite(ltftPct)
      ) {
        reset();
        return null;
      }

      const abs = Math.abs(ltftPct);
      let target: FuelAlertLevel | null;
      if (level === 'crit') {
        target = abs >= 8 ? 'crit' : abs >= 4 ? 'warn' : null;
      } else if (level === 'warn') {
        target = abs >= 10 ? 'crit' : abs >= 4 ? 'warn' : null;
      } else {
        target = abs >= 10 ? 'crit' : abs >= 6 ? 'warn' : null;
      }

      if (target === level) {
        clearPending();
        return level;
      }

      if (!pendingActive || pendingLevel !== target) {
        pendingActive = true;
        pendingLevel = target;
        pendingSinceMs = nowMs;
      }

      const escalating = level === null || (level === 'warn' && target === 'crit');
      const waitMs = escalating ? FUEL_ALERT_HOLD_MS : FUEL_ALERT_CLEAR_MS;
      if (nowMs - pendingSinceMs >= waitMs) {
        level = target;
        clearPending();
      }
      return level;
    },
    reset,
  };
}

export interface MixtureDiagnosisInput {
  stftPct: number | null;
  ltftPct: number | null;
  fuelSystemStatus: FuelSystemStatus | null;
  rpm: number | null;
  mapKpa: number | null;
  isLive: boolean;
}

export interface MixtureDiagnosis {
  level: MixtureLevel;
  badge: string;
  title: string;
  desc: string;
}

export function getMixtureDiagnosis(input: MixtureDiagnosisInput): MixtureDiagnosis {
  const { stftPct, ltftPct, fuelSystemStatus, rpm, mapKpa, isLive } = input;

  if (
    !isLive ||
    stftPct === null ||
    ltftPct === null ||
    !Number.isFinite(stftPct) ||
    !Number.isFinite(ltftPct)
  ) {
    return {
      level: 'neutral',
      badge: 'Нет данных',
      title: 'Ожидание данных от ЭБУ',
      desc: 'Подключите адаптер ELM327 при запущенном двигателе для анализа топливных коррекций.',
    };
  }

  if (isOpenLoopStatus(fuelSystemStatus)) {
    return {
      level: 'cyan',
      badge: 'Open Loop',
      title: 'Разомкнутый контур (прогрев / полная нагрузка)',
      desc: 'ЭБУ работает по базовым таблицам — STFT временно удерживается на 0 %. Диагностика смеси начнётся после прогрева лямбды.',
    };
  }

  const sum = Math.round((stftPct + ltftPct) * 10) / 10;

  if (ltftPct >= 10 || sum >= 14) {
    const idleLean = rpm !== null && rpm <= 950 && (mapKpa === null || mapKpa <= 48);
    if (idleLean) {
      return {
        level: 'crit',
        badge: 'Бедная · ХХ',
        title: 'Вероятен подсос неучтённого воздуха на холостом ходу',
        desc: 'Высокий плюс коррекций на ХХ. Проверьте патрубки впуска, прокладку коллектора и клапан PCV.',
      };
    }
    return {
      level: 'crit',
      badge: 'Бедная · Нагрузка',
      title: 'Нехватка топлива под нагрузкой (риск для катализатора)',
      desc: 'Проверьте давление бензонасоса, топливный фильтр и форсунки.',
    };
  }

  if (ltftPct <= -10 || sum <= -14) {
    return {
      level: 'crit',
      badge: 'Богатая смесь',
      title: 'Переобогащение смеси — ЭБУ урезает подачу топлива',
      desc: 'Проверьте герметичность форсунок, показания 1-го датчика кислорода, регулятор давления и качество топлива.',
    };
  }

  if (Math.abs(ltftPct) >= 6) {
    return {
      level: 'warn',
      badge: ltftPct > 0 ? 'Лёгкое обеднение' : 'Лёгкое обогащение',
      title: 'Коррекция вышла за идеальный коридор ±5 %',
      desc: 'Пока в пределах допуска ЭБУ (чек не горит), но стоит понаблюдать за динамикой на ХХ и при разгоне.',
    };
  }

  return {
    level: 'ok',
    badge: 'Смесь в норме',
    title: 'Топливная система и впуск в норме',
    desc: 'Суммарная коррекция в зелёном коридоре ±5 %, первый датчик кислорода активно и ровно корректирует смесь.',
  };
}
