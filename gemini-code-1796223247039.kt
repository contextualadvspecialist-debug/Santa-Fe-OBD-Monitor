package com.northdevstudio.santafeobd.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

object ObdPalette {
    val Background = Color(0xFF0B0E14)
    val CardSurface = Color(0xFF141923)
    val CardBorder = Color(0xFF232B3A)
    val TextPrimary = Color(0xFFF3F6FC)
    val TextSecondary = Color(0xFF8B97AD)

    val ColdBlue = Color(0xFF38BDF8)
    val NormalGreen = Color(0xFF22C55E)
    val WarnOrange = Color(0xFFF59E0B)
    val DangerRed = Color(0xFFEF4444)
    val AccentCyan = Color(0xFF06B6D4)
}

private val AutomotiveDarkScheme = darkColorScheme(
    primary = ObdPalette.AccentCyan,
    background = ObdPalette.Background,
    surface = ObdPalette.CardSurface,
    onBackground = ObdPalette.TextPrimary,
    onSurface = ObdPalette.TextPrimary,
    error = ObdPalette.DangerRed
)

@Composable
fun SantaFeObdTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = AutomotiveDarkScheme,
        content = content
    )
}