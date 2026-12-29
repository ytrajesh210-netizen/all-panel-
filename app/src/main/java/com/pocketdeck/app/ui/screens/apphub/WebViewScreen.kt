package com.pocketdeck.app.ui.screens.apphub

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.google.android.gms.auth.api.signin.GoogleSignIn
import com.google.android.gms.auth.api.signin.GoogleSignInClient
import com.google.android.gms.auth.api.signin.GoogleSignInOptions
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.tasks.Task
import com.pocketdeck.app.BuildConfig
import org.json.JSONObject
import java.security.MessageDigest

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

@Suppress("DEPRECATION")
private fun Context.getAppSha1(): String {
    return try {
        val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            packageManager.getPackageInfo(
                packageName,
                PackageManager.GET_SIGNING_CERTIFICATES
            )
        } else {
            packageManager.getPackageInfo(packageName, PackageManager.GET_SIGNATURES)
        }
        val signatures = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            info.signingInfo?.apkContentsSigners
        } else {
            info.signatures
        }
        val certBytes = signatures?.firstOrNull()?.toByteArray() ?: return "unknown"
        MessageDigest.getInstance("SHA-1")
            .digest(certBytes)
            .joinToString(":") { "%02X".format(it) }
    } catch (_: Exception) {
        "unknown"
    }
}

private fun isNetworkAvailable(context: Context): Boolean {
    return runCatching {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return@runCatching true
        val network = cm.activeNetwork ?: return@runCatching false
        val caps = cm.getNetworkCapabilities(network) ?: return@runCatching false
        caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }.getOrDefault(true)
}

private fun parseBarColorHex(rawHex: String?, fallback: Int): Int {
    val clean = rawHex?.trim()?.trim('"').orEmpty()
    if (!Regex("^#[0-9A-Fa-f]{6}$").matches(clean)) return fallback
    return runCatching { android.graphics.Color.parseColor(clean) }.getOrDefault(fallback)
}

private fun isLightBarColor(colorInt: Int): Boolean {
    fun linearize(channel: Int): Double {
        val c = channel / 255.0
        return if (c <= 0.03928) c / 12.92 else Math.pow((c + 0.055) / 1.055, 2.4)
    }
    val lum = 0.2126 * linearize(android.graphics.Color.red(colorInt)) +
        0.7152 * linearize(android.graphics.Color.green(colorInt)) +
        0.0722 * linearize(android.graphics.Color.blue(colorInt))
    return lum > 0.40
}

private fun isTrustedMexiShellUrl(rawUrl: String?): Boolean {
    if (rawUrl.isNullOrBlank()) return false
    val uri = runCatching { Uri.parse(rawUrl) }.getOrNull() ?: return false
    val scheme = uri.scheme?.lowercase().orEmpty()
    val host = uri.host?.lowercase().orEmpty()
    if (scheme != "https" && !(scheme == "http" && (host == "localhost" || host == "127.0.0.1"))) {
        return false
    }
    return host == "ytrajesh210-netizen.github.io" ||
        host.endsWith(".run.app") ||
        host == "localhost" ||
        host == "127.0.0.1"
}

private const val MEXI_BAR_COLOR_SYNC_JS = """
(function() {
  try {
    function parseAnyColor(str) {
      if (!str) return null;
      var s = String(str).trim();
      if (!s || s === 'transparent' || s === 'none' || s === 'initial' || s === 'inherit') return null;
      var m = s.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,\/]\s*([\d.]+))?\s*\)/i);
      if (m) {
        var a = m[4] !== undefined ? parseFloat(m[4]) : 1;
        if (isNaN(a) || a < 0.15) return null;
        return [Math.round(parseFloat(m[1])), Math.round(parseFloat(m[2])), Math.round(parseFloat(m[3])), Math.min(1, a)];
      }
      var h6 = s.match(/#([0-9a-f]{6})\b/i);
      if (h6) {
        var v = h6[1];
        return [parseInt(v.slice(0,2),16), parseInt(v.slice(2,4),16), parseInt(v.slice(4,6),16), 1];
      }
      var h3 = s.match(/#([0-9a-f]{3})\b/i);
      if (h3) {
        var c = h3[1];
        return [parseInt(c[0]+c[0],16), parseInt(c[1]+c[1],16), parseInt(c[2]+c[2],16), 1];
      }
      return null;
    }
    function extractElColor(el) {
      var st = window.getComputedStyle(el);
      var bg = parseAnyColor(st.backgroundColor);
      if (bg) return bg;
      var bi = st.backgroundImage || '';
      if (bi.indexOf('gradient(') !== -1) {
        var gm = bi.match(/rgba?\([^)]+\)|#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/i);
        if (gm) {
          var gc = parseAnyColor(gm[0]);
          if (gc) return gc;
        }
      }
      return null;
    }
    function resolveEffectiveBg(startEl) {
      var layers = [];
      var cur = startEl;
      while (cur && cur.nodeType === 1) {
        var c = extractElColor(cur);
        if (c) {
          layers.push(c);
          if (c[3] >= 0.96) break;
        }
        cur = cur.parentElement;
      }
      if (!layers.length) return null;
      var out = [255, 255, 255];
      if (layers[layers.length - 1][3] >= 0.96) {
        var base = layers.pop();
        out = [base[0], base[1], base[2]];
      } else {
        var last = layers[layers.length - 1];
        out = [last[0], last[1], last[2]];
      }
      for (var i = layers.length - 1; i >= 0; i--) {
        var l = layers[i];
        var a = l[3];
        out = [
          Math.round(l[0] * a + out[0] * (1 - a)),
          Math.round(l[1] * a + out[1] * (1 - a)),
          Math.round(l[2] * a + out[2] * (1 - a))
        ];
      }
      return out;
    }
    function pickDominant(points) {
      var buckets = {};
      var bestKey = '';
      var bestCount = 0;
      for (var i = 0; i < points.length; i++) {
        var el = document.elementFromPoint(points[i][0], points[i][1]);
        if (!el) continue;
        var rgb = resolveEffectiveBg(el);
        if (!rgb) continue;
        var key = Math.round(rgb[0] / 8) + ',' + Math.round(rgb[1] / 8) + ',' + Math.round(rgb[2] / 8);
        if (!buckets[key]) buckets[key] = { count: 0, rgb: rgb };
        buckets[key].count++;
        if (buckets[key].count > bestCount) {
          bestCount = buckets[key].count;
          bestKey = key;
        }
      }
      return bestKey ? buckets[bestKey].rgb : null;
    }
    function toHex(rgb) {
      if (!rgb) return '';
      function p(n) { var h = Math.max(0, Math.min(255, n)).toString(16); return h.length === 1 ? '0' + h : h; }
      return ('#' + p(rgb[0]) + p(rgb[1]) + p(rgb[2])).toUpperCase();
    }
    var w = Math.max(1, window.innerWidth || 0);
    var h = Math.max(1, window.innerHeight || 0);
    var topRgb = pickDominant([
      [Math.round(w * 0.5), 4],
      [Math.round(w * 0.15), 4],
      [Math.round(w * 0.85), 4],
      [Math.round(w * 0.5), 14],
      [Math.round(w * 0.25), 14]
    ]);
    var botRgb = pickDominant([
      [Math.round(w * 0.5), Math.max(1, h - 4)],
      [Math.round(w * 0.2), Math.max(1, h - 4)],
      [Math.round(w * 0.8), Math.max(1, h - 4)]
    ]);
    var bodyRgb = (document.body && resolveEffectiveBg(document.body)) ||
      (document.documentElement && resolveEffectiveBg(document.documentElement)) || null;
    var meta = document.querySelector('meta[name="theme-color"]');
    var mc = meta && parseAnyColor(meta.getAttribute('content'));
    var metaHex = mc ? toHex([mc[0], mc[1], mc[2]]) : '';
    var topHex = toHex(topRgb) || metaHex || toHex(bodyRgb);
    var bottomHex = toHex(botRgb) || toHex(bodyRgb) || topHex;
    return JSON.stringify({ top: topHex, bottom: bottomHex });
  } catch (e) {
    return '';
  }
})();
"""

