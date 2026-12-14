package com.northdevstudio.santafeobd.domain.model

data class TcuConfig(
    val header: String = "7E1",
    val pid: String = "2102",
    val atfByteIndex: Int = 10,
    val atfOffset: Int = -40,
    val gearByteIndex: Int = 6,
    val useGearFallback: Boolean = true
)
