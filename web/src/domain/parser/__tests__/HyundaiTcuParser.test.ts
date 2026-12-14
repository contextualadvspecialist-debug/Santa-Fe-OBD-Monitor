import { describe, expect, it } from "vitest";
import { DEFAULT_TCU_CONFIG } from "../../model/defaults";
import { HyundaiTcuParser } from "../HyundaiTcuParser";

describe("HyundaiTcuParser", () => {
  it("parses confirmed Santa Fe III 7E9 21A0 multi-frame (ATF, selector, gear, TCC, slip)", () => {
    // 26 bytes (0x1A):
    // [0]=61 [1]=A0 ... [15]=0x76 (118 -> 78°C), [18:19]=0x0898 (2200*0.25-512 = 38.0 rpm),
    // [22]=0x08 (D), [23]=0x05 (5th), [24]=0x15 (TCC locked + target 5)
    const raw = [
      "7E9101A61A000000000", // [0..5]
      "7E92100000000000000", // [6..12]
      "7E92200007600000898", // [13..19]: [15]=76, [18]=08, [19]=98
      "7E92300000805150000", // [20..25]: [22]=08, [23]=05, [24]=15
    ].join("\r");
    const parsed = HyundaiTcuParser.parse(raw, DEFAULT_TCU_CONFIG);
    expect(parsed).toEqual({
      atfTempC: 78,
      gear: "5",
      selector: "D",
      tccLocked: true,
      slipRpm: 38,
    });
  });

  it("distinguishes P vs N using selector [22] when gear [23] is 0x00 and decodes 0x0E as R", () => {
    const rawN = [
      "7E9101A61A000000000",
      "7E92100000000000000",
      "7E92200005000000AE0",
      "7E92300000900000000", // [22]=09 (N), [23]=00, [24]=00
    ].join("\r");
    const parsedN = HyundaiTcuParser.parse(rawN, DEFAULT_TCU_CONFIG);
    expect(parsedN?.selector).toBe("N");
    expect(parsedN?.gear).toBe("N");
    expect(parsedN?.tccLocked).toBe(false);

    const rawR = [
      "7E9101A61A000000000",
      "7E92100000000000000",
      "7E92200005000000AE0",
      "7E92300000A0E000000", // [22]=0A (R), [23]=0E (R)
    ].join("\r");
    const parsedR = HyundaiTcuParser.parse(rawR, DEFAULT_TCU_CONFIG);
    expect(parsedR?.selector).toBe("R");
    expect(parsedR?.gear).toBe("R");
  });

  it("returns null on negative UDS response 7F or mismatched sub-PID", () => {
    expect(HyundaiTcuParser.parse("7E9 03 7F 21 12 00 00 00 00", DEFAULT_TCU_CONFIG)).toBeNull();
    expect(HyundaiTcuParser.parse("7E9 04 61 A1 00 00 00 00 00", DEFAULT_TCU_CONFIG)).toBeNull();
  });

  it("rejects TCU payload coming from 7E8 when 7E9/7E8 is expected", () => {
    const raw = [
      "7E8101A61A000000000",
      "7E82100000000000000",
      "7E82200007600000898",
      "7E82300000805150000",
    ].join("\r");
    expect(HyundaiTcuParser.parse(raw, DEFAULT_TCU_CONFIG)).toBeNull();
  });
});
