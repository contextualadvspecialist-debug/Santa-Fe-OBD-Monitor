package com.northdevstudio.obdscout.scanner

import com.northdevstudio.obdscout.data.obd.Elm327Client
import com.northdevstudio.obdscout.data.transport.UsbCh340Transport
import com.northdevstudio.obdscout.domain.parser.IsoTpAssembler
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.time.Instant
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale

data class ActivePidRecord(
    val header: String,
    val command: String,
    val rawResponse: String,
    val payload: ByteArray
) {
    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is ActivePidRecord) return false
        return header == other.header &&
            command == other.command &&
            rawResponse == other.rawResponse &&
            payload.contentEquals(other.payload)
    }

    override fun hashCode(): Int {
        var result = header.hashCode()
        result = 31 * result + command.hashCode()
        result = 31 * result + rawResponse.hashCode()
        result = 31 * result + payload.contentHashCode()
        return result
    }
}

data class DiffSnapshot(
    val id: Int,
    val label: String,
    val timestamp: String,
    val coolantTempC: Int?,
    val frames: Map<String, ByteArray>,
    val stateLabel: String = "",
    val rpm: Double? = null,
    val speedKph: Int? = null,
    val throttlePct: Double? = null
)

data class StateByteMarker(
    val targetKey: String,
    val byteIndex: Int,
    val byState: Map<String, Int>
)

data class TripSample(
    val epochMs: Long,
    val timeText: String,
    val rpm: Double?,
    val speedKph: Int?,
    val throttlePct: Double?,
    val coolantC: Int?,
    val gear: Int?,
    val gearHex: String?,
    val tcuHex: String?,
    val loadPct: Double? = null,
    val mafGps: Double? = null,
    val mapKpa: Int? = null,
    val iatC: Int? = null,
    val fuelLevelPct: Double? = null,
    val shortTrimPct: Double? = null,
    val longTrimPct: Double? = null,
    val timingAdvanceDeg: Double? = null,
    val lambda: Double? = null,
    val engineRunSec: Int? = null,
    val moduleVoltage: Double? = null,
    val adapterVoltage: Double? = null,
    val cvvtOilC: Double? = null,
    val wot: Boolean? = null,
    val fuelCut: Boolean? = null,
    val knock: Boolean? = null,
    val knockRetardDeg: List<Double>? = null,
    val outputRpm: Double? = null,
    val slipRpm: Double? = null,
    val tccLock: Boolean? = null,
    val turbineRpm: Double? = null,
    val dt1: Int? = null,
    val ipwMs: Double? = null,
    val catTempC: Double? = null,
    val pedalDPct: Double? = null,
    val fuelSysStatus: Int? = null,
    val o2B1S1V: Double? = null,
    val cmdLambda: Double? = null
)

data class Mode01SnapshotEntry(
    val pid: String,
    val name: String,
    val rawHex: String?,
    val decoded: String?
)

/** Bit flags of ECM 2104: WOT (bit0 of [11]), fuel cut (bit3 of [10]), knock detected (bit0 of [23]). */
data class EcmFlags(
    val wot: Boolean,
    val fuelCut: Boolean,
    val knock: Boolean
)

data class SampleGap(
    val atMs: Long,
    val intervalMs: Long
)

data class SignalDefinition(
    val key: String,
    val header: String,
    val command: String,
    val byteIndex: Int?,
    val name: String,
    val formula: String,
    val units: String,
    val status: String,
    val note: String = "",
    val min: Double? = null,
    val max: Double? = null
)

data class SessionExport(
    val createdAt: String,
    val adapterBanner: String?,
    val baudRate: Int?,
    val vin: String?,
    val cvn: String?,
    val ecuName: String?,
    val activeHeaders: List<String>,
    val supportedMode01: List<String>,
    val dtcLines: List<String>,
    val mode06: List<Mode06Record>,
    val usbDropouts: Int,
    val samples: List<TripSample>,
    val mode01ExtraSnapshot: List<Mode01SnapshotEntry> = emptyList()
)

data class Mode06Record(
    val mid: Int,
    val tid: Int,
    val uas: Int,
    val value: Int,
    val min: Int,
    val max: Int
)

data class ByteChange(
    val targetKey: String,
    val byteIndex: Int,
    val oldVal: Int,
    val newVal: Int
)

data class DiffComparison(
    val fromLabel: String,
    val toLabel: String,
    val changes: List<ByteChange>
)

data class ScoutUiState(
    val isConnected: Boolean = false,
    val usbAttached: Boolean = false,
    val isBusy: Boolean = false,
    val statusText: String = "Подключите ELM327 к USB-OTG",
    val baudRate: Int? = null,
    val progress: Float = 0f,
    val logLines: List<String> = emptyList(),
    val discoveredMode21: List<ActivePidRecord> = emptyList(),
    val snapshots: List<DiffSnapshot> = emptyList(),
    val diffComparisons: List<DiffComparison> = emptyList(),
    val tripSamples: List<TripSample> = emptyList(),
    val moduleProbes: List<String> = emptyList()
)

/**
 * Strictly read-only diagnostic scout engine for Hyundai Santa Fe III (DM) 2.4 4WD (G4KE / 6AT).
 * Probes standard Mode 01/09 PIDs and extended Mode 21/22 PIDs on ECUs 7E0 and 7E1,
 * captures gear/warm-up diff snapshots, and builds a structured .txt report.
 */
