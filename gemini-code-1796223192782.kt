package com.northdevstudio.santafeobd.domain.parser

object StandardPidParser {

    private const val MODE_01_RESPONSE = 0x41
    private const val PID_COOLANT = 0x05
    private const val PID_RPM = 0x0C
    private const val PID_SPEED = 0x0D

    /**
     * PID 010C: Обороты двигателя (RPM) = ((A * 256) + B) / 4
     */
    fun parseRpm(rawResponse: String): Int? {
        val payload = IsoTpAssembler.assemble(rawResponse, expectedCanId = "7E8")
            ?: IsoTpAssembler.assemble(rawResponse)
            ?: return null

        if (payload.size < 4) return null
        if (payload[0].uByte() != MODE_01_RESPONSE || payload[1].uByte() != PID_RPM) return null

        val a = payload[2].uByte()
        val b = payload[3].uByte()
        val rpm = ((a * 256) + b) / 4
        return rpm.takeIf { it in 0..9500 }
    }

    /**
     * PID 010D: Скорость автомобиля (км/ч) = A
     */
    fun parseSpeedKmh(rawResponse: String): Int? {
        val payload = IsoTpAssembler.assemble(rawResponse, expectedCanId = "7E8")
            ?: IsoTpAssembler.assemble(rawResponse)
            ?: return null

        if (payload.size < 3) return null
        if (payload[0].uByte() != MODE_01_RESPONSE || payload[1].uByte() != PID_SPEED) return null

        return payload[2].uByte().takeIf { it in 0..255 }
    }

    /**
     * PID 0105: Температура охлаждающей жидкости (°C) = A - 40
     */
    fun parseCoolantTempC(rawResponse: String): Int? {
        val payload = IsoTpAssembler.assemble(rawResponse, expectedCanId = "7E8")
            ?: IsoTpAssembler.assemble(rawResponse)
            ?: return null

        if (payload.size < 3) return null
        if (payload[0].uByte() != MODE_01_RESPONSE || payload[1].uByte() != PID_COOLANT) return null

        val temp = payload[2].uByte() - 40
        return temp.takeIf { it in -40..215 }
    }

    private fun Byte.uByte(): Int = this.toInt() and 0xFF
}