package com.northdevstudio.santafeobd.ui.dashboard

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.HorizontalDivider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.viewmodel.compose.viewModel
import com.northdevstudio.santafeobd.di.AppContainer
import com.northdevstudio.santafeobd.ui.dashboard.components.DashboardTopBar
import com.northdevstudio.santafeobd.ui.dashboard.components.GearBadge
import com.northdevstudio.santafeobd.ui.dashboard.components.RpmBarCard
import com.northdevstudio.santafeobd.ui.dashboard.components.SpeedCard
import com.northdevstudio.santafeobd.ui.dashboard.components.TempCard
import com.northdevstudio.santafeobd.ui.theme.ObdPalette
import com.northdevstudio.santafeobd.ui.theme.ObdSpacing

@Composable
fun DashboardScreen(
    appContainer: AppContainer,
    onOpenTerminal: () -> Unit,
    onOpenSettings: () -> Unit,
    viewModel: DashboardViewModel = viewModel(
        factory = DashboardViewModel.Factory(
            pollingController = appContainer.pollingController,
            settingsRepository = appContainer.settingsRepository
        )
    )
) {
    val state by viewModel.uiState.collectAsState()
    val telemetry = state.telemetry
    val thresholds = state.thresholds

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(ObdPalette.Background)
            .safeDrawingPadding()
            .padding(ObdSpacing.Page),
        verticalArrangement = Arrangement.spacedBy(ObdSpacing.Gutter)
    ) {
        DashboardTopBar(
            telemetry = telemetry,
            onReconnect = { viewModel.reconnect() },
            onOpenTerminal = onOpenTerminal,
            onOpenSettings = onOpenSettings
        )

        HorizontalDivider(thickness = ObdSpacing.Hairline, color = ObdPalette.CardBorder)

        // Top row: Speed + RPM + Gear
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1.22f),
            horizontalArrangement = Arrangement.spacedBy(ObdSpacing.Gutter)
        ) {
            SpeedCard(
                speedKmh = telemetry.speedKmh,
                modifier = Modifier
                    .weight(1.1f)
                    .fillMaxHeight()
            )
            RpmBarCard(
                rpm = telemetry.rpm,
                redline = thresholds.rpmRedline,
                modifier = Modifier
                    .weight(1.5f)
                    .fillMaxHeight()
            )
            GearBadge(
                gear = telemetry.gear,
                modifier = Modifier
                    .weight(0.85f)
                    .fillMaxHeight()
            )
        }

        // Bottom row: Coolant Temperature + ATF Temperature
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
            horizontalArrangement = Arrangement.spacedBy(ObdSpacing.Gutter)
        ) {
            TempCard(
                title = "ОЖ",
                tempC = telemetry.coolantTempC,
                coldMax = thresholds.coolantColdMax,
                warnMin = thresholds.coolantWarnMin,
                dangerMin = thresholds.coolantDangerMin,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
            )
            TempCard(
                title = "АКПП · ATF",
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
