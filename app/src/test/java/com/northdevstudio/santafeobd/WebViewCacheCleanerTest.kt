package com.northdevstudio.santafeobd

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class WebViewCacheCleanerTest {

    @get:Rule
    val tempFolder = TemporaryFolder()

    @Test
    fun `cleanDirectories removes HTTP and Mali GPU caches while strictly preserving Local Storage`() {
        val cacheDir = tempFolder.newFolder("cache")
        val codeCacheDir = tempFolder.newFolder("code_cache")
        val appWebViewDir = tempFolder.newFolder("app_webview")
        val defaultProfile = File(appWebViewDir, "Default").apply { mkdirs() }

        // Populate purgeable app-level caches (including OpenGL shader cache)
        val openglShaders = File(codeCacheDir, "com.android.opengl.shaders_cache").apply {
            writeText("stale-mali-shader-binary")
        }
        val httpTmp = File(cacheDir, "http_tmp.bin").apply { writeText("stale") }

        // Populate purgeable Chromium/WebView caches
        val gpuCache = File(defaultProfile, "GPUCache").apply {
            mkdirs()
            File(this, "data_0").writeText("corrupt-tile-shader")
        }
        val grShaderCache = File(appWebViewDir, "GrShaderCache").apply {
            mkdirs()
            File(this, "index").writeText("stale-gr-shader")
        }
        val httpCache = File(defaultProfile, "Cache").apply {
            mkdirs()
            File(this, "index.html").writeText("old-bundle")
        }
        val codeCache = File(defaultProfile, "Code Cache").apply {
            mkdirs()
            File(this, "js_cache").writeText("old-v8")
        }
        val dawnCache = File(defaultProfile, "DawnCache").apply {
            mkdirs()
            File(this, "shader").writeText("old-dawn")
        }

        // Populate user data directories that MUST survive untouched
        val localStorageFile = File(defaultProfile, "Local Storage/leveldb/000003.log").apply {
            parentFile?.mkdirs()
            writeText("santafe_obd_hours_v1:142.5")
        }
        val indexedDbFile = File(defaultProfile, "IndexedDB/app.db").apply {
            parentFile?.mkdirs()
            writeText("user-db")
        }
        val prefsFile = File(defaultProfile, "Preferences").apply {
            writeText("{\"profile\":true}")
        }
        val databasesFile = File(defaultProfile, "databases/meta.db").apply {
            parentFile?.mkdirs()
            writeText("meta")
        }

        val deletedCount = WebViewCacheCleaner.cleanDirectories(
            cacheDir = cacheDir,
            codeCacheDir = codeCacheDir,
            appWebViewDir = appWebViewDir,
        )

        assertTrue("Expected purgeable caches to be deleted", deletedCount >= 7)
        assertFalse(openglShaders.exists())
        assertFalse(httpTmp.exists())
        assertFalse(gpuCache.exists())
        assertFalse(grShaderCache.exists())
        assertFalse(httpCache.exists())
        assertFalse(codeCache.exists())
        assertFalse(dawnCache.exists())

        // Parent cache directories remain intact
        assertTrue(cacheDir.isDirectory)
        assertTrue(codeCacheDir.isDirectory)

        // User data strictly preserved
        assertTrue(localStorageFile.isFile)
        assertEquals("santafe_obd_hours_v1:142.5", localStorageFile.readText())
        assertTrue(indexedDbFile.isFile)
        assertEquals("user-db", indexedDbFile.readText())
        assertTrue(prefsFile.isFile)
        assertEquals("{\"profile\":true}", prefsFile.readText())
        assertTrue(databasesFile.isFile)
        assertEquals("meta", databasesFile.readText())
    }
}
