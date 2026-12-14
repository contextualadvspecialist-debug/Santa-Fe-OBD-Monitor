package com.northdevstudio.santafeobd.domain.parser

import com.northdevstudio.santafeobd.domain.model.GearState
import org.junit.Assert.assertEquals
import org.junit.Test

class GearEstimatorTest {

    @Test
    fun `returns Unknown when stationary or invalid inputs`() {
        assertEquals(GearState.Unknown, GearEstimator.estimate(800, 0))
        assertEquals(GearState.Unknown, GearEstimator.estimate(1200, 5))
        assertEquals(GearState.Unknown, GearEstimator.estimate(null, 60))
    }

    @Test
    fun `estimates gears D1 through D6 from RPM to speed ratio`() {
        assertEquals(GearState.D1, GearEstimator.estimate(2240, 20))
        assertEquals(GearState.D2, GearEstimator.estimate(2100, 30))
        assertEquals(GearState.D3, GearEstimator.estimate(2400, 50))
        assertEquals(GearState.D4, GearEstimator.estimate(2208, 60))
        assertEquals(GearState.D5, GearEstimator.estimate(2385, 90))
        assertEquals(GearState.D6, GearEstimator.estimate(2255, 110))
    }
}
