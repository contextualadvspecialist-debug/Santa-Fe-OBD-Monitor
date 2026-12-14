import type { ObdTransport } from "./ObdTransport";

interface SerialOpenOptions {
  readonly baudRate: number;
  readonly dataBits?: number;
  readonly stopBits?: number;
  readonly parity?: string;
}

interface SerialPortLike {
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
  open(options: SerialOpenOptions): Promise<void>;
  close(): Promise<void>;
  getInfo?: () => { usbVendorId?: number; usbProductId?: number };
}

interface SerialApiLike {
  requestPort(options?: {
    filters?: ReadonlyArray<{ usbVendorId?: number; usbProductId?: number }>;
  }): Promise<SerialPortLike>;
  getPorts(): Promise<ReadonlyArray<SerialPortLike>>;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isSerialPortLike(value: unknown): value is SerialPortLike {
  if (!isObjectRecord(value)) {
    return false;
  }
  return typeof value["open"] === "function" && typeof value["close"] === "function";
}

function getNavigatorSerial(): SerialApiLike | null {
  if (typeof navigator === "undefined" || !isObjectRecord(navigator)) {
    return null;
  }
  const maybeSerial = Reflect.get(navigator, "serial");
  if (!isObjectRecord(maybeSerial)) {
    return null;
  }
  const requestPortFn = Reflect.get(maybeSerial, "requestPort");
  const getPortsFn = Reflect.get(maybeSerial, "getPorts");
  if (typeof requestPortFn !== "function" || typeof getPortsFn !== "function") {
    return null;
  }

  return {
    async requestPort(options) {
      const result: unknown = await Reflect.apply(requestPortFn, maybeSerial, [options]);
      if (!isSerialPortLike(result)) {
        throw new Error("Выбранный объект не является последовательным портом");
      }
      return result;
    },
    async getPorts() {
      const result: unknown = await Reflect.apply(getPortsFn, maybeSerial, []);
      if (!Array.isArray(result)) {
        return [];
      }
      const ports: SerialPortLike[] = [];
      for (const item of result) {
        if (isSerialPortLike(item)) {
          ports.push(item);
        }
      }
      return ports;
    },
  };
}

export class WebSerialTransport implements ObdTransport {
  private readonly encoder = new TextEncoder();
  private readonly decoder = new TextDecoder("ascii");
  private readonly connectionListeners = new Set<(connected: boolean) => void>();
  private readonly portListeners = new Set<(hasPort: boolean) => void>();

  private selectedPort: SerialPortLike | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private pendingRead: Promise<void> | null = null;
  private readFailure: Error | null = null;
  private readonly readWaiters = new Set<() => void>();
  private buffer = "";
  private connected = false;

  static isSupported(): boolean {
    return getNavigatorSerial() !== null;
  }

  isConnected(): boolean {
    return this.connected;
  }

  hasSelectedPort(): boolean {
    return this.selectedPort !== null;
  }

  subscribeConnection(listener: (connected: boolean) => void): () => void {
    this.connectionListeners.add(listener);
    listener(this.connected);
    return () => {
      this.connectionListeners.delete(listener);
    };
  }

  subscribePortAvailability(listener: (hasPort: boolean) => void): () => void {
    this.portListeners.add(listener);
    listener(this.selectedPort !== null);
    return () => {
      this.portListeners.delete(listener);
    };
  }

  async requestUsbPort(): Promise<void> {
    const serial = getNavigatorSerial();
    if (!serial) {
      throw new Error(
        "Web Serial API не поддерживается в этом браузере. Используйте Chrome или Edge по HTTPS/localhost.",
      );
    }

    // Standard WCH CH340/CH341 VID 0x1A86 (6790), allowing manual fallback if adapter differs
    const port = await serial.requestPort({
      filters: [
        { usbVendorId: 0x1a86, usbProductId: 0x7523 },
        { usbVendorId: 0x1a86, usbProductId: 0x5523 },
        { usbVendorId: 0x1a86, usbProductId: 0x7522 },
      ],
    });
    this.selectedPort = port;
    this.notifyPortAvailability();
  }

  async connect(baudRate: number): Promise<void> {
    const serial = getNavigatorSerial();
    if (!serial) {
      throw new Error("Web Serial API недоступен (нужен Chrome или Edge)");
    }

    if (this.selectedPort === null) {
      const grantedPorts = await serial.getPorts();
      const firstGranted = grantedPorts[0];
      if (firstGranted) {
        this.selectedPort = firstGranted;
        this.notifyPortAvailability();
      } else {
        throw new Error("Нажмите «Выбрать USB CH340» для выдачи доступа к COM-порту");
      }
    }

    await this.disconnect();

    const port = this.selectedPort;
    if (port === null) {
      throw new Error("USB-порт не выбран");
    }

    await port.open({
      baudRate,
      dataBits: 8,
      stopBits: 1,
      parity: "none",
    });

    if (!port.readable || !port.writable) {
      await port.close();
      throw new Error("Последовательный порт не открыл потоки чтения/записи");
    }

    this.reader = port.readable.getReader();
    this.buffer = "";
    this.pendingRead = null;
    this.readFailure = null;
    this.setConnected(true);
  }

