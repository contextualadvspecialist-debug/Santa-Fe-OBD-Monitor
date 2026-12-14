package com.northdevstudio.obdscout.data.transport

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
import com.hoho.android.usbserial.driver.Ch34xSerialDriver
import com.hoho.android.usbserial.driver.ProbeTable
import com.hoho.android.usbserial.driver.UsbSerialDriver
import com.hoho.android.usbserial.driver.UsbSerialPort
import com.hoho.android.usbserial.driver.UsbSerialProber
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.io.IOException

/**
 * USB-OTG serial transport for CH340/CH341 adapters using usb-serial-for-android.
 * Handles Android 14+ explicit mutable PendingIntent permission flow and detach events.
 */
class UsbCh340Transport(context: Context) {

    companion object {
        private const val ACTION_USB_PERMISSION = "com.northdevstudio.obdscout.USB_PERMISSION"
        private const val PERMISSION_TIMEOUT_MS = 15_000L
        private const val WRITE_TIMEOUT_MS = 1_000
        private const val READ_CHUNK_TIMEOUT_MS = 80L
        private const val DRAIN_CHUNK_TIMEOUT_MS = 15
        private const val MAX_DRAIN_CHUNKS = 16

        private const val VID_WCH = 0x1A86
        private const val VID_CH341_ALT = 0x4348
        private val CH34X_KNOWN_PIDS = intArrayOf(0x7523, 0x5523, 0x7522, 0x7520)
    }

    private val appContext = context.applicationContext
    private val usbManager = appContext.getSystemService(Context.USB_SERVICE) as UsbManager

    private val _isConnected = MutableStateFlow(false)
    val isConnected: StateFlow<Boolean> = _isConnected.asStateFlow()

    private val _isDeviceAttached = MutableStateFlow(false)
    val isDeviceAttached: StateFlow<Boolean> = _isDeviceAttached.asStateFlow()

    @Volatile
    private var serialPort: UsbSerialPort? = null

    @Volatile
    private var activeDeviceId: Int? = null

    private var monitorRegistered = false

