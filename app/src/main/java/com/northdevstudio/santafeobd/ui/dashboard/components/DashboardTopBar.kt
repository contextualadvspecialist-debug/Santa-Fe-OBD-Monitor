package com.northdevstudio.santafeobd.ui.dashboard.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.northdevstudio.santafeobd.domain.model.ConnectionState
import com.northdevstudio.santafeobd.domain.model.TelemetryState
import com.northdevstudio.santafeobd.ui.theme.ObdPalette
import com.northdevstudio.santafeobd.ui.theme.ObdShapes
import com.northdevstudio.santafeobd.ui.theme.ObdSpacing
import com.northdevstudio.santafeobd.ui.theme.ObdTypography
import java.util.Locale

@Composable
fun DashboardTopBar(
    telemetry: TelemetryState,
    onReconnect: () -> Unit,
    onOpenTerminal: () -> Unit,
    onOpenSettings: () -> Unit
) {
    val (statusText, statusColor) = when (val st = telemetry.connectionState) {
        ConnectionState.Connected -> {
            if (telemetry.isMockMode) "Эмулятор OK" to ObdPalette.AccentCyan
            else "USB OK" to ObdPalette.NormalGreen
        }
        ConnectionState.Connecting -> "Подключение..." to ObdPalette.WarnOrange
        ConnectionState.Initializing -> "Инициализация ELM..." to ObdPalette.WarnOrange
        ConnectionState.Reconnecting -> "Поиск..." to ObdPalette.WarnOrange
        ConnectionState.WaitingForPermission -> "Ждём USB-доступ..." to ObdPalette.WarnOrange
        ConnectionState.Disconnected -> "Отключён" to ObdPalette.TextSecondary
        is ConnectionState.Error -> st.message to ObdPalette.DangerRed
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = ObdSpacing.ControlMinHeight),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Row(
            modifier = Modifier.weight(1f),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(14.dp)
                    .clip(CircleShape)
                    .background(statusColor)
            )
            Column {
                Text(
                    text = statusText,
                    color = ObdPalette.TextPrimary,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                val subtitle = buildAnnotatedString {
                    val error = telemetry.lastError
                    if (error != null) {
                        append(error)
                    } else {
                        append("Частота опроса: ")
                        withStyle(ObdTypography.Mono.toSpanStyle().copy(fontSize = 13.sp)) {
                            append(String.format(Locale.US, "%.1f", telemetry.pollingHz))
                        }
                        append(" Гц")
                    }
                }
                Text(
                    text = subtitle,
                    color = if (telemetry.lastError != null) ObdPalette.WarnOrange else ObdPalette.TextSecondary,
                    style = ObdTypography.Material.labelMedium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            TopBarActionButton(label = "Переподкл.", onClick = onReconnect)
            TopBarActionButton(label = "Терминал", onClick = onOpenTerminal)
            TopBarActionButton(label = "Настройки", onClick = onOpenSettings)
        }
    }
}

@Composable
private fun TopBarActionButton(label: String, onClick: () -> Unit) {
    FilledTonalButton(
        onClick = onClick,
        modifier = Modifier.heightIn(min = ObdSpacing.ControlMinHeight),
        shape = ObdShapes.Pill,
        elevation = null,
        colors = ButtonDefaults.filledTonalButtonColors(
            containerColor = ObdPalette.CardSurface,
            contentColor = ObdPalette.TextPrimary
        ),
        border = BorderStroke(1.dp, ObdPalette.CardBorder)
    ) {
        Text(
            text = label,
            fontSize = 16.sp,
            fontWeight = FontWeight.Medium,
            maxLines = 1
        )
    }
}
