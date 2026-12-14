import { describe, expect, it } from "vitest";
import { IsoTpAssembler } from "../IsoTpAssembler";

describe("IsoTpAssembler", () => {
  it("assembles 11-bit CAN single-frame response", () => {
    const payload = IsoTpAssembler.assemble("7E8 04 41 0C 1F 40 00 00 00", "7E8");
    expect(payload).not.toBeNull();
    expect(Array.from(payload ?? [])).toEqual([0x41, 0x0c, 0x1f, 0x40]);
  });

  it("assembles 11-bit CAN multi-frame (FF + CF) 20-byte response", () => {
    const raw = [
      "7E9101461021A045A64",
      "7E921058042017C3C00",
      "7E92200000000000000",
    ].join("\r");
    const payload = IsoTpAssembler.assemble(raw, "7E9");
    expect(payload).not.toBeNull();
    expect(payload?.length).toBe(20);
    expect(payload?.[0]).toBe(0x61);
    expect(payload?.[1]).toBe(0x02);
    expect(payload?.[6]).toBe(0x05);
    expect(payload?.[10]).toBe(0x7c);
  });

  it("filters frames by expectedCanId when multiple ECUs respond", () => {
    const raw = [
      "7E8 03 41 05 78 00 00 00 00",
      "7E9 04 61 02 10 05 00 00 00",
    ].join("\n");
    const payload7E9 = IsoTpAssembler.assemble(raw, "7E9");
    expect(Array.from(payload7E9 ?? [])).toEqual([0x61, 0x02, 0x10, 0x05]);
  });

  it("assembles ELM327 colon-formatted multi-frame response", () => {
    const raw = [
      "014",
      "0:61021A045A64",
      "1:038042017A3C00",
      "2:00000000000000",
    ].join("\r");
    const payload = IsoTpAssembler.assemble(raw);
    expect(payload).not.toBeNull();
    expect(payload?.length).toBe(20);
    expect(payload?.[6]).toBe(0x03);
    expect(payload?.[10]).toBe(0x7a);
  });

  it("supports headerless single hex line", () => {
    const payload = IsoTpAssembler.assemble("410C0FA0");
    expect(Array.from(payload ?? [])).toEqual([0x41, 0x0c, 0x0f, 0xa0]);
  });

  it("formats indexed bytes clearly for terminal inspection", () => {
    const formatted = IsoTpAssembler.formatIndexedBytes(Uint8Array.from([0x61, 0x02, 0x1a]));
    expect(formatted).toBe("[00]=61 [01]=02 [02]=1A");
  });

  it("returns null on NO DATA or empty input", () => {
    expect(IsoTpAssembler.assemble("NO DATA")).toBeNull();
    expect(IsoTpAssembler.assemble("   ")).toBeNull();
  });

  it("rejects truncated multi-frame when consecutive frame is missing", () => {
    const raw = [
      "7E9101461021A045A64",
      "7E921058042017C3C00",
    ].join("\r");
    expect(IsoTpAssembler.assemble(raw, "7E9")).toBeNull();
  });

  it("rejects multi-frame with wrong consecutive frame sequence number", () => {
    const raw = [
      "7E9101461021A045A64",
      "7E921058042017C3C00",
      "7E92300000000000000",
    ].join("\r");
    expect(IsoTpAssembler.assemble(raw, "7E9")).toBeNull();
  });

  it("rejects colon format when declared length exceeds received bytes", () => {
    const raw = [
      "014",
      "0:61021A045A64",
      "1:038042017A3C00",
    ].join("\r");
    expect(IsoTpAssembler.assemble(raw)).toBeNull();
  });
});
