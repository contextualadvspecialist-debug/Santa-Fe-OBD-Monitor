package com.northdevstudio.santafeobd.ui.dashboard

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.northdevstudio.santafeobd.data.settings.AppSettings
import com.northdevstudio.santafeobd.di.AppContainer
import com.northdevstudio.santafeobd.domain.model.AlertThresholds
import com.northdevstudio.santafeobd.domain.model.ConnectionState
import com.northdevstudio.santafeobd.domain.model.GearState
import com.northdevstudio.santafeobd.domain.model.TelemetryState
import com.northdevstudio.santafeobd.ui.theme.ObdPalette

@Composable
fun DashboardScreen(
    appContainer: AppContainer,
    onOpenTerminal: () -> Unit,
    onOpenSettings: () -> Unit
) {
    val telemetry by appContainer.pollingController.telemetry.collectAsState()
    val settings by appContainer.settingsRepository.appSettingsFlow
        .collectAsState(initial = AppSettings())

    DashboardContent(
        telemetry = telemetry,
        thresholds = settings.thresholds,
        onReconnect = { appContainer.pollingController.reconnectNow() },
        onOpenTerminal = onOpenTerminal,
        onOpenSettings = onOpenSettings
    )
}

@Composable
private fun DashboardContent(
    telemetry: TelemetryState,
    thresholds: AlertThresholds,
    onReconnect: () -> Unit,
    onOpenTerminal: () -> Unit,
    onOpenSettings: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(ObdPalette.Background)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        DashboardTopBar(
            telemetry = telemetry,
            onReconnect = onReconnect,
            onOpenTerminal = onOpenTerminal,
            onOpenSettings = onOpenSettings
        )

        // Верхний ряд: Скорость + Обороты + Передача
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1.25f),
            horizontalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            SpeedCard(
                speedKmh = telemetry.speedKmh,
                modifier = Modifier
                    .weight(1.1f)
                    .fillMaxHeight()
            )
            RpmCard(
                rpm = telemetry.rpm,
                redline = thresholds.rpmRedline,
                modifier = Modifier
                    .weight(1.5f)
                    .fillMaxHeight()
            )
            GearCard(
                gear = telemetry.gear,
                modifier = Modifier
                    .weight(0.85f)
                    .fillMaxHeight()
            )
        }

        // Нижний ряд: Температура ОЖ + Температура АКПП
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
            horizontalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            TemperatureCard(
                title = "ТЕМПЕРАТУРА ОЖ",
                tempC = telemetry.coolantTempC,
                coldMax = thresholds.coolantColdMax,
                warnMin = thresholds.coolantWarnMin,
                dangerMin = thresholds.coolantDangerMin,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
            )
            TemperatureCard(
                title = "ТЕМПЕРАТУРА АКПП (ATF)",
                tempC = telemetry.atfTempC,
                coldMax = thresholds.atfColdMax,
                warnMin = thresholds.atfWarnMin,
                dangerMin = thresholds.atfDangerMin,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
            )
        }
    }
}

