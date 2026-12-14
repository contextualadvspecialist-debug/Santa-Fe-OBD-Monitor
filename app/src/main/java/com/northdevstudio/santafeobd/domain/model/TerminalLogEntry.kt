package com.northdevstudio.santafeobd.domain.model

enum class LogDirection { TX, RX, INFO, ERROR }

data class TerminalLogEntry(
    val timestampMs: Long = System.currentTimeMillis(),
    val direction: LogDirection,
    val rawText: String,
    val decodedBytes: String? = null
)
