package com.northdevstudio.obdscout.data.obd

import com.northdevstudio.obdscout.data.transport.UsbCh340Transport
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * Thread-safe ELM327 command client tuned for ISO 15765-4 CAN (11-bit, 500 kbps).
 * Enforces strictly read-only OBD/UDS services and safe AT configuration commands.
 */
class Elm327Client(
    private val transportProvider: () -> UsbCh340Transport
) {

    companion object {
        private const val ATZ_TIMEOUT_MS = 2_500L
        private const val ATZ_SETTLE_DELAY_MS = 150L
        private const val INIT_CMD_TIMEOUT_MS = 1_000L

        private val INIT_COMMANDS = listOf(
            "ATE0",
            "ATL0",
            "ATS0",
            "ATCAF1",
            "ATH1",
            "ATSP6",
            "ATAT1"
        )

        private val CRITICAL_INIT_COMMANDS = setOf("ATE0", "ATS0", "ATCAF1", "ATH1", "ATSP6")

        private val ALLOWED_AT_COMMANDS = setOf(
            "ATZ", "ATE0", "ATL0", "ATS0", "ATCAF1", "ATH1",
            "ATSP6", "ATAT1", "ATRV"
        )

        // Mode 03/07/0A (DTC read) and Mode 06 (on-board test results) are read-only; Mode 04 stays blocked.
        private val READ_ONLY_OBD_REGEX =
            Regex("^(01|09|21)[0-9A-F]{2}$|^22[0-9A-F]{4}$|^0[367]([0-9A-F]{2}){0,2}$|^0A$")
        private val SAFE_AT_PARAM_REGEX = Regex("^AT(SH[0-9A-F]{3}|ST[0-9A-F]{2})$")
    }

    private val commandMutex = Mutex()

    suspend fun initialize(): Result<String> = commandMutex.withLock {
        try {
            val atzBanner = executeLocked("ATZ", ATZ_TIMEOUT_MS)
            if (!atzBanner.contains("ELM", ignoreCase = true)) {
                return@withLock Result.failure(
                    IllegalStateException("Устройство не ELM327 (баннер ATZ: '$atzBanner')")
                )
            }
            delay(ATZ_SETTLE_DELAY_MS)

            for (cmd in INIT_COMMANDS) {
                val response = executeLocked(cmd, INIT_CMD_TIMEOUT_MS)
                if (cmd in CRITICAL_INIT_COMMANDS && !isInitResponseOk(response)) {
                    return@withLock Result.failure(
                        IllegalStateException("ELM327 не подтвердил $cmd: '$response'")
                    )
                }
            }

            Result.success(atzBanner)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    internal fun isInitResponseOk(response: String): Boolean {
        val text = response.trim()
        if (text.isEmpty()) return false
        return text.uppercase().contains("OK")
    }

    suspend fun sendRawCommand(command: String, timeoutMs: Long = 1_500L): Result<String> {
        val trimmed = command.trim()
        if (!isCommandAllowed(trimmed)) {
            return Result.failure(
                SecurityException("Команда '$trimmed' заблокирована политикой read-only")
            )
        }
        return commandMutex.withLock {
            try {
                Result.success(executeLocked(trimmed, timeoutMs))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Result.failure(e)
            }
        }
    }

    private suspend fun executeLocked(command: String, timeoutMs: Long): String {
        val transport = transportProvider()
        transport.writeCommand(command)
        val raw = transport.readUntilPrompt('>', timeoutMs)
        return cleanResponse(raw, command)
    }

    internal fun isCommandAllowed(command: String): Boolean {
        val compact = command.uppercase().replace(" ", "")
        if (compact in ALLOWED_AT_COMMANDS) return true
        if (SAFE_AT_PARAM_REGEX.matches(compact)) return true
        return READ_ONLY_OBD_REGEX.matches(compact)
    }

    internal fun cleanResponse(raw: String, sentCommand: String): String {
        val normalizedCmd = sentCommand.trim().replace(" ", "").uppercase()
        val lines = raw
            .replace("\r\n", "\n")
            .replace('\r', '\n')
            .replace(">", "")
            .split('\n')
            .map { it.trim() }
            .filter { line ->
                if (line.isEmpty()) return@filter false
                val upper = line.uppercase()
                if (upper.startsWith("SEARCHING")) return@filter false
                val compact = upper.replace(" ", "")
                compact != normalizedCmd
            }
        return lines.joinToString("\n")
    }
}
