package com.northdevstudio.santafeobd.domain.model

sealed class ConnectionState {
    data object Disconnected : ConnectionState()
    data object WaitingForPermission : ConnectionState()
    data object Connecting : ConnectionState()
    data object Initializing : ConnectionState()
    data object Connected : ConnectionState()
    data object Reconnecting : ConnectionState()
    data class Error(val message: String) : ConnectionState()
}

enum class GearState(val label: String) {
    P("P"),
    R("R"),
    N("N"),
    D1("1"),
    D2("2"),
    D3("3"),
    D4("4"),
    D5("5"),
    D6("6"),
    Unknown("—")
}

data class TcuConfig(
    val header: String = "7E1",
    val pid: String = "2102",
    val atfByteIndex: Int = 10,
    val atfOffset: Int = -40,
    val gearByteIndex: Int = 6,
    val useGearFallback: Boolean = true
)

data class AlertThresholds(
    val coolantColdMax: Int = 59,
    val coolantWarnMin: Int = 103,
    val coolantDangerMin: Int = 108,
    val atfColdMax: Int = 39,
    val atfWarnMin: Int = 96,
    val atfDangerMin: Int = 106,
    val rpmRedline: Int = 5500
)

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