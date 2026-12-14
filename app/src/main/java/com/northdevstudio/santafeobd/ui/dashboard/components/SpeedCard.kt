package com.northdevstudio.santafeobd.ui.dashboard.components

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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.northdevstudio.santafeobd.ui.theme.ObdPalette
import com.northdevstudio.santafeobd.ui.theme.ObdTypography

@Composable
fun SpeedCard(
    speedKmh: Int?,
    modifier: Modifier = Modifier
) {
    DashboardCard(modifier = modifier) {
        Text(
            text = "СКОРОСТЬ",
            color = ObdPalette.TextSecondary,
            style = ObdTypography.InstrumentLabel
        )
        BoxWithConstraints(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
            contentAlignment = Alignment.Center
        ) {
            val numberSize = (minOf(maxHeight.value * 0.68f, maxWidth.value * 0.36f))
                .coerceIn(52f, 112f)
                .sp
            val unitSize = (numberSize.value * 0.24f).coerceIn(16f, 26f).sp
            Row(verticalAlignment = Alignment.Bottom) {
                Text(
                    text = speedKmh?.toString() ?: "—",
                    color = ObdPalette.TextPrimary,
                    fontSize = numberSize,
                    maxLines = 1,
                    softWrap = false,
                    style = ObdTypography.Readout
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "км/ч",
                    color = ObdPalette.TextSecondary,
                    fontSize = unitSize,
                    maxLines = 1,
                    softWrap = false,
                    modifier = Modifier.padding(bottom = (numberSize.value * 0.14f).dp)
                )
            }
        }
    }
}
