package com.northdevstudio.santafeobd

import android.app.Application
import com.northdevstudio.santafeobd.di.AppContainer

class ObdApp : Application() {

    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
    }
}
