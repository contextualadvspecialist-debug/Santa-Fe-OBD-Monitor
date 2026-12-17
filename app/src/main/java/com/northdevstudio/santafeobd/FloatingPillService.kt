package com.northdevstudio.santafeobd

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.roundToInt

class FloatingPillService : Service() {

    private var overlayView: FloatingPillView? = null
    private var layoutParams: WindowManager.LayoutParams? = null
    private var windowManager: WindowManager? = null
    private var overlayAttached = false
    private var dragging = false
    private var longPressTriggered = false
    private var pinching = false
    private var pinchGestureActive = false
    private var pinchStartSpan = 1f
    private var pinchStartScale = 1f
    private var scaleAnchorPending = false
    private var lastLayoutWidth = 0
    private var lastLayoutHeight = 0
    private var touchDownRawX = 0f
    private var touchDownRawY = 0f
    private var touchStartX = 0
    private var touchStartY = 0
    private val dragThresholdPx by lazy { dp(10).toFloat() }
    private val touchHandler = Handler(Looper.getMainLooper())
    private val longPressRunnable = Runnable { handleLongPress() }

    private val stateListener: () -> Unit = { applyState() }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        startInForeground()
        restorePersistedPayload()
        FloatingPillState.listener = stateListener
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startInForeground()
        val payload = FloatingPillState.current
        val keepAlive = hasOverlayPermission(this) &&
            (payload.enabled || payload.alertEscalationEnabled || payload.infoBannerText.isNotBlank())
        if (!keepAlive) {
            removeOverlay()
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }
        applyState()
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        if (FloatingPillState.listener === stateListener) {
            FloatingPillState.listener = null
        }
        removeOverlay()
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    private fun applyState() {
        val payload = FloatingPillState.current
        val permitted = hasOverlayPermission(this)
        val keepAlive = permitted &&
            (payload.enabled || payload.alertEscalationEnabled || payload.infoBannerText.isNotBlank())
        if (!keepAlive) {
            removeOverlay()
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
            stopSelf()
            return
        }
        val alertActive = permitted && hasAlert(payload)
        val bannerActive = permitted && payload.infoBannerText.isNotBlank()
        val regularVisible = payload.enabled &&
            (payload.visibility == "always" || !FloatingPillState.isAppInForeground)
        val shouldShow = alertActive || bannerActive || regularVisible
        if (!shouldShow) {
            overlayView?.setVisiblePill(false)
            return
        }
        val view = ensureOverlayView() ?: return
        view.updatePayload(payload)
        view.setVisiblePill(true)
        if (!overlayAttached) {
            attachOverlay(view)
        }
    }

    private fun ensureOverlayView(): FloatingPillView? {
        overlayView?.let { return it }
        if (!hasOverlayPermission(this)) return null
        return runCatching {
            FloatingPillView(this).also { view ->
                val savedScale = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                    .getFloat(KEY_SCALE, 1f)
                view.setUserScale(savedScale)
                view.setOnTouchListener { v, event -> handleTouch(v, event) }
                overlayView = view
            }
        }.getOrNull()
    }

    private fun attachOverlay(view: FloatingPillView) {
        if (overlayAttached) return
        val wm = getSystemService(WindowManager::class.java) ?: return
        val params = buildLayoutParams()
        runCatching {
            wm.addView(view, params)
            windowManager = wm
            layoutParams = params
            overlayAttached = true
            view.post { clampAndPersist(false) }
        }.onFailure {
            overlayAttached = false
            overlayView = null
        }
    }

