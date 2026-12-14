import { afterEach, describe, expect, it, vi } from "vitest";
import { BleTransport } from "../BleTransport";

function createFakeBleEnvironment() {
  const writes: number[][] = [];
  let requestCount = 0;

  const writeChar = {
    uuid: "0000fff2-0000-1000-8000-00805f9b34fb",
    properties: { writeWithoutResponse: true, write: false, notify: false },
    writeValueWithoutResponse: async (value: BufferSource) => {
      const bytes =
        value instanceof Uint8Array
          ? Array.from(value)
          : Array.from(new Uint8Array(value as ArrayBuffer));
      writes.push(bytes);
    },
    startNotifications: async () => writeChar,
    addEventListener: () => {},
  };

  const notifyChar = {
    uuid: "0000fff1-0000-1000-8000-00805f9b34fb",
    properties: { write: false, writeWithoutResponse: false, notify: true },
    startNotifications: async () => notifyChar,
    addEventListener: () => {},
  };

  const device = {
    name: "Vgate iCar Pro BLE",
    gatt: {
      connected: false,
      connect: async () => ({
        getPrimaryService: async () => ({
          getCharacteristics: async () => [writeChar, notifyChar],
        }),
      }),
      disconnect: () => {},
    },
    addEventListener: () => {},
  };

  vi.stubGlobal("navigator", {
    bluetooth: {
      requestDevice: async () => {
        requestCount += 1;
        return device;
      },
    },
  });

  return {
    writes,
    getRequestCount: () => requestCount,
  };
}

describe("BleTransport", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("writes exactly one trailing CR whether or not the command already ends with CR", async () => {
    const env = createFakeBleEnvironment();
    const transport = new BleTransport();
    await transport.connect(38400);

    await transport.write("ATZ");
    await transport.write("ATZ\r");
    await transport.write("AT SP 6");

    const decoded = env.writes.map((bytes) =>
      new TextDecoder().decode(Uint8Array.from(bytes)),
    );
    expect(decoded).toEqual(["ATZ\r", "ATZ\r", "AT SP 6\r"]);

    await transport.disconnect();
  });

  it("reuses the granted BLE device on reconnect without a second requestDevice prompt", async () => {
    const env = createFakeBleEnvironment();
    const transport = new BleTransport();

    await transport.connect(38400);
    expect(env.getRequestCount()).toBe(1);

    await transport.disconnect();
    expect(transport.isConnected()).toBe(false);

    await transport.connect(38400);
    expect(env.getRequestCount()).toBe(1);
    expect(transport.isConnected()).toBe(true);
    expect(transport.getDeviceName()).toBe("Vgate iCar Pro BLE");

    await transport.disconnect();
  });
});
