package com.northdevstudio.santafeobd.domain.parser

import java.util.Locale

object IsoTpAssembler {

    private val HEX_REGEX = Regex("^[0-9A-F]+$")

    /**
     * Assembles clean OBD/UDS payload bytes (without CAN ID or ISO-TP PCI header bytes).
     * Supports 11-bit CAN frames with ATH1 (single-frame and multi-frame 10 xx / 21 / 22),
     * ELM327 colon-formatted multi-frame responses (0: / 1: / 2:), and headerless hex strings.
     */
    fun assemble(rawResponse: String, expectedCanId: String? = null): ByteArray? {
        val lines = rawResponse
            .replace("\r\n", "\n")
            .replace('\r', '\n')
            .lineSequence()
            .map { it.replace(" ", "").trim().uppercase(Locale.US) }
            .filter { it.isNotEmpty() }
            .toList()

        if (lines.isEmpty()) return null

        if (lines.any { it.contains(':') }) {
            return assembleColonFormat(lines)
        }

        val framedLines = lines.mapNotNull { parseCan11BitFrame(it) }
        if (framedLines.isNotEmpty()) {
            val targetId = expectedCanId?.trim()?.uppercase(Locale.US)
            val selectedFrames = if (targetId != null) {
                framedLines.filter { it.canId == targetId }
            } else {
                val firstId = framedLines.first().canId
                framedLines.filter { it.canId == firstId }
            }
            if (selectedFrames.isEmpty()) return null
            return assembleIsoTpFrames(selectedFrames.map { it.data })
        }

        val singleHex = lines.first()
        if (singleHex.length >= 4 && singleHex.length % 2 == 0 && HEX_REGEX.matches(singleHex)) {
            return hexToBytes(singleHex)
        }

        return null
    }

    /**
     * Formats payload bytes as indexed hex pairs for terminal calibration:
     * "[00]=61 [01]=02 [02]=1A ..."
     */
    fun formatIndexedBytes(payload: ByteArray): String {
        return payload.indices.joinToString(" ") { idx ->
            val value = payload[idx].toInt() and 0xFF
            String.format(Locale.US, "[%02d]=%02X", idx, value)
        }
    }

    private data class CanFrame(val canId: String, val data: ByteArray)

    private fun parseCan11BitFrame(line: String): CanFrame? {
        // 3 hex chars for 11-bit CAN ID (e.g., 7E8/7E9) + 1..8 data bytes (2..16 hex chars)
        if (line.length < 5 || line.length > 19 || line.length % 2 == 0) return null
        if (!HEX_REGEX.matches(line)) return null

        val canId = line.substring(0, 3)
        val dataHex = line.substring(3)
        return CanFrame(canId = canId, data = hexToBytes(dataHex))
    }

    private fun assembleIsoTpFrames(frames: List<ByteArray>): ByteArray? {
        if (frames.isEmpty()) return null

        val firstFrame = frames.first()
        if (firstFrame.isEmpty()) return null

        val pciType = firstFrame[0].toInt() and 0xF0

        // 0x00: Single Frame (SF), lower nibble holds payload length (1..7)
        if (pciType == 0x00) {
            val length = firstFrame[0].toInt() and 0x0F
            if (length <= 0 || firstFrame.size < 1 + length) return null
            return firstFrame.copyOfRange(1, 1 + length)
        }

        // 0x10: First Frame (FF), 12-bit total length in [0] low nibble + [1]
        if (pciType == 0x10) {
            if (firstFrame.size < 3) return null
            val totalLength = ((firstFrame[0].toInt() and 0x0F) shl 8) or (firstFrame[1].toInt() and 0xFF)
            if (totalLength <= 0 || totalLength > 4095) return null

            val buffer = ArrayList<Byte>(totalLength)
            for (i in 2 until firstFrame.size) {
                buffer.add(firstFrame[i])
            }

            // 0x20: Consecutive Frames (CF), payload starts at index 1
            for (frameIdx in 1 until frames.size) {
                val frame = frames[frameIdx]
                if (frame.size < 2) continue
                val framePci = frame[0].toInt() and 0xF0
                if (framePci == 0x20) {
                    for (i in 1 until frame.size) {
                        buffer.add(frame[i])
                    }
                }
            }

            val finalSize = minOf(totalLength, buffer.size)
            if (finalSize == 0) return null
            return ByteArray(finalSize) { buffer[it] }
        }

        return null
    }

    private fun assembleColonFormat(lines: List<String>): ByteArray? {
        var declaredLength: Int? = null
        val chunks = ArrayList<ByteArray>()

        for (line in lines) {
            val colonIdx = line.indexOf(':')
            if (colonIdx == -1) {
                if (line.length in 2..4 && HEX_REGEX.matches(line)) {
                    declaredLength = line.toIntOrNull(16)
                }
            } else {
                val seqPart = line.substring(0, colonIdx)
                seqPart.toIntOrNull(16) ?: continue
                val hexPart = line.substring(colonIdx + 1)
                if (hexPart.length >= 2 && hexPart.length % 2 == 0 && HEX_REGEX.matches(hexPart)) {
                    chunks.add(hexToBytes(hexPart))
                }
            }
        }

        if (chunks.isEmpty()) return null

        val result = ArrayList<Byte>()
        for (bytes in chunks) {
            for (b in bytes) result.add(b)
        }

        val finalSize = declaredLength?.let { minOf(it, result.size) } ?: result.size
        if (finalSize <= 0) return null
        return ByteArray(finalSize) { result[it] }
    }

    private fun hexToBytes(hex: String): ByteArray {
        val len = hex.length / 2
        val out = ByteArray(len)
        for (i in 0 until len) {
            val hi = Character.digit(hex[i * 2], 16)
            val lo = Character.digit(hex[i * 2 + 1], 16)
            out[i] = ((hi shl 4) or lo).toByte()
        }
        return out
    }
}
