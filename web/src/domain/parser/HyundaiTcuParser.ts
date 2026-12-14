import type { GearState, SelectorState, TcuConfig } from "../model/types";
import { IsoTpAssembler } from "./IsoTpAssembler";

export interface TcuTelemetry {
  readonly atfTempC: number | null;
  readonly gear: GearState;
  readonly selector: SelectorState;
  readonly tccLocked: boolean | null;
  readonly slipRpm: number | null;
}

const NEGATIVE_RESPONSE = 0x7f;
const MODE_21_RESPONSE = 0x61;
const MODE_22_RESPONSE = 0x62;

function deriveResponseCanId(requestHeader: string): string | null {
  const trimmed = requestHeader.trim();
  if (!/^[0-9a-fA-F]{3}$/.test(trimmed)) {
    return null;
  }
  const req = Number.parseInt(trimmed, 16);
  if (req >= 0x7e0 && req <= 0x7e7) {
    return (req + 8).toString(16).toUpperCase().padStart(3, "0");
  }
  return null;
}

function decodeHyundaiSelector(rawByte: number): SelectorState {
  switch (rawByte) {
    case 0x0b:
      return "P";
    case 0x0a:
      return "R";
    case 0x09:
      return "N";
    case 0x08:
      return "D";
    case 0x0c:
      return "M";
    default:
      return "—";
  }
}

function decodeHyundaiGear(rawByte: number, selector: SelectorState): GearState {
  switch (rawByte) {
    case 0x00:
      return selector === "N" ? "N" : "P";
    case 0x01:
      return "1";
    case 0x02:
      return "2";
    case 0x03:
      return "3";
    case 0x04:
      return "4";
    case 0x05:
      return "5";
    case 0x06:
      return "6";
    case 0x07:
    case 0x0e:
      return "R";
    case 0x08:
    case 0x0f:
      return "N";
    default:
      switch (rawByte & 0x0f) {
        case 1:
          return "1";
        case 2:
          return "2";
        case 3:
          return "3";
        case 4:
          return "4";
        case 5:
          return "5";
        case 6:
          return "6";
        case 7:
        case 0x0e:
          return "R";
        case 8:
          return "N";
        case 0:
          return selector === "N" ? "N" : "P";
        default:
          return "—";
      }
  }
}

export const HyundaiTcuParser = {
  /**
   * Parses Hyundai 6AT TCU response (CAN ID 7E9 for request header 7E1, PID 21A0).
   */
  parse(rawResponse: string, config: TcuConfig): TcuTelemetry | null {
    const expectedRespId = deriveResponseCanId(config.header);
    const payload =
      expectedRespId !== null
        ? IsoTpAssembler.assemble(rawResponse, expectedRespId)
        : IsoTpAssembler.assemble(rawResponse);

    if (!payload || payload.length < 3) {
      return null;
    }

    const serviceId = payload[0];
    if (
      serviceId === undefined ||
      serviceId === NEGATIVE_RESPONSE ||
      (serviceId !== MODE_21_RESPONSE && serviceId !== MODE_22_RESPONSE)
    ) {
      return null;
    }

    // Verify expected Mode 21 sub-PID if configured (e.g. 21A0 -> payload[1] === 0xA0)
    const pidClean = config.pid.trim().toUpperCase();
    if (serviceId === MODE_21_RESPONSE && pidClean.startsWith("21") && pidClean.length === 4) {
      const expectedSubPid = Number.parseInt(pidClean.slice(2, 4), 16);
      if (!Number.isNaN(expectedSubPid) && payload[1] !== expectedSubPid) {
        return null;
      }
    }

    const rawAtf = payload[config.atfByteIndex];
    let atfTempC: number | null = null;
    if (rawAtf !== undefined) {
      const candidate = rawAtf + config.atfOffset;
      if (candidate >= -40 && candidate <= 180) {
        atfTempC = candidate;
      }
    }

    const rawSelector = payload[config.selectorByteIndex];
    const selector: SelectorState =
      rawSelector !== undefined ? decodeHyundaiSelector(rawSelector) : "—";

    const rawGear = payload[config.gearByteIndex];
    const gear: GearState =
      rawGear !== undefined ? decodeHyundaiGear(rawGear, selector) : "—";

    const rawTcc = payload[config.tccByteIndex];
    const tccLocked: boolean | null =
      rawTcc !== undefined ? (rawTcc & 0x10) !== 0 : null;

    const slipHi = payload[config.slipByteIndex];
    const slipLo = payload[config.slipByteIndex + 1];
    let slipRpm: number | null = null;
    if (slipHi !== undefined && slipLo !== undefined) {
      const computed = ((slipHi * 256 + slipLo) * 0.25) - 512;
      if (computed >= -512 && computed <= 4000) {
        slipRpm = Math.round(computed * 10) / 10;
      }
    }

    return {
      atfTempC,
      gear,
      selector,
      tccLocked,
      slipRpm,
    };
  },
};
