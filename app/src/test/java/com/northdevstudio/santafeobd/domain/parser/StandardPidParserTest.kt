package com.northdevstudio.santafeobd.domain.parser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class StandardPidParserTest {

    @Test
    fun `parses RPM from 010C single frame`() {
        // ((0x1A * 256) + 0xF8) / 4 = 6904 / 4 = 1726 RPM
        assertEquals(1726, StandardPidParser.parseRpm("7E804410C1AF80000"))
        // ((0x0C * 256) + 0x80) / 4 = 3200 / 4 = 800 RPM
        assertEquals(800, StandardPidParser.parseRpm("7E804410C0C800000"))
    }

    @Test
    fun `parses speed from 010D single frame`() {
        assertEquals(85, StandardPidParser.parseSpeedKmh("7E803410D55000000"))
        assertEquals(0, StandardPidParser.parseSpeedKmh("7E803410D00000000"))
    }

    @Test
    fun `parses coolant temperature from 0105 single frame`() {
        // 0x82 (130) - 40 = 90°C
        assertEquals(90, StandardPidParser.parseCoolantTempC("7E803410582000000"))
        // 0x00 (0) - 40 = -40°C
        assertEquals(-40, StandardPidParser.parseCoolantTempC("7E803410500000000"))
    }

    @Test
    fun `returns null when PID mismatches or frame is negative`() {
        assertNull(StandardPidParser.parseRpm("7E803410D55000000"))
        assertNull(StandardPidParser.parseSpeedKmh("7E804410C1AF80000"))
        assertNull(StandardPidParser.parseCoolantTempC("7E8037F0112000000"))
        assertNull(StandardPidParser.parseRpm("NO DATA"))
    }
}
