package com.northdevstudio.santafeobd.ui.dashboard.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.northdevstudio.santafeobd.ui.theme.ObdPalette
import com.northdevstudio.santafeobd.ui.theme.ObdSpacing
import com.northdevstudio.santafeobd.ui.theme.ObdTypography

@Composable
fun TempCard(
    title: String,
    tempC: Int?,
    coldMax: Int,
    warnMin: Int,
    dangerMin: Int,
    modifier: Modifier = Modifier
) {
    val isDanger = tempC != null && tempC >= dangerMin
    val stateColor = when {
        tempC == null -> ObdPalette.TextSecondary
        tempC >= dangerMin -> ObdPalette.DangerRed
        tempC >= warnMin -> ObdPalette.WarnOrange
        tempC <= coldMax -> ObdPalette.ColdBlue
        else -> ObdPalette.NormalGreen
    }
    val statusBadge = when {
        tempC == null -> "Нет данных"
        tempC >= dangerMin -> "ПЕРЕГРЕВ"
        tempC >= warnMin -> "Повышенная"
        tempC <= coldMax -> "Прогрев"
        else -> "Норма"
    }
    // Warning state is immediate and steady, never animated or pulsing.
    val borderColor = when {
        isDanger -> ObdPalette.DangerBorder
        tempC != null && tempC >= warnMin -> ObdPalette.WarnOrange
        else -> ObdPalette.CardBorder
    }

    DashboardCard(modifier = modifier, borderColor = borderColor) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(ObdSpacing.Compact),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = title,
                modifier = Modifier.weight(1f),
                color = ObdPalette.TextSecondary,
                style = ObdTypography.InstrumentLabel
            )
            Text(
                text = statusBadge,
                color = stateColor,
                style = ObdTypography.Material.labelMedium,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }
            )
        }

        BoxWithConstraints(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
            contentAlignment = Alignment.Center
        ) {
            val numberSize = (minOf(maxHeight.value * 0.72f, maxWidth.value * 0.32f))
                .coerceIn(48f, 102f)
                .sp
            val unitSize = (numberSize.value * 0.36f).coerceIn(20f, 34f).sp
            Row(verticalAlignment = Alignment.Bottom) {
                Text(
                    text = tempC?.toString() ?: "—",
                    color = stateColor,
                    fontSize = numberSize,
                    maxLines = 1,
                    softWrap = false,
                    style = ObdTypography.Readout
                )
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                    text = "°C",
                    color = stateColor,
                    fontSize = unitSize,
                    style = ObdTypography.Material.titleSmall,
                    maxLines = 1,
                    softWrap = false,
                    modifier = Modifier.padding(bottom = (numberSize.value * 0.14f).dp)
                )
            }
        }
    }
}
