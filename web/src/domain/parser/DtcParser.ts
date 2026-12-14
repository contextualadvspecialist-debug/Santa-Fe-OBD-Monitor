import type { DtcEntry, DtcKind, DtcSource } from "../model/types";
import { IsoTpAssembler } from "./IsoTpAssembler";

const DTC_PREFIX: ReadonlyArray<string> = ["P", "C", "B", "U"];

const DTC_DESCRIPTIONS: Readonly<Record<string, string>> = {
  P0011: "Положение распредвала впуск (Bank 1): опережение / система CVVT",
  P0014: "Положение распредвала выпуск (Bank 1): опережение / система CVVT",
  P0106: "Датчик давления во впускном коллекторе (MAP): диапазон / работа",
  P0113: "Датчик температуры воздуха на впуске (IAT): высокий уровень",
  P0118: "Датчик температуры ОЖ (ECT): высокий уровень сигнала",
  P0130: "Датчик кислорода (B1S1): неисправность цепи",
  P0134: "Датчик кислорода (B1S1): нет активности",
  P0171: "Слишком бедная топливная смесь (Bank 1)",
  P0172: "Слишком богатая топливная смесь (Bank 1)",
  P0300: "Множественные / случайные пропуски зажигания",
  P0301: "Пропуски зажигания в цилиндре 1",
  P0302: "Пропуски зажигания в цилиндре 2",
  P0303: "Пропуски зажигания в цилиндре 3",
  P0304: "Пропуски зажигания в цилиндре 4",
  P0326: "Датчик детонации (Bank 1): диапазон / работа цепи",
  P0335: "Датчик положения коленвала (CKP): неисправность цепи",
  P0340: "Датчик положения распредвала (CMP): неисправность цепи",
  P0420: "Эффективность катализатора (Bank 1) ниже порога",
  P0442: "Система улавливания паров топлива (EVAP): малая утечка",
  P0507: "Система холостого хода: обороты выше нормы",
  P0562: "Низкое напряжение бортовой сети",
  P0563: "Высокое напряжение бортовой сети",
  P0700: "Запрос MIL от блока управления АКПП (TCU)",
  P0711: "Датчик температуры масла АКПП (ATF): диапазон / работа",
  P0717: "Датчик оборотов входного вала (турбины) АКПП: нет сигнала",
  P0722: "Датчик оборотов выходного вала АКПП: нет сигнала",
  P0741: "Муфта блокировки ГДТ (TCC): залипание в разомкнутом положении",
};

export function describeDtcCode(code: string): string {
  const normalized = code.trim().toUpperCase();
  const known = DTC_DESCRIPTIONS[normalized];
  if (known) {
    return known;
  }
  if (normalized.startsWith("P07") || normalized.startsWith("P08")) {
    return "Код неисправности трансмиссии (АКПП)";
  }
  if (normalized.startsWith("P03")) {
    return "Система зажигания / пропуски воспламенения";
  }
  if (normalized.startsWith("P0")) {
    return "Общий код силовой установки (OBD-II)";
  }
  if (normalized.startsWith("U")) {
    return "Ошибка связи по шине CAN";
  }
  return "Код неисправности ЭБУ (проверить по мануалу Hyundai)";
}

export function decodeDtcPair(hi: number, lo: number): string | null {
  if (hi === 0 && lo === 0) {
    return null;
  }
  const typeIdx = (hi >> 6) & 0x03;
  const secondDigit = (hi >> 4) & 0x03;
  const thirdHex = (hi & 0x0f).toString(16).toUpperCase();
  const loHex = (lo & 0xff).toString(16).toUpperCase().padStart(2, "0");
  const prefix = DTC_PREFIX[typeIdx] ?? "P";
  return `${prefix}${secondDigit}${thirdHex}${loHex}`;
}

export const DtcParser = {
  /**
   * Parses ISO-15765-4 Mode 03 (0x43) or Mode 07 (0x47) DTC response.
   * CAN response format: [0x43/0x47, count, hi1, lo1, hi2, lo2, ...]
   */
  parse(
    rawResponse: string,
    expectedCanId: string,
    source: DtcSource,
    kind: DtcKind,
  ): ReadonlyArray<DtcEntry> {
    const payload = IsoTpAssembler.assemble(rawResponse, expectedCanId);
    if (!payload || payload.length < 2) {
      return [];
    }

    const expectedService = kind === "stored" ? 0x43 : 0x47;
    if (payload[0] !== expectedService) {
      return [];
    }

    const declaredCount = payload[1] ?? 0;
    if (declaredCount === 0) {
      return [];
    }
    const entries: DtcEntry[] = [];
    const seen = new Set<string>();

    // Standard CAN Mode 03/07 starts DTC pairs at index 2 (after [service, count])
    let offset = 2;
    const maxPairs = Math.min(
      declaredCount,
      Math.floor((payload.length - offset) / 2),
    );

    for (let i = 0; i < maxPairs; i += 1) {
      const hi = payload[offset];
      const lo = payload[offset + 1];
      offset += 2;
      if (hi === undefined || lo === undefined) {
        break;
      }
      const code = decodeDtcPair(hi, lo);
      if (code && !seen.has(code)) {
        seen.add(code);
        entries.push({
          code,
          source,
          kind,
          description: describeDtcCode(code),
        });
      }
    }

    return entries;
  },
};