private class MexiJsBridge(
    private val mainHandler: Handler,
    private val isTrustedCaller: () -> Boolean,
    private val onOpenSite: (String, String, String, Long, Boolean) -> Unit,
    private val onCloseExternal: () -> Unit,
    private val onLogoutAllApps: () -> Unit,
    private val onStartGoogleSignIn: (String) -> Unit,
    private val onPrepareGoogleSignIn: (String) -> Unit,
    private val onSetSystemBars: (String, String) -> Unit,
    private val onStartInAppApkUpdate: (String) -> Unit,
    private val onInstallDownloadedApk: () -> Unit,
    private val onCancelInAppApkUpdate: () -> Unit,
    private val onNotifyAppUpdate: (String, String) -> Unit,
    private val onClearAppUpdateNotification: () -> Unit
) {
    private fun runIfTrusted(action: () -> Unit) {
        mainHandler.post {
            if (isTrustedCaller()) {
                action()
            }
        }
    }

    @JavascriptInterface
    fun openWebsite(name: String, url: String) {
        if (url.isBlank()) return
        runIfTrusted { onOpenSite("", name.ifBlank { url }, url, -1L, false) }
    }

    @JavascriptInterface
    fun openWebsiteWithExpiry(appId: String, name: String, url: String, expiresAtMs: Double) {
        if (url.isBlank()) return
        val exp = if (expiresAtMs.isFinite()) expiresAtMs.toLong() else -1L
        runIfTrusted { onOpenSite(appId, name.ifBlank { appId.ifBlank { url } }, url, exp, false) }
    }

    @JavascriptInterface
    fun openWebsiteWithExpiry(
        appId: String,
        name: String,
        url: String,
        expiresAtMs: Double,
        isPaid: Boolean
    ) {
        if (url.isBlank()) return
        val exp = if (expiresAtMs.isFinite()) expiresAtMs.toLong() else -1L
        runIfTrusted { onOpenSite(appId, name.ifBlank { appId.ifBlank { url } }, url, exp, isPaid) }
    }

    @JavascriptInterface
    fun closeExternalWebView() {
        runIfTrusted { onCloseExternal() }
    }

    @JavascriptInterface
    fun logoutAllApps() {
        runIfTrusted { onLogoutAllApps() }
    }

    @JavascriptInterface
    fun closeLiveShell() {
        runIfTrusted { onCloseExternal() }
    }

    @JavascriptInterface
    fun startGoogleSignIn(webClientId: String) {
        runIfTrusted { onStartGoogleSignIn(webClientId) }
    }

    @JavascriptInterface
    fun prepareGoogleSignIn(webClientId: String) {
        runIfTrusted { onPrepareGoogleSignIn(webClientId) }
    }

    @JavascriptInterface
    fun openExternalUrl(url: String) {
        if (url.isBlank()) return
        runIfTrusted { onOpenSite("", "External", url, -1L, false) }
    }

    @JavascriptInterface
    fun startInAppApkUpdate(url: String) {
        if (url.isBlank()) return
        runIfTrusted { onStartInAppApkUpdate(url) }
    }

    @JavascriptInterface
    fun installDownloadedApk() {
        runIfTrusted { onInstallDownloadedApk() }
    }

    @JavascriptInterface
    fun cancelInAppApkUpdate() {
        runIfTrusted { onCancelInAppApkUpdate() }
    }

    @JavascriptInterface
    fun notifyAppUpdate(version: String, message: String) {
        if (version.isBlank()) return
        runIfTrusted { onNotifyAppUpdate(version, message) }
    }

    @JavascriptInterface
    fun clearAppUpdateNotification() {
        runIfTrusted { onClearAppUpdateNotification() }
    }

    @JavascriptInterface
    fun getAppVersionName(): String = BuildConfig.VERSION_NAME

    @JavascriptInterface
    fun getAppVersionCode(): Int = BuildConfig.VERSION_CODE

    @JavascriptInterface
    fun setSystemBars(topHex: String, bottomHex: String) {
        runIfTrusted { onSetSystemBars(topHex, bottomHex) }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun WebViewScreen(
    title: String,
    initialUrl: String,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
    isLiveShell: Boolean = false,
    isVisible: Boolean = true,
    onPageReady: (() -> Unit)? = null,
    onOpenExternalSite: ((appId: String, name: String, url: String, expiresAtMs: Long, isPaid: Boolean) -> Unit)? = null
) {
    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    var loadProgress by remember { mutableIntStateOf(0) }
    var isLoading by remember { mutableStateOf(true) }
    var canWebViewGoBack by remember { mutableStateOf(false) }
    var hasReportedReady by remember { mutableStateOf(false) }
    var cachedGoogleClient by remember { mutableStateOf<GoogleSignInClient?>(null) }
    var cachedClientId by remember { mutableStateOf<String?>(null) }
    var preSignOutTask by remember { mutableStateOf<Task<Void>?>(null) }
    var pendingPermissionRequest by remember { mutableStateOf<PermissionRequest?>(null) }
    var pendingGeolocationCallback by remember { mutableStateOf<GeolocationPermissions.Callback?>(null) }
    var pendingGeolocationOrigin by remember { mutableStateOf<String?>(null) }
    var pendingFilePathCallback by remember { mutableStateOf<ValueCallback<Array<Uri>>?>(null) }
    var pendingFileChooserParams by remember { mutableStateOf<WebChromeClient.FileChooserParams?>(null) }
    var pendingCameraCapture by remember { mutableStateOf<PendingCameraCapture?>(null) }
    var customVideoView by remember { mutableStateOf<View?>(null) }
    var customVideoCallback by remember { mutableStateOf<WebChromeClient.CustomViewCallback?>(null) }
    var webContainerRef by remember { mutableStateOf<FrameLayout?>(null) }
    var pendingUpdateNotif by remember { mutableStateOf<Pair<String, String>?>(null) }
    var hasAskedNotifPermission by remember { mutableStateOf(false) }
    val lifecycleOwner = LocalLifecycleOwner.current
    val composeContext = LocalContext.current
    val fixedBarColor = 0xFF0A0C10.toInt()
    val topBarColorInt = fixedBarColor
    val bottomBarColorInt = fixedBarColor

    val syncBarColorsFromPage: (WebView?) -> Unit = { _ -> }

    LaunchedEffect(isVisible) {
        if (!isVisible) return@LaunchedEffect
        val activity = composeContext.findActivity() ?: return@LaunchedEffect
        activity.window.decorView.setBackgroundColor(fixedBarColor)
        val controller = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
        controller.isAppearanceLightStatusBars = false
        controller.isAppearanceLightNavigationBars = false
    }

    val grantAvailableMediaResources: (PermissionRequest) -> Unit = { request ->
        val granted = mutableListOf<String>()
        for (resource in request.resources) {
            when (resource) {
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                    if (ContextCompat.checkSelfPermission(composeContext, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                        granted.add(resource)
                    }
                }
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                    if (ContextCompat.checkSelfPermission(composeContext, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        granted.add(resource)
                    }
                }
                PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID,
                PermissionRequest.RESOURCE_MIDI_SYSEX -> {
                    granted.add(resource)
                }
            }
        }
        if (granted.isNotEmpty()) {
            runCatching { request.grant(granted.toTypedArray()) }
        } else {
            runCatching { request.deny() }
        }
    }

    val mediaPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestMultiplePermissions()
    ) {
        val req = pendingPermissionRequest
        pendingPermissionRequest = null
        if (req != null) {
            grantAvailableMediaResources(req)
        }
    }

    val notificationPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        val payload = pendingUpdateNotif
        pendingUpdateNotif = null
        if (granted && payload != null) {
            InAppApkUpdater.showUpdateNotification(composeContext, payload.first, payload.second)
        }
    }

    val locationPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        val callback = pendingGeolocationCallback
        val origin = pendingGeolocationOrigin
        pendingGeolocationCallback = null
        pendingGeolocationOrigin = null
        if (callback != null && origin != null) {
            val fineGranted = results[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
                ContextCompat.checkSelfPermission(composeContext, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            val coarseGranted = results[Manifest.permission.ACCESS_COARSE_LOCATION] == true ||
                ContextCompat.checkSelfPermission(composeContext, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
            runCatching { callback.invoke(origin, fineGranted || coarseGranted, false) }
        }
    }

    val fileChooserLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = pendingFilePathCallback
        val capture = pendingCameraCapture
        pendingFilePathCallback = null
        pendingFileChooserParams = null
        pendingCameraCapture = null
        if (callback != null) {
            val uris = WebViewPlatformSupport.resolveFileChooserResult(
                resultCode = result.resultCode,
                data = result.data,
                pendingCamera = capture
            )
            callback.onReceiveValue(uris)
        }
    }

    val launchFileChooserWithCamera: (WebChromeClient.FileChooserParams?, Boolean) -> Boolean = { params, preferCameraOnly ->
        val isVideo = WebViewPlatformSupport.acceptsVideoOnly(params)
        val allowCamera = WebViewPlatformSupport.isCameraGranted(composeContext) &&
            (isVideo || WebViewPlatformSupport.acceptsImageOrAny(params))
        val capture = if (allowCamera) {
            WebViewPlatformSupport.createCameraCapture(composeContext, isVideo)
        } else {
            null
        }
        pendingCameraCapture = capture
        val chooserIntent = WebViewPlatformSupport.buildFileChooserIntent(
            context = composeContext,
            params = params,
            pendingCamera = capture,
            preferCameraOnly = preferCameraOnly && capture != null
        )
        try {
            fileChooserLauncher.launch(chooserIntent)
            true
        } catch (_: Exception) {
            pendingFilePathCallback?.onReceiveValue(null)
            pendingFilePathCallback = null
            pendingFileChooserParams = null
            pendingCameraCapture = null
            false
        }
    }

    val captureCameraPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        val callback = pendingFilePathCallback
        val params = pendingFileChooserParams
        if (callback == null) return@rememberLauncherForActivityResult
        launchFileChooserWithCamera(params, granted && params?.isCaptureEnabled == true)
    }

    val exitFullscreenVideo: () -> Unit = {
        val view = customVideoView
        val cb = customVideoCallback
        customVideoView = null
        customVideoCallback = null
        if (view != null) {
            runCatching { (view.parent as? ViewGroup)?.removeView(view) }
            runCatching { view.keepScreenOn = false }
        }
        runCatching { cb?.onCustomViewHidden() }
        composeContext.findActivity()?.let { act ->
            val ctrl = WindowCompat.getInsetsController(act.window, act.window.decorView)
            ctrl.show(WindowInsetsCompat.Type.systemBars())
        }
    }

    val getOrCreateGoogleClient: (Activity, String) -> GoogleSignInClient = { activity, clientId ->
        val existing = cachedGoogleClient
        if (existing != null && cachedClientId == clientId) {
            existing
        } else {
            val gso = GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
                .requestIdToken(clientId)
                .requestEmail()
                .build()
            GoogleSignIn.getClient(activity, gso).also { created ->
                cachedGoogleClient = created
                cachedClientId = clientId
            }
        }
    }

    val dispatchGoogleAuthResult: (String?, String?) -> Unit = { idToken, errorMsg ->
        val tokenLiteral = if (idToken != null) JSONObject.quote(idToken) else "null"
        val errorLiteral = if (errorMsg != null) JSONObject.quote(errorMsg) else "null"
        webViewRef?.evaluateJavascript(
            "window.__mexiResolveGoogleAuth && window.__mexiResolveGoogleAuth($tokenLiteral, $errorLiteral);",
            null
        )
    }

    val googleSignInLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val task = GoogleSignIn.getSignedInAccountFromIntent(result.data)
        try {
            val account = task.getResult(ApiException::class.java)
            val idToken = account?.idToken
            if (!idToken.isNullOrBlank()) {
                dispatchGoogleAuthResult(idToken, null)
            } else {
                dispatchGoogleAuthResult(null, "missing_id_token")
            }
        } catch (e: ApiException) {
            if (e.statusCode == 12501 || result.resultCode == Activity.RESULT_CANCELED) {
                cachedGoogleClient?.let { client ->
                    preSignOutTask = client.signOut()
                }
            }
            val sha1 = webViewRef?.context?.getAppSha1() ?: "unknown"
            dispatchGoogleAuthResult(
                null,
                "gms_error:${e.statusCode}|rc=${result.resultCode}|sha1=$sha1|${e.message ?: ""}"
            )
        } catch (e: Exception) {
            val sha1 = webViewRef?.context?.getAppSha1() ?: "unknown"
            dispatchGoogleAuthResult(
                null,
                "gms_error:ex|rc=${result.resultCode}|sha1=$sha1|${e.message ?: "google_signin_failed"}"
            )
        }
    }

    val prepareGoogleSignIn: (String) -> Unit = { rawClientId ->
        val clientId = rawClientId.trim()
        val activity = webViewRef?.context?.findActivity()
        if (clientId.isNotEmpty() && activity != null) {
            val googleClient = getOrCreateGoogleClient(activity, clientId)
            val currentTask = preSignOutTask
            if (currentTask == null || currentTask.isComplete) {
                preSignOutTask = googleClient.signOut()
            }
        }
    }

    val launchGoogleSignIn: (String) -> Unit = { rawClientId ->
        val clientId = rawClientId.trim()
        val activity = webViewRef?.context?.findActivity()
        if (clientId.isEmpty()) {
            dispatchGoogleAuthResult(null, "missing_web_client_id")
        } else if (activity == null) {
            dispatchGoogleAuthResult(null, "no_activity_context")
        } else {
            val googleClient = getOrCreateGoogleClient(activity, clientId)
            val pendingTask = preSignOutTask
            preSignOutTask = null
            if (pendingTask != null && pendingTask.isComplete) {
                googleSignInLauncher.launch(googleClient.signInIntent)
            } else if (pendingTask != null) {
                pendingTask.addOnCompleteListener(activity) {
                    googleSignInLauncher.launch(googleClient.signInIntent)
                }
            } else {
                googleClient.signOut().addOnCompleteListener(activity) {
                    googleSignInLauncher.launch(googleClient.signInIntent)
                }
            }
        }
    }

    val handleBackNavigation: () -> Unit = {
        if (customVideoView != null) {
            exitFullscreenVideo()
        } else {
            val webView = webViewRef
            if (webView != null && webView.canGoBack()) {
                webView.goBack()
            } else {
                onClose()
            }
        }
    }

    BackHandler(enabled = isVisible && (customVideoView != null || !isLiveShell || canWebViewGoBack)) {
        handleBackNavigation()
    }

    DisposableEffect(lifecycleOwner, isLiveShell, composeContext) {
        val appLogoutReceiver = if (isLiveShell) {
            object : BroadcastReceiver() {
                override fun onReceive(ctx: Context?, intent: Intent?) {
                    if (intent?.action == ExternalWebViewActivity.ACTION_APP_LOGOUT) {
                        val appId = intent.getStringExtra(ExternalWebViewActivity.EXTRA_APP_ID).orEmpty()
                        if (appId.isNotBlank()) {
                            webViewRef?.evaluateJavascript(
                                "window.__mexiLockApp && window.__mexiLockApp(${JSONObject.quote(appId)});",
                                null
                            )
                        }
                    }
                }
            }.also { receiver ->
                ContextCompat.registerReceiver(
                    composeContext,
                    receiver,
                    IntentFilter(ExternalWebViewActivity.ACTION_APP_LOGOUT),
                    ContextCompat.RECEIVER_NOT_EXPORTED
                )
            }
        } else {
            null
        }

        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME && isLiveShell) {
                webViewRef?.let { wv ->
                    wv.settings.cacheMode = if (isNetworkAvailable(composeContext)) {
                        WebSettings.LOAD_NO_CACHE
                    } else {
                        WebSettings.LOAD_CACHE_ELSE_NETWORK
                    }
                    wv.evaluateJavascript(
                        "window.__mexiSyncNow && window.__mexiSyncNow();",
                        null
                    )
                    syncBarColorsFromPage(wv)
                    InAppApkUpdater.onHostResume(composeContext) { event ->
                        val payload = JSONObject().apply {
                            put("state", event.state)
                            put("progress", event.progress)
                            put("downloadedBytes", event.downloadedBytes)
                            put("totalBytes", event.totalBytes)
                            put("message", event.message)
                        }
                        wv.evaluateJavascript(
                            "window.__mexiOnApkUpdateState && window.__mexiOnApkUpdateState($payload);",
                            null
                        )
                    }
                }
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            if (appLogoutReceiver != null) {
                runCatching { composeContext.unregisterReceiver(appLogoutReceiver) }
            }
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            pendingPermissionRequest?.let { req ->
                runCatching { req.deny() }
            }
            pendingPermissionRequest = null
            val geoCb = pendingGeolocationCallback
            val geoOrigin = pendingGeolocationOrigin
            if (geoCb != null && geoOrigin != null) {
                runCatching { geoCb.invoke(geoOrigin, false, false) }
            }
            pendingGeolocationCallback = null
            pendingGeolocationOrigin = null
            exitFullscreenVideo()
            pendingFilePathCallback?.onReceiveValue(null)
            pendingFilePathCallback = null
            pendingFileChooserParams = null
            pendingCameraCapture = null
            webContainerRef = null
            webViewRef?.let { view ->
                (view.parent as? ViewGroup)?.let { parent ->
                    ViewCompat.setOnApplyWindowInsetsListener(parent, null)
                }
                ViewCompat.setOnApplyWindowInsetsListener(view, null)
                runCatching { view.removeJavascriptInterface("MexiNative") }
                view.destroy()
            }
        }
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .then(
                if (isVisible) {
                    Modifier
                        .background(Color(topBarColorInt))
                        .windowInsetsPadding(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal))
                } else {
                    Modifier
                }
            )
    ) {
        if (isVisible) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(Color(topBarColorInt))
                    .windowInsetsPadding(
                        WindowInsets.statusBars
                            .union(WindowInsets.displayCutout)
                            .only(WindowInsetsSides.Top)
                    )
            )
        }
        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
        ) {
            AndroidView(
                modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                val container = FrameLayout(ctx).apply {
                    layoutParams = ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                    visibility = if (isVisible) View.VISIBLE else View.GONE
                    isFocusable = false
                    isFocusableInTouchMode = false
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        defaultFocusHighlightEnabled = false
                    }
                    descendantFocusability = ViewGroup.FOCUS_AFTER_DESCENDANTS
                }
                val webView = WebView(ctx).apply {
                    layoutParams = FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT,
                        FrameLayout.LayoutParams.MATCH_PARENT
                    )
                    visibility = if (isVisible) View.VISIBLE else View.GONE
                    isFocusable = isVisible
                    isFocusableInTouchMode = isVisible
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        defaultFocusHighlightEnabled = false
                    }
                    descendantFocusability = ViewGroup.FOCUS_AFTER_DESCENDANTS
                    setOnTouchListener { view, event ->
                        if (event.action == MotionEvent.ACTION_DOWN) {
                            if (!view.isFocusable) {
                                view.isFocusable = true
                            }
                            if (!view.isFocusableInTouchMode) {
                                view.isFocusableInTouchMode = true
                            }
                            if (!view.hasFocus()) {
                                view.requestFocus()
                            }
                        }
                        false
                    }
                    setBackgroundColor(if (isLiveShell) 0xFF0A0C10.toInt() else android.graphics.Color.WHITE)
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = true
                    settings.databaseEnabled = true
                    settings.useWideViewPort = true
                    settings.loadWithOverviewMode = true
                    settings.setSupportZoom(!isLiveShell)
                    settings.builtInZoomControls = !isLiveShell
                    settings.displayZoomControls = false
                    settings.cacheMode = if (isLiveShell) {
                        if (isNetworkAvailable(ctx)) {
                            WebSettings.LOAD_NO_CACHE
                        } else {
                            WebSettings.LOAD_CACHE_ELSE_NETWORK
                        }
                    } else {
                        WebSettings.LOAD_DEFAULT
                    }
                    settings.javaScriptCanOpenWindowsAutomatically = true
                    settings.setSupportMultipleWindows(false)
                    settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                    settings.mediaPlaybackRequiresUserGesture = false
                    settings.setGeolocationEnabled(true)
                    settings.allowFileAccess = false
                    settings.allowContentAccess = true
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        settings.safeBrowsingEnabled = true
                    }
                    settings.userAgentString = settings.userAgentString
                        .replace("; wv", "")
                        .replace(Regex("Version/\\d+\\.\\d+\\s*"), "")
                    val currentWebView = this
                    CookieManager.getInstance().apply {
                        setAcceptCookie(true)
                        setAcceptThirdPartyCookies(currentWebView, true)
                    }

                    if (isLiveShell) {
                        addJavascriptInterface(
                            MexiJsBridge(
                                mainHandler = Handler(Looper.getMainLooper()),
                                isTrustedCaller = { isTrustedMexiShellUrl(currentWebView.url) },
                                onOpenSite = { appId, siteName, siteUrl, expiresAtMs, isPaid ->
                                    if (siteName == "External") {
                                        runCatching {
                                            WebViewPlatformSupport.openExternalUri(ctx, Uri.parse(siteUrl))
                                        }
                                    } else {
                                        val targetScheme = runCatching { Uri.parse(siteUrl).scheme?.lowercase() }.getOrNull().orEmpty()
                                        if (targetScheme == "https") {
                                            onOpenExternalSite?.invoke(appId, siteName, siteUrl, expiresAtMs, isPaid)
                                        }
                                    }
                                },
                                onCloseExternal = {
                                    ctx.sendBroadcast(
                                        Intent(ExternalWebViewActivity.ACTION_FORCE_CLOSE).apply {
                                            setPackage(ctx.packageName)
                                        }
                                    )
                                },
                                onLogoutAllApps = {
                                    val prefs = ctx.getSharedPreferences(
                                        ExternalWebViewActivity.PREFS_SESSIONS,
                                        Context.MODE_PRIVATE
                                    )
                                    val nextGen = prefs.getLong(ExternalWebViewActivity.KEY_LOGOUT_GEN, 0L) + 1L
                                    prefs.edit().putLong(ExternalWebViewActivity.KEY_LOGOUT_GEN, nextGen).apply()

                                    ctx.sendBroadcast(
                                        Intent(ExternalWebViewActivity.ACTION_FORCE_CLOSE).apply {
                                            setPackage(ctx.packageName)
                                            putExtra(ExternalWebViewActivity.EXTRA_CLEAR_SESSION, true)
                                        }
                                    )

                                    runCatching {
                                        val cm = CookieManager.getInstance()
                                        cm.removeAllCookies(null)
                                        cm.flush()
                                    }

                                    val shellOrigin = runCatching {
                                        val u = Uri.parse(currentWebView.url ?: initialUrl)
                                        val scheme = u.scheme ?: ""
                                        val host = u.host ?: ""
                                        if (scheme.isNotBlank() && host.isNotBlank()) "$scheme://$host" else ""
                                    }.getOrDefault("")

                                    runCatching {
                                        val ws = WebStorage.getInstance()
                                        ws.getOrigins { origins ->
                                            origins?.keys?.forEach { rawKey ->
                                                val originKey = rawKey as? String ?: return@forEach
                                                val cleanOrigin = originKey.trimEnd('/')
                                                if (shellOrigin.isBlank() || !cleanOrigin.equals(shellOrigin, ignoreCase = true)) {
                                                    ws.deleteOrigin(originKey)
                                                }
                                            }
                                        }
                                    }
                                    runCatching { currentWebView.clearCache(true) }
                                },
                                onStartGoogleSignIn = launchGoogleSignIn,
                                onPrepareGoogleSignIn = prepareGoogleSignIn,
                                onSetSystemBars = { _, _ -> },
                                onStartInAppApkUpdate = { updateUrl ->
                                    InAppApkUpdater.startDownloadAndInstall(ctx, updateUrl) { event ->
                                        val payload = JSONObject().apply {
                                            put("state", event.state)
                                            put("progress", event.progress)
                                            put("downloadedBytes", event.downloadedBytes)
                                            put("totalBytes", event.totalBytes)
                                            put("message", event.message)
                                        }
                                        currentWebView.evaluateJavascript(
                                            "window.__mexiOnApkUpdateState && window.__mexiOnApkUpdateState($payload);",
                                            null
                                        )
                                    }
                                },
                                onInstallDownloadedApk = {
                                    InAppApkUpdater.installReadyApk(ctx) { event ->
                                        val payload = JSONObject().apply {
                                            put("state", event.state)
                                            put("progress", event.progress)
                                            put("downloadedBytes", event.downloadedBytes)
                                            put("totalBytes", event.totalBytes)
                                            put("message", event.message)
                                        }
                                        currentWebView.evaluateJavascript(
                                            "window.__mexiOnApkUpdateState && window.__mexiOnApkUpdateState($payload);",
                                            null
                                        )
                                    }
                                },
                                onCancelInAppApkUpdate = {
                                    InAppApkUpdater.cancelDownload()
                                },
                                onNotifyAppUpdate = { version, message ->
                                    val shown = InAppApkUpdater.showUpdateNotification(ctx, version, message)
                                    if (!shown && !hasAskedNotifPermission && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                                        hasAskedNotifPermission = true
                                        pendingUpdateNotif = version to message
                                        runCatching {
                                            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                                        }
                                    }
                                },
                                onClearAppUpdateNotification = {
                                    InAppApkUpdater.clearUpdateNotification(ctx)
                                }
                            ),
                            "MexiNative"
                        )
                    }

                    webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(
                            view: WebView?,
                            request: WebResourceRequest?
                        ): Boolean {
                            val targetUri = request?.url ?: return false
                            val scheme = targetUri.scheme?.lowercase()
                            val host = targetUri.host?.lowercase() ?: ""
                            val isWhatsappHttp = (scheme == "http" || scheme == "https") &&
                                (host == "wa.me" || host == "api.whatsapp.com" || host == "chat.whatsapp.com")
                            if ((scheme == "http" || scheme == "https") && !isWhatsappHttp) {
                                // Keep the privileged live shell strictly on trusted Mexi/Google auth origins
                                val isAllowedAuthHost = host == "accounts.google.com" ||
                                    host.endsWith(".firebaseapp.com") ||
                                    host.endsWith(".googleapis.com") ||
                                    host == "apis.google.com"
                                if (isLiveShell && request.isForMainFrame && !isTrustedMexiShellUrl(targetUri.toString()) && !isAllowedAuthHost) {
                                    if (scheme == "https") {
                                        onOpenExternalSite?.invoke("", host.ifBlank { "External" }, targetUri.toString(), -1L, false)
                                    } else {
                                        WebViewPlatformSupport.openExternalUri(ctx, targetUri)
                                    }
                                    return true
                                }
                                return false
                            }
                            WebViewPlatformSupport.openExternalUri(ctx, targetUri)
                            return true
                        }

                        override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                            isLoading = true
                            canWebViewGoBack = view?.canGoBack() == true
                        }

                        override fun onPageCommitVisible(view: WebView?, url: String?) {
                            super.onPageCommitVisible(view, url)
                            if (!hasReportedReady && !url.isNullOrBlank() && url != "about:blank") {
                                hasReportedReady = true
                                onPageReady?.invoke()
                            }
                            syncBarColorsFromPage(view)
                        }

                        override fun onPageFinished(view: WebView?, url: String?) {
                            isLoading = false
                            canWebViewGoBack = view?.canGoBack() == true
                            if (!hasReportedReady && !url.isNullOrBlank() && url != "about:blank") {
                                hasReportedReady = true
                                onPageReady?.invoke()
                            }
                            syncBarColorsFromPage(view)
                            view?.postDelayed({ syncBarColorsFromPage(view) }, 350L)
                        }

                        override fun doUpdateVisitedHistory(
                            view: WebView?,
                            url: String?,
                            isReload: Boolean
                        ) {
                            super.doUpdateVisitedHistory(view, url, isReload)
                            canWebViewGoBack = view?.canGoBack() == true
                            syncBarColorsFromPage(view)
                        }

                        override fun onReceivedError(
                            view: WebView?,
                            request: WebResourceRequest?,
                            error: WebResourceError?
                        ) {
                            super.onReceivedError(view, request, error)
                            if (isLiveShell && !hasReportedReady && request?.isForMainFrame == true) {
                                onClose()
                            }
                        }

                        override fun onReceivedHttpError(
                            view: WebView?,
                            request: WebResourceRequest?,
                            errorResponse: WebResourceResponse?
                        ) {
                            super.onReceivedHttpError(view, request, errorResponse)
                            val status = errorResponse?.statusCode ?: 0
                            if (isLiveShell && !hasReportedReady && request?.isForMainFrame == true && status >= 400) {
                                onClose()
                            }
                        }
                    }

                    webChromeClient = object : WebChromeClient() {
                        override fun onProgressChanged(view: WebView?, newProgress: Int) {
                            loadProgress = newProgress
                            if (newProgress >= 100) isLoading = false
                        }

                        override fun onPermissionRequest(request: PermissionRequest?) {
                            if (request == null) return
                            Handler(Looper.getMainLooper()).post {
                                val missing = mutableListOf<String>()
                                for (res in request.resources) {
                                    when (res) {
                                        PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                                            if (ContextCompat.checkSelfPermission(composeContext, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                                                missing.add(Manifest.permission.CAMERA)
                                            }
                                        }
                                        PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                                            if (ContextCompat.checkSelfPermission(composeContext, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                                                missing.add(Manifest.permission.RECORD_AUDIO)
                                            }
                                        }
                                    }
                                }
                                if (missing.isEmpty()) {
                                    grantAvailableMediaResources(request)
                                } else {
                                    pendingPermissionRequest?.let { oldReq ->
                                        runCatching { oldReq.deny() }
                                    }
                                    pendingPermissionRequest = request
                                    mediaPermissionLauncher.launch(missing.distinct().toTypedArray())
                                }
                            }
                        }

                        override fun onPermissionRequestCanceled(request: PermissionRequest?) {
                            if (pendingPermissionRequest === request) {
                                pendingPermissionRequest = null
                            }
                        }

                        override fun onGeolocationPermissionsShowPrompt(
                            origin: String?,
                            callback: GeolocationPermissions.Callback?
                        ) {
                            if (origin.isNullOrBlank() || callback == null) return
                            Handler(Looper.getMainLooper()).post {
                                val hasFine = ContextCompat.checkSelfPermission(composeContext, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                                val hasCoarse = ContextCompat.checkSelfPermission(composeContext, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
                                if (hasFine || hasCoarse) {
                                    runCatching { callback.invoke(origin, true, false) }
                                } else {
                                    val prevCb = pendingGeolocationCallback
                                    val prevOrigin = pendingGeolocationOrigin
                                    if (prevCb != null && prevOrigin != null) {
                                        runCatching { prevCb.invoke(prevOrigin, false, false) }
                                    }
                                    pendingGeolocationCallback = callback
                                    pendingGeolocationOrigin = origin
                                    locationPermissionLauncher.launch(
                                        arrayOf(
                                            Manifest.permission.ACCESS_FINE_LOCATION,
                                            Manifest.permission.ACCESS_COARSE_LOCATION
                                        )
                                    )
                                }
                            }
                        }

                        override fun onGeolocationPermissionsHidePrompt() {
                            pendingGeolocationCallback = null
                            pendingGeolocationOrigin = null
                        }

                        override fun onShowCustomView(
                            view: View?,
                            callback: CustomViewCallback?
                        ) {
                            if (view == null) return
                            if (customVideoView != null) {
                                runCatching { callback?.onCustomViewHidden() }
                                return
                            }
                            customVideoView = view
                            customVideoCallback = callback
                            view.keepScreenOn = true
                            val act = composeContext.findActivity()
                            val decor = act?.window?.decorView as? ViewGroup
                            if (decor != null) {
                                view.setBackgroundColor(android.graphics.Color.BLACK)
                                decor.addView(
                                    view,
                                    ViewGroup.LayoutParams(
                                        ViewGroup.LayoutParams.MATCH_PARENT,
                                        ViewGroup.LayoutParams.MATCH_PARENT
                                    )
                                )
                                val ctrl = WindowCompat.getInsetsController(act.window, act.window.decorView)
                                ctrl.systemBarsBehavior =
                                    androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                                ctrl.hide(WindowInsetsCompat.Type.systemBars())
                            } else {
                                webContainerRef?.addView(
                                    view,
                                    FrameLayout.LayoutParams(
                                        FrameLayout.LayoutParams.MATCH_PARENT,
                                        FrameLayout.LayoutParams.MATCH_PARENT
                                    )
                                )
                            }
                        }

                        override fun onHideCustomView() {
                            exitFullscreenVideo()
                        }

                        override fun onShowFileChooser(
                            webView: WebView?,
                            filePathCallback: ValueCallback<Array<Uri>>?,
                            fileChooserParams: FileChooserParams?
                        ): Boolean {
                            pendingFilePathCallback?.onReceiveValue(null)
                            val callback = filePathCallback ?: return false
                            pendingFilePathCallback = callback
                            pendingFileChooserParams = fileChooserParams
                            val wantsCamera = fileChooserParams?.isCaptureEnabled == true ||
                                WebViewPlatformSupport.acceptsImageOrAny(fileChooserParams) ||
                                WebViewPlatformSupport.acceptsVideoOnly(fileChooserParams)
                            if (wantsCamera && !WebViewPlatformSupport.isCameraGranted(composeContext)) {
                                if (fileChooserParams?.isCaptureEnabled == true) {
                                    captureCameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                                    return true
                                }
                            }
                            return launchFileChooserWithCamera(
                                fileChooserParams,
                                fileChooserParams?.isCaptureEnabled == true
                            )
                        }
                    }

                    WebViewPlatformSupport.attachDownloadListener(ctx, this)

                    if (isLiveShell && isNetworkAvailable(ctx)) {
                        loadUrl(initialUrl, mapOf("Cache-Control" to "no-cache"))
                    } else {
                        loadUrl(initialUrl)
                    }
                }
                webContainerRef = container
                container.addView(webView)
                ViewCompat.setOnApplyWindowInsetsListener(webView) { _, insets ->
                    WindowInsetsCompat.Builder(insets)
                        .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                        .build()
                }
                if (isLiveShell) {
                    var lastImeDp = -1
                    ViewCompat.setOnApplyWindowInsetsListener(container) { v, insets ->
                        val imeBottom = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
                        val sysBottom = insets.getInsets(WindowInsetsCompat.Type.systemBars()).bottom
                        val overlapPx = (imeBottom - sysBottom).coerceAtLeast(0)
                        val density = v.resources.displayMetrics.density
                        val overlapDp = if (density > 0f) (overlapPx / density).toInt() else 0
                        if (overlapDp != lastImeDp) {
                            lastImeDp = overlapDp
                            webView.post {
                                webView.evaluateJavascript(
                                    "window.__mexiSetImeBottom && window.__mexiSetImeBottom($overlapDp);",
                                    null
                                )
                            }
                        }
                        WindowInsetsCompat.Builder(insets)
                            .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                            .build()
                    }
                }
                webViewRef = webView
                container
            },
            update = { container ->
                val view = container.getChildAt(0) as? WebView ?: return@AndroidView
                if (webViewRef !== view) {
                    webViewRef = view
                }
                val targetVisibility = if (isVisible) View.VISIBLE else View.GONE
                if (container.visibility != targetVisibility) {
                    container.visibility = targetVisibility
                }
                if (view.visibility != targetVisibility) {
                    view.visibility = targetVisibility
                }
                if (view.isFocusable != isVisible) {
                    view.isFocusable = isVisible
                }
                if (view.isFocusableInTouchMode != isVisible) {
                    view.isFocusableInTouchMode = isVisible
                }
                if (!isVisible && view.hasFocus()) {
                    view.clearFocus()
                }
            }
        )

        // Left & right side-edge swipe fallback so swiping inward always returns to App Hub
        if (isVisible && (!isLiveShell || canWebViewGoBack)) {
            Box(
                modifier = Modifier
                    .align(Alignment.CenterStart)
                    .fillMaxHeight()
                    .width(18.dp)
                    .pointerInput(Unit) {
                        var dragSum = 0f
                        var triggered = false
                        detectHorizontalDragGestures(
                            onDragStart = {
                                dragSum = 0f
                                triggered = false
                            },
                            onHorizontalDrag = { _, dragAmount ->
                                dragSum += dragAmount
                                if (!triggered && dragSum > 40f) {
                                    triggered = true
                                    handleBackNavigation()
                                }
                            }
                        )
                    }
            )

            Box(
                modifier = Modifier
                    .align(Alignment.CenterEnd)
                    .fillMaxHeight()
                    .width(18.dp)
                    .pointerInput(Unit) {
                        var dragSum = 0f
                        var triggered = false
                        detectHorizontalDragGestures(
                            onDragStart = {
                                dragSum = 0f
                                triggered = false
                            },
                            onHorizontalDrag = { _, dragAmount ->
                                dragSum += dragAmount
                                if (!triggered && dragSum < -40f) {
                                    triggered = true
                                    handleBackNavigation()
                                }
                            }
                        )
                    }
            )
        }

        if (!isLiveShell && isLoading && loadProgress in 1..99) {
            LinearProgressIndicator(
                progress = { loadProgress / 100f },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(2.dp)
                    .align(Alignment.TopCenter),
                color = MaterialTheme.colorScheme.primary
            )
        }
        }
        if (isVisible) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(Color(bottomBarColorInt))
                    .windowInsetsPadding(
                        WindowInsets.navigationBars.only(WindowInsetsSides.Bottom)
                    )
            )
        }
    }
}
