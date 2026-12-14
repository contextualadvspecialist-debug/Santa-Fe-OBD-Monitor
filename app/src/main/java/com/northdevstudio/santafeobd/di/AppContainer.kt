package com.northdevstudio.santafeobd.di

import android.content.Context
import com.northdevstudio.santafeobd.data.obd.Elm327Client
import com.northdevstudio.santafeobd.data.obd.PollingController
import com.northdevstudio.santafeobd.data.obd.PollingRuntimeConfig
import com.northdevstudio.santafeobd.data.settings.SettingsRepository
import com.northdevstudio.santafeobd.data.transport.MockObdTransport
import com.northdevstudio.santafeobd.data.transport.ObdTransport
import com.northdevstudio.santafeobd.data.transport.UsbCh340Transport
import com.northdevstudio.santafeobd.domain.model.ConnectionState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn

class AppContainer(context: Context) {

    private val appContext = context.applicationContext
    private val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    val settingsRepository = SettingsRepository(appContext)

    val runtimeConfigFlow: StateFlow<PollingRuntimeConfig?> =
        settingsRepository.runtimeConfigFlow.stateIn(
            scope = appScope,
            started = SharingStarted.Eagerly,
            initialValue = null
        )

    private val usbTransport = UsbCh340Transport(appContext)
    private val mockTransport = MockObdTransport()

    private val activeTransportProvider: () -> ObdTransport = {
        val useMock = runtimeConfigFlow.value?.useMockMode ?: true
        if (useMock) mockTransport else usbTransport
    }

    val elmClient = Elm327Client(transportProvider = activeTransportProvider)

    val pollingController = PollingController(
        transportProvider = activeTransportProvider,
        elmClient = elmClient,
        configFlow = runtimeConfigFlow
    )

    fun onUsbDeviceAttached() {
        pollingController.start()
        if (runtimeConfigFlow.value?.useMockMode == false) {
            pollingController.reconnectNow()
        }
    }

    fun onAppResumed() {
        pollingController.start()
        val state = pollingController.telemetry.value.connectionState
        if (state is ConnectionState.Reconnecting ||
            state is ConnectionState.Disconnected ||
            state is ConnectionState.Error
        ) {
            pollingController.reconnectNow()
        }
    }
}
