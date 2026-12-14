package com.northdevstudio.santafeobd.domain.parser

object IsoTpAssembler {

    private val HEX_REGEX = Regex("^[0-9A-F]+$")

    /**
     * Собирает чистую полезную нагрузку OBD/UDS (без CAN ID и байтов ISO-TP PCI).
     *
     * Пример входа (ATH1 + ATS0):
     *   "7E804410C1AF80000" -> [0x41, 0x0C, 0x1A, 0xF8]
     *
     * Пример многокадрового входа от АКПП (7E9):
     *   "7E91014610200010203\n7E9210405060708090A\n7E9220B0C0D0E0F1011"
     *   -> [0x61, 0x02, 0x00, ... (ровно 20 байт)]
     */
    fun assemble(rawResponse: String, expectedCanId: String? = null): ByteArray? {
        val lines = rawResponse
            .replace("\r\n", "\n")
            .replace('\r', '\n')
            .lineSequence()
            .map { it.replace(" ", "").trim().uppercase() }
            .filter { it.isNotEmpty() }
            .toList()

        if (lines.isEmpty()) return null

        // Вариант 1: формат ELM327 с ATH0 и ATCAF1 (строки вида "014", "0:6102...", "1:...")
        if (lines.any { it.contains(':') }) {
            return assembleColonFormat(lines)
        }

        // Вариант 2: CAN 11-bit с заголовком ATH1 (длина строки нечётная: 3 символа CAN ID + 2*N байт)
        val framedLines = lines.mapNotNull { parseCan11BitFrame(it) }
        if (framedLines.isNotEmpty()) {
            val targetId = expectedCanId?.trim()?.uppercase()
            val selectedFrames = if (targetId != null) {
                framedLines.filter { it.canId == targetId }
            } else {
                val firstId = framedLines.first().canId
                framedLines.filter { it.canId == firstId }
            }
            if (selectedFrames.isEmpty()) return null
            return assembleIsoTpFrames(selectedFrames.map { it.data })
        }

        // Вариант 3: одиночная HEX-строка без заголовка (ATH0), например "410C1AF8"
        val singleHex = lines.first()
        if (singleHex.length >= 4 && singleHex.length % 2 == 0 && HEX_REGEX.matches(singleHex)) {
            return hexToBytes(singleHex)
        }

        return null
    }

    /**
     * Форматирует собранный массив байтов для экрана терминала:
     * "[00]=61 [01]=02 [02]=1A ..."
     */
    fun formatIndexedBytes(payload: ByteArray): String {
        return payload.indices.joinToString(" ") { idx ->
            val value = payload[idx].toInt() and 0xFF
            "[%02d]=%02X".format(idx, value)
        }
    }

    private data class CanFrame(val canId: String, val data: ByteArray)

    private fun parseCan11BitFrame(line: String): CanFrame? {
        // 3 символа 11-bit CAN ID (напр. 7E8/7E9) + от 1 до 8 байт данных (2..16 HEX-символов)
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

        // 0x00 — Single Frame (SF): младший ниббл = длина полезной нагрузки (1..7)
        if (pciType == 0x00) {
            val length = firstFrame[0].toInt() and 0x0F
            if (length <= 0 || firstFrame.size < 1 + length) return null
            return firstFrame.copyOfRange(1, 1 + length)
        }

        // 0x10 — First Frame (FF): 12-битная общая длина в [0] (младший ниббл) и [1]
        if (pciType == 0x10) {
            if (firstFrame.size < 3) return null
            val totalLength = ((firstFrame[0].toInt() and 0x0F) shl 8) or (firstFrame[1].toInt() and 0xFF)
            if (totalLength <= 0 || totalLength > 4095) return null

            val buffer = ArrayList<Byte>(totalLength)
            // В первом кадре полезные данные начинаются с индекса 2
            for (i in 2 until firstFrame.size) {
                buffer.add(firstFrame[i])
            }

            // 0x20 — Consecutive Frames (CF): данные начинаются с индекса 1 (байт 0 — 21, 22..2F, 20..)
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
        val chunks = ArrayList<Pair<Int, ByteArray>>()

        for (line in lines) {
            val colonIdx = line.indexOf(':')
            if (colonIdx == -1) {
                if (line.length in 2..4 && HEX_REGEX.matches(line)) {
                    declaredLength = line.toIntOrNull(16)
                }
            } else {
                val seq = line.substring(0, colonIdx).toIntOrNull(16) ?: continue
                val hexPart = line.substring(colonIdx + 1)
                if (hexPart.length >= 2 && hexPart.length % 2 == 0 && HEX_REGEX.matches(hexPart)) {
                    chunks.add(seq to hexToBytes(hexPart))
                }
            }
        }

        if (chunks.isEmpty()) return null

        val result = ArrayList<Byte>()
        for ((_, bytes) in chunks) {
            for (b in bytes) result.add(b)
        }

        val finalSize = declaredLength?.let { minOf(it, result.size) } ?: result.size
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