class EcuScoutEngine(
    private val transport: UsbCh340Transport,
    private val elmClient: Elm327Client
) {
    companion object {
        private val BAUD_CANDIDATES = listOf(38400, 115200)
        private val DEFAULT_DIFF_TARGETS = listOf(
            "7E1" to "2101",
            "7E1" to "2102",
            "7E1" to "2105",
            "7E1" to "2106",
            "7E0" to "2101",
            "7E0" to "2102"
        )
        private val HYUNDAI_MODE22_DIDS = listOf(
            "220101", "220102", "220105", "22F187", "22F190"
        )
        private val HEADERS_TO_SCAN = listOf("7E0", "7E1")

        /** Остальные модули машины: presence-проба UDS 22 (read-only, default session). */
        internal val BODY_MODULE_CANDIDATES = listOf(
            "7E2", "7E3", "7E4", "7E5", "7E6", "7E7",
            "7D1", "7D2", "7C0", "7C6", "7B0", "7B2",
            "7A0", "7D0", "7D8"
        )
        private val MODULE_PROBE_DIDS = listOf("22F187", "22F190")
        /** 7C6 (приборка, part number 940132W100) хранит VIN в F190; проверяем и соседние идентификаторы. */
        private val BCM_PROBE_DIDS = listOf("22F190", "22F187", "22F189", "22F18C")
        private const val MAX_LOG_LINES = 500

        const val SERIES_SNAPSHOT_COUNT = 3
        const val SERIES_INTERVAL_MS = 6_000L
        const val TRIP_INTERVAL_MS = 1_000L
        const val MAX_TRIP_SAMPLES = 7_200
        const val AUTO_SNAPSHOT_DEBOUNCE_READS = 3
        const val AUTO_SNAPSHOTS_PER_STATE = 2

        /** Компактный набор кадров для автоснимков: успевает сняться за пару секунд на ходу. */
        private val AUTO_SNAPSHOT_TARGETS = listOf(
            "7E1" to "21A0",
            "7E1" to "2101",
            "7E1" to "2102",
            "7E0" to "2101",
            "7E0" to "2102"
        )

        internal fun probeDidsForHeader(header: String): List<String> =
            if (header == "7C6") BCM_PROBE_DIDS else MODULE_PROBE_DIDS

        /** Блок идентификации приборки 7C6 (0xF100–0xF1FF): одометр по UDS не документирован. */
        internal fun clusterSweepDids(): List<String> =
            (0xF100..0xF1FF).map { "22%04X".format(Locale.US, it) }

        /**
         * TCU 21A0 [23] = включённая передача: 00 = P/N (на стоянке), 01..06 = 1..6,
         * 0x0E = задний ход. Подтверждено живым прогоном 2026-12-08: 1361/1361 сэмплов
         * поездки совпали с расшифровкой, 0x0E — маневр задним ходом перед постановкой в P.
         */
        const val GEAR_REVERSE = 0x0E

        /** PIDs, которые читает лог поездки; опрашиваются только поддерживаемые ЭБУ. */
        private val TRIP_MODE01_PIDS = listOf(
            "0105", "010C", "010D", "0111", "0104", "0110", "010B", "010F",
            "012F", "0106", "0107", "010E", "0124", "011F", "0142",
            "0103", "0114", "013C", "0144", "0149"
        )

        /** 22 дополнительных стандартных Mode 01 PID (SAE J1979) для разового снимка при полном скане. */
        internal val EXTRA_MODE01_PIDS: List<Pair<String, String>> = listOf(
            "0101" to "mil_status",
            "0141" to "drive_cycle_status",
            "0121" to "distance_with_mil",
            "014D" to "time_with_mil",
            "0130" to "warmups_since_clear",
            "0131" to "distance_since_clear",
            "014E" to "time_since_clear",
            "013C" to "cat_temp_b1s1",
            "0146" to "0146_raw_temp",
            "0133" to "baro_pressure",
            "0149" to "pedal_pos_d",
            "014A" to "pedal_pos_e",
            "0145" to "rel_throttle",
            "0147" to "abs_throttle_b",
            "014C" to "cmd_throttle_actuator",
            "0143" to "abs_load",
            "0103" to "fuel_system_status",
            "0114" to "o2_b1s1_v",
            "0144" to "cmd_equiv_ratio",
            "012E" to "evap_purge",
            "0155" to "sec_stft",
            "0156" to "sec_ltft"
        )

        /**
         * Пересечение «что хотим» с mode01Supported: у Santa Fe DM нет 0110/012F/0124,
         * их опрос возвращает пустоту и тормозит цикл (живой прогон 2026-12-08).
         */
        internal fun tripMode01Pids(supported: List<String>): List<String> =
            TRIP_MODE01_PIDS.filter { it in supported }

        internal fun decodeTcuGear(payload: ByteArray?): Int? {
            if (payload == null || payload.size <= 23) return null
            if ((payload[0].toInt() and 0xFF) != 0x61 || (payload[1].toInt() and 0xFF) != 0xA0) return null
            return payload[23].toInt() and 0xFF
        }

        internal fun isKnownGear(gear: Int?): Boolean =
            gear != null && (gear in 0..6 || gear == GEAR_REVERSE)

        internal fun gearLabel(gear: Int?): String = when (gear) {
            null -> "—"
            0 -> "P/N"
            in 1..6 -> gear.toString()
            GEAR_REVERSE -> "R"
            else -> "—"
        }

        internal fun extendedPayloadOrNull(payload: ByteArray?, pidByte: Int, minSize: Int): ByteArray? {
            if (payload == null || payload.size < minSize) return null
            if ((payload[0].toInt() and 0xFF) != 0x61) return null
            if ((payload[1].toInt() and 0xFF) != (pidByte and 0xFF)) return null
            return payload
        }

        /** ECM 2101 [36] CVVT oil temperature: (b*0.75)-48 °C (формула из таблицы EX-плагина). */
        internal fun decodeCvvtOilTemp(payload: ByteArray?): Double? {
            val p = extendedPayloadOrNull(payload, 0x01, 37) ?: return null
            return (p[36].toInt() and 0xFF) * 0.75 - 48.0
        }

        /** ECM 2102 [24]: длительность впрыска, мс (таблица EX-плагина, W*0.8192). */
        internal fun decodeIpwMs(payload: ByteArray?): Double? {
            val p = extendedPayloadOrNull(payload, 0x02, 25) ?: return null
            return (p[24].toInt() and 0xFF) * 0.8192
        }

        /** ECM 2104: WOT = [11]&1, fuel cut = [10]&8, knock detected = [23]&1. */
        internal fun decodeEcmFlags(payload: ByteArray?): EcmFlags? {
            val p = extendedPayloadOrNull(payload, 0x04, 24) ?: return null
            return EcmFlags(
                wot = ((p[11].toInt() and 0xFF) and 0x01) != 0,
                fuelCut = ((p[10].toInt() and 0xFF) and 0x08) != 0,
                knock = ((p[23].toInt() and 0xFF) and 0x01) != 0
            )
        }

        /** ECM 2119 [23..26] knock retard per cylinder 1..4: (b*0.75)-191.25 °. */
        internal fun decodeKnockRetard(payload: ByteArray?): List<Double>? {
            val p = extendedPayloadOrNull(payload, 0x19, 27) ?: return null
            return (23..26).map { (p[it].toInt() and 0xFF) * 0.75 - 191.25 }
        }

        /** TCU 21A0 [11:12] turbine shaft speed: ((b11*256)+b12)*0.25 rpm. */
        internal fun decodeTcuTurbineRpm(payload: ByteArray?): Double? {
            val p = extendedPayloadOrNull(payload, 0xA0, 13) ?: return null
            return (((p[11].toInt() and 0xFF) shl 8) or (p[12].toInt() and 0xFF)) * 0.25
        }

        /** TCU 21A0 [13:14] output shaft speed: ((b13*256)+b14)*0.25 rpm. */
        internal fun decodeTcuOutputRpm(payload: ByteArray?): Double? {
            val p = extendedPayloadOrNull(payload, 0xA0, 15) ?: return null
            return (((p[13].toInt() and 0xFF) shl 8) or (p[14].toInt() and 0xFF)) * 0.25
        }

        /** TCU 21A0 [18:19] converter slip: ((b18*256)+b19)*0.25-512 rpm. */
        internal fun decodeTcuSlipRpm(payload: ByteArray?): Double? {
            val p = extendedPayloadOrNull(payload, 0xA0, 20) ?: return null
            return (((p[18].toInt() and 0xFF) shl 8) or (p[19].toInt() and 0xFF)) * 0.25 - 512.0
        }

        /** TCU 21A0 [24] bit 0x10: torque converter clutch applied (TCC lock). */
        internal fun decodeTccLock(payload: ByteArray?): Boolean? {
            val p = extendedPayloadOrNull(payload, 0xA0, 25) ?: return null
            return ((p[24].toInt() and 0xFF) and 0x10) != 0
        }

        /** TCU 21A1 [6] low 3 bits: [HADV] DT1 Calc из таблицы EX-плагина. */
        internal fun decodeDt1(payload: ByteArray?): Int? {
            val p = extendedPayloadOrNull(payload, 0xA1, 7) ?: return null
            return (p[6].toInt() and 0xFF) and 0x07
        }

        /** UDS 22 F190 на 7C6: 62 F1 90 + 17 ASCII-символов VIN. */
        internal fun decodeUdsVin(payload: ByteArray?): String? {
            if (payload == null || payload.size < 20) return null
            if ((payload[0].toInt() and 0xFF) != 0x62 ||
                (payload[1].toInt() and 0xFF) != 0xF1 ||
                (payload[2].toInt() and 0xFF) != 0x90
            ) {
                return null
            }
            val vin = payload.copyOfRange(3, 20)
                .map { (it.toInt() and 0xFF).toChar() }
                .joinToString("")
            return vin.takeIf { it.all { ch -> ch in '0'..'9' || ch in 'A'..'Z' } }
        }

        /** P/C/B/U + 4 hex digits, as printed by every OBD tool. */
        internal fun decodeDtcBytes(hi: Int, lo: Int): String {
            val letter = "PCBU"[(hi shr 6) and 0x03]
            return "%c%X%X%X%X".format(
                Locale.US, letter, (hi shr 4) and 0x03, hi and 0x0F, (lo shr 4) and 0x0F, lo and 0x0F
            )
        }

        /** Mode 03 (0x43), Mode 07 (0x47), Mode 0A (0x4A): count byte + 2-byte DTC pairs; 0000/FFFF are empty slots. */
        internal fun decodeDtcResponse(payload: ByteArray?): List<String> {
            if (payload == null || payload.size < 3) return emptyList()
            val sid = payload[0].toInt() and 0xFF
            if (sid != 0x43 && sid != 0x47 && sid != 0x4A) return emptyList()
            val declared = payload[1].toInt() and 0xFF
            val pairs = minOf(declared, (payload.size - 2) / 2)
            val codes = mutableListOf<String>()
            for (i in 0 until pairs) {
                val hi = payload[2 + i * 2].toInt() and 0xFF
                val lo = payload[3 + i * 2].toInt() and 0xFF
                if ((hi == 0x00 && lo == 0x00) || (hi == 0xFF && lo == 0xFF)) continue
                codes.add(decodeDtcBytes(hi, lo))
            }
            return codes
        }

        /**
         * Mode 06 positive answer. Two layouts are accepted:
         *  - 46 (MID TID UAS V2 MIN2 MAX2)×N — MID repeated, 9-byte groups (J1979 wording);
         *  - 46 MID (TID UAS V2 MIN2 MAX2)×N — MID once, 8-byte groups.
         */
        internal fun decodeMode06Records(payload: ByteArray?): List<Mode06Record> {
            if (payload == null || payload.size < 10) return emptyList()
            if ((payload[0].toInt() and 0xFF) != 0x46) return emptyList()
            val mid = payload[1].toInt() and 0xFF
            fun u16(index: Int): Int =
                ((payload[index].toInt() and 0xFF) shl 8) or (payload[index + 1].toInt() and 0xFF)
            fun record(tidPos: Int) = Mode06Record(
                mid = mid,
                tid = payload[tidPos].toInt() and 0xFF,
                uas = payload[tidPos + 1].toInt() and 0xFF,
                value = u16(tidPos + 2),
                min = u16(tidPos + 4),
                max = u16(tidPos + 6)
            )

            if ((payload.size - 1) % 9 == 0) {
                val groups = (payload.size - 1) / 9
                val midRepeated = (0 until groups).all { (payload[1 + it * 9].toInt() and 0xFF) == mid }
                if (midRepeated) return (0 until groups).map { record(1 + it * 9 + 1) }
            }
            if ((payload.size - 2) % 8 == 0) {
                val groups = (payload.size - 2) / 8
                return (0 until groups).map { record(2 + it * 8) }
            }
            return emptyList()
        }

        internal fun decodeMode06Record(payload: ByteArray?): Mode06Record? =
            decodeMode06Records(payload).firstOrNull()

        internal fun formatMode06Record(rec: Mode06Record): String =
            "MID %02X TID %02X UAS=%02X: %d (0x%04X, min %d, max %d)".format(
                Locale.US, rec.mid, rec.tid, rec.uas, rec.value, rec.value, rec.min, rec.max
            )

        /** CAN Mode 06 request is two bytes only: 06MM (no TID byte, no TID bitmap). */
        internal fun mode06Command(mid: Int): String = "06%02X".format(Locale.US, mid)

        /** Next supported-MID page base (00, 20..E0); null when the page walk is exhausted. */
        internal fun nextMode06MidPage(currentBase: Int): Int? =
            if (currentBase >= 0xE0) null else currentBase + 0x20

        /**
         * Supported-MID / supported-TID bitmap: 46 <echo> + 4 bitmap bytes.
         * 5 bytes: bare 4-byte bitmap (base 0); 6 bytes: MID page (base = echoed MID);
         * 7 bytes: TID page (base = echoed TID page). Bit 31 is the continuation flag, not a MID/TID.
         */        internal fun parseMode06Bitmap(payload: ByteArray?, expectedMid: Int? = null): Pair<List<Int>, Boolean>? {
            if (payload == null || payload.size < 5 || payload.size > 7) return null
            if ((payload[0].toInt() and 0xFF) != 0x46) return null
            val base: Int
            val start: Int
            when (payload.size) {
                5 -> {
                    base = 0
                    start = 1
                }
                6 -> {
                    base = payload[1].toInt() and 0xFF
                    start = 2
                }
                else -> {
                    if (expectedMid != null && (payload[1].toInt() and 0xFF) != expectedMid) return null
                    base = payload[2].toInt() and 0xFF
                    start = 3
                }
            }
            if (payload.size == 6 && expectedMid != null && base != expectedMid) return null
            val values = mutableListOf<Int>()
            var hasNext = false
            for (bitIdx in 0 until 32) {
                val byteVal = payload[start + bitIdx / 8].toInt() and 0xFF
                if ((byteVal and (1 shl (7 - bitIdx % 8))) == 0) continue
                if (bitIdx == 31) {
                    hasNext = true
                    continue
                }
                values.add(base + bitIdx + 1)
            }
            return values to hasNext
        }

        /**
         * Delta of Mode 06 counters between two reads: growth, drop (ECU power cycle resets
         * counters) and TIDs that appeared only in the second read are all reported.
         */
        internal fun diffMode06Values(before: Map<String, Int>, after: Map<String, Int>): List<String> {
            val lines = mutableListOf<String>()
            for (key in after.keys.sorted()) {
                val new = after.getValue(key)
                val old = before[key]
                val mid = key.substring(0, 2).toInt(16)
                val tid = key.substring(2, 4).toInt(16)
                if (old == null) {
                    lines.add(
                        "MID %02X TID %02X: новый TID, значение %d".format(Locale.US, mid, tid, new)
                    )
                } else if (new != old) {
                    lines.add(
                        "MID %02X TID %02X: %+d (%d -> %d)".format(Locale.US, mid, tid, new - old, old, new)
                    )
                }
            }
            return lines
        }

        internal fun bytesToHex(bytes: ByteArray): String =
            bytes.joinToString("") { "%02X".format(Locale.US, it.toInt() and 0xFF) }

        /**
         * Каталог сигналов: команда + заголовок → байт → формула → единицы → статус.
         * "confirmed" — доказано живыми логами; "hypothesis" — рабочая гипотеза, требует проверки;
         * "plugin" — формула из таблицы купленного EX-плагина, живой сверки ещё не было.
         */
        val SIGNAL_CATALOG: List<SignalDefinition> = listOf(
            SignalDefinition("7E0:010C", "7E0", "010C", null, "rpm", "(256A+B)/4", "rpm", "confirmed", "SAE J1979 Mode 01; шкала 0..7000 как у тахометра Monitor", min = 0.0, max = 7000.0),
            SignalDefinition("7E0:010D", "7E0", "010D", null, "speed", "A", "km/h", "confirmed", "SAE J1979 Mode 01"),
            SignalDefinition("7E0:0111", "7E0", "0111", null, "throttle", "A*100/255", "%", "confirmed", "SAE J1979 Mode 01"),
            SignalDefinition("7E0:0105", "7E0", "0105", null, "coolant", "A-40", "°C", "confirmed", "SAE J1979 Mode 01"),
            SignalDefinition("7E0:0104", "7E0", "0104", null, "engine_load", "A*100/255", "%", "confirmed", "SAE J1979 Mode 01"),
            SignalDefinition("7E0:0110", "7E0", "0110", null, "maf", "(256A+B)/100", "g/s", "unsupported", "ЭБУ Santa Fe DM не поддерживает PID: нет в mode01Supported (живой прогон 2026-12-08)"),
            SignalDefinition("7E0:010B", "7E0", "010B", null, "map", "A", "kPa", "confirmed", "SAE J1979 Mode 01"),
            SignalDefinition("7E0:010F", "7E0", "010F", null, "iat", "A-40", "°C", "confirmed", "SAE J1979 Mode 01"),
            SignalDefinition("7E0:012F", "7E0", "012F", null, "fuel_level", "A*100/255", "%", "unsupported", "ЭБУ Santa Fe DM не поддерживает PID: нет в mode01Supported (живой прогон 2026-12-08)"),
            SignalDefinition("7E0:0106", "7E0", "0106", null, "short_term_fuel_trim", "(A-128)*100/128", "%", "confirmed", "SAE J1979 Mode 01"),
            SignalDefinition("7E0:0107", "7E0", "0107", null, "long_term_fuel_trim", "(A-128)*100/128", "%", "confirmed", "SAE J1979 Mode 01"),
            SignalDefinition("7E0:010E", "7E0", "010E", null, "timing_advance", "A/2-64", "°", "confirmed", "SAE J1979 Mode 01"),
            SignalDefinition("7E0:0124", "7E0", "0124", null, "lambda", "(256A+B)/32768", "ratio", "unsupported", "ЭБУ Santa Fe DM не поддерживает PID: нет в mode01Supported (живой прогон 2026-12-08)"),
            SignalDefinition("7E0:011F", "7E0", "011F", null, "engine_run_time", "(256A+B)", "s", "confirmed", "SAE J1979 Mode 01; опрос добавлен в лог поездки 2026-12-08 (кандидат для моточасов)"),
            SignalDefinition("7E0:0142", "7E0", "0142", null, "module_voltage", "(256A+B)/1000", "V", "confirmed", "SAE J1979 Mode 01; опрос добавлен в лог поездки 2026-12-08"),
            SignalDefinition(
                "7E1:21A0[23]", "7E1", "21A0", 23, "gear", "byte: 00 = P/N, 01..06 = передача, 0x0E = R", "gear", "confirmed",
                "1361/1361 сэмплов поездки 2026-12-08 совпали с расшифровкой; 0x0E — маневр задним ходом перед постановкой в P"
            ),
            SignalDefinition(
                "7E1:21A0[22]", "7E1", "21A0", 22, "selector_pos",
                "0x0B = P, 0x0A = R, 0x09 = N, 0x08 = D (0x0C — редко, на 5–6 передаче)",
                "pos", "confirmed",
                "Аудит 2026-12-08: 31 сэмпл R с [22]=0x0A; оба статических снимка 2026-12-09 на стояночной P дали 0x0B"
            ),
            SignalDefinition(
                "7E1:21A0[24]", "7E1", "21A0", 24, "tcc_lockup",
                "bit 0x10 = блокировка гидротрансформатора; low nibble = целевая передача вперёд 0..6 (на R = 0x00)",
                "raw", "confirmed",
                "Поездка 2026-12-08: slip (двигатель − турбина) медиана 190.2 rpm при bit 0x10 = 0 (n=408) " +
                    "против 36.5 rpm при 0x10 = 1 (n=334), p90 80 rpm; 210 расхождений [23] != low nibble, " +
                    "из них 31 — задний ход (0x0E vs 0x00), остальные — переходные сэмплы переключений"
            ),
            SignalDefinition(
                "7E1:21A0[15]", "7E1", "21A0", 15, "atf_temp", "(b-40)", "°C", "confirmed",
                "Доказано таблицей купленного EX-плагина (ATF = N-40): N = 13-я байт-переменная = байт 15 кадра; " +
                    "траектория прогрева лога 2026-12-08 (raw 71->119 при ОЖ 26->90 °C) совпадает",
                min = -40.0, max = 145.0
            ),
            SignalDefinition(
                "7E0:2101[36]", "7E0", "2101", 36, "cvvt_oil_temp", "(b*0.75)-48", "°C", "confirmed",
                "Поездка 2026-12-09 11:41–12:02: прогрев 18.8→78.8 °C при ОЖ 15→88 (масло греется позже ОЖ); утренняя " +
                    "поездка 2026-12-09 08:17–08:44: 87.0–90.8 °C при ОЖ до 90; статические снимки 09.12: 20.25 при " +
                    "ОЖ 15 → 80.25 при ОЖ 87. Эталонного термометра масла не было",
                min = -40.0, max = 145.0
            ),
            SignalDefinition(
                "7E0:2104[11]", "7E0", "2104", 11, "wot", "(b & 1)", "flag", "plugin",
                "Wide open throttle из таблицы EX-плагина; живой сверки ещё не было",
                min = 0.0, max = 1.0
            ),
            SignalDefinition(
                "7E0:2104[10]", "7E0", "2104", 10, "fuel_cut", "(b & 8) != 0", "flag", "confirmed",
                "Сверено живьём (поездка 2026-12-09): 11 эпизодов DFCO, 45 сэмплов — педаль отпущена, " +
                    "TCC locked, IPW 0.8 мс против медианы 2.5",
                min = 0.0, max = 1.0
            ),
            SignalDefinition(
                "7E0:2104[23]", "7E0", "2104", 23, "knock_detected", "(b & 1)", "flag", "plugin",
                "Knock detected из таблицы EX-плагина; 2026-12-09: 0/1109, хотя retard до −3.8° активен — " +
                    "бит либо не работает на этой прошивке, либо порог защёлки выше",
                min = 0.0, max = 1.0
            ),
            SignalDefinition(
                "7E0:2119[23-26]", "7E0", "2119", null, "knock_retard_cyl1_4", "(b*0.75)-191.25 на каждый из [23..26]", "°", "confirmed",
                "Поездка 2026-12-09: 99 строк только под нагрузкой 65–98 %, шаг 0.75°, С2 до −1.5°, С4 до −3.8°; " +
                    "формула даёт максимум 0° (0xFF), шкала ужата до -48..0 по наблюдаемым 0xBF; эталона не было",
                min = -48.0, max = 0.0
            ),
            SignalDefinition(
                "7E0:2102[24]", "7E0", "2102", 24, "injector_pulse_width", "(b*0.8192)", "ms", "confirmed",
                "Сверено живьём (поездка 2026-12-09): 1108/1108 сэмплов = байт24×0.8192 (округление до 0.1); " +
                    "0.8 мс на отсечке, 10.6 мс при load 97.6%"
            ),
            SignalDefinition(
                "7E1:21A0[11:12]", "7E1", "21A0", null, "turbine_speed", "((b11*256)+b12)*0.25", "rpm", "confirmed",
                "Скорость турбинного вала; сверено ранее по логу (slip = обороты ДВС − турбина). " +
                    "Шкала 0..7000 — из таблицы EX-плагина",
                min = 0.0, max = 7000.0
            ),
            SignalDefinition(
                "7E1:21A0[13:14]", "7E1", "21A0", null, "output_speed", "((b13*256)+b14)*0.25", "rpm", "confirmed",
                "Выходной вал АКПП; сверено по логу 2026-12-08 (масштаб и положение байт)",
                min = 0.0, max = 7000.0
            ),
            SignalDefinition(
                "7E1:21A0[18:19]", "7E1", "21A0", null, "converter_slip", "((b18*256)+b19)*0.25-512", "rpm", "confirmed",
                "Проскальзывание ГДТ; в крейсе совпадает с «обороты ДВС - турбина» по логу 2026-12-08; " +
                    "формула ниже -512 не опускается",
                min = -512.0, max = 4000.0
            ),
            SignalDefinition(
                "7E1:21A1[6]", "7E1", "21A1", 6, "dt1", "(b & 7)", "raw", "plugin",
                "DT1 Calc из таблицы EX-плагина (токен -214a → PID 0x21A1), маска 3 бита; 2026-12-09: 0 во всех " +
                    "1109 сэмплах (все передачи и скорости) — временно исключён из тика поездки ради каденса",
                min = 0.0, max = 7.0
            ),
            SignalDefinition(
                "7E0:013C", "7E0", "013C", null, "cat_temp_b1s1", "((256A+B)/10)-40", "°C", "confirmed",
                "Поездка 2026-12-09: 743/743 сэмплов; key-on 0.0 °C (0x0190), пуск −8.1, до 809.2 под нагрузкой, " +
                    "616.6 на ХХ в конце. Эталонного термометра катализатора не было"
            ),
            SignalDefinition(
                "7E0:0149", "7E0", "0149", null, "pedal_pos_d", "A*100/255", "%", "confirmed",
                "Поездка 2026-12-09: 743/743 сэмплов; ХХ 14.5–14.9 %, пик 40.8 % в 11:57:33 совпал по тику " +
                    "с пиком 0111 = 42.0 %",
                min = 0.0, max = 100.0
            ),
            SignalDefinition(
                "7E0:0103", "7E0", "0103", null, "fuel_system_status", "byte A bitmask (1=OL, 2=CL, 4=OL-load/DFCO)", "raw", "confirmed",
                "Поездка 2026-12-09: 743/743 сэмплов; 1 → 21 (холодный старт), 2 → 675 (closed loop), " +
                    "4 → 47 (в т.ч. 18 из 21 строк fuel_cut=1)"
            ),
            SignalDefinition(
                "7E0:0114", "7E0", "0114", null, "o2_b1s1_v", "A*0.005", "V", "confirmed",
                "Поездка 2026-12-09: 742/743 сэмплов (пропуск 11:59:45); 0.420 В на холодном старте, " +
                    "переключения 0.035–0.910 В в closed loop, 0.000 В на отсечке fuel_cut=1",
                min = 0.0, max = 1.275
            ),
            SignalDefinition(
                "7E0:0144", "7E0", "0144", null, "cmd_equiv_ratio", "(256A+B)/32768", "lambda", "confirmed",
                "Поездка 2026-12-09: 743/743 сэмплов; 1.000 в closed loop, сдвиг 0.875–1.030 в режиме fuel_sys=4"
            ),
            SignalDefinition(
                "7E0:2111[19]", "7E0", "2111", 19, "ambient_air_temp", "(b-40)", "°C", "hypothesis",
                "Кандидат на температуру наружного воздуха: оба статических снимка 2026-12-09 (11:40 на холодной " +
                    "и 12:02 после поездки) дали 0x28 → 0 °C при уличных ~0 °C, тогда как 0146 отдал −9 → −12 °C; " +
                    "нужна проверка в день с другой погодой",
                min = -40.0, max = 100.0
            )
        )

        internal fun jsonEscape(value: String): String {
            val sb = StringBuilder(value.length + 8)
            for (ch in value) {
                when (ch) {
                    '\\' -> sb.append("\\\\")
                    '"' -> sb.append("\\\"")
                    '\n' -> sb.append("\\n")
                    '\r' -> sb.append("\\r")
                    '\t' -> sb.append("\\t")
                    else -> if (ch.code < 0x20) {
                        sb.append("\\u%04X".format(Locale.US, ch.code))
                    } else {
                        sb.append(ch)
                    }
                }
            }
            return sb.toString()
        }

        /** Полный экспорт сессии для Santa Fe OBD Monitor: метаданные, качество, каталог, сэмплы. */
        internal fun buildSessionJson(export: SessionExport): String = buildString {
            fun str(v: String?): String = v?.let { "\"" + jsonEscape(it) + "\"" } ?: "null"
            fun dbl(v: Double?, digits: Int = 1): String =
                v?.takeIf { it.isFinite() }?.let { "%.${digits}f".format(Locale.US, it) } ?: "null"
            fun int(v: Int?): String = v?.toString() ?: "null"
            fun bool(v: Boolean?): String = v?.toString() ?: "null"
            fun doubles(v: List<Double>?): String =
                v?.let { list -> "[" + list.joinToString(", ") { dbl(it) } + "]" } ?: "null"
            fun num(v: Double?): String = when {
                v == null -> "null"
                v == v.toLong().toDouble() -> v.toLong().toString()
                else -> "%.1f".format(Locale.US, v)
            }

            appendLine("{")
            appendLine("  \"schema\": \"obdscout.session.v1\",")
            appendLine("  \"createdAt\": ${str(export.createdAt)},")
            appendLine("  \"adapter\": {")
            appendLine("    \"banner\": ${str(export.adapterBanner)},")
            appendLine("    \"baudRate\": ${int(export.baudRate)}")
            appendLine("  },")
            appendLine("  \"metadata\": {")
            appendLine("    \"vin\": ${str(export.vin)},")
            appendLine("    \"cvn\": ${str(export.cvn)},")
            appendLine("    \"ecuName\": ${str(export.ecuName)}")
            appendLine("  },")
            appendLine("  \"activeHeaders\": [${export.activeHeaders.joinToString(", ") { str(it) }}],")
            appendLine("  \"mode01Supported\": [${export.supportedMode01.joinToString(", ") { str(it) }}],")
            appendLine("  \"mode01ExtraSnapshot\": [")
            export.mode01ExtraSnapshot.forEachIndexed { idx, e ->
                append(
                    "    {\"pid\": ${str(e.pid)}, \"name\": ${str(e.name)}, " +
                        "\"raw\": ${str(e.rawHex)}, \"decoded\": ${str(e.decoded)}}"
                )
                if (idx != export.mode01ExtraSnapshot.lastIndex) append(",")
                appendLine()
            }
            appendLine("  ],")
            appendLine("  \"signalCatalog\": [")
            SIGNAL_CATALOG.forEachIndexed { idx, s ->
                appendLine("    {")
                appendLine("      \"key\": ${str(s.key)},")
                appendLine("      \"header\": ${str(s.header)},")
                appendLine("      \"command\": ${str(s.command)},")
                appendLine("      \"byteIndex\": ${int(s.byteIndex)},")
                appendLine("      \"name\": ${str(s.name)},")
                appendLine("      \"formula\": ${str(s.formula)},")
                appendLine("      \"units\": ${str(s.units)},")
                appendLine("      \"min\": ${num(s.min)},")
                appendLine("      \"max\": ${num(s.max)},")
                appendLine("      \"status\": ${str(s.status)},")
                appendLine("      \"note\": ${str(s.note)}")
                append("    }")
                if (idx != SIGNAL_CATALOG.lastIndex) append(",")
                appendLine()
            }
            appendLine("  ],")
            appendLine("  \"dtc\": [${export.dtcLines.joinToString(", ") { str(it) }}],")
            appendLine("  \"mode06\": [")
            export.mode06.forEachIndexed { idx, r ->
                append(
                    "    {\"mid\": \"%02X\", \"tid\": \"%02X\", \"uas\": %d, \"value\": %d, \"min\": %d, \"max\": %d}".format(
                        Locale.US, r.mid, r.tid, r.uas, r.value, r.min, r.max
                    )
                )
                if (idx != export.mode06.lastIndex) append(",")
                appendLine()
            }
            appendLine("  ],")

            val gaps = findSampleGaps(export.samples, TRIP_INTERVAL_MS)
            val samples = export.samples
            appendLine("  \"quality\": {")
            appendLine("    \"samples\": ${samples.size},")
            appendLine("    \"usbDropouts\": ${export.usbDropouts},")
            appendLine("    \"gaps\": [${gaps.joinToString(", ") { "{\"at\": ${it.atMs}, \"intervalMs\": ${it.intervalMs}}" }}],")
            appendLine(
                "    \"missing\": {" +
                    "\"rpm\": ${samples.count { it.rpm == null }}, " +
                    "\"speed\": ${samples.count { it.speedKph == null }}, " +
                    "\"coolant\": ${samples.count { it.coolantC == null }}, " +
                    "\"gear\": ${samples.count { it.gear == null }}, " +
                    "\"maf\": ${samples.count { it.mafGps == null }}}" 
            )
            appendLine("  },")
            appendLine("  \"samples\": [")
            samples.forEachIndexed { idx, s ->
                appendLine("    {")
                appendLine("      \"t\": ${s.epochMs},")
                appendLine("      \"time\": ${str(s.timeText)},")
                appendLine("      \"rpm\": ${dbl(s.rpm)},")
                appendLine("      \"speed\": ${int(s.speedKph)},")
                appendLine("      \"throttle\": ${dbl(s.throttlePct)},")
                appendLine("      \"coolant\": ${int(s.coolantC)},")
                appendLine("      \"gear\": ${int(s.gear)},")
                appendLine("      \"gearLabel\": ${str(s.gear?.let { gearLabel(it) })},")
                appendLine("      \"load\": ${dbl(s.loadPct)},")
                appendLine("      \"maf\": ${dbl(s.mafGps, 2)},")
                appendLine("      \"map\": ${int(s.mapKpa)},")
                appendLine("      \"iat\": ${int(s.iatC)},")
                appendLine("      \"fuel\": ${dbl(s.fuelLevelPct)},")
                appendLine("      \"stft\": ${dbl(s.shortTrimPct)},")
                appendLine("      \"ltft\": ${dbl(s.longTrimPct)},")
                appendLine("      \"timing\": ${dbl(s.timingAdvanceDeg)},")
                appendLine("      \"lambda\": ${dbl(s.lambda)},")
                appendLine("      \"runTimeS\": ${int(s.engineRunSec)},")
                appendLine("      \"moduleVoltage\": ${dbl(s.moduleVoltage, 3)},")
                appendLine("      \"adapterVoltage\": ${dbl(s.adapterVoltage, 3)},")
                appendLine("      \"cvvtOilC\": ${dbl(s.cvvtOilC)},")
                appendLine("      \"wot\": ${bool(s.wot)},")
                appendLine("      \"fuelCut\": ${bool(s.fuelCut)},")
                appendLine("      \"knock\": ${bool(s.knock)},")
                appendLine("      \"knockRetard\": ${doubles(s.knockRetardDeg)},")
                appendLine("      \"outputRpm\": ${dbl(s.outputRpm)},")
                appendLine("      \"slipRpm\": ${dbl(s.slipRpm)},")
                appendLine("      \"turbineRpm\": ${dbl(s.turbineRpm)},")
                appendLine("      \"tccLock\": ${bool(s.tccLock)},")
                appendLine("      \"dt1\": ${int(s.dt1)},")
                appendLine("      \"ipwMs\": ${dbl(s.ipwMs)},")
                appendLine("      \"catTempC\": ${dbl(s.catTempC)},")
                appendLine("      \"pedalDPct\": ${dbl(s.pedalDPct)},")
                appendLine("      \"fuelSysStatus\": ${int(s.fuelSysStatus)},")
                appendLine("      \"o2B1S1V\": ${dbl(s.o2B1S1V, 3)},")
                appendLine("      \"cmdLambda\": ${dbl(s.cmdLambda, 3)},")
                appendLine("      \"frame_7E0_2102\": ${str(s.gearHex)},")
                appendLine("      \"frame_7E1_21A0\": ${str(s.tcuHex)}")
                append("    }")
                if (idx != samples.lastIndex) append(",")
                appendLine()
            }
            appendLine("  ]")
            appendLine("}")
        }

        internal fun buildTripCsv(samples: List<TripSample>): String = buildString {
            fun flag(v: Boolean?): String = v?.let { if (it) "1" else "0" } ?: ""
            fun dblCell(v: Double?): String = v?.let { "%.1f".format(Locale.US, it) } ?: ""
            appendLine(
                "epoch_ms;time;rpm;speed_kmh;throttle_pct;coolant_c;gear;load_pct;maf_gs;map_kpa;" +
                    "iat_c;fuel_pct;stft_pct;ltft_pct;timing_deg;lambda;run_s;vbat;atrv_v;" +
                    "frame_7E0_2102;frame_7E1_21A0;" +
                    "cvvt_c;wot;fuel_cut;knock;kr1_deg;kr2_deg;kr3_deg;kr4_deg;output_rpm;slip_rpm;tcc_lock;turbine_rpm;dt1;ipw_ms;" +
                    "cat_temp_c;pedal_d_pct;fuel_sys;o2_b1s1_v;cmd_lambda"
            )
            samples.forEach { s ->
                appendLine(
                    listOf(
                        s.epochMs.toString(),
                        s.timeText,
                        s.rpm?.let { "%.1f".format(Locale.US, it) } ?: "",
                        s.speedKph?.toString() ?: "",
                        s.throttlePct?.let { "%.1f".format(Locale.US, it) } ?: "",
                        s.coolantC?.toString() ?: "",
                        s.gear?.let { gearLabel(it) } ?: "",
                        s.loadPct?.let { "%.1f".format(Locale.US, it) } ?: "",
                        s.mafGps?.let { "%.2f".format(Locale.US, it) } ?: "",
                        s.mapKpa?.toString() ?: "",
                        s.iatC?.toString() ?: "",
                        s.fuelLevelPct?.let { "%.1f".format(Locale.US, it) } ?: "",
                        s.shortTrimPct?.let { "%.1f".format(Locale.US, it) } ?: "",
                        s.longTrimPct?.let { "%.1f".format(Locale.US, it) } ?: "",
                        s.timingAdvanceDeg?.let { "%.1f".format(Locale.US, it) } ?: "",
                        s.lambda?.let { "%.1f".format(Locale.US, it) } ?: "",
                        s.engineRunSec?.toString() ?: "",
                        s.moduleVoltage?.let { "%.3f".format(Locale.US, it) } ?: "",
                        s.adapterVoltage?.let { "%.3f".format(Locale.US, it) } ?: "",
                        s.gearHex ?: "",
                        s.tcuHex ?: "",
                        dblCell(s.cvvtOilC),
                        flag(s.wot),
                        flag(s.fuelCut),
                        flag(s.knock),
                        dblCell(s.knockRetardDeg?.getOrNull(0)),
                        dblCell(s.knockRetardDeg?.getOrNull(1)),
                        dblCell(s.knockRetardDeg?.getOrNull(2)),
                        dblCell(s.knockRetardDeg?.getOrNull(3)),
                        dblCell(s.outputRpm),
                        dblCell(s.slipRpm),
                        flag(s.tccLock),
                        dblCell(s.turbineRpm),
                        s.dt1?.toString() ?: "",
                        dblCell(s.ipwMs),
                        dblCell(s.catTempC),
                        dblCell(s.pedalDPct),
                        s.fuelSysStatus?.toString() ?: "",
                        s.o2B1S1V?.let { "%.3f".format(Locale.US, it) } ?: "",
                        s.cmdLambda?.let { "%.3f".format(Locale.US, it) } ?: ""
                    ).joinToString(";")
                )
            }
        }

        /** Intervals between samples that exceed expectedIntervalMs * toleranceFactor (lost samples / USB drops). */
        internal fun findSampleGaps(
            samples: List<TripSample>,
            expectedIntervalMs: Long,
            toleranceFactor: Double = 2.0
        ): List<SampleGap> {
            if (samples.size < 2) return emptyList()
            val threshold = (expectedIntervalMs * toleranceFactor).toLong()
            val gaps = mutableListOf<SampleGap>()
            for (i in 1 until samples.size) {
                val interval = samples[i].epochMs - samples[i - 1].epochMs
                if (interval > threshold) gaps.add(SampleGap(samples[i].epochMs, interval))
            }
            return gaps
        }

        internal fun formatTripSummary(samples: List<TripSample>): String {
            if (samples.isEmpty()) return "(нет данных лога поездки)"
            val first = samples.first()
            val last = samples.last()
            val totalSec = ((last.epochMs - first.epochMs) / 1000).coerceAtLeast(0)
            val rpmValues = samples.mapNotNull { it.rpm }
            val speedValues = samples.mapNotNull { it.speedKph }
            val coolantValues = samples.mapNotNull { it.coolantC }
            val rpmRange = if (rpmValues.isEmpty()) "—"
            else "%.0f–%.0f".format(Locale.US, rpmValues.min(), rpmValues.max())
            val speedRange = if (speedValues.isEmpty()) "—"
            else "%d–%d".format(Locale.US, speedValues.min(), speedValues.max())
            val coolantRange = if (coolantValues.isEmpty()) "—"
            else "%d–%d".format(Locale.US, coolantValues.min(), coolantValues.max())

            val gears = samples.mapNotNull { it.gear }
            val gearText = buildString {
                val pnCount = gears.count { it == 0 }
                val rCount = gears.count { it == GEAR_REVERSE }
                if (pnCount > 0) append("P/N×$pnCount")
                if (rCount > 0) {
                    if (isNotEmpty()) append(' ')
                    append("R×$rCount")
                }
                for (g in 1..6) {
                    val n = gears.count { it == g }
                    if (n > 0) {
                        if (isNotEmpty()) append(' ')
                        append("$g×$n")
                    }
                }
            }

            return "Start ${first.timeText} -> Stop ${last.timeText}, ${samples.size} сэмплов, " +
                "${totalSec / 60} мин ${totalSec % 60} с | RPM $rpmRange | Speed $speedRange км/ч | ОЖ $coolantRange °C" +
                if (gearText.isNotEmpty()) " | Передачи: $gearText" else ""
        }

        internal fun extendedPidsForHeader(header: String): List<String> {
            val base = (0x00..0x30).map { "21%02X".format(Locale.US, it) } + listOf("2180", "21A0")
            return when (header) {
                // TCU data block: 21A0 answers with a 30-byte record, so 21A1..21BF is real data.
                "7E1" -> base + (0xA1..0xBF).map { "21%02X".format(Locale.US, it) }
                // ECM 7E0 2180 = 07 00 00 00 -> support mask claims 2181..2183.
                "7E0" -> base + listOf("2181", "2182", "2183")
                else -> base
            }
        }

        internal fun decodeMode01Rpm(payload: ByteArray): Double? {
            if (payload.size < 4) return null
            if (((payload[0].toInt() and 0xFF) != 0x41) || ((payload[1].toInt() and 0xFF) != 0x0C)) return null
            val raw = ((payload[2].toInt() and 0xFF) shl 8) + (payload[3].toInt() and 0xFF)
            return raw / 4.0
        }

        internal fun decodeMode01Speed(payload: ByteArray): Int? {
            if (payload.size < 3) return null
            if (((payload[0].toInt() and 0xFF) != 0x41) || ((payload[1].toInt() and 0xFF) != 0x0D)) return null
            return payload[2].toInt() and 0xFF
        }

        internal fun decodeMode01Throttle(payload: ByteArray): Double? {
            if (payload.size < 3) return null
            if (((payload[0].toInt() and 0xFF) != 0x41) || ((payload[1].toInt() and 0xFF) != 0x11)) return null
            return (payload[2].toInt() and 0xFF) * 100.0 / 255.0
        }

        private fun mode01PayloadOrNull(payload: ByteArray?, pidByte: Int, minSize: Int): ByteArray? {
            if (payload == null || payload.size < minSize) return null
            if ((payload[0].toInt() and 0xFF) != 0x41) return null
            if ((payload[1].toInt() and 0xFF) != (pidByte and 0xFF)) return null
            return payload
        }

        /** PIDs 0104 (load) and 012F (fuel level): A*100/255 %. */
        internal fun decodeMode01PercentByte(payload: ByteArray?, pidByte: Int): Double? {
            val p = mode01PayloadOrNull(payload, pidByte, 3) ?: return null
            return (p[2].toInt() and 0xFF) * 100.0 / 255.0
        }

        /** 0110 MAF: (256A+B)/100 g/s. */
        internal fun decodeMode01Maf(payload: ByteArray?): Double? {
            val p = mode01PayloadOrNull(payload, 0x10, 4) ?: return null
            return (((p[2].toInt() and 0xFF) shl 8) or (p[3].toInt() and 0xFF)) / 100.0
        }

        /** 010B intake manifold pressure: A kPa. */
        internal fun decodeMode01Map(payload: ByteArray?): Int? {
            val p = mode01PayloadOrNull(payload, 0x0B, 3) ?: return null
            return p[2].toInt() and 0xFF
        }

        /** 010F intake air temperature: A-40 °C. */
        internal fun decodeMode01Iat(payload: ByteArray?): Int? {
            val p = mode01PayloadOrNull(payload, 0x0F, 3) ?: return null
            return (p[2].toInt() and 0xFF) - 40
        }

        /** 0106/0107 fuel trims: (A-128)*100/128 %. */
        internal fun decodeMode01Trim(payload: ByteArray?, pidByte: Int): Double? {
            val p = mode01PayloadOrNull(payload, pidByte, 3) ?: return null
            return ((p[2].toInt() and 0xFF) - 128) * 100.0 / 128.0
        }

        /** 010E timing advance: A/2-64 °. */
        internal fun decodeMode01Timing(payload: ByteArray?): Double? {
            val p = mode01PayloadOrNull(payload, 0x0E, 3) ?: return null
            return (p[2].toInt() and 0xFF) / 2.0 - 64.0
        }

        /** 0124 commanded equivalence ratio: (256A+B)/32768. */
        internal fun decodeMode01Lambda(payload: ByteArray?): Double? {
            val p = mode01PayloadOrNull(payload, 0x24, 4) ?: return null
            val raw = ((p[2].toInt() and 0xFF) shl 8) or (p[3].toInt() and 0xFF)
            return raw / 32768.0
        }

        /** 011F engine run time: (256A+B) seconds since engine start. */
        internal fun decodeMode01RunTime(payload: ByteArray?): Int? {
            val p = mode01PayloadOrNull(payload, 0x1F, 4) ?: return null
            return ((p[2].toInt() and 0xFF) shl 8) or (p[3].toInt() and 0xFF)
        }

        /** 0142 control module voltage: (256A+B)/1000 V. */
        internal fun decodeMode01ModuleVoltage(payload: ByteArray?): Double? {
            val p = mode01PayloadOrNull(payload, 0x42, 4) ?: return null
            return (((p[2].toInt() and 0xFF) shl 8) or (p[3].toInt() and 0xFF)) / 1000.0
        }

        /** 0101 monitor status: A7=MIL, A&0x7F=DTC count, B..D=readiness bitmasks. */
        internal fun decodeMode01MilStatus(payload: ByteArray?): String? {
            val p = mode01PayloadOrNull(payload, 0x01, 6) ?: return null
            val a = p[2].toInt() and 0xFF
            val b = p[3].toInt() and 0xFF
            val c = p[4].toInt() and 0xFF
            val d = p[5].toInt() and 0xFF
            val mil = if ((a and 0x80) != 0) "ON" else "OFF"
            val dtcCount = a and 0x7F
            return "MIL=$mil, DTC=$dtcCount, B=0x%02X C=0x%02X D=0x%02X".format(Locale.US, b, c, d)
        }

        /** 0141 monitor status this drive cycle: 4-byte readiness bitmask A..D. */
        internal fun decodeMode01DriveCycleStatus(payload: ByteArray?): String? {
            val p = mode01PayloadOrNull(payload, 0x41, 6) ?: return null
            return "A=0x%02X B=0x%02X C=0x%02X D=0x%02X".format(
                Locale.US,
                p[2].toInt() and 0xFF,
                p[3].toInt() and 0xFF,
                p[4].toInt() and 0xFF,
                p[5].toInt() and 0xFF
            )
        }

        /** 0103 fuel system status (Bank 1 byte A): 1=OL cold, 2=CL, 4=OL load/DFCO, 8=OL fault, 16=CL fault. */
        internal fun decodeMode01FuelSystemStatus(payload: ByteArray?): Int? {
            val p = mode01PayloadOrNull(payload, 0x03, 4) ?: return null
            return p[2].toInt() and 0xFF
        }

        internal fun formatFuelSystemStatus(code: Int): String = when (code) {
            0 -> "OFF(0)"
            1 -> "OL-cold(1)"
            2 -> "CL(2)"
            4 -> "OL-load/DFCO(4)"
            8 -> "OL-fault(8)"
            16 -> "CL-fault(16)"
            else -> "0x%02X".format(Locale.US, code)
        }

        /** 0114 O2 B1S1 voltage: A*0.005 V. */
        internal fun decodeMode01O2Voltage(payload: ByteArray?): Double? {
            val p = mode01PayloadOrNull(payload, 0x14, 4) ?: return null
            return (p[2].toInt() and 0xFF) * 0.005
        }

        /** 0114 O2 B1S1 STFT: (B-128)*100/128 %, or null when B=0xFF (sensor not used in trim). */
        internal fun decodeMode01O2Trim(payload: ByteArray?): Double? {
            val p = mode01PayloadOrNull(payload, 0x14, 4) ?: return null
            val b = p[3].toInt() and 0xFF
            if (b == 0xFF) return null
            return (b - 128) * 100.0 / 128.0
        }

        /** 2-byte unsigned SAE J1979 counters/distances: 0121, 0131 (km), 014D, 014E (min). */
        internal fun decodeMode01U16(payload: ByteArray?, pidByte: Int): Int? {
            val p = mode01PayloadOrNull(payload, pidByte, 4) ?: return null
            return ((p[2].toInt() and 0xFF) shl 8) or (p[3].toInt() and 0xFF)
        }

        /** 1-byte unsigned SAE J1979 values: 0130 (warm-ups), 0133 (barometric kPa). */
        internal fun decodeMode01U8(payload: ByteArray?, pidByte: Int): Int? {
            val p = mode01PayloadOrNull(payload, pidByte, 3) ?: return null
            return p[2].toInt() and 0xFF
        }

        /** 013C catalyst temperature B1S1: ((256A+B)/10)-40 °C. */
        internal fun decodeMode01CatTemp(payload: ByteArray?): Double? {
            val p = mode01PayloadOrNull(payload, 0x3C, 4) ?: return null
            val raw = ((p[2].toInt() and 0xFF) shl 8) or (p[3].toInt() and 0xFF)
            return raw / 10.0 - 40.0
        }

        /** 0143 absolute load value: (256A+B)*100/255 %. */
        internal fun decodeMode01AbsLoad(payload: ByteArray?): Double? {
            val p = mode01PayloadOrNull(payload, 0x43, 4) ?: return null
            val raw = ((p[2].toInt() and 0xFF) shl 8) or (p[3].toInt() and 0xFF)
            return raw * 100.0 / 255.0
        }

        /** 0144 commanded air-fuel equivalence ratio (lambda): (256A+B)/32768. */
        internal fun decodeMode01EquivRatio(payload: ByteArray?): Double? {
            val p = mode01PayloadOrNull(payload, 0x44, 4) ?: return null
            val raw = ((p[2].toInt() and 0xFF) shl 8) or (p[3].toInt() and 0xFF)
            return raw / 32768.0
        }

        /** 0146 ambient air temperature: A-40 °C. */
        internal fun decodeMode01AmbientTemp(payload: ByteArray?): Int? {
            val p = mode01PayloadOrNull(payload, 0x46, 3) ?: return null
            return (p[2].toInt() and 0xFF) - 40
        }

        /** 0155/0156 secondary O2 trim: Bank 1 (A-128)*100/128 %, optional Bank 2 (B if present and != 0xFF). */
        internal fun decodeMode01SecondaryTrim(payload: ByteArray?, pidByte: Int): Pair<Double, Double?>? {
            val p = mode01PayloadOrNull(payload, pidByte, 3) ?: return null
            val b1 = ((p[2].toInt() and 0xFF) - 128) * 100.0 / 128.0
            val b2 = if (p.size >= 4) {
                val rawB = p[3].toInt() and 0xFF
                if (rawB == 0xFF) null else (rawB - 128) * 100.0 / 128.0
            } else {
                null
            }
            return b1 to b2
        }

        /** Human-readable SAE J1979 decoding for the 22 extra Mode 01 PIDs in the full-scan snapshot. */
        internal fun decodeExtraMode01Summary(pid: String, payload: ByteArray?): String? {
            if (payload == null) return null
            return when (pid.uppercase()) {
                "0101" -> decodeMode01MilStatus(payload)
                "0141" -> decodeMode01DriveCycleStatus(payload)
                "0121" -> decodeMode01U16(payload, 0x21)?.let { "$it км" }
                "014D" -> decodeMode01U16(payload, 0x4D)?.let { "$it мин" }
                "0130" -> decodeMode01U8(payload, 0x30)?.let { "$it прогревов" }
                "0131" -> decodeMode01U16(payload, 0x31)?.let { "$it км" }
                "014E" -> decodeMode01U16(payload, 0x4E)?.let { "$it мин" }
                "013C" -> decodeMode01CatTemp(payload)?.let { "%.1f °C".format(Locale.US, it) }
                "0146" -> decodeMode01AmbientTemp(payload)?.let { "сырое $it °C (не ambient)" }
                "0133" -> decodeMode01U8(payload, 0x33)?.let { "$it кПа" }
                "0149" -> decodeMode01PercentByte(payload, 0x49)?.let { "%.1f %%".format(Locale.US, it) }
                "014A" -> decodeMode01PercentByte(payload, 0x4A)?.let { "%.1f %%".format(Locale.US, it) }
                "0145" -> decodeMode01PercentByte(payload, 0x45)?.let { "%.1f %%".format(Locale.US, it) }
                "0147" -> decodeMode01PercentByte(payload, 0x47)?.let { "%.1f %%".format(Locale.US, it) }
                "014C" -> decodeMode01PercentByte(payload, 0x4C)?.let { "%.1f %%".format(Locale.US, it) }
                "0143" -> decodeMode01AbsLoad(payload)?.let { "%.1f %%".format(Locale.US, it) }
                "0103" -> {
                    val b1 = decodeMode01FuelSystemStatus(payload) ?: return null
                    val b2 = payload[3].toInt() and 0xFF
                    "B1=${formatFuelSystemStatus(b1)}, B2=${formatFuelSystemStatus(b2)}"
                }
                "0114" -> {
                    val v = decodeMode01O2Voltage(payload) ?: return null
                    val stft = decodeMode01O2Trim(payload)
                    val stftText = stft?.let { "%.1f %%".format(Locale.US, it) } ?: "N/A (0xFF)"
                    "%.3f В, STFT=".format(Locale.US, v) + stftText
                }
                "0144" -> decodeMode01EquivRatio(payload)?.let { "λ=%.3f".format(Locale.US, it) }
                "012E" -> decodeMode01PercentByte(payload, 0x2E)?.let { "%.1f %%".format(Locale.US, it) }
                "0155" -> decodeMode01SecondaryTrim(payload, 0x55)?.let { (b1, b2) ->
                    val tail = b2?.let { ", B2=%.1f %%".format(Locale.US, it) } ?: ""
                    "B1=%.1f %%".format(Locale.US, b1) + tail
                }
                "0156" -> decodeMode01SecondaryTrim(payload, 0x56)?.let { (b1, b2) ->
                    val tail = b2?.let { ", B2=%.1f %%".format(Locale.US, it) } ?: ""
                    "B1=%.1f %%".format(Locale.US, b1) + tail
                }
                else -> null
            }
        }

        /** ATRV: "14.4V" -> 14.4 В (напряжение на разъёме OBD, меряет сам адаптер). */
        internal fun decodeAdapterVoltage(raw: String?): Double? {
            val text = raw?.trim()?.removeSuffix("V")?.removeSuffix("v")?.trim() ?: return null
            val value = text.toDoubleOrNull() ?: return null
            return if (value in 0.0..30.0) value else null
        }

        /** CVN (0906): 49 06 [NODI] CVN4. Some ECUs omit NODI and answer 49 06 CVN4. */
        internal fun decodeCvn(payload: ByteArray?): String? {
            if (payload == null || payload.size < 6) return null
            if ((payload[0].toInt() and 0xFF) != 0x49 || (payload[1].toInt() and 0xFF) != 0x06) return null
            val start = if (payload.size >= 7) 3 else 2
            return payload.copyOfRange(start, start + 4).joinToString("") {
                "%02X".format(Locale.US, it.toInt() and 0xFF)
            }
        }

        internal fun decodeEcuName(payload: ByteArray?): String? {
            if (payload == null || payload.size < 4) return null
            if ((payload[0].toInt() and 0xFF) != 0x49 || (payload[1].toInt() and 0xFF) != 0x0A) return null
            val name = payload.drop(2)
                .map { (it.toInt() and 0xFF).toChar() }
                .filter { it.code in 32..126 }
                .joinToString("")
                .trim()
            return name.takeIf { it.length >= 4 }
        }

        /**
         * One-line UDS presence result: positive 0x62 data, negative 0x7F response (module alive),
         * or no answer at all. did="" means both probe DIDs were tried without response.
         */
        internal fun describeUdsProbe(
            header: String,
            did: String,
            payload: ByteArray?,
            responderCanId: String? = null
        ): String {
            val didText = did.ifEmpty { MODULE_PROBE_DIDS.joinToString("/") }
            if (payload == null || payload.isEmpty()) {
                return "Модуль $header: нет ответа ($didText)"
            }
            val sid = payload[0].toInt() and 0xFF
            val expectedResp = "%03X".format(Locale.US, header.toInt(16) + 8)
            val viaNote = if (!responderCanId.isNullOrEmpty() && responderCanId != expectedResp) {
                " с $responderCanId"
            } else {
                ""
            }
            if (sid == 0x7F) {
                val nrc = if (payload.size >= 3) payload[2].toInt() and 0xFF else -1
                val nrcText = nrcLabel(nrc)?.let {
                    "NRC 0x%02X (%s)".format(Locale.US, nrc, it)
                } ?: "NRC 0x%02X".format(Locale.US, nrc)
                return "Модуль %s: %s%s на %s (присутствует, DID закрыт)".format(
                    Locale.US, header, nrcText, viaNote, didText
                )
            }
            val hex = payload.take(12).joinToString(" ") {
                "%02X".format(Locale.US, it.toInt() and 0xFF)
            }
            val ascii = payload.drop(3)
                .map { (it.toInt() and 0xFF).toChar() }
                .filter { it.code in 32..126 }
                .joinToString("")
                .trim()
            val tail = if (ascii.length >= 4) " | ASCII: $ascii" else ""
            return "Модуль $header: ответ$viaNote $didText (${payload.size}B): $hex$tail"
        }

        /** Разведка 7C6: логируем только положительный 0x62 с эхом запрошенного DID, без NRC-шума. */
        internal fun describeClusterSweepAnswer(
            header: String,
            did: String,
            payload: ByteArray?,
            responderCanId: String? = null
        ): String? {
            if (payload == null || payload.size < 3) return null
            if ((payload[0].toInt() and 0xFF) != 0x62) return null
            val didHi = did.substring(2, 4).toInt(16)
            val didLo = did.substring(4, 6).toInt(16)
            if ((payload[1].toInt() and 0xFF) != didHi ||
                (payload[2].toInt() and 0xFF) != didLo
            ) {
                return null
            }
            val hex = payload.take(40).joinToString(" ") {
                "%02X".format(Locale.US, it.toInt() and 0xFF)
            }
            val ascii = payload.drop(3)
                .map { (it.toInt() and 0xFF).toChar() }
                .filter { it.code in 32..126 }
                .joinToString("")
                .trim()
            val tail = if (ascii.length >= 4) " | ASCII: $ascii" else ""
            val expectedResp = "%03X".format(Locale.US, header.toInt(16) + 8)
            val viaNote = if (!responderCanId.isNullOrEmpty() && responderCanId != expectedResp) {
                " с $responderCanId"
            } else {
                ""
            }
            return "$header $did (${payload.size}B): $hex$tail$viaNote"
        }

        /** Человекочитаемая подпись частых NRC (ISO 14229); null — метка не нужна. */
        internal fun nrcLabel(nrc: Int): String? = when (nrc) {
            0x11 -> "сервис не поддерживается"
            else -> null
        }

        /** Unique modules that answered at least one probe DID (a module may answer F187 and F190). */
        internal fun countAnsweredModules(lines: List<String>): Int {
            val moduleRegex = Regex("^Модуль ([0-9A-Fa-f]{3}):")
            return lines.asSequence()
                .filterNot { it.contains("нет ответа") }
                .mapNotNull { moduleRegex.find(it)?.groupValues?.get(1)?.uppercase() }
                .distinct()
                .count()
        }

        internal fun formatLiveAnchors(rpm: Double?, speedKph: Int?, throttlePct: Double?): String {            val rpmStr = rpm?.let { "%.1f".format(Locale.US, it) } ?: "—"
            val speedStr = speedKph?.toString() ?: "—"
            val throttleStr = throttlePct?.let { "%.1f%%".format(Locale.US, it) } ?: "—"
            return "RPM=$rpmStr | Speed=$speedStr км/ч | Дроссель=$throttleStr"
        }

        /**
         * Bytes that stay constant across every snapshot of each state and differ between states.
         * Single alternating samples are ignored: each state needs at least two captures.
         */
        internal fun findStateMarkers(snapshots: List<DiffSnapshot>): List<StateByteMarker> {
            val grouped = snapshots
                .filter { it.stateLabel.isNotEmpty() }
                .groupBy { it.stateLabel }
                .filterValues { it.size >= 2 }
            if (grouped.size < 2) return emptyList()

            val allKeys = grouped.values.flatten().flatMap { it.frames.keys }.distinct()
            val markers = mutableListOf<StateByteMarker>()

            for (key in allKeys) {
                val arraysByState = LinkedHashMap<String, List<ByteArray>>()
                var skipKey = false
                for ((state, snaps) in grouped) {
                    val arrays = snaps.mapNotNull { it.frames[key] }
                    if (arrays.size != snaps.size) {
                        skipKey = true
                        break
                    }
                    arraysByState[state] = arrays
                }
                if (skipKey) continue

                val minLen = arraysByState.values.minOf { arrays -> arrays.minOf { it.size } }
                // Skip service header bytes [00]=0x61 and [01]=PID, same as compareSnapshots.
                for (i in 2 until minLen) {
                    val values = LinkedHashMap<String, Int>()
                    var stable = true
                    for ((state, arrays) in arraysByState) {
                        val distinct = arrays.map { it[i].toInt() and 0xFF }.distinct()
                        if (distinct.size != 1) {
                            stable = false
                            break
                        }
                        values[state] = distinct.single()
                    }
                    if (!stable) continue
                    if (values.values.distinct().size >= 2) {
                        markers.add(StateByteMarker(key, i, values))
                    }
                }
            }
            return markers
        }

        internal fun formatStateMarker(marker: StateByteMarker): String {
            val parts = marker.byState.entries.joinToString(" ") { (state, value) ->
                "%s=%02X".format(Locale.US, state, value)
            }
            return "%s [%02d]: %s".format(Locale.US, marker.targetKey, marker.byteIndex, parts)
        }

        internal fun decodeMode01Bitmask(basePid: Int, payload: ByteArray): Pair<List<String>, Boolean> {
            if (payload.size < 6) return emptyList<String>() to false
            if ((payload[0].toInt() and 0xFF) != 0x41) return emptyList<String>() to false
            if ((payload[1].toInt() and 0xFF) != (basePid and 0xFF)) return emptyList<String>() to false

            val supported = mutableListOf<String>()
            var hasNextBlock = false
            for (bitIdx in 0 until 32) {
                val byteVal = payload[2 + (bitIdx / 8)].toInt() and 0xFF
                val mask = 1 shl (7 - (bitIdx % 8))
                if ((byteVal and mask) != 0) {
                    val pidNum = basePid + bitIdx + 1
                    supported.add("01%02X".format(Locale.US, pidNum))
                    if (bitIdx == 31) hasNextBlock = true
                }
            }
            return supported to hasNextBlock
        }

        internal fun compareSnapshots(a: DiffSnapshot, b: DiffSnapshot): DiffComparison {
            val changes = mutableListOf<ByteChange>()
            val allKeys = (a.frames.keys + b.frames.keys).distinct()
            for (key in allKeys) {
                val bytesA = a.frames[key] ?: continue
                val bytesB = b.frames[key] ?: continue
                val len = minOf(bytesA.size, bytesB.size)
                // Skip service response header bytes [00]=0x61 and [01]=PID.
                for (i in 2 until len) {
                    val va = bytesA[i].toInt() and 0xFF
                    val vb = bytesB[i].toInt() and 0xFF
                    if (va != vb) {
                        changes.add(ByteChange(key, i, va, vb))
                    }
                }
            }
            return DiffComparison(a.label, b.label, changes)
        }

        internal fun formatByteChange(change: ByteChange): String {
            return "%s [%02d]: %02X -> %02X (dec: %d -> %d | -40: %d -> %d)".format(
                Locale.US,
                change.targetKey,
                change.byteIndex,
                change.oldVal,
                change.newVal,
                change.oldVal,
                change.newVal,
                change.oldVal - 40,
                change.newVal - 40
            )
        }
    }

    private val engineScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val timeFormatter = DateTimeFormatter.ofPattern("HH:mm:ss", Locale.US)

    private fun timeNow(): String = LocalTime.now().format(timeFormatter)

    private fun timeAt(epochMs: Long): String =
        Instant.ofEpochMilli(epochMs).atZone(ZoneId.systemDefault()).toLocalTime().format(timeFormatter)

    private val _state = MutableStateFlow(ScoutUiState())
    val state: StateFlow<ScoutUiState> = _state.asStateFlow()

    @Volatile
    private var elmBanner: String = ""

    @Volatile
    private var supportedMode01Pids: List<String> = emptyList()

    @Volatile
    private var respondingHeaders: List<String> = emptyList()

    @Volatile
    private var cvnValue: String? = null

    @Volatile
    private var ecuNameValue: String? = null

    @Volatile
    private var vinValue: String? = null

    @Volatile
    private var udsVin: String? = null

    @Volatile
    private var dtcReportLines: List<String> = emptyList()

    @Volatile
    private var mode01ExtraSnapshot: List<Mode01SnapshotEntry> = emptyList()

    @Volatile
    private var mode06Records: List<Mode06Record> = emptyList()

    /** Все MID из карты поддержки (0600..06E0), даже если ответ по MID пустой: их перечитываем после поездки. */
    @Volatile
    private var mode06SupportedMids: List<Int> = emptyList()

    @Volatile
    private var mode06Probed = false

    @Volatile
    private var tripMode06Delta: List<String> = emptyList()

    @Volatile
    private var tripLogActive = false

    @Volatile
    private var tripUsbDropouts = 0

    init {
        transport.startUsbMonitoring()
        engineScope.launch {
            transport.isDeviceAttached.collect { attached ->
                _state.update { it.copy(usbAttached = attached) }
                val current = _state.value
                if (attached && !current.isConnected && !current.isBusy) {
                    ensureConnected()
                }
            }
        }
        engineScope.launch {
            transport.isConnected.collect { connected ->
                if (!connected && _state.value.isConnected) {
                    _state.update {
                        it.copy(
                            isConnected = false,
                            statusText = if (it.isBusy) it.statusText else "USB-адаптер отключён"
                        )
                    }
                    appendLog("USB-адаптер отключён")
                    if (tripLogActive) tripUsbDropouts++
                }
            }
        }
    }

    private val connectMutex = Mutex()

    suspend fun ensureConnected(): Boolean = connectMutex.withLock {
        withContext(Dispatchers.IO) {
        if (transport.isConnected.value && _state.value.isConnected) return@withContext true

        _state.update { it.copy(isBusy = true, statusText = "Поиск USB CH340...") }

        for (baud in BAUD_CANDIDATES) {
            currentCoroutineContext().ensureActive()
            appendLog("Пробую подключиться на $baud бод...")
            val conn = transport.connect(baud)
            if (conn.isFailure) {
                val msg = conn.exceptionOrNull()?.message ?: "USB не найден"
                _state.update { it.copy(isBusy = false, isConnected = false, statusText = msg) }
                appendLog("Ошибка USB: $msg")
                return@withContext false
            }

            val init = elmClient.initialize()
            val banner = init.getOrNull().orEmpty()
            if (init.isSuccess && banner.contains("ELM", ignoreCase = true)) {
                elmBanner = banner.lines().lastOrNull { it.isNotBlank() }.orEmpty()
                _state.update {
                    it.copy(
                        isConnected = true,
                        isBusy = false,
                        baudRate = baud,
                        statusText = "Подключено: $elmBanner ($baud)"
                    )
                }
                appendLog("OK: $elmBanner @ $baud бод")
                return@withContext true
            }

            val initError = init.exceptionOrNull()?.message ?: banner
            appendLog("На $baud бод ELM327 не ответил ($initError), пробую следующую скорость...")
            transport.disconnect()
        }

        _state.update {
            it.copy(
                isBusy = false,
                isConnected = false,
                statusText = "ELM327 не отвечает (38400/115200)"
            )
        }
        false
        }
    }

    suspend fun runFullScan() = withContext(Dispatchers.IO) {
        if (!ensureConnected()) return@withContext

        _state.update {
            it.copy(
                isBusy = true,
                progress = 0.02f,
                statusText = "Полный скан ЭБУ...",
                discoveredMode21 = emptyList(),
                moduleProbes = emptyList()
            )
        }
        dtcReportLines = emptyList()
        mode01ExtraSnapshot = emptyList()
        mode06Records = emptyList()
        mode06SupportedMids = emptyList()
        mode06Probed = false

        try {
            appendLog("=== СТАРТ ПОЛНОГО СКАНА (READ-ONLY) ===")

            elmClient.sendRawCommand("ATSH 7E0")
            val vinRaw = querySafe("0902")
            val calRaw = querySafe("0904")
            val vinAscii = decodeAsciiIfPossible(vinRaw, "7E8")
            vinValue = vinAscii
            appendLog("VIN (0902): ${vinAscii ?: vinRaw ?: "нет ответа"}")
            if (vinAscii == null) appendLog("VIN (0902): ЭБУ отдал пустой VIN, ищем у 7C6 (22F190)...")
            appendLog("CalID (0904): ${decodeAsciiIfPossible(calRaw, "7E8") ?: calRaw ?: "нет ответа"}")

            val cvnPayload = readMode09Payload("0906")
            cvnValue = decodeCvn(cvnPayload)
            ecuNameValue = decodeEcuName(readMode09Payload("090A"))
            appendLog("CVN raw (0906): ${cvnPayload?.let { bytesToHex(it) } ?: "нет ответа"}")
            appendLog("CVN (0906): ${cvnValue ?: "нет ответа"}")
            appendLog("Имя ЭБУ (090A): ${ecuNameValue ?: "нет ответа"}")

            readDtcs()

            val coolantC = readCoolantC()
            val voltage = querySafe("ATRV")
            appendLog("ОЖ (0105): ${coolantC?.let { "$it °C" } ?: "—"} | АКБ (ATRV): ${voltage ?: "—"}")

            probeBodyModules()
            if (vinValue == null && udsVin != null) {
                vinValue = udsVin
                appendLog("VIN взят из BCM 7C6 (22F190): $udsVin")
            }
            discoverAllPids()
            readExtraMode01Snapshot()
            discoverMode06()

            _state.update {
                it.copy(
                    isBusy = false,
                    progress = 1f,
                    statusText = "Скан завершён: найдено ${it.discoveredMode21.size} расш. PID"
                )
            }
        } catch (e: CancellationException) {
            _state.update { it.copy(isBusy = false, statusText = "Скан остановлен") }
            appendLog("Скан прерван пользователем.")
            throw e
        } catch (e: Exception) {
            _state.update { it.copy(isBusy = false, statusText = "Ошибка: ${e.message}") }
            appendLog("Ошибка скана: ${e.message}")
        }
    }

    /** Полный каталог датчиков: Mode 01 bitmask, активные блоки, перебор Mode 21/22. */
    private suspend fun discoverAllPids() {
        _state.update { it.copy(statusText = "Чтение карты PID (Mode 01)...", progress = 0.10f) }
        val mode01 = scanMode01Bitmasks()
        supportedMode01Pids = mode01
        appendLog("Поддерживаемые Mode 01 (${mode01.size}): ${mode01.joinToString(", ")}")

        var fastTimingEnabled = false
        try {
            // Speed up CAN response timeout during discovery; always restored in finally.
            elmClient.sendRawCommand("ATST 32")
            fastTimingEnabled = true

            _state.update { it.copy(statusText = "Поиск блоков 7E0..7E7...", progress = 0.16f) }
            val activeBlocks = mutableListOf<String>()
            for (addr in 0x7E0..0x7E7) {
                currentCoroutineContext().ensureActive()
                val hdr = "%03X".format(Locale.US, addr)
                val expectedResp = "%03X".format(Locale.US, addr + 8)
                elmClient.sendRawCommand("ATSH $hdr")
                val r1 = querySafe("0100", 600L)
                val r2 = if (!isPositiveHexResponse(r1, expectedResp)) querySafe("2101", 600L) else null
                if (isPositiveHexResponse(r1, expectedResp) || isPositiveHexResponse(r2, expectedResp)) {
                    activeBlocks.add(hdr)
                    appendLog("Найден активный блок: $hdr")
                }
            }
            respondingHeaders = activeBlocks
            if (activeBlocks.isEmpty()) {
                appendLog("Внимание: блоки 7E0..7E7 не ответили. Проверьте, включено ли зажигание.")
            }

            val pidsByHeader = HEADERS_TO_SCAN.associateWith { extendedPidsForHeader(it) }
            val totalSteps = pidsByHeader.values.sumOf { it.size } +
                HEADERS_TO_SCAN.size * HYUNDAI_MODE22_DIDS.size
            var completed = 0
            val foundRecords = mutableListOf<ActivePidRecord>()

            for (header in HEADERS_TO_SCAN) {
                currentCoroutineContext().ensureActive()
                // 7E1 (TCU) answers slowly: 400 ms instead of 200 ms per request.
                val atst = if (header == "7E1") "ATST 64" else "ATST 32"
                val timingRes = elmClient.sendRawCommand(atst)
                if (timingRes.isFailure) appendLog("Внимание: $atst не применён, тайминг по умолчанию")
                elmClient.sendRawCommand("ATSH $header")
                val expectedRespCanId = "%03X".format(Locale.US, header.toInt(16) + 8)
                appendLog("--- Скан блока $header (ожидаем ответ $expectedRespCanId, $atst) ---")

                for (cmd in pidsByHeader.getValue(header)) {
                    currentCoroutineContext().ensureActive()
                    completed++
                    _state.update {
                        it.copy(
                            statusText = "Скан $header: $cmd",
                            progress = 0.20f + (completed.toFloat() / totalSteps) * 0.78f
                        )
                    }
                    val raw = querySafe(cmd, 700L) ?: continue
                    val payload = IsoTpAssembler.assemble(raw, expectedRespCanId)
                        ?: continue

                    val expectedPidByte = cmd.substring(2, 4).toInt(16)
                    if (payload.size >= 2 &&
                        (payload[0].toInt() and 0xFF) == 0x61 &&
                        (payload[1].toInt() and 0xFF) == expectedPidByte
                    ) {
                        val rec = ActivePidRecord(header, cmd, raw, payload)
                        foundRecords.add(rec)
                        appendLog("[$header $cmd] (${payload.size}B): ${IsoTpAssembler.formatIndexedBytes(payload)}")
                    }
                }

                for (did in HYUNDAI_MODE22_DIDS) {
                    currentCoroutineContext().ensureActive()
                    completed++
                    _state.update {
                        it.copy(
                            statusText = "Скан $header: $did",
                            progress = 0.20f + (completed.toFloat() / totalSteps) * 0.78f
                        )
                    }
                    val raw = querySafe(did, 700L) ?: continue
                    val payload = IsoTpAssembler.assemble(raw, expectedRespCanId)
                        ?: continue

                    val didHi = did.substring(2, 4).toInt(16)
                    val didLo = did.substring(4, 6).toInt(16)
                    if (payload.size >= 3 &&
                        (payload[0].toInt() and 0xFF) == 0x62 &&
                        (payload[1].toInt() and 0xFF) == didHi &&
                        (payload[2].toInt() and 0xFF) == didLo
                    ) {
                        val rec = ActivePidRecord(header, did, raw, payload)
                        foundRecords.add(rec)
                        appendLog("[$header $did] (${payload.size}B): ${IsoTpAssembler.formatIndexedBytes(payload)}")
                    }
                }
            }

            _state.update {
                it.copy(
                    discoveredMode21 = foundRecords,
                    progress = 0.98f,
                    statusText = "Каталог датчиков: ${foundRecords.size} расш. PID"
                )
            }
            appendLog("=== СКАН ДАТЧИКОВ ЗАВЕРШЁН (найдено расш. ответов: ${foundRecords.size}) ===")
        } finally {
            if (fastTimingEnabled && transport.isConnected.value) {
                withContext(NonCancellable) {
                    runCatching { elmClient.sendRawCommand("ATAT1") }
                }
            }
        }
    }

    /**
     * Presence probe of non-powertrain modules with UDS ReadDataByIdentifier (22 F187/F190).
     * Positive 0x62 or negative 0x7F answer proves the module is alive; NO DATA means absent.
     * Every answering DID is reported; 7C6 (cluster) is additionally checked for VIN in F190/F189/F18C.
     */
    private suspend fun probeBodyModules() {
        _state.update { it.copy(statusText = "UDS-опрос модулей (22 F187/F190)...", progress = 0.05f) }
        appendLog("--- UDS-опрос модулей: ${BODY_MODULE_CANDIDATES.joinToString(", ")} ---")
        val lines = mutableListOf<String>()
        var timingSet = false
        try {
            elmClient.sendRawCommand("ATST 32")
            timingSet = true
            for (hdr in BODY_MODULE_CANDIDATES) {
                currentCoroutineContext().ensureActive()
                _state.update { it.copy(statusText = "UDS-опрос модуля $hdr...") }
                elmClient.sendRawCommand("ATSH $hdr")
                val expectedResp = "%03X".format(Locale.US, hdr.toInt(16) + 8)
                var answeredCount = 0
                for (did in probeDidsForHeader(hdr)) {
                    currentCoroutineContext().ensureActive()
                    val raw = querySafe(did, 900L) ?: continue
                    val didHi = did.substring(2, 4).toInt(16)
                    val didLo = did.substring(4, 6).toInt(16)
                    // Prefer the standard reply ID (request+8), but accept a valid UDS answer
                    // from any responder ID: 0x62 must echo our DID, 0x7F must reject SID 0x22.
                    val answers = IsoTpAssembler.assembleAll(raw)
                    val match = answers.firstOrNull {
                        it.canId == expectedResp && isUdsAnswerFor(it.payload, didHi, didLo)
                    } ?: answers.firstOrNull {
                        isUdsAnswerFor(it.payload, didHi, didLo)
                    } ?: continue
                    answeredCount++
                    val line = describeUdsProbe(hdr, did, match.payload, match.canId)
                    lines += line
                    appendLog(line)
                    decodeUdsVin(match.payload)?.let { vin ->
                        udsVin = vin
                        appendLog("VIN (7C6 $did): $vin")
                    }
                }
                if (answeredCount == 0) {
                    val line = describeUdsProbe(hdr, "", null)
                    lines += line
                    appendLog(line)
                }
                if (hdr == "7C6" && answeredCount > 0) {
                    sweepClusterDids(hdr, lines)
                }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            appendLog("UDS-опрос прерван: ${e.message}")
        } finally {
            if (timingSet && transport.isConnected.value) {
                withContext(NonCancellable) {
                    runCatching { elmClient.sendRawCommand("ATAT1") }
                    runCatching { elmClient.sendRawCommand("ATSH 7E0") }
                }
            }
        }
        _state.update { it.copy(moduleProbes = lines) }
        val answered = countAnsweredModules(lines)
        appendLog("UDS-модули: ответили $answered из ${BODY_MODULE_CANDIDATES.size}")
    }

    /**
     * Read-only sweep of the 0xF100–0xF1FF identification block on the cluster (7C6).
     * Hyundai/Kia do not document an odometer DID; every positive answer is logged verbatim,
     * so a 3–4 byte value can be matched against the dash reading afterwards.
     */
    private suspend fun sweepClusterDids(header: String, lines: MutableList<String>) {
        val sweep = clusterSweepDids()
        _state.update { it.copy(statusText = "Разведка DID приборки $header (22F100–22F1FF)...") }
        appendLog("--- Разведка $header: 22F100–22F1FF (read-only, ${sweep.size} DID) ---")
        val expectedResp = "%03X".format(Locale.US, header.toInt(16) + 8)
        var positives = 0
        for (did in sweep) {
            currentCoroutineContext().ensureActive()
            if (did in BCM_PROBE_DIDS) continue
            val raw = querySafe(did, 500L) ?: continue
            val didHi = did.substring(2, 4).toInt(16)
            val didLo = did.substring(4, 6).toInt(16)
            val answers = IsoTpAssembler.assembleAll(raw)
            val match = answers.firstOrNull {
                it.canId == expectedResp && isUdsAnswerFor(it.payload, didHi, didLo)
            } ?: answers.firstOrNull {
                isUdsAnswerFor(it.payload, didHi, didLo)
            } ?: continue
            val line = describeClusterSweepAnswer(header, did, match.payload, match.canId) ?: continue
            positives++
            lines += line
            appendLog(line)
        }
        val summary = "Разведка $header: положительных ответов $positives из ${sweep.size} DID"
        lines += summary
        appendLog(summary)
    }

    /**
     * Mode 03 (stored), Mode 07 (pending, current cycle), and Mode 0A (permanent) DTC reads on 7E0,
     * plus Mode 03/07 on TCU 7E1. Read-only: codes are decoded and logged, never cleared.
     */
    private suspend fun readDtcs() {
        _state.update { it.copy(statusText = "Чтение DTC (Mode 03/07/0A)...") }
        val lines = mutableListOf<String>()
        try {
            elmClient.sendRawCommand("ATST 32")
            for ((hdr, modes) in listOf(
                "7E0" to listOf("03" to "сохранённые", "07" to "текущий цикл", "0A" to "постоянные"),
                "7E1" to listOf("03" to "сохранённые", "07" to "текущий цикл")
            )) {
                elmClient.sendRawCommand("ATSH $hdr")
                val expectedResp = "%03X".format(Locale.US, hdr.toInt(16) + 8)
                for ((mode, label) in modes) {
                    currentCoroutineContext().ensureActive()
                    val raw = querySafe(mode, 900L)
                    val payload = raw?.let {
                        IsoTpAssembler.assemble(it, expectedResp)
                    }
                    val codes = decodeDtcResponse(payload)
                    val expectedSid = mode.toInt(16) + 0x40
                    val sid = payload?.firstOrNull()?.let { it.toInt() and 0xFF }
                    val line = when {
                        payload == null -> "DTC $hdr Mode $mode ($label): нет ответа"
                        sid == 0x7F -> {
                            val nrc = payload.getOrNull(2)?.let { it.toInt() and 0xFF } ?: -1
                            val labelNrc = nrcLabel(nrc)?.let { " ($it)" } ?: ""
                            "DTC $hdr Mode $mode ($label): NRC 0x%02X$labelNrc".format(Locale.US, nrc)
                        }
                        sid != expectedSid -> "DTC $hdr Mode $mode ($label): неожиданный ответ ${bytesToHex(payload)}"
                        codes.isEmpty() -> "DTC $hdr Mode $mode ($label): нет кодов"
                        else -> "DTC $hdr Mode $mode ($label): ${codes.joinToString(", ")}"
                    }
                    lines += line
                    appendLog(line)
                }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            appendLog("Чтение DTC прервано: ${e.message}")
        } finally {
            if (transport.isConnected.value) {
                runCatching { elmClient.sendRawCommand("ATSH 7E0") }
            }
        }
        dtcReportLines = lines
    }

    /**
     * One-shot full-scan snapshot of the 22 extra standard Mode 01 PIDs (SAE J1979).
     * Keeps trip cadence fast by reading static/secondary counters once per full scan.
     */
    private suspend fun readExtraMode01Snapshot() {
        _state.update { it.copy(statusText = "Снимок 22 доп. PID (Mode 01)...") }
        val entries = mutableListOf<Mode01SnapshotEntry>()
        val supported = supportedMode01Pids
        try {
            elmClient.sendRawCommand("ATSH 7E0")
            appendLog("--- Mode 01 доп. снимок (${EXTRA_MODE01_PIDS.size} PID, SAE J1979) ---")
            for ((pid, name) in EXTRA_MODE01_PIDS) {
                currentCoroutineContext().ensureActive()
                if (supported.isNotEmpty() && pid !in supported) {
                    entries += Mode01SnapshotEntry(pid, name, null, "не заявлен в mode01Supported")
                    continue
                }
                val payload = readMode01Payload(pid)
                val rawHex = payload?.let { bytesToHex(it) }
                val decoded = decodeExtraMode01Summary(pid, payload)
                entries += Mode01SnapshotEntry(pid, name, rawHex, decoded)
                appendLog(
                    "  $pid ($name): ${rawHex ?: "нет ответа"}" +
                        (decoded?.let { " -> $it" } ?: "")
                )
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            appendLog("Снимок доп. Mode 01 прерван: ${e.message}")
        }
        mode01ExtraSnapshot = entries
    }

    /**
     * Mode 06 discovery on 7E0: supported MIDs bitmap (0600, then 0620..06E0 while the
     * continuation bit is set), then every supported MID is queried with the two-byte CAN
     * request 06MM; the answer carries all TIDs of that MID in 9-byte groups.
     * Empty answers are logged with NO DATA / raw bytes / NRC, and the full MID list is kept
     * so counters can be re-read after the trip even for MIDs that answered nothing.
     */
    private suspend fun discoverMode06() {
        _state.update { it.copy(statusText = "Mode 06: бортовые тесты...") }
        val records = mutableListOf<Mode06Record>()
        try {
            elmClient.sendRawCommand("ATSH 7E0")
            elmClient.sendRawCommand("ATST 32")
            val midRaw = queryRawText("0600", 900L)
            if (midRaw == null) {
                appendLog("Mode 06 0600: нет ответа адаптера")
            } else if (midRaw.uppercase().contains("NO DATA")) {
                appendLog("Mode 06 0600: NO DATA")
            }
            val midPayload = midRaw?.let { IsoTpAssembler.assemble(it, "7E8") }
            var midBitmap = parseMode06Bitmap(midPayload, expectedMid = 0)
            if (midBitmap == null) {
                appendLog("Mode 06: ЭБУ не отдал карту тестов (0600 без ответа)")
                mode06Records = emptyList()
                mode06SupportedMids = emptyList()
                mode06Probed = true
                return
            }
            mode06Probed = true

            val mids = mutableListOf<Int>()
            var midPageBase = 0
            while (true) {
                val page = midBitmap ?: break
                mids += page.first.filter { it % 0x20 != 0 }
                if (!page.second) break
                val nextBase = nextMode06MidPage(midPageBase) ?: break
                midPageBase = nextBase
                val raw = queryRawText(mode06Command(midPageBase), 900L) ?: break
                if (raw.uppercase().contains("NO DATA")) break
                val payload = IsoTpAssembler.assemble(raw, "7E8") ?: break
                midBitmap = parseMode06Bitmap(payload, expectedMid = midPageBase)
            }
            mode06SupportedMids = mids
            appendLog(
                "Mode 06 поддерживаемые MID (${mids.size}): " +
                    mids.joinToString(", ") { "%02X".format(Locale.US, it) }
            )

            val maxRecords = 120
            var budgetHit = false
            for (mid in mids) {
                currentCoroutineContext().ensureActive()
                if (records.size >= maxRecords) {
                    budgetHit = true
                    break
                }
                val cmd = mode06Command(mid)
                val decoded = queryMode06Mid(mid, "")
                for (rec in decoded) {
                    if (records.size >= maxRecords) {
                        budgetHit = true
                        break
                    }
                    records += rec
                    appendLog("Mode 06 $cmd: ${formatMode06Record(rec)}")
                }
                if (budgetHit) break
            }
            if (budgetHit) appendLog("Mode 06: лимит запросов $maxRecords исчерпан")
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            appendLog("Mode 06 прерван: ${e.message}")
        } finally {
            withContext(NonCancellable) {
                if (transport.isConnected.value) {
                    runCatching { elmClient.sendRawCommand("ATSH 7E0") }
                    runCatching { elmClient.sendRawCommand("ATAT1") }
                }
            }
        }
        mode06Records = records
        appendLog("Mode 06 тестов собрано: ${records.size}")
    }

    /**
     * Sends 06MM and returns decoded records; every failed or empty answer is logged with
     * the raw bytes, NO DATA marker or NRC so a missing MID never disappears silently.
     */
    private suspend fun queryMode06Mid(mid: Int, label: String): List<Mode06Record> {
        val cmd = mode06Command(mid)
        val where = if (label.isEmpty()) "" else " $label"
        val raw = queryRawText(cmd, 900L)
        if (raw == null) {
            appendLog("Mode 06 $cmd$where: нет ответа адаптера")
            return emptyList()
        }
        val upper = raw.uppercase()
        if (upper.contains("NO DATA")) {
            appendLog("Mode 06 $cmd$where: NO DATA")
            return emptyList()
        }
        if (upper == "?" || upper.contains("ERROR") || upper.contains("STOPPED") ||
            upper.contains("UNABLE TO CONNECT")
        ) {
            appendLog("Mode 06 $cmd$where: ответ адаптера ${raw.replace('\n', '/')}")
            return emptyList()
        }
        val payload = IsoTpAssembler.assemble(raw, "7E8")
        if (payload == null) {
            appendLog("Mode 06 $cmd$where: нет ISO-TP кадра (${raw.replace('\n', '/')})")
            return emptyList()
        }
        if ((payload[0].toInt() and 0xFF) == 0x7F && payload.size >= 3) {
            val nrc = payload[2].toInt() and 0xFF
            val nrcText = nrcLabel(nrc)?.let { " ($it)" } ?: ""
            appendLog("Mode 06 $cmd$where: NRC 0x%02X%s".format(Locale.US, nrc, nrcText))
            return emptyList()
        }
        val decoded = decodeMode06Records(payload)
        if (decoded.isEmpty()) {
            appendLog("Mode 06 $cmd$where: сырой ответ без записей (${bytesToHex(payload)})")
        }
        return decoded
    }

    /** Current values of all Mode 06 tests for every supported MID, keyed by "MMTT". */
    private suspend fun readMode06Counters(label: String): Map<String, Int> {
        val result = LinkedHashMap<String, Int>()
        val mids = mode06SupportedMids.ifEmpty { mode06Records.map { it.mid }.distinct() }
        if (mids.isEmpty()) return result
        try {
            elmClient.sendRawCommand("ATSH 7E0")
            for (mid in mids) {
                currentCoroutineContext().ensureActive()
                for (rec in queryMode06Mid(mid, label)) {
                    result["%02X%02X".format(Locale.US, rec.mid, rec.tid)] = rec.value
                }
            }
        } catch (e: CancellationException) {
            throw e
        } finally {
            withContext(NonCancellable) {
                if (transport.isConnected.value) {
                    runCatching { elmClient.sendRawCommand("ATSH 7E0") }
                }
            }
        }
        return result
    }

    private suspend fun collectMode06Delta(before: Map<String, Int>) {
        if (before.isEmpty() && mode06SupportedMids.isEmpty()) return
        _state.update { it.copy(statusText = "Mode 06: счётчики после поездки...") }
        val after = readMode06Counters("после поездки")
        val lines = diffMode06Values(before, after)
        tripMode06Delta = lines
        if (lines.isEmpty()) {
            appendLog("Mode 06 после поездки: счётчики не изменились")
        } else {
            appendLog("Mode 06 за поездку:")
            lines.forEach { appendLog("   $it") }
        }
    }

    suspend fun captureDiffSnapshot(label: String) = withContext(Dispatchers.IO) {
        runSnapshotCapture(label, count = 1, intervalMs = 0L)
    }

    suspend fun captureSnapshotSeries(
        label: String,
        count: Int = SERIES_SNAPSHOT_COUNT,
        intervalMs: Long = SERIES_INTERVAL_MS
    ) = withContext(Dispatchers.IO) {
        runSnapshotCapture(label, count, intervalMs)
    }

    /**
     * Automatic snapshot capture: watches the TCU gear byte (21A0 [23]) and takes a compact
     * snapshot on every stable gear change — P/N, R and 1..6. P and N are indistinguishable
     * in 21A0 (both report 0), so they share the "P/N" state; 0x0E is treated as R.
     */
    suspend fun runAutoSnapshots() = withContext(Dispatchers.IO) {
        if (!ensureConnected()) return@withContext

        _state.update {
            it.copy(isBusy = true, progress = 0f, statusText = "Автоснимки: жду передачу...")
        }
        try {
            appendLog("=== АВТОСНИМКИ ПЕРЕДАЧ: P/N и 1..6 по 21A0[23] (READ-ONLY) ===")
            var candidate: Int? = null
            var candidateStreak = 0
            var activeLabel: String? = null
            var capturedForState = 0
            var stateFirstCaptureAt = 0L

            while (true) {
                currentCoroutineContext().ensureActive()
                val startedAt = System.currentTimeMillis()

                elmClient.sendRawCommand("ATSH 7E1")
                val gear = decodeTcuGear(readExtendedFrame("7E1", "21A0"))
                val validGear = gear?.takeIf { isKnownGear(it) }

                if (validGear != candidate) {
                    candidate = validGear
                    candidateStreak = 1
                } else {
                    candidateStreak++
                }

                val label = validGear?.let { gearLabel(it) }
                _state.update {
                    it.copy(
                        statusText = "Автоснимки: передача ${gearLabel(gear)} · " +
                            "снимков ${it.snapshots.size} · состояний ${it.snapshots.map { s -> s.stateLabel }.distinct().size}"
                    )
                }

                val now = System.currentTimeMillis()
                val needFirst = label != null && label != activeLabel &&
                    candidateStreak >= AUTO_SNAPSHOT_DEBOUNCE_READS
                val needSecond = label != null && label == activeLabel &&
                    capturedForState < AUTO_SNAPSHOTS_PER_STATE &&
                    now - stateFirstCaptureAt >= SERIES_INTERVAL_MS / 2
                if (needFirst || needSecond) {
                    val captured = captureSnapshotBody(AUTO_SNAPSHOT_TARGETS)
                    appendSnapshot("AUTO $label", label, captured)
                    if (needFirst) {
                        activeLabel = label
                        capturedForState = 1
                        stateFirstCaptureAt = now
                    } else {
                        capturedForState++
                    }
                }

                val elapsed = System.currentTimeMillis() - startedAt
                val waitMs = 600 - elapsed
                if (waitMs > 0) delay(waitMs)
            }
        } catch (e: CancellationException) {
            val count = _state.value.snapshots.size
            _state.update { it.copy(isBusy = false, statusText = "Автоснимки остановлены: $count снимков") }
            appendLog("=== АВТОСНИМКИ ОСТАНОВЛЕНЫ: $count снимков ===")
            throw e
        } catch (e: Exception) {
            _state.update { it.copy(isBusy = false, statusText = "Ошибка автоснимков: ${e.message}") }
            appendLog("Ошибка автоснимков: ${e.message}")
        }
    }

    private data class CapturedState(
        val coolantTempC: Int?,
        val rpm: Double?,
        val speedKph: Int?,
        val throttlePct: Double?,
        val frames: LinkedHashMap<String, ByteArray>
    )

    private suspend fun runSnapshotCapture(label: String, count: Int, intervalMs: Long) {
        if (!ensureConnected()) return

        val total = count.coerceAtLeast(1)
        _state.update {
            it.copy(
                isBusy = true,
                statusText = if (total > 1) "Серия [$label]: снимок 1/$total..." else "Снимок [$label]..."
            )
        }
        try {
            repeat(total) { index ->
                currentCoroutineContext().ensureActive()
                if (total > 1) {
                    _state.update { it.copy(statusText = "Серия [$label]: снимок ${index + 1}/$total...") }
                }

                val captured = captureSnapshotBody()
                val suffix = if (total > 1) " (${index + 1}/$total)" else ""
                appendSnapshot("$label$suffix", label, captured)

                val snapshot = _state.value.snapshots.last()
                _state.update {
                    it.copy(statusText = "Снимок [${snapshot.label}] готов (${captured.frames.size} PID)")
                }

                if (index < total - 1) {
                    _state.update {
                        it.copy(
                            statusText = "Серия [$label]: пауза ${intervalMs / 1000} с перед снимком ${index + 2}/$total"
                        )
                    }
                    delay(intervalMs)
                }
            }

            if (total > 1) {
                val markers = findStateMarkers(_state.value.snapshots)
                if (markers.isNotEmpty()) {
                    appendLog("МАРКЕРЫ серий: ${markers.size}")
                    markers.forEach { appendLog("   ${formatStateMarker(it)}") }
                }
            }
            _state.update {
                it.copy(isBusy = false, statusText = if (total > 1) "Серия [$label] готова: $total снимка" else it.statusText)
            }
        } catch (e: CancellationException) {
            _state.update { it.copy(isBusy = false, statusText = "Снимок отменён") }
            appendLog("Снимок прерван пользователем.")
            throw e
        } catch (e: Exception) {
            _state.update { it.copy(isBusy = false, statusText = "Ошибка снимка: ${e.message}") }
            appendLog("Ошибка снимка: ${e.message}")
        }
    }

    private fun appendSnapshot(title: String, stateLabel: String, captured: CapturedState) {
        val prevSnapshots = _state.value.snapshots
        val nextId = prevSnapshots.size + 1
        val snapshot = DiffSnapshot(
            id = nextId,
            label = "#$nextId $title",
            timestamp = timeNow(),
            coolantTempC = captured.coolantTempC,
            frames = captured.frames,
            stateLabel = stateLabel,
            rpm = captured.rpm,
            speedKph = captured.speedKph,
            throttlePct = captured.throttlePct
        )

        val newComparisons = _state.value.diffComparisons.toMutableList()
        val previous = prevSnapshots.lastOrNull()
        if (previous != null) {
            val diff = compareSnapshots(previous, snapshot)
            newComparisons.add(diff)
            appendLog("DIFF [${diff.fromLabel} -> ${diff.toLabel}]: изменилось байт: ${diff.changes.size}")
            diff.changes.forEach { ch ->
                appendLog("   ${formatByteChange(ch)}")
            }
        }
        appendLog(
            "Снимок [${snapshot.label}] @ ${snapshot.timestamp}: ${captured.frames.size} PID, " +
                "ОЖ=${captured.coolantTempC?.let { "$it°C" } ?: "—"} | " +
                formatLiveAnchors(captured.rpm, captured.speedKph, captured.throttlePct)
        )

        _state.update {
            it.copy(snapshots = prevSnapshots + snapshot, diffComparisons = newComparisons)
        }
    }

    private suspend fun captureSnapshotBody(
        targetsOverride: List<Pair<String, String>>? = null
    ): CapturedState {
        val targets = targetsOverride ?: _state.value.discoveredMode21
            .filter { it.command.startsWith("21") }
            .map { it.header to it.command }
            .ifEmpty { DEFAULT_DIFF_TARGETS }

        elmClient.sendRawCommand("ATSH 7E0")
        val coolant = readMode01Payload("0105")?.let { (it[2].toInt() and 0xFF) - 40 }
        val rpm = readMode01Payload("010C")?.let { decodeMode01Rpm(it) }
        val speed = readMode01Payload("010D")?.let { decodeMode01Speed(it) }
        val throttle = readMode01Payload("0111")?.let { decodeMode01Throttle(it) }

        val captured = LinkedHashMap<String, ByteArray>()
        var lastHeader: String? = null
        for ((header, cmd) in targets) {
            currentCoroutineContext().ensureActive()
            if (header != lastHeader) {
                elmClient.sendRawCommand("ATSH $header")
                lastHeader = header
            }
            val expectedResp = "%03X".format(Locale.US, header.toInt(16) + 8)
            val raw = querySafe(cmd, 800L) ?: continue
            val payload = IsoTpAssembler.assemble(raw, expectedResp)
                ?: continue
            val expectedPidByte = cmd.substring(2, 4).toInt(16)
            if (payload.size >= 2 &&
                (payload[0].toInt() and 0xFF) == 0x61 &&
                (payload[1].toInt() and 0xFF) == expectedPidByte
            ) {
                captured["$header:$cmd"] = payload
            }
        }

        return CapturedState(coolant, rpm, speed, throttle, captured)
    }

    /**
     * Continuous read-only logging at ~1 Hz until cancelled by the UI.
     * If the sensor catalog is empty, runs the full discovery pass first.
     */
    suspend fun runTripLog() = withContext(Dispatchers.IO) {
        if (!ensureConnected()) return@withContext

        _state.update {
            it.copy(isBusy = true, progress = 0f, tripSamples = emptyList(), statusText = "Лог поездки: подготовка...")
        }
        var mode06Before: Map<String, Int> = emptyMap()
        try {
            if (_state.value.discoveredMode21.isEmpty() || supportedMode01Pids.isEmpty()) {
                appendLog("Каталог датчиков не собран — сначала опрос всех PID (это займёт до минуты)...")
                discoverAllPids()
            }
            if (!mode06Probed) discoverMode06()
            mode06Before = readMode06Counters("перед поездкой")
            if (mode06Before.isNotEmpty()) {
                appendLog("Mode 06 baseline до поездки: ${mode06Before.size} счётчиков")
            }
            tripMode06Delta = emptyList()
            tripUsbDropouts = 0
            tripLogActive = true

            appendLog("=== СТАРТ ЛОГА ПОЕЗДКИ (полный кадр ~1.7 с, READ-ONLY) ===")
            val samples = mutableListOf<TripSample>()
            var bufferFullLogged = false

            while (true) {
                currentCoroutineContext().ensureActive()
                val startedAt = System.currentTimeMillis()
                val sample = readTripSample(startedAt)
                samples.add(sample)
                if (samples.size > MAX_TRIP_SAMPLES) {
                    samples.removeAt(0)
                    if (!bufferFullLogged) {
                        appendLog("Буфер лога заполнен ($MAX_TRIP_SAMPLES сэмплов), старые отбрасываются")
                        bufferFullLogged = true
                    }
                }

                val rpmText = sample.rpm?.let { "%.0f".format(Locale.US, it) } ?: "—"
                _state.update {
                    it.copy(
                        tripSamples = samples.toList(),
                        statusText = "Лог ${sample.timeText}: $rpmText об/мин · " +
                            "${sample.speedKph?.toString() ?: "—"} км/ч · " +
                            "ОЖ ${sample.coolantC?.toString() ?: "—"} °C · " +
                            "Передача ${gearLabel(sample.gear)} · ${samples.size} сэмплов"
                    )
                }

                val elapsed = System.currentTimeMillis() - startedAt
                val waitMs = TRIP_INTERVAL_MS - elapsed
                if (waitMs > 0) delay(waitMs)
            }
        } catch (e: CancellationException) {
            tripLogActive = false
            withContext(NonCancellable) {
                runCatching { collectMode06Delta(mode06Before) }
            }
            val count = _state.value.tripSamples.size
            _state.update { it.copy(isBusy = false, statusText = "Лог остановлен: $count сэмплов") }
            appendLog("=== ЛОГ ПОЕЗДКИ ОСТАНОВЛЕН: $count сэмплов ===")
            if (tripUsbDropouts > 0) appendLog("Обрывов USB за поездку: $tripUsbDropouts")
            throw e
        } catch (e: Exception) {
            tripLogActive = false
            _state.update { it.copy(isBusy = false, statusText = "Ошибка лога: ${e.message}") }
            appendLog("Ошибка лога поездки: ${e.message}")
        }
    }

    private suspend fun readTripSample(epochMs: Long): TripSample {
        val supported = supportedMode01Pids
        fun wanted(pid: String) = pid in supported

        elmClient.sendRawCommand("ATSH 7E0")
        val coolant = if (wanted("0105")) readMode01Payload("0105")?.let { (it[2].toInt() and 0xFF) - 40 } else null
        val rpm = if (wanted("010C")) readMode01Payload("010C")?.let { decodeMode01Rpm(it) } else null
        val speed = if (wanted("010D")) readMode01Payload("010D")?.let { decodeMode01Speed(it) } else null
        val throttle = if (wanted("0111")) readMode01Payload("0111")?.let { decodeMode01Throttle(it) } else null
        val load = if (wanted("0104")) decodeMode01PercentByte(readMode01Payload("0104"), 0x04) else null
        val maf = if (wanted("0110")) decodeMode01Maf(readMode01Payload("0110")) else null
        val map = if (wanted("010B")) decodeMode01Map(readMode01Payload("010B")) else null
        val iat = if (wanted("010F")) decodeMode01Iat(readMode01Payload("010F")) else null
        val fuel = if (wanted("012F")) decodeMode01PercentByte(readMode01Payload("012F"), 0x2F) else null
        val stft = if (wanted("0106")) decodeMode01Trim(readMode01Payload("0106"), 0x06) else null
        val ltft = if (wanted("0107")) decodeMode01Trim(readMode01Payload("0107"), 0x07) else null
        val timing = if (wanted("010E")) decodeMode01Timing(readMode01Payload("010E")) else null
        val lambda = if (wanted("0124")) decodeMode01Lambda(readMode01Payload("0124")) else null
        val runTime = if (wanted("011F")) decodeMode01RunTime(readMode01Payload("011F")) else null
        val voltage = if (wanted("0142")) decodeMode01ModuleVoltage(readMode01Payload("0142")) else null
        val catTemp = if (wanted("013C")) decodeMode01CatTemp(readMode01Payload("013C")) else null
        val pedalD = if (wanted("0149")) decodeMode01PercentByte(readMode01Payload("0149"), 0x49) else null
        val fuelSys = if (wanted("0103")) decodeMode01FuelSystemStatus(readMode01Payload("0103")) else null
        val o2B1S1V = if (wanted("0114")) decodeMode01O2Voltage(readMode01Payload("0114")) else null
        val cmdLambda = if (wanted("0144")) decodeMode01EquivRatio(readMode01Payload("0144")) else null
        val ecmFrame = readExtendedFrame("7E0", "2102")
        val cvvtFrame = readExtendedFrame("7E0", "2101")
        val flagsFrame = readExtendedFrame("7E0", "2104")
        val knockFrame = readExtendedFrame("7E0", "2119")
        val flags = decodeEcmFlags(flagsFrame)

        elmClient.sendRawCommand("ATSH 7E1")
        val tcu = readExtendedFrame("7E1", "21A0")
        // 7E1 21A1 (dt1) was 0 on 1109/1109 samples (8 CAN frames/tick); disabled in trip loop to keep cadence fast.
        val gear = decodeTcuGear(tcu)
        val atrv = decodeAdapterVoltage(querySafe("ATRV"))

        return TripSample(
            epochMs = epochMs,
            timeText = timeAt(epochMs),
            rpm = rpm,
            speedKph = speed,
            throttlePct = throttle,
            coolantC = coolant,
            gear = gear,
            gearHex = ecmFrame?.let { bytesToHex(it) },
            tcuHex = tcu?.let { bytesToHex(it) },
            loadPct = load,
            mafGps = maf,
            mapKpa = map,
            iatC = iat,
            fuelLevelPct = fuel,
            shortTrimPct = stft,
            longTrimPct = ltft,
            timingAdvanceDeg = timing,
            lambda = lambda,
            engineRunSec = runTime,
            moduleVoltage = voltage,
            adapterVoltage = atrv,
            cvvtOilC = decodeCvvtOilTemp(cvvtFrame),
            wot = flags?.wot,
            fuelCut = flags?.fuelCut,
            knock = flags?.knock,
            knockRetardDeg = decodeKnockRetard(knockFrame),
            outputRpm = decodeTcuOutputRpm(tcu),
            slipRpm = decodeTcuSlipRpm(tcu),
            tccLock = decodeTccLock(tcu),
            turbineRpm = decodeTcuTurbineRpm(tcu),
            dt1 = null,
            ipwMs = decodeIpwMs(ecmFrame),
            catTempC = catTemp,
            pedalDPct = pedalD,
            fuelSysStatus = fuelSys,
            o2B1S1V = o2B1S1V,
            cmdLambda = cmdLambda
        )
    }

    private suspend fun readExtendedFrame(header: String, cmd: String): ByteArray? {
        val expectedResp = "%03X".format(Locale.US, header.toInt(16) + 8)
        val raw = querySafe(cmd, 900L) ?: return null
        val payload = IsoTpAssembler.assemble(raw, expectedResp)
            ?: return null
        val expectedPidByte = cmd.substring(2, 4).toInt(16)
        if (payload.size < 2 ||
            (payload[0].toInt() and 0xFF) != 0x61 ||
            (payload[1].toInt() and 0xFF) != expectedPidByte
        ) {
            return null
        }
        return payload
    }

    fun clearResults() {
        _state.update {
            it.copy(
                logLines = emptyList(),
                discoveredMode21 = emptyList(),
                snapshots = emptyList(),
                diffComparisons = emptyList(),
                tripSamples = emptyList(),
                moduleProbes = emptyList(),
                progress = 0f
            )
        }
        cvnValue = null
        ecuNameValue = null
        vinValue = null
        udsVin = null
        dtcReportLines = emptyList()
        mode01ExtraSnapshot = emptyList()
        mode06Records = emptyList()
        mode06SupportedMids = emptyList()
        mode06Probed = false
        tripMode06Delta = emptyList()
        tripUsbDropouts = 0
    }

    fun buildSessionJson(): String {
        val st = _state.value
        val createdAt = OffsetDateTime.now().truncatedTo(ChronoUnit.SECONDS)
            .format(DateTimeFormatter.ISO_OFFSET_DATE_TIME)
        return buildSessionJson(
            SessionExport(
                createdAt = createdAt,
                adapterBanner = elmBanner.ifEmpty { null },
                baudRate = st.baudRate,
                vin = vinValue,
                cvn = cvnValue,
                ecuName = ecuNameValue,
                activeHeaders = respondingHeaders,
                supportedMode01 = supportedMode01Pids,
                dtcLines = dtcReportLines,
                mode06 = mode06Records,
                usbDropouts = tripUsbDropouts,
                samples = st.tripSamples,
                mode01ExtraSnapshot = mode01ExtraSnapshot
            )
        )
    }

    suspend fun disconnect() {
        transport.disconnect()
        _state.update { it.copy(isConnected = false, statusText = "Отключено") }
    }

    fun release() {
        transport.release()
        engineScope.cancel()
    }

    fun buildTextReport(): String {
        val st = _state.value
        val nowStr = LocalDateTime.now().truncatedTo(ChronoUnit.SECONDS)
            .format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss", Locale.US))
        return buildString {
            appendLine("=== OBD SCOUT REPORT ===")
            appendLine("Date: $nowStr")
            appendLine("Adapter: ${elmBanner.ifEmpty { "N/A" }} | Baud: ${st.baudRate ?: "N/A"}")
            appendLine("VIN: ${vinValue ?: "N/A"}")
            appendLine("Active CAN headers: ${respondingHeaders.joinToString(", ").ifEmpty { "none" }}")
            appendLine("Mode 01 supported (${supportedMode01Pids.size}): ${supportedMode01Pids.joinToString(", ")}")
            appendLine("CVN: ${cvnValue ?: "N/A"} | ECU name: ${ecuNameValue ?: "N/A"}")
            appendLine()

            appendLine("=== DISCOVERED EXTENDED PIDS (MODE 21 / 22) ===")
            if (st.discoveredMode21.isEmpty()) {
                appendLine("(нет данных)")
            } else {
                st.discoveredMode21.forEach { rec ->
                    val decList = rec.payload.indices.joinToString(" ") { idx ->
                        val v = rec.payload[idx].toInt() and 0xFF
                        "[%02d]=%02X(%d)".format(Locale.US, idx, v, v)
                    }
                    appendLine("${rec.header} ${rec.command} | len=${rec.payload.size}")
                    appendLine("  RAW: ${rec.rawResponse.replace("\n", " / ")}")
                    appendLine("  DEC: $decList")
                }
            }
            appendLine()

            appendLine("=== UDS MODULES (22 F187/F190, read-only) ===")
            if (st.moduleProbes.isEmpty()) {
                appendLine("(нет данных — выполните полный скан)")
            } else {
                st.moduleProbes.forEach { appendLine("  $it") }
            }
            appendLine()

            appendLine("=== SIGNAL CATALOG (байт -> формула -> единицы, статус) ===")
            SIGNAL_CATALOG.forEach { s ->
                val bytePart = s.byteIndex
                    ?.takeUnless { idx -> s.key.endsWith("[$idx]") }
                    ?.let { " byte[$it]" } ?: ""
                appendLine(
                    "  ${s.key}$bytePart ${s.name}: ${s.formula} ${s.units} [${s.status}]" +
                        if (s.note.isNotEmpty()) " — ${s.note}" else ""
                )
            }
            appendLine()

            appendLine("=== DIFF SNAPSHOTS (${st.snapshots.size}) ===")
            if (st.snapshots.isEmpty()) {
                appendLine("(нет снимков)")
            } else {
                st.snapshots.forEach { snap ->
                    appendLine(
                        "${snap.label} @ ${snap.timestamp} | Coolant=${snap.coolantTempC ?: "N/A"}C | " +
                            formatLiveAnchors(snap.rpm, snap.speedKph, snap.throttlePct)
                    )
                    snap.frames.forEach { (key, bytes) ->
                        appendLine("  $key -> ${IsoTpAssembler.formatIndexedBytes(bytes)}")
                    }
                }
            }
            appendLine()

            appendLine("=== DIFF COMPARISONS ===")
            if (st.diffComparisons.isEmpty()) {
                appendLine("(нет сравнений)")
            } else {
                st.diffComparisons.forEach { cmp ->
                    appendLine("--- ${cmp.fromLabel}  --->  ${cmp.toLabel} ---")
                    if (cmp.changes.isEmpty()) {
                        appendLine("  (изменений не обнаружено)")
                    } else {
                        cmp.changes.forEach { ch ->
                            appendLine("  ${formatByteChange(ch)}")
                        }
                    }
                }
            }
            appendLine()

            appendLine("=== SERIES MARKERS (байт стабилен внутри состояния, различается между состояниями) ===")
            val markers = findStateMarkers(st.snapshots)
            if (markers.isEmpty()) {
                appendLine("(нет серий: нужно минимум 2 снимка на состояние)")
            } else {
                markers.forEach { appendLine("  ${formatStateMarker(it)}") }
            }
            appendLine()

            appendLine("=== TRIP LOG SUMMARY (полные данные — в santafe_trip_*.csv) ===")
            appendLine(formatTripSummary(st.tripSamples))
            appendLine("21A0 decode: [23] = включённая передача (00 = P/N, 01-06 = 1..6, 0x0E = R); " +
                "[24] low nibble = целевая передача вперёд 0..6 (на R 0x00), bit 0x10 = блокировка ГДТ; " +
                "в 2102 передача не кодируется")
            appendLine()

            appendLine("=== DTC (MODE 03/07/0A, READ-ONLY) ===")
            if (dtcReportLines.isEmpty()) {
                appendLine("(нет данных — выполните полный скан)")
            } else {
                dtcReportLines.forEach { appendLine("  $it") }
            }
            appendLine()

            appendLine("=== MODE 01 EXTRA SNAPSHOT (22 PID, SAE J1979) ===")
            if (mode01ExtraSnapshot.isEmpty()) {
                appendLine("(нет данных — выполните полный скан)")
            } else {
                mode01ExtraSnapshot.forEach { entry ->
                    val rawPart = entry.rawHex ?: "нет ответа"
                    val decPart = entry.decoded?.let { " -> $it" } ?: ""
                    appendLine("  ${entry.pid} (${entry.name}): $rawPart$decPart")
                }
            }
            appendLine()

            appendLine("=== MODE 06 (БОРТОВЫЕ ТЕСТЫ, READ-ONLY) ===")
            if (mode06Records.isEmpty()) {
                appendLine("(ЭБУ не отдал Mode 06 или скан не выполнялся)")
            } else {
                mode06Records.forEach { appendLine("  ${formatMode06Record(it)}") }
            }
            appendLine()

            appendLine("=== MODE 06 ЗА ПОЕЗДКУ (прирост счётчиков) ===")
            if (tripMode06Delta.isEmpty()) {
                appendLine("(нет данных: лог не запускался или счётчики не менялись)")
            } else {
                tripMode06Delta.forEach { appendLine("  $it") }
            }
            appendLine()

            appendLine("=== FULL LOG ===")
            st.logLines.forEach { appendLine(it) }
        }
    }

    private suspend fun scanMode01Bitmasks(): List<String> {
        elmClient.sendRawCommand("ATSH 7E0")
        val supported = mutableListOf<String>()
        var basePid = 0x00

        while (basePid <= 0x80) {
            currentCoroutineContext().ensureActive()
            val cmd = "01%02X".format(Locale.US, basePid)
            val raw = querySafe(cmd, 800L) ?: break
            val payload = IsoTpAssembler.assemble(raw, "7E8")
                ?: break

            val (pids, hasNextBlock) = decodeMode01Bitmask(basePid, payload)
            if (pids.isEmpty() && !hasNextBlock) break
            supported.addAll(pids)
            if (!hasNextBlock) break
            basePid += 0x20
        }
        return supported
    }

    private suspend fun readCoolantC(): Int? {
        elmClient.sendRawCommand("ATSH 7E0")
        return readMode01Payload("0105")?.let { (it[2].toInt() and 0xFF) - 40 }
    }

    /** Reads a Mode 01 PID from the engine ECU (assumes ATSH 7E0 was already sent). */
    private suspend fun readMode01Payload(pid: String): ByteArray? {
        val raw = querySafe(pid, 800L) ?: return null
        val payload = IsoTpAssembler.assemble(raw, "7E8")
            ?: return null
        val pidByte = pid.substring(2, 4).toInt(16)
        if (payload.size < 3 ||
            (payload[0].toInt() and 0xFF) != 0x41 ||
            (payload[1].toInt() and 0xFF) != pidByte
        ) {
            return null
        }
        return payload
    }

    /** Reads a Mode 09 PID (0906 CVN, 090A ECU name) from the engine ECU. */
    private suspend fun readMode09Payload(pid: String): ByteArray? {
        elmClient.sendRawCommand("ATSH 7E0")
        val raw = querySafe(pid, 900L) ?: return null
        val payload = IsoTpAssembler.assemble(raw, "7E8")
            ?: return null
        if (payload.size < 3 || (payload[0].toInt() and 0xFF) != 0x49) return null
        if ((payload[1].toInt() and 0xFF) != pid.substring(2, 4).toInt(16)) return null
        return payload
    }

    /** Raw adapter text including NO DATA/ERROR markers; null only when the adapter sent nothing. */
    private suspend fun queryRawText(cmd: String, timeoutMs: Long = 1_000L): String? =
        elmClient.sendRawCommand(cmd, timeoutMs).getOrNull()?.trim()?.takeIf { it.isNotEmpty() }

    private suspend fun querySafe(cmd: String, timeoutMs: Long = 1_000L): String? {
        val resp = elmClient.sendRawCommand(cmd, timeoutMs).getOrNull()?.trim() ?: return null
        if (resp.isEmpty()) return null
        val upper = resp.uppercase()
        if (upper.contains("NO DATA") ||
            upper.contains("ERROR") ||
            upper == "?" ||
            upper.contains("STOPPED") ||
            upper.contains("UNABLE TO CONNECT")
        ) {
            return null
        }
        return resp
    }

    private fun isUdsAnswerFor(payload: ByteArray, didHi: Int, didLo: Int): Boolean {
        if (payload.size < 3) return false
        val sid = payload[0].toInt() and 0xFF
        if (sid == 0x62) {
            return (payload[1].toInt() and 0xFF) == didHi && (payload[2].toInt() and 0xFF) == didLo
        }
        if (sid == 0x7F) {
            return (payload[1].toInt() and 0xFF) == 0x22
        }
        return false
    }

    private fun isPositiveHexResponse(raw: String?, expectedCanId: String? = null): Boolean {
        if (raw == null) return false
        val payload = IsoTpAssembler.assemble(raw, expectedCanId)
            ?: return false
        if (payload.isEmpty()) return false
        val sid = payload[0].toInt() and 0xFF
        return sid != 0x7F && (sid == 0x41 || sid == 0x61 || sid == 0x62)
    }

    private fun decodeAsciiIfPossible(raw: String?, expectedCanId: String? = null): String? {
        if (raw == null) return null
        val payload = IsoTpAssembler.assemble(raw, expectedCanId)
            ?: return null
        if (payload.size <= 3) return null
        val chars = payload.drop(3)
            .map { (it.toInt() and 0xFF).toChar() }
            .filter { it.code in 32..126 }
            .joinToString("")
            .trim()
        return chars.takeIf { it.length >= 4 }
    }

    private fun appendLog(line: String) {
        val formatted = "${timeNow()}  $line"
        _state.update { it.copy(logLines = (it.logLines + formatted).takeLast(MAX_LOG_LINES)) }
    }
}
