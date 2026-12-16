package com.pocketdeck.app.ui.screens.apphub

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.google.android.gms.auth.api.signin.GoogleSignIn
import com.google.android.gms.auth.api.signin.GoogleSignInOptions
import com.google.android.gms.common.api.ApiException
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

private class MexiJsBridge(
    private val mainHandler: Handler,
    private val onOpenSite: (String, String) -> Unit,
    private val onCloseShell: () -> Unit,
    private val onStartGoogleSignIn: (String) -> Unit
) {
    @JavascriptInterface
    fun openWebsite(name: String, url: String) {
        if (url.isBlank()) return
        mainHandler.post { onOpenSite(name.ifBlank { url }, url) }
    }

    @JavascriptInterface
    fun closeLiveShell() {
        mainHandler.post { onCloseShell() }
    }

    @JavascriptInterface
    fun startGoogleSignIn(webClientId: String) {
        mainHandler.post { onStartGoogleSignIn(webClientId) }
    }

    @JavascriptInterface
    fun openExternalUrl(url: String) {
        if (url.isBlank()) return
        mainHandler.post { onOpenSite("External", url) }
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
    onOpenExternalSite: ((name: String, url: String) -> Unit)? = null
) {
    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    val focusManager = LocalFocusManager.current
    var loadProgress by remember { mutableIntStateOf(0) }
    var isLoading by remember { mutableStateOf(true) }
    var canWebViewGoBack by remember { mutableStateOf(false) }
    var hasReportedReady by remember { mutableStateOf(false) }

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

    val launchGoogleSignIn: (String) -> Unit = { rawClientId ->
        val clientId = rawClientId.trim()
        val activity = webViewRef?.context?.findActivity()
        if (clientId.isEmpty()) {
            dispatchGoogleAuthResult(null, "missing_web_client_id")
        } else if (activity == null) {
            dispatchGoogleAuthResult(null, "no_activity_context")
        } else {
            val gso = GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
                .requestIdToken(clientId)
                .requestEmail()
                .build()
            val googleClient = GoogleSignIn.getClient(activity, gso)
            googleClient.signOut().addOnCompleteListener(activity) {
                googleSignInLauncher.launch(googleClient.signInIntent)
            }
        }
    }

    val handleBackNavigation: () -> Unit = {
        val webView = webViewRef
        if (webView != null && webView.canGoBack()) {
            webView.goBack()
        } else {
            onClose()
        }
    }

    BackHandler(enabled = isVisible && (!isLiveShell || canWebViewGoBack)) {
        handleBackNavigation()
    }

    DisposableEffect(Unit) {
        onDispose {
            webViewRef?.let { view ->
                (view.parent as? ViewGroup)?.let { parent ->
                    ViewCompat.setOnApplyWindowInsetsListener(parent, null)
                }
                view.destroy()
            }
        }
    }

    Box(
        modifier = modifier
            .fillMaxSize()
            .then(
                if (isVisible) {
                    Modifier
                        .background(if (isLiveShell) Color(0xFF0A0C10) else MaterialTheme.colorScheme.background)
                        .windowInsetsPadding(WindowInsets.systemBars.union(WindowInsets.displayCutout))
                } else {
                    Modifier
                }
            )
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
                            focusManager.clearFocus()
                            if (!view.isFocusable) {
                                view.isFocusable = true
                            }
                            if (!view.isFocusableInTouchMode) {
                                view.isFocusableInTouchMode = true
                            }
                            if (!view.hasFocus()) {
                                view.requestFocusFromTouch()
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
                    settings.cacheMode = WebSettings.LOAD_DEFAULT
                    settings.javaScriptCanOpenWindowsAutomatically = true
                    settings.setSupportMultipleWindows(false)
                    settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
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
                                onOpenSite = { siteName, siteUrl ->
                                    if (siteName == "External") {
                                        runCatching {
                                            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(siteUrl)).apply {
                                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                            }
                                            ctx.startActivity(intent)
                                        }.onFailure {
                                            if (siteUrl.startsWith("whatsapp://")) {
                                                val parsed = Uri.parse(siteUrl)
                                                val phone = parsed.getQueryParameter("phone").orEmpty()
                                                val text = parsed.getQueryParameter("text").orEmpty()
                                                val fallbackUrl = buildString {
                                                    append("https://wa.me/")
                                                    append(phone)
                                                    if (text.isNotBlank()) {
                                                        append("?text=")
                                                        append(Uri.encode(text))
                                                    }
                                                }
                                                runCatching {
                                                    ctx.startActivity(
                                                        Intent(Intent.ACTION_VIEW, Uri.parse(fallbackUrl)).apply {
                                                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                                        }
                                                    )
                                                }
                                            }
                                        }
                                    } else {
                                        onOpenExternalSite?.invoke(siteName, siteUrl)
                                    }
                                },
                                onCloseShell = onClose,
                                onStartGoogleSignIn = launchGoogleSignIn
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
                                return false
                            }
                            runCatching {
                                ctx.startActivity(
                                    Intent(Intent.ACTION_VIEW, targetUri).apply {
                                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                    }
                                )
                            }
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
                        }

                        override fun onPageFinished(view: WebView?, url: String?) {
                            isLoading = false
                            canWebViewGoBack = view?.canGoBack() == true
                            if (!hasReportedReady && !url.isNullOrBlank() && url != "about:blank") {
                                hasReportedReady = true
                                onPageReady?.invoke()
                            }
                        }

                        override fun doUpdateVisitedHistory(
                            view: WebView?,
                            url: String?,
                            isReload: Boolean
                        ) {
                            super.doUpdateVisitedHistory(view, url, isReload)
                            canWebViewGoBack = view?.canGoBack() == true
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
                    }

                    loadUrl(initialUrl)
                }
                container.addView(webView)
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
                        insets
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
}