  async disconnect(): Promise<void> {
    const currentReader = this.reader;
    this.reader = null;
    this.pendingRead = null;
    this.readFailure = null;
    if (currentReader) {
      try {
        await currentReader.cancel();
      } catch {
        // Ignore reader cancel errors during teardown
      }
      try {
        currentReader.releaseLock();
      } catch {
        // Ignore lock release errors
      }
    }

    const port = this.selectedPort;
    if (port) {
      try {
        await port.close();
      } catch {
        // Ignore close errors if port was already unplugged
      }
    }

    this.buffer = "";
    this.notifyReadWaiters();
    this.setConnected(false);
  }

  async write(command: string): Promise<void> {
    const port = this.selectedPort;
    if (!this.connected || !port?.writable) {
      throw new Error("USB CH340 порт не подключён");
    }

    const payload = command.endsWith("\r") ? command : `${command}\r`;
    const writer = port.writable.getWriter();
    try {
      await writer.write(this.encoder.encode(payload));
    } finally {
      writer.releaseLock();
    }
  }

  async readUntilPrompt(prompt = ">", timeoutMs = 1000): Promise<string> {
    const activeReader = this.reader;
    if (!this.connected || !activeReader) {
      throw new Error("Поток чтения USB CH340 закрыт");
    }

    const deadline = Date.now() + timeoutMs;

    while (true) {
      const promptIndex = this.buffer.indexOf(prompt);
      if (promptIndex !== -1) {
        const result = this.buffer.slice(0, promptIndex + 1);
        this.buffer = this.buffer.slice(promptIndex + 1);
        return result;
      }

      if (this.readFailure) {
        throw this.readFailure;
      }
      if (!this.connected || this.reader !== activeReader) {
        throw new Error("Поток чтения USB CH340 закрыт");
      }

      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        throw new Error(`Таймаут ожидания ответа адаптера (${timeoutMs} мс)`);
      }

      this.ensurePendingRead(activeReader);
      if (this.buffer.indexOf(prompt) !== -1 || this.readFailure) {
        continue;
      }
      const signaled = await this.waitForReadSignal(remainingMs);
      if (!signaled) {
        throw new Error(`Таймаут ожидания ответа адаптера (${timeoutMs} мс)`);
      }
    }
  }

  /**
   * Keeps a single in-flight reader.read() across command timeouts: the chunk
   * that arrives after a timeout is buffered for the next readUntilPrompt call
   * instead of being swallowed by an abandoned promise.
   */
  private ensurePendingRead(activeReader: ReadableStreamDefaultReader<Uint8Array>): void {
    if (this.pendingRead) {
      return;
    }
    this.readFailure = null;
    let readPromise: Promise<void>;
    readPromise = activeReader
      .read()
      .then((chunk) => {
        if (this.reader !== activeReader) {
          return;
        }
        if (chunk.done) {
          this.readFailure = new Error("USB-устройство отключено");
          return;
        }
        if (chunk.value) {
          this.buffer += this.decoder.decode(chunk.value, { stream: true });
        }
      })
      .catch((err: unknown) => {
        if (this.reader !== activeReader) {
          return;
        }
        this.readFailure =
          err instanceof Error ? err : new Error("Ошибка чтения USB-порта");
      })
      .finally(() => {
        if (this.pendingRead === readPromise) {
          this.pendingRead = null;
        }
        this.notifyReadWaiters();
      });
    this.pendingRead = readPromise;
  }

  private waitForReadSignal(timeoutMs: number): Promise<boolean> {
    return new Promise((resolve) => {
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      const settle = (signaled: boolean) => {
        if (timeoutId !== undefined) {
          globalThis.clearTimeout(timeoutId);
          timeoutId = undefined;
        }
        this.readWaiters.delete(onSignal);
        resolve(signaled);
      };
      const onSignal = () => settle(true);
      this.readWaiters.add(onSignal);
      timeoutId = globalThis.setTimeout(() => settle(false), timeoutMs);
    });
  }

  private notifyReadWaiters(): void {
    for (const waiter of Array.from(this.readWaiters)) {
      waiter();
    }
  }

  private setConnected(next: boolean): void {
    this.connected = next;
    for (const listener of this.connectionListeners) {
      listener(next);
    }
  }

  private notifyPortAvailability(): void {
    const available = this.selectedPort !== null;
    for (const listener of this.portListeners) {
      listener(available);
    }
  }
}
