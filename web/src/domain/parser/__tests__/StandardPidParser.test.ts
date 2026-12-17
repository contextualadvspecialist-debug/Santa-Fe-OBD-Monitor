import { describe, expect, it } from "vitest";
import {
  StandardPidParser,
  parseFuelSystemStatus,
  parseFuelTrimPct,
  parseIntakeAirTempC,
} from "../StandardPidParser";

describe("StandardPidParser", () => {
  it("decodes RPM from 010C single-frame 7E8", () => {
    expect(StandardPidParser.parseRpm("7E8 04 41 0C 1F 40 00 00 00")).toBe(2000);
  });

  it("decodes vehicle speed from 010D single-frame 7E8", () => {
    expect(StandardPidParser.parseSpeedKmh("7E8 03 41 0D 5A 00 00 00 00")).toBe(90);
  });

  it("decodes coolant temperature from 0105 single-frame 7E8", () => {
    expect(StandardPidParser.parseCoolantTempC("7E8 03 41 05 82 00 00 00 00")).toBe(90);
  });

  it("decodes engine run time (011F), module voltage (0142), ATRV, MAP (010B) and Load (0104)", () => {
    // 0x05CD = 1485s
    expect(StandardPidParser.parseRunTimeSec("7E8 04 41 1F 05 CD 00 00 00")).toBe(1485);
    // 0x36B0 = 14000 mV = 14.0 V
    expect(StandardPidParser.parseControlModuleVoltage("7E8 04 41 42 36 B0 00 00 00")).toBe(14);
    expect(StandardPidParser.parseAtrvVoltage("13.7V")).toBe(13.7);
    expect(StandardPidParser.parseMapKpa("7E8 03 41 0B 3C 00 00 00 00")).toBe(60);
    // 0x80 = 128 -> 50.2%
    expect(StandardPidParser.parseEngineLoadPct("7E8 03 41 04 80 00 00 00 00")).toBe(50.2);
  });

  it("decodes CVVT engine oil temperature from 7E0 2101[36] = raw*0.75 - 48", () => {
    // 38 bytes payload with [0]=0x61, [1]=0x01, [36]=0xAB (171 -> 171*0.75-48 = 80.25 -> 80.3°C)
    const raw = [
      "7E81026610100000000",
      "7E82100000000000000",
      "7E82200000000000000",
      "7E82300000000000000",
      "7E82400000000000000",
      "7E8250000AB00000000",
    ].join("\r");
    expect(StandardPidParser.parseCvvtOilTempC(raw)).toBe(80.3);
  });

  it("rejects mismatched PID frames", () => {
    expect(StandardPidParser.parseRpm("7E8 03 41 0D 5A 00 00 00 00")).toBeNull();
    expect(StandardPidParser.parseSpeedKmh("NO DATA")).toBeNull();
    expect(StandardPidParser.parseAtrvVoltage("NO DATA")).toBeNull();
  });

  it("rejects response frames from another CAN ECU instead of parsing 7E9 as ECM", () => {
    expect(StandardPidParser.parseRpm("7E9 04 41 0C 1F 40 00 00 00")).toBeNull();
    expect(StandardPidParser.parseSpeedKmh("7E9 03 41 0D 5A 00 00 00 00")).toBeNull();
    expect(StandardPidParser.parseCoolantTempC("7E9 03 41 05 82 00 00 00 00")).toBeNull();
  });

  it("rejects ATRV garbage containing a voltage-like number", () => {
    expect(StandardPidParser.parseAtrvVoltage("CAN ERROR 12")).toBeNull();
    expect(StandardPidParser.parseAtrvVoltage("13.7V EXTRA")).toBeNull();
    expect(StandardPidParser.parseAtrvVoltage("12.4 V")).toBe(12.4);
  });

  it("decodes fuel trims: (A - 128) * 100 / 128", () => {
    expect(parseFuelTrimPct(0x80)).toBe(0);
    expect(parseFuelTrimPct(0x90)).toBe(12.5);
    expect(parseFuelTrimPct(0x70)).toBe(-12.5);
    // Spaced and glued ATS0 frames for STFT (0106) / LTFT (0107)
    expect(StandardPidParser.parseStftPct("7E8 03 41 06 82 00 00 00 00")).toBe(1.6);
    expect(StandardPidParser.parseLtftPct("7E803410790" + "00000000")).toBe(12.5);
    expect(StandardPidParser.parseStftPct("7E803410670" + "00000000")).toBe(-12.5);
    expect(StandardPidParser.parseLtftPct("7E8 03 41 06 82 00 00 00 00")).toBeNull();
    expect(StandardPidParser.parseStftPct("7E9 03 41 06 82 00 00 00 00")).toBeNull();
    expect(StandardPidParser.parseStftPct("NO DATA")).toBeNull();
  });

  it("decodes fuel system status (0103) from byte A bitmask", () => {
    expect(parseFuelSystemStatus(0x01)).toBe("open_cold");
    expect(parseFuelSystemStatus(0x02)).toBe("closed");
    expect(parseFuelSystemStatus(0x04)).toBe("open_load");
    expect(parseFuelSystemStatus(0x08)).toBe("open_fault");
    expect(parseFuelSystemStatus(0x10)).toBe("closed_fault");
    expect(parseFuelSystemStatus(0x00)).toBeNull();
    expect(StandardPidParser.parseFuelSystemStatus("7E8 03 41 03 02 00 00 00 00")).toBe("closed");
    expect(StandardPidParser.parseFuelSystemStatus("7E803410301" + "00000000")).toBe("open_cold");
    expect(StandardPidParser.parseFuelSystemStatus("7E8 03 41 06 02 00 00 00 00")).toBeNull();
  });

  it("decodes intake air temperature (010F) = A - 40", () => {
    expect(parseIntakeAirTempC(0x44)).toBe(28);
    expect(parseIntakeAirTempC(0x1c)).toBe(-12);
    expect(StandardPidParser.parseIntakeAirTempC("7E8 03 41 0F 44 00 00 00 00")).toBe(28);
    expect(StandardPidParser.parseIntakeAirTempC("7E803410F1C" + "00000000")).toBe(-12);
    expect(StandardPidParser.parseIntakeAirTempC("NO DATA")).toBeNull();
    expect(StandardPidParser.parseIntakeAirTempC("7E8 03 41 06 44 00 00 00 00")).toBeNull();
  });
});
