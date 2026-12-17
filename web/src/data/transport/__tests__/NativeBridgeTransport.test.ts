import { afterEach, describe, expect, it, vi } from "vitest";
import {
  NativeBridgeTransport,
  type NativeObdBridgeApi,
} from "../NativeBridgeTransport";

interface NativeGlobals {
  __SANTA_FE_NATIVE_CALLBACK__?: (
    id: string,
    ok: boolean,
    payload: string,
  ) => void;
}

function createControlledApi(withTransact = false) {
  const calls: Array<{ method: string; id: string; args: unknown[] }> = [];
  const api: NativeObdBridgeApi = {
    connect(id, baudRate) {
      calls.push({ method: "connect", id, args: [baudRate] });
    },
    disconnect(id) {
      calls.push({ method: "disconnect", id, args: [] });
    },
    write(id, text) {
      calls.push({ method: "write", id, args: [text] });
    },
    readUntilPrompt(id, prompt, timeoutMs) {
      calls.push({ method: "readUntilPrompt", id, args: [prompt, timeoutMs] });
    },
    ...(withTransact
      ? {
          transact(id: string, text: string, prompt: string, timeoutMs: number) {
            calls.push({ method: "transact", id, args: [text, prompt, timeoutMs] });
          },
        }
      : {}),
  };
  const respond = (ok: boolean, payload: string) => {
    const call = calls[calls.length - 1];
    (globalThis as unknown as NativeGlobals).__SANTA_FE_NATIVE_CALLBACK__?.(
      call.id,
      ok,
      payload,
    );
  };
  return { api, calls, respond };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (globalThis as unknown as NativeGlobals).__SANTA_FE_NATIVE_CALLBACK__;
});

describe("NativeBridgeTransport", () => {
  it("resolves connect when the native callback reports success", async () => {
    const { api, calls, respond } = createControlledApi();
    const transport = new NativeBridgeTransport(api);

    const pending = transport.connect(38400);
    expect(calls[0]).toMatchObject({ method: "connect", args: [38400] });
    respond(true, "");

    await expect(pending).resolves.toBeUndefined();
    expect(transport.isConnected()).toBe(true);
  });

  it("rejects with the native payload when the callback reports failure", async () => {
    const { api, respond } = createControlledApi();
    const transport = new NativeBridgeTransport(api);

    const pending = transport.connect(38400);
    respond(false, "Нет разрешения Android на доступ к USB-адаптеру.");

    await expect(pending).rejects.toThrow(
      "Нет разрешения Android на доступ к USB-адаптеру.",
    );
    expect(transport.isConnected()).toBe(false);
  });

  it("rejects and cleans up when the native call times out", async () => {
    vi.useFakeTimers();
    const { api } = createControlledApi();
    const transport = new NativeBridgeTransport(api);

    const pending = transport.connect(38400);
    const assertion = expect(pending).rejects.toThrow(
      "Таймаут ответа USB-моста Android",
    );
    await vi.advanceTimersByTimeAsync(25_000);
    await assertion;

    expect(transport.isConnected()).toBe(false);
  });

  it("swallows disconnect errors and clears the connected state", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { api, respond } = createControlledApi();
    const transport = new NativeBridgeTransport(api);

    const connecting = transport.connect(38400);
    respond(true, "");
    await connecting;

    const disconnecting = transport.disconnect();
    respond(false, "USB-порт уже закрыт");
    await expect(disconnecting).resolves.toBeUndefined();

    expect(transport.isConnected()).toBe(false);
    expect(warn).toHaveBeenCalledWith(
      "Ошибка отключения USB-моста Android",
      expect.any(Error),
    );
  });

  it("uses atomic bridge transact() when available", async () => {
    const { api, calls, respond } = createControlledApi(true);
    const transport = new NativeBridgeTransport(api);

    const connecting = transport.connect(38400);
    respond(true, "");
    await connecting;

    const pending = transport.transact("010C", ">", 1200);
    expect(calls[1]).toMatchObject({
      method: "transact",
      args: ["010C\r", ">", 1200],
    });
    respond(true, "7E8 04 41 0C 0B B8\r>");

    await expect(pending).resolves.toBe("7E8 04 41 0C 0B B8\r>");
    expect(calls.length).toBe(2);
  });

  it("falls back to write + readUntilPrompt when bridge lacks transact()", async () => {
    const { api, calls, respond } = createControlledApi(false);
    const transport = new NativeBridgeTransport(api);

    const connecting = transport.connect(38400);
    respond(true, "");
    await connecting;

    const pending = transport.transact("010D", ">", 900);
    expect(calls[1]).toMatchObject({ method: "write", args: ["010D\r"] });
    respond(true, "");

    await Promise.resolve();
    await Promise.resolve();
    expect(calls[2]).toMatchObject({
      method: "readUntilPrompt",
      args: [">", 900],
    });
    respond(true, "7E8 03 41 0D 3C\r>");

    await expect(pending).resolves.toBe("7E8 03 41 0D 3C\r>");
  });
});
