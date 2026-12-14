package com.northdevstudio.santafeobd.ui.dashboard.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.northdevstudio.santafeobd.ui.theme.ObdMotion
import com.northdevstudio.santafeobd.ui.theme.ObdPalette
import com.northdevstudio.santafeobd.ui.theme.ObdShapes
import com.northdevstudio.santafeobd.ui.theme.ObdTypography

@Composable
fun RpmBarCard(
    rpm: Int?,
    redline: Int,
    modifier: Modifier = Modifier
) {
    val safeRpm = rpm ?: 0
    val isRedline = safeRpm > redline
    val valueColor by animateColorAsState(
        targetValue = if (isRedline) ObdPalette.DangerRed else ObdPalette.TextPrimary,
        animationSpec = tween(if (isRedline) ObdMotion.Immediate else ObdMotion.FeedbackMillis),
        label = "rpmColor"
    )

    DashboardCard(
        modifier = modifier,
        borderColor = if (isRedline) ObdPalette.DangerBorder else ObdPalette.CardBorder
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = "ОБОРОТЫ",
                color = ObdPalette.TextSecondary,
                style = ObdTypography.InstrumentLabel
            )
            Text(
                text = "об/мин",
                color = ObdPalette.TextSecondary,
                style = ObdTypography.Material.bodyMedium
            )
        }

        BoxWithConstraints(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
            contentAlignment = Alignment.Center
        ) {
            val numberSize = with(LocalDensity.current) {
                minOf(maxHeight.toSp().value * 0.70f, maxWidth.toSp().value * 0.30f)
                    .coerceAtMost(100f).sp
            }
            Text(
                text = rpm?.toString() ?: "—",
                color = valueColor,
                fontSize = numberSize,
                lineHeight = numberSize,
                maxLines = 1,
                softWrap = false,
                style = ObdTypography.Readout
            )
        }

        RpmSegmentedBar(rpm = safeRpm, maxRpm = 7000, redline = redline)
    }
}

@Composable
private fun RpmSegmentedBar(rpm: Int, maxRpm: Int, redline: Int) {
    val segments = 24
    val activeSegments = ((rpm.toFloat() / maxRpm.toFloat()) * segments)
        .toInt()
        .coerceIn(0, segments)

    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(ObdShapes.Track)
                .background(ObdPalette.Background)
                .padding(4.dp)
                .height(16.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            for (i in 0 until segments) {
                val segmentRpm = ((i + 1).toFloat() / segments) * maxRpm
                val litColor = when {
                    segmentRpm >= redline -> ObdPalette.DangerRed
                    segmentRpm >= redline * 0.78f -> ObdPalette.WarnOrange
                    else -> ObdPalette.AccentCyan
                }
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .clip(ObdShapes.BarSegment)
                        .background(if (i < activeSegments) litColor else ObdPalette.TrackInactive)
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            for (tick in 0..7) {
                Text(
                    text = tick.toString(),
                    color = ObdPalette.TextSecondary,
                    style = ObdTypography.Mono,
                    fontSize = 11.sp
                )
            }
        }
    }
}
