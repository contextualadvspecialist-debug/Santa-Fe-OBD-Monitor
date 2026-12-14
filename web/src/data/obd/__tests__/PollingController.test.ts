import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_TCU_CONFIG } from "../../../domain/model/defaults";
import { Elm327Client } from "../Elm327Client";
import { PollingController } from "../PollingController";
import type { ObdTransport } from "../../transport/ObdTransport";

class ScriptedTransport implements ObdTransport {
  private connected = false;
  private lastCommand = "";
  public state = { rpm: 900, ecuVoltageV: 14.0, atrvV: 13.8 };
  public engineOff = false;
  public connectCount = 0;
  public disconnectCount = 0;
  public disconnectGate: Promise<void> | null = null;

  async connect(): Promise<void> {
    this.connectCount += 1;
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    this.disconnectCount += 1;
    if (this.disconnectGate) {
      await this.disconnectGate;
    }
    this.connected = false;
  }

  isConnected(): boolean {
    return this.connected;
  }

  subscribeConnection(listener: (connected: boolean) => void): () => void {
    listener(this.connected);
    return () => {};
  }

  async write(command: string): Promise<void> {
    this.lastCommand = command.trim().toUpperCase();
  }

  async readUntilPrompt(): Promise<string> {
    const cmd = this.lastCommand;
    if (cmd === "ATRV") {
      return `${this.state.atrvV}V>`;
    }
    if (cmd.startsWith("AT")) {
      return "OK>";
    }
    if (cmd === "010C") {
      if (this.engineOff) {
        return "NO DATA>";
      }
      const raw = Math.round(this.state.rpm * 4);
      const hi = ((raw >> 8) & 0xff).toString(16).toUpperCase().padStart(2, "0");
      const lo = (raw & 0xff).toString(16).toUpperCase().padStart(2, "0");
      return `7E8 04 41 0C ${hi} ${lo} 00 00 00>`;
    }
    if (cmd === "010D") {
      if (this.engineOff) {
        return "NO DATA>";
      }
      return "7E8 03 41 0D 00 00 00 00 00>";
    }
    if (cmd === "0105") {
      return "7E8 03 41 05 82 00 00 00 00>";
    }
    if (cmd === "011F") {
      return "7E8 04 41 1F 00 0A 00 00 00>";
    }
    if (cmd === "0142") {
      const mv = Math.round(this.state.ecuVoltageV * 1000);
      const hi = ((mv >> 8) & 0xff).toString(16).toUpperCase().padStart(2, "0");
      const lo = (mv & 0xff).toString(16).toUpperCase().padStart(2, "0");
      return `7E8 04 41 42 ${hi} ${lo} 00 00 00>`;
    }
    return "NO DATA>";
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe("PollingController", () => {
  it("captures, preserves and resets minimum crank voltage across engine stop/start", async () => {
    vi.useFakeTimers();
    const transport = new ScriptedTransport();
    const elm = new Elm327Client(() => transport);
    const ticks: Array<{ runTimeSec: number | null }> = [];
    const controller = new PollingController(
      () => transport,
      elm,
      {
        baudRate: 38400,
        enableEcoPids: false,
        tcuConfig: DEFAULT_TCU_CONFIG,
      },
      (tick) => ticks.push(tick),
    );

    controller.start();
    await vi.advanceTimersByTimeAsync(200);
    expect(controller.getTelemetrySnapshot().connectionState.kind).toBe("Connected");
    expect(controller.getTelemetrySnapshot().crankMinVoltageV).toBeCloseTo(14.0, 1);
    expect(ticks.length).toBeGreaterThan(0);

    // Engine stops: crank minimum resets to null
    transport.state.rpm = 0;
    transport.state.ecuVoltageV = 10.5;
    await vi.advanceTimersByTimeAsync(2600);
    expect(controller.getTelemetrySnapshot().rpm).toBe(0);
    expect(controller.getTelemetrySnapshot().crankMinVoltageV).toBeNull();

    // Starter cranks below running threshold (rpm < 300) — dip is captured
    transport.state.rpm = 200;
    transport.state.ecuVoltageV = 10.8;
    await vi.advanceTimersByTimeAsync(2600);
    expect(controller.getTelemetrySnapshot().crankMinVoltageV).toBeCloseTo(10.8, 1);

    // Engine catches and alternator brings voltage up — crank dip is preserved
    transport.state.rpm = 900;
    transport.state.ecuVoltageV = 14.0;
    await vi.advanceTimersByTimeAsync(2600);
    expect(controller.getTelemetrySnapshot().rpm).toBe(900);
    expect(controller.getTelemetrySnapshot().crankMinVoltageV).toBeCloseTo(10.8, 1);

    controller.stop();
    await Promise.resolve();
  });

  it("enters ACC standby when engine PIDs fail but ATRV answers, ticking hours with rpm 0 and pausing 4.5s", async () => {
    vi.useFakeTimers();
    const transport = new ScriptedTransport();
    const elm = new Elm327Client(() => transport);
    const ticks: Array<{ runTimeSec: number | null }> = [];
    const controller = new PollingController(
      () => transport,
      elm,
      {
        baudRate: 38400,
        enableEcoPids: false,
        tcuConfig: DEFAULT_TCU_CONFIG,
      },
      (tick) => ticks.push(tick),
    );

    controller.start();
    await vi.advanceTimersByTimeAsync(200);
    expect(controller.getTelemetrySnapshot().connectionState.kind).toBe("Connected");
    expect(controller.getTelemetrySnapshot().isAccStandby).toBe(false);

    transport.engineOff = true;
    transport.state.atrvV = 12.4;
    await vi.advanceTimersByTimeAsync(100);
    expect(controller.getTelemetrySnapshot().isAccStandby).toBe(true);
    expect(controller.getTelemetrySnapshot().rpm).toBeNull();
    expect(controller.getTelemetrySnapshot().obdVoltageV).toBeCloseTo(12.4, 1);
    expect(ticks.at(-1)).toMatchObject({ rpm: 0, runTimeSec: 0 });
    const ticksInStandby = ticks.length;

    // During the 4.5 s ACC pause the transport is not polled again
    await vi.advanceTimersByTimeAsync(4000);
    expect(ticks.length).toBe(ticksInStandby);

    await vi.advanceTimersByTimeAsync(700);
    expect(ticks.length).toBeGreaterThan(ticksInStandby);

    controller.stop();
    await Promise.resolve();
  });

  it("reconnectNow awaits transport disconnect before opening a new connection", async () => {
    vi.useFakeTimers();
    const transport = new ScriptedTransport();
    const elm = new Elm327Client(() => transport);
    const controller = new PollingController(
      () => transport,
      elm,
      {
        baudRate: 38400,
        enableEcoPids: false,
        tcuConfig: DEFAULT_TCU_CONFIG,
      },
    );

    controller.start();
    await vi.advanceTimersByTimeAsync(200);
    expect(transport.connectCount).toBe(1);

    let releaseDisconnect!: () => void;
    transport.disconnectGate = new Promise<void>((resolve) => {
      releaseDisconnect = resolve;
    });

    controller.reconnectNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(transport.disconnectCount).toBe(1);
    expect(transport.connectCount).toBe(1);

    releaseDisconnect();
    transport.disconnectGate = null;
    await vi.advanceTimersByTimeAsync(200);
    expect(transport.connectCount).toBe(2);

    controller.stop();
    await Promise.resolve();
  });
});
