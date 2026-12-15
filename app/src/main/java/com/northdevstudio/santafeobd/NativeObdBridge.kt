package com.northdevstudio.santafeobd

import android.webkit.JavascriptInterface
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

interface UsbBridgeTransport {
    suspend fun connect(baudRate: Int): Result<Unit>
    suspend fun disconnect()
    suspend fun write(data: ByteArray)
    suspend fun readUntilPrompt(prompt: Char, timeoutMs: Long): String
    fun hasDeviceAttached(): Boolean
    fun release()
}

class NativeObdBridge(
    private val transport: UsbBridgeTransport,
    private val onResult: (requestId: String, ok: Boolean, payload: String) -> Unit
) {
    /** Optional hook for web-reported engine state (set by ObdSession). */
    @Volatile
    var onEngineState: (active: Boolean) -> Unit = { _ -> Unit }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val ioMutex = Mutex()
    private val stateLock = Any()

    private var activeConnect: Job? = null
    private var activeRead: Job? = null

    @JavascriptInterface
    fun connect(requestId: String, baudRate: Int) {
        val job = scope.launch(start = CoroutineStart.LAZY) {
            runBridgeCall(requestId) {
                val result = ioMutex.withLock {
                    transport.connect(baudRate)
                }
                result.exceptionOrNull()?.let { throw it }
                ""
            }
        }
        job.invokeOnCompletion { cause ->
            synchronized(stateLock) {
                if (activeConnect === job) {
                    activeConnect = null
                }
            }
            if (cause is CancellationException && scope.isActive) {
                onResult(requestId, false, "Подключение к USB-адаптеру отменено")
            }
        }
        synchronized(stateLock) {
            activeConnect?.cancel()
            activeConnect = job
        }
        job.start()
    }

    @JavascriptInterface
    fun disconnect(requestId: String) {
        synchronized(stateLock) {
            activeConnect?.cancel()
            activeConnect = null
            activeRead?.cancel()
            activeRead = null
        }
        scope.launch {
            runBridgeCall(requestId) {
                ioMutex.withLock {
                    transport.disconnect()
                }
                ""
            }
        }
    }

    @JavascriptInterface
    fun write(requestId: String, text: String) {
        scope.launch {
            runBridgeCall(requestId) {
                ObdReadOnlyPolicy.assertAllowed(text)
                ioMutex.withLock {
                    transport.write(text.toByteArray(Charsets.US_ASCII))
                }
                ""
            }
        }
    }

    @JavascriptInterface
    fun readUntilPrompt(requestId: String, prompt: String, timeoutMs: Int) {
        val job = scope.launch(start = CoroutineStart.LAZY) {
            runBridgeCall(requestId) {
                ioMutex.withLock {
                    transport.readUntilPrompt(
                        prompt = prompt.firstOrNull() ?: '>',
                        timeoutMs = timeoutMs.toLong().coerceAtLeast(1L)
                    )
                }
            }
        }
        job.invokeOnCompletion { cause ->
            synchronized(stateLock) {
                if (activeRead === job) {
                    activeRead = null
                }
            }
            if (cause is CancellationException && scope.isActive) {
                onResult(requestId, false, "Чтение ответа ELM327 отменено")
            }
        }
        synchronized(stateLock) {
            activeRead?.cancel()
            activeRead = job
        }
        job.start()
    }

    @JavascriptInterface
    fun hasAdapter(): Boolean = transport.hasDeviceAttached()

    /** Telemetry-derived engine state from the web layer; not an OBD command. */
    @JavascriptInterface
    fun setEngineActive(active: Boolean) {
        onEngineState(active)
    }

    fun dispose() {
        synchronized(stateLock) {
            activeConnect?.cancel()
            activeConnect = null
            activeRead?.cancel()
            activeRead = null
        }
        scope.cancel()
        runCatching { transport.release() }
    }

    private suspend fun runBridgeCall(
        requestId: String,
        block: suspend () -> String
    ) {
        try {
            val payload = block()
            onResult(requestId, true, payload)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            onResult(requestId, false, e.message ?: e.javaClass.simpleName)
        }
    }
}
