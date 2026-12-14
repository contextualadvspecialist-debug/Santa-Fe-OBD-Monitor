package com.northdevstudio.santafeobd.domain.parser

import com.northdevstudio.santafeobd.domain.model.GearState
import kotlin.math.abs

/**
 * Fallback gear estimation using RPM / Speed ratio for Hyundai Santa Fe III 2.4 4WD (A6MF1).
 * Effective only when speed > 5 km/h and TCU 7E1 did not report a known gear.
 */
object GearEstimator {

    private val gearRatiosRpmPerKmh = listOf(
        GearState.D1 to 112.0,
        GearState.D2 to 70.0,
        GearState.D3 to 48.0,
        GearState.D4 to 36.8,
        GearState.D5 to 26.5,
        GearState.D6 to 20.5
    )

    fun estimate(rpm: Int?, speedKmh: Int?): GearState {
        if (rpm == null || speedKmh == null) return GearState.Unknown
        if (speedKmh <= 5 || rpm < 600) return GearState.Unknown

        val currentRatio = rpm.toDouble() / speedKmh.toDouble()
        val best = gearRatiosRpmPerKmh.minByOrNull { (_, target) ->
            abs(currentRatio - target) / target
        } ?: return GearState.Unknown

        val relativeError = abs(currentRatio - best.second) / best.second
        // 22% tolerance accounts for unlocked torque converter slip during acceleration
        return if (relativeError <= 0.22) best.first else GearState.Unknown
    }
}
