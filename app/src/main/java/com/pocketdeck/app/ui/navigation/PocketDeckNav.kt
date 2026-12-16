package com.pocketdeck.app.ui.navigation

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Handler
import android.os.Looper
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Apps
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.GridView
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.pocketdeck.app.data.local.AppPreferencesRepository
import com.pocketdeck.app.data.remote.GeminiChatService
import com.pocketdeck.app.data.remote.RemoteCatalogService
import com.pocketdeck.app.ui.screens.apphub.AppHubScreen
import com.pocketdeck.app.ui.screens.apphub.AppHubViewModel
import com.pocketdeck.app.ui.screens.apphub.ExternalWebViewActivity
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

private fun isDeviceOnline(context: Context): Boolean {
    val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        ?: return false
    val network = cm.activeNetwork ?: return false
    val caps = cm.getNetworkCapabilities(network) ?: return false
    return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
}

@Composable
fun PocketDeckNavHost(
    repository: AppPreferencesRepository,
    geminiService: GeminiChatService,
    remoteCatalogService: RemoteCatalogService
) {
    val navController = rememberNavController()
    val context = LocalContext.current
    val backStackEntry by navController.currentBackStackEntryAsState()
    val currentRoute = backStackEntry?.destination?.route
    var bootChecked by remember { mutableStateOf(false) }
    var autoLiveEnabled by remember { mutableStateOf(true) }
    var liveCloudUrl by remember { mutableStateOf<String?>(null) }
    var isLiveShellReady by remember { mutableStateOf(false) }
    var liveLoadFailed by remember { mutableStateOf(false) }
    var liveReloadKey by remember { mutableIntStateOf(0) }
    var isOnline by remember { mutableStateOf(isDeviceOnline(context)) }

    DisposableEffect(context) {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        val mainHandler = Handler(Looper.getMainLooper())
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                mainHandler.post {
                    isOnline = true
                    if (liveLoadFailed || (autoLiveEnabled && liveCloudUrl == null)) {
                        liveLoadFailed = false
                        isLiveShellReady = false
                        liveReloadKey++
                    }
                }
            }

            override fun onLost(network: Network) {
                mainHandler.post {
                    isOnline = isDeviceOnline(context)
                }
            }

            override fun onCapabilitiesChanged(
                network: Network,
                networkCapabilities: NetworkCapabilities
            ) {
                mainHandler.post {
                    val connected = networkCapabilities.hasCapability(
                        NetworkCapabilities.NET_CAPABILITY_INTERNET
                    )
                    isOnline = connected
                    if (connected && (liveLoadFailed || (autoLiveEnabled && liveCloudUrl == null))) {
                        liveLoadFailed = false
                        isLiveShellReady = false
                        liveReloadKey++
                    }
                }
            }
        }
        if (cm != null) {
            runCatching {
                val req = NetworkRequest.Builder()
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .build()
                cm.registerNetworkCallback(req, callback)
            }
        }
        onDispose {
            if (cm != null) {
                runCatching { cm.unregisterNetworkCallback(callback) }
            }
        }
    }

    LaunchedEffect(isOnline, liveReloadKey) {
        val autoLaunchLive = repository.autoLiveCloudFlow.first()
        autoLiveEnabled = autoLaunchLive
        if (autoLaunchLive && isOnline) {
            val liveUrl = repository.resolveLiveWebUrl()
            if (liveUrl.isNotBlank() && (liveCloudUrl == null || liveLoadFailed || !isLiveShellReady)) {
                liveLoadFailed = false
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

    val showOfflineScreen = !isOnline || liveLoadFailed || (bootChecked && autoLiveEnabled && liveCloudUrl == null)
    val showNativeFallback = !showOfflineScreen && bootChecked && !autoLiveEnabled && liveCloudUrl == null
    val showLiveWebView = isOnline && !liveLoadFailed && liveCloudUrl != null && isLiveShellReady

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
                                if (isDeviceOnline(context)) {
                                    ExternalWebViewActivity.launch(context, site.name, site.url)
                                } else {
                                    isOnline = false
                                }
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
                                liveLoadFailed = false
                                liveCloudUrl = url
                                liveReloadKey++
                            }
                        )
                    }
                }
            }
        } else if (!showOfflineScreen) {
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

        if (isOnline && !liveLoadFailed) {
            liveCloudUrl?.let { cloudUrl ->
                key(liveReloadKey) {
                    WebViewScreen(
                        title = "Mexi",
                        initialUrl = cloudUrl,
                        isLiveShell = true,
                        isVisible = showLiveWebView,
                        modifier = Modifier.zIndex(if (showLiveWebView) 2f else 0f),
                        onPageReady = {
                            liveLoadFailed = false
                            isLiveShellReady = true
                        },
                        onOpenExternalSite = { appId, siteName, siteUrl, expiresAtMs, isPaid ->
                            if (isDeviceOnline(context)) {
                                ExternalWebViewActivity.launch(
                                    context = context,
                                    title = siteName,
                                    url = siteUrl,
                                    expiresAtMs = expiresAtMs,
                                    isPaid = isPaid,
                                    appId = appId
                                )
                            } else {
                                isOnline = false
                            }
                        },
                        onClose = {
                            isLiveShellReady = false
                            liveLoadFailed = true
                            liveCloudUrl = null
                        }
                    )
                }
            }
        }

        if (showOfflineScreen) {
            OfflineStatusScreen(
                modifier = Modifier
                    .fillMaxSize()
                    .zIndex(10f),
                onRetry = {
                    val connected = isDeviceOnline(context)
                    isOnline = connected
                    if (connected) {
                        liveLoadFailed = false
                        isLiveShellReady = false
                        liveCloudUrl = null
                        liveReloadKey++
                    }
                }
            )
        }
    }
}

@Composable
private fun OfflineStatusScreen(
    modifier: Modifier = Modifier,
    onRetry: () -> Unit
) {
    Box(
        modifier = modifier
            .background(Color(0xFF0A0C10))
            .padding(horizontal = 28.dp),
        contentAlignment = Alignment.Center
    ) {
        Column(
            modifier = Modifier.widthIn(max = 320.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            Surface(
                shape = CircleShape,
                color = Color(0xFF141824),
                modifier = Modifier.size(76.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = Icons.Rounded.WifiOff,
                        contentDescription = "Offline",
                        tint = Color(0xFFF87171),
                        modifier = Modifier.size(34.dp)
                    )
                }
            }

            Spacer(modifier = Modifier.height(20.dp))

            Text(
                text = "You're Offline",
                color = Color.White,
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold,
                textAlign = TextAlign.Center
            )

            Spacer(modifier = Modifier.height(8.dp))

            Text(
                text = "No internet connection detected. Turn on Wi-Fi or mobile data to use Mexi.",
                color = Color(0xFF94A3B8),
                fontSize = 14.sp,
                lineHeight = 20.sp,
                textAlign = TextAlign.Center
            )

            Spacer(modifier = Modifier.height(24.dp))

            Button(
                onClick = onRetry,
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = Color(0xFF5458F7),
                    contentColor = Color.White
                ),
                modifier = Modifier.height(48.dp)
            ) {
                Icon(
                    imageVector = Icons.Rounded.Refresh,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "Try Again",
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold
                )
            }
        }
    }
}
