package com.northdevstudio.santafeobd

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

class EngineHoursService : Service() {

    private var wakeLock: PowerManager.WakeLock? = null
    private val handler = Handler(Looper.getMainLooper())

    private val wakeLockSync = object : Runnable {
        override fun run() {
            syncWakeLock()
            handler.postDelayed(this, WAKELOCK_RENEW_INTERVAL_MS)
        }
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        startInForeground()
        ObdSession.ensureStarted(this)
        ObdSession.engineStateListener = Runnable { syncWakeLock() }
        handler.removeCallbacks(wakeLockSync)
        handler.post(wakeLockSync)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startInForeground()
        ObdSession.ensureStarted(this)
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        handler.removeCallbacks(wakeLockSync)
        ObdSession.engineStateListener = null
        releaseWakeLock()
        ObdSession.shutdown()
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    private fun startInForeground() {
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
        } else {
            0
        }
        ServiceCompat.startForeground(
            this,
            NOTIFICATION_ID,
            buildNotification(),
            type,
        )
    }

    private fun createNotificationChannel() {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Учёт моточасов",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "Постоянный учёт моточасов двигателя через USB-адаптер"
            setShowBadge(false)
        }
        manager.createNotificationChannel(channel)
    }

    private fun buildNotification(): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentIntent = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_hours)
            .setContentTitle("Santa Fe OBD")
            .setContentText("Учёт моточасов активен")
            .setContentIntent(contentIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .build()
    }

    /**
     * Hold the CPU only while the engine is running and the adapter is attached.
     * ACC standby (rpm 0) or a missing adapter releases it; the timeout caps a stale
     * "engine active" flag (e.g. adapter unplugged mid-drive) at one renew interval.
     */
    private fun syncWakeLock() {
        if (ObdSession.engineActive && ObdSession.hasAdapter()) {
            acquireWakeLock()
        } else {
            releaseWakeLock()
        }
    }

    private fun acquireWakeLock() {
        val lock = wakeLock ?: run {
            val powerManager = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
            powerManager.newWakeLock(
                PowerManager.PARTIAL_WAKE_LOCK,
                "SantaFeObd:EngineHours",
            ).apply { setReferenceCounted(false) }.also { wakeLock = it }
        }
        // Re-acquiring a non-reference-counted lock resets its timeout.
        lock.acquire(WAKELOCK_TIMEOUT_MS)
    }

    private fun releaseWakeLock() {
        val lock = wakeLock ?: return
        runCatching {
            if (lock.isHeld) lock.release()
        }
    }

    companion object {
        private const val CHANNEL_ID = "engine_hours_tracking"
        private const val NOTIFICATION_ID = 1001
        private const val WAKELOCK_TIMEOUT_MS = 10 * 60 * 1000L
        private const val WAKELOCK_RENEW_INTERVAL_MS = 5 * 60 * 1000L
    }
}