@Composable
private fun DashboardTopBar(
    telemetry: TelemetryState,
    onReconnect: () -> Unit,
    onOpenTerminal: () -> Unit,
    onOpenSettings: () -> Unit
) {
    val (statusText, statusColor) = when (val st = telemetry.connectionState) {
        ConnectionState.Connected -> {
            if (telemetry.isMockMode) "Эмулятор OK" to ObdPalette.AccentCyan
            else "USB CH340 OK" to ObdPalette.NormalGreen
        }
        ConnectionState.Connecting -> "Подключение..." to ObdPalette.WarnOrange
        ConnectionState.Initializing -> "Инициализация ELM..." to ObdPalette.WarnOrange
        ConnectionState.Reconnecting -> "Поиск адаптера..." to ObdPalette.WarnOrange
        ConnectionState.WaitingForPermission -> "Ждём USB-доступ..." to ObdPalette.WarnOrange
        ConnectionState.Disconnected -> "Отключён" to ObdPalette.TextSecondary
        is ConnectionState.Error -> st.message to ObdPalette.DangerRed
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(58.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Row(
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
                    fontWeight = FontWeight.SemiBold
                )
                val subtitle = telemetry.lastError
                    ?: "Частота опроса: ${"%.1f".format(telemetry.pollingHz)} Гц"
                Text(
                    text = subtitle,
                    color = if (telemetry.lastError != null) ObdPalette.WarnOrange else ObdPalette.TextSecondary,
                    fontSize = 13.sp,
                    style = TextStyle(fontFeatureSettings = "tnum")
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
        modifier = Modifier.height(56.dp),
        shape = RoundedCornerShape(14.dp),
        colors = ButtonDefaults.filledTonalButtonColors(
            containerColor = ObdPalette.CardSurface,
            contentColor = ObdPalette.TextPrimary
        ),
        border = BorderStroke(1.dp, ObdPalette.CardBorder)
    ) {
        Text(text = label, fontSize = 16.sp, fontWeight = FontWeight.Medium)
    }
}

@Composable
private fun SpeedCard(speedKmh: Int?, modifier: Modifier = Modifier) {
    DashboardCard(modifier = modifier) {
        Text(
            text = "СКОРОСТЬ",
            color = ObdPalette.TextSecondary,
            fontSize = 15.sp,
            fontWeight = FontWeight.SemiBold,
            letterSpacing = 1.sp
        )
        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
            contentAlignment = Alignment.Center
        ) {
            Row(verticalAlignment = Alignment.Bottom) {
                Text(
                    text = speedKmh?.toString() ?: "—",
                    color = ObdPalette.TextPrimary,
                    fontSize = 96.sp,
                    fontWeight = FontWeight.Bold,
                    style = TextStyle(fontFeatureSettings = "tnum")
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "км/ч",
                    color = ObdPalette.TextSecondary,
                    fontSize = 22.sp,
                    modifier = Modifier.padding(bottom = 16.dp)
                )
            }
        }
    }
}

@Composable
private fun RpmCard(rpm: Int?, redline: Int, modifier: Modifier = Modifier) {
    val safeRpm = rpm ?: 0
    val isRedline = safeRpm >= redline
    val valueColor by animateColorAsState(
        targetValue = if (isRedline) ObdPalette.DangerRed else ObdPalette.TextPrimary,
        label = "rpmColor"
    )

    DashboardCard(
        modifier = modifier,
        borderColor = if (isRedline) ObdPalette.DangerRed else ObdPalette.CardBorder
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = "ОБОРОТЫ ДВИГАТЕЛЯ",
                color = ObdPalette.TextSecondary,
                fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold,
                letterSpacing = 1.sp
            )
            Text(
                text = "об/мин",
                color = ObdPalette.TextSecondary,
                fontSize = 15.sp
            )
        }

        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = rpm?.toString() ?: "—",
                color = valueColor,
                fontSize = 84.sp,
                fontWeight = FontWeight.Bold,
                style = TextStyle(fontFeatureSettings = "tnum")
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

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(22.dp),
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
                    .clip(RoundedCornerShape(4.dp))
                    .background(if (i < activeSegments) litColor else Color(0xFF1F2736))
            )
        }
    }
}

@Composable
private fun GearCard(gear: GearState, modifier: Modifier = Modifier) {
    val accentColor = when (gear) {
        GearState.R -> ObdPalette.WarnOrange
        GearState.P, GearState.N -> ObdPalette.TextSecondary
        GearState.Unknown -> ObdPalette.TextSecondary
        else -> ObdPalette.AccentCyan
    }

    DashboardCard(modifier = modifier) {
        Text(
            text = "ПЕРЕДАЧА",
            color = ObdPalette.TextSecondary,
            fontSize = 15.sp,
            fontWeight = FontWeight.SemiBold,
            letterSpacing = 1.sp
        )
        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = gear.label,
                color = accentColor,
                fontSize = 104.sp,
                fontWeight = FontWeight.ExtraBold
            )
        }
    }
}

@Composable
private fun TemperatureCard(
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

    val pulseTransition = rememberInfiniteTransition(label = "tempAlertPulse")
    val pulseAlpha by pulseTransition.animateFloat(
        initialValue = 0.35f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(550),
            repeatMode = RepeatMode.Reverse
        ),
        label = "pulseAlpha"
    )

    val animatedBorder = when {
        isDanger -> ObdPalette.DangerRed.copy(alpha = pulseAlpha)
        tempC != null && tempC >= warnMin -> ObdPalette.WarnOrange
        else -> ObdPalette.CardBorder
    }

    DashboardCard(
        modifier = modifier,
        borderColor = animatedBorder,
        borderWidthDp = if (isDanger) 3f else 1.5f
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = title,
                color = ObdPalette.TextSecondary,
                fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold,
                letterSpacing = 1.sp
            )
            Surface(
                color = stateColor.copy(alpha = 0.16f),
                shape = RoundedCornerShape(8.dp)
            ) {
                Text(
                    text = statusBadge,
                    color = stateColor,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                )
            }
        }

        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
            contentAlignment = Alignment.Center
        ) {
            Row(verticalAlignment = Alignment.Bottom) {
                Text(
                    text = tempC?.toString() ?: "—",
                    color = stateColor,
                    fontSize = 86.sp,
                    fontWeight = FontWeight.Bold,
                    style = TextStyle(fontFeatureSettings = "tnum")
                )
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                    text = "°C",
                    color = stateColor.copy(alpha = 0.8f),
                    fontSize = 32.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(bottom = 14.dp)
                )
            }
        }
    }
}

@Composable
private fun DashboardCard(
    modifier: Modifier = Modifier,
    borderColor: Color = ObdPalette.CardBorder,
    borderWidthDp: Float = 1.5f,
    content: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit
) {
    Surface(
        modifier = modifier,
        color = ObdPalette.CardSurface,
        shape = RoundedCornerShape(20.dp),
        border = BorderStroke(borderWidthDp.dp, borderColor)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 20.dp, vertical = 16.dp),
            content = content
        )
    }
}