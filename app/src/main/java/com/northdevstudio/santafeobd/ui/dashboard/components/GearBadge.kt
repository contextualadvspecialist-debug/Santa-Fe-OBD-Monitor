package com.northdevstudio.santafeobd.ui.dashboard.components

import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.sp
import com.northdevstudio.santafeobd.domain.model.GearState
import com.northdevstudio.santafeobd.ui.theme.ObdPalette
import com.northdevstudio.santafeobd.ui.theme.ObdTypography

@Composable
fun GearBadge(
    gear: GearState,
    modifier: Modifier = Modifier
) {
    val accentColor = when (gear) {
        GearState.R -> ObdPalette.WarnOrange
        GearState.P, GearState.N, GearState.Unknown -> ObdPalette.TextSecondary
        else -> ObdPalette.AccentCyan
    }

    DashboardCard(modifier = modifier) {
        Text(
            text = "ПЕРЕДАЧА",
            color = ObdPalette.TextSecondary,
            style = ObdTypography.InstrumentLabel
        )
        BoxWithConstraints(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
            contentAlignment = Alignment.Center
        ) {
            val symbolSize = (minOf(maxHeight.value * 0.72f, maxWidth.value * 0.56f))
                .coerceIn(56f, 120f)
                .sp
            Text(
                text = gear.label,
                color = accentColor,
                fontSize = symbolSize,
                style = ObdTypography.Readout,
                maxLines = 1,
                softWrap = false
            )
        }
    }
}
