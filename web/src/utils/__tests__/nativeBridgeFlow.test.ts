import { afterEach, describe, expect, it } from "vitest";
import type { EngineHoursTick } from "../../domain/hours/EngineHoursTracker";
import type { TelemetryData } from "../../types/dashboard";
import { EcuObdClient } from "../ecuClient";
import type { NativeObdBridgeApi } from "../../data/transport/NativeBridgeTransport";

interface FakeGlobals {
  __SANTA_FE_NATIVE__?: NativeObdBridgeApi;
  __SANTA_FE_NATIVE_CALLBACK__?: (id: string, ok: boolean, payload: string) => void;
}

function hexByte(value: number): string {
  return (value & 0xff).toString(16).toUpperCase().padStart(2, "0");
}

function isoFrames(canId: string, payload: number[]): string {
  const encode = (bytes: number[]) => `${canId} ${bytes.map(hexByte).join(" ")}`;
  if (payload.length <= 7) {
    return `${encode([payload.length, ...payload])}>`;
  }
  const lines: string[] = [];
  lines.push(
    encode([
      0x10 | ((payload.length >> 8) & 0x0f),
      payload.length & 0xff,
      ...payload.slice(0, 6),
    ]),
  );
  let offset = 6;
  let sequence = 1;
  while (offset < payload.length) {
    const chunk = payload.slice(offset, offset + 7);
    lines.push(encode([0x20 | (sequence & 0x0f), ...chunk]));
    offset += 7;
    sequence += 1;
  }
  return `${lines.join("\r")}\r>`;
}

function createFakeNativeBridge() {
  const commands: string[] = [];
  let pendingResponse = "OK>";

  const responseFor = (cmd: string): string => {
    if (cmd === "ATZ") return "ELM327 v1.5\r\r>";
    if (cmd === "ATRV") return "13.8V>";
    if (cmd.startsWith("AT")) return "OK>";

    switch (cmd) {
      case "010C":
        return isoFrames("7E8", [0x41, 0x0c, 0x0e, 0x10]);
      case "010D":
        return isoFrames("7E8", [0x41, 0x0d, 0x32]);
      case "010B":
        return isoFrames("7E8", [0x41, 0x0b, 0x64]);
      case "0104":
        return isoFrames("7E8", [0x41, 0x04, 0x80]);
      case "0105":
        return isoFrames("7E8", [0x41, 0x05, 0x82]);
      case "011F":
        return isoFrames("7E8", [0x41, 0x1f, 0x01, 0x2c]);
      case "0142":
        return isoFrames("7E8", [0x41, 0x42, 0x37, 0x14]);
      case "2101": {
        const payload = new Array<number>(37).fill(0);
        payload[0] = 0x61;
        payload[1] = 0x01;
        payload[36] = 120;
        return isoFrames("7E8", payload);
      }
      case "21A0": {
        const payload = new Array<number>(25).fill(0);
        payload[0] = 0x61;
        payload[1] = 0xa0;
        payload[15] = 120;
        payload[18] = 0x08;
        payload[19] = 0x00;
        payload[22] = 0x08;
        payload[23] = 0x05;
        payload[24] = 0x10;
        return isoFrames("7E9", payload);
      }
      default:
        return "NO DATA>";
    }
  };

  const api: NativeObdBridgeApi = {
    hasAdapter: () => true,
    connect(requestId, baudRate) {
      commands.push(`CONNECT:${baudRate}`);
      queueMicrotask(() => {
        (globalThis as unknown as FakeGlobals).__SANTA_FE_NATIVE_CALLBACK__?.(
          requestId,
          true,
          "",
        );
      });
    },
    disconnect(requestId) {
      commands.push("DISCONNECT");
      queueMicrotask(() => {
        (globalThis as unknown as FakeGlobals).__SANTA_FE_NATIVE_CALLBACK__?.(
          requestId,
          true,
          "",
        );
      });
    },
    write(requestId, text) {
      const cmd = text.replace(/\r/g, "").trim().toUpperCase();
      commands.push(cmd);
      if (cmd.startsWith("ATSH ")) {
        pendingResponse = "OK>";
      } else {
        pendingResponse = responseFor(cmd);
      }
      queueMicrotask(() => {
        (globalThis as unknown as FakeGlobals).__SANTA_FE_NATIVE_CALLBACK__?.(
          requestId,
          true,
          "",
        );
      });
    },
    readUntilPrompt(requestId, _prompt, _timeoutMs) {
      const response = pendingResponse;
      queueMicrotask(() => {
        (globalThis as unknown as FakeGlobals).__SANTA_FE_NATIVE_CALLBACK__?.(
          requestId,
          true,
          response,
        );
      });
    },
  };

  return { api, commands };
}

async function waitFor(check: () => boolean, timeoutMs = 4000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Условие не выполнилось за отведённое время");
}

afterEach(() => {
  const globals = globalThis as unknown as FakeGlobals;
  delete globals.__SANTA_FE_NATIVE__;
  delete globals.__SANTA_FE_NATIVE_CALLBACK__;
});

describe("Android native USB bridge full web OBD flow", () => {
  it("streams all web telemetry signals over the native bridge without mutating commands", async () => {
    const { api, commands } = createFakeNativeBridge();
    (globalThis as unknown as FakeGlobals).__SANTA_FE_NATIVE__ = api;

    const patches: Partial<TelemetryData>[] = [];
    const ticks: EngineHoursTick[] = [];
    const client = new EcuObdClient({
      onTelemetry: (patch) => patches.push(patch),
      onConnectionChange: () => {},
      onHoursTick: (tick) => ticks.push(tick),
    });

    try {
      await client.connectSerial(38400);
      await waitFor(() =>
        patches.some(
          (patch) =>
            patch.rpm === 900 &&
            patch.speedKmh === 50 &&
            patch.coolantTempC === 90 &&
            patch.oilTempC === 42 &&
            patch.atfTempC === 80 &&
            patch.mapKpa === 100 &&
            patch.engineLoadPct === 50.2 &&
            patch.selector === "D" &&
            patch.gear === 5 &&
            patch.tccLocked === true &&
            patch.tccSlipRpm === 0 &&
            patch.ecuVoltage === 14.1 &&
            patch.obdVoltage === 13.8 &&
            patch.minCrankVoltage === 14.1,
        ),
      );
      expect(ticks.some((tick) => tick.runTimeSec === 300)).toBe(true);

      const mutatingCommands = commands.filter((cmd) =>
        /^(04|10|11|14|2E|2F|31|34|35|36|37|3D)/.test(cmd.replace(/\s+/g, "")),
      );
      expect(mutatingCommands).toEqual([]);
    } finally {
      await client.disconnect();
    }
  });
});
