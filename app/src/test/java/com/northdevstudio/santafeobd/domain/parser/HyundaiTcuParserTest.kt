package com.northdevstudio.santafeobd.domain.parser

import com.northdevstudio.santafeobd.domain.model.GearState
import com.northdevstudio.santafeobd.domain.model.TcuConfig
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class HyundaiTcuParserTest {

    @Test
    fun `parses multi-frame 7E9 response for ATF and gear`() {
        // Payload 20 bytes: [0]=61, [1]=02, ..., [6]=04 (D4), ..., [10]=82 (90°C)
        val raw = """
            7E9101461021A045064
            7E92104804201823C00
            7E92200000000000000
        """.trimIndent()

        val result = HyundaiTcuParser.parse(raw, TcuConfig())!!
        assertEquals(90, result.atfTempC)
        assertEquals(GearState.D4, result.gear)
    }

    @Test
    fun `parses P, R, N and custom UDS 22 response offsets`() {
        val customConfig = TcuConfig(
            header = "7E1",
            pid = "220102",
            atfByteIndex = 5,
            atfOffset = -40,
            gearByteIndex = 4
        )
        // [0]=62 [1]=01 [2]=02 [3]=00 [4]=07 (R) [5]=8C (140-40=100°C)
        val rawR = "7E90662010200078C00"
        val resR = HyundaiTcuParser.parse(rawR, customConfig)!!
        assertEquals(100, resR.atfTempC)
        assertEquals(GearState.R, resR.gear)

        // [4]=00 (P)
        val rawP = "7E90662010200005000"
        assertEquals(GearState.P, HyundaiTcuParser.parse(rawP, customConfig)?.gear)

        // [4]=08 (N)
        val rawN = "7E90662010200085000"
        assertEquals(GearState.N, HyundaiTcuParser.parse(rawN, customConfig)?.gear)
    }

    @Test
    fun `returns null on negative response 7F`() {
        assertNull(HyundaiTcuParser.parse("7E9037F2112000000", TcuConfig()))
    }
}
