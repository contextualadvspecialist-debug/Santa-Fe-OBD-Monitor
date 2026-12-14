package com.northdevstudio.santafeobd.data.transport

import android.os.SystemClock
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.io.IOException
import kotlin.math.PI
import kotlin.math.roundToInt
import kotlin.math.sin

class MockObdTransport : ObdTransport {

    companion object {
        private const val SIMULATED_LATENCY_MS = 28L
        private const val DRIVE_CYCLE_SECONDS = 40.0
        private const val TEMP_CYCLE_SECONDS = 55.0
    }

    private val _isConnected = MutableStateFlow(false)
    override val isConnected: StateFlow<Boolean> = _isConnected.asStateFlow()

    @Volatile
    private var startedAtMs: Long = 0L

    @Volatile
    private var currentHeader: String = "7DF"

    @Volatile
    private var headersEnabled: Boolean = true

    @Volatile
    private var pendingResponse: String = ""

    override suspend fun connect(baudRate: Int): Result<Unit> {
        delay(120L)
        startedAtMs = SystemClock.elapsedRealtime()
        currentHeader = "7DF"
        headersEnabled = true
        pendingResponse = ""
        _isConnected.value = true
        return Result.success(Unit)
    }

    override suspend fun disconnect() {
        _isConnected.value = false
        pendingResponse = ""
    }

    override suspend fun write(data: ByteArray) {
        if (!_isConnected.value) throw IOException("Mock-транспорт не подключён")
        val command = data.toString(Charsets.US_ASCII)
            .replace("\r", "")
            .replace("\n", "")
            .trim()
            .uppercase()

        pendingResponse = buildResponse(command)
    }

    override suspend fun readUntilPrompt(prompt: Char, timeoutMs: Long): String {
        if (!_isConnected.value) throw IOException("Mock-транспорт не подключён")
        delay(SIMULATED_LATENCY_MS)
        return "$pendingResponse\r$prompt"
    }

    private fun buildResponse(cmd: String): String {
        if (cmd.isEmpty()) return "?"

        // --- AT-команды ELM327 ---
        if (cmd.startsWith("AT")) {
            return handleAtCommand(cmd)
        }

        val state = computeVehicleSnapshot()

        // --- Стандартные OBD2 PID двигателя (7E0 / 7DF -> ответ 7E8) ---
        if (cmd == "010C") {
            val raw = (state.rpm * 4).coerceIn(0, 0xFFFF)
            val a = (raw shr 8) and 0xFF
            val b = raw and 0xFF
            return formatSingleFrame("7E8", byteArrayOf(0x41, 0x0C, a.toByte(), b.toByte()))
        }

        if (cmd == "010D") {
            val a = state.speedKmh.coerceIn(0, 255)
            return formatSingleFrame("7E8", byteArrayOf(0x41, 0x0D, a.toByte()))
        }

        if (cmd == "0105") {
            val a = (state.coolantTempC + 40).coerceIn(0, 255)
            return formatSingleFrame("7E8", byteArrayOf(0x41, 0x05, a.toByte()))
        }

        // --- Расширенные запросы блока АКПП Hyundai (ATSH 7E1 -> ответ 7E9, ISO-TP 20 байт) ---
        if (cmd.startsWith("21") && cmd.length == 4) {
            val pidByte = cmd.substring(2, 4).toIntOrNull(16) ?: return "NO DATA"
            return if (currentHeader == "7E1" || currentHeader == "7E0") {
                val respId = if (currentHeader == "7E1") "7E9" else "7E8"
                buildTcuMultiFrame(respId, pidByte, state)
            } else {
                "NO DATA"
            }
        }

        return "NO DATA"
    }

    private fun handleAtCommand(cmd: String): String {
        return when {
            cmd == "ATZ" -> {
                currentHeader = "7DF"
                headersEnabled = true
                "ELM327 v1.5"
            }
            cmd == "ATH1" -> {
                headersEnabled = true
                "OK"
            }
            cmd == "ATH0" -> {
                headersEnabled = false
                "OK"
            }
            cmd.startsWith("ATSH") -> {
                val header = cmd.removePrefix("ATSH").trim()
                if (header.length == 3) {
                    currentHeader = header
                    "OK"
                } else {
                    "?"
                }
            }
            cmd in setOf("ATE0", "ATE1", "ATL0", "ATL1", "ATS0", "ATS1", "ATCAF1", "ATCAF0", "ATSP0", "ATSP6", "ATAT1") -> "OK"
            else -> "OK"
        }
    }

    private fun formatSingleFrame(canId: String, payload: ByteArray): String {
        if (!headersEnabled) {
            return payload.toHex()
        }
        val frame = ByteArray(8)
        frame[0] = payload.size.toByte()
        payload.copyInto(frame, destinationOffset = 1)
        return "$canId${frame.toHex()}"
    }

