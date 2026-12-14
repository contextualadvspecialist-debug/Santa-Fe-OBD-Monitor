package com.northdevstudio.santafeobd.ui.theme

import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontSynthesis
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.northdevstudio.santafeobd.R

object ObdPalette {
    val Background = Color(0xFF0B0E14)
    val CardSurface = Color(0xFF141923)
    val CardBorder = Color(0xFF303B4C)
    val TrackInactive = Color(0xFF263142)
    val TextPrimary = Color(0xFFF3F6FC)
    val TextSecondary = Color(0xFFA8B3C7)
    val OnAccent = Color(0xFF061018)

    val ColdBlue = Color(0xFF38BDF8)
    val NormalGreen = Color(0xFF34D399)
    val WarnOrange = Color(0xFFFCD34D)
    val DangerRed = Color(0xFFFCA5A5)
    val DangerBorder = Color(0xFFEF4444)
    val AccentCyan = Color(0xFF22D3EE)
}

object ObdTypography {
    val Manrope = FontFamily(
        Font(R.font.manrope_regular, FontWeight.Normal),
        Font(R.font.manrope_medium, FontWeight.Medium),
        Font(R.font.manrope_semibold, FontWeight.SemiBold),
        Font(R.font.manrope_bold, FontWeight.Bold)
    )
    val DmMono = FontFamily(
        Font(R.font.dm_mono_regular, FontWeight.Normal),
        Font(R.font.dm_mono_medium, FontWeight.Medium)
    )

    private fun label(size: Int, lineHeight: Int, weight: FontWeight = FontWeight.Normal) = TextStyle(
        fontFamily = Manrope,
        fontWeight = weight,
        fontSize = size.sp,
        lineHeight = lineHeight.sp,
        fontSynthesis = FontSynthesis.None
    )

    val Material = Typography(
        displayLarge = label(57, 64, FontWeight.Bold),
        displayMedium = label(45, 52, FontWeight.Bold),
        displaySmall = label(36, 44, FontWeight.Bold),
        headlineLarge = label(32, 40, FontWeight.SemiBold),
        headlineMedium = label(28, 36, FontWeight.SemiBold),
        headlineSmall = label(24, 32, FontWeight.SemiBold),
        titleLarge = label(22, 28, FontWeight.SemiBold),
        titleMedium = label(18, 24, FontWeight.SemiBold),
        titleSmall = label(15, 20, FontWeight.SemiBold),
        bodyLarge = label(16, 24),
        bodyMedium = label(14, 20),
        bodySmall = label(12, 16),
        labelLarge = label(15, 20, FontWeight.SemiBold),
        labelMedium = label(13, 18, FontWeight.Medium),
        labelSmall = label(11, 16, FontWeight.Medium)
    )
    val InstrumentLabel = Material.labelLarge.copy(letterSpacing = 0.5.sp)
    // Never request a synthetic bold face for telemetry or HEX.
    val Mono = TextStyle(
        fontFamily = DmMono,
        fontWeight = FontWeight.Medium,
        fontSynthesis = FontSynthesis.None,
        fontFeatureSettings = "tnum",
        fontSize = 16.sp,
        letterSpacing = 0.sp
    )
    val Readout = Mono.copy(fontSize = 64.sp)
}

object ObdShapes {
    val Card = RoundedCornerShape(12.dp)
    val Input = RoundedCornerShape(8.dp)
    val Segment = RoundedCornerShape(7.dp)
    val SegmentedGroup = RoundedCornerShape(10.dp)
    val Track = RoundedCornerShape(4.dp)
    val BarSegment = RoundedCornerShape(2.dp)
    val Pill = CircleShape
    val Material = Shapes(
        extraSmall = Track,
        small = Input,
        medium = Card,
        large = Card,
        extraLarge = Card
    )
}

object ObdSpacing {
    val Page = 14.dp
    val Gutter = 12.dp
    val Compact = 8.dp
    val Section = 16.dp
    val CardHorizontal = 18.dp
    val CardVertical = 14.dp
    val ControlMinHeight = 56.dp
    val Hairline = 1.dp
}

object ObdMotion {
    const val Immediate = 0
    const val FeedbackMillis = 120
}

private val AutomotiveDarkScheme = darkColorScheme(
    primary = ObdPalette.AccentCyan,
    onPrimary = ObdPalette.OnAccent,
    secondary = ObdPalette.AccentCyan,
    onSecondary = ObdPalette.OnAccent,
    background = ObdPalette.Background,
    surface = ObdPalette.CardSurface,
    surfaceVariant = ObdPalette.CardSurface,
    onBackground = ObdPalette.TextPrimary,
    onSurface = ObdPalette.TextPrimary,
    onSurfaceVariant = ObdPalette.TextSecondary,
    outline = ObdPalette.CardBorder,
    outlineVariant = ObdPalette.CardBorder,
    error = ObdPalette.DangerRed,
    onError = ObdPalette.Background,
    surfaceTint = Color.Transparent
)

@Composable
fun SantaFeObdTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = AutomotiveDarkScheme,
        typography = ObdTypography.Material,
        shapes = ObdShapes.Material,
        content = content
    )
}