    private fun buildLayoutParams(): WindowManager.LayoutParams {
        val prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
        val metrics = resources.displayMetrics
        val defaultX = (metrics.widthPixels - dp(196)).coerceAtLeast(0)
        val defaultY = dp(96)
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }
        return WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            type,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = prefs.getInt(KEY_X, defaultX)
            y = prefs.getInt(KEY_Y, defaultY)
        }
    }

    private fun handleTouch(view: View, event: MotionEvent): Boolean {
        val params = layoutParams ?: return false
        val wm = windowManager ?: return false
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                touchDownRawX = event.rawX
                touchDownRawY = event.rawY
                touchStartX = params.x
                touchStartY = params.y
                dragging = false
                longPressTriggered = false
                pinching = false
                pinchGestureActive = false
                view.alpha = 1f
                val current = FloatingPillState.current
                if (current.longPressCycleEnabled && !hasBlockingOverlay(current)) {
                    touchHandler.postDelayed(longPressRunnable, LONG_PRESS_DELAY_MS)
                }
                return true
            }
            MotionEvent.ACTION_POINTER_DOWN -> {
                touchHandler.removeCallbacks(longPressRunnable)
                if (longPressTriggered || event.pointerCount < 2) {
                    return true
                }
                dragging = false
                pinching = true
                pinchGestureActive = true
                pinchStartSpan = pointerSpan(event).coerceAtLeast(1f)
                pinchStartScale = (view as? FloatingPillView)?.scaleFactor ?: 1f
                lastLayoutWidth = view.width
                lastLayoutHeight = view.height
                return true
            }
            MotionEvent.ACTION_MOVE -> {
                if (pinching && event.pointerCount >= 2) {
                    val pill = view as? FloatingPillView ?: return true
                    val target = (pinchStartScale * pointerSpan(event) / pinchStartSpan)
                        .coerceIn(FloatingPillView.MIN_SCALE, FloatingPillView.MAX_SCALE)
                    applyPillScale(pill, target)
                    return true
                }
                if (pinchGestureActive) {
                    return true
                }
                if (longPressTriggered) {
                    return true
                }
                val dx = event.rawX - touchDownRawX
                val dy = event.rawY - touchDownRawY
                if (!dragging && hypot(dx.toDouble(), dy.toDouble()) > dragThresholdPx) {
                    touchHandler.removeCallbacks(longPressRunnable)
                    dragging = true
                }
                if (dragging) {
                    val metrics = resources.displayMetrics
                    val maxX = (metrics.widthPixels - view.width).coerceAtLeast(0)
                    val maxY = (metrics.heightPixels - view.height).coerceAtLeast(0)
                    params.x = (touchStartX + dx).roundToInt().coerceIn(0, maxX)
                    params.y = (touchStartY + dy).roundToInt().coerceIn(0, maxY)
                    view.alpha = 0.94f
                    runCatching { wm.updateViewLayout(view, params) }
                }
                return true
            }
            MotionEvent.ACTION_POINTER_UP -> {
                touchHandler.removeCallbacks(longPressRunnable)
                pinching = false
                return true
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                touchHandler.removeCallbacks(longPressRunnable)
                val wasDragging = dragging
                val wasLongPress = longPressTriggered
                val wasPinchGesture = pinchGestureActive
                dragging = false
                longPressTriggered = false
                pinching = false
                pinchGestureActive = false
                view.alpha = 1f
                if (wasLongPress) {
                    return true
                }
                if (wasPinchGesture) {
                    (view as? FloatingPillView)?.let { pill ->
                        persistScale(pill.scaleFactor)
                    }
                    view.post { clampAndPersist(true) }
                    return true
                }
                if (wasDragging) {
                    persistPosition(params.x, params.y)
                } else if (event.actionMasked == MotionEvent.ACTION_UP) {
                    view.performClick()
                    openMainActivity()
                }
                return true
            }
        }
        return false
    }

    private fun pointerSpan(event: MotionEvent): Float =
        hypot(
            (event.getX(0) - event.getX(1)).toDouble(),
            (event.getY(0) - event.getY(1)).toDouble(),
        ).toFloat()

    private fun applyPillScale(view: FloatingPillView, targetScale: Float) {
        if (abs(targetScale - view.scaleFactor) < 0.001f) return
        view.setUserScale(targetScale)
        if (scaleAnchorPending) return
        scaleAnchorPending = true
        view.post {
            scaleAnchorPending = false
            val params = layoutParams ?: return@post
            val wm = windowManager ?: return@post
            val newWidth = view.width
            val newHeight = view.height
            if (newWidth <= 0 || newHeight <= 0) return@post
            val hadBaseline = lastLayoutWidth > 0 && lastLayoutHeight > 0
            val deltaWidth = newWidth - lastLayoutWidth
            val deltaHeight = newHeight - lastLayoutHeight
            lastLayoutWidth = newWidth
            lastLayoutHeight = newHeight
            if (!hadBaseline || (deltaWidth == 0 && deltaHeight == 0)) return@post
            val metrics = resources.displayMetrics
            val maxX = (metrics.widthPixels - newWidth).coerceAtLeast(0)
            val maxY = (metrics.heightPixels - newHeight).coerceAtLeast(0)
            params.x = (params.x - deltaWidth / 2).coerceIn(0, maxX)
            params.y = (params.y - deltaHeight / 2).coerceIn(0, maxY)
            runCatching { wm.updateViewLayout(view, params) }
        }
    }

    private fun handleLongPress() {
        val view = overlayView ?: return
        val current = FloatingPillState.current
        if (!current.longPressCycleEnabled || hasBlockingOverlay(current)) return
        longPressTriggered = true
        dragging = false
        runCatching { view.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS) }
        val nextMode = nextContentMode(current.contentMode)
        FloatingPillState.updatePayload(current.copy(contentMode = nextMode))
        overlayView?.playModeSwitchPulse()
        ObdSession.notifyPillModeChanged(nextMode)
    }

    private fun clampAndPersist(save: Boolean) {
        val view = overlayView ?: return
        val params = layoutParams ?: return
        val wm = windowManager ?: return
        val metrics = resources.displayMetrics
        val maxX = (metrics.widthPixels - view.width).coerceAtLeast(0)
        val maxY = (metrics.heightPixels - view.height).coerceAtLeast(0)
        val clampedX = params.x.coerceIn(0, maxX)
        val clampedY = params.y.coerceIn(0, maxY)
        if (clampedX != params.x || clampedY != params.y) {
            params.x = clampedX
            params.y = clampedY
            runCatching { wm.updateViewLayout(view, params) }
        }
        if (save) {
            persistPosition(params.x, params.y)
        }
    }

    private fun persistPosition(x: Int, y: Int) {
        runCatching {
            getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                .edit()
                .putInt(KEY_X, x)
                .putInt(KEY_Y, y)
                .apply()
        }
    }

    private fun persistScale(scale: Float) {
        runCatching {
            getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                .edit()
                .putFloat(KEY_SCALE, scale)
                .apply()
        }
    }

    private fun removeOverlay() {
        touchHandler.removeCallbacks(longPressRunnable)
        longPressTriggered = false
        dragging = false
        pinching = false
        pinchGestureActive = false
        scaleAnchorPending = false
        lastLayoutWidth = 0
        lastLayoutHeight = 0
        val view = overlayView
        val wm = windowManager
        if (view != null) {
            view.stopPulse()
        }
        if (view != null && overlayAttached && wm != null) {
            runCatching { wm.removeView(view) }
        }
        overlayAttached = false
        overlayView = null
        layoutParams = null
        windowManager = null
    }

    private fun openMainActivity() {
        runCatching {
            val current = FloatingPillState.current
            val intent = Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
                val targetTab = resolveTapTab(current)
                if (targetTab.isNotEmpty()) {
                    putExtra(MainActivity.EXTRA_OPEN_TAB, targetTab)
                }
            }
            startActivity(intent)
        }
    }

    private fun resolveTapTab(payload: FloatingPillPayload): String {
        if (hasAlert(payload) && payload.alertTargetTab.isNotBlank()) {
            return payload.alertTargetTab
        }
        return when (payload.contentMode) {
            "temps" ->
                if (payload.isEcuLive && payload.atfTempC != null) TAB_TRANSMISSION else TAB_ENGINE
            "mix" -> TAB_CUSTOM
            else -> TAB_HOURS
        }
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
            "Плавающая пилюля моточасов",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "Тихий фоновый учёт моточасов и показ пилюли поверх других окон"
            setSound(null, null)
            enableVibration(false)
            setShowBadge(false)
        }
        manager.createNotificationChannel(channel)
    }

    private fun buildNotification(): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
        }
        val contentIntent = PendingIntent.getActivity(
            this,
            1,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_hours)
            .setContentTitle("Santa Fe OBD · Учёт моточасов в фоне")
            .setContentIntent(contentIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .build()
    }

    private fun restorePersistedPayload() {
        runCatching {
            val raw = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                .getString(KEY_PAYLOAD, null) ?: return
            val parsed = FloatingPillPayload.parse(raw) ?: return
            if (FloatingPillState.current == FloatingPillPayload()) {
                FloatingPillState.updatePayload(parsed)
            }
        }
    }

    private fun dp(value: Int): Int =
        (value * resources.displayMetrics.density).roundToInt()

    companion object {
        private const val CHANNEL_ID = "floating_pill_overlay"
        private const val NOTIFICATION_ID = 1002
        private const val PREFS_NAME = "floating_pill_prefs"
        private const val KEY_X = "x"
        private const val KEY_Y = "y"
        private const val KEY_SCALE = "scale"
        private const val KEY_PAYLOAD = "payload"
        private const val LONG_PRESS_DELAY_MS = 550L
        private const val TAB_HOURS = "hours"
        private const val TAB_ENGINE = "engine"
        private const val TAB_TRANSMISSION = "transmission"
        private const val TAB_CUSTOM = "custom"
        private val CONTENT_MODE_ORDER = listOf("hours", "temps", "mix")

        private val mainHandler = Handler(Looper.getMainLooper())

        private fun hasAlert(payload: FloatingPillPayload): Boolean =
            payload.alertEscalationEnabled && payload.alertLevel != "none"

        private fun hasBlockingOverlay(payload: FloatingPillPayload): Boolean =
            hasAlert(payload) || payload.infoBannerText.isNotBlank()

        private fun nextContentMode(current: String): String {
            val index = CONTENT_MODE_ORDER.indexOf(current)
            return CONTENT_MODE_ORDER[(index + 1) % CONTENT_MODE_ORDER.size]
        }

        fun hasOverlayPermission(context: Context): Boolean {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
            return runCatching { Settings.canDrawOverlays(context) }.getOrDefault(false)
        }

        fun openOverlayPermissionSettings(context: Context) {
            mainHandler.post {
                runCatching {
                    val app = context.applicationContext
                    val intent = Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:${app.packageName}"),
                    ).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    app.startActivity(intent)
                }
            }
        }

        fun updateFromWeb(context: Context, payloadJson: String) {
            val parsed = FloatingPillPayload.parse(payloadJson) ?: return
            mainHandler.post {
                runCatching {
                    val app = context.applicationContext
                    FloatingPillState.updatePayload(parsed)
                    app.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                        .edit()
                        .putString(KEY_PAYLOAD, payloadJson)
                        .apply()
                    if (
                        hasOverlayPermission(app) &&
                        (parsed.enabled || parsed.alertEscalationEnabled || parsed.infoBannerText.isNotBlank())
                    ) {
                        ContextCompat.startForegroundService(
                            app,
                            Intent(app, FloatingPillService::class.java),
                        )
                    } else {
                        app.stopService(Intent(app, FloatingPillService::class.java))
                    }
                }
            }
        }
    }
}
