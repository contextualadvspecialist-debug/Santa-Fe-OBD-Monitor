package com.northdevstudio.santafeobd.data.obd

import android.os.SystemClock
import com.northdevstudio.santafeobd.data.transport.ObdTransport
import com.northdevstudio.santafeobd.data.transport.UsbCh340Transport
import com.northdevstudio.santafeobd.domain.model.ConnectionState
import com.northdevstudio.santafeobd.domain.model.GearState
import com.northdevstudio.santafeobd.domain.model.TcuConfig
import com.northdevstudio.santafeobd.domain.model.TelemetryState
import com.northdevstudio.santafeobd.domain.parser.GearEstimator
import com.northdevstudio.santafeobd.domain.parser.HyundaiTcuParser
import com.northdevstudio.santafeobd.domain.parser.StandardPidParser
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

data class PollingRuntimeConfig(
    val useMockMode: Boolean = true,
    val baudRate: Int = 38400,
    val tcuConfig: TcuConfig = TcuConfig()
)

class PollingController(
    private val transportProvider: () -> ObdTransport,
    private val elmClient: Elm327Client,
    private val configFlow: StateFlow<PollingRuntimeConfig?>
) {
    companion object {
        private const val ENGINE_HEADER = "7E0"
        private const val SLOW_POLL_INTERVAL_MS = 2_500L
        private const val TCU_BACKOFF_INTERVAL_MS = 4_000L
        private const val RECONNECT_DELAY_MS = 2_500L
        private const val CYCLE_IDLE_DELAY_MS = 20L
        private const val MAX_CONSECUTIVE_ENGINE_ERRORS = 3
        private const val HZ_WINDOW_SIZE = 10
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val _telemetry = MutableStateFlow(TelemetryState())
    val telemetry: StateFlow<TelemetryState> = _telemetry.asStateFlow()

    private val isPaused = MutableStateFlow(false)
    private val reconnectTrigger = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    private val reconnectEpoch = MutableStateFlow(0)

    private var supervisorJob: Job? = null

    fun start() {
        if (supervisorJob?.isActive == true) return

        supervisorJob = scope.launch {
            val connectionSettingsFlow = configFlow
                .filterNotNull()
                .map { it.useMockMode to it.baudRate }
                .distinctUntilChanged()

            combine(connectionSettingsFlow, reconnectEpoch) { settings, _ -> settings }
                .collectLatest { (useMock, baudRate) ->
                    _telemetry.update {
                        it.copy(
                            isMockMode = useMock,
                            pollingHz = 0f,
                            lastError = null
                        )
                    }
                    runConnectionLoop(baudRate)
                }
        }
    }

    fun stop() {
        supervisorJob?.cancel()
        supervisorJob = null
        scope.launch {
            runCatching { transportProvider().disconnect() }
            elmClient.resetHeaderCache()
            _telemetry.update {
                it.copy(
                    connectionState = ConnectionState.Disconnected,
                    pollingHz = 0f
                )
            }
        }
    }

    fun pausePolling() {
        isPaused.value = true
    }

    fun resumePolling() {
        elmClient.resetHeaderCache()
        isPaused.value = false
    }

    fun reconnectNow() {
        reconnectTrigger.tryEmit(Unit)
        reconnectEpoch.update { it + 1 }
    }

    private suspend fun runConnectionLoop(baudRate: Int) {
        val transport = transportProvider()
        var permissionObserverJob: Job? = null

        while (scope.isActive) {
            try {
                _telemetry.update {
                    it.copy(
                        connectionState = ConnectionState.Connecting,
                        pollingHz = 0f,
                        lastError = null
                    )
                }

                permissionObserverJob?.cancel()
                if (transport is UsbCh340Transport) {
                    permissionObserverJob = scope.launch {
                        transport.isWaitingForPermission.collect { waiting ->
                            if (waiting) {
                                _telemetry.update {
                                    it.copy(connectionState = ConnectionState.WaitingForPermission)
                                }
                            }
                        }
                    }
                }

                val connectResult = transport.connect(baudRate)
                permissionObserverJob?.cancel()
                permissionObserverJob = null

                if (connectResult.isFailure) {
                    handleDisconnect(
                        transport,
                        connectResult.exceptionOrNull()?.message ?: "Не удалось подключиться к адаптеру"
                    )
                    waitBeforeReconnect()
                    continue
                }

                _telemetry.update { it.copy(connectionState = ConnectionState.Initializing) }

                val initResult = elmClient.initialize()
                if (initResult.isFailure) {
                    handleDisconnect(
                        transport,
                        initResult.exceptionOrNull()?.message ?: "ELM327 не ответил на инициализацию"
                    )
                    waitBeforeReconnect()
                    continue
                }

                _telemetry.update {
                    it.copy(
                        connectionState = ConnectionState.Connected,
                        lastError = null
                    )
                }

                runPollingSession(transport)

                handleDisconnect(transport, "Связь с адаптером прервана")
                waitBeforeReconnect()
            } catch (e: CancellationException) {
                permissionObserverJob?.cancel()
                withContext(NonCancellable) {
                    runCatching { transport.disconnect() }
                }
                elmClient.resetHeaderCache()
                throw e
            } catch (e: Exception) {
                permissionObserverJob?.cancel()
                handleDisconnect(transport, e.message ?: "Неизвестная ошибка обмена")
                waitBeforeReconnect()
            }
        }
    }

    private suspend fun runPollingSession(transport: ObdTransport) {
        var consecutiveEngineErrors = 0
        var consecutiveTcuErrors = 0
        var lastSlowPollAt = 0L
        var lastAtfUpdateAt = 0L
        var lastTcuAttemptAt = 0L
        val cycleTimestamps = ArrayDeque<Long>(HZ_WINDOW_SIZE + 1)

        while (scope.isActive && transport.isConnected.value) {
            if (isPaused.value) {
                _telemetry.update { it.copy(pollingHz = 0f) }
                cycleTimestamps.clear()
                isPaused.first { !it }
                if (!transport.isConnected.value) break
            }

            val now = SystemClock.elapsedRealtime()
            val tcuConfig = configFlow.value?.tcuConfig ?: TcuConfig()
            var engineSucceededThisCycle = false

            // 1. Engine (7E0): Fast loop RPM + Speed
            val rpmResult = elmClient.queryPid("010C", header = ENGINE_HEADER)
            val rpm = rpmResult.getOrNull()?.let { StandardPidParser.parseRpm(it) }
            if (rpm != null) engineSucceededThisCycle = true

            val speedResult = elmClient.queryPid("010D", header = ENGINE_HEADER)
            val speed = speedResult.getOrNull()?.let { StandardPidParser.parseSpeedKmh(it) }
            if (speed != null) engineSucceededThisCycle = true

            // 2. Engine (7E0): Slow loop Coolant (every 2.5s without extra header switch)
            var coolant: Int? = null
            val shouldPollSlow = (now - lastSlowPollAt >= SLOW_POLL_INTERVAL_MS) ||
                (_telemetry.value.coolantTempC == null)

            if (shouldPollSlow) {
                val coolantResult = elmClient.queryPid("0105", header = ENGINE_HEADER)
                coolant = coolantResult.getOrNull()?.let { StandardPidParser.parseCoolantTempC(it) }
                if (coolant != null) {
                    engineSucceededThisCycle = true
                    lastSlowPollAt = now
                }
            }

            if (engineSucceededThisCycle) {
                consecutiveEngineErrors = 0
            } else {
                consecutiveEngineErrors++
                if (consecutiveEngineErrors >= MAX_CONSECUTIVE_ENGINE_ERRORS) {
                    _telemetry.update {
                        it.copy(lastError = "Нет ответа от ЭБУ двигателя (7E0)")
                    }
                    break
                }
            }

            // 3. TCU (7E1): Gear every cycle + ATF temperature (isolated from engine session drop)
            var parsedAtf: Int? = null
            var parsedGear: GearState = GearState.Unknown

            val tcuInBackoff = consecutiveTcuErrors >= 3 &&
                (now - lastTcuAttemptAt < TCU_BACKOFF_INTERVAL_MS)

            if (!tcuInBackoff && tcuConfig.pid.isNotBlank()) {
                lastTcuAttemptAt = now
                val tcuResult = elmClient.queryPid(
                    command = tcuConfig.pid,
                    header = tcuConfig.header,
                    timeoutMs = 1200L
                )
                val tcuData = tcuResult.getOrNull()?.let { HyundaiTcuParser.parse(it, tcuConfig) }
                if (tcuData != null) {
                    consecutiveTcuErrors = 0
                    parsedGear = tcuData.gear
                    if ((now - lastAtfUpdateAt >= SLOW_POLL_INTERVAL_MS) ||
                        (_telemetry.value.atfTempC == null)
                    ) {
                        parsedAtf = tcuData.atfTempC
                        if (parsedAtf != null) lastAtfUpdateAt = now
                    }
                } else {
                    consecutiveTcuErrors++
                }
            }

            val effectiveRpm = rpm ?: _telemetry.value.rpm
            val effectiveSpeed = speed ?: _telemetry.value.speedKmh
            val resolvedGear = when {
                parsedGear != GearState.Unknown -> parsedGear
                tcuConfig.useGearFallback -> GearEstimator.estimate(effectiveRpm, effectiveSpeed)
                else -> _telemetry.value.gear
            }

            // 4. Sliding window frequency (Hz)
            val finishTime = SystemClock.elapsedRealtime()
            cycleTimestamps.addLast(finishTime)
            while (cycleTimestamps.size > HZ_WINDOW_SIZE) {
                cycleTimestamps.removeFirst()
            }
            val hz = if (cycleTimestamps.size >= 2) {
                val elapsedMs = (cycleTimestamps.last() - cycleTimestamps.first()).coerceAtLeast(1L)
                ((cycleTimestamps.size - 1) * 1000f) / elapsedMs.toFloat()
            } else {
                0f
            }

            _telemetry.update { prev ->
                prev.copy(
                    connectionState = ConnectionState.Connected,
                    rpm = rpm ?: prev.rpm,
                    speedKmh = speed ?: prev.speedKmh,
                    coolantTempC = coolant ?: prev.coolantTempC,
                    atfTempC = parsedAtf ?: prev.atfTempC,
                    gear = resolvedGear,
                    pollingHz = hz,
                    lastError = if (engineSucceededThisCycle) null else prev.lastError
                )
            }

            delay(CYCLE_IDLE_DELAY_MS)
        }
    }

    private suspend fun handleDisconnect(transport: ObdTransport, reason: String) {
        runCatching { transport.disconnect() }
        elmClient.resetHeaderCache()
        _telemetry.update {
            it.copy(
                connectionState = ConnectionState.Reconnecting,
                pollingHz = 0f,
                lastError = reason
            )
        }
    }

    private suspend fun waitBeforeReconnect() {
        withTimeoutOrNull(RECONNECT_DELAY_MS) {
            reconnectTrigger.first()
        }
    }
}
