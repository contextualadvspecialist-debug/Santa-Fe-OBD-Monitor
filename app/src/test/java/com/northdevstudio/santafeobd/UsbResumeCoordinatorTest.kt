package com.northdevstudio.santafeobd

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class UsbResumeCoordinatorTest {

    @Test
    fun `cold start marks UI visible before WebView loads and resumes once page finishes`() {
        val coordinator = UsbResumeCoordinator()

        // MainActivity.onCreate() marks UI visible before ensureStarted() / loadUrl()
        val resumeBeforeLoad = coordinator.onUiVisibleChanged(true)
        assertTrue(coordinator.isUiVisible)
        assertTrue(coordinator.allowPermissionPrompt())
        assertFalse(resumeBeforeLoad)

        // WebView finishes loading -> must trigger bridge resume with UI already visible
        assertTrue(coordinator.onPageLoaded())
        assertTrue(coordinator.pageLoaded)
        assertTrue(coordinator.allowPermissionPrompt())
    }

    @Test
    fun `background startup suppresses prompt then foreground transition triggers retry`() {
        val coordinator = UsbResumeCoordinator()

        // EngineHoursService starts headless while Activity is not visible
        assertFalse(coordinator.allowPermissionPrompt())
        assertTrue(coordinator.onPageLoaded())

        // Background connect fails because permission prompt was suppressed
        coordinator.onPermissionPromptSuppressed()

        // User opens MainActivity -> UI becomes visible and immediately triggers resume
        assertTrue(coordinator.onUiVisibleChanged(true))
        assertTrue(coordinator.allowPermissionPrompt())
    }

    @Test
    fun `in-flight background permission failure triggers one clean deferred retry after UI becomes visible`() {
        val coordinator = UsbResumeCoordinator()
        coordinator.onPageLoaded()

        // T0: background connect hits !allowPermissionPrompt() on IO thread
        coordinator.onPermissionPromptSuppressed()

        // T1: MainActivity opens while that connect result is still in flight
        assertTrue(coordinator.onUiVisibleChanged(true))

        // T2: failed native connect result arrives -> must request one deferred retry
        assertTrue(coordinator.consumeDeferredPermissionRetry())
        // Subsequent failures (e.g. user clicked Deny) must NOT re-trigger deferred retry
        assertFalse(coordinator.consumeDeferredPermissionRetry())
    }

    @Test
    fun `deferred permission retry does not fire while UI is hidden or when prompt was shown`() {
        val coordinator = UsbResumeCoordinator()
        coordinator.onPageLoaded()

        // Suppressed while UI stays hidden -> no retry yet
        coordinator.onPermissionPromptSuppressed()
        assertFalse(coordinator.consumeDeferredPermissionRetry())

        // Once UI becomes visible and a connect succeeds, stale suppressed flag is cleared
        coordinator.onUiVisibleChanged(true)
        coordinator.onConnectSucceeded()
        assertFalse(coordinator.consumeDeferredPermissionRetry())
    }

    @Test
    fun `reset clears pageLoaded and deferred retry while keeping current visibility`() {
        val coordinator = UsbResumeCoordinator()
        coordinator.onUiVisibleChanged(true)
        coordinator.onPageLoaded()
        coordinator.onPermissionPromptSuppressed()

        coordinator.resetSession()

        assertTrue(coordinator.isUiVisible)
        assertFalse(coordinator.pageLoaded)
        assertFalse(coordinator.consumeDeferredPermissionRetry())
    }
}
