import type { GearState } from "../model/types";

interface GearRatioEntry {
  readonly gear: GearState;
  readonly ratio: number;
}

const GEAR_RATIOS_RPM_PER_KMH: ReadonlyArray<GearRatioEntry> = [
  { gear: "1", ratio: 112.0 },
  { gear: "2", ratio: 70.0 },
  { gear: "3", ratio: 48.0 },
  { gear: "4", ratio: 36.8 },
  { gear: "5", ratio: 26.5 },
  { gear: "6", ratio: 20.5 },
];

/**
 * Fallback gear estimation using RPM / Speed ratio for Hyundai Santa Fe III 2.4 4WD (A6MF1).
 * Effective only when speed > 5 km/h and TCU 7E1 did not report a known gear.
 */
export const GearEstimator = {
  estimate(rpm: number | null, speedKmh: number | null): GearState {
    if (rpm === null || speedKmh === null) {
      return "—";
    }
    if (speedKmh <= 5 || rpm < 600) {
      return "—";
    }

    const currentRatio = rpm / speedKmh;
    let bestEntry: GearRatioEntry | null = null;
    let bestError = Number.POSITIVE_INFINITY;

    for (const entry of GEAR_RATIOS_RPM_PER_KMH) {
      const err = Math.abs(currentRatio - entry.ratio) / entry.ratio;
      if (err < bestError) {
        bestError = err;
        bestEntry = entry;
      }
    }

    if (bestEntry === null) {
      return "—";
    }
    // 22% tolerance accounts for unlocked torque converter slip during acceleration
    return bestError <= 0.22 ? bestEntry.gear : "—";
  },
};
