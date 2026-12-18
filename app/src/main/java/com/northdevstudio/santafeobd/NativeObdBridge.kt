package com.northdevstudio.santafeobd

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.webkit.JavascriptInterface
import androidx.core.content.FileProvider
import java.io.File
import java.util.Base64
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
    private val onResult: (requestId: String, ok: Boolean, payload: String) -> Unit,
    private val appContext: Context?,
) {
    constructor(
        transport: UsbBridgeTransport,
        onResult: (requestId: String, ok: Boolean, payload: String) -> Unit,
    ) : this(transport, onResult, null)
    /** Optional hook for web-reported engine state (set by ObdSession). */
    @Volatile
    var onEngineState: (active: Boolean) -> Unit = { _ -> Unit }

    /** Optional hook fired once the web dashboard completes its first painted frame. */
    @Volatile
    var onAppReady: () -> Unit = {}

    /** Optional hook syncing the user's selected accent theme for the native splash screen. */
    @Volatile
    var onAccentThemeChanged: (themeId: String) -> Unit = { _ -> Unit }

    /** Optional hook persisting an engine-hours JSON backup in SharedPreferences. */
    @Volatile
    var onSaveHoursBackup: (json: String) -> Boolean = { _ -> false }

    /** Optional hook reading the engine-hours JSON backup from SharedPreferences. */
    @Volatile
    var onLoadHoursBackup: () -> String = { "" }

    /** Optional hook opening the system document picker; owned by MainActivity. */
    @Volatile
    var onSaveTripFile: ((fileName: String, mimeType: String, bytes: ByteArray) -> Boolean)? = null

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
    fun transact(requestId: String, text: String, prompt: String, timeoutMs: Int) {
        val job = scope.launch(start = CoroutineStart.LAZY) {
            runBridgeCall(requestId) {
                ObdReadOnlyPolicy.assertAllowed(text)
                val promptChar = prompt.firstOrNull() ?: '>'
                val readTimeoutMs = timeoutMs.toLong().coerceAtLeast(1L)
                ioMutex.withLock {
                    transport.write(text.toByteArray(Charsets.US_ASCII))
                    transport.readUntilPrompt(
                        prompt = promptChar,
                        timeoutMs = readTimeoutMs,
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

    /** Signals that React mounted and painted the initial dashboard frame; not an OBD command. */
    @JavascriptInterface
    fun notifyAppReady() {
        onAppReady()
    }

    /** Persists the active UI accent theme for native preload dot tinting; not an OBD command. */
    @JavascriptInterface
    fun setAccentTheme(themeId: String) {
        onAccentThemeChanged(themeId)
    }

    /** Persists a backup copy of engine hours in SharedPreferences; not an OBD command. */
    @JavascriptInterface
    fun saveHoursBackup(json: String): Boolean {
        if (json.isBlank() || json.length > MAX_HOURS_BACKUP_CHARS) {
            return false
        }
        return runCatching { onSaveHoursBackup(json) }.getOrDefault(false)
    }

    /** Loads the engine-hours backup JSON from SharedPreferences (empty string if absent); not an OBD command. */
    @JavascriptInterface
    fun loadHoursBackup(): String {
        return runCatching { onLoadHoursBackup() }.getOrDefault("")
    }

    /** Whether Android allows drawing overlays over other apps; not an OBD command. */
    @JavascriptInterface
    fun hasOverlayPermission(): Boolean {
        val context = appContext ?: return false
        return FloatingPillService.hasOverlayPermission(context)
    }

    /** Opens the Android overlay-permission screen for this app; not an OBD command. */
    @JavascriptInterface
    fun requestOverlayPermission() {
        val context = appContext ?: return
        FloatingPillService.openOverlayPermissionSettings(context)
    }

    /** Applies floating engine-hours pill settings pushed by the web layer; not an OBD command. */
    @JavascriptInterface
    fun updateFloatingPill(payloadJson: String) {
        val context = appContext ?: return
        FloatingPillService.updateFromWeb(context, payloadJson)
    }

    /** Plays the soft OEM-style alert chime ("warn", "crit" or "ready"); not an OBD command. */
    @JavascriptInterface
    fun playAlertChime(severity: String) {
        val context = appContext ?: return
        OemChimePlayer.play(context, severity)
    }

    /** Writes a trip log to the app cache and opens the Android share sheet; not an OBD command. */
    @JavascriptInterface
    fun shareTripFile(fileName: String, mimeType: String, base64: String): Boolean {
        val context = appContext ?: return false
        if (base64.isEmpty() || base64.length > MAX_SHARE_BASE64_CHARS) return false
        return runCatching {
            val safeName = sanitizeShareFileName(fileName)
            val safeMime = sanitizeMimeType(mimeType)
            val dir = File(context.cacheDir, SHARE_DIR_NAME).apply { mkdirs() }
            dir.listFiles()?.forEach { it.delete() }
            val file = File(dir, safeName)
            file.writeBytes(Base64.getDecoder().decode(base64))
            val uri = FileProvider.getUriForFile(
                context,
                "${context.packageName}.fileprovider",
                file,
            )
            val send = Intent(Intent.ACTION_SEND).apply {
                type = safeMime
                putExtra(Intent.EXTRA_STREAM, uri)
                putExtra(Intent.EXTRA_SUBJECT, safeName)
                clipData = ClipData.newRawUri(safeName, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val chooser = Intent.createChooser(send, "Поделиться логом поездки").apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            context.startActivity(chooser)
            true
        }.getOrDefault(false)
    }

    /** Opens the system document picker to save a trip log to a user-chosen location; not an OBD command. */
    @JavascriptInterface
    fun saveTripFile(fileName: String, mimeType: String, base64: String): Boolean {
        if (base64.isEmpty() || base64.length > MAX_SHARE_BASE64_CHARS) return false
        val saver = onSaveTripFile ?: return false
        return runCatching {
            val bytes = Base64.getDecoder().decode(base64)
            if (bytes.isEmpty()) return@runCatching false
            saver(
                sanitizeShareFileName(fileName),
                sanitizeMimeType(mimeType),
                bytes,
            )
        }.getOrDefault(false)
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

    companion object {
        private const val MAX_HOURS_BACKUP_CHARS = 65_536
        private const val MAX_SHARE_BASE64_CHARS = 40_000_000
        private const val SHARE_DIR_NAME = "trip-share"

        internal fun sanitizeMimeType(raw: String): String {
            val mime = raw.trim()
            return if (mime.contains('/') && mime.length <= 128) mime else "application/octet-stream"
        }

        internal fun sanitizeShareFileName(raw: String): String {
            val cleaned = raw.trim()
                .substringAfterLast('/')
                .substringAfterLast('\\')
                .map { ch ->
                    if (
                        ch in 'A'..'Z' || ch in 'a'..'z' || ch in '0'..'9' ||
                        ch == '.' || ch == '_' || ch == '-'
                    ) {
                        ch
                    } else {
                        '_'
                    }
                }
                .joinToString("")
                .trimStart('.')
                .take(80)
            return cleaned.ifEmpty { "santafe-trip.csv" }
        }
    }
}
