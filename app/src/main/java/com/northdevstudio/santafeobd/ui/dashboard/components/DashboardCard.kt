package com.northdevstudio.santafeobd.ui.dashboard.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.northdevstudio.santafeobd.ui.theme.ObdPalette
import com.northdevstudio.santafeobd.ui.theme.ObdShapes
import com.northdevstudio.santafeobd.ui.theme.ObdSpacing

@Composable
fun DashboardCard(
    modifier: Modifier = Modifier,
    borderColor: Color = ObdPalette.CardBorder,
    borderWidthDp: Float = 1f,
    content: @Composable ColumnScope.() -> Unit
) {
    Surface(
        modifier = modifier,
        color = ObdPalette.CardSurface,
        shape = ObdShapes.Card,
        border = BorderStroke(borderWidthDp.dp, borderColor)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = ObdSpacing.CardHorizontal, vertical = ObdSpacing.CardVertical),
            content = content
        )
    }
}
