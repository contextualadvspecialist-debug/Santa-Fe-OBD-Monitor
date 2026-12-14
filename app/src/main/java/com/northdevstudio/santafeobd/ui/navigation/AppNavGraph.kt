package com.northdevstudio.santafeobd.ui.navigation

import androidx.compose.runtime.Composable
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.northdevstudio.santafeobd.di.AppContainer
import com.northdevstudio.santafeobd.ui.dashboard.DashboardScreen
import com.northdevstudio.santafeobd.ui.settings.SettingsScreen
import com.northdevstudio.santafeobd.ui.terminal.TerminalScreen

private object Routes {
    const val DASHBOARD = "dashboard"
    const val TERMINAL = "terminal"
    const val SETTINGS = "settings"
}

@Composable
fun AppNavGraph(appContainer: AppContainer) {
    val navController = rememberNavController()

    NavHost(
        navController = navController,
        startDestination = Routes.DASHBOARD
    ) {
        composable(Routes.DASHBOARD) {
            DashboardScreen(
                appContainer = appContainer,
                onOpenTerminal = {
                    navController.navigate(Routes.TERMINAL) {
                        launchSingleTop = true
                    }
                },
                onOpenSettings = {
                    navController.navigate(Routes.SETTINGS) {
                        launchSingleTop = true
                    }
                }
            )
        }

        composable(Routes.TERMINAL) {
            TerminalScreen(
                appContainer = appContainer,
                onBack = { navController.popBackStack() }
            )
        }

        composable(Routes.SETTINGS) {
            SettingsScreen(
                appContainer = appContainer,
                onBack = { navController.popBackStack() }
            )
        }
    }
}
