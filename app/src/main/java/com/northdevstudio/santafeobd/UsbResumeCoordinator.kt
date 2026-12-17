package com.northdevstudio.santafeobd

/**
 * Thread-safe coordinator for foreground visibility and deferred USB permission retries.
 * Prevents cold-start races where WebView/JS initiates USB connect before Activity.onResume()
 * or while transitioning from headless EngineHoursService to foreground MainActivity.
 */
internal class UsbResumeCoordinator {
    private val lock = Any()

    @Volatile
    var isUiVisible: Boolean = false
        private set

    @Volatile
    var pageLoaded: Boolean = false
        private set

    @Volatile
    private var permissionPromptSuppressed: Boolean = false

    fun allowPermissionPrompt(): Boolean = isUiVisible

    /**
     * Updates Activity visibility. Returns true when the JS bridge should be resumed immediately.
     */
    fun onUiVisibleChanged(visible: Boolean): Boolean = synchronized(lock) {
        isUiVisible = visible
        visible && pageLoaded
    }

    /**
     * Marks the WebView page finished loading. Always returns true to resume the JS bridge.
     */
    fun onPageLoaded(): Boolean = synchronized(lock) {
        pageLoaded = true
        true
    }

    /**
     * Records that UsbCh340Transport skipped prompting because the UI was not visible.
     */
    fun onPermissionPromptSuppressed() {
        synchronized(lock) {
            permissionPromptSuppressed = true
        }
    }

    /**
     * Clears any pending suppressed-permission flag after a successful bridge operation.
     */
    fun onConnectSucceeded() {
        synchronized(lock) {
            permissionPromptSuppressed = false
        }
    }

    /**
     * Consumes a deferred retry when a failed background connect result arrives after
     * the Activity has become visible. Returns true at most once per suppression event.
     */
    fun consumeDeferredPermissionRetry(): Boolean = synchronized(lock) {
        if (!isUiVisible || !pageLoaded || !permissionPromptSuppressed) {
            return@synchronized false
        }
        permissionPromptSuppressed = false
        true
    }

    /**
     * Resets WebView-session state on creation/shutdown while preserving Activity visibility.
     */
    fun resetSession() {
        synchronized(lock) {
            pageLoaded = false
            permissionPromptSuppressed = false
        }
    }
}
