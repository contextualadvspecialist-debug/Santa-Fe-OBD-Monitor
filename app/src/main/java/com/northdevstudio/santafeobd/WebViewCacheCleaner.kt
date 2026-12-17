package com.northdevstudio.santafeobd

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.pm.PackageInfoCompat
import java.io.File

/**
 * Safely clears stale WebView HTTP/code/GPU shader caches when the installed APK changes,
 * while strictly preserving user data directories (`Local Storage`, `IndexedDB`, `databases`,
 * `Preferences`, `Web Data`) so engine hours and settings survive in-place upgrades.
 */
object WebViewCacheCleaner {
    const val KEY_CACHE_STAMP = "webview_cache_stamp"

    internal val PURGEABLE_WEBVIEW_DIRS: Set<String> = setOf(
        "Cache",
        "Code Cache",
        "GPUCache",
        "GrShaderCache",
        "ShaderCache",
        "DawnCache",
        "DawnGraphiteCache",
        "DawnWebGPUCache",
    )

    data class CleanResult(
        val stamp: String,
        val cleaned: Boolean,
        val deletedEntries: Int,
    )

    fun computeInstallStamp(context: Context): String {
        val app = context.applicationContext
        return try {
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                app.packageManager.getPackageInfo(
                    app.packageName,
                    PackageManager.PackageInfoFlags.of(0),
                )
            } else {
                @Suppress("DEPRECATION")
                app.packageManager.getPackageInfo(app.packageName, 0)
            }
            val versionCode = PackageInfoCompat.getLongVersionCode(info)
            "$versionCode:${info.lastUpdateTime}"
        } catch (_: Throwable) {
            "0:0"
        }
    }

    /**
     * Must be invoked BEFORE `WebView(context)` is instantiated in this process.
     */
    fun cleanIfApkUpdated(
        context: Context,
        prefsName: String = "santafe_obd_prefs",
    ): CleanResult {
        val app = context.applicationContext
        val currentStamp = computeInstallStamp(app)
        val prefs = app.getSharedPreferences(prefsName, Context.MODE_PRIVATE)
        val previousStamp = prefs.getString(KEY_CACHE_STAMP, null)

        if (previousStamp == currentStamp) {
            return CleanResult(stamp = currentStamp, cleaned = false, deletedEntries = 0)
        }

        val appWebViewDir = File(app.dataDir, "app_webview")
        val deleted = cleanDirectories(
            cacheDir = app.cacheDir,
            codeCacheDir = app.codeCacheDir,
            appWebViewDir = appWebViewDir,
        )

        prefs.edit().putString(KEY_CACHE_STAMP, currentStamp).commit()
        return CleanResult(stamp = currentStamp, cleaned = true, deletedEntries = deleted)
    }

    internal fun cleanDirectories(
        cacheDir: File?,
        codeCacheDir: File?,
        appWebViewDir: File?,
    ): Int {
        var deleted = 0
        deleted += deleteChildrenSafely(cacheDir)
        deleted += deleteChildrenSafely(codeCacheDir)

        if (appWebViewDir != null && appWebViewDir.isDirectory) {
            val profileRoots = listOf(appWebViewDir, File(appWebViewDir, "Default"))
            for (root in profileRoots) {
                if (!root.isDirectory) continue
                for (name in PURGEABLE_WEBVIEW_DIRS) {
                    val target = File(root, name)
                    if (target.exists() && target.deleteRecursively()) {
                        deleted += 1
                    }
                }
            }
        }
        return deleted
    }

    private fun deleteChildrenSafely(dir: File?): Int {
        if (dir == null || !dir.isDirectory) return 0
        val children = dir.listFiles() ?: return 0
        var count = 0
        for (child in children) {
            if (child.deleteRecursively()) {
                count += 1
            }
        }
        return count
    }
}
