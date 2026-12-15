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

function createControlledApi() {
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
});
