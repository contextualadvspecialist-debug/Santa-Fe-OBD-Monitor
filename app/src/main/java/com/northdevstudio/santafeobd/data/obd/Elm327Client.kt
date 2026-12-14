package com.northdevstudio.santafeobd.data.obd

import com.northdevstudio.santafeobd.data.transport.ObdTransport
import com.northdevstudio.santafeobd.domain.model.LogDirection
import com.northdevstudio.santafeobd.domain.model.TerminalLogEntry
import com.northdevstudio.santafeobd.domain.parser.IsoTpAssembler
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.IOException
import java.util.Locale

class Elm327Exception(message: String) : IOException(message)

class Elm327Client(
    private val transportProvider: () -> ObdTransport
) {
    companion object {
        private const val RESET_TIMEOUT_MS = 2000L
        private const val DEFAULT_TIMEOUT_MS = 1000L
        private const val INIT_SETTLE_DELAY_MS = 150L

        private val ERROR_TOKENS = listOf(
            "NO DATA",
            "UNABLE TO CONNECT",
            "BUS INIT",
            "CAN ERROR",
            "STOPPED",
            "BUFFER FULL",
            "ACT ALERT",
            "LV RESET",
            "ERROR",
            "?"
        )
    }

    private val mutex = Mutex()

    @Volatile
    private var currentHeader: String? = null

    private val _logs = MutableSharedFlow<TerminalLogEntry>(
        replay = 0,
        extraBufferCapacity = 128
    )
    val logs: SharedFlow<TerminalLogEntry> = _logs.asSharedFlow()

    /**
     * Initializes ELM327 v1.5 for CAN 11-bit 500 kbps (Hyundai Santa Fe III DM).
     */
    suspend fun initialize(): Result<String> = mutex.withLock {
        currentHeader = null
        return@withLock try {
            val resetResponse = executeLocked("ATZ", RESET_TIMEOUT_MS)
            delay(INIT_SETTLE_DELAY_MS)

            val initCommands = listOf(
                "ATE0",   // Echo off
                "ATL0",   // Linefeeds off
                "ATS0",   // Spaces off for compact faster frames
                "ATCAF1", // CAN auto formatting on
                "ATH1",   // Headers on (distinguish 7E8 engine vs 7E9 TCU)
                "ATSP6",  // ISO 15765-4 CAN 11-bit 500 kbps
                "ATAT1"   // Adaptive timing auto1
            )

            for (cmd in initCommands) {
                val resp = executeLocked(cmd, DEFAULT_TIMEOUT_MS)
                if (resp.contains("?")) {
                    emitLog(LogDirection.INFO, "Предупреждение: адаптер не понял $cmd ($resp)")
                }
            }

            emitLog(LogDirection.INFO, "ELM327 готов: $resetResponse")
            Result.success(resetResponse)
        } catch (e: Exception) {
            emitLog(LogDirection.ERROR, "Ошибка инициализации ELM327: ${e.message}")
            Result.failure(e)
        }
    }

    /**
     * Switches CAN request header only when different from cached header.
     */
    suspend fun setHeader(header: String): Result<Unit> = mutex.withLock {
        val normalized = header.trim().uppercase(Locale.US)
        if (currentHeader == normalized) {
            return@withLock Result.success(Unit)
        }
        return@withLock try {
            val resp = executeLocked("ATSH $normalized", DEFAULT_TIMEOUT_MS)
            if (isElmError(resp)) {
                Result.failure(Elm327Exception("Не удалось сменить заголовок на $normalized: $resp"))
            } else {
                currentHeader = normalized
                Result.success(Unit)
            }
        } catch (e: Exception) {
            currentHeader = null
            Result.failure(e)
        }
    }

    /**
     * Sends an OBD/UDS PID command under mutex lock with cached ATSH switching.
     */
    suspend fun queryPid(
        command: String,
        header: String? = null,
        timeoutMs: Long = DEFAULT_TIMEOUT_MS
    ): Result<String> = mutex.withLock {
        return@withLock try {
            if (header != null) {
                val normalized = header.trim().uppercase(Locale.US)
                if (currentHeader != normalized) {
                    val shResp = executeLocked("ATSH $normalized", DEFAULT_TIMEOUT_MS)
                    if (isElmError(shResp)) {
                        return@withLock Result.failure(
                            Elm327Exception("Ошибка ATSH $normalized: $shResp")
                        )
                    }
                    currentHeader = normalized
                }
            }

            val response = executeLocked(command, timeoutMs)
            if (isElmError(response)) {
                Result.failure(Elm327Exception("ELM327 ответил ошибкой на $command: $response"))
            } else {
                Result.success(response)
            }
        } catch (e: Exception) {
            currentHeader = null
            Result.failure(e)
        }
    }

    /**
     * Sends an arbitrary raw AT/OBD command (used by the manual OBD terminal).
     */
    suspend fun sendCommand(
        command: String,
        timeoutMs: Long = 1500L
    ): Result<String> = mutex.withLock {
        val cleaned = command.trim().uppercase(Locale.US)
        if (cleaned.startsWith("ATSH") || cleaned == "ATZ") {
            currentHeader = null
        }
        return@withLock try {
            Result.success(executeLocked(cleaned, timeoutMs))
        } catch (e: Exception) {
            emitLog(LogDirection.ERROR, "Ошибка команды $cleaned: ${e.message}")
            Result.failure(e)
        }
    }

    fun resetHeaderCache() {
        currentHeader = null
    }

    private suspend fun executeLocked(command: String, timeoutMs: Long): String {
        val transport = transportProvider()
        val cmd = command.trim().uppercase(Locale.US)
        emitLog(LogDirection.TX, cmd)

        transport.write("$cmd\r".toByteArray(Charsets.US_ASCII))
        val raw = transport.readUntilPrompt('>', timeoutMs)
        val cleaned = cleanElmResponse(raw, cmd)

        val decoded = if (_logs.subscriptionCount.value > 0 && cleaned.isNotEmpty()) {
            IsoTpAssembler.assemble(cleaned)?.takeIf { it.isNotEmpty() }?.let {
                IsoTpAssembler.formatIndexedBytes(it)
            }
        } else {
            null
        }
        emitLog(LogDirection.RX, cleaned.ifEmpty { "<пустой ответ>" }, decoded)
        return cleaned
    }

    private fun cleanElmResponse(raw: String, sentCommand: String): String {
        return raw
            .replace("\r\n", "\n")
            .replace('\r', '\n')
            .lineSequence()
            .map { it.replace(">", "").trim() }
            .filter { line ->
                line.isNotEmpty() &&
                    !line.equals(sentCommand, ignoreCase = true) &&
                    !line.startsWith("SEARCHING", ignoreCase = true)
            }
            .joinToString("\n")
    }

    private fun isElmError(response: String): Boolean {
        if (response.isBlank()) return true
        val upper = response.uppercase(Locale.US)
        return ERROR_TOKENS.any { token ->
            if (token == "?") upper == "?" else upper.contains(token)
        }
    }

    private fun emitLog(direction: LogDirection, text: String, decodedBytes: String? = null) {
        _logs.tryEmit(
            TerminalLogEntry(
                direction = direction,
                rawText = text,
                decodedBytes = decodedBytes
            )
        )
    }
}
