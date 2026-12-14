package com.northdevstudio.santafeobd.domain.parser

import com.northdevstudio.santafeobd.domain.model.GearState
import com.northdevstudio.santafeobd.domain.model.TcuConfig
import java.util.Locale

data class TcuTelemetry(
    val atfTempC: Int?,
    val gear: GearState
)

object HyundaiTcuParser {

    private const val NEGATIVE_RESPONSE = 0x7F
    private const val MODE_21_RESPONSE = 0x61
    private const val MODE_22_RESPONSE = 0x62

    /**
     * Parses Hyundai 6AT TCU response (typically CAN ID 7E9 for request header 7E1).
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
     * Standard Hyundai/Kia CAN request-to-response mapping: 7E0 -> 7E8, 7E1 -> 7E9.
     */
    private fun deriveResponseCanId(requestHeader: String): String? {
        val req = requestHeader.trim().toIntOrNull(16) ?: return null
        return if (req in 0x7E0..0x7E7) {
            String.format(Locale.US, "%03X", req + 8)
        } else {
            null
        }
    }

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
