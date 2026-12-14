package com.northdevstudio.obdscout.domain.parser

import java.util.Locale

/**
 * Reassembles clean UDS/OBD payloads (without CAN headers or ISO-TP PCI bytes)
 * from ELM327 responses across ATH1 CAN 11-bit frames, ATH0 colon-indexed frames,
 * and plain unheaded HEX lines.
 */
object IsoTpAssembler {

    private data class CanFrame(val canId: String, val bytes: ByteArray)

    private val STATUS_LINES = setOf(
        "NO DATA",
        "STOPPED",
        "OK",
        "ERROR",
        "?",
        "CAN ERROR",
        "UNABLE TO CONNECT",
        "BUFFER FULL"
    )

    private val COLON_LINE_REGEX = Regex("^([0-9A-Fa-f]{1,2}):\\s*([0-9A-Fa-f\\s]+)$")
    private val COMPACT_HEX_REGEX = Regex("^[0-9A-Fa-f]+$")
    private val THREE_HEX_REGEX = Regex("^[0-9A-Fa-f]{3}$")
    private val TWO_HEX_REGEX = Regex("^[0-9A-Fa-f]{2}$")

    fun assemble(raw: String, targetCanId: String? = null): ByteArray? {
        val lines = normalizeLines(raw)
        if (lines.isEmpty()) return null

        val normalizedTarget = targetCanId?.trim()?.uppercase()

        val colonPayload = tryAssembleColonFrames(lines, normalizedTarget)
        if (colonPayload != null) return colonPayload

        val canFrames = parseCanFrames(lines)
        if (canFrames.isNotEmpty()) {
            return assembleCanFrames(canFrames, normalizedTarget)
        }

        if (normalizedTarget != null) {
            return null
        }

        return tryAssemblePlainHex(lines)
    }

    data class CanAssembled(val canId: String, val payload: ByteArray)

    /**
     * Reassembles every CAN-ID stream found in the raw answer and returns all payloads,
     * so callers can accept a valid UDS reply that arrived from a non-standard responder ID.
     * canId is "" for colon/plain formats without CAN headers.
     */
    fun assembleAll(raw: String): List<CanAssembled> {
        val lines = normalizeLines(raw)
        if (lines.isEmpty()) return emptyList()

        val canFrames = parseCanFrames(lines)
        if (canFrames.isEmpty()) {
            val plain = tryAssembleColonFrames(lines, null) ?: tryAssemblePlainHex(lines) ?: return emptyList()
            return listOf(CanAssembled("", plain))
        }

        val grouped = linkedMapOf<String, MutableList<ByteArray>>()
        for (frame in canFrames) {
            grouped.getOrPut(frame.canId) { mutableListOf() }.add(frame.bytes)
        }

        val assembled = mutableListOf<CanAssembled>()
        for ((canId, stream) in grouped) {
            val payload = assembleSingleCanStream(stream) ?: continue
            assembled.add(CanAssembled(canId, payload))
        }
        return assembled
    }

    fun formatIndexedBytes(payload: ByteArray): String =
        payload.indices.joinToString(" ") { idx ->
            "[%02d]=%02X".format(Locale.US, idx, payload[idx].toInt() and 0xFF)
        }

    private fun normalizeLines(raw: String): List<String> {
        return raw
            .replace("\r\n", "\n")
            .replace('\r', '\n')
            .replace(">", "")
            .split('\n')
            .map { it.trim() }
            .filter { line ->
                if (line.isEmpty()) return@filter false
                val upper = line.uppercase()
                if (upper in STATUS_LINES) return@filter false
                if (upper.startsWith("SEARCHING") || upper.startsWith("BUS INIT")) return@filter false
                true
            }
    }

    private fun tryAssembleColonFrames(lines: List<String>, targetCanId: String?): ByteArray? {
        if (targetCanId != null) return null

        val colonMatches = mutableListOf<Pair<Int, MatchResult>>()
        for (i in lines.indices) {
            val match = COLON_LINE_REGEX.matchEntire(lines[i])
            if (match != null) {
                colonMatches.add(i to match)
            }
        }
        if (colonMatches.isEmpty()) return null

        var expectedLength: Int? = null
        val firstColonIdx = colonMatches.first().first
        if (firstColonIdx > 0) {
            val lenCandidate = lines[firstColonIdx - 1]
            if (THREE_HEX_REGEX.matches(lenCandidate)) {
                expectedLength = lenCandidate.toInt(16).takeIf { it > 0 }
            }
        }

        val collected = ArrayList<Byte>(64)
        for ((_, match) in colonMatches) {
            val dataBytes = parseHexBytes(match.groupValues[2]) ?: return null
            for (b in dataBytes) {
                collected.add(b)
            }
        }
        if (collected.isEmpty()) return null

        val result = collected.toByteArray()
        return if (expectedLength != null) {
            if (result.size >= expectedLength) result.copyOfRange(0, expectedLength) else null
        } else {
            result
        }
    }

