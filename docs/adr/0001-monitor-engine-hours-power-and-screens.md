# ADR-0001: Engine Hours (`011F`), Teyes CC3 USB Power Lifecycle & Confirmed Screen Enhancements

- **Status:** Accepted (2026-12-10)
- **Canonical Specification:** [`.memory/decisions.md`](../../.memory/decisions.md)
- **Domain & Signal Reference:** [`.memory/CONTEXT.md`](../../.memory/CONTEXT.md)

## Summary of Binding Decisions
1. **Engine Hours (`011F` Session Watermark):** Track oil-change hours via ECU `011F` (`run_s`) while `rpm >= 300`, persisting `committedSeconds`, `currentTripMaxRunS`, `currentTripBaseRunS`, `currentTripStartWallMs`/`MonoMs`, and `manualAdjustmentSeconds` every 30–60 s and on disconnect. Handle `±30 s` monotonic tolerance (`SystemClock.elapsedRealtime()`), 18.2 h (`65535`) rollover, `<= 5 s/tick` fallback, manual reset into a Maintenance Log (with optional odometer/note and live-engine rebasing), manual `±` adjustment, JSON backup/restore, and 4 informational metrics (`010D` km, avg speed, idle share, cold runtime `< 60 °C`) without fabricating unmonitored hours.
2. **Teyes CC3 Permanent USB Lifecycle & Parking (`ACC` / `IGN ON`):** USB adapter is permanently connected and powered solely by Teyes CC3 USB port. Android Monitor requires `USB_DEVICE_ATTACHED` auto-start + Foreground Service, clean USB descriptor reconnect on wake (`ACTION_SCREEN_ON` / USB read error), quiet `ACC Standby` (single `010C` ping every 5–10 s + `ATRV` battery guard `< 11.8 V` when ECU returns `NO DATA`), and strict `rpm >= 300` gating on `IGN ON` (closing active trip after 3–5 s at `rpm == 0`).
3. **Confirmed Scout Screen Enhancements:**
   - **Gearbox:** Show TCC lock-up (`7E1 21A0[24] & 0x10`) and converter slip (`21A0[18:19]`) at zero extra bus cost.
   - **Battery:** Apply Hyundai AMS thresholds (`12.5–14.8 V` normal, `< 12.0 V` running warn), display `0142 − ATRV` delta (~0.28 V baseline), and track crank minimum voltage per trip.
   - **DTC:** Strictly read-only polling of `7E0 Mode 03/07` (incl. `P0300–P0304`) and `7E1 Mode 03/07`; no clear-DTC button or Mode `04`.

For full algorithmic rules and edge cases, see [`.memory/decisions.md`](../../.memory/decisions.md).
