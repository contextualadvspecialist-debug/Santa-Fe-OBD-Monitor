package com.northdevstudio.santafeobd.domain.parser

import com.northdevstudio.santafeobd.domain.model.GearState
import com.northdevstudio.santafeobd.domain.model.TcuConfig
import kotlin.math.abs

data class TcuTelemetry(
    val atfTempC: Int?,
    val gear: GearState
)

object HyundaiTcuParser {

    private const val NEGATIVE_RESPONSE = 0x7F
    private const val MODE_21_RESPONSE = 0x61
    private const val MODE_22_RESPONSE = 0x62

    /**
     * Парсит ответ блока АКПП (обычно заголовок ответа 7E9 на запрос 7E1).
     */
    fun parse(rawResponse: String, config: TcuConfig): TcuTelemetry? {
        val expectedRespId = deriveResponseCanId(config.header)
        val payload = IsoTpAssembler.assemble(rawResponse, expectedCanId = expectedRespId)
            ?: IsoTpAssembler.assemble(rawResponse)
            ?: return null

        if (payload.size < 3) return null

        val serviceId = payload[0].toInt() and 0xFF
        if (serviceId == NEGATIVE_RESPONSE) return null
        if (serviceId != MODE_21_RESPONSE && serviceId != MODE_22_RESPONSE) return null

        val atfTemp = if (config.atfByteIndex in payload.indices) {
            val rawAtf = payload[config.atfByteIndex].toInt() and 0xFF
            (rawAtf + config.atfOffset).takeIf { it in -40..180 }
        } else {
            null
        }

        val gear = if (config.gearByteIndex in payload.indices) {
            decodeHyundaiGear(payload[config.gearByteIndex].toInt() and 0xFF)
        } else {
            GearState.Unknown
        }

        return TcuTelemetry(atfTempC = atfTemp, gear = gear)
    }

    /**
     * Для стандартной CAN-адресации Hyundai/Kia: запрос 7E0 -> ответ 7E8, запрос 7E1 -> ответ 7E9.
     */
    private fun deriveResponseCanId(requestHeader: String): String? {
        val req = requestHeader.trim().toIntOrNull(16) ?: return null
        return if (req in 0x7E0..0x7E7) {
            "%03X".format(req + 8)
        } else {
            null
        }
    }

    /**
     * Базовый маппинг байта текущей передачи для 6АКПП Hyundai (A6MF1/A6LF2).
     * После снятия реального лога в машине через терминал легко уточнить под конкретную прошивку.
     */
    private fun decodeHyundaiGear(rawByte: Int): GearState {
        return when (rawByte) {
            0x00 -> GearState.P
            0x01 -> GearState.D1
            0x02 -> GearState.D2
            0x03 -> GearState.D3
            0x04 -> GearState.D4
            0x05 -> GearState.D5
            0x06 -> GearState.D6
            0x07, 0x0E -> GearState.R
            0x08, 0x0F -> GearState.N
            else -> when (rawByte and 0x0F) {
                1 -> GearState.D1
                2 -> GearState.D2
                3 -> GearState.D3
                4 -> GearState.D4
                5 -> GearState.D5
                6 -> GearState.D6
                7 -> GearState.R
                8 -> GearState.N
                0 -> GearState.P
                else -> GearState.Unknown
            }
        }
    }
}

/**
 * Fallback-расчёт текущей передачи по отношению RPM / Speed для Santa Fe III 2.4 4WD (6АКПП A6MF1).
 * Главная пара ~3.648, штатные колёса 235/65 R17 / 235/60 R18 (окружность ~2.31 м).
 */
object GearEstimator {

    // Номинальные значения RPM на 1 км/ч для передач 1..6 (с небольшим запасом на проскальзывание ГТ)
    private val gearRatiosRpmPerKmh = listOf(
        GearState.D1 to 112.0,
        GearState.D2 to 70.0,
        GearState.D3 to 48.0,
        GearState.D4 to 36.8,
        GearState.D5 to 26.5,
        GearState.D6 to 20.5
    )

    fun estimate(rpm: Int?, speedKmh: Int?): GearState {
        if (rpm == null || speedKmh == null) return GearState.Unknown
        if (speedKmh < 6 || rpm < 600) return GearState.Unknown

        val currentRatio = rpm.toDouble() / speedKmh.toDouble()
        val best = gearRatiosRpmPerKmh.minByOrNull { (_, target) ->
            abs(currentRatio - target) / target
        } ?: return GearState.Unknown

        val relativeError = abs(currentRatio - best.second) / best.second
        // Допуск 22% перекрывает незаблокированный гидротрансформатор при разгоне
        return if (relativeError <= 0.22) best.first else GearState.Unknown
    }
}