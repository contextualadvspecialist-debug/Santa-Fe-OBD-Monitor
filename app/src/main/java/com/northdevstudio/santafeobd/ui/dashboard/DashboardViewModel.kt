package com.northdevstudio.santafeobd.ui.dashboard

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.northdevstudio.santafeobd.data.obd.PollingController
import com.northdevstudio.santafeobd.data.settings.AppSettings
import com.northdevstudio.santafeobd.data.settings.SettingsRepository
import com.northdevstudio.santafeobd.domain.model.AlertThresholds
import com.northdevstudio.santafeobd.domain.model.TelemetryState
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn

data class DashboardUiState(
    val telemetry: TelemetryState = TelemetryState(),
    val thresholds: AlertThresholds = AlertThresholds()
)

class DashboardViewModel(
    private val pollingController: PollingController,
    settingsRepository: SettingsRepository
) : ViewModel() {

    val uiState: StateFlow<DashboardUiState> = combine(
        pollingController.telemetry,
        settingsRepository.appSettingsFlow
    ) { telemetry, settings ->
        DashboardUiState(
            telemetry = telemetry,
            thresholds = settings.thresholds
        )
    }.stateIn(
        scope = viewModelScope,
        started = SharingStarted.WhileSubscribed(5_000L),
        initialValue = DashboardUiState(
            telemetry = pollingController.telemetry.value,
            thresholds = AppSettings().thresholds
        )
    )

    fun reconnect() {
        pollingController.reconnectNow()
    }

    class Factory(
        private val pollingController: PollingController,
        private val settingsRepository: SettingsRepository
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return DashboardViewModel(pollingController, settingsRepository) as T
        }
    }
}