    private fun parseCanFrames(lines: List<String>): List<CanFrame> {
        val frames = mutableListOf<CanFrame>()
        for (line in lines) {
            val tokens = line.split(Regex("\\s+")).filter { it.isNotEmpty() }
            if (tokens.size >= 2 && THREE_HEX_REGEX.matches(tokens[0])) {
                val dataTokens = tokens.drop(1)
                if (dataTokens.all { TWO_HEX_REGEX.matches(it) }) {
                    val bytes = ByteArray(dataTokens.size) { idx ->
                        dataTokens[idx].toInt(16).toByte()
                    }
                    frames.add(CanFrame(tokens[0].uppercase(), bytes))
                    continue
                }
            }

            if (tokens.size == 1) {
                val compact = tokens[0]
                // Under ATS0 + ATH1, 11-bit CAN frames are 3-char ID (000..7FF) + N byte pairs (odd length 5..19).
                if (COMPACT_HEX_REGEX.matches(compact) &&
                    compact.length in 5..19 &&
                    compact.length % 2 == 1 &&
                    compact[0] in '0'..'7'
                ) {
                    val canId = compact.substring(0, 3).uppercase()
                    val bytes = parseHexBytes(compact.substring(3)) ?: continue
                    frames.add(CanFrame(canId, bytes))
                }
            }
        }
        return frames
    }

    private fun assembleCanFrames(frames: List<CanFrame>, targetCanId: String?): ByteArray? {
        if (targetCanId != null) {
            val matching = frames.filter { it.canId == targetCanId }
            if (matching.isEmpty()) return null
            return assembleSingleCanStream(matching.map { it.bytes })
        }

        val grouped = linkedMapOf<String, MutableList<ByteArray>>()
        for (frame in frames) {
            grouped.getOrPut(frame.canId) { mutableListOf() }.add(frame.bytes)
        }

        var fallbackPending: ByteArray? = null
        for ((_, stream) in grouped) {
            val assembled = assembleSingleCanStream(stream) ?: continue
            if (isResponsePending(assembled)) {
                if (fallbackPending == null) fallbackPending = assembled
                continue
            }
            return assembled
        }
        return fallbackPending
    }

    private fun assembleSingleCanStream(rawFrames: List<ByteArray>): ByteArray? {
        val filtered = if (rawFrames.size > 1) {
            val nonPending = rawFrames.filterNot { isPendingCanFrame(it) }
            nonPending.ifEmpty { rawFrames }
        } else {
            rawFrames
        }

        var assembling = false
        var expectedTotalLen = 0
        var expectedSeq = 1
        val buffer = ArrayList<Byte>(64)

        for (frame in filtered) {
            if (frame.isEmpty()) continue
            val pci = frame[0].toInt() and 0xFF
            when (pci and 0xF0) {
                0x00 -> {
                    val sfLen = pci and 0x0F
                    if (sfLen in 1..7 && frame.size >= 1 + sfLen) {
                        return frame.copyOfRange(1, 1 + sfLen)
                    }
                }

                0x10 -> {
                    if (frame.size < 3) continue
                    val len = ((pci and 0x0F) shl 8) or (frame[1].toInt() and 0xFF)
                    if (len <= 0) continue
                    assembling = true
                    expectedTotalLen = len
                    expectedSeq = 1
                    buffer.clear()
                    for (i in 2 until frame.size) {
                        buffer.add(frame[i])
                    }
                    if (buffer.size >= expectedTotalLen) {
                        return buffer.subList(0, expectedTotalLen).toByteArray()
                    }
                }

                0x20 -> {
                    if (!assembling) continue
                    val seq = pci and 0x0F
                    if (seq != expectedSeq) {
                        assembling = false
                        buffer.clear()
                        continue
                    }
                    for (i in 1 until frame.size) {
                        buffer.add(frame[i])
                    }
                    expectedSeq = (expectedSeq + 1) and 0x0F
                    if (buffer.size >= expectedTotalLen) {
                        return buffer.subList(0, expectedTotalLen).toByteArray()
                    }
                }
            }
        }

        return if (assembling && buffer.size >= expectedTotalLen) {
            buffer.subList(0, expectedTotalLen).toByteArray()
        } else {
            null
        }
    }

    private fun isPendingCanFrame(frame: ByteArray): Boolean {
        if (frame.size < 4) return false
        val pci = frame[0].toInt() and 0xFF
        val sid = frame[1].toInt() and 0xFF
        val nrc = frame[3].toInt() and 0xFF
        return (pci and 0xF0) == 0x00 && (pci and 0x0F) >= 3 && sid == 0x7F && nrc == 0x78
    }

    private fun isResponsePending(payload: ByteArray): Boolean {
        return payload.size >= 3 &&
            (payload[0].toInt() and 0xFF) == 0x7F &&
            (payload[2].toInt() and 0xFF) == 0x78
    }

    private fun tryAssemblePlainHex(lines: List<String>): ByteArray? {
        val collected = ArrayList<Byte>(32)
        for (line in lines) {
            val bytes = parseHexBytes(line) ?: return null
            for (b in bytes) {
                collected.add(b)
            }
        }
        return collected.takeIf { it.isNotEmpty() }?.toByteArray()
    }

    private fun parseHexBytes(hexText: String): ByteArray? {
        val cleaned = hexText.replace(Regex("\\s+"), "")
        if (cleaned.isEmpty() || cleaned.length % 2 != 0 || !COMPACT_HEX_REGEX.matches(cleaned)) {
            return null
        }
        return ByteArray(cleaned.length / 2) { idx ->
            cleaned.substring(idx * 2, idx * 2 + 2).toInt(16).toByte()
        }
    }
}
