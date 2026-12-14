import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSerialTransport } from "../WebSerialTransport";

class FakeSerialReader {
  readCalls = 0;
  private readonly queued: string[] = [];
  private readonly pending: Array<(chunk: { done: boolean; value?: Uint8Array }) => void> = [];
  private readonly encoder = new TextEncoder();

  read(): Promise<{ done: boolean; value?: Uint8Array }> {
    this.readCalls += 1;
    const next = this.queued.shift();
    if (next !== undefined) {
      return Promise.resolve({ done: false, value: this.encoder.encode(next) });
    }
    return new Promise((resolve) => {
      this.pending.push(resolve);
    });
  }

  push(text: string): void {
    const waiter = this.pending.shift();
    if (waiter) {
      waiter({ done: false, value: this.encoder.encode(text) });
      return;
    }
    this.queued.push(text);
  }

  async cancel(): Promise<void> {
    while (this.pending.length > 0) {
      this.pending.shift()?.({ done: true });
    }
  }

  releaseLock(): void {}
}

function createFakeSerialEnvironment() {
  const reader = new FakeSerialReader();
  const writes: string[] = [];
  let portOpen = false;

  const port = {
    get readable() {
      return portOpen ? { getReader: () => reader } : null;
    },
    get writable() {
      return portOpen
        ? {
            getWriter: () => ({
              write: async (chunk: Uint8Array) => {
                writes.push(new TextDecoder().decode(chunk));
              },
              releaseLock: () => {},
            }),
          }
        : null;
    },
    open: async () => {
      portOpen = true;
    },
    close: async () => {
      portOpen = false;
    },
  };

  vi.stubGlobal("navigator", {
    serial: {
      requestPort: async () => port,
      getPorts: async () => [port],
    },
  });

  return { reader, writes };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("WebSerialTransport", () => {
  it("keeps the in-flight read after a command timeout so the next response is not lost", async () => {
    const env = createFakeSerialEnvironment();
    const transport = new WebSerialTransport();
    await transport.connect(38400);

    await expect(transport.readUntilPrompt(">", 20)).rejects.toThrow(/Таймаут/);
    expect(env.reader.readCalls).toBe(1);

    env.reader.push("OK>");
    await Promise.resolve();
    await Promise.resolve();

    await expect(transport.readUntilPrompt(">", 200)).resolves.toBe("OK>");
    expect(env.reader.readCalls).toBe(1);

    env.reader.push("7E8 04 41 0C 0E 10>");
    await expect(transport.readUntilPrompt(">", 200)).resolves.toBe("7E8 04 41 0C 0E 10>");
    expect(env.reader.readCalls).toBe(2);

    await transport.disconnect();
  });

  it("writes exactly one trailing CR per command", async () => {
    const env = createFakeSerialEnvironment();
    const transport = new WebSerialTransport();
    await transport.connect(38400);

    await transport.write("ATZ");
    await transport.write("ATZ\r");
    await transport.write("AT SP 6");

    expect(env.writes).toEqual(["ATZ\r", "ATZ\r", "AT SP 6\r"]);

    await transport.disconnect();
  });
});
