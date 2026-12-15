package com.northdevstudio.santafeobd

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat

class BootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (
            action != Intent.ACTION_BOOT_COMPLETED &&
            action != Intent.ACTION_MY_PACKAGE_REPLACED
        ) {
            return
        }

        runCatching {
            ContextCompat.startForegroundService(
                context,
                Intent(context, EngineHoursService::class.java),
            )
        }

        // Best effort: Android 10+ may block background activity starts on stock builds.
        // Teyes/FYT units typically allow this or launch the app from their autostart list.
        runCatching {
            val launch = Intent(context, MainActivity::class.java).apply {
                addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_SINGLE_TOP or
                        Intent.FLAG_ACTIVITY_CLEAR_TOP,
                )
            }
            context.startActivity(launch)
        }
    }
}