    private val usbMonitor = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.action) {
                UsbManager.ACTION_USB_DEVICE_ATTACHED -> {
                    _isDeviceAttached.value = hasSupportedDevice()
                }
                UsbManager.ACTION_USB_DEVICE_DETACHED -> {
                    _isDeviceAttached.value = hasSupportedDevice()
                    val detached = extractUsbDevice(intent)
                    val currentId = activeDeviceId
                    if (currentId != null && (detached == null || detached.deviceId == currentId)) {
                        closePortInternal()
                    }
                }
            }
        }
    }

    /** Call once from the engine: tracks physical attach/detach so the UI can show state before any action. */
    fun startUsbMonitoring() {
        if (!monitorRegistered) {
            ContextCompat.registerReceiver(
                appContext,
                usbMonitor,
                IntentFilter().apply {
                    addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED)
                    addAction(UsbManager.ACTION_USB_DEVICE_DETACHED)
                },
                ContextCompat.RECEIVER_NOT_EXPORTED
            )
            monitorRegistered = true
        }
        _isDeviceAttached.value = hasSupportedDevice()
    }

    private fun hasSupportedDevice(): Boolean {
        if (usbManager.deviceList.values.any {
                it.vendorId == VID_WCH || it.vendorId == VID_CH341_ALT
            }
        ) {
            return true
        }
        return UsbSerialProber.getDefaultProber().findAllDrivers(usbManager).isNotEmpty()
    }

    suspend fun connect(baudRate: Int): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            startUsbMonitoring()
            closePortInternal()

            val driver = findDriver()
                ?: return@withContext Result.failure(IOException("USB CH340 адаптер не найден"))

            val device = driver.device
            if (!usbManager.hasPermission(device)) {
                val granted = requestPermission(device)
                if (!granted) {
                    return@withContext Result.failure(
                        SecurityException("Нет разрешения на USB-устройство")
                    )
                }
            }

            val connection = usbManager.openDevice(device)
                ?: return@withContext Result.failure(IOException("Не удалось открыть USB-устройство"))

            val port = driver.ports.firstOrNull()
                ?: run {
                    connection.close()
                    return@withContext Result.failure(IOException("Последовательный порт не найден"))
                }

            try {
                port.open(connection)
                port.setParameters(
                    baudRate,
                    UsbSerialPort.DATABITS_8,
                    UsbSerialPort.STOPBITS_1,
                    UsbSerialPort.PARITY_NONE
                )
                port.dtr = true
                port.rts = true
                try {
                    port.purgeHwBuffers(true, true)
                } catch (_: UnsupportedOperationException) {
                    // Ch340SerialPort inherits CommonUsbSerialPort.purgeHwBuffers which throws UOE;
                    // draining the RX endpoint clears stale bytes before sending commands.
                    drainRxBuffer(port)
                }
            } catch (e: Exception) {
                runCatching { port.close() }
                runCatching { connection.close() }
                throw e
            }

            serialPort = port
            activeDeviceId = device.deviceId
            _isConnected.value = true
            Result.success(Unit)
        } catch (e: CancellationException) {
            closePortInternal()
            throw e
        } catch (e: Exception) {
            closePortInternal()
            Result.failure(e)
        }
    }

    suspend fun writeCommand(command: String) = withContext(Dispatchers.IO) {
        val normalized = if (command.endsWith("\r")) command else "$command\r"
        write(normalized.toByteArray(Charsets.US_ASCII))
    }

    suspend fun write(data: ByteArray) = withContext(Dispatchers.IO) {
        val port = serialPort ?: throw IOException("USB-порт не открыт")
        try {
            drainRxBuffer(port)
            port.write(data, WRITE_TIMEOUT_MS)
        } catch (e: IOException) {
            closePortInternal()
            throw e
        }
    }

    suspend fun readUntilPrompt(prompt: Char = '>', timeoutMs: Long = 2000L): String =
        withContext(Dispatchers.IO) {
            val port = serialPort ?: throw IOException("USB-порт не открыт")
            val deadline = SystemClock.elapsedRealtime() + timeoutMs
            val builder = StringBuilder()
            val buffer = ByteArray(256)

            try {
                while (SystemClock.elapsedRealtime() < deadline) {
                    currentCoroutineContext().ensureActive()
                    val remaining = (deadline - SystemClock.elapsedRealtime()).coerceAtLeast(1L)
                    val chunkTimeout = minOf(remaining, READ_CHUNK_TIMEOUT_MS).toInt().coerceAtLeast(10)
                    val readCount = port.read(buffer, chunkTimeout)
                    if (readCount > 0) {
                        builder.append(String(buffer, 0, readCount, Charsets.ISO_8859_1))
                        val promptIndex = builder.indexOf(prompt)
                        if (promptIndex >= 0) {
                            return@withContext builder.substring(0, promptIndex + 1)
                        }
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: IOException) {
                closePortInternal()
                throw e
            }

            builder.toString()
        }

    suspend fun disconnect() = withContext(Dispatchers.IO) {
        closePortInternal()
    }

    fun release() {
        closePortInternal()
        if (monitorRegistered) {
            runCatching { appContext.unregisterReceiver(usbMonitor) }
            monitorRegistered = false
        }
    }

    private fun findDriver(): UsbSerialDriver? {
        val defaultDrivers = UsbSerialProber.getDefaultProber().findAllDrivers(usbManager)
        val defaultMatch = defaultDrivers.firstOrNull { it is Ch34xSerialDriver }
            ?: defaultDrivers.firstOrNull()
        if (defaultMatch != null) return defaultMatch

        val customTable = ProbeTable()
        for (pid in CH34X_KNOWN_PIDS) {
            customTable.addProduct(VID_WCH, pid, Ch34xSerialDriver::class.java)
        }
        customTable.addProduct(VID_CH341_ALT, 0x5523, Ch34xSerialDriver::class.java)

        // Include any attached WCH/CH34x vendor device even if it uses an unusual product ID.
        for (device in usbManager.deviceList.values) {
            if (device.vendorId == VID_WCH || device.vendorId == VID_CH341_ALT) {
                customTable.addProduct(device.vendorId, device.productId, Ch34xSerialDriver::class.java)
            }
        }

        val customDrivers = UsbSerialProber(customTable).findAllDrivers(usbManager)
        return customDrivers.firstOrNull()
    }

    private suspend fun requestPermission(device: UsbDevice): Boolean {
        val deferred = CompletableDeferred<Boolean>()
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                if (intent.action != ACTION_USB_PERMISSION) return
                val extraDevice = extractUsbDevice(intent)
                if (extraDevice != null && extraDevice.deviceId != device.deviceId) return
                val granted = intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)
                deferred.complete(granted)
            }
        }

        ContextCompat.registerReceiver(
            appContext,
            receiver,
            IntentFilter(ACTION_USB_PERMISSION),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )

        return try {
            val explicitIntent = Intent(ACTION_USB_PERMISSION).setPackage(appContext.packageName)
            val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
            } else {
                PendingIntent.FLAG_UPDATE_CURRENT
            }
            val pendingIntent = PendingIntent.getBroadcast(appContext, 0, explicitIntent, flags)
            usbManager.requestPermission(device, pendingIntent)
            withTimeoutOrNull(PERMISSION_TIMEOUT_MS) { deferred.await() } ?: false
        } finally {
            runCatching { appContext.unregisterReceiver(receiver) }
        }
    }

    private fun drainRxBuffer(port: UsbSerialPort) {
        val discard = ByteArray(256)
        for (i in 0 until MAX_DRAIN_CHUNKS) {
            val readCount = port.read(discard, DRAIN_CHUNK_TIMEOUT_MS)
            if (readCount <= 0) break
        }
    }

    private fun closePortInternal() {
        val port = serialPort
        serialPort = null
        activeDeviceId = null
        _isConnected.value = false
        if (port != null) {
            runCatching { port.close() }
        }
    }

    private fun extractUsbDevice(intent: Intent): UsbDevice? {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(UsbManager.EXTRA_DEVICE, UsbDevice::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(UsbManager.EXTRA_DEVICE)
        }
    }
}
