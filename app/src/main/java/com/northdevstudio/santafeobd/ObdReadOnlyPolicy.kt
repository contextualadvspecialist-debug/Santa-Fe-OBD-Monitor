package com.northdevstudio.santafeobd

import java.util.Locale

/**
 * Native-boundary mirror of the web read-only OBD policy.
 */
object ObdReadOnlyPolicy {
    private val FORBIDDEN_OBD_PREFIXES = setOf(
        "04",
        "10",
        "11",
        "14",
        "2E",
        "2F",
        "31",
        "34",
        "35",
        "36",
        "37",
        "3D",
    )

    fun assertAllowed(payload: String) {
        val commands = payload
            .split('\r', '\n')
            .map { it.trim() }
            .filter { it.isNotEmpty() }
        if (commands.isEmpty()) {
            throw SecurityException("Пустая команда заблокирована политикой read-only")
        }
        for (command in commands) {
            val compact = command
                .filter { it.isLetterOrDigit() }
                .uppercase(Locale.US)
            if (compact.isEmpty()) {
                throw SecurityException("Пустая команда заблокирована политикой read-only")
            }
            if (compact.startsWith("AT")) {
                continue
            }
            val servicePrefix = compact.take(2)
            if (servicePrefix in FORBIDDEN_OBD_PREFIXES) {
                throw SecurityException(
                    "Заблокировано политикой read-only: команда $compact запрещена (только чтение)",
                )
            }
        }
    }
}
