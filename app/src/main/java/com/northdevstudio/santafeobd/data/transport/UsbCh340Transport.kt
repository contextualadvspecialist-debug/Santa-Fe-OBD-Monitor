package com.northdevstudio.santafeobd.data.transport

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.SystemClock
import androidx.core.content.ContextCompat
import com.northdevstudio.santafeobd.UsbBridgeTransport
import com.hoho.android.usbserial.driver.Ch34xSerialDriver
import com.hoho.android.usbserial.driver.ProbeTable
import com.hoho.android.usbserial.driver.UsbSerialDriver
import com.hoho.android.usbserial.driver.UsbSerialPort
import com.hoho.android.usbserial.driver.UsbSerialProber
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.io.IOException

class UsbCh340Transport(
    private val context: Context,
    private val allowPermissionPrompt: () -> Boolean = { true },
    private val onPermissionPromptSuppressed: () -> Unit = {},
) : ObdTransport, UsbBridgeTransport {

    companion object {
        private const val ACTION_USB_PERMISSION =
            "com.northdevstudio.santafeobd.USB_PERMISSION"
        private const val WCH_VENDOR_ID = 0x1A86
        private const val CH340_PID = 0x7523
        private const val CH341_PID = 0x5523
        private const val CH340K_PID = 0x7522

        private const val WRITE_TIMEOUT_MS = 500
        private const val READ_CHUNK_TIMEOUT_MS = 100
        private const val PERMISSION_TIMEOUT_MS = 15_000L
        private const val PERMISSION_DENIED_BACKOFF_MS = 45_000L
    }

    private val usbManager: UsbManager =
        context.getSystemService(Context.USB_SERVICE) as UsbManager

    private val _isConnected = MutableStateFlow(false)
    override val isConnected: StateFlow<Boolean> = _isConnected.asStateFlow()

    private val _isWaitingForPermission = MutableStateFlow(false)
    val isWaitingForPermission: StateFlow<Boolean> = _isWaitingForPermission.asStateFlow()

    @Volatile
    private var serialPort: UsbSerialPort? = null

    @Volatile
    private var activeDeviceId: Int? = null

    @Volatile
    private var permissionDeniedBackoffUntilElapsed = 0L

    private val portLock = Any()

    private var detachReceiverRegistered = false

    private val detachReceiver = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context?, intent: Intent?) {
            if (intent?.action != UsbManager.ACTION_USB_DEVICE_DETACHED) return
            val detachedDevice = intent.getUsbDeviceExtra()
            if (detachedDevice == null || detachedDevice.deviceId == activeDeviceId) {
                closePortSafely()
            }
        }
    }

    override suspend fun connect(baudRate: Int): Result<Unit> = withContext(Dispatchers.IO) {
        disconnect()

        val driver = findCh340Driver()
            ?: return@withContext Result.failure(
                IOException("USB-адаптер CH340 не найден. Проверьте подключение OTG.")
            )

        val device = driver.device
        if (!usbManager.hasPermission(device)) {
            if (!allowPermissionPrompt()) {
                onPermissionPromptSuppressed()
                return@withContext Result.failure(
                    SecurityException("Нет разрешения Android на доступ к USB-адаптеру.")
                )
            }
            if (SystemClock.elapsedRealtime() < permissionDeniedBackoffUntilElapsed) {
                return@withContext Result.failure(
                    SecurityException("Ожидание повторного запроса доступа к USB-адаптеру.")
                )
            }
            _isWaitingForPermission.value = true
            val granted = try {
                requestUsbPermission(device)
            } finally {
                _isWaitingForPermission.value = false
            }
            if (!granted) {
                permissionDeniedBackoffUntilElapsed =
                    SystemClock.elapsedRealtime() + PERMISSION_DENIED_BACKOFF_MS
                return@withContext Result.failure(
                    SecurityException("Нет разрешения Android на доступ к USB-адаптеру.")
                )
            }
            permissionDeniedBackoffUntilElapsed = 0L
        }

        val connection = usbManager.openDevice(device)
            ?: return@withContext Result.failure(
                IOException("Не удалось открыть USB-соединение с устройством.")
            )

        val port = driver.ports.firstOrNull()
            ?: run {
                connection.close()
                return@withContext Result.failure(IOException("У USB-драйвера нет доступных портов."))
            }

        return@withContext try {
            port.open(connection)
            port.setParameters(
                baudRate,
                UsbSerialPort.DATABITS_8,
                UsbSerialPort.STOPBITS_1,
                UsbSerialPort.PARITY_NONE
            )
            // Keep DTR/RTS asserted for CH340T transceiver stability
            runCatching {
                port.dtr = true
                port.rts = true
            }
            runCatching {
                port.purgeHwBuffers(true, true)
            }

            val adopted = synchronized(portLock) {
                if (isActive) {
                    serialPort = port
                    activeDeviceId = device.deviceId
                    true
                } else {
                    false
                }
            }
            if (!adopted) {
                runCatching { port.close() }
                runCatching { connection.close() }
                return@withContext Result.failure(
                    IOException("Подключение к USB-адаптеру отменено")
                )
            }
            registerDetachReceiver()
            _isConnected.value = true
            Result.success(Unit)
        } catch (e: Exception) {
            runCatching { port.close() }
            runCatching { connection.close() }
            closePortSafely()
            Result.failure(IOException("Ошибка инициализации порта CH340: ${e.message}", e))
        }
    }

    override suspend fun disconnect() = withContext(Dispatchers.IO) {
        _isWaitingForPermission.value = false
        unregisterDetachReceiver()
        closePortSafely()
    }

    override suspend fun write(data: ByteArray) = withContext(Dispatchers.IO) {
        val port = serialPort ?: throw IOException("USB-порт не открыт")
        try {
            drainRxBuffer(port)
            port.write(data, WRITE_TIMEOUT_MS)
        } catch (e: IOException) {
            closePortSafely()
            throw e
        }
    }

    override suspend fun readUntilPrompt(
        prompt: Char,
        timeoutMs: Long
    ): String = withContext(Dispatchers.IO) {
        val port = serialPort ?: throw IOException("USB-порт не открыт")
        val deadline = SystemClock.elapsedRealtime() + timeoutMs
        val buffer = ByteArray(256)
        val response = StringBuilder()

        while (SystemClock.elapsedRealtime() < deadline) {
            if (!isActive) {
                throw CancellationException("Чтение ответа ELM327 отменено")
            }
            val remaining = (deadline - SystemClock.elapsedRealtime()).toInt()
            if (remaining <= 0) break

            val chunkTimeout = minOf(READ_CHUNK_TIMEOUT_MS, remaining)
            val bytesRead = try {
                port.read(buffer, chunkTimeout)
            } catch (e: IOException) {
                closePortSafely()
                throw e
            }

            if (bytesRead > 0) {
                for (i in 0 until bytesRead) {
                    val ch = (buffer[i].toInt() and 0xFF).toChar()
                    if (ch != '\u0000') {
                        response.append(ch)
                    }
                    if (ch == prompt) {
                        return@withContext response.toString()
                    }
                }
            }
        }

        throw IOException(
            "Таймаут ожидания ответа ELM327 (${timeoutMs} мс). Получено: '${response.toString().trim()}'"
        )
    }

    override fun hasDeviceAttached(): Boolean = findCh340Driver() != null

    override fun release() {
        unregisterDetachReceiver()
        closePortSafely()
    }

    private fun findCh340Driver(): UsbSerialDriver? {
        val defaultDrivers = UsbSerialProber.getDefaultProber().findAllDrivers(usbManager)
        defaultDrivers.firstOrNull { it is Ch34xSerialDriver }?.let { return it }

        val customTable = ProbeTable().apply {
            addProduct(WCH_VENDOR_ID, CH340_PID, Ch34xSerialDriver::class.java)
            addProduct(WCH_VENDOR_ID, CH341_PID, Ch34xSerialDriver::class.java)
            addProduct(WCH_VENDOR_ID, CH340K_PID, Ch34xSerialDriver::class.java)
        }
        val customProber = UsbSerialProber(customTable)
        return customProber.findAllDrivers(usbManager).firstOrNull()
            ?: defaultDrivers.firstOrNull()
    }

    private suspend fun requestUsbPermission(device: UsbDevice): Boolean {
        val deferred = CompletableDeferred<Boolean>()
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context?, intent: Intent?) {
                if (intent?.action != ACTION_USB_PERMISSION) return
                val extraDevice = intent.getUsbDeviceExtra()
                if (extraDevice == null || extraDevice.deviceId == device.deviceId) {
                    val granted = intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)
                    deferred.complete(granted)
                }
            }
        }

        val filter = IntentFilter(ACTION_USB_PERMISSION)
        ContextCompat.registerReceiver(
            context,
            receiver,
            filter,
            ContextCompat.RECEIVER_NOT_EXPORTED
        )

        return try {
            val permissionIntent = Intent(ACTION_USB_PERMISSION).apply {
                setPackage(context.packageName)
            }
            val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
            } else {
                PendingIntent.FLAG_UPDATE_CURRENT
            }
            val pendingIntent = PendingIntent.getBroadcast(context, 0, permissionIntent, flags)
            usbManager.requestPermission(device, pendingIntent)

            withTimeoutOrNull(PERMISSION_TIMEOUT_MS) { deferred.await() } ?: false
        } finally {
            runCatching { context.unregisterReceiver(receiver) }
        }
    }

    private fun drainRxBuffer(port: UsbSerialPort) {
        val scratch = ByteArray(128)
        var attempts = 0
        while (attempts < 4) {
            val read = runCatching { port.read(scratch, 5) }.getOrDefault(0)
            if (read <= 0) break
            attempts++
        }
    }

    @Synchronized
    private fun registerDetachReceiver() {
        if (detachReceiverRegistered) return
        val filter = IntentFilter(UsbManager.ACTION_USB_DEVICE_DETACHED)
        ContextCompat.registerReceiver(
            context,
            detachReceiver,
            filter,
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
        detachReceiverRegistered = true
    }

    @Synchronized
    private fun unregisterDetachReceiver() {
        if (!detachReceiverRegistered) return
        runCatching { context.unregisterReceiver(detachReceiver) }
        detachReceiverRegistered = false
    }

    private fun closePortSafely() {
        val port = synchronized(portLock) {
            val current = serialPort
            serialPort = null
            activeDeviceId = null
            current
        }
        _isConnected.value = false
        runCatching { port?.close() }
    }

    @Suppress("DEPRECATION")
    private fun Intent.getUsbDeviceExtra(): UsbDevice? {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getParcelableExtra(UsbManager.EXTRA_DEVICE, UsbDevice::class.java)
        } else {
            getParcelableExtra(UsbManager.EXTRA_DEVICE)
        }
    }
}
