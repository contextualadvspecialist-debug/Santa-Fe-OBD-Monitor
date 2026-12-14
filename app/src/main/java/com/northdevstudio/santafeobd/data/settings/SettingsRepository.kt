package com.northdevstudio.santafeobd.data.settings

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.northdevstudio.santafeobd.data.obd.PollingRuntimeConfig
import com.northdevstudio.santafeobd.domain.model.AlertThresholds
import com.northdevstudio.santafeobd.domain.model.TcuConfig
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.map
import java.io.IOException
import java.util.Locale

private val Context.obdDataStore: DataStore<Preferences> by preferencesDataStore(
    name = "santafe_obd_settings"
)

data class AppSettings(
    val useMockMode: Boolean = true,
    val baudRate: Int = 38400,
    val tcuConfig: TcuConfig = TcuConfig(),
    val thresholds: AlertThresholds = AlertThresholds()
)

class SettingsRepository(private val context: Context) {

    private object Keys {
        val USE_MOCK_MODE = booleanPreferencesKey("use_mock_mode")
        val BAUD_RATE = intPreferencesKey("baud_rate")

        val TCU_HEADER = stringPreferencesKey("tcu_header")
        val TCU_PID = stringPreferencesKey("tcu_pid")
        val TCU_ATF_BYTE_INDEX = intPreferencesKey("tcu_atf_byte_index")
        val TCU_ATF_OFFSET = intPreferencesKey("tcu_atf_offset")
        val TCU_GEAR_BYTE_INDEX = intPreferencesKey("tcu_gear_byte_index")
        val TCU_USE_FALLBACK = booleanPreferencesKey("tcu_use_fallback")

        val COOLANT_WARN = intPreferencesKey("coolant_warn")
        val COOLANT_DANGER = intPreferencesKey("coolant_danger")
        val ATF_WARN = intPreferencesKey("atf_warn")
        val ATF_DANGER = intPreferencesKey("atf_danger")
    }

    val appSettingsFlow: Flow<AppSettings> = context.obdDataStore.data
        .catch { e ->
            if (e is IOException) emit(emptyPreferences()) else throw e
        }
        .map { prefs ->
            val defaults = AppSettings()
            AppSettings(
                useMockMode = prefs[Keys.USE_MOCK_MODE] ?: defaults.useMockMode,
                baudRate = prefs[Keys.BAUD_RATE] ?: defaults.baudRate,
                tcuConfig = TcuConfig(
                    header = prefs[Keys.TCU_HEADER] ?: defaults.tcuConfig.header,
                    pid = prefs[Keys.TCU_PID] ?: defaults.tcuConfig.pid,
                    atfByteIndex = prefs[Keys.TCU_ATF_BYTE_INDEX] ?: defaults.tcuConfig.atfByteIndex,
                    atfOffset = prefs[Keys.TCU_ATF_OFFSET] ?: defaults.tcuConfig.atfOffset,
                    gearByteIndex = prefs[Keys.TCU_GEAR_BYTE_INDEX] ?: defaults.tcuConfig.gearByteIndex,
                    useGearFallback = prefs[Keys.TCU_USE_FALLBACK] ?: defaults.tcuConfig.useGearFallback
                ),
                thresholds = AlertThresholds(
                    coolantWarnMin = prefs[Keys.COOLANT_WARN] ?: defaults.thresholds.coolantWarnMin,
                    coolantDangerMin = prefs[Keys.COOLANT_DANGER] ?: defaults.thresholds.coolantDangerMin,
                    atfWarnMin = prefs[Keys.ATF_WARN] ?: defaults.thresholds.atfWarnMin,
                    atfDangerMin = prefs[Keys.ATF_DANGER] ?: defaults.thresholds.atfDangerMin
                )
            )
        }

    val runtimeConfigFlow: Flow<PollingRuntimeConfig> = appSettingsFlow.map { settings ->
        PollingRuntimeConfig(
            useMockMode = settings.useMockMode,
            baudRate = settings.baudRate,
            tcuConfig = settings.tcuConfig
        )
    }

    suspend fun setUseMockMode(enabled: Boolean) {
        context.obdDataStore.edit { it[Keys.USE_MOCK_MODE] = enabled }
    }

    suspend fun setBaudRate(baudRate: Int) {
        context.obdDataStore.edit { it[Keys.BAUD_RATE] = baudRate }
    }

    suspend fun updateTcuConfig(config: TcuConfig) {
        context.obdDataStore.edit { prefs ->
            prefs[Keys.TCU_HEADER] = config.header.trim().uppercase(Locale.US)
            prefs[Keys.TCU_PID] = config.pid.trim().uppercase(Locale.US)
            prefs[Keys.TCU_ATF_BYTE_INDEX] = config.atfByteIndex.coerceIn(0, 64)
            prefs[Keys.TCU_ATF_OFFSET] = config.atfOffset
            prefs[Keys.TCU_GEAR_BYTE_INDEX] = config.gearByteIndex.coerceIn(0, 64)
            prefs[Keys.TCU_USE_FALLBACK] = config.useGearFallback
        }
    }

    suspend fun updateThresholds(thresholds: AlertThresholds) {
        context.obdDataStore.edit { prefs ->
            prefs[Keys.COOLANT_WARN] = thresholds.coolantWarnMin
            prefs[Keys.COOLANT_DANGER] = thresholds.coolantDangerMin
            prefs[Keys.ATF_WARN] = thresholds.atfWarnMin
            prefs[Keys.ATF_DANGER] = thresholds.atfDangerMin
        }
    }

    suspend fun resetToDefaults() {
        context.obdDataStore.edit { it.clear() }
    }
}
