export const ATF_SCALE_MIN_C = 0;
export const ATF_SCALE_MAX_C = 150;
export const ATF_COLD_END_C = 45;
export const ATF_OPTIMUM_MIN_C = 70;
export const ATF_OPTIMUM_MAX_C = 95;
export const ATF_CRIT_OFFSET_C = 9;

export interface AtfZoneBand {
  leftPct: number;
  widthPct: number;
}

export interface AtfHorizontalZones {
  cold: AtfZoneBand;
  optimum: AtfZoneBand;
  warning: AtfZoneBand;
  critical: AtfZoneBand;
}

export interface AtfScaleTick {
  tempC: number;
  posPct: number;
  isMajor: boolean;
  zone: 'cold' | 'normal' | 'optimum' | 'warning' | 'critical';
}

export function tempToAtfScalePct(tempC: number): number {
  const clamped = Math.max(ATF_SCALE_MIN_C, Math.min(ATF_SCALE_MAX_C, tempC));
  return ((clamped - ATF_SCALE_MIN_C) / (ATF_SCALE_MAX_C - ATF_SCALE_MIN_C)) * 100;
}

export function computeAtfHorizontalZones(atfWarnC: number): AtfHorizontalZones {
  const warnStartC = Math.max(
    ATF_COLD_END_C + 5,
    Math.min(ATF_SCALE_MAX_C - ATF_CRIT_OFFSET_C - 5, atfWarnC),
  );
  const critStartC = Math.min(ATF_SCALE_MAX_C, warnStartC + ATF_CRIT_OFFSET_C);

  const coldEndPct = tempToAtfScalePct(ATF_COLD_END_C);
  const optStartPct = tempToAtfScalePct(ATF_OPTIMUM_MIN_C);
  const optEndPct = tempToAtfScalePct(Math.min(ATF_OPTIMUM_MAX_C, warnStartC));
  const warnStartPct = tempToAtfScalePct(warnStartC);
  const critStartPct = tempToAtfScalePct(critStartC);

  return {
    cold: {
      leftPct: 0,
      widthPct: coldEndPct,
    },
    optimum: {
      leftPct: optStartPct,
      widthPct: Math.max(0, optEndPct - optStartPct),
    },
    warning: {
      leftPct: warnStartPct,
      widthPct: Math.max(0, critStartPct - warnStartPct),
    },
    critical: {
      leftPct: critStartPct,
      widthPct: Math.max(0, 100 - critStartPct),
    },
  };
}

export function buildAtfVernierTicks(atfWarnC: number): AtfScaleTick[] {
  const critStartC = atfWarnC + ATF_CRIT_OFFSET_C;
  const ticks: AtfScaleTick[] = [];

  for (let tempC = 10; tempC < ATF_SCALE_MAX_C; tempC += 10) {
    let zone: AtfScaleTick['zone'] = 'normal';
    if (tempC < ATF_COLD_END_C) {
      zone = 'cold';
    } else if (tempC >= critStartC) {
      zone = 'critical';
    } else if (tempC >= atfWarnC) {
      zone = 'warning';
    } else if (tempC >= ATF_OPTIMUM_MIN_C && tempC <= ATF_OPTIMUM_MAX_C) {
      zone = 'optimum';
    }

    ticks.push({
      tempC,
      posPct: tempToAtfScalePct(tempC),
      isMajor: tempC % 50 === 0,
      zone,
    });
  }

  return ticks;
}

export const ATF_MAJOR_LABELS: Array<{
  tempC: number;
  posPct: number;
  align: 'left' | 'center' | 'right';
  tone: 'cold' | 'muted' | 'warn' | 'crit';
}> = [
  { tempC: 0, posPct: 0, align: 'left', tone: 'cold' },
  { tempC: 50, posPct: tempToAtfScalePct(50), align: 'center', tone: 'muted' },
  { tempC: 100, posPct: tempToAtfScalePct(100), align: 'center', tone: 'warn' },
  { tempC: 150, posPct: 100, align: 'right', tone: 'crit' },
];

export function getAtfZoneDescriptor(
  displayTempC: number,
  statusLevel: 'cold' | 'normal' | 'warning' | 'critical',
): string {
  if (statusLevel === 'critical') return 'Критический нагрев';
  if (statusLevel === 'warning') return 'Выше оптимума';
  if (statusLevel === 'cold') return 'Холодное масло';
  if (displayTempC > ATF_OPTIMUM_MAX_C) return 'Выше оптимума';
  if (displayTempC >= ATF_OPTIMUM_MIN_C) return 'Рабочий коридор';
  return 'Прогрев к оптимуму';
}

