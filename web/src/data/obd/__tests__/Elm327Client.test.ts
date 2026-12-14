import { describe, expect, it } from "vitest";
import { assertReadOnlyCommand } from "../Elm327Client";

describe("Elm327Client read-only guard", () => {
  it("blocks Mode 04 clear DTC and other mutating OBD/UDS services", () => {
    for (const cmd of ["04", "04 00", " 0401 ", "2E F1 90 00", "31 01", "11", "14 FF"]) {
      expect(() => assertReadOnlyCommand(cmd)).toThrow(/read-only/i);
    }
  });

  it("allows read-only modes and AT configuration commands", () => {
    for (const cmd of ["03", "07", "010C", "2101", "21A0", "ATZ", "AT SP 6", "ATSH 7E0"]) {
      expect(() => assertReadOnlyCommand(cmd)).not.toThrow();
    }
  });

  it("rejects empty commands", () => {
    expect(() => assertReadOnlyCommand("   ")).toThrow();
  });
});
