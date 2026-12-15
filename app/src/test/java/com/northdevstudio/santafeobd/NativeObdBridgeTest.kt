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
            if (!blockRead) return ""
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
}
