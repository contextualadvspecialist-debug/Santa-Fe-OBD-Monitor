package com.northdevstudio.santafeobd

import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.ApplicationInfo
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.view.View
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import com.northdevstudio.santafeobd.data.transport.UsbCh340Transport
import org.json.JSONObject

/**
 * Process-wide owner of the single WebView + native OBD bridge.
 * Lives independently from MainActivity so the foreground service can keep
 * polling engine hours while the Activity is in the background.
 */
object ObdSession {
    private const val APP_ASSETS_HOST = "appassets.androidplatform.net"
    private const val APP_ASSETS_URL = "https://$APP_ASSETS_HOST/assets/www/index.html"
    private const val NATIVE_BRIDGE_NAME = "__SANTA_FE_NATIVE__"
    private const val SHUTDOWN_FLUSH_DELAY_MS = 600L

    private val mainHandler = Handler(Looper.getMainLooper())

    @Volatile
    var isUiVisible: Boolean = false
        private set

    /** True while the web layer reports a running engine (rpm >= 300). Drives the service wakelock. */
    @Volatile
    var engineActive: Boolean = false
        private set

    /** Invoked on the main thread whenever [engineActive] changes. Owned by EngineHoursService. */
    @Volatile
    var engineStateListener: Runnable? = null

    private var webView: WebView? = null
    private var nativeBridge: NativeObdBridge? = null

    @Volatile
    private var pageLoaded = false

    @SuppressLint("SetJavaScriptEnabled")
    fun ensureStarted(context: Context): WebView {
        checkMainThread()
        val app = context.applicationContext
        webView?.let { return it }

        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(app))
            .build()

        val bridge = NativeObdBridge(
            transport = UsbCh340Transport(
                context = app,
                allowPermissionPrompt = { isUiVisible },
            ),
            onResult = { requestId, ok, payload ->
                deliverNativeResult(requestId, ok, payload)
            },
        )
        bridge.onEngineState = { active -> onEngineState(active) }
        nativeBridge = bridge

        val created = createWebView(app, loader)
        created.addJavascriptInterface(bridge, NATIVE_BRIDGE_NAME)
        webView = created
        pageLoaded = false
        created.loadUrl(APP_ASSETS_URL)
        return created
    }

    fun setUiVisible(visible: Boolean) {
        isUiVisible = visible
        if (visible) {
            resumeBridge()
        }
    }

    fun resumeBridge() {
        if (!pageLoaded) return
        val bridge = nativeBridge ?: return
        if (!bridge.hasAdapter()) return
        mainHandler.post {
            val view = webView ?: return@post
            if (!pageLoaded) return@post
            view.evaluateJavascript(
                "window.__SANTA_FE_NATIVE_RESUME__ && window.__SANTA_FE_NATIVE_RESUME__()",
                null,
            )
        }
    }

    fun hasAdapter(): Boolean = nativeBridge?.hasAdapter() == true

    private fun onEngineState(active: Boolean) {
        if (engineActive == active) return
        engineActive = active
        mainHandler.post { engineStateListener?.run() }
    }

    /**
     * Releases the headless WebView, USB port and bridge scope once the service is gone.
     * Never tears anything down while the Activity is visible: it owns the same WebView.
     */
    fun shutdown() {
        checkMainThread()
        val view = webView ?: return
        // Persist hours first; evaluateJavascript is async, so destroy is delayed.
        if (pageLoaded) {
            view.evaluateJavascript(
                "window.__SANTA_FE_FLUSH_HOURS__ && window.__SANTA_FE_FLUSH_HOURS__()",
                null,
            )
        }
        if (isUiVisible) return
        mainHandler.postDelayed({
            if (isUiVisible || webView !== view) return@postDelayed
            nativeBridge?.dispose()
            nativeBridge = null
            webView = null
            pageLoaded = false
            engineActive = false
            (view.parent as? android.view.ViewGroup)?.removeView(view)
            view.destroy()
        }, SHUTDOWN_FLUSH_DELAY_MS)
    }

    fun flushHours() {
        if (!pageLoaded) return
        mainHandler.post {
            val view = webView ?: return@post
            view.evaluateJavascript(
                "window.__SANTA_FE_FLUSH_HOURS__ && window.__SANTA_FE_FLUSH_HOURS__()",
                null,
            )
        }
    }

    private fun deliverNativeResult(requestId: String, ok: Boolean, payload: String) {
        if (!pageLoaded) return
        val idLiteral = JSONObject.quote(requestId)
        val okLiteral = if (ok) "true" else "false"
        val payloadLiteral = JSONObject.quote(payload)
        mainHandler.post {
            val view = webView ?: return@post
            view.evaluateJavascript(
                "window.__SANTA_FE_NATIVE_CALLBACK__ && window.__SANTA_FE_NATIVE_CALLBACK__($idLiteral, $okLiteral, $payloadLiteral)",
                null,
            )
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(context: Context, loader: WebViewAssetLoader): WebView {
        if ((context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true)
        }
        return WebView(context).apply {
            setBackgroundColor(Color.BLACK)
            overScrollMode = View.OVER_SCROLL_NEVER
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.textZoom = 100
            settings.builtInZoomControls = false
            settings.displayZoomControls = false
            settings.setSupportZoom(false)
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ): WebResourceResponse? {
                    return loader.shouldInterceptRequest(request.url)
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest,
                ): Boolean {
                    return request.url.scheme != "https" || request.url.host != APP_ASSETS_HOST
                }

                override fun onPageFinished(view: WebView, url: String?) {
                    pageLoaded = true
                    resumeBridge()
                }
            }
        }
    }

    private fun checkMainThread() {
        check(Looper.myLooper() == Looper.getMainLooper()) {
            "ObdSession must be accessed from the main thread"
        }
    }
}
