package com.northdevstudio.santafeobd

import kotlin.math.max
import kotlin.math.min

/**
 * Pure-Kotlin accent color mapping and monotonic startup progress state machine
 * driving the native preload dot bar from cold launch until the web dashboard paints.
 */
object SplashAccentPalette {
    const val DEFAULT_THEME_ID = "cyan"
    const val SPLASH_BACKGROUND_ARGB = 0xFF131721.toInt()

    private val DARK_ACCENTS: Map<String, Int> = mapOf(
        "cyan" to 0xFF38BDF8.toInt(),
        "amber" to 0xFFF59E0B.toInt(),
        "emerald" to 0xFF34D399.toInt(),
        "ice" to 0xFF60A5FA.toInt(),
        "titanium" to 0xFFCBD5E1.toInt(),
        "teal" to 0xFF2DD4BF.toInt(),
        "amethyst" to 0xFFA78BFA.toInt(),
        "copper" to 0xFFFB923C.toInt(),
    )

    fun normalizeThemeId(themeId: String?): String {
        val normalized = themeId?.trim()?.lowercase()
        return if (normalized != null && DARK_ACCENTS.containsKey(normalized)) {
            normalized
        } else {
            DEFAULT_THEME_ID
        }
    }

    fun resolveAccentArgb(themeId: String?): Int {
        return DARK_ACCENTS[normalizeThemeId(themeId)] ?: DARK_ACCENTS.getValue(DEFAULT_THEME_ID)
    }
}

class StartupProgressTracker(
    private val startedAtMs: Long,
) {
    data class Snapshot(
        val displayProgress: Float,
        val targetProgress: Float,
        val appReady: Boolean,
        val shouldDismiss: Boolean,
    )

    private var targetProgress: Float = BOOT_TARGET
    private var displayProgress: Float = 0f
    private var lastAdvanceMs: Long = startedAtMs
    private var pageFinishedAtMs: Long? = null
    private var fullReachedAtMs: Long? = null
    private var appReady: Boolean = false

    fun onWebViewProgress(percent: Int) {
        val clamped = percent.coerceIn(0, 100) / 100f
        val mapped = WEBVIEW_START + clamped * (WEBVIEW_END - WEBVIEW_START)
        if (mapped > targetProgress) {
            targetProgress = mapped
        }
    }

    fun onPageFinished(nowMs: Long) {
        if (pageFinishedAtMs == null) {
            pageFinishedAtMs = nowMs
        }
        if (PAGE_FINISHED_TARGET > targetProgress) {
            targetProgress = PAGE_FINISHED_TARGET
        }
    }

    fun onAppReady(nowMs: Long) {
        appReady = true
        targetProgress = 1f
        if (pageFinishedAtMs == null) {
            pageFinishedAtMs = nowMs
        }
    }

    fun advance(nowMs: Long): Snapshot {
        val clampedNow = max(nowMs, lastAdvanceMs)
        val dtSec = min((clampedNow - lastAdvanceMs) / 1000f, MAX_DT_SEC)
        lastAdvanceMs = clampedNow

        val timedOut =
            (clampedNow - startedAtMs >= TOTAL_FAILSAFE_MS) ||
                (pageFinishedAtMs != null && clampedNow - pageFinishedAtMs!! >= PAGE_FINISHED_FAILSAFE_MS)
        if (timedOut) {
            appReady = true
            targetProgress = 1f
        }

        // Gentle bounded trickle between milestones so dots remain visibly alive during WebView init
        if (!appReady) {
            val trickleCeiling = if (pageFinishedAtMs != null) {
                POST_PAGE_TRICKLE_CEILING
            } else {
                PRE_PAGE_TRICKLE_CEILING
            }
            val trickleRate = if (pageFinishedAtMs != null) {
                POST_PAGE_TRICKLE_RATE
            } else {
                PRE_PAGE_TRICKLE_RATE
            }
            if (targetProgress < trickleCeiling) {
                targetProgress = min(trickleCeiling, targetProgress + trickleRate * dtSec)
            }
        }

        val maxStep = MAX_VISUAL_RATE_PER_SEC * dtSec
        val delta = targetProgress - displayProgress
        if (delta > 0f) {
            displayProgress = min(targetProgress, displayProgress + min(delta, maxStep))
        }

        if (appReady && displayProgress >= FULL_THRESHOLD) {
            displayProgress = 1f
            if (fullReachedAtMs == null) {
                fullReachedAtMs = clampedNow
            }
        }

        val shouldDismiss =
            appReady &&
                fullReachedAtMs != null &&
                (clampedNow - fullReachedAtMs!! >= HOLD_AT_FULL_MS)

        return Snapshot(
            displayProgress = displayProgress,
            targetProgress = targetProgress,
            appReady = appReady,
            shouldDismiss = shouldDismiss,
        )
    }

    companion object {
        const val DOT_COUNT = 8
        const val BOOT_TARGET = 0.16f
        const val WEBVIEW_START = 0.16f
        const val WEBVIEW_END = 0.74f
        const val PAGE_FINISHED_TARGET = 0.86f
        const val PRE_PAGE_TRICKLE_CEILING = 0.70f
        const val POST_PAGE_TRICKLE_CEILING = 0.93f
        const val PRE_PAGE_TRICKLE_RATE = 0.06f
        const val POST_PAGE_TRICKLE_RATE = 0.05f
        const val MAX_VISUAL_RATE_PER_SEC = 1.10f
        const val MAX_DT_SEC = 0.10f
        const val FULL_THRESHOLD = 0.995f
        const val HOLD_AT_FULL_MS = 220L
        const val PAGE_FINISHED_FAILSAFE_MS = 5_000L
        const val TOTAL_FAILSAFE_MS = 9_000L

        /**
         * Returns smooth 0..1 illumination intensity for a single dot in a left-to-right progress bar.
         */
        fun dotIntensity(progress: Float, dotIndex: Int, dotCount: Int = DOT_COUNT): Float {
            if (dotCount <= 0 || dotIndex < 0 || dotIndex >= dotCount) return 0f
            val p = progress.coerceIn(0f, 1f)
            val segStart = dotIndex.toFloat() / dotCount.toFloat()
            val segSpan = 1f / dotCount.toFloat()
            val raw = ((p - segStart) / segSpan).coerceIn(0f, 1f)
            return raw * raw * (3f - 2f * raw)
        }
    }
}
