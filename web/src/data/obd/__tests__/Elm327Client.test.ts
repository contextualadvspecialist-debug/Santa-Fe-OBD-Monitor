import { describe, expect, it } from "vitest";
import { Elm327Client, assertReadOnlyCommand } from "../Elm327Client";
import type { ObdTransport } from "../../transport/ObdTransport";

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

  it("uses atomic transport.transact() when available instead of separate write+read", async () => {
    const calls: string[] = [];
    const transport: ObdTransport = {
      isConnected: () => true,
      subscribeConnection: () => () => {},
      connect: async () => {},
      disconnect: async () => {},
      write: async (cmd) => {
        calls.push(`write:${cmd}`);
      },
      readUntilPrompt: async () => {
        calls.push("read");
        return "OK\r>";
      },
      transact: async (cmd) => {
        calls.push(`transact:${cmd}`);
        return cmd.startsWith("ATSH") ? "OK\r>" : "7E8 04 41 0C 0B B8\r>";
      },
    };
    const client = new Elm327Client(() => transport);
    const resp = await client.queryPid("7E0", "010C");
    expect(resp).toBe("7E8 04 41 0C 0B B8");
    expect(calls).toEqual(["transact:ATSH 7E0\r", "transact:010C\r"]);
  });
});
