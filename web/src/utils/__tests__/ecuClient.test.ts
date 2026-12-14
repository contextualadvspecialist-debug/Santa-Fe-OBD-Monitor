import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_TELEMETRY_STATE } from "../../domain/model/defaults";
import type { TelemetryState } from "../../domain/model/types";
import type { TelemetryData } from "../../types/dashboard";
import type { EngineHoursTick } from "../../domain/hours/EngineHoursTracker";
import { EcuObdClient, mapSnapshotToPatch } from "../ecuClient";

class FakeWebSocket {
  static last: FakeWebSocket | null = null;
  url: string;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.last = this;
  }

  close(): void {}

  emitOpen(): void {
    this.onopen?.();
  }

  emitMessage(payload: unknown): void {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

function createClient() {
  const patches: Partial<TelemetryData>[] = [];
  const ticks: EngineHoursTick[] = [];
  const client = new EcuObdClient({
    onTelemetry: (patch) => patches.push(patch),
    onConnectionChange: () => {},
    onHoursTick: (tick) => ticks.push(tick),
  });
  return { client, patches, ticks };
}

function connectedSnapshot(patch: Partial<TelemetryState>): TelemetryState {
  return {
    ...DEFAULT_TELEMETRY_STATE,
    connectionState: { kind: "Connected" },
    ...patch,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("mapSnapshotToPatch", () => {
  it("maps TCU gear number when selector is unknown and maps manual M selector to D", () => {
    const gearOnly = mapSnapshotToPatch(
      connectedSnapshot({ selector: "—", gear: "4", rpm: 1500, speedKmh: 60 }),
    );
    expect(gearOnly?.gear).toBe(4);
    expect(gearOnly?.selector).toBe("D");

    const manual = mapSnapshotToPatch(
      connectedSnapshot({ selector: "M", gear: "3" }),
    );
    expect(manual?.selector).toBe("D");
    expect(manual?.gear).toBe(3);

    const drive = mapSnapshotToPatch(
      connectedSnapshot({ selector: "D", gear: "5" }),
    );
    expect(drive?.selector).toBe("D");
    expect(drive?.gear).toBe(5);
  });

  it("zeros rpm/speed in ACC standby even when ECU fields are null", () => {
    const patch = mapSnapshotToPatch(
      connectedSnapshot({
        isAccStandby: true,
        rpm: null,
        speedKmh: null,
        obdVoltageV: 12.5,
      }),
    );
    expect(patch?.rpm).toBe(0);
    expect(patch?.speedKmh).toBe(0);
    expect(patch?.obdVoltage).toBe(12.5);
  });
});

describe("EcuObdClient ACC standby and watchdog state", () => {
  it("tracks ACC standby from ELM snapshots and clears it on normal connected frame", () => {
    const { client, patches } = createClient();
    const fakeLink = {
      kind: "elm" as const,
      source: "serial" as const,
      adapterName: "USB ELM327",
      transport: {},
      elm: { resetHeaderCache: () => {} },
      controller: { stop: () => {} },
      unsubscribe: () => {},
    };
    const internal = client as unknown as {
      link: unknown;
      handleElmSnapshot: (link: unknown, snapshot: TelemetryState) => void;
    };
    internal.link = fakeLink;

    internal.handleElmSnapshot(
      fakeLink,
      connectedSnapshot({
        isAccStandby: true,
        rpm: null,
        speedKmh: null,
        obdVoltageV: 12.4,
      }),
    );
    expect(client.isAccStandby()).toBe(true);
    expect(client.getLastFrameAt()).not.toBeNull();
    expect(patches.at(-1)).toMatchObject({ rpm: 0, speedKmh: 0, obdVoltage: 12.4 });

    internal.handleElmSnapshot(
      fakeLink,
      connectedSnapshot({ isAccStandby: false, rpm: 900, coolantTempC: 82 }),
    );
    expect(client.isAccStandby()).toBe(false);
    expect(patches.at(-1)).toMatchObject({ rpm: 900, coolantTempC: 82 });
  });

  it("markBridgeActive updates lastFrameAt and markStreamStale clears it and flags error", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T10:00:00Z"));
    const { client } = createClient();

    client.markBridgeActive();
    expect(client.getConnectionState().status).toBe("connected");
    const firstAt = client.getLastFrameAt();
    expect(firstAt).not.toBeNull();

    vi.setSystemTime(new Date("2026-12-14T10:00:04Z"));
    client.markBridgeActive();
    expect(client.getLastFrameAt()).toBeGreaterThan(firstAt ?? 0);

    client.markStreamStale("Потерян поток данных от ЭБУ (> 5 с). Показания сброшены.");
    expect(client.getLastFrameAt()).toBeNull();
    expect(client.getConnectionState().status).toBe("error");
  });
});

describe("EcuObdClient WebSocket bridge", () => {
  it("emits bridge hours ticks with runTimeSec null and keeps last known live fields on partial frames", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const { client, patches, ticks } = createClient();

    const connecting = client.connectWebSocket("ws://127.0.0.1:8787/obd");
    await Promise.resolve();
    await Promise.resolve();
    const ws = FakeWebSocket.last;
    expect(ws).not.toBeNull();
    ws?.emitOpen();
    await connecting;

    ws?.emitMessage({ rpm: 900, speedKmh: 0, coolantTempC: 80 });
    expect(ticks).toHaveLength(1);
    expect(ticks[0]).toMatchObject({
      rpm: 900,
      speedKmh: 0,
      coolantTempC: 80,
      runTimeSec: null,
    });

    ws?.emitMessage({ speedKmh: 50 });
    expect(ticks).toHaveLength(2);
    expect(ticks[1]).toMatchObject({
      rpm: 900,
      speedKmh: 50,
      coolantTempC: 80,
      runTimeSec: null,
    });
    expect(patches).toContainEqual({ speedKmh: 50 });

    ws?.emitMessage({ obdVoltage: 13.8 });
    expect(ticks).toHaveLength(3);
    expect(ticks[2]).toMatchObject({ rpm: 900, speedKmh: 50, coolantTempC: 80 });
  });

  it("does not emit a bridge hours tick before rpm is known", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const { client, ticks, patches } = createClient();

    const connecting = client.connectWebSocket("ws://127.0.0.1:8787/obd");
    await Promise.resolve();
    await Promise.resolve();
    const ws = FakeWebSocket.last;
    ws?.emitOpen();
    await connecting;

    ws?.emitMessage({ obdVoltage: 12.6, coolantTempC: 70, speedKmh: null });
    ws?.emitMessage({ rpm: null, speedKmh: 30 });
    expect(ticks).toHaveLength(0);
    expect(patches.length).toBeGreaterThan(0);
  });
});
