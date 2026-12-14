import { describe, expect, it } from "vitest";
import { GearEstimator } from "../GearEstimator";

describe("GearEstimator", () => {
  it("estimates gears 1-6 for A6MF1 Santa Fe III ratios", () => {
    expect(GearEstimator.estimate(2880, 60)).toBe("3");
    expect(GearEstimator.estimate(2650, 100)).toBe("5");
    expect(GearEstimator.estimate(2460, 120)).toBe("6");
  });

  it("returns dash at stationary/crawl speed or invalid inputs", () => {
    expect(GearEstimator.estimate(800, 4)).toBe("—");
    expect(GearEstimator.estimate(500, 30)).toBe("—");
    expect(GearEstimator.estimate(null, 50)).toBe("—");
  });

  it("returns dash when ratio falls outside 22% tolerance", () => {
    expect(GearEstimator.estimate(6000, 10)).toBe("—");
  });
});
