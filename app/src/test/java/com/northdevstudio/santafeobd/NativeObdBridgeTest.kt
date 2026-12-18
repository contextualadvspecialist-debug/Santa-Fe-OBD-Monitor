package com.northdevstudio.santafeobd

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.suspendCancellableCoroutine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class NativeObdBridgeTest {

    private data class ResultEvent(
        val id: String,
        val ok: Boolean,
        val payload: String,
    )

    private class RecordingCallbacks {
        private val lock = Object()
        private val pending = mutableListOf<ResultEvent>()

        fun onResult(id: String, ok: Boolean, payload: String) {
            synchronized(lock) {
                pending.add(ResultEvent(id, ok, payload))
                lock.notifyAll()
            }
        }

        fun await(id: String): ResultEvent {
            val deadlineNanos = System.nanoTime() + TimeUnit.SECONDS.toNanos(3)
            synchronized(lock) {
                while (true) {
                    val index = pending.indexOfFirst { it.id == id }
                    if (index >= 0) {
                        return pending.removeAt(index)
                    }
                    val remainingNanos = deadlineNanos - System.nanoTime()
                    if (remainingNanos <= 0) {
                        throw AssertionError("Не получен callback для $id")
                    }
                    val remainingMs = TimeUnit.NANOSECONDS.toMillis(remainingNanos)
                    lock.wait(remainingMs.coerceAtLeast(1))
                }
            }
        }
    }

    private class FakeTransport : UsbBridgeTransport {
        val written = CopyOnWriteArrayList<String>()
        val connectStarted = CountDownLatch(1)
        val connectResult = CompletableDeferred<Result<Unit>>()

        @Volatile
        var disconnectCalls = 0

        @Volatile
        var releaseCalls = 0

        @Volatile
        var blockRead = false

        @Volatile
        var nextReadResponse = ""

        val readStarted = CountDownLatch(1)
        val readCancelled = CountDownLatch(1)

        override suspend fun connect(baudRate: Int): Result<Unit> {
            connectStarted.countDown()
            return connectResult.await()
        }

        override suspend fun disconnect() {
            disconnectCalls++
        }

        override suspend fun write(data: ByteArray) {
            written.add(String(data, Charsets.US_ASCII))
        }

        override suspend fun readUntilPrompt(prompt: Char, timeoutMs: Long): String {
            if (!blockRead) return nextReadResponse
            readStarted.countDown()
            return suspendCancellableCoroutine<String> { continuation ->
                continuation.invokeOnCancellation {
                    readCancelled.countDown()
                }
            }
        }

        override fun hasDeviceAttached(): Boolean = true

        override fun release() {
            releaseCalls++
        }
    }

    @Test
    fun `write blocks mutating commands before reaching transport`() {
        val transport = FakeTransport()
        val callbacks = RecordingCallbacks()
        val bridge = NativeObdBridge(transport, callbacks::onResult)
        try {
            bridge.write("blocked", "04\r")
            val blocked = callbacks.await("blocked")
            assertFalse(blocked.ok)
            assertTrue(blocked.payload.contains("read-only"))
            assertTrue(transport.written.isEmpty())

            bridge.write("allowed", "010C\r")
            val allowed = callbacks.await("allowed")
            assertTrue(allowed.ok)
            assertEquals(listOf("010C\r"), transport.written)

            bridge.write("injected", "010C\r14FF\r")
            val injected = callbacks.await("injected")
            assertFalse(injected.ok)
            assertEquals(1, transport.written.size)
        } finally {
            bridge.dispose()
        }
    }

    @Test
    fun `dispose releases transport resources`() {
        val transport = FakeTransport()
        val bridge = NativeObdBridge(transport) { _, _, _ -> }
        bridge.dispose()
        assertEquals(1, transport.releaseCalls)
    }

    @Test
    fun `disconnect cancels pending connect and completes promptly`() {
        val transport = FakeTransport()
        val callbacks = RecordingCallbacks()
        val bridge = NativeObdBridge(transport, callbacks::onResult)
        try {
            bridge.connect("connect-1", 38400)
            assertTrue(transport.connectStarted.await(2, TimeUnit.SECONDS))

            val startedAt = System.nanoTime()
            bridge.disconnect("disconnect-1")
            val disconnected = callbacks.await("disconnect-1")
            val elapsedMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedAt)

            assertTrue(disconnected.ok)
            val cancelled = callbacks.await("connect-1")
            assertFalse(cancelled.ok)
            assertTrue(cancelled.payload.contains("отменено"))
            assertEquals(1, transport.disconnectCalls)
            assertTrue("disconnect занял ${elapsedMs} мс", elapsedMs < 1500)
        } finally {
            bridge.dispose()
        }
    }

    @Test
    fun `disconnect cancels pending read and completes promptly`() {
        val transport = FakeTransport().apply { blockRead = true }
        val callbacks = RecordingCallbacks()
        val bridge = NativeObdBridge(transport, callbacks::onResult)
        try {
            bridge.readUntilPrompt("read-1", ">", 2000)
            assertTrue(transport.readStarted.await(2, TimeUnit.SECONDS))

            val startedAt = System.nanoTime()
            bridge.disconnect("disconnect-read")
            val disconnected = callbacks.await("disconnect-read")
            val elapsedMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedAt)

            assertTrue(disconnected.ok)
            val cancelled = callbacks.await("read-1")
            assertFalse(cancelled.ok)
            assertTrue(cancelled.payload.contains("отменено"))
            assertTrue("read не отменён", transport.readCancelled.await(1, TimeUnit.SECONDS))
            assertEquals(1, transport.disconnectCalls)
            assertTrue("disconnect занял ${elapsedMs} мс", elapsedMs < 1500)
        } finally {
            bridge.dispose()
        }
    }

    @Test
    fun `hours backup methods round-trip valid JSON and reject blank payloads`() {
        val transport = FakeTransport()
        val bridge = NativeObdBridge(transport) { _, _, _ -> }
        var stored = ""
        bridge.onSaveHoursBackup = { json ->
            stored = json
            true
        }
        bridge.onLoadHoursBackup = { stored }
        try {
            assertFalse(bridge.saveHoursBackup(""))
            assertFalse(bridge.saveHoursBackup("   "))
            assertEquals("", bridge.loadHoursBackup())

            val payload = """{"savedAt":1700000000,"engineHours":{"currentHours":123.4,"journal":[]}}"""
            assertTrue(bridge.saveHoursBackup(payload))
            assertEquals(payload, bridge.loadHoursBackup())
        } finally {
            bridge.dispose()
        }
    }

    @Test
    fun `transact enforces read-only policy and executes write plus read atomically`() {
        val transport = FakeTransport().apply {
            nextReadResponse = "7E8 04 41 0C 0B B8\r>"
        }
        val callbacks = RecordingCallbacks()
        val bridge = NativeObdBridge(transport, callbacks::onResult)
        try {
            bridge.transact("tx-blocked", "04\r", ">", 1000)
            val blocked = callbacks.await("tx-blocked")
            assertFalse(blocked.ok)
            assertTrue(blocked.payload.contains("read-only"))
            assertTrue(transport.written.isEmpty())

            bridge.transact("tx-ok", "010C\r", ">", 1000)
            val ok = callbacks.await("tx-ok")
            assertTrue(ok.ok)
            assertEquals("7E8 04 41 0C 0B B8\r>", ok.payload)
            assertEquals(listOf("010C\r"), transport.written)
        } finally {
            bridge.dispose()
        }
    }

    @Test
    fun `disconnect cancels pending transact with unified cancel message`() {
        val transport = FakeTransport().apply { blockRead = true }
        val callbacks = RecordingCallbacks()
        val bridge = NativeObdBridge(transport, callbacks::onResult)
        try {
            bridge.transact("tx-cancel", "010C\r", ">", 2000)
            assertTrue(transport.readStarted.await(2, TimeUnit.SECONDS))

            bridge.disconnect("disc-tx")
            val disc = callbacks.await("disc-tx")
            assertTrue(disc.ok)

            val cancelled = callbacks.await("tx-cancel")
            assertFalse(cancelled.ok)
            assertEquals("Чтение ответа ELM327 отменено", cancelled.payload)
            assertTrue(transport.readCancelled.await(1, TimeUnit.SECONDS))
            assertEquals(listOf("010C\r"), transport.written)
        } finally {
            bridge.dispose()
        }
    }

    @Test
    fun `shareTripFile sanitizes file names and rejects missing context`() {
        assertEquals("santafe-log-2026-12-17-21-10.csv", NativeObdBridge.sanitizeShareFileName(" santafe-log-2026-12-17-21-10.csv "))
        assertEquals("passwd", NativeObdBridge.sanitizeShareFileName("../../etc/passwd"))
        assertEquals("a_b.csv", NativeObdBridge.sanitizeShareFileName("a b.csv"))
        assertEquals("___.csv", NativeObdBridge.sanitizeShareFileName("лог.csv"))
        assertEquals("santafe-trip.csv", NativeObdBridge.sanitizeShareFileName("..."))
        assertFalse(NativeObdBridge(FakeTransport(), { _, _, _ -> }).shareTripFile("a.csv", "text/csv", "QQ=="))
        assertFalse(NativeObdBridge(FakeTransport(), { _, _, _ -> }).shareTripFile("a.csv", "text/csv", ""))
    }

    @Test
    fun `saveTripFile decodes payload sanitizes metadata and rejects invalid requests`() {
        val bridge = NativeObdBridge(FakeTransport()) { _, _, _ -> }
        try {
            assertFalse(bridge.saveTripFile("a.csv", "text/csv", "QQ=="))
            assertFalse(bridge.saveTripFile("a.csv", "text/csv", ""))

            var receivedName = ""
            var receivedMime = ""
            var receivedBytes = ByteArray(0)
            var calls = 0
            bridge.onSaveTripFile = { name, mime, bytes ->
                calls++
                receivedName = name
                receivedMime = mime
                receivedBytes = bytes
                true
            }

            assertTrue(bridge.saveTripFile("trip log.csv", "text/csv", "QQ=="))
            assertEquals("trip_log.csv", receivedName)
            assertEquals("text/csv", receivedMime)
            assertEquals("A", String(receivedBytes, Charsets.UTF_8))

            assertTrue(bridge.saveTripFile("../a.csv", "badmime", "0JvQvtCz"))
            assertEquals("a.csv", receivedName)
            assertEquals("application/octet-stream", receivedMime)
            assertEquals("Лог", String(receivedBytes, Charsets.UTF_8))

            assertFalse(bridge.saveTripFile("a.csv", "text/csv", "%%%"))
            assertEquals(2, calls)

            bridge.onSaveTripFile = { _, _, _ -> false }
            assertFalse(bridge.saveTripFile("a.csv", "text/csv", "QQ=="))

            bridge.onSaveTripFile = null
            assertFalse(bridge.saveTripFile("a.csv", "text/csv", "QQ=="))
        } finally {
            bridge.dispose()
        }
    }
}
