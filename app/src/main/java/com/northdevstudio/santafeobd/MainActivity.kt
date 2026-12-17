package com.northdevstudio.santafeobd

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import android.webkit.WebView

class MainActivity : ComponentActivity() {

    private lateinit var container: FrameLayout
    private var attachedWebView: WebView? = null
    private var splashOverlay: SplashOverlayView? = null

    private val startupListener = object : ObdSession.StartupListener {
        override fun onWebViewProgress(percent: Int) {
            splashOverlay?.onWebViewProgress(percent)
        }

        override fun onPageFinished() {
            splashOverlay?.onPageFinished()
        }

        override fun onAppReady() {
            splashOverlay?.onAppReady()
        }

        override fun onAccentThemeChanged(themeId: String) {
            splashOverlay?.setAccentTheme(themeId)
        }
    }

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }

    // FYT head units (Teyes CC3) emit SCREEN_ON on ACC wake without recreating Activity
    private val screenOnReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == Intent.ACTION_SCREEN_ON) {
                ObdSession.resumeBridge()
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        enableEdgeToEdge()
        configureImmersiveMode()

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    moveTaskToBack(true)
                }
            },
        )

        ContextCompat.registerReceiver(
            this,
            screenOnReceiver,
            IntentFilter(Intent.ACTION_SCREEN_ON),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )

        // Mark UI visible before starting EngineHoursService or attaching WebView
        // so cold-start USB connects can show the Android permission prompt immediately.
        ObdSession.setUiVisible(true)

        ContextCompat.startForegroundService(
            this,
            Intent(this, EngineHoursService::class.java),
        )

        container = FrameLayout(this).apply {
            setBackgroundColor(SplashAccentPalette.SPLASH_BACKGROUND_ARGB)
        }
        setContentView(container)
        attachSessionWebView()
        handleOpenTabIntent(intent)
        requestNotificationPermissionOnce()
    }

    override fun onStart() {
        super.onStart()
        ObdSession.setUiVisible(true)
        FloatingPillState.setAppInForeground(true)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.action == UsbManager.ACTION_USB_DEVICE_ATTACHED) {
            ObdSession.setUiVisible(true)
        }
        handleOpenTabIntent(intent)
    }

    private fun handleOpenTabIntent(intent: Intent?) {
        val tab = intent?.getStringExtra(EXTRA_OPEN_TAB)?.trim().orEmpty()
        if (tab.isEmpty()) return
        intent?.removeExtra(EXTRA_OPEN_TAB)
        ObdSession.requestOpenTab(tab)
    }

    override fun onResume() {
        super.onResume()
        configureImmersiveMode()
        ObdSession.setUiVisible(true)
    }

    override fun onPause() {
        ObdSession.flushHours()
        if (isFinishing) {
            ObdSession.setUiVisible(false)
        }
        super.onPause()
    }

    override fun onStop() {
        FloatingPillState.setAppInForeground(false)
        ObdSession.flushHours()
        ObdSession.setUiVisible(false)
        super.onStop()
    }

    override fun onDestroy() {
        if (!isChangingConfigurations) {
            ObdSession.setUiVisible(false)
        }
        runCatching { unregisterReceiver(screenOnReceiver) }
        if (ObdSession.startupListener === startupListener) {
            ObdSession.startupListener = null
        }
        splashOverlay = null
        val view = attachedWebView
        attachedWebView = null
        (view?.parent as? ViewGroup)?.removeView(view)
        super.onDestroy()
    }

    private fun attachSessionWebView() {
        val view = ObdSession.ensureStarted(applicationContext)
        (view.parent as? ViewGroup)?.removeView(view)
        container.removeAllViews()
        container.addView(
            view,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            ),
        )
        attachedWebView = view

        if (!ObdSession.isAppReady) {
            val savedAccent = ObdSession.loadSavedAccentTheme(this)
            val overlay = SplashOverlayView(
                context = this,
                initialAccentTheme = savedAccent,
                onFadeOutStart = { ObdSession.notifySplashDismissed() },
                onDismissed = {
                    if (ObdSession.startupListener === startupListener) {
                        ObdSession.startupListener = null
                    }
                    splashOverlay = null
                },
            )
            if (ObdSession.loadProgress > 0) {
                overlay.onWebViewProgress(ObdSession.loadProgress)
            }
            if (ObdSession.isPageFinished) {
                overlay.onPageFinished()
            }
            container.addView(
                overlay,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT,
                ),
            )
            splashOverlay = overlay
            ObdSession.startupListener = startupListener
        }
    }

    private fun requestNotificationPermissionOnce() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        if (
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        val prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
        if (prefs.getBoolean(KEY_NOTIFICATION_REQUESTED, false)) return
        prefs.edit().putBoolean(KEY_NOTIFICATION_REQUESTED, true).apply()
        notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    private fun configureImmersiveMode() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.systemBars())
    }

    companion object {
        const val EXTRA_OPEN_TAB = "com.northdevstudio.santafeobd.EXTRA_OPEN_TAB"
        private const val PREFS_NAME = "santafe_obd_prefs"
        private const val KEY_NOTIFICATION_REQUESTED = "notification_permission_requested"
    }
}
