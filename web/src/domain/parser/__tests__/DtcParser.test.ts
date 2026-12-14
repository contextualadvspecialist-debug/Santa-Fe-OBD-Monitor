import { describe, expect, it } from "vitest";
import { DtcParser, decodeDtcPair } from "../DtcParser";

describe("DtcParser", () => {
  it("decodes P/C/B/U 2-byte pairs and ignores 0000 padding", () => {
    expect(decodeDtcPair(0x03, 0x04)).toBe("P0304");
    expect(decodeDtcPair(0x07, 0x41)).toBe("P0741");
    expect(decodeDtcPair(0xc1, 0x00)).toBe("U0100");
    expect(decodeDtcPair(0x00, 0x00)).toBeNull();
  });

  it("parses Mode 07 pending misfire code from 7E8 and clean Mode 03 from 7E9", () => {
    const ecmPending = DtcParser.parse("7E8 04 47 01 03 04 00 00 00", "7E8", "ECM", "pending");
    expect(ecmPending).toHaveLength(1);
    expect(ecmPending[0]?.code).toBe("P0304");
    expect(ecmPending[0]?.description).toContain("цилиндре 4");

    const tcuClean = DtcParser.parse("7E9 02 43 00 00 00 00 00 00", "7E9", "TCU", "stored");
    expect(tcuClean).toEqual([]);
  });

  it("ignores frames from a different CAN ECU (7E9 response for 7E8 request)", () => {
    const wrongId = DtcParser.parse("7E9 04 43 01 03 04 00 00 00", "7E8", "ECM", "stored");
    expect(wrongId).toEqual([]);
  });

  it("returns no codes when declared count is zero even if trailing bytes look like a DTC", () => {
    const zeroCount = DtcParser.parse("7E8 06 43 00 03 04 07 41 00", "7E8", "ECM", "stored");
    expect(zeroCount).toEqual([]);
  });

  it("stops at declared count and never decodes padding beyond it", () => {
    const partial = DtcParser.parse("7E8 06 43 01 03 04 07 41 00", "7E8", "ECM", "stored");
    expect(partial.map((e) => e.code)).toEqual(["P0304"]);
  });
});
