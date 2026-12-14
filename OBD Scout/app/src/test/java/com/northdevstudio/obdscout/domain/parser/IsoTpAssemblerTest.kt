package com.northdevstudio.obdscout.domain.parser

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class IsoTpAssemblerTest {

    @Test
    fun assembleSingleFrame_7E8_spaced() {
        val raw = "7E8 06 41 00 BE 3E A8 13"
        val payload = IsoTpAssembler.assemble(raw, "7E8")
        assertNotNull(payload)
        assertArrayEquals(
            byteArrayOf(0x41, 0x00, 0xBE.toByte(), 0x3E, 0xA8.toByte(), 0x13),
            payload
        )
    }

    @Test
    fun assembleSingleFrame_7E8_compactAts0WithPadding() {
        val raw = "7E803410564AAAAAAAA"
        val payload = IsoTpAssembler.assemble(raw, "7E8")
        assertNotNull(payload)
        assertArrayEquals(
            byteArrayOf(0x41, 0x05, 0x64),
            payload
        )
    }

    @Test
    fun assembleMultiFrame_20Bytes_7E9_spaced() {
        val raw = """
            7E9 10 14 61 02 00 01 02 03
            7E9 21 04 05 06 07 08 09 0A
            7E9 22 0B 0C 0D 0E 0F 10 11
        """.trimIndent()

        val payload = IsoTpAssembler.assemble(raw, "7E9")
        assertNotNull(payload)
        assertEquals(20, payload!!.size)
        val expected = byteArrayOf(
            0x61, 0x02, 0x00, 0x01, 0x02, 0x03,
            0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0A,
            0x0B, 0x0C, 0x0D, 0x0E, 0x0F, 0x10, 0x11
        )
        assertArrayEquals(expected, payload)
    }

    @Test
    fun assembleMultiFrame_7E9_compactAts0AndTrimsPadding() {
        val raw = """
            7E91012610200010203
            7E9210405060708090A
            7E9220B0C0D0E0FAAAA
        """.trimIndent()

        val payload = IsoTpAssembler.assemble(raw, "7E9")
        assertNotNull(payload)
        assertEquals(18, payload!!.size)
        val expected = byteArrayOf(
            0x61, 0x02, 0x00, 0x01, 0x02, 0x03,
            0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0A,
            0x0B, 0x0C, 0x0D, 0x0E, 0x0F
        )
        assertArrayEquals(expected, payload)
    }

    @Test
    fun assembleColonFormat_withAndWithoutLengthHeader() {
        val rawWithLen = """
            014
            0: 61 02 00 01 02 03
            1: 04 05 06 07 08 09 0A
            2: 0B 0C 0D 0E 0F 10 11
        """.trimIndent()

        val payloadWithLen = IsoTpAssembler.assemble(rawWithLen)
        assertNotNull(payloadWithLen)
        assertEquals(20, payloadWithLen!!.size)
        assertEquals(0x61, payloadWithLen[0].toInt() and 0xFF)
        assertEquals(0x11, payloadWithLen[19].toInt() and 0xFF)

        val rawNoSpaces = """
            0:610200010203
            1:0405060708090A
            2:0B0C0D0E0F1011
        """.trimIndent()
        val payloadNoSpaces = IsoTpAssembler.assemble(rawNoSpaces)
        assertArrayEquals(payloadWithLen, payloadNoSpaces)
    }

    @Test
    fun assemblePlainHex_withoutCanHeader() {
        assertArrayEquals(
            byteArrayOf(0x41, 0x05, 0x64),
            IsoTpAssembler.assemble("41 05 64")
        )
        assertArrayEquals(
            byteArrayOf(0x41, 0x05, 0x64),
            IsoTpAssembler.assemble("410564")
        )
    }

    @Test
    fun assembleFiltersTargetCanId_andSkipsResponsePending7F78() {
        val raw = """
            7E8 06 41 00 BE 3E A8 13
            7E9 03 7F 21 78
            7E9 04 61 02 00 07
        """.trimIndent()

        val payload7E9 = IsoTpAssembler.assemble(raw, "7E9")
        assertNotNull(payload7E9)
        assertArrayEquals(byteArrayOf(0x61, 0x02, 0x00, 0x07), payload7E9)

        assertNull(IsoTpAssembler.assemble(raw, "7EA"))
    }

    @Test
    fun formatIndexedBytes_formatsHexIndices() {
        val formatted = IsoTpAssembler.formatIndexedBytes(
            byteArrayOf(0x61, 0x02, 0x00, 0xFF.toByte())
        )
        assertEquals("[00]=61 [01]=02 [02]=00 [03]=FF", formatted)
    }

    @Test
    fun assemble_returnsNullForNoDataOrIncompleteMultiFrame() {
        assertNull(IsoTpAssembler.assemble("SEARCHING...\nNO DATA"))
        assertNull(IsoTpAssembler.assemble("7E9 10 14 61 02 00 01 02 03", "7E9"))
    }

    @Test
    fun assembleAll_groupsPayloadsByRespondingCanId() {
        val raw = """
            7EA 03 62 F1 90
            7D9 04 7F 22 31 00
        """.trimIndent()

        val results = IsoTpAssembler.assembleAll(raw)
        assertEquals(listOf("7EA", "7D9"), results.map { it.canId })
        assertArrayEquals(byteArrayOf(0x62, 0xF1.toByte(), 0x90.toByte()), results[0].payload)
        assertArrayEquals(byteArrayOf(0x7F, 0x22, 0x31, 0x00), results[1].payload)
    }

    @Test
    fun assembleColonFormat_rejectsTruncatedBody() {
        val raw = """
            00A
            0: 61 02 00 01
        """.trimIndent()
        assertNull(IsoTpAssembler.assemble(raw))
    }

    @Test
    fun assembleMultiFrame_dropsAssemblyAfterSequenceBreak() {
        val raw = """
            7E8 10 0A 62 01 02 03 04 05
            7E8 23 06 07 08 09 0A
            7E8 21 0B 0C 0D 0E
        """.trimIndent()
        assertNull(IsoTpAssembler.assemble(raw, "7E8"))
    }
}
