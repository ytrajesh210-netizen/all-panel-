package com.pocketdeck.app.ui.navigation

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Apps
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.GridView
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.pocketdeck.app.data.local.AppPreferencesRepository
import com.pocketdeck.app.data.model.SavedWebsite
import com.pocketdeck.app.data.remote.GeminiChatService
import com.pocketdeck.app.data.remote.RemoteCatalogService
import com.pocketdeck.app.ui.screens.apphub.AppHubScreen
import com.pocketdeck.app.ui.screens.apphub.AppHubViewModel
import com.pocketdeck.app.ui.screens.apphub.WebViewScreen
import com.pocketdeck.app.ui.screens.chat.AiChatScreen
import com.pocketdeck.app.ui.screens.chat.AiChatViewModel
import com.pocketdeck.app.ui.screens.game.MiniGameScreen
import com.pocketdeck.app.ui.screens.game.MiniGameViewModel
import com.pocketdeck.app.ui.screens.profile.ProfileScreen
import com.pocketdeck.app.ui.screens.profile.ProfileViewModel
import kotlinx.coroutines.flow.first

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

@Composable
fun PocketDeckNavHost(
    repository: AppPreferencesRepository,
    geminiService: GeminiChatService,
    remoteCatalogService: RemoteCatalogService
) {
    val navController = rememberNavController()
    val backStackEntry by navController.currentBackStackEntryAsState()
    val currentRoute = backStackEntry?.destination?.route
    var bootChecked by remember { mutableStateOf(false) }
    var liveCloudUrl by remember { mutableStateOf<String?>(null) }
    var isLiveShellReady by remember { mutableStateOf(false) }
    var activeWebsite by remember { mutableStateOf<SavedWebsite?>(null) }

    LaunchedEffect(Unit) {
        val autoLaunchLive = repository.autoLiveCloudFlow.first()
        if (autoLaunchLive) {
            val liveUrl = repository.resolveLiveWebUrl()
            if (liveUrl.isNotBlank()) {
                isLiveShellReady = false
                liveCloudUrl = liveUrl
            }
        }
        bootChecked = true
    }

    val appHubViewModel: AppHubViewModel = viewModel(
        factory = AppHubViewModel.Factory(repository, remoteCatalogService)
    )
    val aiChatViewModel: AiChatViewModel = viewModel(
        factory = AiChatViewModel.Factory(repository, geminiService)
    )
    val miniGameViewModel: MiniGameViewModel = viewModel(
        factory = MiniGameViewModel.Factory(repository)
    )
    val profileViewModel: ProfileViewModel = viewModel(
        factory = ProfileViewModel.Factory(repository, remoteCatalogService)
    )

    val showNativeFallback = bootChecked && liveCloudUrl == null

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF0A0C10))
    ) {
        if (showNativeFallback) {
            Scaffold(
                modifier = Modifier
                    .fillMaxSize()
                    .zIndex(1f),
                bottomBar = {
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
                                activeWebsite = site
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
                        ProfileScreen(
                            viewModel = profileViewModel,
                            onOpenLiveCloud = { url ->
                                isLiveShellReady = false
                                liveCloudUrl = url
                            }
                        )
                    }
                }
            }
        } else {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color(0xFF0A0C10))
                    .zIndex(1f),
                contentAlignment = Alignment.Center
            ) {
                Surface(
                    shape = RoundedCornerShape(20.dp),
                    color = Color(0xFF14171F),
                    modifier = Modifier.size(68.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = Icons.Rounded.Apps,
                            contentDescription = "Mexi",
                            tint = Color(0xFF818CF8),
                            modifier = Modifier.size(32.dp)
                        )
                    }
                }
            }
        }

        liveCloudUrl?.let { cloudUrl ->
            val showLiveShell = isLiveShellReady && activeWebsite == null
            WebViewScreen(
                title = "Mexi",
                initialUrl = cloudUrl,
                isLiveShell = true,
                isVisible = showLiveShell,
                modifier = Modifier.zIndex(if (showLiveShell) 2f else 0f),
                onPageReady = {
                    isLiveShellReady = true
                },
                onOpenExternalSite = { siteName, siteUrl ->
                    activeWebsite = SavedWebsite(
                        id = "live_${siteUrl.hashCode()}",
                        name = siteName,
                        url = siteUrl,
                        accentHex = 0xFF7C3AED
                    )
                },
                onClose = {
                    isLiveShellReady = false
                    liveCloudUrl = null
                }
            )
        }

        activeWebsite?.let { site ->
            WebViewScreen(
                title = site.name,
                initialUrl = site.url,
                isLiveShell = false,
                modifier = Modifier.zIndex(3f),
                onClose = { activeWebsite = null }
            )
        }
    }
}
