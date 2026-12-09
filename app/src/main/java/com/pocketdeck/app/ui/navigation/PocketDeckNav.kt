package com.pocketdeck.app.ui.navigation

import android.net.Uri
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Apps
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.GridView
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.pocketdeck.app.data.local.AppPreferencesRepository
import com.pocketdeck.app.data.remote.GeminiChatService
import com.pocketdeck.app.ui.screens.apphub.AppHubScreen
import com.pocketdeck.app.ui.screens.apphub.AppHubViewModel
import com.pocketdeck.app.ui.screens.apphub.WebViewScreen
import com.pocketdeck.app.ui.screens.chat.AiChatScreen
import com.pocketdeck.app.ui.screens.chat.AiChatViewModel
import com.pocketdeck.app.ui.screens.game.MiniGameScreen
import com.pocketdeck.app.ui.screens.game.MiniGameViewModel
import com.pocketdeck.app.ui.screens.profile.ProfileScreen
import com.pocketdeck.app.ui.screens.profile.ProfileViewModel

enum class PocketDeckTab(
    val route: String,
    val label: String,
    val icon: ImageVector
) {
    APP_HUB("app_hub", "App Hub", Icons.Rounded.Apps),
    AI_CHAT("ai_chat", "AI Chat", Icons.Rounded.AutoAwesome),
    MINI_GAME("mini_game", "Mini Game", Icons.Rounded.GridView),
    PROFILE("profile", "Profile", Icons.Rounded.Person)
}

private const val ROUTE_WEB_VIEW = "webview?title={title}&url={url}"

@Composable
fun PocketDeckNavHost(
    repository: AppPreferencesRepository,
    geminiService: GeminiChatService
) {
    val navController = rememberNavController()
    val backStackEntry by navController.currentBackStackEntryAsState()
    val currentRoute = backStackEntry?.destination?.route
    val showBottomBar = currentRoute in PocketDeckTab.entries.map { it.route }

    val appHubViewModel: AppHubViewModel = viewModel(
        factory = AppHubViewModel.Factory(repository)
    )
    val aiChatViewModel: AiChatViewModel = viewModel(
        factory = AiChatViewModel.Factory(repository, geminiService)
    )
    val miniGameViewModel: MiniGameViewModel = viewModel(
        factory = MiniGameViewModel.Factory(repository)
    )
    val profileViewModel: ProfileViewModel = viewModel(
        factory = ProfileViewModel.Factory(repository)
    )

    Scaffold(
        bottomBar = {
            if (showBottomBar) {
                NavigationBar {
                    PocketDeckTab.entries.forEach { tab ->
                        NavigationBarItem(
                            selected = currentRoute == tab.route,
                            onClick = {
                                navController.navigate(tab.route) {
                                    popUpTo(navController.graph.findStartDestination().id) {
                                        saveState = true
                                    }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            },
                            icon = {
                                Icon(
                                    imageVector = tab.icon,
                                    contentDescription = tab.label
                                )
                            },
                            label = { Text(tab.label) }
                        )
                    }
                }
            }
        }
    ) { innerPadding ->
        NavHost(
            navController = navController,
            startDestination = PocketDeckTab.APP_HUB.route,
            modifier = Modifier.padding(innerPadding)
        ) {
            composable(PocketDeckTab.APP_HUB.route) {
                AppHubScreen(
                    viewModel = appHubViewModel,
                    onOpenWebsite = { site ->
                        val encodedTitle = Uri.encode(site.name)
                        val encodedUrl = Uri.encode(site.url)
                        navController.navigate("webview?title=$encodedTitle&url=$encodedUrl")
                    }
                )
            }
            composable(PocketDeckTab.AI_CHAT.route) {
                AiChatScreen(viewModel = aiChatViewModel)
            }
            composable(PocketDeckTab.MINI_GAME.route) {
                MiniGameScreen(viewModel = miniGameViewModel)
            }
            composable(PocketDeckTab.PROFILE.route) {
                ProfileScreen(viewModel = profileViewModel)
            }
            composable(
                route = ROUTE_WEB_VIEW,
                arguments = listOf(
                    navArgument("title") { type = NavType.StringType; defaultValue = "Web" },
                    navArgument("url") { type = NavType.StringType; defaultValue = "https://en.m.wikipedia.org" }
                )
            ) { entry ->
                val title = Uri.decode(entry.arguments?.getString("title").orEmpty())
                val url = Uri.decode(entry.arguments?.getString("url").orEmpty())
                WebViewScreen(
                    title = title,
                    initialUrl = url,
                    onClose = { navController.popBackStack() }
                )
            }
        }
    }
}
