package com.northdevstudio.santafeobd.data.transport

import kotlinx.coroutines.flow.StateFlow

interface ObdTransport {
    val isConnected: StateFlow<Boolean>
    suspend fun connect(baudRate: Int): Result<Unit>
    suspend fun disconnect()
    suspend fun write(data: ByteArray)
    suspend fun readUntilPrompt(prompt: Char = '>', timeoutMs: Long = 1000L): String
}
