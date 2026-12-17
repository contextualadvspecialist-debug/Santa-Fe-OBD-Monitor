package com.northdevstudio.santafeobd

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class StartupProgressTrackerTest {

    @Test
    fun `accent palette resolves all eight dashboard themes and falls back safely`() {
        assertEquals(0xFF38BDF8.toInt(), SplashAccentPalette.resolveAccentArgb("cyan"))
        assertEquals(0xFFF59E0B.toInt(), SplashAccentPalette.resolveAccentArgb("amber"))
        assertEquals(0xFF34D399.toInt(), SplashAccentPalette.resolveAccentArgb("emerald"))
        assertEquals(0xFF60A5FA.toInt(), SplashAccentPalette.resolveAccentArgb("ice"))
        assertEquals(0xFFCBD5E1.toInt(), SplashAccentPalette.resolveAccentArgb("titanium"))
        assertEquals(0xFF2DD4BF.toInt(), SplashAccentPalette.resolveAccentArgb("teal"))
        assertEquals(0xFFA78BFA.toInt(), SplashAccentPalette.resolveAccentArgb("amethyst"))
        assertEquals(0xFFFB923C.toInt(), SplashAccentPalette.resolveAccentArgb("copper"))
        assertEquals("cyan", SplashAccentPalette.normalizeThemeId("unknown"))
        assertEquals(0xFF38BDF8.toInt(), SplashAccentPalette.resolveAccentArgb(null))
    }

    @Test
    fun `webview progress maps monotonically and never regresses`() {
        val tracker = StartupProgressTracker(startedAtMs = 1_000L)
        tracker.onWebViewProgress(50)
        val mid = tracker.advance(1_100L)
        tracker.onWebViewProgress(10)
        val afterRegression = tracker.advance(1_200L)

        assertTrue(mid.targetProgress >= 0.44f)
        assertTrue(afterRegression.targetProgress >= mid.targetProgress)
        assertTrue(afterRegression.displayProgress >= mid.displayProgress)
        assertFalse(afterRegression.shouldDismiss)
    }

    @Test
    fun `app ready sweeps smoothly to full and dismisses after hold period`() {
        val tracker = StartupProgressTracker(startedAtMs = 0L)
        tracker.onWebViewProgress(100)
        tracker.onPageFinished(50L)
        tracker.onAppReady(100L)

        // Immediately after appReady, displayProgress is rate-limited so dots light up progressively
        val early = tracker.advance(150L)
        assertTrue(early.displayProgress < 0.5f)
        assertFalse(early.shouldDismiss)

        // Advance in 50ms frames for 1.2s so progress reaches 1.0 and completes hold beat
        var t = 150L
        var snap = early
        while (t < 1_500L && !snap.shouldDismiss) {
            t += 50L
            snap = tracker.advance(t)
        }
        assertEquals(1f, snap.displayProgress, 0.001f)
        assertTrue(snap.appReady)
        assertTrue(snap.shouldDismiss)
    }

    @Test
    fun `failsafe dismisses overlay if web never signals ready`() {
        val tracker = StartupProgressTracker(startedAtMs = 0L)
        tracker.onPageFinished(500L)

        var snap = tracker.advance(5_600L)
        assertTrue(snap.appReady)
        assertEquals(1f, snap.targetProgress, 0.001f)

        var t = 5_600L
        while (t < 7_200L && !snap.shouldDismiss) {
            t += 50L
            snap = tracker.advance(t)
        }
        assertTrue(snap.shouldDismiss)
    }

    @Test
    fun `dot intensity lights up sequentially from left to right`() {
        assertEquals(0f, StartupProgressTracker.dotIntensity(0f, 0), 0.001f)
        assertEquals(1f, StartupProgressTracker.dotIntensity(0.125f, 0), 0.001f)
        assertEquals(0f, StartupProgressTracker.dotIntensity(0.125f, 1), 0.001f)
        assertTrue(StartupProgressTracker.dotIntensity(0.56f, 4) in 0.1f..0.9f)
        assertEquals(1f, StartupProgressTracker.dotIntensity(1f, 7), 0.001f)
    }
}
