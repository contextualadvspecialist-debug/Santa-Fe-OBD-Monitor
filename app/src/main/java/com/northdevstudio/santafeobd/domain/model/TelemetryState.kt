package com.northdevstudio.santafeobd.domain.model

data class TelemetryState(
    val connectionState: ConnectionState = ConnectionState.Disconnected,
    val rpm: Int? = null,
    val speedKmh: Int? = null,
    val coolantTempC: Int? = null,
    val atfTempC: Int? = null,
    val gear: GearState = GearState.Unknown,
    val pollingHz: Float = 0f,
    val isMockMode: Boolean = true,
    val lastError: String? = null
)
