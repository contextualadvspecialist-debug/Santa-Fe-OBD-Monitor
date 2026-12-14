package com.northdevstudio.santafeobd.ui.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.northdevstudio.santafeobd.data.settings.AppSettings
import com.northdevstudio.santafeobd.data.settings.SettingsRepository
import com.northdevstudio.santafeobd.domain.model.AlertThresholds
import com.northdevstudio.santafeobd.domain.model.TcuConfig
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

class SettingsViewModel(
    private val settingsRepository: SettingsRepository
) : ViewModel() {

    val settings: StateFlow<AppSettings> = settingsRepository.appSettingsFlow.stateIn(
        scope = viewModelScope,
        started = SharingStarted.WhileSubscribed(5_000L),
        initialValue = AppSettings()
    )

    private val _statusMessage = MutableStateFlow<String?>(null)
    val statusMessage: StateFlow<String?> = _statusMessage.asStateFlow()

    fun setUseMockMode(enabled: Boolean) {
        viewModelScope.launch {
            settingsRepository.setUseMockMode(enabled)
            _statusMessage.value = if (enabled) {
                "Включён режим эмулятора"
            } else {
                "Выбран проводной адаптер USB CH340"
            }
        }
    }

    fun setBaudRate(baudRate: Int) {
        viewModelScope.launch {
            settingsRepository.setBaudRate(baudRate)
            _statusMessage.value = "Скорость порта: $baudRate бод"
        }
    }

    fun saveThresholds(
        coolantWarn: Int?,
        coolantDanger: Int?,
        atfWarn: Int?,
        atfDanger: Int?
    ) {
        if (coolantWarn == null || coolantDanger == null || atfWarn == null || atfDanger == null) {
            _statusMessage.value = "Проверьте числовые значения порогов"
            return
        }
        viewModelScope.launch {
            val current = settings.value.thresholds
            settingsRepository.updateThresholds(
                current.copy(
                    coolantWarnMin = coolantWarn,
                    coolantDangerMin = coolantDanger.coerceAtLeast(coolantWarn + 1),
                    atfWarnMin = atfWarn,
                    atfDangerMin = atfDanger.coerceAtLeast(atfWarn + 1)
                )
            )
            _statusMessage.value = "Пороги предупреждений сохранены"
        }
    }

    fun saveTcuConfig(
        header: String,
        pid: String,
        atfByteIndex: Int?,
        atfOffset: Int?,
        gearByteIndex: Int?,
        useGearFallback: Boolean
    ) {
        val headerClean = header.trim().uppercase()
        val pidClean = pid.trim().uppercase()
        if (headerClean.length != 3 || pidClean.length < 4 ||
            atfByteIndex == null || atfOffset == null || gearByteIndex == null
        ) {
            _statusMessage.value = "Проверьте формат заголовка (3 HEX), PID и индексов байтов"
            return
        }
        viewModelScope.launch {
            settingsRepository.updateTcuConfig(
                TcuConfig(
                    header = headerClean,
                    pid = pidClean,
                    atfByteIndex = atfByteIndex,
                    atfOffset = atfOffset,
                    gearByteIndex = gearByteIndex,
                    useGearFallback = useGearFallback
                )
            )
            _statusMessage.value = "Конфиг АКПП ($headerClean / $pidClean) применён"
        }
    }

    fun resetToDefaults() {
        viewModelScope.launch {
            settingsRepository.resetToDefaults()
            _statusMessage.value = "Настройки сброшены по умолчанию"
        }
    }

    class Factory(
        private val settingsRepository: SettingsRepository
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return SettingsViewModel(settingsRepository) as T
        }
    }
}
