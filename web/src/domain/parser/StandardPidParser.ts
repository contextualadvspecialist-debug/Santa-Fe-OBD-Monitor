import { IsoTpAssembler } from "./IsoTpAssembler";

const MODE_01_RESPONSE = 0x41;
const MODE_21_RESPONSE = 0x61;

const PID_ENGINE_LOAD = 0x04;
const PID_COOLANT = 0x05;
const PID_MAP = 0x0b;
const PID_RPM = 0x0c;
const PID_SPEED = 0x0d;
const PID_RUN_TIME = 0x1f;
const PID_MODULE_VOLTAGE = 0x42;

const PID_EXT_CVVT_OIL = 0x01;
const CVVT_OIL_BYTE_INDEX = 36;

function assembleEcm(rawResponse: string): Uint8Array | null {
  return IsoTpAssembler.assemble(rawResponse, "7E8");
}

export const StandardPidParser = {
  /**
   * PID 010C: Engine RPM = ((A * 256) + B) / 4
   */
  parseRpm(rawResponse: string): number | null {
    const payload = assembleEcm(rawResponse);
    if (!payload || payload.length < 4) {
      return null;
    }

    const service = payload[0];
    const pid = payload[1];
    const a = payload[2];
    const b = payload[3];
    if (service !== MODE_01_RESPONSE || pid !== PID_RPM || a === undefined || b === undefined) {
      return null;
    }

    const rpm = Math.trunc((a * 256 + b) / 4);
    return rpm >= 0 && rpm <= 9500 ? rpm : null;
  },

  /**
   * PID 010D: Vehicle Speed (km/h) = A
   */
  parseSpeedKmh(rawResponse: string): number | null {
    const payload = assembleEcm(rawResponse);
    if (!payload || payload.length < 3) {
      return null;
    }

    const service = payload[0];
    const pid = payload[1];
    const a = payload[2];
    if (service !== MODE_01_RESPONSE || pid !== PID_SPEED || a === undefined) {
      return null;
    }

    return a >= 0 && a <= 255 ? a : null;
  },

  /**
   * PID 0105: Engine Coolant Temperature (°C) = A - 40
   */
  parseCoolantTempC(rawResponse: string): number | null {
    const payload = assembleEcm(rawResponse);
    if (!payload || payload.length < 3) {
      return null;
    }

    const service = payload[0];
    const pid = payload[1];
    const a = payload[2];
    if (service !== MODE_01_RESPONSE || pid !== PID_COOLANT || a === undefined) {
      return null;
    }

    const temp = a - 40;
    return temp >= -40 && temp <= 215 ? temp : null;
  },

  /**
   * PID 011F: Run time since engine start (seconds) = 256 * A + B
   */
  parseRunTimeSec(rawResponse: string): number | null {
    const payload = assembleEcm(rawResponse);
    if (!payload || payload.length < 4) {
      return null;
    }
    const service = payload[0];
    const pid = payload[1];
    const a = payload[2];
    const b = payload[3];
    if (service !== MODE_01_RESPONSE || pid !== PID_RUN_TIME || a === undefined || b === undefined) {
      return null;
    }
    return a * 256 + b;
  },

  /**
   * PID 0142: Control Module Voltage (V) = (256 * A + B) / 1000
   */
  parseControlModuleVoltage(rawResponse: string): number | null {
    const payload = assembleEcm(rawResponse);
    if (!payload || payload.length < 4) {
      return null;
    }
    const service = payload[0];
    const pid = payload[1];
    const a = payload[2];
    const b = payload[3];
    if (
      service !== MODE_01_RESPONSE ||
      pid !== PID_MODULE_VOLTAGE ||
      a === undefined ||
      b === undefined
    ) {
      return null;
    }
    const volts = (a * 256 + b) / 1000;
    return volts >= 5 && volts <= 20 ? Math.round(volts * 1000) / 1000 : null;
  },

  /**
   * ELM327 ATRV: OBD connector voltage (e.g. "13.9V" or "12.4")
   */
  parseAtrvVoltage(rawResponse: string): number | null {
    const match = /^(\d+(?:\.\d+)?)\s*V?$/i.exec(rawResponse.trim());
    if (!match || !match[1]) {
      return null;
    }
    const volts = Number.parseFloat(match[1]);
    if (!Number.isFinite(volts) || volts < 5 || volts > 20) {
      return null;
    }
    return Math.round(volts * 100) / 100;
  },

  /**
   * PID 010B: Intake Manifold Absolute Pressure (kPa) = A
   */
  parseMapKpa(rawResponse: string): number | null {
    const payload = assembleEcm(rawResponse);
    if (!payload || payload.length < 3) {
      return null;
    }
    const service = payload[0];
    const pid = payload[1];
    const a = payload[2];
    if (service !== MODE_01_RESPONSE || pid !== PID_MAP || a === undefined) {
      return null;
    }
    return a >= 0 && a <= 255 ? a : null;
  },

  /**
   * PID 0104: Calculated Engine Load (%) = A * 100 / 255
   */
  parseEngineLoadPct(rawResponse: string): number | null {
    const payload = assembleEcm(rawResponse);
    if (!payload || payload.length < 3) {
      return null;
    }
    const service = payload[0];
    const pid = payload[1];
    const a = payload[2];
    if (service !== MODE_01_RESPONSE || pid !== PID_ENGINE_LOAD || a === undefined) {
      return null;
    }
    return Math.round((a * 1000) / 255) / 10;
  },

  /**
   * Hyundai 7E0 2101[36]: CVVT Engine Oil Temperature (°C) = byte[36] * 0.75 - 48
   */
  parseCvvtOilTempC(rawResponse: string): number | null {
    const payload = assembleEcm(rawResponse);
    if (!payload || payload.length <= CVVT_OIL_BYTE_INDEX) {
      return null;
    }
    const service = payload[0];
    const pid = payload[1];
    const raw = payload[CVVT_OIL_BYTE_INDEX];
    if (service !== MODE_21_RESPONSE || pid !== PID_EXT_CVVT_OIL || raw === undefined) {
      return null;
    }
    const temp = Math.round((raw * 0.75 - 48) * 10) / 10;
    return temp >= -48 && temp <= 160 ? temp : null;
  },
};
