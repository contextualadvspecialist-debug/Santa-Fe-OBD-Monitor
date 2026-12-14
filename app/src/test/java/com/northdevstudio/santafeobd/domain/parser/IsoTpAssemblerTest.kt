package com.northdevstudio.santafeobd.domain.parser

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class IsoTpAssemblerTest {

    @Test
    fun `assembles single frame 7E8 response without spaces`() {
        val raw = "7E804410C1AF80000"
        val payload = IsoTpAssembler.assemble(raw, expectedCanId = "7E8")
        assertArrayEquals(
            byteArrayOf(0x41, 0x0C, 0x1A, 0xF8.toByte()),
            payload
        )
    }

    @Test
    fun `assembles single frame 7E8 response with spaces`() {
        val raw = "7E8 03 41 05 82 00 00 00 00"
        val payload = IsoTpAssembler.assemble(raw, expectedCanId = "7E8")
        assertArrayEquals(
            byteArrayOf(0x41, 0x05, 0x82.toByte()),
            payload
        )
    }

    @Test
    fun `assembles multi-frame ISO-TP 7E9 response and ignores 7E8 frames`() {
        val raw = """
            7E8037F2112000000
            7E9101461021A045064
            7E92104804201823C00
            7E92200000000000000
        """.trimIndent()

        val payload = IsoTpAssembler.assemble(raw, expectedCanId = "7E9")!!
        assertEquals(20, payload.size)
        assertEquals(0x61, payload[0].toInt() and 0xFF)
        assertEquals(0x02, payload[1].toInt() and 0xFF)
        assertEquals(0x04, payload[6].toInt() and 0xFF)
        assertEquals(0x82, payload[10].toInt() and 0xFF)
    }

    @Test
    fun `assembles colon formatted multi-frame response`() {
        val raw = "014\r0:61021A045064\r1:04804201823C00\r2:00000000000000"
        val payload = IsoTpAssembler.assemble(raw)!!
        assertEquals(20, payload.size)
        assertEquals(0x61, payload[0].toInt() and 0xFF)
        assertEquals(0x04, payload[6].toInt() and 0xFF)
        assertEquals(0x82, payload[10].toInt() and 0xFF)
    }

    @Test
    fun `assembles headerless single hex response`() {
        val payload = IsoTpAssembler.assemble("410C1AF8")
        assertArrayEquals(
            byteArrayOf(0x41, 0x0C, 0x1A, 0xF8.toByte()),
            payload
        )
    }

    @Test
    fun `returns null for ELM327 text tokens`() {
        assertNull(IsoTpAssembler.assemble("NO DATA"))
        assertNull(IsoTpAssembler.assemble("OK"))
        assertNull(IsoTpAssembler.assemble("?"))
        assertNull(IsoTpAssembler.assemble("   "))
    }

    @Test
    fun `formats indexed bytes for terminal`() {
        val formatted = IsoTpAssembler.formatIndexedBytes(
            byteArrayOf(0x61, 0x02, 0x82.toByte())
        )
        assertEquals("[00]=61 [01]=02 [02]=82", formatted)
    }
}
