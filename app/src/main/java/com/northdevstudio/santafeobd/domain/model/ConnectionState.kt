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