    /**
     * Формирует 20-байтный ISO-TP ответ (FF + 2 CF):
     * [00]=0x61, [01]=pid, ..., [06]=Gear, ..., [10]=ATF+40, ... [19]=0x00
     */
    private fun buildTcuMultiFrame(canId: String, pidByte: Int, state: VehicleSnapshot): String {
        val payload = ByteArray(20) { 0x00 }
        payload[0] = 0x61.toByte()
        payload[1] = pidByte.toByte()
        payload[2] = 0x1A.toByte()
        payload[3] = 0x04.toByte()
        payload[4] = ((state.rpm / 30).coerceIn(0, 255)).toByte()
        payload[5] = state.speedKmh.coerceIn(0, 255).toByte()
        payload[6] = state.gearRawByte.toByte()
        payload[7] = 0x80.toByte()
        payload[8] = 0x42.toByte()
        payload[9] = 0x01.toByte()
        payload[10] = (state.atfTempC + 40).coerceIn(0, 255).toByte()
        payload[11] = 0x3C.toByte()

        if (!headersEnabled) {
            val line0 = "0:${payload.copyOfRange(0, 6).toHex()}"
            val line1 = "1:${payload.copyOfRange(6, 13).toHex()}"
            val line2 = "2:${payload.copyOfRange(13, 20).toHex()}"
            return "014\r$line0\r$line1\r$line2"
        }

        // First Frame (PCI = 0x10 0x14, 6 байт данных: 0..5)
        val ff = ByteArray(8).apply {
            this[0] = 0x10.toByte()
            this[1] = payload.size.toByte()
            payload.copyInto(this, destinationOffset = 2, startIndex = 0, endIndex = 6)
        }
        // Consecutive Frame 1 (PCI = 0x21, 7 байт данных: 6..12)
        val cf1 = ByteArray(8).apply {
            this[0] = 0x21.toByte()
            payload.copyInto(this, destinationOffset = 1, startIndex = 6, endIndex = 13)
        }
        // Consecutive Frame 2 (PCI = 0x22, 7 байт данных: 13..19)
        val cf2 = ByteArray(8).apply {
            this[0] = 0x22.toByte()
            payload.copyInto(this, destinationOffset = 1, startIndex = 13, endIndex = 20)
        }

        return "$canId${ff.toHex()}\r$canId${cf1.toHex()}\r$canId${cf2.toHex()}"
    }

    private data class VehicleSnapshot(
        val rpm: Int,
        val speedKmh: Int,
        val coolantTempC: Int,
        val atfTempC: Int,
        val gearRawByte: Int
    )

    private fun computeVehicleSnapshot(): VehicleSnapshot {
        val elapsedSec = (SystemClock.elapsedRealtime() - startedAtMs) / 1000.0
        val drivePhase = elapsedSec % DRIVE_CYCLE_SECONDS

        val speed: Int
        val gearByte: Int
        val rpm: Int

        when {
            // 0..4 сек: стоянка на паркинге
            drivePhase < 4.0 -> {
                speed = 0
                gearByte = 0x00 // P
                rpm = (760 + (sin(elapsedSec * 3.0) * 15)).roundToInt()
            }
            // 4..7 сек: выезд задним ходом
            drivePhase < 7.0 -> {
                speed = 8
                gearByte = 0x07 // R
                rpm = 1250
            }
            // 7..9 сек: нейтраль
            drivePhase < 9.0 -> {
                speed = 0
                gearByte = 0x08 // N
                rpm = 780
            }
            // 9..28 сек: плавный разгон 0 -> 132 км/ч через передачи 1..6
            drivePhase < 28.0 -> {
                val t = (drivePhase - 9.0) / 19.0
                speed = (t * 132.0).roundToInt()
                val (g, ratio) = gearForSpeed(speed)
                gearByte = g
                rpm = (speed * ratio).roundToInt().coerceIn(850, 6100)
            }
            // 28..40 сек: замедление 132 -> 0 км/ч
            else -> {
                val t = 1.0 - ((drivePhase - 28.0) / 12.0)
                speed = (t * 132.0).roundToInt().coerceAtLeast(0)
                if (speed < 2) {
                    gearByte = 0x01
                    rpm = 750
                } else {
                    val (g, ratio) = gearForSpeed(speed)
                    gearByte = g
                    rpm = (speed * ratio * 0.92).roundToInt().coerceIn(800, 5600)
                }
            }
        }

        // Температурная волна: позволяет увидеть синий (холодный), зелёный, оранжевый и красный (алерт) режимы
        val tempWave = (sin((elapsedSec / TEMP_CYCLE_SECONDS) * 2.0 * PI - PI / 2.0) + 1.0) / 2.0
        val coolant = (42.0 + tempWave * 68.0).roundToInt() // 42°C .. 110°C
        val atf = (35.0 + tempWave * 73.0).roundToInt()     // 35°C .. 108°C

        return VehicleSnapshot(
            rpm = rpm,
            speedKmh = speed,
            coolantTempC = coolant,
            atfTempC = atf,
            gearRawByte = gearByte
        )
    }

    private fun gearForSpeed(speedKmh: Int): Pair<Int, Double> = when {
        speedKmh < 20 -> 0x01 to 112.0
        speedKmh < 40 -> 0x02 to 70.0
        speedKmh < 62 -> 0x03 to 48.0
        speedKmh < 88 -> 0x04 to 36.8
        speedKmh < 112 -> 0x05 to 26.5
        else -> 0x06 to 20.5
    }

    private fun ByteArray.toHex(): String =
        joinToString("") { "%02X".format(it.toInt() and 0xFF) }
}