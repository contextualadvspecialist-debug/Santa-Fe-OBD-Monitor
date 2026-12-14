import type { ObdTransport } from "./ObdTransport";

export interface BluetoothRemoteGATTCharacteristicLike {
  uuid: string;
  properties: { write?: boolean; writeWithoutResponse?: boolean; notify?: boolean };
  writeValue?(value: BufferSource): Promise<void>;
  writeValueWithoutResponse?(value: BufferSource): Promise<void>;
  writeValueWithResponse?(value: BufferSource): Promise<void>;
  startNotifications(): Promise<BluetoothRemoteGATTCharacteristicLike>;
  addEventListener(type: string, listener: (e: Event) => void): void;
}

interface GattServerLike {
  getPrimaryService(uuid: string): Promise<{
    getCharacteristics(): Promise<BluetoothRemoteGATTCharacteristicLike[]>;
  }>;
}

interface BluetoothDeviceLike {
  name?: string;
  gatt?: {
    connected: boolean;
    connect(): Promise<GattServerLike>;
    disconnect(): void;
  };
  addEventListener(type: string, listener: () => void): void;
}

const BLE_SERVICE_UUIDS = [
  "0000fff0-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
];

const READ_POLL_STEP_MS = 10;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, ms);
  });
}

export function isWebBluetoothSupported(): boolean {
  return typeof navigator !== "undefined" && "bluetooth" in navigator;
}

export async function writeBleCharacteristic(
  ch: BluetoothRemoteGATTCharacteristicLike,
  payload: BufferSource,
): Promise<void> {
  const preferWithoutResponse =
    Boolean(ch.properties.writeWithoutResponse) || !ch.properties.write;

  if (preferWithoutResponse && typeof ch.writeValueWithoutResponse === "function") {
    try {
      await ch.writeValueWithoutResponse(payload);
      return;
    } catch {
      // Fall back to writeValueWithResponse / writeValue if adapter rejects writeWithoutResponse
    }
  }

  if (ch.properties.write && typeof ch.writeValueWithResponse === "function") {
    await ch.writeValueWithResponse(payload);
    return;
  }

  if (typeof ch.writeValueWithoutResponse === "function") {
    await ch.writeValueWithoutResponse(payload);
    return;
  }

  if (typeof ch.writeValue === "function") {
    await ch.writeValue(payload);
    return;
  }

  throw new Error("BLE-характеристика не поддерживает запись команд");
}

/**
 * ELM327 over BLE (Vgate iCar Pro / Viecar / OBDLink CX) exposed through the
 * same ObdTransport contract as WebSerialTransport so Elm327Client and
 * PollingController stay transport-agnostic.
 */
export class BleTransport implements ObdTransport {
  private readonly decoder = new TextDecoder();
  private readonly encoder = new TextEncoder();
  private readonly connectionListeners = new Set<(connected: boolean) => void>();

  private device: BluetoothDeviceLike | null = null;
  private deviceListenerAttached = false;
  private writeChar: BluetoothRemoteGATTCharacteristicLike | null = null;
  private connected = false;
  private rxBuffer = "";

  static isSupported(): boolean {
    return isWebBluetoothSupported();
  }

  getDeviceName(): string | null {
    return this.device?.name ?? null;
  }

  isConnected(): boolean {
    return this.connected;
  }

  subscribeConnection(listener: (connected: boolean) => void): () => void {
    this.connectionListeners.add(listener);
    listener(this.connected);
    return () => {
      this.connectionListeners.delete(listener);
    };
  }

  async connect(_baudRate: number): Promise<void> {
    if (this.connected) {
      return;
    }
    if (!isWebBluetoothSupported()) {
      throw new Error("Web Bluetooth API не поддерживается в этом браузере");
    }

    const btApi = (
      navigator as unknown as {
        bluetooth: { requestDevice(opts: unknown): Promise<BluetoothDeviceLike> };
      }
    ).bluetooth;

    // Reconnect to an already granted device without requiring a user gesture
    let device = this.device;
    const canReuseDevice = Boolean(device?.gatt);
    if (!device || !canReuseDevice) {
      device = await btApi.requestDevice({
        acceptAllDevices: true,
        optionalServices: BLE_SERVICE_UUIDS,
      });
      this.device = device;
    }
    if (!this.deviceListenerAttached) {
      this.deviceListenerAttached = true;
      device.addEventListener("gattserverdisconnected", () => {
        this.rxBuffer = "";
        this.setConnected(false);
      });
    }

    let server = await device.gatt?.connect();
    if (!server) {
      throw new Error("GATT-сервер недоступен");
    }

    let writeChar: BluetoothRemoteGATTCharacteristicLike | null = null;
    let notifyChar: BluetoothRemoteGATTCharacteristicLike | null = null;

    for (const uuid of BLE_SERVICE_UUIDS) {
      try {
        const service = await server.getPrimaryService(uuid);
        const chars = await service.getCharacteristics();
        for (const ch of chars) {
          if (ch.properties.writeWithoutResponse || ch.properties.write) {
            if (
              !writeChar ||
              (!writeChar.properties.writeWithoutResponse &&
                ch.properties.writeWithoutResponse)
            ) {
              writeChar = ch;
            }
          }
          if (!notifyChar && ch.properties.notify) {
            notifyChar = ch;
          }
        }
        if (writeChar && notifyChar) break;
      } catch {
        // Try next standard ELM327 BLE GATT service UUID
      }
    }

    if (!writeChar || !notifyChar) {
      throw new Error("Не найден UART-профиль ELM327 на BLE-адаптере");
    }

    this.writeChar = writeChar;
    await notifyChar.startNotifications();
    notifyChar.addEventListener("characteristicvaluechanged", (ev: Event) => {
      const target = ev.target as unknown as { value?: DataView };
      if (!target?.value) return;
      this.rxBuffer += this.decoder.decode(target.value);
    });

    this.rxBuffer = "";
    this.setConnected(true);
  }

  async disconnect(): Promise<void> {
    const device = this.device;
    this.rxBuffer = "";
    this.writeChar = null;
    try {
      device?.gatt?.disconnect();
    } catch {
      // Ignore GATT disconnect cleanup error
    }
    this.setConnected(false);
  }

  async write(command: string): Promise<void> {
    const writeChar = this.writeChar;
    if (!this.connected || !writeChar) {
      throw new Error("BLE-адаптер ELM327 не подключён");
    }
    const payload = command.endsWith("\r") ? command : `${command}\r`;
    await writeBleCharacteristic(writeChar, this.encoder.encode(payload));
  }

  async readUntilPrompt(prompt = ">", timeoutMs = 1000): Promise<string> {
    const deadline = Date.now() + timeoutMs;
    while (true) {
      const promptIndex = this.rxBuffer.indexOf(prompt);
      if (promptIndex !== -1) {
        const result = this.rxBuffer.slice(0, promptIndex + 1);
        this.rxBuffer = this.rxBuffer.slice(promptIndex + 1);
        return result;
      }
      if (!this.connected) {
        throw new Error("BLE-устройство отключено");
      }
      if (Date.now() >= deadline) {
        throw new Error(`Таймаут ожидания ответа адаптера (${timeoutMs} мс)`);
      }
      await sleep(READ_POLL_STEP_MS);
    }
  }

  private setConnected(next: boolean): void {
    if (this.connected === next) {
      return;
    }
    this.connected = next;
    for (const listener of this.connectionListeners) {
      listener(next);
    }
  }
}
